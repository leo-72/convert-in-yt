import os, re, shutil, tempfile, threading, time, uuid
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from flask import Flask, g, jsonify, render_template, request, send_file
import queue
import yt_dlp
from ringkas import GagalRangkum, kuota, rangkum, rangkum_file, tanya
import json
import math
from kompres import MB, GagalKompres, kompres
from lampiran import jadi_parts
from urllib.request import urlopen

app = Flask(__name__)
MAX_UPLOAD = 60 * 1024 * 1024  # batas unggah rangkuman; dikirim lewat Gemini Files API
app.config["MAX_CONTENT_LENGTH"] = MAX_UPLOAD + 64 * 1024
MAX_COMPRESS = (
    int(os.environ.get("MAKS_KOMPRES_MB") or 1024) * MB
)  # batas unggah kompres
MAKS_PROSES = int(os.environ.get("MAKS_PROSES") or 2)  # unduh/kompres bersamaan
MAKS_ANTREAN = int(os.environ.get("MAKS_ANTREAN") or 50)  # yang boleh menunggu giliran
slot = threading.BoundedSemaphore(MAKS_PROSES + MAKS_ANTREAN)  # berjalan + menunggu
tugas = queue.Queue()
antrean = []  # ID yang masih menunggu, urut dari yang paling lama
SIBUK = "Server sedang sibuk. Coba lagi sebentar."
MEDIA_TYPES = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".avi": "video/x-msvideo",
    ".mpg": "video/mpeg",
    ".mpeg": "video/mpeg",
    ".wmv": "video/wmv",
    ".flv": "video/x-flv",
    ".3gp": "video/3gpp",
}


@app.get("/api/kuota")
def cek_kuota():
    data = kuota()
    if MODE == "publik":  # jatah milik alamat IP pengunjung ini
        ip, kini = alamat_ip(), time.time()
        with kunci_riwayat:
            data["jatah"] = {
                nama: {
                    "batas": BATAS[path][0],
                    "terpakai": sum(
                        kini - t < BATAS[path][1] for t in riwayat.get((path, ip), [])
                    ),
                }
                for nama, path in (("rangkum", "/api/summary"), ("tanya", "/api/tanya"))
            }
    return jsonify(data)


@app.errorhandler(404)
def halaman_hilang(e):
    if request.path.startswith("/api/"):
        return jsonify(error="Tidak ditemukan."), 404
    return render_template("404.html"), 404


@app.errorhandler(413)
def upload_terlalu_besar(_):
    if request.path == "/api/compress":
        return jsonify(error=f"Ukuran file maksimal {MAX_COMPRESS // MB} MB."), 413
    return jsonify(error=f"Ukuran file maksimal {MAX_UPLOAD // MB} MB."), 413


# publik = rangkum + kompres, generate = MP3/MP4 saja, semua = untuk lokal
MODE = os.environ.get("MODE") or "semua"
ROOT = (
    Path(tempfile.gettempdir()) / f"yt-converter-{MODE}"
)  # folder terpisah per layanan
TERTUTUP = {
    "publik": ("/api/generate",),
    "generate": ("/api/summary", "/api/tanya", "/api/compress", "/api/kuota"),
    "semua": (),
}[MODE]


@app.before_request
def batasi_fitur():
    if request.path in TERTUTUP:
        return jsonify(error="Fitur ini tidak tersedia."), 404


# (jumlah, jendela detik) per alamat IP, hanya untuk situs publik
BATAS = {
    "/api/compress": (int(os.environ.get("BATAS_KOMPRES_PER_JAM") or 5), 3600),
    "/api/summary": (int(os.environ.get("BATAS_RANGKUM_PER_HARI") or 3), 86400),
    "/api/tanya": (int(os.environ.get("BATAS_TANYA_PER_HARI") or 10), 86400),
}
riwayat = {}
kunci_riwayat = threading.Lock()


