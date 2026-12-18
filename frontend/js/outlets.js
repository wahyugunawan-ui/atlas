/**
 * Titik dealer/pos di peta.
 *
 * Marker DOM, bukan lapisan circle: jumlahnya 78, dan tiap marker perlu ikon, hover,
 * dan klik. Untuk 78 elemen itu murah; untuk 18 ribu titik penjualan tidak, dan itu
 * sebabnya titik penjualan memakai lapisan circle di map.js.
 */
import { dealerColor } from './colors.js';
import { $, esc, formatNumber, setTooltipJenis, sumBy } from './dom.js';
import {
  activeRows, applyScope, clearScope, dealerRegionInfo, focusDealerSet, pageFilters, scopeValue,
  splitByCoverage,
} from './filters.js';
import { coverageSentence, districtRingLabels, ringCategoryLabel } from './sales-stats.js';
import { S } from './state.js';

/**
 * Titik pos.
 *
 * Waktu ada filter wilayah/dealer/pos, pos milik dealer LAIN tidak digambar sama sekali
 * (2026-10-11; sebelumnya hanya diabukan). Himpunan yang digambar = `focusDealerSet()`:
 * dealer terpilih, dealer pemilik pos terpilih, atau dealer terdaftar di Kec/Kota/Kares
 * terpilih. Akibatnya waktu satu pos dianalisis: pos itu, saudara-saudara sedealernya
 * (lebih kecil, kelas `sedang`), dan titik dealernya tetap tampil.
 */
export function drawMarkers() {
  S.markers.forEach((m) => m.remove());
  S.markers = [];

  const perOutlet = sumBy(activeRows(), 'outlet');
  const posFilter = scopeValue('pos');
  const focus = focusDealerSet();

  S.outlets.forEach((outlet) => {
    if (outlet.lat == null) return;
    if (focus && !focus.has(outlet.dealerCode)) return;      // tidak terkait filter: hilang
    const selected = posFilter === outlet.code;
    // Pos terpilih penuh, saudara sedealernya tetap berwarna tapi lebih kecil. Waktu
    // menekan satu pos, pos lain milik dealer yang sama tetap harus kelihatan.
    const medium = posFilter !== 'ALL' && !selected;

    const el = document.createElement('div');
    el.className = 'marker-outlet pos' + (medium ? ' sedang' : '') + (selected ? ' terpilih' : '');
    el.style.background = '#0b2f6b';
    el.innerHTML = '<i class="ph-fill ph-storefront"></i>';

    el.addEventListener('mouseenter', (e) =>
      showOutletTooltip(outlet, perOutlet[outlet.code] || 0, e));
    el.addEventListener('mousemove', moveTooltip);
    el.addEventListener('mouseleave', () => $('tooltip').classList.remove('show'));
    el.addEventListener('click', (e) => { e.stopPropagation(); selectOutlet(outlet.code); });

    S.markers.push(new maplibregl.Marker({ element: el })
      .setLngLat([outlet.lng, outlet.lat]).addTo(S.map));
  });
}

/**
 * Titik HQ dealer, terpisah dari titik pos sejak 2026-08-31 (permintaan Pakbos) —
 * lapisan sendiri, toggle "Titik Dealer" sendiri (lihat redrawMap() di map.js), dan
 * jadi jalan pintas ke Edit Ring dari peta (lihat startRingEdit() di rings.js: dealer
 * dengan satu pos langsung masuk mode edit, lebih dari satu pos tampilkan pemilih).
 *
 * `.dealer` di className memakai kelas ukuran yang SUDAH ADA di app.css
 * (marker-outlet.dealer, 30px) — dirancang lebih besar daripada `.pos` (22px) supaya
 * dua jenis titik tidak tertukar di peta yang sama.
 */
