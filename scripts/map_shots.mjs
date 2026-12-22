import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const FILE = 'D:/wd缓存/后室游戏/三段跑酷地图_俯视图_v2.html';
const OUT = 'C:/Users/asus/AppData/Local/Temp';

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--mute-audio', '--allow-file-access-from-files'],
  defaultViewport: { width: 1320, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.goto(pathToFileURL(FILE).href, { waitUntil: 'load', timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));
const cards = await page.$$('.card');
console.log('cards', cards.length);
for (let i = 0; i < cards.length; i++) {
  await cards[i].screenshot({ path: `${OUT}/v2_card_${i}.png` });
}
// header
await page.screenshot({ path: `${OUT}/v2_top.png`, clip: { x: 0, y: 0, width: 1320, height: 620 } });
const h = await page.evaluate(() => document.documentElement.scrollHeight);
console.log('pageHeight', h, 'errors', errs.slice(0, 5));
await browser.close();
