
# RC Expedition prototype

From this directory, run the commands below with Node `^20.19.0` or `>=22.12.0`. Then open [127.0.0.1:4173](http://127.0.0.1:4173/).

    npm ci
    npx vite --host 127.0.0.1 --port 4173 --strictPort

## Maps

The game opens on Controls. Each stage has a completion card that leads to the next lesson. Any stage can also be opened from the switcher at the top.

1. [Controls](http://127.0.0.1:4173/) uses the forest road to practise driving forward, steering, braking, and reversing.
2. [Terrain](http://127.0.0.1:4173/?flags) is an untimed loop over a wooden bridge, dirt bends, and a shallow ford. Follow the paper flags through the loop.
3. [Challenge](http://127.0.0.1:4173/?technical) follows Red Ridge through three checkpoints. Cross the rock garden, follow the wide packed-earth lane past the used tires, drive through the mud and take the shallow ford or the shorter red suspension bridge. Climb the hill and turn south to finish.

Stage 3 uses [RC-Open-S-Trail.blend](../RC-Open-S-Trail.blend). The 104 × 88 Blender layout maps to 26 × 22 driving metres. Hide the route guides when editing. Export only the terrain meshes as Y-up GLB to `public/assets/rc-open-s.glb`, keeping object names intact. The water and collider definitions live in `public/assets/open-s.json`, and the shared route is in `src/ridge.json` with gates in `src/stages.js`. Running Blender with `tools/open_s.py` regenerates the Red Ridge files and overwrites manual changes.

The Challenge clock starts with the first throttle input, and checkpoints count in order. Use **Settings → Location** to practise individual spots. `node tests/stages.mjs` covers the control drills and verifies the Terrain and Challenge routes with keyboard input.

![Red Ridge river fork](review/red-ridge-fork.jpg)

**node tests/road.mjs** drives the whole road on three lines. To export the map again, run Blender in background mode on the track file with tools/export_assets.py, mode **track**.

## Controls and camera

- **WASD** or **arrow keys** drive and steer. Hold **Space** to brake or **Shift** to crawl.
- **C** switches between close and high chase views. **H** toggles the HUD.
- **R** resets the selected location. After you pass a checkpoint in a full Challenge run, **R** returns to the last checkpoint and keeps the clock running. **Shift + R** starts the stage over.
- **L** toggles the drive log.

Touch controls appear on coarse pointers and small screens. In Challenge, the suspension display shows tire contact, compression in millimetres, and sustained slip. Blue indicates a tire in the stream.

Every stage uses the same 4WD vehicle and Cinematic graphics with depth-dependent focus and highlight glow. Controls and Terrain add grounded slope assistance, steering damping, and a short coast. Challenge uses the technical driving tune.

Run `node tests/forest-loop.mjs` to test short key taps, neutral and brake distances, hill restarts, the opening straight, and a full Terrain loop with discrete steering.

## Assets and simulation

The [GLB assets](public/assets) use metres and Y-up coordinates. The crawler and both forest maps are Meshopt-compressed. Stage 3 shows orange flags along the active leg, a pair of yellow flags at the next checkpoint and checkered flags at the finish. The crawler faces +Z, and its wheel meshes spin around their local X pivots. The rendered axles and shocks move with the four suspension measurements. Re-export the crawler and maps with [tools/export_assets.py](tools/export_assets.py).

Rapier runs at 180 Hz. Each tire samples the surface across its footprint, and the best support ray is fed into the vehicle controller. Inset solid tire guards and a CCD-enabled chassis handle obstruction contacts. The low-speed controller budgets torque for grade and shares it among supported tires. Rock, dirt, gravel and wood get contact-specific grip. Submerged tread reduces grip and adds depth-dependent drag. Water itself is a set of sensor volumes above the collidable bed.

The hiking trail and ford relief are fitted to the imported world mesh before building render and collision geometry. The dry footbridge adds a matching solid deck and rails. The source Blender and GLB files are the baseline assets.

## Review

    npm test
    npm run build

For browser tests and recordings, start the local server and install Chromium for Playwright.

    npx playwright install chromium
    npm run test:browser
    npm run record

`npm run test:browser` checks live controls on Terrain. `npm run record` also captures a driving demo on Challenge. Recording commands use `ffmpeg` on your PATH to encode the captures.

[Physics measurements](review/physics-results.json) cover dimensions, wheel pivots, braking, barrier impacts, dry ramp starts, drag brake, the hiking trail and footbridge, roots, both fords, rocky climb and downhill. The ford checks start off-centre and stop in the water before resuming the crossing.

The solid tire guards sit about 9 mm inside the visible tread. Tread can overlap sharp edges by a few millimetres, and a more direct line through the large slabs can stall or high-center. The axle roll and spring movement follow wheel contact, with tire deformation represented by the footprint samples rather than a deformable tire.



## Forest visual pass

The playable camera uses clearance rays around its near plane and moves to a clear shoulder when the straight rear view is blocked. Over rough ground and in Crawl mode it rises to reveal the line ahead. Ferns and undergrowth give way along the sightline.

[Before and after](review/RC-Expedition-Forest-Comparison.png) use the same camera position, aim point, field of view and vehicle pose. The [creek view](review/RC-Expedition-Creek.png) was captured during a live water trigger.

The local visual asset pack includes CC0 material scans and a 512 px woodland HDRI. Render meshes are tiled for culling, the leaf litter and twigs are instanced, and the creek uses a small, rate-limited reflection target. [Texture and lighting sources](public/forest/sources.json) · [Poly Haven CC0 license](https://polyhaven.com/license)

    npm run test:camera
    npm run review:forest

The review command uses the running local server and the saved pre-pass camera. Set RC_TEST_URL to point it at another local instance.



## Live forest and sound

Cinematic graphics include the full canopy, sun shafts, and local creek reflection. Fern and canopy textures use [CC0 scan atlases](public/forest/foliage-sources.json) on original instanced geometry.

Wheel contact, rolling speed, sideways slip and contact surface drive the tire effects. Damp banks emit mud, stream entry produces droplets and short wakes, and dry dust is limited to grounded tires on soil or gravel. The same measurements control the original Web Audio motor, gears, steering servo and surface sounds. Motor pitch follows wheel speed, not the throttle; load makes it louder and water muffles it. Tires are heard on what they touch: soil, gravel, mud, bridge planks or water, and airborne tires are silent on the ground layer. Wind comes in gusts that move the leaves with it. Sound is on by default and starts with the first key or click, as browsers require. Use the **Sound on** button to mute it, or the master volume slider. The choice is remembered. Ambient sound sources are positioned in the scene.

    npm run record:atmosphere

This runs the local browser checks and captures dry dirt, the rocky climb and a ford. Captured game frames and audio share the physics clock, so screenshot rendering speed does not stretch the run. The recording uses the same procedural audio graph as gameplay.



## Log perjalanan

Tekan **L** saat bermain untuk melihat lokasi, koordinat, tombol, gas, arah, kecepatan, kemiringan, jumlah ban yang menapak, penghalang, dan waktu per frame. Pilih **Settings → Download drive log** untuk mengekspor sampel dari tab ini. Pada server pengembangan lokal, `VITE_DRIVE_LOG=1` di `.env.development` mengaktifkan penulisan otomatis ke `drive-logs/play.log`. Sesi `?test` ditulis ke `drive-logs/probe.log`. Setiap file dirotasi setelah sekitar 5 MB dan menyimpan satu file sebelumnya.

[Peta jejak lokal](http://127.0.0.1:4173/review/jejak.html) membandingkan percobaan yang direkam sebelum dan sesudah perbaikan. Pilih **Buka log permainan** untuk melihat file ekspor atau sesi terakhir dari play.log. **npm run test:trace** merekam ulang skenario sesudah perbaikan tanpa menyentuh rekaman awal.

Sampel diambil setiap 0,05 detik simulasi selama bergerak, saat input berubah, dan ketika reset. Kolom t mengukur detik simulasi sejak reset. wallMs adalah waktu peramban dalam milidetik sejak navigasi dan frameMs adalah jeda frame. X dan Z adalah koordinat horizontal dalam meter, Y adalah ketinggian. Arah 0° menghadap −Z, 90° menghadap +X. Nilai speed negatif berarti kendaraan bergerak mundur. tires mencatat tumpuan ban depan kiri, depan kanan, belakang kiri dan belakang kanan. limitedBy menandai pohon atau pagar di depan atau belakang yang membatasi laju.

## Penggerak 4WD dan kontak ban

Roda yang menggantung tetap menerima torsi motor. Putaran bebas mengikuti gas dan arah maju atau mundur. Hanya roda yang menapak dapat meneruskan gaya ke tanah. Model ini memungkinkan perbedaan putaran antara roda. Parameter inersia dan grip adalah setelan game, bukan hasil pengukuran kendaraan tertentu.

Di jalur santai, penggerak membagi tenaga menurut beban dan grip masing-masing ban pada tanah, kayu, kerikil, batu, lumpur dan air. Di lumpur, ban ambles sekitar 5 mm, tarikan lebih berat dan roda sedikit selip; tanah basah di tepi sungai setengahnya. Efek lumpur ini hanya di jalur santai. Gaya reaksi kontak mengubah putaran ban. Di jalur teknis, Rapier tetap mengatur batas traksi. Kedua mode menggunakan putaran ban untuk animasi dan audio. Bantuan tanjakan tetap aktif di jalur santai. Mendekati pohon atau pagar mengurangi laju tanpa mengunci mobil saat gas ditekan.

Tekan **L** untuk membaca baris FL, FR, RL, RR (depan kiri, depan kanan, belakang kiri, belakang kanan). RPM bertanda negatif saat ban berputar mundur. Beban dan gaya longitudinal adalah nilai simulasi dalam newton. Slip adalah selisih relatif antara laju tapak dan gerak titik kontak, dihaluskan selama beberapa langkah simulasi. File JSON juga memuat torsi motor dalam N·m di kolom wheels[].torqueNm. Pengukuran berasal dari simulasi 180 Hz dan dicatat pada 20 Hz serta saat input berubah.

**node tests/wheels.mjs** menulis [hasil uji tiap ban](review/wheel-results.json). Uji mencakup putaran bebas, satu ban dan satu gandar terangkat, permukaan berbeda di kiri dan kanan, undakan, dan mundur setelah tertahan pagar.
