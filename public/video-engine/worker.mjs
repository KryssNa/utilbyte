import { loadPyodide } from "./runtime-314.0.8/pyodide.mjs";

// One request per worker. Terminating this worker also discards all supplied metadata.
async function asset(name) {
  const response = await fetch(new URL(name, import.meta.url), { mode: "same-origin", credentials: "omit" });
  if (!response.ok) throw new Error("Video engine unavailable");
  return response;
}

self.onmessage = async ({ data }) => {
  try {
    const [python, wheel, resolver] = await Promise.all([
      loadPyodide({
        indexURL: new URL("./runtime-314.0.8/", import.meta.url).href,
        fullStdLib: false,
        stdout() {},
        stderr() {},
      }),
      asset("./yt-dlp-2026.12.12.zip").then(r => r.arrayBuffer()),
      asset("./extract.py").then(r => r.text()),
    ]);
    python.unpackArchive(wheel, "zip", { extractDir: "/home/pyodide/" });
    // Page data is never interpolated into executable source.
    python.globals.set("request_json", JSON.stringify(data));
    const result = python.runPython(resolver, { filename: "extract.py" });
    self.postMessage({ video: JSON.parse(result) });
  } catch {
    self.postMessage({ error: true });
  }
};
