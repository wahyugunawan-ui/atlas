/**
 * Tabel "Detail Ring per Dealer" (revisi 2026-12-18).
 *
 * Permintaan tim: kontribusi dealer dan detail ring yang tadinya <details> per dealer di
 * panel kiri dijadikan TABEL seperti contoh Excel mereka — Kode, Nama, Total Sales,
 * Contr., lalu Unit dan % untuk Lokasi, Ring 1–3, Others, Pelwil, ditutup Grand Total.
 *
 * KENAPA MODAL, BUKAN DI PANEL KIRI. Tabelnya 16 kolom; panel kiri 384 px. Dimasukkan ke
 * panel berarti gulir menyamping di kotak sempit sambil kehilangan nama dealernya —
 * tidak terbaca. Jadi panel kiri memuat RINGKASAN (komposisi ring + tabel ringkas
 * Dealer/Unit/Contr.) dan tombol "Detail" membuka tabel lengkap di atas peta:
 *
 *   - kepala tabel dan baris Grand Total menempel (sticky), Kode + Nama menempel di kiri:
 *     menggulir ke kanan atau ke bawah tidak pernah kehilangan konteks baris/kolom;
 *   - tampilan bisa dipersempit ke "Unit" saja atau "%" saja (8 kolom data, bukan 14) —
 *     pilihan yang dibutuhkan di layar laptop 13";
 *   - kepala kolom bisa diklik untuk mengurutkan; kotak cari menyaring dealer;
 *   - klik sel kategori = sorot kecamatan kategori itu bagi dealer tersebut di peta
 *     (focusDealerRing(), aturan yang sama dengan baris Detail ring sebelumnya), klik nama
 *     = pilih dealer. Dua-duanya menutup tabel supaya hasilnya langsung terlihat;
 *   - "Unduh CSV" untuk yang ingin melanjutkan di Excel.
 *
 * Angkanya dari dealerRingTable() di sales-stats.js — murni dan diuji; modul ini cuma
 * menggambar dan menangani interaksi.
 */
import { dealerColor } from './colors.js';
import { $, esc, formatNumber, formatPercent, toast } from './dom.js';
import { applyScope, dealerRegionInfo, focusDealerRing, scopeValue } from './filters.js';
import { RING_CATEGORIES, dealerRingTable, ringCategoryLabel } from './sales-stats.js';
import { S } from './state.js';

/** Label kolom pendek (kepala tabel sempit). Nama lengkapnya ada di title. */
const KOLOM_PENDEK = {
  lokasi: 'Lokasi', 1: 'Ring 1', 2: 'Ring 2', 3: 'Ring 3', others: 'Others', violation: 'Pelwil',
};

/** Tampilan kolom: keduanya, unit saja, atau persen saja. */
export const RING_TABLE_VIEWS = ['semua', 'unit', 'persen'];

/** Keadaan modal. Konteksnya diperbarui panel kiri tiap kali digambar ulang. */
const state = {
  context: null,          // { rows, include, basis, title }
  view: 'semua',
  sort: { key: 'total', dir: 'desc' },
  query: '',
};

/**
 * Dipanggil panel kiri (tables.js) tiap kali ringkasannya digambar: tabel yang dibuka
 * selalu memakai baris, dealer terdaftar, dan judul wilayah yang SAMA dengan panel.
 */
export function setRingTableContext(context) {
  state.context = context;
  if (isOpen()) drawRingTable();
}

function isOpen() {
  const modal = $('modal-ring-tabel');
  return Boolean(modal) && !modal.classList.contains('hidden');
}

/** Tabel data untuk konteks sekarang. */
function currentTable() {
  const c = state.context || { rows: [], include: [] };
  return dealerRingTable(c.rows, (code) => ({ ringMap: S.dealerRings[code], info: dealerRegionInfo(code) }),
    c.include);
}

/** Nilai satu kunci urut untuk satu baris tabel. */
function sortValue(line, key, names) {
  if (key === 'code') return String(line.code);
  if (key === 'name') return String(names[line.code] || line.code);
  if (key === 'total') return line.total;
  if (key === 'contribution') return line.contribution ?? -1;
  const [jenis, kategori] = key.split(':');
  if (jenis === 'u') return line.units[kategori] ?? 0;
  if (jenis === 'p') return line.percent ? line.percent[kategori] : -1;
  return 0;
}

/**
 * Baris yang tampil: tersaring kata kunci (nama atau kode), terurut kunci aktif.
 * Murni supaya bisa diuji tanpa DOM.
 */
