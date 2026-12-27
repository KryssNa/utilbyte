import { ProxyError, readLimitedText } from "../../../../../supabase/functions/_shared/proxy-policy";

export const runtime = "nodejs";

const baseHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" };
const fail = (status: number) => Response.json({ error: "unavailable" }, { status, headers: baseHeaders });

// Self-hosted Next only. External builds send posts directly to the first-party
// media service. Neither a request nor a redirect can control the destination.
export async function POST(request: Request) {
  if (process.env.VERCEL || process.env.NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN !== "same-origin") return fail(404);

  const origin = process.env.VIDEO_WEB_ORIGIN || "https://utilbyte.app";
  if (request.headers.get("origin") !== origin) return fail(403);
  if (request.headers.has("content-encoding") || request.headers.get("content-type") !== "application/json") return fail(400);
  const port = process.env.VIDEO_PORT || "8194";
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return fail(503);

  try {
    const body = await readLimitedText(request.body, 6 * 1024);
    const response = await fetch(`http://127.0.0.1:${port}/api/video/download`, {
      method: "POST",
      headers: { "Origin": origin, "Content-Type": "application/json" },
      body, cache: "no-store", redirect: "error", credentials: "omit",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(790000)]),
    });
    if (response.status !== 200 || response.headers.get("content-type") !== "video/mp4" || !response.body) {
      await response.body?.cancel();
      return fail(response.status >= 400 ? response.status : 502);
    }
    const headers = new Headers(baseHeaders);
    for (const name of ["Content-Type", "Content-Length", "Content-Disposition", "X-Video-Title", "X-Video-Audio"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(response.body, { headers });
  } catch (error) {
    if (error instanceof ProxyError) return fail(413);
    return fail(error instanceof Error && error.name === "TimeoutError" ? 504 : 503);
  }
}
