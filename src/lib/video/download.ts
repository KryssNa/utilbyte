import { VIDEO_LIMIT, type VideoLink } from "./source";
import { extractVideo, unavailable } from "./engine";

const types = {
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg",
};
export type VideoFormat = keyof typeof types;
export type LoadedVideo = { blob: Blob; name: string; format: VideoFormat; musicOmitted?: boolean; hasAudio?: boolean };
type Progress = (bytes: number, total?: number) => void;

export const tooLarge = "This video exceeds 250 MB. Open the source to save it, then play the file here.";
const invalid = "That link didn’t return a video file. Check sharing settings or paste a direct MP4, WebM or MOV link.";

export function videoName(value: string, format: VideoFormat) {
  const base = value.normalize("NFKC").replace(/\.[a-z0-9]{1,8}$/i, "")
    .replace(/[^\p{L}\p{N} _-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 96).trim();
  return (/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(base) || !base ? "video" : base) + "." + format;
}

// Neither a URL suffix nor an upstream Content-Type proves this is a media file.
export function detectVideo(bytes: Uint8Array): VideoFormat {
  const header = String.fromCharCode(...bytes.subarray(0, 256));
  const boxSize = bytes.length >= 8 ? new DataView(bytes.buffer, bytes.byteOffset, 8).getUint32(0) : 0;
  if (header.slice(4, 8) === "ftyp" && bytes.length >= 16 && boxSize >= 16 && boxSize <= 4096) {
    const brand = header.slice(8, 12);
    if (brand === "qt  ") return "mov";
    if (/^(?:isom|iso[2-9]|mp4[12v]|avc1|M4V |MSNV|dash|3g[p2]\w|hvc1|f4v )$/i.test(brand)) return "mp4";
  }
  if (header.startsWith("\x1a\x45\xdf\xa3") && header.includes("webm")) return "webm";
  if (header.startsWith("OggS") && header.includes("theora")) return "ogv";
  if ((boxSize >= 16 && boxSize <= VIDEO_LIMIT && header.slice(4, 8) === "moov") || (boxSize === 8 && header.slice(4, 8) === "wide" && header.slice(12, 16) === "mdat")) return "mov";
  throw new Error(invalid);
}

export async function localVideo(file: File): Promise<LoadedVideo> {
  const format = detectVideo(new Uint8Array(await file.slice(0, 256).arrayBuffer()));
  return { name: videoName(file.name, format), format, blob: file.slice(0, file.size, types[format]) };
}

export async function readVideo(response: Response, title: string, progress: Progress): Promise<LoadedVideo> {
  const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const length = Number(response.headers.get("content-length"));
  // Cross-origin Content-Length can describe compressed bytes while Content-Encoding is hidden.
  const total = Number.isSafeInteger(length) && length > 0 && !response.headers.get("content-encoding") ? length : undefined;
  if (!response.ok || response.status === 206 || !response.body || (mediaType && !mediaType.startsWith("video/")
    && !["application/octet-stream", "binary/octet-stream", "application/ogg", "application/mp4"].includes(mediaType)) || (total && total > VIDEO_LIMIT)) {
    await response.body?.cancel().catch(() => {});
    throw new Error(total && total > VIDEO_LIMIT ? tooLarge : invalid);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const header = new Uint8Array(256);
  let size = 0;
  let format: VideoFormat | undefined;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > VIDEO_LIMIT) throw new Error(tooLarge);
      if (size < header.length) header.set(value.subarray(0, header.length - size), size);
      size += value.length;
      if (!format && size >= header.length) format = detectVideo(header);
      chunks.push(value as Uint8Array<ArrayBuffer>);
      progress(size, total);
    }
    if (size < 16 || (response.type !== "cors" && total && total !== size)) throw new Error("The transfer ended early. Try the link again.");
    format ??= detectVideo(header.subarray(0, size));
    return { blob: new Blob(chunks, { type: types[format] }), format, name: videoName(title, format) };
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

const anonymous = { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" } as const;

async function metadata(url: string, signal: AbortSignal) {
  const response = await fetch(url, { ...anonymous, signal });
  if (!response.ok || !response.body) throw new Error("The source couldn’t find this video.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      text += decoder.decode(value, { stream: true });
      if (text.length > 2_000_000) throw new Error("This collection is too large. Paste one video file link.");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function resolveFile(link: VideoLink, signal: AbortSignal): Promise<string> {
  if (link.kind === "archive") {
    const data = await metadata("https://archive.org/metadata/" + link.id + "/files", signal);
    const files = Array.isArray(data.result) ? data.result : [];
    const videos = files.filter((f: { name?: string; private?: boolean; size?: string }) =>
      typeof f?.name === "string" && !f.private && !f.name.includes("/") && /\.(mp4|webm|mov|ogv)$/i.test(f.name) && !(Number(f.size) > VIDEO_LIMIT));
    const item = videos.find((f: { name: string }) => /\.mp4$/i.test(f.name)) || videos[0];
    if (!item) throw new Error("No public video under 250 MB was found. Choose a file on the item page.");
    return `https://archive.org/download/${link.id}/${encodeURIComponent(item.name)}`;
  }
  if (link.kind === "commons") {
    const params = new URLSearchParams({ action: "query", titles: decodeURIComponent(link.id!), prop: "imageinfo", iiprop: "url", format: "json", formatversion: "2", origin: "*" });
    const data = await metadata("https://commons.wikimedia.org/w/api.php?" + params, signal);
    const resolved = data.query?.pages?.[0]?.imageinfo?.[0]?.url;
    if (typeof resolved !== "string" || !resolved.startsWith("https://upload.wikimedia.org/")) {
      throw new Error("Choose a public video file on Wikimedia Commons.");
    }
    return resolved;
  }
  if (link.kind === "post" || link.kind === "peertube") throw new Error("This post needs a video page check.");
  return link.url;
}

function fileName(url: string) {
  const name = new URL(url, "https://utilbyte.app").pathname.split("/").pop() || "video";
  try { return decodeURIComponent(name); } catch { return name; }
}

export async function downloadFile(url: string, signal: AbortSignal, progress: Progress, title?: string) {
  const response = await fetch(url, { ...anonymous, signal });
  return readVideo(response, title || fileName(url), progress);
}

export async function downloadLink(link: VideoLink, signal: AbortSignal, progress: Progress, onExtract: () => void) {
  signal.throwIfAborted();
  if (link.kind === "peertube") {
    const api = new URL("/api/v1/videos/" + link.id, link.url);
    const response = await fetch(api.href, { ...anonymous, signal, redirect: "error" });
    const selected = await extractVideo(response, link.url, signal, onExtract, link.id);
    return downloadFile(selected.url, signal, progress, selected.title);
  }
  if (link.kind === "archive" || link.kind === "commons") {
    return downloadFile(await resolveFile(link, signal), signal, progress);
  }
  const address = link.platform === "Telegram" && link.embed ? link.embed : link.url;
  const response = await fetch(address, { ...anonymous, signal });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (link.kind === "post" && !response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(unavailable);
  }
  if ((type === "text/html" || type === "application/xhtml+xml") && !/\.(?:mp4|webm|mov|m4v|ogg|ogv)$/i.test(new URL(address).pathname)) {
    const selected = await extractVideo(response, address, signal, onExtract);
    return downloadFile(selected.url, signal, progress, selected.title);
  }
  return readVideo(response, fileName(address), progress);
}
