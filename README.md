# Pita: YouTube ke MP3/MP4

## Yang perlu dipasang
1. Python 3.10 atau lebih baru
2. FFmpeg (Windows: `winget install ffmpeg`, Mac: `brew install ffmpeg`, Ubuntu: `sudo apt install ffmpeg`)
3. Deno, dipakai yt-dlp untuk membaca YouTube (Windows: `winget install DenoLand.Deno`, Mac: `brew install deno`, Linux: lihat deno.com)

## Fitur rangkuman (Gemini)
1. Buat API key di https://aistudio.google.com/apikey
2. Buka `.env` di folder yang sama dengan `app.py`. Jika belum ada, salin `.env.example` menjadi `.env`.
3. Isi `GEMINI_API_KEY` dengan key dari Google AI Studio. Jika perlu, tambahkan `GEMINI_MODEL` dengan nama model yang tersedia untuk key tersebut. Tulis setiap pengaturan pada baris terpisah (`NAMA=nilai`).
4. Jalankan atau restart aplikasi setelah mengubah `.env`.

Environment yang sudah disetel di terminal atau server lebih diprioritaskan daripada `.env`. Key hanya dipakai di server; jangan masukkan key asli ke `.env.example` atau ke Git.

Buka tab **Rangkum Video**, lalu pilih link YouTube publik atau unggah file audio/video (mis. MP3, WAV, MP4, MOV, WebM, atau AVI). Batas ukuran file 60 MB. Link atau isi file dikirim ke Google Gemini; aplikasi tidak menyimpan salinan unggahan secara permanen. Hasil AI bisa keliru. Estimasi waktu tunggu di browser mencakup unggahan; durasi pada hasil dihitung setelah server menerima file.

Hasil rangkuman dapat memuat judul deskriptif, gambaran umum, poin penting, urutan segmen, pembahasan topik, kesimpulan, dan catatan keterbatasan. Bagian yang tidak relevan tidak ditampilkan. Penanda waktu segmen adalah perkiraan dari Gemini, bukan hasil penyelarasan transkrip.

## Menjalankan
    pip install -r requirements.txt
    python app.py

Buka http://127.0.0.1:5000

## Jika tiba-tiba gagal
YouTube sering berubah. Untuk error 403, hentikan server lalu pasang versi terbaru (termasuk nightly):

    pip install -U --pre "yt-dlp[default]"

Pastikan `deno --version` jalan, lalu jalankan ulang `python app.py`. Mematikan VPN juga bisa membantu.

## Catatan
Gunakan hanya untuk video milik sendiri, berlisensi Creative Commons, atau yang sudah diizinkan pemiliknya.
Aplikasi ini untuk pemakaian pribadi di komputer sendiri.

## Kompres audio/video
Buka tab Kompres, pilih file, isi ukuran maksimal dalam MB. Audio menjadi MP3, video menjadi MP4 (resolusi bisa diturunkan agar muat). Butuh FFmpeg. File diproses di komputer sendiri.

## YouTube memblokir server
IP cloud sering diblokir YouTube. Pilihan:
- `YT_PROXY=http://user:password@host:port` di `.env` (proxy residential).
- `cookies.txt` (format Netscape, dari akun cadangan) di folder proyek. Akun bisa kena blokir, dan siapa pun yang memegang file ini bisa masuk ke akun tersebut.

## Deploy ke VPS
Lihat [DEPLOY.md](DEPLOY.md).