def alamat_ip():
    return request.headers.get("X-Real-IP") or request.remote_addr  # diisi Nginx


@app.before_request
def batasi_pemakaian():
    if MODE != "publik" or request.method != "POST" or request.path not in BATAS:
        return
    jumlah, jendela = BATAS[request.path]
    ip = alamat_ip()
    with kunci_riwayat:
        kini = time.time()
        daftar = riwayat.setdefault((request.path, ip), [])
        daftar[:] = [t for t in daftar if kini - t < jendela]
        if len(daftar) >= jumlah:
            tunggu = int((daftar[0] + jendela - kini) // 60) + 1
            jam, menit = divmod(tunggu, 60)
            lama = " ".join(
                x
                for x in (
                    f"{jam} Jam" if jam else "",
                    f"{menit} Menit" if menit else "",
                )
                if x
            )
            return jsonify(
                error=f"Batas pemakaian tercapai. Coba lagi dalam {lama}.",
                tunggu=tunggu,
            ), 429
        daftar.append(kini)
        g.catatan = (daftar, kini)


@app.after_request
def kembalikan_jatah(respons):
    catatan = g.pop("catatan", None)
    if catatan and respons.status_code >= 400:  # permintaan gagal tidak dihitung
        with kunci_riwayat:
            if catatan[1] in catatan[0]:
                catatan[0].remove(catatan[1])
    return respons


@app.get("/privasi")
def privasi():
    return render_template("privasi.html", kontak=os.environ.get("KONTAK_EMAIL", ""))


def tautan_donasi():
    if MODE == "generate":
        return []
    daftar = (("Saweria", "DONASI_SAWERIA"), ("Trakteer", "DONASI_TRAKTEER"))
    return [
        (nama, url)
        for nama, env in daftar
        if (url := os.environ.get(env, "")).startswith("https://")
    ]


jobs = {}
summaries = {}  # cache supaya video yang sama tidak memakai kuota dua kali


def video_id(url):
    """Ambil ID video dari link YouTube. Parameter seperti ?si= diabaikan."""
    try:
        u = urlparse(url.strip())
        host = (u.hostname or "").lower()
    except ValueError:
        return None
    parts = u.path.strip("/").split("/")
    vid = None
    if host == "youtu.be":
        vid = parts[0]
    elif host in (
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
    ):
        if parts[0] == "watch":
            vid = parse_qs(u.query).get("v", [None])[0]
        elif parts[0] in ("shorts", "live", "embed") and len(parts) > 1:
            vid = parts[1]
    return vid if vid and re.fullmatch(r"[\w-]{11}", vid) else None


def safe_name(title):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "", title).strip(" .")
    return name[:150] or "video"


# None = bawaan yt-dlp; sisanya cadangan kalau YouTube membalas 403
CLIENTS = [None, None, None, ["android"], ["visionos", "web_embedded", "mweb"]]
QUALITY = {"mp3": ("128", "192", "320"), "mp4": ("360", "720", "1080")}

# Opsional, untuk server yang IP-nya diblokir YouTube
COOKIES = Path(__file__).with_name("cookies.txt")


class VideoDitolak(Exception):
    pass


def proxy_sesi():
    """Proxy untuk satu percobaan. DataImpulse rotating bisa ganti IP di tengah unduhan
    (YouTube membalas 403), jadi IP dikunci dengan sessid."""
    proxy = os.environ.get("YT_PROXY", "")
    u = urlparse(proxy)
    if (
        u.hostname != "gw.dataimpulse.com"
        or u.port not in (823, 824)
        or not u.username
        or "sessid." in u.username
    ):
        return proxy
    akun, _, host = u.netloc.rpartition("@")
    nama, pemisah, sandi = akun.partition(":")
    nama += (";" if "__" in nama else "__") + f"sessid.{uuid.uuid4().hex[:12]}"
    return u._replace(netloc=f"{nama}{pemisah}{sandi}@{host}").geturl()


