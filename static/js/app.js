const $ = id => document.getElementById(id);
const Q = { mp3: [['128', '128 kbps'], ['192', '192 kbps'], ['320', '320 kbps']], mp4: [['360', '360p'], ['720', '720p'], ['1080', '1080p']] };
let format = 'mp3', quality = '192', timer;

function choices(box, list, current, pick) {
  box.replaceChildren(...list.map(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.setAttribute('aria-pressed', value === current);
    b.onclick = () => pick(value);
    return b;
  }));
}
function render() {
  document.body.className = format;
  choices($('formats'), [['mp3', 'MP3 audio'], ['mp4', 'MP4 video']], format, v => {
    format = v; quality = v === 'mp3' ? '192' : '720'; render();
  });
  choices($('qualities'), Q[format], quality, v => { quality = v; render(); });
  $('go').textContent = 'Generate ' + format.toUpperCase();
}
// Segarkan jatah begitu permintaan mulai (sudah dicatat server) dan selesai
function pantauKuota(path, janji) {
  if (path !== '/api/summary' && path !== '/api/tanya') return janji;
  setTimeout(muatKuota, 500);
  return janji.finally(muatKuota);
}
function api(path, options) {
  return pantauKuota(path, minta(path, options));
}
async function minta(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({
    error: res.status === 413 ? 'File terlalu besar untuk server.' : `Server bermasalah (${res.status}). Coba lagi.`
  }));
  if (!res.ok || data.status === 'error') throw Object.assign(new Error(data.error), { tunggu: data.tunggu });
  return data;
}
function preview() {
  clearTimeout(timer);
  $('preview').hidden = true;
  $('preview-message').textContent = '';
  const url = $('url').value.trim();
  if (!url) return;
  timer = setTimeout(async () => {
    try {
      const d = await api('/api/info?url=' + encodeURIComponent(url));
      if (url !== $('url').value.trim()) return;
      $('thumb').src = d.thumb; $('title').textContent = d.title; $('author').textContent = d.author;
      $('preview').hidden = false;
    } catch (e) {
      if (url === $('url').value.trim()) $('preview-message').textContent = e.message;
    }
  }, 400);
}
function setUrl(text) { $('url').value = text; preview(); }
$('url').oninput = preview;
async function tempelLink(input, pesan, isi = teks => { input.value = teks; }) {
  let teks;
  try { teks = (await navigator.clipboard.readText()).trim(); }
  catch { teks = ''; }
  if (input.disabled) return;
  if (pesan.hasAttribute('role')) pesan.hidden = !!teks;
  pesan.textContent = teks ? '' : 'Tempel manual di kolom link (Ctrl+V atau ⌘V).';
  if (teks) isi(teks);
  else input.focus();
}
$('paste').onclick = () => tempelLink($('url'), $('preview-message'), setUrl);
const panel = $('panel');
panel.ondragover = e => { e.preventDefault(); panel.classList.add('drag'); };
panel.ondragleave = () => panel.classList.remove('drag');
panel.ondrop = e => { e.preventDefault(); panel.classList.remove('drag'); setUrl(e.dataTransfer.getData('text')); };

function notify(message, error = false) {
  $('notice').classList.toggle('error', error);
  $('notice').textContent = message;
}

// Meteran gelombang. percent = null berarti lamanya belum bisa diukur.
function meter(box, { title, percent = null, info = '' }) {
  let m = box.querySelector('.meter');
  if (!m) {
    m = Object.assign(document.createElement('div'), { className: 'meter' });
    m.innerHTML = '<output aria-hidden="true"></output><div class="wave" role="progressbar" aria-valuemin="0" aria-valuemax="100">'
      + Array.from({ length: 40 }, (_, i) => `<i style="--i:${i};height:${30 + Math.abs(Math.sin(i * .7) * Math.cos(i * .23)) * 70}%"></i>`).join('')
      + '</div><p></p><small></small>';
    box.replaceChildren(m);
  }
  const wave = m.querySelector('.wave'), pasti = percent !== null;
  wave.classList.toggle('scan', !pasti);
  wave.setAttribute('aria-label', title);
  if (pasti) wave.setAttribute('aria-valuenow', percent);
  else wave.removeAttribute('aria-valuenow');
  [...wave.children].forEach((bar, i) => bar.classList.toggle('on', pasti && i < percent * .4));
  m.querySelector('output').textContent = pasti ? percent + '%' : '';
  if (m.querySelector('p').textContent !== title) m.querySelector('p').textContent = title;
  m.querySelector('small').textContent = info;
  return m;
}
const working = (title, percent, info) => meter($('status'), { title, percent, info });

const sisaWaktu = detik => detik >= 1 ? `Perkiraan selesai ${formatDurasi(detik)} lagi` : 'Sebentar lagi selesai…';
// Taksir sisa waktu dari laju progres. Progres yang mundur berarti tahap baru, jadi hitung ulang.
function penaksir() {
  let t0, p0, akhir;
  return p => {
    const kini = performance.now();
    if (t0 === undefined || p < akhir) { t0 = kini; p0 = p; }
    akhir = p;
    const lewat = (kini - t0) / 1000;
    return p > p0 && lewat >= 2 ? sisaWaktu((100 - p) * lewat / (p - p0)) : 'Menghitung perkiraan waktu…';
  };
}
// Seperti api(), tapi memakai XHR supaya progres unggah bisa dibaca
function kirimFile(path, body, progres) {
  return pantauKuota(path, new Promise((ok, gagal) => {
    const x = new XMLHttpRequest();
    x.open('POST', path);
    x.upload.onprogress = e => { if (e.lengthComputable) progres(Math.floor(e.loaded / e.total * 100)); };
    x.onload = () => {
      let data;
      try { data = JSON.parse(x.responseText); }
      catch { data = { error: x.status === 413 ? 'File terlalu besar untuk server.' : `Server bermasalah (${x.status}). Coba lagi.` }; }
      if (x.status >= 200 && x.status < 300) ok(data);
      else gagal(new Error(data.error));
    };
    x.onerror = () => gagal(new Error('Unggahan gagal. Cek koneksi lalu coba lagi.'));
    x.send(body);
  }));
}
$('go').onclick = async () => {
  $('go').disabled = true;
  notify('');
  $('status').textContent = '';
  working('Menghubungi YouTube…', 0);
  try {
    const { id } = await api('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: $('url').value, format, quality })
    });
    let job, targetProses;
    const taksir = penaksir();
    do {
      await new Promise(r => setTimeout(r, 800));
      job = await api('/api/status/' + id);
      if (job.status === 'downloading')
        working(job.attempt > 1 ? 'Mencoba jalur cadangan…' : 'Mengunduh dari YouTube…', job.progress, taksir(job.progress));
      if (job.status === 'queued') working(`Menunggu giliran (posisi ${job.posisi})…`);
      if (job.status === 'processing') {
        targetProses ??= performance.now() + (job.estimasi || 0) * 1000;
        working('Mengonversi file…', null, sisaWaktu((targetProses - performance.now()) / 1000));
      }
    } while (job.status !== 'done');
    const name = document.createElement('p');
    name.textContent = `${job.filename} (${(job.size / 1048576).toFixed(1)} MB)`;
    const unduh = Object.assign(document.createElement('a'), { className: 'dl', href: '/api/download/' + id, download: job.filename, textContent: 'Unduh file' });
    $('status').replaceChildren(name, unduh);
    notify('Generate berhasil! File siap diunduh.');
  } catch (e) {
    $('status').textContent = e.message || 'Server tidak merespons. Coba lagi.';
  }
  $('go').disabled = false;
};
const JENIS = {
  perbincangan: 'Perbincangan', tutorial: 'Tutorial', edukasi: 'Edukasi',
  musik: 'Musik', film: 'Film', lainnya: 'Rangkuman media'
};
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const formatDurasi = detik => {
  if (detik < 1) return 'kurang dari 1 detik';
  const total = Math.round(detik);
  const jam = Math.floor(total / 3600), menit = Math.floor(total / 60) % 60;
  if (jam) return `${jam} jam ${menit} menit`;
  return menit ? `${menit} menit ${total % 60} detik` : `${total} detik`;
};
function pilihTab(aktif) {
  for (const [tab, isi] of [['generate', 'panel'], ['summary', 'summary-panel'], ['compress', 'compress-panel'], ['agen', 'agen-panel']]) {
    $(isi).hidden = tab !== aktif;
    $('tab-' + tab).setAttribute('aria-pressed', tab === aktif);
  }
}
for (const tab of ['generate', 'summary', 'compress', 'agen']) $('tab-' + tab).onclick = () => pilihTab(tab);

