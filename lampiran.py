"""Ubah file lampiran chat menjadi "parts" untuk Gemini."""
import base64
import io
import re
import zipfile

MEDIA = {"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp",
         "heic": "image/heic", "pdf": "application/pdf", "mp3": "audio/mpeg", "wav": "audio/wav",
         "m4a": "audio/mp4", "ogg": "audio/ogg", "flac": "audio/flac", "mp4": "video/mp4",
         "webm": "video/webm", "mov": "video/quicktime"}
MAKS_TEKS = 200_000  # karakter per file


def _teks(isi):
    if b"\0" in isi[:4096]:
        return None
    return isi.decode("utf-8", "replace")


def _isi_zip(data, office, sumber):
    """Baca file teks di dalam ZIP/dokumen Office, dengan batas (cegah zip bomb)."""
    hasil, sisa = [], MAKS_TEKS
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for info in z.infolist():
            nama = info.filename
            if info.is_dir() or sisa <= 0 or "node_modules/" in nama or ".git/" in nama:
                continue
            if office and not re.match(r"(word/document|ppt/slides/slide\d+|xl/sharedStrings|xl/worksheets/sheet\d+)\.xml$", nama):
                continue
            with z.open(info) as f:
                teks = _teks(f.read(sisa * (8 if office else 1)))
            if teks is None:
                continue
            if office:
                teks = re.sub(r"<[^>]+>", " ", re.sub(r"</(w:p|a:p|row|si)>", "\n", teks))
                teks = re.sub(r"[ \t]+", " ", teks)
            if not office and len(teks) < sisa:  # hanya file utuh yang boleh ditambal
                sumber.append({"nama": nama, "isi": teks})
            hasil.append(f"--- {nama} ---\n{teks[:sisa]}")
            sisa -= len(teks)
    return "\n".join(hasil)


def jadi_parts(daftar, sumber):
    """daftar: [{"nama", "data" (base64)}]. ValueError jika file tidak bisa dibaca."""
    parts = []
    for f in daftar:
        nama = str(f.get("nama") or "file")[:200]
        ext = nama.rsplit(".", 1)[-1].lower()
        try:
            data = base64.b64decode(str(f.get("data") or ""), validate=True)
            if ext in MEDIA:
                parts.append({"text": f"Lampiran: {nama}"})
                parts.append({"inline_data": {"mime_type": MEDIA[ext], "data": f["data"]}})
                continue
            if ext in ("zip", "docx", "xlsx", "pptx"):
                teks = _isi_zip(data, ext != "zip", sumber)
            else:
                teks = _teks(data)
        except Exception as e:  # base64/zip rusak atau terenkripsi
            raise ValueError(f"File {nama} rusak atau tidak bisa dibuka.") from e
        if not teks:
            raise ValueError(f"Isi file {nama} tidak bisa dibaca AI.")
        parts.append({"text": f"Lampiran {nama}:\n{teks[:MAKS_TEKS]}"})
    return parts
