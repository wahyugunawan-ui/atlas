/**
 * Query database. Satu-satunya tempat SQL ditulis.
 *
 * Bentuk keluarannya sengaja sudah persis seperti yang dipakai halaman, supaya frontend
 * tidak perlu merakit ulang apa pun. Nama field bahasa Inggris — sama dengan nama
 * kolom, jadi tidak ada penerjemahan di tengah yang bisa salah.
 *
 * Semuanya async sejak databasenya bukan lagi berkas lokal.
 */
const store = require('./db');
const coverage = require('./coverage-store');
const { config } = require('./config');
const { toDealerCode } = require('../core/grouping');
const { regionKey, normalizeName, toDottedCityCode } = require('../core/region');
const { suggestVillages } = require('../core/matching');
const { buildVillageIndex, resolveVillage } = require('../core/village-resolver');
// Jarak kelurahan KTP -> kelurahan servis. Modul murni yang sama dipakai mesin
// penggolongan, jadi angka di tabel Servis dan angka di Confidence Fusion lahir dari
// rumus yang sama persis — bukan dua perhitungan yang kebetulan mirip.
const { distanceMeters } = require('../core/geo');

/**
 * Seluruh isi dashboard dalam satu permintaan.
 *
 * Satu endpoint, bukan lima. Datanya saling bergantung — warna dealer dihitung dari
 * seluruh agregat, dan KPI harus konsisten dengan peta — jadi mengambilnya terpisah
 * membuka peluang halaman menampilkan potongan dari dua keadaan yang berbeda.
 */
async function summary() {
  const db = store.db();

  // hasGeom: wilayah yang ditambah manual belum punya batas wilayah, dan tanpa itu
  // dia tidak bisa punya rasio jangkauan sama sekali. Halaman WAJIB tahu bedanya
  // "0% terjangkau" dan "belum bisa dihitung" — kalau tidak, penjualannya diam-diam
  // masuk hitungan sebagai "di luar jangkauan" dan menurunkan persentase tanpa sebab
  // yang terlihat.
  // Yang dikirim ke halaman: wilayah yang punya penjualan, ATAU yang masuk radius
  // jangkauan sebuah pos. (Waktu satuannya kelurahan: 4.003 dari 8.999.)
  //
  // Penyaring ini bukan soal ukuran payload — itu cuma 1,6 MB dan halaman tetap siap
  // dalam 1,5 detik tanpanya. Alasannya ARTI ANGKANYA.
  //
  // Database sekarang memuat SELURUH Jateng + DIY supaya perluasan cakupan tidak butuh
  // setelan apa pun. Tapi tanpa penyaring, KPI "Kelurahan Kosong" berubah makna
  // diam-diam: dari "kelurahan di wilayah kita yang belum ada penjualan" (439) jadi
  // "kelurahan di seluruh Jawa Tengah yang tidak kita jual" (5.673). Angka kedua benar
  // secara hitungan dan tidak berguna secara bisnis — dan di layar terlihat seperti
  // kemunduran drastis.
  //
  // `geom_m IS NULL` ikut disertakan sebagai JARING PENGAMAN, bukan untuk satu fitur
  // tertentu. Sekarang tidak ada satu pun jalur yang membuat kelurahan tanpa poligon —
  // fitur "tambah kelurahan" sudah dibuang dan seluruh isi tabel datang dari berkas
  // sumber yang berpoligon — jadi syarat ini seharusnya tidak pernah cocok.
  //
  // Justru itu gunanya. Kalau suatu saat ada kelurahan tanpa geometri masuk dari jalur
  // mana pun, dia MUNCUL di layar dan ditandai `hasGeom: false`, bukan hilang diam-diam.
  // Kebenarannya tidak boleh bergantung pada fitur mana yang kebetulan sedang ada.
  //
  // SATUAN ANALISIS = KECAMATAN sejak 2026-10-10 (docs/DECISIONS.md). Penjualan tetap
  // tersimpan per kelurahan (impor mencocokkan sampai kelurahan), tapi yang menyeberang
  // ke halaman sudah dijumlahkan per kecamatan. Penyaring dan alasannya sama, tinggal
  // satuannya: "Kecamatan Kosong" harus berarti kecamatan di wilayah kita yang belum
  // ada penjualan, bukan kecamatan se-Jateng+DIY yang tidak kita jual.
  const districtsInScope = await store.all(db, `
    SELECT n.district_code AS code, n.district_name AS name,
           n.city_code AS "cityCode", n.city_name AS "cityName",
           d.lat, d.lng, (d.geom_m IS NOT NULL) AS "hasGeom"
    FROM (SELECT district_code, MIN(district_name) AS district_name,
                 MIN(city_code) AS city_code, MIN(city_name) AS city_name,
                 MIN(province_code) AS province_code
          FROM villages WHERE district_code IS NOT NULL GROUP BY district_code) n
    LEFT JOIN district_shapes d USING (district_code)
    WHERE n.district_code IN (SELECT v.district_code FROM sales s
                              JOIN villages v USING (village_code))
       OR n.district_code IN (SELECT DISTINCT district_code FROM coverage)
       OR d.geom_m IS NULL
    ORDER BY n.province_code, n.city_name, n.district_name`);

  // is_dealer_proxy dikirim (bukan disaring di sini) supaya S.outletByCode di
  // frontend tetap punya nama dealer yang benar untuk baris level-dealer lama
  // (lihat schema.sql komentar outlets.is_dealer_proxy) — yang disaring adalah
  // TAMPILAN katalog (S.realOutlets di app.js), bukan pencarian nama.
  const outlets = await store.all(db, `
    SELECT outlet_code AS code, outlet_name AS name,
           dealer_code AS "dealerCode", dealer_name AS "dealerName",
           address, lat, lng, is_dealer_proxy AS synthetic
    FROM outlets
    ORDER BY outlet_name`);

  // dealer_code diambil lewat JOIN, bukan disimpan di tabel sales. Memperbaiki satu
  // pengelompokan outlet langsung terlihat di seluruh dashboard tanpa impor ulang.
  //
  // `district` = kunci SEMUA analisis di halaman sejak 2026-10-10. `village` tetap
  // ikut HANYA untuk menyebar titik penjualan di desa asalnya (map.js
  // buildSalePoints) — sebarannya jadi aktual, tapi tidak satu angka pun dihitung
  // per desa. JOIN villages, bukan LEFT JOIN: tabel sales berkunci kode kelurahan
  // yang sudah dicocokkan (diukur 2026-10-10: 0 baris yatim).
  const sales = await store.all(db, `
    SELECT s.period, v.district_code AS district, s.village_code AS village,
           s.outlet_code AS outlet, o.dealer_code AS dealer, s.quantity AS units
    FROM sales s
    JOIN outlets o ON o.outlet_code = s.outlet_code
    JOIN villages v ON v.village_code = s.village_code`);

  const periodRows = await store.all(db,
    'SELECT DISTINCT period FROM sales ORDER BY period');

  const lastImport = await store.one(db, `
    SELECT period, finished_at AS "finishedAt", rows_read AS "rowsRead",
           rows_used AS "rowsUsed"
    FROM imports WHERE result = 'ok' ORDER BY id DESC LIMIT 1`);

  return {
    districts: districtsInScope,
    outlets,
    dealers: await listDealers(),
    sales,
    periods: periodRows.map((r) => r.period),
    lastImport,
    coverage: await coverage.all(),
    // Ring milik dealer, coverage milik pos — dua konsep terpisah sejak 2026-08-31
    // sore, lihat komentar di schema.sql dan docs/DECISIONS.md.
    dealerRings: await allDealerRings(),
    posCoverage: await allPosCoverage(),
    // SELURUH 654 kecamatan, supaya halaman bisa menyebut NAMANYA. Tidak bisa diambil
    // dari `districts` di atas: itu sudah disaring ke yang punya penjualan/jangkauan,
    // sementara ring/coverage justru sering menandai kecamatan yang belum ada
    // penjualannya sama sekali. ~40 KB.
    allDistricts: await districts(),
    radiiM: coverage.RADII_M,
    radiusM: coverage.DEFAULT_RADIUS_M,
    // Halaman perlu tahu bedanya "jangkauan 0%" dan "jangkauan belum pernah dihitung".
    // Tanpa ini, server yang baru dipasang akan menampilkan 0% di semua outlet dan
    // orang akan mengira itu temuan.
    coverageReady: !(await coverage.isEmpty()),
    // Berapa nama yang menunggu dicocokkan manusia, di periode terakhir yang diimpor.
    //
    // Ikut di sini supaya jumlahnya bisa tampil di tombol "Cocokkan Nama" tanpa
    // permintaan kedua, dan supaya ikut segar tiap kali halaman memuat ulang ringkasan.
    // Pekerjaan yang menunggu harus terlihat tanpa ada yang membuka modalnya dulu.
    pendingNames: (await store.one(db, `
      SELECT COUNT(*) AS n FROM unmatched
      WHERE period = (SELECT MAX(period) FROM unmatched)`)).n,
    // Kecamatan tempat tiap dealer berada + yang berbatasan langsung (dihitung dari poligon
    // kecamatan): bahan kategori Others vs Pelanggaran Wilayah di ringkasan jangkauan dealer.
    dealerBorder: await dealerBorderDistricts(),
    // Target penjualan per (bulan, dealer): seksi Persentase Keberhasilan Target.
    targets: await allTargets(),
  };
}

/** Nama kelurahan yang belum cocok, per periode. Untuk halaman impor. */
function unmatched(period) {
  return store.all(store.db(), `
    SELECT city_code AS "cityCode", district_name AS "districtName",
           village_name AS "villageName", row_count AS "rowCount"
    FROM unmatched WHERE period = ? ORDER BY row_count DESC`, [period]);
}

function imports(limit) {
  return store.all(store.db(), `
    SELECT id, started_at AS "startedAt", finished_at AS "finishedAt", file_name AS "fileName",
           period, rows_read AS "rowsRead", rows_used AS "rowsUsed",
           new_outlets AS "newOutlets", result, message
    FROM imports ORDER BY id DESC LIMIT ?`, [Number(limit) || 20]);
}

/** Ringkasan per periode, untuk daftar "Periode Tersimpan". */
function periodSummary() {
  return store.all(store.db(), `
    SELECT s.period,
           SUM(s.quantity) AS units,
           COUNT(DISTINCT v.district_code) AS districts,
           COUNT(DISTINCT s.outlet_code) AS outlets,
           (SELECT i.finished_at FROM imports i
             WHERE i.period = s.period AND i.result = 'ok'
             ORDER BY i.id DESC LIMIT 1) AS "importedAt"
    FROM sales s JOIN villages v ON v.village_code = s.village_code
    GROUP BY s.period ORDER BY s.period DESC`);
}

/**
 * Ringkasan per periode berikut JENIS DATA apa saja yang tersimpan untuk bulan itu.
 *
 * Diturunkan dari TABEL DATANYA, bukan dari log impor — dan bedanya nyata. Diukur
 * pada data yang ada: periode 2026-09 punya catatan impor penjualan ber-hasil "ok",
 * lalu catatan "hapus" beberapa hari kemudian. Membaca log akan menyatakan bulan itu
 * punya data penjualan, padahal tabel `sales` tidak punya satu baris pun untuknya.
 * Log bercerita apa yang pernah TERJADI; panel ini harus menjawab apa yang SEKARANG
 * tersimpan.
 *
 * Periodenya GABUNGAN dari tiga sumber, bukan cuma dari `sales`: satu bulan bisa
 * sudah punya Data KTP tapi belum punya penjualan, dan bulan seperti itu harus tetap
 * muncul di daftar.
 *
 * KTP dan Servis tinggal di database PII. Kalau database itu tidak ada, hitungannya
 * `null` — BUKAN nol. Nol berarti "diperiksa, memang kosong"; null berarti "tidak
 * bisa diperiksa". Menyamakan keduanya membuat layar berkata data tidak ada padahal
 * yang benar adalah kita tidak tahu. Mengikuti pola `if (!db) return null` yang sudah
 * dipakai customersInDistrict().
 *
 * Data Pengiriman BELUM ikut, dan alasannya sudah berubah. Dulu: `delivery_ping` tidak
 * punya kolom periode. Sejak 2026-09-17 kolomnya ada (periode pembelian), tapi belum
 * ada satu pun produsen ping — setiap bulan akan berisi 0 ping, dan ringkasChecklist()
 * akan menulis "3 dari 4 jenis data tersimpan" untuk SEMUA bulan, terbaca seperti data
 * yang hilang padahal memang belum pernah ada sumbernya. Ditambahkan begitu ping
 * pertama benar-benar masuk. Hapus per bulannya sudah bisa lewat API.
 */
async function periodDataSummary() {
  const penjualan = await periodSummary();

  const pii = store.customers();
  const hitungPii = async (tabel) => {
    if (!pii) return null;
    const baris = await store.all(pii,
      `SELECT period, COUNT(*) AS n FROM ${tabel} GROUP BY period`);
    const peta = {};
    baris.forEach((b) => { peta[b.period] = Number(b.n); });
    return peta;
  };

  const ktp = await hitungPii('customer_ktp');
  const servis = await hitungPii('service_visit');

  const semua = new Set(penjualan.map((p) => p.period));
  [ktp, servis].forEach((peta) => {
    if (peta) Object.keys(peta).forEach((p) => semua.add(p));
  });

  const perPeriode = {};
  penjualan.forEach((p) => { perPeriode[p.period] = p; });

  return [...semua].sort().reverse().map((period) => {
    const dasar = perPeriode[period] || {
      period, units: 0, districts: 0, outlets: 0, importedAt: null,
    };
    return {
      ...dasar,
      period,
      // null = database PII tidak ada, jadi tidak bisa diperiksa.
      ktpRows: ktp ? (ktp[period] || 0) : null,
      servisRows: servis ? (servis[period] || 0) : null,
    };
  });
}

