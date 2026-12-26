#!/usr/bin/env bash
# Jalankan di VPS (Ubuntu): sudo bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] || { echo "Jalankan dengan: sudo bash deploy.sh"; exit 1; }

if ! command -v docker >/dev/null; then
  echo "== Memasang Docker"
  apt-get update && apt-get install -y curl
  curl -fsSL https://get.docker.com | sh
fi

# VPS kecil: tambah swap supaya FFmpeg tidak kehabisan memori
if [ "$(free -m | awk '/^Mem:/{print $2}')" -lt 3500 ] && [ -z "$(swapon --noheadings)" ]; then
  echo "== Membuat swap 2 GB"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Hanya menambah aturan; tidak mengaktifkan firewall supaya SSH tidak terkunci
if command -v ufw >/dev/null; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi

urlencode() { python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="_.;-"))' "$1"; }

if [ ! -f .env ]; then
  echo "== Konfigurasi"
  read -rp "Domain (mis. namaku.my.id): " domain
  read -rp "Login DataImpulse: " dlogin
  read -rsp "Password DataImpulse: " dpass; echo
  read -rp "Kode negara proxy [id]: " negara
  read -rsp "GEMINI_API_KEY (boleh kosong): " gemini; echo
  umask 077
  cat > .env <<ENV
DOMAIN=$domain
YT_PROXY='http://$(urlencode "${dlogin}__cr.${negara:-id}"):$(urlencode "$dpass")@gw.dataimpulse.com:823'
GEMINI_API_KEY='$gemini'
MAKS_PROSES=2
MAKS_KOMPRES_MB=500
ENV
fi
chmod 600 .env

if [ ! -f auth.caddy ]; then
  echo "== Kunci situs dengan password (disarankan: proxy dan Gemini memakai kuotamu)"
  read -rp "Username login situs [admin]: " user
  read -rsp "Password login situs (kosong = situs terbuka untuk umum): " sandi; echo
  if [ -n "$sandi" ]; then
    hash=$(printf '%s\n' "$sandi" | docker run --rm -i caddy:2 caddy hash-password)
    printf 'basic_auth {\n\t%s %s\n}\n' "${user:-admin}" "$hash" > auth.caddy
  else
    echo "# tanpa password" > auth.caddy
  fi
fi

domain=$(sed -n 's/^DOMAIN=//p' .env | tr -d "\"' \r")
ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org || true)
dns=$(getent ahostsv4 "$domain" | awk 'NR==1{print $1}' || true)
if [ -n "$ip" ] && [ "$ip" != "$dns" ]; then
  echo "PERINGATAN: $domain mengarah ke '${dns:-belum ada}', IP server ini $ip."
  echo "HTTPS baru aktif setelah record A benar."
fi

docker compose up -d --build
docker compose restart caddy
docker compose ps
echo
echo "Selesai. Buka https://$domain"
echo "Log: sudo docker compose logs -f"
