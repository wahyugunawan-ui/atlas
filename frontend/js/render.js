/**
 * KPI, legenda, treemap, dan panel peringkat.
 */
import {
  MAP_COLORS, RAMP, classRanges, dealerColor, percentileBreaks,
} from './colors.js';
import { $, displayCityName, esc, formatNumber, formatPercent, sumBy } from './dom.js';
import {
  activeRows, applyScope, clearScope, dealerCityOf, dealerRegionInfo, pageFilters, periodRows, regionDealerCodes,
  scopeLabel, scopeValue,
} from './filters.js';
export { dealerRegionInfo };
import { KARESIDENAN, MAIN_DEALER_NAME } from './config.js';
import { releaseRingStrip, showRingStrip } from './ring-table.js';
import {
  contributionsByOutlet, contributionsByDistrict, dealerRingSplit, dealerRingTable, dealersByRingCategory, groupSplit,
  POSISI_LABEL, posContributionInDealer, posSalesTotals, dummyPosShares, relativePosition, ringCells, contributionPercent,
} from './sales-stats.js';
import { posisiBadgeHtml } from './tables.js';
import { S } from './state.js';


/**
 * Label tier legenda peta — HANYA di sini, TIDAK menimpa POSISI_LABEL
 * (Terbawah/Bawah/Tengah/Atas/Teratas): badge di panel kecamatan, ringkasan kota, dan
 * blok Performa Pos Dealer tetap memakai istilah itu, cuma legenda peta yang berbeda.
 *
 * Sampai 2026-09-17 istilahnya Inggris (bottom/lower/middle/upper/top, permintaan
 * Pakbos 2026-08-31). Diganti Indonesia + warna teks per permintaan tim: empat kelas
 * bawah memakai kata posisi (Terbawah/Bawah/Tengah/Atas), kelas TERATAS sengaja diberi
 * nama "Hijau" — bukan "Teratas" — supaya kelas terbaik langsung dikenali dari
 * namanya sendiri, bukan cuma dari swatch warnanya.
 *
 * Warna TEKS-nya (bukan cuma swatch-nya) ikut permintaan: merah di kelas terburuk,
 * hijau di kelas terbaik — tangga warna yang sama arahnya dengan RAMP di colors.js
 * (terang -> gelap = kontribusi kecil -> besar), supaya membaca cepat tanpa perlu
 * mencocokkan swatch satu per satu.
 */
const MAP_TIER_LABEL = ['Terbawah', 'Bawah', 'Tengah', 'Atas', 'Hijau'];
const MAP_TIER_TEXT_COLOR = [
  'text-red-600', 'text-orange-600', 'text-slate-500', 'text-blue-600', 'text-emerald-600',
];

/**
 * Judul bagian "warna wilayah" di legenda. Saklar "Status Kelompok Relatif" (S.statusRelatif, bawaan NYALA)
 * menentukan satuannya: nyala = kelas persentil dari Kontribusi Penjualan; mati = kelas
 * dari jumlah unit mutlak (lihat paintChoropleth() di map.js, yang menentukan `satuan`).
 */
function legendTitle(satuan) {
  return satuan === 'unit' ? 'Jumlah Unit per Kecamatan' : 'Status Kelompok Relatif';
}

/** Satu baris legenda: lambang (HTML tetap dari kode ini) + keterangan. */
const barisLegenda = (lambang, teks, kelas = '', judul = '') =>
  `<div class="lg-baris${kelas ? ' ' + kelas : ''}"${judul ? ` title="${esc(judul)}"` : ''}>` +
  `<span class="lg-lambang">${lambang}</span><span>${esc(teks)}</span></div>`;
const kotakWarna = (warna, gaya = '') =>
  `<span style="width:14px;height:14px;border-radius:4px;background:${warna};${gaya}"></span>`;
const garisWarna = (warna, tebal) =>
  `<span style="width:16px;height:${tebal}px;background:${warna};box-shadow:0 0 0 .5px rgba(15,23,42,.35)"></span>`;
const titikWarna = (warna, gaya = '') =>
  `<span style="width:9px;height:9px;background:${warna};${gaya}"></span>`;
// Marker SUNGGUHAN dari outlets.js (kelas yang sama, dikecilkan), jadi bentuknya ikut berubah
// kalau gaya markernya diganti: dealer segitiga, pos lingkaran. Penunjuk kursornya dimatikan.
const ikonMarker = (kelas, ikon) =>
  '<span style="width:16px;height:16px;display:flex;align-items:center;justify-content:center;flex-shrink:0">' +
  `<span class="marker-outlet ${kelas}" style="background:${MAP_COLORS.marker};transform:scale(.58);flex-shrink:0;pointer-events:none">` +
  `<i class="ph-fill ${ikon}"></i></span></span>`;

/**
 * Bagian legenda yang tidak bergantung pada data: garis, sorotan ring, titik, ikon
 * (2026-12-20). Warnanya MAP_COLORS, tabel yang sama dengan yang dipakai map.js menggambar.
 * Sorotan mengikuti tombol yang sedang tersedia di atas peta: Kec. Tercover waktu satu pos
 * dipilih, ring dealer selain itu. Titik/ikon yang sakelarnya mati diredupkan CSS (kelas lg-*).
 *
 * @return {{garis: string, sorotan: string, titik: string, ikon: string}}
 */
function legendSymbols() {
  const M = MAP_COLORS;
  const judul = (teks) => `<div class="lg-judul">${esc(teks)}</div>`;
  const pos = scopeValue('pos') !== 'ALL';
  const sorot = (warna) => kotakWarna(warna, 'opacity:.75;');
  return {
    garis: judul('Garis batas') +
      barisLegenda(garisWarna(M.districtLine, 2), 'Batas kecamatan', 'lg-batas-kec') +
      barisLegenda(garisWarna(M.cityLine, 2), 'Batas kabupaten', 'lg-batas-kab') +
      barisLegenda(garisWarna(M.selectedLine, 3), 'Kecamatan dipilih'),
    sorotan: judul(pos ? 'Sorotan Kec. Tercover' : 'Sorotan ring dealer') +
      barisLegenda(sorot(M.home), 'Lokasi', '', `Kecamatan tempat ${pos ? 'pos' : 'dealer'} berada`) +
      (pos
        ? barisLegenda(sorot(M.coverage[1]), 'Tercover 1') + barisLegenda(sorot(M.coverage[2]), 'Tercover 2')
        : barisLegenda(sorot(M.ring[1]), 'Ring 1') + barisLegenda(sorot(M.ring[2]), 'Ring 2') +
          barisLegenda(sorot(M.ring[3]), 'Ring 3') +
          barisLegenda(sorot(M.others), 'Others', '', 'Di luar ring, masih di kabupaten dealer atau berbatasan langsung') +
          barisLegenda(sorot(M.violation), 'Pelwil', '', 'Pelanggaran Wilayah: di luar ring dan di luar kabupaten dealer')),
    titik: judul('Titik (per orang)') +
      barisLegenda(titikWarna(M.ktp, 'border-radius:999px;'), 'Titik KTP', 'lg-ktp', 'Konsumen menurut desa di KTP') +
      barisLegenda(titikWarna(M.service, `outline:1px solid ${M.serviceLine};`), 'Titik servis', 'lg-servis') +
      barisLegenda(titikWarna(M.delivery, `border-radius:999px;outline:1.5px solid ${M.deliveryLine};`), 'Titik pengiriman', 'lg-kirim'),
    ikon: judul('Ikon') +
      barisLegenda(ikonMarker('dealer', 'ph-buildings'), 'Dealer', 'lg-dealer') +
      barisLegenda(ikonMarker('pos', 'ph-storefront'), 'Pos', 'lg-pos'),
  };
}

/**
 * Legenda seluruh lambang peta (2026-12-20); sebelumnya hanya kelas persentil.
 *
 * Rentang tiap kelas diambil dari nilai yang benar-benar jatuh di kelas itu, bukan
 * dihitung dari batasnya — lihat classRanges() di colors.js untuk alasannya.
 *
 * `perDistrict` (per KECAMATAN sejak 2026-10-10) berisi Kontribusi Penjualan (%) atau,
 * kalau `satuan === 'unit'`, jumlah unit mutlak — lihat paintChoropleth() di map.js.
 * Lima kelas PERSENTIL dari sebaran yang sedang tampil (colors.js) — tiap kelas ~20%
 * dari titik yang ada. Mode "interval tetap / Per Nilai Kontribusi" dihapus 2026-10-11.
 */
