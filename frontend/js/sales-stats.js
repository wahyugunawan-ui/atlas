/**
 * Kontribusi penjualan kecamatan/pos terhadap basisnya, posisi relatif, dan acuan
 * bisnis.
 *
 * Satuan wilayahnya KECAMATAN sejak 2026-10-10 (docs/DECISIONS.md): tiap baris
 * penjualan membawa `district`, dan itu satu-satunya kunci wilayah yang dibaca di sini.
 * `village` di baris yang sama cuma untuk menyebar titik di peta — tidak pernah
 * dipakai menghitung.
 *
 * Murni: tidak menyentuh DOM, tidak membaca S langsung — pemanggilnya yang menyaring
 * baris penjualan lewat activeRows() dan mengoper districtByCode. Diuji oleh
 * test/sales-stats.test.js.
 *
 * Posisi relatif memakai ULANG percentileBreaks()/classOf() dari colors.js — mesin
 * yang sama yang sudah dipakai heatmap sejak awal, cuma inputnya beda tergantung
 * pemanggilnya: kontribusi % per kecamatan (relatif terhadap kotanya sendiri) untuk
 * panel kecamatan, atau kontribusi % per outlet (relatif terhadap TOTAL SELURUH pos
 * yang tampil) untuk blok Performa Pos Dealer — lihat bagian PERFORMA POS DEALER di
 * bawah.
 */
import { classOf } from './colors.js';

/** Label posisi relatif, indeks 0..4 sama dengan classOf(). Bahasa Indonesia (CLAUDE.md). */
export const POSISI_LABEL = ['Terbawah', 'Bawah', 'Tengah', 'Atas', 'Teratas'];

/**
 * Kelompokkan baris penjualan per kota, lalu per kecamatan di dalamnya.
 *
 * @param {Array<{district, units}>} rows       baris penjualan yang SUDAH difilter
 * @param {Object} districtByCode                kode -> {cityCode, ...}
 * @return {Map<string, {total: number, districts: Map<string, number>}>}
 */
export function groupByCity(rows, districtByCode) {
  const perCity = new Map();
  (rows || []).forEach((row) => {
    const district = districtByCode[row.district];
    if (!district) return;
    if (!perCity.has(district.cityCode)) {
      perCity.set(district.cityCode, { total: 0, districts: new Map() });
    }
    const kota = perCity.get(district.cityCode);
    kota.total += row.units;
    kota.districts.set(row.district, (kota.districts.get(row.district) || 0) + row.units);
  });
  return perCity;
}

/**
 * % unit kecamatan terhadap total kotanya. `null` kalau kotanya belum punya
 * penjualan sama sekali (dibagi nol) — dilaporkan sebagai "Data belum tersedia",
 * bukan dipaksa jadi 0 atau NaN.
 */
export function contributionPercent(units, cityTotal) {
  if (!cityTotal) return null;
  return (units / cityTotal) * 100;
}

/**
 * Kontribusi % tiap kecamatan yang muncul di `rows`, terhadap total KOTANYA SENDIRI.
 * Dipakai bersama: panel wilayah (Rank/City Average) DAN pewarnaan peta — satu
 * hitungan, dua pemakai, supaya angka di panel dan di peta tidak pernah menyimpang.
 *
 * @return {Map<string, number>} kode kecamatan -> kontribusi %. Kecamatan dari kota
 *   yang totalnya nol TIDAK ikut masuk (bukan NaN).
 */
export function contributionsForRows(rows, districtByCode) {
  const perCity = groupByCity(rows, districtByCode);
  const result = new Map();
  perCity.forEach((kota) => {
    kota.districts.forEach((units, districtCode) => {
      const pct = contributionPercent(units, kota.total);
      if (pct != null) result.set(districtCode, pct);
    });
  });
  return result;
}

/**
 * Unit MUTLAK per kecamatan dari baris yang sedang tampil.
 *
 * Pasangan contributionsForRows() di atas, dan dipakai waktu penyebut "% terhadap
 * kota" justru merusak artinya: saat filter DEALER aktif, satu dealer yang punya 1
 * unit di kota yang totalnya (bagi dealer itu) juga 1 unit menghasilkan kontribusi
 * 100% — jadi kelurahan dengan penjualan paling sedikit tampil paling gelap. Persis
 * yang dilaporkan tim 2026-09-20.
 *
 * Saat tidak ada filter dealer/pos, kontribusi % tetap yang dipakai: penyebutnya
 * berbeda antar kota, dan itu memang disengaja sejak 2026-08-30 supaya kelurahan
 * kecil yang dominan di kotanya sendiri tidak tenggelam di bawah kelurahan bervolume
 * besar dari kota lain.
 *
 * @return {Map<string, number>} kode kecamatan -> jumlah unit. Kecamatan yang tidak
 *   dikenal di districtByCode TIDAK ikut — sama seperti groupByCity().
 */
export function unitsForRows(rows, districtByCode) {
  const hasil = new Map();
  (rows || []).forEach((row) => {
    if (!districtByCode[row.district]) return;
    hasil.set(row.district, (hasil.get(row.district) || 0) + row.units);
  });
  return hasil;
}

/** Label posisi relatif untuk satu nilai, atau `null` kalau tidak ada penjualan. */
export function relativePosition(value, breaks) {
  const kelas = classOf(value, breaks);
  return kelas < 0 ? null : POSISI_LABEL[Math.min(kelas, POSISI_LABEL.length - 1)];
}

