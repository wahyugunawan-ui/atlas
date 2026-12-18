/**
 * Revisi 2026-12-18: tabel Detail Ring per Dealer, kategori ring di tooltip kecamatan,
 * kalimat jangkauan yang bisa dibaca orang, dan "Per Pos" Sales Contribution yang benar-benar
 * berisi pos. Diuji lewat modul frontend sebenarnya, tanpa database dan tanpa browser.
 *
 * Yang dijaga (sifatnya, bukan bentuk kodenya):
 * 1. Tabel ring: persen tiap baris berjumlah tepat 100,0; kontribusi terhadap total wilayah;
 *    dealer terdaftar tanpa penjualan tetap tampil tanpa angka karangan; Grand Total = jumlah.
 * 2. Tampilan Unit/%/keduanya benar-benar mengubah kolom; sel kategori nol tidak bisa diklik.
 * 3. CSV memakai titik koma dan desimal koma (Excel Indonesia), selalu lengkap.
 * 4. Tooltip kecamatan menyebut ring per dealer (termasuk dealer tanpa penjualan yang
 *    kecamatannya masuk ring-nya), tanpa baris kabupaten dan tanpa "% dalam jangkauan".
 * 5. Per Pos TIDAK PERNAH memuat baris proxy tingkat dealer; dummy berjumlah tepat sisa
 *    dealer; yang tidak bisa ditempatkan dilaporkan, bukan hilang.
 * 6. Strip ringkasan atas saat dealer dipilih: tabel ring SEMUA dealer (tidak menyusut ke
 *    kabupaten/dealer terpilih), periode tetap berlaku, baris terpilih bertanda fokus dan tidak
 *    bisa "diganti ke dirinya sendiri", panel kecamatan tetap kartu, gulir menengahkan baris.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = (name) => pathToFileURL(path.join(__dirname, '../frontend/js', name)).href;

const elements = {};
for (const id of ['tooltip', 'treemap-catatan', 'map-shell', 'kelurahanDetailPanel', 'ringkas-utama', 'fs-ringkas-utama']) {
  const kelas = new Set();
  elements[id] = { innerHTML: '', textContent: '', style: {}, classList: {
    add: (...c) => c.forEach((x) => kelas.add(x)), remove: (...c) => c.forEach((x) => kelas.delete(x)),
    toggle() {}, contains: (c) => kelas.has(c) } };
}
global.document = { getElementById: (id) => elements[id] || null, addEventListener() {} };
global.window = { syncGroupControls() {}, renderAll() {} };
global.requestAnimationFrame = (fn) => fn();
global.ApexCharts = class { render() {} destroy() {} };

(async () => {
  const { S, makeFilter } = await import(url('state.js'));
  const filters = await import(url('filters.js'));
  const stats = await import(url('sales-stats.js'));
  const ringTable = await import(url('ring-table.js'));
  const outlets = await import(url('outlets.js'));
  const render = await import(url('render.js'));

  /* --- data uji: Sleman (34.04) dan Kota Yogyakarta (34.71) --- */
  Object.assign(filters.pageFilters(), makeFilter());
  Object.assign(S, {
    layersReady: false, navigationHistory: [], radiusM: 5000,
    registry: { order: ['D1', 'D2', 'D3'], colors: {} },
    districtByCode: {
      KA: { code: 'KA', name: 'Mlati', cityCode: '34.04', cityName: 'Sleman' },
      KB: { code: 'KB', name: 'Depok', cityCode: '34.04', cityName: 'Sleman' },
      KC: { code: 'KC', name: 'Kotagede', cityCode: '34.71', cityName: 'Kota Yogyakarta' },
    },
    allDistrictByCode: {},
    cityNames: { '34.04': 'Sleman', '34.71': 'Kota Yogyakarta' },
    dealers: [{ code: 'D1', name: 'Dealer Satu', cityCode: '34.04', districtCode: 'KA' },
      { code: 'D2', name: 'Dealer Dua', cityCode: '34.04', districtCode: 'KB' },
      { code: 'D3', name: 'Dealer Tiga', cityCode: '34.71', districtCode: 'KC' }],
    dealerNames: { D1: 'Dealer Satu', D2: 'Dealer Dua', D3: 'Dealer Tiga' },
    dealerRings: { D1: { KB: 1 }, D2: { KA: 2 }, D3: {} }, dealerBorder: {},
    coverage: { X1: { KA: 0.06 } },
  });
  S.dealerByCode = Object.fromEntries(S.dealers.map((d) => [d.code, d]));
  const info = (code) => ({ ringMap: S.dealerRings[code], info: filters.dealerRegionInfo(code) });

  /* --- 1. tabel ring per dealer --- */
  const rows = [
    { dealer: 'D1', district: 'KA', units: 10 },   // Lokasi D1
    { dealer: 'D1', district: 'KC', units: 30 },   // di luar kota D1, tak ditoleransi: Pelwil
    { dealer: 'D2', district: 'KB', units: 20 },   // Lokasi D2
  ];
  const tabel = stats.dealerRingTable(rows, info, ['D1', 'D2', 'D3']);
  assert.deepEqual(tabel.lines.map((l) => l.code), ['D1', 'D2', 'D3'], 'urut total tertinggi, dealer tanpa penjualan di akhir');
  const d1 = tabel.lines[0];
  assert.equal(d1.total, 40);
  assert.ok(Math.abs(d1.contribution - 66.6667) < 0.001, 'kontribusi D1 = 40 dari 60');
  assert.deepEqual([d1.units.lokasi, d1.units.violation], [10, 30]);
  assert.deepEqual([d1.percent.lokasi, d1.percent.violation], [25, 75]);
  tabel.lines.filter((l) => l.percent).forEach((l) => {
    const jumlah = stats.RING_CATEGORIES.reduce((s, k) => s + l.percent[k], 0);
    assert.ok(Math.abs(jumlah - 100) < 1e-9, `persen ${l.code} harus berjumlah 100, dapat ${jumlah}`);
  });
  const d3 = tabel.lines[2];
  assert.equal(d3.total, 0);
  assert.equal(d3.percent, null, 'dealer tanpa penjualan: persen null ("—"), bukan enam nol');
  assert.equal(tabel.grand.total, 60);
  assert.equal(tabel.grand.contribution, 100);
  for (const k of stats.RING_CATEGORIES) {
    assert.equal(tabel.grand.units[k], tabel.lines.reduce((s, l) => s + l.units[k], 0),
      `Grand Total unit ${k} harus jumlah barisnya`);
  }
  assert.deepEqual([tabel.grand.percent.lokasi, tabel.grand.percent.violation], [50, 50]);

  /* --- 2. HTML tabel: kolom mengikuti tampilan, sel nol tidak bisa diklik --- */
  const names = S.dealerNames;
  const semua = ringTable.ringTableHtml(tabel, { view: 'semua', names, basis: 'karesidenan' });
  const hanyaUnit = ringTable.ringTableHtml(tabel, { view: 'unit', names });
  const hanyaPersen = ringTable.ringTableHtml(tabel, { view: 'persen', names });
  const hitung = (html, re) => (html.match(re) || []).length;
  assert.equal(hitung(semua, /<th class="rt-grup/g), 2, 'tampilan "Unit & %" harus punya dua grup kolom');
  assert.equal(hitung(hanyaUnit, /<td class="rt-num rt-pct/g), 0, 'tampilan Unit masih memuat kolom persen');
  assert.equal(hitung(hanyaPersen, /<td class="rt-num rt-unit/g), 0, 'tampilan % masih memuat kolom unit');
  assert.match(semua, /data-rt-dealer="D1" data-rt-kat="violation"/, 'sel Pelwil D1 harus bisa diklik ke peta');
  assert.doesNotMatch(semua, /data-rt-dealer="D1" data-rt-kat="1"/, 'sel nol tidak boleh bisa diklik');
  assert.match(semua, /<tfoot>[\s\S]*Grand Total[\s\S]*60/, 'Grand Total hilang');
  assert.match(semua, /rt-pelwil/, 'Pelwil > 0 harus ditandai');
  assert.match(semua, /Kontribusi dealer ke karesidenan/);
  assert.doesNotMatch(ringTable.ringTableHtml(tabel, { names: { D1: '<img onerror=x>' } }), /<img/, 'nama dealer tidak ter-escape');

  /* --- 3. cari + urut --- */
  assert.deepEqual(ringTable.visibleLines(tabel.lines, { query: 'dua', names }).map((l) => l.code), ['D2']);
  assert.deepEqual(ringTable.visibleLines(tabel.lines, { query: 'd3', names }).map((l) => l.code), ['D3'], 'cari harus kena kode juga');
  assert.deepEqual(ringTable.visibleLines(tabel.lines, { sort: { key: 'p:lokasi', dir: 'desc' }, names })
    .map((l) => l.code), ['D2', 'D1', 'D3'], 'urut persen Lokasi menurun');
  assert.deepEqual(ringTable.visibleLines(tabel.lines, { sort: { key: 'name', dir: 'asc' }, names })
    .map((l) => l.code), ['D2', 'D1', 'D3'], 'urut nama A-Z');

  /* --- 4. CSV --- */
  const csv = ringTable.ringTableCsv(tabel, { names }).split('\r\n');
  assert.equal(csv[0].split(';').length, 16, 'CSV harus 16 kolom, apa pun tampilan di layar');
  assert.match(csv[1], /^D1;Dealer Satu;40;66,67;10;0;0;0;0;30;25,00;/, 'baris CSV D1 salah');
  assert.match(csv[csv.length - 1], /^;Grand Total;60;100,00;/);

  /* --- 5. kategori ring satu kecamatan (tooltip) --- */
  const labels = stats.districtRingLabels('KA', rows, ['D1', 'D2', 'D3'], info);
  assert.deepEqual(labels, [{ code: 'D1', category: 'lokasi', units: 10 },
    { code: 'D2', category: 2, units: 0 }],
  'KA: Lokasi D1 (berjualan) dan Ring 2 D2 (tanpa penjualan tetap disebut); Pelwil D3 tanpa penjualan bukan informasi');
  assert.deepEqual(stats.districtRingLabels('KC', rows, [], info).map((l) => [l.code, l.category]), [['D1', 'violation']],
    'dealer yang BERJUALAN disebut apa pun kategorinya');
  assert.equal(stats.ringCategoryLabel('violation'), 'Pelanggaran Wilayah');

  /* --- 6. kalimat jangkauan --- */
  assert.equal(stats.coverageSentence(1.8, 30, 5000),
    'Perkiraan 2 dari 30 unit (6%) dibeli konsumen yang tinggal ≤ 5 km dari dealer/pos penjualnya.');
  assert.equal(stats.coverageSentence(0, 0, 5000), null, 'tanpa yang bisa dihitung: null, bukan 0%');
  assert.doesNotMatch(stats.coverageSentence(3, 10, 7000), /dalam jangkauan/);

  /* --- 7. tooltip kecamatan --- */
  S.outletByCode = { X1: { code: 'X1', dealerCode: 'D1', synthetic: true } };
  S.sales = [{ period: '2026-08', district: 'KA', dealer: 'D1', outlet: 'X1', units: 30 }];
  outlets.resetDistrictTooltipCache();
  outlets.showDistrictTooltip('KA', { clientX: 1, clientY: 1 });
  const tip = elements.tooltip.innerHTML;
  assert.match(tip, /Kec\. Mlati/);
  assert.match(tip, /<b>30<\/b> unit terjual/);
  assert.match(tip, /Lokasi<\/span><span[^>]*>Dealer Satu/, 'kategori ring dealer yang berjualan tidak disebut');
  assert.match(tip, /Ring 2<\/span><span[^>]*>Dealer Dua/, 'ring dealer tanpa penjualan tidak disebut');
  assert.match(tip, /Perkiraan 2 dari 30 unit \(6%\)/, 'kalimat jangkauan baru tidak tampil');
  assert.doesNotMatch(tip, /dalam jangkauan/, '"% dalam jangkauan" lama masih tampil');
  assert.doesNotMatch(tip, /Sleman|penjualan di \d+ kecamatan/, 'baris kabupaten harus dihapus dari tooltip');
  // Satu dealer terpilih yang kecamatannya di luar ring: disebut "di luar ring", bukan kosong.
  filters.pageFilters().dealerCode = 'D3';
  outlets.showDistrictTooltip('KB', { clientX: 1, clientY: 1 });
  assert.match(elements.tooltip.innerHTML, /Di luar ring Dealer Tiga/);
  filters.pageFilters().dealerCode = 'ALL';

  /* --- 8. Per Pos: hanya pos fisik, dummy tepat sisa, sisa tak tertempatkan dilaporkan --- */
  const pos = [
    { code: 'P1a', dealerCode: 'D1', name: 'Pos 1A' }, { code: 'P1b', dealerCode: 'D1', name: 'Pos 1B' },
    { code: 'P2', dealerCode: 'D2', name: 'Pos 2' },
  ];
  S.realOutlets = pos;
  S.outletByCode = Object.fromEntries([...pos.map((o) => [o.code, { ...o, dealerName: S.dealerNames[o.dealerCode] }]),
    ...['X1', 'X2', 'X3'].map((c, i) => [c, { code: c, dealerCode: `D${i + 1}`, synthetic: true, name: `Dealer ${i + 1}` }])]);
  const posRows = [
    { dealer: 'D1', outlet: 'X1', units: 50 }, { dealer: 'D1', outlet: 'P1a', units: 10 },
    { dealer: 'D2', outlet: 'P2', units: 20 }, { dealer: 'D2', outlet: 'X2', units: 5 },
    { dealer: 'D3', outlet: 'X3', units: 40 },
  ];
  const posByDealer = new Map([['D1', ['P1a', 'P1b']], ['D2', ['P2']]]);
  const nyata = (c) => Boolean(S.outletByCode[c]) && !S.outletByCode[c].synthetic;
  const hasil = stats.posSalesTotals(posRows, posByDealer, nyata);
  assert.deepEqual(Object.fromEntries(hasil.units), { P1a: 10, P1b: 50, P2: 20 });
  assert.deepEqual([...hasil.dummy], ['P1b'], 'hanya pos tanpa angka nyata yang dummy');
  assert.equal(hasil.unassigned, 45, 'D2 (semua posnya nyata) 5 + D3 (tanpa pos) 40');
  assert.deepEqual([...hasil.dealersWithoutPos], ['D3']);
  assert.equal([...hasil.units.values()].reduce((a, b) => a + b, 0) + hasil.unassigned, 125, 'unit hilang atau tercipta');
  // Pembulatan dummy berjumlah TEPAT sisa dealer. 3 unit ke 3 pos: dibulatkan sendiri-sendiri
  // jumlahnya 2 (diukur), jadi kasus ini memang menjaga pembagian sisa terbesar.
  for (const n of [3, 101]) {
    const hasilN = stats.posSalesTotals([{ dealer: 'D9', outlet: 'X9', units: n }],
      new Map([['D9', ['Q1', 'Q2', 'Q3']]]), (c) => c.startsWith('Q'));
    assert.equal([...hasilN.units.values()].reduce((a, b) => a + b, 0), n, `unit dummy tidak berjumlah tepat sisa ${n}`);
  }

  const totals = render.totalsByMode(posRows, 'pos');
  assert.deepEqual(Object.keys(totals).sort(), ['P1a', 'P1b', 'P2'], 'Per Pos masih memuat baris proxy dealer');
  const catatan = render.treemapNoteHtml('pos', totals, 125);
  assert.match(catatan, /45 unit \(36,00%\) tidak tampil karena 1 dealer belum punya pos fisik/);
  assert.match(catatan, /angka contoh \(dummy\)/);
  const tipPos = render.treemapTooltipHtml('pos', 'P1b', totals, 125, { D1: 60 });
  assert.match(tipPos, /Pos 1B[\s\S]*Total unit[\s\S]*>50<[\s\S]*Kontribusi[\s\S]*40,00%[\s\S]*Porsi di dealernya[\s\S]*83,33%/);
  assert.match(tipPos, /dummy/);
  const tipDealer = render.treemapTooltipHtml('dealer', 'D1', { D1: 60, D2: 25 }, 125, null);
  assert.match(tipDealer, /Dealer Satu[\s\S]*>60<[\s\S]*48,00%/, 'tooltip dealer harus memuat unit dan % kontribusi');

  /* --- 9. strip ringkasan atas = tabel ring dealer terpilih --- */
  S.sales = [
    { period: '2026-08', district: 'KA', dealer: 'D1', outlet: 'X1', units: 10 },
    { period: '2026-08', district: 'KC', dealer: 'D1', outlet: 'X1', units: 30 },
    { period: '2026-08', district: 'KB', dealer: 'D2', outlet: 'X2', units: 20 },
    { period: '2026-08', district: 'KC', dealer: 'D3', outlet: 'X3', units: 40 },
    { period: '2026-07', district: 'KB', dealer: 'D2', outlet: 'X2', units: 900 }, // di luar periode
  ];
  Object.assign(filters.pageFilters(), makeFilter(), { from: '2026-08', to: '2026-08' });
  filters.setScope('dealer', 'D1');
  assert.equal(filters.pageFilters().cityCode, '34.04', 'prasyarat: memilih dealer mengisi Kabupaten-nya');
  S.panelView = { kind: 'city', code: '34.04' };
  render.renderTopSummary(filters.activeRows());
  const strip = elements['ringkas-utama'].innerHTML;
  assert.match(strip, /class="rt-strip"[\s\S]*rt-ringkas/, 'dealer terpilih: strip atas harus jadi tabel ring');
  assert.doesNotMatch(strip, /Dealer Terdaftar|Kecamatan Terlayani/, 'kartu kabupaten masih tampil');
  assert.equal(elements['fs-ringkas-utama'].innerHTML, strip, 'strip layar penuh harus sama');
  assert.match(strip, /data-rt-baris="D3"/, 'dealer kabupaten lain harus ikut: tabelnya semua dealer');
  const barisD1 = (strip.match(/<tr class="rt-fokus" data-rt-baris="D1"[^]*?<\/tr>/) || [''])[0];
  assert.ok(barisD1, 'baris dealer terpilih harus bertanda rt-fokus');
  assert.doesNotMatch(barisD1, /data-rt-ganti/, 'baris terpilih tidak boleh bisa diklik (memilih ulang = melepas)');
  assert.match(barisD1, />40,00%</, 'Contr. D1 = 40 dari 100 (semua dealer, periode aktif)');
  assert.match(strip, /<tr data-rt-baris="D2" data-rt-ganti="D2"/, 'baris lain harus bisa diklik untuk berganti');
  assert.equal(hitung(strip, /rt-fokus/g), 1, 'tepat satu baris fokus');
  assert.doesNotMatch(strip, /data-rt-sort/, 'strip tidak boleh memicu urut tabel modal');
  assert.match(strip, /<tfoot>[\s\S]*Grand Total[\s\S]*>100</, 'Grand Total strip = total periode aktif');
  assert.match(strip, /Kontribusi dealer ke Astra Motor Yogyakarta/);
  // panel kecamatan: tetap kartu kecamatan walau dealer terpilih
  S.panelView = { kind: 'district', code: 'KA' };
  render.renderTopSummary(filters.activeRows());
  assert.doesNotMatch(elements['ringkas-utama'].innerHTML, /rt-strip/, 'panel kecamatan harus tetap kartu kecamatan');
  assert.match(elements['ringkas-utama'].innerHTML, /Kontribusi ke Kabupaten/);
  // dealer dilepas: kartu kabupaten kembali
  filters.pageFilters().dealerCode = 'ALL';
  S.panelView = { kind: 'city', code: '34.04' };
  render.renderTopSummary(filters.activeRows());
  assert.match(elements['ringkas-utama'].innerHTML, /Dealer Terdaftar/);
  assert.doesNotMatch(elements['fs-ringkas-utama'].innerHTML, /rt-strip/);
  // gulir: baris ke-6 (index 5) di tengah tiga baris yang terlihat; baris pertama tidak negatif
  const ukur = { rowHeight: 24, headHeight: 48, footHeight: 24, viewHeight: 48 + 24 * 3 + 24 };
  assert.equal(ringTable.stripScrollTop({ ...ukur, rowTop: 48 + 24 * 5 }), 96, 'baris terpilih harus di tengah');
  assert.equal(ringTable.stripScrollTop({ ...ukur, rowTop: 48 }), 0);

  console.log('OK ring-table — tabel ring per dealer (100%/baris, Grand Total, tampilan, CSV, cari/urut), ' +
    'ring di tooltip kecamatan tanpa baris kabupaten, kalimat jangkauan, Per Pos tanpa proxy dealer, ' +
    'strip atas = tabel ring semua dealer dengan baris dealer terpilih di tengah');
})().catch((error) => { console.error(error); process.exitCode = 1; });