export function renderLegend(perDistrict, breaks, satuan) {
  const lambang = legendSymbols();
  // Selama Kec. dipilih cuma satu kecamatan yang tampil, jadi kelas warnanya tidak menjelaskan
  // apa-apa (2026-11-14, revisi no. 6). Sejak 2026-12-20 hanya bagian kelas itu yang hilang,
  // bukan seluruh kartu: titik, ikon, dan garis tetap perlu dijelaskan.
  if (pageFilters().districtCode !== 'ALL') {
    $('legend').innerHTML = `<div>${lambang.garis}${lambang.ikon}</div><div>${lambang.titik}</div>`;
    return;
  }

  const values = Object.values(perDistrict).filter((v) => v > 0);
  // Baris "No Sales" beserta HITUNGANNYA dibuang 2026-09-20 (permintaan tim): selalu jadi
  // angka terbesar di kotak itu dan menarik perhatian dari lima kelas yang mau dibandingkan.
  // Lambangnya kembali 2026-12-20 tanpa hitungan ("Tanpa penjualan"), karena legenda sekarang
  // menjelaskan semua yang terlihat di peta.

  // Satuannya ikut menentukan cara angkanya ditulis: unit mutlak jadi bilangan biasa,
  // kontribusi jadi persen. Dioper dari paintChoropleth(), bukan ditebak dari state —
  // peta dan legenda harus membaca keputusan yang SAMA.
  const perUnit = satuan === 'unit';
  const ranges = classRanges(values, breaks,
    (n) => (perUnit ? formatNumber(Math.round(n)) : formatPercent(n)));
  const used = ranges.filter((r) => !r.empty).length;
  // Batas persentil tetap (0-20% / 21-40% / ... / 81-100%) walau kelas yang TERPAKAI
  // bisa kurang dari lima kalau sebarannya sempit — lihat catatan "used < RAMP.length"
  // di bawah. Keterangannya menjelaskan definisi persentilnya, bukan hasil hitungnya.
  const TIER_INFO = ['20% dari titik yang ada', '21–40% dari titik yang ada',
    '41–60% dari titik yang ada', '61–80% dari titik yang ada',
    '81–100% dari titik yang ada'];

  const kelas = `<div class="lg-judul">${esc(legendTitle(satuan))}</div>` +
    RAMP.map((color, i) =>
      `<div class="lg-baris ${ranges[i].empty ? 'text-slate-300' : ''}" title="${esc(TIER_INFO[i])}">` +
      `<span class="lg-lambang">${kotakWarna(color)}</span>` +
      `<span class="flex-1 ${ranges[i].empty ? 'text-slate-300' : MAP_TIER_TEXT_COLOR[i]}">${
        esc(MAP_TIER_LABEL[i])}</span>` +
      `<span class="mono ${ranges[i].empty ? 'text-slate-300' : 'text-slate-400'}">${esc(ranges[i].label)}</span></div>`).join('') +
    barisLegenda(kotakWarna('transparent', `border:1.5px solid ${MAP_COLORS.emptyDistrictLine};`), 'Tanpa penjualan') +
    // Kalimatnya sengaja pendek: paragraf panjang membuat kartunya tinggi menutupi peta.
    // Alasan memakai unit mutlak di lingkup sempit ada di komentar paintChoropleth() (map.js).
    '<p class="lg-catatan">' +
    (used < RAMP.length && values.length
      ? `Sebarannya terlalu sempit untuk lima kelas — ${used} kelas terpakai. ` : '') +
    (perUnit
      ? 'Kelas dari jumlah unit per kecamatan pada filter aktif.'
      : 'Kelas dari sebaran Kontribusi Penjualan yang tampil.') +
    '</p>';
  $('legend').innerHTML = `<div>${kelas}</div><div>${lambang.sorotan}${lambang.ikon}</div>` +
    `<div>${lambang.titik}${lambang.garis}</div>`;
}
/* ==========================================================================
   ANALISIS PERFORMA POS DEALER
   ==========================================================================
   Sejak 2026-08-31 pagi (permintaan Pakbos): persentase "dalam/luar radius jangkauan"
   diganti total jadi %ring 1/2/3, ditambah %Sales Contribution, Kelompok Relative
   Position, dan Kelompok Business Reference per pos. Sejak 2026-08-31 SORE, ring
   pindah ke DEALER (lihat dealerScopeSummary di bawah) dan blok performa per-POS ini
   memakai COVERAGE 1-8 (kecamatan) sebagai gantinya — lihat docs/DECISIONS.md.
   Semuanya relatif terhadap TOTAL SELURUH POS yang tampil di filter aktif, dihitung
   lewat fungsi murni sales-stats.js (tidak ada mesin klasifikasi baru, cuma dipanggil
   dengan input per-outlet).
   ========================================================================== */

/**
 * Jumlah jenis Kec. Tercover per pos. Dulu 8 ("Coverage 1–8"); sejak 2026-10-11 hanya
 * DUA jenis (permintaan tim) dan istilahnya "Kec. Tercover". Harus sama dengan
 * CHECK pos_coverage_district di schema.sql dan COVERAGE_JENIS di rings.js/map.js.
 */
const KEC_TERCOVER_JENIS = 2;

/**
 * @return {{list: Array, counts: Object}} `list` sudah disaring S.performanceGroupFilter
 *   dan diurutkan; `counts` (jumlah per POSISI_LABEL) dihitung SEBELUM penyaringan itu,
 *   supaya board 5-kelompok tetap menunjukkan kelima angka walau salah satu diklik.
 */
function performanceByOutlet(rows) {
  const byOutlet = {};
  rows.forEach((r) => { (byOutlet[r.outlet] ||= []).push(r); });

  const kontribusi = contributionsByOutlet(rows);
  const breaks = percentileBreaks([...kontribusi.values()]);

  const all = Object.keys(byOutlet).map((code) => {
    const outletRows = byOutlet[code];
    const outlet = S.outletByCode[code] || {};
    const units = outletRows.reduce((sum, r) => sum + r.units, 0);
    const contribution = kontribusi.has(code) ? kontribusi.get(code) : null;
    const posisi = contribution == null ? null : relativePosition(contribution, breaks);
    const cover = groupSplit(outletRows, S.posCoverage[code], KEC_TERCOVER_JENIS);

    return {
      code,
      name: outlet.name || code,
      dealer: outlet.dealerName || '',
      color: dealerColor(S.registry, outlet.dealerCode),
      units,
      contribution,
      posisi,
      coveragePercents: cover.percents, // indeks 0..1 = Kec. Tercover 1..2
      percentLuarCoverage: 100 - cover.percents.reduce((a, b) => a + b, 0),
    };
  });

  const counts = {};
  POSISI_LABEL.forEach((label) => { counts[label] = 0; });
  all.forEach((item) => { if (item.posisi) counts[item.posisi]++; });

  // Peringkat per coverage dihitung dari SELURUH pos (`all`), bukan dari hasil saring
  // kelompok — mengklik satu kartu di board tidak boleh mengubah arti "peringkat 3
  // dari 25", cuma mempersempit pos MANA yang ditampilkan.
  const idx = S.performanceCoverageFocus - 1;
  const coverageSorted = [...all].sort((a, b) => b.coveragePercents[idx] - a.coveragePercents[idx]);
  const coverageRank = new Map(coverageSorted.map((item, i) => [item.code, i + 1]));
  all.forEach((item) => {
    item.coverageRank = coverageRank.get(item.code);
    item.coverageRankTotal = all.length;
  });

  const filtered = S.performanceGroupFilter
    ? all.filter((item) => item.posisi === S.performanceGroupFilter)
    : all;

  filtered.sort((a, b) => {
    const desc = S.performanceSort === 'desc';
    if (S.performanceCriteria === 'coverage') {
      return desc ? b.coveragePercents[idx] - a.coveragePercents[idx]
        : a.coveragePercents[idx] - b.coveragePercents[idx];
    }
    return desc ? b.units - a.units : a.units - b.units;
  });

  return { list: filtered, counts };
}

/**
 * Balik urutan daftar performa.
 *
 * Urutannya sebenarnya SUDAH terkecil-dulu sejak awal, tapi tidak ada yang menuliskan
 * itu di layar — jadi tidak ada yang tahu, dan tidak ada yang bisa membaliknya waktu
 * ingin melihat pos yang paling baik. Tombolnya menjawab dua-duanya sekaligus.
 */
export function togglePerformanceSort() {
  S.performanceSort = S.performanceSort === 'asc' ? 'desc' : 'asc';
  window.renderAll();
}

/** @param {'units'|'coverage'} criteria */
export function setPerformanceCriteria(criteria) {
  // Dulu menolak 'coverage' (hanya 'units'|'ring') padahal tombolnya memanggilnya, jadi
  // urutan menurut coverage tidak pernah aktif. Diperbaiki sekaligus dengan penggantian
  // nama jadi Kec. Tercover.
  if (criteria !== 'units' && criteria !== 'coverage') return;
  S.performanceCriteria = criteria;
  window.renderAll();
}

/** @param {number} num 1..KEC_TERCOVER_JENIS */
export function setPerformanceCoverageFocus(num) {
  const nomor = Number(num);
  if (nomor < 1 || nomor > KEC_TERCOVER_JENIS) return;
  S.performanceCoverageFocus = nomor;
  window.renderAll();
}

/** Klik kartu board: kelompok yang sama lagi = matikan (tampilkan semua lagi). */
export function filterPerformanceGroup(label) {
  S.performanceGroupFilter = S.performanceGroupFilter === label ? null : label;
  window.renderAll();
}

/**
 * Kriteria + coverage fokus + arah urut — WAJIB tertulis di layar (Pakbos eksplisit:
 * "diinformasikan ring berapa", sekarang coverage berapa sejak ring pindah ke dealer).
 * Sama untuk panel normal, layar penuh peta, dan tampilan besar (Pakbos: sort harus
 * jalan di baik layar penuh maupun tidak).
 */