const mode = document.body.dataset.mode;
if (mode === 'publik') pilihTab('summary');

const sumber = $('summary-source'), link = $('summary-url'), unggah = $('summary-file');
const tempelRangkuman = $('summary-paste'), pesanTempel = $('summary-paste-message');
let tungguPratinjau;
function pratinjauRangkuman() {
  clearTimeout(tungguPratinjau);
  const url = link.value.trim();
  $('summary-preview').hidden = true;
  $('summary-preview-message').textContent = '';
  if (!url) return;
  tungguPratinjau = setTimeout(async () => {
    try {
      const d = await api('/api/info?url=' + encodeURIComponent(url));
      if (url !== link.value.trim()) return;
      $('summary-thumb').src = d.thumb;
      $('summary-title').textContent = d.title;
      $('summary-author').textContent = d.author;
      $('summary-preview').hidden = false;
    } catch (e) {
      if (url === link.value.trim()) $('summary-preview-message').textContent = e.message;
    }
  }, 400);
}
tempelRangkuman.onclick = () => tempelLink(link, pesanTempel, teks => { link.value = teks; pratinjauRangkuman(); });
link.oninput = () => { pesanTempel.textContent = ''; pesanTempel.hidden = true; pratinjauRangkuman(); };
function pilihSumber(sibuk = false) {
  const file = sumber.value === 'file';
  $('summary-url-field').hidden = file;
  $('summary-file-field').hidden = !file;
  link.required = !file;
  unggah.required = file;
  tempelRangkuman.disabled = link.disabled = sibuk || file;
  unggah.disabled = sibuk || !file;
  sumber.disabled = $('sum').disabled = sibuk;
}
sumber.onchange = () => { pilihSumber(); $('summary').textContent = ''; };
pilihSumber();

let tanyaDibukaPada = 0; // tetap terkunci walau merangkum video lain

function formatTunggu(menit) {
  const jam = Math.floor(menit / 60), sisa = menit % 60;
  return [jam && `${jam} Jam`, sisa && `${sisa} Menit`].filter(Boolean).join(' ');
}

// Estimasi waktu jawab: tebakan awal, lalu disesuaikan dengan durasi nyata tiap model
const lamaModel = {};
function hitungMundur(wadah, model, panjang) {
  const mulai = Date.now();
  let perkiraan = Math.round(lamaModel[model] || (/lite/.test(model) ? 8 : /gemma/.test(model) ? 30 : 20) + panjang / 200);
  const berjalan = () => Math.round((Date.now() - mulai) / 1000);
  const tampil = () => {
    const sisa = perkiraan - berjalan();
    wadah.textContent = sisa > 0 ? `Mencari jawaban… estimasi selesai ±${sisa} detik lagi`
      : `Sedikit lebih lama dari perkiraan… sudah ${berjalan()} detik`;
  };
  const jadwal = setInterval(tampil, 1000);
  tampil();
  return {
    lampiran(berkas) {  // ±5 detik tambahan per MB lampiran
      perkiraan += Math.round(berkas.reduce((n, f) => n + f.data.length, 0) / 1400000 * 5);
      tampil();
    },
    selesai(dipakai) { clearInterval(jadwal); return lamaModel[dipakai] = Math.max(1, berjalan()); },
    henti: () => clearInterval(jadwal)
  };
}

// Tampilan besar sebuah lampiran; tutup dengan ✕, Esc, atau klik di luar
function lihatFile(f) {
  const d = el('dialog', ''), kepala = el('div', ''), url = URL.createObjectURL(f);
  const jenis = f.type.split('/')[0];
  d.className = 'lihat';
  let isi;
  if (jenis === 'image') isi = Object.assign(el('img', ''), { src: url, alt: f.name });
  else if (jenis === 'video' || jenis === 'audio') isi = Object.assign(el(jenis, ''), { src: url, controls: true });
  else if (f.type === 'application/pdf') isi = Object.assign(el('iframe', ''), { src: url, title: f.name });
  else if (bisaDibaca(f)) {
    isi = el('pre', 'Memuat…');
    f.text().then(t => { isi.textContent = t.slice(0, 200000); });
  } else isi = el('p', 'Isi file ini tidak bisa ditampilkan di browser. Unduh untuk membukanya.');
  const ambil = Object.assign(el('a', 'Unduh'), { href: url, download: f.name });
  const tutup = Object.assign(el('button', '✕'), { type: 'button', title: 'Tutup' });
  tutup.onclick = () => d.close();
  kepala.append(el('strong', `${f.name} · ${Math.max(1, Math.round(f.size / 1024))} KB`), ambil, tutup);
  d.append(kepala, isi);
  d.onclick = e => { if (e.target === d) d.close(); };
  d.onclose = () => { d.remove(); URL.revokeObjectURL(url); };
  document.body.append(d);
  d.showModal();
}

// Kartu preview lampiran: gambar/video/audio/PDF/teks ditampilkan isinya
function kartuFile(f) {
  const kartu = el('figure', ''), url = URL.createObjectURL(f);
  const jenis = f.type.split('/')[0];
  let isi;
  if (jenis === 'image') isi = Object.assign(el('img', ''), { src: url, alt: f.name });
  else if (jenis === 'video' || jenis === 'audio') isi = Object.assign(el(jenis, ''), { src: url, controls: true });
  else if (f.type === 'application/pdf') isi = Object.assign(el('iframe', ''), { src: url, title: f.name });
  else if (bisaDibaca(f)) {
    isi = el('pre', '');
    f.slice(0, 600).text().then(t => { isi.textContent = t; });
  } else isi = el('div', '📄');
  kartu.append(isi, el('figcaption', f.name));
  kartu.tabIndex = 0;
  kartu.title = 'Klik untuk melihat lebih besar';
  kartu.onclick = e => { if (!e.target.closest('button, audio')) lihatFile(f); };
  kartu.onkeydown = e => { if (e.key === 'Enter' && e.target === kartu) lihatFile(f); };
  return kartu;
}

const bisaDibaca = f => f.type.startsWith('text/') ||
  /\.(html?|css|m?jsx?|tsx?|json|php|py|java|c|cpp|h|cs|go|rb|rs|kt|swift|sql|md|txt|csv|xml|yml|yaml|env|sh|vue|svg)$/i.test(f.name);