/**
 * Kode kelurahan + namanya untuk satu kecamatan, dari database UTAMA.
 *
 * Data PII ada di database lain (astra_customers), jadi JOIN ke `villages` tidak
 * mungkin; kecamatan diterjemahkan jadi daftar kelurahan dulu, lalu dipakai sebagai
 * `village_code = ANY(?)` di sana. Nama kelurahan ikut dikembalikan supaya daftar
 * konsumen tetap menyebut desanya — ANALISIS berhenti di kecamatan, tapi keterangan
 * orangnya tidak dipotong.
 */
async function villagesOfDistrict(districtCode) {
  const rows = await store.all(store.db(),
    'SELECT village_code AS code, village_name AS name FROM villages WHERE district_code = ?',
    [districtCode]);
  return new Map(rows.map((r) => [r.code, r.name]));
}

/**
 * Konsumen di SATU kecamatan.
 *
 * Wajib pakai kode kecamatan — tidak ada jalan mengambil semuanya sekaligus. Ini
 * satu-satunya hal yang mencegah satu akun bersama menyedot seluruh basis data
 * konsumen dalam satu permintaan.
 *
 * Sampai 2026-10-10 satuannya kelurahan. Satu kecamatan rata-rata 10-15 kelurahan,
 * jadi batas baris lebih sering tersentuh — `total` ikut dikembalikan supaya layar
 * berkata "menampilkan N dari M", bukan memotong diam-diam.
 *
 * Periodenya berupa RENTANG, dan opsinya sengaja dioper sebagai objek — bukan
 * argumen berurutan. Dengan `(district, from, to)`, panggilan
 * `customersInDistrict(d, '2026-08')` tetap jalan dan diam-diam berarti "Agustus dan
 * seterusnya": hasilnya melebar tanpa error dan tanpa tes yang merah. Objek membuat
 * panggilan seperti itu gagal keras, dan itu memang yang diinginkan.
 *
 * @param {string} districtCode
 * @param {{from?: string, to?: string, limit?: number}} [opsi] batas periode 'YYYY-MM'
 * @return {{rows: Array, total: number}|null} null = database konsumen tidak ada.
 */
async function customersInDistrict(districtCode, opsi) {
  // Panggilan gaya lama gagal KERAS, bukan diam. Di rute yang mengeluarkan nama dan
  // alamat, pelebaran senyap tidak boleh mungkin.
  if (typeof opsi === 'string') {
    throw new TypeError('customersInDistrict(district, {from, to}): periode dioper sebagai ' +
      'objek, bukan argumen berurutan.');
  }
  const db = store.customers();
  if (!db) return null;

  const desa = await villagesOfDistrict(districtCode);
  if (!desa.size) return { rows: [], total: 0 };

  const o = opsi || {};
  const max = Number(o.limit) || 500;
  const where = ['village_code = ANY(?)'];
  const params = [[...desa.keys()]];
  // Periode dibandingkan sebagai TEKS, bukan tanggal. Kolomnya lebar-tetap 'YYYY-MM'
  // dengan bulan ber-nol depan, jadi urutan leksikografisnya identik dengan urutan
  // kronologis. Ini hanya benar selama nol depannya ada — dijaga regex PERIOD di
  // routes.js dan oleh importir, jadi nilai seperti '2026-9' tidak bisa masuk.
  if (o.from) { where.push('period >= ?'); params.push(o.from); }
  if (o.to) { where.push('period <= ?'); params.push(o.to); }

  // SUMBERNYA customer_ktp sejak 2026-09-19, sama seperti browseCustomers() di bawah.
  // Dua pintu ke "data konsumen" yang menunjuk dua tabel berbeda pernah membuat panel
  // di peta kosong untuk tiap bulan baru — tanpa satu pun galat.
  const rows = await store.all(db, `
    SELECT engine_no AS "engineNo", name, address, dealer_code AS outlet, period,
           village_code AS "villageCode", COUNT(*) OVER () AS total
    FROM customer_ktp WHERE ${where.join(' AND ')}
    ORDER BY period DESC, name, row_no LIMIT ?`, params.concat([max]));

  // Kode dealer diterjemahkan ke kosakata turunan nama, alasan dan caranya sama persis
  // dengan browseCustomers(): layar berkunci kode turunan nama, dan query kedua ke
  // database utama karena kedua tabel ada di database berbeda.
  const legacy = [...new Set(rows.map((r) => r.outlet).filter(Boolean))];
  if (legacy.length) {
    const peta = new Map((await store.all(store.db(),
      `SELECT legacy_code AS "legacyCode", dealer_code AS "dealerCode"
       FROM dealers WHERE legacy_code = ANY(?)`, [legacy]))
      .map((d) => [d.legacyCode, d.dealerCode]));
    rows.forEach((r) => { r.outlet = peta.get(r.outlet) || r.outlet; });
  }
  return withVillageNames(rows, desa);
}

/** Pindahkan `total` (COUNT(*) OVER ()) keluar dari baris, dan tempelkan nama desanya. */
function withVillageNames(rows, desa) {
  const total = rows.length ? Number(rows[0].total) : 0;
  rows.forEach((r) => {
    delete r.total;
    r.villageName = desa.get(r.villageCode) || '';
  });
  return { rows, total };
}

/**
 * Batas keras jumlah baris konsumen per permintaan.
 *
 * Bukan soal kecepatan. Halaman Data Konsumen memang untuk menelusuri data yang tim
 * unggah sendiri, tapi satu akun dipakai bersama — jadi tidak ada satu permintaan pun
 * yang mengembalikan seluruh tabel sekaligus. Yang ingin melihat semuanya masih punya
 * berkas Excel aslinya.
 */
const BROWSE_LIMIT = 500;

/** Escape `%` dan `_` supaya yang diketik dicari apa adanya, bukan jadi wildcard. */
function escapeLike(text) {
  return String(text).replace(/[\\%_]/g, (c) => '\\' + c);
}

/**
 * Telusuri konsumen dengan penyaring, untuk halaman "Data Konsumen · berdasarkan KTP".
 *
 * SUMBERNYA `customer_ktp`, BUKAN `customers`. Sampai 2026-09-18 fungsi ini membaca
 * `customers` — tabel PII turunan impor PENJUALAN — padahal halamannya bernama
 * "berdasarkan KTP" dan tim membacanya sebagai data KTP. Dua tabel itu memang mirip
 * isinya (19.051 vs 19.598 baris pada Agustus 2026) tapi bukan hal yang sama, dan
 * halaman yang menyebut satu sumber sambil menampilkan sumber lain adalah kesalahan
 * yang tidak mungkin dilihat siapa pun dari layar.
 *
 * Yang IKUT berubah karena pindah tabel, dan bukan kebetulan:
 *   - Nomor mesin jadi tersedia (`customers` tidak menyimpannya). Itu kunci ke
 *     Telusur Nomor Mesin, jadi barisnya sekarang bisa ditelusuri lebih lanjut.
 *   - Penyaring POS hilang, penyaring DEALER muncul. `customer_ktp` menyimpan
 *     `dealer_code` langsung; `customers` dulu cuma punya `outlet_code`, dan itulah
 *     sebabnya halaman lama harus menerjemahkan dealer jadi daftar pos.
 *   - Kota disaring lewat kolom `city_code` sendiri, bukan awalan kode kelurahan.
 *     Lebih tepat: baris yang alamatnya gagal dicocokkan (village_code NULL) tetap
 *     terhitung di kotanya, dan baris seperti itu justru yang paling perlu dilihat.
 *
 * Berbeda dari customersInDistrict() yang mewajibkan satu kecamatan: di sini
 * penyaringnya bebas, tapi hasilnya selalu dipotong BROWSE_LIMIT dan jumlah
 * sebenarnya dilaporkan terpisah supaya halaman bisa bilang "menampilkan 500 dari
 * 19.598" — bukan diam-diam memotong.
 *
 * @return {{rows: Array, total: number, limit: number}|null}
 *   null berarti database konsumen tidak ada — bukan error.
 */
async function browseCustomers(filters) {
  const db = store.customers();
  if (!db) return null;

  const f = filters || {};
  const where = [];
  const params = [];

  // Periode dibandingkan sebagai teks — alasannya sama persis dengan
  // customersInDistrict() di atas, dan sengaja tidak diulang panjang di sini.
  if (f.periodFrom) { where.push('period >= ?'); params.push(f.periodFrom); }
  if (f.periodTo) { where.push('period <= ?'); params.push(f.periodTo); }
  // Provinsi TIDAK ikut rebutan dengan kota dan kelurahan di bawah: dia penyaring
  // mandiri yang boleh dipakai bersama salah satunya. Kode kelurahan BPS memuat kode
  // provinsi di paling depan ('33' -> '33.74.01.1001'), jadi awalannya cukup. Titiknya
  // mutan EKUIVALEN persis seperti pada penyaring kota di bawah — kode provinsi selalu
  // dua digit, jadi '33%' tidak mungkin menarik provinsi lain. Tetap ditulis.
  // Provinsi lewat awalan `city_code` ('34' -> '34.04'), bukan awalan village_code:
  // village_code boleh NULL di customer_ktp (alamat yang gagal dicocokkan), dan baris
  // seperti itu tidak boleh hilang dari penyaring PROVINSI cuma karena kelurahannya
  // belum ketemu. Kode BPS lebar-tetap, jadi '34.%' tidak mungkin menarik provinsi lain.
  if (f.province) {
    where.push("city_code LIKE ? ESCAPE '\\'");
    params.push(escapeLike(f.province) + '.%');
  }
  if (f.village) { where.push('village_code = ?'); params.push(f.village); }
  else if (f.city) { where.push('city_code = ?'); params.push(f.city); }
  // Dealer langsung, bukan lagi daftar pos. Kodenya kosakata NUMERIK LAMA di tabel ini
  // (sama seperti customer_fusion) — penerjemahan dari kode turunan nama dilakukan
  // rutenya lewat legacyDealerCode(), bukan di sini.
  if (f.dealerCode) { where.push('dealer_code = ?'); params.push(f.dealerCode); }
  // Kumpulan dealer (filter Kota/Karesidenan). Kosong = tidak ada dealer terdaftar di
  // sana -> hasil kosong, BUKAN "tanpa saringan" yang menampilkan seluruh konsumen.
  if (Array.isArray(f.dealerCodes)) {
    if (f.dealerCodes.length) { where.push('dealer_code = ANY(?)'); params.push(f.dealerCodes); }
    else where.push('FALSE');
  }
  if (f.query) {
    where.push("(name ILIKE ? ESCAPE '\\' OR address ILIKE ? ESCAPE '\\')");
    const like = '%' + escapeLike(f.query) + '%';
    params.push(like, like);
  }

  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (await store.one(db,
    `SELECT COUNT(*) AS n FROM customer_ktp ${clause}`, params)).n;

  // Offset dijepit ke dalam jangkauan. Halaman bisa saja meminta offset yang sudah
  // lewat ujung — misalnya sesudah penyaring dipersempit — dan lebih baik menampilkan
  // halaman terakhir daripada tabel kosong yang tampak seperti "tidak ada data".
  //
  // Dijepit ke AWAL halaman terakhir, bukan ke baris terakhir. Kalau dijepit ke
  // total-1, melompat lewat ujung mendarat di satu baris sendirian — benar secara
  // angka, tapi terlihat seperti datanya habis.
  const lastPage = Math.max(0,
    Math.floor(Math.max(0, total - 1) / BROWSE_LIMIT) * BROWSE_LIMIT);
  const offset = Math.max(0, Math.min(
    Math.floor(Number(f.offset) || 0), lastPage));

  // `row_no` di ujung ORDER BY bukan hiasan. Tanpa pemecah seri, dua konsumen bernama
  // sama urutannya tidak dijamin, dan urutan yang berubah antar halaman membuat satu
  // baris muncul dua kali di halaman 2 sementara baris lain tidak pernah terlihat sama
  // sekali. (period, row_no) adalah PRIMARY KEY customer_ktp, jadi pasti unik —
  // pengganti `id` yang dipakai waktu fungsi ini masih membaca tabel `customers`.
  const rows = await store.all(db, `
    SELECT engine_no AS "engineNo", name, address,
           village_code AS "village", village_text AS "villageText",
           district_text AS "districtText", city_code AS "cityCode",
           dealer_code AS "dealer", resolve_status AS "resolveStatus", period
    FROM customer_ktp ${clause}
    ORDER BY period DESC, name, row_no
    LIMIT ? OFFSET ?`, params.concat([BROWSE_LIMIT, offset]));

  // Kode dealer diterjemahkan dari kosakata NUMERIK LAMA (yang tersimpan di
  // customer_ktp) ke kode TURUNAN NAMA yang dipakai seluruh layar — S.dealerNames dan
  // dealerColor() berkunci kode turunan nama, dan halaman tidak punya peta legacy sama
  // sekali. Tanpa terjemahan ini kolom Dealer menampilkan "7348" dan titiknya abu-abu.
  //
  // Query KEDUA ke database utama, BUKAN join: `dealers` ada di `astra` sedangkan
  // customer_ktp di `astra_customers`, dan aturan proyek memang memisahkan keduanya.
  // Sekali per halaman (maksimal BROWSE_LIMIT baris), bukan sekali per baris.
  const legacy = [...new Set(rows.map((r) => r.dealer).filter(Boolean))];
  if (legacy.length) {
    const peta = new Map((await store.all(store.db(),
      `SELECT legacy_code AS "legacyCode", dealer_code AS "dealerCode"
       FROM dealers WHERE legacy_code = ANY(?)`, [legacy]))
      .map((d) => [d.legacyCode, d.dealerCode]));
    // Dealer yang tidak ada di master dibiarkan memakai kodenya sendiri — sama seperti
    // COALESCE di fusionVillagePoints(). Mengosongkannya akan menyembunyikan barisnya.
    rows.forEach((r) => { r.dealer = peta.get(r.dealer) || r.dealer; });
  }

  return { rows, total, limit: BROWSE_LIMIT, offset };
}

