// Headless capture harness: node tools/shot.mjs --t=0,3,6 --w=1280 --h=720 --name=f [--q=shadow=2048] [--cam=x,y,z,tx,ty,tz]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('/usr/local/lib/node_modules/');
const { chromium } = require('playwright');
const args = Object.fromEntries(process.argv.slice(2).map(a => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true]; }));
const W = +(args.w || 1280), H = +(args.h || 720);
const times = String(args.t ?? '0').split(',').map(Number);
const out = args.out || 'shots';
const name = args.name || 'f';
const file = args.file || '/workspace/ufo-landing/ufo-landing.html';
const extra = args.q ? '&' + args.q : '';
const cam = args.cam ? '&cam=' + args.cam : '';
const wait = +(args.wait || 240000);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/usr/local/bin/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 6).join('\n')));
const t0 = Date.now();
let ok = true;
try {
  await page.goto('file://' + file + '?shot=1' + extra + cam, { timeout: 240000 });
  await page.waitForFunction('window.__ufo && window.__ufo.ready', null, { timeout: wait });
  console.log('ready after ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  for (const t of times) {
    const ms = await page.evaluate((t) => window.__ufo.setTime(t), t);
    await page.screenshot({ path: path.join(out, name + '_' + String(t).replace('.', 'p') + '.png'), timeout: 180000 });
    console.log('t=' + t + ' render ' + Math.round(ms) + 'ms');
  }
  console.log(JSON.stringify(await page.evaluate(() => window.__ufo.info())));
} catch (e) {
  ok = false;
  console.log('FAILED: ' + e.message.split('\n')[0]);
  try { console.log('state: ' + JSON.stringify(await page.evaluate(() => ({ ufo: typeof window.__ufo, ready: window.__ufo && window.__ufo.ready })))); } catch (e2) { console.log('no page state: ' + e2.message.split('\n')[0]); }
}
if (logs.length) console.log(logs.slice(0, 60).join('\n'));
await browser.close();
process.exit(ok ? 0 : 1);
