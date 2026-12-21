// Records Kare cross-chain demo video (smooth, detailed English captions, ~2 min).
// Main message: merchant chooses receive chain/coin, customer pays from another chain/coin.
// This recording shows the honest cross-chain route: customer pays USDC on Arbitrum, merchant receives MEC on Meta Earth.
// No real funds moved. No fake settlement.
import { chromium } from 'playwright';
import { mkdir, copyFile, stat, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createDemoServer } from '../server/demo-server.js';

const DEMO_WALLET = '0x1111111111111111111111111111111111111111';
// Default solver deposit so Arbitrum->ME route is visible in recordings (no funds moved).
if (!process.env.KARE_SOLVER_EVM_DEPOSIT_ADDRESS) process.env.KARE_SOLVER_EVM_DEPOSIT_ADDRESS = '0xda24d0425dac6de9cc5485282473e7f2bf005303';

const demo = await createDemoServer();
await demo.listen(0);
const origin = 'http://127.0.0.1:' + demo.server.address().port;

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(p => existsSync(p));

const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
  recordVideo: { dir: join(tmpdir(), 'kare-recordings'), size: { width: 1280, height: 720 } }
});
const page = await context.newPage();
const pageCreatedAt = Date.now();
page.on('pageerror', e => console.error('[pageerror]', e.message));

// ---------- in-page smooth animation helpers (rAF, compositor friendly) ----------
const installAnim = () => page.evaluate(() => {
  if (window.__kareAnim) return;
  let cursor = null;
  let pos = { x: 640, y: 380 };
  let scale = 1;
  const paint = () => {
    if (!cursor) return;
    cursor.style.transform = 'translate3d(' + pos.x + 'px,' + pos.y + 'px,0) translate(-50%,-50%) scale(' + scale + ')';
  };
  const ensure = () => {
    if (cursor && cursor.isConnected) return cursor;
    cursor = document.createElement('div');
    cursor.id = 'kare-cursor';
    Object.assign(cursor.style, {
      position: 'fixed', left: '0', top: '0', width: '18px', height: '18px', borderRadius: '50%',
      background: 'rgba(255,255,255,.96)', border: '2px solid rgba(15,35,28,.85)', boxShadow: '0 3px 12px rgba(0,0,0,.35)',
      pointerEvents: 'none', zIndex: '2147483647', willChange: 'transform'
    });
    document.body.append(cursor);
    paint();
    return cursor;
  };
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  window.__kareAnim = {
    ensure() { ensure(); },
    async move(x, y, duration = 460) {
      ensure();
      const from = { ...pos };
      const dist = Math.hypot(x - from.x, y - from.y);
      const ms = Math.max(160, duration * Math.min(1.2, 0.55 + dist / 1500));
      if (ms <= 1) { pos = { x, y }; paint(); return; }
      await new Promise(resolve => {
        const t0 = performance.now();
        const nx = dist ? (y - from.y) / dist : 0;
        const ny = dist ? -(x - from.x) / dist : 0;
        const bend = Math.min(14, dist * 0.045);
        const step = now => {
          const p = Math.min(1, (now - t0) / ms);
          const e = ease(p);
          const arc = Math.sin(Math.PI * p) * bend;
          pos = { x: from.x + (x - from.x) * e + nx * arc, y: from.y + (y - from.y) * e + ny * arc };
          paint();
          if (p < 1) requestAnimationFrame(step);
          else { pos = { x, y }; paint(); resolve(); }
        };
        requestAnimationFrame(step);
      });
    },
    press(down) { ensure(); scale = down ? 0.72 : 1; paint(); },
    ripple(x, y) {
      const r = document.createElement('div');
      r.style.cssText = 'position:fixed;left:' + x + 'px;top:' + y + 'px;width:26px;height:26px;border-radius:50%;border:2px solid rgba(46,125,91,.75);transform:translate(-50%,-50%) scale(.3);opacity:.9;pointer-events:none;z-index:2147483646';
      document.body.append(r);
      r.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: .9 }, { transform: 'translate(-50%,-50%) scale(1.9)', opacity: 0 }], { duration: 380, easing: 'ease-out' }).onfinish = () => r.remove();
    },
    async scrollTo(y, duration = 500) {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const target = Math.max(0, Math.min(max, y));
      const from = window.scrollY;
      if (Math.abs(target - from) < 2) return;
      const ms = Math.max(150, duration * Math.min(1.25, 0.5 + Math.abs(target - from) / 1400));
      await new Promise(resolve => {
        const t0 = performance.now();
        const step = now => {
          const p = Math.min(1, (now - t0) / ms);
          window.scrollTo(0, from + (target - from) * ease(p));
          if (p < 1) requestAnimationFrame(step); else resolve();
        };
        requestAnimationFrame(step);
      });
    }
  };
});