/**
 * Tambah pos dealer baru.
 *
 * Biasanya outlet lahir dari impor bulanan. Ini untuk pos yang sudah buka tapi belum
 * muncul di Excel — tanpa ini, timnya harus menunggu satu bulan sebelum bisa
 * memetakannya.
 *
 * `outletCode` datang dari pengguna dan HARUS sama dengan kode di Excel nanti. Kalau
 * beda, impor berikutnya membuat outlet KEDUA untuk pos yang sama, dan penjualannya
 * terbelah dua tanpa gejala. Itu sebabnya kodenya wajib diisi tangan, bukan dibuatkan
 * server: cuma manusia yang tahu kode apa yang dipakai Astra.
 *
 * @return {{outlet: Object, coverageRebuilt: boolean}}
 */
async function createOutlet(data, config) {
  const db = store.db();
  const code = String(data.outletCode || '').trim();
  const name = String(data.outletName || '').trim();
  if (!code) throw new Error('Kode pos wajib diisi.');
  if (!name) throw new Error('Nama pos wajib diisi.');

  const ada = await store.one(db,
    'SELECT outlet_name FROM outlets WHERE outlet_code = ?', [code]);
  if (ada) {
    throw new Error(`Kode ${code} sudah dipakai oleh "${ada.outlet_name}".`);
  }

  const dealer = await resolveDealer(data.dealerName || name);
  if (!dealer) throw new Error('Nama dealer tidak bisa dipakai. Harus memuat huruf atau angka.');

  const lat = data.lat === undefined || data.lat === null ? null : data.lat;
  const lng = data.lng === undefined || data.lng === null ? null : data.lng;

  await store.run(db, `
    INSERT INTO outlets (outlet_code, outlet_name, dealer_code, dealer_name,
                         address, lat, lng, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  [code, name, dealer.code, dealer.name,
    data.address ? String(data.address).trim() : null, lat, lng,
    new Date().toISOString()]);

  // Pos yang langsung punya koordinat langsung punya jangkauan juga. Tanpa ini dia
  // tampil 0% sampai ada yang ingat menjalankan seed-coverage.
  let coverageRebuilt = false;
  if (lat != null && lng != null && config) {
    await coverage.rebuild(config, [code]);
    coverageRebuilt = true;
  }

  return {
    outlet: await store.one(db, `
      SELECT outlet_code AS code, outlet_name AS name, dealer_code AS "dealerCode",
             dealer_name AS "dealerName", address, lat, lng
      FROM outlets WHERE outlet_code = ?`, [code]),
    coverageRebuilt,
  };
}

/* ==========================================================================
   ALIAS NAMA KELURAHAN
   ==========================================================================
   Ejaan Excel yang sudah dikonfirmasi manusia menunjuk kelurahan mana. Menggantikan
   fitur "tambah kelurahan" yang dulu ada di sini: setelah seluruh Jateng + DIY masuk
   database berpoligon, membuat kelurahan BARU tanpa poligon hampir selalu jawaban yang
   salah — yang benar hampir selalu menunjuk kelurahan yang sudah ada beserta batasnya.
   ========================================================================== */

/** Semua alias yang tersimpan, lengkap dengan kelurahan yang ditunjuknya. */
function aliases() {
  return store.all(store.db(), `
    SELECT a.city_code AS "cityCode", a.district_name AS "districtName",
           a.village_name AS "villageName", a.village_code AS "villageCode",
           v.village_name AS "targetName", v.district_name AS "targetDistrict",
           (v.geom_m IS NOT NULL) AS "targetHasGeom"
    FROM village_aliases a
    JOIN villages v ON v.village_code = a.village_code
    ORDER BY a.city_code, a.district_name, a.village_name`);
}

/**
 * Simpan satu alias. Dipanggil HANYA dari klik konfirmasi, tidak pernah dari impor.
 *
 * Kelurahan tujuan diperiksa keberadaannya di sini walaupun foreign key sudah menjaga
 * hal yang sama: pesan "kode tidak ada" lebih berguna bagi orang yang sedang memilih
 * daripada pelanggaran constraint yang keluar sebagai teks Postgres.
 */
async function saveAlias(data) {
  const db = store.db();
  const cityCode = String(data.cityCode || '').trim();
  const districtName = String(data.districtName || '').trim();
  const villageName = String(data.villageName || '').trim();
  const villageCode = String(data.villageCode || '').trim();

  if (!cityCode || !districtName || !villageName) {
    throw new Error('Kota, kecamatan, dan nama dari Excel wajib ada.');
  }
  const target = await store.one(db, `
    SELECT village_code AS code, village_name AS name, district_name AS district,
           city_code AS "cityCode", (geom_m IS NOT NULL) AS "hasGeom"
    FROM villages WHERE village_code = ?`, [villageCode]);
  if (!target) throw new Error(`Kelurahan ${villageCode} tidak ada di tabel.`);

  // Alias lintas kabupaten DITOLAK. Kunci pencocokannya memuat kode kota, jadi alias
  // seperti itu tidak akan pernah terpakai — dan diam-diam tidak terpakai jauh lebih
  // buruk daripada ditolak, karena orang yang menyimpannya mengira sudah beres.
  if (target.cityCode !== cityCode) {
    throw new Error(
      `${target.name} ada di kabupaten ${target.cityCode}, bukan ${cityCode}.`);
  }

  await store.run(db, `
    INSERT INTO village_aliases (city_code, district_name, village_name,
                                 village_code, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (city_code, district_name, village_name) DO UPDATE SET
      village_code = EXCLUDED.village_code,
      created_at = EXCLUDED.created_at`,
  [cityCode, districtName, villageName, villageCode, new Date().toISOString()]);

  return target;
}

function deleteAlias(cityCode, districtName, villageName) {
  return store.run(store.db(), `
    DELETE FROM village_aliases
    WHERE city_code = ? AND district_name = ? AND village_name = ?`,
  [String(cityCode || ''), String(districtName || ''), String(villageName || '')]);
}

/** Periode terakhir yang punya nama belum cocok. NULL kalau semuanya sudah cocok. */
async function latestUnmatchedPeriod() {
  const row = await store.one(store.db(),
    'SELECT MAX(period) AS period FROM unmatched');
  return row ? row.period : null;
}

/**
 * Nama yang belum cocok, masing-masing beserta saran kelurahan yang mungkin dimaksud.
 *
 * Kandidatnya diambil sekota, bukan sekecamatan. Nama kecamatan di Excel sendiri
 * kadang salah eja — itu justru salah satu sebab barisnya tidak cocok — jadi menyaring
 * kandidat ke kecamatan yang tertulis akan membuang jawaban yang benar. Kecamatan tetap
 * dipakai untuk MENGURUTKAN, di backend/core/matching.js, bukan untuk menyaring.
 *
 * Kolom `alias` diisi kalau namanya sudah pernah dicocokkan tapi barisnya masih tercatat
 * belum cocok — itu keadaan wajar: alias baru berlaku pada impor berikutnya.
 */
async function unmatchedWithSuggestions(period) {
  const rows = await unmatched(period);
  if (!rows.length) return [];

  const cities = [...new Set(rows.map((r) => r.cityCode))];
  const candidates = await store.all(store.db(), `
    SELECT village_code AS code, village_name AS name, district_name AS district,
           city_code AS "cityCode", (geom_m IS NOT NULL) AS "hasGeom"
    FROM villages
    WHERE city_code IN (${cities.map(() => '?').join(',')})`, cities);

  const perCity = {};
  candidates.forEach((c) => {
    (perCity[c.cityCode] = perCity[c.cityCode] || []).push(c);
  });

  const tersimpan = {};
  (await aliases()).forEach((a) => {
    tersimpan[regionKey(a.cityCode, a.districtName, a.villageName)] = a;
  });

  return rows.map((r) => ({
    ...r,
    alias: tersimpan[regionKey(r.cityCode, r.districtName, r.villageName)] || null,
    suggestions: suggestVillages(
      r.villageName, r.districtName, perCity[r.cityCode] || [], 5),
  }));
}

/**
 * Hapus seluruh data satu periode.
 *
 * Untuk bulan yang salah diimpor: berkas Excel keliru, periode salah pilih, atau data
 * uji yang ikut masuk. Impor ulang sudah menimpa periode yang sama, jadi ini BUKAN
 * untuk memperbaiki isi — ini untuk membuang bulan yang memang tidak seharusnya ada.
 *
 * BERKAS EXCEL DI ARSIP SENGAJA TIDAK IKUT DIHAPUS. Dia satu-satunya jalan pulih kalau
 * salah hapus: impor ulang berkas yang sama mengembalikan keadaan persis seperti semula,
 * karena impornya idempoten. Arsipnya tetap terbuang sendiri setelah 90 hari lewat
 * pruneUploads(), jadi PII di dalamnya tidak menetap selamanya.
 *
 * URUTANNYA PII DULU, dan itu bukan kebetulan. Dua database berbeda, jadi tidak mungkin
 * satu transaksi. Kalau penjualan dihapus lebih dulu lalu langkah kedua gagal, yang
 * tersisa adalah nama dan alamat untuk bulan yang sudah hilang dari layar — PII yang
 * tidak terlihat siapa pun dan tidak ada yang tahu masih ada. Kebalikannya jauh lebih
 * ringan: penjualan tanpa PII, dan itu keadaan normal untuk impor tanpa `--konsumen`.
 */
/**
 * Kosongkan seluruh master pos dan dealer, dan semua yang menggantung padanya.
 *
 * Penjualan IKUT TERHAPUS, dan itu bukan pilihan: `sales.outlet_code` menunjuk
 * `outlets` lewat foreign key, jadi pos tidak bisa hilang sementara penjualannya
 * tinggal. Menyisakan salah satunya bukan "reset yang lebih aman" — itu database yang
 * menolak, atau baris yatim yang tidak muncul di mana pun.
 *
 * Data konsumen ikut dikosongkan. Membiarkannya berarti nama dan alamat tertinggal
 * untuk penjualan yang sudah tidak ada di layar mana pun — PII yang tidak terlihat
 * siapa pun dan tidak ada yang tahu masih ada. Aturan yang sama sudah berlaku di
 * deletePeriod().
 *
 * Jalan pulihnya: impor ulang berkas Excel dari arsip. Arsipnya sengaja tidak ikut
 * dihapus, sama seperti pada penghapusan periode.
 */
/**
 * Seluruh ring dealer, dibentuk dealerRings[dealerCode][districtCode] = 1|2|3.
 *
 * Sejak 2026-08-31 sore, ring pindah dari pos+kelurahan ke DEALER+KECAMATAN — lihat
 * docs/DECISIONS.md. Dikirim sekaligus di /api/summary, sama seperti jangkauan:
 * halaman butuh semuanya untuk menghitung %ring tiap baris penjualan tanpa
 * bolak-balik ke server.
 */
async function allDealerRings() {
  const rows = await store.all(store.db(), `
    SELECT dealer_code AS "dealerCode", district_code AS "districtCode", ring
    FROM dealer_rings`);
  const out = {};
  rows.forEach((r) => {
    (out[r.dealerCode] || (out[r.dealerCode] = {}))[r.districtCode] = Number(r.ring);
  });
  return out;
}

/**
 * Seluruh Kec. Tercover pos, dibentuk posCoverage[outletCode][districtCode] = 1..2.
 *
 * Konsep baru sejak 2026-08-31 sore, bukan penggantian nama dari `coverage` (rasio
 * radius PostGIS lama, lihat backend/server/coverage-store.js) — lihat docs/DECISIONS.md.
 */
async function allPosCoverage() {
  const rows = await store.all(store.db(), `
    SELECT outlet_code AS "outletCode", district_code AS "districtCode", coverage_num
    FROM pos_coverage_district`);
  const out = {};
  rows.forEach((r) => {
    (out[r.outletCode] || (out[r.outletCode] = {}))[r.districtCode] = Number(r.coverage_num);
  });
  return out;
}

/** Daftar kecamatan untuk pemilih ring/coverage: kode, nama, dan kabupatennya. */
async function districts() {
  return store.all(store.db(), `
    SELECT district_code AS code, MIN(district_name) AS name,
           city_code AS "cityCode", MIN(city_name) AS "cityName"
    FROM villages
    GROUP BY district_code, city_code
    ORDER BY MIN(city_name), MIN(district_name)`);
}

/** Kode kecamatan yang benar-benar dikenal, dari daftar kandidat. Dipakai kedua fungsi save di bawah. */
async function knownDistricts(db, codes) {
  return new Set((await store.all(db, `
    SELECT DISTINCT district_code AS code FROM villages
    WHERE district_code = ANY(?)`, [codes])).map((r) => r.code));
}

/**
 * Ganti seluruh ring satu dealer sekaligus.
 *
 * Hapus lalu tulis ulang di dalam satu transaksi — pola yang sama dengan impor, dan
 * alasannya sama: menambal sebagian membuat sisa dari susunan lama tertinggal tanpa
 * ada yang tahu. Yang dikirim halaman adalah gambaran LENGKAP ring dealer itu.
 *
 * Kode kecamatan yang tidak dikenal DITOLAK, bukan dilewati diam-diam.
 *
 * @param {string} dealerCode
 * @param {Object} assignments  {districtCode: 1|2|3}
 */
async function saveDealerRings(dealerCode, assignments) {
  const db = store.db();
  const dealer = await store.one(db,
    'SELECT dealer_code FROM dealers WHERE dealer_code = ?', [dealerCode]);
  if (!dealer) throw new Error(`Dealer ${dealerCode} tidak ada.`);

  const entries = Object.entries(assignments || {});
  for (const [, ring] of entries) {
    if (![1, 2, 3].includes(Number(ring))) {
      throw new Error('Ring harus 1, 2, atau 3.');
    }
  }

  if (entries.length) {
    const codes = entries.map(([code]) => code);
    const dikenal = await knownDistricts(db, codes);
    const asing = codes.filter((c) => !dikenal.has(c));
    if (asing.length) {
      throw new Error(`Kecamatan tidak dikenal: ${asing.slice(0, 5).join(', ')}` +
        (asing.length > 5 ? ` dan ${asing.length - 5} lagi.` : '.'));
    }
  }

  await store.transaction(db, async (conn) => {
    await conn.query('DELETE FROM dealer_rings WHERE dealer_code = ?', [dealerCode]);
    if (entries.length) {
      const bulk = store.bulkValues(
        entries.map(([code, ring]) => [dealerCode, code, Number(ring)]));
      await conn.query(
        'INSERT INTO dealer_rings (dealer_code, district_code, ring) VALUES ' + bulk.text,
        bulk.params);
    }
  });

  return { dealer: dealerCode, districts: entries.length };
}

/**
 * Ganti seluruh Kec. Tercover satu pos sekaligus. Pola sama persis dengan saveDealerRings,
 * bedanya rentang nilai (1..2 sejak 2026-10-11, dulu 1..8) dan tabel tujuannya.
 *
 * @param {string} outletCode
 * @param {Object} assignments  {districtCode: 1..2}
 */
async function savePosCoverage(outletCode, assignments) {
  const db = store.db();
  const outlet = await store.one(db,
    'SELECT outlet_code FROM outlets WHERE outlet_code = ?', [outletCode]);
  if (!outlet) throw new Error(`Pos ${outletCode} tidak ada.`);

  const entries = Object.entries(assignments || {});
  for (const [, num] of entries) {
    if (!Number.isInteger(Number(num)) || Number(num) < 1 || Number(num) > 2) {
      throw new Error('Kec. tercover harus angka 1 atau 2.');
    }
  }

  if (entries.length) {
    const codes = entries.map(([code]) => code);
    const dikenal = await knownDistricts(db, codes);
    const asing = codes.filter((c) => !dikenal.has(c));
    if (asing.length) {
      throw new Error(`Kecamatan tidak dikenal: ${asing.slice(0, 5).join(', ')}` +
        (asing.length > 5 ? ` dan ${asing.length - 5} lagi.` : '.'));
    }
  }

  await store.transaction(db, async (conn) => {
    await conn.query('DELETE FROM pos_coverage_district WHERE outlet_code = ?', [outletCode]);
    if (entries.length) {
      const bulk = store.bulkValues(
        entries.map(([code, num]) => [outletCode, code, Number(num)]));
      await conn.query(
        'INSERT INTO pos_coverage_district (outlet_code, district_code, coverage_num) VALUES ' +
        bulk.text, bulk.params);
    }
  });

  return { outlet: outletCode, districts: entries.length };
}

async function resetOutlets(ip) {
  const db = store.db();

  const sebelum = await store.one(db, `
    SELECT (SELECT COUNT(*) FROM outlets) AS outlets,
           (SELECT COUNT(DISTINCT dealer_code) FROM outlets) AS dealers,
           (SELECT COUNT(*) FROM sales) AS sales,
           (SELECT COALESCE(SUM(quantity), 0) FROM sales) AS units`);
  if (!Number(sebelum.outlets)) {
    throw new Error('Master pos sudah kosong, tidak ada yang perlu direset.');
  }

  let customers = 0;
  const customerDb = store.customers();
  if (customerDb) {
    customers = (await store.run(customerDb, 'DELETE FROM customers')).rowCount || 0;
  }

  await store.transaction(db, async (conn) => {
    // Urutannya mengikuti arah foreign key: yang menunjuk dihapus lebih dulu.
    // coverage sebenarnya ON DELETE CASCADE, tapi ditulis eksplisit supaya urutan ini
    // tetap benar kalau suatu hari cascade-nya dilepas. Uji mutasi mencatat barisnya
    // sebagai mutan EKUIVALEN selama cascade-nya masih ada: membuangnya tidak membuat
    // satu tes pun merah, dan itu memang benar — bukan celah tes. Yang TIDAK ekuivalen
    // adalah membuang DELETE FROM outlets; itu langsung merah.
    await conn.query('DELETE FROM sales');
    await conn.query('DELETE FROM unmatched');
    await conn.query('DELETE FROM coverage');
    await conn.query('DELETE FROM outlets');
  });

  const now = new Date().toISOString();
  await store.run(db, `
    INSERT INTO imports (started_at, finished_at, ip, file_name, period,
                         rows_read, rows_used, new_outlets, result, message)
    VALUES (?, ?, ?, NULL, NULL, NULL, ?, NULL, 'reset', ?)`,
  [now, now, ip || null, Number(sebelum.units),
    `Master pos direset: ${sebelum.outlets} pos, ${sebelum.dealers} dealer, ` +
    `${sebelum.sales} baris penjualan (${sebelum.units} unit)` +
    (customers ? `, ${customers} data konsumen` : '') +
    '. Berkas Excel di arsip tidak ikut dihapus.']);

  return {
    outlets: Number(sebelum.outlets),
    dealers: Number(sebelum.dealers),
    sales: Number(sebelum.sales),
    units: Number(sebelum.units),
    customers,
  };
}

async function deletePeriod(period, ip) {
  const db = store.db();

  const sebelum = await store.one(db, `
    SELECT COALESCE(SUM(quantity), 0) AS units, COUNT(*) AS rows
    FROM sales WHERE period = ?`, [period]);

  // Sampai 2026-09-17 fungsi ini MENOLAK periode tanpa baris penjualan, dan hanya
  // membuang sales/unmatched/customers. Akibatnya: bulan yang cuma punya Data KTP
  // tidak bisa dihapus sama sekali, dan bulan yang "sudah dihapus" tetap dicentang
  // checklist Periode Tersimpan karena KTP dan Servisnya masih tinggal.
  //
  // Sekarang menghapus SELURUH jejak periode itu. Penolakannya dipindah ke bawah:
  // yang ditolak periode yang benar-benar tidak punya data APA PUN, bukan yang
  // kebetulan tidak punya penjualan.
  const customerDb = store.customers();
  let customers = 0;
  let ktp = 0;
  let servis = 0;
  let kirim = 0;
  let fusi = 0;

  if (customerDb) {
    const buang = async (tabel) =>
      (await store.run(customerDb, `DELETE FROM ${tabel} WHERE period = ?`, [period]))
        .rowCount || 0;
    customers = await buang('customers');
    ktp = await buang('customer_ktp');
    servis = await buang('service_visit');
    // Sejak delivery_ping punya kolom periode PEMBELIAN, ping milik pelanggan bulan
    // ini ikut dibuang. Tanpa baris ini, bulan yang "sudah dihapus" masih meninggalkan
    // titik GPS rumah pelanggannya — PII yang justru paling tajam dari ketiga sumber.
    // Ping ber-period NULL tidak tersentuh (WHERE period = ? tidak mencocokkan NULL).
    kirim = await buang('delivery_ping');
    fusi = await buang('customer_fusion');
  }

  const adaApaPun = Number(sebelum.rows) || customers || ktp || servis || kirim || fusi;
  if (!adaApaPun) {
    throw new Error(`Periode ${period} tidak punya data apa pun.`);
  }

  await store.transaction(db, async (conn) => {
    await conn.query('DELETE FROM sales WHERE period = ?', [period]);
    await conn.query('DELETE FROM unmatched WHERE period = ?', [period]);
    // Hasil penggolongan ikut dibuang. Keduanya DITURUNKAN dari baris yang barusan
    // hilang, jadi membiarkannya berarti dashboard Confidence Fusion menampilkan
    // angka untuk bulan yang datanya sudah tidak ada — angka yang tidak bisa
    // ditelusuri ke satu baris pun.
    await conn.query('DELETE FROM segment_rollup WHERE period = ?', [period]);
    await conn.query('DELETE FROM source_overlap WHERE period = ?', [period]);
  });

  // Jejaknya masuk tabel `imports`, bukan tabel sendiri.
  //
  // Satu akun dipakai bersama, jadi menghapus sebulan data WAJIB meninggalkan jejak —
  // dan tempat orang mencarinya adalah riwayat impor, satu daftar berurut waktu tentang
  // apa yang pernah terjadi pada data. Penghapusan yang dicatat di tempat lain sama
  // saja dengan tidak dicatat.
  const now = new Date().toISOString();
  await store.run(db, `
    INSERT INTO imports (started_at, finished_at, ip, file_name, period,
                         rows_read, rows_used, new_outlets, result, message)
    VALUES (?, ?, ?, NULL, ?, NULL, ?, NULL, 'hapus', ?)`,
  [now, now, ip || null, period, Number(sebelum.units),
    `Periode dihapus: ${sebelum.units} unit, ${sebelum.rows} baris penjualan` +
    (customers ? `, ${customers} data konsumen` : '') +
    (ktp ? `, ${ktp} baris KTP` : '') +
    (servis ? `, ${servis} baris servis` : '') +
    (kirim ? `, ${kirim} ping pengiriman` : '') +
    (fusi ? `, ${fusi} hasil penggolongan` : '') +
    '. Berkas Excel di arsip tidak ikut dihapus.']);

  return {
    period,
    units: Number(sebelum.units),
    sales: Number(sebelum.rows),
    customers,
    ktp,
    servis,
    kirim,
    fusi,
  };
}

/** Batas satu halaman daftar Servis/Pengiriman. Sama semangatnya dengan BROWSE_LIMIT. */
const SUMBER_LIMIT = 100;

/**
 * Jepit offset ke AWAL halaman terakhir.
 *
 * Alasannya sama dengan browseCustomers(): menyaring lebih sempit sesudah melompat
 * jauh akan mendarat di luar ujung, dan tabel kosong terbaca seperti "tidak ada data".
 * Dijepit ke awal halaman terakhir, bukan ke baris terakhir — mendarat di satu baris
 * sendirian benar secara angka tapi terlihat seperti datanya habis.
 */
function jepitOffset(total, diminta, limit) {
  const akhir = Math.max(0, Math.floor(Math.max(0, total - 1) / limit) * limit);
  return Math.max(0, Math.min(Math.floor(Number(diminta) || 0), akhir));
}

/**
 * Baris Data Servis, berhalaman.
 *
 * PII: tabelnya memuat alamat konsumen. Rutenya WAJIB lewat piiLimiter dan mencatat
 * aksesnya — lihat routes.js. Mengembalikan `null` kalau database konsumen tidak ada,
 * mengikuti pola customersInDistrict(): aplikasinya harus tetap jalan penuh tanpa PII.
 */
async function serviceVisits(filter) {
  const db = store.customers();
  if (!db) return null;

  // Kolom DIBERI AWALAN `s.` sejak dibangun, bukan ditambal belakangan.
  //
  // Sejak tabel ini di-join ke customer_ktp, `village_code` ada di KEDUA sisi dan
  // referensi tanpa awalan ditolak Postgres sebagai ambigu — kelas cacat yang sudah
  // memakan satu perbaikan tersendiri di proyek ini (lihat entri "kolom ambigu" di
  // DECISIONS). Versi pertama fungsi ini sempat menambal `clause` jadi dengan regex;
  // itu salah karena klausanya juga memuat literal ESCAPE dan pola LIKE.
  const f = filter || {};
  const where = [];
  const params = [];
  if (f.periodFrom) { where.push('s.period >= ?'); params.push(f.periodFrom); }
  if (f.periodTo) { where.push('s.period <= ?'); params.push(f.periodTo); }
  if (f.village) { where.push('s.village_code = ?'); params.push(f.village); }
  if (f.city) {
    where.push("s.village_code LIKE ? ESCAPE '\\'");
    params.push(escapeLike(f.city) + '.%');
  }
  if (f.query) {
    where.push("(s.engine_no ILIKE ? ESCAPE '\\' OR s.village_text ILIKE ? ESCAPE '\\')");
    const like = '%' + escapeLike(f.query) + '%';
    params.push(like, like);
  }

  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  // Hitungan totalnya TIDAK ikut di-join: satu baris servis bisa punya lebih dari
  // satu baris KTP bernomor mesin sama, dan COUNT di atas join akan menggelembung.
  const total = Number((await store.one(db,
    `SELECT COUNT(*) AS n FROM service_visit s ${clause}`, params)).n);
  const offset = jepitOffset(total, f.offset, SUMBER_LIMIT);

  // `row_no` di ujung ORDER BY adalah pemecah seri — tanpa itu urutan dua baris
  // sekelurahan tidak dijamin, dan baris yang sama bisa muncul di dua halaman.
  //
  // `ktpVillage` dipasangkan lewat nomor mesin DI DALAM database PII. Kelurahan KTP
  // itulah acuan jarak — sama seperti mesin penggolongan (docs/FUSION.md 2.3).
  const rows = await store.all(db, `
    SELECT s.period, s.engine_no AS "engineNo", s.frame_no AS "frameNo",
           s.village_text AS "villageText", s.district_text AS "districtText",
           s.city_text AS "cityText", s.service_type AS "serviceType",
           s.village_code AS "villageCode", s.resolve_status AS "resolveStatus",
           k.village_code AS "ktpVillage"
    FROM service_visit s
    -- LATERAL + LIMIT 1 supaya satu baris servis tetap satu baris walau nomor
    -- mesinnya punya beberapa baris KTP (mis. dua periode). Tanpa itu daftarnya
    -- menggelembung dan jumlah barisnya tidak lagi cocok dengan hitungan total.
    LEFT JOIN LATERAL (
      SELECT village_code FROM customer_ktp k
      WHERE k.engine_no = s.engine_no AND k.village_code IS NOT NULL
      ORDER BY k.period DESC LIMIT 1
    ) k ON true
    ${clause}
    ORDER BY s.period DESC, s.village_text, s.row_no
    LIMIT ? OFFSET ?`, params.concat([SUMBER_LIMIT, offset]));

  // Jarak dihitung DI JS, bukan SQL: koordinat kelurahan ada di database UTAMA
  // sedangkan servis/KTP di database PII, dan dua database tidak bisa di-JOIN.
  // Polanya sama dengan recalculate() — muat peta kode->koordinat sekali, pakai
  // berkali-kali. Hanya kode yang benar-benar muncul di halaman ini yang diambil.
  const kode = [...new Set(rows.flatMap((r) => [r.villageCode, r.ktpVillage])
    .filter(Boolean))];
  const titik = {};
  if (kode.length) {
    (await store.all(store.db(),
      'SELECT village_code AS kode, lat, lng FROM villages WHERE village_code = ANY(?)',
      [kode])).forEach((v) => { titik[v.kode] = v; });
  }

  rows.forEach((r) => {
    const a = titik[r.ktpVillage];
    const b = titik[r.villageCode];
    // null = TIDAK TERUKUR, bukan nol dan bukan "jauh". Baris tanpa pasangan KTP
    // atau tanpa koordinat di salah satu sisi memang tidak pernah diukur.
    r.distanceM = (a && b && a.lat != null && b.lat != null)
      ? Math.round(distanceMeters(a.lat, a.lng, b.lat, b.lng))
      : null;
  });

  const terukur = rows.filter((r) => r.distanceM != null).length;
  return { rows, total, limit: SUMBER_LIMIT, offset, terukur };
}

/**
 * Ping pengiriman, berhalaman.
 *
 * PII yang paling tajam di proyek ini: titik GPS rumah, foto bukti, dan nama kurir.
 * Pagar yang sama berlaku, dan `photo_url` sengaja TIDAK ikut dikembalikan — daftar
 * tidak perlu menampilkan foto rumah orang untuk menjawab "ping mana saja yang masuk".
 */
async function deliveryPings(filter) {
  const db = store.customers();
  if (!db) return null;

  const f = filter || {};
  const where = [];
  const params = [];
  // `sent_at` timestamp, bukan periode 'YYYY-MM'. Dibandingkan sebagai teks awal
  // bulan supaya saringan periode yang sama tetap berlaku di sini.
  // Kolom `period` yang sungguhan, bukan lagi to_char(sent_at) — sejak 2026-09-17
  // delivery_ping menyimpan periode PEMBELIAN motornya. Bedanya bukan gaya: ping yang
  // tiba September untuk motor yang dibeli Agustus dulu ikut tersaring ke September,
  // yaitu bulan yang tidak ada hubungannya dengan pelanggan itu.
  //
  // Baris ber-period NULL (nomor mesinnya belum dikenal) TIDAK ikut waktu saringan
  // periode aktif, dan itu jawaban yang jujur: periodenya memang belum diketahui, jadi
  // mengklaimnya milik bulan mana pun akan mengarang. Tanpa saringan periode ia tetap
  // tampil, jadi tidak ada baris yang hilang dari pandangan.
  if (f.periodFrom) { where.push('period >= ?'); params.push(f.periodFrom); }
  if (f.periodTo) { where.push('period <= ?'); params.push(f.periodTo); }
  if (f.query) {
    where.push("(engine_no ILIKE ? ESCAPE '\\' OR location_text ILIKE ? ESCAPE '\\')");
    const like = '%' + escapeLike(f.query) + '%';
    params.push(like, like);
  }

  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = Number((await store.one(db,
    `SELECT COUNT(*) AS n FROM delivery_ping ${clause}`, params)).n);
  const offset = jepitOffset(total, f.offset, SUMBER_LIMIT);

  const rows = await store.all(db, `
    SELECT id, engine_no AS "engineNo", sent_at AS "sentAt", lat, lng,
           accuracy_m AS "accuracyM", location_text AS "locationText",
           courier_name AS "courierName"
    FROM delivery_ping ${clause}
    ORDER BY sent_at DESC, id
    LIMIT ? OFFSET ?`, params.concat([SUMBER_LIMIT, offset]));

  return { rows, total, limit: SUMBER_LIMIT, offset };
}

/** Tabel sumber per jenis data. */
const TABEL_SUMBER = {
  ktp: 'customer_ktp',
  servis: 'service_visit',
  // `kirim` MASUK sejak 2026-09-17. Sebelumnya ia sengaja tidak ada karena
  // delivery_ping tidak punya kolom periode sama sekali, dan menebaknya dari `sent_at`
  // akan membuang ping yang kebetulan tiba di bulan itu untuk motor yang dibeli bulan
  // lain. Sekarang kolomnya ada dan berisi periode PEMBELIAN, jadi pertanyaan "hapus
  // Pengiriman bulan X" akhirnya punya jawaban yang benar.
  kirim: 'delivery_ping',
};

/**
 * Hapus SATU jenis data untuk SATU periode.
 *
 * Beda dari deletePeriod() yang membuang penjualan sebulan. Yang ini membuang Data KTP
 * atau Data Servis saja, karena checklist "Periode Tersimpan" menampilkan ketiganya
 * terpisah dan orang berhak membatalkan satu unggahan tanpa menyentuh dua lainnya.
 *
 * `kirim` DITERIMA sejak 2026-09-17. Sebelumnya ditolak, karena `delivery_ping` tidak
 * punya kolom periode dan menebaknya dari `sent_at` akan membuang ping yang kebetulan
 * tiba di bulan itu untuk motor yang dibeli bulan lain. Sekarang kolom `period` berisi
 * periode PEMBELIAN (lihat customers-schema.sql dan savePing), jadi yang terhapus
 * hanya ping milik pelanggan bulan itu. Ping ber-period NULL — nomor mesinnya belum
 * dikenal Data KTP — TIDAK tersentuh: periodenya memang belum diketahui, dan
 * menghapusnya atas nama bulan mana pun sama dengan mengarang.
 *
 * Data TURUNAN (customer_fusion, segment_rollup, source_overlap) tidak disentuh di
 * sini. Yang benar adalah menghitung ulang sesudahnya — dan itu tugas pemanggilnya,
 * sama seperti jalur impor.
 */
async function deleteSourcePeriod(source, period, ip) {
  const tabel = TABEL_SUMBER[source];
  if (!tabel) {
    throw new Error(`Jenis data "${source}" tidak dikenal.`);
  }

  const db = store.customers();
  if (!db) throw new Error('Database konsumen tidak tersedia.');

  const sebelum = Number((await store.one(db,
    `SELECT COUNT(*) AS n FROM ${tabel} WHERE period = ?`, [period])).n);
  if (!sebelum) {
    throw new Error(`Periode ${period} tidak punya data ${source}.`);
  }

  // Angka penjualan DITURUNKAN dari Data KTP, jadi ikut dibuang. Dua database, tidak
  // bisa satu transaksi: penjualan DULU, supaya kalau langkah kedua gagal baris KTP
  // masih ada dan penghapusannya bisa diulang.
  if (source === 'ktp') {
    await store.run(store.db(), 'DELETE FROM sales WHERE period = ?', [period]);
  }

  const dihapus = (await store.run(db,
    `DELETE FROM ${tabel} WHERE period = ?`, [period])).rowCount || 0;

  // Jejaknya masuk tabel `imports`, alasan sama persis dengan deletePeriod(): satu
  // akun dipakai bersama, dan tempat orang mencari "apa yang pernah terjadi pada
  // data" adalah riwayat impor. `source` ikut dicatat supaya terlihat jenis mana.
  const now = new Date().toISOString();
  await store.run(store.db(), `
    INSERT INTO imports (started_at, finished_at, ip, file_name, period,
                         rows_read, rows_used, new_outlets, result, message, source)
    VALUES (?, ?, ?, NULL, ?, NULL, ?, NULL, 'hapus', ?, ?)`,
  [now, now, ip || null, period, dihapus,
    `Data ${source} periode ${period} dihapus: ${dihapus} baris. ` +
    'Berkas Excel di arsip tidak ikut dihapus.', source]);

  return { source, period, deleted: dihapus };
}

/** Apakah data konsumen tersedia sama sekali. */
function hasCustomers() {
  return Boolean(store.customers());
}

async function logCustomerAccess(ip, villageCode, count) {
  const db = store.customers();
  if (!db) return;
  await store.run(db,
    'INSERT INTO access_log (at, ip, village_code, row_count) VALUES (?, ?, ?, ?)',
    [new Date().toISOString(), ip || null, villageCode, count]);
}

/**
 * Tentukan (kode, nama) dealer dari nama yang diketik atau dipilih pengguna.
 *
 * Kode dealer TIDAK pernah datang dari browser. Dia identitas, dan aturan proyek
 * melarang identitas diturunkan dari nama di tempat yang tersebar — jadi penurunannya
 * dikurung di satu tempat: di sini.
 *
 * Nama yang sudah dipakai dealer lain akan MEMAKAI ULANG kode dealer itu, bukan
 * menurunkan kode baru. Itu yang membuat "pindahkan pos ini ke NUSANTARA SAKTI"
 * benar-benar menggabungkannya ke dealer yang sudah ada, bukan membuat dealer kedua
 * dengan nama yang sama persis. Pencocokannya tanpa memandang besar-kecil huruf dan
 * spasi berlebih, karena itu yang diketik manusia.
 *
 * Nama BARU langsung ditulis ke tabel `dealers` (upsert, ON CONFLICT DO NOTHING) —
 * wajib sejak `outlets.dealer_code` jadi FOREIGN KEY ke sana: outlet yang menunjuk
 * dealer yang belum ada baris-nya akan ditolak database.
 *
 * @return {{code: string, name: string}|null} null kalau namanya tidak bisa dipakai
 */
async function resolveDealer(name) {
  const bersih = String(name || '').trim().replace(/\s+/g, ' ');
  if (!bersih) return null;

  const adaSama = await store.one(store.db(), `
    SELECT dealer_code AS "dealerCode", dealer_name AS "dealerName"
    FROM dealers
    WHERE LOWER(dealer_name) = LOWER(?)
    LIMIT 1`, [bersih]);
  if (adaSama) return { code: adaSama.dealerCode, name: adaSama.dealerName };

  const code = toDealerCode(bersih);
  // Nama yang seluruhnya tanda baca ('---') menghasilkan kode kosong. Kode kosong
  // akan menggabungkan semua outlet bernasib sama jadi satu dealer hantu.
  if (!code) return null;
  await upsertDealer(code, bersih);
  return { code, name: bersih };
}

/**
 * Pastikan baris `dealers` ada untuk (code, name) — TIDAK menimpa nama yang sudah
 * tersimpan kalau kodenya sudah ada (`ON CONFLICT DO NOTHING`). Dipakai di mana pun
 * kode dealer siap ditulis ke `outlets`: resolveDealer() untuk nama yang diketik
 * manusia, dan jalur `patch.dealerCode` langsung di updateOutlet() (skrip/tes).
 */
async function upsertDealer(code, name) {
  await store.run(store.db(), `
    INSERT INTO dealers (dealer_code, dealer_name, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT (dealer_code) DO NOTHING`, [code, name, new Date().toISOString()]);
}

/** Kode, nama, alamat seluruh pos. Untuk dibandingkan dengan Excel di impor massal pos. */
async function listOutletsForImport() {
  return store.all(store.db(), `
    SELECT outlet_code AS "outletCode", outlet_name AS "outletName", address
    FROM outlets`);
}

/**
 * Semua dealer, lengkap jumlah pos yang menunjuknya. Untuk halaman Master Dealer.
 *
 * outletCount HANYA menghitung pos fisik sungguhan — baris "proxy" (lihat
 * outlets.is_dealer_proxy, dipakai menyambungkan penjualan level-dealer lama)
 * sengaja tidak ikut, supaya "Jumlah Pos" tidak diam-diam lebih besar dari
 * katalog Master Pos Dealer yang sebenarnya.
 */
async function listDealers() {
  return store.all(store.db(), `
    SELECT d.dealer_code AS code, d.dealer_name AS name, d.address, d.lat, d.lng,
           d.city_code AS "cityCode", d.district_code AS "districtCode",
           COUNT(o.outlet_code) FILTER (WHERE NOT o.is_dealer_proxy) AS "outletCount"
    FROM dealers d
    LEFT JOIN outlets o ON o.dealer_code = d.dealer_code
    GROUP BY d.dealer_code
    ORDER BY d.dealer_name`);
}

/**
 * Dealer baru, dibuat manual dari halaman Master Dealer — bukan lewat resolveDealer(),
 * karena di sini nama dealernya sendiri yang sedang didefinisikan, bukan ditebak dari
 * nama pos.
 */
async function createDealer(data) {
  const db = store.db();
  const name = String(data.dealerName || '').trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Nama dealer wajib diisi.');
  const code = toDealerCode(name);
  if (!code) throw new Error('Nama dealer tidak bisa dipakai. Harus memuat huruf atau angka.');

  const ada = await store.one(db,
    'SELECT dealer_name FROM dealers WHERE dealer_code = ?', [code]);
  if (ada) throw new Error(`Nama ${name} sudah dipakai oleh dealer "${ada.dealer_name}".`);

  await store.run(db, `
    INSERT INTO dealers (dealer_code, dealer_name, address, lat, lng, city_code,
                         district_code, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  [code, name, data.address ? String(data.address).trim() : null,
    data.lat === undefined || data.lat === null ? null : data.lat,
    data.lng === undefined || data.lng === null ? null : data.lng,
    data.cityCode || null,
    data.districtCode || null,
    new Date().toISOString()]);

  return store.one(db,
    `SELECT dealer_code AS code, dealer_name AS name, address, lat, lng,
            city_code AS "cityCode", district_code AS "districtCode"
     FROM dealers WHERE dealer_code = ?`,
    [code]);
}

/**
 * Sunting dealer. Kodenya TIDAK berubah meski namanya berubah — lihat toDealerCode()
 * di createDealer(): kode cuma diturunkan sekali, waktu dealer dibuat.
 */
async function updateDealer(code, patch) {
  const db = store.db();
  const current = await store.one(db, 'SELECT * FROM dealers WHERE dealer_code = ?', [code]);
  if (!current) return null;

  const name = patch.dealerName === undefined
    ? current.dealer_name
    : String(patch.dealerName).trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Nama dealer wajib diisi.');

  // Kode dealer tidak ikut berubah waktu namanya disunting (lihat createDealer): jadi
  // dua dealer beda kode bisa saja diberi nama yang sama persis kalau tidak dicegah
  // di sini — dan itu akan membingungkan di dropdown pos, dua pilihan terlihat sama.
  if (name.toLowerCase() !== current.dealer_name.toLowerCase()) {
    const bentrok = await store.one(db,
      'SELECT dealer_code FROM dealers WHERE LOWER(dealer_name) = LOWER(?) AND dealer_code != ?',
      [name, code]);
    if (bentrok) throw new Error(`Nama ${name} sudah dipakai dealer lain.`);
  }

  await store.run(db, `
    UPDATE dealers SET dealer_name = ?, address = ?, lat = ?, lng = ?, city_code = ?,
                       district_code = ?, updated_at = ?
    WHERE dealer_code = ?`, [
    name,
    patch.address === undefined ? current.address : patch.address,
    patch.lat === undefined ? current.lat : patch.lat,
    patch.lng === undefined ? current.lng : patch.lng,
    // undefined = tidak diubah; null/'' = dikosongkan (dealer keluar dari filter Kota).
    patch.cityCode === undefined ? current.city_code : (patch.cityCode || null),
    // Sama untuk kecamatan: undefined = tidak diubah, kosong = dikosongkan.
    patch.districtCode === undefined ? current.district_code : (patch.districtCode || null),
    new Date().toISOString(), code,
  ]);

  return store.one(db,
    `SELECT dealer_code AS code, dealer_name AS name, address, lat, lng,
            city_code AS "cityCode", district_code AS "districtCode"
     FROM dealers WHERE dealer_code = ?`,
    [code]);
}

/**
 * Kode numerik Excel (`legacy_code`) seluruh dealer yang TERDAFTAR di salah satu kota.
 *
 * Inilah terjemahan filter Kota/Karesidenan di panel Fusion: rollup menyimpan kode
 * numerik, dan yang dipilih adalah KUMPULAN DEALER menurut kota asalnya, bukan kota
 * pelanggannya. Dealer tanpa legacy_code (dibuat manual) tidak punya data di rollup,
 * jadi memang tidak ada yang bisa disaring untuknya.
 */
async function legacyCodesOfCities(cityCodes) {
  if (!cityCodes || !cityCodes.length) return [];
  const rows = await store.all(store.db(),
    `SELECT legacy_code AS "legacyCode" FROM dealers
     WHERE city_code = ANY(?) AND legacy_code IS NOT NULL`, [cityCodes]);
  return rows.map((r) => r.legacyCode);
}

/**
 * Seluruh target penjualan, dibentuk targets[period][dealerCode] = unit.
 * Kecil (satu angka per dealer per bulan), jadi ikut dikirim bersama /api/summary.
 */
async function allTargets() {
  const rows = await store.all(store.db(),
    'SELECT period, dealer_code AS "dealerCode", target_units AS units FROM sales_targets');
  const out = {};
  rows.forEach((r) => { (out[r.period] || (out[r.period] = {}))[r.dealerCode] = Number(r.units); });
  return out;
}

/** Batas atas target satu dealer per bulan. Jauh di atas penjualan nyata; hanya penjaga salah ketik. */
const TARGET_MAKS = 1000000;

/**
 * Simpan (atau hapus) target satu dealer pada satu bulan.
 *
 * `units` null/'' = HAPUS targetnya (dealer kembali "belum punya target"). Nol itu target
 * yang sah dan BEDA dari kosong: nol menyisakan baris, kosong menghapusnya. Angka tak bulat,
 * negatif, atau di atas TARGET_MAKS ditolak, bukan dibulatkan diam-diam.
 *
 * @return {{period, dealerCode, units: number|null}}
 */
async function saveTarget(period, dealerCode, units) {
  const db = store.db();
  const dealer = await store.one(db, 'SELECT dealer_code FROM dealers WHERE dealer_code = ?', [dealerCode]);
  if (!dealer) throw new Error(`Dealer ${dealerCode} tidak ada.`);

  if (units === null || units === undefined || units === '') {
    await store.run(db, 'DELETE FROM sales_targets WHERE period = ? AND dealer_code = ?',
      [period, dealerCode]);
    return { period, dealerCode, units: null };
  }
  const angka = Number(units);
  if (!Number.isInteger(angka) || angka < 0 || angka > TARGET_MAKS) {
    throw new Error(`Target harus bilangan bulat 0 sampai ${TARGET_MAKS.toLocaleString('id-ID')}.`);
  }
  await store.run(db, `
    INSERT INTO sales_targets (period, dealer_code, target_units, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (period, dealer_code) DO UPDATE SET
      target_units = EXCLUDED.target_units, updated_at = EXCLUDED.updated_at`,
  [period, dealerCode, angka, new Date().toISOString()]);
  return { period, dealerCode, units: angka };
}

/**
 * Sama seperti legacyCodesOfCities(), untuk filter Kec: kode numerik Excel seluruh dealer
 * yang TERDAFTAR di salah satu kecamatan (dealers.district_code).
 */
async function legacyCodesOfDistricts(districtCodes) {
  if (!districtCodes || !districtCodes.length) return [];
  const rows = await store.all(store.db(),
    `SELECT legacy_code AS "legacyCode" FROM dealers
     WHERE district_code = ANY(?) AND legacy_code IS NOT NULL`, [districtCodes]);
  return rows.map((r) => r.legacyCode);
}

/**
 * Jarak (meter) di bawah mana dua kecamatan dianggap BERBATASAN LANGSUNG. ST_Touches
 * murni terlalu ketat: poligon `district_shapes` dibangun dari gabungan kelurahan yang
 * tepinya tidak selalu berimpit, jadi dua kecamatan bertetangga bisa menyisakan celah
 * sempit. Celah itu cuma beberapa meter; 100 m menutupnya tanpa menyeret kecamatan yang
 * memang terpisah.
 */
const BATAS_KECAMATAN_M = 100;

/**
 * Kecamatan tempat tiap dealer berada beserta kecamatan yang berbatasan langsung
 * dengannya: {dealerCode: [districtCode, ...]}. Seluruhnya ditoleransi sebagai "Others",
 * bukan "Pelanggaran Wilayah", di ringkasan jangkauan dealer — pengecualian untuk dealer
 * yang berada di perbatasan kota. Dealer tanpa kecamatan tercatat tidak muncul di sini.
 */
async function dealerBorderDistricts() {
  const rows = await store.all(store.db(), `
    SELECT d.dealer_code AS "dealerCode",
           ARRAY_AGG(DISTINCT n.district_code) AS districts
    FROM dealers d
    JOIN district_shapes s ON s.district_code = d.district_code
    JOIN district_shapes n ON ST_DWithin(n.geom_m, s.geom_m, ?)
    WHERE d.district_code IS NOT NULL
    GROUP BY d.dealer_code`, [BATAS_KECAMATAN_M]);
  return Object.fromEntries(rows.map((r) => [r.dealerCode, r.districts]));
}

/** Tolak kalau masih ada pos yang menunjuk dealer ini — pindahkan dulu manual. */
async function deleteDealer(code) {
  const db = store.db();
  const current = await store.one(db, 'SELECT dealer_name FROM dealers WHERE dealer_code = ?', [code]);
  if (!current) return null;

  const { n } = await store.one(db,
    'SELECT COUNT(*) AS n FROM outlets WHERE dealer_code = ?', [code]);
  if (Number(n) > 0) {
    throw new Error(`Dealer "${current.dealer_name}" masih punya ${n} pos. Pindahkan posnya dulu.`);
  }

  await store.run(db, 'DELETE FROM dealers WHERE dealer_code = ?', [code]);
  return { code, name: current.dealer_name };
}

/**
 * Perbaiki satu outlet: alamat, pengelompokan dealer, dan/atau koordinat.
 *
 * Pengelompokan dealer diubah lewat `patch.dealerName` — kodenya ditentukan
 * resolveDealer(). `patch.dealerCode` masih dihormati kalau diberikan langsung, untuk
 * pemakaian dari skrip dan tes; browser tidak pernah mengirimnya.
 *
 * @param {Object} config  dibutuhkan kalau koordinatnya berubah — jangkauan outlet ini
 *                          harus dihitung ulang, kalau tidak angkanya masih
 *                          menggambarkan lokasi yang sudah tidak dipakai
 * @return {{outlet: Object, coverageRebuilt: boolean, dealerChanged: boolean}|null}
 */
async function updateOutlet(code, patch, config) {
  const db = store.db();
  const current = await store.one(db,
    'SELECT * FROM outlets WHERE outlet_code = ?', [code]);
  if (!current) return null;

  // Dealer diselesaikan SEBELUM UPDATE, dan sebelum baris ini ikut terhitung sebagai
  // "dealer yang sudah ada" — kalau tidak, memindahkan satu-satunya pos milik sebuah
  // dealer akan mencocokkan dirinya sendiri.
  let dealer = null;
  if (patch.dealerCode) {
    dealer = { code: patch.dealerCode, name: patch.dealerName || current.dealer_name };
    // Jalur ini melewati resolveDealer() sepenuhnya (skrip/tes yang sudah tahu
    // kodenya) — upsert dealers-nya harus dilakukan di sini juga, kalau tidak FK
    // menolak outlet yang menunjuk dealer_code yang belum pernah tercatat.
    await upsertDealer(dealer.code, dealer.name);
  } else if (patch.dealerName !== undefined) {
    dealer = await resolveDealer(patch.dealerName);
    if (!dealer) {
      throw new Error('Nama dealer tidak bisa dipakai. Harus memuat huruf atau angka.');
    }
  }

  const lat = patch.lat === undefined ? current.lat : patch.lat;
  const lng = patch.lng === undefined ? current.lng : patch.lng;
  const moved = lat !== current.lat || lng !== current.lng;

  const dealerChanged = Boolean(dealer) && dealer.code !== current.dealer_code;

  await store.run(db, `
    UPDATE outlets SET dealer_code = ?, dealer_name = ?, address = ?,
                       lat = ?, lng = ?, updated_at = ?
    WHERE outlet_code = ?`, [
    dealer ? dealer.code : current.dealer_code,
    dealer ? dealer.name : current.dealer_name,
    patch.address === undefined ? current.address : patch.address,
    lat, lng, new Date().toISOString(), code,
  ]);

  // Pin yang dipindah membuat jangkauan lamanya salah. Dihitung ulang di sini juga,
  // bukan diserahkan ke skrip yang harus diingat orang — satu outlet cuma perlu
  // sepersekian detik, dan lupa menjalankannya berarti angka yang salah tanpa gejala.
  let coverageRebuilt = false;
  if (moved && lat != null && config) {
    await coverage.rebuild(config, [code]);
    coverageRebuilt = true;
  }

  return {
    outlet: await store.one(db, `
      SELECT outlet_code AS code, outlet_name AS name, dealer_code AS "dealerCode",
             dealer_name AS "dealerName", address, lat, lng
      FROM outlets WHERE outlet_code = ?`, [code]),
    coverageRebuilt,
    dealerChanged,
  };
}

/**
 * Cari koordinat satu desa dari namanya (docs/FUSION.md 2.1a).
 *
 * Tabel `villages` sudah memuat seluruh DIY + Jateng berikut centroidnya, jadi ini
 * BUKAN geocoder alamat — tidak ada jalan dan nomor rumah di sini, cuma titik tengah
 * desa. Itu memang yang tersedia di Data KTP dan Data Servis.
 *
 * `cityCode` OPSIONAL, dan itu keputusan yang perlu dijelaskan. Kunci pencocokan
 * proyek ini tiga tingkat (kota|kecamatan|desa) karena dua tingkat tabrakan di 171
 * tempat. Pemanggil yang punya kode kota — importer, yang mengambilnya dari kolom
 * Excel — mendapat resolusi yang deterministik. Pemanggil yang tidak punya (operator
 * yang mengetik manual di halaman) tetap dilayani: namanya dicari ke seluruh desa,
 * dan kalau ternyata ada di lebih dari satu kabupaten, jawabannya BUKAN salah satu
 * yang dipilih diam-diam, tapi 'ambiguous' berikut daftar kandidatnya.
 *
 * Seluruh 8.999 desa dibaca sekali per permintaan. Itu murah (beberapa milidetik) dan
 * sengaja tidak di-cache: rutenya dipakai sesekali oleh orang, bukan per baris impor.
 * Jalur impor nanti membangun indeksnya SEKALI untuk ribuan baris (2.1c).
 */
async function resolveVillageByName(input) {
  const districtName = String(input.districtName || '');
  const villageName = String(input.villageName || '');
  const cityCode = input.cityCode ? toDottedCityCode(input.cityCode) : '';

  const villages = await store.all(store.db(), `
    SELECT village_code AS code, village_name AS name, district_name AS district,
           district_code AS "districtCode", city_code AS "cityCode",
           city_name AS "cityName", province_code AS "provinceCode", lat, lng
    FROM villages`);

  // Tanpa kode kota, kunci tiga tingkat mustahil dipakai — jadi dicari apa adanya
  // lebih dulu. Satu hasil berarti tidak ada yang perlu ditebak sama sekali.
  if (!cityCode) {
    const persis = villages.filter((v) =>
      normalizeName(v.district) === normalizeName(districtName) &&
      normalizeName(v.name) === normalizeName(villageName));
    if (persis.length === 1) {
      return { status: 'ok', village: persis[0], suggestions: [] };
    }
    if (persis.length > 1) {
      return { status: 'ambiguous', village: null, suggestions: persis.slice(0, 5) };
    }
  }

  const index = buildVillageIndex(villages, await aliases());
  const candidates = cityCode
    ? villages.filter((v) => v.cityCode === cityCode)
    : villages;

  const hasil = resolveVillage({ cityCode, districtName, villageName }, index, candidates);
  const byCode = {};
  villages.forEach((v) => { byCode[v.code] = v; });

  return {
    status: hasil.status,
    village: hasil.villageCode ? byCode[hasil.villageCode] : null,
    suggestions: hasil.suggestions,
  };
}

/* ==========================================================================
   PENYATUAN TIGA SUMBER — bacaan untuk API (docs/FUSION.md Tahap E)
   ==========================================================================
   Semua di bawah ini membaca `segment_rollup` di database `astra` — agregat
   TANPA identitas. Satu-satunya yang menyentuh database PII adalah
   fusionEngineDetail() di paling bawah, dan rutenya wajib lewat piiLimiter
   plus logCustomerAccess.
   ========================================================================== */

/**
 * Simpan satu nilai konfigurasi.
 *
 * Upsert, bukan INSERT: kuncinya sudah ada sejak schema.sql menyemai nilai bawaan.
 * `updated_by` diisi IP karena itu satu-satunya yang kita punya — aplikasi ini tidak
 * punya identitas pengguna, satu sandi dipakai bersama. Jejak yang jujur tapi kasar
 * lebih berguna daripada kolom kosong.
 */
async function setAppConfig(key, value, ip) {
  await store.run(store.db(), `
    INSERT INTO app_config (key, value, updated_at, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at,
          updated_by = EXCLUDED.updated_by`,
  [key, String(value), new Date().toISOString(), ip || null]);
  return { key, value: String(value) };
}

/** Periode terbaru yang sudah punya hasil penggolongan. */
async function latestFusionPeriod() {
  const row = await store.one(store.db(),
    'SELECT MAX(period) AS period FROM segment_rollup');
  return row && row.period ? row.period : null;
}

/**
 * Saringan POS, dalam bentuk subquery.
 *
 * Pos tidak punya kolomnya sendiri di tabel rollup mana pun, dan memang tidak boleh:
 * satu pos melayani BANYAK kelurahan, dan daftar kelurahannya bisa berubah kapan saja
 * lewat halaman Pos. Menyalin daftar itu ke rollup berarti angka penggolongan jadi
 * basi diam-diam begitu cakupan pos disunting. Jadi yang disimpan tetap kelurahan,
 * dan pos diterjemahkan SAAT DITANYA: pos -> kecamatan dalam jangkauannya (tabel
 * `coverage`, per kecamatan sejak 2026-10-10) -> kelurahan di kecamatan itu.
 */
const POS_FILTER = `r.village_code IN (
  SELECT village_code FROM villages WHERE district_code IN (
    SELECT district_code FROM coverage WHERE outlet_code = ?))`;

/**
 * Saringan KUMPULAN DEALER (kode numerik rollup) — hasil filter Kota/Karesidenan.
 *
 * Kota/Karesidenan di sini berarti "dealer yang TERDAFTAR di wilayah itu", bukan "pelanggan
 * yang tinggal di wilayah itu": pelanggan sebuah dealer boleh berada di kota mana pun dan
 * tetap ikut terhitung. Karena itu yang disaring `dealer_code`, BUKAN `city_code` rollup
 * (itu kota pelanggan). Kumpulan KOSONG berarti tidak ada dealer terdaftar di wilayah itu:
 * hasilnya harus kosong, bukan "tanpa saringan" yang diam-diam menampilkan semuanya.
 */
function addDealerSet(where, params, filter) {
  if (!filter || !Array.isArray(filter.dealerCodes)) return;
  if (!filter.dealerCodes.length) { where.push('FALSE'); return; }
  where.push(`r.dealer_code IN (${filter.dealerCodes.map(() => '?').join(', ')})`);
  params.push(...filter.dealerCodes);
}

/** Susun WHERE dari penyaring yang benar-benar diisi. */
function fusionWhere(filter) {
  const where = ['r.period = ?'];
  const params = [filter.period];
  if (filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  if (filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter.dealerCode) { where.push('r.dealer_code = ?'); params.push(filter.dealerCode); }
  addDealerSet(where, params, filter);
  if (filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }
  if (filter.segment) { where.push('r.segment = ?'); params.push(filter.segment); }
  return { text: where.join(' AND '), params };
}

/**
 * Angka golongan untuk satu kombinasi penyaring.
 *
 * `counts` per golongan, plus CW Sales dan Confidence Ratio yang dihitung dari
 * `weight_sum` yang SUDAH tersimpan — bukan dari bobot yang dibaca ulang sekarang.
 * Bedanya penting: kalau bobot di app_config diubah tapi penggolongan belum dihitung
 * ulang, angka yang tampil harus tetap konsisten dengan golongan yang tersimpan,
 * bukan campuran bobot baru dan golongan lama.
 */
async function fusionTotals(filter) {
  const w = fusionWhere(filter);
  const rows = await store.all(store.db(), `
    SELECT segment, SUM(customer_count) AS n, SUM(weight_sum) AS bobot
    FROM segment_rollup r WHERE ${w.text} GROUP BY segment`, w.params);

  const counts = {};
  let total = 0;
  let cwSales = 0;
  rows.forEach((r) => {
    counts[r.segment] = Number(r.n);
    total += Number(r.n);
    cwSales += Number(r.bobot);
  });
  return {
    counts,
    total,
    cwSales: Number(cwSales.toFixed(2)),
    confidenceRatio: total ? cwSales / total : null,
  };
}

/** Baris rollup, buat tabel dan peringkat. Dibatasi halaman. */
async function fusionRows(filter) {
  const w = fusionWhere(filter);
  const limit = Math.min(Math.max(Number(filter.limit) || 50, 1), 500);
  const offset = Math.max(Number(filter.offset) || 0, 0);

  return store.all(store.db(), `
    SELECT COALESCE(v.district_code, '') AS "districtCode",
           MIN(v.district_name) AS "districtName",
           r.city_code AS "cityCode",
           (SELECT MIN(city_name) FROM villages c WHERE c.city_code = r.city_code) AS "cityName",
           r.dealer_code AS "dealerCode", MIN(d.dealer_name) AS "dealerName",
           r.segment, SUM(r.customer_count) AS "customerCount",
           SUM(r.weight_sum) AS "weightSum"
    FROM segment_rollup r
    -- Dijumlahkan per KECAMATAN, satuan analisis sejak 2026-10-10. Kelurahan tak
    -- diketahui ('') jatuh ke kecamatan '' — tetap terhitung, bukan dibuang.
    LEFT JOIN villages v ON v.village_code = r.village_code
    -- legacy_code, BUKAN dealer_code. Data KTP menyebut dealer dengan kode numerik
    -- Excel ('7348'), sedangkan dealers.dealer_code adalah kode turunan nama
    -- ('NUSANTARASAKTIGEJAYAN'); yang numerik disimpan di kolom legacy_code. Diukur
    -- pada data Agustus 2026: lewat legacy_code cocok 78 dari 78, lewat dealer_code
    -- cocok 0 dari 78 — seluruh nama dealer kosong di layar sampai ini diperbaiki.
    LEFT JOIN dealers d ON d.legacy_code = r.dealer_code
    WHERE ${w.text}
    GROUP BY COALESCE(v.district_code, ''), r.city_code, r.dealer_code, r.segment
    ORDER BY SUM(r.customer_count) DESC, COALESCE(v.district_code, '')
    LIMIT ? OFFSET ?`, [...w.params, limit + 1, offset])
    .then((rows) => ({
      rows: rows.slice(0, limit),
      hasMore: rows.length > limit,
      limit,
      offset,
    }));
}

/**
 * Bahan Matriks Kota x Golongan: satu baris per (kota, golongan).
 *
 * Pivot-nya SENGAJA tidak dilakukan di SQL. Jumlah golongan bisa berubah (bobot dan
 * daftarnya sudah jadi konfigurasi), dan query dengan enam kolom yang ditulis tangan
 * akan diam-diam kehilangan golongan ketujuh tanpa error — cuma kolom yang hilang di
 * layar. Rute yang memutarnya, dari daftar golongan yang sama dengan yang dipakai
 * mesin penggolongannya.
 */
async function fusionMatrix(period, filter) {
  const where = ['r.period = ?'];
  const params = [period];
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }

  return store.all(store.db(), `
    SELECT r.city_code AS "cityCode",
           (SELECT MIN(city_name) FROM villages c WHERE c.city_code = r.city_code) AS "cityName",
           r.segment, SUM(r.customer_count) AS n, SUM(r.weight_sum) AS bobot
    FROM segment_rollup r
    WHERE ${where.join(' AND ')}
    GROUP BY r.city_code, r.segment`, params);
}

/**
 * Bahan diagram Venn dan panel Cakupan Sumber: siapa punya sumber apa.
 *
 * Dikembalikan mentah per (punya servis, punya kirim, golongan) — yang memutarnya
 * jadi region Venn adalah rutenya, karena pemetaan region butuh daftar golongan yang
 * sama dengan mesin penggolongan dan itu tinggal di satu tempat.
 */
async function fusionOverlap(period, filter) {
  const where = ['r.period = ?'];
  const params = [period];
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }

  return store.all(store.db(), `
    SELECT has_service AS "hasService", has_delivery AS "hasDelivery", segment,
           SUM(customer_count) AS n
    FROM source_overlap r
    WHERE ${where.join(' AND ')}
    GROUP BY has_service, has_delivery, segment`, params);
}

/**
 * Terjemahkan kode dealer dari kosakata halaman ke kosakata rollup.
 *
 * Seluruh `/api` memakai `dealers.dealer_code`, kode turunan nama
 * ('NUSANTARASAKTIGEJAYAN'). `segment_rollup` menyimpan kode numerik Excel ('7348')
 * karena itu yang ditulis Data KTP. Diukur pada data Agustus 2026: dari 78 dealer,
 * yang cocok lewat `dealer_code` apa adanya = 0. Tanpa terjemahan ini menyaring per
 * dealer menghasilkan dashboard KOSONG yang terbaca sebagai "dealer ini tidak punya
 * data", bukan sebagai kesalahan.
 *
 * Menerima kedua kosakata supaya rute tidak perlu tahu yang mana yang dikirim. Kode
 * yang tidak dikenali dikembalikan apa adanya: hasilnya kosong, dan itu memang jawaban
 * jujur untuk dealer yang tidak ada.
 */
async function legacyDealerCode(code) {
  if (!code) return null;
  const rows = await store.all(store.db(),
    `SELECT legacy_code AS "legacyCode" FROM dealers
     WHERE dealer_code = ? OR legacy_code = ? LIMIT 1`, [code, code]);
  return (rows[0] && rows[0].legacyCode) ? rows[0].legacyCode : code;
}

/**
 * Bahan panel Cakupan Sumber: berapa banyak pelanggan tiap kota/dealer yang PUNYA
 * tiap sumber data.
 *
 * Dimensi kepemilikan, bukan golongan — pelanggan yang punya servis tapi jauh tetap
 * "punya servis". Sumbernya `source_overlap`, satu baris per (kota, dealer, punya
 * servis, punya kirim, golongan); diukur pada data Agustus 2026, dikelompokkan per
 * kota MAUPUN per dealer keduanya berjumlah 19.598 = total segmentasi, jadi
 * pengelompokan di sini tidak menggandakan siapa pun.
 *
 * COALESCE bukan hiasan: `SUM(...) FILTER (WHERE has_delivery)` mengembalikan NULL,
 * bukan 0, kalau tidak ada satu pun baris yang lolos saringan — dan itu keadaan
 * SEKARANG, karena belum ada satu pun ping pengiriman. Tanpa COALESCE panel ini
 * menampilkan "null" alih-alih nol.
 *
 * @param {string} groupBy 'kota' | 'dealer'
 */
async function fusionSourceCoverage(period, filter, groupBy) {
  const where = ['r.period = ?'];
  const params = [period];
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }

  const hitung = `
    SUM(r.customer_count) AS total,
    COALESCE(SUM(r.customer_count) FILTER (WHERE r.has_service), 0) AS servis,
    COALESCE(SUM(r.customer_count) FILTER (WHERE r.has_delivery), 0) AS kirim`;

  if (groupBy === 'dealer') {
    return store.all(store.db(), `
      SELECT r.dealer_code AS "code", d.dealer_name AS "name", ${hitung}
      FROM source_overlap r
      -- legacy_code, alasan sama dengan fusionRows(): rollup menyimpan kode numerik
      -- Excel, dealers.dealer_code adalah kode turunan nama.
      LEFT JOIN dealers d ON d.legacy_code = r.dealer_code
      WHERE ${where.join(' AND ')}
      GROUP BY r.dealer_code, d.dealer_name
      ORDER BY SUM(r.customer_count) DESC`, params);
  }

  return store.all(store.db(), `
    SELECT r.city_code AS "code",
           (SELECT MIN(city_name) FROM villages c WHERE c.city_code = r.city_code) AS "name",
           ${hitung}
    FROM source_overlap r
    WHERE ${where.join(' AND ')}
    GROUP BY r.city_code
    ORDER BY SUM(r.customer_count) DESC`, params);
}

/**
 * Bahan tiga lapisan titik di peta: berapa pelanggan per (kelurahan, dealer), dan
 * berapa di antaranya punya servis / punya pengiriman.
 *
 * Dealer ikut dikelompokkan karena warna titik di peta mengikuti dealer (registry
 * warna yang sudah ada). Kalau cuma dikelompokkan per kelurahan, titiknya harus
 * diberi satu warna karangan.
 *
 * TIDAK ADA PII di sini, dan itu disengaja: yang keluar cuma hitungan per kelurahan,
 * tidak pernah koordinat rumah. Titik KTP/Servis yang tersimpan memang centroid
 * kelurahan, sedangkan titik pengiriman adalah GPS rumah sungguhan — yang terakhir
 * itulah alasan rute ini menjawab dengan hitungan saja. Koordinat sungguhan hanya
 * lewat telusur satu Nomor Mesin, yang berpagar piiLimiter + access_log.
 */
async function fusionVillagePoints(period, filter) {
  const where = ['r.period = ?'];
  const params = [period];
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }
  // Kelurahan tidak diketahui tidak bisa digambar di peta sama sekali.
  where.push("r.village_code <> ''");

  // districtCode ikut supaya halaman bisa menyebut KECAMATAN titik itu (satuan analisis
  // sejak 2026-10-10) dan meminta daftar pelanggannya per kecamatan. villageCode tetap
  // ada karena titiknya disebar di poligon kelurahan asalnya.
  return store.all(store.db(), `
    SELECT r.village_code AS "villageCode", MIN(v.district_code) AS "districtCode",
           -- Kode dealer TURUNAN NAMA, bukan kode numerik Excel yang tersimpan di
           -- source_overlap. Peta mewarnai titik lewat dealerColor(S.registry, ...),
           -- dan registry itu berkunci kode turunan nama; tanpa terjemahan di sini
           -- tidak ada yang cocok dan SELURUH titik KTP jatuh ke abu-abu, tanpa galat.
           -- Join yang sama sudah dipakai fusionRows() dan fusionByDealer().
           -- COALESCE supaya dealer yang tidak dikenal tetap membawa kodenya sendiri,
           -- persis seperti perilaku sebelumnya, bukan berubah jadi kosong.
           COALESCE(d.dealer_code, r.dealer_code) AS "dealerCode",
           SUM(r.customer_count) AS ktp,
           COALESCE(SUM(r.customer_count) FILTER (WHERE r.has_service), 0) AS servis,
           COALESCE(SUM(r.customer_count) FILTER (WHERE r.has_delivery), 0) AS kirim
    FROM source_overlap r
    LEFT JOIN dealers d ON d.legacy_code = r.dealer_code
    LEFT JOIN villages v ON v.village_code = r.village_code
    WHERE ${where.join(' AND ')}
    GROUP BY r.village_code, r.dealer_code, d.dealer_code`, params);
}

