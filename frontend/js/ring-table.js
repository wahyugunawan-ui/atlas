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
import { $, displayCityName, esc, formatNumber, formatPercent, toast } from './dom.js';
import { applyScope, dealerRegionInfo, focusDealerRing, scopeValue } from './filters.js';
import {
  RING_CATEGORIES, dealerDistrictLines, dealerRingTable, ringCategoryLabel, ringCategoryShort,
} from './sales-stats.js';
import { S } from './state.js';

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

/** Panah urut di kepala kolom: hanya kolom yang sedang aktif yang panahnya tegas. */
function panah(key, sort) {
  if (sort.key !== key) return '<i class="ph ph-caret-up-down rt-panah"></i>';
  return `<i class="ph ph-caret-${sort.dir === 'asc' ? 'up' : 'down'} rt-panah rt-aktif"></i>`;
}

/** Kolom teks mulai A-Z, kolom angka mulai besar ke kecil; klik kedua membaliknya. */
export function nextSort(sort, key) {
  if (sort.key === key) return { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: key === 'code' || key === 'name' ? 'asc' : 'desc' };
}

/** `urut`: { atribut, sort } untuk kolom yang bisa diurutkan, null untuk kolom biasa. */
function th(key, label, title, cls, rowspan, urut) {
  const span = rowspan > 1 ? ` rowspan="${rowspan}"` : '';
  if (!urut) return `<th class="${cls}"${span} title="${esc(title || label)}">${esc(label)}</th>`;
  const aktif = urut.sort.key === key;
  const arah = aktif ? (urut.sort.dir === 'asc' ? 'kecil ke besar' : 'besar ke kecil') : '';
  return `<th class="${cls}${aktif ? ' rt-urut' : ''}"${span} ${urut.atribut}="${esc(key)}" ` +
    `aria-sort="${aktif ? (urut.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}" ` +
    `title="${esc(title || label)} — ${aktif ? `terurut ${arah}, klik untuk membalik` : 'klik untuk mengurutkan'}">` +
    `<span class="inline-flex items-center gap-1">${esc(label)}${panah(key, urut.sort)}</span></th>`;
}

/**
 * HTML tabel lengkap. `view` menentukan grup kolom mana yang tampil.
 * Sel kategori membawa data-rt-dealer + data-rt-kat (klik = sorot di peta).
 *
 * `strip` (kotak ringkasan atas, lihat ringStripHtml): bentuk ringkas. Bedanya dari tabel di
 * modal: urutannya sendiri (data-rt-urut), baris dealer bisa dibuka sampai kecamatan
 * (data-rt-buka), nama dealer memilih dealer (data-rt-ganti), dan baris `focusCode` bertanda
 * rt-fokus sementara baris lain disamarkan CSS.
 *
 * @param {Map<string, Array>} [opsi.districtLines]  kode dealer -> dealerDistrictLines();
 *   hanya dealer yang barisnya terbuka yang ada di sini
 * @param {function(string): {name, city}} [opsi.districtInfo]
 */
