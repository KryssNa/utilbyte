import { useEffect, useRef } from "react";
import { ArrowDownToLine, AudioLines, Play } from "lucide-react";
import { formatFileSize } from "@/lib/utils";
import type { Transfer } from "./useVideoDownload";
import styles from "./VideoDownloader.module.css";

// Two matching periods keep the wave continuous as it moves through the frame.
const waves = Array.from({ length: 11 }, (_, index) => {
  const offset = index - 5;
  const a = 26 + offset * 3;
  const b = 26 - offset * 3;
  const cycle = `c45 ${-a} 45 ${-a} 90 0 s45 ${b} 90 0 45 ${-b} 90 0 45 ${a} 90 0 `;
  return `M0 ${40 + offset} ` + cycle.repeat(2);
});

export function VideoWave({ audio, loading }: { audio?: boolean; loading?: boolean }) {
  const Icon = audio ? AudioLines : loading ? Play : ArrowDownToLine;
  return <div aria-hidden="true" className={styles.wave}>
    <svg className={styles.waveTrack} viewBox="0 0 720 80" fill="none" preserveAspectRatio="none">
      {waves.map((path, index) => <path key={index} d={path} stroke="currentColor" />)}
    </svg>
    <span><Icon /></span>
  </div>;
}

export function VideoProcessing({ transfer }: { transfer: Transfer }) {
  const { label, size, total, audio } = transfer;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = panel.current;
    // Reveal an off-screen job once. Byte updates must never pull the reader back.
    if (!audio && card && card.getBoundingClientRect().bottom > window.innerHeight) {
      card.scrollIntoView({ block: "nearest" });
    }
  }, [audio]);
  const fraction = transfer.fraction ?? (size && total ? Math.min(size / total, 1) : undefined);
  const detail = audio ? "Your files stay on this device." : size
    ? formatFileSize(size) + (total ? " of " + formatFileSize(total) : "")
    : "This may take a minute.";
  return <div ref={panel} className={styles.transfer}>
    <VideoWave audio={audio} />
    <div className={styles.transferText}>
      <p role="status" className="font-medium">{label}</p>
      <p className={styles.note}>{detail}{fraction !== undefined && " · " + Math.floor(fraction * 100) + "%"}</p>
    </div>
    <div className={styles.meter}>
      {fraction !== undefined && <progress max={1} value={fraction} aria-label={audio ? "Audio progress" : "Download progress"} />}
    </div>
  </div>;
}