function performanceControlsHtml() {
  const crit = S.performanceCriteria;
  const cov = S.performanceCoverageFocus;
  const desc = S.performanceSort === 'desc';
  const btn = (active) => 'px-2 py-1 rounded-md ' +
    (active ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500');
  const label = crit === 'coverage'
    ? `Diurutkan berdasar %Kec. Tercover ${cov} ${desc ? 'terbesar' : 'terkecil'}`
    : `Diurutkan berdasar total sales ${desc ? 'terbesar' : 'terkecil'}`;

  return `<div class="flex items-center gap-1.5 flex-wrap mb-2">` +
    `<div class="flex bg-slate-100 rounded-lg p-0.5 text-[10px] font-bold">` +
    `<button onclick="setPerformanceCriteria('units')" class="${btn(crit === 'units')}">Total Sales</button>` +
    `<button onclick="setPerformanceCriteria('coverage')" class="${btn(crit === 'coverage')}">Kec. Tercover</button>` +
    `</div>` +
    (crit === 'coverage'
      ? `<div class="flex bg-slate-100 rounded-lg p-0.5 text-[10px] font-bold">` +
        Array.from({ length: KEC_TERCOVER_JENIS }, (_, i) => i + 1).map((c) =>
          `<button onclick="setPerformanceCoverageFocus(${c})" class="${btn(cov === c)}">${c}</button>`).join('') +
        `</div>`
      : '') +
    `<span class="text-[10px] text-slate-400">${esc(label)}</span>` +
    `</div>`;
}

/** Board ringkas 5 kelompok Relative Position. Klik satu kartu menyaring daftar di bawahnya. */
function performanceGroupBoard(counts) {
  return `<div class="grid grid-cols-5 gap-1.5 mb-2">` +
    POSISI_LABEL.map((label) => {
      const aktif = S.performanceGroupFilter === label;
      return `<button onclick="filterPerformanceGroup('${esc(label)}')" ` +
        `class="rounded-lg border px-1 py-1.5 text-center ${aktif ? 'border-slate-800 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'}">` +
        `<div class="text-sm font-extrabold text-slate-800">${esc(formatNumber(counts[label]))}</div>` +
        `<div class="text-[9px] text-slate-500 truncate">${esc(label)}</div></button>`;
    }).join('') +
    `</div>`;
}

/** Baris peringkat kec. tercover — cuma ditulis waktu kriteria sort memang "coverage". */
function coverageRankLine(item) {
  if (S.performanceCriteria !== 'coverage') return '';
  return `<div class="text-[10px] text-slate-400 mt-1">Peringkat ${esc(item.coverageRank)} dari ` +
    `${esc(item.coverageRankTotal)} — Kec. Tercover ${S.performanceCoverageFocus}</div>`;
}

/** Ringkasan singkat Kec. Tercover 1–2 untuk tooltip. */
function coverageTooltip(item) {
  return item.coveragePercents.map((p, i) => `Tercover ${i + 1}: ${p.toFixed(0)}%`).join(' · ');
}

/** Baris lebar: panel normal (di bawah Proporsi Penjualan) dan tampilan besar. */
function performanceRowWide(item) {
  const active = scopeValue('pos') === item.code;
  return `<div onclick="applyScope('pos','${esc(item.code)}')" ` +
    `class="baris-pos rounded-xl px-3 py-2.5 ${active ? 'aktif' : ''}">` +
    `<div class="flex items-center gap-3 flex-wrap">` +
    `<span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${esc(item.color)}"></span>` +
    `<div class="min-w-0" style="flex:2 1 160px">` +
    `<div class="text-sm font-semibold text-slate-800 truncate">${esc(item.name)}</div>` +
    `<div class="text-[11px] text-slate-400 truncate">${esc(item.dealer)}</div></div>` +
    `<div class="text-right shrink-0"><div class="text-sm font-bold mono text-slate-800">` +
    `${esc(formatNumber(item.units))}</div><div class="text-[9px] text-slate-400">total sales</div></div>` +
    `<div class="text-right shrink-0 w-14"><div class="text-sm font-bold mono text-slate-800">` +
    `${item.contribution == null ? '—' : esc(item.contribution.toFixed(2)) + '%'}</div>` +
    `<div class="text-[9px] text-slate-400">kontribusi</div></div>` +
    posisiBadgeHtml(item.posisi) +
    `<div class="flex items-center gap-1 text-[10px] mono shrink-0 text-slate-500" ` +
    `title="${esc(coverageTooltip(item))}">` +
    `<span>Kec. Tercover ${esc((100 - item.percentLuarCoverage).toFixed(0))}%</span>` +
    `<span class="text-slate-400">Luar ${esc(item.percentLuarCoverage.toFixed(0))}%</span>` +
    `</div>` +
    `<div class="flex items-center gap-1.5 shrink-0" onclick="event.stopPropagation()">` +
    `<button onclick="showOnMap('${esc(item.code)}')" class="px-2 py-1.5 rounded-lg text-[11px] font-bold text-white btn-primary">` +
    `<i class="ph-fill ph-map-trifold"></i></button>` +
    `<button onclick="editPosCoverageFromTable('${esc(item.code)}')" class="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-slate-200 text-slate-600 hover:bg-slate-50">` +
    `<i class="ph ph-target"></i></button>` +
    `</div></div>` +
    coverageRankLine(item) +
    `</div>`;
}

/** Baris ringkas: layar penuh peta (`w-80`, TIDAK BOLEH mengubah lebar panel). */
function performanceRowCompact(item) {
  const active = scopeValue('pos') === item.code;
  return `<div onclick="applyScope('pos','${esc(item.code)}')" ` +
    `class="baris-pos rounded-xl px-2.5 py-2 ${active ? 'aktif' : ''}">` +
    `<div class="flex items-center gap-1.5">` +
    `<span class="w-2 h-2 rounded-full shrink-0" style="background:${esc(item.color)}"></span>` +
    `<span class="flex-1 text-xs font-semibold text-slate-800 truncate">${esc(item.name)}</span>` +
    `<span class="text-[10px] text-slate-400 mono shrink-0">${esc(formatNumber(item.units))}</span></div>` +
    `<div class="text-[10px] text-slate-400 truncate">${esc(item.dealer)}</div>` +
    `<div class="flex items-center gap-1 mt-1 text-[9px] mono text-slate-500" ` +
    `title="${esc(coverageTooltip(item))}">` +
    `<span>Kec. Tercover ${esc((100 - item.percentLuarCoverage).toFixed(0))}%</span>` +
    `<span class="text-slate-400">Luar ${esc(item.percentLuarCoverage.toFixed(0))}%</span></div>` +
    `<div class="flex items-center gap-1 mt-1">${posisiBadgeHtml(item.posisi)}</div>` +
    coverageRankLine(item) +
    `</div>`;
}

/**
 * Ringkasan kontekstual di atas daftar Performa Pos — sejak 2026-08-31 GANTI TOTAL
 * (permintaan Pakbos, putaran keempat) dari "Dalam radius X km" (radius-based, satu
 * bentuk untuk semua orang) jadi tiga bentuk berbeda menurut filter yang aktif.
 * `splitByCoverage`/`coverage.js` TIDAK dihapus — masih dipakai tooltip kecamatan
 * (`outlets.js`), di luar cakupan perubahan ini.
 */
const average = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);

/**
 * grid-template-columns lewat inline style, SENGAJA bukan Tailwind grid-cols-N:
 * jumlah kolomnya beda tiap mode (4/6/9/10 sejak coverage 1-8 ikut ditampilkan), dan
 * proyek ini sudah DUA KALI lupa `npm run css` sesudah kelas Tailwind baru dipakai di
 * template literal JS (grid-cols-5 di Bagian B, .marker-outlet.dealer di Bagian H) —
 * inline style tidak butuh build step sama sekali, jadi kelas bug itu mustahil
 * terulang di sini.
 *
 * `auto-fill` + `minmax`, BUKAN `repeat(N,...)` sejak coverage pos bisa sampai 9 sel
 * sekaligus (total + 8 coverage) — memaksa 9 kolom di satu baris membuat tiap sel
 * terlalu sempit untuk dibaca. Sel-sel MELIPAT ke baris berikutnya begitu lebar
 * panelnya tidak cukup, lebar minimum tiap sel tetap terjaga.
 *
 * `auto-fit`, BUKAN `auto-fill`: keduanya melipat sama begitu sempit, tapi beda
 * waktu SELNYA SEDIKIT dan panelnya lebar (mis. 4 sel scope Kota di kartu ringkasan
 * utama, selebar halaman) — `auto-fill` tetap MENCADANGKAN kolom kosong sebanyak
 * yang muat secara lebar, jadi 4 selnya mepet ke kiri dan separuh baris sisanya
 * kosong. `auto-fit` MELUMAT kolom kosong itu, sel yang ada (lewat `1fr`) melebar
 * mengisi satu baris penuh — persis yang diminta tim.
 */
function summaryGridHtml(cells) {
  return `<div class="grid gap-2" style="grid-template-columns:repeat(auto-fit,minmax(84px,1fr))">` +
    cells.map((c) => `<div class="rounded-xl border border-slate-200 p-2.5 text-center">` +
      `<div class="text-sm font-extrabold text-slate-800 mono">${esc(c.value)}</div>` +
      `<div class="text-[9px] uppercase font-bold text-slate-400 tracking-wide mt-0.5">${esc(c.label)}</div></div>`).join('') +
    `</div>`;
}