/* ==========================================================================
   PERFORMA POS DEALER — kontribusi dan posisi relatif PER POS
   ==========================================================================
   Sejak 2026-08-31 (permintaan Pakbos). Basisnya beda dari kecamatan: kontribusi
   kecamatan relatif terhadap KOTANYA SENDIRI (groupByCity), kontribusi pos relatif
   terhadap TOTAL SELURUH POS yang tampil di filter aktif — dikonfirmasi user waktu
   perencanaan. Posisi relatif TETAP memakai mesin yang sama (percentileBreaks/classOf
   lewat relativePosition()) — tidak ada mesin klasifikasi baru, cuma dipanggil dengan
   input per-outlet.

   Mode "Per Nilai Kontribusi" (interval tetap) dan Acuan Bisnis (selisih/rasio/kelompok
   terhadap acuan) DIHAPUS 2026-10-11 atas permintaan tim; lihat docs/DECISIONS.md.
   ========================================================================== */

/**
 * Kontribusi % tiap nilai `field` (mis. `outlet` atau `district`) yang muncul di
 * `rows`, terhadap total SELURUH `rows` itu — bukan per kota seperti kecamatan biasa
 * (groupByCity). Nilai dari total yang nol TIDAK ikut masuk.
 *
 * @param {Array<Object>} rows   baris penjualan yang SUDAH difilter
 * @param {string} field         nama field pengelompok, mis. 'outlet' atau 'district'
 * @return {Map<string, number>} nilai field -> kontribusi %
 */
function contributionsByField(rows, field) {
  const totals = {};
  let grand = 0;
  (rows || []).forEach((r) => {
    totals[r[field]] = (totals[r[field]] || 0) + r.units;
    grand += r.units;
  });
  const result = new Map();
  Object.keys(totals).forEach((code) => {
    const pct = contributionPercent(totals[code], grand);
    if (pct != null) result.set(code, pct);
  });
  return result;
}

/**
 * Kontribusi % tiap outlet yang muncul di `rows`, terhadap total SELURUH outlet itu.
 * @param {Array<{outlet, units}>} rows  baris penjualan yang SUDAH difilter
 * @return {Map<string, number>} kode outlet -> kontribusi %
 */
export function contributionsByOutlet(rows) { return contributionsByField(rows, 'outlet'); }

/**
 * Kontribusi % tiap kecamatan yang muncul di `rows`, terhadap total SELURUH `rows`
 * itu — dipakai blok "Analisis Penjualan Wilayah". Basisnya SENGAJA bukan kotanya
 * sendiri (beda dari contributionsForRows/districtStats untuk panel kecamatan):
 * `rows` di sini biasanya sudah dipersempit ke satu dealer/pos lewat activeRows(),
 * jadi "relatif terhadap dealer/pos yang difilter" otomatis terjadi tanpa
 * percabangan khusus — dikonfirmasi user waktu perencanaan.
 * @param {Array<{district, units}>} rows  baris penjualan yang SUDAH difilter
 * @return {Map<string, number>} kode kecamatan -> kontribusi %
 */
export function contributionsByDistrict(rows) { return contributionsByField(rows, 'district'); }

/**
 * Bagi penjualan satu pos ke Kec. Tercover 1..N (kecamatan), dari penetapan manual
 * (bukan radius) — lihat backend/server/schema.sql `pos_coverage_district`. Kecamatan
 * yang tidak masuk jenis manapun TIDAK dihitung ke kelompok manapun, tapi TETAP masuk
 * `total` — sisanya adalah "%di luar kec. tercover", dihitung pemanggilnya supaya
 * totalnya selalu genap 100% di layar.
 *
 * Generik untuk jumlah kelompok berapa pun (sejak 2026-10-11 hanya DUA jenis, dulu 8).
 *
 * @param {Array<{district, units}>} rows  baris SATU pos, sudah difilter
 * @param {Object} groupMap  S.posCoverage[outletCode] — {districtCode: 1..groupCount}
 * @param {number} groupCount  jumlah slot, 2 untuk kec. tercover
 * @return {{total: number, percents: number[]}}  percents[0] = kelompok 1, dst.
 */
export function groupSplit(rows, groupMap, groupCount) {
  const units = {};
  for (let i = 1; i <= groupCount; i++) units[i] = 0;
  let total = 0;
  (rows || []).forEach((row) => {
    total += row.units;
    const group = row.district && groupMap ? groupMap[row.district] : undefined;
    if (group >= 1 && group <= groupCount) units[group] += row.units;
  });
  const percents = [];
  for (let i = 1; i <= groupCount; i++) {
    percents.push(contributionPercent(units[i], total) || 0);
  }
  return { total, percents };
}

/**
 * Bulatkan daftar persentase ke `decimals` desimal TANPA merusak jumlahnya: hasilnya
 * selalu menjumlah persis seperti jumlah aslinya (100 kalau ada penjualan), bukan 99,9
 * atau 100,1 akibat pembulatan tiap angka sendiri-sendiri. Metode sisa terbesar: semua
 * angka dibulatkan ke bawah, sisanya dibagikan ke angka dengan pecahan terbesar.
 *
 * @param {number[]} values  persentase mentah (jumlahnya 100, atau 0 kalau tidak ada data)
 * @return {number[]} nilai terbulatkan, urutan sama
 */
export function balancedPercents(values, decimals = 1) {
  const scale = 10 ** decimals;
  const sum = values.reduce((a, b) => a + b, 0);
  const target = Math.round(sum * scale);
  const scaled = values.map((v) => v * scale);
  const floors = scaled.map(Math.floor);
  let sisa = target - floors.reduce((a, b) => a + b, 0);
  const urutan = scaled.map((v, i) => ({ i, frac: v - floors[i] })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < urutan.length && sisa > 0; k++, sisa--) floors[urutan[k].i] += 1;
  return floors.map((v) => v / scale);
}

