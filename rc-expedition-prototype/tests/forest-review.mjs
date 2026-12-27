
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { access, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

let executablePath;
try { await access(chromium.executablePath()); } catch {
  executablePath = join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
}
const out = new URL('../review/', import.meta.url);
const pose = JSON.parse(await readFile(new URL('visual-reference-camera.json', out), 'utf-8'));
const browser = await chromium.launch({ executablePath, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const page = await browser.newPage({ viewport: { width: pose.viewport[0], height: pose.viewport[1] }, deviceScaleFactor: 1 });
const failures = [];
page.on('console', message => {
  if (message.type() === 'error') failures.push(message.text());
});
page.on('pageerror', error => failures.push(error.message));
const base = process.env.RC_TEST_URL || 'http://127.0.0.1:4173/';
const snap = label => page.screenshot({path: fileURLToPath(new URL(label + '.png', out))});
try {
  const reviewTrail = process.argv.includes('--trail');
  await page.goto(base + '?test&capture&technical' + (reviewTrail ? '&quality=high' : ''));
  await page.waitForFunction(() => document.body.dataset.ready, null, { timeout: 55_000 });
  assert.equal(await page.locator('body').getAttribute('data-ready'), 'true', failures.join('\n'));
  await page.addStyleTag({ content: '.top,.bottom{display:none!important}' });
  if (reviewTrail) {
    await snap('RC-Expedition-Hiking-Trail');
    await page.evaluate(() => window.rcProbe.capture('bridge', 155, { throttle: 0.56 }));
    const bridge = await page.evaluate(() => window.rcProbe.snapshot());
    assert.ok(bridge.wheels.some(wheel => wheel.surface === 'Woodland_Footbridge'));
    assert.equal(bridge.wet, false);
    await snap('RC-Expedition-Dry-Footbridge');
    assert.deepEqual(failures, []);
    console.log('Captured the hiking start and dry footbridge.');
  } else {
    const actual = await page.evaluate(reference => {
      window.rcProbe.capture('start', 0, {});
      window.rcProbe.setReviewCamera(reference);
      return window.rcProbe.snapshot();
    }, pose);
    assert.ok(actual.camera.every((v,i) => Math.abs(v - pose.camera[i]) < 1e-8));
    assert.ok(actual.root.every((v,i) => Math.abs(v - pose.position[i]) < 1e-6));
    assert.ok(actual.rootRotation.every((v,i) => Math.abs(v - pose.rotation[i]) < 1e-6));
    await snap('RC-Expedition-After');
    const chaseStats=await page.evaluate(()=>window.rcProbe.visualStats());
    await page.evaluate(() => {
      window.rcProbe.setReviewCamera(null);
      window.rcProbe.capture('ford', 140, { throttle: 0.47 });
    });
    await snap('RC-Expedition-Creek');
    const fordStats=await page.evaluate(()=>window.rcProbe.visualStats());
    const wet = await page.evaluate(()=>window.rcProbe.snapshot().inSensor);
    assert.ok(wet, 'Creek review must show a live water trigger');
    await writeFile(new URL('visual-results.json', out), JSON.stringify({
      matchedCamera:true, matchedCrawlerPose:true, resolution:pose.viewport, errors:failures, chase:chaseStats, ford:fordStats, fordSensorActive:wet
    },null,2)+'\n');
    console.log('Matched camera and vehicle pose. Render statistics:', chaseStats, fordStats);
    assert.deepEqual(failures, []);
  }
} finally {
  await browser.close();
}

