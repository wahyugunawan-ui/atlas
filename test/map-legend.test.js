/**
 * Legenda peta, label status kecamatan, dan titik servis/pengiriman (2026-12-20). Diuji lewat
 * modul frontend sebenarnya, tanpa browser.
 *
 * Yang dijaga:
 * 1. Legenda memuat SEMUA lambang peta, dan warnanya sama dengan yang dipakai peta
 *    (MAP_COLORS): servis kuning, pengiriman hijau, contoh warna di Opsi Peta ikut sama.
 * 2. Sorotan di legenda mengikuti tombol yang tersedia: ring dealer, atau Kec. Tercover bila
 *    satu pos dipilih.
 * 3. Label status: satu kategori per kecamatan bila dealer dipilih (ring tanpa penjualan tetap
 *    "0 unit"), satu baris per kategori bila tidak; jumlahnya = baris yang sedang tampil.
 * 4. Tombol mata hanya mengubah label dan zoom namanya; label tidak disusun ulang tanpa sebab.
 * 5. Peta yang pendek tidak habis oleh jarak tepi waktu dipaskan.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = (name) => pathToFileURL(path.join(__dirname, '../frontend/js', name)).href;

const elemen = (tambahan = {}) => ({ innerHTML: '', textContent: '', title: '', style: {}, atribut: {},
  setAttribute(k, v) { this.atribut[k] = v; }, classList: { add() {}, remove() {}, toggle() {} }, ...tambahan });
const ikon = {};
const elements = { legend: elemen(), toast: elemen(), 'btn-status-kec': elemen({ querySelector: () => ikon }) };
global.document = { getElementById: (id) => elements[id] || null, addEventListener() {} };
global.window = { syncGroupControls() {}, renderAll() {}, anyGroupEditing: () => false };
global.requestAnimationFrame = (fn) => fn();

(async () => {
  const { S, makeFilter } = await import(url('state.js'));
  const filters = await import(url('filters.js'));
  const stats = await import(url('sales-stats.js'));
  const { MAP_COLORS, RAMP } = await import(url('colors.js'));
  const render = await import(url('render.js'));
  const map = await import(url('map.js'));
  const f = filters.pageFilters();

  Object.assign(f, makeFilter());
  Object.assign(S, {
    registry: { order: [], colors: {} }, navigationHistory: [],
    districtByCode: { KA: { code: 'KA', name: 'Mlati', cityCode: '34.04' }, KB: { code: 'KB', name: 'Depok', cityCode: '34.04' },
      KC: { code: 'KC', name: 'Kotagede', cityCode: '34.71' }, KD: { code: 'KD', name: 'Ngaglik', cityCode: '34.04' } },
    dealers: [{ code: 'D1', cityCode: '34.04', districtCode: 'KA' }, { code: 'D2', cityCode: '34.04', districtCode: 'KB' }],
    dealerRings: { D1: { KB: 1, KD: 2 }, D2: { KA: 2 } }, dealerBorder: {}, outletByCode: {}, realOutlets: [],
    sales: [
      { period: '2026-08', district: 'KA', dealer: 'D1', outlet: 'X', units: 10 },
      { period: '2026-08', district: 'KB', dealer: 'D1', outlet: 'X', units: 1200 },
      { period: '2026-08', district: 'KC', dealer: 'D1', outlet: 'X', units: 3 },
      { period: '2026-08', district: 'KA', dealer: 'D2', outlet: 'X', units: 7 },
      { period: '2026-08', district: 'KA', dealer: 'D2', outlet: 'X', units: 1 },
    ],
  });
  S.dealerByCode = Object.fromEntries(S.dealers.map((d) => [d.code, d]));

  /* --- 1. legenda lengkap, warnanya warna peta --- */
  render.renderLegend({ KA: 5, KB: 9 }, [1, 2, 3, 4], 'unit');
  const legenda = elements.legend.innerHTML;
  ['Jumlah Unit per Kecamatan', 'Tanpa penjualan', 'Batas kecamatan', 'Batas kabupaten', 'Kecamatan dipilih',
    'Lokasi', 'Ring 1', 'Ring 2', 'Ring 3', 'Others', 'Pelwil', 'Titik KTP', 'Titik servis', 'Titik pengiriman',
    'Dealer', 'Pos'].forEach((teks) => assert.ok(legenda.includes(`>${teks}<`), `"${teks}" tidak ada di legenda`));
  [...RAMP, MAP_COLORS.home, ...Object.values(MAP_COLORS.ring), MAP_COLORS.others, MAP_COLORS.violation, MAP_COLORS.ktp,
    MAP_COLORS.service, MAP_COLORS.delivery, MAP_COLORS.deliveryLine, MAP_COLORS.emptyDistrictLine, MAP_COLORS.cityLine,
    MAP_COLORS.selectedLine].forEach((warna) => assert.ok(legenda.includes(warna), `warna ${warna} di peta tidak dijelaskan legenda`));
  // Warna HARUS di baris keterangannya sendiri: dua warna yang tertukar sama-sama "ada" di legenda.
  [['Lokasi', MAP_COLORS.home], ['Ring 1', MAP_COLORS.ring[1]], ['Ring 2', MAP_COLORS.ring[2]], ['Ring 3', MAP_COLORS.ring[3]],
    ['Others', MAP_COLORS.others], ['Pelwil', MAP_COLORS.violation], ['Titik KTP', MAP_COLORS.ktp],
    ['Titik servis', MAP_COLORS.service], ['Titik pengiriman', MAP_COLORS.delivery], ['Batas kabupaten', MAP_COLORS.cityLine],
  ].forEach(([teks, warna]) => {
    const baris = legenda.split('<div class="lg-baris').find((b) => b.includes(`>${teks}<`));
    assert.ok(baris.includes(`background:${warna};`), `baris legenda "${teks}" tidak memakai warna ${warna}`);
  });
  assert.match(legenda, /marker-outlet dealer"[\s\S]*ph-buildings[\s\S]*marker-outlet pos"[\s\S]*ph-storefront/,
    'ikon legenda harus marker yang sama dengan di peta');

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [sr, sg, sb] = rgb(MAP_COLORS.service);
  assert.ok(sr > 200 && sg > 150 && sb < 90, `titik servis ${MAP_COLORS.service} bukan kuning`);
  for (const warna of [MAP_COLORS.delivery, MAP_COLORS.deliveryLine]) {
    const [r, g, b] = rgb(warna);
    assert.ok(g > 2 * r && g > 2 * b, `titik pengiriman ${warna} bukan hijau`);
  }
  const mapSource = fs.readFileSync(path.join(__dirname, '../frontend/js/map.js'), 'utf8');
  assert.match(mapSource, /addImage\('kotak-servis', ikonKotak\(12, rgb\(MAP_COLORS\.service\), rgb\(MAP_COLORS\.serviceLine\)\)\)/);
  assert.match(mapSource, /id: 'kirim-titik'[\s\S]{0,400}'circle-color': MAP_COLORS\.delivery,[\s\S]{0,200}'circle-stroke-color': MAP_COLORS\.deliveryLine/);
  const html = fs.readFileSync(path.join(__dirname, '../frontend/index.html'), 'utf8');
  [['servis', MAP_COLORS.service], ['kirim', MAP_COLORS.delivery], ['ktp', MAP_COLORS.ktp]].forEach(([jenis, warna]) => {
    const baris = html.split('\n').find((b) => b.includes(`id="opt-titik-${jenis}"`));
    assert.ok(baris.includes(`background:${warna}`), `contoh warna titik ${jenis} di Opsi Peta bukan ${warna}`);
  });

  /* --- 2. sorotan mengikuti tombol yang tersedia --- */
  assert.doesNotMatch(legenda, /Tercover/);
  f.outletCode = 'P1';
  render.renderLegend({ KA: 5 }, [1, 2, 3, 4], 'unit');
  assert.match(elements.legend.innerHTML, /Tercover 1[\s\S]*Tercover 2/);
  assert.doesNotMatch(elements.legend.innerHTML, />Ring 1</, 'satu pos dipilih: yang bisa disorot Kec. Tercover, bukan ring');
  f.outletCode = 'ALL';

  /* --- 3. label status --- */
  const rows = filters.activeRows();
  assert.deepEqual(map.districtStatusText(rows, 'D1'), {
    KA: 'Lokasi · 10 unit', KB: 'Ring 1 · 1.200 unit', KC: 'Pelwil · 3 unit', KD: 'Ring 2 · 0 unit',
  }, 'dealer dipilih: satu status per kecamatan, dealer lain tidak ikut, ring tanpa penjualan tetap 0 unit');
  assert.deepEqual(map.districtStatusText(rows, null), {
    KA: 'Lokasi · 10 unit\nRing 2 · 8 unit', KB: 'Ring 1 · 1.200 unit', KC: 'Pelwil · 3 unit',
  }, 'tanpa dealer: satu baris per status, dijumlah semua dealer; ring kosong tidak disebut');
  const total = [...stats.districtStatusLines(rows, null, (c) => ({ ringMap: S.dealerRings[c], info: filters.dealerRegionInfo(c) })).values()]
    .flat().reduce((s, l) => s + l.units, 0);
  assert.equal(total, 1221, 'unit di label tidak sama dengan unit yang sedang tampil');

  /* --- 4. tombol mata --- */
  const properti = {};
  const zoom = {};
  let susunUlang = 0;
  S.map = {
    getLayer: () => true, setFilter() {}, setPaintProperty() {}, getZoom: () => 7, getSource: () => ({ setData() {} }),
    setLayerZoomRange: (id, min) => { zoom[id] = min; },
    setLayoutProperty: (id, nama, nilai) => { if (id === 'kec-status' && nama === 'text-field') susunUlang++; properti[`${id}.${nama}`] = nilai; },
  };
  S.layersReady = true;
  S.markers = []; S.dealerMarkers = [];
  assert.equal(S.districtStatus, false, 'label status harus mati bawaan');
  map.redrawMap();
  assert.equal(properti['kec-status.visibility'], 'none');
  assert.equal(susunUlang, 0, 'label mati tidak perlu dihitung');
  const zoomMati = zoom['kec-nama'];
  map.toggleDistrictStatus();
  assert.equal(properti['kec-status.visibility'], 'visible');
  assert.equal(elements['btn-status-kec'].atribut['aria-pressed'], 'true');
  assert.match(ikon.className, /ph-eye$/);
  assert.ok(zoom['kec-nama'] < zoomMati, 'nama kecamatan harus ikut muncul dari zoom yang lebih jauh');
  assert.match(JSON.stringify(properti['kec-status.text-field']), /Lokasi · 10 unit/);
  assert.match(elements.toast.textContent, /Perbesar peta/, 'di zoom jauh harus diberi tahu kenapa labelnya sedikit');
  map.redrawMap();
  assert.equal(susunUlang, 1, 'isi sama: label tidak disusun ulang (berkedip di tiap gambar ulang)');
  filters.setScope('dealer', 'D2');
  map.redrawMap();
  assert.equal(susunUlang, 2);
  const labelD2 = JSON.stringify(properti['kec-status.text-field']);
  assert.doesNotMatch(labelD2, /1\.200/, 'label tidak mengikuti dealer terpilih');
  assert.match(labelD2, /"KB":"Lokasi · 0 unit"/, 'dealer dipilih di peta: lokasinya tanpa penjualan tetap "0 unit"');
  map.toggleDistrictStatus();
  assert.equal(properti['kec-status.visibility'], 'none');
  assert.equal(zoom['kec-nama'], zoomMati, 'zoom nama kecamatan harus kembali');
  assert.match(ikon.className, /ph-eye-slash$/);

  /* --- 5. jarak tepi waktu peta dipaskan --- */
  for (const tinggi of [280, 320, 460, 900]) {
    const p = map.fitPadding(tinggi, true);
    assert.ok(tinggi - p.top - p.bottom > tinggi * 0.6, `peta setinggi ${tinggi}px: jarak tepi menyisakan terlalu sedikit`);
  }
  assert.ok(map.fitPadding(1200, true).top <= 90);
  assert.equal(map.fitPadding(460, false), 50);

  console.log('OK map-legend — legenda memuat semua lambang dengan warna peta, label status per kecamatan ' +
    'dengan/tanpa dealer, tombol mata mati bawaan, titik servis kuning dan pengiriman hijau, jarak tepi peta pendek');
})().catch((error) => { console.error(error); process.exitCode = 1; });