// ---------- caption ----------
const caption = async text => {
  await page.evaluate(text => {
    let box = document.getElementById('kare-recording-caption');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kare-recording-caption';
      Object.assign(box.style, {
        position: 'fixed', bottom: '20px', left: '7%', right: '7%', zIndex: '2147483647',
        padding: '13px 22px', background: 'rgba(13,32,25,.95)', color: 'white', borderRadius: '14px',
        font: '600 19px/1.45 Arial,sans-serif', textAlign: 'center', boxShadow: '0 10px 35px rgba(0,0,0,.4)',
        pointerEvents: 'none', willChange: 'contents'
      });
      document.body.append(box);
    }
    box.textContent = text;
  }, text);
};
const beat = async (text, ms) => { await caption(text); await page.waitForTimeout(ms); };

// ---------- smooth cursor / scroll / click / type ----------
const glide = async (x, y, duration = 500) => page.evaluate(([x, y, d]) => window.__kareAnim.move(x, y, d), [x, y, duration]);
const scrollToY = async (y, duration = 500) => page.evaluate(([y, d]) => window.__kareAnim.scrollTo(y, d), [y, duration]);
const scrollToElement = async (target, { offset = 150, duration = 500 } = {}) => {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  const box = await loc.boundingBox();
  if (!box) return;
  const metrics = await page.evaluate(() => ({ y: window.scrollY, vh: window.innerHeight }));
  if (box.y >= 86 && box.y + Math.min(box.height, metrics.vh * 0.55) <= metrics.vh - 130) return;
  await scrollToY(metrics.y + box.y - offset, duration);
};
const humanClick = async (target, { scroll = true, offset = 150, settle = 140 } = {}) => {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  if (scroll) await scrollToElement(loc, { offset });
  const box = await loc.boundingBox();
  if (!box) throw Error('Element not visible for click: ' + (typeof target === 'string' ? target : 'locator'));
  const x = box.x + box.width * (0.42 + Math.random() * 0.16);
  const y = box.y + box.height * (0.42 + Math.random() * 0.16);
  await glide(x, y, 520);
  await page.waitForTimeout(110);
  await page.evaluate(([x, y]) => { window.__kareAnim.press(true); window.__kareAnim.ripple(x, y); }, [x, y]);
  await page.mouse.click(x, y);
  await page.waitForTimeout(60);
  await page.evaluate(() => window.__kareAnim.press(false));
  if (settle) await page.waitForTimeout(settle);
};
const humanType = async (selector, text, { delay = 55, offset = 170 } = {}) => {
  const loc = page.locator(selector).first();
  await scrollToElement(loc, { offset });
  await humanClick(loc, { scroll: false, settle: 70 });
  await page.keyboard.type(text, { delay });
  await page.waitForTimeout(150);
};

const humanSelect = async (selector, value, { offset = 170 } = {}) => {
  const loc = page.locator(selector).first();
  await scrollToElement(loc, { offset });
  await humanClick(loc, { scroll: false, settle: 80 });
  await loc.selectOption(value);
  await page.waitForTimeout(220);
};