/**
 * Bagi penjualan satu dealer ke LIMA kategori yang saling lepas (sejak 2026-10-11):
 *
 * 1. Ring 1, Ring 2, Ring 3 — kecamatan milik ring dealer itu. Definisi dan mekanisme
 *    TIDAK berubah, dan ring boleh mencakup kecamatan di kota lain. Ring MENANG atas
 *    semua kategori lain kalau satu kecamatan memenuhi lebih dari satu.
 * 2. Others — di luar Ring 1–3 tapi masih di kota TERDAFTAR dealer (dealers.city_code),
 *    ATAU kecamatan yang ditoleransi (kecamatan tempat dealer berada dan yang berbatasan
 *    langsung dengannya — pengecualian dealer di perbatasan kota).
 * 3. Pelanggaran Wilayah — di luar Ring 1–3, di luar kota dealer, dan bukan kecamatan
 *    yang ditoleransi.
 *
 * Tiap baris jatuh ke TEPAT satu kategori, jadi jumlahnya selalu 100% tanpa hitung
 * ganda. Kota dealer yang tidak tercatat: tidak ada dasar menyebut sesuatu "pelanggaran",
 * jadi sisa non-ring masuk Others dan `kotaTakDikenal` bernilai true supaya layar bisa
 * mengatakannya.
 *
 * @param {Array<{district, units}>} rows  baris SATU dealer, sudah difilter
 * @param {Object} ringMap  S.dealerRings[dealerCode] — {districtCode: 1|2|3}
 * @param {{cityCode: string|null, cityOfDistrict: function(string): (string|null),
 *   tolerated: Set<string>}} dealer  kota terdaftar dealer, pencari kota sebuah
 *   kecamatan, dan himpunan kecamatan yang ditoleransi
 * @return {{total, units: {1,2,3,others,violation}, percent1, percent2, percent3,
 *   percentOthers, percentViolation, kotaTakDikenal: boolean}}
 */
/**
 * Kategori satu kecamatan bagi satu dealer: 'lokasi' | 1 | 2 | 3 | 'others' | 'violation'. SATU-SATUNYA
 * tempat aturan kategori ditulis; dealerRingSplit() (persentase) dan
 * districtsInRingCategory() (sorotan peta) sama-sama memakainya, jadi angka di panel dan
 * kecamatan yang disorot tidak bisa berbeda.
 */
export function ringCategoryOf(district, ringMap, dealer) {
  const info = dealer || {};
  // Lokasi (2026-11-14): kecamatan tempat dealer berada MENANG atas ring. Data ring yang
  // juga mencantumkan kecamatan ini ("double data") tidak menghitungnya dua kali.
  if (district && info.homeDistrict && district === info.homeDistrict) return 'lokasi';
  const ring = district && ringMap ? ringMap[district] : undefined;
  if (ring === 1 || ring === 2 || ring === 3) return ring;
  const diKotaDealer = info.cityCode && info.cityOfDistrict
    && info.cityOfDistrict(district) === info.cityCode;
  const ditoleransi = Boolean(info.tolerated && info.tolerated.has(district));
  return (!info.cityCode || diKotaDealer || ditoleransi) ? 'others' : 'violation';
}

/** Kecamatan (dari `districts`) yang jatuh ke `category` bagi satu dealer. */
export function districtsInRingCategory(districts, category, ringMap, dealer) {
  return new Set([...districts].filter((code) => ringCategoryOf(code, ringMap, dealer) === category));
}

/**
 * Per kategori ring: dealer dan unitnya di kategori itu, urut tertinggi. Dealer tanpa unit
 * di suatu kategori tidak ikut daftarnya.
 * @param {Map<string, Array>} rowsByDealer  kode dealer -> baris dealer itu
 * @param {function(string): {ringMap, info}} dealerInfo
 * @return {{1: Array, 2: Array, 3: Array, others: Array, violation: Array}}
 */
export function dealersByRingCategory(rowsByDealer, dealerInfo) {
  const out = { lokasi: [], 1: [], 2: [], 3: [], others: [], violation: [] };
  rowsByDealer.forEach((rows, code) => {
    const { ringMap, info } = dealerInfo(code);
    const split = dealerRingSplit(rows, ringMap, info);
    Object.keys(out).forEach((key) => {
      if (split.units[key] > 0) out[key].push({ code, units: split.units[key] });
    });
  });
  Object.values(out).forEach((list) => list.sort((a, b) => b.units - a.units
    || String(a.code).localeCompare(String(b.code))));
  return out;
}

/** Tren kontribusi kecamatan terhadap kabupatennya, dengan pembagi tiap bulan. */
export function districtContributionTrend(rows, districtCode, districts) {
  const cityCode = (districts[districtCode] || {}).cityCode;
  if (!cityCode) return [];
  const periods = new Map();
  rows.forEach((row) => {
    if ((districts[row.district] || {}).cityCode !== cityCode) return;
    const item = periods.get(row.period) || { units: 0, total: 0 };
    item.total += row.units;
    if (row.district === districtCode) item.units += row.units;
    periods.set(row.period, item);
  });
  return [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([period, item]) => ({
    period, contribution: contributionPercent(item.units, item.total),
  }));
}

/**
 * Kontribusi satu kabupaten terhadap region-nya (karesidenan, 2026-11-04): penjualan dealer
 * yang terdaftar di kabupaten itu ÷ penjualan dealer yang terdaftar di salah satu kabupaten
 * region. null bila kabupaten bukan anggota region atau penyebutnya nol — bukan 0%.
 * @param {Array<{dealer, units}>} rows  baris pada periode aktif, TANPA saringan wilayah
 * @param {string} cityCode
 * @param {string[]|null} regionCities  kabupaten anggota region
 * @param {function(string): (string|null)} cityOfDealer
 */