// Lampiran lewat tombol atau paste; mengembalikan pembaca file untuk dikirim
function pasangLampiran(form, bawah, input) {
  let file = [];
  const pilih = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true });
  const tombol = Object.assign(el('button', '📎 File'), { type: 'button', className: 'lampir' });
  const daftar = el('div', '');
  daftar.className = 'lampiran';
  const tampil = () => daftar.replaceChildren(...file.map(f => {
    const kartu = kartuFile(f);
    const b = Object.assign(el('button', '✕'), { type: 'button', title: `Hapus ${f.name}` });
    b.onclick = () => { file = file.filter(x => x !== f); tampil(); };
    kartu.append(b);
    return kartu;
  }));
  const tambah = masuk => {
    const baru = [...file, ...masuk];
    if (baru.length > 5 || baru.reduce((n, f) => n + f.size, 0) > 10 * 1024 * 1024)
      return daftar.append(el('small', 'Maksimal 5 file, total 10 MB.'));
    file = baru;
    tampil();
  };
  tombol.onclick = () => pilih.click();
  pilih.onchange = () => { tambah(pilih.files); pilih.value = ''; };
  input.addEventListener('paste', e => {
    if (!e.clipboardData.files.length) return;  // teks biasa ditempel seperti umumnya
    e.preventDefault();
    tambah(e.clipboardData.files);
  });
  form.prepend(daftar);
  bawah.prepend(tombol, pilih);
  const baca = () => Promise.all(file.map(f => new Promise((ok, gagal) => {
    const r = new FileReader();
    r.onload = () => ok({ nama: f.name, data: r.result.split(',')[1] || '' });
    r.onerror = () => gagal(new Error(`Gagal membaca ${f.name}`));
    r.readAsDataURL(f);
  })));
  baca.ambil = () => [...file];
  baca.kosongkan = () => { file = []; tampil(); };
  return baca;
}

// Terapkan blok ```ubah ke berkas proyek, sehingga bagian lain dijamin tidak berubah
function terapkanJawaban(teks, proyek) {
  const diubah = new Set();
  const posisi = (isi, cari) => {
    const i = isi.indexOf(cari);
    if (i >= 0) return isi.indexOf(cari, i + 1) < 0 ? [i, i + cari.length] : null;
    // cadangan: abaikan perbedaan indentasi, tetapi harus cocok di satu tempat saja
    const a = isi.split('\n'), c = cari.split('\n').map(x => x.trim());
    const temu = a.map((_, n) => n).filter(n => c.every((x, k) => a[n + k]?.trim() === x));
    if (temu.length !== 1) return null;
    const awal = a.slice(0, temu[0]).join('\n').length + (temu[0] ? 1 : 0);
    return [awal, awal + a.slice(temu[0], temu[0] + c.length).join('\n').length];
  };
  let hasil = teks.replace(/\r\n/g, '\n').replace(/^```([\w+#-]*)[ \t]+([\w.\/\[\]-]+)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm, (blok, bahasa, nama, isi) => {
    if (bahasa !== 'ubah') {
      proyek.set(nama, { bahasa, isi: isi.replace(/\n$/, '') });
      return blok;
    }
    const lama = proyek.get(nama);
    const pasangan = [...isi.matchAll(/<{7} CARI\n([\s\S]*?)\n={7}\n([\s\S]*?)>{7} GANTI/g)];
    let baru = lama?.isi, gagal = !lama || !pasangan.length;
    for (const [, cari, ganti] of pasangan) {
      const p = !gagal && posisi(baru, cari);
      if (!p) { gagal = true; break; }
      baru = baru.slice(0, p[0]) + ganti.replace(/\n$/, '') + baru.slice(p[1]);
    }
    if (gagal) return `⚠️ Perubahan pada ${nama} tidak bisa diterapkan otomatis. Ganti manual:\n${blok}`;
    proyek.set(nama, { ...lama, isi: baru });
    diubah.add(nama);
    return `✏️ ${nama}: ${pasangan.length} bagian diubah, bagian lain tetap.`;
  });
  for (const nama of diubah) {
    const f = proyek.get(nama);
    hasil += `\n\n\`\`\`${f.bahasa || 'teks'} ${nama}\n${f.isi}\n\`\`\``;
  }
  return hasil;
}

function unduh(nama, blob) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nama });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ZIP tanpa kompresi, cukup untuk file teks
function buatZip(files) {
  const enc = new TextEncoder(), isiZip = [], indeks = [];
  const crc = d => { let c = -1; for (const x of d) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const rekam = (...n) => new Uint8Array(n.flatMap(([v, b]) => Array.from({ length: b }, (_, i) => (v >>> (8 * i)) & 255)));
  let posisi = 0, ukuranIndeks = 0;
  for (const f of files) {
    const nama = enc.encode(f.nama), data = enc.encode(f.isi + '\n');
    const umum = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [nama.length, 2], [0, 2]];
    const lokal = rekam([0x04034b50, 4], ...umum);
    const pusat = rekam([0x02014b50, 4], [20, 2], ...umum, [0, 2], [0, 2], [0, 2], [0, 4], [posisi, 4]);
    isiZip.push(lokal, nama, data);
    indeks.push(pusat, nama);
    posisi += lokal.length + nama.length + data.length;
    ukuranIndeks += pusat.length + nama.length;
  }
  const akhir = rekam([0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [ukuranIndeks, 4], [posisi, 4], [0, 2]);
  return new Blob([...isiZip, ...indeks, akhir], { type: 'application/zip' });
}

// Tambah tombol unduh per file, unduh ZIP, dan preview HTML di samping kode
function lengkapiHasil(jawab, proyek) {
  const akhiran = { javascript: 'js', python: 'py', markdown: 'md', bash: 'sh', text: 'txt', teks: 'txt' };
  const kotak = [...jawab.querySelectorAll('.kode-kotak')];
  const files = kotak.map((k, i) => {
    const { nama, bahasa, isi } = k.berkas;
    const bersih = (nama || '').split('/').filter(x => x && x !== '.' && x !== '..').join('/');
    const f = { nama: bersih || `kode-${i + 1}.${akhiran[bahasa] || bahasa}`, bernama: !!bersih, bahasa, isi };
    if (bersih) k.firstChild.firstChild.textContent = bersih;
    const b = Object.assign(el('button', 'Unduh'), { type: 'button' });
    b.onclick = () => unduh(f.nama.split('/').pop(), new Blob([isi]));
    k.firstChild.append(b);
    return f;
  });
  // preview & ZIP memakai seluruh proyek, termasuk file yang tidak diubah
  if (files.length) for (const [nama, f] of proyek) {
    if (!files.some(x => x.nama === nama)) files.push({ ...f, nama, bernama: true });
  }
  const untukZip = files.some(f => f.bernama) ? files.filter(f => f.bernama) : files;
  if (untukZip.length === 1 && untukZip[0].bernama) {
    const [f] = untukZip, nama = f.nama.split('/').pop();
    const b = Object.assign(el('button', `⬇ Unduh ${nama}`), { type: 'button' });
    b.onclick = () => unduh(nama, new Blob([f.isi]));
    jawab.append(b);
  } else if (untukZip.length > 1) {
    const b = Object.assign(el('button', `⬇ Unduh ZIP (${untukZip.length} file)`), { type: 'button' });
    b.onclick = () => unduh('hasil-ai.zip', buatZip(untukZip));
    jawab.append(b);
  }
  const html = files.find(f => ['html', 'svg'].includes(f.bahasa) && !f.nama.endsWith('.blade.php'));
  if (!html) return;
  let halaman = html.isi;
  for (const [bahasa, tag] of [['css', 'style'], ['javascript', 'script'], ['js', 'script']]) {
    for (const f of files.filter(x => x.bahasa === bahasa)) {
      const dasar = f.nama.split('/').pop().replace(/[.[\]]/g, '\\$&');
      const rujukan = new RegExp(tag === 'style' ? `<link[^>]*${dasar}[^>]*>` : `<script[^>]*src=[^>]*${dasar}[^>]*>\\s*</script>`, 'i');
      const sisip = `<${tag}>${f.isi}</${tag}>`;
      halaman = rujukan.test(halaman) ? halaman.replace(rujukan, () => sisip) : halaman + sisip;
    }
  }
  // tautan #bagian cukup menggulir, jangan memuat halaman lain di dalam preview
  halaman += `<script>addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(a){e.preventDefault();document.getElementById(a.hash.slice(1))?.scrollIntoView()}})</` + 'script>';
  halaman += '<style>*{scrollbar-width:thin;scrollbar-color:#6a55c8 transparent}</style>';
  const kiri = el('div', ''), kanan = el('div', ''), bingkai = el('iframe', '');
  kiri.append(...jawab.childNodes);
  bingkai.setAttribute('sandbox', 'allow-scripts');  // terisolasi dari situs ini
  bingkai.title = 'Preview hasil kode';
  bingkai.srcdoc = halaman;
  kanan.className = 'preview';
  kanan.append(el('strong', 'Preview'), bingkai);
  jawab.classList.add('ada-preview');
  jawab.append(kiri, kanan);
}

// Kotak bergaya editor kode. Semua isi lewat textContent, aman dari HTML.
const KATA_KUNCI = 'abstract and as async await break case catch class const continue def default delete do echo elif else enum export extends false final finally fn for foreach from func function if implements import in interface let match namespace new nil not null or package pass private protected public return select static struct super switch this throw true try type use var void where while with yield None True False SELECT FROM WHERE INSERT INTO UPDATE DELETE CREATE TABLE JOIN ON ORDER BY GROUP LIMIT VALUES SET AND OR NOT NULL'.split(' ');
function kotakKode(bahasa, isi, berkas) {
  const nama = (bahasa || 'teks').toLowerCase();
  const kotak = el('div', ''), kepala = el('div', ''), salin = el('button', 'Salin'), pre = el('pre', ''), code = el('code', '');
  kotak.className = 'kode-kotak';
  kotak.berkas = { nama: berkas, bahasa: nama, isi };
  salin.type = 'button';
  salin.onclick = async () => {
    try { await navigator.clipboard.writeText(isi); salin.textContent = 'Tersalin'; }
    catch { salin.textContent = 'Gagal menyalin'; }
    setTimeout(() => { salin.textContent = 'Salin'; }, 1500);
  };
  if (['prompt', 'teks', 'text', 'markdown'].includes(nama)) { code.textContent = isi; pre.className = 'bungkus'; }
  else {
    const pagar = /^(python|py|bash|sh|shell|ruby|yaml|yml|dockerfile|r)$/.test(nama) ? '#[^\n]*' : /^(sql|lua)$/.test(nama) ? '--[^\n]*' : '\/\/[^\n]*';
    const pola = new RegExp(`(${pagar}|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->|"(?:\\\\.|[^"\\\\\n])*"|'(?:\\\\.|[^'\\\\\n])*'|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_]\\w*\\b)`);
    isi.split(pola).forEach((t, i) => {
      const jenis = i % 2 === 0 ? '' : /^["']/.test(t) ? 'k-str' : /^\d/.test(t) ? 'k-num'
        : /^[A-Za-z_]/.test(t) ? (KATA_KUNCI.includes(t) ? 'k-kunci' : '') : 'k-komen';
      if (!jenis) return code.append(t);
      const span = el('span', t); span.className = jenis; code.append(span);
    });
  }
  pre.tabIndex = 0;
  pre.append(code);
  kepala.append(el('span', nama), salin);
  kotak.append(kepala, pre);
  return kotak;
}

// Ubah teks jawaban jadi paragraf dan daftar "nama – nilai" (tetap textContent, aman dari HTML)
// Markdown ringkas untuk jawaban AI Agents; semua teks dipasang sebagai textContent (aman dari HTML)
function teksKaya(wadah, teks) {
  for (const bagian of teks.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s][^*]*\*)/)) {
    const tautan = bagian.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (tautan) wadah.append(Object.assign(el('a', tautan[1]), { href: tautan[2], target: '_blank', rel: 'noopener' }));
    else if (/^`.+`$/.test(bagian)) wadah.append(el('code', bagian.slice(1, -1)));
    else if (/^\*\*.+\*\*$/.test(bagian)) wadah.append(el('strong', bagian.slice(2, -2)));
    else if (/^\*.+\*$/.test(bagian)) wadah.append(el('em', bagian.slice(1, -1)));
    else if (bagian) wadah.append(bagian);
  }
  return wadah;
}

