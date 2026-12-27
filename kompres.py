"""Kompres audio/video ke ukuran target (MB) dengan FFmpeg."""
import json, os, subprocess

MB = 1024 * 1024
MP3_KBPS = (8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)


class GagalKompres(Exception):
    pass


def baca_info(path):
    """Kembalikan (durasi dalam detik, apakah berisi video)."""
    cmd = ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-of", "json",
           "-show_format", "-show_streams", str(path)]
    try:
        data = json.loads(subprocess.run(cmd, capture_output=True, check=True).stdout)
        durasi = float(data["format"]["duration"])
    except FileNotFoundError:
        raise GagalKompres("FFmpeg belum terpasang (lihat README).")
    except (subprocess.CalledProcessError, KeyError, ValueError):
        raise GagalKompres("File tidak bisa dibaca sebagai audio atau video.")
    # sampul album di file MP3 terbaca sebagai "video", jadi diabaikan
    video = any(s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")
                for s in data["streams"])
    if durasi <= 0:
        raise GagalKompres("Durasi file tidak diketahui.")
    return durasi, video


def jalankan(args, durasi, progres):
    cmd = ["ffmpeg", "-y", "-v", "error", "-nostats", "-progress", "pipe:1",
           "-protocol_whitelist", "file,pipe", *args]
    log = args[-1] + ".log" if args[-1] != os.devnull else None
    with open(log or os.devnull, "wb") as err:
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, text=True) as p:
            for baris in p.stdout:
                nama, _, nilai = baris.strip().partition("=")
                if nama == "out_time_us" and nilai.isdigit():
                    progres(min(int(nilai) / 1e6 / durasi, 1))
    if p.returncode:
        raise GagalKompres("FFmpeg gagal memproses file ini.")


def kompres(sumber, folder, target_mb, progres):
    """Hasilkan file berukuran <= target_mb. Kembalikan path-nya."""
    durasi, video = baca_info(sumber)
    batas = int(target_mb * MB)
    total = batas * 8 / durasi / 1000 * 0.93  # kbps, sisakan ruang supaya jarang perlu diulang
    minimal = 90 if video else MP3_KBPS[0]
    if total < minimal:
        perlu = minimal * 1000 * durasi / 8 / 0.96 / MB
        raise GagalKompres(f"Target terlalu kecil untuk durasi ini. Minimal sekitar {perlu + 0.1:.1f} MB.")
    hasil = folder / ("hasil.mp4" if video else "hasil.mp3")

    for percobaan in range(1, 4):  # kalau masih kelebihan, turunkan bitrate lalu ulangi
        if not video:
            kbps = max([k for k in MP3_KBPS if k <= total] or MP3_KBPS[:1])
            jalankan(["-i", str(sumber), "-vn", "-c:a", "libmp3lame", "-b:a", f"{kbps}k",
                      str(hasil)], durasi, lambda x: progres(x, percobaan))
        else:
            audio = 128 if total > 1500 else 96 if total > 700 else 64 if total > 250 else 32
            v = int(min(total - audio, 20000))
            sisi = 360 if v < 400 else 480 if v < 900 else 720 if v < 2200 else 1080
            # batasi sisi terpendek, berlaku untuk video mendatar maupun tegak
            skala = (f"scale=w='if(gt(iw,ih),-2,trunc(min({sisi},iw)/2)*2)'"
                     f":h='if(gt(iw,ih),trunc(min({sisi},ih)/2)*2,-2)'")
            umum = ["-i", str(sumber), "-map", "0:V:0", "-vf", skala, "-c:v", "libx264", "-preset", "veryfast",
                    "-pix_fmt", "yuv420p", "-b:v", f"{v}k", "-passlogfile", str(folder / "pass")]
            # analisis (pass 1) cukup sekali; percobaan ulang langsung ke pass 2
            if percobaan == 1:
                jalankan([*umum, "-pass", "1", "-an", "-f", "null", os.devnull],
                         durasi, lambda x: progres(x / 2, percobaan))
            awal = 0.5 if percobaan == 1 else 0
            jalankan([*umum, "-pass", "2", "-map", "0:a:0?", "-c:a", "aac", "-b:a", f"{audio}k",
                      "-movflags", "+faststart", str(hasil)],
                     durasi, lambda x: progres(awal + x * (1 - awal), percobaan))
        if hasil.stat().st_size <= batas:
            return hasil
        total *= batas / hasil.stat().st_size * 0.95
    raise GagalKompres("Tidak bisa mencapai ukuran itu. Coba target yang lebih besar.")