/** Ringkasan per kota: siapa yang paling banyak, dan seberapa yakin kita. */
async function fusionByCity(period, filter) {
  // Sampai 2026-09-17 fungsi ini TIDAK menerima saringan sama sekali — panel Peringkat
  // Kota diam saja waktu Dealer diganti, persis keluhan "filternya tidak berefek".
  const where = ['r.period = ?'];
  const params = [period];
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) { where.push(POS_FILTER); params.push(filter.outletCode); }

  return store.all(store.db(), `
    SELECT city_code AS "cityCode",
           (SELECT MIN(city_name) FROM villages c WHERE c.city_code = r.city_code) AS "cityName",
           SUM(customer_count) AS total, SUM(weight_sum) AS "cwSales"
    FROM segment_rollup r WHERE ${where.join(' AND ')}
    GROUP BY city_code ORDER BY SUM(customer_count) DESC`, params);
}

/**
 * Ringkasan per dealer, berikut bahan Retention Index.
 *
 * `returning` = pelanggan yang kembali servis DEKAT rumahnya (golongan
 * loyal_verified + service_near). `delivery_near` sengaja tidak ikut: pengiriman
 * terjadi sekali di awal dan tidak membuktikan apa pun tentang pelanggan yang
 * kembali. Lihat docs/FUSION.md 2.4.
 */
