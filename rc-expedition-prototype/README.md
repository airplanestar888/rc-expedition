
# RC Expedition prototype

Run from this directory and open [127.0.0.1:4173](http://127.0.0.1:4173/).

    npm ci
    npm run dev -- --port 4173

## Maps

The game opens on Track. Crossing the finish line shows a card that leads to the next stage. Any map can also be opened from the switcher at the top.

1. [Track](http://127.0.0.1:4173/): the road from RC-Forest-Track-v01.blend, with a bridge, mud, five checkpoints and a finish.
2. [Flags](http://127.0.0.1:4173/?flags): one lap of the easy woodland loop.
3. [Forest](http://127.0.0.1:4173/?technical): the technical terrain. One lap of about 29 m around the whole forest: the hiking trail, the bridge, the rocky climb, the north ridge, the east valley, the stream, the south-east hill and back to the start.

The clock starts with the first throttle input from the start line, and gates count in order. **R** resets the stage. On Forest it returns to the last checkpoint with the clock running, and **Shift + R** starts over. **node tests/stages.mjs** finishes Flags and Forest with keyboard input.

**node tests/road.mjs** drives the whole road on three lines. To export the map again, run Blender in background mode on the track file with tools/export_assets.py, mode **track**.

## Sore di Hutan

[Flags](http://127.0.0.1:4173/?flags) is an easy woodland loop. Follow the paper flags over the bridge, turn right on the far bank, and come back through shallow water. There is no forced steering. The original technical terrain is available from the map switcher or at [the technical trail](http://127.0.0.1:4173/?technical).

Use **WASD** or the **arrow keys** to drive, **Space** to brake, **Shift** for slow speed, **C** for a higher camera, **H** to hide or restore the interface, and **R** to reset the selected location. **Shift + R** returns to the start. The menu offers locations, graphics and sound volume. Tap **Suara mati** to enable audio. Touch controls appear on coarse pointers and small screens.

Both modes use the same 4WD vehicle. The main loop adds grounded slope assistance, steering damping and a short coast. **Sinematik** adds depth-dependent focus and highlight glow. **Ringan** skips the lens pass and reduces foliage, reflections and shadow resolution. The technical route retains the original obstacles, crawling speed, wheel telemetry and uphill physics.

Run **node tests/forest-loop.mjs** to test short key taps, neutral and brake distances, hill restarts, the opening straight and a full circuit with discrete steering. **npm test** includes both the original terrain tests and the loop checks. The original recording scripts still target the technical terrain.

## Original technical route

Drive with **WASD** or the **arrow keys**, hold **Shift** to crawl, and brake with **Space**. **R** resets the selected test location. **Shift + R** or **Kembali ke awal** returns to the hiking trail. You can follow the dry trail and footbridge or explore the stream, roots and rocky lines. The suspension display shows contact, compression in millimetres, and sustained slip. Blue means a tire is in the stream.

## Assets and simulation

The two Meshopt-compressed assets in [public/assets](public/assets) use meters and Y-up coordinates. The crawler faces +Z and wheel meshes spin around their local X pivots. Each axle and shock also retains its original rendered geometry, with the assembly driven by the four suspension measurements. Blender export takes place in memory via [tools/export_assets.py](tools/export_assets.py).

Rapier runs at 180 Hz. Each tire samples the surface across its footprint, and the best support ray is fed into the vehicle controller. Inset solid tire guards and a CCD-enabled chassis handle obstruction contacts. The low-speed controller budgets torque for grade and shares it among supported tires. Rock, dirt, gravel and wood get contact-specific grip. Submerged tread reduces grip and adds depth-dependent drag. Water itself is a set of sensor volumes above the collidable bed.

The hiking trail and ford relief are fitted to the imported world mesh before building render and collision geometry. The dry footbridge adds a matching solid deck and rails. The source Blender and GLB files are the baseline assets.

## Review

    npm test
    npm run test:browser
    npm run record

The browser commands use the running local server. They require Playwright Chromium. The recording command also uses FFmpeg to encode the captured browser frames.

[Physics measurements](review/physics-results.json) cover dimensions, wheel pivots, braking, barrier impacts, dry ramp starts, drag brake, the hiking trail and footbridge, roots, both fords, rocky climb and downhill. The ford checks start off-centre and stop in the water before resuming the crossing.

The solid tire guards sit about 9 mm inside the visible tread. Tread can overlap sharp edges by a few millimetres, and a more direct line through the large slabs can stall or high-center. The axle roll and spring movement follow wheel contact, with tire deformation represented by the footprint samples rather than a deformable tire.



## Forest visual pass

The playable camera uses clearance rays around its near plane and moves to a clear shoulder when the straight rear view is blocked. Over rough ground and in Crawl mode it rises to reveal the line ahead. Ferns and undergrowth give way along the sightline.

[Before and after](review/RC-Expedition-Forest-Comparison.png) use the same camera position, aim point, field of view and vehicle pose. The [creek view](review/RC-Expedition-Creek.png) was captured during a live water trigger.

The local visual asset pack includes CC0 material scans and a woodland HDRI. It uses packed WebP maps and a 512 px environment map, totaling about 2.2 MB. Render meshes are tiled for culling, the leaf litter and twigs are instanced, and the creek uses a small, rate-limited reflection target. [Texture and lighting sources](public/forest/sources.json) · [Poly Haven CC0 license](https://polyhaven.com/license)

    npm run test:camera
    npm run review:forest

The review command uses the running local server and the saved pre-pass camera. Set RC_TEST_URL to point it at another local instance.



## Live forest and sound

High graphics adds full canopy instances, all sun shafts, and the local creek reflection. Low reduces foliage density and shadow resolution, and uses the woodland environment reflection on water. Fern and canopy textures use [CC0 scan atlases](public/forest/foliage-sources.json) on original instanced geometry.

Wheel contact, rolling speed, sideways slip and contact surface drive the tire effects. Damp banks emit mud, stream entry produces droplets and short wakes, and dry dust is limited to grounded tires on soil or gravel. The same measurements control the original Web Audio motor, gears, steering servo and surface sounds. Motor pitch follows wheel speed, not the throttle; load makes it louder and water muffles it. Tires are heard on what they touch: soil, gravel, mud, bridge planks or water, and airborne tires are silent on the ground layer. Wind comes in gusts that move the leaves with it. Sound is on by default and starts with the first key or click, as browsers require. Use the **Sound on** button to mute it, or the master volume slider. The choice is remembered. Ambient sound sources are positioned in the scene.

    npm run record:atmosphere

This runs the local browser checks and captures dry dirt, the rocky climb and a ford. Captured game frames and audio share the physics clock, so screenshot rendering speed does not stretch the run. The recording uses the same procedural audio graph as gameplay.



## Log perjalanan

Tekan **L** saat bermain untuk melihat lokasi, koordinat, tombol, gas, arah, kecepatan, kemiringan, jumlah ban yang menapak, penghalang dan waktu per frame. Menu **Simpan log perjalanan** mengekspor sampel terakhir dari tab ini. Pada server pengembangan lokal, VITE_DRIVE_LOG=1 di .env.development juga mengaktifkan penulisan otomatis ke drive-logs/play.log. Sesi pengujian dengan ?test dipisahkan ke probe.log. Setiap file dirotasi setelah sekitar 5 MB dan menyimpan satu file sebelumnya. Versi build tidak mengirim data ke server.

[Peta jejak lokal](http://127.0.0.1:4173/review/jejak.html) membandingkan percobaan yang direkam sebelum dan sesudah perbaikan. Pilih **Buka log permainan** untuk melihat file ekspor atau sesi terakhir dari play.log. **npm run test:trace** merekam ulang skenario sesudah perbaikan tanpa menyentuh rekaman awal.

Sampel diambil setiap 0,05 detik simulasi selama bergerak, saat input berubah, dan ketika reset. Kolom t mengukur detik simulasi sejak reset. wallMs adalah waktu peramban dalam milidetik sejak navigasi dan frameMs adalah jeda frame. X dan Z adalah koordinat horizontal dalam meter, Y adalah ketinggian. Arah 0° menghadap −Z, 90° menghadap +X. Nilai speed negatif berarti kendaraan bergerak mundur. tires mencatat tumpuan ban depan kiri, depan kanan, belakang kiri dan belakang kanan. limitedBy menandai pohon atau pagar di depan atau belakang yang membatasi laju.

## Penggerak 4WD dan kontak ban

Roda yang menggantung tetap menerima torsi motor. Putaran bebas mengikuti gas dan arah maju atau mundur. Hanya roda yang menapak dapat meneruskan gaya ke tanah. Model ini memungkinkan perbedaan putaran antara roda. Parameter inersia dan grip adalah setelan game, bukan hasil pengukuran kendaraan tertentu.

Di jalur santai, penggerak membagi tenaga menurut beban dan grip masing-masing ban pada tanah, kayu, kerikil, batu, lumpur dan air. Di lumpur, ban ambles sekitar 5 mm, tarikan lebih berat dan roda sedikit selip; tanah basah di tepi sungai setengahnya. Efek lumpur ini hanya di jalur santai. Gaya reaksi kontak mengubah putaran ban. Di jalur teknis, Rapier tetap mengatur batas traksi. Kedua mode menggunakan putaran ban untuk animasi dan audio. Bantuan tanjakan tetap aktif di jalur santai. Mendekati pohon atau pagar mengurangi laju tanpa mengunci mobil saat gas ditekan.

Tekan **L** untuk membaca baris FL, FR, RL, RR (depan kiri, depan kanan, belakang kiri, belakang kanan). RPM bertanda negatif saat ban berputar mundur. Beban dan gaya longitudinal adalah nilai simulasi dalam newton. Slip adalah selisih relatif antara laju tapak dan gerak titik kontak, dihaluskan selama beberapa langkah simulasi. File JSON juga memuat torsi motor dalam N·m di kolom wheels[].torqueNm. Pengukuran berasal dari simulasi 180 Hz dan dicatat pada 20 Hz serta saat input berubah.

**node tests/wheels.mjs** menulis [hasil uji tiap ban](review/wheel-results.json). Uji mencakup putaran bebas, satu ban dan satu gandar terangkat, permukaan berbeda di kiri dan kanan, undakan, dan mundur setelah tertahan pagar.