export function cityContributionToRegion(rows, cityCode, regionCities, cityOfDealer) {
  if (!regionCities || !regionCities.includes(cityCode)) return null;
  let kota = 0;
  let region = 0;
  rows.forEach((row) => {
    const city = cityOfDealer(row.dealer);
    if (!city || !regionCities.includes(city)) return;
    region += row.units;
    if (city === cityCode) kota += row.units;
  });
  return contributionPercent(kota, region);
}

/** Daftar dealer dan bagiannya terhadap seluruh baris yang diberikan. */
export function dealerSalesBreakdown(rows) {
  const units = new Map();
  let total = 0;
  rows.forEach((row) => {
    units.set(row.dealer, (units.get(row.dealer) || 0) + row.units);
    total += row.units;
  });
  return [...units].map(([code, count]) => ({
    code, units: count, contribution: contributionPercent(count, total),
  })).sort((a, b) => b.units - a.units || String(a.code).localeCompare(String(b.code)));
}

export function dealerRingSplit(rows, ringMap, dealer) {
  const info = dealer || {};
  const units = { lokasi: 0, 1: 0, 2: 0, 3: 0, others: 0, violation: 0 };
  let total = 0;
  (rows || []).forEach((row) => {
    total += row.units;
    units[ringCategoryOf(row.district, ringMap, info)] += row.units;
  });
  const pct = (n) => contributionPercent(n, total) || 0;
  return {
    total,
    units,
    percentLokasi: pct(units.lokasi),
    percent1: pct(units[1]),
    percent2: pct(units[2]),
    percent3: pct(units[3]),
    percentOthers: pct(units.others),
    percentViolation: pct(units.violation),
    kotaTakDikenal: !info.cityCode,
  };
}

/**
 * Kontribusi tiap POS FISIK terhadap total DEALER-nya.
 *
 * Penyebutnya SELURUH penjualan dealer (termasuk yang dicatat di baris "proxy" tingkat
 * dealer), bukan hanya penjualan pos: jumlah semua pos + sisa yang belum terpetakan ke
 * pos = 100%. Sampai penjualan dicatat per pos, `attributed` bernilai 0 dan pemanggil
 * menampilkan "belum tersedia" — bukan angka karangan.
 *
 * @param {Array<{outlet, units}>} rows  baris dealer ini (seluruh pos + proxy)
 * @param {function(string): boolean} isRealOutlet  true untuk pos fisik
 * @return {{dealerTotal: number, attributed: number, unattributed: number,
 *   perOutlet: Map<string, number>}}  perOutlet: kode pos -> % terhadap total dealer
 */
export function posContributionInDealer(rows, isRealOutlet) {
  const perUnits = new Map();
  let dealerTotal = 0;
  (rows || []).forEach((row) => {
    dealerTotal += row.units;
    if (isRealOutlet(row.outlet)) perUnits.set(row.outlet, (perUnits.get(row.outlet) || 0) + row.units);
  });
  let attributed = 0;
  const perOutlet = new Map();
  perUnits.forEach((units, code) => {
    attributed += units;
    const pct = contributionPercent(units, dealerTotal);
    if (pct != null) perOutlet.set(code, pct);
  });
  return { dealerTotal, attributed, unattributed: dealerTotal - attributed, perOutlet };
}

/**
 * DUMMY (2026-11-14, permintaan user): sampai CDB lengkap, sebagian besar penjualan dealer
 * masih di baris proxy. Pos yang BELUM punya angka nyata dibagi sisanya (yang belum
 * terpetakan) dengan bobot semu yang tetap per kode pos — angka dummy selalu sama untuk
 * pos yang sama, dan jumlahnya tepat sisa, jadi total dealer tetap 100%. Pos yang sudah
 * punya angka nyata tidak pernah ditimpa. HANYA untuk tampilan, tidak pernah disimpan, dan
 * pemanggil WAJIB memberi label "dummy".
 *
 * @param {{dealerTotal, unattributed, perOutlet: Map}} share  hasil posContributionInDealer()
 * @param {string[]} posCodes  seluruh pos fisik dealer
 * @return {Map<string, {pct: number, units: number}>}  hanya pos tanpa angka nyata
 */
export function dummyPosShares(share, posCodes) {
  const out = new Map();
  const tanpaData = (posCodes || []).filter((c) => !share.perOutlet.has(c));
  if (!tanpaData.length || !(share.unattributed > 0) || !share.dealerTotal) return out;
  const bobot = (kode) => 1 + ([...String(kode)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 997, 7) % 9);
  const jumlah = tanpaData.reduce((a, c) => a + bobot(c), 0);
  tanpaData.forEach((c) => {
    const bagian = bobot(c) / jumlah;
    out.set(c, {
      pct: (share.unattributed / share.dealerTotal) * 100 * bagian,
      units: Math.round(share.unattributed * bagian),
    });
  });
  return out;
}

/**
 * Enam sel jangkauan dealer untuk layar: Lokasi, Ring 1, Ring 2, Ring 3, Others, Pelanggaran
 * Wilayah, dari hasil dealerRingSplit(). Nilainya dibulatkan lewat balancedPercents()
 * supaya jumlah yang TAMPIL tetap 100,0% (bukan 99,9 atau 100,1). Tanpa penjualan sama
 * sekali: "—", bukan enam nol.
 *
 * @return {Array<{label: string, value: string}>}
 */