function susunMarkdown(wadah, teks) {
  wadah.replaceChildren();
  wadah.classList.add('md');
  let kode = null, daftar = null, tabel = null;
  const tutupKode = () => { wadah.append(kotakKode(kode.bahasa, kode.isi.join('\n'), kode.nama)); kode = null; };
  for (const mentah of teks.split('\n')) {
    const baris = mentah.replace(/\r$/, ''), t = baris.trim();
    const pagar = t.match(/^```\s*([\w+#.-]*)\s*([\w.\/\[\]-]*)/);
    if (kode) {
      if (pagar && !pagar[1]) tutupKode(); else kode.isi.push(baris);
      continue;
    }
    if (pagar) { kode = { bahasa: pagar[1], nama: pagar[2], isi: [] }; daftar = tabel = null; continue; }
    if (/^\|.*\|$/.test(t)) {
      daftar = null;
      if (/^[|\s:-]+$/.test(t)) continue;  // garis pemisah judul tabel
      const sel = t.slice(1, -1).split('|');
      const jenis = tabel ? 'td' : 'th';
      if (!tabel) {
        const gulir = el('div', '');
        gulir.className = 'md-tabel';
        gulir.append(tabel = el('table', ''));
        wadah.append(gulir);
      }
      const tr = el('tr', '');
      tr.append(...sel.map(x => teksKaya(el(jenis, ''), x.trim())));
      tabel.append(tr);
      continue;
    }
    tabel = null;
    if (!t) continue;  // baris kosong di antara butir tidak memutus daftar
    const butir = baris.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
    if (butir) {
      const jenis = /\d/.test(butir[2]) ? 'ol' : 'ul';
      const menjorok = butir[1].length >= 2;
      if (!daftar || (!menjorok && daftar.tagName.toLowerCase() !== jenis)) {
        wadah.append(daftar = el(jenis, ''));
        if (jenis === 'ol') daftar.start = parseInt(butir[2], 10);
      }
      const li = teksKaya(el('li', ''), butir[3]);
      if (menjorok) li.className = 'anak';
      daftar.append(li);
      continue;
    }
    daftar = null;
    const judul = t.match(/^(#{1,4})\s+(.*)$/);
    if (judul) wadah.append(teksKaya(el(judul[1].length < 3 ? 'h3' : 'h5', ''), judul[2]));
    else if (/^(-{3,}|\*{3,})$/.test(t)) wadah.append(el('hr', ''));
    else wadah.append(teksKaya(el('p', ''), t));
  }
  if (kode) tutupKode();
}

function susunJawaban(wadah, teks) {
  let daftar = null;
  wadah.replaceChildren();
  let blok = null;
  for (const mentah of teks.split('\n')) {
    const pagar = mentah.trim().match(/^```\s*([\w+#.-]*)\s*([\w.\/\[\]-]*)/);
    if (blok) {
      if (pagar && !pagar[1]) { wadah.append(kotakKode(blok.bahasa, blok.isi.join('\n'), blok.nama)); blok = null; }
      else blok.isi.push(mentah.replace(/\r$/, ''));
      continue;
    }
    if (pagar) { blok = { bahasa: pagar[1], nama: pagar[2], isi: [] }; daftar = null; continue; }
    const baris = mentah.replaceAll('**', '').trim();
    if (!baris) continue;
    const butir = baris.match(/^[-*•]\s+(.*)$/);
    if (!butir) {
      daftar = null;
      const p = el('p', baris);
      if (baris.startsWith('Estimasi')) p.className = 'tanya-catatan';
      wadah.append(p);
      continue;
    }
    if (!daftar) wadah.append(daftar = el('ul', ''));
    const pisah = butir[1].lastIndexOf(': ');
    const li = el('li', '');
    if (pisah < 0) li.append(el('span', butir[1]));
    else li.append(el('span', butir[1].slice(0, pisah)), el('strong', butir[1].slice(pisah + 2)));
    if (/^total/i.test(butir[1])) li.className = 'tanya-total';
    daftar.append(li);
  }
  if (blok) wadah.append(kotakKode(blok.bahasa, blok.isi.join('\n'), blok.nama));
}

// Model chat free tier sesuai panduan Excel. ID harus cocok dengan LIMIT_MODEL di ringkas.py.
const MODEL_AI = {
  'gemini-3.8-flash': ['Gemini 3.8 Flash', 'Rangkuman video/audio & analisis. Kuota kecil (20/hari)'],
  'gemini-3.6-flash': ['Gemini 3.6 Flash', 'Analisis bertahap & coding ringan (20/hari)'],
  'gemini-3.5-flash-lite': ['Gemini 3.5 Flash Lite', 'Cepat & hemat: rangkuman singkat, soal sederhana (500/hari)'],
  'gemini-4-hydrogen': ['Gemini 4 Hydrogen', 'Chat, penjelasan, soal, coding harian (20/hari)'],
  'gemini-helium': ['Gemini Helium', 'Eksperimen teks (20/hari)'],
  'gemma-4-31b-it': ['Gemma 4 31B', 'Model terbuka: teks, soal, coding (kuota besar)'],
  'gemma-4-26b-a4b-it': ['Gemma 4 26B', 'Model terbuka yang lebih ringan (kuota besar)'],
  'gemini-3-flash-preview': ['Gemini 3 Flash', 'Alternatif untuk tugas teks umum'],
  'gemini-3.1-flash-lite': ['Gemini 3.1 Flash Lite', 'Tugas teks ringan (500/hari)'],
  'gemini-2.5-flash-lite': ['Gemini 2.5 Flash Lite', 'Model lama untuk tugas sederhana']
};
// [nama bidang, model yang cocok]; model pertama = paling direkomendasikan
const BIDANG = {
  auto: ['Otomatis', ['3.6-flash', '3.5-flash-lite', '4-hydrogen', '3.8-flash', '31b', '3.1-flash-lite']],
  pemrograman: ['Pemrograman', ['3.6-flash', '4-hydrogen', '31b', '3.8-flash', '26b', '3-flash']],
  soal: ['Pengerjaan Soal', ['3.6-flash', '4-hydrogen', '3.5-flash-lite', '31b', '3.8-flash', '26b']],
  pengetahuan: ['Pengetahuan', ['3.5-flash-lite', '3.8-flash', '4-hydrogen', '3-flash', '31b', 'helium']],
  rangkum: ['Rangkuman & Analisis', ['3.8-flash', '3.6-flash', '3.5-flash-lite', '3.1-flash-lite']],
  tulis: ['Penulisan & Terjemahan', ['3.5-flash-lite', '4-hydrogen', '3-flash', '31b', 'helium']],
  ringan: ['Tugas Ringan', ['3.5-flash-lite', '3.1-flash-lite', '2.5-flash-lite', '26b']]
};
const idModel = kunci => Object.keys(MODEL_AI).find(id => id.includes(kunci));

// Bidang ditebak dari isi rangkuman
function bidangVideo({ jenis, judul, ringkasan, poin, topik }) {
  const teks = JSON.stringify([judul, ringkasan, poin, topik]);
  if (/\b(koding|coding|pemrograman|program(?:mer)?|python|javascript|php|html|css|sql|api|framework)\b/i.test(teks)) return 'pemrograman';
  if (/\b(soal|rumus|matematika|fisika|kimia|ujian)\b/i.test(teks)) return 'soal';
  return { perbincangan: 'rangkum', musik: 'tulis', film: 'tulis' }[jenis] || 'pengetahuan';
}

// Pemilih model di dalam kotak chat
function pemilihModel(bidang) {
  const daftar = BIDANG[bidang][1].map(idModel);
  const box = el('div', ''), tombol = el('button', ''), menu = el('div', '');
  box.className = 'model-pilih';
  box.nilai = daftar[0];
  tombol.type = 'button';
  tombol.setAttribute('aria-haspopup', 'true');
  menu.className = 'model-menu';
  const buka = ya => { menu.hidden = !ya; tombol.setAttribute('aria-expanded', ya); };
  const tampil = () => { tombol.textContent = `${MODEL_AI[box.nilai][0]} ▾`; };
  const butir = daftar.map((id, i) => {
    const b = el('button', '');
    b.type = 'button';
    b.append(el('strong', MODEL_AI[id][0]), el('span', MODEL_AI[id][1]));
    if (!i) b.append(el('em', `★ Paling direkomendasikan untuk ${BIDANG[bidang][0]}`));
    b.setAttribute('aria-pressed', !i);
    b.onclick = () => {
      box.nilai = id;
      butir.forEach(x => x.setAttribute('aria-pressed', x === b));
      tampil(); buka(false); tombol.focus();
    };
    return b;
  });
  menu.append(...butir);
  tombol.onclick = () => buka(menu.hidden);
  box.onkeydown = e => { if (e.key === 'Escape') { buka(false); tombol.focus(); } };
  box.onfocusout = e => { if (!box.contains(e.relatedTarget)) buka(false); };
  box.append(tombol, menu);
  buka(false); tampil();
  return box;
}

function kolomTanya({ jenis, judul, ringkasan, poin, segmen, topik, kesimpulan, catatan }, bidangAgen, awal, onSimpan) {
  const rangkuman = bidangAgen ? { bidang: BIDANG[bidangAgen][0] } : { judul, ringkasan, poin, segmen, topik, kesimpulan, catatan };
  const bidang = bidangAgen || bidangVideo({ jenis, judul, ringkasan, poin, topik });
  const riwayat = [], proyek = new Map();
  const kotak = Object.assign(document.createElement('section'), { className: 'tanya' });
  const daftar = Object.assign(document.createElement('div'), { className: 'tanya-daftar' });
  daftar.setAttribute('aria-live', 'polite');
  const form = Object.assign(document.createElement('form'), { className: 'komposer' });
  const input = Object.assign(document.createElement('textarea'), {
    rows: 1, maxLength: bidangAgen ? 4000 : 500, required: true,
    placeholder: bidangAgen ? 'Tulis apa saja, santai juga boleh…' : 'Tanya seputar rangkuman di atas…'
  });
  input.setAttribute('aria-label', 'Pertanyaan untuk AI');
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  };
  const tombol = Object.assign(document.createElement('button'), { type: 'submit', title: 'Kirim', className: 'kirim' });
  tombol.setAttribute('aria-label', 'Kirim pertanyaan');
  tombol.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>';
  const model = pemilihModel(bidang);
  const bawah = el('div', '');
  bawah.append(model, tombol);
  form.append(input, bawah);
  const lampiran = bidangAgen ? pasangLampiran(form, bawah, input) : null;
  kotak.append(el('h3', bidangAgen ? `Chat AI · ${BIDANG[bidang][0]}` : 'Tanya lebih detail'), daftar, form);
  if (!bidangAgen) kotak.insertBefore(el('small', `Daftar model disesuaikan dengan isi video: ${BIDANG[bidang][0]}.`), form);

  // tombol salin, ulangi, dan ubah di bawah tiap jawaban
  function aksi(jawab, pertanyaan, teks) {
    const baris = el('div', '');
    baris.className = 'aksi';
    const buat = (nama, fn) => {
      const b = Object.assign(el('button', nama), { type: 'button' });
      b.onclick = () => fn(b);
      baris.append(b);
    };
    const isi = () => { input.value = pertanyaan; input.dispatchEvent(new Event('input')); input.focus(); };
    buat('Salin', b => navigator.clipboard.writeText(teks).then(() => { b.textContent = 'Tersalin'; }));
    buat('Ulangi', () => { if (!henti) { isi(); form.requestSubmit(); } });
    buat('Ubah prompt', isi);
    jawab.after(baris);
  }
  let henti = null;
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  });
  const ikonKirim = tombol.innerHTML;
  tombol.addEventListener('click', e => { if (henti) { e.preventDefault(); henti.abort(); } });

  // muat ulang percakapan tersimpan
  if (awal) {
    for (const [nama, f] of awal.proyek || []) proyek.set(nama, f);
    for (const r of awal.riwayat) {
      riwayat.push(r);
      const blok = el('div', ''), jawab = el('div', '');
      jawab.className = 'tanya-jawab';
      susunMarkdown(jawab, r.tampil || r.jawab);
      blok.append(el('h4', r.tanya), jawab);
      daftar.append(blok);
      lengkapiHasil(jawab, proyek);
      aksi(jawab, r.tanya, r.jawab);
    }
  }

  const teksAwal = input.placeholder;
  let jadwal;
  function cekBatas() {
    clearTimeout(jadwal);
    const sisa = tanyaDibukaPada - Date.now();
    const terkunci = sisa > 0;
    input.disabled = tombol.disabled = terkunci;
    input.placeholder = terkunci
      ? `Batas pemakaian tercapai, tunggu ${formatTunggu(Math.ceil(sisa / 60000))}` : teksAwal;
    if (terkunci) {
      input.value = '';
      jadwal = setTimeout(cekBatas, sisa % 60000 || 60000);
    }
  }
  cekBatas();

  form.onsubmit = async e => {
    e.preventDefault();
    const pertanyaan = input.value.trim();
    if (!pertanyaan || tombol.disabled || henti) return;
    if (bidangAgen) {  // tombol kirim berubah jadi tombol berhenti
      henti = new AbortController();
      tombol.textContent = '■';
      tombol.setAttribute('aria-label', 'Hentikan');
    } else {
      tombol.disabled = true;
      form.hidden = true;
    }
    input.value = '';
    const dipilih = model.nilai;
    const jawab = el('div', 'Mencari jawaban…');
    jawab.className = 'tanya-jawab';
    const blok = el('div', '');
    const terlampir = lampiran ? lampiran.ambil() : [];
    if (terlampir.length) {
      const galeri = el('div', '');
      galeri.className = 'galeri';
      galeri.append(...terlampir.map(kartuFile));
      blok.append(galeri);
    }
    blok.append(el('h4', pertanyaan), jawab);
    daftar.append(blok);
    const waktu = bidangAgen ? hitungMundur(jawab, dipilih, pertanyaan.length) : null;
    try {
      const berkas = lampiran ? await lampiran() : [];
      waktu?.lampiran(berkas);
      for (const f of terlampir.filter(bisaDibaca))
        proyek.set(f.name, { bahasa: f.name.split('.').pop(), isi: (await f.text()).replace(/\r\n/g, '\n') });
      const d = await api('/api/tanya', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: henti?.signal,
        body: JSON.stringify({ rangkuman, riwayat: riwayat.slice(-8).map(({ tanya, jawab }) => ({ tanya, jawab })), pertanyaan, model: model.nilai, berkas, proyek: [...proyek].map(([nama, f]) => ({ nama, isi: f.isi })) })
      });
      for (const f of d.sumber || []) proyek.set(f.nama, { bahasa: f.nama.split('.').pop(), isi: f.isi.replace(/\r\n/g, '\n') });
      const tampil = bidangAgen ? terapkanJawaban(d.jawaban, proyek) : d.jawaban;
      (bidangAgen ? susunMarkdown : susunJawaban)(jawab, tampil);
      const dipakai = MODEL_AI[d.model]?.[0] || d.model;
      jawab.append(el('small', d.model === dipilih ? `Dijawab oleh ${dipakai}` : `${MODEL_AI[dipilih][0]} sedang tidak tersedia, dijawab oleh ${dipakai}`));
      riwayat.push({ tanya: pertanyaan, jawab: d.jawaban, tampil });
      if (bidangAgen) {
        jawab.append(el('small', ` · selesai dalam ${waktu.selesai(d.model)} detik`));
        lengkapiHasil(jawab, proyek);
        lampiran.kosongkan();
        aksi(jawab, pertanyaan, d.jawaban);
        onSimpan?.({ riwayat, proyek: [...proyek] });
      }
    } catch (err) {
      input.value ||= pertanyaan;
      jawab.textContent = henti?.signal.aborted ? 'Dihentikan.' : err.message || 'Gagal menjawab. Coba lagi.';
      if (err.tunggu) tanyaDibukaPada = Date.now() + err.tunggu * 60000;
    } finally {
      waktu?.henti();
      if (henti) { tombol.innerHTML = ikonKirim; tombol.setAttribute('aria-label', 'Kirim pertanyaan'); henti = null; }
      tombol.disabled = false;
      form.hidden = false;
      cekBatas();
    }
  };
  return kotak;
}