try {
  await page.goto(origin + '/?record=1#/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero');
  await installAnim();
  await page.evaluate(() => window.__kareAnim.ensure());
  const trimStart = Math.max(0, (Date.now() - pageCreatedAt) / 1000 + 0.1);

  // Scene 1: Project motive
  await caption('Kare is a cross-chain crypto payment gateway. The core idea: the merchant chooses which chain and coin to receive, while the customer pays from their preferred chain and coin.');
  await page.waitForTimeout(900);
  await glide(860, 520, 900);
  await page.waitForTimeout(5200);
  await scrollToElement('#how', { offset: 90, duration: 900 });
  await caption('How it works: the customer pays on a source chain, Kare shows the route and quote, the solver verifies the source deposit, then the merchant receives settlement in their chosen payout chain and coin. 0% Kare gateway fee.');
  await page.waitForTimeout(6500);
  await scrollToElement('#principles', { offset: 90, duration: 900 });
  await beat('Main demo case: merchant setup is receive on Meta Earth (MEC). Customer pays on Arbitrum (USDC). Kare solver routes the cross-chain payment so the merchant receives on ME.', 7000);

  // Scene 2: Open demo
  await caption('Opening the Kare demo workspace.');
  await scrollToY(0, 700);
  await page.waitForTimeout(350);
  await humanClick('header nav a[href="#/demo"]', { scroll: false, settle: 0 });
  await page.waitForSelector('#merchant-form');
  await beat('This is the Kare solver demo: merchant setup, order creation, quote, source verification, and a signed webhook - all in one page.', 4500);

  // Scene 3: Merchant setup (merchant only sets receive preference)
  await humanSelect('#m-login', 'ME Wallet');
  await humanType('#m-name', 'North Star Studio', { delay: 65, offset: 140 });
  await humanSelect('#m-chain', 'Meta Earth');
  await humanSelect('#m-asset', 'MEC');
  await humanType('#m-wallet', DEMO_WALLET, { delay: 35, offset: 170 });
  await beat('Merchant setup is simple: the merchant only chooses where to receive payment. Receive chain = Meta Earth, receive coin = MEC. The merchant does not need to create an Arbitrum order.', 7600);
  await humanClick('#merchant-save');
  await page.waitForFunction(() => document.querySelector('#merchant-status').textContent.includes('Saved. Receives'));
  await beat('Setup saved. Merchant preference is fixed: receive MEC on Meta Earth. No matter which supported chain/coin the customer pays with, Kare handles the cross-chain swap.', 6200);

  // Scene 4: Order + customer chooses Arbitrum (solver routes cross-chain)
  await scrollToElement('#order-form', { offset: 90 });
  await humanType('#o-product', 'Order #2041', { delay: 75, offset: 130 });
  await humanType('#o-amount', '0.01', { delay: 110, offset: 130 });
  await humanSelect('#o-source-chain', 'Arbitrum');
  await humanSelect('#o-source-asset', 'USDC');
  await beat('Now the payment side: the customer chooses to pay on Arbitrum with USDC. The merchant did not set up Arbitrum - the merchant only asked to receive MEC on Meta Earth.', 7600);
  await humanClick('#order-create');
  await page.waitForFunction(() => document.querySelector('#order-status').textContent.includes('Order created'));
  await beat('Order created. Customer pays Arbitrum/USDC, merchant receives Meta Earth/MEC. Kare solver/relayer will bridge this cross-chain after verification.', 6000);

  // Scene 5: Quote
  await humanClick('#q-refresh');
  await page.waitForFunction(() => {
    const st = document.querySelector('#q-status');
    return st.textContent.includes('Quote ready') || st.classList.contains('err');
  }, { timeout: 20000 });
  const quoteText = await page.locator('#q-status').textContent();
  if (quoteText.includes('Quote ready')) {
    await scrollToElement('.quote-box', { offset: 120 });
    await beat('Quote ready. Deposit address is on Arbitrum (customer side). Customer pays USDC on Arbitrum; Kare routes it cross-chain so the merchant receives MEC on Meta Earth. 0% Kare gateway fee.', 9000);
    await scrollToElement('#q-confirm', { offset: 140 });
    await beat('Now Verify & settle. Kare will not fake success: the Arbitrum deposit must be verified before any ME payout is sent.', 4800);
    await humanClick('#q-confirm');
    await page.waitForFunction(() => document.querySelector('#q-status').textContent.includes('source chain deposit tx hash'));
    await beat('Solver asks for the Arbitrum source tx hash. After real deposit verification, the funded relayer sends payout to the merchant on Meta Earth. That is the cross-chain swap/settlement flow.', 9200);
  } else {
    await scrollToElement('.quote-box', { offset: 120 });
    await beat('A cross-chain quote needs a solver deposit address/configuration. Kare does not show a fake route or fake success, so it returns a clear error instead.', 7000);
  }

  // Scene 6: Secondary same-chain proof (webhook)
  await scrollToElement('#order-form', { offset: 90 });
  await humanType('#o-product', 'Order #2042', { delay: 75, offset: 130 });
  await humanType('#o-amount', '1', { delay: 130, offset: 130 });
  await humanSelect('#o-source-chain', 'Meta Earth');
  await humanSelect('#o-source-asset', 'MEC');
  await beat('Secondary proof: if the customer also pays on Meta Earth, same-chain settlement is simple. But the main value of Kare is cross-chain routing and merchant choice.', 7200);
  await humanClick('#order-create');
  await page.waitForFunction(() => document.querySelector('#order-status').textContent.includes('Order created'));
  await humanClick('#q-refresh');
  await page.waitForFunction(() => document.querySelector('#q-deposit').textContent.trim() !== '-' && document.querySelector('#q-status').textContent.includes('Quote ready'));
  await scrollToElement('#q-confirm', { offset: 140 });
  await humanClick('#q-confirm');
  await page.waitForFunction(() => document.querySelector('#q-status').textContent.includes('Confirmed.') && document.querySelector('#w-status').textContent.includes('PAID'));
  await scrollToElement('#w-status', { offset: 120 });
  await beat('Same-chain demo settled. The webhook here is real and signed: an order.paid event with an HMAC kare-signature. In the cross-chain case, this same webhook is sent only after source verification and ME payout.', 9200);

  // Scene 7: Close
  await scrollToY(0, 700);
  await page.waitForTimeout(300);
  await humanClick('header a.brand', { scroll: false, settle: 0 });
  await page.waitForSelector('.hero');
  await beat('Kare summary: merchant only sets receive preference (Meta Earth/MEC). Customer pays from any supported chain like Arbitrum. Kare solver verifies and routes cross-chain. 0% gateway fee, no fake settlement.', 9500);

  await mkdir('artifacts/capture', { recursive: true });
  const outMp4 = 'artifacts/capture/kare-demo-walkthrough.mp4';
  const outWebm = 'artifacts/capture/kare-demo-walkthrough.webm';
  const video = page.video();
  await page.close();
  await context.close();
  const tmp = join(tmpdir(), 'kare-demo-raw-' + Date.now() + '.webm');
  await video.saveAs(tmp);
  const trimFilter = 'trim=start=' + trimStart.toFixed(3) + ',setpts=PTS-STARTPTS,fps=25,format=yuv420p';
  const ff = spawnSync('ffmpeg', ['-y', '-i', tmp, '-an', '-vf', trimFilter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', outMp4], { encoding: 'utf8' });
  if (ff.status === 0 && existsSync(outMp4)) {
    const webm = spawnSync('ffmpeg', ['-y', '-i', outMp4, '-an', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '36', '-row-mt', '1', '-deadline', 'realtime', '-cpu-used', '8', outWebm], { encoding: 'utf8' });
    console.log('Saved ' + outMp4 + ' (' + ((await stat(outMp4)).size / 1048576).toFixed(1) + ' MB, 25fps CFR, lead-in trimmed ' + trimStart.toFixed(2) + 's)');
    console.log('Saved ' + outWebm + (webm.status === 0 ? ' (' + ((await stat(outWebm)).size / 1048576).toFixed(1) + ' MB)' : ' (raw fallback)'));
    if (webm.status !== 0) await copyFile(tmp, outWebm).catch(() => {});
    await unlink(tmp).catch(() => {});
  } else {
    console.error('ffmpeg failed; keeping raw webm only. ' + (ff.error?.message || ff.stderr?.split('\n').slice(-4).join(' ')));
    await copyFile(tmp, outWebm).catch(() => {});
  }
  console.log('Quote status: ' + quoteText.trim());
} finally {
  await browser.close().catch(() => {});
  await demo.close().catch(() => {});
}
