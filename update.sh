#!/usr/bin/env bash
# Perbarui yt-dlp dan image. Jalankan kalau unduhan mulai gagal: sudo bash update.sh
set -euo pipefail
cd "$(dirname "$0")"
docker compose build --pull --no-cache app
docker compose up -d
docker image prune -f