async function fusionByDealer(period, filter) {
  const where = ['r.period = ?'];
  const params = [period, period];   // yang pertama untuk CTE `utama` di bawah
  if (filter && filter.cityCode) { where.push('r.city_code = ?'); params.push(filter.cityCode); }
  // Daftar kota (karesidenan). Jumlah placeholder mengikuti panjang daftarnya —
  // dibatasi 50 di routes.js, jadi tidak ada query yang melar tanpa batas.
  if (filter && filter.cityCodes && filter.cityCodes.length) {
    where.push(`r.city_code IN (${filter.cityCodes.map(() => '?').join(', ')})`);
    params.push(...filter.cityCodes);
  }
  if (filter && filter.dealerCode) {
    where.push('r.dealer_code = ?');
    params.push(filter.dealerCode);
  }
  addDealerSet(where, params, filter);
  if (filter && filter.outletCode) {
    where.push(POS_FILTER);
    params.push(filter.outletCode);
  }

  // Kota dealer = kota ASAL PEMBELI TERBANYAKNYA, bukan MIN(city_code), dan bukan
  // kota dealer itu sendiri — karena kota dealer TIDAK ADA di skema: baik `dealers`
  // maupun `outlets` tidak punya kolom kota.
  //
  // MIN() yang dipakai versi pertama salah dan terbukti salah: ASTRA MOTOR KEBUMEN
  // dapat 33.01 (Cilacap) padahal 88% pembelinya 33.05 (Kebumen); ASTRA MOTOR
  // CILACAP dapat 32.07 (Bogor) padahal 94% pembelinya 33.01 (Cilacap). Kota
  // terbanyak justru cocok dengan nama dealernya sendiri di kedua kasus.
  //
  // `citySharePct` ikut dikembalikan karena dominasinya TIDAK selalu kuat — diukur:
  // 94%, 88%, 53%, 45%, 42%. Di ujung bawah itu label kota cuma mayoritas tipis, dan
  // yang membaca layar berhak tahu bedanya. Menurunkan kota dari koordinat pos
  // ditolak: cuma 55 dari 78 dealer punya pos berkoordinat, jadi 23 dealer akan
  // kehilangan labelnya demi ketepatan yang tidak seluruhnya bisa dicapai.
  //
  // JEBAKAN BACA: kalau `cityCode` diisi (filter Kota aktif), `citySharePct` SELALU
  // 100% — bukan karena dealernya terpusat, tapi karena barisnya memang sudah
  // disaring ke kota itu saja. Yang menampilkannya wajib menyembunyikan persentase
  // ini waktu filter kota sedang aktif; angkanya cuma bermakna pada Kota = Semua.
  return store.all(store.db(), `
    WITH utama AS (
      SELECT DISTINCT ON (dealer_code) dealer_code, city_code,
             SUM(customer_count) AS n
      FROM segment_rollup
      WHERE period = ?
      GROUP BY dealer_code, city_code
      ORDER BY dealer_code, SUM(customer_count) DESC, city_code
    )
    SELECT r.dealer_code AS "dealerCode", d.dealer_name AS "dealerName",
           -- DUA kosakata kode berdampingan, dan itu disengaja.
           --
           -- "dealerCode" tetap kode numerik Excel yang tersimpan di rollup. JANGAN
           -- ditukar artinya: /v1/metrik/dealer/:dealer mencocokkan field ini dengan
           -- parameter URL-nya (yang memang numerik, karena rute itu TIDAK melewatkan
           -- parameternya ke legacyDealerCode), dan menukarnya akan mengosongkan nama
           -- dealer di sana tanpa satu pun galat.
           --
           -- "dealerFilterCode" kode turunan nama, satu-satunya yang dikenal bilah
           -- filter di halaman. Dipakai klik-untuk-menyaring di Peringkat Dealer;
           -- mengirim kode numerik ke setScope() menghasilkan saringan yang tidak
           -- pernah cocok - halaman kosong tanpa penjelasan.
           d.dealer_code AS "dealerFilterCode",
           u.city_code AS "cityCode",
           (SELECT MIN(city_name) FROM villages vc WHERE vc.city_code = u.city_code)
             AS "cityName",
           ROUND(u.n * 100.0 / NULLIF(SUM(r.customer_count), 0), 0) AS "citySharePct",
           SUM(r.customer_count) AS total, SUM(r.weight_sum) AS "cwSales",
           SUM(CASE WHEN r.segment IN ('loyal_verified', 'service_near')
                    THEN r.customer_count ELSE 0 END) AS returning
    FROM segment_rollup r
    -- legacy_code, alasan sama dengan fusionRows() di atas.
    LEFT JOIN dealers d ON d.legacy_code = r.dealer_code
    LEFT JOIN utama u ON u.dealer_code = r.dealer_code
    WHERE ${where.join(' AND ')}
    GROUP BY r.dealer_code, d.dealer_name, d.dealer_code, u.city_code, u.n
    ORDER BY SUM(r.customer_count) DESC`, params);
}