def saring(info, *, incomplete=False):
    if info.get("is_live"):
        raise VideoDitolak("Siaran langsung belum bisa diunduh.")


def alasan_gagal(e):
    teks = str(e).lower()
    if "407" in teks or "402" in teks or "proxy" in teks:
        return "Proxy gagal. Cek username, password, dan sisa kuota DataImpulse."
    if "not a bot" in teks or "429" in teks:
        return "YouTube memblokir IP server ini. Isi YT_PROXY di .env atau tambahkan cookies.txt (lihat README)."
    if "403" in teks:
        return "YouTube menolak unduhan (403). Perbarui yt-dlp; kalau di server, isi YT_PROXY atau cookies.txt."
    if "private" in teks or "unavailable" in teks:
        return "Video ini privat atau tidak tersedia."
    if "ffmpeg" in teks:
        return "FFmpeg belum terpasang atau gagal memproses file."
    return "Unduhan gagal. Lihat log server untuk detailnya."


def convert(job_id, vid, fmt, quality):
    job = jobs[job_id]
    folder = ROOT / job_id
    folder.mkdir(parents=True, exist_ok=True)

    def progress(d):
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        info = d.get("info_dict") or {}
        # MP4 diunduh dua kali (gambar lalu suara): gabungkan jadi satu progres 0-100
        hanya_gambar = fmt == "mp4" and info.get("acodec") == "none"
        hanya_suara = fmt == "mp4" and info.get("vcodec") == "none"
        if d["status"] == "downloading" and total:
            p = min(d["downloaded_bytes"] / total, 1)
            p = p * 90 if hanya_gambar else 90 + p * 10 if hanya_suara else p * 100
            job.update(status="downloading", progress=max(job["progress"], int(p)))
        elif d["status"] == "finished" and not hanya_gambar:
            # FFmpeg tidak melapor progres di sini: taksir kasar dari durasi video
            estimasi = (info.get("duration") or 0) / (30 if fmt == "mp3" else 150)
            job.update(status="processing", progress=100, estimasi=estimasi)

    opts = {
        "outtmpl": str(folder / "%(id)s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "progress_hooks": [progress],
        "match_filter": saring,
        "socket_timeout": 30,
        "concurrent_fragment_downloads": 4,
    }
    if fmt == "mp3":
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": quality,
            }
        ]
    else:
        opts["format"] = (
            f"bv*[vcodec^=avc1][height<={quality}]+ba[ext=m4a]/b[height<={quality}]/bv*[height<={quality}]+ba/b"
        )
        opts["merge_output_format"] = "mp4"
        opts["postprocessors"] = [
            {"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}
        ]

    galat = None
    for n, clients in enumerate(CLIENTS, 1):
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
        job.update(status="downloading", progress=0, attempt=n)
        if clients:
            opts["extractor_args"] = {"youtube": {"player_client": clients}}
        if proxy := proxy_sesi():  # sesi baru tiap percobaan = IP baru
            opts["proxy"] = proxy
        try:
            if COOKIES.exists():  # pakai salinan: yt-dlp menulis ulang file cookies
                opts["cookiefile"] = shutil.copy(COOKIES, folder / "cookies.txt")
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(
                    f"https://www.youtube.com/watch?v={vid}", download=True
                )
            path = folder / f"{vid}.{fmt}"
            if not path.exists():
                raise FileNotFoundError("File hasil tidak ditemukan")
            (folder / "cookies.txt").unlink(missing_ok=True)
            job.update(
                status="done",
                progress=100,
                path=path,
                created=time.time(),
                filename=f"{safe_name(info['title'])}.{fmt}",
                size=path.stat().st_size,
            )
            return
        except VideoDitolak as e:
            job.update(status="error", error=str(e))
            shutil.rmtree(folder, ignore_errors=True)
            return
        except Exception as e:
            galat = e
            app.logger.error("Percobaan %s gagal: %s", n, e)
    (folder / "cookies.txt").unlink(missing_ok=True)
    job.update(status="error", error=alasan_gagal(galat))


def cleanup():
    batas = time.time() - 3600
    for job_id, job in list(jobs.items()):
        if job["status"] in ("done", "error") and job["created"] < batas:
            shutil.rmtree(ROOT / job_id, ignore_errors=True)
            jobs.pop(job_id, None)
    # sisa dari sebelum restart
    for folder in ROOT.glob("*"):
        try:
            if folder.name not in jobs and folder.stat().st_mtime < batas:
                shutil.rmtree(folder, ignore_errors=True)
        except OSError:
            pass


def bersih_berkala():
    while True:
        try:
            cleanup()
        except Exception:
            app.logger.exception("Gagal membersihkan file lama")
        time.sleep(600)


threading.Thread(target=bersih_berkala, daemon=True).start()


def pekerja():
    while True:
        fungsi, job_id, args, status_awal = tugas.get()
        try:
            antrean.remove(job_id)
            jobs[job_id]["status"] = status_awal
            fungsi(job_id, *args)
        except Exception:
            app.logger.exception("Proses gagal")
            jobs[job_id].update(status="error", error="Proses gagal. Coba lagi.")
        finally:
            slot.release()


for _ in range(MAKS_PROSES):
    threading.Thread(target=pekerja, daemon=True).start()


def mulai_proses(fungsi, job_id, *args):
    """Masukkan ke antrean; slot harus sudah dipegang dan dilepas oleh pekerja."""
    status_awal = jobs[job_id]["status"]
    jobs[job_id]["status"] = "queued"
    antrean.append(job_id)
    tugas.put((fungsi, job_id, args, status_awal))


@app.get("/healthz")
def sehat():
    return "ok"


@app.get("/")
def index():
    audio = [t for t in MEDIA_TYPES if MEDIA_TYPES[t].startswith("audio/")] + [
        ".m4a",
        ".opus",
    ]
    video = [t for t in MEDIA_TYPES if t not in audio] + [".mkv"]
    nama_format = lambda daftar: ", ".join(t[1:].upper() for t in daftar)
    return render_template(
        "index.html",
        mode=MODE,
        donasi=tautan_donasi(),
        harga_unit=int(os.environ.get("DONASI_UNIT_RUPIAH") or 5000),
        media_extensions=",".join(MEDIA_TYPES),
        format_audio=nama_format(audio),
        format_video=nama_format(video),
        compress_extensions=",".join(COMPRESS_TYPES),
        max_compress_mb=MAX_COMPRESS // MB,
        max_upload_mb=MAX_UPLOAD // (1024 * 1024),
    )


@app.get("/api/info")
def info():
    vid = video_id(request.args.get("url", ""))
    if not vid:
        return jsonify(error="Link YouTube tidak dikenali."), 400
    api = f"https://www.youtube.com/oembed?format=json&url=https://youtu.be/{vid}"
    try:
        with urlopen(api, timeout=8) as r:
            data = json.load(r)
    except Exception:
        return jsonify(error="Pratinjau tidak tersedia, tapi tetap bisa dicoba."), 502
    return jsonify(
        title=data["title"],
        author=data["author_name"],
        thumb=f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
    )


@app.post("/api/summary")
def summary():
    if request.mimetype == "multipart/form-data":
        berkas = request.files.get("file")
        if not berkas or not berkas.filename:
            return jsonify(error="Pilih file audio atau video."), 400
        mime = MEDIA_TYPES.get(Path(berkas.filename).suffix.lower())
        if not mime:
            return jsonify(error="Format file ini belum didukung."), 415
        with tempfile.TemporaryDirectory() as folder:  # lewat disk, supaya hemat RAM
            sumber = Path(folder) / "sumber"
            berkas.save(sumber)
            ukuran = sumber.stat().st_size
            if ukuran > MAX_UPLOAD:
                return upload_terlalu_besar(None)
            if not ukuran:
                return jsonify(error="File kosong."), 400
            mulai = time.perf_counter()
            try:
                hasil = rangkum_file(sumber, mime)
            except GagalRangkum as e:
                app.logger.error("Rangkuman file gagal: %s (%s)", e, e.__cause__)
                return jsonify(error=str(e)), 502
        return jsonify(
            **hasil,
            duration_seconds=round(time.perf_counter() - mulai, 2),
            cached=False,
        )
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify(error="Permintaan rangkuman tidak valid."), 400
    vid = video_id(str(data.get("url", "")))
    if not vid:
        return jsonify(error="Link YouTube tidak dikenali."), 400
    hasil = summaries.get(vid)
    if hasil is not None:
        return jsonify(**hasil, cached=True)
    mulai = time.perf_counter()
    try:
        hasil = rangkum(vid)
    except GagalRangkum as e:
        app.logger.error("Rangkuman gagal: %s (%s)", e, e.__cause__)
        return jsonify(error=str(e)), 502
    hasil = {**hasil, "duration_seconds": round(time.perf_counter() - mulai, 2)}
    summaries[vid] = hasil
    return jsonify(**hasil, cached=False)


@app.post("/api/tanya")
def tanya_lanjutan():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    pertanyaan = str(data.get("pertanyaan") or "").strip()
    rangkuman, lama = data.get("rangkuman"), data.get("riwayat")
    # tab AI Agents (ada "bidang") boleh prompt panjang, mis. menempel kode atau soal
    maks = 4000 if isinstance(rangkuman, dict) and "bidang" in rangkuman else 500
    if not pertanyaan or len(pertanyaan) > maks:
        return jsonify(error=f"Tulis pertanyaan, maksimal {maks} karakter."), 400
    if not isinstance(rangkuman, dict) or len(json.dumps(rangkuman)) > 60000:
        return jsonify(error="Rangkuman tidak valid. Rangkum ulang videonya."), 400
    lama = [
        {k: str(x.get(k, ""))[:8000] for k in ("tanya", "jawab")}
        for x in (lama if isinstance(lama, list) else [])[-(8 if isinstance(rangkuman, dict) and "bidang" in rangkuman else 4):]
        if isinstance(x, dict)
    ]
    berkas = data.get("berkas") or []
    if berkas and ("bidang" not in rangkuman or not isinstance(berkas, list) or len(berkas) > 5
                   or not all(isinstance(f, dict) for f in berkas)
                   or sum(len(str(f.get("data") or "")) for f in berkas) > 14 * MB):
        return jsonify(error="Lampiran maksimal 5 file, total 10 MB."), 400
    try:
        sumber = []  # file teks dari dalam ZIP, dikembalikan agar bisa ditambal di browser
        lampiran = jadi_parts(berkas, sumber)
        proyek = data.get("proyek") or []
        if proyek and "bidang" in rangkuman:
            teks = "\n".join(f"--- {p.get('nama')} ---\n{p.get('isi')}" for p in proyek if isinstance(p, dict))
            if len(teks) > 200_000:
                return jsonify(error="Berkas proyek terlalu besar. Muat ulang halaman, lalu lampirkan file yang diperlukan saja."), 400
            lampiran.insert(0, {"text": f"Berkas proyek (versi terkini):\n{teks}"})
    except ValueError as e:
        return jsonify(error=str(e)), 400
    try:
        return jsonify(**tanya(rangkuman, pertanyaan, lama, str(data.get("model") or ""), lampiran), sumber=sumber)
    except GagalRangkum as e:
        app.logger.error("Tanya lanjutan gagal: %s (%s)", e, e.__cause__)
        return jsonify(error=str(e)), 502


@app.post("/api/generate")
def generate():
    cleanup()
    data = request.get_json(silent=True) or {}
    vid, fmt = video_id(str(data.get("url", ""))), data.get("format")
    if not vid:
        return jsonify(
            error="Link tidak valid. Contoh: https://youtu.be/xxxxxxxxxxx"
        ), 400
    if fmt not in ("mp3", "mp4"):
        return jsonify(error="Pilih format mp3 atau mp4."), 400
    quality = str(data.get("quality"))
    if quality not in QUALITY[fmt]:
        quality = QUALITY[fmt][1]
    if not slot.acquire(blocking=False):
        return jsonify(error=SIBUK), 429
    job_id = uuid.uuid4().hex
    jobs[job_id] = {"status": "downloading", "progress": 0, "created": time.time()}
    mulai_proses(convert, job_id, vid, fmt, quality)
    return jsonify(id=job_id)


COMPRESS_TYPES = {*MEDIA_TYPES, ".m4a", ".mkv", ".opus"}


def proses_kompres(job_id, sumber, nama, target):
    job = jobs[job_id]
    try:
        hasil = kompres(
            sumber,
            sumber.parent,
            target,
            lambda x, n: job.update(progress=int(x * 100), attempt=n),
        )
        job.update(
            status="done",
            progress=100,
            path=hasil,
            size=hasil.stat().st_size,
            filename=f"{safe_name(nama)}-kompres{hasil.suffix}",
        )
    except GagalKompres as e:
        job.update(status="error", error=str(e))
    except Exception:
        app.logger.exception("Kompres gagal")
        job.update(status="error", error="Kompres gagal. Coba lagi.")
    finally:
        sumber.unlink(missing_ok=True)


@app.post("/api/compress")
def compress():
    request.max_content_length = MAX_COMPRESS + MB
    cleanup()
    berkas = request.files.get("file")
    if not berkas or not berkas.filename:
        return jsonify(error="Pilih file audio atau video."), 400
    nama = Path(berkas.filename)
    if nama.suffix.lower() not in COMPRESS_TYPES:
        return jsonify(error="Format file ini belum didukung."), 415
    try:
        target = float(request.form.get("target_mb", ""))
    except ValueError:
        target = 0
    if not (math.isfinite(target) and target > 0):
        return jsonify(error="Isi ukuran target dalam MB."), 400
    if not slot.acquire(blocking=False):
        return jsonify(error=SIBUK), 429
    job_id = uuid.uuid4().hex
    folder = ROOT / job_id
    dimulai = False
    try:
        folder.mkdir(parents=True)
        sumber = folder / f"sumber{nama.suffix.lower()}"
        berkas.save(sumber)
        if target * MB >= sumber.stat().st_size:
            return jsonify(error="Target harus lebih kecil dari ukuran file asli."), 400
        jobs[job_id] = {"status": "processing", "progress": 0, "created": time.time()}
        mulai_proses(proses_kompres, job_id, sumber, nama.stem, target)
        dimulai = True
    finally:
        if not dimulai:
            jobs.pop(job_id, None)
            shutil.rmtree(folder, ignore_errors=True)
            slot.release()
    return jsonify(id=job_id)


@app.get("/api/status/<job_id>")
def status(job_id):
    job = jobs.get(job_id)
    if not job:
        return jsonify(error="Proses tidak ditemukan. Silakan generate ulang."), 404
    data = {k: v for k, v in dict(job).items() if k not in ("path", "created")}
    if data["status"] == "queued":
        tunggu = list(antrean)
        data["posisi"] = tunggu.index(job_id) + 1 if job_id in tunggu else 1
    return jsonify(data)


@app.get("/api/download/<job_id>")
def download(job_id):
    job = jobs.get(job_id)
    if not job or job["status"] != "done":
        return "File belum tersedia", 404
    return send_file(job["path"], as_attachment=True, download_name=job["filename"])


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)
