import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadPyodide } from "pyodide";

const engine = new URL("../public/video-engine/", import.meta.url);
const source = await readFile(new URL("extract.py", engine), "utf8");
const wheel = await readFile(new URL("yt-dlp-2026.12.12.zip", engine));
const python = await loadPyodide({ fullStdLib: false });
python.unpackArchive(new Uint8Array(wheel), "zip", { extractDir: "/home/pyodide/" });
const base = "https://media.example.org/videos/post";
function parse(body, id) {
  python.globals.set("request_json", JSON.stringify({ limit: 250 * 1024 * 1024, url: base, body, id }));
  return JSON.parse(python.runPython(source, { filename: "extract.py" }));
}

test("yt-dlp resolves a relative source and ignores an unsafe local path", () => {
  assert.equal(parse('<video><source src="../demo.mp4" type="video/mp4"></video>').url, "https://media.example.org/demo.mp4");
  assert.equal(parse('<video src="file:///etc/video.mp4"></video>'), null);
  assert.equal(parse('<video src="https://media.example.org/playlist.m3u8"></video>'), null);
});

test("yt-dlp prefers an explicit video and leaves ambiguous galleries alone", () => {
  const gallery = '<video src="a.mp4"></video><video src="b.mp4"></video>';
  assert.equal(parse(gallery), null);
  const og = '<meta property="og:video" content="https://media.example.org/test.webm">';
  assert.equal(parse(og + gallery).url, "https://media.example.org/test.webm");
  const schema = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"VideoObject","name":"Demo","contentUrl":"https://media.example.org/clip.mp4"}</script>';
  assert.deepEqual(parse(schema + gallery), { url: "https://media.example.org/clip.mp4", title: "Demo" });
});

test("yt-dlp respects PeerTube permissions, video ID, live status and size", () => {
  const id = "d8943b2d-8280-497b-85ec-bc282ec2afdc";
  const peer = { uuid: id, downloadEnabled: true, name: "Demo", files: [
    { fileUrl: "https://media.example.org/demo.mp4", resolution: { label: "360p" }, size: 449 },
    { fileUrl: "https://media.example.org/large.mp4", resolution: { label: "720p" }, size: 9999999999 },
  ] };
  assert.equal(parse(JSON.stringify(peer), id).url, "https://media.example.org/demo.mp4");
  for (const override of [{ downloadEnabled: false }, { uuid: "other" }, { isLive: true }, { requiresPassword: true }]) {
    assert.equal(parse(JSON.stringify({ ...peer, ...override }), id), null);
  }
});
