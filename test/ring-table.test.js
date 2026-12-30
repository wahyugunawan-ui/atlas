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
 * 6. Kotak ringkasan (2026-12-20) = tabel ring dealer yang TERDAFTAR di Kabupaten/Karesidenan
 *    terpilih, atau semuanya; tidak pernah menyusut ke satu dealer terpilih. Periode berlaku,
 *    baris terpilih bertanda fokus dan tidak bisa "diganti ke dirinya sendiri", panel kecamatan
 *    tetap kartu, gulir menengahkan baris.
 * 7. Satu kolom urut pada satu waktu, dua arah, terpisah dari tabel modal.
 * 8. Baris dealer yang dibuka: tiap kecamatan mengisi TEPAT satu kolom, dan unit, persen, serta
 *    Contr. kecamatannya berjumlah tepat sama dengan angka yang TAMPIL di baris dealer.
 * 9. Panel kiri kabupaten memuat angka yang sama dengan kotak ringkasan saat dealer dipilih.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const url = (name) => pathToFileURL(path.join(__dirname, '../frontend/js', name)).href;

const elements = {};
for (const id of ['tooltip', 'treemap-catatan', 'map-shell', 'kelurahanDetailPanel', 'ringkas-utama', 'fs-ringkas-utama',
  'kelurahanDetailBack', 'kelurahanDetailTitle', 'kelurahanDetailMeta', 'kelurahanDetailJenis', 'kelurahanDetailList',
  'kelurahanDetailSummary']) {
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
  const tables = await import(url('tables.js'));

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

  /* --- 9. kotak ringkasan = tabel ring dealer di wilayah terpilih --- */
  S.sales = [
    { period: '2026-08', district: 'KA', dealer: 'D1', outlet: 'X1', units: 10 },
    { period: '2026-08', district: 'KC', dealer: 'D1', outlet: 'X1', units: 30 },
    { period: '2026-08', district: 'KB', dealer: 'D2', outlet: 'X2', units: 20 },
    { period: '2026-08', district: 'KC', dealer: 'D3', outlet: 'X3', units: 40 },
    { period: '2026-07', district: 'KB', dealer: 'D2', outlet: 'X2', units: 900 }, // di luar periode
  ];
  // Dealer keempat di karesidenan lain: membedakan "satu kares" dari "semua".
  S.dealers.push({ code: 'D4', name: 'Dealer Empat', cityCode: '33.05', districtCode: null });
  S.dealerByCode.D4 = S.dealers[3];
  S.dealerNames.D4 = 'Dealer Empat';
  S.cityNames['33.05'] = 'Kabupaten Kebumen';
  const f = filters.pageFilters();
  const gambar = () => { render.renderTopSummary(); return elements['ringkas-utama'].innerHTML; };
  const urutanBaris = (html) => [...html.matchAll(/data-rt-baris="(\w+)"/g)].map((m) => m[1]);
  const barisDealer = (html, kode) => (html.match(new RegExp(`<tr[^>]*data-rt-baris="${kode}"[^]*?</tr>`)) || [''])[0];

  // tanpa filter wilayah: semua dealer, tanpa dealer terpilih tidak ada yang disamarkan
  Object.assign(f, makeFilter(), { from: '2026-08', to: '2026-08' });
  S.panelView = { kind: 'kares', code: 'ALL' };
  let strip = gambar();
  assert.deepEqual(urutanBaris(strip), ['D1', 'D3', 'D2', 'D4'], 'tanpa filter: semua dealer, urut total');
  assert.doesNotMatch(strip, /rt-fokus|rt-ada-fokus/, 'tanpa dealer terpilih tidak boleh ada baris fokus atau samar');
  assert.match(strip, /Kontribusi dealer ke Astra Motor Yogyakarta/);
  assert.match(barisDealer(strip, 'D1'), />40,00%</, 'Contr. D1 = 40 dari 100 (periode aktif saja)');
  assert.equal(elements['fs-ringkas-utama'].innerHTML, strip, 'kotak layar penuh harus sama');

  // karesidenan saja
  f.kares = 'yogyakarta';
  S.panelView = { kind: 'kares', code: 'yogyakarta' };
  strip = gambar();
  assert.deepEqual(urutanBaris(strip), ['D1', 'D3', 'D2'], 'Kares: hanya dealer karesidenan itu');
  assert.match(strip, /Kontribusi dealer ke Karesidenan Yogyakarta/);

  // kabupaten saja
  filters.setScope('kota', '34.04');
  S.panelView = { kind: 'city', code: '34.04' };
  strip = gambar();
  assert.match(strip, /class="rt-strip"[\s\S]*rt-ringkas/);
  assert.deepEqual(urutanBaris(strip), ['D1', 'D2'], 'Kabupaten: hanya dealer kabupaten itu');
  assert.match(barisDealer(strip, 'D1'), />66,67%</, 'Contr. dihitung terhadap dealer yang tampil: 40 dari 60');
  assert.match(strip, /<tfoot>[\s\S]*Grand Total[\s\S]*>60<[\s\S]*100,00%/, 'Grand Total = dealer yang tampil');
  assert.match(strip, /Kontribusi dealer ke Sleman/);

  // dealer terpilih: kabupatennya terisi, tabelnya TIDAK menyusut ke satu dealer
  filters.setScope('dealer', 'D1');
  assert.equal(f.cityCode, '34.04', 'prasyarat: memilih dealer mengisi Kabupaten-nya');
  S.panelView = { kind: 'city', code: '34.04' };
  strip = gambar();
  assert.deepEqual(urutanBaris(strip), ['D1', 'D2'], 'dealer terpilih tidak boleh menyisakan satu baris 100%');
  const barisD1 = barisDealer(strip, 'D1');
  assert.match(barisD1, /class="rt-fokus"/, 'baris dealer terpilih harus bertanda rt-fokus');
  assert.match(barisD1, />66,67%</);
  assert.doesNotMatch(barisD1, /data-rt-ganti/, 'nama dealer terpilih tidak boleh bisa diklik (memilih ulang = melepas)');
  assert.match(barisDealer(strip, 'D2'), /<button type="button" data-rt-ganti="D2"/, 'nama dealer lain = pilih dealer itu');
  assert.match(barisDealer(strip, 'D2'), /<tr data-rt-baris="D2" data-rt-buka="D2"/, 'baris = buka kecamatannya, bukan ganti dealer');
  assert.equal(hitung(strip, /rt-fokus/g), 1, 'tepat satu baris fokus');

  // panel kiri kabupaten memuat angka yang sama (dulu: dealer terpilih 100%, lainnya 0)
  tables.openCitySummary('34.04');
  const panel = elements.kelurahanDetailList.innerHTML;
  assert.match(panel, /Total Penjualan Dealer<\/div><div[^>]*>60<\/div>/, 'panel kiri hanya menghitung dealer terpilih');
  assert.match(panel, /Dealer Satu[\s\S]*?>40<[\s\S]*?66,67%[\s\S]*?Dealer Dua[\s\S]*?>20<[\s\S]*?33,33%/);
  assert.match(panel, /dealer-baris[^"]*dealer-terpilih/, 'dealer terpilih tetap disorot di panel kiri');

  // dealer terpilih yang terdaftar di luar kabupaten aktif tidak hilang dari tabel
  f.dealerCode = 'D3';
  strip = gambar();
  assert.deepEqual(urutanBaris(strip).sort(), ['D1', 'D2', 'D3']);
  f.dealerCode = 'D1';

  // panel kecamatan: tetap kartu kecamatan walau dealer terpilih, lalu tabelnya kembali
  S.panelView = { kind: 'district', code: 'KA' };
  assert.doesNotMatch(gambar(), /rt-strip/, 'panel kecamatan harus tetap kartu kecamatan');
  assert.match(elements['ringkas-utama'].innerHTML, /Kontribusi ke Kabupaten/);
  S.panelView = { kind: 'city', code: '34.04' };
  assert.match(gambar(), /rt-strip/);

  /* --- 10. urut per kolom: satu kolom, dua arah, terpisah dari modal --- */
  f.dealerCode = 'ALL'; f.cityCode = 'ALL'; f.kares = 'yogyakarta';
  S.panelView = { kind: 'kares', code: 'yogyakarta' };
  gambar();
  const aktif = (html) => [...html.matchAll(/data-rt-urut="([^"]+)" aria-sort="(ascending|descending)"/g)].map((m) => m.slice(1, 3));
  const sesudahKlik = (key) => { ringTable.sortRingStrip(key); return elements['ringkas-utama'].innerHTML; };
  strip = elements['ringkas-utama'].innerHTML;
  assert.deepEqual(aktif(strip), [['total', 'descending']]);
  assert.equal(hitung(strip, /data-rt-urut=/g), 14, 'Total Sales, Contr., 6 Unit, dan 6 % harus bisa diurutkan');
  assert.doesNotMatch(strip, /data-rt-sort/, 'kotak ringkasan tidak boleh memicu urut tabel modal');
  strip = sesudahKlik('u:lokasi'); // D1 10, D2 20, D3 40
  assert.deepEqual([urutanBaris(strip), aktif(strip)], [['D3', 'D2', 'D1'], [['u:lokasi', 'descending']]], 'klik pertama: besar ke kecil');
  strip = sesudahKlik('u:lokasi');
  assert.deepEqual([urutanBaris(strip), aktif(strip)], [['D1', 'D2', 'D3'], [['u:lokasi', 'ascending']]], 'klik kedua: kecil ke besar');
  strip = sesudahKlik('p:violation'); // D1 75%, lainnya 0: seri diurut total
  assert.deepEqual([urutanBaris(strip), aktif(strip)], [['D1', 'D3', 'D2'], [['p:violation', 'descending']]], 'pindah kolom mematikan kolom sebelumnya');
  assert.match(ringTable.ringTableHtml(tabel, { names }), /data-rt-sort="total" aria-sort="descending"/, 'urutan modal ikut berubah');
  sesudahKlik('total');

  /* --- 11. baris dealer dibuka sampai kecamatan --- */
  // 80 kecamatan masing-masing 1 unit: dibulatkan sendiri-sendiri, jumlahnya pasti meleset.
  const banyak = Array.from({ length: 80 }, (_, i) => ({ dealer: 'D1', district: `Z${i}`, units: 1 }));
  const infoBanyak = () => ({ ringMap: Object.fromEntries(banyak.slice(0, 53).map((r) => [r.district, 1])),
    info: { cityCode: '34.04', cityOfDistrict: () => '33.01', tolerated: new Set() } });
  const barisBanyak = [...banyak, { dealer: 'D2', district: 'Z0', units: 37 }];
  for (const [barisUji, infoUji] of [[rows, info], [barisBanyak, infoBanyak]]) {
    const t = stats.dealerRingTable(barisUji, infoUji);
    t.lines.forEach((line) => {
      const isi = stats.dealerDistrictLines(line, barisUji, infoUji(line.code));
      const jumlah = (daftar, field) => daftar.reduce((s, i) => s + i[field], 0);
      stats.RING_CATEGORIES.forEach((k) => {
        const sekategori = isi.filter((i) => i.category === k);
        assert.equal(jumlah(sekategori, 'units'), line.units[k], `unit ${k} ${line.code} tidak sama dengan baris dealer`);
        assert.ok(Math.abs(jumlah(sekategori, 'percent') - line.percent[k]) < 1e-9, `persen ${k} ${line.code} tidak sama dengan baris dealer`);
      });
      assert.ok(Math.abs(jumlah(isi, 'contribution') - Number(line.contribution.toFixed(2))) < 1e-9,
        `Contr. kecamatan ${line.code} tidak berjumlah tepat Contr. yang tampil`);
    });
  }
  const urutKec = stats.dealerDistrictLines(stats.dealerRingTable([
    { dealer: 'D1', district: 'KC', units: 9 }, { dealer: 'D1', district: 'KB', units: 2 }, { dealer: 'D1', district: 'KB', units: 3 },
    { dealer: 'D1', district: 'KA', units: 1 }], info).lines[0], [
    { dealer: 'D1', district: 'KC', units: 9 }, { dealer: 'D1', district: 'KB', units: 2 }, { dealer: 'D1', district: 'KB', units: 3 },
    { dealer: 'D1', district: 'KA', units: 1 }, { dealer: 'D2', district: 'KA', units: 50 }], info('D1'));
  assert.deepEqual(urutKec.map((i) => [i.district, i.category, i.units]),
    [['KA', 'lokasi', 1], ['KB', 1, 5], ['KC', 'violation', 9]], 'urut Lokasi, Ring, ..., Pelwil; baris bulan digabung; dealer lain tidak ikut');

  const buka = (kode) => { ringTable.toggleStripDealer(kode); return elements['ringkas-utama'].innerHTML; };
  strip = buka('D1');
  assert.match(barisDealer(strip, 'D1'), /rt-terbuka[\s\S]*aria-expanded="true"/);
  const kec = [...strip.matchAll(/<tr class="rt-kec" data-rt-induk="D1">[^]*?<\/tr>/g)].map((m) => m[0]);
  assert.equal(kec.length, 2, 'D1 berjualan di dua kecamatan');
  kec.forEach((tr) => {
    const sel = [...tr.matchAll(/<td class="rt-num rt-(unit|pct)[^"]*">([^<]*)<\/td>/g)].map((m) => m.slice(1, 3));
    assert.equal(sel.length, 12);
    ['unit', 'pct'].forEach((jenis) => assert.equal(sel.filter(([j, isi]) => j === jenis && isi !== '').length, 1,
      'satu kecamatan harus mengisi tepat satu kolom Unit dan satu kolom %'));
  });
  assert.match(kec[0], /Mlati <small>Sleman<\/small>[\s\S]*rt-unit rt-awal-grup rt-isi">10</, 'Mlati = Lokasi D1, 10 unit');
  assert.match(kec[1], /Kotagede[\s\S]*rt-isi rt-pelwil">30</);
  strip = buka('D2');
  assert.equal(hitung(strip, /data-rt-induk="D1"/g), 0, 'membuka dealer lain harus menutup yang sebelumnya');
  assert.equal(hitung(strip, /data-rt-induk="D2"/g), 1);
  f.cityCode = '34.71'; // D2 bukan dealer Kota Yogyakarta
  S.panelView = { kind: 'city', code: '34.71' };
  gambar();
  f.cityCode = 'ALL';
  S.panelView = { kind: 'kares', code: 'yogyakarta' };
  assert.equal(hitung(gambar(), /rt-kec/g), 0, 'dealer yang keluar dari daftar tidak boleh diam-diam terbuka lagi');
  assert.equal(hitung(buka('D2'), /rt-terbuka/g), 1);
  assert.equal(hitung(buka('D2'), /rt-terbuka|rt-kec/g), 0, 'klik kedua menutup');
  f.kares = 'ALL';
  S.panelView = { kind: 'kares', code: 'ALL' };
  assert.doesNotMatch(barisDealer(gambar(), 'D4'), /data-rt-buka|data-rt-tombol/, 'dealer tanpa penjualan tidak punya apa-apa untuk dibuka');
  const nama = S.districtByCode.KA.name;
  S.districtByCode.KA.name = '<img onerror=x>';
  assert.doesNotMatch(buka('D1'), /<img/, 'nama kecamatan tidak ter-escape');
  S.districtByCode.KA.name = nama;
  buka('D1');

  // gulir: baris ke-6 (index 5) di tengah tiga baris yang terlihat; baris pertama tidak negatif
  const ukur = { rowHeight: 24, headHeight: 48, footHeight: 24, viewHeight: 48 + 24 * 3 + 24 };
  assert.equal(ringTable.stripScrollTop({ ...ukur, rowTop: 48 + 24 * 5 }), 96, 'baris terpilih harus di tengah');
  assert.equal(ringTable.stripScrollTop({ ...ukur, rowTop: 48 }), 0);

  console.log('OK ring-table — tabel ring per dealer (100%/baris, Grand Total, tampilan, CSV, cari/urut), ' +
    'ring di tooltip kecamatan tanpa baris kabupaten, kalimat jangkauan, Per Pos tanpa proxy dealer, ' +
    'kotak ringkasan mengikuti Kares/Kabupaten, urut satu kolom, rincian kecamatan = baris dealer');
})().catch((error) => { console.error(error); process.exitCode = 1; });