$('summary-form').onsubmit = async e => {
  e.preventDefault();
  const pakaiFile = sumber.value === 'file';
  const options = { method: 'POST' };
  if (pakaiFile) {
    options.body = new FormData();
    options.body.append('file', unggah.files[0]);
  } else {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify({ url: link.value.trim() });
  }
  pilihSumber(true);
  const mulai = performance.now();
  const waktu = el('span', '0 detik');
  waktu.setAttribute('aria-hidden', 'true');
  const layar = Object.assign(document.createElement('div'), { className: 'meter' });
  const angka = el('output', '');
  angka.append(waktu);
  layar.append(angka, el('p', pakaiFile ? 'Mengunggah dan merangkum…' : 'Gemini sedang menonton dan mendengarkan…'));
  layar.insertAdjacentHTML('beforeend', '<div class="kerangka" aria-hidden="true"><i></i><i></i><i></i></div>');
  // Gemini tidak melapor progres: taksir dari rata-rata rangkuman sebelumnya di browser ini
  const kunci = 'faktor-rangkum-' + sumber.value;
  const dasar = pakaiFile ? 30 + unggah.files[0].size / 1048576 * 1.5 : 90; // detik
  let faktor = 1;
  try { faktor = Number(localStorage.getItem(kunci)) || 1; } catch {}
  const rata = dasar * faktor;
  let mulaiProses = pakaiFile ? null : mulai; // file: dihitung setelah unggahan selesai
  const taksiran = el('small', pakaiFile ? 'Menghitung perkiraan waktu…' : sisaWaktu(rata));
  layar.querySelector('p').after(taksiran);
  $('summary').replaceChildren(layar);
  const penghitung = setInterval(() => {
    const lewat = (performance.now() - mulai) / 1000;
    waktu.textContent = formatDurasi(Math.floor(lewat));
    if (mulaiProses === null) return;
    const proses = (performance.now() - mulaiProses) / 1000;
    taksiran.textContent = proses < rata ? sisaWaktu(rata - proses) : 'Lebih lama dari perkiraan, masih diproses…';
  }, 1000);
  try {
    const taksirUnggah = penaksir();
    const d = pakaiFile ? await kirimFile('/api/summary', options.body, p => {
      if (p < 100) taksiran.textContent = `Mengunggah… ${p}%. ${taksirUnggah(p)}`;
      else { mulaiProses = performance.now(); taksiran.textContent = sisaWaktu(rata); }
    }) : await api('/api/summary', options);
    if (!d.cached) try { localStorage.setItem(kunci, (faktor + d.duration_seconds / dasar) / 2); } catch {}
    const durasi = formatDurasi(d.duration_seconds);
    const info = d.cached ? `Dari cache · Waktu pembuatan awal: ${durasi}` : `Waktu merangkum: ${durasi}`;
    const hasil = el('article', '');
    hasil.className = 'summary-result';
    const jenis = JENIS[d.jenis] || JENIS.lainnya;
    hasil.append(el('h2', d.judul || jenis), el('small', `${jenis} · ${info}`));

    function bagian(judul, ...isi) {
      const section = el('section', '');
      section.append(el('h3', judul), ...isi);
      hasil.append(section);
    }

    function butir(judul, daftar) {
      if (!daftar?.length) return;
      const list = el('ul', '');
      list.append(...daftar.map(teks => el('li', teks)));
      bagian(judul, list);
    }

    function rincian(judul, daftar, kronologis = false) {
      if (!daftar?.length) return;
      const list = el(kronologis ? 'ol' : 'ul', '');
      list.className = 'summary-details';
      for (const item of daftar) {
        const li = el('li', '');
        const label = item.waktu ? `${item.waktu} · ${item.judul}` : item.judul;
        li.append(el('h4', label), el('p', item.uraian));
        list.append(li);
      }
      bagian(judul, ...(daftar.some(item => item.waktu)
        ? [el('small', 'Penanda waktu merupakan perkiraan.')] : []), list);
    }

    bagian('Gambaran umum', el('p', d.ringkasan));
    butir('Poin penting', d.poin);
    rincian('Urutan segmen', d.segmen, true);
    rincian('Pembahasan topik', d.topik);
    if (d.kode?.length) bagian('Contoh kode', el('small', 'Disusun AI, periksa lagi sebelum dipakai.'),
      ...d.kode.flatMap(k => [el('h4', k.judul), kotakKode(k.bahasa, k.isi)]));
    if (d.kesimpulan) bagian('Kesimpulan', el('p', d.kesimpulan));
    butir('Catatan keterbatasan', d.catatan);
    $('summary').replaceChildren(hasil, kolomTanya(d));
  } catch (e) {
    $('summary').textContent = e.message || 'Rangkuman gagal. Coba lagi.';
  } finally {
    clearInterval(penghitung);
    pilihSumber();
  }
};
const berkas = $('compress-file'), target = $('compress-target');
const mb = byte => (byte / 1048576).toFixed(1);
const geser = $('compress-range'), bars = $('bars');
bars.append(...Array.from({ length: 40 }, (_, i) => {
  const bar = document.createElement('i');
  bar.style.height = `${30 + Math.abs(Math.sin(i * .7) * Math.cos(i * .23)) * 70}%`;
  return bar;
}));
function segarkan() {
  const f = berkas.files[0], asli = f ? f.size / 1048576 : 0;
  const nilai = Number(target.value);
  const bagian = asli ? (geser.value - geser.min) / (geser.max - geser.min || 1) : .5;
  [...bars.children].forEach((bar, i) => bar.classList.toggle('on', i / bars.children.length < bagian));
  geser.setAttribute('aria-valuetext', `${geser.value} MB`);
  $('hemat').textContent = !asli ? 'Pilih file untuk mengaktifkan penggeser.'
    : !nilai ? 'Geser atau ketik ukuran yang kamu mau.'
    : nilai >= asli ? 'Target harus lebih kecil dari ukuran asli.'
    : `${mb(f.size)} MB menjadi maksimal ${nilai} MB, hemat sekitar ${Math.round((1 - nilai / asli) * 100)}%.`;
  for (const b of $('compress-presets').children)
    b.setAttribute('aria-pressed', !!asli && nilai === persen(asli, b.dataset.persen));
}
const persen = (asli, p) => Math.max(0.1, Math.floor(asli * p / 10) / 10);
function atur(nilai) { target.value = geser.value = nilai; segarkan(); }
geser.oninput = () => { target.value = geser.value; segarkan(); };
target.oninput = () => { if (target.value) geser.value = target.value; segarkan(); };
berkas.onchange = () => {
  const f = berkas.files[0];
  geser.disabled = !f;
  $('compress-result').textContent = '';
  if (!f) { target.value = ''; return segarkan(); }
  geser.max = Math.max(0.1, Math.floor(f.size / 1048576 * 10 - 1) / 10);
  atur(persen(f.size / 1048576, 50));
};
for (const b of $('compress-presets').children) b.onclick = () => {
  const f = berkas.files[0];
  if (f) atur(persen(f.size / 1048576, b.dataset.persen));
  else $('compress-result').textContent = 'Pilih file dulu.';
};
$('compress-form').onsubmit = async e => {
  e.preventDefault();
  const body = new FormData();
  body.append('file', berkas.files[0]);
  body.append('target_mb', target.value);
  const kontrol = [...$('compress-form').elements];
  kontrol.forEach(k => k.disabled = true);
  const hasil = $('compress-result');
  hasil.textContent = 'Mengunggah…';
  try {
    const taksirUnggah = penaksir();
    const { id } = await kirimFile('/api/compress', body, p => {
      hasil.textContent = p < 100 ? `Mengunggah… ${p}%. ${taksirUnggah(p)}` : 'Menyiapkan file…';
    });
    const taksir = penaksir();
    let job;
    do {
      await new Promise(r => setTimeout(r, 800));
      job = await api('/api/status/' + id);
      if (!hasil.querySelector('.ring')) hasil.replaceChildren(el('div', ''), el('p', 'Mengompres…'), el('small', ''));
      const ring = hasil.firstChild;
      ring.className = 'ring';
      ring.style.setProperty('--p', job.progress);
      ring.dataset.label = job.progress + '%';
      hasil.lastChild.textContent = job.status === 'queued' ? '' : taksir(job.progress);
      hasil.children[1].textContent = job.status === 'queued' ? `Menunggu giliran (posisi ${job.posisi})…` : job.attempt > 1
        ? 'Hasil tadi masih melebihi target, jadi dikompres ulang…' : 'Mengompres…';
    } while (job.status !== 'done');
    const unduh = Object.assign(el('a', 'Unduh file'), { className: 'dl', href: '/api/download/' + id, download: job.filename });
    hasil.replaceChildren(el('p', `${job.filename} (${mb(job.size)} MB)`), unduh);
  } catch (err) {
    hasil.textContent = err.message || 'Kompres gagal. Coba lagi.';
  } finally {
    kontrol.forEach(k => k.disabled = false);
  }
};
// Area seret file: tampilkan nama dan ukuran file terpilih
for (const id of ['summary-file', 'compress-file']) {
  const input = $(id);
  input.addEventListener('change', () => {
    const f = input.files[0];
    $(id + '-name').textContent = f ? f.name : 'Seret file ke sini';
    $(id + '-meta').textContent = f ? `${mb(f.size)} MB, klik untuk mengganti` : 'atau klik untuk memilih';
    input.parentElement.classList.toggle('terisi', !!f);
  });
  for (const ev of ['dragenter', 'dragleave', 'drop'])
    input.addEventListener(ev, () => input.parentElement.classList.toggle('drag', ev === 'dragenter'));
}
// File yang jatuh di luar area jangan sampai membuka halaman baru
for (const ev of ['dragover', 'drop'])
  window.addEventListener(ev, e => { if (e.target.type !== 'file' && e.dataTransfer.types.includes('Files')) e.preventDefault(); });

