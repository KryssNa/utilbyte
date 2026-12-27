// Only the build needs Node. Browsers load the runtime from this site's origin on demand.
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../public/video-engine/", import.meta.url));
const wheel = await readFile(join(root, "yt-dlp-2026.12.12.zip"));
if (createHash("sha256").update(wheel).digest("hex") !== "76b13e5485f34841bf10807be1103bb9d8e0551c0aef9aedbfd0e8eb69d9d974") {
  throw new Error("The bundled yt-dlp wheel differs from the pinned PyPI release.");
}
const dist = dirname(fileURLToPath(import.meta.resolve("pyodide")));
const { version } = JSON.parse(await readFile(join(dist, "package.json"), "utf8"));
if (version !== "314.0.8") throw new Error("Update the video worker when upgrading Pyodide.");
const output = join(root, "runtime-" + version);
await mkdir(output, { recursive: true });
for (const asset of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip"]) {
  await copyFile(join(dist, asset), join(output, asset));
}

const ffmpeg = dirname(fileURLToPath(import.meta.resolve("@ffmpeg/core")));
const manifest = JSON.parse(await readFile(join(ffmpeg, "../../package.json"), "utf8"));
if (manifest.version !== "0.12.6") throw new Error("Update the audio worker when upgrading FFmpeg.");
const audioOutput = join(root, "runtime-ffmpeg-" + manifest.version);
await mkdir(audioOutput, { recursive: true });
for (const asset of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) {
  await copyFile(join(ffmpeg, asset), join(audioOutput, asset));
}
