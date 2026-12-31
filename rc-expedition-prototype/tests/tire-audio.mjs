import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// Run with node tests/tire-audio.mjs. Use the same Web Audio graph as gameplay.
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.RC_CHROMIUM });
  const page = await browser.newPage();
  await page.goto(new URL('src/forest-audio.js', server.resolvedUrls.local[0]).href);
  const result = await page.evaluate(async () => {
    const { ForestAudio } = await import('/src/forest-audio.js');
    const ctx = new OfflineAudioContext(2, 96000, 48000);
    const audio = new ForestAudio([]);
    audio.offline = true;
    audio.setup(ctx);
    await audio.tiresReady;
    audio.level(.7, false);
    const origin = { x: 0, y: 0, z: 0 };
    const totals = [];
    let frame = 0;
    function drive(surface, speed, contact = true, impact = 0) {
      const wheel = { surface, contact, speed, impact, slip: 0, normalLoad: 5, spin: speed, patchSpeed: speed };
      const sample = { speed, wheelSpeed: 0, servo: 0, slip: 0, load: 0, wheels: Array(4).fill(wheel) };
      for (let i = 0; i < 10; i++) {
        wheel.impact = i ? 0 : impact;
        audio.render(sample, origin, { ...origin, z: .5 }, { ...origin, z: -1 },
          { ...origin, y: 1 }, frame++ / 50);
      }
      totals.push(audio.tallies.gravel);
    }
    drive('soil', 0);
    drive('soil', 1);
    drive('gravel', 1, false);
    drive('gravel', 1);
    drive('gravel', 1);
    drive('gravel', 1, true, .8);
    drive('mud', .9);
    drive('soil', 0);
    const channel = (await ctx.startRendering()).getChannelData(0);
    const peak = (start, end) => channel.slice(start, end).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    return { totals, dirt: !!audio.soil, mud: !!audio.mud, hits: audio.buffers.gravel.map(b => b.duration),
      idle: peak(0, 9000), rolling: peak(12000, 19000), stopped: peak(90000, 96000) };
  });
  assert.ok(result.dirt && result.mud);
  assert.deepEqual(result.hits, [.25, .25, .25]);
  assert.deepEqual(result.totals, [0, 0, 0, 1, 1, 2, 2, 2]);
  assert.ok(result.idle < .0001 && result.rolling > .001 && result.stopped < .0001);
  console.log('Tire audio passed', result);
} finally {
  await browser?.close();
  await server.close();
}