export function drawDealerMarkers() {
  S.dealerMarkers.forEach((m) => m.remove());
  S.dealerMarkers = [];

  const perDealer = sumBy(activeRows(), 'dealer');
  const focus = focusDealerSet();
  const dealerFilter = scopeValue('dealer');
  const posFilter = scopeValue('pos');
  const focusDealer = posFilter !== 'ALL'
    ? (S.outletByCode[posFilter] || {}).dealerCode : dealerFilter;

  S.dealers.forEach((dealer) => {
    if (dealer.lat == null) return;
    if (focus && !focus.has(dealer.code)) return;            // tidak terkait filter: hilang
    // "terpilih" hanya untuk SATU dealer yang dipilih langsung (atau pemilik pos terpilih);
    // dealer anggota kota/karesidenan terpilih tampil berwarna biasa.
    const selected = focusDealer !== 'ALL' && focusDealer === dealer.code;

    const el = document.createElement('div');
    el.className = 'marker-outlet dealer' + (selected ? ' terpilih' : '');
    el.style.background = '#0b2f6b';
    el.innerHTML = '<i class="ph-fill ph-buildings"></i>';

    el.addEventListener('mouseenter', (e) =>
      showDealerTooltip(dealer, perDealer[dealer.code] || 0, e));
    el.addEventListener('mousemove', moveTooltip);
    el.addEventListener('mouseleave', () => $('tooltip').classList.remove('show'));
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      applyScope('dealer', dealer.code); // panel kiri: lihat renderAll()
    });

    S.dealerMarkers.push(new maplibregl.Marker({ element: el })
      .setLngLat([dealer.lng, dealer.lat]).addTo(S.map));
  });
}

function showDealerTooltip(dealer, units, event) {
  const tip = $('tooltip');
  // Biru MUDA (kartu-marker), supaya tooltip ikon pos/dealer langsung beda dari tooltip
  // kecamatan yang biru tua. Warna teksnya dari CSS (.km-*), bukan kelas Tailwind terang.
  setTooltipJenis(tip, 'marker');
  tip.innerHTML =
    `<div class="km-judul">${esc(dealer.name)}</div>` +
    `<div class="km-sub text-[11px] mt-0.5">${esc(formatNumber(dealer.outletCount || 0))} pos</div>` +
    `<div class="km-sub text-[11px] mt-1.5">${esc(formatNumber(units))} penjualan pada filter ini</div>` +
    `<div class="km-info text-[10px] mt-1">klik untuk melihat seluruh pos dealer ini</div>`;
  tip.classList.add('show');
  moveTooltip(event);
}

function showOutletTooltip(outlet, units, event) {
  const tip = $('tooltip');
  setTooltipJenis(tip, 'marker');   // lihat showDealerTooltip()
  tip.innerHTML =
    `<div class="km-judul">${esc(outlet.name)}</div>` +
    `<div class="km-sub text-[11px] flex items-center gap-1.5 mt-0.5">` +
    `<span class="w-2 h-2 rounded-full inline-block" style="background:${esc(dealerColor(S.registry, outlet.dealerCode))}"></span>` +
    `${esc(outlet.dealerName)}</div>` +
    // Penjualan sekarang dicatat di tingkat DEALER (baris proxy), belum per pos. Baris
    // "0 penjualan" di sini terbaca seperti pos yang tidak laku, jadi hanya ditulis kalau
    // memang ada angkanya.
    (units > 0
      ? `<div class="km-sub text-[11px] mt-1.5">${esc(formatNumber(units))} penjualan pada filter ini</div>`
      : '') +
    `<div class="km-info text-[10px] mt-1">klik untuk melihat area layanannya</div>`;
  tip.classList.add('show');
  moveTooltip(event);
}

export function moveTooltip(event) {
  const tip = $('tooltip');
  tip.style.left = event.clientX + 'px';
  tip.style.top = event.clientY + 'px';
}

