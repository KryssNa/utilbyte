import { strict as assert } from "node:assert";
import { test, type TestContext } from "node:test";
import { POST } from "../src/app/api/video/download/route";

const origin = "https://utilbyte.app";
const body = JSON.stringify({ url: "https://www.instagram.com/share/Example123" });
const request = (data = body, extra = {}) => new Request(origin + "/api/video/download", {
  method: "POST", body: data, headers: {
    "Content-Type": "application/json", "Origin": origin,
    "Cookie": "session=private", "X-Forwarded-For": "123.45.67.89", ...extra,
  },
});

function selfHosted(t: TestContext) {
  const env: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN: "same-origin", VIDEO_PORT: "8194", VIDEO_WEB_ORIGIN: origin };
  delete env.VERCEL;
  const previous = process.env;
  process.env = env;
  t.after(() => { process.env = previous; });
}

test("the self-hosted route requires explicit configuration, correct origin and a small JSON body", async t => {
  selfHosted(t);
  const spy = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected request"); });
  process.env.VERCEL = "1";
  assert.equal((await POST(request())).status, 404);
  delete process.env.VERCEL;
  process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN = "https://video.utilbyte.app";
  assert.equal((await POST(request())).status, 404);
  process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN = "same-origin";
  assert.equal((await POST(request(body, { Origin: "https://other.test" }))).status, 403);
  assert.equal((await POST(request(body, { "Content-Encoding": "gzip" }))).status, 400);
  assert.equal((await POST(request("x".repeat(6145)))).status, 413);
  process.env.VIDEO_PORT = "8194@example.org";
  assert.equal((await POST(request())).status, 503);
  assert.equal(spy.mock.callCount(), 0);
});

test("the private service receives no browser credentials, and only safe video headers return to the client", async t => {
  selfHosted(t);
  const content = new Uint8Array([0, 1, 2, 3, 4]);
  const spy = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "http://127.0.0.1:8194/api/video/download");
    assert.equal(init.method, "POST");
    assert.equal(init.body, body);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.deepEqual(init.headers, { Origin: origin, "Content-Type": "application/json" });
    return new Response(content, { headers: {
      "Content-Type": "video/mp4", "Content-Length": "5", "X-Video-Title": "Video%20clip",
      "Set-Cookie": "sensitive=secret", "Location": "https://example.org",
    } });
  });
  const video = await POST(request());
  assert.equal(video.status, 200);
  assert.deepEqual(new Uint8Array(await video.arrayBuffer()), content);
  assert.equal(video.headers.get("content-length"), "5");
  assert.equal(video.headers.get("cache-control"), "no-store");
  assert.equal(video.headers.get("x-video-title"), "Video%20clip");
  assert.equal(video.headers.get("set-cookie"), null);
  assert.equal(video.headers.get("location"), null);
  assert.equal(spy.mock.callCount(), 1);
});

test("a failed service response never becomes a downloadable file", async t => {
  selfHosted(t);
  const spy = t.mock.method(globalThis, "fetch", async () => new Response("raw error", { status: 403 }));
  const error = await POST(request());
  assert.equal(error.status, 403);
  assert.equal((await error.text()).includes("raw error"), false);
  spy.mock.mockImplementation(async () => new Response("<html>login</html>", { status: 200 }));
  assert.equal((await POST(request())).status, 502);
});
