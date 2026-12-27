import assert from "node:assert/strict";
import test from "node:test";
import { socialDownloadsEnabled } from "../src/lib/video/config";
import { catalog } from "../src/lib/tool-catalog";
import { searchTools } from "../src/lib/tool-search";
import { parseVideoLink, VIDEO_ID, VIDEO_LIMIT, VIDEO_TOOL } from "../src/lib/video/source";
import { detectVideo, downloadLink, readVideo, resolveFile, videoName } from "../src/lib/video/download";

const signal = new AbortController().signal;
const mp4 = Buffer.from("000000186674797069736f6d0000000069736f6d6d703431", "hex");
const youtube = "https://www.youtube.com/watch?v=Ab_12-34567";

test("the downloader is discoverable as a network tool", () => {
  const tool = searchTools(catalog, "video downloader")[0];
  assert.equal(tool.href, "/video-tools/video-downloader");
  assert.equal(tool.href, VIDEO_TOOL);
  assert.equal(tool.id, VIDEO_ID);
  assert.equal(tool.processingMode, socialDownloadsEnabled ? "proxied-network" : "direct-network");
});

test("YouTube variants keep the playback offset only in the privacy-enhanced embed", () => {
  for (const input of [youtube + "&t=1h2m3s&list=abc", "youtu.be/Ab_12-34567?t=3723",
    "m.youtube.com/shorts/Ab_12-34567?start=3723", "www.youtube-nocookie.com/embed/Ab_12-34567?t=3723s"]) {
    const post = parseVideoLink(input);
    assert.equal(post.url, youtube);
    assert.equal(post.portrait, input.includes("/shorts/"));
    assert.equal(post.embed, "https://www.youtube-nocookie.com/embed/Ab_12-34567?playsinline=1&start=3723");
  }
});

test("public posts build official player URLs without copying tracking or playback options", () => {
  for (const [input, canonical, player] of [
    ["www.tiktok.com/@author/video/123456789?autoplay=1", "www.tiktok.com/@author/video/123456789", "www.tiktok.com/player/v1/123456789?autoplay=0"],
    ["instagr.am/user/reels/Test_12/?igsh=abc", "www.instagram.com/reel/Test_12/", "www.instagram.com/reel/Test_12/embed/"],
    ["uk.pinterest.com/pin/some-title--1234567/?share=1", "www.pinterest.com/pin/1234567/", "assets.pinterest.com/ext/embed.html?id=1234567"],
    ["telegram.me/s/channel/123?single", "t.me/channel/123", "t.me/channel/123?embed=1&mode=tme"],
    ["player.vimeo.com/video/123456?h=abc123&autoplay=1", "vimeo.com/123456/abc123", "player.vimeo.com/video/123456?h=abc123"],
  ]) {
    const post = parseVideoLink(input);
    assert.equal(post.kind, "post");
    assert.equal(post.url, "https://" + canonical);
    assert.equal(post.embed, "https://" + player);
  }
});

test("short links and TeraBox shares remain posts without invented embeds", async () => {
  for (const address of ["vm.tiktok.com/Abc12/", "www.tiktok.com/t/Abc12", "pin.it/ABC12",
    "www.terabox.com/s/1abc", "1024terabox.com/sharing/link?surl=ABC_12"]) {
    const post = parseVideoLink(address + (address.includes("?") ? "&" : "?") + "ref=tracking");
    assert.equal(post.url, "https://" + address);
    assert.equal(post.embed, undefined);
    await assert.rejects(resolveFile(post, signal), /post/i);
  }
});

test("file links preserve access parameters and Dropbox requests the raw file", async () => {
  for (const address of ["cdn.example.org/a.MP4?sig=abc%2B123", "terabox.com/file/abc?key=1", "vimeo.com/download/movie.webm"]) {
    const file = parseVideoLink("  " + address + "#fragment  ");
    assert.equal(file.kind, "file");
    assert.equal(await resolveFile(file, signal), "https://" + address);
  }
  assert.equal(parseVideoLink("dropbox.com/scl/fi/123/a.mp4?dl=0&rlkey=abc").url,
    "https://dropbox.com/scl/fi/123/a.mp4?rlkey=abc&raw=1");
});