/**
 * Klik outlet = seperti klik kotak di treemap.
 *
 * Diminta di meeting 12 Agustus: heatmapnya dihitung ULANG hanya dari penjualan pos
 * itu, bukan sekadar menyorot di atas peta yang lama. Caranya dengan menyalakan filter
 * pos — dengan begitu KPI, peringkat, treemap, tabel, dan legenda ikut berpindah, dan
 * tidak ada satu pun angka di layar yang masih menghitung sesuatu yang lain.
 *
 * Sejak 2026-09-14: mode biasa (bukan layar penuh) langsung membuka panel rincian
 * per kelurahan juga — sama seperti klik marker dealer. Satu pos selalu milik SATU
 * dealer, dan tidak ada rincian-per-kelurahan versi pos tersendiri, jadi dipakai
 * openDealerDetail() milik dealer induknya (window.*, bukan import langsung — tables.js
 * sudah meng-import dari berkas ini, impor balik akan membuat lingkaran modul).
 */
export function selectOutlet(code) {
  applyScope('pos', code);
}

export function closeSelectionInfo() {
  clearScope('pos');
  window.renderAll();
}

/* ==========================================================================
   TOOLTIP KECAMATAN DI PETA
   ==========================================================================
   Satuannya KECAMATAN sejak 2026-10-10 (sebelumnya kelurahan, docs/DECISIONS.md).
   Sebaran per kecamatan dan kabupaten terbaca TANPA mengklik apa pun — arahkan kursor,
   angkanya muncul. Panel rincian tetap ada untuk menelusuri berurutan; ini untuk
   pertanyaan yang muncul sambil melihat peta: "yang gelap di sini berapa?".

   Mengikuti ruang lingkup yang sedang aktif. Kalau satu dealer sedang dipilih, yang
   ditampilkan penjualan DEALER ITU di kecamatan tersebut — bukan total semua dealer.
   Kalau tidak ada yang dipilih, ya totalnya. Angka di tooltip tidak boleh menghitung
   hal yang berbeda dari peta yang sedang diwarnai di bawahnya.
   ========================================================================== */

/**
 * Ringkasan satu kecamatan beserta kabupatennya, dari baris yang sedang aktif.
 *
 * Dihitung saat kursor lewat, bukan disiapkan di awal: yang dilihat orang cuma satu
 * per satu, jadi menyiapkan semuanya tiap perubahan filter hampir seluruhnya terbuang.
 */
export function districtTooltipData(districtCode) {
  const district = S.districtByCode[districtCode];
  if (!district) return null;

  const rows = activeRows();
  const diKecamatan = rows.filter((r) => r.district === districtCode);
  const kec = splitByCoverage(diKecamatan);

  // Ring dihitung untuk dealer yang sedang jadi fokus filter (satu dealer, atau dealer
  // terdaftar di Kares/Kota terpilih), atau SEMUA dealer bila tidak ada filter wilayah —
  // supaya kecamatan tanpa penjualan pun bisa menjawab "ini ring siapa".
  const fokus = focusDealerSet();
  const satuDealer = fokus && fokus.size === 1 ? [...fokus][0] : null;
  const kandidat = fokus ? [...fokus] : S.dealers.map((d) => d.code);
  const rings = districtRingLabels(districtCode, rows, kandidat,
    (code) => ({ ringMap: S.dealerRings[code], info: dealerRegionInfo(code) }));

  // Kabupaten (baris "Purbalingga 409 penjualan di 18 kecamatan") DIHAPUS 2026-12-18 atas
  // permintaan tim: tooltip ini menjawab soal SATU kecamatan.
  return {
    name: district.name,
    units: diKecamatan.reduce((sum, r) => sum + r.units, 0),
    inside: kec.inside,
    covered: kec.total,
    hasGeom: district.hasGeom !== false,
    rings,
    singleDealer: satuDealer,
  };
}

/** Berapa dealer yang ditulis namanya di tooltip sebelum sisanya diringkas "+N dealer lain". */
const TOOLTIP_RING_MAKS = 3;