export function ringCells(split) {
  const ada = split.total > 0;
  const nilai = ada ? balancedPercents([
    split.percentLokasi || 0, split.percent1, split.percent2, split.percent3,
    split.percentOthers, split.percentViolation,
  ]) : [];
  const teks = (i) => (ada ? nilai[i].toFixed(1) + '%' : '—');
  return [
    { label: 'Lokasi', value: teks(0) },
    { label: 'Ring 1', value: teks(1) },
    { label: 'Ring 2', value: teks(2) },
    { label: 'Ring 3', value: teks(3) },
    { label: 'Others', value: teks(4) },
    { label: 'Pelanggaran Wilayah', value: teks(5) },
  ];
}

/** Urutan kategori ring di seluruh layar: kolom tabel, baris komposisi, tooltip. */
export const RING_CATEGORIES = ['lokasi', 1, 2, 3, 'others', 'violation'];

/** Nama kategori ring untuk layar. Kunci tak dikenal dikembalikan apa adanya. */
export function ringCategoryLabel(category) {
  return {
    lokasi: 'Lokasi', 1: 'Ring 1', 2: 'Ring 2', 3: 'Ring 3',
    others: 'Others', violation: 'Pelanggaran Wilayah',
  }[category] || String(category);
}

/**
 * Nama kategori ring yang PENDEK, untuk tempat sempit: kepala kolom tabel dan label peta.
 * Hanya "Pelanggaran Wilayah" yang berbeda; "Pelwil" singkatan yang dipakai tim sendiri.
 */
export function ringCategoryShort(category) {
  return category === 'violation' ? 'Pelwil' : ringCategoryLabel(category);
}

/**
 * Tabel kontribusi + komposisi ring per dealer (revisi 2026-12-18, "Dealer dan Kontribusi"
 * jadi tabel): satu baris per dealer berisi total, kontribusi ke wilayah panel, unit per
 * kategori, dan persen per kategori terhadap total DEALER ITU; satu baris Grand Total.
 *
 * Aturan kategorinya dealerRingSplit() yang sama dengan panel dan sorotan peta, jadi angka
 * di tabel tidak bisa menyimpang dari keduanya. Persen dibulatkan balancedPercents() supaya
 * tiap baris yang TAMPIL berjumlah tepat 100,0%.
 *
 * @param {Array<{dealer, district, units}>} rows  baris wilayah panel (sudah disaring)
 * @param {function(string): {ringMap, info}} dealerInfo
 * @param {string[]} [includeCodes]  dealer terdaftar yang tetap ikut walau tanpa penjualan
 * @return {{lines: Array<{code, total, contribution, units, percent}>,
 *   grand: {total, contribution, units, percent}}}  percent null bila total 0
 */
export function dealerRingTable(rows, dealerInfo, includeCodes = []) {
  const grouped = new Map();
  (rows || []).forEach((row) => {
    if (!grouped.has(row.dealer)) grouped.set(row.dealer, []);
    grouped.get(row.dealer).push(row);
  });
  (includeCodes || []).forEach((code) => { if (!grouped.has(code)) grouped.set(code, []); });

  const persen = (units, total) => {
    if (!total) return null;
    const bulat = balancedPercents(RING_CATEGORIES.map((k) => (units[k] / total) * 100));
    return Object.fromEntries(RING_CATEGORIES.map((k, i) => [k, bulat[i]]));
  };

  const grandUnits = Object.fromEntries(RING_CATEGORIES.map((k) => [k, 0]));
  let grandTotal = 0;
  const lines = [...grouped].map(([code, dealerRows]) => {
    const { ringMap, info } = dealerInfo(code);
    const split = dealerRingSplit(dealerRows, ringMap, info);
    RING_CATEGORIES.forEach((k) => { grandUnits[k] += split.units[k]; });
    grandTotal += split.total;
    return { code, total: split.total, units: { ...split.units }, percent: persen(split.units, split.total) };
  });
  lines.forEach((line) => { line.contribution = contributionPercent(line.total, grandTotal); });
  lines.sort((a, b) => b.total - a.total || String(a.code).localeCompare(String(b.code)));

  return {
    lines,
    grand: {
      total: grandTotal,
      contribution: grandTotal ? 100 : null,
      units: grandUnits,
      percent: persen(grandUnits, grandTotal),
    },
  };
}

/**
 * Rincian kecamatan SATU baris dealer di dealerRingTable() (baris yang dibuka, 2026-12-20):
 * kecamatan mana saja yang membentuk angka Lokasi/Ring 1-3/Others/Pelwil dealer itu.
 *
 * Tiap kecamatan punya TEPAT satu kategori bagi dealer itu (ringCategoryOf(), aturan yang
 * sama dengan barisnya), jadi ia hanya mengisi satu kolom Unit dan satu kolom %.
 *
 * Jumlahnya harus cocok dengan baris dealer YANG TAMPIL, bukan hanya dengan angka mentahnya:
 * persen per kategori (1 desimal) dan Contr. (2 desimal) dibagi ke kecamatan dengan sisa
 * terbesar. Dibulatkan sendiri-sendiri, 80 kecamatan berisi satu unit berjumlah jauh dari
 * angka di baris dealernya, dan orang yang menjumlahkan ulang akan mengira datanya salah.
 *
 * Urut kategori (Lokasi, Ring 1-3, Others, Pelwil), lalu unit terbanyak, lalu kode.
 *
 * @param {{code, total, contribution, units, percent}} line  baris dealer dari dealerRingTable()
 * @param {Array<{dealer, district, units}>} rows  baris penjualan yang SAMA dengan tabelnya
 * @param {{ringMap, info}} dealerInfo  ring dan wilayah dealer itu
 * @return {Array<{district, category, units, percent, contribution}>}
 */
