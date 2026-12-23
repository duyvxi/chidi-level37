import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const results = [];
function ok(name, cond, extra = '') {
  results.push({ name, pass: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 按「模拟时间」推进（无头浏览器帧率低、dt 每帧截断 0.05，不能按墙上时间断言速度）
async function holdKeysSim(page, keys, simDur, timeout = 60000) {
  for (const k of keys) await page.keyboard.down(k);
  const t0 = await page.evaluate(() => window.__game.sim.elapsed);
  await page.waitForFunction((t0, d) => window.__game.sim.elapsed - t0 >= d, { timeout, polling: 50 }, t0, simDur);
  for (const k of keys) await page.keyboard.up(k);
}
async function dragJoystickSim(page, dx, dy, simDur, timeout = 60000) {
  await page.touchscreen.touchStart(140, 300);
  await page.touchscreen.touchMove(140 + dx, 300 + dy);
  await sleep(300); // 让摇杆档位生效、加速完成后再取起点（低帧率下留足一帧以上）
  const p0 = await page.evaluate(() => ({ t: window.__game.sim.elapsed, x: window.__game.sim.player.x }));
  const handle = await page.waitForFunction(
    (t0, d) => {
      const s = window.__game.sim;
      if (s.elapsed - t0 >= d) return { x: s.player.x, st: s.player.stamina };
      return null;
    },
    { timeout, polling: 50 },
    p0.t,
    simDur,
  );
  const res = await handle.jsonValue();
  await page.touchscreen.touchEnd();
  return { dx: res.x - p0.x, st: res.st };
}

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
    '--autoplay-policy=no-user-gesture-required',
  ],
  defaultViewport: { width: 1024, height: 640, deviceScaleFactor: 1 },
});