// Dropdown kustom di atas <select> asli
function dropdown(select) {
  const box = Object.assign(document.createElement('div'), { className: 'dd' });
  const tombol = Object.assign(el('button', ''), { type: 'button', id: select.id + '-btn' });
  const menu = Object.assign(document.createElement('div'), { className: 'menu', hidden: true });
  tombol.setAttribute('aria-expanded', false);
  const buka = v => { menu.hidden = !v; tombol.setAttribute('aria-expanded', v); };
  const tampil = () => {
    tombol.textContent = select.selectedOptions[0].textContent;
    [...menu.children].forEach((b, i) => b.setAttribute('aria-pressed', i === select.selectedIndex));
  };
  menu.append(...[...select.options].map(o => {
    const b = Object.assign(el('button', o.textContent), { type: 'button' });
    b.onclick = () => { select.value = o.value; select.dispatchEvent(new Event('change')); tampil(); buka(false); tombol.focus(); };
    return b;
  }));
  tombol.onclick = () => { buka(menu.hidden); if (!menu.hidden) menu.children[select.selectedIndex].focus(); };
  box.onkeydown = e => {
    if (e.key === 'Escape') { buka(false); tombol.focus(); }
    const langkah = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!langkah) return;
    e.preventDefault();
    buka(true);
    const n = menu.children.length, i = [...menu.children].indexOf(document.activeElement);
    menu.children[i < 0 ? select.selectedIndex : (i + langkah + n) % n].focus();
  };
  box.onfocusout = e => { if (!box.contains(e.relatedTarget)) buka(false); };
  new MutationObserver(() => tombol.disabled = select.disabled).observe(select, { attributeFilter: ['disabled'] });
  box.append(tombol, menu);
  select.hidden = true;
  select.after(box);
  select.labels[0].htmlFor = tombol.id;
  tampil();
}
dropdown(sumber);
render();

