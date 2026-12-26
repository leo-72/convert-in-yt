# Deploy ke VPS Biznet Gio + domain .my.id + DataImpulse

## 1. VPS (biznetgio.com)
- NEO Lite, OS Ubuntu 24.04. Minimal 2 GB RAM (SS 2.2 atau MS 4.2 lebih lega untuk video).
- Di **Security Group**, buka inbound TCP **22, 80, 443**.
- Catat IP publik dan username yang dibuat saat memesan.

## 2. Domain .my.id
Di pengelola DNS domainmu, buat record:

| Tipe | Nama | Nilai |
|------|------|-------|
| A | @ | IP publik VPS |

Jangan buat record AAAA kalau VPS tidak punya IPv6. Cek: `ping namaku.my.id` harus menampilkan IP VPS.

## 3. DataImpulse
Beli paket **Residential**, lalu salin Login dan Password dari dashboard.
Aplikasi menambahkan `sessid` sendiri supaya satu unduhan memakai satu IP.

## 4. Upload dan jalankan
Dari komputermu:

    scp yt-converter-deploy.zip USER@IP_VPS:~

Di VPS:

    ssh USER@IP_VPS
    sudo apt update && sudo apt install -y unzip
    unzip yt-converter-deploy.zip && cd yt-converter
    sudo bash deploy.sh

Skrip akan menanyakan domain, akun proxy, API key Gemini, dan password situs.

## 5. Cek
- Buka `https://namaku.my.id`, login, lalu coba satu video pendek.
- Log: `sudo docker compose logs -f app`

## Perawatan
| Keperluan | Perintah |
|-----------|----------|
| Unduhan mulai gagal | `sudo bash update.sh` |
| Ubah setelan | `nano .env` lalu `sudo docker compose up -d` |
| Ganti password situs | `rm auth.caddy` lalu `sudo bash deploy.sh` |

## Hemat kuota
Semua data video lewat proxy dan dihitung per GB. Video 1080p jauh lebih boros daripada MP3.
Durasi video tidak dibatasi, jadi video panjang cepat menghabiskan kuota. Password situs membatasi pemakaian.

## Penting
Mengunduh dari YouTube melanggar ketentuan layanannya kecuali diizinkan. Pakai untuk video sendiri,
berlisensi bebas, atau yang sudah diizinkan. Situs pengunduh yang dibuka untuk umum berisiko
kena aduan hak cipta, dan domain atau VPS bisa ditangguhkan.