test("malformed, non-public, playlist and unsupported post links are rejected", () => {
  for (const input of ["", "https://", "https:example.org", "//example.org", "a b", "http://example.org", "file:///clip.mp4", "javascript:alert(1)",
    "https://user:password@example.org", "https://example.org:8443", "localhost", "127.0.0.1", "https://[::1]/",
    "192.168.1.1", "metadata.google.internal", "files.local", "cdn.example.org/list.m3u8?key=1", "cdn.example.org/a.mpd",
    "youtube.com/playlist?list=1", "youtu.be/short", "tiktok.com/@user", "instagram.com/user/", "t.me/c/123/456",
    "terabox.com/share/link?surl=bad%26code", "pinterest.com/board/", "vimeo.com/channels/abc"]) {
    assert.throws(() => parseVideoLink(input), Error, input);
  }
});

test("lookalike hosts cannot supply platform players", () => {
  for (const address of ["youtube.com.example.org/watch?v=Ab_12-34567", "fakeinstagram.com/p/Abcd12/", "t.me.example.org/channel/123"]) {
    const link = parseVideoLink(address);
    assert.equal(link.platform, "Direct video");
    assert.equal(link.embed, undefined);
  }
});

test("container signatures determine the saved format even across stream chunks", async () => {
  assert.equal(detectVideo(Buffer.from("\x1a\x45\xdf\xa3\x42\x82\x84webm", "latin1")), "webm");
  assert.equal(detectVideo(Buffer.from("OggS\0\0\0\0theora\0\0")), "ogv");
  assert.equal(detectVideo(Buffer.from("\0\0\0\x10ftypqt  \0\0\0\0")), "mov");
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(mp4.subarray(0, 6));
      controller.enqueue(mp4.subarray(6));
      controller.close();
    },
  });
  const progress: number[][] = [];
  const video = await readVideo(new Response(body, { headers: { "Content-Length": String(mp4.length) } }),
    "../clip.webm", (bytes, total) => progress.push([bytes, total!]));
  assert.deepEqual(progress, [[6, mp4.length], [mp4.length, mp4.length]]);
  assert.equal(video.name, "clip.mp4");
  assert.equal(video.blob.type, "video/mp4");
  assert.deepEqual(Buffer.from(await video.blob.arrayBuffer()), mp4);
});

test("filenames remove paths, reserved names, control characters and mismatched extensions", () => {
  assert.equal(videoName("../Café\u202e\nScene.exe", "webm"), "Café Scene.webm");
  for (const name of ["...", "COM1.mp4", "aux", "ＮＵＬ.txt"]) assert.equal(videoName(name, "mov"), "video.mov");
  assert.equal(videoName("x".repeat(120), "ogv"), "x".repeat(96) + ".ogv");
});

test("rejects HTML disguised as video, conflicting MIME, partial transfers and truncated bodies", async () => {
  for (const junk of ["abcdwide fake video", "abcdmoov fake video", "abcdftypisom malicious content"]) {
    assert.throws(() => detectVideo(Buffer.from(junk)), /video file/);
  }
  const html = Buffer.from("<html>Login required</html>");
  for (const response of [
    new Response(html, { headers: { "Content-Type": "video/mp4" } }),
    new Response(mp4, { headers: { "Content-Type": "text/html" } }),
    new Response(mp4, { status: 206 }),
    new Response(mp4, { status: 403 }),
  ]) await assert.rejects(readVideo(response, "a.mp4", () => {}), /video file/);
  await assert.rejects(readVideo(new Response(mp4, { headers: { "Content-Length": "100" } }), "a", () => {}), /ended early/);
});

test("oversized downloads cancel before reading a declared excess or buffering a streamed excess", async () => {
  // Reuse a single block to cross the limit without allocating a 250 MiB file.
  const block = new Uint8Array(1024 * 1024);
  block.set(mp4);
  for (const declared of [true, false]) {
    let cancelled = false;
    let accepted = 0;
    const body = new ReadableStream({
      pull(controller) { controller.enqueue(block); },
      cancel() { cancelled = true; },
    });
    const response = new Response(body, declared ? { headers: { "Content-Length": String(VIDEO_LIMIT + 1) } } : {});
    await assert.rejects(readVideo(response, "clip", bytes => { accepted = bytes; }), /exceeds 250 MB/);
    assert.equal(accepted, declared ? 0 : VIDEO_LIMIT);
    assert.ok(cancelled);
  }
});

