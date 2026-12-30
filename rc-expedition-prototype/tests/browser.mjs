
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { scenarios, testDriver } from './routes.mjs';

const origin = process.env.RC_TEST_URL || 'http://127.0.0.1:4173/';
const review = fileURLToPath(new URL('../review/', import.meta.url));
const capture = process.argv.includes('--record');
await fs.mkdir(review, { recursive: true });
let browserPath;
try {
  await fs.access(chromium.executablePath());
} catch (error) {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) throw error;
  const cache = join(process.env.LOCALAPPDATA, 'ms-playwright');
  const folder = (await fs.readdir(cache)).filter(name => /^chromium-\d+$/.test(name)).sort().at(-1);
  if (!folder) throw error;
  browserPath = join(cache, folder, 'chrome-win64', 'chrome.exe');
}
const browser = await chromium.launch({ executablePath: browserPath, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', error => errors.push(error.message));

async function open(mode) {
  const url = new URL(origin);
  url.searchParams.set('test', '');
  if (mode !== 'capture') url.searchParams.set('flags', '');
  if (mode === 'capture') { url.searchParams.set('capture', ''); url.searchParams.set('technical',''); }
  await page.goto(url.href);
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 75_000 });
  assert.equal(await page.locator('body').getAttribute('data-ready'), 'true');
  assert.equal(await page.locator('#loading').isVisible(), false);
  assert.ok(await page.locator('#loading-progress').evaluate(progress => progress.value === progress.max),
    'Gameplay opened before graphics preparation finished');
  assert.equal(await page.locator('#graphics').count(), 0);
  const render = await page.evaluate(() => window.rcProbe.visualStats());
  assert.equal(render.activeShafts, render.shafts);
}
const snapshot = () => page.evaluate(() => window.rcProbe.snapshot());

