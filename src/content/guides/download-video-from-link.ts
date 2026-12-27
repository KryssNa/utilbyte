import { socialDownloadsEnabled } from "../../lib/video/config";
import type { Guide } from "./types";

export const downloadVideoFromLinkGuide: Guide = {
  slug: "download-video-from-link",
  title: "How to download a video from a link",
  metaTitle: "How to download a video from a link",
  metaDescription: "Tell a direct video link from a public post, save a file you have permission to download and troubleshoot browser restrictions.",
  keywords: [...(socialDownloadsEnabled ? ["download a YouTube Short", "save a TikTok", "Instagram Reel", "video Pin"] : []), "download video from link", "direct MP4 link", "video player", "TeraBox share"],
  published: "2026-12-27",
  readingMinutes: 2,
  summary: "A link can open a video file, a social post or a shared folder. Find the right way to save your video for each kind of link.",
  intro: [
    "Open the link in a new tab. If you see a caption, comments or a file list, you have a share page. If the video opens by itself, try the direct file steps first. Only save videos you own or have permission to download.",
  ],
  sections: [
    {
      heading: "Save a direct video file",
      body: [
        "Paste a complete HTTPS link into Video Downloader & Player. Leave Save automatically on to download and play the video. To check the clip first, turn it off, choose Load video and then select Download below the player.",
        "The browser can fetch MP4, WebM, MOV and Ogg videos up to 250 MB when the host allows access from UtilByte. Try this six-second silent clip.",
        { label: "Sample video link", code: "https://utilbyte.app/utilbyte-waves.mp4" },
      ],
      sampleVideo: { src: "/utilbyte-waves.mp4", poster: "/utilbyte-waves.webp", label: "Sample video of flowing purple waves" },
    },
    {
      heading: "Open a public post or share",
      body: [
        socialDownloadsEnabled
          ? "Copy the link to one public video, Short, Reel or video Pin. Paste it into Video Downloader & Player and choose Download & play. When the source allows a download, UtilByte prepares one MP4 with any available audio. Keep the page open while it loads."
          : "Paste a link to one public video. If the host lets your browser read the page and access a public video file, you can preview and save it. Some social posts only play in an embedded player. Private and protected posts are unsupported.",
      ],
      table: {
        columns: ["Link", "What to try"],
        rows: [
          ["YouTube", socialDownloadsEnabled ? "Use the Share link for a video or Short. Private uploads and live streams are unsupported." : "For your own upload, use the download option in YouTube Studio."],
          ["TikTok or Instagram", socialDownloadsEnabled ? "Use a single video post. TikTok creators can turn off downloads. Sign-in and private posts are unsupported." : "Open the full post and check the Share menu for a save or download option."],
          ["Pinterest", socialDownloadsEnabled ? "Copy a video Pin link. Boards and Pins linking to another site won’t download." : "Open the video Pin and check the original source for a file."],
          ["Telegram", "Open the public message and check the original source for a file."],
          ["PeerTube", "Paste a public video page. The creator must have enabled downloads."],
          ["TeraBox", "Open the share, download the file there and select it in the player. A direct video link can also work."],
        ],
      },
      callout: {
        tone: "info",
        text: socialDownloadsEnabled
          ? "UtilByte sends supported social links to its own server to prepare the MP4. Temporary files are deleted after transfer. Direct video files open in your browser."
          : "To check a page for video files, your browser loads code from UtilByte and contacts the source directly. No third-party download service handles your link.",
      },
    },
    {
      heading: "If the video plays in a tab but won’t save",
      body: [
        "A host can let you watch a file in its own tab while blocking another site from reading it. This browser rule is called cross-origin resource sharing (CORS). Try the host’s download button or ask the owner for a direct link that allows access from UtilByte.",
        "If the link has expired, copy a fresh one from the source. Keep any access links private. Direct file hosts and embedded players receive requests from your device.",
      ],
    },
  ],
  relatedTools: [
    { label: "Video Downloader & Player", href: "/video-tools/video-downloader", description: "Open a video link or play a saved file." },
    { label: "Video Compressor", href: "/video-tools/compress-video", description: "Make a smaller copy of the saved video." },
  ],
  relatedGuides: ["browser-vs-upload-privacy"],
};
