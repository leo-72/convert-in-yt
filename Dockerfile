FROM python:3.13-slim

# FFmpeg untuk konversi/kompres, Deno untuk yt-dlp membaca YouTube
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY --from=denoland/deno:bin-2.5.6 /deno /usr/local/bin/deno

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt gunicorn==23.0.0

COPY app.py ringkas.py kompres.py lampiran.py ./
COPY templates templates
COPY static static

# jalankan bukan sebagai root
RUN useradd --create-home app
USER app

EXPOSE 8000
# 1 worker: daftar proses disimpan di memori, jadi tidak boleh terpecah
CMD ["gunicorn", "--bind", "0.0.0.0:8000", "--workers", "1", "--threads", "8", "--timeout", "0", "app:app"]