// Klik di luar menutup semua dropdown (Safari tidak memicu focusout saat tombol diklik)
document.addEventListener('pointerdown', e => {
  for (const menu of document.querySelectorAll('.dd .menu, .model-menu')) {
    if (menu.parentElement.contains(e.target)) continue;
    menu.hidden = true;
    menu.parentElement.firstElementChild.setAttribute('aria-expanded', false);
  }
});

// Tab AI Agents: tata letak chat dengan daftar percakapan (tersimpan di browser ini)
const KUNCI_CHAT = 'agen-chat-v1';
let percakapan = [], aktif;
try { percakapan = JSON.parse(localStorage.getItem(KUNCI_CHAT)) || []; } catch {}
function simpanChat() {
  const data = percakapan.filter(c => c.riwayat.length).slice(0, 20);
  while (data.length) {
    try { return localStorage.setItem(KUNCI_CHAT, JSON.stringify(data, (k, v) => k === 'kotak' ? undefined : v)); } catch { data.pop(); }  // penuh: buang yang terlama
  }
  try { localStorage.removeItem(KUNCI_CHAT); } catch {}
}
const SARAN = ['bikinin web portofolio yg keren', 'jelasin materi ini pake bahasa gampang', 'benerin kode aku yg error', 'rapiin tulisan ini'];
function buatKolom(c) {
  const k = kolomTanya({}, c.bidang, c.riwayat.length ? c : null, data => {
    Object.assign(c, data);
    c.judul = c.riwayat[0].tanya.slice(0, 40);
    percakapan = [c, ...percakapan.filter(x => x !== c)];
    simpanChat();
    tampilDaftar();
  });
  const sapa = el('div', ''), saran = el('div', '');
  sapa.className = 'sapa';
  saran.className = 'bidang';
  saran.append(...SARAN.map(t => {
    const b = Object.assign(el('button', t), { type: 'button' });
    b.onclick = () => { const i = k.querySelector('textarea'); i.value = t; i.focus(); };
    return b;
  }));
  sapa.append(el('h2', 'Mau dibantu apa hari ini?'), saran);
  k.querySelector('.tanya-daftar').before(sapa);
  return k;
}
function buka(c) {
  aktif = c;
  $('agen-chat').replaceChildren(c.kotak ||= buatKolom(c));
  tombolBidang.forEach(b => b.setAttribute('aria-pressed', b.dataset.bidang === c.bidang));
  tampilDaftar();
}
function chatBaru(bidang = 'auto') {
  percakapan = percakapan.filter(c => c.riwayat.length || c.kotak?.querySelector('.tanya-jawab'));
  const c = { judul: 'Chat baru', bidang, riwayat: [] };
  percakapan.unshift(c);
  buka(c);
}
function tampilDaftar() {
  $('agen-riwayat').replaceChildren(...percakapan.map(c => {
    const baris = el('div', ''), pilih = el('button', c.judul), hapus = el('button', '✕');
    pilih.type = hapus.type = 'button';
    hapus.title = 'Hapus percakapan';
    pilih.setAttribute('aria-pressed', c === aktif);
    pilih.onclick = () => buka(c);
    hapus.onclick = () => {
      percakapan = percakapan.filter(x => x !== c);
      simpanChat();
      if (c === aktif) chatBaru(); else tampilDaftar();
    };
    baris.append(pilih, hapus);
    return baris;
  }));
}
for (const c of percakapan) delete c.kotak;
const tombolBidang = Object.entries(BIDANG).map(([kunci, [nama]]) => {
  const b = el('button', nama);
  b.type = 'button';
  b.dataset.bidang = kunci;
  b.onclick = () => {
    if (aktif.riwayat.length || aktif.kotak?.querySelector('.tanya-jawab')) return chatBaru(kunci);
    aktif.bidang = kunci;
    delete aktif.kotak;
    buka(aktif);
  };
  return b;
});
$('agen-bidang').append(...tombolBidang);
$('agen-baru').onclick = () => chatBaru();
// sembunyikan/tampilkan riwayat; pilihannya diingat
function lipatRiwayat(lipat) {
  $('agen-panel').classList.toggle('lipat', lipat);
  $('agen-lipat').textContent = lipat ? '☰ Tampilkan riwayat' : '☰ Sembunyikan riwayat';
  $('agen-lipat').setAttribute('aria-expanded', !lipat);
  try { localStorage.setItem('agen-lipat', lipat ? '1' : ''); } catch {}
}
$('agen-lipat').onclick = () => lipatRiwayat(!$('agen-panel').classList.contains('lipat'));
let terlipat = false;
try { terlipat = !!localStorage.getItem('agen-lipat'); } catch {}
lipatRiwayat(terlipat);
chatBaru();

