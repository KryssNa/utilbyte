"use client";

import { socialDownloadsEnabled } from "@/lib/video/config";
import { useRef, useState } from "react";
import { ArrowUpRight, Clipboard, Download, FileVideo, Link2, Play, X } from "lucide-react";
import ToolLayout from "@/components/shared/ToolLayout";
import { VideoPlayer } from "./VideoPlayer";
import { VideoProcessing } from "./VideoProcessing";
import { socialEndpoint } from "@/lib/video/social";
import { parseVideoLink, type VideoLink } from "@/lib/video/source";
import { playerOnly, useVideoDownload } from "./useVideoDownload";
import styles from "./VideoDownloader.module.css";

const questions = [
  { question: "Which video links can I download?", answer: "Use a direct HTTPS link to an MP4, WebM, MOV or Ogg video up to 250 MB. The host must allow your browser to read the file. You can also try public Internet Archive items, Wikimedia Commons videos, PeerTube posts that allow downloads and pages that share a video file with your browser." },
  { question: "Can I save YouTube, TikTok, Instagram and Pinterest videos?", answer: socialDownloadsEnabled ? "Paste a link to one public video, Short, Reel or Pin. UtilByte prepares an MP4 when a download is available. TikTok creators can turn off downloads. Private posts, live streams and protected media aren’t supported." : "YouTube links open in the player. For TikTok, Instagram and Pinterest, a download depends on whether the source shares a video file directly with your browser." },
  { question: "How do Telegram and TeraBox links work?", answer: "Public Telegram messages can open in an embedded player. For TeraBox, paste a direct video file link. If you have a shared folder or a page that requires sign-in, download the video there and choose Open file here." },
  { question: "Why is the video silent?", answer: "UtilByte keeps available original audio. If the browser starts muted, select Turn on sound. A Reel with licensed music can arrive without an audio track. Choose Add audio below the video to use your own recording or the audio from an MP4. Files up to 64 MB are combined with the video on your device." },
  { question: "Where does the video go?", answer: "Your browser saves the file to its downloads folder or asks where to put it. If automatic saving is blocked, choose Download below the player. Local files stay on this device. For supported social downloads, UtilByte deletes its temporary copy after the transfer. No installation or account is needed." },
];

function provider(input: string): VideoLink | undefined {
  try { return parseVideoLink(input); } catch { return undefined; }
}