/** Isi tooltip kecamatan terakhir; kursor yang bergerak di kecamatan yang sama tidak menghitung ulang. */
let tooltipCache = { key: null, html: '' };
/** Naik tiap renderAll() (data atau ring bisa berubah tanpa filternya berubah). */
let tooltipEpoch = 0;

/** Dipanggil renderAll(): isi tooltip yang tersimpan mungkin sudah basi. */
export function resetDistrictTooltipCache() {
  tooltipEpoch += 1;
}

/** Baris kategori ring di tooltip: "Ring 2 · NAMA DEALER · 30 unit". */
function ringLinesHtml(d) {
  if (d.singleDealer && !d.rings.length) {
    return `<div class="text-[11px] text-slate-300 mt-1">Di luar ring ` +
      `${esc(S.dealerNames[d.singleDealer] || d.singleDealer)}</div>`;
  }
  if (!d.rings.length) {
    return '<div class="text-[11px] text-slate-400 mt-1">Belum masuk ring dealer mana pun</div>';
  }
  const tampil = d.rings.slice(0, TOOLTIP_RING_MAKS);
  const sisa = d.rings.length - tampil.length;
  return tampil.map((r) =>
    '<div class="text-[11px] text-slate-200 mt-1 flex items-baseline gap-1.5">' +
    `<span class="shrink-0 px-1.5 rounded bg-white/15 font-bold text-white">${esc(ringCategoryLabel(r.category))}</span>` +
    `<span class="truncate min-w-0">${esc(S.dealerNames[r.code] || r.code)}</span>` +
    (r.units ? `<span class="shrink-0 mono text-slate-400">${esc(formatNumber(r.units))} unit</span>` : '') +
    '</div>').join('') +
    (sisa > 0 ? `<div class="text-[10px] text-slate-400 mt-0.5">+${esc(formatNumber(sisa))} dealer lain</div>` : '');
}

export function showDistrictTooltip(districtCode, event) {
  const tip = $('tooltip');
  // Kunci cache memuat semua yang mengubah isi: kecamatan, filter halaman, radius, dan
  // epoch yang dinaikkan renderAll() (data/ring baru tanpa filter berubah).
  const key = [districtCode, JSON.stringify(pageFilters()), S.radiusM, tooltipEpoch].join('|');
  if (tooltipCache.key !== key) {
    const d = districtTooltipData(districtCode);
    if (!d) { tip.classList.remove('show'); tooltipCache = { key: null, html: '' }; return; }
    const kalimat = coverageSentence(d.inside, d.covered, S.radiusM);
    tooltipCache = {
      key,
      html:
        `<div class="font-bold text-white">Kec. ${esc(d.name)}</div>` +
        `<div class="text-[11px] text-slate-200 mt-1"><b>${esc(formatNumber(d.units))}</b> unit terjual</div>` +
        '<div class="text-[10px] uppercase font-bold text-slate-400 mt-1.5 pt-1.5 border-t border-slate-600">Kategori ring</div>' +
        ringLinesHtml(d) +
        (kalimat ? `<div class="text-[11px] text-slate-300 mt-1.5 pt-1.5 border-t border-slate-600 leading-snug">${esc(kalimat)}</div>` : '') +
        // Kecamatan tanpa batas wilayah disebut apa adanya, bukan ditampilkan 0%. Nol yang
        // sebenarnya "belum bisa dihitung" adalah cara tercepat membuat orang salah simpul.
        (d.hasGeom ? '' :
          `<div class="text-[10px] text-amber-300 mt-1">Belum ada batas wilayah — ` +
          `jarak ke dealer/pos tidak bisa dihitung.</div>`),
    };
  }
  setTooltipJenis(tip, 'ringkasan');   // biru tua bawaan; lihat showDealerTooltip()
  tip.innerHTML = tooltipCache.html;
  tip.classList.add('show');
  moveTooltip(event);
}
