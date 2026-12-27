"use client";

import { useEffect, useRef, useState } from "react";
import { attachAudio } from "@/lib/video/attach-audio";
import { downloadSocial, socialEndpoint } from "@/lib/video/social";
import { unavailable } from "@/lib/video/engine";
import { recordToolEvent } from "@/lib/tool-events";
import { parseVideoLink, VIDEO_ID, type VideoLink } from "@/lib/video/source";
import { downloadFile, downloadLink, localVideo, tooLarge, type LoadedVideo } from "@/lib/video/download";

export type VideoResult = {
  source?: VideoLink;
  local?: LoadedVideo & { src: string };
  stream?: string;
  autoSave?: boolean;
  sample?: boolean;
  fromDisk?: boolean;
  previewOnly?: boolean;
  socialDownload?: boolean;
  audioAdded?: boolean;
};

type Task = { controller: AbortController; timer?: ReturnType<typeof setTimeout> };
export type Transfer = { label: string; size?: number; total?: number; audio?: boolean; fraction?: number };

export function playerOnly(link: VideoLink) {
  return link.kind === "post" && (link.platform === "TeraBox" || (link.platform === "YouTube" && !socialEndpoint(link)));
}

export function useVideoDownload() {
  const [result, setResult] = useState<VideoResult>();
  const [progress, setProgress] = useState<Transfer>();
  const [error, setError] = useState("");
  const active = useRef<Task | undefined>(undefined);
  const media = useRef("");
  const saveOnce = useRef("");

  function release() {
    if (media.current) URL.revokeObjectURL(media.current);
    media.current = "";
  }

  function stop() {
    if (active.current) {
      clearTimeout(active.current.timer);
      active.current.controller.abort();
      active.current = undefined;
    }
  }

  useEffect(() => () => {
    stop();
    release();
  }, []);

  function cancel() {
    stop();
    setProgress(undefined);
  }

  function clear() {
    cancel();
    release();
    setError("");
    setResult(undefined);
  }

  function save(src: string, name: string) {
    if (src !== media.current || saveOnce.current === src) return;
    saveOnce.current = src;
    const anchor = document.createElement("a");
    anchor.href = src;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    recordToolEvent(VIDEO_ID, "result_downloaded");
  }

  async function addAudio(track: File, autoSave: boolean) {
    const local = result?.local;
    if (!local || local.format !== "mp4" || active.current || media.current !== local.src) return;
    const task: Task = { controller: new AbortController() };
    active.current = task;
    setError("");
    setProgress({ label: "Opening audio", audio: true });
    try {
      const blob = await attachAudio(local.blob, track, task.controller.signal, fraction => {
        if (active.current === task) setProgress({ label: "Adding audio", audio: true, fraction });
      });
      if (active.current !== task) return;
      const src = URL.createObjectURL(blob);
      const name = local.name.replace(/(?: - with audio)?\.mp4$/i, " - with audio.mp4");
      release();
      media.current = src;
      setResult({
        source: result.source, socialDownload: result.socialDownload, audioAdded: true,
        local: { src, blob, name, format: "mp4", hasAudio: true },
        autoSave: autoSave && Boolean(result.source),
      });
    } catch (cause) {
      if (active.current === task) {
        setError(cause instanceof Error ? cause.message : "Couldn’t add audio. Try a different recording.");
      }
    } finally {
      if (active.current === task) {
        active.current = undefined;
        setProgress(undefined);
      }
    }
  }

  async function load(input: string | File | null, autoSave = false) {
    clear();
    const controller = new AbortController();
    const { signal } = controller;
    const abort = () => controller.abort();
    const task = { controller, timer: setTimeout(abort, 210000) };
    active.current = task;
    const started = performance.now();
    recordToolEvent(VIDEO_ID, "tool_run_started");
    let source: VideoLink | undefined;
    let socialDownload = false;
    let tick = 0;
    let lastReset = 0;
    const transfer = (size: number, total?: number) => {
      if (active.current !== task || performance.now() - tick < 80) return;
      tick = performance.now();
      // Refresh the stall timer while bytes arrive, including on slow connections.
      if (socialDownload && (!lastReset || tick - lastReset > 1000)) {
        clearTimeout(task.timer);
        task.timer = setTimeout(abort, 95000);
        lastReset = tick;
      }
      setProgress({ label: "Loading video", size, total });
    };
    try {
      let file: LoadedVideo;
      if (input === null) {
        setProgress({ label: "Opening sample" });
        file = await downloadFile("/utilbyte-waves.mp4", signal, transfer);
      } else if (typeof input !== "string") {
        setProgress({ label: "Opening file" });
        file = await localVideo(input);
      } else {
        source = parseVideoLink(input);
        if (playerOnly(source)) {
          setResult({ source });
          return;
        }
        socialDownload = Boolean(socialEndpoint(source));
        if (socialDownload) {
          // Allow a sleeping service to wake before the preparation window.
          clearTimeout(task.timer);
          task.timer = setTimeout(abort, 260000);
          setProgress({ label: "Preparing " + source.platform + " video" });
          file = await downloadSocial(source.url, signal, transfer);
        } else {
          setProgress({ label: source.kind === "file" ? "Checking link" : "Checking " + source.platform });
          file = await downloadLink(source, signal, transfer, () => {
            if (active.current === task) setProgress({ label: "Finding a video on the page" });
          });
        }
      }
      if (active.current !== task) return;
      signal.throwIfAborted();
      media.current = URL.createObjectURL(file.blob);
      setResult({
        source, socialDownload, local: { ...file, src: media.current }, autoSave: autoSave && !socialDownload && typeof input === "string",
        sample: input === null, fromDisk: input !== null && typeof input !== "string",
      });
      if (socialDownload && autoSave) save(media.current, file.name);
      recordToolEvent(VIDEO_ID, "tool_run_succeeded", { durationMs: performance.now() - started, size: file.blob.size });
    } catch (err) {
      if (active.current !== task) return;
      const failure = err instanceof TypeError;
      const message = err instanceof Error ? err.message : "";
      if (!socialDownload && source?.kind === "post" && !signal.aborted && (failure || message === unavailable)) {
        setResult({ source, previewOnly: true });
        return;
      }
      const canStream = source?.kind === "file" && !signal.aborted && (failure || message === tooLarge);
      if (source) setResult({ source, socialDownload, stream: canStream ? source.url : undefined });
      if (signal.aborted) setError("The video took too long to load. Try the link again.");
      else if (socialDownload && failure) setError("Couldn’t reach UtilByte to download this video. Check your connection and try again.");
      else if (failure) setError("The host didn’t allow this download. Open the source or try a direct link.");
      else if (err instanceof SyntaxError || err instanceof URIError || err instanceof DOMException) setError("The link or file couldn’t be read. Try another video.");
      else setError(message || "This video couldn’t be opened. Try another link.");
      recordToolEvent(VIDEO_ID, "tool_run_failed", { error: signal.aborted ? "timeout" : source ? "read_failed" : "invalid_input" });
    } finally {
      clearTimeout(task.timer);
      if (active.current === task) {
        active.current = undefined;
        setProgress(undefined);
      }
    }
  }

  return { clear, cancel, load, save, addAudio, result, progress, error };
}
