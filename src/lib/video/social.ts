import { socialService } from "./config";
import { readVideo, tooLarge } from "./download";
import { parseVideoLink, type VideoLink } from "./source";

const platforms = new Set(["YouTube", "TikTok", "Instagram", "Pinterest"]);

export function socialEndpoint(source: VideoLink, origin?: string): string | undefined {
  if (source.kind === "post" && platforms.has(source.platform)) return socialService(origin);
}

const failures: Record<number, string> = {
  400: "Check the link and paste one public video.",
  403: "The source restricts access to this video. Try a different public post.",
  404: "No video was found in this post. Check the original link.",
  413: tooLarge,
  422: "This post has no video available to download. Check the source for other options.",
  429: "Video downloads are busy. Try again in a few minutes.",
  502: "The video source didn’t respond as expected. Try again later.",
  503: "Video downloads are temporarily unavailable. Try again later.",
  504: "The video source took too long to respond. Try again later.",
};

export async function downloadSocial(
  url: string, signal: AbortSignal, progress: Parameters<typeof readVideo>[2],
) {
  signal.throwIfAborted();
  const source = parseVideoLink(url);
  const endpoint = socialEndpoint(source);
  if (!endpoint) throw new Error("Downloads are unavailable for this link.");
  const supportsVp9 = typeof document !== "undefined" &&
    Boolean(document.createElement("video").canPlayType('video/mp4; codecs="vp09.00.41.08"'));
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: source.url, videoCodec: supportsVp9 ? "vp9" : undefined }),
    credentials: "omit",
    referrerPolicy: endpoint.startsWith("/") ? "same-origin" : "no-referrer",
    redirect: "error",
    cache: "no-store",
    signal,
  });
  const invalid = "The download didn’t return an MP4 file. Try again later.";
  if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "video/mp4") {
    await response.body?.cancel().catch(() => {});
    throw new Error(failures[response.status] ?? invalid);
  }
  let title = source.platform;
  const encoded = response.headers.get("X-Video-Title");
  if (encoded) {
    try { title = decodeURIComponent(encoded); } catch { /* Keep the platform name. */ }
  }
  const video = await readVideo(response, title, progress);
  signal.throwIfAborted();
  if (video.format !== "mp4") throw new Error(invalid);
  const audio = response.headers.get("X-Video-Audio");
  const hasAudio = audio === "present" ? true : audio === "silent" || audio === "music-omitted" ? false : undefined;
  return { ...video, musicOmitted: audio === "music-omitted", hasAudio };
}