export function dealerDistrictLines(line, rows, { ringMap, info }) {
  const perDistrict = new Map();
  (rows || []).forEach((row) => {
    if (row.dealer === line.code) {
      perDistrict.set(row.district, (perDistrict.get(row.district) || 0) + row.units);
    }
  });
  const urutan = (k) => RING_CATEGORIES.indexOf(k);
  const list = [...perDistrict]
    .filter(([, units]) => units > 0)
    .map(([district, units]) => ({ district, units, category: ringCategoryOf(district, ringMap, info) }))
    .sort((a, b) => urutan(a.category) - urutan(b.category) || b.units - a.units
      || String(a.district).localeCompare(String(b.district)));

  // Bagi satu angka yang sudah dibulatkan (dalam satuan desimal terkecilnya) menurut unit.
  const bagi = (items, angka, desimal, field) => {
    const skala = 10 ** desimal;
    const target = Math.round(Number(Number(angka || 0).toFixed(desimal)) * skala);
    const jumlah = items.reduce((sum, item) => sum + item.units, 0);
    const hasil = apportion(items.map((item) => (jumlah ? (item.units / jumlah) * target : 0)), target);
    items.forEach((item, i) => { item[field] = hasil[i] / skala; });
  };
  RING_CATEGORIES.forEach((k) => {
    bagi(list.filter((item) => item.category === k), line.percent && line.percent[k], 1, 'percent');
  });
  bagi(list, line.contribution, 2, 'contribution');
  return list;
}

/**
 * Label status kecamatan di peta (tombol mata di sebelah Legenda, 2026-12-20): kategori ring
 * dan jumlah unitnya, ditulis di bawah nama kecamatan.
 *
 * Ring milik DEALER, jadi bentuknya dua:
 *   - satu dealer terpilih: satu kategori per kecamatan, "Ring 1 · 35 unit". Kecamatan yang
 *     masuk Lokasi/Ring 1-3 dealer itu tanpa penjualan tetap ditulis "0 unit": ring yang
 *     kosong justru yang dicari orang;
 *   - tanpa dealer terpilih: satu kecamatan bisa Ring 1 dealer A dan Ring 3 dealer B, jadi
 *     satu baris per kategori berisi jumlah unit semua dealer yang tampil di kategori itu.
 *
 * @param {Array<{dealer, district, units}>} rows  baris yang sedang tampil (activeRows())
 * @param {string|null} dealerCode  dealer terpilih, atau null
 * @param {function(string): {ringMap, info}} dealerInfo
 * @return {Map<string, Array<{category, units}>>}  kode kecamatan -> baris label, urut kategori
 */
export function districtStatusLines(rows, dealerCode, dealerInfo) {
  const cache = new Map();
  const kategori = (code, district) => {
    if (!cache.has(code)) cache.set(code, dealerInfo(code));
    const { ringMap, info } = cache.get(code);
    return ringCategoryOf(district, ringMap, info);
  };
  const perDistrict = new Map();
  const tambah = (district, category, units) => {
    if (!perDistrict.has(district)) perDistrict.set(district, new Map());
    const isi = perDistrict.get(district);
    isi.set(category, (isi.get(category) || 0) + units);
  };
  (rows || []).forEach((row) => {
    if (dealerCode && row.dealer !== dealerCode) return;
    if (row.district && row.units) tambah(row.district, kategori(row.dealer, row.district), row.units);
  });
  if (dealerCode) {
    const { ringMap, info } = dealerInfo(dealerCode);
    new Set([...Object.keys(ringMap || {}), (info || {}).homeDistrict].filter(Boolean)).forEach((district) => {
      if (!perDistrict.has(district)) tambah(district, kategori(dealerCode, district), 0);
    });
  }
  return new Map([...perDistrict].map(([district, isi]) => [district,
    RING_CATEGORIES.filter((k) => isi.has(k)).map((category) => ({ category, units: isi.get(category) }))]));
}

/**
 * Kategori ring SATU kecamatan bagi dealer-dealer yang relevan, untuk tooltip peta
 * (revisi 2026-12-18: "kecamatan ini masuk ring berapa?").
 *
 * Ring itu milik dealer, bukan milik kecamatan: satu kecamatan bisa Ring 1 dealer A dan
 * Ring 3 dealer B. Jadi jawabannya per dealer:
 *   - dealer yang BERJUALAN di kecamatan ini (dari `rows`, sudah tersaring filter aktif),
 *     dengan kategori apa pun — termasuk Others/Pelanggaran Wilayah;
 *   - dealer di `candidates` yang tidak berjualan di sini tapi kecamatan ini masuk
 *     Lokasi/Ring 1–3-nya. Tanpa penjualan, "Others" atau "Pelanggaran" bukan informasi.
 *
 * Urut unit terbanyak, lalu urutan kategori, lalu kode — hasilnya stabil.
 *
 * @param {string} districtCode
 * @param {Array<{dealer, district, units}>} rows
 * @param {Iterable<string>} candidates  dealer yang ikut dipertimbangkan walau tanpa penjualan
 * @param {function(string): {ringMap, info}} dealerInfo
 * @return {Array<{code, category, units}>}
 */
export function districtRingLabels(districtCode, rows, candidates, dealerInfo) {
  const units = new Map();
  (rows || []).forEach((row) => {
    if (row.district === districtCode) units.set(row.dealer, (units.get(row.dealer) || 0) + row.units);
  });
  const out = [];
  new Set([...units.keys(), ...(candidates || [])]).forEach((code) => {
    const { ringMap, info } = dealerInfo(code);
    const category = ringCategoryOf(districtCode, ringMap, info);
    const jumlah = units.get(code) || 0;
    if (!jumlah && !['lokasi', 1, 2, 3].includes(category)) return;
    out.push({ code, category, units: jumlah });
  });
  const urutan = (k) => RING_CATEGORIES.indexOf(k);
  return out.sort((a, b) => b.units - a.units || urutan(a.category) - urutan(b.category)
    || String(a.code).localeCompare(String(b.code)));
}