/** Filter Kota ATAU tidak ada filter kota/dealer/pos sama sekali (Semua) — sama-sama lewat sini. */
function baseScopeSummary(rows) {
  const { list, breaks } = districtSalesRows(rows);
  const totalSales = rows.reduce((sum, r) => sum + r.units, 0);
  const kontribusi = list.map((v) => v.contribution).filter((v) => v != null);
  const avg = average(kontribusi);
  return summaryGridHtml([
    { label: 'Jumlah Kecamatan', value: formatNumber(list.length) },
    { label: 'Total Sales', value: formatNumber(totalSales) },
    { label: 'AVG Kontribusi', value: avg == null ? '—' : avg.toFixed(2) + '%' },
    { label: 'AVG Posisi Relatif', value: avg == null ? '—' : (relativePosition(avg, breaks) || '—') },
  ]);
}

/**
 * Baris penjualan SATU dealer pada periode aktif — seluruh pos dan baris proxy-nya,
 * TIDAK dipersempit filter pos, kota, atau karesidenan. Kota/Karesidenan memilih dealer
 * mana yang masuk (dealers.city_code); dealer ini sudah dipilih, jadi seluruh
 * penjualannya ikut. Dipakai kartu dealer, ringkasan, dan panel rincian dealer.
 */
export function dealerWideRows(code) {
  const f = pageFilters();
  return S.sales.filter((r) => {
    if (r.dealer !== code) return false;
    if (f.from !== 'ALL' && r.period < f.from) return false;
    if (f.to !== 'ALL' && r.period > f.to) return false;
    return Boolean(S.districtByCode[r.district]);
  });
}


/** Urutan kategori ring, sama dengan urutan ringCells(). */
const RING_KATEGORI = ['lokasi', 1, 2, 3, 'others', 'violation'];

/**
 * Gabungkan kategori tiap dealer tanpa menerapkan ring dealer lain kepadanya.
 *
 * opsi.dealer  -> baris bisa diklik: peta pindah ke dealer itu dan menyorot kecamatan
 *                 kategori tersebut (focusDealerRing(), lewat data-aksi="ring").
 * opsi.perDealer -> tiap baris jadi <details> berisi dealer + unitnya di kategori itu,
 *                 urut tertinggi (Komposisi Ring Dealer di summary kabupaten).
 * Nilai data masuk lewat atribut data-*, bukan string JS di onclick.
 */
export function ringStatisticsHtml(rows, opsi = {}) {
  const grouped = new Map();
  rows.forEach((row) => {
    if (!grouped.has(row.dealer)) grouped.set(row.dealer, []);
    grouped.get(row.dealer).push(row);
  });
  const units = { lokasi: 0, 1: 0, 2: 0, 3: 0, others: 0, violation: 0 };
  let total = 0;
  let unknown = false;
  grouped.forEach((dealerRows, code) => {
    const split = dealerRingSplit(dealerRows, S.dealerRings[code], dealerRegionInfo(code));
    total += split.total;
    unknown ||= split.kotaTakDikenal;
    Object.keys(units).forEach((key) => { units[key] += split.units[key]; });
  });
  const pct = (key) => contributionPercent(units[key], total) || 0;
  const split = { total, percentLokasi: pct('lokasi'), percent1: pct(1), percent2: pct(2), percent3: pct(3),
    percentOthers: pct('others'), percentViolation: pct('violation') };
  const perDealer = opsi.perDealer ? dealersByRingCategory(grouped,
    (code) => ({ ringMap: S.dealerRings[code], info: dealerRegionInfo(code) })) : null;
  const isiBaris = (cell, count) =>
    `<span class="text-slate-500">${esc(cell.label)}</span>` +
    `<span class="mono text-slate-800"><b>${esc(cell.value)}</b> · ${esc(formatNumber(count))} unit</span>`;
  return '<div class="space-y-1">' + ringCells(split).map((cell, i) => {
    const key = RING_KATEGORI[i];
    const count = units[key];
    if (perDealer) {
      const daftar = perDealer[key];
      return '<details class="ring-baris text-xs">' +
        `<summary class="flex justify-between gap-2 cursor-pointer rounded-md px-1.5 py-1 hover:bg-slate-100">${isiBaris(cell, count)}</summary>` +
        (daftar.length
          ? '<div class="pl-3 pr-1 pb-1">' + daftar.map((d) =>
            '<div class="flex justify-between gap-2 py-0.5 text-[11px]">' +
            `<span class="truncate" style="color:${esc(dealerColor(S.registry, d.code))}">${esc(S.dealerNames[d.code] || d.code)}</span>` +
            `<span class="mono font-bold text-slate-700 shrink-0">${esc(formatNumber(d.units))}</span></div>`).join('') + '</div>'
          : '<p class="pl-3 text-[11px] text-slate-400 pb-1">Tidak ada dealer di kategori ini.</p>') +
        '</details>';
    }
    if (opsi.dealer) {
      return `<button type="button" data-aksi="ring" data-dealer="${esc(opsi.dealer)}" data-kategori="${esc(key)}" ` +
        'title="Tampilkan di peta" class="ring-baris flex justify-between gap-2 w-full text-xs rounded-md px-1.5 py-1 hover:bg-slate-100 text-left">' +
        isiBaris(cell, count) + '</button>';
    }
    return `<div class="flex justify-between gap-2 text-xs px-1.5 py-1">${isiBaris(cell, count)}</div>`;
  }).join('') + '</div>' +
    (unknown ? '<p class="text-[10px] text-amber-700 mt-2">Kabupaten dealer belum tercatat; bagian di luar ring dikelompokkan sebagai Others.</p>' : '');
}

/**
 * Kontribusi satu pos terhadap dealer-nya, sebagai teks siap tampil. Selama penjualan
 * belum dicatat per pos (semuanya di baris proxy tingkat dealer), angkanya memang belum
 * ada — ditulis apa adanya, bukan 0% atau angka karangan.
 */
export function posShareText(posCode) {
  const outlet = S.outletByCode[posCode];
  if (!outlet) return 'Belum tersedia';
  const dummy = dummyForPos(posCode);
  if (dummy) return dummy.pct.toFixed(1) + '% (dummy)';
  const share = posContributionInDealer(dealerWideRows(outlet.dealerCode), isRealOutlet);
  if (!share.attributed) return 'Belum tersedia';
  return (share.perOutlet.get(posCode) || 0).toFixed(1) + '%';
}

/**
 * Angka DUMMY satu pos yang belum punya penjualan nyata (lihat dummyPosShares()), atau null
 * kalau pos itu punya angka nyata / bukan pos fisik. Selalu ditulis berlabel "dummy".
 */
export function dummyForPos(posCode) {
  const outlet = S.outletByCode[posCode];
  if (!outlet || !isRealOutlet(posCode)) return null;
  const share = posContributionInDealer(dealerWideRows(outlet.dealerCode), isRealOutlet);
  const kode = (S.realOutlets || []).filter((o) => o.dealerCode === outlet.dealerCode).map((o) => o.code);
  return dummyPosShares(share, kode).get(posCode) || null;
}

/** true untuk pos fisik, false untuk baris proxy tingkat dealer (outlets.is_dealer_proxy). */
const isRealOutlet = (code) => {
  const outlet = S.outletByCode[code];
  return Boolean(outlet) && !outlet.synthetic;
};

/**
 * Lima sel dasar scope dealer (jumlah kecamatan, jumlah pos, total sales, dua AVG) —
 * dipakai DUA tempat: dealerScopeSummary() di bawah (ringkas-jangkauan, panel
 * Performa, ditambah lima kategori jangkauan) dan topScopeSummary() (kartu ringkasan
 * atas halaman, TANPA pecahan jangkauan — kartu atas sengaja ringkas, rinciannya cukup
 * di satu tempat). Sel "AVG Acuan Bisnis" dihapus 2026-10-11.
 */
function dealerScopeBaseCells(rows, dealerCode) {
  const { list, breaks } = districtSalesRows(rows);
  const totalSales = rows.reduce((sum, r) => sum + r.units, 0);
  const kontribusi = list.map((v) => v.contribution).filter((v) => v != null);
  const avg = average(kontribusi);
  const outletCount = (S.dealerByCode[dealerCode] || {}).outletCount || 0;

  return [
    { label: 'Jumlah Kecamatan', value: formatNumber(list.length) },
    { label: 'Jumlah Pos Dealer', value: formatNumber(outletCount) },
    { label: 'Total Sales', value: formatNumber(totalSales) },
    { label: 'AVG Kontribusi', value: avg == null ? '—' : avg.toFixed(2) + '%' },
    { label: 'AVG Posisi Relatif', value: avg == null ? '—' : (relativePosition(avg, breaks) || '—') },
  ];
}

function dealerScopeSummary(rows) {
  const dealerCode = scopeValue('dealer');
  const cells = dealerScopeBaseCells(rows, dealerCode);

  // Enam kategori jangkauan dealer (Lokasi sejak 2026-11-14, lainnya 2026-10-11): Lokasi
  // (kecamatan dealer sendiri, menang atas ring), Ring 1/2/3, Others
  // (di luar ring tapi masih di kota dealer atau kecamatan yang ditoleransi), dan
  // Pelanggaran Wilayah. Jumlahnya selalu 100%. "Coverage Gabungan Pos" dihapus.
  const split = dealerRingSplit(rows, S.dealerRings[dealerCode], dealerRegionInfo(dealerCode));

  const catatan = split.kotaTakDikenal
    ? [{ label: 'Catatan', value: 'Kota dealer belum tercatat' }] : [];
  return summaryGridHtml([...cells, ...ringCells(split), ...catatan]);
}

