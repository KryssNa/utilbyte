import { VIDEO_LIMIT } from "./source";

export const ATTACH_AUDIO_LIMIT_MB = 64;
export const ATTACH_AUDIO_ACCEPT = ".wav,.mp3,.aac,.m4a,.mp4,.ogg,.oga,.opus,.flac";
const invalidAudio = "Choose a WAV, MP3, AAC, M4A, MP4, Ogg or FLAC file with audio.";
const unavailable = "The audio editor couldn’t start. Reload the page and try again.";

async function audioFormat(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer().catch(() => {
    throw new Error("This file couldn’t be read. Choose the audio file again.");
  }));
  const header = String.fromCharCode(...bytes);
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WAVE") return "wav";
  if (header.startsWith("OggS")) return "ogg";
  if (header.startsWith("fLaC")) return "flac";
  if (header.slice(4, 8) === "ftyp") return "mov";
  if (header.startsWith("ID3")) return /\.aac$/i.test(file.name) ? "aac" : "mp3";
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return "aac";
  if (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2) return "mp3";
  throw new Error(invalidAudio);
}

export async function attachAudio(
  video: Blob, audio: File, signal: AbortSignal, onProgress: (fraction: number) => void,
): Promise<Blob> {
  signal.throwIfAborted();
  if (!video.size || video.size > VIDEO_LIMIT) throw new Error("Choose an MP4 video up to 250 MB.");
  if (audio.size > ATTACH_AUDIO_LIMIT_MB * 1024 * 1024) {
    throw new Error("Choose an audio file up to " + ATTACH_AUDIO_LIMIT_MB + " MB.");
  }
  const format = await audioFormat(audio);
  signal.throwIfAborted();

  return new Promise<Blob>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker("/video-engine/attach-audio.mjs", { type: "module" });
    } catch {
      reject(new Error(unavailable));
      return;
    }
    const timer = setTimeout(() => fail("Adding audio took too long. Try a shorter clip."), 180_000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    function fail(message: string) {
      cleanup();
      reject(new Error(message));
    }
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = worker.onmessageerror = () => fail(unavailable);
    worker.onmessage = ({ data }) => {
      if (Number.isFinite(data?.progress)) return onProgress(data.progress);
      if (!(data?.bytes instanceof Uint8Array) || !data.bytes.length) {
        return fail("Couldn’t add this audio. Try a different recording or a smaller video.");
      }
      cleanup();
      onProgress(1);
      resolve(new Blob([data.bytes], { type: "video/mp4" }));
    };
    try {
      worker.postMessage({ video, audio, format });
    } catch {
      fail(unavailable);
    }
  });
}
