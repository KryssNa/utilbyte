FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS javascript
FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp YTDLP_NO_PLUGINS=1 \
    VIDEO_BIND=0.0.0.0 PORT=8080 VIDEO_PROFILE=compact
WORKDIR /app
COPY --from=javascript /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg tini \
    && rm -rf /var/lib/apt/lists/* && node --version && ffprobe -version
COPY requirements.txt ./
RUN python -m pip install --disable-pip-version-check --no-cache-dir --require-hashes \
        --only-binary=:all: -r requirements.txt
COPY server.py links.py egress.py media.py worker.py ./
USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=3s --retries=3 \
    CMD python -c "import os,urllib.request as r; r.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/healthz', timeout=2).close()"
ENTRYPOINT ["/usr/bin/tini", "-s", "--", "python", "-B", "server.py"]