export function ringTableHtml(table, {
  view = 'semua', lines, names = {}, colors = {}, basis = 'wilayah', focusCode = null,
  strip = false, sort = state.sort, districtLines = new Map(), districtInfo = (code) => ({ name: code, city: '' }),
} = {}) {
  const tampilUnit = view !== 'persen';
  const tampilPersen = view !== 'unit';
  const daftar = lines || table.lines;
  const urut = { atribut: strip ? 'data-rt-urut' : 'data-rt-sort', sort };
  const kelasKat = (jenis, k) => `rt-num rt-${jenis === 'u' ? 'unit' : 'pct'}${k === 'lokasi' ? ' rt-awal-grup' : ''}`;
  const kepalaKategori = (jenis) => RING_CATEGORIES.map((k) =>
    th(`${jenis}:${k}`, ringCategoryShort(k), `${jenis === 'u' ? 'Unit' : 'Persen'} ${ringCategoryLabel(k)}`,
      kelasKat(jenis, k), 1, urut)).join('');

  const selKategori = (line, jenis) => RING_CATEGORIES.map((k) => {
    const nilai = jenis === 'u' ? angka(line.units[k]) : persen(line.percent && line.percent[k]);
    const ada = jenis === 'u' ? line.units[k] > 0 : line.percent && line.percent[k] > 0;
    const kelas = kelasKat(jenis, k) + (k === 'violation' && ada ? ' rt-pelwil' : '') + (ada ? ' rt-klik' : ' rt-nol');
    return ada
      ? `<td class="${kelas}" data-rt-dealer="${esc(line.code)}" data-rt-kat="${esc(k)}" ` +
        `title="${esc(ringCategoryLabel(k))} — klik untuk menyorot kecamatannya di peta">${esc(nilai)}</td>`
      : `<td class="${kelas}">${esc(nilai)}</td>`;
  }).join('');

  const terbuka = (line) => districtLines.has(line.code);
  // Dealer tanpa penjualan tidak punya kecamatan untuk dibuka: tanpa panah, tanpa klik.
  const bisaDibuka = (line) => strip && line.total > 0;
  const bukaBaris = (line) => {
    if (!strip) return '<tr>';
    const kelas = [line.code === focusCode ? 'rt-fokus' : '', terbuka(line) ? 'rt-terbuka' : ''].filter(Boolean).join(' ');
    return `<tr${kelas ? ` class="${kelas}"` : ''} data-rt-baris="${esc(line.code)}"` +
      (bisaDibuka(line) ? ` data-rt-buka="${esc(line.code)}" title="${terbuka(line)
        ? 'Klik untuk menutup rincian kecamatan' : 'Klik untuk melihat kecamatannya'}"` : '') + '>';
  };
  const selKode = (line) => {
    if (!strip) return `<td class="rt-kode mono" title="${esc(line.code)}">${esc(line.code)}</td>`;
    const nama = esc(names[line.code] || line.code);
    const panahBuka = bisaDibuka(line)
      ? `<button type="button" class="rt-buka" data-rt-tombol="${esc(line.code)}" aria-expanded="${terbuka(line)}" ` +
        `aria-label="${terbuka(line) ? 'Tutup' : 'Buka'} rincian kecamatan ${nama}">` +
        `<i class="ph ph-caret-${terbuka(line) ? 'down' : 'right'}"></i></button>`
      : '<span class="rt-buka"></span>';
    return `<td class="rt-kode mono">${panahBuka}<span title="${esc(line.code)}">${esc(line.code)}</span></td>`;
  };
  const selNama = (line) => {
    const nama = esc(names[line.code] || line.code);
    const warna = esc(colors[line.code] || '#0f172a');
    // Strip, dealer yang sedang terpilih: teks biasa, bukan tombol. applyScope() pada dealer
    // yang sama justru MELEPASNYA; klik di baris yang sedang dibaca tidak boleh begitu.
    if (strip && line.code === focusCode) {
      return `<td class="rt-nama" title="${nama} (dealer terpilih)"><span style="color:${warna}">${nama}</span></td>`;
    }
    return `<td class="rt-nama"><button type="button" ${strip ? 'data-rt-ganti' : 'data-rt-pilih'}="${esc(line.code)}" ` +
      `title="${strip ? `Pilih ${nama} di peta` : 'Pilih dealer ini di peta'}" style="color:${warna}">${nama}</button></td>`;
  };

  // Kecamatan hanya mengisi kolom kategorinya sendiri; kolom lain dikosongkan (bukan "–")
  // supaya sekali lihat ketahuan angka dealer di kolom itu datang dari kecamatan mana.
  const barisKecamatan = (line) => (districtLines.get(line.code) || []).map((item) => {
    const { name, city } = districtInfo(item.district);
    const sel = (jenis) => RING_CATEGORIES.map((k) => {
      if (k !== item.category) return `<td class="${kelasKat(jenis, k)}"></td>`;
      const nilai = jenis === 'u' ? formatNumber(item.units) : formatPercent(item.percent, 1);
      return `<td class="${kelasKat(jenis, k)} rt-isi${k === 'violation' ? ' rt-pelwil' : ''}">${esc(nilai)}</td>`;
    }).join('');
    return `<tr class="rt-kec" data-rt-induk="${esc(line.code)}">` +
      '<td class="rt-kode"></td>' +
      `<td class="rt-nama" title="Kec. ${esc(name)}${city ? `, ${esc(city)}` : ''} — ${esc(ringCategoryLabel(item.category))}">` +
      `${esc(name)}${city ? ` <small>${esc(city)}</small>` : ''}</td>` +
      `<td class="rt-num rt-total">${esc(formatNumber(item.units))}</td>` +
      `<td class="rt-num">${esc(formatPercent(item.contribution, 2))}</td>` +
      (tampilUnit ? sel('u') : '') + (tampilPersen ? sel('p') : '') + '</tr>';
  }).join('');

  const baris = daftar.map((line) =>
    bukaBaris(line) + selKode(line) + selNama(line) +
    `<td class="rt-num rt-total">${esc(angka(line.total))}</td>` +
    `<td class="rt-num">${esc(kontribusi(line.contribution))}</td>` +
    (tampilUnit ? selKategori(line, 'u') : '') +
    (tampilPersen ? selKategori(line, 'p') : '') +
    '</tr>' + barisKecamatan(line)).join('');

  const g = table.grand;
  const kaki = '<tr>' +
    '<td class="rt-kode"></td><td class="rt-nama">Grand Total</td>' +
    `<td class="rt-num">${esc(angka(g.total))}</td>` +
    `<td class="rt-num">${esc(kontribusi(g.contribution))}</td>` +
    (tampilUnit ? RING_CATEGORIES.map((k) => `<td class="${kelasKat('u', k)}">${esc(angka(g.units[k]))}</td>`).join('') : '') +
    (tampilPersen ? RING_CATEGORIES.map((k) => `<td class="${kelasKat('p', k)}">${esc(persen(g.percent && g.percent[k]))}</td>`).join('') : '') +
    '</tr>';

  const kelasTabel = 'rt-tabel' + (strip ? ' rt-ringkas' : '') + (strip && focusCode != null ? ' rt-ada-fokus' : '');
  return `<table class="${kelasTabel}">` +
    '<thead><tr>' +
    th('code', 'Kode Dealer', 'Kode dealer', 'rt-kode', 2, strip ? null : urut) +
    th('name', 'Nama Dealer', 'Nama dealer', 'rt-nama', 2, strip ? null : urut) +
    th('total', 'Total Sales', 'Total penjualan dealer', 'rt-num', 2, urut) +
    th('contribution', 'Contr.', `Kontribusi dealer ke ${basis}`, 'rt-num', 2, urut) +
    (tampilUnit ? '<th class="rt-grup rt-unit rt-awal-grup" colspan="6">Unit</th>' : '') +
    (tampilPersen ? '<th class="rt-grup rt-pct rt-awal-grup" colspan="6">%</th>' : '') +
    '</tr><tr class="rt-baris2">' +
    (tampilUnit ? kepalaKategori('u') : '') +
    (tampilPersen ? kepalaKategori('p') : '') +
    '</tr></thead>' +
    `<tbody>${baris || '<tr><td class="rt-kosong" colspan="16">Tidak ada dealer yang cocok.</td></tr>'}</tbody>` +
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
   STRIP RINGKASAN ATAS (kotak oranye; permintaan 2026-12-18, diperluas 2026-12-20)
   ==========================================================================
 * Tabel ring yang SAMA dengan Detail Ring per Dealer, di atas/bawah peta. Isinya dealer yang
 * masuk filter Kares/Kabupaten (ditentukan render.js); di sini hanya cara membacanya:
 *
 *   - kolom angka bisa diurutkan, satu kolom pada satu waktu. Urutannya milik strip sendiri,
 *     terpisah dari modal, supaya membuka modal tidak mengacak strip dan sebaliknya;
 *   - baris dealer bisa dibuka sampai kecamatan (dealerDistrictLines). Satu dealer pada satu
 *     waktu: dealer besar berjualan di 150-an kecamatan, dan dua daftar sepanjang itu di kotak
 *     setinggi 45% layar tidak bisa dibandingkan;
 *   - dealer terpilih digulir ke tengah, baris lain disamarkan.
 */

/** Jumlah baris dealer yang terlihat di strip selama tidak ada baris yang dibuka. */
export const STRIP_ROWS = 5;
/** Tinggi maksimum strip selama satu dealer terbuka, bagian dari tinggi jendela. */
export const STRIP_OPEN_SHARE = 0.45;

const strip = {
  context: null,                          // { table, rows, focusCode, basis }
  sort: { key: 'total', dir: 'desc' },
  open: null,                             // kode dealer yang barisnya terbuka
  els: [],                                // wadah yang sedang menampilkan strip
};

/** Nama kecamatan dan kabupatennya untuk baris yang dibuka. */
function districtInfo(code) {
  const d = S.districtByCode[code] || {};
  return { name: d.name || S.districtNames?.[code] || code, city: displayCityName(d.cityName || '') };
}

/**
 * HTML strip. Murni (nama/warna/ring dibaca dari S), supaya bisa diuji tanpa DOM.
 *
 * @param {{table, rows, focusCode: string|null, basis: string}} context
 * @param {{sort, open: string|null}} [tampilan]
 */
export function ringStripHtml({ table, rows = [], focusCode = null, basis }, {
  sort = { key: 'total', dir: 'desc' }, open = null,
} = {}) {
  const { names, colors } = namesAndColors(table.lines);
  const induk = open != null ? table.lines.find((l) => l.code === open && l.total > 0) : null;
  const districtLines = new Map(induk ? [[open, dealerDistrictLines(induk, rows,
    { ringMap: S.dealerRings[open], info: dealerRegionInfo(open) })]] : []);
  return ringTableHtml(table, { view: 'semua', strip: true, lines: visibleLines(table.lines, { sort, names }),
    names, colors, basis, focusCode, sort, districtLines, districtInfo });
}

/**
 * scrollTop yang menaruh baris terpilih di tengah area baris (di antara kepala dan Grand
 * Total yang menempel). Tidak pernah negatif; batas bawah dijepit browser sendiri.
 */
export function stripScrollTop({ rowTop, rowHeight, headHeight, footHeight, viewHeight }) {
  const areaBaris = viewHeight - headHeight - footHeight;
  return Math.max(0, Math.round(rowTop - headHeight - Math.max(0, (areaBaris - rowHeight) / 2)));
}

function geserTanpaAnimasi() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Ukuran bagian strip; null bila wadahnya tersembunyi (ditangani pengamat ukuran). */
function ukurStrip(wrap) {
  const table = wrap.querySelector('table');
  const row = wrap.querySelector('tr[data-rt-baris]');
  if (!table || !row || !row.offsetHeight) return null;
  return {
    headHeight: table.tHead ? table.tHead.offsetHeight : 0,
    footHeight: table.tFoot ? table.tFoot.offsetHeight : 0,
    rowHeight: row.offsetHeight,
  };
}

/**
 * Tinggi strip = kepala + STRIP_ROWS baris + Grand Total, atau sampai STRIP_OPEN_SHARE tinggi
 * jendela selama satu dealer terbuka. Batas atas saja: isi yang lebih pendek tidak dipaksa.
 */
function aturTinggi(wrap) {
  const u = ukurStrip(wrap);
  if (!u) return;
  const tutup = u.headHeight + u.footHeight + STRIP_ROWS * u.rowHeight + (wrap.offsetHeight - wrap.clientHeight);
  wrap.style.maxHeight = wrap.querySelector('tr.rt-terbuka')
    ? `max(${tutup}px, ${STRIP_OPEN_SHARE * 100}vh)` : `${tutup}px`;
}

/** Tengahkan baris dealer terpilih; tanpa dealer terpilih, kembali ke baris teratas. */
function tengahkan(wrap, smooth) {
  const u = ukurStrip(wrap);
  if (!u) return;
  const row = wrap.querySelector('tr.rt-fokus');
  const top = row ? stripScrollTop({ ...u, rowTop: row.offsetTop, viewHeight: wrap.clientHeight }) : 0;
  wrap.scrollTo({ top, behavior: smooth && !geserTanpaAnimasi() ? 'smooth' : 'auto' });
}

/**
 * Baris dealer yang terbuka menempel di bawah kepala tabel selama kecamatannya digulir. CSS
 * sendirian tidak cukup: sel sticky menempel sampai akhir TABEL, jadi baris itu akan terus
 * menutupi dealer-dealer di bawahnya. Begitu kecamatan terakhirnya lewat, ia dilepas.
 */
function lepasBarisTerbuka(wrap) {
  const induk = wrap.querySelector('tr.rt-terbuka');
  if (!induk) return;
  const kecamatan = wrap.querySelectorAll('tr.rt-kec');
  const akhir = kecamatan[kecamatan.length - 1];
  if (!akhir) return;
  const kepala = wrap.querySelector('thead').offsetHeight;
  wrap.classList.toggle('rt-lepas', akhir.offsetTop + akhir.offsetHeight - wrap.scrollTop <= kepala + induk.offsetHeight);
}

/*
 * Strip layar penuh tersembunyi (display:none) di mode Detail View dan sebaliknya: saat itu
 * tingginya nol dan tidak bisa digulir. Begitu terlihat, tinggi dan posisinya diatur.
 */
const tinggiStrip = new WeakMap();
const pengamatStrip = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
  entries.forEach(({ target }) => {
    const sebelumnya = tinggiStrip.get(target) || 0;
    tinggiStrip.set(target, target.clientHeight);
    if (!sebelumnya && target.clientHeight) { aturTinggi(target); tengahkan(target, false); }
  });
});

