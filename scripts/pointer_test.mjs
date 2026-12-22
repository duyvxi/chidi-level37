import puppeteer from 'puppeteer-core';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--mute-audio'],
  defaultViewport: { width: 1000, height: 620, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
await page.click('#startBtn');
await page.waitForFunction(() => window.__game.state === 'playing', { timeout: 8000 });
await new Promise((r) => setTimeout(r, 400));
const lock0 = await page.evaluate(() => !!document.pointerLockElement);
const yaw0 = await page.evaluate(() => window.__game.input.yaw);
if (!lock0) await page.mouse.click(500, 300);
await new Promise((r) => setTimeout(r, 300));
const lock1 = await page.evaluate(() => !!document.pointerLockElement);
await page.mouse.move(560, 300, { steps: 4 });
await new Promise((r) => setTimeout(r, 200));
const yaw1 = await page.evaluate(() => window.__game.input.yaw);
const lockLostPause = await page.evaluate(async () => {
  if (document.pointerLockElement) document.exitPointerLock();
  await new Promise((r) => setTimeout(r, 250));
  return window.__game.state;
});
console.log(JSON.stringify({ lock0, lock1, yaw0, yaw1, dYaw: yaw1 - yaw0, lockLostPause }));
await browser.close();
