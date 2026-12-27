# RC Expedition · Rencana perbaikan showcase

**Tujuan** — Pemain bisa langsung menikmati sensasi mengendarai RC kecil di hutan sore hari. Dalam satu putaran, pemain bisa memilih garis sendiri, berhenti untuk melihat roda bekerja, lalu melanjutkan tanpa harus sering melakukan reset.

**Keputusan awal** — Pertahankan hutan, bentuk lintasan, posisi rintangan, dan dua mode yang ada. Gunakan jalur santai sebagai pembuka. Rocky Climb tetap menjadi tantangan pilihan. Pertahankan UI berbahasa Inggris.

**Urutan kerja** — Uji kendali di tangan pemain baru, perbaiki kamera di jembatan, lalu poles interaksi ban dengan air dan cahaya. Rekam showcase setelah tiga hal ini lolos. Kotak kosong di bawah adalah usulan pekerjaan. Angka target merupakan usulan kriteria uji kecuali ditandai sebagai hasil yang sudah diukur.

## 1. Apa yang bisa dipelajari dari dua video

| Lintasan kayu · 8,40 detik | RC Expedition · jembatan |
|---|---|
| ![RC kuning dilihat dari samping saat menaiki papan](showcase-reference/wood.png) | ![RC oranye dari belakang di jembatan hutan](Sore-di-Hutan-Jembatan.jpg) |
| **0,0–1,7 dtk.** Sudut samping memperlihatkan hubungan roda depan, roda belakang, dan kemiringan papan. | Dari belakang, arah perjalanan jelas. Bodi menutupi titik sentuh kedua ban depan. |

**Perbaikan pertama untuk kamera** — Beri pemain cara melihat mobil dari sudut tiga perempat saat merayap. Pada 2,5–4,2 detik, sudut tinggi di video membantu membaca tepi papan. Pertahankan fungsi serupa pada `High view`. Hindari putaran kamera mendadak seperti di akhir klip, sekitar 8,0–8,4 detik, ketika pemain masih mengemudi.

| Genangan lumpur · 6,12 detik | RC Expedition · sungai |
|---|---|
| ![Kamera rendah menampilkan ban depan, garis air, dan pantulan](showcase-reference/water.png) | ![RC melintasi sungai hutan dari kamera belakang](Sore-di-Hutan-Sungai.jpg) |
| **1,9–2,6 dtk.** Kamera dekat permukaan memperlihatkan kedalaman air pada ban dan cahaya yang terpantul. | Pantulan pepohonan sudah terlihat. Dari sudut ini, riak di sekitar ban sulit dibedakan dari tekstur dasar sungai. |

**Perbaikan pertama untuk air** — Periksa kontak ban dari kamera rendah sebelum menambah partikel. Pada [3,75 detik](showcase-reference/hood.png), kamera di atas kap membuat jarak ke rintangan mudah dirasakan. Coba sudut itu saat mendekati jembatan. Adegan pipa pada 5,0–6,1 detik cukup menjadi acuan perubahan cahaya ketika RC melintas dari tempat terang ke bawah kanopi.

**Batas bukti** — Kedua WebM tidak memiliki trek audio atau tampilan input pemain. Respons tombol, torsi, sistem penggerak, dan cara kamera dikendalikan tidak bisa dipastikan dari gambar. Gambar game di atas berasal dari arsip proyek. Bandingkan lagi dengan rekaman build yang akan dirilis.

## 2. P0 · Kendali yang bisa dipercaya