/** HTML terakhir per wadah: digambar ulang hanya bila isinya berubah. */
const isiStrip = new WeakMap();

/**
 * Gambar strip di satu wadah. `jangkar` = kode dealer yang barisnya harus tetap di tempat yang
 * sama di layar (baris yang baru diklik untuk dibuka/ditutup); tanpa jangkar, dealer terpilih
 * ditengahkan. Membuka dealer di bawah dealer lain yang sedang terbuka mengubah panjang tabel
 * di ATASnya, jadi mempertahankan scrollTop saja justru membuat barisnya lari dari kursor.
 */
function gambarStrip(el, html, jangkar) {
  const lama = el.querySelector ? el.querySelector('.rt-strip') : null;
  if (lama && isiStrip.get(el) === html) return;
  const posisiLama = lama ? lama.scrollTop : 0;
  const geserKanan = lama ? lama.scrollLeft : 0;
  const barisDi = (wrap) => [...wrap.querySelectorAll('tr[data-rt-baris]')].find((tr) => tr.dataset.rtBaris === jangkar);
  const atas = (wrap, tr) => tr.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
  // Sel pertama, bukan <tr>: selnya yang sticky, barisnya sendiri sudah tergulir ke atas.
  const sebelum = lama && jangkar && barisDi(lama) ? atas(lama, barisDi(lama).cells[0]) : null;

  if (lama && pengamatStrip) pengamatStrip.unobserve(lama);
  el.innerHTML = `<div class="rt-strip">${html}</div>`;
  isiStrip.set(el, html);
  const wrap = el.querySelector ? el.querySelector('.rt-strip') : null;
  if (!wrap) return; // tanpa DOM sungguhan (tes)
  aturTinggi(wrap);
  // Mulai dari posisi gulir lama supaya pergantian dealer terlihat sebagai gerakan dari baris
  // lama ke baris baru, bukan lompatan.
  wrap.scrollTop = posisiLama;
  wrap.scrollLeft = geserKanan;
  if (pengamatStrip) { tinggiStrip.set(wrap, wrap.clientHeight); pengamatStrip.observe(wrap); }
  wrap.addEventListener('scroll', () => lepasBarisTerbuka(wrap), { passive: true });
  if (sebelum != null && barisDi(wrap)) {
    wrap.classList.add('rt-lepas'); // ukur posisi alaminya, bukan posisi menempelnya
    wrap.scrollTop += atas(wrap, barisDi(wrap).cells[0]) - sebelum;
    wrap.classList.remove('rt-lepas');
  } else {
    tengahkan(wrap, Boolean(lama));
  }
  lepasBarisTerbuka(wrap);
}

