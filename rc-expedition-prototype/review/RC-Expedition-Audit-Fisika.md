# RC Expedition — audit skala, medan, dan fisika crawler

## Temuan utama dari observasi pemain

Pemain perlu bisa menjelajahi hutan lewat jalur tanah biasa, memilih tantangan sendiri, dan keluar dari sungai tanpa bergantung pada garis yang sangat presisi. Keluhan utama adalah mobil terasa ringan, susah merayap menanjak di tanah kering, dan mudah tertahan di sungai. Uji terukur mereproduksi dua masalah berbeda, yaitu mobil kehilangan kemampuan menanjak pada gas rendah di ramp kering, serta mobil tersangkut pada kombinasi geometri bebatuan dan penalti berkendara di air. Keduanya lebih mendesak daripada polish kamera dan audio.

## Ukuran dan pembanding RC 1:10

| Metrik | RC Expedition | Pembanding RC produksi |
|---|---:|---|
| Panjang × lebar | 481,2 × 238,6 mm | Axial Base Camp 527 × 235 mm, Element Sendero SE 521 × 229 mm |
| Wheelbase | 295 mm | Axial 312 mm, Element 325 mm |
| Lebar antarpusat ban | 182 mm | Diukur dari empat pivot GLB. Lebar keseluruhan termasuk ban adalah 238,6 mm |
| Diameter ban | 117,3 mm | Axial 119,4 mm (4,7 inci), Element sekitar 120,7 mm (4,75 inci) |
| Massa simulasi | 2,45 kg | Axial mencantumkan 2,3 kg untuk AXI03027 dan 3,43 kg untuk AXI-1375T1. Kondisi ukur baterai perlu diperhatikan |
| Ground clearance saat diam di bidang rata | 66,2 mm di skid tengah, 43,6 mm di bawah diferensial depan | Axial mencantumkan 63,5–64 mm. Titik ukur pabrikan tidak dirinci |
| Pusat massa saat diam | 99,2 mm di atas permukaan uji | Parameter simulasi yang perlu dicek lewat stabilitas dan transfer beban |

