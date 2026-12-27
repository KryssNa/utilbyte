export type VideoLink = {
  platform: string;
  url: string;
  kind: "file" | "post" | "archive" | "commons" | "peertube";
  embed?: string;
  portrait?: boolean;
  id?: string;
  help?: string;
};

export const VIDEO_TOOL = "/video-tools/video-downloader";
export const VIDEO_ID = "video-video-downloader";
export const VIDEO_LIMIT = 250 * 1024 * 1024;

const youtube = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be", "www.youtube-nocookie.com", "youtube-nocookie.com"]);
const pinDomain = /^(?:(?:www|[a-z]{2})\.)?pinterest\.(?:com|ca|es|fr|de|it|pt|ch|jp|at|cl|nz|se|dk|ph|ru|co\.uk|com\.au|com\.mx|com\.br|co\.kr|co\.in)$/;
const teraDomain = /^(?:(?:www|m|dm|d)\.)?(?:(?:1024)?terabox(?:app|link)?\.com|terabox\.app|terabox\.link|terasharelink\.com|terafbox\.com|teraboxshare\.com|freeterabox\.com|tibibox\.com|dubox\.com)$/i;
const token = /^[a-zA-Z0-9_-]{1,164}$/;
const singlePost = "Paste a link to one public video. Profiles, playlists and private posts aren’t supported.";

export function videoUrl(value: string): URL {
  const raw = value.trim();
  if (!raw || raw.length > 4096 || raw.startsWith("/") || (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https:\/\/[^/]/i.test(raw)) || /[\s\\\u0000-\u001f\u007f]/.test(raw)) {
    throw new Error("Paste one complete video link.");
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
  } catch {
    throw new Error("Check the link and try again.");
  }
  const host = url.hostname;
  if (url.protocol !== "https:" || url.username || url.password || url.port || !host.includes(".")
    || !/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host) || host.includes("..")
    || /(?:^|\.)(?:local|localhost|internal|onion|invalid|test|example|arpa|lan|home)$/.test(host)
    || host === "metadata.google.internal") {
    throw new Error("Use a public HTTPS link without a password or custom port.");
  }
  url.hash = "";
  return url;
}

