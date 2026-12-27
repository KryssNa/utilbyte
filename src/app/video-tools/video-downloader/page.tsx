import { socialDownloadsEnabled } from "@/lib/video/config";
import { createToolMetadata } from "@/lib/tool-metadata";
import VideoDownloader from "@/components/tools/video/VideoDownloader";

export const metadata = createToolMetadata("/video-tools/video-downloader", {
  title: "Free Video Downloader & Player for Video Links",
  description: socialDownloadsEnabled
    ? "Download supported public YouTube, TikTok, Instagram and Pinterest videos as MP4 files. Paste a link to play and save a video without installing an app."
    : "Download MP4 and WebM files from direct links, play local videos and preview public YouTube, TikTok, Instagram, Pinterest and Telegram posts in one place.",
  keywords: [...(socialDownloadsEnabled ? ["download YouTube video", "TikTok video downloader", "Instagram Reel downloader", "Pinterest video downloader"] : []), "video downloader", "download video from link", "online video player", "MP4 downloader", "play video from URL", "WebM player", "public video links"],
});

export default function VideoDownloaderPage() {
  return <VideoDownloader />;
}