test("Archive metadata selects a public, bounded MP4 and encodes its filename", async t => {
  const link = parseVideoLink("archive.org/details/sample?ref=123");
  const result = [{ name: "private.mp4", private: true }, { name: "huge.mp4", size: String(VIDEO_LIMIT + 1) }, { name: "../path.mp4" }];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://archive.org/metadata/sample/files");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.signal, signal);
    return Response.json({ result });
  });
  await assert.rejects(resolveFile(link, signal), /No public video/);
  result.push({ name: "other.webm", size: "12" }, { name: "movie #1.mp4", size: String(VIDEO_LIMIT) });
  assert.equal(await resolveFile(link, signal), "https://archive.org/download/sample/movie%20%231.mp4");
});

test("Commons accepts only the official upload host in metadata", async t => {
  const link = parseVideoLink("commons.wikimedia.org/wiki/File:Demo%20video.webm");
  let url = "https://upload.wikimedia.org.example.org/file.webm";
  t.mock.method(globalThis, "fetch", async (endpoint: string) => {
    assert.equal(new URL(endpoint).searchParams.get("titles"), "File:Demo video.webm");
    return Response.json({ query: { pages: [{ imageinfo: [{ url }] }] } });
  });
  await assert.rejects(resolveFile(link, signal), /Wikimedia Commons/);
  url = "https://upload.wikimedia.org/file.webm";
  assert.equal(await resolveFile(link, signal), url);
});

test("PeerTube recognizes public IDs on multiple hosts without framing a supplied origin", () => {
  for (const [host, id, path] of [
    ["peertube.tv", "jRCQmzDf6BCD8vnVHTWPUY", "w"],
    ["framatube.org", "d8943b2d-8280-497b-85ec-bc282ec2afdc", "videos/watch"],
    ["video.example.org", "d8943b2d-8280-497b-85ec-bc282ec2afdc", "videos/embed"],
  ]) {
    const link = parseVideoLink(host + "/" + path + "/" + id + "?tracking=ignore");
    assert.deepEqual(link, { kind: "peertube", platform: "PeerTube", id, url: "https://" + host + "/" + path + "/" + id });
  }
});

test("direct videos bypass the page runtime and send no credentials or referrer", async t => {
  const link = parseVideoLink("https://media.example.org/presentation.mp4");
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, link.url);
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.signal, signal);
    return new Response(mp4, { headers: { "Content-Type": "video/mp4" } });
  });
  const video = await downloadLink(link, signal, () => {}, () => assert.fail("Unexpected worker"));
  assert.equal(video.name, "presentation.mp4");
  assert.deepEqual(Buffer.from(await video.blob.arrayBuffer()), mp4);
});

test("no worker for non-video, restricted or oversized pages and fake MP4s", async t => {
  let page = "";
  let extracted = false;
  t.mock.method(globalThis, "fetch", async () => new Response(page, { headers: { "Content-Type": "text/html" } }));
  for (const [path, html] of [
    ["post", "<html>Sign in</html>"],
    ["post", '<video controlslist="nodownload" src="a.mp4"></video>'],
    ["post", '<video src="a.mp4"></video>' + "A".repeat(2_000_001)],
    ["clip.mp4", '<video src="a.mp4"></video>'],
  ]) {
    page = html;
    await assert.rejects(downloadLink(parseVideoLink("https://media.example.org/" + path), signal, () => {}, () => { extracted = true; }));
    assert.equal(extracted, false);
  }
});

test("pre-cancelled links never issue a request and compressed transfers can exceed their header size", async t => {
  const controller = new AbortController();
  controller.abort();
  const request = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected request"));
  await assert.rejects(downloadLink(parseVideoLink("https://media.example.org/clip.mp4"), controller.signal, () => {}, () => {}), { name: "AbortError" });
  assert.equal(request.mock.callCount(), 0);
  const response = new Response(mp4, { headers: { "Content-Length": "20" } });
  Object.defineProperty(response, "type", { value: "cors" });
  const video = await readVideo(response, "clip", () => {});
  assert.equal(video.blob.size, mp4.length);
});

test("Instagram share tokens are preserved without tracking data and resolved before embedding", () => {
  for (const token of ["Example12", "reel/Example12", "p/Example12"]) {
    const post = parseVideoLink("https://www.instagram.com/share/" + token + "/?igsh=private#fragment");
    assert.equal(post.url, "https://www.instagram.com/share/" + token);
    assert.equal(post.kind, "post");
    assert.equal(post.platform, "Instagram");
    assert.equal(post.embed, undefined);
  }
  for (const invalid of ["abc", "a%2fb123", "post/ABC123/extra"]) {
    assert.throws(() => parseVideoLink("instagram.com/share/" + invalid));
  }
});
