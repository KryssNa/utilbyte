import { withPageMetadata } from "@/lib/page-metadata";
import ToolCategoryPage from "@/components/shared/ToolCategoryPage";
import type { Metadata } from "next";

export const metadata: Metadata = withPageMetadata("/video-tools", {
  title: "Video Tools - Download, Play and Compress Video",
  description:
    "Play videos and download files from supported links. Compress video, extract audio and create GIFs locally in your browser.",
  alternates: { canonical: "/video-tools" },
});

export default function VideoToolsCategoryPage() {
  return (
    <ToolCategoryPage
      categoryTitle="Video"
      badgeLabel="Video Tools"
      heading="All Video Tools"
      description="Play and convert local files in your browser. Paste a link to preview or download a video."
      accentClassName="border-orange-500/30 bg-orange-500/10 text-orange-400"
    />
  );
}