function posScopeSummary(rows) {
  const pos = scopeValue('pos');
  const total = rows.reduce((sum, r) => sum + r.units, 0);
  const coverageMap = S.posCoverage[pos] || {};
  const counts = {};
  for (let i = 1; i <= KEC_TERCOVER_JENIS; i++) counts[i] = 0;
  Object.values(coverageMap).forEach((c) => { if (counts[c] !== undefined) counts[c]++; });
  const split = groupSplit(rows, coverageMap, KEC_TERCOVER_JENIS);
  return summaryGridHtml([
    { label: 'Total Penjualan Pos', value: dummyForPos(pos) && !total
      ? formatNumber(dummyForPos(pos).units) + ' (dummy)' : formatNumber(total) },
    { label: 'Kontribusi ke Dealer', value: posShareText(pos) },
    ...Array.from({ length: KEC_TERCOVER_JENIS }, (_, i) => ({
      label: `Kec. Tercover ${i + 1}`,
      value: `${formatNumber(counts[i + 1])} kec · ${split.percents[i].toFixed(1)}%`,
    })),
  ]);
}
function scopeSummary(rows) {
  if (scopeValue('pos') !== 'ALL') return posScopeSummary(rows);
  if (scopeValue('dealer') !== 'ALL') return dealerScopeSummary(rows);
  return baseScopeSummary(rows); // Kota ATAU Semua — activeRows() yang sudah menentukan isi `rows`
}

/**
 * Kartu ringkasan KECAMATAN, menggantikan tabel ring selama satu kecamatan dibuka: yang sedang
 * dibaca kecamatannya, dan tabel dealer sekabupaten tidak menjawab itu.
 */
function districtSummaryHtml(code) {
  const district = S.districtByCode[code] || {};
  // Kec. sudah terisi kecamatan ini, jadi activeRows() biasa hanya memuat kecamatan itu;
  // penyebut kontribusi harus seluruh kabupaten, maka dihitung tanpa saringan Kec.
  const rows = activeRows(undefined, { tanpaKecamatan: true });
  const own = rows.filter((r) => r.district === code);
  const units = own.reduce((sum, r) => sum + r.units, 0);
  const cityTotal = rows.filter((r) => (S.districtByCode[r.district] || {}).cityCode === district.cityCode)
    .reduce((sum, r) => sum + r.units, 0);
  return summaryGridHtml([
    { label: 'Kecamatan', value: district.name || '—' },
    { label: 'Total Penjualan', value: formatNumber(units) },
    { label: 'Kontribusi ke Kabupaten', value: formatPercent(contributionPercent(units, cityTotal)) },
    { label: 'Total Dealer', value: formatNumber(new Set(own.map((r) => r.dealer)).size) },
  ]);
}

/**
 * Isi tabel ring di kotak ringkasan: dealer yang terdaftar di Kabupaten terpilih, atau
 * Karesidenan terpilih, atau semua dealer Astra Motor Yogyakarta bila keduanya "Semua".
 *
 * Sejak 2026-12-20 MENGIKUTI filter wilayah (permintaan tim), membalikkan keputusan
 * 2026-12-18 "selalu semua dealer". Memilih dealer mengisi Kabupaten-nya, jadi tabelnya
 * menyempit ke dealer sekabupaten; Contr. dan Grand Total dihitung terhadap dealer yang tampil.
 *
 * Filter dealer/pos TIDAK mengecilkan barisnya (periodRows(), bukan activeRows()): tabel
 * berisi satu dealer 100% tidak membandingkan apa-apa. Dealer terpilih hanya disorot, dan
 * tetap ikut walau terdaftar di luar kabupaten yang aktif (bisa terjadi sesudah mengeklik
 * kecamatan di kabupaten lain), supaya dealer yang sedang dianalisis tidak hilang.
 *
 * @return {{table, rows, focusCode: string|null, basis: string}}
 */
export function regionRingContext() {
  const f = pageFilters();
  const view = S.panelView;
  const city = view && view.kind === 'city' ? view.code : f.cityCode;
  const dealer = scopeValue('dealer');
  const focusCode = dealer !== 'ALL' && S.dealerByCode[dealer] ? dealer : null;

  let codes = regionDealerCodes({ ...f, cityCode: city });
  if (!codes) {
    const cities = new Set(Object.values(KARESIDENAN).flatMap((k) => k.cities));
    codes = S.dealers.filter((d) => cities.has(d.cityCode)).map((d) => d.code);
  }
  if (focusCode && !codes.includes(focusCode)) codes = [...codes, focusCode];

  const ikut = new Set(codes);
  const rows = periodRows().filter((r) => ikut.has(r.dealer));
  const basis = city !== 'ALL' ? displayCityName(S.cityNames[city] || city)
    : f.kares !== 'ALL' ? KARESIDENAN[f.kares].label : MAIN_DEALER_NAME;
  return { rows, focusCode, basis,
    table: dealerRingTable(rows, (code) => ({ ringMap: S.dealerRings[code], info: dealerRegionInfo(code) }), codes) };
}

/**
 * Kotak ringkasan di atas peta (#ringkas-utama) dan di bawah peta layar penuh
 * (#fs-ringkas-utama): isinya selalu sama.
 */
export function renderTopSummary() {
  const wadah = [$('ringkas-utama'), $('fs-ringkas-utama')].filter(Boolean);
  const view = S.panelView;
  if (view && view.kind === 'district') {
    const html = districtSummaryHtml(view.code);
    releaseRingStrip(wadah);
    wadah.forEach((el) => { el.innerHTML = html; });
    return;
  }
  showRingStrip(wadah, regionRingContext());
}

export function renderPerformance(rows) {
  const naik = S.performanceSort !== 'desc';
  if ($('label-urut-performa')) {
    $('label-urut-performa').textContent = naik ? 'terkecil' : 'terbesar';
    $('btn-urut-performa').querySelector('i').className =
      naik ? 'ph ph-sort-ascending' : 'ph ph-sort-descending';
  }

  const { list, counts } = performanceByOutlet(rows);
  const controls = performanceControlsHtml();
  const kosong = '<p class="text-center text-slate-400 text-sm py-8">Tidak ada pos pada filter ini.</p>';

  // panel-performa (normal) dan fp-performa (tampilan besar) berbagi `bodyWide` yang
  // SATU — kalau masing-masing menghitung sendiri, dua angka berbeda bisa tampil
  // bersamaan dan tidak ada yang tahu mana yang benar. fs-performa (layar penuh peta,
  // w-80) pakai `bodyCompact` — field yang SAMA dari `list` yang SAMA, cuma kemasannya
  // lebih ringkas supaya lebar panel tidak berubah.
  const bodyWide = controls + performanceGroupBoard(counts) +
    (list.length ? list.map(performanceRowWide).join('') : kosong);
  // Sejak 2026-09-14: jalur fs-* (layar penuh) TIDAK lagi menaruh `controls` di
  // #fs-performa — panel itu sekarang wadah gulir SENDIRI (lihat CSS
  // #fs-kiri-panel di index.html), dan ringkasan+sort-by harus tetap diam di
  // atas sementara cuma daftarnya yang bergulir. `controls` pindah ke
  // #fs-ringkas, digabung dengan summary (satu blok tetap, sama-sama shrink-0).
  const bodyCompact = list.length ? list.map(performanceRowCompact).join('') : kosong;
  const summary = scopeSummary(rows);
  // Sejak 2026-09-14 malam: mode BIASA (bukan layar penuh peta) dapat perlakuan
  // sama seperti fs-* di atas — ringkasan+sort-by+papan kelompok tetap diam
  // (#ringkas-jangkauan, shrink-0 lewat CSS di index.html), cuma baris pos
  // (rowsHtml, TANPA controls/groupBoard) yang masuk ke #panel-performa yang
  // bergulir sendiri. `bodyWide` (gabungan lengkap) dipertahankan apa adanya
  // untuk fp-performa/fp-ringkas ("Tampilan lebih besar", di luar cakupan).
  const rowsHtml = list.length ? list.map(performanceRowWide).join('') : kosong;

  $('panel-performa').innerHTML = rowsHtml;
  $('ringkas-jangkauan').innerHTML = summary + controls + performanceGroupBoard(counts);
  if ($('fs-performa')) $('fs-performa').innerHTML = bodyCompact;
  if ($('fs-ringkas')) $('fs-ringkas').innerHTML = summary + controls;
  if ($('fp-performa')) $('fp-performa').innerHTML = bodyWide;
  if ($('fp-ringkas')) $('fp-ringkas').innerHTML = summary;

  autoStartPerforma();
  if ($('fp-lingkup')) $('fp-lingkup').textContent = 'Dihitung terhadap ' + scopeLabel();
}

/* ==========================================================================
   TAMPILAN BESAR DAN GULIR OTOMATIS
   ========================================================================== */

export function openPerformaFull() {
  $('modal-performa').classList.remove('hidden');
  window.renderAll();
}

export function closePerformaFull() {
  $('modal-performa').classList.add('hidden');
  // Gulir otomatis ikut berhenti: kalau tidak, dia terus berjalan di panel yang
  // tertutup dan tombol Live-nya tetap menyala tanpa ada yang bergerak. Dihentikan
  // LANGSUNG (bukan lewat toggleLivePerforma) supaya livePerformaPaused tidak ikut
  // ke-set — panel normal yang kini terlihat harus tetap auto-mulai lagi lewat
  // autoStartPerforma(), bukan diam menunggu tombol Live diklik.
  stopLivePerforma();
}