Selesaikan atau verifikasi bagian ini sebelum merekam. Gunakan [jalur santai](http://127.0.0.1:4173/) dan [jalur teknis](http://127.0.0.1:4173/?technical). Tekan **L** untuk memantau input dan roda, lalu pilih **Download drive log** untuk menyimpan hasil.

| Uji | Yang harus dilakukan | Tanda lulus |
|---|---|---|
| Diam di kemiringan | Pilih Rocky Climb. Diam 30 detik, tekan W selama 0,3 detik, lepas 5 detik. Ulangi dari reset dengan S. | Sebelum digas, posisi dan arah tetap, semua roda 0 RPM. Rem lepas pada langkah simulasi pertama saat digas. Setelah berhenti, RC tetap diam. |
| Maju setelah ban depan tertahan | Dekati sambungan papan atau batu rendah secara lurus dan miring. Berhenti, lalu gas pelan. Ulangi dengan satu roda menggantung. | Roda yang menggantung berputar tanpa memberi gaya dorong. Roda belakang yang menapak tetap memberi dorongan ketika grip cukup. Jika sasis menyangkut, S tetap bisa dipakai untuk keluar selama jalur belakang bebas. |
| Koreksi arah | Ketuk A atau D saat maju pelan. Lepas kemudi, lalu mundur ke titik awal. Ulangi di tanah, papan, dan air. | Respons searah input dan konsisten. Mobil tidak terus berputar setelah berhenti. Perpindahan kamera tidak mengubah arah kemudi. |
| Putaran pertama | Minta 5 pemain baru mencoba jalur santai tanpa arahan. Catat waktu, reset, titik salah belok, dan bagian yang membuat mereka berhenti. | Target awal 4 dari 5 pemain bisa melewati jembatan dan kembali melalui sungai tanpa reset. Tanyakan apakah mereka ingin bermain lagi dan mengapa. |

**Yang sudah terukur** — [Hasil uji Rocky Climb](physics-results.json) mencatat pergeseran 0 mm selama 30 detik. Setelah input 0,3 detik dilepas, jarak berhenti tercatat 29 mm untuk W dan 8 mm untuk S. Angka ini khusus titik awal dan urutan input tersebut. [Uji roda](wheel-results.json) juga mencakup roda menggantung dan permukaan campuran.

- [ ] Ulangi uji diam di tengah tanjakan, sambungan jembatan, dan tepi sungai. Uji berhenti setelah membelok, termasuk saat hanya tiga ban menapak.
- [ ] Saat RC macet, simpan waktu, posisi, input, kontak roda, RPM, beban, gaya, slip, dan objek yang menyentuh sasis. Bedakan kehilangan grip, ban terangkat, dan sasis tersangkut sebelum menyetel tenaga.
- [ ] Uji ketukan singkat dan menahan tombol di keyboard serta layar sentuh. Catat hasil pemain baru terpisah dari hasil simulasi otomatis.

**Kode dan tes** — [Input](../src/drive-input.js) · [Sasis](../src/rover.js) · [Penggerak roda](../src/wheel-drive.js) · [Log](../src/drive-log.js) · [Tes lintasan](../tests/drive.mjs) · [Tes 4WD](../tests/wheels.mjs)

## 3. P1 · Kamera dan rasa skala RC

Saat ini **C** menukar `Close view` dan `High view`. Kamera sudah menghindari penghalang dan menaikkan sudut di bagian teknis tertentu. Pertahankan kedua tampilan untuk mengemudi.

- [ ] **Prioritas pertama — orbit manual.** Coba seret mouse atau usap area kosong di layar saat mobil diam atau pelan. Jangan ambil input dari tombol sentuh. Setelah pemain kembali maju, kembalikan sudut secara halus. Sediakan cara kembali langsung ke belakang mobil.
- [ ] **Sudut rendah untuk showcase.** Tambahkan pilihan kamera samping dekat roda dengan arah jalan tetap terlihat. Gunakan saat menyeberang atau saat ban depan naik papan. Pemain memilih kapan mengaktifkannya.
- [ ] **Jaga orientasi.** Redam getaran kecil dari suspensi. Hindari kamera menembus pohon, tanah, air, atau bodi. Saat mundur, pertahankan orientasi yang dapat diprediksi.
- [ ] **Perkuat skala miniatur.** Gunakan daun, paku papan, serat kayu, dan ranting sebagai pembanding ukuran. Panjang kendaraan sekitar 48 cm menurut [ukuran model](physics-results.json). Sesuaikan detail visual tanpa mengubah permukaan tabrakan.

**Tanda lulus** — Dalam satu pengambilan gambar, pemain dapat melihat ban depan naik ke papan, ban belakang menyusul, dan arah keluar jembatan. Ulangi dengan pohon di belakang kamera. Tidak boleh ada loncatan sudut, kendali tersita, atau mobil tertutup selama manuver.

**Kode dan tes** — [Kamera](../src/chase-camera.js) · [Tombol dan HUD](../src/main.js) · [Tes kamera](../tests/camera.mjs)

## 4. P1 · Air, cahaya, dan material

| Pekerjaan | Cara mengecek hasilnya |
|---|---|
| [ ] Selaraskan awal riak, cipratan, dan jejak air dengan posisi setiap ban. Bedakan masuk pelan, menyeberang cepat, lalu berhenti. | Putar ulang dari samping. Riak bermula di titik sentuh, mereda saat diam, dan debu kering tidak muncul pada ban yang terendam. |
| [ ] Periksa pantulan dari kamera rendah sambil berbelok. Sesuaikan frekuensi pembaruan jika bayangan terlihat tertinggal. | Bandingkan rekaman yang sama pada `Cinematic` dan `Performance`. Siluet ban tetap terbaca tanpa kilatan atau pantulan yang meloncat. |
| [ ] Perkuat bayangan kontak di bawah ban dan sasis. Variasikan permukaan kayu serta kilap ban sesudah keluar air. | Dalam gambar diam di jembatan, ban yang menapak tampak menyentuh papan. Ban yang menggantung tetap terlihat terpisah. |
| [ ] Jaga detail bodi oranye saat berpindah dari cahaya sore ke teduh. Atur fokus agar mobil dan jalur dekat tetap tajam. | Bandingkan pose dan kamera yang sama. Arah jalan tetap jelas. Pantulan terang tidak menghapus tekstur air, kap, atau papan. |

Riak, percikan, refleksi, pengaturan fokus, dan cahaya lembut sudah tersedia. Ukur perubahan satu per satu. Tunda lens flare tambahan sampai kontak roda dan perbedaan permukaan terbaca jelas.

**Kode dan bukti** — [Efek roda](../src/trail-effects.js) · [Refleksi](../src/creek-reflection.js) · [Lensa](../src/cinema.js) · [Hasil uji efek dan audio](atmosphere-results.json)

## 5. P2 · Setelah kendali dan kamera utama lulus

- [ ] Uji kamera kap sebagai opsi tambahan. Pastikan kap tidak menutupi titik masuk jembatan dan pemain bisa segera kembali ke kamera belakang.
- [ ] Rekam suara game sendiri. Dengarkan perpindahan tanah → papan → air, suara servo saat diam, dan putaran motor ketika roda kehilangan kontak. Pastikan suara motor tidak menutupi suasana hutan.
- [ ] Tinjau HUD saat merekam. **H** menyembunyikan antarmuka utama. Tutup panel **L** secara terpisah. Gunakan istilah bahasa Inggris yang konsisten untuk opsi kamera baru.

## 6. Contoh pengambilan gambar 30 detik

| Waktu | Gambar yang dicari | Yang dinilai |
|---|---|---|
| 00–05 | Kamera rendah tiga perempat. RC diam, roda depan membelok lalu mobil mulai bergerak. | Skala mainan, kemudi, dan respons awal |
| 05–13 | Satu pengambilan tanpa potongan saat mobil masuk dan melintasi jembatan. | Kontak kedua gandar dan arah jalan |
| 13–20 | Ikuti RC membelok dari area terang ke teduh. | Kontrol dan keterbacaan jalur |
| 20–26 | Lihat dari tepi sungai ketika ban depan masuk air dan roda belakang menyusul. | Kedalaman, pantulan, dan riak |
| 26–30 | Mobil naik ke tepian, berhenti, dan riak mereda. | Bobot mobil dan kestabilan saat gas dilepas |

Simpan juga satu putaran penuh tanpa potongan dari kamera bermain biasa. Tandai bagian yang memakai kamera khusus. Rekaman harus mencerminkan perilaku game yang bisa dicoba pemain.

## 7. Pemeriksaan sebelum showcase

Jalankan dari direktori `rc-expedition-prototype`. Untuk uji browser, jalankan `npm run dev -- --port 4173` di terminal terpisah jika server belum aktif.

| Perintah | Cakupan |
|---|---|
| `npm test` | Fisika, Rocky Climb, putaran hutan, dan penggerak setiap roda |
| `npm run test:camera` | Kamera menghindari pohon dan memperlihatkan jalur air |
| `npm run test:browser` | Input, tampilan roda, pengereman, kamera, dan reset |
| `npm run build` | Build produksi |

- [ ] Tes otomatis lulus. Tambahkan uji untuk mode kamera baru karena tes saat ini belum mencakup orbit atau kamera kap.
- [ ] Bandingkan kedua preset pada perangkat dan resolusi yang sama. Catat GPU, resolusi, FPS, dan waktu frame persentil ke-95 saat masuk air. Target awal untuk perangkat demo adalah 60 FPS dengan batas minimum 30 FPS pada preset ringan.
- [ ] Simpan rekaman sebelum dan sesudah dengan posisi awal, kamera, dan input yang sama. Sertakan log jika terjadi pergeseran, kemudi terasa salah, atau roda tampak mengambang.
- [ ] Catat hasil uji lima pemain. Jika beberapa pemain tersesat di titik yang sama, periksa arah kamera dan kejelasan penanda lebih dulu.

**Patokan keputusan** — Showcase siap saat pemain baru bisa menikmati satu putaran, RC dapat berhenti dan bergerak kembali dengan andal, serta ban dan permukaan terlihat saling berinteraksi dari kamera bermain biasa.

---

**Sumber visual internal.** Tiga cuplikan referensi di folder `showcase-reference/` diambil dari `8f5dc3c6673a7e2e14a2769b3ad74dc9.webm` (papan) dan `625cf1630c1c1e9397d833d60170a499.webm` (air). Gunakan sebagai bahan perbandingan internal. Gunakan rekaman RC Expedition sendiri untuk materi publik.
