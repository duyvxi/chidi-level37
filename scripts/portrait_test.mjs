/**
 * 手机竖屏自动旋转回归测试（390×844 触屏仿真）
 * 验证：html.rot90 / 本地尺寸 844×390 / 画布缓冲比例 / 开始按钮 / 摇杆前推（本地坐标）/ 右半屏滑动视角 / 0 页面错误
 * 运行：node scripts/portrait_test.mjs        （默认 http://127.0.0.1:5173/，需先 npm run dev）
 *       BASE_URL=http://127.0.0.1:4173/ node scripts/portrait_test.mjs
 *       BASE_URL=https://duyvxi.github.io/chidi-level37/ node scripts/portrait_test.mjs
 */
import puppeteer from 'puppeteer-core';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const url = BASE + (BASE.includes('?') ? '&' : '?') + 'mobile=1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const ok = (name, cond, extra = '') => {
  checks.push({ name, pass: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--mute-audio',
  ],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push('console: ' + m.text());
  });
  await page.goto(url, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => !!window.__game, { timeout: 30000 });

  const info = await page.evaluate(() => {
    const html = document.documentElement;
    const app = document.getElementById('app');
    const cv = document.getElementById('game');
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      portrait: matchMedia('(orientation: portrait)').matches,
      cls: html.className,
      transform: getComputedStyle(app).transform,
      clientW: app.clientWidth,
      clientH: app.clientHeight,
      bufW: cv.width,
      bufH: cv.height,
      notice: !!document.getElementById('rotateNotice'),
    };
  });
  ok('竖屏仿真：pointer coarse + portrait', info.coarse && info.portrait, `coarse=${info.coarse} portrait=${info.portrait}`);
  ok('html.rot90 + 紧凑尺寸类', /rot90/.test(info.cls) && /h500/.test(info.cls) && /h520/.test(info.cls), info.cls);
  ok('#app 旋转 90°（matrix 0,1,-1,0,Wv,0）', info.transform === 'matrix(0, 1, -1, 0, 390, 0)', info.transform);
  ok('旋转后本地尺寸 844×390', info.clientW === 844 && info.clientH === 390, `${info.clientW}×${info.clientH}`);
  ok('画布缓冲按本地宽高（dpr clamp 1.75）', Math.abs(info.bufW / info.bufH - 844 / 390) < 0.01, `${info.bufW}×${info.bufH}`);
  ok('旧「请横屏」遮罩已移除', info.notice === false);

  const sb = await page.evaluate(() => {
    const r = document.getElementById('startBtn').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(sb.x, sb.y);
  await page.waitForFunction(() => window.__game.state === 'playing', { timeout: 8000 });
  ok('触屏点开始 → playing', true);
  await sleep(400);

  // 本地坐标 (x_l, y_l) → 视口 (Wv − y_l, x_l)；摇杆在本地左下 (150,280) 按下，向本地前方 -y 拖 60px
  const Wv = 390;
  const toV = (x, y) => ({ x: Wv - y, y: x });
  const x0 = await page.evaluate(() => window.__game.sim.player.x);
  await page.touchscreen.touchStart(toV(150, 280).x, toV(150, 280).y);
  await page.touchscreen.touchMove(toV(150, 220).x, toV(150, 220).y);
  await sleep(350);
  const t0 = await page.evaluate(() => window.__game.sim.elapsed);
  const st0 = await page.evaluate(() => ({ x: window.__game.sim.player.x, vx: window.__game.sim.player.vx }));
  await page.waitForFunction((t) => window.__game.sim.elapsed - t >= 0.5, { timeout: 20000, polling: 50 }, t0);
  const st1 = await page.evaluate(() => ({ x: window.__game.sim.player.x, vx: window.__game.sim.player.vx }));
  await page.touchscreen.touchEnd();
  ok(
    '触屏摇杆（逆变换坐标）前推 → 角色沿 +X 前进/步行 3.5',
    st1.x - st0.x > 1.6 && st1.vx > 3.2 && st1.vx < 3.8,
    `dx=${(st1.x - st0.x).toFixed(2)} vx=${st1.vx.toFixed(2)} totalDx=${(st1.x - x0).toFixed(2)}`,
  );

  const yaw0 = await page.evaluate(() => window.__game.input.yaw);
  await page.touchscreen.touchStart(toV(600, 200).x, toV(600, 200).y);
  await page.touchscreen.touchMove(toV(660, 200).x, toV(660, 200).y);
  await sleep(150);
  await page.touchscreen.touchEnd();
  const yaw1 = await page.evaluate(() => window.__game.input.yaw);
  ok('右半屏滑动视角（逆变换坐标）', Math.abs(yaw1 - yaw0) > 0.15, `Δyaw=${(yaw1 - yaw0).toFixed(3)}`);
  ok('无页面错误', errs.length === 0, errs.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
const failed = checks.filter((c) => !c.pass);
console.log(`\nSUMMARY: ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length) process.exitCode = 1;