/**
 * Wadah daftar yang sedang terlihat — tampilan besar menang kalau sedang terbuka,
 * baru layar penuh peta, baru panel biasa.
 *
 * Sebelum 2026-08-31 fungsi ini tidak pernah mengembalikan `fs-performa` sama sekali
 * — tombol Live di layar penuh peta menggulir `panel-performa` yang sudah tidak
 * terlihat (tertutup peta layar penuh, tinggi 0), bukan panel yang sungguh tampil.
 * Permintaan Pakbos eksplisit: "Tampilan live dashboard auto looping juga" di mode
 * layar penuh peta.
 */
function panelPerformaAktif() {
  const besar = $('modal-performa');
  if (besar && !besar.classList.contains('hidden')) return $('fp-performa');
  if (S.fullscreen) return $('fs-performa');
  return $('panel-performa');
}

/**
 * Gulir daftar performa sendiri, berulang.
 *
 * Untuk layar yang diproyeksikan waktu rapat: daftarnya jalan pelan sampai ujung, lalu
 * kembali ke atas. Sengaja per piksel dan bukan per baris — gerakan yang meloncat
 * antar baris membuat orang kehilangan tempat bacanya.
 *
 * Berhenti sendiri kalau daftarnya tidak lebih panjang dari wadahnya: menggulir
 * sesuatu yang sudah muat seluruhnya cuma membuat layar bergetar.
 */
function startLivePerforma() {
  S.livePerforma = setInterval(() => {
    const panel = panelPerformaAktif();
    if (!panel) return;
    const sisa = panel.scrollHeight - panel.clientHeight;
    if (sisa <= 4) return;
    panel.scrollTop = panel.scrollTop >= sisa - 1 ? 0 : panel.scrollTop + 1;
  }, 40);
  [$('btn-live-performa'), $('btn-live-performa-besar')].filter(Boolean).forEach((b) => {
    b.classList.add('live-nyala');
    b.querySelector('i').className = 'ph ph-pause';
  });
}

/** Dipanggil tiap renderPerformance() — aman dipanggil berkali-kali, dijaga oleh dua state. */
function autoStartPerforma() {
  if (S.livePerforma || S.livePerformaPaused) return;
  startLivePerforma();
}

/** Hentikan interval TANPA menandai livePerformaPaused — dipakai closePerformaFull(). */
function stopLivePerforma() {
  if (!S.livePerforma) return;
  clearInterval(S.livePerforma);
  S.livePerforma = null;
  [$('btn-live-performa'), $('btn-live-performa-besar')].filter(Boolean).forEach((b) => {
    b.classList.remove('live-nyala');
    b.querySelector('i').className = 'ph ph-play';
  });
}

/** Tombol Pause/Lanjut — dipencet manusia, jadi livePerformaPaused IKUT ditandai. */
export function toggleLivePerforma() {
  if (S.livePerforma) {
    stopLivePerforma();
    S.livePerformaPaused = true;
    return;
  }
  S.livePerformaPaused = false;
  startLivePerforma();
}

/* ==========================================================================
   ANALISIS PENJUALAN WILAYAH
   ==========================================================================
   Blok baru (permintaan Pakbos, putaran ketiga): satu baris per DESA — beda dari
   blok Performa Pos Dealer di atas yang satu baris per POS. Basis kontribusi &
   posisi relatif SENGAJA relatif terhadap `rows` apa adanya (contributionsByDistrict
   di sales-stats.js), BUKAN terhadap kotanya sendiri seperti districtStats() yang
   sudah ada di tables.js untuk panel kecamatan — dikonfirmasi user: karena `rows`
   di sini datang dari activeRows(), ini otomatis berarti "relatif terhadap
   dealer/pos yang difilter" tanpa percabangan khusus.

   Auto-loop SENDIRI (bukan tombol Live manual seperti Performa Pos) — tombolnya
   Pause, dan begitu isinya ada dia langsung bergulir tanpa diklik dulu.
   ========================================================================== */

/**
 * @return {{list: Array, breaks: number[]}} `breaks` diekspos (bukan cuma dipakai
 *   internal) supaya scopeSummary() (Bagian I) bisa mengklasifikasikan AVG kontribusi
 *   dengan breaks yang SAMA PERSIS dipakai tiap baris — kalau dihitung ulang
 *   terpisah, bisa menyimpang tipis dari sebaran yang sesungguhnya ditampilkan.
 */
function districtSalesRows(rows) {
  const byDistrict = {};
  rows.forEach((r) => { byDistrict[r.district] = (byDistrict[r.district] || 0) + r.units; });

  const kontribusi = contributionsByDistrict(rows);
  const breaks = percentileBreaks([...kontribusi.values()]);

  const list = Object.keys(byDistrict).map((code) => {
    const district = S.districtByCode[code] || {};
    const contribution = kontribusi.has(code) ? kontribusi.get(code) : null;
    return {
      code,
      name: district.name || code,
      cityName: district.cityName || '',
      units: byDistrict[code],
      contribution,
      posisi: contribution == null ? null : relativePosition(contribution, breaks),
    };
    // Terendah -> tertinggi, TETAP — permintaan eksplisit, tidak ada tombol balik
    // arah seperti blok Performa Pos (beda tujuan: ini untuk memantau berjalan,
    // bukan mencari yang paling bermasalah dulu).
  }).sort((a, b) => a.units - b.units);

  return { list, breaks };
}

export function renderRingStatistics() {
  const code = scopeValue('dealer');
  const active = code !== 'ALL';
  if ($('panel-ring-stats-group')) $('panel-ring-stats-group').classList.toggle('hidden', !active);
  const rows = active ? dealerWideRows(code) : [];
  const body = `<div class="font-bold text-sm mb-2">${esc(S.dealerNames[code] || '')}</div>` +
    '<p class="text-[10px] text-slate-400 mb-3">Seluruh penjualan dealer pada periode aktif; tidak dipersempit oleh ring atau kecamatan peta.</p>' +
    ringStatisticsHtml(rows, { dealer: code });
  ['panel-ring-stats', 'fs-ring-stats'].forEach((id) => {
    if ($(id)) $(id).innerHTML = active ? body : '';
  });
}

/**
 * Panel kiri layar penuh berisi statistik ring saat dealer/pos dipilih,
 * dan performa pos untuk lingkup yang lebih luas.
 */
export function syncFullscreenPanels() {
  const wilayah = scopeValue('dealer') !== 'ALL' || scopeValue('pos') !== 'ALL';
  if ($('fs-performa-grup')) $('fs-performa-grup').classList.toggle('hidden', wilayah);
  if ($('fs-ring-stats-group')) $('fs-ring-stats-group').classList.toggle('hidden', !wilayah);
}

/* ==========================================================================
   KARTU REKAP DEALER
   ==========================================================================
   Muncul waktu satu dealer atau satu pos dipilih. Ada karena panel performa
   mengurutkan SELURUH pos dari semua dealer — berguna untuk mencari yang paling
   bermasalah, tapi tidak menjawab "bagaimana dealer ini secara keseluruhan".
   ========================================================================== */

function activeDealerCode() {
  const outlet = scopeValue('pos');
  if (outlet !== 'ALL') return (S.outletByCode[outlet] || {}).dealerCode || null;
  const dealer = scopeValue('dealer');
  return dealer !== 'ALL' ? dealer : null;
}

/**
 * Sejak 2026-08-31: trio Total/Dalam jangkauan/Di luar (berbasis `splitByCoverage()`,
 * radius lama) diganti metrik kontribusi/posisi relatif plus pecahan jangkauan — lima
 * kategori (Ring 1–3, Others, Pelanggaran Wilayah) untuk scope dealer, atau Kec.
 * Tercover untuk scope pos, dan sejak 2026-10-11 kontribusi pos terhadap dealer-nya
 * (scope pos) serta kontribusi tiap pos (chip, scope dealer). Acuan Bisnis dihapus.
 */
