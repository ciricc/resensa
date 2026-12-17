import {
  PROXY_FETCH_MESSAGE,
  STREAM_PROXY_PORT,
  type ProxyFetchRequest,
  type ProxyFetchResponse,
  type StreamProxyClientMessage,
  type StreamProxyServerMessage,
} from "@shared/runtimeProxy";

function networkErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  if (!raw || /failed to fetch|networkerror|load failed|err_connection/i.test(raw)) {
    // Localized in the content script / popup (service worker has no UI).
    return "@i18n:errors.unreachable";
  }
  return raw;
}

chrome.runtime.onMessage.addListener(
  (message: { type?: string; request?: ProxyFetchRequest }, _sender, sendResponse) => {
    if (message?.type === PROXY_FETCH_MESSAGE && message.request) {
      handleProxyFetch(message.request).then(sendResponse);
      return true;
    }
  }
);

async function handleProxyFetch(req: ProxyFetchRequest): Promise<ProxyFetchResponse> {
  try {
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
    const body = await response.text();
    return { ok: response.ok, status: response.status, body, outcome: "ok" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: "",
      outcome: "network_error",
      error: networkErrorMessage(err),
    };
  }
}

// MV3 service worker is killed after 30s of idle. Keep it alive while a stream is in flight.
let activeStreams = 0;
let keepaliveInterval: ReturnType<typeof setInterval> | null = null;

function acquireKeepalive() {
  activeStreams++;
  if (keepaliveInterval) return;
  keepaliveInterval = setInterval(() => {
    chrome.runtime.getPlatformInfo(() => {});
  }, 20_000);
}

function releaseKeepalive() {
  activeStreams = Math.max(0, activeStreams - 1);
  if (activeStreams === 0 && keepaliveInterval) {
    clearInterval(keepaliveInterval);
    keepaliveInterval = null;
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== STREAM_PROXY_PORT) return;

  const controller = new AbortController();
  const send = (msg: StreamProxyServerMessage) => {
    try {
      port.postMessage(msg);
    } catch {
      /* port closed */
    }
  };

  port.onMessage.addListener((raw: StreamProxyClientMessage) => {
    if (raw.type === "abort") {
      controller.abort();
      return;
    }
    if (raw.type !== "open") return;

    const req = raw.request;
    (async () => {
      acquireKeepalive();
      try {
        const response = await fetch(req.url, {
          method: req.method,
          headers: req.headers,
          body: req.body,
          signal: controller.signal,
        });

        send({ type: "headers", ok: response.ok, status: response.status });

        if (!response.ok) {
          const body = await response.text().catch(() => "");
          send({ type: "errorBody", body });
          send({ type: "done" });
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          send({ type: "error", message: "Response body is not readable" });
          return;
        }

        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (chunk) send({ type: "chunk", data: chunk });
        }
        send({ type: "done" });
      } catch (err) {
        if (controller.signal.aborted) {
          send({ type: "done" });
          return;
        }
        send({ type: "error", message: networkErrorMessage(err) });
      } finally {
        releaseKeepalive();
        try {
          port.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    })();
  });

  port.onDisconnect.addListener(() => {
    controller.abort();
  });
});