Sumber spesifikasi. [Axial Base Camp AXI03027](https://www.axialadventure.com/product/axial-1-10-scx10-iii-base-camp-4x4-rock-crawler-brushed-rtr/AXI03027.html) · [Axial Base Camp AXI-1375T1](https://www.axialadventure.com/product/axial-1-10-scx10-iii-base-camp-4x4-rtr-brushed-rock-crawler-white/AXI-1375T1.html) · [Element Sendero SE, brosur pabrikan](https://img2.associatedelectrics.com/pdf/cars_and_trucks/Enduro/SE_Sendero/PressRelease_100322_40107-Enduro-SE-Sendero.pdf#page=4)

GLB diukur dalam meter sesuai koordinat game. Jika proporsi mobil diperbesar secara geometris 10×, panjangnya 4,81 m, lebar 2,39 m, wheelbase 2,95 m, dan diameter ban sekitar 1,17 m. Lebarnya cocok dengan brief crawler modifikasi berban menonjol. Lingkungan berukuran sekitar 12,35 × 12,52 m dalam skala manusia. Batu setinggi 50 mm di dunia game sudah setara sekitar 43% diameter ban dan sedikit melampaui clearance diferensial pada bidang rata. Ini batas geometris yang bergantung pada posisi roda dan sudut pendekatan.

Axial AXI03027 memakai 4WD dengan diferensial terkunci dan reduksi akhir 45,6:1. Element mendokumentasikan gas proporsional dan motor untuk akselerasi pelan di medan kasar. Manual Traxxas membedakan rem motor saat gas netral di Trail Mode dan hill hold di Crawl Mode. Acuan yang bisa dipakai di simulasi adalah tarikan konsisten pada laju rendah, respons gas progresif, dan kemampuan diam ketika gas dilepas di tanjakan yang masih punya grip. Sudut tanjakan maksimum bergantung pada permukaan, ban, kondisi, dan distribusi bobot. [Axial Base Camp](https://www.axialadventure.com/product/axial-1-10-scx10-iii-base-camp-4x4-rock-crawler-brushed-rtr/AXI03027.html) · [Element Sendero SE](https://img2.associatedelectrics.com/pdf/cars_and_trucks/Enduro/SE_Sendero/PressRelease_100322_40107-Enduro-SE-Sendero.pdf#page=2) · [Manual Traxxas TRX-4 Sport, pengaturan ESC](https://traxxas.com/sites/default/files/82224-4-OM-EN-R00.pdf#page=22)

## Tanjakan kering dan rasa bobot

Rapier dan Rover yang dipakai game dijalankan pada ramp sintetis kering yang rata secara lateral, tanpa batu, menggunakan langkah fisika 180 Hz. Mobil ditahan dengan rem selama 1 detik, lalu menerima input gas tetap selama 2 detik. Keempat roda tetap kontak pada semua hasil di tabel. Input 12% diberikan langsung ke simulasi untuk menguji perilaku merayap. Keyboard yang ada mengirim input 0 atau 100%, sehingga pemain mendapat laju rendah terutama dengan mengetuk tombol atau ketika mobil sudah tertahan medan.

| Sudut ramp | Perpindahan setelah 2 detik pada gas 12% | Laju akhir pada gas 12% | Perpindahan pada gas 100% |
|---|---:|---:|---:|
| 0° | +32,0 cm | +0,58 km/jam | +2,62 m |
| 20° | +12,6 cm | +0,20 km/jam | +2,40 m |
| 30° | +3,6 cm | +0,02 km/jam | +2,26 m |
| 35° | −0,6 cm | −0,07 km/jam | +2,17 m |
| 40° | −4,6 cm | −0,14 km/jam | +2,03 m |

Gaya minimum untuk menahan crawler di lereng dengan massa 2,45 kg adalah `m × g × sin(sudut)`. Kebutuhannya **12,0 N pada 30°** dan **13,8 N pada 35°**, setara kira-kira **0,70 dan 0,81 N·m** gabungan di roda pada radius ban 58,64 mm. Angka ini belum memasukkan rugi bergulir, perubahan kontak, atau hambatan batu. Di gas 12%, dari posisi diam, pengatur saat ini meminta sekitar **12,4 N total** sebelum batas kontak. Margin pada 30° hampir habis. Pada 35°, permintaan awal sudah di bawah kebutuhan. Gaya penahan lereng yang ada dihitung di jalur rem, sehingga saat gas sedang mendorong, perintah tenaga tetap terutama bergantung pada selisih antara laju target dan laju aktual.

Di Rocky Climb, garis tengah lintasan uji naik sekitar 0,81 m dalam 1,71 m horizontal. Gradien rata-rata sekitar 25°, dengan potongan 20 cm yang mencapai 35°. Pengemudi otomatis lama menyelesaikan garis itu setelah 0,50 detik fase stabilisasi. Setelah fase stabilisasi diubah menjadi 0,78 detik, pengemudi otomatis yang sama tertahan di slab selama lebih dari 4 detik, sempat merosot, dan mencatat kontak pelindung ban serta diferensial dengan batu. Uji keyboard lurus W dari lokasi yang sama juga tertahan dan mencatat kontak bodi dengan batu. Kombinasi ini menjelaskan kenapa satu lintasan lulus uji dan permainan tetap terasa tidak konsisten.

Massa 2,45 kg masih masuk akal untuk kelas RC ini. Sensasi plastik perlu dinilai lewat transfer beban, respons saat roda naik atau jatuh dari batu, redaman, dan pusat massa. Uji perubahan distribusi bobot, inersia, dan redaman bersama grip. Menambah massa saja juga menaikkan kebutuhan gaya tanjakan.

## Sungai dan pilihan jalur

Kedua garis ford bisa dilewati pada uji terarah. Raycast ke collision mesh di garis tengah dan sekitar posisi roda mengukur kedalaman maksimum sekitar **38 mm** di Hiking-path Ford dan **28 mm** di Off-trail Ford. Pada sampel penampang tengah sungai di x = 0, titik terdalam sekitar **130 mm**, lebih tinggi dari diameter ban. Stream membentang sampai sisi blok. Bagian dalam dan berbatunya cocok untuk tantangan pilihan. Jalur hiking perlu akses darat yang jelas dan opsi menyeberang yang terbaca.

- **Belokan pendek saat menyeberang.** Uji gas penuh dengan satu koreksi keyboard ke kanan sekitar 0,21 detik menahan mobil di Hiking-path Ford hingga 2,54 detik di bawah 0,18 km/jam. Di Off-trail Ford koreksi yang sama menahan mobil sekitar 1,14 detik di bawah ambang itu. Keduanya gagal mencapai akhir dalam 5,33 detik.
- **Pengaruh model basah.** Pada Off-trail Ford, input gas penuh dan belok analog ke kanan yang identik macet dengan model basah standar, tetapi mencapai akhir ketika penalti basah dinonaktifkan hanya di memori untuk uji A/B. Di lokasi South Mid, mobil masih tertahan dengan penalti basah dinonaktifkan, dan collision proxy mencatat kontak dengan dahan serta scree. Geometri dapat menahan mobil secara mandiri.
- **Penalti saat ini bertumpuk.** Status basah global bisa aktif karena volume deteksi chassis. Laju target maju turun dari 4,90 menjadi 3,06 km/jam dan bodi mendapat drag. Roda dengan kontak di bawah permukaan juga kehilangan 21% perintah gaya, dan parameter `frictionSlip` turun dari 1,42 ke 0,80. Perubahan angka tersebut adalah tuning solver. Ini belum merupakan pengukuran koefisien gesek karet di batu basah.
- **Material tanah kering.** Parameter kontak ban saat ini memakai setelan kering yang sama untuk tanah, batu, dan permukaan lain. Material visual tanah, lumpur, dan batu bisa berbeda tanpa perbedaan traksi yang setara. Perilaku permukaan perlu didefinisikan di fisika berdasarkan kontak.

## Prioritas dan target uji untuk pass berikutnya

| Prioritas | Arah perubahan | Kriteria uji |
|---|---|---|
| 1. Tenaga dan kontrol pelan | Pisahkan laju merayap dari torsi yang tersedia. Tambahkan input progresif untuk keyboard dan rem motor yang terukur. Tuning berdasarkan beban roda dan permukaan aktual | Start dari diam, merayap 0,3–0,8 km/jam, berhenti, dan berangkat lagi pada ramp tanah padat 15° dan 25°. Uji 30° sebagai tantangan kering dengan grip baik. Ukur mundur, slip, kontak, dan gaya roda |
| 2. Jalur biasa dan cara keluar sungai | Beri jalur hiking tanah padat yang kontinu dan bisa dinavigasi dengan santai. Pertahankan slope teknis, akar besar, dan sungai dalam sebagai cabang pilihan. Sediakan lintasan kering atau penyeberangan dangkal dengan tepian landai dan terlihat | Bisa menjelajah area sekitar start tanpa masuk sungai. Ford mudah lulus dari tengah dan beberapa posisi awal bergeser sekitar 5–10 cm, dengan koreksi kemudi dan stop–start. Kalau jalur menyimpang ke batu, pemain bisa mundur dan mencapai salah satu tepi tanpa reset |
| 3. Bobot dan kontak | Ukur gaya vertikal per roda, kontak guard, skid, dan diferensial, serta putaran dan slip ban. Tuning distribusi bobot, inersia, damping, dan traksi dari data | Tes satu roda melintasi akar, berhenti di bebatuan, lalu naik atau mundur dari kondisi dua dan tiga roda kontak. Progres dan pelepasan mengikuti titik tumpu yang terlihat |
| 4. Kamera dan alat review | Cegah batang dan pakis menutup mobil saat manuver lambat. Beri ruang lihat ke roda serta garis keluar di air. Pertimbangkan reset terpisah untuk lokasi uji | Rintangan dan roda terlihat saat mendekat. Uji rollover dapat direkam dengan pemicu terlihat. Fungsi reset lokasi uji dan pulang ke start dibedakan jika mode review membutuhkannya |

Sudut dan laju di tabel adalah target desain prototipe. Keberhasilan pada permukaan nyata tetap bergantung pada grip dan geometri.

## Evaluasi tambahan dari Skydive

Sesi sekitar 8½ menit. Kontrol 6/10, gameplay 7/10, experience 7/10. Pemain merasakan skala mini dan kerja suspensi, menikmati memilih garis dan mundur untuk recovery, serta masih ingin menjelajah ketika sesi dihentikan. Rem Space efektif. Gas digital sulit dimodulasi, pakis menutup pemicu rollover di Exposed Roots, dan sudut chase rendah menyulitkan pembacaan kedalaman atau roda yang masih menapak di sungai. Pada beberapa batu pemain berhasil mundur tanpa reset. Audio tidak tersedia dalam sesi remote. Splash terlihat, sedangkan debu dan lumpur belum terkonfirmasi.

Reset Rocky Climb ke South Approach cocok dengan perilaku kode saat ini. Tombol R memilih lokasi `start` sebelum reset. Temuan Skydive menunjukkan perilakunya membingungkan saat lokasi uji sudah dipilih. Insiden rollover tidak cukup terlihat untuk memastikan pemicu.

Audit memakai GLB dan Rapier yang dipakai prototipe. Uji A/B hanya mematikan model basah pada instance lokal di memori, dengan collision mesh yang sama. Tidak ada perubahan ke kode game, tuning, collision mesh, atau file Blender. [Implementasi Rover](../src/rover.js) · [Input dan reset](../src/main.js) · [Query medan](../src/terrain.js) · [Hasil uji dasar](physics-results.json)

