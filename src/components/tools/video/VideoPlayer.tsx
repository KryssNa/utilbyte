"use client";

import { useRef, useState } from "react";
import { AudioLines, Download, Play, Volume2 } from "lucide-react";
import { recordToolEvent } from "@/lib/tool-events";
import { formatFileSize } from "@/lib/utils";
import { ATTACH_AUDIO_ACCEPT, ATTACH_AUDIO_LIMIT_MB } from "@/lib/video/attach-audio";
import { VIDEO_ID } from "@/lib/video/source";
import { VideoProcessing, VideoWave } from "./VideoProcessing";
import type { Transfer, VideoResult } from "./useVideoDownload";
import styles from "./VideoDownloader.module.css";

type PlayerProps = {
  result: VideoResult;
  onSave: (src: string, name: string) => void;
  onAudio: (track: File) => void;
  editing?: Transfer;
};

export function VideoPlayer({ result, onSave, onAudio, editing }: PlayerProps) {
  const [dimensions, setDimensions] = useState("");
  const [failure, setFailure] = useState(false);
  const [playingStream, setPlayingStream] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [needsSound, setNeedsSound] = useState(false);
  const media = useRef<HTMLVideoElement>(null);
  const audioPicker = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  const { local, stream, source, fromDisk, sample, autoSave } = result;
  const src = local?.src || stream;
  if (!src && !source?.embed) return null;
  if (!local && result.socialDownload && !playingStream) {
    return <button type="button" className={styles.secondary} onClick={() => setPlayingStream(true)}><Play />Try the {source?.platform} player</button>;
  }
  if (!local && stream && !playingStream) {
    return <button type="button" className={styles.secondary} onClick={() => setPlayingStream(true)}><Play />Try streaming</button>;
  }

  async function begin(video: HTMLVideoElement) {
    if (!local || fromDisk || started.current) return;
    started.current = true;
    try {
      await video.play();
    } catch (error) {
      if (media.current !== video || !(error instanceof DOMException) || error.name !== "NotAllowedError") return;
      // A browser can require another gesture after the server finishes preparing the file.
      video.muted = true;
      setNeedsSound(!sample && local.hasAudio !== false);
      try { await video.play(); } catch { /* The native play control remains available. */ }
    }
  }

  async function enableSound() {
    const video = media.current;
    if (!video) return;
    video.muted = false;
    if (!video.volume) video.volume = 1;
    try { await video.play(); } catch { /* Native controls allow a manual start. */ }
    if (media.current === video) setNeedsSound(video.muted);
  }

  const canAttach = local?.format === "mp4" && !failure && (local.hasAudio !== true || result.audioAdded);
  const status = result.audioAdded ? "Audio added" : local?.hasAudio ? "Sound included" : "";
  return <div className={styles.media} data-portrait={source?.portrait && !local}>
    {src ? <>
      {!failure && <div className={styles.screen}>
        <video ref={media} src={src} controls={!editing} inert={Boolean(editing)} playsInline preload={local ? "auto" : "metadata"}
          aria-label={sample ? "Sample video" : "Video player"}
          onWaiting={() => setBuffering(true)} onCanPlay={() => setBuffering(false)}
          onPlaying={() => setBuffering(false)} onPause={() => setBuffering(false)}
          onVolumeChange={event => { if (!event.currentTarget.muted) setNeedsSound(false); }}
          onError={() => setFailure(true)}
          onLoadedData={event => {
            const video = event.currentTarget;
            if (!video.videoWidth || !video.videoHeight) { setFailure(true); return; }
            setDimensions(video.videoWidth + " × " + video.videoHeight);
            if (local && autoSave) onSave(local.src, local.name);
            void begin(video);
          }} />
        {editing && <div className={styles.mixing}><VideoProcessing transfer={editing} /></div>}
        {!editing && (buffering || (local && !dimensions)) && <div className={styles.buffer} role="status">
          <VideoWave loading /><span className="sr-only">Loading video</span>
        </div>}
        {!editing && needsSound && <button className={styles.sound} type="button" onClick={enableSound}>
          <Volume2 />Turn on sound
        </button>}
      </div>}
      {failure && <p role="alert" className={styles.note}>Your browser couldn’t play this video. Try an MP4 with H.264 video or open the source.</p>}
      {local && <div className={styles.fileBar} inert={Boolean(editing)}>
        <div className="min-w-0">
          <p className="truncate font-medium" data-clarity-mask="true">{sample ? "UtilByte Waves" : local.name}</p>
          <p className={styles.note}>{[local.format.toUpperCase(), formatFileSize(local.blob.size), dimensions, status].filter(Boolean).join(" · ")}</p>
          {local.hasAudio === false && <p role="status" className={styles.note}>
            {local.musicOmitted ? "Video only. Instagram’s licensed music isn’t included." : "This video has no audio track."}
          </p>}
        </div>
        {canAttach && <>
          <input ref={audioPicker} type="file" hidden accept={ATTACH_AUDIO_ACCEPT} aria-label="Choose your audio file"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) {
                media.current?.pause();
                onAudio(file);
              }
            }} />
          <button className={styles.secondary} type="button" onClick={() => audioPicker.current?.click()}
            title={"Choose your audio or MP4 file up to " + ATTACH_AUDIO_LIMIT_MB + " MB. It stays on this device."}>
            <AudioLines />{result.audioAdded ? "Change audio" : "Add audio"}
          </button>
        </>}
        {!fromDisk && (result.socialDownload || (dimensions && !failure)) && <a className={styles.primary} href={local.src} download={local.name}
          onClick={() => recordToolEvent(VIDEO_ID, "result_downloaded")}><Download />Download</a>}
      </div>}
    </> : <iframe src={source!.embed} title={source!.platform + " player"} allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
  </div>;
}
