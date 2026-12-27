import createFFmpegCore from "./runtime-ffmpeg-0.12.6/ffmpeg-core.js";

self.onmessage = async ({ data: { video, audio, format } }) => {
  try {
    const core = await createFFmpegCore();
    // WORKERFS reads slices from the original blobs instead of copying both into memory.
    const { FS } = core;
    FS.mkdir("/media-input");
    FS.mount(FS.filesystems.WORKERFS, { blobs: [
      { name: "clip", data: video },
      { name: "sound", data: audio },
    ] }, "/media-input");

    let last = 0;
    core.setProgress(({ progress }) => {
      if (progress - last < 0.01 || !Number.isFinite(progress)) return;
      last = progress;
      self.postMessage({ progress: Math.min(progress, 0.99) });
    });

    // Force both demuxers. Neither the original filenames nor playlist URLs become arguments.
    // Pad audio indefinitely so that only the video determines when -shortest ends the mux.
    const status = core.exec(
      "-v", "error", "-xerror",
      "-protocol_whitelist", "file", "-f", "mov", "-i", "/media-input/clip",
      "-protocol_whitelist", "file", "-f", format, "-i", "/media-input/sound",
      "-map", "0:V:0", "-map", "1:a:0", "-map_metadata", "-1", "-map_chapters", "-1",
      "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
      "-af", "apad", "-shortest", "result.mp4",
    );
    if (status !== 0) throw new Error();
    const bytes = FS.readFile("result.mp4");
    self.postMessage({ bytes }, [bytes.buffer]);
  } catch {
    self.postMessage({ error: true });
  }
};