// Perkiraan kuota Gemini, diperbarui saat tab dibuka dan berkala
async function muatKuota() {
  try {
    const k = await (await fetch('/api/kuota')).json();
    const wadah = document.getElementById('kuota');
    if (k.jatah) return tampilkanJatah(wadah, k.jatah);
    wadah.textContent = k.batas
      ? `Sisa request hari ini (perkiraan lokal): ${k.sisa} dari ${k.batas} · ${k.model}`
      : `Permintaan hari ini: ${k.terpakai} · ${k.model}`;
  } catch {}
}
function tampilkanJatah(wadah, jatah) {
  const kunci = JSON.stringify(jatah);
  if (wadah.dataset.isi === kunci) return;  // tidak digambar ulang kalau sama
  wadah.dataset.isi = kunci;
  wadah.className = 'jatah';
  wadah.replaceChildren(...[['Rangkum', jatah.rangkum], ['Tanya', jatah.tanya]].map(([nama, { batas, terpakai }]) => {
    const sisa = Math.max(batas - terpakai, 0);
    const kartu = Object.assign(document.createElement('span'), { className: sisa ? '' : 'habis' });
    const bar = Object.assign(document.createElement('progress'), { max: batas, value: sisa });
    bar.setAttribute('aria-label', `Sisa jatah ${nama}`);
    kartu.append(
      Object.assign(document.createElement('span'), { textContent: nama }),
      Object.assign(document.createElement('strong'), { textContent: `${sisa} / ${batas} tersisa` }),
      bar);
    return kartu;
  }));
}
muatKuota();
document.addEventListener('visibilitychange', () => { if (!document.hidden) muatKuota(); });
document.getElementById('tab-summary').addEventListener('click', muatKuota);
setInterval(muatKuota, 15000);
// Nominal donasi hanya pengingat: diisi sendiri di halaman pembayaran
for (const b of document.querySelectorAll('.donasi-nominal button')) b.onclick = () => {
  for (const x of b.parentElement.children) x.setAttribute('aria-pressed', x === b);
  const a = document.querySelector('.donasi a[data-trakteer]');
  if (a) a.href = `${a.dataset.trakteer}?quantity=${Math.max(1, Math.round(b.textContent.replace(/\D/g, '') / a.dataset.unit))}`;
  $('donasi-info').textContent = `Nominal pilihanmu ${b.textContent}. Cek lagi di halaman pembayaran ya.`;
};