import type { Transcript, TranscriptSegment } from "@shared/api/types";
import { t } from "@shared/i18n";

/**
 * Transcript extraction runs on the YouTube page's origin (content script):
 * requests from the background worker carry the extension origin and YouTube
 * rejects InnerTube calls with 403.
 */

interface CaptionTrack {
  baseUrl: string;
  languageCode?: string;
  kind?: string;
  name?: { simpleText?: string; runs?: Array<{ text?: string }> };
}

function extractBalancedObject(text: string, start: number): string | null {
  if (text[start] !== "{") return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function extractObjectAfter(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx < 0) return null;
  let i = idx + marker.length;
  while (i < html.length && /[\s:=]/.test(html[i])) i++;
  const raw = extractBalancedObject(html, i);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractPlayerResponse(html: string): Record<string, unknown> | null {
  const idx = html.indexOf("ytInitialPlayerResponse");
  if (idx < 0) return null;
  const eq = html.indexOf("=", idx + "ytInitialPlayerResponse".length);
  if (eq < 0) return null;
  let i = eq + 1;
  while (i < html.length && /\s/.test(html[i])) i++;
  const raw = extractBalancedObject(html, i);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => named[name.toLowerCase()] ?? m);
}

function extractTitleFromHtml(html: string): string {
  const m = html.match(/<meta\s+name="title"\s+content="([^"]*)"/);
  return m ? decodeEntities(m[1]).trim() : "";
}

function findTranscriptPanelParams(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findTranscriptPanelParams(item);
      if (found) return found;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  const panel = rec.panelIdentifier as { tag?: string } | undefined;
  const conf = rec.globalConfiguration as { params?: string } | undefined;
  if (panel?.tag === "PAmodern_transcript_view" && typeof conf?.params === "string" && conf.params) {
    return conf.params;
  }
  for (const value of Object.values(rec)) {
    if (value && typeof value === "object") {
      const found = findTranscriptPanelParams(value);
      if (found) return found;
    }
  }
  return null;
}

function encodeBase64Url(bytes: number[]): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function buildTranscriptPanelParams(videoId: string): string {
  const idBytes = Array.from(new TextEncoder().encode(videoId));
  return encodeBase64Url([0xaa, 0x09, idBytes.length + 4, 0x0a, idBytes.length, ...idBytes, 0x18, 0x02]);
}

function parseClockToMs(value: string): number {
  const parts = value.trim().split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000);
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000);
  return 0;
}

function collectSegmentTexts(node: unknown, out: string[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectSegmentTexts(item, out);
    return;
  }
  const rec = node as Record<string, unknown>;
  const seg = rec.transcriptSegmentViewModel as Record<string, unknown> | undefined;
  if (seg && typeof seg === "object") {
    if (typeof seg.simpleText === "string" && seg.simpleText) {
      out.push(seg.simpleText);
    } else if (Array.isArray(seg.runs)) {
      const text = (seg.runs as Array<{ text?: string }>).map((r) => r.text ?? "").join("");
      if (text) out.push(text);
    }
  }
  for (const [key, value] of Object.entries(rec)) {
    if (key === "transcriptSegmentViewModel") continue;
    if (value && typeof value === "object") collectSegmentTexts(value, out);
  }
  const snippet = rec.snippet as { runs?: Array<{ text?: string }> } | undefined;
  if (snippet && Array.isArray(snippet.runs)) {
    const text = snippet.runs.map((r) => r.text ?? "").join("");
    if (text) out.push(text);
  }
}

function collectTranscriptItems(node: unknown, out: Array<{ timestamp: string; text: string }>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectTranscriptItems(item, out);
    return;
  }
  const rec = node as Record<string, unknown>;
  const timeline = rec.timelineItemViewModel as Record<string, unknown> | undefined;
  if (timeline && typeof timeline === "object") {
    const timestamp = typeof timeline.timestamp === "string" ? timeline.timestamp : "";
    if (timestamp) {
      const texts: string[] = [];
      collectSegmentTexts(timeline.contentItems ?? timeline, texts);
      const text = texts.join(" ").replace(/\s+/g, " ").trim();
      if (text) out.push({ timestamp, text });
    }
  }
  for (const value of Object.values(rec)) {
    if (value && typeof value === "object") collectTranscriptItems(value, out);
  }
}