export function dealerCardHtml(compact) {
  const code = activeDealerCode();
  if (!code) return '';

  // Seluruh pos milik dealer ini pada periode aktif — TIDAK ikut dipersempit filter pos.
  // Yang ditanyakan kartu ini memang rekap dealernya (AVG Kontribusi/Posisi Relatif tetap
  // level dealer walau lagi melihat satu pos tertentu — cuma pecahan di bawah yang beda).
  // Kota/Karesidenan tidak menyaring di sini (lihat dealerWideRows()).
  const rows = dealerWideRows(code);

  const name = S.dealerNames[code] || code;
  const color = dealerColor(S.registry, code);

  // Chip pos: jumlah unit + kontribusi terhadap dealer. Baris proxy tingkat dealer
  // (penjualan yang belum tercatat per pos) TIDAK ikut sebagai chip pos.
  const perOutlet = sumBy(rows, 'outlet');
  const share = posContributionInDealer(rows, isRealOutlet);
  const order = Object.keys(perOutlet).filter(isRealOutlet)
    .sort((a, b) => perOutlet[b] - perOutlet[a]);
  const chips = order.map((oc) =>
    `<span class="chip-pos" onclick="applyScope('pos','${esc(oc)}')">` +
    `<span class="w-2 h-2 rounded-full shrink-0" style="background:${esc(dealerColor(S.registry, (S.outletByCode[oc] || {}).dealerCode))}"></span>` +
    `${esc((S.outletByCode[oc] || {}).name || oc)}` +
    `<span class="n">${esc(formatNumber(perOutlet[oc]))}` +
    ` · ${esc((share.perOutlet.get(oc) || 0).toFixed(1))}%</span></span>`).join(' ');
  const dummyChips = [...dummyPosShares(share,
    (S.realOutlets || []).filter((o) => o.dealerCode === code).map((o) => o.code))]
    .map(([oc, d]) =>
      `<span class="chip-pos" title="Angka contoh (dummy): CDB belum memuat POS Code lengkap" ` +
      `onclick="applyScope('pos','${esc(oc)}')">` +
      `${esc((S.outletByCode[oc] || {}).name || oc)}` +
      `<span class="n">${esc(formatNumber(d.units))} · ${esc(d.pct.toFixed(1))}% (dummy)</span></span>`)
    .join(' ');
  const chipsHtml = (chips + ' ' + dummyChips).trim() ||
    '<span class="text-[11px] text-slate-400">Dealer ini belum punya pos.</span>';

  // Pos: nama pos yang sedang aktif kalau scope pos dipilih, jumlah pos di bawah
  // dealer ini kalau belum.
  const activePos = scopeValue('pos');
  const jumlahPos = ((S.dealerByCode[code] || {}).outletCount || 0);
  const posValue = activePos !== 'ALL'
    ? ((S.outletByCode[activePos] || {}).name || activePos)
    : formatNumber(jumlahPos) + ' pos';

  // AVG Kontribusi/Posisi Relatif: dua sel terakhir dealerScopeBaseCells, dihitung dari
  // `rows` (dealer-wide) yang sama seperti panel ringkasan lain.
  const [, , , kontribusi, posisiRelatif] = dealerScopeBaseCells(rows, code);

  // Cabang: pos aktif → kontribusi pos ke dealer + Kec. Tercover milik pos itu SENDIRI
  // (disaring ulang ke penjualan pos ini); kalau tidak ada pos aktif (scope dealer saja)
  // → lima kategori jangkauan dealer dari `rows` dealer-wide.
  let cabang;
  if (activePos !== 'ALL') {
    const posRows = rows.filter((r) => r.outlet === activePos);
    const split = groupSplit(posRows, S.posCoverage[activePos], KEC_TERCOVER_JENIS);
    cabang = [
      { label: 'Kontribusi ke Dealer', value: posShareText(activePos) },
      ...Array.from({ length: KEC_TERCOVER_JENIS }, (_, i) =>
        ({ label: `Kec. Tercover ${i + 1}`, value: split.percents[i].toFixed(1) + '%' })),
    ];
  } else {
    cabang = ringCells(dealerRingSplit(rows, S.dealerRings[code], dealerRegionInfo(code)));
  }

  const cells = [{ label: 'Pos', value: posValue }, kontribusi, posisiRelatif, ...cabang];
  // Kartu ringkas (#kelurahanDetailSummary di panel kiri; strip di bawah peta layar penuh
  // yang dulu juga memakainya dihapus 2026-12-20) — dua baris: Baris 1 = avatar + JUDUL (nama
  // pos kalau scope pos aktif, kalau tidak nama dealer) + subjudul nama dealer
  // induk (cuma muncul kalau judulnya nama pos — dealer scope saja tidak perlu
  // subjudul) + tombol Tutup (ikon X, pojok kanan). Baris 2 = grid stat, sel
  // "Pos" DIBUANG kalau sudah jadi judul baris 1 (supaya tidak diulang), TETAP
  // ADA kalau scope dealer saja. Chip daftar pos TETAP DIHILANGKAN dari versi
  // ini (ada di kartu penuh `#kartu-dealer`).
  //
  // Baris 2 sengaja CSS GRID auto-fit (bukan flex + overflow-x-auto seperti
  // sebelumnya): di strip layar penuh yang lebar, semua sel muat sebaris; di
  // panel kiri w-96 mode biasa yang sempit, sel yang tidak muat TURUN ke baris
  // berikutnya sendiri — tidak ada lagi yang perlu digulir horizontal di kedua
  // konteks, satu markup dipakai apa adanya untuk keduanya.
  if (compact) {
    const headerTitle = activePos !== 'ALL' ? posValue : name;
    const headerSubtitle = activePos !== 'ALL' ? name : '';
    const baris2 = activePos !== 'ALL' ? cells.slice(1) : cells;
    // Nilai "Belum tersedia" terlalu panjang untuk sel 56 px (tumpang tindih dengan sel
    // sebelahnya), jadi di kartu ringkas jadi tanda hubung; keterangannya ada di panel rincian.
    // Label panjang (mis. "Pelanggaran Wilayah") boleh melipat, tidak dipaksa satu baris.
    const statCell = (c) => `<div class="text-center px-1">` +
      `<div class="text-xs font-extrabold text-slate-800 mono leading-tight">${esc(c.value === 'Belum tersedia' ? '—' : c.value)}</div>` +
      `<div class="text-[8px] uppercase font-bold text-slate-400 tracking-wide leading-tight" style="word-break:break-word">${esc(c.label)}</div></div>`;
    return `<div class="flex flex-col justify-center gap-1 w-full min-w-0">` +
      `<div class="flex items-center gap-2">` +
      `<div class="w-7 h-7 text-xs rounded-lg flex items-center justify-center text-white font-extrabold shrink-0" ` +
      `style="background:${esc(color)}">${esc(headerTitle.slice(0, 1))}</div>` +
      `<div class="min-w-0 flex-1">` +
      `<div class="font-extrabold text-slate-800 truncate text-sm leading-tight">${esc(headerTitle)}</div>` +
      (headerSubtitle ? `<div class="text-[10px] text-slate-400 truncate leading-tight">${esc(headerSubtitle)}</div>` : '') +
      `</div>` +
      `<button onclick="closeDealerCard()" title="Tutup" class="shrink-0 w-6 h-6 flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"><i class="ph ph-x"></i></button>` +
      `</div>` +
      `<div class="grid gap-1" style="grid-template-columns:repeat(auto-fit,minmax(64px,1fr))">${baris2.map(statCell).join('')}</div>` +
      `</div>`;
  }

  const stats = summaryGridHtml(cells);
  return `<div>` +
    `<div class="flex items-center gap-4 justify-between"><div class="flex items-center gap-4 min-w-0">` +
    `<div class="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold shrink-0" ` +
    `style="background:${esc(color)}">${esc(name.slice(0, 1))}</div>` +
    `<div class="font-extrabold text-slate-800 truncate">${esc(name)}</div>` +
    `</div>` +
    `<div class="flex items-center gap-2 shrink-0">` +
    `<button onclick="openDealerDetail('${esc(code)}')" ` +
    `class="px-3 py-2 rounded-xl text-white text-xs font-bold hover:opacity-90 whitespace-nowrap btn-primary">` +
    `<i class="ph ph-list-magnifying-glass mr-1"></i>Rincian per kecamatan</button>` +
    `<button onclick="closeDealerCard()" class="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-500 hover:bg-slate-50">Tutup</button>` +
    `</div></div>` +
    `<div class="mt-3">${stats}</div>` +
    `<div class="flex flex-wrap gap-2 mt-4 pt-4 border-t border-slate-100">${chipsHtml}</div>` +
    `</div>`;
}

export function renderDealerCard() {
  const code = activeDealerCode();
  const card = $('kartu-dealer');
  const full = dealerCardHtml(false);

  card.classList.toggle('hidden', !full);
  if (full) {
    card.innerHTML = full;
    card.style.borderColor = dealerColor(S.registry, code);
  }
}

export function closeDealerCard() {
  // Kartu ini muncul kalau pos ATAU dealer aktif (activeDealerCode() di atas cek
  // dua-duanya) — menutupnya harus melepas dua-duanya, kalau tidak kartunya muncul
  // lagi begitu renderAll() berikutnya jalan.
  clearScope('pos');
  clearScope('dealer');
  window.renderAll();
}

/* ==========================================================================
   TREEMAP
   ========================================================================== */

export const MODES = {
  kota: { title: 'PERINGKAT KOTA' },
  dealer: { title: 'PERINGKAT DEALER' },
  pos: { title: 'PERINGKAT POS' },
};

/**
 * Unit per blok treemap. Mode 'pos' memakai posSalesTotals(): HANYA pos fisik, sisa
 * tingkat dealer dibagi dummy ke pos tanpa angka nyata. Sampai 2026-12-18 mode ini
 * menjumlah per `outlet` apa adanya, dan baris proxy tingkat dealer (namanya nama dealer)
 * membuat "Per Pos" berisi dealer.
 *
 * @return {Object<string, number>}  plus, untuk mode 'pos', properti tak-terhitung
 *   `_pos` = hasil posSalesTotals() (dummy dan sisa tak tertempatkan) untuk keterangan.
 */
