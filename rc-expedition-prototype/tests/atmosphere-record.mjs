
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { access, mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { scenarios, testDriver } from './routes.mjs';

const out = new URL('../review/', import.meta.url);
const origin = new URL(process.env.RC_TEST_URL || 'http://127.0.0.1:4173/');
origin.searchParams.set('test', '');
origin.searchParams.set('technical', '');
origin.searchParams.set('capture', '');
origin.searchParams.set('quality', 'high');
await mkdir(out, { recursive: true });

let executablePath;
try {
  await access(chromium.executablePath());
} catch (error) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) throw error;
  const cache = join(process.env.LOCALAPPDATA, 'ms-playwright');
  const folder = (await readdir(cache)).filter(name => /^chromium-\d+$/.test(name)).sort().at(-1);
  if (!folder) throw error;
  executablePath = join(cache, folder, 'chrome-win64', 'chrome.exe');
}

const browser = await chromium.launch({ executablePath, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 626 }, deviceScaleFactor: 1 });
page.setDefaultTimeout(35_000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

const shot = name => page.screenshot({ path: fileURLToPath(new URL(name + '.png', out)) });
const sound = () => page.evaluate(() => window.rcProbe.soundStats());

try {
  await page.goto(origin.href);
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 75_000 });
  assert.equal(await page.locator('body').getAttribute('data-ready'), 'true', errors.join('\n'));
  assert.equal(await page.locator('#sound').textContent(), 'Sound on');
  await page.locator('#menu summary').click();
  await page.locator('#menu summary').click();
  await page.waitForFunction(() => window.rcProbe.soundStats().running && window.rcProbe.soundStats().peak > .001);
  await page.locator('#volume').evaluate(input => {
    input.value = '76';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.equal((await sound()).volume, 0.76);
  await page.locator('#sound').click();
  await page.waitForFunction(() => window.rcProbe.soundStats().muted && window.rcProbe.soundStats().peak < .0015);
  await page.locator('#sound').click();
  await page.waitForFunction(() => !window.rcProbe.soundStats().muted && window.rcProbe.soundStats().peak > .001);

  const high = await page.evaluate(() => window.rcProbe.visualStats());
  await page.locator('#menu summary').click();
  await page.locator('#graphics').selectOption('low');
  await page.evaluate(() => window.rcProbe.capture(null, 1, { brake: true }));
  const low = await page.evaluate(() => window.rcProbe.visualStats());
  assert.ok(low.activePlants < high.activePlants && low.activeShafts < high.activeShafts &&
    low.pixelRatio < high.pixelRatio, 'Low graphics did not reduce render work');
  await page.locator('#graphics').selectOption('high');
  await page.evaluate(() => window.rcProbe.capture('start', 0, {}));
  await page.addStyleTag({ content: '.top,.bottom{display:none!important}' });
  await shot('RC-Expedition-Atmosphere');

  const config = JSON.parse(await readFile(new URL('../public/assets/terrain.json', import.meta.url), 'utf8'));
  const tracks = scenarios(config.defaultSpawn).filter(item => ['roots', 'climb', 'ford'].includes(item.id));
  tracks.sort((a, b) => ['roots', 'climb', 'ford'].indexOf(a.id) - ['roots', 'climb', 'ford'].indexOf(b.id));
  const pass = [];
  const fps = 16;
  const frameDir = await mkdtemp(join(tmpdir(), 'rc-expedition-atmosphere-'));
  const audioFrames = [];
  let frameNumber = 0;

  // Render the fixed physics clock to frames, independent of browser paint speed.
  // Sound parameters captured at these same frames are replayed by the Web Audio graph.
  async function captureFrame(input) {
    const steps = Math.round((frameNumber + 1) * 180 / fps) - Math.round(frameNumber * 180 / fps);
    const frame = await page.evaluate(({ steps, input }) => {
      window.rcProbe.capture(null, steps, input);
      const image = window.rcProbe.frameImage();
      return { image, sound: window.rcProbe.frameAudio(), snapshot: window.rcProbe.snapshot() };
    }, { steps, input });
    const name = 'frame-' + String(frameNumber++).padStart(4, '0') + '.jpg';
    await writeFile(join(frameDir, name), Buffer.from(frame.image, 'base64'));
    audioFrames.push(frame.sound);
    return frame.snapshot;
  }

  // Lower render load on the software renderer; the review still uses the high preset.
  if (high.software) await page.locator('#graphics').evaluate(select => {
    select.value = 'low';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  for (let i = 0; i < 8; i++) await captureFrame({ brake: true });
  for (const test of tracks) {
    const route = testDriver(test);
    const location = test.id === 'roots' ? 'rootLine' : test.id;
    const prior = await page.evaluate(() => window.rcProbe.effectsStats());
    await page.evaluate(site => window.rcProbe.capture(site, 0, {}), location);
    let snapshot = await page.evaluate(() => window.rcProbe.snapshot());
    let completed = false;
    let spoke = false;
    let ticks = 0;
    const firstFrame = frameNumber;
    for (; ticks < 111; ticks++) {
      const frame = route(snapshot);
      if (frame.done) {
        completed = true;
        break;
      }
      snapshot = await captureFrame(frame.input);
      if (test.water && ticks > 13 && !spoke && snapshot.wet) {
        await shot('RC-Expedition-Splash');
        spoke = true;
      }
    }
    assert.ok(completed, test.label + ' did not finish in the browser');
    for (let stop = 0; stop < 5; stop++) await captureFrame({ brake: true });
    const after = await page.evaluate(() => window.rcProbe.effectsStats());
    pass.push({ surface: test.label, ticks, startsAt: +(firstFrame / fps).toFixed(2),
      seconds: +((frameNumber - firstFrame) / fps).toFixed(2),
      emitted: Object.fromEntries(Object.entries(after).map(([name, value]) => [name, value - prior[name]])) });
    console.log(test.label, pass.at(-1));
  }

  const clipAudio = await page.evaluate(({ frames, fps }) => window.rcProbe.recordAudio(frames, fps),
    { frames: audioFrames, fps });
  const audioFile = join(frameDir, 'game-audio.wav');
  await writeFile(audioFile, Buffer.from(clipAudio.base64, 'base64'));
  const destination = fileURLToPath(new URL('RC-Expedition-Forest-Sound-Drive.mp4', out));
  const render = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps),
    '-i', join(frameDir, 'frame-%04d.jpg'), '-i', audioFile, '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'fast', '-crf', '19',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-shortest', destination],
  { encoding: 'utf-8' });
  assert.equal(render.status, 0, render.error?.message || render.stderr);

  const fx = await page.evaluate(() => window.rcProbe.effectsStats());
  const tones = { ...(await sound()), ...clipAudio.tallies };
  assert.ok(fx.dust > 8 && fx.splash > 15 && fx.ripples > 8);
  assert.ok(fx.mud > 2 && fx.wetDust === 0, 'Wet/dry emission separation failed');
  assert.ok(tones.gravel > 3 && tones.wet > 2 && tones.suspension >= 1 && tones.birds >= 1);
  assert.deepEqual(errors, []);
  const report = { interaction: { startsSilent: true, volume: tones.volume, mutePassed: true },
    audio: tones, particles: fx, routes: pass, clip: { fps, frames: frameNumber, audioClock: 'gameplay telemetry' }, high, low, errors };
  await writeFile(new URL('atmosphere-results.json', out), JSON.stringify(report, null, 2) + '\n');
  console.log('Verified sound activation, mute, volume, dry and wet effects, and saved the gameplay recording.');
} finally {
  await browser.close();
}