function parseTimedText(text: string): TranscriptSegment[] {
  try {
    const data = JSON.parse(text) as {
      events?: Array<{
        tStartMs?: number;
        dDurationMs?: number;
        segs?: Array<{ utf8?: string }>;
      }>;
    };
    if (data && Array.isArray(data.events)) {
      const segments: TranscriptSegment[] = [];
      for (const ev of data.events) {
        if (!ev.segs || ev.segs.length === 0) continue;
        const line = ev.segs.map((s) => s.utf8 ?? "").join("").replace(/\s+/g, " ").trim();
        if (!line) continue;
        segments.push({
          startMs: Math.max(0, Math.round(ev.tStartMs ?? 0)),
          durationMs: ev.dDurationMs ? Math.max(0, Math.round(ev.dDurationMs)) : undefined,
          text: line,
        });
      }
      if (segments.length > 0) return segments;
    }
  } catch {
    // fall through to XML
  }

  const segments: TranscriptSegment[] = [];
  const re = /<text\b[^>]*\bstart="([\d.]+)"[^>]*?(?:\bdur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const startSec = parseFloat(m[1] ?? "0");
    const durSec = m[2] ? parseFloat(m[2]) : undefined;
    const body = decodeEntities(m[3].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    if (!body) continue;
    segments.push({
      startMs: Math.round(startSec * 1000),
      durationMs: durSec !== undefined ? Math.round(durSec * 1000) : undefined,
      text: body,
    });
  }
  return segments;
}

function pickTrack(tracks: CaptionTrack[], preferredLang: string): CaptionTrack | null {
  if (tracks.length === 0) return null;
  const manual = tracks.filter((t) => t.kind !== "asr");
  const asr = tracks.filter((t) => t.kind === "asr");
  const byLang = (list: CaptionTrack[]) =>
    preferredLang
      ? list.find((t) => (t.languageCode ?? "").toLowerCase().startsWith(preferredLang.toLowerCase()))
      : undefined;
  return byLang(manual) ?? manual[0] ?? byLang(asr) ?? asr[0] ?? tracks[0];
}

const DEFAULT_CLIENT_VERSION = "2.20250101.00.00";

function buildWebContext(clientVersion = DEFAULT_CLIENT_VERSION): Record<string, unknown> {
  return {
    client: {
      clientName: "WEB",
      clientVersion,
      hl: "en",
      gl: "US",
    },
  };
}

function extractClientVersionFromText(text: string): string | undefined {
  const m = text.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  return m?.[1];
}

function readLiveContext(): Record<string, unknown> | null {
  try {
    return extractObjectAfter(
      document.documentElement.innerHTML,
      '"INNERTUBE_CONTEXT"'
    ) as Record<string, unknown> | null;
  } catch {
    return null;
  }
}

function readLivePlayer(): Record<string, unknown> | null {
  try {
    return extractPlayerResponse(document.documentElement.innerHTML);
  } catch {
    return null;
  }
}

async function callGetPanel(
  context: Record<string, unknown>,
  params: string
): Promise<Record<string, unknown> | null> {
  const client = (context as { client?: { clientVersion?: string } }).client;
  const version = client?.clientVersion || DEFAULT_CLIENT_VERSION;
  try {
    const res = await fetch("/youtubei/v1/get_panel?prettyPrint=false", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Youtube-Client-Name": "1",
        "X-Youtube-Client-Version": version,
      },
      body: JSON.stringify({
        context,
        panelId: "PAmodern_transcript_view",
        params,
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchPlayerViaApi(videoId: string): Promise<Record<string, unknown> | null> {
  try {
    const version = DEFAULT_CLIENT_VERSION;
    const res = await fetch("/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Youtube-Client-Name": "1",
        "X-Youtube-Client-Version": version,
      },
      body: JSON.stringify({ context: buildWebContext(version), videoId }),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchTranscriptViaPanel(html: string, videoId: string): Promise<TranscriptSegment[]> {
  let params: string | null = /^[A-Za-z0-9_-]{11}$/.test(videoId)
    ? buildTranscriptPanelParams(videoId)
    : null;
  if (!params && html) {
    const initialData =
      extractObjectAfter(html, "ytInitialData =") ?? extractObjectAfter(html, "ytInitialData");
    if (initialData) params = findTranscriptPanelParams(initialData);
  }
  if (!params) return [];

  // Prefer the page context when available, but never depend on the watch
  // HTML: newer YouTube shells may omit it, so fall back to a minimal WEB
  // context (InnerTube accepts it without an API key).
  const htmlContext = html
    ? (extractObjectAfter(html, '"INNERTUBE_CONTEXT"') as Record<string, unknown> | null)
    : null;
  const liveContext = htmlContext ? null : readLiveContext();
  const version = extractClientVersionFromText(html) ?? DEFAULT_CLIENT_VERSION;

  const contexts: Array<Record<string, unknown>> = [];
  for (const ctx of [htmlContext, liveContext]) {
    if (ctx && typeof ctx === "object" && (ctx as { client?: unknown }).client) contexts.push(ctx);
  }
  contexts.push(buildWebContext(version));

  const tried = new Set<string>();
  for (const context of contexts) {
    const key = JSON.stringify(context);
    if (tried.has(key)) continue;
    tried.add(key);
    const data = await callGetPanel(context, params);
    if (!data) continue;
    const items: Array<{ timestamp: string; text: string }> = [];
    collectTranscriptItems(data, items);
    const segments = items.map((item) => ({
      startMs: parseClockToMs(item.timestamp),
      text: item.text,
    }));
    if (segments.length > 0) return segments;
  }
  return [];
}

export async function fetchTranscript(videoId: string): Promise<Transcript> {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(videoId)) {
    throw new Error(t("errors.invalidVideoId"));
  }
  const watchUrl = `/watch?v=${encodeURIComponent(videoId)}&hl=en`;
  let html = "";
  let httpStatus: number | null = null;
  try {
    const pageRes = await fetch(watchUrl, { credentials: "include" });
    if (pageRes.ok) html = await pageRes.text();
    else httpStatus = pageRes.status;
  } catch {
    // The panel API below can still work without the watch HTML.
  }

  let player = html ? extractPlayerResponse(html) : null;
  if (!player) player = readLivePlayer();

  const videoDetails = (player?.videoDetails ?? {}) as {
    title?: string;
    defaultAudioLanguage?: string;
  };

  // 1) Modern transcript panel (InnerTube get_panel) — works without PoToken.
  try {
    const panelSegments = await fetchTranscriptViaPanel(html, videoId);
    if (panelSegments.length > 0) {
      const title =
        videoDetails.title?.trim() ||
        extractTitleFromHtml(html) ||
        document.title.replace(/\s*-\s*YouTube$/, "").trim() ||
        `YouTube video ${videoId}`;
      return {
        title,
        language: videoDetails.defaultAudioLanguage ?? "",
        segments: panelSegments,
      };
    }
  } catch {
    // fall through to legacy timedtext
  }

  // 2) Legacy timedtext captionTracks fallback.
  let tracks =
    ((player?.captions ?? {}) as {
      playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
    }).playerCaptionsTracklistRenderer?.captionTracks ?? ([] as CaptionTrack[]);
  if (tracks.length === 0) {
    const apiPlayer = await fetchPlayerViaApi(videoId);
    if (apiPlayer) {
      if (!videoDetails.title) {
        const details = (apiPlayer.videoDetails ?? {}) as { title?: string; defaultAudioLanguage?: string };
        videoDetails.title = details.title;
        videoDetails.defaultAudioLanguage = details.defaultAudioLanguage;
      }
      tracks =
        ((apiPlayer.captions ?? {}) as {
          playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
        }).playerCaptionsTracklistRenderer?.captionTracks ?? [];
    }
  }

  const title =
    videoDetails.title?.trim() ||
    extractTitleFromHtml(html) ||
    document.title.replace(/\s*-\s*YouTube$/, "").trim() ||
    `YouTube video ${videoId}`;
  const track = pickTrack(tracks, videoDetails.defaultAudioLanguage ?? "");
  if (track && track.baseUrl) {
    try {
      const timedUrl = track.baseUrl.includes("fmt=")
        ? track.baseUrl
        : `${track.baseUrl}${track.baseUrl.includes("?") ? "&" : "?"}fmt=json3`;
      const captionsRes = await fetch(timedUrl, { credentials: "include" });
      if (captionsRes.ok) {
        const segments = parseTimedText(await captionsRes.text());
        if (segments.length > 0) {
          return {
            title,
            language: track.languageCode ?? "",
            segments,
          };
        }
      }
    } catch {
      // ignore and report the user-facing error below
    }
  }

  console.warn("[resensa] transcript unavailable", {
    httpStatus,
    htmlLength: html.length,
    hasPlayer: !!player,
    tracks: tracks.length,
  });

  if (httpStatus !== null) {
    throw new Error(t("errors.youtubeHttp", { status: httpStatus }));
  }
  throw new Error(t("errors.noCaptions"));
}