/** Only construct frames from a known origin and a validated post ID. Never render supplied HTML. */
export function parseVideoLink(input: string): VideoLink {
  const url = videoUrl(input);
  const { hostname: host, pathname: path, searchParams } = url;
  const bare = host.replace(/^(?:www|m)\./, "");
  const file = (platform = "Direct video"): VideoLink => ({ kind: "file", platform, url: url.href });
  const post = (platform: string, link: string, embed?: string, portrait = false, help?: string): VideoLink =>
    ({ kind: "post", platform, url: link, embed, portrait, help });
  if (youtube.has(host)) {
    const id = bare === "youtu.be" ? path.slice(1).replace(/\/$/, "")
      : path === "/watch" ? searchParams.get("v") : /^\/(?:embed|shorts|live|v)\/([\w-]+)\/?$/.exec(path)?.[1];
    if (!id || !/^[\w-]{11}$/.test(id) || (path === "/watch" && searchParams.getAll("v").length !== 1)) throw new Error(singlePost);
    const start = /^(?:(\d{1,3})h)?(?:(\d{1,3})m)?(?:(\d{1,6})s?)?$/.exec(searchParams.get("t") || searchParams.get("start") || "");
    const seconds = start ? Number(start[1] || 0) * 3600 + Number(start[2] || 0) * 60 + Number(start[3] || 0) : 0;
    return post("YouTube", "https://www.youtube.com/watch?v=" + id,
      `https://www.youtube-nocookie.com/embed/${id}?playsinline=1${seconds ? "&start=" + seconds : ""}`,
      path.startsWith("/shorts/"), "You can also download your own uploads in YouTube Studio.");
  }
  if (bare === "tiktok.com" || host === "vm.tiktok.com" || host === "vt.tiktok.com") {
    const match = /^\/(?:@[\w.-]+\/video|player\/v1|embed\/v2|share\/video|v)\/(\d{8,24})(?:\.html)?\/?$/.exec(path);
    if (match) return post("TikTok", "https://www.tiktok.com" + (path.startsWith("/@") ? path : "/share/video/" + match[1]), "https://www.tiktok.com/player/v1/" + match[1] + "?autoplay=0", true,
      "In TikTok, look for Save video under Share. Creators can turn downloads off.");
    if (/^\/t\/[\w-]+\/?$/.test(path) || (/^(?:vm|vt)\./.test(host) && /^\/[\w-]+\/?$/.test(path))) {
      return post("TikTok", url.origin + path, undefined, true, "For an inline preview, open this short link and paste the full TikTok video address.");
    }
    throw new Error(singlePost);
  }
  if (bare === "instagram.com" || bare === "instagr.am") {
    const share = /^\/share\/((?:(?:reels?|p|tv)\/)?[\w-]{5,64})\/?$/.exec(path);
    if (share) return post("Instagram", "https://www.instagram.com/share/" + share[1], undefined, true,
      "If Instagram won’t open the share, open the original post and copy its Reel or post link.");
    const match = /^\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]{5,64})(?:\/embed)?\/?$/.exec(path);
    if (!match) throw new Error(singlePost);
    const link = "https://www.instagram.com/" + (match[1] === "reels" ? "reel" : match[1]) + "/" + match[2] + "/";
    return post("Instagram", link, link + "embed/", true, "Only public, embeddable posts can play here. Look for Download in the Reel’s Share menu.");
  }
  if (pinDomain.test(host) || bare === "pin.it") {
    if (bare === "pin.it" && /^\/[\w-]{3,64}\/?$/.test(path)) {
      return post("Pinterest", url.origin + path, undefined, true, "For an inline preview, paste the full address of the video Pin.");
    }
    const id = /^\/pin\/(?:[^/]*--)?(\d{5,25})\/?$/.exec(path)?.[1];
    if (!id) throw new Error(singlePost);
    return post("Pinterest", "https://www.pinterest.com/pin/" + id + "/", "https://assets.pinterest.com/ext/embed.html?id=" + id, true,
      "A Pin can link to the original video. Check the creator’s site for a downloadable file.");
  }
  if (bare === "t.me" || bare === "telegram.me") {
    const match = /^\/(?:s\/)?([A-Za-z]\w{3,31})\/([1-9]\d{0,12})\/?$/.exec(path);
    if (!match) throw new Error("Use a public Telegram message link, such as t.me/channel/123.");
    const link = `https://t.me/${match[1]}/${match[2]}`;
    return post("Telegram", link, link + "?embed=1&mode=tme", true,
      "Use a public post with one video. Private channels and protected posts aren’t supported.");
  }
  if (teraDomain.test(host)) {
    if (/^\/file\//.test(path) || /\.(?:mp4|webm|mov|m4v)$/i.test(path)) return file("TeraBox");
    const code = /^\/s\/([\w-]+)\/?$/.exec(path)?.[1] || (/^\/shar(?:e|ing)\/link\/?$/.test(path) && searchParams.get("surl"));
    if (!code || !token.test(code)) throw new Error("Paste a TeraBox share link or a direct video file.");
    return post("TeraBox", url.origin + path + (path.startsWith("/s/") ? "" : "?surl=" + code), undefined, false,
      "Open the share and choose Download. You can play the saved file here, or paste a direct TeraBox file link.");
  }
  if (bare === "vimeo.com" || host === "player.vimeo.com") {
    if (path.includes("/external/") || path.includes("/download/") || /\.(?:mp4|webm)$/i.test(path)) return file("Vimeo");
    const match = /^\/(?:video\/)?(\d{1,14})(?:\/(\w{6,32}))?\/?$/.exec(path);
    if (!match) throw new Error(singlePost);
    const key = match[2] || searchParams.get("h");
    const hash = key && token.test(key) ? key : "";
    return post("Vimeo", "https://vimeo.com/" + match[1] + (hash ? "/" + hash : ""),
      "https://player.vimeo.com/video/" + match[1] + (hash ? "?h=" + hash : ""));
  }
  if (bare === "dailymotion.com" || bare === "dai.ly") {
    const id = (bare === "dai.ly" ? /^\/([a-z0-9]+)\/?$/i : /^\/(?:embed\/)?video\/([a-z0-9]+)(?:_[^/]*)?\/?$/i).exec(path)?.[1];
    if (!id) throw new Error(singlePost);
    return post("Dailymotion", "https://www.dailymotion.com/video/" + id, "https://www.dailymotion.com/embed/video/" + id);
  }
  if (bare === "x.com" || bare === "twitter.com") {
    const match = /^\/(\w{1,15})\/status\/(\d{5,25})(?:\/video\/\d+)?\/?$/.exec(path);
    if (!match) throw new Error(singlePost);
    return post("X", `https://x.com/${match[1]}/status/${match[2]}`,
      "https://platform.twitter.com/embed/Tweet.html?id=" + match[2] + "&dnt=true", true);
  }
  if (bare === "reddit.com" || bare === "redd.it") {
    if (!/^\/(?:r\/[\w]+\/)?comments\/[a-z0-9]+(?:\/|$)/i.test(path) && !(bare === "redd.it" && /^\/[a-z0-9]+\/?$/i.test(path))) throw new Error(singlePost);
    return post("Reddit", url.origin + path);
  }
  const peer = /^\/(?:videos\/(?:watch|embed)|w)\/([a-zA-Z0-9]{22}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\/?$/i.exec(path);
  if (peer) {
    // PeerTube is federated. Request only the public JSON API, never frame an arbitrary host.
    return { kind: "peertube", platform: "PeerTube", id: peer[1], url: url.origin + path };
  }
  if (bare === "dropbox.com" && /^\/(?:s|scl\/fi)\//.test(path)) {
    url.searchParams.delete("dl");
    url.searchParams.set("raw", "1");
    return file("Dropbox");
  }
  if (bare === "archive.org" && path.startsWith("/details/")) {
    const id = /^\/details\/([A-Za-z0-9_.-]{1,160})\/?$/.exec(path)?.[1];
    if (!id) throw new Error("Paste an Internet Archive item or file link.");
    return { ...file("Internet Archive"), kind: "archive", id, url: url.origin + path };
  }
  if (host === "commons.wikimedia.org" && path.startsWith("/wiki/File:")) {
    return { ...file("Wikimedia Commons"), kind: "commons", id: path.slice(6) };
  }
  if (/\.(?:m3u8|mpd)(?:$|\/)/i.test(path)) throw new Error("This is a streaming playlist. Use a direct MP4 or WebM file instead.");
  return file();
}