export function totalsByMode(rows, mode) {
  if (mode === 'dealer') return sumBy(rows, 'dealer');
  if (mode === 'pos') {
    const posByDealer = new Map();
    (S.realOutlets || []).forEach((o) => {
      if (!posByDealer.has(o.dealerCode)) posByDealer.set(o.dealerCode, []);
      posByDealer.get(o.dealerCode).push(o.code);
    });
    const hasil = posSalesTotals(rows, posByDealer, isRealOutlet);
    const out = Object.fromEntries([...hasil.units].filter(([, u]) => u > 0));
    Object.defineProperty(out, '_pos', { value: hasil, enumerable: false });
    return out;
  }
  // Peringkat KOTA = kota ASAL DEALER (dealers.city_code), bukan kota pelanggan — sama
  // dengan arti filter Kota. Dengan begitu total satu blok persis sama dengan angka yang
  // muncul begitu blok itu diklik (filter Kota = seluruh penjualan dealer di kota itu).
  // Dealer tanpa kota tercatat dikumpulkan di NO_CITY dan tidak bisa diklik.
  const out = {};
  rows.forEach((r) => {
    const kota = dealerCityOf(r.dealer) || NO_CITY;
    out[kota] = (out[kota] || 0) + r.units;
  });
  return out;
}

/** Kunci blok treemap untuk dealer yang kotanya tidak tercatat. Bukan kode kota sungguhan. */
export const NO_CITY = '_NO_CITY';

export function entityName(mode, code) {
  if (mode === 'kota') return code === NO_CITY ? 'Dealer tanpa kota' : (S.cityNames[code] || code);
  if (mode === 'dealer') return S.dealerNames[code] || code;
  return (S.outletByCode[code] || {}).name || code;
}

export function entityColor(mode, code) {
  if (mode === 'dealer') return dealerColor(S.registry, code);
  if (mode === 'pos') return dealerColor(S.registry, (S.outletByCode[code] || {}).dealerCode);
  return '#64748b';
}

export function setTreemapView(mode) {
  S.treemapView = mode;
  ['kota', 'dealer', 'pos'].forEach((m) => {
    $('tm-' + m).className = 'px-3 py-1.5 rounded-lg ' +
      (m === mode ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500');
  });
  const rows = activeRows();
  renderTreemap(rows);
  renderPerformance(rows);
}

/**
 * Isi tooltip satu blok Sales Contribution: nama, unit, dan % kontribusi terhadap SELURUH
 * penjualan pada filter aktif (bukan terhadap 24 blok yang tampil). Pos juga menyebut
 * porsinya di dealer induknya, dan label dummy kalau angkanya contoh.
 */
export function treemapTooltipHtml(mode, code, totals, grandTotal, dealerTotals) {
  const units = totals[code] || 0;
  const persen = contributionPercent(units, grandTotal);
  const info = totals._pos;
  const dummy = mode === 'pos' && info && info.dummy.has(code);
  const outlet = mode === 'pos' ? S.outletByCode[code] || {} : null;
  const keDealer = outlet && dealerTotals ? contributionPercent(units, dealerTotals[outlet.dealerCode] || 0) : null;
  return '<div class="px-3 py-2 text-xs" style="max-width:280px">' +
    `<div class="font-extrabold text-slate-800 leading-snug">${esc(entityName(mode, code))}</div>` +
    (outlet ? `<div class="text-[11px] text-slate-500">${esc(S.dealerNames[outlet.dealerCode] || outlet.dealerName || '')}</div>` : '') +
    `<div class="mt-1.5 flex justify-between gap-4"><span class="text-slate-500">Total unit</span>` +
    `<b class="mono text-slate-900">${esc(formatNumber(units))}</b></div>` +
    `<div class="flex justify-between gap-4"><span class="text-slate-500">Kontribusi</span>` +
    `<b class="mono text-slate-900">${esc(formatPercent(persen))}</b></div>` +
    (keDealer != null ? `<div class="flex justify-between gap-4"><span class="text-slate-500">Porsi di dealernya</span>` +
      `<b class="mono text-slate-700">${esc(formatPercent(keDealer))}</b></div>` : '') +
    (dummy ? '<div class="mt-1 text-[10px] font-bold text-amber-600">Angka contoh (dummy): CDB belum memuat POS Code lengkap</div>' : '') +
    '</div>';
}

/** Opsi ApexCharts treemap — sama untuk versi kecil dan besar, cuma tinggi beda. */
function treemapOptions(mode, codes, totals, height, grandTotal, dealerTotals) {
  const dummy = mode === 'pos' && totals._pos ? totals._pos.dummy : new Set();
  return {
    chart: {
      type: 'treemap', height, toolbar: { show: false }, fontFamily: 'Manrope',
      events: {
        dataPointSelection: (event, ctx, cfg) => {
          const code = S.treemapCodes[cfg.dataPointIndex];
          if (code) selectEntity(mode, code);
        },
      },
    },
    // Pos dummy diberi tanda * di labelnya supaya terbedakan tanpa harus menyorotnya.
    series: [{ data: codes.map((code) => ({
      x: entityName(mode, code) + (dummy.has(code) ? ' *' : ''), y: totals[code],
    })) }],
    colors: codes.map((code) => entityColor(mode, code)),
    // enableShades dimatikan supaya ApexCharts tidak menggelapkan warnanya sendiri —
    // warna di treemap harus sama persis dengan di peta dan legenda.
    plotOptions: { treemap: { distributed: true, enableShades: false } },
    legend: { show: false },
    dataLabels: { style: { fontSize: '11px', fontWeight: 700 } },
    // Tooltip sendiri (revisi 2026-12-18): total unit + % kontribusi, bukan cuma unit.
    tooltip: {
      custom: ({ dataPointIndex }) => treemapTooltipHtml(mode, codes[dataPointIndex], totals,
        grandTotal, dealerTotals),
    },
  };
}

/**
 * Sejak 2026-09-14: "Proporsi Penjualan" tidak lagi kartu inline di halaman —
 * cuma popup (`#modal-treemap`), dipicu tombol di bilah filter. `#treemap-chart`
 * sekarang SATU-SATUNYA container (dulu ada versi "kecil" inline + "besar" di
 * modal, dua ApexCharts terpisah dari `codes`/`totals` yang sama) — digambar
 * HANYA waktu modalnya sungguh terbuka, sama seperti pola `panelPerformaAktif()`
 * dkk.: `renderTreemap()` dipanggil TANPA SYARAT dari `renderAll()` tiap render,
 * jadi kalau modalnya tertutup, keluar lebih awal daripada membuang waktu
 * menghitung ulang treemap yang tidak terlihat siapa pun.
 */
export function renderTreemap(rows) {
  const modal = $('modal-treemap');
  if (!modal || modal.classList.contains('hidden')) return;

  const mode = S.treemapView;
  const totals = totalsByMode(rows, mode);
  const codes = Object.keys(totals).sort((a, b) => totals[b] - totals[a]).slice(0, 24);
  S.treemapCodes = codes;
  // Penyebut kontribusi = seluruh penjualan filter aktif, termasuk yang tidak tampil sebagai
  // blok (di luar 24 teratas, atau belum tertempatkan ke pos).
  const grandTotal = rows.reduce((sum, r) => sum + r.units, 0);
  const dealerTotals = mode === 'pos' ? sumBy(rows, 'dealer') : null;

  if (S.treemapChart) S.treemapChart.destroy();
  S.treemapChart = new ApexCharts($('treemap-chart'),
    treemapOptions(mode, codes, totals, 420, grandTotal, dealerTotals));
  S.treemapChart.render();

  const catatan = $('treemap-catatan');
  if (catatan) catatan.innerHTML = treemapNoteHtml(mode, totals, grandTotal);
}

/**
 * Keterangan di bawah treemap. Per Pos menyebut apa yang TIDAK tampil sebagai blok dan
 * kenapa, plus arti tanda *. Angka yang hilang tanpa disebut membuat orang mengira
 * blok-blok yang tampil adalah seluruh penjualan.
 */
export function treemapNoteHtml(mode, totals, grandTotal) {
  const bagian = [];
  if (mode === 'pos' && totals._pos) {
    const { dummy, unassigned, dealersWithoutPos } = totals._pos;
    if (dummy.size) bagian.push('<b>*</b> = angka contoh (dummy): penjualan dealer yang belum tercatat per pos dibagi ke pos-posnya.');
    if (unassigned > 0) {
      bagian.push(`${esc(formatNumber(unassigned))} unit (${esc(formatPercent(contributionPercent(unassigned, grandTotal)))}) tidak tampil ` +
        (dealersWithoutPos.size ? `karena ${esc(formatNumber(dealersWithoutPos.size))} dealer belum punya pos fisik.` : 'karena belum tercatat ke pos mana pun.'));
    }
  }
  const tampil = Object.keys(totals).length;
  if (tampil > 24) bagian.push(`Menampilkan 24 dari ${esc(formatNumber(tampil))} blok terbesar.`);
  return bagian.map((t) => `<div>${t}</div>`).join('');
}

export function selectEntity(mode, code) {
  // Blok "Dealer tanpa kota" bukan kota sungguhan — memilihnya sebagai filter Kota
  // menghasilkan layar kosong tanpa penjelasan.
  if (mode === 'kota' && code === NO_CITY) return;
  applyScope(mode, code);
}

/* ==========================================================================
   POPUP TREEMAP
   ========================================================================== */

export function openTreemapFull() {
  $('modal-treemap').classList.remove('hidden');
  renderTreemap(activeRows());
}

export function closeTreemapFull() {
  $('modal-treemap').classList.add('hidden');
  if (S.treemapChart) { S.treemapChart.destroy(); S.treemapChart = null; }
}

