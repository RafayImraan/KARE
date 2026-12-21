// Records the merchant -> customer -> merchant verify checkout flow, smooth and lag-free.
// Uses a test-only mock EVM wallet + mock ME Testnet RPC so no real wallet, keys or funds are involved.
// Output: artifacts/capture/kare-checkout-flow.mp4 (constant 25fps) + .webm
import { chromium } from 'playwright';
import { mkdir, readFile, copyFile, stat, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Interface, Wallet, getAddress, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { createDemoServer } from '../server/demo-server.js';

const SETTLEMENT = '0x88cfedd5cf32c777025353126acd67cdb1214f4e';
const ZERO = '0x0000000000000000000000000000000000000000';
const GENESIS = '0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';
const WALLET_UUID = '6f2c3a1e-8b4d-4c1a-9d7e-2f5a8c3b1e06';
const settlementArtifact = JSON.parse(await readFile(new URL('../src/settlement-artifact.json', import.meta.url), 'utf8'));
const settlementIface = new Interface(settlementArtifact.abi);

// ---------- mock chain (ME testnet, chain 400) ----------
class MockChain {
  constructor() {
    this.iface = settlementIface;
    this.deployedBytecode = settlementArtifact.deployedBytecode;
    this.merchant = Wallet.createRandom();
    this.payer = Wallet.createRandom();
    this.wallets = new Map([[this.merchant.address.toLowerCase(), this.merchant], [this.payer.address.toLowerCase(), this.payer]]);
    this.current = this.merchant.address.toLowerCase();
    this.invoices = new Map();
    this.txs = new Map();
    this.seq = 0;
    this.blockHash = '0x' + '22'.repeat(32);
    const now = '0x' + Math.floor(Date.now() / 1000).toString(16);
    this.latestBlock = {
      number: '0x1', hash: this.blockHash, parentHash: GENESIS, sha3Uncles: '0x' + '00'.repeat(32), miner: ZERO,
      stateRoot: '0x' + '00'.repeat(32), transactionsRoot: '0x' + '00'.repeat(32), receiptsRoot: '0x' + '00'.repeat(32),
      logsBloom: '0x' + '00'.repeat(256), difficulty: '0x0', gasLimit: '0x1c9c380', gasUsed: '0x0', timestamp: now,
      extraData: '0x', mixHash: '0x' + '00'.repeat(32), nonce: '0x0000000000000000', baseFeePerGas: '0x3b9aca00', transactions: []
    };
    this.genesisBlock = { ...this.latestBlock, number: '0x0', hash: GENESIS, parentHash: '0x' + '00'.repeat(32), timestamp: '0x0', baseFeePerGas: '0x0' };
  }
  receipt(hash, from, logs) {
    return {
      transactionHash: hash, blockHash: this.blockHash, blockNumber: '0x1', transactionIndex: '0x0', status: '0x1', from, to: SETTLEMENT,
      contractAddress: null, cumulativeGasUsed: '0x186a0', gasUsed: '0x186a0', effectiveGasPrice: '0x3b9aca00',
      logs: logs.map((l, i) => ({ address: SETTLEMENT, topics: l.topics, data: l.data, blockNumber: '0x1', transactionHash: hash, transactionIndex: '0x0', blockHash: this.blockHash, logIndex: '0x' + i.toString(16), removed: false })),
      type: '0x0'
    };
  }
  tx(hash, tx, from) {
    return {
      hash, blockHash: this.blockHash, blockNumber: '0x1', transactionIndex: '0x0', from, to: tx.to,
      value: tx.value || '0x0', gas: tx.gas || tx.gasLimit || '0x186a0', gasPrice: tx.gasPrice || tx.maxFeePerGas || '0x3b9aca00',
      maxFeePerGas: tx.maxFeePerGas || '0x3b9aca00', maxPriorityFeePerGas: tx.maxPriorityFeePerGas || '0x3b9aca00',
      nonce: tx.nonce || '0x0', data: tx.data, input: tx.data, chainId: '0x190', type: '0x2',
      v: '0x0', r: '0x' + '11'.repeat(32), s: '0x' + '22'.repeat(32), accessList: []
    };
  }
  async handle(method, params = []) {
    switch (method) {
      case 'eth_chainId': return '0x190';
      case 'net_version': return '400';
      case 'eth_blockNumber': return '0x1';
      case 'eth_accounts': case 'eth_requestAccounts': return [this.current];
      case 'eth_getBalance': return '0xde0b6b3a7640000';
      case 'wallet_switchEthereumChain': case 'wallet_addEthereumChain': return null;
      case 'wallet_requestPermissions': {
        this.current = this.current === this.merchant.address.toLowerCase() ? this.payer.address.toLowerCase() : this.merchant.address.toLowerCase();
        return [{ parentCapability: 'eth_accounts' }];
      }
      case 'personal_sign': {
        const wallet = this.wallets.get((params[1] || '').toLowerCase());
        if (!wallet) throw Error('Unknown mock account.');
        return wallet.signMessage(getBytes(params[0]));
      }
      case 'eth_getBlockByNumber': return params[0] === '0x0' ? this.genesisBlock : this.latestBlock;
      case 'eth_getCode': return (params[0] || '').toLowerCase() === SETTLEMENT ? this.deployedBytecode : '0x';
      case 'eth_gasPrice': case 'eth_maxPriorityFeePerGas': return '0x3b9aca00';
      case 'eth_feeHistory': return { oldestBlock: '0x1', baseFeePerGas: ['0x3b9aca00', '0x3b9aca00'], gasUsedRatio: [0.5], reward: [] };
      case 'eth_estimateGas': return '0x186a0';
      case 'eth_getTransactionCount': return '0x0';
      case 'eth_call': {
        const parsed = this.iface.parseTransaction({ data: params[0].data });
        if (parsed?.name === 'invoices') {
          const inv = this.invoices.get(parsed.args[0].toLowerCase());
          if (!inv) return this.iface.encodeFunctionResult('invoices', [ZERO, 0n, 0n, false, ZERO, false]);
          return this.iface.encodeFunctionResult('invoices', [inv.merchant, inv.amount, inv.expiry, inv.paid, inv.token, inv.cancelled]);
        }
        return '0x';
      }
      case 'eth_sendTransaction': {
        const tx = params[0];
        const parsed = this.iface.parseTransaction({ data: tx.data });
        const from = getAddress(tx.from || this.current);
        const hash = keccak256(toUtf8Bytes('kare-record-tx-' + (++this.seq)));
        let logs = [];
        if (parsed?.name === 'createInvoice') {
          const [id, amount, expiry] = parsed.args;
          this.invoices.set(id.toLowerCase(), { merchant: from, amount, expiry: BigInt(expiry), paid: false, token: ZERO, cancelled: false });
          const ev = this.iface.encodeEventLog('InvoiceCreated', [id, from, amount, expiry, ZERO]);
          logs = [{ topics: ev.topics, data: ev.data }];
        } else if (parsed?.name === 'pay') {
          const [id] = parsed.args;
          const inv = this.invoices.get(id.toLowerCase());
          if (!inv || inv.paid || inv.cancelled || BigInt(Math.floor(Date.now() / 1000)) > inv.expiry) throw Error('This invoice is paid, cancelled or expired.');
          inv.paid = true;
          const ev = this.iface.encodeEventLog('PaymentSettled', [id, inv.merchant, from, inv.amount, inv.token]);
          logs = [{ topics: ev.topics, data: ev.data }];
        } else if (parsed?.name === 'cancelInvoice') {
          const [id] = parsed.args;
          const inv = this.invoices.get(id.toLowerCase());
          inv.cancelled = true;
          const ev = this.iface.encodeEventLog('InvoiceCancelled', [id, inv.merchant]);
          logs = [{ topics: ev.topics, data: ev.data }];
        } else {
          throw Error('Unsupported mock transaction: ' + (parsed?.name || 'unknown'));
        }
        this.txs.set(hash, { receipt: this.receipt(hash, from, logs), tx: this.tx(hash, tx, from) });
        return hash;
      }
      case 'eth_getTransactionByHash': return this.txs.get((params[0] || '').toLowerCase())?.tx || null;
      case 'eth_getTransactionReceipt': return this.txs.get((params[0] || '').toLowerCase())?.receipt || null;
      default: throw Error('Unsupported mock RPC: ' + method);
    }
  }
}

const chain = new MockChain();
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
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });

await context.addInitScript(({ uuid }) => {
  const listeners = new Map();
  const provider = {
    isMetaMask: true,
    request: ({ method, params }) => window.__kareRpc(method, params || []),
    on(event, fn) { if (!listeners.has(event)) listeners.set(event, []); listeners.get(event).push(fn); return this; },
    removeListener(event, fn) { const arr = listeners.get(event) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); return this; },
    off(event, fn) { return this.removeListener(event, fn); },
    emit(event, ...args) { (listeners.get(event) || []).slice().forEach(fn => { try { fn(...args); } catch {} }); }
  };
  window.ethereum = provider;
  try { sessionStorage.setItem('kare.evm.wallet', uuid); } catch {}
  const info = Object.freeze({ uuid, name: 'MetaMask', rdns: 'io.metamask', icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzMiAzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iOCIgZmlsbD0iI2Y2ODUxYiIvPjwvc3ZnPg==' });
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
}, { uuid: WALLET_UUID });

const page = await context.newPage();
const pageCreatedAt = Date.now();
page.on('pageerror', e => console.error('[pageerror]', e.message));
await page.exposeFunction('__kareRpc', (method, params) => chain.handle(method, params || []));

const vh = 720;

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

let rawVideo = null;
try {
  await page.goto(origin + '/?record=1#/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero');
  await installAnim();
  await page.evaluate(() => window.__kareAnim.ensure());
  // Playwright starts recording on page creation; trim the blank loading lead-in.
  const trimStart = Math.max(0, (Date.now() - pageCreatedAt) / 1000 + 0.1);

  // Scene 0: project intro (landing page)
  await caption('Kare goal: merchant apni pasand ki chain aur coin me receive kare, aur customer apni pasand ki chain/coin se pay kare. This is a Meta Earth testnet payment gateway prototype.');
  await page.waitForTimeout(800);
  await glide(860, 520, 900);
  await page.waitForTimeout(4300);
  await scrollToElement('#how', { offset: 90, duration: 900 });
  await caption('Simple flow: the merchant creates a payment link, the customer pays from their own wallet, and the merchant verifies the payment on-chain. Kare charges 0% gateway fee.');
  await page.waitForTimeout(6200);
  await glide(700, 420, 700);
  await beat('Is recording me ME Testnet (chain 400, test MEC) ka safe on-chain settlement flow dikhaya gaya hai. Full Kare vision: cross-chain pay-in and merchant-preferred receive - real cross-chain payout needs a funded solver/relayer.', 6800);

  // Open the merchant workspace
  await caption('Open the merchant workspace.');
  await scrollToY(0, 700);
  await page.waitForTimeout(400);
  await humanClick('header nav a[href="#/app"]', { scroll: false, settle: 0 });
  await page.waitForSelector('#connect');
  await page.waitForFunction(() => (document.querySelector('#evm-wallet-choice')?.options.length || 0) > 1);

  // Scene 1: merchant connects wallet
  await beat('Merchant workspace. Select MetaMask and connect the merchant wallet on ME Testnet (chain 400). This recording uses a local test mock wallet - no real keys or funds.', 3600);
  await humanClick('#connect', { offset: 120 });
  await page.waitForFunction(() => document.querySelector('#merchant-account')?.textContent.includes('Merchant wallet'));
  await beat('Merchant wallet connected. Customers will pay this address directly - Kare never holds merchant funds.', 4800);

  // Scene 2: business profile (signed locally)
  await beat('Business profile: enter the business name North Star Studio. Saving asks the wallet to sign a local message - no transaction and no token approval.', 3000);
  await humanType('#profile-name', 'North Star Studio', { delay: 55, offset: 150 });
  await humanClick('#profile-save', { offset: 150 });
  await page.waitForFunction(() => document.querySelector('#profile-message')?.textContent.includes('Local profile verified'));
  await beat('Profile saved. Kare verified the wallet signature locally for this browser. Next, create a payment request.', 4800);

  // Scene 3: create payment request + copy checkout link
  await scrollToElement('#invoice-form', { offset: 100 });
  await beat('Create a payment request: settlement asset Test MEC, amount 1 MEC, expiry 24 hours. Kare gateway fee is 0%.', 3200);
  await humanType('#amount', '1', { delay: 150, offset: 200 });
  await beat('Creating the request. Confirm the invoice transaction in the wallet - test MEC gas is required on ME Testnet.', 3000);
  await humanClick('#invoice-form button[type="submit"]', { offset: 220, settle: 0 });
  await page.waitForSelector('.success-card', { timeout: 15000 });
  await beat('Request confirmed on-chain. The contract stores the merchant address, amount 1 MEC and expiry. A checkout link and QR code are generated.', 5200);
  await humanClick('.success-card details.link-details summary', { offset: 130 });
  const payLink = (await page.locator('.success-card code').first().textContent()).trim();
  await beat('Copy the checkout link: it contains the settlement contract address and the invoice ID. This link is shared with the customer.', 2800);
  await humanClick('.success-card button.copy');
  await page.waitForFunction(() => document.querySelector('.success-card button.copy')?.textContent.includes('Copied'));
  const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => '')).catch(() => '');
  await beat('Checkout link copied' + (copied === payLink ? ' to the clipboard.' : '.') + ' Next, the customer opens the link and pays.', 3800);

  // Scene 4: customer opens checkout and pays
  await beat('Customer opens the checkout link in the browser.', 1700);
  await page.evaluate(hash => { location.hash = hash; }, new URL(payLink).hash);
  await page.waitForSelector('#pay-button');
  await page.waitForFunction(() => document.querySelector('#checkout-status')?.textContent === 'Awaiting payment');
  await beat('Checkout reads the ME Testnet contract: 1.0 TEST MEC to the merchant wallet. Kare fee 0%. Full product goal: customer kisi bhi supported chain/coin se pay kare, merchant apni chosen chain/coin me receive kare.', 6200);
  await beat('Switch to the customer wallet so the payer address is different from the merchant.', 2800);
  await humanClick('#switch-payer', { offset: 200 });
  const payerPrefix = getAddress(chain.payer.address).slice(0, 8);
  await page.waitForFunction(prefix => document.querySelector('#payer-address')?.textContent.includes(prefix), payerPrefix);
  await beat('Customer wallet connected. Payer and merchant addresses are shown separately so both can be checked before paying.', 4800);
  await beat('Confirm payment of 1 MEC on ME Testnet.', 1600);
  await humanClick('#pay-button', { offset: 250, settle: 0 });
  await page.waitForFunction(() => {
    const status = document.querySelector('#checkout-status')?.textContent;
    const button = document.querySelector('#pay-button')?.textContent || '';
    return status === 'Paid' && button.includes('Payment complete');
  }, { timeout: 15000 });
  await beat('Payment confirmed. The contract emitted PaymentSettled and 1.0 TEST MEC was sent directly to the merchant wallet. Status: Paid.', 4600);
  await scrollToElement('#message', { offset: 430 });
  const paymentMessage = (await page.locator('#message').textContent()).trim();
  await beat('The receipt shows the settlement transaction hash, merchant address and amount. The customer can keep this as proof of payment.', 4800);

  // Scene 5: merchant verifies paid status
  await beat('Merchant returns to the workspace to verify the payment on-chain.', 900);
  await scrollToY(0, 600);
  await page.waitForTimeout(450);
  await humanClick('header nav a[href="#/app"]', { scroll: false, settle: 0 });
  await page.waitForSelector('#history-list');
  await page.waitForFunction(() => document.querySelector('.history-status')?.textContent === 'Paid', { timeout: 10000 });
  await scrollToElement('#history-list', { offset: 230 });
  await beat('Payment requests list shows this invoice with status Paid for 1.0 TEST MEC. Kare checks the invoice directly from the ME Testnet contract.', 5200);
  await beat('Refresh to verify the on-chain status again.', 1700);
  await humanClick('#refresh-history', { offset: 0, settle: 60 });
  await page.waitForFunction(() => document.querySelector('.history-status')?.textContent === 'Paid', { timeout: 10000 });
  await beat('Verified: status is still Paid. Full flow complete - merchant setup, checkout link created, customer paid, merchant verified.', 5200);
  await beat('Kare motive: merchant chooses receive chain/coin, customer pays from preferred chain/coin. This demo shows the ME Testnet settlement proof safely. 0% gateway fee, no real funds.', 6400);

  await mkdir('artifacts/capture', { recursive: true });
  const outWebm = 'artifacts/capture/kare-checkout-flow.webm';
  const outMp4 = 'artifacts/capture/kare-checkout-flow.mp4';
  const video = page.video();
  await page.close();
  await context.close();
  const tmp = join(tmpdir(), 'kare-checkout-raw-' + Date.now() + '.webm');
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
  console.log('Merchant: ' + chain.merchant.address);
  console.log('Payer: ' + chain.payer.address);
  console.log('Checkout link: ' + payLink);
  console.log('Payment: ' + paymentMessage);
  console.log('Clipboard copy: ' + (copied === payLink ? 'verified' : 'skipped'));
} finally {
  await browser.close().catch(() => {});
  await demo.close().catch(() => {});
}