/**
 * Rincian satu nomor mesin — PII.
 *
 * Mengembalikan nama, alamat, dan titik rumah, jadi rutenya WAJIB lewat piiLimiter
 * dan mencatat aksesnya. null kalau database PII memang tidak ada: aplikasi harus
 * tetap jalan penuh tanpanya.
 */
async function fusionEngineDetail(engineNo) {
  const pii = store.customers();
  if (!pii) return null;

  const fusion = await store.one(pii, `
    SELECT engine_no AS "engineNo", period, village_code AS "villageCode",
           city_code AS "cityCode", dealer_code AS "dealerCode",
           ktp_lat AS "ktpLat", ktp_lng AS "ktpLng",
           service_lat AS "serviceLat", service_lng AS "serviceLng",
           service_count AS "serviceCount",
           delivery_lat AS "deliveryLat", delivery_lng AS "deliveryLng",
           delivery_count AS "deliveryCount",
           dist_service_m AS "distServiceM", dist_delivery_m AS "distDeliveryM",
           segment, weight, kpi_radius_m AS "kpiRadiusM", computed_at AS "computedAt"
    FROM customer_fusion WHERE engine_no = ?`, [engineNo]);
  if (!fusion) return null;

  const ktp = await store.one(pii, `
    SELECT name, address, village_text AS "villageText", district_text AS "districtText",
           village_code AS "villageCode", resolve_status AS "resolveStatus", period
    FROM customer_ktp WHERE engine_no = ? ORDER BY period DESC LIMIT 1`, [engineNo]);

  const services = await store.all(pii, `
    SELECT period, village_text AS "villageText", district_text AS "districtText",
           city_text AS "cityText", service_type AS "serviceType",
           village_code AS "villageCode", resolve_status AS "resolveStatus"
    FROM service_visit WHERE engine_no = ? ORDER BY period DESC`, [engineNo]);

  const pings = await store.all(pii, `
    SELECT sent_at AS "sentAt", lat, lng, accuracy_m AS "accuracyM",
           location_text AS "locationText", courier_name AS "courierName"
    FROM delivery_ping WHERE engine_no = ? ORDER BY sent_at DESC LIMIT 50`, [engineNo]);

  return { fusion, ktp, services, pings };
}

