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