export default function VideoDownloader() {
  const engine = useVideoDownload();
  const { result, progress, error } = engine;
  const [link, setLink] = useState("");
  const [autoSave, setAutoSave] = useState(true);
  const [pasteHelp, setPasteHelp] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [readingClipboard, setReadingClipboard] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const editVersion = useRef(0);
  const parsed = link ? provider(link) : undefined;
  const source = result?.source;
  const postOnly = parsed && playerOnly(parsed);
  const socialDownload = parsed && socialEndpoint(parsed);
  const busy = Boolean(progress);
  const label = postOnly ? (parsed.embed ? "Play video" : "Check link")
    : parsed?.kind === "post" && !socialDownload ? (autoSave ? "Check & play" : "Load video")
    : autoSave ? "Download & play" : "Load video";

  function update(value: string) {
    editVersion.current++;
    setLink(value);
    setPasteHelp(false);
    engine.clear();
  }
  function openFile(file?: File) {
    if (!file || busy) return;
    update("");
    void engine.load(file);
  }
  async function paste() {
    const version = editVersion.current;
    setReadingClipboard(true);
    try {
      const text = await navigator.clipboard.readText();
      if (editVersion.current !== version || input.current?.value) return;
      if (text) update(text.trim());
      else setPasteHelp(true);
    } catch {
      if (editVersion.current !== version) return;
      setPasteHelp(true);
    }
    finally { setReadingClipboard(false); }
    input.current?.focus();
  }

  return <ToolLayout title="Video Downloader & Player" category="video" categoryLabel="Video tools" icon={FileVideo}
    description={socialDownloadsEnabled ? "Paste a public video link to download an MP4 and play it here." : "Paste a link to play a video and save a copy when the source allows it."}
    isWorking={busy} hasDraft={false} faqs={questions}
    relatedTools={[
      { title: "Video Compressor", description: "Reduce the file size", href: "/video-tools/compress-video", category: "video" },
      { title: "Video to GIF", description: "Turn a clip into a GIF", href: "/video-tools/video-to-gif", category: "video" },
      { title: "Video to Audio", description: "Extract the audio", href: "/video-tools/video-to-audio", category: "video" },
    ]}>
    <div className={styles.workspace} data-clarity-mask="true" data-dragging={dragging}
      onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); if (!busy) setDragging(true); } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => {
        if (event.dataTransfer.files.length) { event.preventDefault(); openFile(event.dataTransfer.files[0]); }
        setDragging(false);
      }}>
      <form className={styles.form} onSubmit={event => {
        event.preventDefault();
        if (!busy && link.trim()) void engine.load(link, autoSave);
      }}>
        <div className={styles.header}>
          <label className="font-medium" htmlFor="video-link">Video link</label>
          <button type="button" disabled={busy} className={styles.textButton} onClick={() => picker.current?.click()}><FileVideo />Open file</button>
          <input hidden type="file" accept="video/mp4,video/webm,video/quicktime,video/ogg,.m4v,.ogv" ref={picker}
            aria-label="Choose a local video" onChange={event => { openFile(event.target.files?.[0]); event.target.value = ""; }} />
        </div>
        <div className={styles.controls}>
          <div className={styles.input}>
            <Link2 aria-hidden="true" />
            <input ref={input} id="video-link" type="text" inputMode="url" spellCheck={false} autoComplete="off" autoCapitalize="none"
              placeholder="Paste a video link" aria-describedby={socialDownload ? "link-hint video-processing" : "link-hint"} value={link} disabled={busy}
              onChange={event => update(event.target.value)} />
            {link ? <button type="button" className={styles.textButton} aria-label="Clear link" disabled={busy}
              onClick={() => { update(""); input.current?.focus(); }}><X /></button> :
              <button type="button" disabled={busy || readingClipboard} className={styles.textButton} onClick={paste}><Clipboard />Paste</button>}
          </div>
          {busy ? <button key="cancel" type="button" className={styles.secondary} onClick={event => {
            event.preventDefault();
            engine.cancel();
          }}><X />Cancel</button> :
            <button key="submit" type="submit" className={styles.primary} disabled={!link.trim()}>
              {postOnly || !autoSave ? <Play /> : <Download />}{label}
            </button>}
        </div>
        <div className={styles.options}>
          <label className={styles.auto}><input type="checkbox" checked={autoSave && !postOnly} onChange={event => setAutoSave(event.target.checked)}
            disabled={busy || postOnly} />Save automatically</label>
          <p id="link-hint" className={styles.note}>{pasteHelp ? "Paste directly into the link field." :
            postOnly ? parsed.platform + " · " + (parsed.embed ? "Embedded player" : "Share page") :
            parsed?.kind === "post" && !socialDownload ? parsed.platform + " · Saves when allowed" :
            parsed ? parsed.platform + " · Up to 250 MB" : "MP4, WebM, MOV or Ogg · Up to 250 MB"}</p>
        </div>
        {socialDownload && <p id="video-processing" className={styles.note}>
          UtilByte prepares the MP4 on its server and deletes it after transfer.
          {parsed.platform === "Instagram" && " Reels with licensed music save without sound. You can add your own audio."}
        </p>}
      </form>

      {error && <div className={styles.error} role="alert">{error}</div>}
      {progress && !progress.audio && <VideoProcessing transfer={progress} />}
      {!result && !busy && !error && <div className={styles.empty}>
        <button type="button" className={styles.sample} aria-label="Play sample video" onClick={() => { update(""); void engine.load(null); }}>
          <span className={styles.play}><Play fill="currentColor" /></span>
          <span className={styles.caption}>Try a sample <span>0:06</span></span>
        </button>
        <div className={styles.intro}>
          <h2 className="text-base font-semibold">{socialDownloadsEnabled ? "Download from a public post" : "Open a public video"}</h2>
          <p className={styles.note}>{socialDownloadsEnabled ? "Paste a YouTube video or Short, TikTok, Instagram Reel or Pinterest video Pin." : "YouTube, TikTok, Instagram, Pinterest, Telegram, Vimeo and more."}</p>
          <p className={styles.note}>{socialDownloadsEnabled ? "Turn off Save automatically to preview first. Some posts only allow playback." : "Save videos automatically when the source allows it. Some posts are playback only."}</p>
        </div>
      </div>}
      {result && <div className={styles.output}>
        {source && <div className={styles.header}>
          <strong>{source.platform}</strong>
          <a className={styles.textButton} href={source.url} target="_blank" rel="noreferrer noopener">Open source<ArrowUpRight /></a>
        </div>}
        <VideoPlayer key={result.local?.src || source?.url} result={result} onSave={engine.save}
          editing={progress?.audio ? progress : undefined} onAudio={file => void engine.addAudio(file, autoSave)} />
        {source && !result.local && <div className={styles.advice}>
          {result.previewOnly && <p role="status" className={styles.note}>{source.embed
            ? "This post is available for preview only. The source didn’t share a downloadable file."
            : "This source didn’t share a file. Open the original post to check download options."}</p>}
          {source.help && <p className={styles.note}>{source.help}</p>}
          {source.platform === "YouTube" && <a className={styles.textButton} href="https://studio.youtube.com/" target="_blank" rel="noreferrer noopener">YouTube Studio<ArrowUpRight /></a>}
        </div>}
        {!source && <button type="button" disabled={busy} className={styles.textButton} onClick={engine.clear}><X />Close video</button>}
      </div>}

      <p className={styles.note}>Only download videos you own or have permission to save.</p>
    </div>
  </ToolLayout>;
}
