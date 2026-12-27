const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { chromium } = require("playwright-core");

const origin = "http://127.0.0.1:3186";
const tool = origin + "/video-tools/video-downloader";
const api = origin + "/api/video/download";

// Exercise the actual form, player and browser download events. No third-party requests.
test("the website saves once, previews on request and never resubmits after Cancel", async t => {
  const sample = await readFile("public/utilbyte-waves.mp4");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    acceptDownloads: true, viewport: { width: 833, height: 917 }, reducedMotion: "reduce",
  });
  page.setDefaultTimeout(12000);

  const pinTitle = "How to make colorful video Pins on a mobile phone";
  const requests = [];
  const downloads = [];
  let hold = false;
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  page.on("download", event => downloads.push(event));
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.url() === api) {
      const post = request.postDataJSON().url;
      requests.push(post);
      const title = post.startsWith("https://pin.it/") ? pinTitle : "UtilByte Waves";
      if (hold) await pending;
      return route.fulfill({
        contentType: "video/mp4", body: sample, headers: { "X-Video-Title": encodeURIComponent(title) },
      }).catch(() => {}); // The request can already have been cancelled.
    }
    if (new URL(request.url()).origin === origin) return route.continue();
    return route.abort();
  });

  await page.goto(tool);
  const input = page.getByRole("textbox", { name: "Video link" });
  const button = name => page.getByRole("button", { name, exact: true });
  const save = page.getByRole("link", { name: "Download", exact: true });
  const ready = () => page.waitForFunction(() => document.querySelector("[data-tool-workspace] video")?.videoWidth > 0);
  await input.focus();
  const focus = await input.evaluate(element => [
    getComputedStyle(element).outlineStyle, getComputedStyle(element).boxShadow, getComputedStyle(element.parentElement).boxShadow,
  ]);
  assert.deepEqual(focus.slice(0, 2), ["none", "none"]);
  assert.match(focus[2], /inset/);

  for (const [url, post] of [
    ["https://youtu.be/Ab_12-34567?si=secret", "https://www.youtube.com/watch?v=Ab_12-34567"],
    ["https://vm.tiktok.com/Test123/?ref=secret", "https://vm.tiktok.com/Test123/"],
    ["https://instagram.com/share/Example12/?igsh=secret", "https://www.instagram.com/share/Example12"],
    ["https://pin.it/Example1/?ref=secret", "https://pin.it/Example1/"],
  ]) {
    await input.fill(url);
    const [download] = await Promise.all([page.waitForEvent("download"), button("Download & play").click()]);
    await ready();
    assert.equal(requests.at(-1), post);
    assert.deepEqual(await readFile(await download.path()), sample);
    assert.equal(download.suggestedFilename(), (post.startsWith("https://pin.it/") ? pinTitle : "UtilByte Waves") + ".mp4");
  }
  for (const width of [390, 320, 660, 833]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await save.evaluate(button => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
      button: button.getBoundingClientRect().right,
      player: document.querySelector("[data-tool-workspace] video").getBoundingClientRect().right,
    }));
    assert.equal(layout.content, layout.viewport, "A long video title widened the page at " + width);
    assert.ok(layout.button <= layout.player + 1, "Download extends beyond the player at " + width);
  }
  assert.equal(downloads.length, 4);
  await page.getByRole("checkbox", { name: "Save automatically" }).uncheck();
  await input.fill("https://www.instagram.com/reel/Example12/");
  await button("Load video").click();
  await ready();
  assert.equal(downloads.length, 4);
  const [manual] = await Promise.all([page.waitForEvent("download"), save.click()]);
  assert.deepEqual(await readFile(await manual.path()), sample);

  await page.getByRole("checkbox", { name: "Save automatically" }).check();
  hold = true;
  await input.fill("https://www.tiktok.com/@creator/video/123456789");
  const [request] = await Promise.all([page.waitForRequest(api), button("Download & play").click()]);
  const aborted = page.waitForEvent("requestfailed", event => event === request);
  await button("Cancel").click();
  finish();
  await aborted;
  await button("Download & play").waitFor();
  await button("Clear link").click();
  await button("Play sample video").click();
  await ready();
  assert.equal(requests.length, 6, "Cancel submitted the post again");
  assert.equal(downloads.length, 5, "A cancelled transfer saved a file");
});

// A short test signal in a mono PCM WAV. The source MP4 is silent.
function soundFixture(seconds) {
  const rate = 16000;
  const samples = seconds * rate;
  const pcm = Buffer.alloc(44 + samples * 2);
  pcm.write("RIFF", 0);
  pcm.writeUInt32LE(pcm.length - 8, 4);
  pcm.write("WAVEfmt ", 8);
  pcm.writeUInt32LE(16, 16);
  pcm.writeUInt16LE(1, 20);
  pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(rate, 24);
  pcm.writeUInt32LE(rate * 2, 28);
  pcm.writeUInt16LE(2, 32);
  pcm.writeUInt16LE(16, 34);
  pcm.write("data", 36);
  pcm.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(2000 * Math.sin(i * 2 * Math.PI * 440 / rate)), 44 + 2 * i);
  return { name: "test.wav", mimeType: "audio/wav", buffer: pcm };
}