export function visibleLines(lines, { query = '', sort = { key: 'total', dir: 'desc' }, names = {} } = {}) {
  const q = query.trim().toLowerCase();
  const kali = sort.dir === 'asc' ? 1 : -1;
  return lines
    .filter((l) => !q || String(l.code).toLowerCase().includes(q)
      || String(names[l.code] || '').toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      const va = sortValue(a, sort.key, names);
      const vb = sortValue(b, sort.key, names);
      const beda = typeof va === 'string' ? va.localeCompare(vb) : va - vb;
      return kali * beda || b.total - a.total || String(a.code).localeCompare(String(b.code));
    });
}

const angka = (n) => (n ? formatNumber(n) : '–');
const persen = (p) => (p == null ? '—' : p ? formatPercent(p, 1) : '–');
/** Contr. dua desimal, sama dengan kolom Contr. di panel kiri (dealer kecil di bawah 1%). */
const kontribusi = (p) => (p == null ? '—' : p ? formatPercent(p, 2) : '–');

/** Panah urut di kepala kolom. */
function panah(key) {
  if (state.sort.key !== key) return '<i class="ph ph-caret-up-down rt-panah"></i>';
  return `<i class="ph ph-caret-${state.sort.dir === 'asc' ? 'up' : 'down'} rt-panah rt-aktif"></i>`;
}

function th(key, label, title, cls = '', rowspan = 1, sortable = true) {
  const span = rowspan > 1 ? ` rowspan="${rowspan}"` : '';
  if (!sortable) return `<th class="${cls}"${span} title="${esc(title || label)}">${esc(label)}</th>`;
  return `<th class="${cls}"${span} data-rt-sort="${esc(key)}" ` +
    `title="${esc(title || label)} — klik untuk mengurutkan">` +
    `<span class="inline-flex items-center gap-1">${esc(label)}${panah(key)}</span></th>`;
}

/**
 * HTML tabel lengkap. `view` menentukan grup kolom mana yang tampil.
 * Sel kategori membawa data-rt-dealer + data-rt-kat (klik = sorot di peta).
 *
 * `focusCode` (strip ringkasan atas, lihat ringStripHtml): bentuk ringkas tanpa urut-klik.
 * Baris dealer itu bertanda rt-fokus; baris lain disamarkan CSS dan seluruh barisnya bisa
 * diklik untuk berganti dealer (data-rt-ganti).
 */
