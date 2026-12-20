// Records the demo walkthrough with English on-screen narration and no audio.
// Human-like pacing: visible cursor overlay, mouse movement, wheel scrolling, slow typing, nav clicks.
// Test only: simulated payments, no user wallet, no real funds.
// Optional env:
//   KARE_DEMO_ME_TX_HASH=0x...            adds the real ME testnet tx verification scene
//   KARE_SOLVER_EVM_DEPOSIT_ADDRESS=0x... shows the full cross-chain solver route in Scene 6
//   PLAYWRIGHT_CHROMIUM_EXECUTABLE=path   uses an installed Chrome/Edge instead of Playwright's Chromium
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoServer } from '../server/demo-server.js';

const demo = await createDemoServer();
await demo.listen(0);
const origin = 'http://127.0.0.1:' + demo.server.address().port;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
  args: ['--no-sandbox']
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: join(tmpdir(), 'kare-recordings'), size: { width: 1280, height: 720 } } });
const page = await context.newPage();
const vh = 720;
const DEMO_WALLET = '0x1111111111111111111111111111111111111111';
let cursorPos = { x: 640, y: 320 };

// ---------- on-screen caption ----------
const caption = async text => {
  await page.evaluate(text => {
    let box = document.getElementById('kare-recording-caption');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kare-recording-caption';
      Object.assign(box.style, {
        position: 'fixed', bottom: '24px', left: '8%', right: '8%', zIndex: '2147483647',
        padding: '17px 24px', background: 'rgba(13,32,25,.96)', color: 'white', borderRadius: '14px',
        font: '600 20px/1.45 Arial,sans-serif', textAlign: 'center', boxShadow: '0 10px 35px #0006', pointerEvents: 'none'
      });
      document.body.append(box);
    }
    box.textContent = text;
  }, text);
};
const beat = async (text, ms) => { await caption(text); await page.waitForTimeout(ms); };

// ---------- visible fake cursor ----------
const ensureCursor = async () => {
  await page.evaluate(() => {
    if (document.getElementById('kare-cursor')) return;
    const c = document.createElement('div');
    c.id = 'kare-cursor';
    Object.assign(c.style, {
      position: 'fixed', left: '-100px', top: '-100px', width: '18px', height: '18px', borderRadius: '50%',
      background: 'rgba(255,255,255,.96)', border: '2px solid rgba(15,35,28,.85)',
      boxShadow: '0 2px 10px rgba(0,0,0,.35)', transform: 'translate(-50%,-50%) scale(1)',
      transition: 'transform .09s ease', pointerEvents: 'none', zIndex: '2147483647'
    });
    document.body.append(c);
  });
};
const setCursor = async (x, y) => {
  await page.evaluate(([x, y]) => {
    const c = document.getElementById('kare-cursor');
    if (c) { c.style.left = x + 'px'; c.style.top = y + 'px'; }
  }, [x, y]);
};
const ripple = async (x, y) => {
  await page.evaluate(([x, y]) => {
    const r = document.createElement('div');
    r.style.cssText = 'position:fixed;left:' + x + 'px;top:' + y + 'px;width:26px;height:26px;border-radius:50%;border:2px solid rgba(46,125,91,.75);transform:translate(-50%,-50%) scale(.3);opacity:.9;pointer-events:none;z-index:2147483646';
    document.body.append(r);
    r.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: .9 }, { transform: 'translate(-50%,-50%) scale(1.9)', opacity: 0 }], { duration: 420, easing: 'ease-out' }).onfinish = () => r.remove();
  }, [x, y]);
};
const pressCursor = async down => {
  await page.evaluate(down => {
    const c = document.getElementById('kare-cursor');
    if (c) c.style.transform = down ? 'translate(-50%,-50%) scale(.72)' : 'translate(-50%,-50%) scale(1)';
  }, down);
};