test("the browser preserves sound, adds a local soundtrack and recovers from blocked autoplay", async t => {
  const silent = await readFile("public/utilbyte-waves.mp4");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(30000);
  const issues = [], downloads = [], requests = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("download", event => downloads.push(event));
  let mixed;
  let respond;
  const paused = new Promise(resolve => { respond = resolve; });
  let resumeAudio;
  const editorPaused = new Promise(resolve => { resumeAudio = resolve; });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.url() === api) {
      requests.push(request.postDataJSON().url);
      await paused;
      return route.fulfill({ contentType: "video/mp4", body: mixed ?? silent, headers: {
        "X-Video-Title": "Example", "X-Video-Audio": mixed ? "present" : "music-omitted",
      } });
    }
    if (url.pathname.endsWith("/attach-audio.mjs")) await editorPaused;
    if (request.method() !== "GET" && url.pathname.startsWith("/video-engine")) issues.push("Unexpected media upload");
    return route.continue();
  });

  await page.goto(tool);
  const button = name => page.getByRole("button", { name, exact: true });
  const input = page.getByRole("textbox", { name: "Video link" });
  const picker = page.locator('input[aria-label="Choose your audio file"]');
  const save = page.getByRole("link", { name: "Download", exact: true });
  const player = page.locator("[data-tool-workspace] video");
  await page.getByRole("checkbox", { name: "Save automatically" }).uncheck();
  await input.fill("https://www.instagram.com/reel/Example12/");
  await button("Load video").click();
  await page.getByRole("status").filter({hasText: "Preparing Instagram video"}).waitFor();
  await page.waitForFunction(() => {
    const status = document.querySelector("[data-tool-workspace] [role=status]");
    return status && status.getBoundingClientRect().bottom <= innerHeight;
  }, null, { timeout: 3000 });
  const motion = () => page.evaluate(() => document.getAnimations()
    .filter(a => a.effect?.target?.closest("[data-tool-workspace]") && a.effect.getTiming().iterations === Infinity)
    .map(a => Object.keys(a.effect.getKeyframes().at(-1))));
  assert.ok((await motion()).some(properties => properties.includes("transform")));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.getAnimations().some(a => a.effect?.target?.closest("[data-tool-workspace]") &&
    a.effect.getTiming().iterations === Infinity && a.effect.getKeyframes().some(k => "opacity" in k)));
  assert.equal((await motion()).some(properties => properties.includes("transform")), false);
  respond();
  await button("Add audio").waitFor();
  await page.getByText(/licensed music isn’t included/).waitFor();
  const original = await player.getAttribute("src");
  await page.waitForFunction(() => document.querySelector("[data-tool-workspace] video")?.currentTime > 0);
  const time = await player.evaluate(v => { v.pause(); v.muted = true; return v.currentTime; });
  await picker.setInputFiles(soundFixture(1));
  await button("Cancel").click();
  resumeAudio();
  await button("Add audio").waitFor();
  assert.equal(await player.getAttribute("src"), original);
  assert.deepEqual(await player.evaluate(v => [v.paused, v.muted, v.currentTime]), [true, true, time]);
  await picker.setInputFiles({ name: "invalid.wav", mimeType: "audio/wav", buffer: Buffer.from("invalid") });
  await page.getByRole("alert").filter({ hasText: "Choose a WAV" }).waitFor();
  assert.equal(await player.getAttribute("src"), original);
  assert.deepEqual(await player.evaluate(v => [v.paused, v.muted, v.currentTime]), [true, true, time]);
  assert.equal(downloads.length, 0);

  await picker.setInputFiles(soundFixture(1));
  await page.getByText(/Audio added/).waitFor();
  await page.waitForFunction(() => {
    const v = document.querySelector("[data-tool-workspace] video");
    return v && v.videoWidth > 0 && !v.muted && v.currentTime > 0;
  });
  const audio = await player.evaluate(async v => {
    const context = new AudioContext();
    const decoded = await context.decodeAudioData(await (await fetch(v.src)).arrayBuffer());
    await context.close();
    const channel = decoded.getChannelData(0);
    return { seconds: v.duration, heard: channel.slice(0, decoded.sampleRate).some(s => Math.abs(s) > 0.01),
      padded: !channel.slice(decoded.sampleRate * 2).some(s => Math.abs(s) > 0.01) };
  });
  assert.ok(audio.heard && audio.padded && audio.seconds > 5 && audio.seconds < 7);
  assert.equal(downloads.length, 0);
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  assert.equal(download.suggestedFilename(), "Example - with audio.mp4");
  mixed = await readFile(await download.path());

  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.muted) return play.call(this);
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException("Gesture required", "NotAllowedError"));
    };
  });
  await input.fill("https://www.tiktok.com/@creator/video/123456789");
  await button("Load video").click();
  await button("Turn on sound").waitFor();
  assert.equal(await player.evaluate(v => v.muted), true);
  await button("Turn on sound").click();
  await page.waitForFunction(() => {
    const v = document.querySelector("[data-tool-workspace] video");
    return v && !v.muted && !v.paused;
  });
  assert.equal(downloads.length, 1);
  await page.getByRole("checkbox", { name: "Save automatically" }).check();
  await page.locator('input[aria-label="Choose a local video"]').setInputFiles({
    name: "my file.mp4", mimeType: "video/mp4", buffer: silent,
  });
  await button("Close video").waitFor();
  await picker.setInputFiles(soundFixture(9));
  await button("Change audio").waitFor();
  await page.waitForFunction(() => document.querySelector("[data-tool-workspace] video")?.duration > 5);
  assert.ok(await player.evaluate(v => v.duration < 7), "The soundtrack must not extend the video");
  const edited = await player.getAttribute("src");
  await picker.setInputFiles(soundFixture(1));
  await page.waitForFunction(previous => {
    const v = document.querySelector("[data-tool-workspace] video");
    return v && v.src !== previous && v.currentTime > 0;
  }, edited);
  assert.equal(downloads.length, 1, "Edits to a local file must stay in the browser until saved");
  await button("Close video").click();
  assert.equal(requests.length, 2);
  assert.deepEqual(issues, []);
});