export function ringTableHtml(table, {
  view = 'semua', lines, names = {}, colors = {}, basis = 'wilayah', focusCode = null,
} = {}) {
  const strip = focusCode != null;
  const tampilUnit = view !== 'persen';
  const tampilPersen = view !== 'unit';
  const daftar = lines || table.lines;
  const kepalaKategori = (jenis) => RING_CATEGORIES.map((k) =>
    th(`${jenis}:${k}`, KOLOM_PENDEK[k], `${jenis === 'u' ? 'Unit' : 'Persen'} ${ringCategoryLabel(k)}`,
      `rt-num rt-${jenis === 'u' ? 'unit' : 'pct'}${k === 'lokasi' ? ' rt-awal-grup' : ''}`, 1, !strip)).join('');

  const selKategori = (line, jenis) => RING_CATEGORIES.map((k) => {
    const nilai = jenis === 'u' ? angka(line.units[k]) : persen(line.percent && line.percent[k]);
    const ada = jenis === 'u' ? line.units[k] > 0 : line.percent && line.percent[k] > 0;
    const kelas = `rt-num rt-${jenis === 'u' ? 'unit' : 'pct'}${k === 'lokasi' ? ' rt-awal-grup' : ''}` +
      (k === 'violation' && ada ? ' rt-pelwil' : '') + (ada ? ' rt-klik' : ' rt-nol');
    return ada
      ? `<td class="${kelas}" data-rt-dealer="${esc(line.code)}" data-rt-kat="${esc(k)}" ` +
        `title="${esc(ringCategoryLabel(k))} — klik untuk menyorot kecamatannya di peta">${esc(nilai)}</td>`
      : `<td class="${kelas}">${esc(nilai)}</td>`;
  }).join('');

  // Strip: baris terpilih TIDAK bisa diklik untuk berganti (applyScope pada dealer yang sama
  // justru melepasnya — klik tak sengaja di baris yang sedang dibaca tidak boleh begitu).
  const bukaBaris = (line) => {
    if (!strip) return '<tr>';
    const kode = esc(line.code);
    if (line.code === focusCode) return `<tr class="rt-fokus" data-rt-baris="${kode}" title="Dealer terpilih">`;
    return `<tr data-rt-baris="${kode}" data-rt-ganti="${kode}" ` +
      `title="Klik untuk memilih ${esc(names[line.code] || line.code)}">`;
  };
  const selNama = (line) => {
    const nama = esc(names[line.code] || line.code);
    const warna = esc(colors[line.code] || '#0f172a');
    if (strip) return `<td class="rt-nama" title="${nama}"><span style="color:${warna}">${nama}</span></td>`;
    return `<td class="rt-nama"><button type="button" data-rt-pilih="${esc(line.code)}" title="Pilih dealer ini di peta" ` +
      `style="color:${warna}">${nama}</button></td>`;
  };

  const baris = daftar.map((line) =>
    bukaBaris(line) +
    `<td class="rt-kode mono" title="${esc(line.code)}">${esc(line.code)}</td>` +
    selNama(line) +
    `<td class="rt-num rt-total">${esc(angka(line.total))}</td>` +
    `<td class="rt-num">${esc(kontribusi(line.contribution))}</td>` +
    (tampilUnit ? selKategori(line, 'u') : '') +
    (tampilPersen ? selKategori(line, 'p') : '') +
    '</tr>').join('');

  const g = table.grand;
  const kaki = '<tr>' +
    '<td class="rt-kode"></td><td class="rt-nama">Grand Total</td>' +
    `<td class="rt-num">${esc(angka(g.total))}</td>` +
    `<td class="rt-num">${esc(kontribusi(g.contribution))}</td>` +
    (tampilUnit ? RING_CATEGORIES.map((k) => `<td class="rt-num rt-unit${k === 'lokasi' ? ' rt-awal-grup' : ''}">${esc(angka(g.units[k]))}</td>`).join('') : '') +
    (tampilPersen ? RING_CATEGORIES.map((k) => `<td class="rt-num rt-pct${k === 'lokasi' ? ' rt-awal-grup' : ''}">${esc(persen(g.percent && g.percent[k]))}</td>`).join('') : '') +
    '</tr>';

  return `<table class="rt-tabel${strip ? ' rt-ringkas' : ''}">` +
    '<thead><tr>' +
    th('code', 'Kode Dealer', 'Kode dealer', 'rt-kode', 2, !strip) +
    th('name', 'Nama Dealer', 'Nama dealer', 'rt-nama', 2, !strip) +
    th('total', 'Total Sales', 'Total penjualan dealer', 'rt-num', 2, !strip) +
    th('contribution', 'Contr.', `Kontribusi dealer ke ${basis}`, 'rt-num', 2, !strip) +
    (tampilUnit ? `<th class="rt-grup rt-unit rt-awal-grup" colspan="6">Unit</th>` : '') +
    (tampilPersen ? `<th class="rt-grup rt-pct rt-awal-grup" colspan="6">%</th>` : '') +
    '</tr><tr class="rt-baris2">' +
    (tampilUnit ? kepalaKategori('u') : '') +
    (tampilPersen ? kepalaKategori('p') : '') +
    '</tr></thead>' +
    `<tbody>${baris || `<tr><td class="rt-kosong" colspan="16">Tidak ada dealer yang cocok.</td></tr>`}</tbody>` +
    `<tfoot>${kaki}</tfoot></table>`;
}

/**
 * Isi CSV (pemisah titik koma — Excel berbahasa Indonesia membaca koma sebagai desimal).
 * Selalu SEMUA kolom, apa pun tampilan di layar: berkas unduhan bukan tempat menyembunyikan.
 */
