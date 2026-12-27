# UtilByte video service

This is the server component of [Video Downloader & Player](../../docs/video-downloader.md). Visitors only use the page. The server image includes Python, a pinned yt-dlp wheel, the matching EJS package, Node, FFmpeg and FFprobe. The browser does not run a local agent or contact another downloader.

## Supported inputs

| Input | Handling |
| --- | --- |
| YouTube watch, Shorts, youtu.be and embed links | One accessible video. When video and audio are separate, the worker prepares a single MP4. No livestreams, subscriptions or login. |
| TikTok post, vm, vt and /t/ links | Requires the published download rendition. A playback stream alone is insufficient. |
| Instagram share links, Reels and posts | Resolve the share on Instagram, revalidate the destination, and extract one public video. If Instagram flags a music asset, only a separate video stream can be used. The site identifies silent results. |
| Pinterest and pin.it | Video Pins hosted by Pinterest. Links to third-party embeds, boards and galleries are excluded. |

Only save videos the source permits you to download and that you own or have permission to save. An accessible page does not guarantee an accessible media file. The host may limit anonymous access, remove media, block particular addresses or require sign-in. Respect those responses. The service has no cookie import, credential fields, remote plugins, user-selected proxy, or fallback to a generic extractor.

## Free web service on Render

[Render's free tier](https://render.com/docs/free) sleeps after 15 idle minutes. Waking the server can take about a minute. Use a Hobby workspace without a payment method for a hard $0 ceiling. Its monthly free hours, build time and outbound traffic are shared with other projects in the workspace. Running out can suspend services until the allowance resets. This setup is for light use and has no uptime guarantee.

- Deploy the [Blueprint](render.yaml) from a reviewed branch of this repository, or create one free Docker web service with the same settings. The repository root directory for this service is `services/video`. The image binds to Render's `PORT` and starts with a process supervisor. A disk, database and cron job are unnecessary.
- Keep automatic deploys off. Confirm the deployed Git revision, the hostname assigned to this service, `GET /healthz`, origin checks, and a playable MP4 before enabling the site. Use `NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN=https://utilbyte-video.onrender.com` only if this service owns that exact hostname. An unexpected hostname requires review of the allowlist. Keep this variable unset when disabling the service.
- Serve the browser interface on `https://utilbyte.app`. A browser that supports VP9 in MP4 can request that codec. Other browsers receive H.264. Only a video that already has a compatible codec is copied directly. Unsupported video formats are converted. The worker still verifies the first frame and enforces audio restrictions.
- The compact profile admits one job, favors permitted audio before video quality, prefers H.264 and renditions up to 720p, and limits input to 1080p by pixel count. It writes to ephemeral disk and allows up to 180 seconds for preparation. It reserves at most 300 MiB per client and 512 MiB total per 15 minutes. These in-memory controls reset after restarts. The provider enforces the monthly allowance.

## Self-hosted deployment

Use a server where this workload is permitted. Production web hosting and media hosting can be separate. Set the exact browser origin, including the port in development. The container listens on port 8080. Compose publishes it only on the server’s loopback interface.

```sh
export VIDEO_WEB_ORIGIN=https://utilbyte.app
export VIDEO_PORT=8194
docker compose -f services/video/compose.yaml build
docker compose -f services/video/compose.yaml up --no-build -d --wait
curl -fsS "http://127.0.0.1:$VIDEO_PORT/healthz"
```

Choose one way to connect the page.

- **Separate service host**. Terminate TLS at `video.utilbyte.app` and forward only `OPTIONS` and `POST /api/video/download` to the private port. Use the [edge example](nginx.conf.example) or equivalent controls. Confirm the preflight and a permitted file transfer from the real site. Then build the UI with `NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN=https://video.utilbyte.app`. Browser requests go directly to the first-party video service. Do not route media through Vercel functions or rewrites.
- **Self-hosted website**. On the same server as Next.js, use `NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN=same-origin` for the web build and runtime. Give Next the same `VIDEO_WEB_ORIGIN` and `VIDEO_PORT` as the container. The Next handler only contacts that fixed loopback service. It is disabled when `VERCEL` is set. Apply request limits at the website edge. For private testing, an example origin is `http://127.0.0.1:3186`.

Leave `NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN` unset to retain direct downloads and embedded players without social extraction. The public build must never point visitors at their own loopback address. During rollback, restore the preceding web build or unset the value and rebuild. Drain existing jobs before stopping the video container.

The MP4 response reports the result of the final track check in `X-Video-Audio`. The values are `present` for confirmed sound, `silent` for a video without audio and `music-omitted` for an excluded soundtrack. The last value takes precedence. A read-only check looks for a nonzero sample on any channel in the first minute, with a four-second timeout. An empty or inconclusive track stays in the MP4. The server then omits the header so the player offers local audio without claiming a sound was detected.

## Operations and privacy

- Load balancers must stream responses, pass the original Origin header and support up to 180 seconds of preparation and 10 minutes of transfer. An individual write stalls out after 90 seconds. Disable request-body logging, caching, disk buffering and analytics on the media path.
- Require an exact allowed origin and a single small JSON body. The worker sees only a validated post URL, never browser cookies, authorization headers or proxy settings. No media URL is returned as a redirect.
- Origin checks protect browsers. They are insufficient to identify a client outside a browser. Apply rate limits by client at the trusted edge. The service ignores arbitrary forwarding headers. At the Render hostname it uses the Cloudflare client IP provided by the edge. Other deployments use the immediate peer. It keeps short-lived, in-memory counters and admits up to 8 requests per client and 60 total per minute, with at most two concurrent jobs in the standard profile.
- Keep the container unprivileged, read-only, and isolated from internal networks and instance metadata. Limit outbound access to DNS and the public platform and media hosts. The application checks HTTPS hosts, redirects, DNS answers and socket destinations. FFmpeg only opens local files in a private per-request directory.
- In Compose, temporary media goes to bounded memory-backed storage and is removed after completion, cancellation or failure. The combined input limit is 250 MiB. The output has a separate 250 MiB cap. Size the service for concurrent input, output, and encoder memory and set an operator-approved traffic limit before public activation.
- Monitor HTTP status counts, transfer sizes and resource usage without capturing links. Source changes can break extraction. Update `requirements.in` and inspect the lock diff when upgrading yt-dlp or EJS.

## Checks

From the repository root, with the service requirements on the test interpreter and FFmpeg on its path, run the service tests. These use the local silent sample and synthetic silence. No platform credentials are required.

```sh
(cd services/video && python -B -m unittest discover -s tests -v)
(cd services/video && uv pip compile --no-header --no-annotate --no-emit-index-url --python-version 3.12 --generate-hashes --no-build requirements.in -o requirements.txt)
```

The second command regenerates the lockfile only when dependencies change. Test the browser separately with automatic saving on and off, cancellation, invalid shares, and one permitted public video. Confirm that the saved MP4 decodes and the player uses the same bytes. Verify there are no leftover `/tmp/video-*` directories after requests finish.