function gambarSemuaStrip(jangkar) {
  if (!strip.context) return;
  const html = ringStripHtml(strip.context, { sort: strip.sort, open: strip.open });
  strip.els.forEach((el) => gambarStrip(el, html, jangkar));
}

/** Tampilkan strip di semua wadah; isi sama = tidak digambar ulang (gulir manual dibiarkan). */
export function showRingStrip(els, context) {
  strip.els = els;
  strip.context = context;
  // Dealer yang keluar dari daftar (filter wilayah berganti) tidak diam-diam terbuka lagi nanti.
  if (strip.open != null && !context.table.lines.some((l) => l.code === strip.open)) strip.open = null;
  gambarSemuaStrip();
}

/** Strip kembali ke kartu biasa (panel kecamatan): lupakan isi lamanya. */
export function releaseRingStrip(els) {
  strip.context = null;
  strip.els = [];
  els.forEach((el) => {
    const lama = el.querySelector ? el.querySelector('.rt-strip') : null;
    if (lama && pengamatStrip) pengamatStrip.unobserve(lama);
    isiStrip.delete(el);
  });
}

/** Klik kepala kolom strip. */
export function sortRingStrip(key) {
  strip.sort = nextSort(strip.sort, key);
  gambarSemuaStrip();
}

/** Buka atau tutup rincian kecamatan satu dealer; dealer lain yang terbuka ikut tertutup. */
export function toggleStripDealer(code) {
  strip.open = strip.open === code ? null : code;
  gambarSemuaStrip(code);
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
      event.target.closest('[data-rt-sort],[data-rt-urut],[data-rt-dealer],[data-rt-pilih],[data-rt-ganti],[data-rt-buka]');
    if (!el) return;
    if (el.dataset.rtGanti) {
      // Nama dealer di strip atas: pindah ke dealer itu (strip lalu menggulir ke barisnya).
      if (el.dataset.rtGanti !== scopeValue('dealer')) applyScope('dealer', el.dataset.rtGanti);
      return;
    }
    if (el.dataset.rtUrut) { sortRingStrip(el.dataset.rtUrut); return; }
    if (el.dataset.rtBuka) {
      // Menyeleksi teks untuk disalin juga berakhir sebagai klik; jangan buka/tutup karenanya.
      if (String(window.getSelection ? window.getSelection() : '')) return;
      const kode = el.dataset.rtBuka;
      const dariTombol = event.target.closest('.rt-buka');
      const wadah = el.closest('.rt-strip') && el.closest('.rt-strip').parentElement;
      toggleStripDealer(kode);
      // Tombolnya ikut ditulis ulang; kembalikan fokus supaya bisa dibuka-tutup dari keyboard.
      if (dariTombol && wadah) {
        const tombol = [...wadah.querySelectorAll('[data-rt-tombol]')].find((b) => b.dataset.rtTombol === kode);
        if (tombol) tombol.focus({ preventScroll: true });
      }
      return;
    }
    if (el.dataset.rtSort) {
      state.sort = nextSort(state.sort, el.dataset.rtSort);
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
