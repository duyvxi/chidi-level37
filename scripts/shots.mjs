import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const OUT = 'D:/wd缓存/后室游戏/shots';
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv[2] || 'desktop';

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-setuid-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1440,900', '--mute-audio',
  ],
  defaultViewport: only === 'mobile' ? { width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(only === 'mobile' ? BASE + '?mobile=1' : BASE, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
await new Promise((r) => setTimeout(r, 1500));
await page.screenshot({ path: `${OUT}/${only}_01_menu.png` });

await page.click('#startBtn');
await new Promise((r) => setTimeout(r, 1600));
console.log('state', await page.evaluate(() => ({ state: window.__game.state, x: window.__game.sim.player.x, z: window.__game.sim.player.z })));
await page.screenshot({ path: `${OUT}/${only}_02_spawn.png` });

const spots = [
  ['03_a2_wet', 55.6, 8.0, -Math.PI / 2, -0.05], // v1.5 干岸湿滑带北段
  ['04_a3_shallow', 71.2, 15.2, -Math.PI / 2, -0.14],
  ['05_a4', 134.4, 15.6, -Math.PI / 2, -0.12],
  ['06_b1_deep', 243.2, 17.2, -Math.PI / 2, -0.1],
  ['07_b2', 310.4, 16.4, -Math.PI / 2, -0.1],
  ['08_b3_tower', 360.4, 17.0, -Math.PI / 2, 0.04],
  ['09_b4_high', 404.0, 16.0, -Math.PI / 2, 0.02],
  ['10_b5', 457.2, 16.4, -Math.PI / 2, -0.1],
  ['11_c1', 522.4, 16.0, -Math.PI / 2, -0.08],
  ['12_c2', 568.4, 16.0, -Math.PI / 2, -0.06],
  ['13_c3_gate', 661.2, 16.4, -Math.PI / 2, -0.02],
  ['14_look_down', 88.0, 24.0, -Math.PI / 2, -0.55],
  // v1.5：11 条宽水道（连接全 12 池）
  ['14a_ch_start', 18.5, 14.0, -Math.PI / 2, -0.1], // A1 东缘看向 CH_start（往 A2）
  ['14b_ch_a2_a3', 58.0, 15.0, -Math.PI / 2, -0.1], // CH_A2_A3 中段看 A3
  ['14c_ch_b2_b4', 376.0, 29.5, -Math.PI / 2, -0.05], // CH_B2_B4（绕 B3 塔基南侧）
  ['14d_ch_b5_c1', 510.0, 17.0, -Math.PI / 2, -0.08], // CH_B5_C1
];
for (const [name, x, z, yaw, pitch] of spots) {
  await page.evaluate((x, z, yaw, pitch) => window.__game.teleport(x, z, yaw, pitch), x, z, yaw, pitch);
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: `${OUT}/${only}_${name}.png` });
}

// 手电筒关对比
await page.evaluate(() => window.__game.teleport(91.6, 16.8, -Math.PI / 2, -0.08));
await new Promise((r) => setTimeout(r, 450));
await page.screenshot({ path: `${OUT}/${only}_15_light_on.png` });
await page.keyboard.press('KeyF');
await new Promise((r) => setTimeout(r, 450));
await page.screenshot({ path: `${OUT}/${only}_16_light_off.png` });
await page.keyboard.press('KeyF');

// 近景平台 / 水
await page.evaluate(() => window.__game.teleport(30.56, 7.26, -Math.PI / 2, -0.35));
await new Promise((r) => setTimeout(r, 450));
await page.screenshot({ path: `${OUT}/${only}_17_platform.png` });

// 怪物近景（v1.4：5m 视野内才可见；统一水域里水线以上只露头/肩）
await page.evaluate(() => {
  const g = window.__game;
  g.teleport(530.0, 16.0, -Math.PI / 2, -0.02);
  g.sim.debugSetMonster(534.2, 16.0, 'patrol');
  g.sim.monster.dwellT = 5;
  g.sim.monster.sonarCd = 30;
  g.view.monsterY = -2.14;
});
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: `${OUT}/${only}_18_monster.png` });

console.log('LOGS:', logs.slice(0, 30).join('\n') || '(none)');
await browser.close();