/**
 * Daftar pelanggan satu kantong (KECAMATAN, dealer) — RUTE PII, bahan panel titik peta.
 *
 * Kantongnya kecamatan sejak 2026-10-10. Titik tetap disebar di kelurahan asalnya
 * supaya sebarannya aktual, tapi yang diklik orang dibaca sebagai kecamatan; daftarnya
 * tetap menyebut desa tiap orang (villageName) — keterangan orang tidak dipotong.
 *
 * KENAPA ADA. Titik di peta sengaja TIDAK membawa nomor mesin (docs/FUSION.md 3.1):
 * muatan petanya melintasi seluruh wilayah cakupan sekaligus, dan menaruh pengenal
 * per orang di sana sama saja menaruh seluruh basis data konsumen di browser. Yang
 * dibawa titik cuma kelurahan + dealer, dan itu justru cukup: identitasnya diminta
 * TERPISAH, satu kantong per permintaan, lewat pagar PII yang sudah ada.
 *
 * `LEFT JOIN LATERAL ... ORDER BY period DESC LIMIT 1`, BUKAN join biasa pada
 * `k.period = f.period`. Baris KTP satu mesin bisa ada di beberapa periode, dan
 * periode fusion tidak selalu sama dengan periode KTP terbarunya — join naif akan
 * mengembalikan nama KOSONG untuk orang yang datanya justru lengkap, tanpa galat
 * apa pun. Ini menyamakan perilakunya dengan fusionEngineDetail() di atas.
 *
 * Batas 200 keras, dan SENGAJA tidak dinaikkan waktu kantongnya melebar ke kecamatan:
 * batas yang longgar di rute PII adalah jalan penyedotan yang menunggu dipakai.
 * Gantinya `total`, supaya layar berkata "menampilkan 200 dari M", bukan diam.
 *
 * @returns {{rows: Array, total: number}|null} null kalau database PII tidak ada — fiturnya mati, sisanya
 *   jalan penuh (aturan DROP DATABASE astra_customers).
 */