// ---------- human mouse movement ----------
const moveMouse = async (x, y, steps = 14) => {
  await ensureCursor();
  const from = { ...cursorPos };
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const arc = Math.sin(Math.PI * t);
    const jx = (Math.random() - 0.5) * 8 * arc;
    const jy = (Math.random() - 0.5) * 8 * arc;
    const px = from.x + (x - from.x) * ease + jx;
    const py = from.y + (y - from.y) * ease + jy;
    await page.mouse.move(px, py);
    await setCursor(px, py);
    await page.waitForTimeout(14 + Math.random() * 14);
  }
  cursorPos = { x, y };
};

// ---------- smooth wheel scrolling ----------
const scrollToElement = async (target, { top = 170 } = {}) => {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  let stuck = 0;
  for (let i = 0; i < 40; i++) {
    const box = await loc.boundingBox().catch(() => null);
    if (!box) break;
    const visibleTop = box.y >= 70;
    const visibleBottom = box.y + Math.min(box.height, vh * 0.55) <= vh - 150;
    if (visibleTop && visibleBottom) break;
    const targetY = Math.min(Math.max(top, 70), vh - 220);
    const delta = box.y - targetY;
    if (Math.abs(delta) < 8) break;
    const step = Math.max(-340, Math.min(340, delta));
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, step);
    await page.waitForTimeout(110 + Math.random() * 70);
    const after = await page.evaluate(() => window.scrollY);
    if (after === before) { if (++stuck >= 2) break; } else stuck = 0;
  }
  await page.waitForTimeout(220 + Math.random() * 160);
};
const scrollToTop = async () => {
  for (let i = 0; i < 30; i++) {
    const y = await page.evaluate(() => window.scrollY);
    if (y <= 2) break;
    await page.mouse.wheel(0, -Math.min(420, Math.max(140, y)));
    await page.waitForTimeout(90 + Math.random() * 50);
  }
  await page.waitForTimeout(160);
};
const ensureInView = async loc => {
  const box = await loc.boundingBox().catch(() => null);
  if (!box) return scrollToElement(loc);
  if (box.y < 70 || box.y + Math.min(box.height, vh * 0.55) > vh - 150) await scrollToElement(loc);
};

// ---------- human click / select / type ----------
const humanClick = async (target, { scroll = true } = {}) => {
  const loc = typeof target === 'string' ? page.locator(target).first() : target;
  await ensureCursor();
  if (scroll) await ensureInView(loc);
  const box = await loc.boundingBox();
  if (!box) throw Error('Element not visible for click: ' + target);
  const x = box.x + box.width * (0.32 + Math.random() * 0.36);
  const y = box.y + box.height * (0.36 + Math.random() * 0.28);
  await moveMouse(x, y);
  await page.waitForTimeout(130 + Math.random() * 170);
  await ripple(x, y);
  await pressCursor(true);
  await page.mouse.down();
  await page.waitForTimeout(55 + Math.random() * 50);
  await page.mouse.up();
  await pressCursor(false);
  await page.waitForTimeout(180 + Math.random() * 180);
};
const humanType = async (selector, text, { delay = 85 } = {}) => {
  const loc = page.locator(selector).first();
  await ensureCursor();
  await ensureInView(loc);
  await humanClick(loc, { scroll: false });
  await loc.fill('');
  await page.keyboard.type(text, { delay });
  await page.waitForTimeout(220 + Math.random() * 220);
};
const humanSelect = async (selector, value) => {
  const loc = page.locator(selector).first();
  await ensureCursor();
  await ensureInView(loc);
  await humanClick(loc, { scroll: false });
  await loc.selectOption(value);
  await page.waitForTimeout(280 + Math.random() * 200);
};
const navClick = async (selector, waitFor) => {
  await scrollToTop();
  await humanClick(selector);
  await page.waitForSelector(waitFor, { timeout: 15000 });
  await page.waitForTimeout(420);
  await ensureCursor();
};

