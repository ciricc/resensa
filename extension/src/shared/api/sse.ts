import { localizeError, t } from "../i18n";
import {
  STREAM_PROXY_PORT,
  type StreamProxyServerMessage,
} from "../runtimeProxy";

export interface SSEHandlers {
  onEvent?: (type: string, data: unknown) => void;
  onError?: (message: string) => void;
  onDone?: () => void;
}

export interface StreamHandle {
  abort: () => void;
}

/**
 * POSTs JSON to Program and parses the SSE stream via the background proxy.
 * Program emits "event: <type>" plus a JSON data object.
 */
export function streamPOST(url: string, body: unknown, handlers: SSEHandlers): StreamHandle {
  let closed = false;
  let finished = false;
  let buffer = "";
  let eventType = "";
  let dataLines: string[] = [];
  let errorBody = "";
  let headersOk = true;
  let headersStatus = 0;

  const port = chrome.runtime.connect({ name: STREAM_PROXY_PORT });

  const finish = () => {
    if (finished) return;
    finished = true;
    try {
      port.disconnect();
    } catch {
      /* already disconnected */
    }
    handlers.onDone?.();
  };

  const dispatch = () => {
    if (dataLines.length === 0) {
      eventType = "";
      return;
    }
    const raw = dataLines.join("\n");
    const type = eventType || "message";
    eventType = "";
    dataLines = [];
    let data: unknown = raw;
    try {
      data = JSON.parse(raw);
    } catch {
      /* keep raw string */
    }
    if (!closed) handlers.onEvent?.(type, data);
  };

  const processChunk = (text: string) => {
    buffer += text;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line === "") {
        dispatch();
        continue;
      }
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""));
      }
    }
  };

  port.onMessage.addListener((msg: StreamProxyServerMessage) => {
    if (closed) return;
    switch (msg.type) {
      case "headers":
        headersOk = msg.ok;
        headersStatus = msg.status;
        break;
      case "chunk":
        processChunk(msg.data);
        break;
      case "errorBody":
        errorBody += msg.body;
        break;
      case "error":
        handlers.onError?.(msg.message ? localizeError(msg.message) : t("errors.streamFailed"));
        finish();
        break;
      case "done": {
        dispatch();
        if (!headersOk) {
          let message = `Program returned HTTP ${headersStatus}`;
          try {
            const parsed = JSON.parse(errorBody) as { code?: string; message?: string };
            if (parsed.message) message = parsed.message;
            else if (parsed.code) message = parsed.code;
          } catch {
            if (errorBody.trim()) message = errorBody.trim();
          }
          handlers.onError?.(message);
        }
        finish();
        break;
      }
    }
  });

  port.onDisconnect.addListener(() => {
    if (closed || finished) return;
    finished = true;
    handlers.onError?.(t("errors.unreachable"));
  });

  port.postMessage({
    type: "open",
    request: {
      url,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  });

  return {
    abort() {
      if (closed) return;
      closed = true;
      try {
        port.postMessage({ type: "abort" });
      } catch {
        /* ignore */
      }
      try {
        port.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}