// ───────────────────────── Desktop / 键鼠 ─────────────────────────
{
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(`console: ${m.text()}`);
  });
  await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
  ok('desktop: 页面加载 & __game 就绪', true);
  ok('desktop: 初始 state=menu', (await page.evaluate(() => window.__game.state)) === 'menu');

  await page.click('#startBtn');
  await page.waitForFunction(() => window.__game.state === 'playing', { timeout: 8000 });
  ok('desktop: 点击进入泳池 → playing', true);
  // v1.5：真实水声素材（public/audio/*.mp3）可访问
  const audioProbe = await page.evaluate(async () => {
    const names = ['water-step-1.mp3', 'splash-big.mp3', 'wade-loop.mp3', 'drag-loop.mp3'];
    const out = [];
    for (const n of names) {
      try {
        const r = await fetch(`audio/${n}`);
        out.push({ n, ok: r.ok, len: (await r.arrayBuffer()).byteLength });
      } catch {
        out.push({ n, ok: false, len: 0 });
      }
    }
    return out;
  });
  ok(
    'desktop: v1.5 真实水声素材 4/4 可访问',
    audioProbe.every((a) => a.ok && a.len > 2000),
    audioProbe.map((a) => `${a.n}:${a.len}`).join(' '),
  );

  // 默认步行 3.5 m/s（WASD，无修饰；按模拟时间 1.0s 测）
  const x0 = await page.evaluate(() => window.__game.sim.player.x);
  await holdKeysSim(page, ['w'], 1.0);
  const x1 = await page.evaluate(() => window.__game.sim.player.x);
  ok('desktop: W 默认步行 3.5', x1 - x0 > 3.1 && x1 - x0 < 3.8, `dx=${(x1 - x0).toFixed(2)}/sim1s`);

  // 按住 C 静步 2.2（更慢）
  const xq0 = await page.evaluate(() => window.__game.sim.player.x);
  await holdKeysSim(page, ['c', 'w'], 1.0);
  const xq1 = await page.evaluate(() => window.__game.sim.player.x);
  ok('desktop: C 静步 2.2（更慢）', xq1 - xq0 > 1.9 && xq1 - xq0 < 2.4, `dx=${(xq1 - xq0).toFixed(2)}/sim1s`);

  // Shift 疾跑（体力下降、更快）
  const before = await page.evaluate(() => ({ x: window.__game.sim.player.x, st: window.__game.sim.player.stamina }));
  await holdKeysSim(page, ['Shift', 'w'], 0.8);
  const mid = await page.evaluate(() => ({ x: window.__game.sim.player.x, st: window.__game.sim.player.stamina }));
  ok('desktop: Shift 疾跑 7.5 更快且耗体力', mid.x - before.x > 5.4 && mid.x - before.x < 6.3 && mid.st < before.st, `dx=${(mid.x - before.x).toFixed(2)}/sim0.8s st=${mid.st.toFixed(1)}`);

  // 跳跃：Space 后脚部抬升（跳高 1.2m；轮询到落地为止）
  await page.keyboard.press('Space');
  let maxY = 0;
  let flew = false;
  for (let i = 0; i < 400; i++) {
    const st = await page.evaluate(() => ({ y: window.__game.sim.player.y, g: window.__game.sim.player.grounded }));
    if (st.y > maxY) maxY = st.y;
    if (!st.g) flew = true;
    if (flew && st.g) break;
    await sleep(30);
  }
  ok('desktop: Space 跳跃（跳高 1.2m）', maxY > 1.1, `maxY=${maxY.toFixed(2)}`);

  // 诱饵 G
  const decoys0 = await page.evaluate(() => window.__game.sim.player.decoys);
  await page.keyboard.press('g');
  await sleep(200);
  const decoys1 = await page.evaluate(() => window.__game.sim.player.decoys);
  ok('desktop: G 投掷诱饵 ×−1', decoys1 === decoys0 - 1, `${decoys0} → ${decoys1}`);

  // 暂停 P → 继续按钮
  await page.keyboard.press('p');
  await sleep(250);
  ok('desktop: P 暂停', (await page.evaluate(() => window.__game.state)) === 'paused');
  const pauseVisible = await page.evaluate(() => !document.getElementById('pauseOverlay').classList.contains('hidden'));
  ok('desktop: 暂停层显示', pauseVisible);
  const tBefore = await page.evaluate(() => window.__game.sim.timeLeft);
  await sleep(400);
  const tAfter = await page.evaluate(() => window.__game.sim.timeLeft);
  ok('desktop: 暂停期间计时冻结', Math.abs(tAfter - tBefore) < 0.02, `Δt=${(tAfter - tBefore).toFixed(3)}`);
  await page.click('#pauseResume');
  await sleep(250);
  ok('desktop: 点击继续 → playing', (await page.evaluate(() => window.__game.state)) === 'playing');

  // 闸门：3/3 按住 E 2.5s
  await page.evaluate(() => {
    const g = window.__game;
    g.teleport(667.0, 16.0, -Math.PI / 2, 0);
    g.sim.debugPickAllKeys();
  });
  await sleep(200);
  await page.keyboard.down('e');
  await page.waitForFunction(() => window.__game.sim.gate.opened === true, { timeout: 15000 });
  await page.keyboard.up('e');
  ok('desktop: 3/3 按住 E 2.5s 开门', await page.evaluate(() => window.__game.sim.gate.opened));
  await page.evaluate(() => window.__game.teleport(673.2, 16.4, -Math.PI / 2, 0));
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.state === 'result', { timeout: 10000 });
  await page.keyboard.up('w');
  const res1 = await page.evaluate(() => ({
    title: document.getElementById('resTitle').textContent,
    sub: document.getElementById('resSub').textContent,
    stats: document.getElementById('resStats').textContent,
    status: window.__game.sim.status,
    overlay: !document.getElementById('resultOverlay').classList.contains('hidden'),
  }));
  ok('desktop: 穿门 → 逃出结算', res1.status === 'escaped' && res1.title.includes('逃出') && res1.overlay, res1.title);

  // 再来一局
  await page.click('#resAgain');
  await page.waitForFunction(() => window.__game.state === 'playing' && window.__game.sim.player.keyCount === 0, { timeout: 8000 });
  ok('desktop: 再来一局重置', await page.evaluate(() => window.__game.sim.status === 'playing' && window.__game.sim.player.decoys === 2));

  // 被抓 → 回检查点（钥匙保留、诱饵补满、计时不重置）
  // v1.5：扑抓命中只把玩家拉进水里（pull），宽限后普攻命中（melee）才抓取
  const tlBefore = await page.evaluate(() => window.__game.sim.timeLeft);
  await page.evaluate(() => {
    const g = window.__game;
    window.__evLog = [];
    if (!g.sim.__wrapped) {
      const orig = g.sim.update.bind(g.sim);
      g.sim.update = (dt, input) => {
        orig(dt, input);
        for (const ev of g.sim.events) window.__evLog.push(ev.type);
      };
      g.sim.__wrapped = true;
    }
    g.teleport(251.6, 29.2, -Math.PI / 2, 0);
    g.sim.debugPickAllKeys();
    g.sim.elapsed = 30.25;
    g.sim.debugSetMonster(241.6, 29.2, 'chase');
  });
  await page.waitForFunction(() => window.__game.sim.player.caughtCount >= 1, { timeout: 12000 });
  const caughtState = await page.evaluate(() => ({
    mode: window.__game.sim.player.mode,
    keys: window.__game.sim.player.keyCount,
    log: window.__evLog.slice(),
  }));
  const iPull = caughtState.log.indexOf('pull');
  const iMelee = caughtState.log.lastIndexOf('melee');
  ok(
    'desktop: v1.5 扑抓只拉近(pull) → 普攻(melee)才抓取',
    iPull >= 0 && iMelee > iPull && caughtState.keys === 3,
    `pull@${iPull} melee@${iMelee}`,
  );
  ok('desktop: 被普攻抓取进入抓取演出', caughtState.mode === 'caught' && caughtState.keys === 3, JSON.stringify({ mode: caughtState.mode, keys: caughtState.keys }));
  await page.waitForFunction(
    () => window.__game.sim.player.mode === 'normal' && window.__game.sim.player.caughtCount >= 1 && window.__game.sim.player.spawnSeq >= 1,
    { timeout: 9000 },
  );
  const resp = await page.evaluate(() => {
    const p = window.__game.sim.player;
    return { x: p.x, z: p.z, keys: p.keyCount, decoys: p.decoys, st: p.stamina, timeLeft: window.__game.sim.timeLeft, cp: p.checkpoint };
  });
  ok('desktop: 回起点检查点（CP0）', Math.hypot(resp.x - 3.0, resp.z - 14.0) < 0.3, `pos=${resp.x.toFixed(1)},${resp.z.toFixed(1)}`);
  ok('desktop: 被抓后钥匙保留 / 诱饵补满 / 体力回满 / 计时继续', resp.keys === 3 && resp.decoys === 2 && resp.st === 100 && resp.timeLeft < tlBefore && resp.timeLeft > 0, JSON.stringify({ ...resp, tlBefore }));

  // 10:00 到点判负
  await page.evaluate(() => {
    window.__game.sim.timeLeft = 0.25;
  });
  await page.waitForFunction(() => window.__game.state === 'result', { timeout: 6000 });
  const res2 = await page.evaluate(() => ({
    title: document.getElementById('resTitle').textContent,
    sub: document.getElementById('resSub').textContent,
    status: window.__game.sim.status,
  }));
  ok('desktop: 到点 timeout → 判负结算', res2.status === 'timeout' && res2.title.includes('池底'), res2.title);

  // 返回标题 & 暂停按钮
  await page.click('#resHome');
  await sleep(250);
  ok('desktop: 返回标题', (await page.evaluate(() => window.__game.state)) === 'menu');
  ok('desktop: 无页面错误', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.close();
}

