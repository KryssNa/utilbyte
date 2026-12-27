import { videoUrl, VIDEO_LIMIT } from "./source";

const pageLimit = 2_000_000;
export const unavailable = "This page doesn’t offer a video file your browser can save. Try a direct MP4 or WebM link.";

async function readPage(response: Response) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > pageLimit) {
    await response.body?.cancel().catch(() => {});
    throw new Error(unavailable);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > pageLimit) throw new Error(unavailable);
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

type SelectedVideo = { url: string; title?: string };

export async function extractVideo(
  response: Response, pageUrl: string, signal: AbortSignal, onExtract: () => void, peerId?: string,
): Promise<SelectedVideo> {
  const body = await readPage(response);
  signal.throwIfAborted();
  if (!peerId && /controlslist\s*=\s*["\x27][^"\x27]*\bnodownload\b/i.test(body)) throw new Error(unavailable);
  if (!peerId && !/<(?:amp-)?video\b|og:video|application\/ld\+json/i.test(body)) throw new Error(unavailable);
  const url = videoUrl(response.url || pageUrl).href;
  onExtract();

  // The browser mediates every HTTP request. Only metadata goes into the isolated parser.
  return new Promise<SelectedVideo>((resolve, reject) => {
    const worker = new Worker("/video-engine/worker.mjs", { type: "module" });
    const timer = setTimeout(() => finish(new Error("The page took too long to process. Try a direct file link.")), 45000);
    function cancel() { finish(signal.reason); }
    function finish(error?: Error, choice?: SelectedVideo) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      if (choice) resolve(choice);
      else reject(error || new Error(unavailable));
    }
    function failed() { finish(new Error("The video reader didn’t load. Try again or paste a direct file link.")); }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = failed;
    worker.onmessageerror = failed;
    worker.onmessage = ({ data }) => {
      if (data?.error) return failed();
      if (typeof data?.video?.url !== "string") return finish();
      try {
        const target = videoUrl(data.video.url);
        if (target.href === url || /\.(?:mpd|m3u8)$/i.test(target.pathname)) return finish();
        const title = typeof data.video.title === "string" ? data.video.title.slice(0, 160) : undefined;
        finish(undefined, { url: target.href, title });
      } catch { finish(); }
    };
    worker.postMessage({ url, body, id: peerId, limit: VIDEO_LIMIT });
  });
}