export function ringTableCsv(table, { lines, names = {} } = {}) {
  const sel = (v) => {
    const teks = String(v ?? '');
    return /[;"\n]/.test(teks) ? `"${teks.replace(/"/g, '""')}"` : teks;
  };
  const p = (v) => (v == null ? '' : String(Number(v).toFixed(2)).replace('.', ','));
  const kepala = ['Kode Dealer', 'Nama Dealer', 'Total Sales', 'Contr %',
    ...RING_CATEGORIES.map((k) => `Unit ${ringCategoryLabel(k)}`),
    ...RING_CATEGORIES.map((k) => `% ${ringCategoryLabel(k)}`)];
  const barisData = (code, name, row) => [code, name, row.total, p(row.contribution),
    ...RING_CATEGORIES.map((k) => row.units[k]),
    ...RING_CATEGORIES.map((k) => p(row.percent && row.percent[k]))];
  return [kepala,
    ...(lines || table.lines).map((l) => barisData(l.code, names[l.code] || l.code, l)),
    barisData('', 'Grand Total', table.grand)]
    .map((r) => r.map(sel).join(';')).join('\r\n');
}

function namesAndColors(lines) {
  const names = {};
  const colors = {};
  lines.forEach((l) => {
    names[l.code] = S.dealerNames[l.code] || l.code;
    colors[l.code] = dealerColor(S.registry, l.code);
  });
  return { names, colors };
}

/* ==========================================================================
   STRIP RINGKASAN ATAS (permintaan 2026-12-18)
   ==========================================================================
 * Saat dealer dipilih (filter, marker peta, atau baris panel), strip oranye di atas peta
 * berganti dari kartu Kabupaten/Total Penjualan/Dealer Terdaftar/Kecamatan Terlayani ke tabel
 * ring yang SAMA dengan Detail Ring per Dealer: semua dealer, urut Total Sales. Tiga baris
 * terlihat; baris dealer terpilih digulir ke tengah, sisanya disamarkan. Berganti dealer
 * menggulir halus dari baris lama ke baris baru — urutan baris tidak berubah, jadi posisi
 * barisnya sekaligus menunjukkan peringkat dealer itu.
 */

/** Jumlah baris data yang terlihat di strip. */
export const STRIP_ROWS = 3;

/** HTML strip. Murni (nama/warna dibaca dari S), supaya bisa diuji tanpa DOM. */
export function ringStripHtml(table, focusCode, basis) {
  const { names, colors } = namesAndColors(table.lines);
  return ringTableHtml(table, { view: 'semua', names, colors, basis, focusCode });
}

/**
 * scrollTop yang menaruh baris terpilih di tengah area baris (di antara kepala dan Grand
 * Total yang menempel). Tidak pernah negatif; batas bawah dijepit browser sendiri.
 */
export function stripScrollTop({ rowTop, rowHeight, headHeight, footHeight, viewHeight }) {
  const areaBaris = viewHeight - headHeight - footHeight;
  return Math.max(0, Math.round(rowTop - headHeight - Math.max(0, (areaBaris - rowHeight) / 2)));
}

/** HTML terakhir per wadah: digambar ulang hanya bila isinya berubah. */
const isiStrip = new WeakMap();

function geserTanpaAnimasi() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Kunci tinggi strip = kepala + STRIP_ROWS baris + Grand Total, lalu tengahkan baris terpilih. */
function centerFocusedRow(wrap, smooth) {
  const table = wrap.querySelector('table');
  const row = wrap.querySelector('tr.rt-fokus');
  if (!table || !row || !row.offsetHeight) return; // wadah tersembunyi: ditangani pengamat ukuran
  const headHeight = table.tHead ? table.tHead.offsetHeight : 0;
  const footHeight = table.tFoot ? table.tFoot.offsetHeight : 0;
  wrap.style.maxHeight = `${headHeight + footHeight + STRIP_ROWS * row.offsetHeight + (wrap.offsetHeight - wrap.clientHeight)}px`;
  const top = stripScrollTop({ rowTop: row.offsetTop, rowHeight: row.offsetHeight, headHeight, footHeight,
    viewHeight: wrap.clientHeight });
  wrap.scrollTo({ top, behavior: smooth && !geserTanpaAnimasi() ? 'smooth' : 'auto' });
}

/*
 * Strip layar penuh tersembunyi (display:none) di mode Detail View dan sebaliknya: saat itu
 * tingginya nol dan tidak bisa digulir. Begitu terlihat, baris terpilih ditengahkan.
 */
const tinggiStrip = new WeakMap();
const pengamatStrip = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
  entries.forEach(({ target }) => {
    const sebelumnya = tinggiStrip.get(target) || 0;
    tinggiStrip.set(target, target.clientHeight);
    if (!sebelumnya && target.clientHeight) centerFocusedRow(target, false);
  });
});

/** Tampilkan strip di `el`; HTML sama = tidak digambar ulang (gulir manual pengguna dibiarkan). */
export function showRingStrip(el, html) {
  if (!el) return;
  const lama = el.querySelector ? el.querySelector('.rt-strip') : null;
  if (lama && isiStrip.get(el) === html) return;
  const posisiLama = lama ? lama.scrollTop : 0;
  if (lama && pengamatStrip) pengamatStrip.unobserve(lama);
  el.innerHTML = `<div class="rt-strip">${html}</div>`;
  isiStrip.set(el, html);
  const wrap = el.querySelector ? el.querySelector('.rt-strip') : null;
  if (!wrap) return; // tanpa DOM sungguhan (tes)
  // Mulai dari posisi gulir lama supaya pergantian dealer terlihat sebagai gerakan dari baris
  // lama ke baris baru, bukan lompatan.
  wrap.scrollTop = posisiLama;
  if (pengamatStrip) { tinggiStrip.set(wrap, wrap.clientHeight); pengamatStrip.observe(wrap); }
  centerFocusedRow(wrap, Boolean(lama));
}

/** Strip kembali ke kartu biasa: lupakan isi lamanya. */
export function releaseRingStrip(el) {
  if (!el) return;
  const lama = el.querySelector ? el.querySelector('.rt-strip') : null;
  if (lama && pengamatStrip) pengamatStrip.unobserve(lama);
  isiStrip.delete(el);
}

function drawRingTable() {
  const table = currentTable();
  const { names, colors } = namesAndColors(table.lines);
  const lines = visibleLines(table.lines, { query: state.query, sort: state.sort, names });
  const c = state.context || {};
  $('rt-judul').textContent = c.title || 'Detail Ring per Dealer';
  $('rt-sub').textContent = `${formatNumber(table.lines.length)} dealer · ${formatNumber(table.grand.total)} unit` +
    (lines.length !== table.lines.length ? ` · tersaring ${formatNumber(lines.length)} dealer` : '');
  $('rt-isi').innerHTML = ringTableHtml(table, { view: state.view, lines, names, colors, basis: c.basis });
  RING_TABLE_VIEWS.forEach((v) => {
    const tombol = $('rt-view-' + v);
    if (tombol) tombol.className = 'px-3 py-1.5 rounded-lg ' + (v === state.view ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500');
  });
}

export function openRingTable() {
  const modal = $('modal-ring-tabel');
  if (!modal) return;
  state.query = '';
  if ($('rt-cari')) $('rt-cari').value = '';
  modal.classList.remove('hidden');
  drawRingTable();
  if ($('rt-cari')) $('rt-cari').focus();
}

export function closeRingTable() {
  const modal = $('modal-ring-tabel');
  if (modal) modal.classList.add('hidden');
}

export function setRingTableView(view) {
  if (!RING_TABLE_VIEWS.includes(view)) return;
  state.view = view;
  drawRingTable();
}

let cariTimer = null;
export function searchRingTable() {
  clearTimeout(cariTimer);
  cariTimer = setTimeout(() => {
    state.query = ($('rt-cari') || {}).value || '';
    drawRingTable();
  }, 150);
}

export function downloadRingTable() {
  const table = currentTable();
  const { names } = namesAndColors(table.lines);
  const lines = visibleLines(table.lines, { query: state.query, sort: state.sort, names });
  const csv = ringTableCsv(table, { lines, names });
  const c = state.context || {};
  const nama = `detail-ring-${String(c.title || 'dealer').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
  // BOM supaya Excel membaca UTF-8 (nama dealer beraksen tidak jadi huruf acak).
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nama;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('CSV diunduh: ' + nama, 'ok');
}

/*
 * Klik di dalam tabel lewat atribut data-*, satu pendengar untuk seluruh dokumen (isi tabel
 * ditulis ulang tiap urut/cari). Kode dealer dan kategori tidak pernah ditafsirkan sebagai kode.
 */
if (typeof document !== 'undefined' && document.addEventListener) {
  document.addEventListener('click', (event) => {
    const el = event.target && event.target.closest &&
      event.target.closest('[data-rt-sort],[data-rt-dealer],[data-rt-pilih],[data-rt-ganti]');
    if (!el) return;
    if (el.dataset.rtGanti) {
      // Baris samar di strip atas: pindah ke dealer itu (strip lalu menggulir ke barisnya).
      if (el.dataset.rtGanti !== scopeValue('dealer')) applyScope('dealer', el.dataset.rtGanti);
      return;
    }
    if (el.dataset.rtSort) {
      const key = el.dataset.rtSort;
      const teks = key === 'code' || key === 'name';
      state.sort = state.sort.key === key
        ? { key, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: teks ? 'asc' : 'desc' };
      drawRingTable();
    } else if (el.dataset.rtDealer) {
      closeRingTable();
      focusDealerRing(el.dataset.rtDealer, el.dataset.rtKat);
    } else if (el.dataset.rtPilih) {
      closeRingTable();
      applyScope('dealer', el.dataset.rtPilih);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) closeRingTable();
  });
}