/**
 * Kalimat jangkauan untuk tooltip kecamatan. Menggantikan "6% dalam jangkauan" yang
 * tidak dimengerti tim (revisi 2026-12-18).
 *
 * `inside` adalah PERKIRAAN (luas kecamatan yang masuk lingkaran radius x unit, lihat
 * splitByCoverage), jadi kalimatnya menyebut "perkiraan" dan unitnya dibulatkan.
 *
 * @param {number} inside   unit perkiraan di dalam radius (boleh pecahan)
 * @param {number} total    unit yang bisa dihitung (kecamatan berpoligon)
 * @param {number} radiusM  radius jangkauan, meter
 * @return {string|null}    null bila tidak ada yang bisa dihitung
 */
export function coverageSentence(inside, total, radiusM) {
  if (!total) return null;
  const unit = Math.min(total, Math.round(inside));
  const persen = Math.round((inside / total) * 100);
  const km = Number((radiusM / 1000).toFixed(1));
  return `Perkiraan ${unit} dari ${total} unit (${persen}%) dibeli konsumen yang tinggal ` +
    `≤ ${km} km dari dealer/pos penjualnya.`;
}

/**
 * Bulatkan `values` ke bilangan bulat yang berjumlah tepat `target` (sisa terbesar).
 * Dipakai unit dummy per pos dan rincian kecamatan per dealer (dealerDistrictLines):
 * pembulatan sendiri-sendiri membuat jumlahnya meleset dari baris induknya, dan itu terlihat
 * di total.
 */
