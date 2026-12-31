# Keputusan

Entri baru ditambahkan di bawah. Jangan hapus atau tulis ulang entri lama; kalau
sebuah keputusan dibatalkan, tulis entri baru yang menyebut entri mana yang diganti.

Apa yang produk ini harus bisa ada di [PRD.md](PRD.md).

> **Catatan untuk entri lama.** Sejak 2026-08-17 folder `src/` jadi `backend/` dan
> `public/` jadi `frontend/`. Entri lama masih memakai nama lama dan sengaja tidak
> ditulis ulang, mengikuti aturan di atas.

## [2026-08-08] Simpan agregat, bukan baris per konsumen

**Konteks:** Import bulanan ~17rb baris dari Excel. Baseline menyimpan tiap konsumen
sebagai satu baris di sheet `Data_Konsumen`, lengkap dengan nama dan alamat, lalu
mengirim semuanya ke frontend.
**Keputusan:** Sheet `AGREGAT` menyimpan (periode, kode_kelurahan, kode_dealer,
kode_pos) → jumlah. Excel mentah masuk `STAGING` dan dikosongkan setelah diproses.
**Alasan:** Yang dibutuhkan tim channel adalah sebaran per kelurahan per dealer,
bukan identitas orang. Agregat memangkas ukuran data dan menghapus alasan menyimpan
PII sejak awal.
**Alternatif yang ditolak:** Menyimpan baris konsumen lalu mengagregasi saat render —
ditolak karena datanya tetap ada di spreadsheet dan tetap ikut terkirim, dan 17rb
baris per bulan akan menabrak limit 6 menit dalam beberapa bulan.
**Konsekuensi:** Analisis apa pun yang butuh detail per konsumen tidak mungkin
dilakukan dari data ini — harus balik ke sumber Excel. Import wajib idempoten (hapus
baris periode X, tulis ulang) karena tidak ada ID baris yang bisa di-upsert.

## [2026-08-08] Jangan simpan atau kirim PII

**Konteks:** Baseline menulis `nama_konsumen` dan alamat lengkap ke sheet
(`Code.js:44`) dan memasukkannya ke JSON yang dibaca frontend
(`Code.js:131-133`).
**Keputusan:** Nama konsumen, alamat lengkap, dan nomor HP tidak disimpan dan tidak
dikirim. Sama sekali.
**Alasan:** Dashboard dipakai tim non-IT lewat berkas yang berpindah-pindah; data
yang tidak pernah ada tidak bisa bocor.
**Alternatif yang ditolak:** Menyimpan tapi menyembunyikan di UI — ditolak, data
tetap ada di JSON dan bisa dibaca siapa pun yang membuka file.
**Konsekuensi:** Fitur "lihat detail pelanggan" di `Index.html` baseline tidak bisa
dipertahankan. Deduplikasi konsumen tidak bisa lagi pakai kunci nama+alamat seperti
`Code.js:239`.

## [2026-08-08] Frontend baca JSON statis, tidak memanggil Apps Script

**Konteks:** Baseline memanggil `google.script.run` setiap dashboard dibuka, dan
tiap save/delete satu baris memicu `generateStaticJSON()` penuh (`Code.js:289`,
`Code.js:306`).
**Keputusan:** Apps Script hanya dipakai untuk import dan build JSON. Saat dipakai,
frontend membaca file JSON statis dan tidak menyentuh Apps Script.
**Alasan:** Menghindari limit eksekusi 6 menit di jalur yang dipakai pengguna, dan
membuat dashboard tetap responsif tanpa bergantung kuota Apps Script.
**Alternatif yang ditolak:** Web app Apps Script yang melayani data langsung —
ditolak karena setiap pengguna menanggung waktu baca spreadsheet, dan kuota harian
dibagi seluruh tim.
**Konsekuensi:** Ada jeda antara import dan apa yang terlihat di dashboard; rebuild
JSON jadi langkah eksplisit. Butuh tempat hosting file JSON — belum diputuskan, dan
`ANYONE_WITH_LINK` tidak boleh dipakai (lihat PROGRESS.md → Diblokir).

## [2026-08-08] Kode kelurahan pakai kode BPS/Kemendagri, bukan turunan nama

**Konteks:** Baseline membuat ID sendiri dari nama: `KEL-{kodeKota}-{NAMA}`
(`Code.js:238`).
**Keputusan:** Kunci kelurahan adalah kode wilayah level 4 dari BPS/Kemendagri.
Pencocokan nama mentah ke kode dilakukan hirarkis — `kode_kota` dulu, baru nama —
dan hasilnya disimpan di `MAPPING_KELURAHAN` dengan status verifikasi.
**Alasan:** Nama kelurahan tidak unik antar kota, berubah ejaannya antar file Excel,
dan tidak bisa disambungkan ke poligon peta. Kode BPS stabil dan cocok dengan sumber
batas wilayah.
**Alternatif yang ditolak:** Fuzzy matching nama secara global tanpa kode kota —
ditolak karena nama yang sama di kota berbeda akan tertukar diam-diam.
**Konsekuensi:** Butuh tabel referensi kode wilayah level 4 dan proses verifikasi
manual untuk nama yang tidak cocok. Baris yang belum terverifikasi harus punya
status sendiri, bukan dipaksa masuk ke kode terdekat.

## [2026-08-08] Poligon disiapkan offline dengan geopandas

**Konteks:** Apps Script tidak punya fungsi spasial, dan file batas kelurahan
Indonesia berukuran jauh di atas yang wajar untuk dimuat di browser.
**Keputusan:** Pipeline Python terpisah di `../geo-kelurahan/`: `inspeksi.py` untuk
membaca struktur sumber, `build.py` untuk filter kode kota, membatasi properti ke
`kode/nama/kode_kota/nama_kota`, simplify, dan ekspor GeoJSON EPSG:4326 di bawah 2 MB.
**Alasan:** Simplifikasi dan reproyeksi tidak mungkin dilakukan di Apps Script, dan
hasilnya tidak berubah tiap bulan — cukup dibangun sekali lalu dipakai sebagai aset
statis.
**Alternatif yang ditolak:** Memuat batas wilayah penuh di frontend dan
menyederhanakannya di browser — ditolak karena ukuran unduhan dan waktu render.
**Konsekuensi:** Ada dependensi Python (geopandas) di luar repo Apps Script, dan
langkah manual yang harus diulang kalau daftar kode kota berubah. Output-nya aset,
bukan hasil kalkulasi runtime.

## [2026-08-08] Simplify di CRS metrik, bukan di derajat

**Konteks:** `simplify()` bekerja di satuan CRS. Di EPSG:4326 satuannya derajat,
dan panjang satu derajat bujur berubah menurut lintang.
**Keputusan:** Reproject ke UTM zona yang sesuai (`estimate_utm_crs()`, fallback
EPSG:3857) → `simplify(toleransi_meter, preserve_topology=True)` → reproject balik ke
4326. Presisi koordinat output dipotong ke 5 desimal.
**Alasan:** Toleransi dalam meter bisa dinalar dan konsisten di seluruh Indonesia.
`preserve_topology=True` mencegah celah antar poligon bertetangga.
**Alternatif yang ditolak:** Toleransi dalam derajat — ditolak karena tingkat
penyederhanaannya berbeda-beda tergantung lokasi. Menurunkan presisi saja tanpa
simplify — ditolak, tidak cukup memangkas ukuran.
**Konsekuensi:** Wilayah yang melintasi dua zona UTM memakai zona hasil estimasi dari
centroid; kalau cakupannya melebar jauh, hasilnya perlu diperiksa ulang.

## [2026-08-08] Skrip inspeksi dinamai `inspeksi.py`, bukan `inspect.py`

**Konteks:** Nama `inspect.py` diminta di spesifikasi awal. Saat diuji, file dengan
nama itu di folder skrip menutupi modul stdlib `inspect` yang di-import numpy dan
pandas, sehingga `build.py` gagal dengan circular import saat `import geopandas`.
**Keputusan:** File dinamai `inspeksi.py`.
**Alasan:** Direktori skrip berada di awal `sys.path`, jadi `import inspect` dari
library mana pun akan mengambil file kita. Sudah direproduksi, bukan dugaan.
**Alternatif yang ditolak:** Membuang direktori skrip dari `sys.path` di awal file —
ditolak karena hanya menolong saat file itu yang dijalankan langsung; `build.py` tetap
mati. Memuat ulang stdlib `inspect` lewat `importlib` — ditolak, terlalu pintar untuk
masalah yang selesai dengan ganti nama.
**Konsekuensi:** Semua dokumen dan pesan error menyebut `inspeksi.py`. Jangan ada
file bernama `inspect.py` di folder itu.

## [2026-08-08] Peta ditunda ke fase 2

**Konteks:** Baseline `Index.html` sudah memuat Google Maps, marker clusterer,
polygon layer, dan API key yang tertulis langsung di file.
**Keputusan:** Fase 1 hanya tabel dan chart. Peta menyusul di fase 2.
**Alasan:** Nilai analisis utama sudah tercapai dari agregat per kelurahan per
dealer. Peta menambah dependensi eksternal, biaya, dan permukaan bug sebelum jalur
datanya sendiri benar.
**Alternatif yang ditolak:** Mempertahankan peta baseline sambil merapikan backend —
ditolak karena peta itu bergantung pada data per konsumen yang justru sedang dibuang.
**Konsekuensi:** GeoJSON dari `../geo-kelurahan/` belum terpakai di fase 1; dibangun
sekarang supaya siap, bukan karena sudah dibutuhkan. API key Google Maps di
`Index.html:294` masih harus ditangani sebelum apa pun dipublikasikan.

## [2026-08-08] MapLibre + OSM raster menggantikan Google Maps

**Konteks:** `Index.html` baseline memakai Google Maps JS API dengan key tertulis
langsung di file (`Index.html:294`), plus marker clusterer dari CDN. Perlu tahu
apakah ada pengganti yang tidak butuh key sebelum peta fase 2 dirancang.
**Keputusan:** Prototipe peta memakai MapLibre GL (CDN) dengan basemap raster
OpenStreetMap, tanpa API key sama sekali. Diuji terpisah di
`../geo-kelurahan/peta/`, belum disatukan ke Apps Script.
**Alasan:** Menghapus satu key rahasia dari file yang dikirim ke browser, menghapus
ketergantungan kuota berbayar, dan poligonnya bisa dilayani sebagai aset statis
seperti JSON agregat.
**Alternatif yang ditolak:** Tetap Google Maps — ditolak karena key-nya tidak bisa
disembunyikan di frontend statis dan biayanya ikut jumlah pemuatan. Basemap
demotiles MapLibre — ditolak, cuma sampai zoom rendah, tidak berguna untuk DIY.
**Konsekuensi:** Tile OSM tunduk pada kebijakan pemakaian OSM; untuk pemakaian
sungguhan perlu penyedia tile sendiri atau tile berbayar. Marker dealer/pos,
klaster, dan radius 5 km belum diuji di MapLibre — tiga hal itu masih dipakai di
baseline dan belum terbukti sepadan.

## [2026-08-08] Sumber batas wilayah: cahyadsn/wilayah_boundaries

**Konteks:** Butuh batas kelurahan DIY untuk menguji visualisasi. BIG
(tanahair.indonesia.go.id) perlu registrasi dan unduhannya besar.
**Keputusan:** Pakai `cahyadsn/wilayah_boundaries` (MIT), dump SQL per kabupaten,
dikonversi oleh `sql2geojson.py`. Hasil: 438 kelurahan DIY, cocok dengan jumlah
resmi.
**Alasan:** Kodenya sudah kode Kemendagri level 4 — persis kunci yang dipakai
AGREGAT — jadi tidak perlu pencocokan nama. Ukurannya kecil dan lisensinya jelas.
**Alternatif yang ditolak:** Shapefile BIG — ditolak untuk sekarang karena perlu
registrasi dan atributnya belum tentu memuat kode Kemendagri. Bisa ditinjau ulang
kalau ketelitian batas jadi masalah.
**Konsekuensi:** Ketelitian batas mengikuti sumber komunitas, bukan sumber resmi
BIG. Kalau ada sengketa batas wilayah, ini bukan rujukan. Format kodenya bertitik
(`34.01.01.2001`), jadi format kunci AGREGAT harus diselaraskan.

## [2026-08-09] Basemap: tile sendiri dari OSM (PMTiles), bukan langganan provider

**Konteks:** `tile.openstreetmap.org` boleh dipakai — kebijakannya tidak melarang
aplikasi internal perusahaan dan tidak menyebut batas angka — tapi menyatakan akses
bisa diputus tanpa pemberitahuan, dan trafik yang `Referer`-nya distrip proxy bisa
ikut diblokir. Free tier Stadia Maps dan MapTiler tidak bisa dipakai karena
dashboard perusahaan termasuk commercial use; berbayarnya $20-30/bulan.
**Keputusan:** Generate tile sendiri dari data OpenStreetMap dengan
`pmtiles extract` dari daily build Protomaps, area DIY saja, maxzoom 13 → satu file
`diy.pmtiles` 11 MB. Basemap memakai tema `grayscale` varian `noLabels`.
**Alasan:** Tidak ada API key, tidak ada kuota, tidak ada pihak yang bisa memutus
akses. Cocok dengan arsitektur "frontend cuma baca file statis". Ekstraknya murah —
40 HTTP range request, 12 MB transfer, 14 detik — tidak perlu unduh planet atau
menjalankan Planetiler. Label basemap dimatikan supaya tidak berebut dengan label
kelurahan, dan grayscale tidak melawan warna choropleth.
**Alternatif yang ditolak:** Lanjut pakai `tile.openstreetmap.org` — ditolak bukan
karena melanggar kebijakan, tapi karena dashboard yang dipakai tim bergantung pada
layanan yang bisa memblokir tanpa notice dan di luar kendali Astra. Langganan
Stadia/MapTiler — ditolak untuk sekarang; kapasitasnya jauh berlebih untuk puluhan
pengguna dan mengurus langganan lewat procurement lebih repot daripada menaruh satu
file tambahan. Menyalin tile jadi dari provider mana pun — ditolak, melanggar
lisensi.
**Konsekuensi:** Atribusi OpenStreetMap wajib tampil (ODbL) dan tidak boleh dihapus
dari `index.html`. Tile jadi aset yang perlu di-generate ulang berkala — bukan
otomatis, harus dijadwalkan. Ukuran ikut maxzoom: z12 5.8 MB, z13 11 MB, z14 24 MB;
kalau nanti butuh level jalan kecil, ukurannya naik. Hosting harus salah satu dari
dua bentuk: file statis dengan dukungan HTTP Range request, atau `pmtiles serve`
sebagai service internal — dan itu mengunci keputusan hosting yang masih terbuka.

## [2026-08-09] Matching kelurahan tiga tingkat, bukan dua

**Konteks:** CLAUDE.md semula menetapkan matching hirarkis `kode_kota` dulu, baru
nama kelurahan. Aturan itu diuji terhadap 3.466 kelurahan cakupan operasional.
**Keputusan:** Kunci matching adalah `kode_kota + nama_kecamatan + nama_kelurahan`.
Aturan lama diganti, bukan ditambah.
**Alasan:** Kunci dua tingkat tabrakan di **171** tempat — Kabupaten Cilacap punya
dua kelurahan "Tambakreja" dan tiga "Sidaurip" di kecamatan berbeda. Dengan
kecamatan ikut: **0 tabrakan dari 3.466**. Kecamatan sudah ada di Excel bulanan
(`INPUT UTAMA` kolom D), jadi tidak menambah beban input.
**Alternatif yang ditolak:** Tetap dua tingkat dan menerima baris pertama yang cocok
— ditolak, itu tepatnya "gagal diam-diam": angka masuk ke kelurahan yang salah tanpa
ada yang tahu. Menambahkan kode kecamatan ke Excel — ditolak, tim channel tidak
mengisi kode, mereka mengisi nama.
**Konsekuensi:** `MAPPING_KELURAHAN` wajib punya kolom `nama_kecamatan`. Kalau
kecamatan di Excel salah eja atau kosong, barisnya tidak akan cocok dan masuk
`perlu_verifikasi` — lebih baik daripada masuk ke kelurahan yang keliru.

## [2026-08-09] Format kode bertitik di semua sisi

**Konteks:** GeoJSON menyimpan `kode` bertitik (`34.04.01.2001`) sementara
`kode_kota` polos (`3404`). Kalau AGREGAT memakai format berbeda dari aset peta,
join-nya gagal tanpa error.
**Keputusan:** Bertitik di semua sisi, termasuk `kode_kota` (`34.04`). `build.py`
punya `kode_kota_bertitik()`, `Code.js` punya `kodeKotaBertitik()` yang identik.
**Alasan:** Google Sheets selalu memperlakukan string bertitik sebagai teks. Kode
polos 10 digit bisa diam-diam jadi bilangan waktu orang non-IT menempel data, dan
join-nya gagal karena beda tipe. Bertitik juga sama dengan format sumber cahyadsn.
**Alternatif yang ditolak:** Polos di JSON, bertitik di sheet — ditolak, dua format
untuk satu hal adalah sumber bug yang persis ingin dihindari.
**Konsekuensi:** Ada dua salinan logika normalisasi (Python dan Apps Script) yang
harus tetap sama. Sudah diuji terpisah di `test_build.py` dan `test_agregasi.js`.

## [2026-08-09] Hitung per baris, bukan dedupe per konsumen

**Konteks:** Baseline men-dedupe konsumen dengan kunci `nama+alamat`
(`Code.js:239` versi lama), jadi satu orang yang muncul dua kali dihitung sekali.
Kunci itu memakai PII, yang sekarang tidak boleh dibaca sama sekali.
**Keputusan:** Setiap baris STAGING dihitung satu. Tidak ada deduplikasi.
**Alasan:** Tanpa PII tidak ada cara mengenali "orang yang sama". Lagipula untuk
distribusi motor, dua baris umumnya berarti dua unit — yang justru ingin dihitung.
**Alternatif yang ditolak:** Dedupe pakai hash dari nama+alamat — ditolak, hash dari
PII tetap turunan PII dan tetap harus dibaca dulu.
**Konsekuensi:** Angka akan berbeda dari dashboard lama. **Selisih ini harus
disebutkan ke tim channel sebelum mereka membandingkan dua versi**, kalau tidak akan
dikira ada yang rusak.

## [2026-08-09] Satu sistem warna di permukaan peta; kuota warna dari validator

**Konteks:** Poligon diwarnai menurut volume, sementara tiap dealer juga punya warna
identitas. Dua sistem warna di satu peta tidak bisa dibaca. `colorForKey()` lama
mengalamatkan hash ke palet 12: diuji atas 15 nama kota cakupan, hanya memakai 8
warna dan menabrakkan 5 kelompok — Kota Yogyakarta, Kota Magelang, dan Purbalingga
semuanya cyan.
**Keputusan:** Poligon HANYA pernah mengkodekan volume. Identitas dealer hidup di
benda kecil berlabel: titik, rincian kelurahan, legenda, bar, tabel. Saat satu dealer
difilter, ramp peta berganti hue jadi warna dealer itu — hue menyatakan siapa,
gelap-terang menyatakan berapa, jadi keduanya menyatu bukan bersaing. Kuota warna:
**8 di daftar berlabel, maksimal 3 di permukaan peta.** Dealer di luar kuota abu,
tidak pernah warna daur ulang.
**Alasan:** Angka 8 dan 3 bukan selera, itu hasil `validate_palette.js`. Delapan hue
lolos saat dibandingkan bersebelahan (CVD dE 9.1, normal 19.6) — di bar dan tabel
nama selalu menempel di sebelah swatch. Delapan hue GAGAL saat dibandingkan sembarang
seperti di peta: merah vs oranye dE 7.1 untuk mata normal (ambang 15), hijau vs
oranye dE 3.2 untuk protanopia. Tiga slot pertama lolos all-pairs (CVD 9.2, normal
24.0).
**Alternatif yang ditolak:** Poligon diwarnai dealer dominan dengan opacity sebagai
volume — ditolak, dua variabel dalam satu mark, dan kelurahan 51/49 akan terlihat
dikuasai penuh. Legenda menampilkan semua dealer — tidak mungkin, puluhan dealer.
Daur ulang hue setelah warna ke-8 habis — ditolak, dua dealer sewarna lebih
menyesatkan daripada abu.
**Konsekuensi:** Pertanyaan "dealer mana yang menguasai kelurahan ini" tidak dijawab
oleh warna poligon, tapi oleh panel rincian dan kolom share di tabel. Warna dealer
ditetapkan sekali dari SELURUH agregat, bukan dari hasil filter — kalau dihitung
ulang per filter, dealer yang bertahan berganti warna. Urutannya ikut volume total,
jadi bisa bergeser saat bulan baru masuk; kalau mengganggu, tambahkan kolom
`urutan_warna` di `MASTER_DEALER_POS`.

## [2026-08-09] Dashboard tinggal di halaman statis, Apps Script berhenti menyajikan halaman

**Konteks:** Rencana semula "ganti Index.html". Tapi Index.html disajikan Apps Script,
sementara aset poligonnya 3,66 MB dan keputusan hosting belum turun. Menyalurkannya
lewat `google.script.run` justru melanggar aturan "frontend tidak memanggil Apps
Script saat dipakai".
**Keputusan:** Dashboard dibangun di `../geo-kelurahan/peta/index.html` sebagai
halaman statis. `Index.html`, `doGet()`, dan blok `webapp` di `appsscript.json`
dihapus. Apps Script sekarang murni pengubah Excel jadi `agregat.json`.
**Alasan:** Persis arsitektur yang sudah diputuskan sebelumnya, dan halaman statis
bisa saya jalankan serta uji langsung — halaman Apps Script tidak bisa diuji dari
luar spreadsheet.
**Alternatif yang ditolak:** Menyajikan poligon lewat `google.script.run` — ditolak,
melanggar aturan wajib dan menaruh 3,66 MB di jalur yang dipakai pengguna.
**Konsekuensi:** Skrip Apps Script bukan web app lagi. Dashboard butuh tempat
hosting statis sebelum bisa dipakai tim channel — keputusan yang masih terbuka itu
sekarang menjadi satu-satunya penghalang antara pipeline dan pengguna.

## [2026-08-09] "% dalam radius" dihitung dari proporsi luas, bukan jarak ke centroid

**Konteks:** Data pembeli tidak punya koordinat. Versi lama memakai jarak dealer ke
centroid kelurahan, lalu menampilkan "Jarak ke Pos: 2.34 KM" per konsumen — padahal
semua konsumen di kelurahan yang sama dapat angka identik. Presisi palsu.
**Keputusan:** `radius.py` menghitung offline berapa bagian LUAS tiap kelurahan yang
beririsan dengan lingkaran radius tiap POS, keluar sebagai `rasio_luas` 0..1. Angka
itu jadi bobot terhadap jumlah konsumen kelurahan.
**Alasan:** Menghasilkan persentase yang punya dasar geometris, bukan biner "semua
masuk / semua keluar" untuk seluruh kelurahan sekaligus. Radius bisa berbeda per POS
lewat kolom `radius_m`.
**Alternatif yang ditolak:** Jarak ke centroid — ditolak, biner dan kasar untuk
kelurahan besar. Membuang metrik radius sama sekali — ditolak, itu salah satu
pertanyaan utama yang ingin dijawab tim channel.
**Konsekuensi:** Hasilnya tetap perkiraan yang berasumsi konsumen tersebar merata di
dalam kelurahan — salah untuk kelurahan yang setengahnya sawah. Asumsi itu harus
disebut di UI, jangan ditampilkan sebagai angka pasti. Butuh lat/lng POS, yang belum
ada.

## [2026-08-09] Tampilan mengikuti Index.html rekan; yang diganti cuma data dan peta

**Konteks:** Sehari sebelumnya dashboard dibangun ulang dari nol sebagai halaman
statis dengan tampilan bikinan sendiri, dan `Index.html` sempat dihapus. Itu keliru
arah — permintaannya tampilan tetap seperti yang ada di Apps Script, yang perlu
dibenahi hanya integrasi data dan bagian petanya.
**Keputusan:** `Index.html` dikembalikan dari git dan dikerjakan di tempat. Seluruh
markup, CSS, navbar, kartu, panel kaca, dan gaya Astra dipertahankan. Yang diganti:
blok Google Maps jadi MapLibre, sumber data jadi `agregat.json` lewat satu konstanta
`DATA_BASE`, tab "Data Konsumen" dan modal detail pelanggan dibuang karena PII, dan
seluruh interpolasi di-escape. Membatalkan keputusan "dashboard tinggal di halaman
statis" pada tanggal yang sama; `geo-kelurahan/peta/` kembali jadi folder data dan
prototipe, bukan dashboard.
**Alasan:** UI-nya memang sudah bagus dan sudah dikenal penggunanya. Menggantinya
menambah pekerjaan tanpa menambah nilai, dan membuat dua tampilan yang harus dijaga
sinkron.
**Alternatif yang ditolak:** Mempertahankan dua halaman — ditolak, itu persis yang
bikin bingung ("Command Center Distribusi" yang mana). Menyalin komponen peta saja ke
Index.html — ditolak, setengah pekerjaan dengan hasil yang sama.
**Konsekuensi:** Kartu KPI "Ideal (<=5 KM)" dan "Luar Jangkauan" diganti "Kelurahan
Terlayani" dan "Kelurahan Kosong", karena data radius belum ada dan label lama akan
berbohong. Toggle Heatmap dan Label Jumlah dibuang (tambalan zaman tanpa poligon),
toggle Radius ditunda sampai lat/lng POS ada. `doGet` dan blok `webapp` dikembalikan
dengan `access: MYSELF` seperti di git — yang live sempat `ANYONE`, dan melebarkan
akses harus keputusan sadar, bukan warisan.

## [2026-08-09] Kembali ke versi rekan; hanya peta dan visualisasi yang diperbarui

**Konteks:** Selama dua hari `Code.js` dan `Index.html` dirombak ke rancangan
agregat (STAGING → AGREGAT → agregat.json, tanpa PII, matching kelurahan tiga
tingkat). Pemilik proyek memutuskan itu terlalu jauh untuk sekarang.
**Keputusan:** `Code.js`, `Index.html`, dan `appsscript.json` dikembalikan ke commit
`364e61d`. Alur tetap upload manual ke `INPUT UTAMA` lalu `syncInputUtama()`, dan
isi analisis mengikuti tampilan asli. Yang dikerjakan hanya bagian peta dan
visualisasi data. Membatalkan untuk sementara keputusan-keputusan 2026-08-08
tentang skema agregat dan penghapusan PII; berkas pendukungnya dipindah ke
`arsip/`, bukan dihapus.
**Alasan:** Keputusan pemilik proyek. Rancangan agregat menuntut perubahan alur
kerja tim dan verifikasi manual ribuan nama kelurahan sebelum satu pun peta bisa
tampil; nilai yang dikejar sekarang ada di peta dan visualisasinya.
**Alternatif yang ditolak:** Meneruskan rancangan agregat — ditolak oleh pemilik
proyek.
**Konsekuensi — ini yang perlu disadari:**
- Nama, alamat lengkap, dan ID konsumen kembali disimpan di sheet `Data_Konsumen`
  dan kembali dikirim utuh ke browser lewat `getAllData()`. Prinsip "PII tidak
  boleh masuk sistem" yang ditetapkan 2026-08-08 tidak berlaku lagi pada kode ini.
- Kode kelurahan kembali diturunkan dari nama (`KEL-3404-CATURTUNGGAL`), sehingga
  belum bisa disambungkan ke poligon BPS. Ini penghalang langsung untuk pekerjaan
  peta yang diminta.
- Tidak ada `LockService`, rebuild JSON penuh tetap terjadi di tiap simpan satu
  baris, dan `Index.html` tetap punya ~30 interpolasi tanpa escape.
- Satu penyimpangan dari `364e61d`: baris
  `file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, ...)` dicabut. Terbukti tidak
  terpakai — `Index.html` mengambil data lewat `google.script.run.getAllData()` dan
  tidak punya satu pun rujukan ke `drive.google.com`. Jadi tautan publik itu tidak
  memberi fungsi apa pun, hanya membuka nama dan alamat konsumen bagi siapa saja
  yang memegang tautannya.

## [2026-08-09] Dibatalkan: kembali lagi ke rancangan agregat

**Konteks:** Beberapa jam setelah proyek dikembalikan ke versi rekan, pemilik proyek
memutuskan kembali lagi ke rancangan agregat yang datanya sudah tersambung.
**Keputusan:** Entri "Kembali ke versi rekan" di atas **dibatalkan**. `Index.html`
dan `Code.js` kembali ke rancangan agregat (STAGING/AGREGAT, tanpa PII, MapLibre,
marker dealer/POS, area jangkauan). `arsip/` dibubarkan.
**Alasan:** Keputusan pemilik proyek.
**Konsekuensi — pelajaran yang mahal:** perubahan itu tidak pernah di-commit, jadi
`git checkout 364e61d -- Code.js Index.html` menghapusnya dari git secara permanen.
`Index.html` bisa dipulihkan dari salinan sisa uji mutasi (`mutg/Index.html`) yang
kebetulan masih ada di folder sementara, setelah satu bug sengaja-suntik dibatalkan,
lalu lima patch berikutnya dipasang ulang. `Code.js` tidak punya salinan sama sekali
dan harus ditulis ulang dari awal — bisa diverifikasi hanya karena
`test_agregasi.js` mengunci perilakunya (5 dari 5 mutasi tertangkap sebelumnya).
**Aturan yang lahir dari ini:** commit sebelum operasi git yang menimpa berkas.
Pekerjaan yang tidak di-commit bukan pekerjaan yang tersimpan.

## [2026-08-13] Database pindah dari SQLite ke MySQL, dua database terpisah

**Konteks:** Tim meminta MySQL. Sebelumnya `node:sqlite` — dipilih karena sudah ada di
dalam Node 24, nol paket npm, dan membuat "pindah server = salin folder" berlaku apa
adanya (entri 2026-08-10).
**Keputusan:** Ganti total ke MySQL 8 lewat `mysql2/promise`. SQLite dilepas, bukan
dipertahankan sebagai jalur kedua. Dua DATABASE terpisah, `astra` dan
`astra_customers`, bukan dua tabel di database yang sama.
**Alasan:** Dua jalur database berarti dua jalur yang harus diuji dan dua tempat bug
bisa bersembunyi, untuk kemampuan yang tidak diminta siapa pun. Database terpisah
adalah padanan MySQL dari berkas terpisah — sifat yang dijaga sejak 2026-08-08 tidak
berubah: mencabut PII tetap satu perintah, dan aplikasinya tetap jalan penuh tanpanya.
**Konsekuensi:**
- **Seluruh lapisan data jadi async.** `node:sqlite` sinkron, mysql2 tidak, dan
  membungkusnya jadi sinkron tidak bisa dilakukan dengan benar. Merambat ke
  `repository`, `importer`, `coverage-store`, rute, dan semua skrip seed.
- **`store.transaction(pool, fn)` mengoper satu koneksi ke `fn`.** BEGIN di satu
  koneksi pool dan INSERT di koneksi lain bukan transaksi yang sama. Ini aturan, bukan
  gaya penulisan — perintah di dalam transaksi WAJIB memakai koneksi yang dioper.
- **`decimalNumbers: true` wajib.** `SUM()` bertipe DECIMAL dan bawaannya mysql2
  mengembalikannya sebagai string, jadi `'3' + '4'` jadi `'34'` di frontend tanpa satu
  pun error. Presisi Number tidak akan pernah jadi masalah untuk jumlah unit motor.
- **"Pindah server = salin folder" tidak berlaku lagi.** Sekarang ada `mysqldump` dan
  `mysql <`. Ini kerugian nyata dari keputusan ini, dan ditebus hanya sejauh
  `PINDAH.md` menulis langkahnya lengkap dengan cara memeriksa tiap langkah.
- **Tes butuh MySQL jalan.** Dulu `npm test` cukup Node saja; sekarang berkas tes yang
  menyentuh database membuat `astra_test_<label>` sendiri dan membuangnya di akhir,
  dan butuh hak GRANT tambahan atas pola nama `astra_test_*` (lihat ROADMAP.md).
**Alternatif yang ditolak:** Menyimpan SQLite sebagai bawaan dan MySQL sebagai opsi —
ditolak karena dua jalur berarti dua kali beban uji untuk kemampuan yang tidak diminta.

## [2026-08-13] Bukti COMMIT harus lewat koneksi kedua

**Konteks:** Uji mutasi terhadap jalur MySQL. Menghapus `conn.commit()` dari
`store.transaction()` tidak membuat satu tes pun merah.
**Keputusan:** `test/test-db.js` menyediakan `queryOutsidePool()`, dan
`import.test.js` memakainya untuk memastikan data hasil impor terlihat dari koneksi
lain.
**Alasan:** Pool memakai koneksi yang sama sepanjang tes satu-utas, dan koneksi itu
melihat tulisannya sendiri walaupun transaksinya menggantung. Memeriksa lewat pool
akan hijau meski COMMIT-nya tidak pernah terjadi — persis kelas kesalahan yang membuat
`test_halaman.js` lama lolos tanpa menjaga apa pun (catatan di CLAUDE.md).
**Konsekuensi:** Tiap sifat "sudah tersimpan" di MySQL harus diperiksa dari luar pool,
bukan lewat `repo.*`. Setelah ditambahkan, 5/5 mutasi MySQL tertangkap.

## [2026-08-13] PostgreSQL + PostGIS menggantikan MySQL; jangkauan dihitung di database

**Konteks:** Beberapa jam setelah pindah ke MySQL (entri di atas), muncul pertanyaan
apakah PostgreSQL lebih cocok "untuk mapping seperti ini".
**Premis yang perlu diluruskan lebih dulu:** untuk aplikasi ini apa adanya waktu itu,
MySQL dan PostgreSQL **sama saja**. Nol fungsi `ST_*`, nol kolom geometri; poligon ada
di berkas, `lat`/`lng` cuma DOUBLE, dan hitungannya di JavaScript. Yang membuat
PostgreSQL unggul adalah PostGIS.
**Keputusan:** Pindah ke PostgreSQL 17 + PostGIS **dan** memindahkan hitungan jangkauan
ke database dengan `ST_Intersection`/`ST_Area`. Dua-duanya, bukan salah satu.
**Alasan:** Tukar mesin database tanpa memakai PostGIS tidak menghasilkan apa pun dan
tetap membayar seluruh biaya migrasinya. Dengan PostGIS, rasionya eksak dan deterministik,
dan hal-hal yang tadinya mustahil jadi query biasa: radius bebas, radius berbeda per pos,
kelurahan yang tidak terjangkau siapa pun, tumpang tindih antar pos.
**Yang TIDAK didapat, dan harus tetap disebut:** angkanya tidak jadi jauh lebih akurat.
Galat terbesar bukan sampling, tapi asumsi "konsumen tersebar merata di dalam
kelurahannya" — dan asumsi itu tidak berubah. "Eksak" juga eksak terhadap poligon yang
sudah disederhanakan, bukan terhadap batas administrasi sebenarnya. Kalimat asumsi di
panel tetap dipasang.
**Konsekuensi:**
- **Alias SQL camelCase wajib dikutip.** Postgres menurunkan huruf pengenal yang tidak
  dikutip; `AS outletCode` menjadi `outletcode` dan pembacanya dapat `undefined` tanpa
  error. Kena 25 alias waktu migrasi.
- **Placeholder tetap ditulis `?`**, diterjemahkan jadi `$n` oleh `toPositional()` di
  `db.js`. Diputuskan begitu supaya ~60 titik query tidak perlu ditulis ulang — dan
  risikonya dipindahkan ke satu fungsi yang punya tesnya sendiri (`db.test.js`).
- **`quad_segs=32` wajib di `ST_Buffer`.** Bawaannya segi-32 yang luasnya 0,65% lebih
  kecil daripada lingkaran, searah, jadi biasnya tidak saling menghapus.
- **Pindah server mensyaratkan PostGIS terpasang di tujuan sebelum restore.**
- **`npm test` sekarang butuh PostgreSQL jalan** dan role dengan CREATEDB.
**Alternatif yang ditolak:** Tukar mesin ke Postgres tanpa memakai PostGIS — membayar
seluruh biaya migrasi untuk nol manfaat. Memasang geopandas agar `radius.py` bisa
dipakai — menarik GDAL ±100 MB dan tetap meninggalkan hitungannya di luar aplikasi.

## [2026-08-13] `src/core/coverage.js` dipertahankan sebagai pembanding, bukan dibuang

**Konteks:** Setelah jangkauan dihitung PostGIS, implementasi sampling di
`src/core/coverage.js` tidak lagi dipakai server.
**Keputusan:** Dipertahankan. Bukan kode mati.
**Alasan:** Dua sebab. Pertama, prototipe proposal memakainya — berkas HTML mandiri
tanpa database. Kedua, dia jadi pembanding independen: `test/coverage-postgis.test.js`
menjalankan keduanya atas geometri yang sama dan membandingkan hasilnya. Dua cara yang
tidak berbagi satu baris kode pun, saling mengoreksi, jauh lebih bernilai daripada satu
cara yang tidak punya alat membuktikan dirinya sendiri.
**Konsekuensi:** Tesnya menguji **bias**, bukan kesamaan per kelurahan. Sampling
berderau — kelurahan yang tepinya dipotong lingkaran meleset sampai 3 poin, dan sampling
terhadap dirinya sendiri dengan benih berbeda meleset sebesar itu juga. Yang tidak boleh
ada adalah bias sistematis. Batasnya diukur, bukan ditebak: bias -0,01 poin, rerata
selisih 0,41 poin, derau sampling murni 0,34 poin.

## [2026-08-16] Kolom waktu jadi TIMESTAMPTZ, bukan teks ISO-8601

**Konteks:** `imports.started_at`, `imports.finished_at`, `outlets.updated_at`, dan
`access_log.at` bertipe `VARCHAR(32)` berisi `new Date().toISOString()` — warisan dari
zaman SQLite lalu MySQL, yang memang tidak punya tipe waktu yang enak dipakai. Di
Postgres bentuk itu punya biaya nyata: tiap hitungan selisih waktu gagal dengan
`operator does not exist: character varying - character varying`. Sudah terjadi sekali
di `pg.log` 2026-08-15 23:11 waktu ada yang mencoba menghitung lama impor.
**Keputusan:** Keempat kolom diubah jadi `TIMESTAMPTZ`, di skema maupun di database
yang sudah ada.
**Alasan:** Yang lama tidak pernah *terlihat* salah — ISO-8601 kebetulan urut secara
abjad, jadi `ORDER BY` dan indeksnya benar, dan tampilannya benar. Dia cuma menolak
dihitung, dan menolaknya baru ketahuan waktu ada yang butuh. Menyimpan waktu sebagai
teks di database yang punya tipe waktu berarti menabung kegagalan yang sama untuk
orang berikutnya.
**Alternatif yang ditolak:** Membiarkan teks dan menambahkan `::timestamptz` di query
yang butuh — ditolak: itu memindahkan beban ke tiap pemanggil dan tetap gagal diam-diam
di pemanggil yang lupa. Menambah kolom durasi hasil hitungan — ditolak, itu menyimpan
sesuatu yang bisa diturunkan.
**Konsekuensi:** Sisi JavaScript **tidak berubah**: `pg` menerima string ISO-8601 apa
adanya untuk kolom `TIMESTAMPTZ`, jadi `new Date().toISOString()` di `importer.js` dan
`repository.js` tetap benar. Yang berubah arah baca — kolomnya kembali sebagai objek
`Date`, dan `res.json()` menjadikannya ISO-8601 lagi, jadi bentuk yang sampai ke
browser sama persis. `import.js:273` yang memotong 10 karakter pertama tetap benar.

Yang TIDAK ikut dibereskan, dan harus disebut: **belum ada penjalan migrasi.**
`schema.sql` cuma `CREATE TABLE IF NOT EXISTS`, jadi perubahan tipe di sana hanya
berlaku untuk database yang belum ada. Database di mesin ini sudah diubah dengan tangan:

```sql
ALTER TABLE imports ALTER COLUMN started_at  TYPE TIMESTAMPTZ USING NULLIF(started_at,'')::timestamptz;
ALTER TABLE imports ALTER COLUMN finished_at TYPE TIMESTAMPTZ USING NULLIF(finished_at,'')::timestamptz;
ALTER TABLE outlets ALTER COLUMN updated_at  TYPE TIMESTAMPTZ USING NULLIF(updated_at,'')::timestamptz;
-- database astra_customers:
ALTER TABLE access_log ALTER COLUMN at TYPE TIMESTAMPTZ USING NULLIF(at,'')::timestamptz;
```

Mesin lain yang databasenya sudah berisi WAJIB menjalankan keempat perintah itu; kalau
tidak, dia jalan terus dengan tipe lama tanpa satu pun peringatan. Begitu ada mesin
kedua, `schema_version` harus berhenti jadi angka yang ditulis ulang dan mulai jadi
migrasi bernomor yang dijalankan berurutan. Catatannya ada di `db.js:21`.

## [2026-08-16] Kode dealer ditentukan server, nama yang sama menggabungkan

**Konteks:** Fase 5 — memindahkan pos ke dealer lain lewat aplikasi. Pengelompokan
dealer awalnya tebakan dari nama pos (bagian sebelum " - "), dan CLAUDE.md melarang
identitas diturunkan dari nama. Peredam yang dijanjikan: "hasilnya jadi tabel yang bisa
disunting manusia". Separuhnya sudah ada (koordinat dan alamat); separuh yang justru
melanggar aturannya belum.
**Keputusan:** Halaman mengirim **nama dealer**, tidak pernah kodenya.
`resolveDealer()` di `repository.js` yang menentukan kode: nama yang sudah dipakai
dealer lain memakai ulang kode dealer itu; nama baru diturunkan lewat `toDealerCode()`
dari `src/core/grouping.js`. Pencocokan nama tanpa memandang besar-kecil huruf dan
spasi berlebih.
**Alasan:** Kode dealer itu identitas. Kalau browser boleh menentukannya, aturan
"jangan turunkan identitas dari nama" jadi tersebar ke tempat yang tidak bisa dijaga.
Memakai ulang kode yang ada juga yang membuat "pindahkan pos ini ke NUSANTARA SAKTI"
benar-benar MENGGABUNGKAN — kalau kodenya diturunkan ulang, hasilnya dealer kedua
dengan nama sama persis, dan dua-duanya muncul terpisah di treemap dan dropdown.
**Alternatif yang ditolak:** Browser mengirim `dealerCode` hasil pilihan dropdown —
ditolak karena tidak ada cara memeriksa kode yang datang dari klien tanpa mengulang
seluruh logikanya di server. Tabel `dealers` terpisah — ditolak: dealer memang cuma
"kumpulan pos dengan kode yang sama", dan tabel terpisah bisa menyimpang dari kenyataan
tanpa ada yang menyadarinya.
**Konsekuensi:**
- `patch.dealerCode` MASIH dihormati kalau diberikan langsung, untuk skrip dan tes.
  Rute HTTP tidak pernah meneruskannya.
- Nama yang seluruhnya tanda baca ditolak: kodenya akan kosong, dan kode kosong
  menggabungkan semua outlet bernasib sama jadi satu dealer hantu.
- Perpindahan dealer tidak memicu hitung ulang jangkauan — jangkauan bergantung pada
  lokasi, bukan pengelompokan. Diuji.
- `updateOutlet()` mengembalikan `dealerChanged` supaya halaman tahu harus mengambil
  data ulang: warna, treemap, dan isi dropdown semuanya berubah.

## [2026-08-16] Dokumentasi dijaga tes, bukan kehati-hatian

**Konteks:** Escape `\a` dan `\b` di skrip penyunting menaruh karakter kontrol ke dalam
perintah di `README.md` dan `docs/PINDAH.md` — `C:\astra-data` jadi `C:` + karakter bel,
`ops\backup.bat` jadi `ops` + backspace. Kejadian kedua; `.env.example` kena lebih dulu.
**Keputusan:** `test/docs.test.js` menolak karakter kontrol di berkas teks mana pun,
memeriksa tautan antar dokumen, dan memastikan berkas yang disebut README benar-benar
ada. Path di dokumen memakai garis miring biasa yang tidak punya escape sama sekali.
**Alasan:** Dokumen di proyek ini bukan hiasan — penggunanya tidak punya orang IT, dan
`PINDAH.md` adalah satu-satunya jalan mereka memindahkan server. Perintah yang rusak di
sana sama seriusnya dengan kode yang rusak, dan rusaknya TIDAK KELIHATAN: tidak di
editor, tidak di GitHub, cuma waktu ada yang menyalin lalu bingung kenapa gagal.
**Konsekuensi:** Tesnya langsung membuktikan diri — beberapa menit setelah dipasang, dia
menolak commit yang memasangnya, karena paragraf yang menjelaskan bahaya karakter
kontrol ternyata memuat tiga karakter kontrol baru. Kesalahan yang sama, penulis yang
sama, lima menit berselang.

## [2026-08-17] Database memuat seluruh Jateng + DIY; browser cuma yang berarti

**Konteks:** Perluasan cakupan ke kabupaten baru butuh poligon, dan itu selama ini
berarti menjalankan pipeline Python. Pertanyaannya: siapkan saja semuanya sekaligus?
**Diukur dulu:** tabel `villages` se-Indonesia ~135 MB (aman), tapi `kelurahan.geojson`
~84 MB dan `/api/summary` ~15 MB tiap halaman dibuka (mustahil — MapLibre memuat
geojson sekaligus, dan summary dikirim tiap kali halaman dibuka).
**Keputusan:** Database memuat SELURUH Jawa Tengah + DIY (8.999 kelurahan, 40
kabupaten/kota). Yang dikirim ke browser disaring: kelurahan yang punya penjualan, ATAU
masuk radius sebuah pos, ATAU ditambah manual. 4.003 dari 8.999.
**Alasan:** Ekspansi jadi tanpa setelan — kabupaten baru di Excel langsung cocok karena
kelurahannya sudah ada beserta poligonnya. Cakupan dibatasi Jateng + DIY karena 93%
baris yang belum cocok ada di Jawa Tengah; pembeli dari provinsi lain memang di luar
radius pos mana pun, jadi menambah cakupan untuk mereka tidak mengubah angka apa pun.
**Alternatif yang ditolak:** Menyaring dengan "kota yang punya penjualan" — diukur dan
ditolak: 38 dari 40 kota punya setidaknya satu penjualan, jadi penyaringnya cuma
membuang 3%. Mengirim semua 8.999 ke halaman — ditolak bukan karena ukurannya (2,31 vs
3,18 MB, halaman tetap siap 1,4 detik) tapi karena KPI "Kelurahan Kosong" berubah makna
diam-diam dari 439 jadi 5.673.
**Konsekuensi:**
- Kriteria penyaring HARUS sama di `repository.summary()` dan `scripts/export-geo.js`.
  Kalau berbeda, peta dan tabel menampilkan himpunan kelurahan yang berlainan.
- `geom_m IS NULL` ikut disertakan di summary: kelurahan yang ditambah manual belum
  punya penjualan maupun poligon, dan tanpa syarat itu dia hilang dari layar begitu
  disimpan.
- Angka jangkauan turun 15,1% -> 14,8% karena 403 baris yang tadinya tak terlihat kini
  terhitung. Turunnya benar, bukan kemunduran.
- Poligon di database detail penuh; penyederhanaan 50 m HANYA untuk yang digambar.

## [2026-08-17] geopandas tidak diperlukan untuk memuat batas wilayah

**Konteks:** Dua kali dalam proyek ini geopandas jadi penghalang: pertama waktu memilih
sampling Monte Carlo daripada `radius.py`, kedua waktu perluasan cakupan dianggap butuh
GDAL 100 MB.
**Keputusan:** `scripts/seed-boundaries.js` membaca berkas sumber langsung di Node dan
menyerahkan geometrinya ke PostGIS.
**Alasan:** Asumsinya ternyata salah. Kolom `path` di `cahyadsn/wilayah_boundaries`
adalah array JSON biasa — kedalaman 3 untuk poligon, 4 untuk multipoligon — bukan WKB
yang butuh pustaka geometri. PostGIS sudah ada di proyek ini dan mengerjakan validasi,
proyeksi, serta penyederhanaan lewat fungsi yang sudah dipakai `seed-regions.js`.
**Konsekuensi:** Koordinat sumber `[lintang, bujur]`, GeoJSON `[bujur, lintang]` —
penukarannya WAJIB dan tidak pernah menimbulkan error kalau salah. Poligonnya tetap
sah, luasnya tetap masuk akal, jangkauannya cuma jadi 0% di mana-mana. Karena itu
`checkOrientation()` berjalan sebelum satu baris pun masuk database, dan batas kotaknya
diukur dari 8.999 kelurahan sungguhan (-8,212..-5,725) — bukan ditebak dari peta
daratan, yang menolak Karimunjawa.

## [2026-08-17] Struktur folder jadi `backend/` + `frontend/`

**Konteks:** Pertanyaan pemilik proyek: "harusnya ada folder backend, frontend gitu biar
langsung keliatan bagian front dan back?" Struktur sebelumnya `src/core`, `src/server`,
`public/`, `src/styles`.
**Keputusan:** Dipindah jadi `backend/core`, `backend/server`, `frontend/`,
`frontend/styles`.
**Alasan:** `src/` + `public/` itu konvensi Express yang sah dan bukan kesalahan, jadi
alasannya bukan "yang lama salah". Yang menentukan dua hal yang diukur lebih dulu.
Pertama, pemisahannya sudah bersih — `public/js/` tidak meng-import apa pun dari `src/`,
nol — jadi memotongnya di situ jujur, bukan mengganti nama supaya kelihatan rapi.
Kedua, `src/styles/` memang salah tempat: dia sumber frontend yang duduk di sisi
backend, dan itu keliru terlepas dari konvensi mana yang dipakai. Konvensi
`backend/`+`frontend/` biasanya untuk sistem yang dibangun dan dideploy terpisah, yang
BUKAN kasus di sini; yang dimenangkan cuma keterbacaan sekali lihat, dan itu memang
yang diminta.
**Konsekuensi:** Require relatif di dalam tree yang pindah tidak berubah. Yang berubah
cuma yang mengeja `src/` atau `public/` utuh — 43 berkas, plus tiga yang lolos karena
merakit path per segmen (`path.join(ROOT, 'src', 'server', ...)`) dan baru ketahuan
waktu `npm test` merah. `@source` di Tailwind ikut berubah dan itu titik paling rawan:
path yang salah TIDAK melempar error, cuma menghasilkan CSS tanpa kelas yang tidak
ditemukannya. Entri lama di ROADMAP dan DECISIONS sengaja tetap memakai nama lama.

## [2026-08-17] PRD ditulis mundur; PLAN.md diarsipkan, bukan diperbarui

**Konteks:** Proyek berjalan enam fase tanpa PRD. `docs/PLAN.md` — yang ditunjuk
`CLAUDE.md` sebagai "rencana lengkap" — masih menjelaskan SQLite, folder `logika/`
`publik/` `tes/`, dan tabel bernama Indonesia. Tidak satu pun masih benar.
**Keputusan:** `docs/PRD.md` baru, ditulis dari sistem yang berjalan. `PLAN.md` dipindah
ke `docs/archive/PLAN-2026-08-12.md` **tanpa disunting**, diberi tabel "yang di sini
sudah tidak benar" di kepalanya.
**Alasan:** Memperbarui PLAN.md di tempat akan menghapus jejak bahwa rancangan awalnya
berbeda, dan nama berkasnya tetap "PLAN" walau isinya PRD. Menghapusnya membuang
satu-satunya sumber tertulis untuk alasan "laptop dulu, VPS menyusul". Mengarsipkan
menahan keduanya: sejarahnya utuh, dan tidak bisa lagi menyesatkan karena peringatannya
dibaca lebih dulu.
**Konsekuensi:** 68 kebutuhan ber-ID (`KF-*`, `KNF-*`), masing-masing menyebut berkas
tes yang menjaganya; delapan ditandai `belum dijaga` apa adanya. `docs.test.js` menjaga
daftar itu supaya tidak membusuk: berkas tes yang disebut harus ada, ID tidak boleh
kembar, berkas kode yang disebut harus ada, dan dokumen aktif tidak boleh menunjuk
PLAN.md lagi. Penjaga folder sengaja dibedakan — berkas diperiksa di mana pun, folder
telanjang hanya di dalam blok peta struktur, supaya prosa tetap boleh menyebut nama
lama waktu bercerita tentang masa lalu.

## [2026-08-18] Simpan data konsumen jadi menyala secara bawaan di halaman impor

**Konteks:** Centang "simpan juga nama dan alamat konsumen" di halaman impor sebelumnya
mati secara bawaan — opt-in. Pemilik proyek menunjukkan bahwa tim memang memerlukan data
itu tiap bulan, jadi default mati berarti tiap bulan ada peluang lupa lalu harus impor
ulang.
**Keputusan:** Centangnya menyala secara bawaan di halaman. `npm run import` di baris
perintah TETAP memerlukan `--konsumen` eksplisit.
**Alasan:** Default seharusnya mencerminkan apa yang biasanya benar, dan di sini yang
biasanya benar adalah menyimpannya. Opt-in melindungi dari menyimpan PII yang tidak
diperlukan — tapi PII ini memang diperlukan, jadi yang dicegah bukan risiko, cuma
pekerjaan yang terlewat. CLI dibedakan karena dipakai untuk skrip dan perbaikan cepat,
dan perintah yang menyimpan data pribadi tanpa diminta adalah kejutan yang salah arah.
**Alternatif yang ditolak:** Menyalakan keduanya — ditolak, lihat alasan CLI di atas.
Membiarkan keduanya mati — ditolak, itu pertanyaan yang sudah dijawab pemilik proyek.
**Konsekuensi:** Jaminan sisi server tidak berubah sedikit pun dan itu yang penting:
`runImport` tanpa `withCustomers` tetap tidak menyentuh `astra_customers`, database
konsumen tetap terpisah, dan `DROP DATABASE` tetap mencabut semuanya. Yang berpindah
cuma nilai bawaan di satu atribut HTML.

Dua jebakan yang lahir dari keputusan ini, dan penangkalnya:

1. **Beda perilaku halaman dan CLI.** Orang yang terbiasa dengan halaman akan mengira
   CLI sama, lalu bingung kenapa tab Data Konsumen kosong. CLI sekarang menyebutkannya
   di layar tiap kali dijalankan tanpa `--konsumen`.
2. **Atribut `checked` bisa hilang tanpa gejala.** Impor berikutnya tetap berjalan mulus
   dan angkanya tetap benar; yang hilang cuma data konsumen, dan baru ketahuan
   berminggu kemudian. `test/page.test.js` menjaga atribut itu, dan menjaga labelnya
   tetap menjelaskan cara mematikannya — dengan default menyala, itu satu-satunya
   petunjuk bahwa menolak menyimpan PII masih mungkin.

## [2026-08-18] Pilihan simpan data konsumen dibuang dari halaman impor

**Menggantikan keputusan [2026-08-18] "Simpan data konsumen jadi menyala secara bawaan"**
yang diambil beberapa jam sebelumnya.
**Konteks:** Setelah defaultnya dinyalakan, pemilik proyek menegaskan bahwa pilihannya
sendiri tidak perlu ada — data nama dan alamat wajib tersimpan tiap bulan.
**Keputusan:** Centangnya dibuang dari halaman impor. Impor lewat halaman selalu
menyimpan. `npm run import` tetap memerlukan `--konsumen` eksplisit.
**Alasan:** Pilihan yang jawabannya selalu sama bukan pilihan, cuma peluang salah. Yang
hilang bukan perlindungan — perlindungannya ada di pemisahan database dan di jaminan
sisi server, bukan di centang.
**Konsekuensi:** Satu-satunya jalur mengimpor tanpa PII sekarang baris perintah. Semua
impor lewat halaman, termasuk impor coba-coba dan berkas demo, menyimpan isi kolom nama
dan alamat apa adanya.

Dua hal yang dijaga karena keputusan ini:

1. **Arah nilai bawaan.** Halaman tidak lagi mengirim field `withCustomers`, jadi aturan
   `=== '1'` akan berarti tidak pernah menyimpan — kebalikan persis dari yang diminta,
   tanpa error dan tanpa tes merah. Sekarang `!== '0'`, dikurung dalam
   `simpanKonsumen()` yang diekspor supaya bisa diuji langsung.
2. **Pemberitahuan tetap ada.** Pengunggah tidak lagi bisa menolak, jadi setidaknya
   berhak tahu. Menghapus pilihan boleh; menghapus pemberitahuannya tidak, dan
   `test/page.test.js` menjaganya.

## [2026-08-29] Kota, dealer, dan pos berbagi satu slot filter

Tim meminta: periode dan provinsi selalu bisa dipakai, plus **tepat satu** dari kota,
dealer, atau pos — dan berpindah di antara ketiganya mereset yang sebelumnya.

Cara yang jelas adalah menyimpan tiga field lalu menulis fungsi penjaga yang
mengosongkan dua lainnya. Itu ditolak. Yang menulis lingkup di aplikasi ini ada enam
jalur: dropdown, marker peta, blok treemap, baris panel performa, chip kartu dealer, dan
poligon kelurahan. Penjaga yang harus dipanggil enam kali adalah penjaga yang suatu hari
lupa dipanggil sekali, dan gagalnya diam — dua lingkup aktif bersamaan cuma terlihat
sebagai panel kosong yang tidak dijelaskan siapa pun.

Yang dipakai: satu slot, `{scopeKind, scopeCode}`. Dua lingkup aktif bersamaan **tidak
bisa direpresentasikan**. Tidak ada kode "reset filter sebelumnya" karena tidak ada yang
perlu direset — resetnya konsekuensi bentuk datanya.

Provinsi sengaja TIDAK ikut ke dalam slot: tim memutuskan dia tetap penyaring mandiri
yang boleh dipakai bersama salah satu dari ketiganya.

Harganya nyata dan diterima sadar: drill-down "klik dealer lalu klik salah satu posnya"
hilang. Mengklik pos membuang dealernya, di peta maupun di dropdown. Aturan yang sama di
dua tempat lebih murah dijelaskan ke pengguna non-IT daripada dua perilaku yang mirip
tapi berbeda.

## [2026-08-29] Nilai filter di objek per halaman, bukan di `<select>`

Sejak awal, sumber kebenaran filter adalah nilai `<select>` di DOM. Itu sederhana dan
bertahan lama. Yang mematahkannya: tim meminta tiap halaman punya filter sendiri, dan
satu set `<select>` tidak bisa menyimpan empat halaman sekaligus. Menyimpan-dan-memuat
nilainya tiap kali tab berpindah bisa saja — tapi gagalnya diam kalau urutan di
`switchTab()` bergeser sedikit.

Sekarang nilainya di `S.filters[halaman]`, dan `<select>` cuma cermin satu arah
(objek → DOM, lewat `syncFilterBar()`).

Keuntungan yang tidak dicari tapi ternyata paling besar: `filters.js` jadi **bebas DOM**.
Aturan saling-eksklusif, rentang periode, dan pemisahan per halaman sekarang bisa diuji
dengan `import()` biasa di Node — `test/filters.test.js`, tanpa browser dan tanpa
database. Selama nilainya di DOM, satu-satunya tes yang mungkin adalah pemeriksaan teks,
dan CLAUDE.md sudah mencatat kelas kegagalan itu.

Dua konsekuensi yang harus diingat:

1. `renderAll()` sekarang berarti "gambar halaman Peta", bukan "gambar semuanya". Dia
   berhenti di baris pertama kalau `S.filterPage !== 'peta'`.
2. `renderAll()` juga yang memanggil `syncFilterBar()`. Semua jalur klik di peta
   mengubah lingkup lewat `applyScope()` tanpa menyentuh `<select>` sama sekali; tanpa
   baris itu, peta sudah berpindah sementara bilahnya masih menunjukkan filter lama.
   Sudah pernah terjadi — ditemukan waktu memeriksa di browser, bukan oleh tes.

## [2026-08-29] Periode: dropdown bulan + dropdown tahun, tanpa tombol "1 bulan"

Bentuk kendali ini berubah tiga kali dalam satu sesi. Ditulis lengkap karena yang
berharga bukan bentuk akhirnya, tapi kenapa dua bentuk sebelumnya gagal — dua-duanya
terlihat benar di kepala dan baru salah waktu dipakai orang.

**Versi 1 — dua `<select>` daftar bulan + sakelar "1 bulan".** Daftarnya diisi dari
periode yang sudah diimpor, jadi mustahil salah pilih. Tim: *"langsung isi MM YY aja,
gaperlu ada pilihan 1 bulan"*.

**Versi 2 — dua `<input type="month">`, dibatasi `min`/`max` ke periode yang ada.**
Nilainya sudah `YYYY-MM`, persis format kolom `period`. Rapi di atas kertas. Tim:
*"biasa aja gaperlu ngikutin bulan tahun yang udah keupload"* — batas yang menolak
bulan lain terasa seperti kotaknya rusak, bukan seperti aturan. `min`/`max` dilepas.

**Versi 3 — dua `<select>` per ujung: bulan dan tahun.** Yang masih tersisa di versi 2:
`type="month"` **tidak punya daftar tahun**. Bulannya bisa diklik dari pemilih tanggal,
tahunnya cuma bisa diketik — dan mengetik bukan afordansi yang terlihat untuk pengguna
non-IT. Tim: *"tahunnya juga harus bisa dipilih"*.

Daftar tahunnya 2020 sampai tahun depan, **daftar biasa** yang tidak diturunkan dari
data. Bulan yang belum ada datanya boleh dipilih dan jawabannya nol — nol yang terlihat
apa adanya lebih jujur daripada dropdown yang diam-diam tidak memuat tahun yang dicari.

**Efek samping yang bagus:** `<select>` jalan di semua browser. Peringatan versi 2
(`type="month"` cuma didukung Chrome dan Edge; di Firefox dan Safari jatuh jadi kotak
teks yang menerima apa saja) hilang bersama masalahnya.

**Satu perbedaan halus yang wajib dijaga**, dan sudah sempat salah: "tanpa batas" harus
datang dari orang MEMILIH tanda hubung, bukan dari salah satu dropdown yang kebetulan
belum terisi. Waktu keduanya disamakan, memilih bulan dari keadaan kosong langsung
dihapus lagi oleh `syncFilterBar()` — dari kosong, periodenya mustahil diisi. Sekarang
`onPeriodChange` menerima elemen yang disentuh: nilainya kosong berarti dikosongkan
sengaja; kalau tidak, sisi yang belum terisi **dilengkapi** (Januari untuk ujung awal,
Desember untuk ujung akhir, tahun dari periode terakhir). Melengkapi tetap menebak, tapi
tebakannya langsung tertulis di dropdown sebelahnya dan bisa diganti — itu yang
membedakannya dari menebak diam-diam di dalam kode.

Tombol "1 bulan" hilang berarti melihat satu bulan butuh dua tindakan, bukan satu.
Ditukar sadar dengan bilah yang lebih sedikit isinya. Bersamanya ikut hilang field
`single` di objek filter dan fungsi `setSingleMonth()` — perbedaan default antar halaman
sekarang ditulis eksplisit di `fillFilterBar()`, di sebelah kode yang menyetelnya, bukan
disimpulkan dari sebuah flag.

## [2026-08-29] Dropdown sendiri menggantikan `<select>`, pencarian masuk ke dalamnya

Versi pertama menempelkan kotak cari sebagai `<input>` terpisah di sebelah tiap
`<select>`. Tim menolaknya: dua kendali untuk satu pilihan, dan yang kedua tidak terlihat
seperti bagian dari yang pertama. Yang diminta: kotak carinya di dalam dropdown.

`<select>` bawaan tidak bisa memuat apa pun di dalam daftarnya, jadi tidak ada jalan
selain membuat sendiri. Yang dipertimbangkan dan ditolak: `<input list>` + `<datalist>`.
Itu native dan nol komponen, tapi nilai yang tersimpan jadi **teks label**, bukan kode —
dan menerjemahkan label balik ke kode berarti salah ketik diam-diam mengubah filter.
Persis kelas kegagalan yang komentar `select-search.js` sudah memperingatkan sejak dulu.

`combobox.js` (~120 baris) menggantikan `select-search.js`. Yang dijaga:

- **Yang tersimpan selalu KODE.** Kotak cari hanya menyaring apa yang tampil; memilih
  harus menekan salah satu barisnya. Tidak ada jalan nilai filter berasal dari ketikan.
- **Daftar opsi menempel di elemen hostnya** (`el._combo`), bukan di objek global
  berkunci id. Itu pelajaran langsung dari `S.allOptions` — objek global yang tidak
  pernah dibuat siapa pun dan mematikan pencarian dropdown sejak hari pertama tanpa satu
  pun tes merah. Sekarang yang membuat dan yang membaca ada di berkas yang sama.
- **Kotak cari muncul hanya kalau daftarnya lebih dari 8 baris.** Provinsi punya dua
  pilihan; kotak cari di situ cuma ribut.

Yang sengaja TIDAK dibuat: navigasi panah atas/bawah di dalam daftar. Ditandai
`ponytail:` di berkasnya. Daftarnya bisa dicari dan diklik; roving tabindex sekarang
berarti menebak kebutuhan yang belum ada.

## [2026-08-29] Pil yang menyala: aturan filter jadi sesuatu yang terlihat

Tim bilang bilah filternya "terlalu flat, mau menarik tapi tetap simple". Perbaikan yang
gampang adalah menambah bayangan, ikon, dan badge jumlah di tiap filter. Itu ditolak:
menarik dan ramai bukan hal yang sama, dan penggunanya melihat bilah ini tiap hari.

Yang dipakai, tanpa satu pun warna atau font baru:

1. Bilahnya dapat gradien setipis `#ffffff → #f6f8fc` dan garis rambut bawah, supaya dia
   punya bidang sendiri di bawah nav navy alih-alih terbaca sebagai sambungan kosong.
2. Nama sumbu masuk ke dalam pil sebagai teks kecil uppercase — perangkat yang sudah
   dipakai kartu KPI, bukan perangkat baru yang harus dipelajari.
3. Periode memakai JetBrains Mono. Dia satu-satunya filter yang berupa **koordinat**,
   bukan nama, dan mono di aplikasi ini sudah berarti "ini angka".
4. **Pil menyala navy kalau filternya benar-benar sedang menyempitkan tampilan.**

Nomor 4 itu yang sebenarnya dikerjakan. Karena kabupaten, dealer, dan pos berbagi satu
slot, tidak akan pernah ada dua di antara ketiganya yang menyala bersamaan — jadi aturan
yang jadi dasar seluruh perombakan ini berhenti jadi sesuatu yang harus dijelaskan dan
mulai jadi sesuatu yang terlihat. "Kok kabupaten saya hilang waktu saya pilih dealer?"
menjawab dirinya sendiri.

Kesederhanaannya dijaga dengan membuang, bukan menahan diri: tidak ada badge jumlah,
tidak ada ikon per filter, tidak ada animasi pil. Satu ikon corong, satu caret, dan satu
transisi 120 md waktu panelnya muncul.

## [2026-08-29] Bilah filter di luar area gulir, bukan `position: sticky`

Permintaannya "filter fix di bawah panel halaman, selalu ada meski di-scroll". Judul tiap
halaman ada DI DALAM area yang menggulir, jadi satu bilah tidak bisa sekaligus "di bawah
judul" dan "selalu terlihat". Tim memilih bilah di ATAS judul.

Bilahnya ditaruh sebagai saudara `<main>`, bukan di dalamnya. `<main>` satu-satunya
elemen yang menggulir, jadi apa pun di luarnya memang tidak pernah bergerak — nol baris
CSS, dan tidak bisa mati diam kalau suatu hari ada ancestor ber-`overflow` yang membuat
`position: sticky` berhenti bekerja tanpa error.

Mode layar penuh peta (`position: fixed; inset: 0`) menutupi bilah itu. Jawabannya bukan
bilah kedua: `appendChild` MEMINDAH node ke dalam panel layar penuh dan mengembalikannya
saat keluar. Nilai tiap `<select>` ikut utuh karena memang elemen yang sama. Cermin
`fs-*` yang lama dibuang — dua daftar yang harus disamakan terus-menerus pasti
menyimpang suatu hari.

## [2026-08-30] Dealer jadi tabel sendiri, bukan lagi kolom yang diduplikasi di `outlets`

**Konteks:** `dealer_code`/`dealer_name` tadinya cuma kolom string di tiap baris
`outlets` yang kebetulan sama untuk pos-pos milik dealer yang sama (12 dari 79 outlet
berbagi dealer, sampai 8 outlet untuk NUSANTARA SAKTI). Dropdown pemilih dealer di
editor pos menebak daftarnya dari `S.outlets`, bukan dari master sungguhan — dealer
yang belum punya pos sama sekali tidak bisa dibuat lebih dulu, dan tidak ada tempat
menyimpan alamat/koordinat kantor dealer.
**Keputusan:** Tabel `dealers` baru (`dealer_code` PK, `dealer_name`, `address`,
`lat`, `lng`), dengan `outlets.dealer_code` jadi FOREIGN KEY sungguhan ke situ.
`resolveDealer()` mencari dan menulis ke `dealers`, bukan lagi menebak dari `outlets`.
**Alasan:** Master Dealer dan Master Pos adalah dua entitas berbeda bagi tim channel
— diminta eksplisit waktu membahas rencana ini. Tanpa tabel sendiri, "tambah dealer
baru sebelum ada posnya" dan "sunting alamat kantor dealer" tidak punya tempat untuk
disimpan.
**Alternatif yang ditolak:** Menyimpan alamat/koordinat dealer sebagai kolom
tambahan di baris `outlets` pertama milik dealer itu — ditolak, itu memilih satu baris
secara sewenang-wenang untuk mewakili sesuatu yang levelnya beda dari baris lainnya,
dan pecah begitu baris itu dihapus.
**Konsekuensi:** FK ditambahkan lewat `NOT VALID` (bukan `ADD CONSTRAINT` polos) karena
`schema.sql` jalan tiap server start, termasuk terhadap database production yang sudah
punya 79 outlet sebelum `dealers` pernah ada — `scripts/backfill-dealers.js` mengisi
data lama lalu memvalidasi FK-nya sekali secara terpisah. Tiga jalur tulis
(`resolveDealer()`, jalur `patch.dealerCode` langsung, dan `resolveGroups()` di impor
bulanan) semuanya wajib meng-upsert `dealers` sebelum menulis `outlets` — kalau tidak,
FK menolak baris yang menunjuk dealer yang belum tercatat.

## [2026-08-30] Impor massal pos MEMANG boleh menimpa; impor penjualan bulanan TIDAK

**Konteks:** Impor penjualan bulanan (`importer.js`) sengaja tidak pernah menimpa
`dealer_code`/`dealer_name`/`lat`/`lng` hasil kurasi manusia — itu peredam eksplisit
CLAUDE.md terhadap tebakan `resolveGroups()`. Fitur baru "impor massal pos dari
Excel" (sheet "Dealer" AHM) butuh aturan sebaliknya: kalau nama atau alamat pos di
Excel beda dari database, itu memang perubahan yang harus masuk — Excel-nya yang
dianggap benar untuk dua field itu.
**Keputusan:** `backend/core/pos-diff.js` + rute preview/commit MEMANG menimpa
`outlet_name`/`address` kalau beda dari Excel. Pengamannya pratinjau eksplisit (tabel
diff per field) + satu tombol konfirmasi "Terapkan Perubahan", bukan perlindungan
diam-diam seperti impor bulanan.
**Alasan:** Dua impor ini menjawab pertanyaan yang berbeda. Impor bulanan menjawab
"penjualan bulan ini berapa" dan dealer/koordinat cuma tumpangan yang harus dijaga
dari tertimpa tebakan. Impor massal pos MEMANG dipakai untuk menyamakan
`outlet_name`/`address` dengan sumber AHM yang lebih baru — kalau tidak boleh
menimpa, fiturnya tidak berguna sama sekali.
**Alternatif yang ditolak:** Menyatukan ke satu mekanisme impor yang sama dengan flag
"boleh timpa" — ditolak, dua impor ini punya bentuk data, sumber, dan risiko yang
beda jauh (satu menulis `sales` + `outlets`, yang lain cuma `outlets`), menyatukannya
cuma menambah percabangan tanpa mengurangi kode.
**Konsekuensi:** `dealer_code`/koordinat TIDAK ada di cakupan field impor pos massal
ini sama sekali — sheet "Dealer" AHM tidak memuatnya, dan keduanya tetap murni kurasi
manusia lewat editor yang sudah ada. Kode pos di Excel yang belum ada di database
cuma dilaporkan, tidak pernah dibuat otomatis — sheet ini tidak punya dealer induk
untuk dijadikan outlet baru yang valid, dan CLAUDE.md melarang menebak identitas dari
nama.

## [2026-08-30] Filter kota/dealer/pos digeneralisasi jadi tiga slot independen

**Konteks:** Panel ringkasan baru untuk tim channel butuh kota DAN dealer aktif
bersamaan (mis. "penjualan Dealer A di Kota Yogyakarta"). Sebelumnya kota, dealer,
dan pos berbagi SATU slot (`scopeKind`/`scopeCode`) — mutually exclusive by design,
sengaja begitu sejak filter direstrukturisasi (lihat entri 2026-08-29 "Nilai filter
di objek per halaman").
**Keputusan:** Tiga field independen (`cityCode`/`dealerCode`/`outletCode`), semuanya
di-AND-kan — bukan cuma kota+dealer yang diminta, tapi ketiganya. Pola yang sama
dengan `province`, yang sudah independen sejak awal.
**Alasan:** Mengecualikan satu dari tiga field (pos tetap eksklusif, kota+dealer
independen) butuh percabangan khusus di `activeRows()`, `salePointFilter()`, dan
setiap pemanggil manual yang menyaring `scopeKind`/`scopeCode` — sementara
memperlakukan ketiganya seragam justru kodenya LEBIH SEDIKIT (satu pola AND yang
sama untuk tiga field, bukan dua pola berbeda).
**Alternatif yang ditolak:** Menambah field keempat "kombinasi kota+dealer" khusus di
samping slot lama — ditolak, itu state ganda untuk fakta yang sama dan cara pasti
menyimpang begitu satu jalur update lupa menyentuh salah satunya.
**Konsekuensi:** `clearScope()` yang tadinya selalu mengosongkan satu-satunya slot
sekarang menerima `kind` opsional. Empat pemanggil lama diperiksa ulang satu per satu
untuk memastikan maksudnya benar (tiga di antaranya ternyata cuma bermaksud melepas
SATU slot spesifik — menutup info pos, menutup kartu dealer — bukan mereset
semuanya, dan sebelumnya kebetulan benar karena memang cuma ada satu slot untuk
dilepas). `test/filters.test.js` dibalik: yang tadinya menguji SALING MENGOSONGKAN
sekarang menguji KEDUANYA TETAP AKTIF bersamaan.

## [2026-08-30] Business Reference: nilai config sederhana, bukan sistem audit-log

**Konteks:** Panel wilayah baru butuh "acuan bisnis" (Business Reference) — angka
persentase dari Marketing/Head Department untuk dibandingkan dengan Kontribusi
Penjualan tiap kelurahan. Spesifikasi awal (ditulis untuk WebGIS enterprise generik)
minta ini bisa diubah lewat konfigurasi terpusat dengan audit log (waktu perubahan,
siapa yang mengubah, nilai lama/baru), cakupan bertingkat (global/kota/dealer/periode),
dan validasi format.
**Keputusan:** Satu nilai `businessReferencePercent` di `config.js`, dibaca dari env
var `BUSINESS_REFERENCE_PERCENT` (default 1%). Tanpa UI admin, tanpa audit log, tanpa
cakupan bertingkat. Mengubahnya: edit `.env`, restart server.
**Alasan:** CLAUDE.md eksplisit — aplikasi ini untuk tim 5-20 orang non-IT TANPA tim
IT. Sistem audit-log dengan cakupan bertingkat adalah infrastruktur untuk organisasi
yang punya admin console dan proses change-management; membangunnya di sini adalah
kerja besar untuk kebutuhan yang belum pernah diminta secara konkret ("kalau nanti
manajemen benar-benar butuh riwayat perubahan, itu permintaan baru dengan konteks
sungguhan, bukan diasumsikan sekarang").
**Alternatif yang ditolak:** Tabel `business_reference` di database dengan riwayat
perubahan — ditolak untuk rilis ini; disebut eksplisit di rencana sebagai kandidat
kalau kebutuhannya muncul nyata nanti.
**Konsekuensi:** Perubahan acuan butuh akses ke server (edit `.env` + restart) — tidak
bisa diubah tim channel sendiri lewat UI. Tidak ada jejak siapa mengubah kapan. Kalau
kebutuhan itu muncul konkret, migrasinya jadi rencana terpisah (tabel + rute admin +
kolom `changed_by`/`changed_at`), bukan tambal di config.js.

## [2026-08-30] Peta ganti metrik pewarnaan default: Kontribusi Penjualan, bukan unit mentah

**Konteks:** Choropleth peta sejak awal mewarnai kelurahan berdasar persentil UNIT
PENJUALAN MENTAH yang sedang tampil (`percentileBreaks` atas `sumBy(rows,'village')`).
Permintaan panel 4-blok butuh "Sales Contribution" — % kontribusi kelurahan terhadap
total KOTANYA SENDIRI — sebagai metrik utama, dan peta idealnya konsisten dengan
angka yang ditampilkan di panel.
**Keputusan:** `paintChoropleth()` diganti total: sumber nilainya sekarang kontribusi
% per kelurahan (`contributionsForRows()`), bukan unit mentah. Ini metrik DEFAULT
baru untuk semua orang, bukan opsi tersembunyi.
**Alasan:** Dikonfirmasi eksplisit ke pengguna sebelum dikerjakan (bukan diasumsikan)
— lihat rencana `revisi-pra-present-ho-zazzy-grove.md`. Dua metrik yang berbeda
makna (unit mentah = volume, kontribusi % = konsentrasi/dominasi di kotanya sendiri)
menampilkan warna yang beda untuk kelurahan yang sama, dan membiarkan panel bicara
kontribusi % sementara peta tetap bicara unit mentah akan membingungkan — dua sumber
kebenaran untuk "kelurahan mana yang penting" tanpa ada yang tahu yang mana benar.
**Alternatif yang ditolak:** Menjadikan kontribusi % opsi TAMBAHAN dengan unit mentah
tetap jadi default — ditolak secara eksplisit oleh pengguna waktu ditanya langsung,
demi konsistensi peta ↔ panel.
**Konsekuensi:** Tampilan peta yang sudah dipakai tim sehari-hari BERUBAH — kelurahan
kecil yang dominan di kotanya sendiri sekarang bisa terlihat gelap meski unit
mentahnya kecil dibanding kelurahan di kota besar lain. Mode kedua ("Per Nilai
Kontribusi", interval tetap dari spek) ditambahkan sebagai alternatif eksplisit lewat
toggle, bukan pengganti — defaultnya tetap "Per Peringkat Relatif" (persentil, mesin
yang sama dengan sebelumnya, cuma input berbeda).

## [2026-08-31] Filter Provinsi diganti Kares, dibatasi 14 kab/kota tetap

**Konteks:** Permintaan langsung Pakbos: filter Provinsi (34 = DIY, 33 = Jateng)
diganti "Kares" (Karesidenan) — 3 pilihan tetap (Yogyakarta, Banyumas, Kedu), masing-
masing memetakan ke daftar kabupaten/kota tetap. Kota di luar 14 kab/kota gabungan
ketiganya diminta "dihapus" dari sistem.
**Keputusan:** `KARESIDENAN`/`ALLOWED_CITY_CODES` jadi konstanta statis di
`frontend/js/config.js` (bukan diturunkan dari data). Field filter `province` di
`makeFilter()` diganti `kares`. "Dihapus" diartikan SEMPIT: kota di luar daftar cuma
disembunyikan dari pilihan dropdown Kota (`isiComboKota()` di `filter-bar.js`), bukan
dibuang dari `S.villages`/`S.sales`/peta/tabel — dikonfirmasi eksplisit ke pengguna
sebelum dikerjakan, dua opsi (dropdown saja vs seluruh aplikasi) ditawarkan langsung.
**Alasan:** Menghapus kota dari SELURUH aplikasi (peta, tabel, KPI, treemap) berarti
menyaring ulang hampir setiap modul frontend dan mengubah total yang sudah dipercaya
tim — perubahan besar untuk permintaan yang niatnya cuma mempersempit PILIHAN filter,
bukan mendefinisikan ulang cakupan data proyek.
**Alternatif yang ditolak:** Mengecualikan kota di luar daftar dari seluruh
aplikasi — ditolak eksplisit oleh pengguna saat ditanya, demi risiko lebih rendah.
**Konsekuensi:** Data kota di luar 14 kab/kota TETAP ada dan tetap bisa muncul lewat
jalur lain (klik marker/poligon di peta, dsb) — cuma tidak ditawarkan sebagai pilihan
filter. `PROVINCE_NAMES` dan param `province` di `/api/customers/browse` TIDAK
disentuh (tetap provinsi asli, tidak terkait Kares) — keduanya independen sejak awal.

## [2026-08-31] Ring pindah dari kecamatan ke desa/kelurahan, data lama dihapus total

**Konteks:** Ring layanan pos (1/2/3, ditentukan manusia) sejak awal disimpan per
KECAMATAN (`outlet_rings.district_code`) — granularitas dipilih karena kecamatan jauh
lebih sedikit (654) daripada desa (~9.000) dan lebih mudah diklik di peta. Pakbos
minta granularitasnya turun ke DESA/KELURAHAN, dengan alasan kecamatan terlalu kasar
untuk menandai wilayah yang benar-benar tergarap.
**Keputusan:** `outlet_rings.district_code` → `village_code` (FK ke
`villages.village_code`). Data ring versi kecamatan yang sudah ada DIHAPUS TOTAL
(`DROP TABLE outlet_rings CASCADE` dijalankan manual di database yang sudah ada —
proyek ini belum punya migration runner bernomor, lihat `backend/server/db.js`
baris ~22) — bukan diturunkan otomatis (mis. semua desa di kecamatan X ikut ring
kecamatan itu). Poligon desa untuk mode edit ring diekspor ke berkas TERPISAH,
`kelurahan-ring.geojson` (`scripts/export-geo.js`, fungsi `tulisKelurahanRing`) —
BUKAN `kelurahan.geojson` yang sudah ada, karena berkas itu SENGAJA hanya berisi
~4.000 dari ~9.000 desa (yang sudah punya penjualan/jangkauan); memakainya untuk
edit ring akan membuat ~5.000 desa tanpa penjualan (justru yang paling perlu ditandai
manusia) tidak bisa diklik.
**Alasan:** Permintaan eksplisit Pakbos. Opsi "turunkan otomatis" (desa mewarisi ring
kecamatannya) dipertimbangkan tapi TIDAK dipilih pengguna waktu ditanya — dia memilih
mulai dari kosong dan isi ulang manual, kemungkinan karena batas kecamatan/desa tidak
selalu selaras dan warisan otomatis bisa memberi kesan akurasi yang sebenarnya belum
diverifikasi manusia.
**Alternatif yang ditolak:** Migrasi otomatis kecamatan→desa (desa mewarisi ring
kecamatannya) — ditolak eksplisit oleh pengguna, pilih mulai kosong.
**Konsekuensi:** SEMUA ring yang sudah pernah diisi tim hilang; harus diisi ulang
manual per desa lewat mode edit ring yang baru. Ukuran berkas ternyata TIDAK jadi
masalah seperti dikhawatirkan di rencana awal — `kelurahan-ring.geojson` (8.999 desa,
simplify 250 m) keluar ~3,2 MB, sebanding dengan `kecamatan.geojson` (654 kecamatan)
~3,0 MB, karena toleransi simplifikasi mendominasi ukuran berkas jauh lebih besar
daripada jumlah fitur. `S.districtNames`/`districts()` TIDAK dihapus — tetap dipakai
kolom "Kecamatan" di Master Kelurahan, sama sekali lepas dari perubahan ini.

## [2026-08-31] Kota/dealer/pos dibalik jadi eksklusif — membatalkan keputusan 2026-08-30

**Konteks:** Entri 2026-08-30 di atas ("kota/dealer/pos jadi tiga slot independen")
baru saja membuat ketiga filter lingkup bisa aktif bersamaan (di-AND-kan), atas
permintaan tim waktu itu untuk panel ringkasan gabungan kota+dealer. Sehari kemudian,
Pakbos secara eksplisit meminta SEBALIKNYA: dari empat filter (periode, kota, dealer,
pos), cuma periode yang selalu bisa diubah bebas — kota/dealer/pos wajib cuma SATU
yang aktif, dan berpindah di antara ketiganya wajib mereset yang sebelumnya.
**Keputusan:** `setScope(kind, code, force)` di `frontend/js/filters.js` membuang
kedua slot lain begitu satu slot diisi (`value !== 'ALL'`). `clearScope()` TIDAK
berubah (tetap bisa target satu slot atau semuanya). Kares (entri di atas) TIDAK
termasuk kelompok eksklusif ini — Pakbos cuma menyebut kota/dealer/pos sebagai trio
yang eksklusif, Kares tetap mandiri seperti Provinsi sebelumnya.
**Alasan:** Permintaan langsung, eksplisit, dan berulang dari Pakbos — bukan
interpretasi atau asumsi. CLAUDE.md: "Baca ROADMAP... DECISIONS waktu hendak mengubah
keputusan arsitektur" — entri ini SENGAJA menyebut pembalikannya secara eksplisit,
bukan diam-diam menimpa entri 2026-08-30 (yang dibiarkan utuh di atas sebagai jejak
kenapa arahnya sempat berbeda).
**Alternatif yang ditolak:** Tidak ada — permintaan Pakbos tidak memberi ruang
alternatif (bukan pertanyaan desain, tapi aturan bisnis yang diminta tegas).
**Konsekuensi:** Panel ringkasan gabungan kota+dealer yang jadi alasan entri
2026-08-30 (kalau ada UI yang bergantung padanya) TIDAK lagi bisa menampilkan kedua
filter aktif bersamaan. `test/filters.test.js` dibalik LAGI: yang sejak 2026-08-30
menguji KEDUANYA TETAP AKTIF sekarang menguji SALING MENGOSONGKAN.

## [2026-08-31] Blok Performa Pos Dealer: metrik ring gantikan radius, field baru ditambah

**Konteks:** Blok "Analisis Performa Pos Dealer" sejak awal menampilkan %dalam/luar
RADIUS jangkauan per pos (dihitung server dari irisan luas kelurahan dengan lingkaran
radius, `backend/core/coverage.js`). Pakbos minta blok ini dirombak: metrik radius
diganti %ring 1/2/3/luar-ring (dari penetapan manual, lihat entri ring di atas), dan
ditambah %Sales Contribution, Kelompok Relative Position, dan Kelompok Business
Reference per pos.
**Keputusan:** `performanceByOutlet()` di `render.js` diganti total untuk metrik
per-baris (ring, bukan radius) dan ditambah tiga field baru — dihitung lewat fungsi
BARU tapi murni di `sales-stats.js` (`contributionsByOutlet`, `businessReferenceGroup`,
`outletRingSplit`), me-reuse mesin klasifikasi yang SAMA dengan kelurahan
(`percentileBreaks`/`classOf`/`relativePosition`/`referenceGap`) — bukan mesin baru,
cuma input per-outlet. Basis kontribusi: relatif terhadap TOTAL SELURUH POS yang
tampil di filter aktif (dikonfirmasi eksplisit ke pengguna), bukan sesama dealer saja.
`coverageSummary()` (ringkasan "Dalam radius X km" di atas daftar) SENGAJA TIDAK
diubah — radius/`coverage.js` tetap ada dan tetap dipakai di situ; cuma metrik PER
BARIS pos yang berganti ke ring.
**Alasan:** Permintaan eksplisit Pakbos, dengan klarifikasi basis kontribusi
dikonfirmasi langsung (bukan diasumsikan) sebelum dikerjakan.
**Alternatif yang ditolak:** Basis kontribusi relatif terhadap dealer induk saja —
ditawarkan sebagai opsi, ditolak pengguna demi konsistensi dengan treemap "Per Pos".
**Konsekuensi:** `splitByCoverage`/radius TIDAK lagi dipakai di baris performa pos
(tetap dipakai `coverageSummary()` dan kartu rekap dealer, TIDAK dihapus — lihat
CLAUDE.md soal `coverage.js`). Blok dipindah lokasinya di halaman (baris penuh di
bawah Proporsi Penjualan, bukan lagi kartu di sisi treemap) supaya field baru yang
lebih banyak muat tanpa terpotong.

## [2026-08-31] Legenda peta: istilah Inggris HANYA di legenda, mode heatmap otomatis ikut filter Kota

**Konteks:** Legenda heatmap (persentil "Terbawah...Teratas" + interval tetap 6 kelas)
diminta Pakbos berganti istilah ("No Sales", "bottom"..."top", judul "Dynamic/Static
Relative Tiering..."), dan mode "Per Nilai Kontribusi" (kini "Static") diminta
otomatis aktif waktu filter Kota dipilih.
**Keputusan:** Label baru (`MAP_TIER_LABEL` di `render.js`) HANYA dipakai di legenda
peta — TIDAK menimpa `POSISI_LABEL` (Terbawah/Bawah/Tengah/Atas/Teratas) yang dipakai
di badge kelurahan, ringkasan kota, dan blok Performa Pos Dealer (dikonfirmasi
eksplisit: dua istilah berbeda untuk konsep yang sama, disengaja). Mode Static
sekaligus disederhanakan dari 6 jadi 5 kelas (kelas "0,081–1%" dan "Lebih dari 1%"
lama digabung jadi satu "top" di atas 0,08%) supaya jumlah baris legenda (5+no-sales=6)
sama dengan mode Dynamic. Auto-switch mode (`S.heatmapMode`) ditaruh di
`setScope()`/`clearScope()` di `filters.js` — BUKAN di `renderAll()` — supaya toggle
manual pengguna tidak ketiban reset di setiap render biasa, cuma waktu filter KOTA-nya
sendiri yang berubah.
**Alasan:** Permintaan eksplisit Pakbos untuk istilah dan perilaku otomatis; cakupan
istilah baru (cuma legenda, bukan global) dikonfirmasi langsung ke pengguna sebelum
dikerjakan untuk menghindari dua rombakan (istilah lalu dibalik lagi).
**Alternatif yang ditolak:** Mengganti `POSISI_LABEL` di semua tempat jadi istilah
Inggris — ditawarkan, ditolak pengguna. Mode Static dikunci (tidak bisa diganti manual
selagi filter Kota aktif) — ditawarkan, ditolak pengguna, override manual tetap jalan.
**Konsekuensi:** Ada DUA istilah berbeda untuk hal yang sama (persentil kontribusi)
di dashboard yang sama — legenda peta bilang "bottom", panel kelurahan bilang
"Terbawah" — disengaja, bukan inkonsistensi yang terlewat.

## [2026-08-31] Blok baru "Analisis Penjualan Wilayah": basis kontribusi generik atas activeRows()

**Konteks:** Permintaan Pakbos putaran ketiga: blok baru per DESA (nama desa,
kecamatan/kota, total sales, %kontribusi, posisi relatif), auto-looping sendiri,
menggantikan blok Performa Pos Dealer di panel kiri layar penuh peta KHUSUS waktu
filter dealer/pos aktif (default/filter kota tetap Performa Pos Dealer), dan SELALU
tampil sebagai blok tambahan di halaman biasa.
**Keputusan:** `contributionsByOutlet` (Bagian B1) diekstrak jadi pemanggil helper
generik `contributionsByField(rows, field)`, dipakai juga oleh `contributionsByVillage`
yang baru. %Kontribusi dan Posisi Relatif desa dihitung relatif terhadap
`activeRows()` APA ADANYA — BUKAN relatif terhadap kotanya sendiri seperti
`villageStats()` yang sudah ada untuk panel kelurahan. Panel kiri layar penuh peta
(satu slot) dibagi dua grup HTML yang saling toggle `hidden`
(`syncFullscreenPanels()` di `render.js`) berdasar `scopeValue('dealer')`/`scopeValue('pos')`.
Auto-loop dijaga DUA state terpisah (`S.liveWilayah`, `S.liveWilayahPaused`) supaya
render ulang yang sering (`renderAll()`) tidak menyalakan lagi interval yang sengaja
dihentikan orang lewat tombol Pause.
**Alasan:** Basis "relatif terhadap activeRows()" dipilih (bukan per-kota seperti
villageStats) karena `activeRows()` SUDAH otomatis sempit ke dealer/pos yang
difilter waktu itu yang aktif — jadi "kontribusi desa terhadap dealer/pos yang
dipilih" didapat gratis dari satu fungsi generik, tanpa percabangan kota/dealer/pos
yang terpisah. Dikonfirmasi eksplisit ke pengguna sebelum dikerjakan (dua opsi basis
ditawarkan langsung).
**Alternatif yang ditolak:** Basis kontribusi per-kota sendiri (pola `villageStats()`
yang sudah ada) — ditawarkan, ditolak pengguna. Auto-loop manual (pola tombol Live
yang sama seperti blok Performa Pos) — tidak ditawarkan sebagai alternatif karena
permintaan Pakbos eksplisit menyebut "auto looping", tapi arah tombolnya (Pause vs
Live sebagai titik mulai) tetap dikonfirmasi terpisah.
**Konsekuensi:** Blok ini TIDAK punya versi "tampilan besar" (modal) seperti Performa
Pos Dealer — cuma normal (`bodyWide`) dan layar-penuh-peta (`bodyCompact`). Sort-nya
TETAP (terendah→tertinggi, tanpa tombol balik arah) — beda dari blok Performa Pos
yang punya tombol urut, karena tujuannya beda (memantau berjalan, bukan mencari yang
paling bermasalah dulu).

## [2026-08-31] Titik dealer di peta jadi segitiga, bukan lingkaran

**Konteks:** Setelah titik dealer baru (entri Bagian D di atas) dipakai sungguhan,
Pakbos minta bentuknya diubah jadi segitiga supaya lebih mudah dibedakan dari titik
pos sekilas pandang, tanpa perlu membaca ukuran/warnanya dulu.
**Keputusan:** `.marker-outlet.dealer` (frontend/styles/app.css) dipotong `clip-path:
polygon(50% 0%, 0% 100%, 100% 100%)` dan `border-radius:0`, menimpa bentuk bulat dari
`.marker-outlet` dasar. Ikon di dalamnya (`ph-buildings`) dibiarkan, cuma digeser
sedikit (`padding-top`) supaya tidak terlalu mepet ke alas segitiga.
**Alasan:** Permintaan eksplisit Pakbos.
**Konsekuensi:** `npm run css` WAJIB dijalankan ulang tiap kali kelas Tailwind baru
dipakai di template literal JS yang belum pernah muncul di file lain — ini bug KEDUA
sesi ini yang disebabkan lupa langkah ini (yang pertama: `grid-cols-5` di board
performa, Bagian B). Dicatat di sini supaya sesi berikutnya tidak mengulanginya lagi.

## [2026-08-31] Ringkasan "Dalam radius" diganti ringkasan kontekstual per filter

**Konteks:** Permintaan Pakbos putaran keempat: ringkasan di atas daftar Performa Pos
Dealer (sebelumnya selalu "Dalam radius X km", radius-based) diminta berganti isi
menurut filter yang sedang aktif — Kota/Semua (jumlah desa, total sales, AVG
kontribusi, AVG posisi relatif), Dealer (+jumlah pos dealer, +AVG acuan bisnis), Pos
(total penjualan pos + jumlah desa & %kontribusi per ring 1/2/3).
**Keputusan:** `coverageSummary()` (radius-based) DIHAPUS, diganti `scopeSummary()`
yang bercabang tiga (`baseScopeSummary`/`dealerScopeSummary`/`posScopeSummary`) atas
`scopeValue('pos')`/`scopeValue('dealer')`. Kota dan Semua SENGAJA lewat fungsi yang
SAMA (`baseScopeSummary`) — `activeRows()` sudah otomatis mempersempit isi `rows`
tanpa perlu kode bercabang terpisah. `villageSalesRows()` (Bagian H2) diubah
mengembalikan `{list, breaks}` (bukan cuma array) supaya "AVG Posisi Relatif" bisa
diklasifikasikan pakai `breaks` yang PERSIS SAMA dipakai tiap baris di blok
Penjualan Wilayah — dikonfirmasi user: AVG posisi relatif = klasifikasikan RATA-RATA
%kontribusi, bukan rata-rata dari lima label kategorikal (yang tidak bermakna
matematis). AVG Acuan Bisnis = rata-rata SELISIH (`referenceGap`, poin persentase,
bisa plus/minus) — dikonfirmasi user, bukan rata-rata rasio.
**Alasan:** Permintaan eksplisit Pakbos; basis perhitungan (klasifikasi rata-rata,
bentuk AVG Acuan Bisnis) dikonfirmasi langsung sebelum dikerjakan karena "AVG posisi
relatif" atas data kategorikal tidak punya definisi tunggal yang jelas.
**Alternatif yang ditolak:** Ringkasan disembunyikan sama sekali waktu filter
"Semua" — ditawarkan, ditolak pengguna (dipilih tampil dengan bentuk sama seperti
Kota, cuma cakupan datanya seluruh project).
**Konsekuensi:** `splitByCoverage`/`S.radiusM`/`coverage.js` TIDAK dihapus — masih
dipakai `dealerCardHtml()` dan tooltip kelurahan (`outlets.js`), SEKARANG diam-diam
terkunci ke default 5000 m karena pemilih radiusnya sendiri dihapus (lihat entri
berikutnya) — pengguna tidak lagi bisa mengubahnya dari UI. Kalau dua tempat itu
ternyata juga perlu ikut berubah, itu permintaan terpisah, bukan diasumsikan di sini.

## [2026-08-31] Radius jangkauan (3/5/7/10 km) dan Lingkaran Radius dihapus total, diganti Tampilkan Ring

**Konteks:** Permintaan Pakbos: pemilih radius jangkauan di Opsi Peta ("radius full
hilang") diganti pilihan tampilan Ring 1/2/3 — menyorot desa yang termasuk ring itu
milik pos yang sedang dipilih di peta, bukan lagi lingkaran geometris di sekitarnya.
**Keputusan:** Toggle "Lingkaran Radius" (`opt-radius`), blok pemilih "Radius
jangkauan" (`pilihan-radius`/`label-radius`), lapisan `radius-isi`/`radius-garis`,
fungsi `setRadius()`, dan pemanggilan `circle()` di `redrawMap()` DIHAPUS BERSIH dari
`map.js`/`app.js`/`index.html` (bukan cuma disembunyikan) — dikonfirmasi lewat
`test/page.test.js` yang secara eksplisit menegaskan ketiadaannya. Diganti
`setRingView(ring)`/`paintRingView()` (`map.js`) — berbagi lapisan `kel-ring-*` yang
SAMA dengan mode edit ring (Bagian D3), lazy-load sekali dipakai dua mode. Klik ring
yang sudah aktif mematikannya (pola sama seperti `setScope()`).
**Alasan:** Permintaan eksplisit Pakbos, dengan perilaku tampilan (menyorot desa milik
pos terpilih, bukan sekadar mengganti nama tombol) dikonfirmasi langsung.
**Konflik yang harus dijaga:** `paintRingView()` (lihat-saja) dan `setRingPaint(draft)`
(edit, Bagian D3) berbagi layer `kel-ring-isi`/`kel-ring-garis` yang SAMA — kalau
dua-duanya menulis di layer itu dalam satu saat, salah satu bisa menimpa yang lain
tanpa peringatan (draft yang sedang disunting bisa "hilang" secara visual). Dijaga
dua arah: `paintRingView()` diam total selagi `window.ringEditing()` true (dicek di
awal fungsi), dan `startRingEditFor()` mematikan `S.ringView` begitu masuk mode edit.
`redrawMap()` (jalan tiap `renderAll()`) memanggil `paintRingView()` supaya ganti pos
otomatis memperbarui sorotan — INI JUGA berarti kalau proteksi di atas lupa
dipasang, sorotan lihat-saja akan menimpa draft edit berkali-kali per detik, bukan
kejadian langka yang gampang terlewat waktu menguji.
**Konsekuensi:** `S.radiusM`/`S.coverageAll`/`S.radiiM` TETAP ADA di state.js (dipakai
`dealerCardHtml()`/tooltip, lihat entri di atas) tapi TIDAK LAGI ada UI yang
mengubahnya — nilainya diam-diam tetap di default 5000 m selamanya kecuali kode lain
mengubahnya secara terprogram. `circle()` di `geo.js` TIDAK dihapus (fungsi geometri
generik, diuji terpisah di `test/geo.test.js`, dan CLAUDE.md tidak melarang
menyimpan utilitas murni yang sedang tidak dipakai) — cuma pemanggilnya di `map.js`
yang hilang.

## [2026-08-31] Ring pindah ke DEALER+kecamatan, Coverage baru milik POS (1-8)

**Konteks:** Pagi hari yang sama, ring dipindah dari kecamatan ke kelurahan (per
outlet) atas permintaan Pakbos — lihat entri "Ring per pos, per kelurahan"
sebelumnya. Sore harinya datang permintaan lanjutan yang MEMBALIK arah itu lagi,
tapi bukan pembatalan: alasannya satu DEALER menaungi banyak POS sekaligus, jadi
kecamatan (bukan kelurahan yang terlalu detail) pas untuk level dealer, sementara POS
sendiri mendapat konsep baru — coverage, 8 slot bukan 3, karena satu POS bisa
melayani kecamatan lebih beragam daripada satu ring dealer.

**Keputusan:**
- `outlet_rings` (per outlet, per kelurahan, ring 1-3) **DIHAPUS TOTAL** lewat
  `DROP TABLE IF EXISTS` di `schema.sql`. Data ring versi kelurahan yang baru saja
  dipulihkan dari cadangan pagi itu **sengaja tidak diturunkan** ke skema baru.
- `dealer_rings` (dealer_code, district_code, ring 1-3) menggantikannya.
- `pos_coverage_district` (outlet_code, district_code, coverage_num 1-8) — konsep
  BARU, bukan penggantian nama dari tabel `coverage` (radius PostGIS lama, tetap
  dipertahankan terpisah, lihat entri-entri sebelumnya soal itu).
- Backend: `repo.saveDealerRings`/`allDealerRings` dan `repo.savePosCoverage`/
  `allPosCoverage` menggantikan `saveOutletRings`/`allRings`, pola replace-penuh
  yang sama. Rute `PUT /dealers/:code/rings` dan `PUT /outlets/:code/coverage`
  menggantikan `PUT /outlets/:code/rings`.
- Frontend: `frontend/js/rings.js` digeneralisasi jadi satu mesin
  (`createGroupEditor`) dipakai dua instance (dealer-ring 3 slot, pos-coverage 8
  slot) — dijustifikasi karena alur draft/pemilih/simpan ~200 baris identik di
  keduanya, menduplikasi berarti merawat dua salinan yang harus tetap sinkron.
  `map.js`: layer `kel-ring-*` (khusus edit ring versi kelurahan) dihapus total,
  digantikan `kec-isi` — satu layer fill baru di source `kec` yang sudah ada
  (dipakai bersama referensi visual kecamatan `kec-garis`/`kec-nama`). Opsi peta
  "Tampilkan Ring" (3 tombol) diganti dua grup: "Tampilan Ring Dealer" (Lokasi,
  Ring 1-3, aktif hanya waktu scope=dealer) dan "Tampilan Coverage POS" (Lokasi,
  Cov 1-8, aktif hanya waktu scope=pos) — nonaktif/pudar dijaga
  `syncGroupControls()`, dipanggil tiap `setScope()` lewat `window` (pola sama
  seperti `syncHeatmapModeButtons`, menghindari impor melingkar filters.js↔map.js).
- Agregasi: `sales-stats.js` `outletRingSplit()` (3 slot, per-outlet) diganti
  `groupSplit()` (generik N slot, dipakai coverage pos 8-slot) dan `dealerRingSplit()`
  (BARU — Ring 1/2/3 dealer + "Coverage gabungan" yaitu union kecamatan dari seluruh
  coverage POS cabangnya). **Kalau satu kecamatan masuk ring DAN coverage gabungan
  sekaligus, RING MENANG** — dikonfirmasi eksplisit ke pengguna, coverage gabungan
  cuma menampung kecamatan yang tidak masuk ring manapun.
- Master Dealer (`tables.js`) mendapat 3 kolom Ring + tombol "Ring" baru; Master Pos
  Dealer KEHILANGAN 3 kolom Ring lama, mendapat 1 kolom "Coverage" ringkas (8 slot
  tidak muat sebagai kolom terpisah) + tombol "Coverage" menggantikan tombol "Ring".

**Alasan:** Permintaan eksplisit pengguna, dikonfirmasi lewat serangkaian pertanyaan
sebelum implementasi (level ring/coverage, cara mengatasi tumpang tindih, cara
menyelesaikan nama kecamatan yang ambigu di sumber Excel).

**Data seed baru** (`scripts/import-dealer-pos-rings.js`, skrip baru): mengimpor
Master Dealer (78 baris) dan Master Pos (109 baris) dari
`Dealer & POS (dgn koordinat dealer).xlsx` (sheet "Dealer" dan "POS"), ring dealer
dari `Ring dealer.xls` (format BINER LAMA — perlu dependency baru `xlsx`/SheetJS
karena `exceljs` gagal DIAM-DIAM atas format ini, `worksheets.length === 0` tanpa
error), dan coverage POS dari kolom "KEC COVER 1-8" sheet POS yang sama.

**Temuan penting yang mengubah desain skrip di tengah jalan:**
1. `outlets.outlet_code` LAMA (level cabang, ~55-79 kode, dipakai 9.949 baris
   penjualan dari cadangan pagi) TIDAK SEKELUARGA dengan level yang diminta sekarang
   (109 POS fisik, kolom "Kode POS OCEAN"). Dikonfirmasi & diterima pengguna: skrip
   ini **mengosongkan** `sales`/`unmatched`/`coverage`/`outlets` (bukan
   `astra_customers`) sebelum menulis ulang — sama seperti tombol "Reset" di Master
   Pos Dealer. Penjualan sungguhan perlu diimpor ulang lewat halaman Import Data
   sesudahnya, memakai kode pos baru. Sistem input penjualan PER-POS sendiri belum
   ada (dikonfirmasi pengguna) — baru akan dikembangkan setelah format database ini
   dianggap final.
2. Kolom "Nama Dealer System" di sheet Dealer ternyata nama level CABANG
   ("NUSANTARA SAKTI - GEJAYAN"), bukan nama perusahaan induk — sempat salah
   memakai `guessDealerName()` (memotong " - GEJAYAN") sehingga 78 baris cuma
   menghasilkan 51 dealer_code unik. Diperbaiki: dealer_code diturunkan dari NAMA
   UTUH (cuma awalan badan usaha PT/CV/dst. yang dilucuti oleh `coreDealerName()`
   baru di skrip ini).
3. Sheet POS dan sheet RING cuma menyebut nama PERUSAHAAN INDUK ("PT. NUSANTARA
   SAKTI"), bukan cabang spesifik — tidak cukup untuk mencocokkan ke salah satu dari
   78 dealer_code. Diselesaikan lewat kolom "Kode Dealer"/"Kode AHM Dealer" NUMERIK
   yang ternyata identik di ketiga sheet (diverifikasi: seluruh kode di POS dan RING
   ada persis di antara 78 kode Dealer, nol yang hilang) — dealer diselesaikan lewat
   kode itu, bukan menebak nama.
4. `backend/core/region.js` mendapat `coreCityName()` baru: melucuti awalan
   "Kabupaten"/"Kab."/"Kota"/"Kotamadya" dari KEDUA sisi (teks Excel maupun
   `villages.city_name`) supaya "Kab. Sleman" bertemu "Kabupaten Sleman" tanpa tabel
   alias. Satu alias sumber-spesifik ditulis eksplisit di skrip: "KODYA" (singkatan
   lama untuk kotamadya) dipakai sendirian tanpa nama kota di berkas Ring, dan di
   cakupan Jateng+DIY cuma berarti Kota Yogyakarta.
5. `backend/core/excel-coords.js` (baru): `cellText()` dan `parseLongLat()`
   dipindahkan dari `scripts/fill-pos-coordinates.js` ke modul bersama ini —
   dipakai juga oleh skrip baru, sekarang tidak digandakan.

**Alternatif yang ditolak:** Mempertahankan `outlets.outlet_code` level cabang lama
(79 kode) supaya 9.949 baris penjualan cadangan tetap tersambung — ditolak eksplisit
oleh pengguna karena permintaan asli memang 109 POS fisik, dan data penjualan
cadangan itu sendiri levelnya cuma dealer (tidak ada informasi POS), jadi tidak ada
yang hilang secara bermakna.

**Konsekuensi:**
- Dependency baru `xlsx` (SheetJS) di `package.json`. **Catatan keamanan belum
  selesai:** `npm audit` melaporkan kerentanan HIGH (Prototype Pollution, ReDoS) di
  paket ini TANPA PERBAIKAN tersedia dari registry npm. Risikonya kecil selama
  pemakaiannya cuma skrip CLI sekali-jalan yang dijalankan manual terhadap berkas
  lokal tepercaya (bukan bagian server yang menerima input dari luar) — tapi ini
  BELUM diverifikasi ulang secara berkala dan perlu dipantau kalau SheetJS merilis
  versi terbaru di registry sendiri (di luar npm).
- Peta akan KOSONG (tanpa data penjualan) sampai data bulan berjalan diimpor ulang
  lewat Import Data dengan kode pos yang baru.
- 17 nama kecamatan di kolom KEC COVER sheet POS tidak cocok/ambigu (kemungkinan
  salah ketik di sumber, mis. "KALOGONDANG" vs kemungkinan "Kaligondang") —
  dilaporkan skrip, TIDAK ditulis ke `pos_coverage_district`, menunggu perbaikan
  manual di Excel sumber lalu impor ulang.
- **Belum diverifikasi visual di browser** oleh manusia — API dan test suite (26/26
  hijau) sudah dicek, tapi klik-per-klik UI baru (editor ring dealer, editor
  coverage pos, dua grup Opsi Peta, tombol quick-access) belum pernah dicoba di
  browser sungguhan. Ini yang paling perlu dicek berikutnya.
- Tidak ada tes otomatis untuk `scripts/import-dealer-pos-rings.js` sendiri (beda
  dari `scripts/fill-pos-coordinates.js` yang punya `test/fill-pos-coordinates.test.js`)
  — diverifikasi manual terhadap berkas Excel sungguhan sampai hasilnya bersih
  (78/78 dealer, 109/109 pos, 0 dealer tidak dikenal), tapi belum ada jaring
  pengaman otomatis kalau ada yang mengubah skrip ini nanti.

## [2026-08-31] Outlet "proxy dealer": penjualan bulanan tersambung ke dealer, bukan pos fisik

**Konteks:** Begitu Master Pos Dealer pindah ke 109 kode fisik (entri di atas),
pengguna mengimpor ulang Excel penjualan bulanan sungguhan lewat Import Data.
Excel itu ternyata cuma menyebut identitas level DEALER (kolom "Kode Dealer",
dipakai sejak awal proyek ini sebagai `COLUMN.outletCode` di
`backend/core/aggregate.js` — lihat komentarnya sendiri: "Kolom 7 diberi judul
'Kode Dealer', tapi isinya kode OUTLET"). Levelnya tidak sekeluarga dengan 109
kode fisik baru, jadi importer bulanan menebak semuanya sebagai "outlet baru".

**Bug kedua yang ikut ketahuan, DIPERBAIKI:** `readXlsx()` di
`backend/server/importer.js` cuma membuka sel rich-text ExcelJS (`.text`), tidak
pernah membuka sel FORMULA (`{formula, result}`). Kolom nama dealer di Excel
sungguhan berisi rumus `VLOOKUP`, jadi tiap nama yang "baru" tertulis sebagai
teks literal `"[object Object]"` ke `dealers`/`outlets` — itulah asal tulisan
"[object Object]" di kolom "Pos Dealer" pada Data Konsumen (bukan bug tampilan;
`esc()` cuma menampilkan apa adanya string yang memang sudah rusak sejak
ditulis ke database). `backend/core/excel-coords.js` `cellText()` diperluas
menangani DUA bentuk sel (formula DAN rich-text sekaligus, sebelumnya cuma satu
di tiap sisi — `excel-coords.js` cuma formula, `importer.js` inline cuma
rich-text) dan `readXlsx()` sekarang memanggilnya, bukan ternary sendiri.

**Keputusan:** Bukannya mengubah skema `sales`/`customers` (dipakai banyak
tempat — JOIN dealer, coverage, filter scope 'pos'), satu baris `outlets`
"proxy" dibuat PER DEALER, dikunci ke `dealers.legacy_code` (kolom baru — kode
"Kode Dealer" numerik dari sheet Dealer, mis. "11506", beda dari `dealer_code`
turunan nama). `sales.outlet_code`/`customers.outlet_code` yang levelnya
memang dealer langsung cocok ke baris proxy ini TANPA impor ulang — JOIN
dealer, KPI, dan panel yang sudah ada semua tetap jalan apa adanya. Baris
proxy `lat`/`lng` sengaja `NULL` (bukan koordinat dealer) supaya tidak pernah
jadi pin ganda di peta (`drawMarkers()` sudah `if (outlet.lat == null) return;`).
Ditandai kolom baru `outlets.is_dealer_proxy`, disembunyikan dari katalog
Master Pos Dealer (`S.realOutlets` di `frontend/js/app.js`, dipakai
`renderOutletTable()` dan dropdown filter Pos) dan dari hitungan "Jumlah Pos"
(`listDealers()` — `COUNT(...) FILTER (WHERE NOT is_dealer_proxy)`), TAPI
tetap ada di `S.outletByCode`/`S.outlets` penuh supaya nama dealer tetap
resolve benar di kolom "Pos Dealer" dan filter Data Konsumen per dealer.

`scripts/import-dealer-pos-rings.js` mendapat Fase D (upsert 78 baris proxy,
sekaligus MEMPERBAIKI baris `outlet_name='[object Object]'`/
`dealer_code='OBJECTOBJECT'` yang sudah terlanjur tertulis — `ON CONFLICT DO
UPDATE` menimpa in-place, tidak perlu DELETE yang akan gagal kena FK selama
`sales` masih menunjuknya) dan flag baru `--no-reset` (lewati blok RESET
supaya bisa memperbaiki Master Dealer/Pos tanpa membuang sales/customers yang
sudah diimpor). Kolom Kel/Kec (F/G) sheet POS, yang sebelumnya sama sekali
tidak dibaca, sekarang dipakai mencari kabupaten POS ITU SENDIRI — diutamakan
di atas kabupaten dealer induk waktu menyaring kandidat kecamatan KEC COVER
1-8 (satu dealer bisa punya POS di kabupaten tetangga yang berbeda).

**Alasan:** Permintaan eksplisit pengguna ("connect ke dealer, bukan pos,
sebab data import saat ini hanya terkoneksi dengan kode dealer") — sistem
input penjualan PER-POS memang belum ada, direncanakan dikembangkan nanti
setelah format database final. Proxy outlet dipilih daripada mengubah skema
`sales` karena jauh lebih kecil blast radius-nya — nol perubahan di
`aggregate.js`, `dealerBreakdown()`, `coverage-store.js`, filter scope 'pos',
dan seluruh JOIN yang sudah ada.

**Alternatif yang ditolak:** Mengubah `sales`/`customers` menambah kolom
`dealer_code` dan melonggarkan `outlet_code` jadi nullable — ditolak, blast
radius jauh lebih besar (menyentuh PK `sales`, semua JOIN outlets, dan
importer bulanan) untuk manfaat yang sama persis dengan pendekatan proxy yang
jauh lebih kecil perubahannya.

**Konsekuensi:**
- `outlets` sekarang berisi DUA JENIS baris dengan tujuan berbeda: 109 pos
  fisik sungguhan, dan 78 proxy dealer. Kode mana pun yang membaca `S.outlets`/
  `outlets` langsung (bukan lewat `S.realOutlets`) HARUS sadar bisa dapat baris
  proxy — sudah diperiksa satu per satu (peta, performa pos, filter konsumen per
  dealer semuanya SENGAJA tetap memakai daftar penuh; lihat komentar di kode).
- `scripts/export-geo.js` di folder proyek AKTIF (`...\astra-command-center\
  astra-command-center\astra-command-center`) ternyata TERTINGGAL dari
  perbaikan `kota.geojson` 404 sesi sebelumnya (perbaikan itu sempat dilakukan
  di folder LUAR yang salah, sebelum ketahuan proyek sudah pindah ke clone git
  di dalam folder itu sendiri) DAN dari pembersihan `tulisKelurahanRing()`
  (fitur edit-ring-per-kelurahan sudah diganti ring-dealer-per-kecamatan sore
  itu juga). Dua-duanya diperbaiki sekalian di sesi ini: `tulisKota()`
  ditambahkan lagi, `tulisKelurahanRing()`/`kelurahan-ring.geojson` dihapus
  (tidak ada lagi yang memakainya).
- Tes baru: `test/excel-coords.test.js` (cellText dua bentuk sel), kasus
  formula tambahan di `test/xlsx.test.js`, kasus `outlets.is_dealer_proxy` di
  `test/dealers-crud.test.js`. `npm test` 27/27 hijau.
- **Belum diverifikasi visual di browser** — API dicek lewat curl (Data
  Konsumen, Master Dealer, Master Pos semua mengembalikan nilai yang benar),
  tapi belum diklik langsung di browser sungguhan.

## [2026-08-31] Ringkasan atas halaman Insight jadi kontekstual per filter

**Konteks:** Blok ringkasan paling atas halaman Insight selalu menampilkan 4
kartu tetap (Dealer Aktif, Total Penjualan, Kelurahan Terlayani, Kelurahan
Kosong) tidak peduli filter apa yang aktif — tidak berubah walau pengguna
sedang melihat satu kota, satu dealer, atau satu pos tertentu.

**Keputusan:** Blok diganti jadi kontekstual, isinya beda per level filter
aktif (fungsi baru `topScopeSummary()` di `frontend/js/render.js`):
- Filter Kota (atau tanpa filter): Jumlah Desa, Total Penjualan, AVG Kontribusi
  Desa, AVG Posisi Relatif Desa (`baseScopeSummary()`, sudah ada sebelumnya).
- Filter Dealer: field di atas ditambah Jumlah Pos Dealer, AVG Acuan Bisnis
  Desa, lalu pecahan Ring 1/2/3 + Coverage gabungan (fungsi baru
  `dealerScopeBaseCells()` dipakai bareng oleh kartu atas ini DAN panel
  jangkauan yang sudah ada, supaya logika sel dealer tidak dobel ditulis).
- Filter Pos: Total Penjualan Pos + pecahan Coverage 1-8, masing-masing dengan
  jumlah desa dan persen kontribusi (`posScopeSummary()`, sudah ada
  sebelumnya, dipakai apa adanya).

Disusun satu baris (`summaryGridHtml()`, grid CSS bukan flex) supaya jumlah
kartu yang beda-beda per filter tetap rapi tanpa perlu markup terpisah per
skenario.

**Alasan:** Permintaan eksplisit pengguna — kartu KPI tetap tidak relevan
begitu pengguna sudah mempersempit ke satu dealer/pos tertentu (Total Penjualan
se-Indonesia tidak berguna waktu sedang melihat satu pos), dan sebaliknya
field khusus ring/coverage baru tidak pernah muncul di titik masuk paling
utama halaman.

**Konsekuensi:** `renderKpi(rows, perVillage)` (fungsi lama, 4 kartu statis)
dihapus total, diganti `renderTopSummary(rows)`. Markup 4 `.stat-card` di
`frontend/index.html` diganti satu `<div id="ringkas-utama">` kosong yang
diisi lewat JS; kelas CSS `.stat-card`/`.stat-card:hover` yang jadi tidak
dipakai lagi ikut dihapus dari `frontend/styles/app.css` (`npm run css`
dijalankan ulang). `npm test` tetap 27/27 hijau setelah perubahan ini.

## [2026-08-31] Grid ringkasan: `auto-fill` diganti `auto-fit` supaya tidak menyisakan ruang kosong

**Konteks:** Setelah perubahan di atas, blok ringkasan atas (kartu lebih
sedikit di skenario kota/pos dibanding dealer) menyisakan ruang kosong di
ujung kanan baris pada layar lebar — sel-selnya rata kiri, tidak melebar
mengisi baris.

**Keputusan:** `summaryGridHtml()` di `frontend/js/render.js` (dipakai
bersama oleh `#ringkas-utama` dan panel jangkauan `#ringkas-jangkauan` yang
sudah ada) — `grid-template-columns:repeat(auto-fill,minmax(84px,1fr))`
diganti `auto-fit`.

**Alasan:** Beda perilaku dua kata kunci CSS Grid ini: `auto-fill` tetap
mencadangkan track kosong seukuran `minmax()` walau tidak ada sel yang
mengisinya (sel yang ADA jadi rata kiri dengan sisa track kosong di kanan);
`auto-fit` meruntuhkan track kosong itu sehingga sel yang ada melebar lewat
`1fr` mengisi baris penuh. Satu kata kunci, tidak perlu breakpoint atau JS
tambahan, dan otomatis berlaku di kedua tempat pemakainya.

**Konsekuensi:** Tidak ada — perubahan CSS murni lewat atribut `style` inline
(bukan kelas Tailwind), jadi tidak perlu `npm run css` ulang. `npm test`
tetap 27/27 hijau. Sama seperti entri di atas, belum diverifikasi visual di
browser sungguhan.

## [2026-08-31] `API_STUB` di `build-offline.js` disamakan lagi dengan `api.js` asli

**Konteks:** `npm run offline-html` (perkakas "save HTML progres" — merakit
seluruh frontend + data database jadi satu berkas HTML mandiri, tanpa server,
untuk didemokan lewat WhatsApp/email) gagal dengan `Pengganti api.js kurang:
fetchDistricts, saveDealerRings, savePosCoverage, resetOutlets, createDealer,
saveDealer, deleteDealer, previewOutletImport, commitOutletImport`. Kesembilan
fungsi itu ditambahkan ke `api.js` asli oleh fitur-fitur sesi ini (ring
dealer/coverage pos, CRUD Master Dealer, impor Master Pos) tapi `API_STUB`
(salinan `api.js` versi offline, dipakai `build-offline.js` supaya berkas
demo tidak butuh server sungguhan) tidak ikut diperbarui.

**Keputusan:** Sembilan fungsi ditambahkan ke `API_STUB`, mengikuti pola yang
sudah ada: `fetchDistricts` (baca) resolve `{ districts: [] }` langsung
(belum ada pemanggilnya di frontend saat ini, jadi array kosong aman); delapan
sisanya (semuanya aksi tulis — simpan ring/coverage, reset outlets, CRUD
dealer, impor master pos) ditolak lewat `tolak()` yang sudah ada, sama seperti
`saveOutlet`/`uploadImport`/dll: berkas demo memang cuma untuk dilihat, bukan
diedit.

**Alasan:** `build-offline.js` sendiri sudah punya pemeriksa (`kurang =
exportsOf(asli).filter(...)`) yang sengaja GAGAL KERAS kalau ada ekspor
`api.js` asli yang tidak disebut di `API_STUB` — supaya modul lain yang
memanggil fungsi hilang itu tidak diam-diam dapat `undefined` di berkas demo.
Tinggal menyamakan daftarnya.

**Konsekuensi:** `npm run offline-html` berhasil lagi (`prototype/astra-offline.html`,
11,7 MB, 3.326 kelurahan · 187 pos · 18.915 unit). `npm test` tetap 27/27
hijau (build-offline tidak ikut test suite, dicek manual lewat run langsung).
Editor ring dealer/coverage pos, tombol reset outlets, dan CRUD Master Dealer
di berkas demo sekarang akan menampilkan pesan "tidak bisa dilakukan di
berkas demo" alih-alih membuat halaman mati diam-diam.

## [2026-08-31] Bawaan Opsi Peta saat halaman dibuka: Satelit + live dashboard performa ikut auto-mulai

**Konteks:** Permintaan eksplisit pengguna soal tampilan bawaan (default) waktu
halaman pertama dibuka. Sebagian besar (nama toggle "Batas dan Nama
Kelurahan/Desa"/"...Kecamatan"/"...Kota", status On/Off Batas Kelurahan/
Kecamatan/Kota, Titik Dealer terpisah dari Titik Pos, Lingkaran Radius)
ternyata **sudah** sesuai permintaan dari perubahan sesi-sesi sebelumnya —
cuma dua yang belum: basemap bawaan dan status live-scroll panel Performa Pos.

**Keputusan:**
- `S.basemap` bawaan `'lokal'` → `'satelit'` (`frontend/js/state.js`). Gaya
  awal MapLibre (`setupMap()`) tetap menyalakan lapisan 'lokal' — diubah lewat
  `setBasemap(S.basemap)` yang dipanggil di dalam penangan `S.map.on('load', ...)`
  (`frontend/js/app.js`), di belakang `pageLoader` supaya tidak ada kedipan
  basemap salah sebelum berpindah. Kelas tombol statis di `index.html`
  (`bm-lokal`/`bm-satelit`) ikut ditukar supaya konsisten dengan JS-nya.
- **Analisis Performa Pos Dealer** kini auto-mulai gulir otomatis begitu ada
  isinya, sama seperti **Analisis Penjualan Wilayah** yang sudah begitu sejak
  awal — permintaan eksplisit "live dashboard ... dan analisis wilayah: on".
  `toggleLivePerforma()` (`frontend/js/render.js`) dipecah jadi
  `startLivePerforma()`/`stopLivePerforma()`/`autoStartPerforma()` mengikuti
  pola persis `startLiveWilayah()`/`autoStartWilayah()` yang sudah ada:
  `S.livePerformaPaused` (state baru, `state.js`) membedakan "belum pernah
  mulai" (auto-start jalan) dari "pengguna menekan Pause" (jangan auto-mulai
  lagi). `renderPerformance()` memanggil `autoStartPerforma()` tiap render,
  sama seperti `renderWilayah()` sudah memanggil `autoStartWilayah()`.
  `closePerformaFull()` (tombol tutup tampilan besar) sengaja memanggil
  `stopLivePerforma()` langsung — BUKAN `toggleLivePerforma()` — supaya
  `livePerformaPaused` tidak ikut ke-set: begitu modal ditutup, panel normal
  yang jadi terlihat harus tetap auto-mulai lagi sendiri, bukan diam menunggu
  tombol Live diklik manual.

**Alasan:** Kedua panel (Performa Pos, Penjualan Wilayah) sama-sama dipakai
sebagai layar proyeksi/tempel di rapat — permintaan pengguna memperlakukan
keduanya setara: berjalan sendiri begitu halaman dibuka, tidak butuh orang
yang berdiri di depan laptop menekan tombol Live dulu.

**Alternatif yang ditolak:** Menyalakan `livePerforma` langsung di `boot()`
sekali di awal — ditolak, karena panel Performa punya TIGA wadah berbeda
(panel biasa, layar penuh peta `fs-performa`, tampilan besar `fp-performa`)
yang bergantian terlihat; auto-start yang digantung ke tiap `renderPerformance()`
(dipanggil ulang tiap kali salah satu wadah itu aktif) lebih kokoh — sama
seperti alasan `autoStartWilayah()` sudah dirancang begitu sebelumnya.

**Ditanyakan, TIDAK diubah:** Warna garis/nama batas Kecamatan (pink
`#db2777`, permintaan pengguna sempat menyebut "ganti warnanya jadi" tanpa
menyebut warna tujuan) — ditanyakan balik, pengguna memilih tetap pink.
Default toggle "Titik Pos" (Off/On tidak disebutkan di permintaan) dibiarkan
seperti sebelumnya (On), simetris dengan Titik Dealer dan Titik Penjualan
yang sama-sama On.

**Konsekuensi:** `npm test` tetap 27/27 hijau — `test/page.test.js` diperluas
dengan pemeriksaan baru: `closePerformaFull` memanggil `stopLivePerforma()`
dan TIDAK menandai `livePerformaPaused`, `stopLivePerforma`/`autoStartPerforma`
punya isi yang benar. **Belum diverifikasi visual di browser** — termasuk
basemap yang benar-benar tampil Satelit saat halaman dibuka, dan kedua panel
live-scroll benar-benar bergulir sendiri tanpa diklik.

## [2026-08-31] Kartu dealer/pos di peta diganti metrik kontribusi; navbar disederhanakan jadi 4 tombol + flyout Master

**Konteks:** Permintaan pengguna, empat bagian sekaligus (direncanakan lewat
Plan Mode, tiga agen Explore paralel menelusuri kode sebelum menulis
rencana): (1) kartu info dealer/pos di peta (`#kartu-dealer`/`#fs-kartu`)
isinya diganti dari trio lama berbasis radius (Total/%dalam jangkauan/%luar
jangkauan) jadi metrik kontribusi/posisi relatif/acuan bisnis yang sudah
dipakai di panel lain, plus pecahan ring (dealer)/coverage (pos); (2) blok
Analisis Performa Pos Dealer & Analisis Penjualan Wilayah di halaman Insight
disusun sebaris 2 kolom porsi 70/30; (3) judul halaman "Insight Distribusi
Geospasial" dihapus; (4) navbar atas disederhanakan dari 6 tombol datar jadi
4 (Insight & Peta, Import Data, Data Konsumen, Master), dengan Master Dealer/
Master Pos Dealer/Master Kelurahan dipindah ke dalam flyout baru. (Butir
"auto-scroll panel layar penuh" yang sama-sama diminta di pesan ini SUDAH
selesai dari entri di atas, tidak ada kode baru untuknya.)

Dua hal dikonfirmasi lewat pertanyaan sebelum implementasi: field baru "Pos"
di kartu dealer menampilkan nama pos yang aktif (scope pos dipilih) atau
jumlah pos (scope dealer saja) — bukan daftar chip pos yang sudah ada
(chip itu dipertahankan apa adanya, terpisah dari field ini); dan item
flyout "Master Kecamatan" merujuk ke halaman "Master Kelurahan" yang sudah
ada (sudah mencakup hierarki kabupaten→kecamatan→kelurahan) — TIDAK ada
halaman baru, label dipakai apa adanya di flyout.

**Keputusan — kartu dealer/pos** (`dealerCardHtml()`, `frontend/js/render.js`,
dipakai kedua wadah `#kartu-dealer`/`#fs-kartu` lewat `renderDealerCard()`):
`splitByCoverage()` (radius lama, TIDAK dihapus — tetap dipakai tooltip
kelurahan `outlets.js`, di luar cakupan ini) dan teks "Rekap seluruh pos di
bawah dealer ini" dibuang dari kartu ini. `rows` (sales dealer-wide, TIDAK
dipersempit filter pos) tetap seperti sebelumnya — permintaan pengguna
sendiri menyebut "AVG Kontribusi **dealer**", jadi AVG Kontribusi/Posisi
Relatif/Acuan Bisnis tetap level dealer walau sedang melihat satu pos
(diambil dari 3 sel terakhir `dealerScopeBaseCells(rows, code)`, fungsi yang
sudah ada, dipakai bareng `dealerScopeSummary()`/`topScopeSummary()`).
Cabang ring/coverage beda dari AVG di atasnya: pos aktif → `groupSplit()`
dipanggil dengan `rows` yang DISARING ULANG ke `r.outlet === activePos`
(coverage % pos itu sendiri, bukan seluruh dealer disaring lewat batas
kecamatan satu pos — beda arti kalau dipakai `rows` dealer-wide apa adanya,
sempat salah di draf pertama sebelum diperbaiki); tidak ada pos aktif →
`dealerRingSplit()` dengan `rows` dealer-wide, "Luar" = `100 - ring1% -
ring2% - ring3%` (dihitung di sini, bukan field `dealerRingSplit()` — kartu
ini cuma minta 4 angka, beda dari "Coverage Gabungan Pos" terpisah di panel
`ringkas-jangkauan`). Semua dirender lewat `summaryGridHtml()` (grid
`auto-fit`, sudah ada, dipakai bareng panel summary lain) karena jumlah sel
sekarang variabel (8 sel scope dealer, 12 sel scope pos) — trio flex lama
tidak muat lagi. Chip daftar pos, tombol "Rincian per kelurahan"/"Tutup"
dipertahankan apa adanya.

**Keputusan — layout Insight**: kartu "Analisis Performa Pos Dealer"
(`frontend/index.html`) dan "Analisis Penjualan Wilayah" dibungkus satu
`<div class="grid grid-cols-1 xl:grid-cols-10 gap-4">` dengan `xl:col-span-7`/
`xl:col-span-3` — pola yang sama dengan split 66/33 tab Import
(`xl:grid-cols-3` + `xl:col-span-2`), basis 10 kolom di sini supaya rasio
70/30 pas. Stack 1 kolom di bawah breakpoint `xl`. Isi tiap kartu (id,
tombol Live/Sort, dll.) tidak berubah — `renderPerformance()`/`renderWilayah()`
dikonfirmasi cuma mengisi `innerHTML` elemen leaf, tidak pernah menyentuh
wadah luar, jadi perubahan ini murni markup.

**Keputusan — judul dihapus**: wadah `<div>` berisi `<h1>Insight Distribusi
Geospasial</h1>` + `<p>Sebaran penjualan...</p>` di `frontend/index.html`
dihapus utuh (dikonfirmasi HANYA berisi dua elemen itu). `#ringkas-utama`
(kartu ringkasan atas) sibling terpisah, tidak ikut terpengaruh.

**Keputusan — navbar & flyout Master**: `nav-dealer`/`nav-pos`/`nav-kelurahan`
(tombol, id, `onclick="switchTab(...)"` — tidak berubah sama sekali) dipindah
dari level atas navbar ke dalam panel `#master-panel` yang dipicu tombol
`#nav-master`. Gaya visual pakai ulang kelas `.pilih`/`.pilih-panel`/
`.pilih-opsi` yang sudah ada (combobox filter) supaya konsisten, TAPI logika
buka/tutup baru (`toggleMasterMenu()`/`closeMasterMenu()`, `frontend/js/
tables.js`, dekat `switchTab`) — bukan pakai ulang `combobox.js` langsung
karena `terbuka`/`host()`/`_combo` di sana terikat erat ke semantik filter
(pairs, onPick, kotak cari) yang tidak relevan untuk tiga tombol navigasi
biasa. `switchTab()` dapat dua baris tambahan: menutup flyout tiap kali
tab berpindah (`closeMasterMenu()`), dan menyorot `#nav-master` (class
`.active`) waktu `name` salah satu dari `TAB_MASTER = ['dealer','pos',
'kelurahan']` — daftar terpisah dari array tab utama di baris pertama
`switchTab` (yang TIDAK berubah) supaya kedua tempat yang perlu tahu "tab
mana masuk flyout" tidak diam-diam menyimpang. `state.js`, `<section
id="tab-*">`, `TANPA_FILTER`, dan render tabel per halaman tidak disentuh
sama sekali — perubahan ini murni soal bagaimana tiga tombol itu dipicu.

**Alasan:** Permintaan eksplisit pengguna, empat bagian sekaligus dalam satu
pesan — navbar 6 tombol dianggap terlalu ramai, kartu dealer/pos dianggap
kurang informatif (radius lama sudah digantikan ring/coverage di tempat
lain sejak entri "Ring pindah ke DEALER+kecamatan..." tapi kartu ini
ketinggalan), dan dua blok analisis di Insight dianggap lebih enak dibaca
sebaris daripada ditumpuk vertikal.

**Konsekuensi:** `npm run css` dijalankan ulang (kelas grid baru
`xl:grid-cols-10`/`xl:col-span-7`/`xl:col-span-3` dikonfirmasi masuk output).
`npm test` tetap 27/27 hijau — tidak ada assertion lama yang bergantung pada
susunan navbar 6-tombol-datar atau isi persis kartu dealer, jadi tidak ada
tes yang perlu ditulis ulang. Server backend TIDAK disentuh (semua
perubahan sesi ini murni frontend), jadi tidak perlu restart server —
refresh browser (hard refresh supaya cache lama tidak terpakai) cukup.
**Belum diverifikasi visual di browser** — terutama kartu dealer/pos di
kedua scope (dealer-only vs pos dipilih) di kedua mode (`#kartu-dealer`
normal & `#fs-kartu` layar penuh), grid 70/30 di lebar layar sempit vs
`xl`, dan flyout Master (buka/tutup, klik-luar, Escape, highlight saat
salah satu Master aktif).

## [2026-09-14] Peta layar penuh: hilangkan bingkai putih, tambah "kotak fokus" blur, Fit dihitung dari posisi panel sungguhan

**Konteks:** Permintaan pengguna (dengan mockup): peta di mode layar penuh
terlihat seperti dibatasi "kotak" dengan latar putih kosong di pinggirnya,
padahal maksudnya peta mengisi seluruh layar dengan panel-panel mengambang
di atasnya, dan bagian yang tidak tertutup panel tapi juga bukan area utama
("kotak fokus") tampak sebagai latar blur, bukan peta tajam yang bisa
diklik penuh. Tombol Fit juga diminta menghitung ulang pas ke kotak fokus
itu, bukan angka jarak tetap.

**Temuan sebelum membangun apa pun:** `#map-shell.penuh` sudah
`position:fixed;inset:0` (sudah memenuhi layar), dan panel-panelnya sudah
memakai `.map-panel` (kaca buram, `backdrop-filter: blur`) — sesuai
komentar CSS yang sudah ada ("Kaca tetap dipakai panel yang ADA DI DALAM
peta; yang bermasalah cuma yang di luar", merujuk kasus lain yang sengaja
dibuat solid karena bug driver GPU). "Bingkai putih" yang dikeluhkan adalah
BUG murni: kelas Tailwind `bg-white border shadow-sm` milik `#map-shell`
tidak pernah dilepas untuk state `.penuh`.

**Keputusan:**
1. **Bug bingkai putih diperbaiki**: `#map-shell.penuh` sekarang eksplisit
   `background:#0b1220; box-shadow:none; border:none;`, dan
   `.map-container`-nya `border-radius:0` — tidak ada lagi sisa
   border/bayangan/sudut membulat yang terlihat sebagai bingkai.
2. **"Kotak fokus" dihitung dinamis, bukan area tetap.** Fungsi baru
   `focusBoxInsets()` (`frontend/js/map.js`) mengukur `getBoundingClientRect()`
   panel yang SEDANG tampil (tombol Fit/bilah filter atas, panel kiri
   Performa/Wilayah ATAU rincian kelurahan — mana pun yang lebih menjorok,
   panel Opsi Peta kanan, kartu dealer bawah) dan mengembalikan jarak
   top/bottom/left/right dari tepi peta ke kotak fokus. Satu fungsi ini
   dipakai DUA tempat supaya kotak yang terlihat dan yang dipas-kan Fit
   selalu sama persis:
   - `syncFocusBleed()` (baru): mengatur ukuran 4 elemen `#bleed-top/bottom/
     left/right` (kelas baru `.focus-bleed`, `backdrop-filter: blur(6px)
     brightness(0.82); pointer-events:none`) supaya pas menutupi bagian
     bebas-panel di luar kotak fokus.
   - `fitToScope()`: `padding` yang dikirim ke `map.fitBounds()` sekarang
     objek `{top,bottom,left,right}` hasil `focusBoxInsets()` waktu layar
     penuh (sebelumnya angka tetap `90`/`40`), tetap angka tetap `50`/`40`
     di mode normal (bukan layar penuh, jadi tidak relevan).
3. **Dipanggil ulang** di `toggleFullscreen()`, `renderAll()` (kartu dealer
   dan grup kiri Performa/Wilayah bisa muncul-hilang mengikuti filter),
   `showPanel()`/`closeVillageDetail()` (`tables.js`, rincian dealer/
   kelurahan slide in/out — dipakai bersama, jendela geser 300ms disamakan
   waktu panggilannya), dan `ResizeObserver` yang sudah ada di `setupMap()`
   (jendela berubah ukuran).

**Alasan:** Panel-panel di peta ini TIDAK membentuk satu kotak persegi rapi
di tengah (kiri hampir setinggi layar, kanan juga, atas & bawah cuma
selebar isinya) — jadi kotak fokus tidak bisa berupa angka tetap; dia harus
diukur dari kenyataan panel mana yang sedang tampil. Memakai fungsi yang
SAMA untuk blur visual dan padding Fit mencegah dua "definisi kotak fokus"
yang bisa diam-diam menyimpang satu sama lain.

**Alternatif yang ditolak:** Menambah lapisan blur/masker tunggal dengan
`clip-path`/SVG mask berbentuk kotak — ditolak, empat `div` sederhana
(atas/bawah/kiri/kanan) jauh lebih mudah dipahami dan cukup untuk kotak
fokus yang bentuknya memang persegi, tanpa perlu menghitung geometri mask
yang rumit.

**Konsekuensi:** `npm test` tetap 27/27 hijau (tidak ada tes lama yang
bergantung pada padding `fitBounds` angka tetap atau susunan `#map-shell`).
Backend tidak disentuh sama sekali, tidak perlu restart server. **Belum
diverifikasi visual di browser** — terutama transisi ukuran kotak fokus
waktu panel kiri berganti isi (Performa↔Wilayah↔rincian kelurahan) dan
waktu jendela diubah ukuran.

## [2026-09-14] Peta layar penuh: dibatalkan jadi grid tetap — mengganti entri "kotak fokus blur" hari yang sama

**Konteks:** Entri sebelumnya hari ini ("Peta layar penuh: hilangkan bingkai
putih, tambah 'kotak fokus' blur...") membuat peta tetap satu kanvas penuh
layar dengan panel MELAYANG di atasnya, plus bingkai blur dinamis di celah
yang bebas panel. Pengguna menilai belum sesuai — mengirim mockup tata
letak yang eksplisit: kolom kiri/kanan TETAP (bukan melayang), strip info
dealer di BAWAH peta dengan ukuran TETAP (bukan menyesuaikan isi, bukan
melayang di tengah), dan tombol Fit/Edit ring pindah ke pojok kiri-atas
KOTAK PETA itu sendiri (bukan pojok layar). Efek blur di celah dianggap
tidak perlu lagi begitu tata letaknya benar (tidak ada celah tersisa untuk
diblur).

**Keputusan: `#map-shell.penuh` diganti total jadi CSS Grid**, bukan lagi
`position:fixed;inset:0` dengan anak-anak `position:absolute` melayang:
```css
#map-shell.penuh {
  display: grid; padding: 12px; gap: 12px;
  grid-template-columns: 320px 1fr 240px;
  grid-template-rows: auto 1fr 130px;
  grid-template-areas: "topbar topbar topbar" "left map right" "left bottom right";
}
```
`grid-template-areas` mengulang nama `left`/`right` di baris `map` DAN
`bottom` — itu yang membuat kolom kiri/kanan jadi SATU kolom tinggi penuh
(menaungi peta dan strip bawah sekaligus), persis acuan mockup.

- `#fs-filter-host` (bilah filter), `#fs-kiri-panel` (Performa/Wilayah),
  `#opsi-peta-panel` (Opsi Peta), `#fs-kartu` (info dealer) semuanya diberi
  `position:static` + `grid-area` masing-masing — bukan lagi lapisan
  `absolute` melayang di atas peta, tapi kolom/baris grid SUNGGUHAN. Kelas
  Tailwind lama di HTML-nya (`w-80`, `w-60`, `top-20`, dst.) sengaja
  DIBIARKAN, bukan dihapus — begitu `position:static` kelas-kelas posisi
  itu otomatis tidak berpengaruh, jadi tidak ada risiko lupa membersihkan.
- `#fs-kartu` (strip info dealer) sekarang **baris grid ketiga, TETAP
  130px** — permintaan eksplisit "tidak berubah-ubah lebar panjangnya".
  Melebar dari batas panel kiri sampai batas panel kanan (kolom "bottom"
  ada di antara "left" dan "right"), BUKAN lagi `max-w-[calc(100vw-46rem)]`
  yang melayang di tengah. Isi (`dealerCardHtml()` di render.js) TIDAK
  disentuh sama sekali.
- Tombol Fit/Edit ring/Layar penuh (`#map-top-buttons`) dan lapisan
  `#ring-bar`/`#mapError` TETAP `position:absolute` dengan kelas Tailwind
  lamanya (`top-6 left-6` dst.) — cukup ditambah `grid-area: map` yang
  sama dengan peta. Ini memanfaatkan aturan CSS Grid bahwa elemen absolute
  yang diberi `grid-area` memakai KOTAK AREA ITU sebagai konteks posisinya,
  bukan seluruh grid — jadi tombolnya otomatis menempel ke pojok KOTAK
  PETA (bukan pojok layar seperti sebelumnya). Ini "tombol yang dipindahkan"
  yang diminta, tanpa perlu menulis ulang koordinatnya secara manual.
- `#kelurahanDetailPanel` (rincian dealer/kelurahan, dipakai DUA mode —
  bukan `.hanya-penuh`) tetap `position:absolute` + animasi geser
  `transform` yang sudah ada, cuma ditambah `grid-area: left` dan inset
  disetel ulang (`top:0;left:0;bottom:0;width:100%`, sebelumnya
  `top-20 left-6 bottom-6 w-96` yang dirancang untuk melayang di atas
  SELURUH layar) supaya pas mengisi satu kolom kiri grid, menggantikan
  `#fs-kiri-panel` di kolom yang sama waktu dibuka.

**Dibatalkan/dihapus dari entri sebelumnya:** `.focus-bleed` (kelas CSS),
4 elemen `#bleed-top/bottom/left/right`, fungsi `focusBoxInsets()` dan
`syncFocusBleed()` (`map.js`) beserta semua titik panggilnya
(`toggleFullscreen()`, `renderAll()`, `showPanel()`/`closeVillageDetail()`
di `tables.js`, `ResizeObserver` di `setupMap()`) — semuanya dihapus utuh,
bukan dinonaktifkan, karena grid yang baru tidak menyisakan celah yang
perlu diblur sama sekali.

**Fit dikembalikan ke angka tetap** (`S.fullscreen ? 90 : 50`, sama seperti
sebelum sesi hari ini menambahkan `focusBoxInsets()`) — diminta eksplisit
("mekanisme fit tetap merujuk pada sistem yang ada saat ini"). Ini juga
memang benar secara teknis: `#map` sekarang kotak grid tersendiri yang
SUDAH TIDAK ditutupi panel kiri/kanan/bawah sama sekali (dulu perlu
padding besar untuk mengompensasi tumpang-tindih; sekarang tidak perlu).

**Alasan:** Layout panel di peta ini tidak membentuk satu kotak simetris
sederhana (kiri/kanan setinggi hampir seluruh layar, atas/bawah cuma
selebar isinya) — grid CSS dengan `grid-template-areas` adalah cara paling
langsung mendeklarasikan bentuk begini, dibanding menghitung ulang posisi
absolute lewat JS tiap ada perubahan (pendekatan yang baru saja dicoba dan
dianggap belum pas).

**Konsekuensi:** `npm test` 27/27 hijau — satu assertion di
`test/page.test.js` (memeriksa tombol peta & panel kelurahan tidak
menumpuk di sudut yang sama) disesuaikan ke selector baru
(`#map-top-buttons`), tidak mengubah apa yang sebenarnya diperiksa. Server
backend tidak disentuh, tidak perlu restart. **Belum diverifikasi visual
di browser** — terutama strip info dealer 130px (apakah kontennya muat
tanpa terlalu banyak menggulir), dan posisi tombol Fit/Edit ring di pojok
kotak peta.

## [2026-09-14] Bug transform pada panel grid layar penuh; kartu dealer ringkas jadi satu baris

**Konteks:** Sesudah entri di atas ("dibatalkan jadi grid tetap"), pengguna
kirim screenshot: bilah filter atas terlihat terpotong dan kartu dealer di
strip bawah bergeser jauh ke kiri, menumpuk di atas panel kiri.

**Penyebab:** `#fs-filter-host` dan `#fs-kartu` sebelum grid ini dipasang
memakai pola "melayang di tengah" (`left-1/2` + `-translate-x-1/2`,
kelas Tailwind). `position:static` yang diberikan grid membuat `left-1/2`
otomatis tidak berpengaruh (offset posisi cuma berlaku untuk elemen yang
diposisikan) — TAPI `transform` tetap berlaku pada elemen statis. Dua
elemen itu jadi bergeser ke kiri sejauh separuh lebarnya sendiri, persis
gejala di screenshot.

**Keputusan:** Tambah `transform: none` eksplisit di override
`.penuh`-scoped keduanya.

Sekaligus, kartu dealer ringkas (`dealerCardHtml(true)`, dipakai `#fs-kartu`)
dirombak jadi **satu baris rata** (avatar+nama, semua sel stat digulir
sendiri kalau kepanjangan, tombol Tutup) — susunan lama (nama+tombol,
lalu grid stat, lalu baris chip pos, tiga bagian ditumpuk) butuh jauh
lebih dari 130px tinggi yang sekarang tetap. Baris chip pos DIHILANGKAN
dari versi ringkas ini (tetap ada di kartu penuh `#kartu-dealer` — klik pos
masih bisa lewat panel kiri Performa/Wilayah). Sel dibuat lebih kecil
(`text-xs`/`text-[8px]`, bukan `summaryGridHtml()` bawaan yang dirancang
untuk blok/grid, bukan satu baris sempit).

**Konsekuensi:** `npm run css` dijalankan ulang (kelas baru `text-[8px]`).
`npm test` 27/27 hijau. **Belum diverifikasi visual di browser.**

## [2026-09-14] Bilah filter atas dipusatkan lewat justify-self, bukan flex+width; panel kanan/bawah dipadatkan

**Konteks:** Sesudah perbaikan `transform:none` di entri sebelumnya, screenshot
berikutnya masih menunjukkan bilah filter menyusut ke kiri (tidak simetris,
sebagian terlihat terpotong). Kemungkinan besar screenshot itu diambil
sebelum refresh keras (`Ctrl+Shift+R`) memuat CSS terbaru — tapi karena
sudah dua laporan berturutan soal properti serupa tidak kepakai, pendekatan
diganti jadi lebih tegas alih-alih menambah override serupa lagi.

**Keputusan:**
1. `#fs-filter-host` TIDAK lagi dipaksa `width:100%` + `display:flex` untuk
   memusatkan isinya — kembali ke lebar menyusut-ke-isi (pil) seperti semula,
   dipusatkan lewat `justify-self:center` (properti native CSS Grid pada
   grid item itu sendiri, tidak bergantung pada bagaimana `#filter-bar`
   kebetulan mengisi ruang di dalamnya — lebih langsung daripada trik flex).
2. `#fs-filter-host` dan `#fs-kartu` — `position`/`grid-area`/`transform`
   (dan pada `#fs-kartu` juga `width`/`max-width`/`height`/`padding`)
   sekarang diberi `!important`. Dipakai sengaja meski biasanya dihindari:
   dua kali laporan pengguna menunjukkan spesifisitas selector
   `#map-shell.penuh #id` yang semestinya menang telak atas kelas Tailwind
   tunggal tidak terlihat berpengaruh di layar mereka — daripada menebak
   ulang cascade, dipaksa menang.
3. **Panel kanan (Opsi Peta) dipadatkan**: padding panel 16px → 10px,
   `.toggle-row` di dalamnya (enam baris sakelar) dipadatkan lagi
   4px→1px vertikal, khusus dalam mode layar penuh (tidak mengubah
   tampilan panel yang sama di halaman biasa).
4. **Strip info dealer dipadatkan**: padding `px-4 py-3` bawaan `.map-panel`
   diganti `8px 14px` — lebih longgar sedikit untuk baris setinggi 130px
   yang sudah satu baris ramping sejak entri sebelumnya.

**Alasan:** Permintaan eksplisit pengguna — bilah filter harus simetris di
tengah-atas, strip bawah harus persis selebar peta (kiri-kanan) dan tetap
tinggi (atas-bawah), dan panel kanan/bawah harus menampilkan lebih banyak
info tanpa menggulir berlebihan.

**Konsekuensi:** `npm test` tetap 27/27 hijau, tidak ada kelas Tailwind
baru (murni CSS custom di `<style>`, tidak perlu `npm run css`). **Belum
diverifikasi visual di browser** — pengguna diminta refresh KERAS
(Ctrl+Shift+R) supaya tidak menguji CSS lama yang ter-cache.

## [2026-09-14] Bilah filter & kartu dealer masih bertabrakan setelah 2 putaran override CSS — kelas usang dihapus langsung dari HTML

**Konteks:** Dua putaran perbaikan CSS sebelumnya (entri "Bilah filter atas
dipusatkan lewat justify-self..." dan sebelumnya) tidak menyelesaikan
laporan pengguna: bilah filter atas dan kartu dealer di strip bawah tetap
terlihat terpotong/tertumpuk di atas panel kiri, meski panel kiri
(`#fs-kiri-panel`) dan kanan (`#opsi-peta-panel`) — yang memakai pola
override serupa — sudah benar.

**Investigasi sebelum mengubah kode** (agent Explore, dilaporkan lengkap ke
pengguna): server yang benar dikonfirmasi jadi satu-satunya proses Node di
port 3000 dan memuat kode terbaru; blok `<style>` diperiksa penuh (113
pasang kurung, 21 pasang komentar, seimbang sempurna); tidak ada aturan
CSS lain di seluruh berkas yang menimpa selector-selector ini setelahnya;
tidak ada JavaScript yang menyetel `style.left/width/transform` pada
elemen-elemen ini; diuji ulang di jendela Incognito (hasil sama); dan
pengguna mengonfirmasi mengakses `http://localhost:3000/` langsung (bukan
salinan offline). Semua penyebab "biasa" tersingkir.

**Pola yang bertahan**: `#fs-filter-host` dan `#fs-kartu` SAMA-SAMA masih
membawa kelas Tailwind lama `absolute left-1/2 -translate-x-1/2` (sisa
desain "melayang di tengah" dari sebelum grid dipasang), yang coba
ditimpa lewat CSS `.penuh`-scoped (termasuk `!important` di putaran
sebelumnya) — TAPI overridenya tampak tidak berpengaruh di layar
pengguna, padahal semua audit spesifisitas/cascade lolos di atas kertas.
Dua panel yang SUDAH BENAR (`#fs-kiri-panel`/`#opsi-peta-panel`) TIDAK
punya kelas serupa (cuma `absolute top-X left-6`/`right-6`, tanpa
`-translate-x`).

**Keputusan:** Daripada terus menimpa kelas yang usang lewat CSS, kelasnya
DIHAPUS LANGSUNG dari HTML:
- `#fs-filter-host`: `hanya-penuh absolute top-6 left-1/2 -translate-x-1/2 z-20 map-panel`
  → `hanya-penuh z-20 map-panel`.
- `#fs-kartu`: `hanya-penuh absolute bottom-6 left-1/2 -translate-x-1/2 z-20 map-panel px-4 py-3 max-w-[calc(100vw-46rem)]`
  → `hanya-penuh z-20 map-panel`.

Kedua elemen ini CUMA pernah tampil di dalam grid `.penuh` (dijaga kelas
`hanya-penuh`), jadi kelas posisi lama itu memang sudah sepenuhnya mati —
bukan cuma kebetulan tidak kepakai. CSS `.penuh`-scoped-nya ikut
disederhanakan (`!important`/`transform:none`/`position:static` yang jadi
tidak perlu lagi dihapus, cuma `grid-area` + `justify-self:center` untuk
`#fs-filter-host`, dan `grid-area`+`width`+`height`+`padding`+`display:flex`
untuk `#fs-kartu`).

**Alasan:** Menghilangkan kemungkinan interaksi CSS yang tidak dipahami
sepenuhnya lebih pasti daripada menambah override lagi untuk properti yang
sama — kalau elemennya tidak lagi PUNYA kelas yang bermasalah, tidak ada
apa pun yang bisa "menang" secara keliru.

**Konsekuensi:** `npm test` tetap 27/27 hijau. **Belum diverifikasi visual
di browser oleh siapa pun di sisi developer** (tidak ada akses browser dari
sini) — pengguna diminta konfirmasi ulang dengan screenshot baru. Kalau
MASIH bertabrakan setelah perubahan ini, itu sinyal kuat penyebabnya bukan
CSS/HTML proyek ini sama sekali (kandidat: ekstensi browser yang
menyuntikkan gaya, zoom browser bukan 100%, atau sesuatu di luar kendali
kode) — akan perlu diagnosis berbeda (screenshot panel DevTools, atau coba
browser lain) kalau itu terjadi.

## [2026-09-14] Tujuh perbaikan: hapus scope-bar, kerapatan layout, navbar+flyout hover, Opsi Peta accordion, dealer detail gabungan, bug auto-scroll

**Konteks:** Permintaan pengguna, tujuh bagian sekaligus (direncanakan lewat
Plan Mode, tiga agen Explore paralel + dua pertanyaan konfirmasi).

**1. Blok "Heatmap dihitung terhadap:" dihapus** (`#scope-bar`,
`frontend/index.html`) — dua tombolnya di dalam blok itu (`scope-clear`,
`btn-edit-ring`) ternyata duplikat murni: `resetFilters()` sudah ada tombol
reset kedua di bilah filter, `startGroupEdit()` sudah ada `#btn-ring-peta` di
pojok peta. Baris `$('scope-label')`/`$('scope-clear')`/`$('btn-edit-ring')`
di `renderAll()` (`app.js`) dihapus supaya tidak melempar error ke elemen
yang sudah tidak ada; `$('btn-ring-peta')` (elemen lain, TIDAK dihapus) tetap
disinkronkan seperti sebelumnya.

**2. Jarak antar-blok halaman Insight dirapatkan** — `<section id="tab-peta">`
`p-4 md:p-6 space-y-5` → `p-3 md:p-4 space-y-3`; grid 70/30 Performa/Wilayah
`gap-4`→`gap-3`; kartu-kartu `p-5`→`p-4`; kartu ringkasan atas `p-4`→`p-3`.
Murni angka spacing Tailwind, tidak menyentuh isi.

**3. Navbar lebih ramping + flyout Master bisa dibuka lewat hover** — `<nav>`
dan semua tombolnya `py-2.5`→`py-1.5` (+ `px-4`→`px-3.5` pada tombol nav).
`toggleMasterMenu()` (`tables.js`) dipecah: logika "buka" jadi
`openMasterMenu()` tersendiri, dipanggil dari DUA jalur — klik (seperti
sebelumnya) DAN listener `mouseenter`/`mouseleave` baru pada
`#nav-master-wrap` (jeda tutup 150ms, dibatalkan kalau mouse balik sebelum
habis, supaya tidak "kedip" waktu kursor pindah ke daftar di bawah tombol).
`#master-panel` diberi `z-index:300` (bukan 200 dari `.pilih-panel` biasa —
sama dengan `#map-shell.penuh`/peta layar penuh, jadi berpotensi tertutup
kalau tidak dinaikkan).

**4. Opsi Peta jadi 6 grup accordion** (`<details>`/`<summary>` — pola yang
SUDAH ADA di panel yang sama untuk dua legenda di bagian bawah, dipakai
ulang, bukan komponen baru): Tampilan Dasar (basemap saja, TERBUKA), Batas
Wilayah (Kelurahan/Kecamatan/Kota, baru dipisah jadi grup sendiri —
sebelumnya tercampur tanpa judul grup, TERTUTUP), Tampilan Titik
(Dealer/Pos/Penjualan, TERBUKA), Tampilan Ring Dealer (TERBUKA), Tampilan
Coverage POS (TERBUKA), Mode Heatmap (TERBUKA). Status buka/tutup
dikonfirmasi eksplisit ke pengguna. Tidak ada perubahan JS — semua
`onclick`/`onchange` tetap menempel ke id yang sama, cuma nesting HTML-nya
berubah. Berlaku di kedua mode (biasa & layar penuh) karena `#opsi-peta-panel`
satu elemen dipakai ulang, bukan `.hanya-penuh`.

**5. Klik dealer (mode biasa) langsung tampilkan ringkasan + rincian per
kelurahan dalam SATU panel** — sebelumnya klik marker cuma menampilkan kartu
ringkas (`#kartu-dealer`, di bawah peta jauh dari lokasi peta itu sendiri);
"rincian per kelurahan" (`#kelurahanDetailPanel`, SUDAH melayang di kiri-atas
peta) baru muncul sesudah klik tombol terpisah. Sekarang: `outlets.js` (klik
marker dealer) memanggil `window.openDealerDetail(dealer.code)` langsung
sesudah `applyScope('dealer', ...)`, TAPI HANYA saat `!S.fullscreen` (layar
penuh tidak disentuh — sudah punya kartu ringkas + panel kiri sendiri).
`openDealerDetail()` (`tables.js`) diberi elemen baru `#kelurahanDetailSummary`
(disisipkan antara `kelurahanDetailBack` dan `kelurahanDetailTitle`), diisi
`dealerCardHtml(true)` (fungsi yang sama dipakai strip `#fs-kartu` layar
penuh — kini diekspor dari `render.js` supaya bisa dipakai `tables.js`).
`openVillageDetail()` mengosongkan elemen ini lagi supaya tidak nyasar
tampil waktu drill-down SATU kelurahan biasa (bukan konteks dealer).
`window.openDealerDetail` (bukan import langsung) dipakai di `outlets.js`
untuk menghindari lingkaran modul (`tables.js` sendiri meng-import dari
`outlets.js`).

**6. Bug auto-scroll diperbaiki (tombol menyala tapi tidak bergerak) +
Performa Pos: cuma daftarnya yang scroll** — akar masalah: `#fs-performa`/
`#fs-wilayah` (yang digulir `startLivePerforma()`/`startLiveWilayah()`,
`render.js`) adalah DIV KONTEN POLOS tanpa `overflow`/tinggi terbatas
sendiri (tumbuh mengikuti isi, `scrollHeight` selalu sama dengan
`clientHeight` → kode "berhenti sendiri kalau tidak lebih panjang dari
wadahnya" SELALU langsung berhenti). Yang punya `overflow-y:auto` cuma
LELUHURNYA, `#fs-kiri-panel` (satu wadah dipakai bergantian grup
Performa/Wilayah) — tapi `scrollTop`-nya tidak pernah disentuh. Diperbaiki
lewat CSS flex (BUKAN ganti target elemen di JS): `#fs-kiri-panel` jadi
`overflow-hidden flex flex-col` (bingkai saja); `#fs-performa-grup`/
`#fs-wilayah-grup` jadi `flex flex-col h-full min-h-0` (`min-h-0` WAJIB,
jebakan flexbox klasik — tanpa ini anak `flex-1` tidak pernah dapat tinggi
terbatas); judul+ringkasan/tombol Pause diberi `shrink-0` (tetap fix);
`#fs-performa`/`#fs-wilayah` sendiri jadi `flex-1 overflow-y-auto min-h-0`
(WADAH GULIR SESUNGGUHNYA sekarang). `panelPerformaAktif()`/
`panelWilayahAktif()` di `render.js` TIDAK diubah — targetnya SUDAH BENAR
sejak awal, cuma CSS-nya yang belum memberi elemen itu kemampuan menggulir.
Sekaligus (permintaan eksplisit): `renderPerformance()` memindahkan
`performanceControlsHtml()` dari `bodyCompact` (ikut ke `#fs-performa`,
dulu ikut tergulir) ke `#fs-ringkas` (digabung dengan `summary`, sama-sama
`shrink-0`) — HANYA jalur `fs-*` (layar penuh); `panel-performa`/
`fp-performa` (mode biasa & tampilan besar) tidak diminta berubah, tetap
memakai `controls + list` seperti sebelumnya.

**Konsekuensi:** `npm test` 27/27 hijau — dua assertion di
`test/page.test.js` disesuaikan (satu memeriksa `btn-edit-ring` yang memang
sengaja dihapus, satu memeriksa "tidak ada `<details open>`" yang sekarang
perlu dipersempit ke DUA legenda spesifik karena 5 grup baru sengaja
`<details open>`) — bukan tanda kerusakan, mengikuti perubahan struktur
yang disengaja. `npm run css` dijalankan ulang (tidak ada kelas baru yang
belum ter-build, tapi dicek untuk memastikan). Backend tidak disentuh,
tidak perlu restart server. **Belum diverifikasi visual di browser** —
ketujuh perubahan ini murni berdasar audit kode statis + tiga laporan agen
Explore, belum pernah diklik langsung.

## [2026-09-14] Revisi lanjutan: panel dealer diperluas ke pos/dropdown, auto-Fit, treemap jadi popup, kontras panel, flyout tidak terpotong

**Konteks:** Lima revisi lanjutan dari tujuh perbaikan sebelumnya hari yang
sama (direncanakan lewat Plan Mode, tiga agen Explore paralel).

**1. Panel gabungan diperluas ke klik POS & dropdown filter**: `selectOutlet()`
(`outlets.js`, klik marker pos) dan `pilihLingkup()` (`filter-bar.js`, dipakai
dropdown Dealer & Pos) sekarang JUGA memanggil `window.openDealerDetail()`
(mode biasa saja) — pola yang sama dengan klik marker dealer (entri
sebelumnya) dan dengan `isiComboKota()` yang sudah lebih dulu membuka
`openCitySummary()` otomatis. Klik pos memakai `outlet.dealerCode` (satu pos
selalu milik satu dealer, tidak ada rincian-per-kelurahan versi pos
tersendiri di kodebase ini).

**2. Auto-"Fit"**: `fitToScope()` (`map.js`) diberi parameter `auto` — durasi
animasi lebih pendek (400ms vs 700ms) dan toast "tidak ada data" DILEWATI
waktu `auto`, supaya tidak terasa menyentak/mengganggu kalau dipanggil
otomatis berulang kali. Dipanggil `fitToScope(true)` di akhir `renderAll()`
(`app.js`, mencakup reset/klik marker/semua dropdown — semuanya sudah
funnel ke sana) dan di akhir `openVillageDetail()` (`tables.js`, mencakup
klik kelurahan di peta + `jumpFromDealer`/`jumpToVillage`, jalur terpisah
yang tidak lewat `renderAll()`). Tombol Fit manual tidak berubah.

**3. "Proporsi Penjualan" jadi popup saja**: kartu inline dihapus dari
halaman, diganti satu tombol ikon di bilah filter (`openTreemapFull()`).
`#modal-treemap` diubah dari full-layar jadi dialog di tengah layar
(`bg-slate-900/40` + kartu `max-w-2xl`, klik latar gelap menutup) berisi
switcher Per Kota/Dealer/Pos yang DIPINDAH (bukan disalin — `setTreemapView()`
mencari id yang sama, `S.treemapView` satu state bersama) dari kartu lama.
`renderTreemap()` (`render.js`) disederhanakan: dulu dua chart terpisah
("kecil" inline selalu digambar tanpa syarat + "besar" modal bersyarat),
sekarang SATU chart, digambar HANYA waktu `#modal-treemap` terbuka —
`renderAll()` tetap memanggilnya setiap render tapi keluar lebih awal kalau
modal tertutup. `S.treemapChartBesar` (state, tidak terpakai lagi) dihapus.

**4. Kontras `.map-panel` ditingkatkan**: opacity latar 0.82→0.94, border
`rgba(255,255,255,0.6)` (nyaris putih di atas putih) → `rgba(11,47,107,0.18)`
(navy tipis, terlihat di atas latar apa pun), shadow alpha 0.14→0.28. Kaca
(backdrop-filter) TETAP dipertahankan (beda alasan dari `.pilih-panel` yang
sengaja solid — panel ini ADA DI DALAM peta). Berlaku otomatis ke
`#fs-kiri-panel`/`#opsi-peta-panel`/`#kelurahanDetailPanel` (satu kelas
bersama).

**5. Flyout Master tidak lagi terpotong**: akar masalah — `#nav-master-wrap`
ada di dalam `<div class="... overflow-x-auto">` (pembungkus baris tombol
nav), dan `overflow-x-auto` per spesifikasi CSS memaksa `overflow-y` efektif
jadi `auto` juga, ikut memotong `#master-panel` yang melayang di bawah
tombol. Diperbaiki TANPA menyentuh `.pilih-panel` (dipakai bersama combobox
filter) atau melepas `overflow-x-auto` (mungkin perlu untuk layar sempit):
`openMasterMenu()` (`tables.js`) sekarang menghitung posisi tombol lewat
`getBoundingClientRect()` dan menyetel `#master-panel` jadi
`position:fixed` + `top`/`left` inline saat dibuka — `position:fixed` tidak
pernah dipotong `overflow` leluhur mana pun.

**Konsekuensi:** `npm test` 27/27 hijau (tidak ada assertion yang perlu
disesuaikan kali ini). `npm run css` dijalankan ulang (kelas baru
`max-w-2xl`/`shadow-xl`/`bg-slate-900`, dikonfirmasi masuk build). Backend
tidak disentuh, tidak perlu restart server. **Belum diverifikasi visual di
browser** — kelima revisi ini murni dari audit kode + tiga agen Explore.

## [2026-09-14] Revisi lanjutan #2: durasi auto-Fit, kartu pos 2 baris, tombol Keluar, gaya bilah filter, layar penuh responsif, sticky Performa mode biasa

**Konteks:** Enam revisi lanjutan lagi hari yang sama, berdasar screenshot
mode layar penuh peta dengan POS terpilih (direncanakan lewat Plan Mode,
satu agen Explore).

**1. Durasi auto-Fit diperlambat**: `fitToScope(auto)` (`map.js`) — kedua
`fitBounds()` diganti dari `auto ? 400 : 700` jadi `auto ? 900 : 700`.
Kebalikan dari niat semula (entri sebelumnya: dibuat LEBIH CEPAT dari fit
manual supaya tidak menyentak waktu filter berganti cepat) — pengguna
eksplisit bilang malah terasa "terlalu cepat" dan minta diperlambat "agar
bisa dinikmati". Pelajaran: transisi yang enak dilihat lebih penting
daripada meminimalkan "jank" dari filter yang berganti cepat.

**2. Kartu ringkas dealer/pos (strip 130px bawah peta layar penuh) jadi 2
baris**: `dealerCardHtml(compact)` (`render.js`) — sebelumnya satu baris
sepanjang-panjangnya dengan gulir horizontal (avatar+nama+semua sel
stat+Tutup sebaris), sekarang baris 1 = avatar + judul (nama POS kalau
scope pos aktif, kalau tidak nama dealer) + subjudul nama dealer induk
(cuma muncul kalau judulnya nama pos) + tombol Tutup ikon X; baris 2 = grid
stat horizontal, sel "Pos" dibuang dari baris 2 kalau sudah jadi judul
baris 1 (tidak diulang). Alasan: pos butuh info lebih banyak (Coverage 1-8
+ 3 AVG) daripada satu baris muat tanpa gulir jauh, padahal tinggi 130px
banyak tersisa kosong.

**3. Tombol "Keluar" pindah ke sebelah bilah filter (layar penuh)**: pola
relokasi node yang sama dengan `moveFilterBar()` diterapkan ke `#btn-penuh`
lewat `moveExitButton()` baru (`map.js`), dipanggil di awal
`toggleFullscreen()`. `#btn-penuh` di mode biasa TETAP tombol "Layar penuh"
di `#map-top-buttons` — waktu keluar dari layar penuh dia dipindah balik ke
situ, bukan diduplikasi. Host baru `#fs-exit-host` (`index.html`), sama
`grid-area:topbar` dengan `#fs-filter-host` tapi `justify-self:start` (kiri)
vs `center` (tengah) — jadi "di samping" dalam baris yang sama.

**4. Bilah filter layar penuh diberi gaya sendiri**: `#fs-filter-host`
(bukan `.map-panel` global) ditimpa jadi gradasi biru transparan
(`linear-gradient(135deg, rgba(59,130,246,.28), rgba(29,78,216,.22))`) +
border biru + shadow lebih tebal — dibedakan dari navy gelap navbar dan
dari kaca putih panel lain (Opsi Peta, dsb).

**5. Layar penuh responsif di layar sempit**: `@media (max-width: 900px)`
BARU (media query breakpoint lebar PERTAMA di `index.html` — sebelumnya
cuma ada `prefers-reduced-motion`) — `#map-shell.penuh` jadi satu kolom
(`grid-template-columns:1fr`), baris `topbar/map/left/right/bottom`
bertumpuk vertikal, `#map-shell.penuh` sendiri yang menggulir
(`overflow-y:auto`), panel kiri/kanan dibatasi `max-height:50vh`. Nama
grid-area tidak berubah jadi elemen yang sudah punya `grid-area:left/right/
bottom` otomatis ikut susunan baru. CSS saja — TIDAK ada tombol show/hide
baru, dikonfirmasi pengguna eksplisit sebelum implementasi.

**6. Mode biasa "ANALISIS PERFORMA POS DEALER": ringkasan+sort+papan
kelompok tetap diam**: pola yang sama seperti sudah diterapkan untuk versi
layar penuh (entri 2026-09-14 sebelumnya, item 6) sekarang diterapkan juga
ke kartu mode biasa. `renderPerformance()` (`render.js`) dipecah:
`$('panel-performa')` sekarang cuma dapat `rowsHtml` (baris pos saja, tanpa
controls/groupBoard), `$('ringkas-jangkauan')` dapat gabungan
`summary + controls + performanceGroupBoard(counts)` (tetap diam). Kartu
luar (`index.html`) diberi `flex flex-col overflow-hidden` +
`max-height:640px`, header/helper-text/`#ringkas-jangkauan` diberi
`shrink-0`, `#panel-performa` ganti dari `max-height:460px` tetap jadi
`flex-1 overflow-y-auto min-h-0`. `bodyWide` (gabungan lengkap
controls+groupBoard+rows) DIPERTAHANKAN apa adanya untuk
`fp-performa`/`fp-ringkas` ("Tampilan lebih besar") — di luar cakupan
permintaan ini, sengaja tidak disentuh.

**Konsekuensi:** `npm test` — satu assertion di `test/page.test.js` (baris
~436) perlu disesuaikan: dulu memeriksa `panel-performa` DAN `fp-performa`
sama-sama pakai `bodyWide`, sekarang `panel-performa` pakai `rowsHtml`
sendiri (assertion baru memeriksa `rowsHtml` dan gabungan
`ringkas-jangkauan` secara terpisah), `fp-performa` tetap diperiksa pakai
`bodyWide`. Hasil akhir 27/27 hijau. `npm run css` dijalankan ulang (tidak
ada kelas Tailwind baru yang signifikan — styling baru mayoritas lewat
`<style>` custom, bukan utility class). Backend tidak disentuh. **Belum
diverifikasi visual di browser** — keenam revisi ini murni dari perencanaan
lewat Plan Mode + satu agen Explore, belum dites manual di layar sungguhan.

## [2026-09-14] Revisi lanjutan #3: gaya panel biru dipakai juga di mode biasa, kartu pos/dealer tidak lagi menggulir, block summary baru di strip bawah layar penuh

**Konteks:** Tiga revisi lanjutan lagi hari yang sama, dari screenshot mode
layar penuh peta yang sama dengan revisi #2 (satu agen Explore menelusuri
struktur styling filter bar/panel kiri/summary sebelum implementasi).

**1. Gaya "panel biru lengkung" (sebelumnya cuma `#fs-filter-host` di layar
penuh) sekarang jadi gaya DASAR `#filter-bar` itu sendiri**: berlaku
otomatis di KEDUA mode karena `#filter-bar` adalah satu node DOM yang
dipindah (bukan dicerminkan) antara `#filter-bar-slot` (mode biasa) dan
`#fs-filter-host` (layar penuh) lewat `moveFilterBar()`. `#fs-filter-host`
sekarang jadi wadah polos (kelas `.map-panel` dilepas dari HTML-nya) —
sebelumnya dia yang mengecat warna dan `#filter-bar` di dalamnya
distrip balik ke transparan; sekarang terbalik, `#filter-bar` yang mengecat
warnanya sendiri dan host cuma memposisikan. `#filter-bar-slot` diberi
padding (`8px 12px 0`) supaya sudut lengkung bilahnya kelihatan (latar
halaman `--canvas` tampak di tepi) — bilah yang tadinya "rak" penuh lebar
sekarang tampil sebagai blok mengambang, sama seperti versi layar penuh.
Konsekuensi tes: `test/page.test.js` yang tadinya memeriksa
`.map-panel:not(#fs-filter-host)` (pengecualian eksplisit supaya rumah
bilah filter TIDAK ikut aturan `overflow-y:auto` — kalau ikut, dropdown
Kota/Dealer/Pos yang membuka ke bawah akan terpotong) diperbarui: aturan
overflow sekarang generik tanpa pengecualian (`.map-panel { overflow-y:
auto }` polos), dan yang diperiksa berubah jadi memastikan `#fs-filter-host`
memang TIDAK LAGI punya kelas `.map-panel` sama sekali — jaminan yang sama
(dropdown tidak pernah kepotong), mekanismenya saja yang berbeda.

**2. Kartu ringkas dealer/pos (`dealerCardHtml(compact)`, dipakai `#fs-kartu`
DAN `#kelurahanDetailSummary` di panel kiri w-96 mode biasa) tidak lagi
menggulir horizontal**: baris 2 (grid stat) diganti dari `flex +
overflow-x-auto` jadi CSS grid `auto-fit, minmax(56px,1fr)` — di strip
lebar layar penuh semua sel tetap muat sebaris (tidak ada perubahan
visual signifikan di sana), tapi di panel kiri w-96 mode biasa yang jauh
lebih sempit, sel yang tidak muat sekarang TURUN ke baris berikutnya
sendiri alih-alih dipaksa satu baris yang harus digulir. Satu markup,
dipakai apa adanya di kedua konteks.

**3. Font di panel kiri (`#kelurahanDetailPanel`) mode biasa dirampingkan**:
judul `text-lg`→`text-base`, meta `text-[11px]`→`text-[10px]`, empat angka
ringkasan atas (Total Penjualan/Kelurahan/Kontribusi di ketiga jalur:
`openDealerDetail`/`openCitySummary`/`openVillageDetail`) `text-xl`→
`text-lg`, jarak antar-blok `gap-3`/`pb-4`→`gap-2`/`pb-3` — supaya lebih
banyak informasi muat tanpa menggulir, tanpa mengorbankan keterbacaan
(field yang sudah kecil seperti baris kelurahan/pos individual TIDAK
disentuh, sudah cukup padat).

**4. Block summary baru di atas strip info dealer/pos, layar penuh**:
sebelumnya angka ringkasan (Total Sales/AVG Kontribusi/dst, sama dengan
`#ringkas-utama` di atas peta mode biasa) HILANG begitu masuk layar penuh
— cuma ada di halaman biasa. `#fs-ringkas-utama` (baru, `.map-panel`,
`grid-area: ringkas`, baris `auto` BARU di antara `map` dan `bottom`)
ditambah, diisi fungsi yang SAMA (`renderTopSummary()` di `render.js`
sekarang menulis `innerHTML` yang sama ke `#ringkas-utama` DAN
`#fs-ringkas-utama`, bukan menghitung ulang) — sekaligus sekalian
mempersempit strip dealer/pos (`#fs-kartu`) dari 130px jadi 100px dan
padding vertikalnya dari `8px 14px` jadi `6px 14px`, karena kartu 2 baris
(revisi lanjutan #2 sebelumnya) menyisakan banyak ruang kosong atas-bawah
di ketinggian 130px yang tadinya dirancang untuk kartu 1-baris lama.
`grid-template-rows`/`grid-template-areas` `#map-shell.penuh` dan
`@media(max-width:900px)`-nya diperbarui menyertakan baris/area "ringkas"
baru ini (kolom sama dengan "map"/"bottom" — lebar kiri-kanan sama persis
seperti diminta).

**Konsekuensi:** `npm test` — dua assertion di `test/page.test.js` (rumah
bilah filter/`overflow-y:auto`) disesuaikan mengikuti perubahan arsitektur
gaya #1 di atas (bukan bug, perubahan struktural yang disengaja). Hasil
akhir 27/27 hijau. `npm run css` dijalankan ulang (tidak ada kelas Tailwind
arbitrary baru yang signifikan). Backend tidak disentuh. **Belum
diverifikasi visual di browser** — ketiga revisi ini murni dari audit kode
+ satu agen Explore, termasuk ukuran pas 100px/gap-2/text-lg yang perlu
dicek langsung di layar (kalau kurang pas, gampang disetel ulang, angkanya
bukan hasil pengukuran piksel sungguhan).

## [2026-09-14] Rebranding ke ATLAS + polesan UI/UX korporat Astra Motor

**Konteks:** Lima permintaan (direncanakan lewat Plan Mode, tiga agen
Explore paralel + dua `AskUserQuestion` untuk memastikan cakupan ganti
nama folder dan akar masalah panel Opsi Peta sebelum eksekusi): (1) label
tombol "Fit" → "Fokuskan"; (2) logo motor navbar → ikon + wordmark "ATLAS
MARKETING INTELLIGENCE"; (3) nama produk "Astra Command Center" → "ATLAS:
Astra Motor Geospasial Marketing Intelligence" di (hampir) semua tempat;
(4) panel Opsi Peta menabrak kontrol zoom peta + bayangannya melebihi
kotak peta; (5) polesan warna korporat memakai identitas Astra Motor
(navy primer, merah sekunder).

**1-2. "Fokuskan" + wordmark navbar**: `frontend/index.html` — teks tombol
`#btn-fit` diganti; ikon navbar `ph-motorcycle` → `ph-map-trifold` (ikon
atlas/peta), ditambah wordmark dua baris "ATLAS" / "Marketing
Intelligence" (`hidden sm:flex`, disembunyikan duluan di layar sangat
sempit sebelum tombol tab kepotong — pola sama dengan status pill navbar
yang sudah ada).

**3. Rename ke ATLAS**: `package.json`+`package-lock.json` (`name`:
`astra-command-center`→`atlas`), `<title>`/`<h1>` di
`frontend/index.html`/`login.html`, judul `README.md`/`docs/PRD.md`, nama
service di `docs/PINDAH.md` (systemd `Description=`, `WorkingDirectory`,
nssm `AstraCommandCenter`→`Atlas`), contoh path di `docs/TUTOR.md`, nama
Scheduled Task di `ops/install-tasks.ps1` (termasuk wildcard pencarian
`'Astra*'`→`'ATLAS*'` di pesan `Write-Host`, supaya saran perintah di
layar tetap benar sesudah rename), judul jendela `start.bat`, header
`User-Agent` di `scripts/fetch-boundaries.js`, pesan konsol
`backend/server/index.js`/`scripts/set-password.js`, `<title>` tiga
berkas `prototype/*.html`, satu kalimat konteks baru di `CLAUDE.md`, dan
assertion `test/server-auth.test.js` yang memeriksa teks halaman login.
**SENGAJA TIDAK disentuh** (dikonfirmasi via `AskUserQuestion`): nama
folder Windows `astra-command-center` (folder AKTIF tempat sesi ini
berjalan — ganti nama langsung berisiko memutus sesi; langkah manual
diberikan ke pengguna untuk dilakukan sendiri nanti), nama database
`astra`/`astra_customers` (sudah lepas dari nama produk sejak awal), env
var fungsional `ACC_ENV_FILE` (nama variabel yang benar-benar dibaca
`config.js` — bukan sekadar teks kosmetik, mengganti nama akan memutus
resolusi `.env` yang sudah berjalan), `docs/archive/PLAN-2026-08-12.md`
(arsip historis), dan referensi path di `docs/DECISIONS.md` baris ~1453
(catatan bertanggal).

**PERINGATAN OPERASIONAL**: `ops/install-tasks.ps1` mencocokkan/menghapus
tugas terjadwal LAMA lewat namanya (`Remove-TaskIfExists $namaApp`).
Karena `$namaApp` sekarang `'ATLAS'` (dulu `'Astra Command Center'`),
menjalankan script ini lagi TIDAK akan menghapus tugas lama yang sudah
terlanjur terpasang dengan nama lama — dua tugas terjadwal (lama + baru)
akan berjalan BERDAMPINGAN dan berebut port yang sama. Kalau pengguna
sudah pernah memasang tugas terjadwal sebelumnya, mereka HARUS menghapus
tugas lama `'Astra Command Center'`/`'Astra Command Center - Backup'`
secara manual (`Unregister-ScheduledTask`) sebelum menjalankan
`install-tasks.ps1` versi baru ini.

**4. Panel Opsi Peta**: dikonfirmasi via `AskUserQuestion` — BUKAN masalah
tata letak (sudah benar melayang di kotak peta), tapi dua tabrakan
konkret: (a) `NavigationControl` MapLibre (`frontend/js/map.js`) dipindah
dari `'top-right'` ke `'bottom-left'` — sebelumnya SAMA PERSIS menempati
pojok kanan-atas dengan `#opsi-peta-panel` (DOM biasa, bukan kontrol
MapLibre, jadi tidak ikut mekanisme stacking otomatis MapLibre), membuat
tombol zoom/kompas tertutup panel; `'bottom-left'` dipilih karena
`ScaleControl` (default posisi sama) dan atribusi bawaan MapLibre (default
`bottom-right`) sudah aman menumpuk rapi di situ. (b) `.map-panel` shadow
diperkecil (lihat poin 5) — bayangan besar (`0 16px 40px`) sebelumnya
tampak "melebihi rasio" kotak peta membulat waktu panelnya lebih kecil
dari layar penuh.

**5. Polesan warna korporat**: token `--astra-red-dark` baru ditambah;
`#topnav` dan `.nav-btn.active` diberi garis aksen merah tipis
(`border-bottom`, 3px/2px) — SEMUA `.nav-btn` (termasuk yang tidak aktif)
ikut diberi `border-bottom: 2px solid transparent` supaya tingginya
konsisten (kalau cuma tab aktif yang dapat border, tab itu jadi 2px lebih
tinggi dari yang lain, kelihatan seperti bug "jiggle" waktu ganti tab).
`.map-panel` shadow `0 16px 40px rgba(...,0.28)` → `0 10px 24px
rgba(...,0.20)` (poin 4b). Class baru `.btn-primary` (gradasi navy +
`filter: brightness(1.08)` waktu hover) menggantikan pola
`style="background:var(--astra-navy)"` yang sebelumnya diulang manual di
12 tombol `index.html` + beberapa template di `tables.js`/`render.js` —
SATU pengecualian sengaja TIDAK diikutkan: `#imp-bar` (`index.html`
baris ~772) bukan tombol, itu bilah progres impor yang lebar `%`-nya
diset JS lewat `style.width` — kalau ikut diganti classnya jadi ambigu
(warna latar ada di dua tempat, class DAN kemungkinan sisa style). Warna
status data (`emerald-*`/`amber-*`/`red-600` Tailwind) SENGAJA TIDAK
disentuh — prinsip pemisahan makna warna didokumentasikan lewat komentar
baru di `:root`: merah brand cuma untuk elemen dekoratif statis, tidak
pernah untuk angka/badge/status.

**Temuan sampingan (bukan disengaja, dicatat supaya tidak mengejutkan
sesi berikutnya)**: `frontend/styles/app.css` (sumber Tailwind) ternyata
punya salinan DUPLIKAT dari banyak aturan custom yang sama dengan
`<style>` inline di `frontend/index.html` (`:root`, `#topnav`,
`.nav-btn`, `.map-panel`, dst) — sudah lama TIDAK SINKRON (mis. opacity
`.map-panel` di situ masih `0.72`, bukan `0.94` yang sudah dipakai sejak
sesi sebelumnya) dan praktiknya SUDAH JADI KODE MATI: `<link
rel="stylesheet" href="/css/app.css">` dimuat LEBIH DULU di `<head>`
daripada `<style>` inline yang menyusul, jadi untuk selector yang sama
dengan spesifisitas sama, aturan yang datang BELAKANGAN (inline) selalu
menang lewat urutan cascade — isi custom CSS di `frontend/styles/app.css`
tidak pernah benar-benar terlihat di `index.html` selama ini. Sesi ini
CUMA menyinkronkan token/aturan BARU yang ditambahkan (`--astra-red-dark`,
aksen merah navbar, `.btn-primary`) ke berkas itu untuk konsistensi kode,
TIDAK memperbaiki drift lama (`.map-panel` opacity/shadow) karena itu di
luar cakupan permintaan ini — kalau nanti ingin dibereskan, opsinya cuma
dua: hapus salinan custom CSS di `frontend/styles/app.css` sepenuhnya
(biar Tailwind cuma menghasilkan utility class, bukan duplikat custom
rules), atau samakan isinya persis dengan `index.html` dan terima bahwa
salah satu tetap jadi "sumber kebenaran" yang harus diubah duluan tiap
kali.

**Konsekuensi:** `npm test` — satu assertion `test/server-auth.test.js`
disesuaikan (cek teks "Astra Command Center" di halaman login → "ATLAS").
Hasil akhir 27/27 hijau. `npm run css` dijalankan ulang. Backend disentuh
minimal (satu baris pesan konsol startup, satu baris posisi
`NavigationControl`) — server perlu di-restart supaya perubahan
`map.js`/`index.js` kepakai. **Belum diverifikasi visual di browser** —
kelima perubahan ini murni dari audit kode + tiga agen Explore, termasuk
posisi wordmark navbar di berbagai lebar layar, tampilan aksen merah,
dan seberapa jauh bayangan panel Opsi Peta sekarang "masuk" ke kotak peta.

## [2026-09-16] Penyatuan tiga sumber data: spesifikasi FUSION + fondasi Tahap A

**Konteks:** permintaan mengembangkan ATLAS dari "di mana penjualan
terjadi" jadi "seberapa yakin kita terhadap lokasi tiap pelanggan" —
tiga sumber baru (Data KTP, Data Servis, Data Pengiriman) disatukan lewat
primary key Nomor Mesin, menghasilkan enam Golongan Warlok berbobot dan
tiga metrik turunan. Spesifikasi lengkapnya di `docs/FUSION.md`; yang
dicatat di sini cuma keputusan arsitekturnya beserta alasannya.

**1. Ketiga sumber baru tinggal di `astra_customers`, bukan `astra`.**
KTP membawa nama+alamat, Servis membawa alamat, dan Pengiriman membawa
titik GPS rumah berikut foto bukti — yang terakhir justru bentuk PII
paling tajam, karena menunjuk satu rumah, bukan satu desa. Nomor mesin
ikut diperlakukan sebagai kuasi-identitas (satu kendaraan = satu orang).
Yang menyeberang ke `astra` cuma satu tabel agregat tanpa identitas,
`segment_rollup`. Konsekuensinya memang diinginkan: `DROP DATABASE
astra_customers` mematikan drill-down dan perhitungan ulang, tapi
meninggalkan dashboard hidup dengan angka historisnya — aturan proyek
yang sudah berlaku untuk PII lain.

**2. Metrik disimpan, bukan dihitung saat halaman dibuka.** Alternatifnya
(join lintas-database tiap permintaan) lebih segar tapi melanggar poin 1:
dashboard akan mati total tanpa database PII. Keterlambatan hitungan
menit tidak berarti apa-apa untuk angka yang bergerak bulanan.

**3. `SCHEMA_VERSION` SENGAJA TIDAK dinaikkan.** Tabel baru semuanya
`CREATE TABLE IF NOT EXISTS` dan tidak menyentuh tabel lama, jadi
aplikasi versi lama masih aman membuka database ini — dia cuma tidak tahu
tabel barunya. Menaikkan versi justru membuat aplikasi lama MENOLAK
database yang sebenarnya kompatibel (lihat penjaga di `db.js`), dan
proyek ini belum punya penjalan migrasi yang membuat kenaikan versi
berarti apa-apa.

**4. `segment_rollup` tanpa foreign key.** Ini potret historis: baris
bulan lalu harus tetap ada dan tetap benar meski dealernya kelak dihapus
dari master. FK dengan CASCADE akan menghapus sejarah diam-diam — dan
sejarah yang hilang tanpa jejak justru yang paling mahal di tabel
seperti ini. Tabel lain (`coverage`, `dealer_rings`) tetap memakai FK
CASCADE karena isinya konfigurasi hidup, bukan catatan masa lalu.

**5. `kpi_radius_m` disimpan per baris di `customer_fusion`, bukan cuma
di `app_config`.** Tanpa itu, mengubah KPI Jarak membuat angka lama tidak
bisa dijelaskan lagi ("kenapa dulu dia Warlok?"), dan pipeline tidak
punya cara tahu baris mana yang basi setelah ambang berubah.

**6. Ambang jadi data, bukan konstanta kode.** Tabel `app_config` baru
menyimpan KPI Jarak (bawaan 50 km), ambang warna status, dan keenam bobot
golongan, disemai lewat `INSERT ... ON CONFLICT DO NOTHING` supaya
menjalankan ulang skema tidak pernah menimpa angka yang sudah disetel
operator. Mengubah ambang adalah keputusan bisnis, dan orang yang berhak
mengubahnya tidak punya akses ke kode maupun cara men-deploy.

**7. Nama golongan: nama panjang resmi + label pendek untuk layar**
(dikonfirmasi pengguna). Database dan dokumen memakai `loyal_verified` /
"Warlok Loyal Verified"; sidebar selebar 164 px memakai "Warlok". Satu
nama panjang di UI pasti terpotong ellipsis, dan label yang terpotong
lebih buruk daripada dua nama yang dipetakan sekali di satu tabel.

**8. `backend/core/geo.js` diekstrak dari `coverage.js` SEBELUM pemakai
ketiga ditambahkan.** Haversine sebelumnya punya dua salinan identik
(`backend/core/coverage.js` dan `frontend/js/geo.js`); penyatuan tiga
sumber akan menambah satu pemanggil lagi di sisi server. Salinan frontend
SENGAJA dibiarkan — `frontend/` tidak pernah meng-import dari `backend/`,
dan batas itu lebih berharga daripada menghapus satu fungsi sepuluh
baris. Yang menjaga keduanya tidak menyimpang sekarang adalah
`test/geo.test.js`, yang membandingkan hasil kedua salinan pada empat
pasang koordinat. `coverage.js` meneruskan lagi `distanceMeters` lewat
`module.exports`, jadi `test/coverage.test.js` dan pemanggil lamanya
tidak perlu tahu apa pun berubah.

**9. Jalur realtime memakai micro-batch 60 detik, bukan per-kedatangan.**
Ping selalu disimpan seketika (tidak boleh hilang), tapi klasifikasi
ulangnya digabung. Alasannya beban: satu ping memicu pembacaan KTP+Servis,
satu upsert fusi, dan satu penulisan ulang rollup desa — pada jam sibuk,
puluhan ping dari kota yang sama menulis ulang baris yang sama
berkali-kali dengan hasil akhir identik. Angka jendelanya ada di
`app_config`, jadi bisa diperkecil tanpa deploy kalau kelak perlu.

**Konsekuensi:** Tahap A (fondasi) sudah dikerjakan — `backend/core/geo.js`
baru, tabel `app_config` + `segment_rollup` di `astra`, tabel
`customer_ktp`/`service_visit`/`delivery_ping`/`customer_fusion` di
`astra_customers`, plus uji silang dua salinan haversine. `npm test`
27/27 hijau, dan skema baru sudah dijalankan sungguhan terhadap database
uji (penjaga idempotensi `schema.sql` yang sudah ada ikut menguji tabel
baru ini). Tahap B–F (konversi wilayah, ingest, fusi, API, UI) BELUM
dikerjakan — lihat tabel tahapan di `docs/FUSION.md`.

## [2026-09-16] FUSION Tahap B: resolver nama desa dan rutenya

**Konteks:** Tahap B dari `docs/FUSION.md` — mengubah nama Kelurahan/
Kecamatan yang cuma teks (Data KTP dan Data Servis) jadi titik koordinat,
karena tanpa itu tidak ada satu pun jarak yang bisa dihitung. Tiga
keputusan yang perlu dijelaskan.

**1. Padanan dekat yang TIDAK ambigu sekarang dipakai otomatis (status
`fuzzy`) — dan ini menyimpang dari aturan impor penjualan.** Impor
penjualan menolak semua tebakan sampai ada manusia yang mengonfirmasi
(`backend/core/matching.js` menyarankan, tidak pernah memutuskan).
Penyimpangannya disengaja dan terbatas: sumber KTP dan Servis datang tiap
bulan dengan ribuan baris, dan meminta konfirmasi manual atas tiap varian
ejaan yang sudah jelas (TEGALREJO vs Tegalreja) berarti fiturnya tidak
akan pernah dipakai tim yang tidak punya orang IT. Tiga pengaman yang
membuatnya tetap aman: (a) tebakan yang AMBIGU tidak pernah dipakai —
kalau dua kandidat sama kuat (kecamatan sama-sama cocok/tidak DAN jarak
ejaan sama), hasilnya `unmatched` berikut usulannya, bukan salah satu
yang dipilih diam-diam; (b) statusnya dicatat per baris, jadi yang dipakai
selalu bisa ditelusuri dan dibedakan dari yang cocok apa adanya; (c) alias
yang dikonfirmasi manusia tetap menimpa segalanya. Aturan lama TIDAK
diubah — impor penjualan tetap menolak tebakan.

**2. Nama field di respons API bahasa Inggris, bukan Indonesia.** Contoh
JSON di brief aslinya memakai `kode_wilayah`/`provinsi`/`desa`. Itu tidak
diikuti: aturan proyek (CLAUDE.md, dan komentar pembuka
`backend/server/repository.js`) adalah nama field mengikuti nama kolom
dalam bahasa Inggris, supaya tidak ada penerjemahan di tengah yang bisa
salah. Nama PARAMETER query tetap Indonesia (`?kecamatan=&desa=&kota=`)
karena yang mengetiknya orang, bukan kode. `docs/FUSION.md` 2.5 sudah
diperbarui supaya dokumen dan kode tidak berbeda.

**3. Parameter `kota` opsional, dengan jawaban 409 untuk yang ambigu.**
Kunci pencocokan proyek ini tiga tingkat karena dua tingkat tabrakan di
171 tempat — Cilacap punya dua "Tambakreja". Importer selalu punya kode
kota (ada di kolom Excel) dan karena itu selalu deterministik. Operator
yang mengetik manual di halaman sering tidak punya, jadi rutenya tetap
melayani: namanya dicari ke seluruh desa, dan kalau ternyata ada di lebih
dari satu kabupaten jawabannya 409 berikut daftar kandidat — bukan salah
satu yang dipilih diam-diam. Status `ambiguous` ini cuma ada di lapisan
rute; resolver murninya tetap empat status seperti di spesifikasi.

**Konsekuensi:** `backend/core/village-resolver.js` baru (murni, tanpa
I/O — bisa diuji tanpa PostgreSQL), `repo.resolveVillageByName()`, dan
rute `GET /api/v1/wilayah/koordinat`. Awalan `/v1` dipakai semua rute
penyatuan; rute lama di `/api/*` tidak disentuh. `npm test` 28/28 hijau.
Tesnya diuji mutasi: membuang penjaga ambiguitas membuat tebakan seri
diterima (tes merah), dan membalik urutan penumpukan alias membuat
keputusan manusia kalah dari nama asli (tes merah) — keduanya tertangkap.
Tahap C–F belum dikerjakan.

## [2026-09-16] FUSION Tahap C: impor Data KTP & Data Servis, dan ping pengiriman

**Konteks:** jalur masuk untuk dua sumber unggahan bulanan dan satu sumber
realtime (`docs/FUSION.md` Tahap C). Sampai tahap ini tabelnya ada tapi
kosong; sesudahnya ada yang mengisinya.

**1. Satu mekanisme, dua sumber.** `backend/server/source-import.js`
melayani KTP dan Servis sekaligus; yang membedakan cuma satu entri di
`SPECS` (`backend/core/source-rows.js`) — tabel tujuan, judul kolom yang
dicari, dan apakah nomor mesin berulang itu wajar. Dua importer terpisah
yang 90% sama adalah dua tempat yang harus diperbaiki tiap kali ada satu
hal berubah.

**2. Kolom dicari lewat JUDUL yang dicocokkan PERSIS, bukan nomor urut dan
bukan pencocokan longgar.** Ini keputusan yang paling menentukan di tahap
ini, dan sebabnya ada di berkas yang dipakai tim: Data KTP punya kolom 17
berjudul `No. Mesi` (terpotong di sumbernya) TEPAT DI SEBELAH kolom 18
`No Mesin` yang asli, plus `Alamat` yang muncul dua kali (konsumen di
kolom 3, dealer di kolom 11) dan pasangan `Kelurahan`/`Kecamatan` milik
dealer. Pencocokan yang longgar akan memilih kolom yang salah tanpa satu
pun error muncul — impornya "berhasil", dan seluruh penyatuan data
menempel ke nomor mesin yang keliru. Diuji mutasi, dan ketiganya
tertangkap: mencocokkan judul yang MENGANDUNG `mesin` mengambil
`Kode Mesin` (kolom 16), mencocokkan yang DIAWALI `nomesi` mengambil
kolom terpotong (17), begitu juga pencocokan terbalik. Cuma cocok-persis
yang mendarat di kolom yang benar.

**3. Nomor mesin ganda diperlakukan berbeda per sumber.** Di KTP ganda
berarti salah ketik atau satu unit tercatat dua kali: baris pertama
dipakai, sisanya ditandai `duplicate` dan dilaporkan berikut nomor
barisnya di Excel. Di Servis ganda itu WAJAR — satu motor memang servis
berkali-kali sebulan — jadi tidak ditandai sama sekali. Menyamakan
keduanya berarti salah satunya pasti salah.

**4. Baris tak cocok TIDAK ditulis ke tabel `unmatched` yang sudah ada.**
Tabel itu milik impor penjualan dan `row_count`-nya berarti "berapa baris
PENJUALAN"; mencampurinya dengan baris KTP/Servis diam-diam mengubah arti
halaman Master Kelurahan yang membacanya. Hasilnya dikembalikan lewat
respons API dan diringkas di kolom `message` baris audit. Alias yang
dibuat operator di halaman itu tetap menolong ketiga sumber, karena
`village_aliases` memang dipakai bersama.

**5. Kolom `imports.source` ditambahkan** (`DEFAULT 'sales'`) supaya
Riwayat Impor bisa membedakan tiga jenis berkas. Defaultnya membuat
seluruh baris riwayat lama tetap benar artinya: sebelum kolom ini ada,
satu-satunya yang bisa diimpor memang penjualan. `SCHEMA_VERSION` tetap
tidak dinaikkan, alasan sama seperti Tahap A.

**6. Kunci impor DIBAGI dengan impor penjualan.** Ketiga impor
menghapus-lalu-menulis-ulang periode yang sama, jadi tidak boleh jalan
bersamaan. Ini memakai `import-lock.js` yang sudah ada apa adanya — bukan
kunci kedua yang harus disamakan dengan yang pertama.

**7. Ping pengiriman untuk sekarang tetap di belakang sesi.** Semestinya
token layanan (pemanggilnya mesin, bukan orang), tapi brief menyebut
integrasi sistem lapangan menyusul — dan membuka satu jalur publik
ber-token sebelum ada yang memakainya berarti menambah permukaan serangan
yang menganggur. `PUBLIC_PATHS` tidak disentuh. Yang sudah berlaku: ping
SELALU disimpan lebih dulu, termasuk kalau nomor mesinnya belum dikenal —
menolaknya berarti kehilangan satu-satunya bukti koordinat rumah yang
pernah lewat, dan bukti itu tidak datang dua kali.

**Konsekuensi:** `npm test` 29/29 hijau. Rute baru
`POST /api/v1/import/ktp`, `POST /api/v1/import/servis`, dan
`POST /api/v1/pengiriman/ping`; rute lama tidak disentuh. Kolom baru di
`imports` diterapkan `schema.sql` saat server start, jadi server perlu
dinyalakan ulang sekali setelah pembaruan ini. Belum ada UI-nya — ketiga
rute baru masih dipanggil lewat alat lain sampai Tahap F. Tahap D (fusi
dan penggolongan) dan E (API metrik) belum dikerjakan.

## [2026-09-16] FUSION Tahap D: mesin penggolongan dan ringkasannya

**Konteks:** menerapkan tabel keputusan enam golongan atas data yang sudah
masuk lewat Tahap C, lalu meringkasnya ke `segment_rollup`.

**1. Seluruh KEPUTUSAN di modul murni, seluruh I/O di luar.**
`backend/core/fusion.js` tidak menyentuh database sama sekali —
`fuseEngine()` menerima titik-titik dan mengembalikan golongan.
`backend/server/fusion-store.js` cuma membaca, memanggilnya, dan menulis.
Karena itu SELURUH tabel keputusan bisa diuji dengan angka tanpa
PostgreSQL, termasuk ketiga kasus batas di spesifikasi. Ini pola yang
sama dengan `backend/core/coverage.js` dan alasannya sama.

**2. `segment_rollup.village_code` memakai `''`, bukan NULL — dan itu
memperbaiki cacat yang nyaris lolos.** Kolomnya bagian dari primary key,
dan Postgres tidak mengizinkan NULL di primary key. Pelanggan yang desanya
gagal tergeocode justru GOLONGAN "Tak Terverifikasi" — kalau barisnya
dibuang karena desanya kosong, dashboard kehilangan persis angka yang jadi
alasan fitur ini ada. Sekalian ditambahkan kolom `city_code`: kode kota
datang dari kolom Excel, bukan dari hasil pencocokan nama, jadi pelanggan
tak terverifikasi tetap terhitung di kotanya yang benar pada Matriks Kota
× Golongan.

**3. Servis dan ping dibaca LINTAS PERIODE, cakupannya ditentukan KTP.**
Satu motor bisa servis bulan ini atas pembelian bulan lalu. Membatasi
keduanya ke periode yang sama akan membuang bukti yang justru paling
berguna. Yang menentukan "satu pelanggan ada" tetap baris KTP, karena
dialah titik acuan semua jarak.

**4. Penggolongan dijalankan otomatis sesudah impor, dan kegagalannya
TIDAK membatalkan impor.** Barisnya sudah masuk dan sudah benar;
penggolongan bisa diulang kapan saja. Yang tidak boleh hilang adalah data
yang sudah susah payah dibaca dari Excel.

**5. Micro-batch 60 detik untuk ping realtime DITUNDA, bukan selesai.**
Spesifikasi 2.2 merancangnya, dan rancangannya tetap berlaku. Yang belum
dibuat implementasinya. Alasannya: belum ada satu pun produsen ping —
integrasi sistem lapangan memang ditunda (Tahap C poin 7) — jadi yang akan
ditambahkan sekarang cuma timer latar yang tidak pernah dijalankan siapa
pun, sementara timer yang tertinggal hidup adalah sumber bug yang sudah
pernah menggigit proyek ini (gulir otomatis di panel tersembunyi). Untuk
sekarang penggolongan ulang dipicu impor bulanan; micro-batch dikerjakan
bersama integrasinya.

**Konsekuensi:** `npm test` 30/30 hijau. Tabel keputusan diuji mutasi —
menukar urutan aturan Migran/Tak-Terverifikasi, mengubah ambang `<=` jadi
`<`, dan memakai servis terjauh alih-alih terdekat, ketiganya jadi merah.
Satu cacat tertangkap saat menulis tesnya sendiri: versi pertama membangun
kasus "persis di ambang" dari jarak yang SUDAH DIBULATKAN, sehingga
ambangnya jatuh di bawah jarak sebenarnya dan yang teruji bukan kesamaan
persis — diperbaiki memakai jarak mentah. Kolom baru `segment_rollup.city_code`
diterapkan `schema.sql` saat server start. Tahap E (API metrik) dan F (UI)
belum dikerjakan; sampai Tahap F belum ada satu pun layar yang menampilkan
hasil ini.

## [2026-09-16] FUSION Tahap E: rute hasil golongan, metrik, dan drill-down

**Konteks:** delapan rute `/api/v1/*` yang membuka hasil Tahap D — angka
golongan, metrik per kota dan per dealer, peringkat, konfigurasi ambang,
perhitungan ulang, dan rincian satu nomor mesin.

**1. "Role admin" di spesifikasi TIDAK bisa dilaksanakan, dan tidak
dikarang-karang.** Rancangan menyebut perubahan KPI Jarak dibatasi role
admin. Aplikasi ini tidak punya sistem peran sama sekali — satu sandi
dipakai bersama seluruh tim — dan menambahkan peran adalah pekerjaan
tersendiri yang belum diminta. Yang dipakai sebagai gantinya pengaman yang
SUDAH terbukti di rute perusak lain di proyek ini: konfirmasi yang harus
diketik persis (`?confirm=<radiusKm>`), sama seperti hapus periode dan
reset master pos. Mengubah ambang ini membuat seluruh golongan tersimpan
tidak sebanding lagi, jadi ia pantas diperlakukan seperti penghapusan
data. `docs/FUSION.md` 2.3a sudah diperbarui supaya dokumen tidak
menjanjikan sesuatu yang tidak ada.

**2. Mengubah KPI Jarak TIDAK langsung menghitung ulang.** Rutenya
menyimpan nilai baru lalu mengembalikan berapa baris yang terdampak;
perhitungan ulang panggilan terpisah yang eksplisit. Dua langkah, pola
yang sama dengan pratinjau-lalu-terapkan di impor master pos. Satu klik
yang diam-diam menghitung ulang belasan ribu baris adalah hal yang tidak
bisa dibatalkan.

**3. CW Sales dihitung dari `weight_sum` yang TERSIMPAN, bukan dari bobot
yang dibaca ulang saat itu.** Kalau bobot di `app_config` diubah tapi
penggolongan belum dihitung ulang, membaca bobot baru akan menghasilkan
campuran: bobot hari ini dikalikan golongan kemarin. Angka yang tampil
harus selalu konsisten dengan golongan yang benar-benar tersimpan.

**4. Retention Index memakai `loyal_verified + service_near`, bukan semua
golongan "dekat".** `delivery_near` sengaja tidak ikut: pengiriman terjadi
sekali di awal dan tidak membuktikan apa pun tentang pelanggan yang
KEMBALI. Yang diukur retensi, bukan kedekatan.

**5. Drill-down per nomor mesin diperlakukan persis seperti `/customers`.**
Ia mengembalikan nama, alamat, dan titik rumah, jadi lewat `piiLimiter`
dan tiap aksesnya dicatat `logCustomerAccess`. Rute PII baru tanpa
keduanya membuka jalan penyedotan yang tidak meninggalkan jejak — dan rute
ini justru lebih tajam daripada `/customers`, karena mengembalikan
koordinat rumah.

**6. Satu rute di luar spesifikasi: `GET /api/v1/peringkat`.** Panel
Peringkat Kota dan Peringkat Dealer di Tahap 3 membaca bahan yang sama;
memisahnya jadi dua permintaan membuka peluang halaman menampilkan
potongan dari dua keadaan berbeda — alasan yang sama kenapa `/api/summary`
lama satu endpoint, bukan lima.

**7. `recalculate` dibalas 202, dan ditolak selagi impor berjalan.**
Pekerjaannya bisa menit-menitan (202 = diterima, belum selesai), dan
keduanya menulis tabel yang sama.

## [2026-09-16] FUSION Tahap F (potongan 1): navigasi, kerangka halaman, angka yang sungguhan

**Konteks:** Tahap F (layar) dikerjakan BERTAHAP, bukan sekali jadi.
Potongan pertama ini memasang navigasinya, kerangka tiga halaman baru, dan
angka golongan yang benar-benar diambil dari API — bukan mockup. Panel
Venn, donut, matriks, peta multi-layer, drill-down, dan mode Live belum,
dan itu ditulis apa adanya.

**1. Tab lama `konsumen` TIDAK diganti nama waktu jadi sub-halaman.**
"Data Konsumen" berubah jadi flyout "Data" berisi tiga sub-halaman, tapi
id tab dan `S.filters.konsumen` yang lama dipertahankan. Mengganti namanya
akan memutus filter tersimpan, tautan, dan beberapa assertion tes — semua
demi kerapian nama yang tidak dilihat siapa pun. Yang berubah cuma posisi
DOM-nya, persis seperti waktu tiga tab Master dipindah ke flyout.

**2. Flyout "Data" SALINAN pola flyout "Master", bukan abstraksi
bersama.** Keduanya cuma tiga baris logika; menyatukannya berarti satu
fungsi yang harus tahu dua panel, dua tombol, dan dua daftar tab. Yang
penting sama — `position:fixed` dihitung dari `getBoundingClientRect()`,
karena pembungkus baris nav `overflow-x-auto` memotong panel absolut —
ditulis ulang berikut alasannya di kedua tempat, supaya yang membaca salah
satunya tidak perlu mencari yang lain.

**3. Daftar golongan punya DUA salinan (frontend dan backend), dan itu
disengaja.** Aturan proyek: `frontend/` tidak pernah meng-import dari
`backend/`. Batas itu lebih berharga daripada menghapus enam baris. Yang
menjaga keduanya tidak menyimpang `test/fusion-segments.test.js`, yang
membandingkan kode, nama resmi, DAN bobotnya — bobot yang menyimpang
adalah yang paling berbahaya, karena CW Sales di layar akan berbeda dari
yang tersimpan di database tanpa ada satu pun yang terlihat salah. Pola
yang sama dengan dua salinan haversine.

**4. Yang belum jadi ditulis apa adanya di layar.** Panel Venn, matriks,
dan peta menampilkan kalimat "belum dibuat" berikut penjelasan singkat
apa yang akan ada di situ. Panel kosong tanpa keterangan terbaca sebagai
aplikasi rusak, dan orang akan melaporkannya sebagai bug — biaya sosial
yang jauh lebih mahal daripada satu kalimat jujur. Begitu juga halaman
Confidence Fusion waktu belum ada data sama sekali: yang ditampilkan
langkah berikutnya ("impor Data KTP dulu"), bukan angka nol yang
menyesatkan atau pesan gagal.

**Konsekuensi:** `npm test` 32/32 hijau; `test/page.test.js` sekarang
membaca 20 modul dan 89 handler, dan penjaga "tidak ada handler yang
kurang maupun nama hantu" ikut menjaga ketiga handler baru.
`npm run css` dijalankan ulang (kelas Tailwind baru di tiga section baru).
**BELUM diverifikasi di browser** — `page.test.js` membaca teks sumber,
bukan menjalankan halaman, dan saya tidak bisa masuk ke aplikasi untuk
mengeklik sendiri. Yang perlu dicek manusia: flyout "Data" terbuka dan
ketiga sub-halamannya berpindah, tab Confidence Fusion memunculkan angka
(atau pesan "belum ada hasil penggolongan" selama Data KTP belum
diimpor), dan navbar tidak melipat di layar sempit karena sekarang ada
satu tombol tambahan.

## [2026-09-16] Impor data Agustus 2026 sungguhan: dua cacat yang cuma ketahuan dari data nyata

**Konteks:** seluruh Tahap A–E lolos 32/32 tes, tapi belum sekali pun
dijalankan atas berkas sungguhan. Data Agustus 2026 (19.598 baris KTP,
186.471 baris Servis) diimpor lewat CLI. Dua cacat langsung muncul, dan
keduanya jenis yang TIDAK BISA ditangkap tes buatan sendiri — keduanya
soal bentuk data yang cuma ada di berkas aslinya.

**1. Seluruh 19.598 tanggal hilang diam-diam.** Kolom `Tgl Mohon` ternyata
TEKS berpenanda apostrof Excel berisi DDMMYYYY: selnya `'15082026`, bukan
tanggal sungguhan. `Date.parse("'15082026")` = NaN, dan `toDate()` versi
pertama memang mengembalikan null untuk yang tidak terbaca — jadi impornya
"berhasil", 19.598 baris masuk, dan kolom tanggalnya kosong seluruhnya
tanpa satu pun error. Diperbaiki: apostrof dibuang, DDMMYYYY dicoba lebih
dulu (dibaca sebagai YYYYMMDD, '15082026' berarti tahun 1508 — mustahil),
YYYYMMDD jadi cadangan. Bentuk sungguhannya sekarang dipatok
`test/source-rows.test.js`, bukan cuma diperbaiki.

Sekalian terkonfirmasi: rentang tanggalnya 1–31 Agustus 2026, jadi label
periode `2026-08` memang benar — sebelumnya itu cuma asumsi dari nama
berkas.

**2. Empat kabupaten dicari di wilayah kotanya, lalu gagal cocok.** Data
Servis menyebut kabupaten sebagai TEKS, bukan kode BPS, jadi namanya
dipetakan dulu lewat `coreCityName()` yang melucuti awalan
'Kabupaten'/'Kota'. Akibatnya "Kabupaten Magelang" dan "Kota Magelang"
jadi kunci yang sama persis — dan peta nama→kode versi pertama menyimpan
SATU kode per nama, jadi yang dibaca belakangan menimpa yang lain. Di
Jateng ada EMPAT pasang begini: Magelang, Pekalongan, Semarang, Tegal;
keempatnya dimenangkan kode KOTA. Seluruh desa di empat kabupaten itu
karena itu dicari di daftar desa kota, dan tidak ketemu.

Diukur sebelum/sesudah pada data yang sama: baris Servis tak cocok
**19.176 → 5.925** (turun 69%), nama wilayah unik tak cocok 3.537 → 2.825.
Diperbaiki dengan memetakan nama ke DAFTAR kode dan mencoba tiap kandidat;
nama kecamatan yang membedakan, karena kecamatan Kabupaten Magelang tidak
ada di Kota Magelang — jadi kunci tiga tingkat tetap yang memutuskan,
bukan tebakan.

**3. Yang SEMULA saya kira cacat, ternyata bukan.** 18.291 dari 19.598
pelanggan (93%) masuk golongan `registered_only` — "tidak ada jejak servis
maupun kirim". Dugaan pertama: nomor mesinnya tidak menyambung. Diperiksa:
nomor mesin KTP seragam 12 karakter, trim dan huruf besar tidak mengubah
irisan sama sekali (1.292 tetap 1.292), dan awalan kode tipe (JME1E,
JMK1E) muncul di kedua berkas. Jadi penyambungannya benar; yang beririsan
memang cuma 1.292 dari 19.598 (6,6%).

Itu jawaban yang JUJUR, bukan bug: berkas KTP adalah kohort pembelian satu
bulan, sedangkan berkas Servis adalah kunjungan seluruh populasi motor
yang pernah terjual. Orang yang membeli bulan Agustus mayoritas belum
kembali servis di bulan Agustus juga. Konsekuensi yang harus dipahami
pembaca dashboard: **pada bulan pertama, angka `registered_only` akan
selalu mendominasi**, dan itu bukan tanda datanya buruk. Golongan ini baru
bermakna setelah beberapa bulan menumpuk — dan `recalculate()` memang
sudah membaca servis/ping LINTAS PERIODE, jadi kohort Agustus akan
berpindah golongan sendiri begitu servis bulan-bulan berikutnya masuk.

Bukti kecilnya sudah terlihat di impor ulang: memulihkan 13.251 baris
servis cuma memindahkan 46 mesin (`service_near` 934→980), karena sisanya
milik motor di luar kohort Agustus.

**Konsekuensi:** `npm test` 32/32 hijau. Keadaan database sesudah impor:
19.598 baris `customer_ktp` (99,9% desanya tercocokkan), 186.471 baris
`service_visit`, 19.598 baris `customer_fusion`, 11.089 baris
`segment_rollup` — Confidence Ratio 55,4%. Tabel `customers` yang lama
(19.051 baris) tidak disentuh sama sekali. Impornya idempoten: dijalankan
dua kali dengan periode yang sama, jumlah barisnya tetap.

## [2026-09-17] Tiga sambungan yang putus, dan semuanya cuma terlihat dari data nyata

**Konteks:** sesudah impor sungguhan berhasil, lapisan query Tahap E
dijalankan atas data yang ada isinya — sebelumnya cuma pernah diuji
terhadap database KOSONG, yang membuat setiap fungsi lulus dengan
mengembalikan kosong. Tiga sambungan ternyata putus, dan ketiganya
menghasilkan layar yang tampak wajar dengan isi yang salah.

**1. Kode kota tidak pernah cocok: 0 dari 49.** `customer_ktp.city_code`
menyimpan nilai Excel apa adanya — `'3404`, dengan apostrof penanda teks
DAN tanpa titik — sedangkan `villages.city_code` berformat BPS `34.04`.
Akibatnya nama kota kosong di seluruh panel, dan rute
`/api/v1/metrik/kota/:kota` (yang memvalidasi format bertitik) tidak akan
pernah menemukan apa pun: endpoint itu mati total tanpa satu pun error.
Diperbaiki di dua lapis — apostrof dibuang untuk SEMUA field di
`mapRows()` (akar masalahnya, bukan per kolom yang kebetulan ketahuan),
dan kode kota dinormalkan `toDottedCityCode()` sebelum disimpan, sekali,
di tempat yang juga menentukan isi `segment_rollup`. Sesudahnya: 37 dari
49 cocok; 12 sisanya memang KTP luar DIY+Jateng (Jakarta, Bogor,
Pasuruan, Tangsel).

**2. Nama dealer kosong seluruhnya: 0 dari 78.** Data KTP menyebut dealer
dengan kode numerik Excel (`7348`), sementara `dealers.dealer_code` adalah
kode turunan nama (`NUSANTARASAKTIGEJAYAN`); yang numerik ada di kolom
`legacy_code`. Diukur: lewat `legacy_code` cocok 78 dari 78, lewat
`dealer_code` cocok 0 dari 78. Join-nya diperbaiki di `fusionRows()` dan
`fusionByDealer()`.

**3. Kota dealer salah, dan salahnya meyakinkan.** `fusionByDealer()`
memakai `MIN(city_code)` — yang berarti kota pembeli dengan kode terkecil,
bukan kota dealernya. Hasilnya: ASTRA MOTOR CILACAP berlabel Bogor, ASTRA
MOTOR KEBUMEN berlabel Cilacap. Ini jenis kesalahan yang paling berbahaya
di dashboard: angkanya keluar, labelnya terbaca masuk akal, dan tidak ada
yang error.

Penyelidikannya menemukan hal yang lebih mendasar: **kota dealer TIDAK ADA
di skema** — `dealers` maupun `outlets` tidak punya kolom kota. Jadi yang
dipakai sekarang kota asal pembeli TERBANYAK, dan itu terbukti cocok
dengan nama dealernya sendiri (KEBUMEN → Kabupaten Kebumen 88%, CILACAP →
Kabupaten Cilacap 94%). Tapi dominasinya beragam — 94%, 88%, 53%, 45%,
42% — jadi `citySharePct` ikut dikembalikan dan ditampilkan begitu di
bawah 60%. Menulis "· Bantul" untuk dealer yang cuma 45% pembelinya dari
Bantul, tanpa angkanya, adalah setengah kebenaran yang terbaca sebagai
fakta.

Menurunkan kota dealer dari koordinat pos DITOLAK: cuma 55 dari 78 dealer
punya pos berkoordinat, jadi 23 dealer kehilangan label demi ketepatan
yang toh tidak bisa dicapai seluruhnya.

Satu jebakan baca dicatat di kode dan dokumen: waktu filter Kota aktif,
`citySharePct` selalu 100% — bukan karena dealernya terpusat, tapi karena
barisnya memang sudah disaring. Layar menyembunyikan angka itu pada
keadaan tersebut.

**Pelajaran yang lebih besar dari ketiganya.** Lapisan query Tahap E lulus
"asap" waktu diuji terhadap database kosong, dan itu membuktikan nyaris
tidak ada: query yang salah kolom join-nya tetap mengembalikan nol baris
dengan mulus. Ketiga cacat ini baru muncul begitu ada isinya. Untuk
lapisan yang tugasnya menyambungkan tabel, "jalan tanpa error" dan "benar"
adalah dua hal yang sangat berbeda.

**Konsekuensi:** `npm test` 32/32 hijau. Sesudah impor ulang: 37 dari 49
kota bernama, 78 dari 78 dealer bernama, dan `/v1/metrik/kota/34.04`
mengembalikan 2.829 pelanggan (Confidence Ratio 55,3%) — sebelumnya
kosong. Jumlah baris tetap 19.598 setelah tiga kali impor, jadi
idempotensinya terbukti berulang, bukan sekali.

## [2026-09-17] FUSION Tahap F potongan 2: donut dan Matriks Kota × Golongan

**1. Venn-nya ternyata TIDAK diturunkan dari sumber data, melainkan dari
golongan — dan itu mengubah urutan kerjanya.** Membaca ulang angka di
gambar acuan: 199 + 228 = 427, persis jumlah Migran/Nomaden di daftar
sidebarnya. Begitu juga region lain — lingkaran C saja = Warga Terdaftar,
lensa B∩C = Setia Bengkel, lensa A∩C = Pembeli Terverifikasi, pusat
A∩B∩C = Warlok, dan angka di luar kotak = Tak Terverifikasi. Ketujuhnya
berjumlah persis total pelanggan.

Artinya Venn cuma butuh satu hal yang belum ada: **Migran dipecah menurut
sumber mana yang dimilikinya** (servis saja vs kirim saja).
`segment_rollup` menyimpan golongan, bukan kepemilikan sumber, jadi itu
tambahan kecil di pipeline — bukan sekadar pekerjaan menggambar. Karena
itu Venn ditunda ke potongan berikutnya, dan donut + matriks yang
dikerjakan lebih dulu: keduanya seluruhnya berasal dari data yang SUDAH
ada dan sudah diverifikasi, jadi bisa selesai dan terbukti benar hari ini.

**2. Donut digambar SVG sendiri, bukan ApexCharts.** ApexCharts sudah
di-vendor dan dipakai treemap/tren, jadi memakainya akan terlihat
konsisten. Tapi untuk enam angka statis, satu instance chart berikut
siklus hidupnya (destroy/render, simpan handle di `S`) jauh lebih mahal
daripada enam elemen `<circle>`. Tekniknya `stroke-dasharray`, bukan path
busur: tidak ada trigonometri yang bisa salah tanda.

Gaya teks di dalam SVG ditulis inline, bukan kelas Tailwind seperti
`fill-slate-800`. Kelas semacam itu cuma ada di hasil build kalau
kebetulan dipakai di tempat lain — lupa menjalankan `npm run css` akan
membuat angkanya tidak terlihat tanpa satu pun error.

**3. Kepekatan heatmap dinormalkan terhadap nilai terbesar SELURUH tabel,
bukan per baris.** Per baris membuat tiap kota punya satu sel pekat
sendiri, jadi Sleman (2.604) dan kota dengan 12 pelanggan tampak
sama-sama "penuh" — justru menghapus perbandingan yang menjadi guna
matriks ini. Nilai maksimumnya dihitung server sekali dan ikut dikirim.

**4. Pivot dilakukan di rute, bukan SQL.** Query mengembalikan satu baris
per (kota, golongan); rutenya yang memutar jadi kolom, memakai daftar
golongan yang SAMA dengan mesin penggolongan. Query dengan enam kolom
tertulis tangan akan diam-diam kehilangan golongan ketujuh kelak — tanpa
error, cuma kolom yang hilang di layar.

**Konsekuensi:** `npm test` 32/32 hijau. Diverifikasi atas data sungguhan
lewat pemanggilan handler langsung: `/v1/matriks` mengembalikan 49 kota,
dan jumlah seluruh barisnya 19.598 — sama persis dengan total segmentasi,
jadi pivotnya tidak menggandakan maupun menghilangkan baris. Penyaring
kota juga benar (kota=34.04 → 1 baris, 2.829). **Belum diverifikasi di
browser**: seluruh pemeriksaan berhenti tepat sebelum layar, seperti
potongan sebelumnya.

## [2026-09-17] FUSION Tahap F potongan 3: Venn irisan sumber data

**1. `source_overlap` jadi tabel sendiri, bukan kolom di `segment_rollup`.**
Yang disimpan dimensi yang BERBEDA: bukan "golongannya apa", melainkan
"sumber apa saja yang dimiliki". Satu golongan bisa datang dari kombinasi
sumber berbeda — Migran muncul baik dari yang cuma punya servis (jauh)
maupun yang cuma punya kiriman (jauh) — dan Venn wajib memisah keduanya.
Tabel ini juga yang nanti menopang panel Cakupan Sumber, jadi ia membayar
ongkosnya dua kali.

**2. Yang dicatat KEPEMILIKAN, bukan kedekatan.** Pelanggan yang punya
data servis tapi jauh tetap "punya servis" di tabel ini. Kedekatan sudah
diwakili golongannya. Mencampur keduanya akan membuat satu angka menjawab
dua pertanyaan sekaligus, dan tidak menjawab keduanya dengan benar.

**3. Satu region ditambahkan yang TIDAK ada di gambar acuan.** Migran yang
punya KEDUA sumber tapi dua-duanya jauh tidak punya tempat di mockup. Di
Venn tiga lingkaran, lensa A∩B di luar C memang ada tempatnya, jadi region
itu disediakan. Alternatifnya — menggabungkannya diam-diam ke "servis
saja" — akan membuat angka yang dijumlah pembaca tidak pernah cocok dengan
daftar golongan di sidebar, dan ketidakcocokan seperti itu menghabiskan
kepercayaan jauh lebih cepat daripada satu region tambahan.

**4. Region dipetakan di RUTE, bukan SQL maupun halaman.** Pemetaannya
bergantung pada daftar golongan yang sama dengan mesin penggolongan, dan
daftar itu tinggal di satu tempat.

**5. Geometri Venn statis, angkanya saja yang dinamis.** Venn tiga
himpunan yang luasnya proporsional-akurat adalah masalah geometri yang
jauh lebih mahal daripada nilainya di sini — dan pembacanya membaca
angkanya, bukan luasnya. Sudah dicatat di FUSION.md sejak rancangan.

**Konsekuensi:** `npm test` 32/32 hijau. `recalculate()` menulis 940 baris
`source_overlap` dalam 1,7 detik (membaca tabel PII yang sudah terisi,
tanpa baca Excel lagi), satu transaksi bersama `segment_rollup` supaya dua
panel di layar yang sama tidak pernah saling bertentangan.

Rekonsiliasi delapan baris atas data sungguhan SEMUANYA lolos: jumlah
seluruh region = total = 19.598, dan tiap region cocok persis dengan
golongannya (`c_saja` = Warga Terdaftar 18.291, `b_c` = Setia Bengkel 980,
`luar` = Tak Terverifikasi 317, `a_saja + b_saja + a_b` = Migran 10).

**Yang harus diketahui pembaca: lingkaran A · Kirim kosong sama sekali.**
`sumber.kirim = 0`, karena belum ada satu pun ping pengiriman — rutenya
ada, produsennya belum (integrasi sistem lapangan sengaja ditunda, lihat
Tahap C poin 7). Jadi Venn-nya akan tampak berat sebelah sampai data
pengiriman mengalir. Itu keadaan yang benar, bukan cacat gambar.

Satu pemeriksaan silang yang menyenangkan: `sumber.servis` = 1.292, angka
yang SAMA persis dengan irisan nomor mesin yang diukur langsung lewat SQL
waktu menyelidiki "93% Warga asli". Dua jalur kode yang berbeda sampai ke
angka yang sama — itu yang membuat angkanya bisa dipercaya.

## [2026-09-17] Bilah filter halaman Confidence Fusion: terpasang, tapi tidak tersambung

Ditemukan sebelum menggambar panel berikutnya, bukan dilaporkan pengguna.

`switchTab('fusion')` menyetel `S.filterPage = 'fusion'` dan `REPAINT.fusion`
memanggil `renderFusion()` tiap bilah berubah — jadi bilahnya tampil, dan
menggambar ulang benar-benar terjadi. Tapi `renderFusion()` memanggil
keempat rutenya dengan `{}`. Hasilnya: mengganti Kota atau Dealer memicu
permintaan baru, memuat ulang, dan menampilkan **angka yang sama persis**.
Bukan fitur yang belum ada — perilaku yang salah di kode yang sudah dikirim,
dan karena itu didahulukan daripada panel baru.

**Yang nyaris terjadi waktu memperbaikinya.** Menyambungkan saringannya begitu
saja akan menukar satu cacat diam dengan cacat diam yang lain. Bilah mengirim
`dealers.dealer_code`, kode turunan nama (`ASTRAMOTORCENTERYOGYAKARTA`);
`segment_rollup` menyimpan kode numerik Excel (`9`), karena itu yang ditulis
Data KTP. Keduanya lolos regex `DEALER`, jadi permintaannya SAH dan jawabannya
kosong. Diukur pada data Agustus 2026:

| | konsumen terhitung |
|---|---|
| kirim `dealer_code` apa adanya (perilaku lama) | **0** |
| diterjemahkan ke `legacy_code` (sekarang) | **1.032** |

1.032 itu cocok persis dengan angka sebenarnya milik ASTRA MOTOR CENTER
YOGYAKARTA. Ini cacat KEEMPAT dari keluarga yang sama — dua kosakata kode
dealer yang hidup berdampingan (lihat entri 2026-09-17 "Tiga sambungan yang
putus"). Terjemahannya ditaruh di `repo.legacyDealerCode()`, menerima kedua
kosakata, supaya rute tidak perlu tahu yang mana yang dikirim.

**Dua keputusan yang sengaja membuang informasi**, dan keduanya kelihatan di
layar, bukan didiamkan:

1. Bilah memberi RENTANG periode; `segment_rollup` disimpan per SATU periode,
   karena penggolongan menilai keadaan satu bulan. `fusionFilter()` memakai
   batas ATAS (`to`) dan mengabaikan `from`. Menjumlahkan dua bulan akan
   menghitung satu pelanggan dua kali.
2. Pos dan karesidenan tidak ada di rollup sama sekali. Memilih pos dulu akan
   memberi angka se-provinsi sementara dropdownnya menunjuk satu pos — salah
   yang tidak kelihatan salah. Sekarang muncul pita kuning yang menyebut
   saringan mana yang tidak dipakai halaman ini.

`fusionFilter()` ditaruh di `filters.js` (murni, tanpa DOM) supaya bisa diuji
tanpa browser; `test/fusion-filter.test.js` menjaga sifatnya. Diuji mutasi
empat kali — saringan dibuang, periode ambil batas bawah, pos didiamkan, dan
`'ALL'` bocor jadi teks — keempatnya merah. Mutasi periode sempat SKIP karena
jangkarnya saya ketik ulang dari ingatan dan meleset; diulang dengan jangkar
yang diambil dari berkas, dan tepat satu tes yang merah.

**Caveat yang masih berlaku:** belum ada satu pun bagian Tahap F yang pernah
dilihat di browser. Verifikasi berhenti tepat sebelum layar.

## [2026-09-17] FUSION Tahap F potongan 4: panel Cakupan Sumber

ROADMAP menulis panel ini "datanya sudah ada di `source_overlap`, tinggal
digambar". Itu ternyata cuma separuh benar: TABELNYA memang punya `city_code`
dan `dealer_code`, tapi tidak ada satu pun rute yang mengeluarkannya per
entitas — `/v1/irisan` cuma memberi angka global. Jadi potongan ini butuh
fungsi repo + rute baru, bukan cuma renderer.

**Spesifikasinya diubah sedikit, dan ini disengaja.** `docs/FUSION.md` menulis
daftarnya berpindah "per-dealer bila filter Dealer aktif". Tapi kalau satu
dealer sudah dipilih, daftar per-dealer berisi SATU baris — panel yang tidak
memberi tahu apa pun. Yang dipakai: begitu **Kota** dipilih, daftarnya turun
jadi dealer-dealer di kota itu. Arah drill-down yang sebenarnya dicari orang,
dan memilih dealer tetap menyisakan daftar kota yang berguna (dari mana
pembelinya datang). Pengelompokan diputuskan SERVER dan dikembalikan lewat
field `groupBy`, supaya judul panel tidak pernah bisa berbeda dari isinya.

**Tiga hal yang cuma ketahuan dari data sungguhan:**

1. `SUM(...) FILTER (WHERE has_delivery)` mengembalikan **NULL, bukan 0**, kalau
   tidak ada satu pun baris yang lolos — dan itu keadaan sekarang, karena belum
   ada ping pengiriman. Tanpa `COALESCE` panel ini menulis "null" di tiap baris.
2. Dari 57 kota, **20 tidak punya nama**: 3 memakai sentinel `''` (kota tidak
   diketahui) dan 17 sisanya kode BPS di luar cakupan proyek — 31.75 Jakarta,
   32.xx Jawa Barat, 35.xx Jawa Timur, bahkan 12.75 Sumatera Utara. Itu pembeli
   dari luar DIY/Jateng, bukan data rusak. Menulis "31.75" begitu saja ke
   pembaca non-IT tidak memberi tahu apa pun, jadi sekarang tertulis "Luar
   cakupan (31.75)".
3. Join dealer tetap harus lewat `legacy_code`. Diuji di kota 34.04: 39 dari 39
   nama dealer terisi.

**Bar C · KTP sengaja tidak digambar.** Tiap pelanggan yang sampai ke panel ini
menurut definisi punya baris KTP — itu syarat masuk penggolongan sama sekali —
jadi barnya akan 100% di setiap baris tanpa kecuali. Bar yang selalu penuh
tidak membedakan apa pun. Bar A · Kirim tetap digambar meski kosong, tapi
disertai kalimat bahwa kosongnya karena datanya belum ada, bukan karena
pengirimannya nol.

`persenSumber()` mengembalikan **null, bukan 0**, waktu pembaginya nol: "0%"
berarti diukur dan hasilnya nol, sedangkan tanpa pembagi berarti belum ada yang
bisa diukur. Dua keadaan berbeda yang tidak boleh tampil sama.

**Satu pelajaran verifikasi yang saya nyaris salah catat.** Saya sempat memakai
`curl` ke rute baru, dapat 401, dan hendak menuliskannya sebagai bukti rutenya
terdaftar. Itu keliru: penjaganya deny-by-default, jadi rute yang SAMA SEKALI
tidak ada pun menjawab 401 — saya buktikan dengan memanggil rute karangan.
Bukti yang benar datang dari membangun routernya dan membaca daftar rutenya:
15 rute `/v1`, `cakupan-sumber` ada di dalamnya, rute karangan tidak. Sama
persis dengan pelajaran 302 pada `/js/*` sebelumnya — status HTTP dari balik
penjaga tidak mengatakan apa pun tentang keberadaan sesuatu.

Rekonsiliasi atas data Agustus 2026: per kota 57 baris berjumlah 19.598 (=
total segmentasi), servis 1.292 (= angka yang sama dengan Venn dan dengan
pengukuran SQL langsung), kirim 0. Kota 34.04 berjumlah 2.829 lewat daftar
per-kota maupun lewat daftar per-dealernya.

**Caveat:** masih belum pernah dilihat di browser.

## [2026-09-17] Halaman Confidence Fusion kosong, dan filter yang cuma setengah dipatuhi

Dilaporkan pengguna, bukan ditemukan tes — dan itu bagian penting dari
ceritanya. Seluruh Tahap F diverifikasi sampai tepat sebelum layar; yang
pertama membuka halamannya di browser menemukan halamannya KOSONG.

**Sebabnya satu baris yang tidak pernah ditulis.** `switchTab()` memanggil
penggambar untuk `pos`, `dealer`, `konsumen`, `kelurahan`, dan `import` — tapi
tidak untuk `fusion`, `servis`, dan `kirim`. Ketiganya mengandalkan `REPAINT`
di `filter-bar.js`, dan itu cuma jalan waktu filter BERUBAH. Jadi tabnya
terbuka, bingkainya muncul, isinya tidak pernah diisi; halaman baru terisi
kalau orang kebetulan menyentuh filter. Tiga halaman sekaligus, sejak Tahap F
potongan 1.

Pelajarannya bukan "tambah tes". `test/page.test.js` menghitung handler dan
memeriksa escaping, dan ia hijau sepanjang waktu — karena yang rusak bukan
salah satu modul, melainkan SAMBUNGAN antar modul yang tidak dimiliki siapa
pun. Yang menangkap hal seperti ini cuma membuka halamannya.

**Filter: Pos sekarang benar-benar dipahami.** Sebelumnya `fusionFilter()`
melaporkan pos sebagai "diabaikan". Sekarang server menerjemahkannya jadi
daftar kelurahan lewat tabel `coverage` (`POS_FILTER` di repository.js).
Pemetaan itu SENGAJA tidak disalin ke rollup: satu pos melayani banyak
kelurahan dan daftarnya bisa disunting kapan saja lewat halaman Pos —
menyalinnya berarti angka penggolongan jadi basi diam-diam begitu cakupan pos
diubah. Jadi rollup tetap menyimpan kelurahan, dan pos diterjemahkan saat
ditanya.

Konsekuensinya satu perubahan skema: `source_overlap` tidak punya
`village_code`, jadi Venn dan Cakupan Sumber TIDAK BISA menuruti filter Pos.
Membiarkannya berarti dua panel diam-diam mengabaikan filter sementara panel
lain mematuhinya — dua angka di layar yang sama saling bertentangan tanpa ada
yang error. Kolomnya ditambahkan, dan **primary key ikut diubah**: tanpa itu
dua kelurahan berbeda di kota yang sama bertabrakan di kunci yang sama dan
saling menimpa. `ALTER`-nya idempoten (drop-if-exists lalu add), jadi aman
dijalankan tiap kali server menyalakan skema.

**Temuan sampingan, keluhan yang sama.** `fusionByCity(period)` tidak menerima
saringan APA PUN, dan `fusionByDealer` cuma menerima kota. Jadi panel Peringkat
Kota dan Peringkat Dealer diam saja waktu Dealer diganti. Ikut diperbaiki;
ketiga saringan sekarang dibaca di satu tempat (`saringFusi()` di routes.js),
karena tersebarnya penyusun filter itulah yang membuat Pos terlewat di lima
rute sekaligus tanpa ada yang menyadarinya.

**Karesidenan sengaja TIDAK ikut**, dan tetap muncul di pita kuning sebagai
saringan yang belum dipakai. Petanya cuma hidup di `frontend/js/config.js`;
memindahkannya ke server adalah perubahan tersendiri yang tidak diminta.

Rekonsiliasi atas data Agustus 2026 sesudah `recalculate` (4,0 detik):
`source_overlap` 940 → 11.099 baris, total tetap **19.598**, servis tetap
**1.292**, 16 baris berkelurahan tidak diketahui. Pemeriksaan silang filter
pos pada POS BUTUH (511 kelurahan): `segment_rollup` **439**, `source_overlap`
**439** — dua tabel yang dihitung lewat jalur berbeda sepakat, dan 439 dari
19.598 membuktikan saringannya benar-benar menyaring, bukan lolos semua atau
mematikan semua.

**Caveat:** perbaikan halaman kosong ini sendiri belum saya lihat di browser —
sama seperti sebelumnya, verifikasi saya berhenti sebelum layar. Yang berubah:
sekarang ada yang bisa memeriksanya.

## [2026-09-17] Tiga lapisan titik di peta + lingkaran KPI Jarak

### Yang menentukan rancangannya: titiknya bukan rumah

Titik KTP dan Servis yang tersimpan adalah **centroid kelurahan**
(`titikDesa()` di fusion-store.js, dari `villages.lat/lng`) — bukan titik
rumah. Titik Pengiriman sebaliknya **GPS rumah sungguhan**, dan itu PII.

Dua konsekuensi yang menarik rancangan ini ke arah yang berbeda dari dugaan
awal:

1. Digambar apa adanya, seluruh pelanggan satu kelurahan menumpuk di SATU
   piksel. Seribu orang akan terlihat seperti satu, dan petanya berbohong
   tentang kepadatan. Jadi titiknya **disebar di dalam poligon kelurahan**
   dengan benih tetap — teknik yang sama persis dengan 18.000 titik penjualan
   yang sudah ada (`buildSalePoints`). Harganya jujur dan ditulis di layar:
   posisi di dalam kelurahan TIDAK berarti apa-apa dan tidak boleh dibaca
   sebagai alamat.
2. Rutenya menjawab dengan **hitungan per kelurahan, bukan koordinat**. Itu
   membuat `GET /api/v1/peta/titik` bebas PII sepenuhnya: tidak ada satu pun
   koordinat rumah yang menyeberang dari `astra_customers`. Titik pengiriman
   yang sungguhan hanya boleh muncul di telusur satu Nomor Mesin, yang memang
   sudah berpagar `piiLimiter` + `access_log`.

### Dua penyimpangan dari spesifikasi, keduanya disengaja

**Servis bukan kotak.** `docs/FUSION.md` 3.1 meminta symbol layer berbentuk
kotak lewat `map.addImage()`. `addImage()` belum pernah dipakai sekali pun di
proyek ini, dan hasilnya tidak bisa saya lihat di browser. Memperkenalkan API
baru yang tidak terverifikasi demi bentuk kotak bukan pertukaran yang sepadan.
Ketiganya circle layer, dibedakan lewat isian dan outline: KTP isian warna
dealer tanpa outline, Servis isian merah muda tetap dan lebih kecil, Kirim
isian kosong dengan outline kuning. Prinsip dua saluran tetap dipatuhi — warna
hanya berbicara soal dealer, tidak pernah soal golongan.

**Lingkaran KPI dipusatkan di pos/dealer terpilih**, bukan di titik KTP satu
mesin. Spesifikasi menempatkannya di layar telusur per Nomor Mesin; layar itu
belum ada. Yang dipakai sekarang menjawab pertanyaan yang memang bisa dijawab
hari ini ("sejauh apa 50 km dari pos ini?"). Selama ambangnya belum datang dari
server, lingkarannya TIDAK digambar sama sekali — lebih baik tidak ada daripada
lingkaran berjari-jari tebakan yang terlihat persis seperti yang sungguhan.

### Dua tes merah, dan keduanya kesalahan saya

**`page.test.js` menangkap tabrakan nama yang sungguhan.** Ada penjaga lama
yang memastikan dua nama lapisan milik fitur "Lingkaran Radius 3/5/7/10 km"
(dibuang total 2026-08-31) tidak pernah muncul lagi. Nama lapisan saya memuat
potongan nama itu, jadi penjaganya menyala. Penjaganya benar; nama saya yang
salah — lapisannya jadi `kpi-jarak-*`. Lalu penjaganya menyala LAGI, kali ini
karena komentar penjelasan yang saya tulis menyebut nama lamanya secara
harfiah: penjaganya memindai seluruh isi berkas, komentar ikut terbaca.
Komentarnya ditulis ulang tanpa menyebut nama itu.

**Tes saya sendiri premisnya keliru.** Saya menguji "poligon terlalu tipis
dilewati" memakai persegi panjang tipis (10 × 1e-7). Persegi panjang tipis
MEMENUHI kotak pembatasnya sendiri, jadi hampir semua titik acak justru sah.
Yang benar-benar menguji jalur "menyerah" adalah bentuk yang luasnya jauh lebih
kecil daripada kotak pembatasnya — segitiga diagonal pipih.

**Akibat yang harus dicatat:** uji mutasi putaran pertama dijalankan di atas
baseline yang sudah MERAH, jadi keempat hasil "tertangkap"-nya tidak bermakna —
mutasi apa pun tampak tertangkap kalau tesnya memang sudah gagal. Diulang
setelah hijau, lima mutasi, semuanya merah dengan benar. Pelajarannya: uji
mutasi wajib didahului pemeriksaan bahwa baseline-nya hijau.

### Angka

Data Agustus 2026: 10.373 baris (kelurahan × dealer), KTP **19.582** — persis
19.598 dikurangi 16 pelanggan berkelurahan tidak diketahui, yang memang tidak
bisa digambar di peta. Servis 1.291 (satu sisanya ada di baris tanpa
kelurahan itu). Kirim **0**: lapisannya akan kosong sampai ada produsen ping,
dan itu keadaan yang benar. 3.403 kelurahan, ketiga ribuannya punya padanan
poligon — jadi tidak ada titik yang diam-diam tidak tergambar.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Checkbox pilih-sumber + pencarian di panel Cakupan Sumber

### Kendalinya di LUAR bagian yang digambar ulang

Ini bukan penghematan, ini syarat supaya fiturnya bisa dipakai. Kalau seluruh
panel dibangun ulang tiap ketikan, kotak carinya ikut lahir kembali dan
**fokus beserta posisi kursornya hilang setiap huruf** — orang mengetik "sle"
dan hanya huruf pertama yang sampai. Jadi checkbox dan kotak cari duduk di
header panel, dan hanya `#cakupan-isi` yang digambar ulang.

Jawaban terakhir dari `/v1/cakupan-sumber` disimpan di `cakupanTerakhir`, jadi
mencentang checkbox tidak menembak lima permintaan baru ke server. Yang berubah
cara menggambarnya, bukan datanya.

### Yang ini memperbaiki keputusan saya sendiri

Sebelumnya saya sengaja TIDAK menggambar bar C · KTP, dengan alasan barnya akan
100% di setiap baris dan tidak membedakan apa pun. Alasannya masih benar, tapi
bentuknya salah: itu keputusan diam-diam saya atas nama pembaca. Sekarang KTP
jadi checkbox yang mati secara bawaan, dan begitu dinyalakan, alasannya ikut
tertulis di bawah daftar. Pembaca boleh tidak setuju dengan saya.

### Dua hal yang saya temukan tentang tesnya sendiri

**`page.test.js` mengumpulkan id dari template literal di dalam modul, bukan
cuma dari index.html.** Saya semula menghindari wadah id baru karena mengira
tesnya akan menyalak. Ternyata tidak — dan itu membalik keputusannya: wadah id
sendiri justru yang BENAR, karena dialah yang memungkinkan kendali tetap di
luar bagian yang digambar ulang.

**`fusion.js` ternyata bisa di-import di Node.** Itu berarti logika ini bisa
benar-benar diuji, bukan cuma diperiksa secara statis. Tesnya memasang
`document` tiruan seadanya (cukup untuk `getElementById`) lalu menjalankan
handler yang SUNGGUHAN — `toggleSumberCakupan()` dan `cariCakupan()` — bukan
salinan logikanya. Menguji salinan tidak menjaga apa pun; itu persis kegagalan
`test_halaman.js` versi lama yang dicatat di CLAUDE.md.

Satu tes yang layak disebut: pencarian harus mencocokkan **nama yang TAMPIL**,
bukan `r.name` mentah. Kalau memakai yang mentah, baris "Kota tidak diketahui"
dan "Luar cakupan (31.75)" tidak akan pernah bisa ditemukan — mereka tidak
punya `name`. Mutasi yang menggantinya jadi `r.name` tertangkap.

35/35 berkas tes lolos. Baseline diperiksa hijau LEBIH DULU, baru lima mutasi
dijalankan; semuanya merah dengan benar — checkbox diabaikan, penjaga "semua
centang lepas" dimatikan, pencarian tidak menyaring, pencarian memakai nama
mentah, dan pemotongan 25 dilonggarkan.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Telusur satu Nomor Mesin — panel PII

### Pintu masuknya kotak cari, dan itu akibat keputusan PII sebelumnya

`docs/FUSION.md` 3.4 menulis "drill-down dari peta atau tabel". Keduanya belum
mungkin hari ini, dan sebabnya keputusan saya sendiri: lapisan titik di peta
SENGAJA tidak membawa nomor mesin (lihat entri titik peta hari ini), justru
supaya tidak ada pengenal PII di data yang dikirim ke setiap browser. Jadi klik
titik tidak bisa menunjuk satu mesin, dan tidak ada tabel yang menampilkan nomor
mesin. Pintu masuk yang jujur karena itu kotak cari — di markup statis, bukan di
HTML yang digambar ulang, dengan alasan yang sama seperti kotak cari Cakupan
Sumber: kotak yang ikut dibangun ulang kehilangan fokus tiap ketikan.

### Panel sendiri, bukan panel yang sudah ada

Spesifikasi menyebut "panel geser yang sudah ada **sebagai polanya**". Itu
memang pola, bukan elemen: `#kelurahanDetailPanel` tinggal DI DALAM kotak peta
(`absolute` di `#map-shell`), sedangkan telusur ini hidup di halaman Confidence
Fusion. Jadi elemennya baru, polanya persis sama — `hidden` + `translate-x-full`
+ transisi transform, dibuka lewat `requestAnimationFrame`.

Saat ditutup, isinya DIKOSONGKAN, bukan cuma disembunyikan. Nama dan alamat
tidak ditinggal menggantung di DOM setelah orang selesai melihatnya.

### Penyimpangan: skematik, bukan peta mini

3.4 meminta peta mini. Peta sungguhan berarti instance MapLibre kedua di dalam
panel — komponen berat yang tidak bisa saya verifikasi di browser. Yang digambar
SVG skematik: KTP di pusat, lingkaran putus-putus = ambang KPI Jarak, garis ke
titik Servis dan Kirim, berskala sehingga titik di luar ambang tetap masuk
gambar. Ia menjawab pertanyaan yang sama ("di dalam atau di luar ambang?") tanpa
satu pun ubin peta. Karena tanpa latar peta arah tidak bisa dibaca sebagai
lokasi, kalimat itu ditulis di bawah gambarnya.

### Bug sungguhan yang ditemukan tesnya sendiri

`Number(null)` bernilai **0**, dan 0 itu finite. Penjaga yang saya tulis —
`Number.isFinite(Number(fusion.ktpLat))` — karena itu LOLOS untuk KTP yang tidak
punya koordinat, lalu posisi relatifnya dihitung terhadap garis khatulistiwa:
muncul jarak 879 km yang tampak masuk akal dan tidak akan tertangkap mata.
Diperbaiki dengan satu helper `angka()` yang mengembalikan NaN untuk
`null`/`undefined`/`''`. Mutasi yang mengembalikan bug ini tertangkap.

Ini juga alasan kalimat alasannya selalu menyebut ambang yang TERSIMPAN di baris
itu (`kpi_radius_m`), bukan setelan hari ini — kalau tidak, penjelasan bisa
bertentangan dengan golongan yang sedang dijelaskan.

### Satu cacat kecil yang ketahuan waktu memeriksa escaping

`esc(String(p.sentAt)).slice(0, 16)` — escape dulu, potong kemudian. Urutan itu
bisa memenggal entity di tengah (`&amp;` jadi `&am`) dan merusak markup. Dibalik:
potong dulu, escape belakangan.

**Tentang pemeriksa escaping saya sendiri:** ia sempat menandai dua field
"belum ter-escape" yang ternyata AMAN — satu kemunculan adalah syarat ternary
(tidak pernah jadi keluaran), satu lagi berada di dalam `esc(a || b || c)`
sehingga tidak cocok dengan pola `esc(<field>`. Penghitung substring memang
kasar. Yang menyelesaikannya membaca barisnya, bukan mempercayai alatnya —
dan justru pembacaan itu yang menemukan cacat urutan di atas.

36/36 berkas tes lolos; berkas alasannya sendiri 9/9. Baseline diperiksa hijau
LEBIH DULU, baru enam mutasi: penjaga angka dimatikan, ambang jadi eksklusif,
batas meter/km digeser, skala diagram abaikan titik terjauh, "gagal diukur"
disamakan dengan terukur, dan arah utara-selatan dibalik — semuanya merah.

**Caveat:** belum dilihat di browser. Khususnya panel geser dan diagram SVG-nya.

## [2026-09-17] "Terjadi kesalahan di server" — kolom ambigu, dan kenapa verifikasi saya melewatkannya

Dilaporkan pengguna: mengganti Kota, Dealer, atau Pos di halaman Confidence
Fusion menjawab galat server. Log menyebutnya jelas:
`column reference "dealer_code" is ambiguous`.

**Sebabnya.** `fusionRows()` meng-join `segment_rollup` dengan `villages` (punya
`city_code` DAN `village_code`) dan `dealers` (punya `dealer_code`), sedangkan
`fusionWhere()` menyebut ketiga kolom itu tanpa awalan tabel. Postgres menolak.
Diukur: ketiga saringan gagal, bukan cuma satu.

**Ini bukan cacat baru dari pekerjaan Pos.** `city_code`/`dealer_code` sudah
tanpa awalan sejak awal, jadi mengganti Kota atau Dealer sudah rusak sejak saya
menyatakan filter itu "beres" beberapa jam sebelumnya.

**Kenapa verifikasi saya melewatkannya — bagian yang paling perlu diingat.**
Waktu itu saya membuktikan perbaikan dealer dengan dua cara: `fusionTotals()`
dan SQL yang saya tulis sendiri. `fusionTotals()` membaca SATU tabel tanpa join,
dan SQL tulisan tangan saya juga. Keduanya bagian yang memang bekerja. Saya
menguji jalur yang benar dan tidak pernah menyentuh jalur yang rusak, lalu
melaporkan "0 → 1.032" seolah seluruh filter terbukti. Angkanya benar;
kesimpulannya terlalu luas.

**Perbaikannya sebuah aturan, bukan tambalan.** SEMUA query fusion sekarang
memakai alias `r`, dan SEMUA penyusun WHERE menyebut kolom dengan awalan `r.`
(termasuk konstanta saringan pos). Menambal per-tempat akan menyisakan kelas
cacat yang sama untuk join berikutnya.

**Tes regresinya harus menyentuh Postgres, dan itu inti masalahnya.**
37 berkas tes hijau sepanjang waktu, dan memang tidak bisa menangkapnya:
ambiguitas kolom tidak ada di logika murni. `test/fusion-filter-sql.test.js`
membuat database uji sendiri, menyemai dua kelurahan/dua dealer/satu pos, lalu
memanggil KEDELAPAN fungsi fusion dengan LIMA kombinasi saringan — dan memeriksa
angkanya, bukan sekadar "tidak melempar galat". Saringan yang diam-diam berhenti
menyaring jauh lebih sulit terlihat daripada galat SQL, karena angkanya tetap
tampil dan tetap masuk akal.

Uji mutasi (baseline diperiksa hijau lebih dulu): empat dari lima merah —
awalan `r.` hilang dari `city_code`, dari `dealer_code`, dari `village_code`,
dan saringan kota berhenti menyaring. Yang kelima, menghapus `r.` dari `period`,
**LOLOS — dan itu jujur**: hanya tabel rollup yang punya kolom `period`, jadi
tanpa awalan pun tidak ambigu. Mutasinya mandul, bukan tesnya yang buta. Awalan
`r.` di sana bersifat pencegahan kalau kelak ada join yang membawa `period`.

## [2026-09-17] Halaman Fusion jadi grid tanpa gulir, dan peta sungguhan menumpang di dalamnya

Dua permintaan pengguna yang ternyata **saling menyelesaikan**.

**Kendala yang menentukan segalanya.** `renderFusion()` menimpa seluruh isi
`#fusion-isi` dengan satu `innerHTML` besar setiap kali digambar ulang. Selama
itu masih begitu, menaruh peta sungguhan di dalamnya MUSTAHIL: perubahan filter
berikutnya akan mencabut elemen `#map` dari DOM dan mematikan instance
MapLibre-nya. Jadi permintaan "tata letak grid tanpa gulir" bukan pekerjaan
tambahan di atas permintaan peta — ia justru prasyaratnya.

Sekarang kerangka gridnya STATIS di `index.html` dengan slot bernama, dan
`renderFusion()` mengisi tiap slot satu per satu. Kerangkanya tidak pernah
disentuh. Efek samping yang kebetulan berharga: ini kelas bug yang sama dengan
kotak cari yang kehilangan fokus tiap ketikan — sekarang mustahil terjadi lagi
di halaman ini.

**Satu peta, dipindah-pindah — bukan dua.** `S.map` global dan hampir seluruh
modul peta bergantung padanya; instance kedua berarti dua sumber kebenaran untuk
lapisan, sorotan, dan lingkup yang sama. `pinjamPetaKeFusion()` memindahkan
elemen `#map` ke slot di halaman Fusion, `kembalikanPeta()` mengembalikannya
sebagai anak pertama `#map-shell`. Tiga hal yang harus benar, dan ketiganya
gagal diam-diam kalau keliru:

1. **Panel Opsi Peta tidak ikut** — dan itu gratis, bukan hasil menyembunyikan
   sesuatu: `#opsi-peta-panel` adalah SAUDARA `#map` di dalam `#map-shell`, bukan
   anaknya. Persis yang diminta: "hanya peta".
2. **Tingginya harus dipaksa.** `.map-container` memaku `height: calc(100vh -
   290px)` pada elemen `#map` SENDIRI, bukan mewarisinya dari induk. Dibawa apa
   adanya ke sel grid, peta itu melar melewati selnya dan merusak tuntutan
   "sekali lihat". Selektor `#map.di-fusion` (id + kelas) menang atas
   `.map-container`.
3. **Keluar dari layar penuh dulu.** Aturan `#map-shell.penuh #map` menargetkan
   `#map` sebagai KETURUNAN `#map-shell`; begitu ia pindah, aturan itu tidak
   berlaku dan petanya tampak rusak. Dan petanya WAJIB dikembalikan saat keluar
   dari tab Fusion — kalau tidak, tab Insight & Peta menampilkan kotak kosong
   tanpa satu pun pesan galat.

**Tata letaknya** mengikuti permintaan: baris 1 — Summary (3 KPI) · Tampilan
peta (2 kolom) · Golongan; baris 2 — Matriks Kota × Golongan (2 kolom) ·
Peringkat kota · Peringkat dealer. Golongan dan Venn digabung jadi SATU sel
dua mode (bawaan: Golongan final), dan Cakupan Sumber tidak lagi memakan sel
permanen — ia dimunculkan lewat tombol, karena ia alat pemeriksa sesekali,
bukan angka yang perlu terlihat terus-menerus.

**Catatan tentang cara saya memeriksa.** Pemeriksa statis buatan sendiri
menandai TIGA masalah di slice ini, dan ketiganya false positive: `wadah.innerHTML`
yang ternyata milik halaman Servis/Kirim, hitungan `col-span-2` yang ikut
menghitung `xl:col-span-2` di halaman lain, dan `panelBelum` yang disangka mati
padahal dipakai dua halaman. Ini pola yang berulang sepanjang sesi: penghitung
substring cepat ditulis tapi sering salah, dan yang menyelesaikannya selalu
membaca barisnya. Alat itu berguna untuk MENUNJUK tempat, tidak untuk memutuskan.

**Caveat:** belum dilihat di browser. Yang paling perlu diperiksa justru dua hal
yang tidak bisa saya uji dari sini — apakah gridnya benar-benar muat tanpa gulir
di 1366×768, dan apakah memindahkan elemen peta bolak-balik meninggalkan sisa
tampilan.

## [2026-09-17] Telusur satu mesin digambar di peta sungguhan

Penutup butir `docs/FUSION.md` 3.1: "saat pengguna membuka drill-down satu Nomor
Mesin, peta menggambar lingkaran radius KPI Jarak di sekitar titik KTP-nya, plus
garis penghubung ke titik Servis dan Kirim".

**Kenapa baru sekarang bisa.** Sampai halaman Fusion punya blok peta, panel
telusur dan peta hidup di dua halaman berbeda — menggambar di peta berarti
menyuruh orang berpindah tab untuk melihat alasan yang sedang dibacanya. Setelah
peta menumpang di grid halaman ini, keduanya ada di satu layar, dan fitur ini
jadi masuk akal. Urutan pengerjaannya kebetulan benar.

**Tentang PII, karena ini terlihat mirip dengan sesuatu yang saya TOLAK.**
Yang dulu ditolak: menaruh nomor mesin di lapisan titik massal, yang dikirim ke
setiap browser yang membuka peta. Yang dilakukan sekarang berbeda: koordinatnya
datang dari jawaban telusur yang sudah berpagar `piiLimiter` + `logCustomerAccess`,
hanya untuk SATU mesin, hanya saat seseorang sengaja membukanya. Tidak ada data
tambahan yang menyeberang — yang digambar adalah data yang sudah ada di tangan
orang itu.

**Lingkarannya terpisah dari lingkaran KPI milik pos/dealer.** Pusatnya berbeda
(titik KTP mesin itu, bukan pos), keduanya boleh tampil bersamaan, dan ambang
yang dipakai yang TERSIMPAN di baris mesin itu — sama seperti kalimat alasannya.
Kalau memakai setelan hari ini, lingkarannya bisa bertentangan dengan golongan
yang sedang dijelaskan.

Lapisannya ditambahkan PALING AKHIR di `addLayers()` supaya berada di atas
lapisan titik massal: yang ditelusuri satu orang, dan ia harus terlihat di antara
belasan ribu titik lain. Peta ikut bergeser ke mesinnya (`easeTo`), karena tanpa
itu orang harus mencari sendiri titik yang baru saja digambar. Jejaknya dihapus
saat panel ditutup DAN saat pencarian gagal — peta yang masih menunjukkan mesin
lama sementara panelnya bilang "tidak ditemukan" adalah dua pesan yang
bertentangan di layar yang sama.

**Celah di tes saya sendiri, ditemukan sebelum sempat jadi bug.** Tes awal
memeriksa bahwa garis berpangkal di KTP, tapi tidak pernah memeriksa UJUNGNYA.
Artinya kalau `lat` dan `lng` tertukar saat membangun fitur — kesalahan yang
sangat mudah terjadi karena GeoJSON memakai urutan `[lng, lat]` yang terbalik
dari kebiasaan — semua tes tetap hijau dan garisnya menunjuk tempat yang sama
sekali lain. Assertion ujung garis ditambahkan, dan mutasi yang menukar keduanya
memang tertangkap olehnya. Lima dari lima mutasi merah di atas baseline hijau.

**Catatan berulang tentang alat ukur saya.** Pemeriksa statis buatan sendiri
menandai satu masalah lagi di slice ini — "penghapusan jejak saat telusur gagal
tidak ada" — yang ternyata ada, cuma terdorong keluar dari jendela 400 karakter
regex saya oleh komentar. Itu false positive kelima sepanjang sesi ini. Alat itu
berguna untuk menunjuk tempat, tidak pernah untuk memutuskan.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Titik Servis jadi KOTAK — penyimpangan yang ditutup

Dua slice lalu saya memilih lingkaran merah muda dan mencatatnya sebagai
penyimpangan dari `docs/FUSION.md` 3.1, dengan alasan `map.addImage()` belum
pernah dipakai di proyek ini dan hasilnya tidak bisa saya lihat di browser.

**Yang berubah: alasan teknisnya hilang.** `addLayers()` ternyata dijalankan DI
DALAM `S.map.on('load', …)` (app.js) — jadi gaya peta sudah siap dan
`addImage()` aman dipanggil di sana. Kekhawatiran saya waktu itu tentang "kapan
boleh memanggilnya" terjawab dengan membaca satu baris, bukan dengan mencoba.

**Ikonnya dibangkitkan dari piksel, bukan berkas gambar.** Aturan proyek
melarang aset dari internet, dan menambah berkas biner ke repo untuk 12×12
piksel jelas berlebihan. `ikonKotak(sisi, isi, tepi)` di `fusion-points.js`
mengembalikan `{width, height, data}` — bentuk yang diterima `addImage()` apa
adanya. Tepi putih tipis disengaja, sama seperti titik penjualan: tanpa itu kotak
merah muda hilang di atas basemap satelit yang ramai.

**Satu jebakan yang cuma ada di lapisan ini.** Lapisan `symbol` secara bawaan
MEMBUANG ikon yang bertumpuk demi kerapian label. Di sini itu berarti dari ~1.300
titik servis hanya sebagian kecil yang tergambar — dan hasilnya terbaca sebagai
DATA HILANG, bukan sebagai setelan tampilan. `icon-allow-overlap` dan
`icon-ignore-placement` keduanya wajib. Lapisan `circle` tidak punya masalah ini,
jadi enam lapisan titik lainnya tidak perlu memikirkannya.

**Id lapisannya sengaja TIDAK berubah** (`servis-titik`), walaupun tipenya
berubah dari circle ke symbol: `LAYER_TITIK`, `redrawMap()`, dan pengikatan
sumbernya semua menyebut id itu. Mengganti id akan memutus ketiganya tanpa satu
pun galat — togglenya cuma berhenti bekerja.

**Yang bisa diuji, dan dua kegagalan diamnya.** Pembangkit pikselnya fungsi
murni, jadi diuji langsung. Dua cara ia bisa gagal tanpa melempar galat:
langkah indeks yang salah menghasilkan ikon acak-acakan, dan alfa nol
menghasilkan ikon yang TERDAFTAR DENGAN SUKSES dan tidak terlihat sama sekali.
Keduanya sekarang dijaga tes. Lima mutasi dijalankan di atas baseline yang
diperiksa hijau lebih dulu — alfa nol, tepi/isi tertukar, buffer kurang satu
kanal, langkah indeks salah, dan penjaga ukuran minimum dimatikan — semuanya
merah. 37/37 berkas tes lolos.

**Caveat:** belum dilihat di browser. Khususnya `icon-size` (0,25 → 0,75 menurut
zoom) yang saya tetapkan dengan perkiraan, bukan dengan melihat hasilnya.

## [2026-09-17] Saringan Karesidenan: diterjemahkan di layar, bukan dipindah ke server

Backend sama sekali tidak mengenal karesidenan — grep-nya kosong. Jadi ada dua
jalan: memindahkan peta `KARESIDENAN` ke server, atau membiarkan layar
menerjemahkannya jadi daftar kode kota.

**Dipilih yang kedua, dan alasannya bukan kemalasan.** Peta itu sekarang punya
SATU pemilik: `frontend/js/config.js`, tempat ia juga melahirkan
`ALLOWED_CITY_CODES`. Menyalinnya ke server berarti dua salinan pemetaan yang
sama, dan salinan ganda yang boleh menyimpang adalah kelas cacat yang sudah
berkali-kali muncul di proyek ini — dua kosakata kode dealer yang menghabiskan
empat perbaikan terpisah. Server tetap memvalidasi TIAP kode dengan regex `CITY`
dan membatasi panjang daftarnya, jadi daftar dari layar tidak pernah dipercaya
bulat-bulat. Polanya juga bukan pola baru: `/api/customers/browse` sudah lama
menerima `outlets` sebagai daftar dipisah koma dengan validasi per item.

**Kota eksplisit menang atas karesidenan.** Keduanya boleh menyala bersamaan —
kares memang mandiri dari kota/dealer/pos. Kota lebih sempit; mengirim keduanya
justru MELEBARKAN hasil, bukan mempersempitnya.

**Daftar kota harus dipasang di KETUJUH penyusun WHERE.** Saya sempat mengira
ada enam dan tercengang melihat tujuh — ternyata aritmetika saya yang lupa
`fusionByDealer`, bukan sisipan yang nyasar. Memasangnya di sebagian saja
menghasilkan halaman SETENGAH tersaring: angka ringkasan mengikuti karesidenan
sementara peringkat dan matriksnya tidak, tanpa satu pun galat. Tes database
sekarang memeriksa ketujuhnya satu per satu, plus satu sifat yang mudah
terlewat: daftar kota KOSONG harus berarti "tanpa saringan", bukan "saring
habis" — kalau tidak, halaman jadi kosong total tanpa sebab yang terlihat.

**Efek samping yang menutup lubang kejujuran lama.** Begitu karesidenan
didukung, pita kuning kehilangan satu-satunya produsennya dan `catatanAbaikan()`
jadi kode mati. Tapi memeriksanya memunculkan hal lain: `fusionFilter` SELALU
membuang batas bawah periode (rollup disimpan per satu bulan), dan sampai
sekarang itu cuma tertulis di komentar kode. Orang memilih Juni–Agustus,
mendapat Agustus saja, dan tidak ada satu kalimat pun yang mengatakannya.
Mekanismenya tidak dibuang — dialihkan untuk melaporkan hal yang memang masih
disembunyikan. Pita hanya muncul kalau rentangnya benar-benar diciutkan; pita
yang muncul tanpa sebab justru melatih orang mengabaikannya.

Lima mutasi merah di atas baseline hijau, termasuk dua yang menjaga aturan di
atas: "Kota menang atas karesidenan" dan "pita tidak muncul kalau dari = sampai".
Tes database hijau dengan delapan kombinasi saringan.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Mode Live/wallboard, dan satu regresi yang saya timbulkan sendiri

Tombol LIVE memutar filter Kota tiap 3,5 detik, termasuk kembali ke "Semua"
(`docs/FUSION.md` 3.5). Dealer ikut direset tiap perpindahan — itu didapat GRATIS
dari aturan eksklusivitas di `setScope()`, bukan ditulis ulang.

**Strukturnya meniru yang sudah ada, perilakunya tidak.** Dua mode live yang ada
(`livePerforma`, `liveWilayah`) cuma menggulir piksel tiap 40 ms dan tidak
menyentuh jaringan. Yang ini memindahkan filter, dan tiap perpindahan menembak
LIMA permintaan ke server. Karena itu ada `sibukLive`: satu ketukan dilewati
kalau langkah sebelumnya belum dijawab. Tanpa itu, server yang lambat membuat
jawaban tiba tidak berurutan dan layar menampilkan kota yang BUKAN kota yang
sedang ditunjuk dropdown.

`force: true` pada `setScope()` juga wajib: tanpanya fungsi itu bersifat toggle,
dan menyetel kota yang sama dua kali justru mematikannya.

Penjaga "panel tersembunyi" yang diwajibkan 3.5 diterjemahkan jadi: berhenti
begitu keluar dari tab Fusion, dicantol di `switchTab()`. Padanannya persis
`closePerformaFull()` yang sudah ada.

**Tombolnya di kepala halaman, bukan sidebar.** Spesifikasi menaruhnya di
sidebar; tata letak grid yang diminta tim tidak punya sidebar.

### Regresi yang saya timbulkan, dan kenapa tambalannya saya tolak

Versi pertama meng-`import` `syncFilterBar` dari `filter-bar.js`. Itu menarik
`combobox.js`, yang memanggil `document.addEventListener` SAAT MODUL DIMUAT —
dan langsung mematahkan `test/fusion-cakupan.test.js`, yang memang menguji
`fusion.js` di Node dengan `document` tiruan seadanya. Delapan tes merah.

Godaannya melebarkan tiruannya (tambah `addEventListener: () => {}`). Ditolak:
itu membuat tes Cakupan Sumber bergantung pada rantai impor yang tidak ada
hubungannya dengan yang diujinya, dan impor baru apa pun di masa depan akan
mematahkannya lagi. Yang diperbaiki penyebabnya — `syncFilterBar` dipanggil
lewat `window`, mengikuti konvensi yang SUDAH ADA di proyek ini: `setScope()`
memanggil `window.syncHeatmapModeButtons` dan `window.syncGroupControls` dengan
alasan yang sama persis.

Satu jebakan lanjutan yang nyaris lolos: `syncFilterBar` ternyata **belum
terdaftar** di HANDLERS — ia diimpor app.js dan dipanggil sekali di sana, tapi
tidak pernah dipasang ke `window`. Memanggilnya lewat `window` tanpa
mendaftarkannya akan melempar TypeError tiap 3,5 detik. Sekarang terdaftar.

Tiga mutasi merah di atas baseline hijau (nilai kosong tidak dianggap "ALL",
putaran tidak melingkar, daftar kosong tanpa cadangan). 37/37 berkas tes lolos;
tes ber-`document`-tiruan kembali 8/8.

**Caveat:** belum dilihat di browser. Khususnya apakah 3,5 detik terasa pas, dan
apakah 15 langkah putaran (Semua + 14 kota) terlalu panjang untuk wallboard.

## [2026-09-17] Halaman Import jadi tiga panel, dan checklist yang membaca DATA bukan LOG

Ternyata kedua panel yang diminta sudah ada — "Periode Tersimpan" dan "Riwayat
Impor" bertumpuk di kolom ketiga. Jadi pekerjaannya memecah tumpukan itu jadi
kiri dan kanan, lalu menambah checklist tiga jenis data. Bukan membangun dua
panel baru.

**Empat kolom, bukan tiga.** Wizard 4 tahap mengambil dua kolom; menyempitkannya
jadi sepertiga demi kerapian akan merusak bagian yang selama ini sudah bekerja.

### Checklist dibaca dari tabel datanya, bukan dari riwayat impor

Ini keputusan pokoknya, dan bukan teoretis. Diukur pada data yang ada: periode
**2026-09 punya catatan impor penjualan ber-hasil "ok"** (18 Agustus), lalu
catatan **"hapus"** sebelas hari kemudian. Tabel `sales` tidak punya satu baris
pun untuk bulan itu. Checklist yang dibaca dari log akan mencentang bulan itu
sebagai punya data penjualan — pernyataan yang salah, dan salah dengan cara yang
tidak kelihatan salah.

Log bercerita apa yang pernah TERJADI; panel ini harus menjawab apa yang SEKARANG
tersimpan. `periodDataSummary()` karena itu menghitung dari `sales`,
`customer_ktp`, dan `service_visit` langsung. Diverifikasi: 2026-08 → KTP 19.598,
Servis 186.471; 2026-09 tidak muncul sama sekali, persis seperti seharusnya.

Periodenya **gabungan** dari ketiga sumber, bukan cuma dari `sales`: satu bulan
bisa sudah punya Data KTP tapi belum punya penjualan, dan bulan seperti itu harus
tetap terdaftar.

### Tiga keadaan, bukan dua

`ada` / `kosong` / `tak-diketahui`. Yang terakhir muncul kalau database PII tidak
tersedia — hitungannya `null`, BUKAN nol. Menyamakannya dengan "kosong" membuat
layar berkata data tidak ada padahal yang benar adalah kita tidak bisa
memeriksanya, dan akibatnya nyata: orang bisa mengimpor ulang sebulan penuh
karena mengira datanya hilang. Mengikuti konvensi `if (!db) return null` yang
sudah dipakai `customersInVillage()`.

Ringkasannya juga tidak mencampur: "1 dari 1 jenis data tersimpan · 2 tidak bisa
diperiksa", bukan "1 dari 3" — pecahan yang penyebutnya memuat hal yang tidak
pernah diperiksa itu menyesatkan.

### Batasan yang disampaikan, bukan diakali

`delivery_ping` **tidak punya kolom periode sama sekali**. Data Pengiriman karena
itu tidak bisa diatribusikan ke bulan mana pun tanpa mengarang, dan sengaja tidak
ikut di checklist. Menebaknya dari `sent_at` akan menghasilkan angka yang terlihat
resmi tanpa dasar.

### Cacat yang saya timbulkan sendiri, dan cara menutupnya

`import.js` memakai `checklistPeriode()` dan `ringkasChecklist()` tapi saya tidak
pernah menambahkan impornya — kelas cacat yang sama untuk kesekian kalinya di
sesi ini, dan `node --check` memang tidak menangkapnya. Yang menutupnya bukan
pembacaan mata melainkan **probe impor runtime**: memuat modulnya di Node dengan
`document` tiruan. Itu memberi jawaban tegas (termuat / gagal), bukan dugaan.

Catatan berulang: pemeriksa statis buatan sendiri kembali menandai satu "masalah"
yang ternyata ambang hitungan saya yang salah — `checklistPeriode(` memang cuma
muncul sekali, karena baris impor menulis namanya tanpa tanda kurung. Sudah
ketujuh kalinya pola ini terjadi sepanjang sesi.

38/38 berkas tes lolos. Empat mutasi merah di atas baseline hijau, termasuk yang
menciutkan "tidak bisa diperiksa" jadi "kosong" dan yang memasukkannya ke penyebut
ringkasan.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Flyout "Import Data": keputusan lama yang nyaris saya balik

Saya menemukan pola flyout sudah diduplikasi dua kali (Master dan Data), nyaris
identik, dan langsung berniat menyatukannya jadi satu helper sebelum menambah
yang ketiga. Duplikasi yang boleh menyimpang memang kelas cacat yang berulang
kali muncul di sesi ini.

**Tapi kode itu sudah memuat keputusan eksplisit yang menolaknya.** Komentar di
atas `openDataMenu()`: *"Sengaja SALINAN pola Master di bawah, bukan abstraksi
bersama: keduanya cuma tiga baris logika, dan menyatukannya berarti satu fungsi
yang harus tahu dua panel, dua tombol, dan dua daftar tab."* CLAUDE.md melarang
membalik keputusan arsitektur diam-diam, jadi rencana refactor saya dibatalkan
dan saya mengikuti konvensinya: salinan ketiga yang disengaja, dengan alasannya
ditulis ulang di tempatnya.

Dan ternyata salinan ketiga ini justru **memperkuat** argumen aslinya. Master dan
Data berpindah TAB; ketiga bagian Import ada di SATU halaman, jadi opsinya
menggulir, bukan mengganti tab. Abstraksi bersama harus menampung perbedaan itu
dan akan jadi lebih panjang daripada tiga salinan tiga baris.

**Satu asimetri yang saya laporkan, bukan saya perbaiki sendiri:** menu Data
tidak punya listener hover — hanya Master yang punya. Permintaannya "mengikuti
pola menu Master", jadi Import dapat hover. Menambahkan hover ke menu Data akan
mengubah perilaku menu ketiga yang tidak diminta siapa pun.

`switchTab('import')` dipanggil SEBELUM `scrollIntoView`: bagiannya tidak punya
tinggi selama halamannya masih `hidden`, dan menggulir ke elemen tersembunyi
tidak melakukan apa pun — hasilnya akan terlihat seperti menu yang rusak.

**Keterbatasan yang disengaja dan perlu diketahui:** tombol "Import Data" tetap
membuka halamannya waktu diklik, jadi panelnya HANYA muncul saat hover. Artinya
pengguna layar sentuh tidak punya jalan ke dropdown itu — ketiga bagiannya masih
bisa dicapai dengan menggulir halaman biasa, tapi jalan pintasnya tidak ada.

38/38 berkas tes lolos. Diverifikasi juga dengan probe impor runtime `tables.js`:
flyout ini memasang listener `document` saat modul dimuat, dan kesalahan di situ
mematikan navigasi tanpa tertangkap pemeriksaan statis mana pun.

**Belum dikerjakan dari permintaan yang sama:** tombol unggah Data KTP/Servis.
Kontraknya sudah diketahui — `importSumber` menerima multipart dengan field
`period` (wajib, lolos regex PERIOD) dan berkas .xlsx/.xlsm/.csv/.txt, bentuk
yang sama persis dengan `uploadImport()` yang sudah ada.

**Caveat:** belum dilihat di browser, termasuk jeda hover 150 ms yang saya salin
dari Master tanpa menguji rasanya.

## [2026-09-17] Tombol unggah KTP/Servis — dan ReferenceError yang mematikan seluruh halaman

### Alur terpisah, bukan lewat wizard 4 tahap

Panel hasil tahap 3 itu **khusus penjualan**: "Baris dibaca", "Tidak cocok",
"Pos baru". `runSourceImport()` mengembalikan bentuk yang berbeda — `rowsRead`,
`rowsUsed`, `status`, `unmatched[]`, `unmatchedNames`. Mendorong KTP/Servis lewat
panel yang sama akan menampilkan field penjualan dengan nilai kosong: terlihat
resmi, dan salah. Jadi blok unggahnya berdiri sendiri, dengan ringkasan yang
memakai field yang benar-benar dikembalikan server — dibaca dari sumbernya, bukan
ditebak.

`ringkasHasilSumber()` menegakkan satu aturan proyek: baris yang tidak cocok
JANGAN dibuang diam-diam. Selisih dibaca-vs-terpakai dihitung dan ditandai, jadi
impor yang membuang separuh berkasnya tidak lewat sebagai "berhasil" begitu saja.

Bulannya diambil dari pemilih di tahap 1, yang TERSEMBUNYI begitu wizard berpindah
tahap. Nilainya tetap ada, tapi orang tidak melihatnya — jadi blok ini menuliskan
bulan tujuannya sendiri. Mengunggah ke bulan yang tidak terlihat adalah cara
paling mudah memasukkan data ke periode yang salah.

### Cacat yang jauh lebih penting daripada fiturnya

Probe impor runtime menemukan `app.js` gagal dievaluasi:
**`bukaBagianImport is not defined`** — dari slice SEBELUMNYA, yang sudah
ter-commit dan ter-push. Namanya didaftarkan di HANDLERS tapi tidak pernah
di-import dari tables.js. Karena `Object.assign(window, HANDLERS)` dievaluasi saat
modul dimuat, itu bukan satu tombol yang mati melainkan SELURUH halaman.

Tiga hal yang membuatnya lolos, dan ketiganya pantas dicatat:

1. **38 berkas tes hijau sepanjang waktu.** `page.test.js` memeriksa dua arah —
   handler yang dipanggil markup harus terdaftar, dan nama terdaftar harus
   diekspor SUATU modul. Keduanya lolos. Yang tidak pernah diperiksa: apakah
   app.js sendiri menariknya.
2. **Pemeriksa statis saya sendiri memberi lolos palsu.** Saya menulis
   `a.includes('bukaBagianImport')` atas seluruh isi app.js, dan itu benar —
   karena baris HANDLERS memuat namanya. Saya menyimpulkan "diimpor" dari bukti
   yang tidak membuktikan apa pun.
3. **Yang menemukannya probe runtime**, bukan pembacaan. Untuk kelas cacat ini,
   memuat modulnya memberi jawaban tegas; menghitung substring tidak.

### Penjaganya, dan buktinya

`test/handlers-terikat.test.js`, dua lapis: statis (tiap nama HANDLERS wajib
punya binding impor/deklarasi di app.js) dan runtime (app.js harus selesai
dievaluasi tanpa "is not defined").

Dibuktikan dengan mutasi — dan mutasinya sempat SKIP lebih dulu karena jangkar
dua-baris saya memakai `\n` sementara berkasnya CRLF. Diulang dengan jangkar satu
baris yang diambil dari berkas: **tertangkap**, dan pesannya menyebut nama yang
menggantung. Sekalian diuji hal yang sebenarnya jadi pertanyaan: `page.test.js`
**TETAP HIJAU** terhadap cacat yang sama. Celahnya nyata, bukan dugaan.

39/39 berkas tes lolos. Empat mutasi lain (ringkasan hasil impor sumber) juga
merah di atas baseline hijau.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Filter SAMA di seluruh halaman — membalik keputusan 2026-08-29

Permintaan langsung tim: memilih Kota di Insight & Peta lalu membuka Confidence
Fusion harus memberi Kota yang sama.

Ini **membalik** entri [2026-08-29] "Nilai filter di objek per halaman". Yang lama
tidak dihapus — alasannya waktu itu juga permintaan tim ("tiap halaman punya
filter sendiri"), jadi yang berubah PREFERENSI, bukan temuan teknis.

**Yang TIDAK ikut berubah, dan itu inti keputusan lama:** nilainya tetap di `S`,
bukan di `<select>`. Sifat "filters.js bebas DOM dan bisa diuji tanpa browser"
datang dari *disimpan di objek*, bukan dari *terpisah per halaman*. Jadi
membalikkan pemisahannya tidak mengorbankan apa pun yang dulu dimenangkan.

Caranya sengaja **satu objek yang dirujuk tujuh slot**, bukan menulis ulang
`pageFilters()`. Seluruh pemanggil — `setScope`, `activeRows`, `syncFilterBar`,
`fusionFilter` — terus bekerja apa adanya, tanpa satu pun call site berubah.

`test/filters.test.js` bagian 4 dulu bernama "TERPISAH PER HALAMAN" dan seluruh
isinya menuduh kebocoran antar halaman. Bagian itu **dibalik**, bukan dihapus:
sekarang ia menjaga aturan baru supaya filter tidak diam-diam kembali terpisah.
Tes yang dibiarkan menjaga aturan yang sudah mati lebih berbahaya daripada tidak
ada tes sama sekali.

**Konsekuensi yang harus diingat:** halaman Data Konsumen dulu sengaja tanpa batas
periode. Sekarang ia ikut periode yang aktif seperti halaman lain.

## [2026-09-17] Dua subhalaman Data yang selama ini kosong, dan hapus per jenis

**Kenapa kosong:** `renderServiceTable()` dan `renderDeliveryTable()` hanya menulis
panel "belum dibuat". Bukan rusak — memang belum pernah dikerjakan, padahal
datanya sudah masuk sejak lama (186.471 baris servis).

Keduanya sekarang membaca rute berhalaman baru. **Dua-duanya rute PII** dan lewat
pagar yang sama dengan `/customers*`: `piiLimiter` lalu `logCustomerAccess`.
Servis memuat alamat; Pengiriman memuat titik GPS rumah, nama kurir, dan foto
bukti — `photo_url` sengaja TIDAK ikut dikembalikan, karena daftar tidak perlu
menampilkan foto rumah orang untuk menjawab "ping mana saja yang masuk".

Diverifikasi atas data nyata: 186.471 baris servis, 100 per halaman, offset
999.999 dijepit ke 186.400 (sisa 71 baris). Tabel Pengiriman KOSONG dan itu
dikatakan di layar — rutenya ada, produsennya belum.

Status pencocokan wilayah ditampilkan apa adanya. Baris contoh pertama saja sudah
`resolveStatus: unmatched`, kota "KOTA PALEMBANG" — di luar cakupan proyek.
Menyembunyikan kolom itu akan membuat daftar tampak lebih rapi daripada datanya.

**Hapus per jenis.** Checklist menampilkan tiga jenis terpisah, jadi orang berhak
membatalkan satu unggahan tanpa menyentuh dua lainnya. Konfirmasinya mengetik
ulang periodenya — disiplin yang sama dengan hapus periode penuh, dan ditegakkan
di server juga, bukan cuma di layar.

**`kirim` DITOLAK, bukan didiamkan:** `delivery_ping` tidak punya kolom periode,
jadi "hapus Pengiriman bulan X" tidak bisa dijawab dengan benar. Menebaknya dari
`sent_at` akan membuang ping yang kebetulan terkirim bulan itu untuk motor yang
dibeli bulan lain — salah, dan tidak bisa dibatalkan. Tombolnya karena itu tidak
pernah dirender untuk Pengiriman; tombol yang selalu tampil lalu menolak waktu
ditekan cuma melatih orang mengabaikannya.

Sesudah baris sumbernya hilang, penggolongan dihitung ulang. Gagal menghitung
ulang TIDAK membatalkan penghapusan (datanya memang sudah hilang) tapi dilaporkan
apa adanya.

**Batas verifikasi yang saya sebut terus terang:** jalur SUKSES penghapusan tidak
saya uji, karena satu-satunya cara membuktikannya adalah benar-benar menghapus
19.598 baris KTP sungguhan. Yang diuji ketiga penolakannya — `kirim`, jenis tak
dikenal, dan periode tanpa data — lalu dipastikan data KTP tetap utuh 19.598.

**Temuan sampingan yang sengaja TIDAK saya perbaiki diam-diam:** `deletePeriod()`
(hapus periode penuh) hanya membuang `sales`, `unmatched`, dan `customers` — Data
KTP dan Servis bulan itu tetap tinggal, jadi checklist tetap mencentangnya sesudah
"hapus periode". Memperbesar daya rusak satu rute yang sudah ada adalah keputusan
tersendiri; dicatat di ROADMAP, bukan diam-diam dilebarkan.

> **Ditindaklanjuti 2026-09-17 atas permintaan tim** — lihat entri
> "Hapus periode benar-benar menghapus" di bawah.

## [2026-09-17] Hapus periode benar-benar menghapus

Tindak lanjut temuan di atas, sekarang dengan izin eksplisit.

`deletePeriod()` dulu membuang `sales`, `unmatched`, dan `customers` saja. Dua
akibatnya nyata: bulan yang "sudah dihapus" tetap dicentang checklist Periode
Tersimpan karena Data KTP dan Servisnya masih tinggal, dan bulan yang cuma punya
Data KTP **tidak bisa dihapus sama sekali** — fungsinya menolak di baris pertama
karena tidak menemukan baris penjualan.

Sekarang ia membuang delapan tabel: `sales`, `unmatched`, `segment_rollup`,
`source_overlap` (database utama) dan `customers`, `customer_ktp`,
`service_visit`, `customer_fusion` (database PII). Kedelapannya diperiksa dulu
punya kolom `period` — satu saja tidak punya, rutenya akan mati di tengah jalan
dan meninggalkan periode yang terhapus separuh.

Hasil penggolongan ikut dibuang, bukan dihitung ulang. Ia DITURUNKAN dari baris
yang barusan hilang; membiarkannya berarti dashboard menampilkan angka untuk bulan
yang datanya sudah tidak ada — angka yang tidak bisa ditelusuri ke satu baris pun.

Penolakannya dipindah: yang ditolak sekarang periode yang tidak punya data APA PUN,
bukan yang kebetulan tidak punya penjualan.

**Batas verifikasi:** jalur sukses tidak diuji, karena membuktikannya berarti
menghapus data Agustus 2026 sungguhan. Yang diuji penolakannya, lalu dipastikan
keempat tabel utama tetap utuh (10.019 / 19.598 / 186.471 / 11.090).

## [2026-09-17] Tabel Lokasi Service: "Dekat/Jauh" TIDAK menggantikan status pencocokan

Permintaannya: ganti istilah "match/unmatch" jadi "dekat/jauh", plus KPI Jarak
khusus halaman itu.

**Menggantinya begitu saja akan berbohong.** `resolve_status` menjawab "alamat
baris ini berhasil dikenali jadi kelurahan mana" — `unmatched` berarti alamatnya
tidak dikenali, BUKAN lokasinya jauh. Dua pertanyaan yang berbeda.

Jadi keduanya ada, terpisah:

- Kolom **Alamat cocok** — istilah mesinnya diterjemahkan (`ok` → "Cocok",
  `alias` → "Cocok (alias)", `fuzzy` → "Mirip", `unmatched` → "Tidak dikenal").
  Informasinya utuh untuk seluruh 186.471 baris.
- Kolom **Jarak** — jarak sungguhan kelurahan KTP → kelurahan servis, dinilai
  terhadap KPI yang bisa diubah di halaman itu.

**Angka yang membuat keputusan ini penting:** dari 187.774 baris servis, cuma
**2.606** punya pasangan Data KTP lewat nomor mesin, dan **1.994** punya kelurahan
di kedua sisi — sekitar **1%**. Kalau "Dekat/Jauh" menggantikan kolom lama, 99%
tabel jadi kosong dan informasi yang berlaku untuk semua baris ikut hilang.
Baris tanpa pasangan ditulis **"tidak terukur"**, bukan "Jauh": memaksanya jadi
"Jauh" menciptakan kesimpulan yang tidak pernah diukur siapa pun. Halaman pertama
membuktikannya — 1 dari 100 baris terukur.

**KPI-nya sengaja TERPISAH** dari ambang di `app_config` yang dipakai mesin
penggolongan. Yang di halaman ini alat lihat-lihat: mengubahnya tidak menghitung
ulang golongan siapa pun dan tidak tersimpan. Kalau ia menulis ke setelan yang
sama, menggeser angka di sini diam-diam akan mengubah arti seluruh dashboard.

Jaraknya dihitung di JS memakai `distanceMeters` dari `backend/core/geo.js` —
modul yang sama dengan mesin penggolongan, jadi angka di tabel ini dan angka di
Confidence Fusion lahir dari rumus yang sama persis. Tidak bisa lewat SQL karena
koordinat kelurahan ada di database utama sedangkan servis/KTP di database PII.

**Dua cacat yang saya buat sendiri di jalan ke sini**, keduanya ditemukan alat,
bukan mata: (1) `village_code` jadi ambigu begitu tabelnya di-join ke
`customer_ktp` — versi pertama saya menambal klausa WHERE yang sudah jadi dengan
regex, yang salah karena klausanya memuat literal `ESCAPE` dan pola `LIKE`;
diperbaiki dengan memberi awalan `s.` sejak dibangun. (2) Komentar SQL di dalam
template literal saya memuat backtick, yang menutup template itu lebih awal dan
membuat SELURUH `repository.js` gagal di-parse.

39/39 berkas tes lolos. `panelBelum()` jadi kode mati begitu kedua panel "belum
dibuat" hilang, dan ikut dibuang.

**Caveat:** belum dilihat di browser.

## [2026-09-17] Cloudflare quick tunnel sebagai pengganti SEMENTARA Tailscale Funnel

**Konteks:** Dashboard perlu dibuka ke internet untuk demo, mendesak. Keputusan
resmi proyek adalah Tailscale Funnel (lihat ROADMAP entri "Siap diakses dari luar
untuk pitch", 2026-08-17), dan `ops/akses-luar-nyala.bat` sudah ditulis untuk itu.
Kenyataannya di laptop ini Tailscale **tidak terpasang sama sekali**, dan
memasangnya menuntut dua langkah yang hanya bisa dilakukan pemilik akun lewat
browser: mendaftar/login, lalu mengaktifkan Funnel di halaman admin tailnet.
**Keputusan:** Untuk sementara dipakai Cloudflare quick tunnel
(`cloudflared tunnel --url http://localhost:3000`), dengan skrip
`ops/akses-luar-cloudflare-nyala.bat` dan `ops/akses-luar-cloudflare-mati.bat`.
Keputusan Tailscale Funnel TIDAK dibatalkan — skrip lamanya tetap ada.
**Alasan:** Quick tunnel tidak butuh akun sama sekali, jadi jaraknya dari "belum
ada apa-apa" ke "ada link https yang bisa dibuka orang" cuma satu perintah.
**Alternatif yang ditolak:** (a) Menunggu pemasangan Tailscale — ditolak karena
mendesak dan dua langkahnya butuh pengguna, bukan saya. (b) Port forwarding di
router — ditolak, tidak memberi HTTPS dan membuka laptop ke pemindai internet.
**Konsekuensi:** Link `trycloudflare.com` **acak dan berganti setiap kali
dinyalakan ulang**, jadi tidak bisa ditulis di undangan rapat dan harus dikirim
ulang tiap sesi. Tanpa jaminan uptime dari Cloudflare. Selama menyala, siapa pun
di internet sampai ke halaman login dan yang melindungi hanya sandi tim yang
dipakai bersama — karena itu kedua skrip memuat peringatan "nyalakan sebelum,
matikan sesudah". Kalau akses luar nanti jadi permanen, kembali ke Tailscale
Funnel (link tetap) atau tunnel bernama Cloudflare, dan `COOKIE_SECURE` dinaikkan
ke `1`.

**Dua angka salah yang ikut diperbaiki di jalan ini:**
`ops/akses-luar-nyala.bat` memeriksa port **3100** padahal `.env` memakai **3000**,
dan `ops/start-all.bat` memakai **PGPORT 5433** padahal PostgreSQL di laptop ini
mendengar di **5432**. Keduanya tidak akan pernah cocok. Yang belum dirapikan dan
dicatat sebagai utang: `start-all.bat` masih mengasumsikan PostgreSQL dijalankan
`pg_ctl` dari `%DATA_DIR%\pgdata`, padahal yang hidup adalah layanan Windows
`postgresql-x64-17` dengan folder datanya sendiri — blok `pg_ctl` di berkas itu
akan gagal di mesin ini.

## [2026-09-17] Flyout Import dibuka dengan KLIK — membalik "tombolnya langsung membuka halaman"

**Konteks:** `#nav-import` memanggil `switchTab('import')` waktu diklik, dan flyout
berisi tiga bagiannya (Periode Tersimpan, Proses Impor, Riwayat Impor) HANYA terbuka
lewat `mouseenter`. Di layar sentuh tidak ada `mouseenter` sama sekali. Menunya tidak
melempar galat, tidak terlihat rusak — ia cuma tidak pernah muncul, dan satu-satunya
jalan ke ketiga bagian itu adalah menggulir halaman Import sampai ketemu.
**Keputusan:** Tombolnya memanggil `toggleImportMenu()`, persis pola `toggleMasterMenu`
dan `toggleDataMenu`. Ketiga opsi di dalam flyout yang membawa masuk ke halamannya.
**Alasan:** Ini satu-satunya dari tiga flyout navbar yang tidak bisa dipakai tanpa
kursor. Menyamakan polanya menghapus kekecualian itu sekaligus.
**Alternatif yang ditolak:** (a) Menambah area sentuh terpisah pada ikon caret sambil
mempertahankan `switchTab` di badan tombol — ditolak, dua target sentuh berdempetan di
satu tombol sempit lebih mudah salah tekan daripada menolong. (b) Membuka flyout saat
fokus keyboard — ditolak, tidak menyelesaikan masalah layar sentuh sama sekali.
**Konsekuensi:** Sampai ke halaman Import sekarang dua ketukan, bukan satu. Itu harga
yang ditukar dengan menu yang bisa dipakai sama sekali. Dijaga `test/page.test.js`,
yang memeriksa KETIGA flyout sekaligus supaya tidak ada yang diam-diam turun jadi
hover-only lagi; dua mutasi (Import dan Data) membuktikan penjaganya bisa merah.

## [2026-09-17] `delivery_ping.period` = periode PEMBELIAN — membalik "Pengiriman tidak bisa dihapus per bulan"

**Konteks:** `deleteSourcePeriod()` menolak `kirim` dengan alasan yang benar:
`delivery_ping` tidak punya kolom periode, dan menebaknya dari `sent_at` akan membuang
ping yang kebetulan tiba di bulan itu untuk motor yang dibeli bulan lain. Akibatnya
"hapus periode" juga tidak pernah menyentuh ping, dan bulan yang sudah dihapus masih
meninggalkan titik GPS rumah pelanggannya.
**Keputusan:** Kolom `period VARCHAR(7)` boleh NULL, berisi periode PEMBELIAN motor
(periode Data KTP-nya). Diisi dari `period` yang dikirim sistem lapangan kalau ada;
kalau tidak, `MIN(period)` dari `customer_ktp` lewat nomor mesin; kalau mesinnya belum
dikenal, NULL dan pingnya tetap disimpan. Tidak pernah diturunkan dari `sent_at`. Hapus
per jenis dan hapus periode kini ikut membuang ping periode itu; ping ber-period NULL
tidak tersentuh keduanya dan tidak dimuat saringan periode yang aktif.
**Alasan:** Arti bulan yang dipakai seluruh dashboard adalah bulan pembelian. Bulan
kedatangan ping tidak punya hubungan dengan pelanggan mana pun di bulan itu.
**Alternatif yang ditolak:** (a) Turunkan dari `sent_at` — ditolak, persis cacat yang
membuat penolakan lama benar. (b) Tolak ping bernomor mesin tak dikenal — ditolak,
itu satu-satunya bukti koordinat rumah yang pernah lewat dan tidak datang dua kali.
(c) Isi NULL dengan periode terdekat — ditolak, mengarang.
**Konsekuensi:** Tanpa penjalan migrasi, kolomnya ditambahkan lewat `ALTER TABLE ...
ADD COLUMN IF NOT EXISTS` di `customers-schema.sql`; `runSchema` menjalankannya tiap
server menyala, jadi database yang sudah ada ikut mendapatkannya. `SCHEMA_VERSION`
sengaja tidak dinaikkan — perubahannya idempoten dan aditif. Pengiriman BELUM masuk
checklist Periode Tersimpan: tanpa produsen ping setiap bulan akan terbaca "3 dari 4
jenis data tersimpan", dan tombol hapusnya toh cuma muncul kalau datanya ada.
Ditambahkan begitu ping pertama masuk. Dijaga `test/delivery-ping-period.test.js`,
termasuk migrasi pada tabel bentuk lama.

## [2026-09-18] Hover di titik peta KTP/Servis/Pengiriman: agregat saja, bukan data per orang

**Konteks:** Permintaan tim: mengarahkan kursor ke titik KTP/Servis/Pengiriman di peta
menampilkan info pelanggan — nama, nomor mesin, golongan, data KTP, riwayat servis,
riwayat pengiriman. Diminta secara harfiah sebagai data SATU ORANG per titik.
**Keputusan:** Dibuat lebih sempit dari yang diminta. Tooltip-nya menampilkan AGREGAT
per titik — nama dealer, nama kelurahan, dan jumlah KTP/Servis/Pengiriman di bucket
(kelurahan, dealer) itu — bukan identitas satu orang mana pun.
**Alasan, tiga hal, ketiganya keamanan/privasi bukan selera:**
1. Satu titik MEWAKILI SEKIAN pelanggan yang disebar ACAK di dalam kelurahannya
   (docs/FUSION.md 2.3) — posisinya tidak berarti apa-apa sebagai lokasi. Titik-titik
   ini bahkan tidak membawa nomor mesin sama sekali, disengaja (lihat komentar
   `#telusur-mesin` di index.html). Menampilkan nama satu orang di posisi yang acak
   akan dibaca seolah itu alamat sungguhannya — salah yang berbahaya.
2. Rute PII (`/v1/mesin/:engine`) dibatasi `piiLimiter` 30/menit. Hover bergerak lewat
   ribuan titik dalam hitungan detik; memicu rute itu per hover akan menembak batas
   itu dalam satu gerakan mouse yang tidak disengaja.
3. Aturan proyek: tiap akses PII wajib tercatat `access_log`. Mencatat gerakan mouse
   yang lewat begitu saja mencemari log yang seharusnya jadi jejak audit sungguhan.
**Alternatif yang ditolak:** (a) Hover memicu pencarian PII per-titik seperti Telusur
Nomor Mesin — ditolak, tiga alasan di atas. (b) Klik (bukan hover) untuk memicu
pencarian PII — juga ditolak untuk sesi ini: titik-titik itu tidak membawa nomor mesin
sama sekali, jadi "klik untuk melihat satu orang" tidak bisa dijalankan tanpa mengubah
arsitektur scatter-titik yang sengaja anonim.
**Konsekuensi:** Fitur "Telusur Nomor Mesin" (index.html `#telusur-mesin`) tetap
satu-satunya jalan sah melihat data satu orang — sengaja butuh KETIKAN nomor mesin,
bukan sekadar arahan kursor, dan sudah lewat `piiLimiter` + `access_log`. Golongan
(segment breakdown) juga TIDAK ada di tooltip — itu butuh agregasi per-segmen baru di
backend yang tidak dikerjakan sesi ini (lihat ROADMAP "Utang 2026-09-18"). Kalau tim
tetap menginginkan versi penuh setelah memahami risikonya, itu keputusan eksplisit
terpisah yang belum diambil, dan mengambilnya berarti memikirkan ulang arsitektur
titik yang sengaja anonim ini dulu — bukan cuma mengubah tooltipnya.

## [2026-09-18] Matriks/Peringkat Kota/Peringkat Dealer: sorot baris yang cocok, bukan saring jadi satu baris

**Konteks:** Sejak filter disatukan (2026-09-17), memilih Kares/Kota/Dealer membuat
`fetchMatriks()`/`fetchPeringkat()` menyaring server-side dan MENYISAKAN SATU BARIS di
ketiga blok ini — kehilangan konteks (di mana posisi kota/dealer itu dibanding yang
lain) tepat saat orang paling butuh perbandingan itu.
**Keputusan:** `fetchMatriks()`/`fetchPeringkat()` sekarang selalu diminta dengan
PERIODE SAJA (`fSemua = { periode: f.periode }`) — server selalu mengembalikan baris
LENGKAP. Baris yang cocok dengan filter Kota/Kares/Dealer yang aktif disorot (latar
amber, kelas `fx-sorot`) dan di-scroll otomatis ke pandangan lewat
`element.scrollIntoView({ block: 'nearest' })`, dihitung ulang dari state filter tiap
render (bukan disimpan sebagai flag terpisah) — jadi otomatis bertahan sampai filter
diganti/dihapus tanpa state tambahan yang bisa tidak sinkron.
**Alasan:** Melihat SATU dealer sekaligus tahu peringkatnya dibanding yang lain adalah
kebutuhan yang lebih umum daripada melihat satu baris terisolasi.
**Alternatif yang ditolak:** Menyaring TAPI menambah baris "peringkat kamu: #12 dari
49" di luar tabel — ditolak, dua sumber tampilan (tabel tersaring + teks ringkasan)
untuk fakta yang sama, salah satunya bisa menyimpang.
**Konsekuensi WAJIB, bukan pilihan:** batas 25 baris di `daftarPeringkat()` DIHAPUS
seluruhnya. Kalau tidak, baris yang seharusnya disorot bisa jatuh di luar 25 teratas
dan TIDAK PERNAH tergambar — bertentangan langsung dengan tujuan fitur ini.
`matriks()` juga tidak lagi memotong/mengurutkan sendiri; pembungkus
`overflow-y-auto`/`max-height:230px` miliknya dibuang karena `#fx-matriks` (index.html)
sudah punya `overflow-y-auto` sendiri — dua scrollbox bersarang cuma memotong ruang
yang sudah ada (permintaan terpisah tim, "jangan dibatasi 10 baris").
**Bug yang lahir dari perubahan ini, sudah diperbaiki (lihat commit `46c8233`):**
percobaan pertama membuang field `pos` dari `fusionFilter()` (filters.js) langsung
untuk permintaan "hapus filter Pos khusus Confidence Fusion" — ikut mematikan
saringan Pos untuk titik tiga sumber di peta Sales Analytics, yang memakai fungsi
yang sama dan tidak pernah diminta berubah. Pelajarannya: fungsi bersama yang
dipakai lebih dari satu halaman tidak boleh diubah untuk kebutuhan SATU halaman
saja — pembuangannya dipindah ke `renderFusion()` sendiri, satu-satunya pemanggil
yang benar-benar perlu membuangnya.

## [2026-09-18, sore] Info pelanggan di titik peta JADI dibuat — pemicunya yang menyelesaikan keberatannya

**MENGGANTIKAN** entri "[2026-09-18] Hover di titik peta KTP/Servis/Pengiriman:
agregat saja, bukan data per orang" di atas. Entri itu TIDAK dihapus — ia mencatat
alasan yang saat itu benar, dan yang berubah bukan alasannya melainkan bentuk
pemicunya.

**Konteks:** Pagi itu saya mempersempit permintaan tim jadi tooltip agregat, dengan
tiga keberatan: (1) posisi titik acak akan dibaca sebagai alamat rumah, (2) hover
menembak `piiLimiter` (30/menit) dalam hitungan detik, (3) `access_log` tercemar
gerakan mouse yang tidak disengaja. Tim menegaskan ulang permintaannya dan sekaligus
menentukan pemicunya sendiri: "bukan saat sekali lewat, melainkan misal jika bertahan
3 detik atau saat klik".

**Keputusan:** Dibuat penuh, dua tingkat.
- *lewat begitu saja* → tooltip agregat (dealer, kelurahan, jumlah tiga sumber).
  Seluruh isinya sudah ada di browser; nol permintaan ke server.
- *klik atau diam 3 detik* → daftar pelanggan kantong (kelurahan, dealer) itu: nama,
  nomor mesin, golongan, jejak servis/kirim. Satu baris → riwayat lengkapnya lewat
  `isiTelusur()` yang sudah dipakai Telusur Nomor Mesin.

**Alasan:** Pemicu yang ditentukan tim menyelesaikan keberatan (2) dan (3) secara
langsung — satu perbuatan yang disengaja = satu permintaan = satu baris log, bukan
satu per gerakan mouse. Keberatan (1) diselesaikan BENTUK panelnya: yang ditampilkan
daftar orang di kelurahan+dealer itu, bukan pengakuan tahu siapa yang tinggal di
koordinat yang diklik. Koordinat itu memang bukan alamat siapa-siapa, dan panelnya
tidak berpura-pura sebaliknya.

**Yang TIDAK berubah, dan ini pokoknya:** titik peta tetap anonim. Muatan peta
melintasi seluruh wilayah cakupan sekaligus — menaruh nomor mesin di sana sama saja
menaruh seluruh basis data konsumen di browser. Titik cuma membawa kelurahan +
dealer; identitas selalu diminta terpisah, satu kantong per permintaan, lewat rute
ber-pagar `/v1/kelurahan/:village/pelanggan` (`piiLimiter` + `logCustomerAccess`,
`village` sebagai parameter path supaya tidak mungkin dihilangkan, batas keras 200).

**Alternatif yang ditolak:** (a) Menaruh `engine_no` di properti fitur peta supaya
klik langsung tahu satu orang — ditolak, itu persis vektor penyedotan yang dicegah
arsitektur ini. (b) Hover biasa memicu rute PII — ditolak, alasan (2) dan (3) di atas
masih berlaku penuh untuk pemicu itu. (c) Pewaktu dikunci ke fitur titik, bukan ke
kantong — ditolak setelah dipikir: satu kantong digambar sebagai banyak titik acak,
jadi hitungan mundur akan mulai dari nol tiap gerakan kursor dan pemicunya tidak akan
pernah menyala.

**Konsekuensi:** `kunciBucket()` (map.js) jadi aturan "masih di kantong yang sama?"
dan diuji terpisah. Pewaktu dibatalkan di `mouseleave`, `movestart`, dan `zoomstart`.
Kantong yang sedang dibuka disimpan sebagai PERTANYAANNYA, bukan jawabannya — barisnya
PII, dan "kembali ke daftar" mengambil ulang supaya aksesnya tercatat lagi.
Dijaga `test/fusion-village-customers.test.js` dan penjaga rute PII baru di
`test/hardening.test.js`.

## [2026-09-18, sore] CSS hasil bangun adalah titik kegagalan senyap, dan sekarang dijaga tes

**Konteks:** Halaman Confidence Fusion hancur total di browser tim — kartu menumpuk,
peta menciut. Sebabnya bukan tata letaknya: `frontend/css/app.css` adalah hasil
`npm run css`, sengaja di luar git, dan tidak dibangun ulang setelah `index.html`
ditulis ulang. Enam kelas penempatan tidak ada di CSS yang disajikan, jadi tiap blok
jatuh ke aliran otomatis. **Seluruh 47 berkas tes hijau** sementara halamannya tidak
bisa dibaca sama sekali.

**Keputusan:** `test/css-terbangun.test.js` mengumpulkan kelas PENEMPATAN
(`col/row-start/span`, `grid-cols/rows`, `gap`) dari `index.html` dan seluruh modul
`frontend/js`, lalu memastikan selektornya ada di `app.css` yang terbangun.

**Alasan:** Kelas yang hilang tidak menimbulkan error, tidak membuat tes merah, dan
tidak meninggalkan gejala apa pun di sisi kode — cuma layar yang berantakan, yang
baru ketahuan kalau ada manusia membukanya. Kelas kegagalan seperti itu justru yang
paling butuh penjaga otomatis.

**Alternatif yang ditolak:** (a) Membandingkan waktu ubah `app.css` dengan
`index.html` — ditolak, mtime berubah sendiri saat `git checkout` dan penjaganya akan
merah tanpa sebab lalu dimatikan orang. (b) Memeriksa SEMUA kelas Tailwind — ditolak,
ribut oleh nilai arbitrer (`text-[11px]`) dan kelas komponen buatan sendiri
(`fx-mode`); penjaga yang berisik tidak menjaga apa pun. (c) Memasukkan `app.css` ke
git — ditolak, hasil bangun di git selalu berakhir konflik dan basi.

**Konsekuensi:** Lingkupnya sengaja sempit — kelas warna yang hilang membuat halaman
jelek, kelas penempatan yang hilang membuat halaman tidak terbaca. Titik di-escape di
CSS (`gap-1.5` → `.gap-1\.5`, `xl:col-span-2` → `.xl\:col-span-2`), dan pencocokan
yang lupa itu memberi false negative — saya sendiri tertipu persis di situ waktu
mendiagnosis, jadi jebakannya ditulis di komentar berkasnya.

## [2026-09-19] Halaman Data Konsumen membaca `customer_ktp`, bukan `customers`

**Konteks:** Tim bertanya apakah halaman "Data Konsumen · berdasarkan KTP" merujuk
data penjualan atau data KTP. Jawabannya: **data penjualan**. `browseCustomers()`
membaca tabel `customers` — PII turunan impor PENJUALAN — sejak halaman itu dibuat.
Namanya menyebut KTP, isinya bukan. Keduanya mirip (19.051 vs 19.598 baris pada
Agustus 2026) sehingga tidak ada yang curiga dari layar.

**Keputusan:** Sumbernya dipindah ke `customer_ktp`.

**Konsekuensi yang IKUT berubah, semuanya wajar dari pindah tabel:**
- Nomor mesin jadi tersedia dan dapat kolom sendiri — `customers` tidak pernah
  menyimpannya. Itu kunci ke Telusur Nomor Mesin, jadi barisnya kini bisa ditelusuri.
- Penyaring Pos hilang, penyaring Dealer muncul. `customer_ktp` punya `dealer_code`
  langsung; halaman lama terpaksa menerjemahkan satu dealer jadi daftar pos miliknya.
  Data KTP memang tidak mencatat pos mana yang melayani.
- Kota dan provinsi disaring lewat `city_code` sendiri, bukan awalan kode kelurahan.
  Ini perbaikan: baris yang alamatnya gagal dicocokkan (`village_code` NULL) tetap
  terhitung di kotanya — dan baris seperti itu justru yang paling perlu dilihat.
- Kode dealer diterjemahkan legacy → turunan nama lewat query KEDUA ke database
  utama, bukan join: kedua tabel ada di database berbeda dan aturan proyek memang
  memisahkannya. Sekali per halaman, bukan per baris.

**Alternatif yang ditolak:** (a) Menampilkan kode numerik apa adanya di kolom Dealer
— ditolak, layar memakai kode turunan nama di mana-mana dan titiknya akan kehilangan
warna. (b) Menyatukan `customersInVillage()` sekalian — ditolak untuk sesi ini:
fungsi itu melayani panel kelurahan di peta, dan menyatukannya bagian dari keputusan
lebih besar soal menghapus jalur penjualan yang masih menunggu tim.

**Konsekuensi yang belum selesai:** dua pintu ke "data konsumen" kini menunjuk dua
tabel berbeda. Dicatat di ROADMAP sebagai utang terbuka, dan tesnya mengisi kedua
tabel berdampingan supaya keadaan itu tidak berubah diam-diam.

## [2026-09-19] Penjaga "nama dipakai tapi tidak di-import"

**Konteks:** Halaman Lokasi Service dan Lokasi Delivery kosong berbulan-bulan.
Sebabnya satu impor yang hilang: `switchTab()` memanggil `hentikanLiveFusion()`
tanpa mengimpornya, jadi tiap pindah ke halaman non-Fusion melempar ReferenceError
tepat sebelum baris yang menggambar isi halaman. Judulnya tetap tampil, isinya tidak
pernah diminta, dan 47 berkas tes tetap hijau.

**Keputusan:** `page.test.js` langkah 2b menandai tiap pemanggilan `nama()` yang
diekspor modul LAIN tapi tidak di-import dan tidak dideklarasikan di berkas itu.

**Alasan:** Langkah 2 yang sudah ada memeriksa "import menunjuk ekspor yang benar-benar
ada". Arah sebaliknya tidak diperiksa siapa pun, dan justru itu yang menggigit —
ReferenceError di tengah fungsi tidak menggagalkan apa pun yang bisa dilihat tes.

**Alternatif yang ditolak:** Memakai parser JavaScript sungguhan — ditolak,
ketergantungan baru untuk masalah yang bisa diselesaikan dengan aturan sempit:
hanya nama yang diekspor modul lain, dan nama seperti itu pasti bukan variabel lokal
yang kebetulan sama.

**Konsekuensi:** Komentar dan atribut `onclick="..."` dibuang sebelum pemindaian.
Yang pertama karena proyek ini sering menyebut fungsi modul lain sebagai rujukan di
komentar; yang kedua karena nama di markup diselesaikan lewat `window` saat diklik
dan memang TIDAK boleh di-import (akan membuat lingkaran modul) — pendaftarannya
sudah dijaga pemeriksaan HANDLERS terpisah.

## [2026-09-20] Template Data KTP menggantikan template penjualan: satu berkas masuk per bulan

**Konteks:** Dua impor bulanan untuk kejadian yang sama — impor penjualan (menulis
`sales`) dan impor Data KTP (menulis `customer_ktp`). Tim menunjuk bahwa template KTP
adalah versi lengkap dari template penjualan, dan meminta fokus pada TEMPLATE-nya,
bukan pada isi berkas yang kebetulan sedang termuat.

**Buktinya, diperiksa pada data sungguhan sebelum satu baris kode ditulis:** ke-78 kode
unik di `customer_ktp.dealer_code` identik dengan 78 kode di `sales.outlet_code` dan
`outlets.outlet_code`. Kolom wilayah keduanya sama (kel/kec/kodekota). Template KTP
juga membawa nomor mesin, nomor rangka, dan tanggal mohon — yang tidak ada di template
penjualan. Yang HANYA ada di template penjualan: nama dan alamat POS (kolom 8-9).

**Keputusan:** Impor Data KTP menurunkan dan menulis `sales`
(`GROUP BY village_code, dealer_code`), dan impor penjualan dipensiunkan dari web.

**Alasan:** `sales` cuma butuh empat kolom — (period, village_code, outlet_code,
quantity). Semuanya ada di baris KTP yang sudah diselesaikan. Meminta orang mengunggah
dua berkas untuk kejadian yang sama adalah biaya tanpa imbalan, dan berkas kedua itu
bahkan lebih miskin.

**Alternatif yang ditolak:** (a) Jalan berdampingan dulu lalu bandingkan sebulan — tim
memilih langsung ganti. (b) Membaca balik `customer_ktp` untuk menghitung agregatnya —
ditolak, barisnya sudah ada di memori dan kedua tabel di database berbeda, jadi
membaca balik menambah perjalanan tanpa menambah kebenaran. (c) Membiarkan impor
bulanan tetap membuat pos baru otomatis — ditolak, master pos pindah ke Master Pos
Dealer sepenuhnya; itu yang menutup sumber pos ganda dari tebakan `resolveGroups()`.

**Konsekuensi:**
- `sales.outlet_code` ber-FOREIGN KEY ke `outlets`, jadi kode pos yang belum terdaftar
  WAJIB diperiksa sebelum penulisan. Tanpa itu, satu kode baru menggagalkan impor lewat
  pesan Postgres yang tidak berarti bagi pengguna non-IT — dan baris PII sudah terlanjur
  masuk, jadi keadaannya setengah jadi.
- Angka Agustus bergeser (19.051 → 19.582 unit, sebaran per pos ±1.919) karena kedua
  berkas yang saat ini termuat bukan ekspor dari kumpulan baris yang sama. Ke depan
  hanya ada satu berkas.
- Tahap 1 wizard (pemilih bulan) TIDAK ikut dibongkar: alur unggah Data KTP membacanya.
- `backend/core/aggregate.js` TETAP — `scripts/import-dealer-pos-rings.js` masih
  memakai `COLUMN` darinya.
- CLI `npm run import` masih memakai template lama; dicatat sebagai utang terbuka di
  ROADMAP, bukan dibiarkan tanpa disebut.

## [2026-09-20, putaran kedua] Satu titik peta = satu orang, tanpa menaruh PII di muatan peta

**MENGGANTIKAN** dua entri sebelumnya soal hover titik (2026-09-18 "agregat saja" dan
2026-09-18 sore "klik/3 detik"). Keduanya tidak dihapus — masing-masing mencatat
alasan yang saat itu benar, dan yang berubah bentuk pertanyaannya.

**Konteks:** Tim menunjuk kesalahan konsep. Hover titik menampilkan ringkasan
KELURAHAN ("4 KTP, 0 Servis, 0 Pengiriman"), padahal tiap titik mewakili satu orang.
Kalau satu desa punya tiga titik, ketiganya harus menampilkan tiga orang berbeda.

**Ketegangannya:** muatan peta melintasi seluruh wilayah cakupan sekaligus. Menaruh
nomor mesin di properti fitur berarti seluruh basis data konsumen ada di browser
begitu halaman dibuka — persis vektor penyedotan yang dicegah arsitektur ini.

**Keputusan:** tiap fitur titik membawa NOMOR URUT-nya di dalam kantong
(`idx`, 0..n-1) dan tidak lebih. Identitas diminta terpisah lewat
`/v1/kelurahan/:village/pelanggan` yang sudah ber-`piiLimiter` + `logCustomerAccess`,
satu kantong per permintaan, hasilnya di-cache per (kelurahan, dealer, periode).

**Dua tingkat, dan jedanya bukan hiasan:** tooltip biru (ringkasan kelurahan) menyala
seketika karena isinya sudah ada di browser; kartu putih (orang di titik itu) menyusul
sesudah 350 ms karena ia memanggil rute PII. Tanpa jeda itu, menyeret kursor melintasi
30 kelurahan menembakkan 30 permintaan dan menghabiskan pembatas 30/menit dalam satu
gerakan — fiturnya mematikan dirinya sendiri. Cache membuat titik ke-2 sampai ke-40 di
desa yang sama muncul tanpa permintaan baru.

**Aturan yang paling penting:** `orangDiTitik()` MENOLAK MENEBAK. Lapisan Servis hanya
menggambar orang yang punya servis, jadi daftarnya disaring dulu menurut jenis
lapisan; dan kalau jumlahnya tidak cocok dengan `idx`, fungsinya mengembalikan null.
Titik lahir dari `source_overlap` sedangkan daftarnya dari `customer_fusion` — walau
keduanya ditulis perhitungan yang sama, menampilkan nama orang yang SALAH jauh lebih
buruk daripada tidak menampilkan nama. Saat itu terjadi, tooltip kelurahan yang biru
dibiarkan: keadaan antara yang jujur, bukan kartu kosong yang terlihat rusak.

**Alternatif yang ditolak:** (a) Menaruh `engine_no` di properti fitur — ditolak,
alasan di atas. (b) Hover tanpa jeda — ditolak, pembatas laju. (c) Menjepit `idx` ke
baris terakhir saat di luar jangkauan — ditolak, itu persis cara menampilkan orang
yang salah tanpa satu pun gejala.

**Konsekuensi:** `kunciBucket()` sekarang membedakan TIAP TITIK (idx ikut), bukan cuma
kantong — dulu menggeser satu titik ke tetangganya menampilkan orang yang lama. Kartu
putih (`.float-tooltip.kartu-orang`) sengaja beda warna dari tooltip biru: warnanya
yang membedakan "ini satu orang" dari "ini sekian orang". Dijaga uji mutasi lima
kerusakan di `test/map-titik-fusi-tooltip.test.js`.

## [2026-09-20, putaran kedua] Heatmap relatif memakai unit mutlak saat filter dealer/pos

**Konteks:** Tim melaporkan dan menganalisis sendiri: pada mode "Per Peringkat
Relatif", saat filter DEALER aktif, kelurahan dengan penjualan sangat sedikit justru
tampil paling gelap. Saat filter KOTA saja hasilnya benar.

**Sebabnya:** `contributionsForRows()` menghitung % terhadap total KOTA **dari baris
yang sudah tersaring**. Satu dealer dengan 1 unit di kota yang — bagi dealer itu —
juga cuma 1 unit menghasilkan kontribusi 100%. Filter kota tidak kena karena
penyebutnya sama untuk semua kelurahan yang tampil.

**Keputusan:** saat mode relatif DAN ada filter dealer/pos, peringkatnya dihitung dari
unit MUTLAK per kelurahan (`unitsForRows()`, pembantu murni baru di sales-stats.js).
Tanpa filter dealer/pos, kontribusi % TETAP dipakai.

**Alasan tidak menggantinya di semua keadaan:** kontribusi % dipilih sengaja pada
2026-08-30 supaya kelurahan kecil yang dominan di kotanya sendiri tidak tenggelam di
bawah kelurahan bervolume besar dari kota lain. Itu masih benar saat membandingkan
lintas kota. Yang merusaknya cuma penyebut yang ikut menyempit bersama filternya.

**Alternatif yang ditolak:** Mengganti seluruh mode relatif ke unit mutlak — ditolak,
membatalkan keputusan 2026-08-30 tanpa alasan untuk keadaan yang memang sudah benar.
Mode 'fixed' juga tidak ikut: intervalnya memang didefinisikan atas kontribusi %, dan
"sama di mana pun" justru satu-satunya sifat yang membuatnya berguna.

**Konsekuensi:** `paintChoropleth()` mengembalikan `satuan`, dan legendanya MENYEBUT
satuan itu — tanpa itu angka "12" berarti "12% kontribusi" di satu keadaan dan "12
unit" di keadaan lain, di kotak yang bentuknya persis sama.

## [2026-10-09] Server review di VPS: Caddy + sslip.io, ufw sebagai pelindung port 3100

**Konteks:** Tim perlu mereview UI dan fitur dari jauh, sedangkan laptop tidak bisa
menyala terus. Ini server **review**, bukan go-live; go-live kemungkinan di server
Astra.

**Keputusan:**
- **Hostinger VPS KVM 1 (4 GB)**, bukan hosting statis (Vercel). Frontend butuh
  `/api` sungguhan, dan `offline-html` tertinggal 13 fungsi API (seluruh fitur
  FUSION). Memperbaikinya butuh berjam-jam, dan hasilnya tetap tanpa login.
  RAM 4 GB karena impor `Dealer & POS` memuncak di 2,7 GB.
- **Caddy + sslip.io** untuk HTTPS tanpa membeli domain. User cukup membuka link dan
  memasukkan sandi; tidak perlu VPN atau aplikasi tambahan, karena penggunanya non-IT.
- **ufw adalah kontrol keamanan, bukan pelengkap.** `index.js` bind ke `0.0.0.0` (untuk
  akses LAN di laptop). Di VPS, yang menutup port 3100 dari internet cuma ufw.
- **Semua data ikut, termasuk `astra_customers`.** Impor dan ekspor tetap lewat web;
  pemiliknya memutuskan ini aman untuk pemakaian internal. Pengamannya: HTTPS, satu
  sandi bersama ≥16 karakter yang diketik pemiliknya sendiri lewat `ssh -t` (tidak
  pernah lewat chat), pembatas login yang sudah ada, dan `piiLimiter` + `access_log`
  yang sudah ada.
- **`konsumen.json` tidak ikut ke VPS.** Berkas lama berisi PII di luar
  `astra_customers` dan sudah tidak dipakai frontend.
- **Tanpa Docker atau CI.** Satu aplikasi di satu server dengan deploy sesekali;
  `atlas-deploy` (git pull → npm ci → restart → cek) sudah cukup.

**Alternatif yang ditolak:**
- Oracle Always Free: gagal di verifikasi kartu Mandiri.
- Google Cloud: kredit Free Trial sudah kedaluwarsa, dan e2-micro gratisan cuma 1 GB
  di region AS.
- Tailscale: aman, tapi setiap reviewer harus memasang aplikasinya.
- Allowlist IP: reviewer bekerja remote dari IP yang berubah-ubah.

**Konsekuensi:** Mulai 2026-10-09 VPS adalah sumber data utama. Backup harian masih di
disk VPS yang sama; menyalinnya keluar tercatat di ROADMAP sebagai utang.

## [2026-10-10] Satuan analisis pindah dari kelurahan ke kecamatan

**Konteks:** User meminta analisis hanya sampai kecamatan, di seluruh aplikasi: warna
peta, tabel, rasio jangkauan, fusion, dan daftar konsumen. Lapisan batas desa diminta
tetap ada sebagai referensi, bukan dihapus.

**Keputusan:**
- **Data tetap disimpan per kelurahan; yang naik ke kecamatan cara membacanya.** Impor
  dan pencocokan tiga tingkat tetap sampai kelurahan (kualitas data masukan). Tabel
  `sales`, `segment_rollup`, `source_overlap`, dan `customer_*` tidak berubah. Semua
  pembacaan untuk analisis dijumlahkan per `district_code`.
- **Poligon kecamatan = materialized view `district_shapes`**, diturunkan dari
  `villages`, bukan tabel sendiri. Dengan begitu tidak ada dua sumber batas yang bisa
  menyimpang. Disegarkan oleh seed-boundaries, seed-regions, dan `coverage.rebuild()`
  penuh. Hitung ulang satu outlet tidak menyegarkan view (~5 detik), karena batas tidak
  berubah waktu pin digeser.
- **Lubang sliver ditutup, enclave dipertahankan.** ST_Union kelurahan menyisakan 29.823
  lubang karena tepi kelurahan tidak berimpit. Lubang tidak terlihat sebagai garis,
  tapi jadi bintik begitu diwarnai. Buffer ±5 m masih menyisakan 1.407 lubang, jadi
  aturannya diganti: lubang dipertahankan hanya kalau titik di dalamnya jatuh di
  kelurahan kecamatan lain. Hasilnya tinggal 38 lubang, semuanya enclave sah (Pancur,
  Mlonggo, dll.). Tumpang tindih >1 ha tetap 51, sama dengan data sumber; penutupan
  tidak menambah satu pun. `kecamatan.geojson` turun dari 3 MB ke 0,6 MB.
- **Rasio jangkauan per kecamatan:** luas(kecamatan ∩ lingkaran) ÷ luas(kecamatan).
  Kunci tabel `coverage` jadi `district_code`; tabel lama dibuang otomatis oleh
  schema.sql karena isinya turunan. Asumsinya ikut berubah: dari "konsumen merata di
  dalam kelurahannya" menjadi "merata di dalam kecamatannya". Ini lebih kasar, dan
  memang itu yang diminta (opsi "rasio tetap per desa, dijumlahkan berbobot unit"
  ditolak user). Hasil 5 km di data 2026-10-10: 18,9% penjualan dalam jangkauan.
- **PII per kecamatan** (`/api/customers?district=`, `/v1/kecamatan/:district/pelanggan`).
  Ini keputusan user, dan aturan wajib di CLAUDE.md ikut diubah. Satu permintaan kini
  bisa memuat 10–15× lebih banyak orang. Batasnya (500 / 200) sengaja TIDAK dinaikkan.
  Sebagai gantinya server mengirim `total`, dan layar menulis "N dari M".
  `piiLimiter` + `access_log` tetap dipakai; kolom `access_log.village_code` dipakai
  untuk kode kecamatan, karena kolom itu sejak awal "subjek" bebas.
- **Titik peta tetap disebar di poligon DESA** (keputusan user, supaya sebarannya
  lebih aktual). Tooltip dan kantongnya menyebut kecamatan, tanpa nama desa. Daftar
  konsumen tetap menyebut desa tiap orang: yang berhenti di kecamatan adalah
  analisisnya, bukan keterangan orangnya.
- **Jarak KTP–servis di `fuseEngine` tetap memakai titik tengah desa.** Itu pengukuran
  masukan; memakai titik tengah kecamatan akan menggeser golongan semua orang. Yang
  tampil hanya hasilnya per kecamatan. **Belum dikonfirmasi user.**

**Alternatif yang ditolak:**
- Tabel `districts` berisi poligon sendiri: dua sumber batas yang bisa menyimpang.
- Buffer ±N m untuk menutup sliver: tidak cukup (1.407 lubang tersisa di 5 m) dan
  menggeser luas sampai 0,2%.
- Menyebar titik di poligon kecamatan: lebih konsisten, tapi user memilih sebaran
  per desa.

**Konsekuensi:**
- Satu titik → satu orang kini butuh kantong kecamatan yang **tidak terpotong**. Kalau
  kantong (kecamatan+dealer) melewati 200 baris, kartu orang tidak muncul dan hanya
  tooltip agregat yang tampil, karena menebak urutan berarti nama yang salah.
- Tab "Master Kelurahan" jadi "Master Kecamatan". Kunci halaman `kelurahan` dan id
  elemen `kelurahanDetail*` sengaja tidak diganti.

## [2026-10-11] Filter Kota/Karesidenan memilih KUMPULAN DEALER, bukan lokasi pelanggan; filter berjenjang dua arah

**Konteks:** sampai kemarin Kota dan Karesidenan menyaring menurut kecamatan tempat
penjualan terjadi (`district.cityCode`). Permintaan tim: filter itu harus menampilkan
kinerja KELOMPOK DEALER yang terdaftar di wilayah tersebut, seluruh penjualannya, juga
yang pelanggannya tinggal di kota/karesidenan lain. Dua konsep dibedakan: *wilayah asal
dealer* (menentukan dealer mana yang masuk) dan *wilayah lokasi penjualan* (di mana
pelanggannya sebenarnya berada). Filter Dealer dan Pos tidak berubah.

**Keputusan:**
- **Kota asal dealer disimpan:** kolom `dealers.city_code` (kode BPS bertitik), diisi
  `scripts/import-dealer-pos-rings.js` dari kolom "Kabupaten" sheet Dealer di Excel
  Dealer & POS. Dipilih dibanding menurunkannya dari koordinat (cuma 55 dari 78 dealer
  punya koordinat) atau dari kota pembeli terbanyak (hanya perkiraan; sudah ditolak
  2026-09-17 karena dominasinya 42–94%). Dealer yang kotanya tidak terbaca TIDAK masuk
  filter Kota/Kares mana pun, dan importer melaporkan jumlah dan namanya.
- **Filter berjenjang, dua arah** — kares → kota → dealer → pos. Memilih yang kecil
  mengisi yang besar (pilih pos → dealer, kota, kares terisi). Memilih yang besar
  mempersempit: dealer/pos yang tidak cocok dilepas, dan dropdown di bawahnya hanya
  menawarkan yang cocok (`scopeOptions()` di `filters.js`). Membuka ("Semua") satu
  tingkat membuka semua tingkat di bawahnya. Ini MEMBALIKKAN keputusan 2026-08-31
  (kota/dealer/pos eksklusif) dan 2026-08-30 (kares mandiri).
- **`activeRows()` menyaring menurut dealer.** `regionDealerCodes()` mengembalikan
  `null` ("tidak membatasi") atau daftar dealer; daftar kosong berarti tidak ada
  penjualan, BUKAN semua penjualan.
- **Server ikut:** `saringFusi` (routes.js) menerjemahkan `kota` (satu kode atau daftar
  karesidenan) menjadi `dealerCodes` — kode numerik `legacy_code` dealer terdaftar di
  kota itu — yang disaring `addDealerSet()` di ketujuh penyusun WHERE Fusion.
  `segment_rollup.city_code` (kota PELANGGAN) tidak lagi dipakai untuk saringan ini,
  tapi tetap menjadi sumbu pengelompokan Matriks/Peringkat Kota, jadi panel itu kini
  menunjukkan DI MANA pelanggan dealer-dealer terpilih tinggal. Dealer terpilih menang
  atas kota; pos tetap memakai mekanismenya sendiri (kecamatan jangkauan) dan tidak
  dikalikan dealer/kota. Halaman Data Konsumen mengirim `dealerCities`, diterjemahkan
  server menjadi daftar dealer.
- **Treemap "Peringkat Kota"** dikelompokkan menurut kota asal dealer, supaya total satu
  blok sama dengan angka setelah blok itu diklik. Dealer tanpa kota masuk blok
  "Dealer tanpa kota" yang tidak bisa diklik.
- **Heatmap memakai unit mutlak** juga saat Kota/Kares aktif (sebelumnya hanya dealer/
  pos): penjualan dealer terpilih ke kota lain cuma beberapa unit, dan kontribusi %
  terhadap total kota-pelanggan dari baris tersaring akan menjadikannya 100%.
- **Pos menang atas dealer** untuk kontrol ring/coverage, karena memilih pos kini ikut
  mengisi dealernya.

**Yang sengaja TIDAK diubah, dan harus dibaca sebagai batas keputusan ini:**
- Tabel Lokasi Servis dan Lokasi Pengiriman tetap menyaring menurut lokasi (tabel itu
  memang data lokasi dan tidak punya hubungan ke dealer).
- Kontribusi % di panel kecamatan tetap relatif terhadap total kota-lokasi dari baris
  tersaring (sama seperti perilaku dealer/pos sebelumnya).
- Klik poligon kecamatan menyetel kota kecamatan itu; artinya kini "dealer yang
  terdaftar di kabupaten ini", bukan "penjualan yang jatuh di kabupaten ini".

**Konsekuensi:**
- `dealers.city_code` kosong untuk dealer yang sudah ada sampai `npm run
  backfill-dealer-city -- "<Dealer & POS.xlsx>"` dijalankan (skrip baru: hanya mengisi
  kolom itu). Importer penuh sengaja tidak dipakai untuk ini — `--no-reset` pun menimpa
  nama, alamat, koordinat, pos, dan ring. Sebelum diisi, filter Kota/Karesidenan kosong
  untuk semua dealer.
- Master Dealer belum punya kolom kota di layar; kota baru bisa diubah lewat API
  (`PUT /api/dealers/:code` dengan `cityCode`) atau impor ulang.
- Tes: `test/filters.test.js` (ditulis ulang), `test/dealer-region.test.js` (baru),
  `test/import.test.js` (`dealerCodes` di `browseCustomers`). Semuanya diuji mutasi.

## [2026-10-11, putaran kedua] Filter Kec, periode hanya KTP, buang Acuan Bisnis/mode Static, Opsi Peta kontekstual, lima kategori jangkauan

Sebelas permintaan tim dalam satu putaran. Keputusan user yang menentukan bentuknya:
kecamatan dealer dari kolom Kecamatan Excel; kontribusi pos "belum tersedia" selama
penjualan belum per pos; Kec. Tercover hanya dua kolom pertama; perbatasan = kecamatan yang
bersentuhan dengan kecamatan dealer; Acuan Bisnis dihapus seluruhnya; saklar status
kelompok relatif (mati = unit mutlak); lapisan Titik Penjualan dihapus; garis abu-abu hanya
pada kecamatan kosong.

**Keputusan:**
- **Filter Kec** (`dealers.district_code`, dari kolom Kecamatan Excel Dealer & POS),
  urutan skala Kares > Kota > Kec > Dealer > Pos, jenjang dua arah seperti Kota. Kec berarti
  KECAMATAN ASAL DEALER, bukan kecamatan pelanggan. **Hubungan Kota <-> Kec diturunkan dari
  DEALER TERDAFTAR, bukan dari geografi.** Ditemukan di data sungguhan: 4 dari 78 dealer
  terdaftar di satu kota tetapi kecamatannya secara geografis di kota tetangga (ASTRA MOTOR
  BANTUL: Kab. Bantul, kecamatan Mantrijeron di Kota Yogyakarta; tiga dealer Magelang:
  Kab. Magelang, kecamatan di Kota Magelang). Versi pertama memakai kota geografis
  kecamatan dan menghilangkan dealer-dealer itu waktu Kec dipilih (jumlah seluruh Kec
  17.781 dari 18.915); sesudah diperbaiki jumlahnya 18.915. Satu kecamatan bisa jadi milik
  lebih dari satu kota; kalau begitu Kota dikosongkan, tidak ditebak.
- **Periode (Dari–Sampai) hanya menyaring data KTP.** Servis dan Pengiriman tidak lagi
  dikirimi `periodFrom/periodTo` (`saringSumber()` di fusion.js). Server tetap menerimanya
  (kontrak API tidak diubah). Flag servis/kirim di titik peta dan Venn sudah dihitung dari
  seluruh data servis/pengiriman, jadi tidak ada yang perlu diubah di sana.
- **Dihapus seluruhnya:** mode heatmap "Per Nilai Kontribusi" (interval tetap) dan Acuan
  Bisnis (selisih/rasio/kelompok, badge per pos, `BUSINESS_REFERENCE_PERCENT`, tes
  `business-reference.test.js`). Posisi Relatif (kuantil) dipertahankan. Dihapus juga dari
  panel kecamatan: bagian Business Reference dan daftar Konsumen. Rute `/api/customers` dan
  `fetchCustomers()` SENGAJA dibiarkan (aturan wajib CLAUDE.md); frontend tidak lagi
  memanggilnya.
- **Saklar "Status Kelompok Relatif"** (nyala bawaan) menggantikan tombol Mode Heatmap. Nyala:
  kelas persentil dari Kontribusi Penjualan. Mati: kelas persentil dari jumlah unit mutlak
  (mesin `unitsForRows` yang sama dipakai filter dealer/pos/kota/kares).
- **Opsi Peta tersembunyi bawaan**, dibuka tombol "Set Tampilan Peta" (kanan atas). Isinya:
  Titik KTP/Servis/Pengiriman nyala bawaan; lapisan Titik Penjualan, lingkaran radius KPI
  Jarak di peta, dan bagian "Dealer" dihapus. Legenda pindah ke kartunya sendiri supaya
  warna tetap terbaca walau panel tertutup. Di layar penuh panel ini tidak lagi kolom grid
  (kolom kanan 240 px dibuang), melainkan kartu melayang seperti di mode biasa.
- **Ring Dealer dan Kec. Tercover jadi blok kontekstual** di tengah atas peta. Ring Dealer
  hanya saat satu dealer dipilih TANPA pos; Kec. Tercover hanya saat satu pos dipilih. Pos
  menang karena memilih pos ikut mengisi dealernya (filter berjenjang).
- **Kecamatan kosong:** tanpa isian (`COLOR_EMPTY` transparan), garis abu-abu lewat lapisan
  `kec-garis-kosong` di atas `kec-garis` (bukan warna garis berbasis feature-state: tepi
  bersama dua kecamatan digambar dua kali dan putih tetangga akan menimpa abu-abu).
- **"Coverage" pos jadi "Kec. Tercover", hanya dua jenis.** Hanya dua kolom pertama
  "KEC COVER" Excel yang dipakai. Migrasi di `schema.sql` (idempoten): baris jenis 3–8
  DIHAPUS, bukan dikolaps ke jenis 2, lalu CHECK jadi 1..2. Jumlah baris yang terhapus di
  database laptop ini tidak sempat dicatat; yang tersisa 105 baris jenis 1 dan 99 jenis 2.
  Diperbaiki sekalian: importer memampatkan sel kosong (`.filter(Boolean)`) sehingga isian
  di KEC COVER 2 yang KEC COVER 1-nya kosong salah tercatat sebagai jenis 1; dan
  `setPerformanceCriteria('coverage')` yang selalu ditolak (urut menurut coverage tidak
  pernah aktif).
- **Ringkasan jangkauan dealer = lima kategori saling lepas:** Ring 1, Ring 2, Ring 3 (tidak
  berubah; ring menang dan boleh lintas kota), Others (di luar ring tapi di kota terdaftar
  dealer, atau kecamatan yang ditoleransi), Pelanggaran Wilayah (di luar ring, di luar kota
  dealer, dan bukan kecamatan yang ditoleransi). Jumlah tampilan selalu 100,0% lewat metode
  sisa terbesar (`balancedPercents`). "Coverage Gabungan Pos" dihapus. **Pengecualian
  perbatasan** = kecamatan tempat dealer berada + kecamatan yang berbatasan langsung,
  dihitung server (`dealerBorderDistricts`, PostGIS `ST_DWithin` 100 m pada
  `district_shapes`; bukan `ST_Touches` murni karena gabungan kelurahan menyisakan celah
  sempit antar kecamatan). Kota dealer tak tercatat: sisa non-ring masuk Others dan layar
  menulis "Kota dealer belum tercatat", karena tidak ada dasar menyebutnya pelanggaran.
- **Kontribusi pos terhadap dealer** (info pos) dan **kontribusi per pos** (kartu dealer dan
  panel rincian dealer). Penyebut = seluruh penjualan dealer. Penjualan hari ini seluruhnya
  di baris proxy tingkat dealer (0 dari 78 dealer punya penjualan per pos fisik), jadi layar
  menulis "belum tersedia" — kode siap, angkanya muncul sendiri begitu penjualan dicatat per pos.

**Yang perlu dibaca sebagai batas keputusan ini:**
- Dari data Agustus 2026: 76 dari 78 dealer punya Pelanggaran Wilayah > 0, dan contohnya
  ASTRA MOTOR CENTER YOGYAKARTA 25,3% (terdaftar di Kab. Sleman; penjualannya di Kota
  Yogyakarta di luar Ring 1–3 dan di luar kecamatan perbatasan terhitung pelanggaran). Itu
  hasil aturan harfiah dari permintaan; kalau angkanya terasa terlalu tinggi, yang perlu
  ditinjau adalah definisi ring, bukan kodenya.
- "Berbatasan langsung" dipahami sebagai kecamatan yang bersentuhan (toleransi 100 m)
  dengan kecamatan tempat dealer berada. Belum dikonfirmasi user untuk dealer yang
  koordinatnya tidak jatuh di kecamatan yang sama dengan kolom Kecamatan Excel-nya.
- Tabel Lokasi Servis dan Pengiriman tetap menyaring kota menurut LOKASI (mereka tidak punya
  hubungan ke dealer); Kec tidak berlaku di sana.
- Titik KTP/Servis/Pengiriman nyala bawaan berarti satu permintaan `/api/v1/peta/titik` saat
  halaman dibuka dan tiap filter berubah, termasuk tiap langkah mode LIVE di halaman Fusion.
  Belum diukur bebannya pada data KTP penuh (di DB laptop ini data KTP kosong).

## [2026-10-11, putaran ketiga] Hover ikon pos/dealer, legenda kiri-bawah, target penjualan yang diedit di halaman

**Hover ikon.** Marker pos/dealer adalah elemen DOM di dalam wadah kanvas MapLibre, jadi
kejadian mouse-nya ikut naik ke peta dan penangan `mousemove` lapisan di bawah kursor
(poligon kecamatan `kec-warna`, titik KTP/Servis/Pengiriman) menulis ke `#tooltip` yang SAMA
dengan tooltip marker — menimpanya dengan ringkasan kecamatan atau kartu titik orang.
Dipilih: penangan peta MUNDUR waktu kursor di atas marker (`diAtasMarker(event)` di
`dom.js`, memeriksa `event.target.closest('.marker-outlet')`). Ditolak: menaruh tooltip
marker di `z-index` lebih tinggi (yang tertimpa isi teksnya, bukan posisinya) dan
`pointer-events:none` pada marker (menghilangkan klik pada ikon). Tiga fungsi tooltip
(`showDealerTooltip`, pos, kecamatan) juga membuang kelas `kartu-orang` yang bisa menempel
dari hover titik orang sebelumnya.

**Legenda** ("jumlah unit per kecamatan" / status kelompok relatif) di kiri-bawah peta,
`width:max-content; max-width:13rem`, digeser ke kanan lewat kelas `panel-terbuka` pada
`#map-shell` waktu panel rincian (dealer/kota/kecamatan) terbuka — kalau tidak, panel yang
lebarnya ±26 rem menutupinya. `left:7.75rem` supaya tidak menabrak skala dan tombol zoom.
Kelas dinyalakan di `showPanel()` dan dimatikan di `closeDistrictDetail()` (tables.js).

**Target penjualan = unit per (bulan, dealer)**, tabel `sales_targets`
(`period`, `dealer_code` FK ke `dealers`, `target_units`, `updated_at`; kunci utama
`(period, dealer_code)`). Dipilih per dealer per bulan karena itu satuan yang dipakai tim
channel menetapkan target; per pos tidak mungkin (penjualan belum dicatat per pos, lihat
catatan kontribusi pos di putaran kedua) dan per kecamatan bukan satuan target.
- **Persentase = penjualan / target × 100**, boleh lewat 100 (lebar bar dijepit 100%, angkanya
  tidak). Warna: < 50 merah, 50–<100 kuning, ≥ 100 hijau, tanpa target abu-abu. Ambangnya
  tetap, bukan persentil — "tercapai" itu pernyataan, bukan posisi relatif.
- **Dealer tanpa target tidak ikut persentase total** dan jumlahnya ditulis di layar
  ("77 dealer belum punya target"). Menjumlahkan penjualan mereka ke pembilang
  menggelembungkan persentase. **Target nol ≠ belum punya target:** nol tersimpan sebagai
  baris, kotak dikosongkan menghapus baris. Persentase dengan target nol = null (bukan 0%,
  bukan tak terhingga).
- **Edit hanya waktu filter periode tepat SATU bulan.** Pada rentang beberapa bulan target
  ditampilkan sebagai jumlah target bulanannya dan kotak dikunci: "ubah jumlah" tidak
  menyebut bulan mana yang berubah. Alternatif yang ditolak: membagi rata target ke tiap
  bulan (angka yang tidak pernah diketik siapa pun).
- **Filter Pos tidak dipakai** (`activeRows(page, { tanpaPos: true })`): target milik dealer,
  dan membandingkannya dengan penjualan satu pos saja membuat persentase tampak rendah.
  Keterangan di layar menyebutnya.
- `PUT /api/targets` `{period, dealerCode, units}`: bilangan bulat 0–1.000.000
  (`TARGET_MAKS`, penjaga salah ketik, bukan batas bisnis), `null`/kosong menghapus,
  pecahan/negatif/di atas batas ditolak 400 alih-alih dibulatkan, dealer tak ada 404.
  Target ikut `/api/summary.targets` (`{periode: {dealer: unit}}`; kecil, satu angka per
  dealer per bulan). Satu sandi bersama, jadi tidak ada catatan siapa yang mengubah; hanya
  `updated_at`.

**Yang perlu dibaca sebagai batas keputusan ini:**
- Tidak ada riwayat perubahan target dan tidak ada impor target dari Excel — tim mengetik
  satu per satu (78 dealer × bulan). Kalau jadi beban, impor Excel adalah langkah berikutnya.
- Setelah menyimpan satu kotak, seluruh daftar digambar ulang dan diurut ulang menurut
  persentase, jadi fokus papan ketik hilang; mengisi 78 dealer berurutan dengan Tab belum
  nyaman.
- Tidak ada target tahunan atau target per kota/karesidenan; total hanya jumlah dealer yang
  tampil menurut filter.
- Target disimpan per bulan kalender; bulan tanpa penjualan di tengah rentang tetap
  membawa targetnya (persentasenya memang harus menanggungnya).

## [2026-10-11, putaran keempat] Tooltip ikon biru muda; garis kecamatan dan titik pos/dealer yang tidak terkait filter dihilangkan

**Tooltip ikon pos/dealer biru muda** (`#c9e2ff`, teks `#0b2f6b`) lewat kelas
`.float-tooltip.kartu-marker`; tooltip kecamatan tetap biru tua dan kartu orang tetap putih.
Satu elemen `#tooltip` dipakai semua penangan, jadi jenisnya disetel lewat
`setTooltipJenis(tip, 'ringkasan'|'marker'|'orang')` (dom.js) yang membuang kelas jenis
sebelumnya — menggantikan `classList.remove('kartu-orang')` yang tersebar. Ditolak:
menimpa warna lewat kelas Tailwind (teks terang bawaan tidak terbaca di biru muda) dan
`backdrop-filter` pada varian ini (biru muda harus pekat, bukan kaca).

**Garis kecamatan tak terkait hilang** waktu ada filter RUANG LINGKUP (Kares/Kota/Kec/
Dealer/Pos; periode tidak dihitung — dia mengubah isi peta, bukan "siapa yang terkait").
Lapisan `kec-garis`, `kec-garis-kosong`, dan `kec-nama` diberi filter lapisan
`kode IN terkait`, bukan opasitas 0: fitur yang tersaring tidak digambar dan tidak ikut
berebut tempat label. Dipilih `setFilter`, bukan feature-state: ekspresi filter tidak boleh
membaca feature-state, tapi daftar kode ~14–70 kecamatan murah dikirim ulang tiap render.
**"Terkait"** = gabungan (`relatedDistricts`, sales-stats.js): kecamatan berpenjualan pada
filter, kecamatan tempat dealer terfokus terdaftar, ring 1–3 mereka (walau tanpa
penjualan), Kec. Tercover pos terpilih, dan kecamatan tempat titik dealer/pos terpilih
sungguh berada (`districtAt`, hanya untuk SATU dealer/pos — dia memindai semua poligon).
Selagi mode EDIT ring/Kec. Tercover aktif semua garis ditampilkan lagi, karena orang perlu
mengklik kecamatan di luar yang terkait untuk memasukkannya ke ring.
- **Nama kecamatan ikut disembunyikan**, bukan hanya garisnya. Itu tafsiran saya atas
  "garis batas": satu sakelar Opsi Peta mengatur garis dan nama bersama, dan nama yang
  tertinggal tanpa batasnya membingungkan. Kalau yang diinginkan hanya garis, cukup
  keluarkan `kec-nama` dari daftar di `terapkanBatasKecamatan()` (map.js).
- Kecamatan tak terkait yang tersisa adalah yang berisi warna (berpenjualan), jadi tidak
  ada isian yang kehilangan garisnya.

**Pos dan dealer yang tidak terkait tidak digambar** (sebelumnya diabukan). Himpunan yang
digambar = `focusDealerSet()` (filters.js; dipindah dari `focusDealers()` di outlets.js):
pos terpilih → dealer pemiliknya, dealer terpilih → dealer itu, selain itu dealer
TERDAFTAR di Kec/Kota/Kares terpilih. Contoh yang diminta berlaku apa adanya: pos A dari
dealer C yang punya pos B → pos A (terpilih), pos B (lebih kecil), dan dealer C. Himpunan
kosong (filter tanpa dealer) = tidak ada titik, BUKAN semua titik. **`fitToScope()` ikut
diubah:** dulu satu pos dipilih → peta mendekat ke pos itu saja (skala ~500 m), sehingga
pos saudara dan dealernya digambar tapi jatuh di luar layar (terukur di Chrome: x sampai
2569 px pada kanvas 1435 px). Sekarang peta dipas-kan ke semua titik yang digambar.

**Batas keputusan ini:**
- Titik KTP/Servis/Pengiriman (lapisan titik tiga sumber) tidak disentuh; keduanya sudah
  punya saringan sendiri (`tandaSaringPeta`) dan di peta Agustus 2026 masih terlihat sebaran
  titik di luar kecamatan terkait.
- Garis "kecamatan terkait" memakai kecamatan ASAL dealer dari kolom Kecamatan Excel
  (`dealers.district_code`), bukan dihitung dari koordinat, kecuali untuk satu dealer/pos
  terpilih (geometri). Dealer yang kolom Kecamatannya kosong tidak menambah kecamatan asal.
- Filter Kota/Kares dengan banyak dealer menyatukan ring SEMUA dealer itu, jadi garis yang
  tersisa bisa banyak (kota 33.23: 67 kecamatan).

## [2026-11-04] Data server laptop diganti dari NewData/; master dipertahankan dari Excel, data lama jadi dump

**Keputusan.** Isi database laptop (`astra` port 5433) diganti dari `NewData/`:
master 78 dealer + 109 pos dari `Dealer & POS (dgn koordinat dealer).xlsx`, ring dari
`NewData/Data Ring to Wahyu.xlsx`, penjualan + konsumen dari
`NewData/CDB Full Agustus 2026 ...xlsx` lewat jalur KTP (`runSourceImport`, sumber
`ktp`). Keadaan sebelumnya disimpan sebagai `pg_dump -Fc` kedua database di
`C:\astra-data\backup\sebelum-newdata-2026-11-04\` (di luar git dan OneDrive).

**Kenapa begini.** Database laptop ternyata masih skema lama (52 dealer tanpa
`legacy_code`, 79 pos kode cabang, ring dan coverage kosong), jadi "pertahankan master"
tidak mungkin — master lengkap hanya ada di Excel folder proyek. Skrip
`import-dealer-pos-rings.js` dipakai apa adanya, dengan berkas ring baru
(kolom A–E sama dengan `Ring dealer.xls`).

**Jangan diulang:** `npm run import` (`import-cli.js`) adalah jalur PENJUALAN lama dan
salah untuk berkas CDB — memetakan kolom keliru (0 baris terpakai) dan membuat 8 pos
serta 3 dealer sampah dari kode kota. Sudah dibersihkan manual. Berkas format KTP/CDB
harus lewat `runSourceImport({source:'ktp'})` atau halaman Import Data.

**Batas yang disengaja:**
- Penjualan tetap menempel ke outlet proxy dealer (kolom Kode Dealer). Kolom `POS Code`
  di CDB (3.072 dari 19.598 baris terisi) belum dipakai. Akibatnya `seed-coverage`
  melaporkan 0% penjualan dalam jangkauan: outlet proxy tidak punya koordinat. Ini
  sifat rancangan proxy 2026-08-31, bukan hasil impor ini.
- Sheet Focus Area belum diimpor: jenis "Kec. Tercover" tujuannya belum diputuskan.

## [2026-11-04] Filter "Kecamatan peta" dihapus; Kec. jadi lokasi penjualan, klik peta mengisi Kec. + Kabupaten

**Keputusan.** Dropdown "Kecamatan peta" (`mapDistrictCode`) dihapus. Klik kecamatan di peta
(poligon, tabel, kartu dealer; semuanya lewat `openDistrictDetail()` →
`selectDistrictFromMap()` di `filters.js`) mengisi filter **Kec.** dan **Kabupaten** sekaligus,
Kabupaten diambil dari letak GEOGRAFIS kecamatan (`cityOfDistrict()`), jadi peta dan kedua
filter selalu cocok (Somagede → Kec. Somagede, Kabupaten Banyumas).

**Arti filter berubah, hanya untuk Kec.** Kabupaten/Kares tetap = kumpulan dealer yang
terdaftar di sana. Kec. sekarang = kecamatan tempat PENJUALAN terjadi (`row.district` di
`activeRows()`), bukan kecamatan asal dealer. Ini membalik sebagian keputusan 2026-10-11
dan 2026-11-03 ("pilihan geografis tersendiri"). Akibatnya:
- Dropdown Kec. berisi kecamatan berpenjualan: semuanya bila Kabupaten = Semua, hanya yang
  berada di kabupaten itu bila Kabupaten dipilih. Kabupaten hasil klik di luar 14 kota dealer
  ikut ditambahkan ke pilihan.
- **Dealer/pos terpilih tidak lagi mengisi Kec.** (hanya Kabupaten dan Kares). Fokus dealer
  ditunjukkan sorotan peta yang sudah ada, dan Kec. dibiarkan "Semua". Alasan dari pengguna:
  fokus pengguna Astra adalah dealer, bukan kecamatan.
- Klik peta TIDAK membuang dealer yang sedang dianalisis walau kabupaten kecamatan itu beda
  dari kabupaten terdaftar dealer (ring dealer bisa lintas kabupaten): dealer terpilih
  menentukan dirinya sendiri di `activeRows()` dan tetap muncul di `scopeOptions()`.
- Panel kecamatan dan ringkasan atas memakai `activeRows(undefined, {tanpaKecamatan: true})`
  untuk penyebut kontribusi/peringkat/tren. Tanpa itu, Kec. yang sudah terisi membuat
  kontribusi kecamatan ke kabupaten tampak 100%.
- `fusionFilter()` tidak lagi meneruskan Kec. layar ke server: di server `kec` berarti
  kecamatan ASAL dealer (`saringFusi`, routes.js), dan keduanya tidak boleh tertukar. Titik tiga
  sumber di peta tetap disaring Kota/Dealer/Pos.

**Batas yang diketahui:** klik kecamatan di kabupaten yang tidak punya dealer terdaftar
mengisi Kabupaten itu, dan karena Kabupaten menyaring dealer terdaftar, angka peta bisa kosong
untuk kombinasi itu sementara panel kecamatan (penyebut netral) tetap berisi.

## [2026-11-04] Panel kiri diturunkan dari filter; region = karesidenan

**Keputusan.** Panel kiri hanya dua jenis dan dibuka oleh `renderAll()` dari bilah filter,
bukan oleh aksi klik masing-masing: Kecamatan terpilih -> panel kecamatan, Kabupaten terpilih ->
summary kabupaten, selain itu kosong. Panel rincian dealer tidak lagi dibuka (fungsinya tetap
ada, tanpa pemanggil). Dengan satu sumber, panel dan filter tidak bisa menyimpang — sebelumnya
tiap jalur (dropdown, marker, kartu) membuka panelnya sendiri dan reset/undo harus menutupnya.

**Region = karesidenan** (pilihan pengguna, menutup definisi region yang ditunda sejak
2026-11-03). "Kontribusi Penjualan ke Karesidenan" = penjualan dealer terdaftar di kabupaten ÷
penjualan dealer terdaftar di semua kabupaten karesidenan itu, pada periode aktif TANPA saringan
wilayah (`periodRows()`): filter Kabupaten yang sedang aktif tidak boleh mengecilkan penyebut.
Kabupaten di luar ketiga karesidenan mendapat "—", bukan 0%.

**Satu aturan kategori ring.** `ringCategoryOf()` (sales-stats.js) dipakai persentase
(`dealerRingSplit()`), sorotan peta (`districtsInRingCategory()`), dan komposisi per dealer
(`dealersByRingCategory()`). Menulis ulang aturan Others/Pelanggaran di tempat kedua akan
membuat kecamatan yang disorot tidak cocok dengan angkanya.

**Aksi klik di panel lewat `data-*`** dan satu pendengar terdelegasi (tables.js), bukan
`onclick` dengan string JS dari data. Lihat temuan keamanan di ROADMAP 2026-11-04.

## [2026-11-09] Panel kiri SELALU tampil; tanpa Kab./Kec. isinya ringkasan karesidenan

**Keputusan.** Membatalkan bagian keputusan 2026-11-04 yang menyembunyikan panel kiri bila
Kabupaten/Kecamatan kosong. Pengguna menegaskan (dengan gambar referensi asli) panel kiri harus
muncul terus. `renderAll()` kini: Kecamatan -> panel kecamatan; Kabupaten -> summary kabupaten;
selain itu -> `openKaresSummary()` (karesidenan terpilih, atau "Semua Karesidenan" bila Kares
juga Semua). Tombol X melepas pilihan bertahap (kecamatan -> kabupaten -> karesidenan) dan
tidak pernah menutup panel.

**Kenapa begini.** Panel yang bergantung pada filter tetap tidak bisa menyimpang dari bilah
filter, tapi "kosong = hilang" membuat peta tanpa konteks angka. Ringkasan karesidenan memakai
bentuk yang sama dengan summary kabupaten (Total Penjualan Dealer, Jumlah Kecamatan, Komposisi
Ring yang bisa diklik, daftar dealer berwarna), jadi tidak ada tata letak baru.

**Catatan.** Pilihan dealer/pos saja tidak mengganti panel (tetap ringkasan wilayah aktif).
Kartu "Kontribusi Penjualan ke Semua Karesidenan" disembunyikan di mode gabungan (selalu 100%).

## [2026-11-14] Kategori "Lokasi" menang atas ring; Dashboard (layar penuh) jadi bawaan

**Keputusan.** Ringkasan jangkauan dealer jadi enam kategori saling lepas: Lokasi, Ring 1–3,
Others, Pelanggaran Wilayah. Lokasi = kecamatan terdaftar dealer (`homeDistrict`), dan MENANG
atas ring (membalik "ring menang atas semua" 2026-10-11 khusus untuk kecamatan ini): bila ring
mencantumkan kecamatan dealer sendiri, penjualannya dihitung sekali sebagai Lokasi. Aturannya
satu tempat, `ringCategoryOf()`, jadi angka panel dan sorotan peta tidak bisa berbeda.
Layar penuh jadi tampilan bawaan ("Dashboard"); mode lama "Detail View".

**Batas.** Lokasi memakai kecamatan dari kolom Excel dealer; bila kosong, kategori Lokasi nol
dan sorotan peta jatuh ke koordinat dealer. Titik Berwarna mati bawaan hanya mengubah lapisan
titik penjualan; marker dealer/pos tetap biru tua.

## [2026-11-14] POS Code CDB menyambung penjualan ke pos fisik; sisanya dummy berlabel

**Keputusan.** Penjualan dari impor KTP dicatat ke pos fisik bila kolom `POS Code` terisi dan
dikenal master; selain itu tetap ke proxy dealer (keputusan 2026-08-31 tidak dibatalkan).
Kode pos asing tidak menggagalkan impor, dilaporkan di pesan. Atas permintaan user, pos
tanpa angka nyata ditampilkan dengan angka dummy berlabel; sumbernya satu fungsi murni, tanpa
penyimpanan, supaya bisa dibuang utuh begitu datanya lengkap.

**Batas.** Angka dummy bukan data dan tidak boleh dikutip sebagai hasil; ada label "dummy" di
setiap tempat tampil. `customer_ktp` tidak menyimpan `POS Code`; jumlah pelanggan per pos
diturunkan dari `sales`.

## [2026-12-18] Tabel ring per dealer di modal; Per Pos hanya pos fisik; ring di tooltip per dealer

**Keputusan.**

- **Tabel ring dibuka di modal, bukan di panel.** Tabel Unit dan % per kategori ring (16
  kolom) dibuka di modal selebar layar. Panel kiri hanya memuat tabel ringkas Dealer | Unit |
  Contr. dan satu tombol ke modal.
- **Per Pos hanya pos fisik.** Proxy dealer tidak pernah tampil sebagai pos. Sisa yang tidak
  bisa ditaruh di pos dilaporkan dalam angka, tidak disembunyikan.
- **Ring ditampilkan per dealer di tooltip.** Ring milik dealer, bukan milik kecamatan, jadi
  satu kecamatan bisa Ring 1 bagi dealer A sekaligus Ring 3 bagi dealer B.
- **Judul ringkasan gabungan satu konstanta.** Judulnya `MAIN_DEALER_NAME` di `config.js`.

**Alasan.**

- **Tabel ring.** Panel kiri lebarnya sekitar 380 px, sedangkan 16 kolom angka di sana
  memaksa gulir menyamping tanpa kolom nama yang terlihat. Di modal, header dan kolom
  Kode/Nama dibuat sticky, jadi baris tetap terbaca saat menggulir.
  - Tampilan Unit / % memotong lebarnya separuh untuk layar kecil.
  - Unduh CSV menjawab kebutuhan "seperti Excel" tanpa menyalin manual.
- **Per Pos.** 16.586 dari 19.580 unit tercatat ke proxy dealer, sehingga Per Pos dulu
  tampil sama dengan Per Dealer.
- **Tooltip.** Kalimat "6% dalam jangkauan" tidak dipahami user. Kalimatnya sekarang menyebut
  unit dan radius secara eksplisit.

**Batas.**

- Angka pos dummy tetap bukan data (lihat entri 2026-11-14).
- Tooltip menampilkan paling banyak 3 dealer.
- Ringkasan kabupaten masih menampilkan Jumlah Kecamatan, dan panel kecamatan masih memakai
  daftar dealer lama, karena keduanya tidak diminta.

## [2026-12-18] Strip atas saat dealer dipilih = tabel ring SEMUA dealer, bukan dealer sekabupaten

**Keputusan.** Saat dealer dipilih, strip ringkasan atas menampilkan tabel ring seluruh dealer
Astra Motor Yogyakarta pada periode aktif. Baris dealer terpilih ditengahkan dan baris lain
disamarkan. Tabel ini tidak ikut filter dealer, pos, kabupaten, atau kecamatan; Contr. dihitung
terhadap total semua dealer itu.

**Alasan.** Memilih dealer otomatis mengisi Kabupaten-nya (filter berjenjang). Tabel yang ikut
filter akan menyusut ke 2–5 dealer sekabupaten, atau ke satu dealer 100%. Akibatnya:

- dealer tidak bisa dibandingkan;
- tidak ada yang bisa "digulir ke baris dealer lain" seperti yang diminta user.

Daftar tetap yang urut Total Sales juga membuat posisi baris sekaligus menunjukkan peringkat.

**Batas.**

- Panel kecamatan menang atas strip (kartu kecamatan tetap tampil).
- Bila user ingin tabelnya dibatasi ke karesidenan dealer, cukup ubah `mainDealerRingTable()`.

## [2026-12-20] Kotak ringkasan mengikuti Kares/Kabupaten; satu kotak, bukan dua

**Menggantikan** "[2026-12-18] Strip atas saat dealer dipilih = tabel ring SEMUA dealer, bukan
dealer sekabupaten".

**Keputusan.**

- Kotak ringkasan menampilkan dealer yang terdaftar di Kabupaten atau Karesidenan terpilih, dan
  selalu berupa tabel, juga tanpa dealer terpilih. Contr. dihitung terhadap dealer yang tampil.
- Filter Dealer dan Pos tetap TIDAK menyempitkannya: dealer terpilih hanya disorot.
- Kartu dealer di bawahnya (kotak merah) dihapus.
- Klik baris membuka kecamatan, klik nama memilih dealer.

**Alasan.** User meminta daftar dealer mengikuti filter wilayah. Kekhawatiran lama, yaitu tabel
menyusut ke satu dealer 100%, tetap dicegah karena hanya filter wilayah yang berlaku. Dua kotak
di bawah peta juga membuat peta dan tabel sama-sama terpotong di layar laptop.

**Batas.** Memilih dealer mengisi Kabupaten-nya, jadi pembandingnya menjadi dealer sekabupaten.
Untuk membandingkan dengan semua dealer, lepas filter wilayah dan dealernya (Reset).

## [2026-12-20] Angka kecamatan dibagi dari angka baris dealer yang TAMPIL

**Keputusan.** Persen dan Contr. tiap kecamatan dibagi dengan metode sisa terbesar
(`apportion()`) dari angka baris dealer yang sudah dibulatkan, bukan dihitung dan dibulatkan
sendiri-sendiri.

**Alasan.** Dealer terbesar berjualan di 153 kecamatan. Dibulatkan sendiri-sendiri, jumlahnya
meleset dari baris dealernya, padahal rincian itu diminta untuk menjelaskan totalnya.

**Batas.** Satu kecamatan bisa berbeda satu angka terakhir (0,1 poin % atau 0,01 poin Contr.)
dari hitungan langsung. Unit selalu persis.

## [2026-12-20] Satu tabel warna untuk peta dan legenda; legenda tetap ada saat Kec. dipilih

**Mengubah** aturan 2026-11-14 (revisi no. 6) yang menyembunyikan seluruh kartu legenda saat
Kec. dipilih.

**Keputusan.**

- Warna lambang peta ada di `MAP_COLORS` (`colors.js`), dibaca `map.js` dan legenda.
- Saat Kec. dipilih hanya kelas warna dan sorotan ring yang hilang dari legenda.
- Titik Servis kuning dan Pengiriman hijau, mati bawaan. KTP tetap nyala.
- Label status kecamatan memakai `activeRows()`, sumber yang sama dengan warna wilayah. Tanpa
  dealer terpilih, unitnya dirinci per status, karena ring milik dealer, bukan kecamatan.

**Alasan.** Legenda kini menjelaskan titik, ikon, dan garis yang tetap terlihat di tingkat
kecamatan. Warna yang ditulis di dua tempat akan berbeda begitu salah satunya diganti.

**Batas.** Contoh warna di Opsi Peta ditulis langsung di `index.html`; `map-legend.test.js`
menjaga nilainya sama dengan `MAP_COLORS`.

## 2026-12-31 — Excel dibaca dengan SheetJS, bukan ExcelJS

`readXlsx` di `backend/server/importer.js` memakai SheetJS (`xlsx`, sudah terpasang) mode
`dense`. ExcelJS memuat semua sel termasuk yang kosong berformat: `Dealer & POS_.xlsx`
(6,3 juta sel, ±1.500 bernilai) memakan ±3 GB; sekarang ±0,3 GB. Servis 186 ribu baris
±1,1 GB menjadi ±0,6 GB. Pembaca bertahap ExcelJS dicoba dan ditolak: crash pada berkas
tulisan ExcelJS sendiri. Dibandingkan sel demi sel dengan pembaca lama pada berkas asli:
data sama; bedanya hanya judul sel gabungan (isinya kini cuma di sel pertama).
Skrip di `scripts/` yang membaca Excel sendiri belum ikut diubah.

## 2026-12-31 — Hapus Data KTP ikut menghapus penjualan bulan itu

Angka penjualan diturunkan dari Data KTP, jadi `deleteSourcePeriod('ktp')` juga menghapus baris
`sales` periode itu. Sebelumnya angkanya tertinggal di dashboard. Hapus Data Servis tidak berubah.
