import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { attachAudio, ATTACH_AUDIO_LIMIT_MB } from "../src/lib/video/attach-audio";

const clip = new Blob(["\0\0\0\x18ftypisom"], { type: "video/mp4" });
const wav = new File(["RIFF0000WAVE"], "audio.wav");
const signal = new AbortController().signal;

type WorkerStub = { onmessage: (event: { data: unknown }) => void };

function mockWorker(t: TestContext, run: (worker: WorkerStub, format: string) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  let terminated = 0;
  class LocalWorker {
    onmessage!: (event: { data: unknown }) => void;
    constructor(url: string, options: WorkerOptions) {
      assert.equal(url, "/video-engine/attach-audio.mjs");
      assert.equal(options.type, "module");
    }
    postMessage(data: { format: string }) { run(this, data.format); }
    terminate() { terminated++; }
  }
  Object.defineProperty(globalThis, "Worker", { configurable: true, value: LocalWorker });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "Worker", previous);
    else Reflect.deleteProperty(globalThis, "Worker");
  });
  return () => terminated;
}

test("the audio editor rejects playlists, oversized audio and pre-cancelled work before startup", async () => {
  const fake = new File(["#EXTM3U\nhttps://example.org/song.mp3"], "renamed.mp3", { type: "audio/mpeg" });
  await assert.rejects(attachAudio(clip, fake, signal, () => {}), /WAV/);
  const large = new File([wav], "large.wav");
  Object.defineProperty(large, "size", { value: ATTACH_AUDIO_LIMIT_MB * 1024 * 1024 + 1 });
  await assert.rejects(attachAudio(clip, large, signal, () => {}), /64 MB/);
  await assert.rejects(attachAudio(clip, wav, AbortSignal.abort(), () => {}), { name: "AbortError" });
});

test("content selects the demuxer and successful attachment returns an MP4 and releases the worker", async t => {
  const formats: string[] = [];
  const count = mockWorker(t, (worker, format) => {
    formats.push(format);
    worker.onmessage({ data: { progress: 0.4 } });
    worker.onmessage({ data: { bytes: new Uint8Array([1, 2]) } });
  });
  for (const file of [wav, new File([clip], "recording.mp4"), new File(["ID3"], "track.mp3"),
    new File(["OggS"], "track.opus"), new File([new Uint8Array([255, 241])], "track.aac"),
    new File(["fLaC"], "song.flac"), new File([clip], "track.m4a")]) {
    const progress: number[] = [];
    const output = await attachAudio(clip, file, signal, fraction => progress.push(fraction));
    assert.equal(output.type, "video/mp4");
    assert.deepEqual(progress, [0.4, 1]);
  }
  assert.deepEqual(formats, ["wav", "mov", "mp3", "ogg", "aac", "flac", "mov"]);
  assert.equal(count(), formats.length);
});

test("cancellation releases the active audio worker", async t => {
  const controller = new AbortController();
  const count = mockWorker(t, () => controller.abort());
  await assert.rejects(attachAudio(clip, wav, controller.signal, () => {}), { name: "AbortError" });
  assert.equal(count(), 1);
});