async function fusionDistrictCustomers(districtCode, opsi) {
  const pii = store.customers();
  if (!pii) return null;

  const desa = await villagesOfDistrict(districtCode);
  if (!desa.size) return { rows: [], total: 0 };

  const o = opsi || {};
  const where = ['f.village_code = ANY(?)'];
  const params = [[...desa.keys()]];
  // Kode dealer di SINI kosakata numerik lama (fusion-store.js menulis r.dealerCode
  // yang sama ke customer_fusion dan source_overlap). Penerjemahan dari kode turunan
  // nama yang dibawa titik peta dilakukan pemanggilnya lewat legacyDealerCode().
  if (o.dealerCode) { where.push('f.dealer_code = ?'); params.push(o.dealerCode); }
  if (o.period) { where.push('f.period = ?'); params.push(o.period); }

  const rows = await store.all(pii, `
    SELECT f.engine_no AS "engineNo", f.period, f.segment,
           f.dealer_code AS "dealerCode", f.village_code AS "villageCode",
           COUNT(*) OVER () AS total,
           f.service_count AS "serviceCount",
           f.delivery_count AS "deliveryCount",
           k.name
    FROM customer_fusion f
    LEFT JOIN LATERAL (
      SELECT name FROM customer_ktp
      WHERE engine_no = f.engine_no ORDER BY period DESC LIMIT 1
    ) k ON TRUE
    WHERE ${where.join(' AND ')}
    ORDER BY k.name NULLS LAST, f.engine_no
    LIMIT ?`, params.concat([Math.min(Number(o.limit) || 200, 200)]));
  return withVillageNames(rows, desa);
}

module.exports = {
  resolveVillageByName,
  fusionDistrictCustomers,
  latestFusionPeriod, fusionTotals, fusionRows, fusionByCity, fusionByDealer,
  fusionEngineDetail, setAppConfig, fusionMatrix, fusionOverlap, legacyDealerCode,
  legacyCodesOfCities, legacyCodesOfDistricts, dealerBorderDistricts, allTargets, saveTarget,
  fusionSourceCoverage, fusionVillagePoints,
  summary, unmatched, imports, periodSummary, periodDataSummary,
  serviceVisits, deliveryPings, deleteSourcePeriod,
  customersInDistrict, browseCustomers, hasCustomers, logCustomerAccess, updateOutlet,
  resetOutlets, allDealerRings, allPosCoverage, districts, saveDealerRings, savePosCoverage,
  resolveDealer, createOutlet, deletePeriod,
  listDealers, createDealer, updateDealer, deleteDealer, listOutletsForImport,
  aliases, saveAlias, deleteAlias, latestUnmatchedPeriod, unmatchedWithSuggestions,
  BROWSE_LIMIT,
};
