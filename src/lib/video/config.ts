// The provider only receives a canonical post URL. Direct files never use this service.
export function socialService(origin = process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN) {
  if (origin === "same-origin") return "/api/video/download";
  if (origin === "https://video.utilbyte.app" || origin === "https://utilbyte-video.onrender.com") {
    return origin + "/api/video/download";
  }
  return undefined;
}

export const socialDownloadsEnabled = Boolean(socialService());
