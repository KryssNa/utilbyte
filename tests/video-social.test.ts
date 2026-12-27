import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { downloadSocial, socialEndpoint } from "../src/lib/video/social";
import { parseVideoLink } from "../src/lib/video/source";

const origin = "https://video.utilbyte.app";
const path = "/api/video/download";
const url = "https://youtu.be/Ab_12-34567?si=private#fragment";
const post = parseVideoLink(url);
const bytes = Buffer.from("000000186674797069736f6d0000000069736f6d6d703431", "hex");
const signal = new AbortController().signal;
const noop = () => {};

function configure(t: TestContext) {
  const previous = process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN;
  process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN = origin;
  t.after(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN;
    else process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN = previous;
  });
}

test("only same-origin and the dedicated UtilByte host can receive a link", () => {
  assert.equal(socialEndpoint(post, origin), origin + path);
  const hosted = "https://utilbyte-video.onrender.com";
  assert.equal(socialEndpoint(post, hosted), hosted + path);
  assert.equal(socialEndpoint(post, "same-origin"), path);
  for (const invalid of ["", hosted + "/", "https://other.onrender.com", hosted + ".example.org", origin + "/", origin + ".example.org", origin + "@example.org",
    "http://video.utilbyte.app", "http://localhost:4500", "http://127.0.0.1:5000", "http://127.0.0.1:5000/path"]) {
    assert.equal(socialEndpoint(post, invalid), undefined);
  }
});

test("only the four supported providers can send canonical public links to UtilByte", async t => {
  configure(t);
  const request = t.mock.method(globalThis, "fetch", async (endpoint: string, options: RequestInit) => {
    assert.equal(endpoint, origin + path);
    assert.equal(options.method, "POST");
    assert.deepEqual(options.headers, { "Content-Type": "application/json" });
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.equal(options.signal, signal);
    return new Response(bytes, {
      headers: { "Content-Type": "video/mp4", "X-Video-Title": encodeURIComponent("Café / Waves") },
    });
  });
  for (const input of [url, "tiktok.com/@creator/video/123456789?ref=private",
    "instagram.com/reel/Abcdef/?igsh=private", "pinterest.com/pin/1234567/?ref=private"]) {
    let received = 0;
    const file = await downloadSocial(input, signal, size => { received = size; });
    const result = request.mock.calls.at(-1)!;
    assert.equal(result.arguments[1]?.body, JSON.stringify({ url: parseVideoLink(input).url }));
    assert.equal(received, bytes.byteLength);
    assert.equal(file.name, "Café Waves.mp4");
    assert.equal(file.blob.type, "video/mp4");
  }
  for (const input of ["example.org/file.mp4?key=private", "vimeo.com/123456", "t.me/channel/123", "youtu.be.example.org/Ab_12-34567"]) {
    await assert.rejects(downloadSocial(input, signal, noop), /unavailable/);
  }
  assert.equal(request.mock.callCount(), 4);
});

test("VP9 is requested only if the player can open it in MP4", async t => {
  configure(t);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  let canPlay = "";
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => ({ canPlayType: (type: string) => type.startsWith("video/mp4") ? canPlay : "" }),
  } });
  const request = t.mock.method(globalThis, "fetch", async () => new Response(bytes, {
    headers: { "Content-Type": "video/mp4" },
  }));
  for (canPlay of ["", "probably"]) {
    await downloadSocial(url, signal, noop);
    assert.equal(request.mock.calls.at(-1)!.arguments[1]?.body,
      JSON.stringify({ url: post.url, videoCodec: canPlay ? "vp9" : undefined }));
  }
});

test("track status distinguishes original sound, silent clips and excluded soundtracks", async t => {
  configure(t);
  let audio = "";
  t.mock.method(globalThis, "fetch", async () => new Response(bytes, {
    headers: { "Content-Type": "video/mp4", "X-Video-Audio": audio },
  }));
  for (const [value, expected] of [["present", true], ["silent", false], ["music-omitted", false], ["unknown", undefined]] as const) {
    audio = value;
    const file = await downloadSocial("https://instagram.com/reel/Abcdef/", signal, noop);
    assert.equal(file.hasAudio, expected);
    assert.equal(file.musicOmitted, value === "music-omitted");
  }
});

test("service failures produce actionable errors without retries, raw messages or page extraction", async t => {
  configure(t);
  let status = 400;
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "private" }, { status }));
  const cases = [
    [400, /public video/], [403, /restricts/], [404, /No video/], [413, /250 MB/],
    [422, /available to download/], [429, /busy/], [502, /source/], [503, /unavailable/],
    [504, /too long/], [200, /MP4/],
  ] as const;
  for (const [code, reason] of cases) {
    status = code;
    await assert.rejects(downloadSocial(url, signal, noop), reason);
  }
  assert.equal(request.mock.callCount(), cases.length);
});

test("cancel stops the active request and prevents a pre-cancelled request", async t => {
  configure(t);
  const controller = new AbortController();
  const request = t.mock.method(globalThis, "fetch", (_url: string, options: RequestInit) =>
    new Promise<Response>((_, reject) => {
      options.signal!.addEventListener("abort", () => reject(options.signal!.reason), { once: true });
    }));
  const pending = downloadSocial(url, controller.signal, noop);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await assert.rejects(downloadSocial(url, controller.signal, noop), { name: "AbortError" });
  assert.equal(request.mock.callCount(), 1);
});