try {
  await open('keyboard');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('#camera').textContent(), 'Close view');
  assert.equal(await page.locator('#sound').textContent(), 'Sound on');
  assert.equal(await page.locator('#location option:checked').textContent(), 'Forest trail');
  const before = await snapshot();
  await page.keyboard.press('KeyL');
  assert.ok(before.wheels.every(wheel => wheel.contact));
  assert.ok(Math.hypot(...before.camera.map((value, i) => value - before.position[i])) < 1.35);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(start => {
    const s = window.rcProbe.snapshot();
    return Math.hypot(s.position[0] - start[0], s.position[2] - start[2]) > 0.24;
  }, before.position, { timeout: 20_000 });
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.rcProbe.snapshot().wheels[0].steering > 0.24,
    null, { timeout: 12_000 });
  const driving = await snapshot();
  const panel = await page.locator('#drive-log').textContent();
  assert.match(panel, /Throttle/);
  assert.match(panel, /RPM.*Load.*Force.*Slip.*Surface/);
  for (const id of ['FL', 'FR', 'RL', 'RR']) assert.ok(panel.includes(id));
  const trace = await page.evaluate(() => window.rcProbe.trace());
  assert.ok(trace.some(row => row.gas > 0 && row.wheels.slice(2).every(w => w.rpm > 0 && w.forceN > 0)));
  await page.keyboard.press('KeyL');
  assert.ok(driving.visuals.every((w, i) => Math.abs(w.position[1] - driving.wheels[i].y) < 0.004),
    'Rendered wheels did not follow the suspension');
  assert.ok(driving.visuals.some((w, i) => Math.abs(w.rotation[0] - before.visuals[i].rotation[0]) > 0.01),
    'Drive wheels did not rotate');
  assert.ok(driving.wheels[0].steering > driving.wheels[1].steering && driving.wheels[2].steering === 0);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('KeyW');
  await page.keyboard.down('Space');
  await page.waitForFunction(() => Math.abs(window.rcProbe.snapshot().speed) < 0.10,
    null, { timeout: 14_000 });
  await page.keyboard.up('Space');
  await page.keyboard.press('KeyR');
  await page.waitForFunction(start => {
    const s = window.rcProbe.snapshot();
    return Math.hypot(s.position[0] - start[0], s.position[2] - start[2]) < 0.10;
  }, before.position, { timeout: 14_000 });
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.rcProbe.snapshot().speed > 0.45, null, { timeout: 15_000 });
  await page.keyboard.up('ArrowUp');
  await page.locator('#menu summary').click();
  await page.locator('#location').selectOption('bridge');
  const bridgeStart = await snapshot();
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(start => {
    const s = window.rcProbe.snapshot();
    return Math.hypot(s.position[0] - start[0], s.position[2] - start[2]) > 0.09;
  }, bridgeStart.position, { timeout: 15_000 });
  assert.ok(Math.abs((await snapshot()).speed) < 0.58, 'Shift did not limit slow speed');
  await page.keyboard.press('KeyC');
  assert.equal(await page.locator('#camera').textContent(), 'High view');
  await page.keyboard.press('KeyC');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Shift');
  await page.keyboard.press('KeyR');
  const bridgeReset = await snapshot();
  assert.equal(await page.locator('#location').inputValue(), 'bridge');
  assert.ok(Math.hypot(bridgeReset.position[0] - bridgeStart.position[0], bridgeReset.position[2] - bridgeStart.position[2]) < 0.06);
  await page.keyboard.press('Shift+KeyR');
  assert.equal(await page.locator('#location').inputValue(), 'start');
  assert.deepEqual(errors, []);
  console.log('Browser keyboard, Crawl speed, steering/suspension visuals, braking, chase view and both reset actions passed.');

  if (capture) {
    await open('capture');
    const frames = await fs.mkdtemp(join(tmpdir(), 'rc-expedition-frames-'));
    console.log('Recording actual browser physics frames to', frames);
    const config = JSON.parse(await fs.readFile(new URL('../public/assets/terrain.json', import.meta.url), 'utf-8'));
    let n = 0;
    let selected = false;
    const clips = [];
    for (const scenario of scenarios(config.defaultSpawn).filter(x => x.id !== 'eastFord')) {
      const run = testDriver(scenario);
      const key = scenario.id === 'roots' ? 'rootLine' : scenario.id;
      await page.evaluate(site => window.rcProbe.capture(site, 0, {}), key);
      const begin = n;
      let finished = false;
      let brakeFrames = 0;
      let wetFrames = 0;
      for (let frame = 0; frame < 115; frame++) {
        const status = run(await snapshot());
        finished ||= status.done;
        await page.evaluate(input => window.rcProbe.capture(null, 12, input), finished ? { brake: true } : status.input);
        const sample = await snapshot();
        if (sample.inSensor) wetFrames++;
        const frameName = 'frame-' + String(n++).padStart(4, '0') + '.jpg';
        await page.screenshot({ path: join(frames, frameName), type: 'jpeg', quality: 87, timeout: 25_000 });
        if (!selected && scenario.id === 'roots' && frame >= 11) {
          await page.screenshot({ path: join(review, 'browser-drive.png') });
          selected = true;
        }
        if (finished && ++brakeFrames >= 6) break;
      }
      assert.ok(finished, 'Browser demo did not finish ' + scenario.label);
      if (scenario.water) assert.ok(wetFrames >= 10);
      clips.push({ label: scenario.label, frames: n - begin, wetFrames });
      console.log('Recorded', scenario.label, n - begin, 'frames.');
    }
    const render = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '15',
      '-i', join(frames, 'frame-%04d.jpg'), '-an', '-c:v', 'libx264', '-crf', '21',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(review, 'RC-Expedition-Driving-Demo.mp4')],
    { encoding: 'utf-8' });
    if (render.status !== 0) throw new Error(render.error?.message || render.stderr);
    await fs.writeFile(join(review, 'browser-results.json'), JSON.stringify({
      keyboard: ['W', 'ArrowLeft', 'ArrowUp', 'Space', 'R'], errors, clips,
      viewport: [960, 600], fps: 15, frames: n,
    }, null, 2) + '\n');
    console.log('Driving demo encoded.', n, 'frames.');
  }
} finally {
  await browser.close();
}