try {
  // ---------- Scene 1: Landing ----------
  await page.goto(origin + '/#/', { waitUntil: 'networkidle' });
  await ensureCursor();
  await setCursor(cursorPos.x, cursorPos.y);
  await beat('Kare: testnet-only crypto payment gateway prototype for Meta Earth. English captions, no audio.', 9000);
  await moveMouse(520, 420, 10);
  await scrollToElement('#how');
  await beat('How it works: customer chooses how to pay, reviews the route and costs, merchant receives settlement in their chosen wallet.', 11000);
  await scrollToElement('#principles');
  await beat('No hidden gateway fee: Kare charges 0%. Your wallet, your keys. Follow status from submission to confirmed settlement.', 10000);

  // ---------- Scene 2: Merchant app ----------
  await navClick('header nav a[href="#/app"]', '#profile-name');
  await beat('Merchant app. Optional sign-in cards for EVM or Solana wallet. No wallet connected in this walkthrough.', 8000);
  await humanType('#profile-name', 'North Star Studio', { delay: 80 });
  await humanSelect('#profile-asset', 'MEC');
  await beat('Business profile: name and preferred settlement asset. Saving a real profile requires signing a message with an EVM wallet on ME testnet.', 10500);
  await scrollToElement(page.locator('.panel-head', { hasText: 'Payment requests' }));
  await beat('Create a payment request and track it in one place. Contract payments need wallet approval on ME testnet chain 400.', 9000);

  // ---------- Scene 3: Demo merchant setup ----------
  await navClick('header nav a[href="#/demo"]', '#merchant-form');
  await beat('Interactive solver demo: merchant setup, order, quote, source verification and signed webhook - all in one page.', 7000);
  await humanSelect('#m-login', 'ME Wallet');
  await humanType('#m-name', 'North Star Studio', { delay: 80 });
  await humanSelect('#m-chain', 'Meta Earth');
  await humanSelect('#m-asset', 'MEC');
  await humanType('#m-wallet', DEMO_WALLET, { delay: 45 });
  await scrollToElement('#merchant-form');
  await beat('Merchant picks sign-in, business name, and most importantly: Receive on chain + receive coin. Here: Meta Earth chain, MEC coin.', 10000);
  await humanClick('#merchant-save');
  await page.waitForFunction(() => document.querySelector('#merchant-status').textContent.includes('Saved. Receives'));
  await beat('Setup saved. Merchant received the exact payout preference they selected. Wallet verification is simulated here.', 8000);

  // ---------- Scene 4: Order + quote ----------
  await scrollToElement('#order-form');
  await humanType('#o-product', 'Order #1043', { delay: 80 });
  await humanType('#o-amount', '1', { delay: 160 });
  await humanSelect('#o-source-chain', 'Meta Earth');
  await humanSelect('#o-source-asset', 'MEC');
  await beat('Order: product Order #1043, amount 1. Customer will pay on Meta Earth with MEC.', 6500);
  await humanClick('#order-create');
  await page.waitForFunction(() => document.querySelector('#order-status').textContent.includes('Order created'));
  await beat('Order created. Status starts as pending.', 4000);
  await humanClick('#q-refresh');
  await page.waitForFunction(() => document.querySelector('#q-deposit').textContent.trim() !== '-' && document.querySelector('#q-status').textContent.includes('Quote ready'));
  await scrollToElement('.quote-box');
  await beat('Quote ready. Deposit identifier, fee and merchant amount are shown before payment. Demo identifier is not a real address - never send funds.', 10000);

  // ---------- Scene 5: Verify and settle + signed webhook ----------
  await scrollToElement('#q-confirm');
  await beat('Same-chain demo: verify and settle. No real transfer is executed.', 5000);
  await humanClick('#q-confirm');
  await page.waitForFunction(() => document.querySelector('#q-status').textContent.includes('Confirmed.') && document.querySelector('#w-status').textContent.includes('PAID'));
  const webhook = await page.evaluate(() => document.querySelector('#w-event').textContent);
  await scrollToElement('#w-status');
  await beat('Settlement is simulated, but the order.paid webhook is real: HMAC-SHA256 signed, delivered and verified by the built-in receiver.', 11000);
  await beat('Check kare-signature: t=... v1=... - the signature covers timestamp + raw body. Status is now PAID.', 8000);

  // ---------- Scene 6: Honest cross-chain status ----------
  await scrollToElement('#order-form');
  await humanType('#o-product', 'Order #1044', { delay: 80 });
  await humanType('#o-amount', '0.01', { delay: 130 });
  await humanSelect('#o-source-chain', 'Arbitrum');
  await humanSelect('#o-source-asset', 'USDC');
  await humanClick('#order-create');
  await page.waitForFunction(() => document.querySelector('#order-status').textContent.includes('Order created'));
  await humanClick('#q-refresh');
  await page.waitForFunction(() => {
    const st = document.querySelector('#q-status');
    return st.textContent.includes('Quote ready') || st.classList.contains('err');
  }, { timeout: 20000 });
  const quoteText = await page.locator('#q-status').textContent();
  if (quoteText.includes('Quote ready')) {
    await scrollToElement('.quote-box');
    await beat('Cross-chain route: customer pays USDC on Arbitrum, merchant still receives MEC on Meta Earth. Solver deposit address and route are shown.', 10000);
    await scrollToElement('#q-confirm');
    await humanClick('#q-confirm');
    await page.waitForFunction(() => document.querySelector('#q-status').textContent.includes('source chain deposit tx hash'));
    await beat('Without a real source deposit tx hash the solver refuses to settle. No fake success: relayer must verify the deposit first, and payout needs a funded relayer key.', 12000);
  } else {
    await scrollToElement('.quote-box');
    await beat('Cross-chain route requires a solver deposit address. None configured here, so the demo returns an honest error instead of a fake route. Set KARE_RELAYER_PRIVATE_KEY or KARE_SOLVER_EVM_DEPOSIT_ADDRESS to enable it.', 12000);
  }

  // ---------- Scene 7 (optional): real ME testnet tx verification ----------
  const meTx = (process.env.KARE_DEMO_ME_TX_HASH || '').trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(meTx)) {
    await humanType('#me-tx', meTx, { delay: 42 });
    await scrollToElement('#me-verify');
    await beat('Real ME testnet transaction verification via ME RPC: chain 400, genesis hash, receipt success, and value 0.01 MEC matching the order amount.', 7000);
    await humanClick('#me-verify');
    await page.waitForFunction(() => document.querySelector('#q-status').textContent.includes('ME tx verified'));
    await scrollToElement('#w-status');
    await beat('ME testnet transaction verified by RPC. A signed order.paid webhook was emitted. Recipient-to-order matching remains a manual check in this demo.', 10000);
  }

  // ---------- Scene 8: Close ----------
  await navClick('header a.brand', '.hero');
  await scrollToElement(page.locator('footer'));
  await beat('Kare - testnet prototype for the Meta Earth ecosystem. 0% gateway fee. Thanks for watching.', 8000);

  await mkdir('artifacts/capture', { recursive: true });
  const out = 'artifacts/capture/kare-demo-walkthrough.webm';
  const video = page.video();
  await page.close();
  await context.close();
  await video.saveAs(out);
  const sig = /"signature":\s*"([^"]+)"/.exec(webhook)?.[1] ?? /(t=\d+,v1=[0-9a-f]{64})/.exec(webhook)?.[1] ?? '(signature captured in video)';
  console.log('Saved ' + out);
  console.log('Webhook signature: ' + sig);
  console.log('ME tx scene: ' + (meTx ? 'included' : 'skipped (set KARE_DEMO_ME_TX_HASH to include)'));
} finally {
  await browser.close();
  await demo.close();
}
