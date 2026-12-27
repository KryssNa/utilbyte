# Video Downloader & Player

Open [Video Downloader & Player](https://utilbyte.app/video-tools/video-downloader). Paste a public HTTPS link to a video you own or have permission to save. Leave **Save automatically** checked to save a file as soon as it is ready. Uncheck it to preview first. **Open file** plays a local video without uploading it.

## What each link does

- Direct MP4, WebM, MOV and Ogg files download in the browser up to 250 MiB. Host permissions, codecs and browser download settings apply.
- Internet Archive and Wikimedia Commons links use public file metadata. Dropbox links request the original file. PeerTube links use public metadata and require downloads to be enabled.
- A web page can expose an HTML video element, Open Graph video or structured video data. The site loads its own browser copy of yt-dlp on demand to read eligible pages. It skips ambiguous galleries, streaming manifests and protected files.
- With the [UtilByte video service](../services/video/README.md) enabled, paste a public YouTube video or Short, a TikTok with downloads enabled, an Instagram video post or Reel, or a Pinterest video Pin. **Download & play** prepares a single MP4, saves it and opens the same file in the player. Processing stops if the post is private, unavailable, protected, live, over the size limit or requires signing in.
- With the service off, YouTube offers playback and the other three hosts depend on browser-readable files. Public Telegram, Vimeo, Dailymotion and X links may open in their platform players. Some shortened links require a full post address. For TeraBox shares use a direct file address or open the original share.
- An embedded player does not grant permission to read a video file. The browser enforces cross-origin access. If a host blocks access, the page keeps the supported player and a link to the source.

## Implementation

The optional first-party service receives a canonical single-post URL, uses pinned yt-dlp extractors and prepares the MP4 with FFmpeg. The browser receives the bytes in one response and creates an object URL for the player and save link. The server removes the temporary job directory after transfer, error or cancellation. An Instagram post with a flagged music asset requires a video-only track. The player labels these silent copies. No third-party downloader, desktop helper, cookies file or visitor sign-in is used. Embedded players have their own cookie and privacy policies.

For other sources, the browser fetches a bounded response without credentials or referrer. A temporary worker receives at most 2,000,000 bytes of page metadata. It passes the supplied string to Python as data. The parser cannot fetch arbitrary pages through Python. The browser revalidates the selected HTTPS address, enforces the transfer limit, checks the file signature and waits for a video frame before offering to save. Cancelling terminates the worker and aborts the request. Replacing the current video revokes its object URL.

## Dependencies and verification

- [yt-dlp 2026.12.12](https://pypi.org/project/yt-dlp/2026.12.12/#files) is the unmodified Python wheel distributed as `public/video-engine/yt-dlp-2026.12.12.zip`. Its license is included in the archive. The build verifies the published SHA-256 digest before copying runtime files.
- [Pyodide 314.0.8 source](https://github.com/pyodide/pyodide/tree/314.0.8) is distributed under [MPL 2.0](../public/video-engine/Pyodide-LICENSE.txt). The dev and build commands copy the pinned browser assets from the installed npm package to the static site. Direct file transfers and ordinary embedded playback do not load this runtime.
- Run `npm run test:video-engine` for offline WebAssembly integration checks, `npm test` for link and transfer checks, then `npm run type-check`, `npm run build` and `npm run audit:build`.
- The browser regression check `npm run test:video-website` uses Chrome and a local Next production build on http://127.0.0.1:3186 with `NEXT_PUBLIC_VIDEO_SERVICE_ORIGIN=same-origin`. It uses a local fixture for every provider, tests automatic saving and cancellation, and never submits real posts.