// ───────────────────────── Mobile 触屏 ─────────────────────────
{
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = [];
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(`console: ${m.text()}`);
  });
  await page.goto(`${BASE}?mobile=1`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction(() => !!window.__game, { timeout: 30000 });
  const cls = await page.evaluate(() => document.body.className);
  ok('mobile: body class 含 touch/force-mobile', cls.includes('touch') && cls.includes('force-mobile'), cls);
  const sb = await page.evaluate(() => {
    const b = document.getElementById('startBtn').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.touchscreen.tap(sb.x, sb.y);
  await page.waitForFunction(() => window.__game.state === 'playing', { timeout: 8000 });
  ok('mobile: 触屏点击开始 → playing', true);

  // 触屏摇杆三档（按模拟时间 1.0s 测）：v1.6 摇杆默认 116px（R=58）；盘内 <0.95R 静步 2.2；盘沿 ~1.0R 步行 3.5；拖出 >1.4R 疾跑 7.5
  const jq = await dragJoystickSim(page, 0, -20, 1.0); // 20px → mag 0.34（盘内）
  ok('mobile: 摇杆盘内轻推 = 静步 2.2（不耗体力）', jq.dx > 1.85 && jq.dx < 2.75 && jq.st === 100, `dx=${jq.dx.toFixed(2)}/sim1s`);

  const jw = await dragJoystickSim(page, 0, -60, 1.0); // 60px → mag 1.03（盘沿）
  ok('mobile: 摇杆盘沿 = 步行 3.5（不耗体力）', jw.dx > 3.1 && jw.dx < 4.5 && jw.st === 100, `dx=${jw.dx.toFixed(2)}/sim1s`);

  const js = await dragJoystickSim(page, 0, -95, 0.7); // 95px → mag 1.64（拖出 1.4×）
  ok('mobile: 摇杆拖出 1.4× = 疾跑 7.5（耗体力）', js.dx > 4.7 && js.dx < 6.9 && js.st < 100, `dx=${js.dx.toFixed(2)}/sim0.7s st=${js.st.toFixed(1)}`);

  // 右半屏滑动视角
  const yaw0 = await page.evaluate(() => window.__game.input.yaw);
  await page.touchscreen.touchStart(620, 150);
  await page.touchscreen.touchMove(520, 150);
  await page.touchscreen.touchMove(470, 150);
  await page.touchscreen.touchEnd();
  await sleep(150);
  const yaw1 = await page.evaluate(() => window.__game.input.yaw);
  ok('mobile: 右半屏滑动转向', Math.abs(yaw1 - yaw0) > 0.15, `Δyaw=${(yaw1 - yaw0).toFixed(2)}`);

  // 视角复位
  await page.evaluate(() => {
    window.__game.input.yaw = -Math.PI / 2;
    window.__game.input.pitch = 0;
  });

  // 跳跃按钮
  const jb = await page.evaluate(() => {
    const b = document.getElementById('btnJump').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.touchscreen.tap(jb.x, jb.y);
  let maxY = 0;
  let flewM = false;
  for (let i = 0; i < 400; i++) {
    const st = await page.evaluate(() => ({ y: window.__game.sim.player.y, g: window.__game.sim.player.grounded }));
    if (st.y > maxY) maxY = st.y;
    if (!st.g) flewM = true;
    if (flewM && st.g) break;
    await sleep(30);
  }
  ok('mobile: 跳跃按钮触发跳跃（跳高 1.2m）', maxY > 1.1, `maxY=${maxY.toFixed(2)}`);

  // 靠近闸门：按钮切换为「按住开门」；触摸按住直到开门
  await page.evaluate(() => {
    const g = window.__game;
    g.teleport(667.0, 16.0, -Math.PI / 2, 0);
    g.sim.debugPickAllKeys();
  });
  await sleep(350);
  const btnState = await page.evaluate(() => {
    const j = document.getElementById('btnJump');
    const gt = document.getElementById('btnGate');
    const r = gt.getBoundingClientRect();
    return {
      jumpHidden: j.classList.contains('hidden'),
      gateHidden: gt.classList.contains('hidden'),
      label: document.getElementById('btnGateLabel').textContent,
      cx: r.x + r.width / 2,
      cy: r.y + r.height / 2,
    };
  });
  ok('mobile: 近闸门大按钮切换为按住开门', btnState.jumpHidden && !btnState.gateHidden, `${btnState.label}`);
  await page.touchscreen.touchStart(btnState.cx, btnState.cy);
  await page.waitForFunction(() => window.__game.sim.gate.opened === true, { timeout: 15000 });
  const holdLabel = await page.evaluate(() => document.getElementById('btnGateLabel').textContent);
  await page.touchscreen.touchEnd();
  ok('mobile: 触摸按住开门到 2.5s 开闸', true, `label=${holdLabel}`);

  // 暂停按钮 → 继续
  const pb = await page.evaluate(() => {
    const b = document.getElementById('pauseBtn').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.touchscreen.tap(pb.x, pb.y);
  await sleep(300);
  ok('mobile: 暂停按钮', (await page.evaluate(() => window.__game.state)) === 'paused');
  const rb = await page.evaluate(() => {
    const b = document.getElementById('pauseResume').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.touchscreen.tap(rb.x, rb.y);
  await sleep(300);
  ok('mobile: 继续按钮', (await page.evaluate(() => window.__game.state)) === 'playing');
  ok('mobile: 无页面错误', errs.length === 0, errs.slice(0, 3).join(' | '));
  await page.screenshot({ path: 'D:/wd缓存/后室游戏/shots/mobile_04_after_gate.png' });
  await page.close();
}

// 无头 Edge 偶发卡在 close()：限时等待后强制收尾，保证结果文件与退出码稳定
await Promise.race([browser.close().catch(() => {}), sleep(3000)]);
try {
  browser.process()?.kill();
} catch {
  /* noop */
}
const failed = results.filter((r) => !r.pass);
fs.writeFileSync('D:/wd缓存/后室游戏/shots/e2e_result.json', JSON.stringify(results, null, 2));
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error('FAILED:', failed.map((f) => f.name).join(' ; '));
}
process.exit(failed.length ? 2 : 0);