function apportion(values, target) {
  const floors = values.map(Math.floor);
  let sisa = target - floors.reduce((a, b) => a + b, 0);
  values.map((v, i) => ({ i, frac: v - floors[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i)
    .forEach(({ i }) => { if (sisa > 0) { floors[i] += 1; sisa -= 1; } });
  return floors;
}

/**
 * Unit per POS FISIK untuk tampilan "Per Pos" Sales Contribution (revisi 2026-12-18).
 *
 * Sebelumnya tampilan itu menjumlah per `outlet` apa adanya, dan karena sebagian besar
 * penjualan masih tercatat di baris proxy TINGKAT DEALER (outlets.is_dealer_proxy, yang
 * namanya nama dealer), bloknya berisi nama dealer — "Per Pos masih tampil dealer".
 *
 * Aturannya sama dengan Kontribusi per Pos di panel dealer: pos dengan angka nyata memakai
 * angkanya; sisa dealer yang belum terpetakan dibagi ke pos TANPA angka nyata lewat
 * dummyPosShares() (pemanggil WAJIB melabelinya dummy); dealer tanpa pos fisik sama sekali,
 * atau yang semua posnya sudah punya angka nyata, sisanya tidak punya pos untuk ditempati
 * dan dilaporkan di `unassigned`, bukan dibuang diam-diam.
 *
 * @param {Array<{dealer, outlet, units}>} rows
 * @param {Map<string, string[]>} posByDealer  dealer -> kode pos fisiknya
 * @param {function(string): boolean} isRealOutlet
 * @return {{units: Map<string, number>, dummy: Set<string>, unassigned: number,
 *   dealersWithoutPos: Set<string>}}
 */
export function posSalesTotals(rows, posByDealer, isRealOutlet) {
  const perDealer = new Map();
  (rows || []).forEach((row) => {
    if (!perDealer.has(row.dealer)) perDealer.set(row.dealer, []);
    perDealer.get(row.dealer).push(row);
  });
  const units = new Map();
  const dummy = new Set();
  const dealersWithoutPos = new Set();
  let unassigned = 0;
  perDealer.forEach((dealerRows, dealer) => {
    dealerRows.forEach((row) => {
      if (isRealOutlet(row.outlet)) units.set(row.outlet, (units.get(row.outlet) || 0) + row.units);
    });
    const share = posContributionInDealer(dealerRows, isRealOutlet);
    if (!(share.unattributed > 0)) return;
    const posList = posByDealer.get(dealer) || [];
    const bagian = dummyPosShares(share, posList);
    if (!bagian.size) {
      unassigned += share.unattributed;
      if (!posList.length) dealersWithoutPos.add(dealer);
      return;
    }
    const kode = [...bagian.keys()];
    const bulat = apportion(kode.map((c) => (bagian.get(c).pct / 100) * share.dealerTotal), share.unattributed);
    kode.forEach((c, i) => {
      units.set(c, (units.get(c) || 0) + bulat[i]);
      dummy.add(c);
    });
  });
  return { units, dummy, unassigned, dealersWithoutPos };
}

/* ==========================================================================
   TARGET PENJUALAN (2026-10-11)
   ==========================================================================
   Target disimpan per (bulan, dealer) dalam UNIT. Seksi "Persentase Keberhasilan Target
   Penjualan" membandingkan penjualan yang tampil dengan target dealer-dealer pada rentang
   periode yang sedang dipilih. Murni, diuji test/sales-stats.test.js.
   ========================================================================== */

/** Batas pengaman jumlah bulan yang dienumerasi (20 tahun) — rentang ngawur tidak membekukan halaman. */
const MAKS_BULAN = 240;

/**
 * Daftar bulan 'YYYY-MM' dari `from` sampai `to`, inklusif. Ujung 'ALL' memakai batas data
 * (`periods`, terurut): "sejak awal" = bulan pertama yang ada datanya, "sampai terbaru" =
 * bulan terakhir. Tanpa data dan tanpa batas yang jelas -> daftar kosong, bukan tebakan.
 * Bulan tanpa penjualan di tengah rentang TETAP ikut: targetnya sah walau belum ada
 * penjualan, dan persentasenya memang harus menanggungnya.
 *
 * @param {string} from  'YYYY-MM' atau 'ALL'
 * @param {string} to    'YYYY-MM' atau 'ALL'
 * @param {string[]} periods  bulan-bulan yang punya data, terurut naik
 */
export function monthsBetween(from, to, periods) {
  const ada = periods || [];
  const awal = from && from !== 'ALL' ? from : ada[0];
  const akhir = to && to !== 'ALL' ? to : ada[ada.length - 1];
  if (!awal || !akhir || awal > akhir) return [];

  const out = [];
  let [tahun, bulan] = awal.split('-').map(Number);
  while (out.length < MAKS_BULAN) {
    const kode = `${tahun}-${String(bulan).padStart(2, '0')}`;
    if (kode > akhir) break;
    out.push(kode);
    bulan += 1;
    if (bulan > 12) { bulan = 1; tahun += 1; }
  }
  return out;
}

/**
 * Persentase keberhasilan target per dealer dan total.
 *
 * - `realized` dealer = jumlah unit pada `rows` untuk bulan-bulan `months`.
 * - `target` dealer = jumlah target bulanannya pada `months`; null kalau tidak ada satu pun
 *   bulan yang punya target (BELUM PUNYA TARGET, beda dari target nol).
 * - `percent` = realized / target x 100; null kalau belum punya target atau targetnya nol
 *   (dibagi nol bukan "0%" dan bukan "tak terhingga"). Boleh melewati 100.
 * - TOTAL hanya menghitung dealer yang PUNYA target (dan targetnya > 0): menjumlahkan
 *   penjualan dealer tanpa target ke pembilang menggelembungkan persentasenya. Jumlah dealer
 *   yang dikecualikan dikembalikan supaya layar bisa mengatakannya.
 * - Urutan: persentase terendah dulu (yang tertinggal paling atas); yang belum punya target
 *   di bawah, urut penjualan terbesar.
 *
 * @param {{dealerCodes: string[], rows: Array<{dealer, period, units}>,
 *   targets: Object<string, Object<string, number>>, months: string[]}} masukan
 */
export function targetProgress({ dealerCodes, rows, targets, months }) {
  const bulan = new Set(months);
  const terjual = {};
  (rows || []).forEach((r) => {
    if (bulan.has(r.period)) terjual[r.dealer] = (terjual[r.dealer] || 0) + r.units;
  });

  const perDealer = (dealerCodes || []).map((code) => {
    let target = null;
    months.forEach((m) => {
      const t = targets && targets[m] ? targets[m][code] : undefined;
      if (t !== undefined && t !== null) target = (target || 0) + Number(t);
    });
    const realized = terjual[code] || 0;
    return {
      code,
      realized,
      target,
      percent: target ? (realized / target) * 100 : null,
    };
  });

  perDealer.sort((a, b) => {
    if (a.percent == null && b.percent == null) return b.realized - a.realized;
    if (a.percent == null) return 1;
    if (b.percent == null) return -1;
    return a.percent - b.percent;
  });

  const bertarget = perDealer.filter((d) => d.target);
  const targetTotal = bertarget.reduce((s, d) => s + d.target, 0);
  const realizedBertarget = bertarget.reduce((s, d) => s + d.realized, 0);
  return {
    perDealer,
    total: {
      realized: perDealer.reduce((s, d) => s + d.realized, 0),
      realizedBertarget,
      target: targetTotal,
      percent: targetTotal ? (realizedBertarget / targetTotal) * 100 : null,
      dealerTotal: perDealer.length,
      dealerBertarget: bertarget.length,
    },
  };
}

/**
 * Kecamatan yang TERKAIT dengan ruang lingkup yang sedang difilter — yang garis dan namanya
 * tetap digambar di peta; selebihnya disembunyikan (2026-10-11).
 *
 * Gabungan dari:
 * - `salesDistricts`: kecamatan yang berpenjualan pada filter itu (yang sedang diwarnai);
 * - tiap dealer di `dealerCodes`: kecamatan tempatnya terdaftar (`dealerHome`) dan seluruh
 *   kecamatan ring 1-3-nya (`dealerRings[dealer]` = {kecamatan: ring}) — walau belum ada
 *   penjualan di sana, itu wilayah layanan dealer;
 * - tiap pos di `outletCodes`: Kec. Tercovernya (`posCoverage[pos]` = {kecamatan: jenis});
 * - `extra`: kode tambahan, mis. kecamatan tempat titik dealer/pos sungguh berada. Nilai
 *   kosong (titik di luar semua poligon) dilewati.
 *
 * Murni dan tanpa filter: pemanggil yang memutuskan apakah ada filter sama sekali (tanpa
 * filter, semua kecamatan tampil dan fungsi ini tidak dipanggil).
 *
 * @returns {Set<string>}
 */
export function relatedDistricts({
  salesDistricts, dealerCodes, dealerHome, dealerRings, posCoverage, outletCodes, extra,
}) {
  const out = new Set();
  (salesDistricts || []).forEach((kode) => out.add(kode));
  (dealerCodes || []).forEach((dealer) => {
    const asal = dealerHome && dealerHome[dealer];
    if (asal) out.add(asal);
    Object.keys((dealerRings && dealerRings[dealer]) || {}).forEach((kode) => out.add(kode));
  });
  (outletCodes || []).forEach((pos) => {
    Object.keys((posCoverage && posCoverage[pos]) || {}).forEach((kode) => out.add(kode));
  });
  (extra || []).forEach((kode) => { if (kode) out.add(kode); });
  return out;
}
