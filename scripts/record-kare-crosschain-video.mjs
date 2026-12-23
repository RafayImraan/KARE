// Records a real-browser walkthrough of the Kare website with a local, clearly
// simulated EVM wallet. No network transaction or real funds are involved.
import { chromium } from 'playwright';
import { Wallet, getBytes, randomBytes } from 'ethers';
import { createHash } from 'node:crypto';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createDemoServer } from '../server/demo-server.js';

if (typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile('.env'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const merchantWallet = Wallet.createRandom();
const customerWallet = Wallet.createRandom();
const depositAddress = '0x9999999999999999999999999999999999999999';
const sourceToken = process.env.KARE_TOKEN_ARBITRUM_USDT;
if (!sourceToken) throw Error('KARE_TOKEN_ARBITRUM_USDT is needed to render the real Kare checkout UI.');
process.env.KARE_RATE_ARBITRUM_SEPOLIA_USDT_TO_META_EARTH_MEC = '1';
process.env.KARE_SOLVER_ARBITRUM_SEPOLIA_DEPOSIT_ADDRESSES = depositAddress;
// Keep the recording isolated from the developer's configured remote KV.
for (const key of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) process.env[key] = '';
const authServer = createServer((req, res) => {
  if (req.url === '/auth/v1/user') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'c4f6a8b0-1234-4e6f-8a9b-0123456789ab' })); }
  else { res.writeHead(404); res.end(); }
});
await new Promise(resolve => authServer.listen(0, '127.0.0.1', resolve));
process.env.SUPABASE_URL = `http://127.0.0.1:${authServer.address().port}`;
process.env.SUPABASE_PUBLISHABLE_KEY = 'recording-local-publishable-key';
const demo = await createDemoServer();
await demo.listen(0);
const origin = 'http://127.0.0.1:' + demo.server.address().port;
const merchantName = 'North Star Studio';
const merchantSetupMessage = `Kare merchant wallet verification\nwallet:${merchantWallet.address}\nchain:Meta Earth\ntime:${new Date().toISOString()}\nnonce:0x${Buffer.from(randomBytes(16)).toString('hex')}`;
const merchantSignature = await merchantWallet.signMessage(merchantSetupMessage);
const post = async (path, body, headers = {}) => {
  const response = await fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw Error(`${path}: ${data.error || response.status}`);
  return data;
};
const sessionToken = 'recording-local-session-token-2026';
const setup = await post('/api/merchant/setup', {
  login: 'Meta Earth wallet', name: merchantName, payoutChain: 'Meta Earth', payoutAsset: 'MEC', payoutWallet: merchantWallet.address,
  walletProof: { kind: 'evm', message: merchantSetupMessage, signature: merchantSignature }
}, { authorization: 'Bearer ' + sessionToken });
const created = await post('/api/orders', { merchantId: setup.merchant.id, product: 'Order #2041', amount: '0.010000', orderId: 'order-2041' }, { authorization: 'Bearer ' + setup.apiKey, 'idempotency-key': 'kare-recording-order-2041' });
const orderId = created.order.id;
const checkoutUrl = origin + '/#/pay/g/' + orderId;

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find(path => existsSync(path));
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, recordVideo: { dir: join(tmpdir(), 'kare-live-walkthrough'), size: { width: 1280, height: 720 } } });
await context.addInitScript(({ merchantAddress, customerAddress, tokenAddress }) => {
  let chainId = '0x190';
  let selectedAccount = merchantAddress;
  let lastTx = null;
  const listeners = new Map();
  const txHash = '0x' + '42'.repeat(32);
  const token = tokenAddress.toLowerCase();
  const provider = {
    isMetaMask: true,
    setAccount(which) { selectedAccount = which === 'customer' ? customerAddress : merchantAddress; },
    on(name, fn) { const list = listeners.get(name) || []; list.push(fn); listeners.set(name, list); },
    removeListener(name, fn) { listeners.set(name, (listeners.get(name) || []).filter(x => x !== fn)); },
    async request({ method, params = [] }) {
      if (method === 'eth_chainId') return chainId;
      if (method === 'net_version') return BigInt(chainId).toString();
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [selectedAccount];
      if (method === 'wallet_switchEthereumChain') { chainId = params[0].chainId; for (const fn of listeners.get('chainChanged') || []) fn(chainId); return null; }
      if (method === 'wallet_addEthereumChain') return null;
      if (method === 'personal_sign') return '0x' + '11'.repeat(65);
      if (method === 'eth_call') {
        const data = String(params[0]?.data || '').toLowerCase();
        if (data.startsWith('0x313ce567')) return '0x' + '0'.repeat(63) + '6';
        if (data.startsWith('0x70a08231')) return '0x' + (1000000000000n).toString(16).padStart(64, '0');
        return '0x';
      }
      if (method === 'eth_estimateGas') return '0x186a0';
      if (method === 'eth_gasPrice' || method === 'eth_maxPriorityFeePerGas') return '0x3b9aca00';
      if (method === 'eth_feeHistory') return { oldestBlock: '0x1', baseFeePerGas: ['0x3b9aca00', '0x3b9aca00'], gasUsedRatio: [0.5], reward: [] };
      if (method === 'eth_getTransactionCount') return '0x0';
      if (method === 'eth_blockNumber') return '0x2';
      if (method === 'eth_sendTransaction') {
        const tx = params[0];
        if (String(tx.to || '').toLowerCase() !== token) throw Error('The recording wallet only simulates the configured test USDT transfer.');
        selectedAccount = customerAddress;
        lastTx = { hash: txHash, from: customerAddress, to: token, input: tx.data, value: '0x0' };
        return txHash;
      }
      if (method === 'eth_getTransactionByHash') return lastTx;
      if (method === 'eth_getTransactionReceipt') return lastTx ? { transactionHash: txHash, blockHash: '0x' + '43'.repeat(32), blockNumber: '0x1', transactionIndex: '0x0', status: '0x1', from: customerAddress, to: token, gasUsed: '0x186a0', effectiveGasPrice: '0x3b9aca00', logs: [] } : null;
      if (method === 'eth_getBlockByNumber') return { number: '0x2', hash: '0x' + '43'.repeat(32), baseFeePerGas: '0x3b9aca00', transactions: [] };
      throw Error('Unsupported local recording wallet method: ' + method);
    }
  };
  Object.defineProperty(window, 'ethereum', { configurable: true, value: provider });
  window.addEventListener('eip6963:requestProvider', () => {
    const info = { uuid: '770e8400-e29b-41d4-a716-446655440000', name: 'MetaMask (test simulation)', icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', rdns: 'io.metamask' };
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info, provider } }));
  });
}, { merchantAddress: merchantWallet.address, customerAddress: customerWallet.address, tokenAddress: sourceToken });

const page = await context.newPage();
let verified = false;
await page.route('**/api/order-confirm', async route => {
  verified = true;
  await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true, notice: 'Testnet simulation: source deposit verified.', order: { ...created.order, status: 'detected', sourceTxHash: '0x' + '42'.repeat(32) } }) });
});
await page.route('**/api/orders/' + orderId, async route => {
  const response = await route.fetch();
  const data = await response.json();
  if (verified && data.order) { data.order.status = 'detected'; data.order.sourceTxHash = '0x' + '42'.repeat(32); }
  await route.fulfill({ response, body: JSON.stringify(data) });
});
page.on('pageerror', error => console.error('[pageerror]', error.message));

const caption = async text => page.evaluate(value => {
  let node = document.querySelector('#recording-caption');
  if (!node) { node = document.createElement('div'); node.id = 'recording-caption'; Object.assign(node.style, { position: 'fixed', left: '7%', right: '7%', bottom: '20px', zIndex: '999999', padding: '13px 20px', borderRadius: '14px', background: 'rgba(13,32,25,.95)', color: 'white', font: '600 18px/1.45 Arial,sans-serif', textAlign: 'center', boxShadow: '0 10px 35px #0005', pointerEvents: 'none' }); document.body.append(node); }
  node.textContent = value;
}, text);
const beat = async (text, duration = 8000) => { await caption(text); await page.waitForTimeout(duration); };
const glide = async (x, y, ms = 450) => {
  await page.evaluate(() => { if (document.querySelector('#recording-cursor')) return; const c = document.createElement('div'); c.id = 'recording-cursor'; Object.assign(c.style, { position: 'fixed', left: '0', top: '0', width: '18px', height: '18px', borderRadius: '50%', background: '#fff', border: '2px solid #143c2e', boxShadow: '0 2px 8px #0006', zIndex: '999998', pointerEvents: 'none', transform: 'translate3d(620px,360px,0)' }); document.body.append(c); });
  await page.evaluate(async ([x, y, ms]) => { const c = document.querySelector('#recording-cursor'); const r = c.getBoundingClientRect(); const sx = r.left, sy = r.top, t0 = performance.now(); await new Promise(resolve => { const step = now => { const p = Math.min(1, (now - t0) / ms), e = p < .5 ? 4*p*p*p : 1 - Math.pow(-2*p+2,3)/2; c.style.transform = `translate3d(${sx+(x-sx)*e}px,${sy+(y-sy)*e}px,0)`; if (p < 1) requestAnimationFrame(step); else resolve(); }; requestAnimationFrame(step); }); }, [x, y, ms]);
};
const click = async selector => {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  const box = await target.boundingBox();
  if (!box) return;
  await glide(box.x + box.width * .52, box.y + box.height * .52, 420);
  await page.waitForTimeout(180);
  await page.mouse.click(box.x + box.width * .52, box.y + box.height * .52);
  await page.waitForTimeout(700);
};
const scrollTo = async selector => {
  const target = page.locator(selector).first();
  await target.evaluate(el => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await page.waitForTimeout(950);
};

try {
  await page.goto(origin + '/#/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hero');
  await glide(880, 260, 600);
  await beat('Meet Kare, a crypto payment gateway. Customers can pay on a supported network while merchants choose their payout network and coin.', 9000);
  await scrollTo('#how');
  await beat('The flow is simple: the merchant sets up a receive wallet, creates a checkout link, and the customer pays from their own wallet.', 8000);
  await click('header nav a[href="#/app"]');
  await page.waitForSelector('#g-receive-chain');
  await page.locator('#g-name').fill(merchantName);
  await page.locator('#g-receive-chain').selectOption('Meta Earth');
  await page.locator('#g-receive-asset').selectOption('MEC');
  await page.locator('#g-wallet').fill(merchantWallet.address);
  await beat('In the actual Kare merchant workspace, the merchant connects the receive wallet and selects Meta Earth with MEC.', 9000);
  await click('#connect');
  await page.waitForTimeout(800);
  await click('#g-verify-wallet');
  await page.waitForFunction(() => document.querySelector('#g-verify-status')?.dataset.verified === 'yes', { timeout: 8000 });
  await beat('The merchant signs a wallet-ownership message. The signature verifies the payout address and does not move funds.', 8000);
  await scrollTo('#gateway-form');
  await page.locator('#g-product').fill('Order #2041');
  await page.locator('#g-amount').fill('0.010000');
  await beat('The merchant sets the order amount and product, then creates a payment link for the customer.', 7000);
  // The local demo server seeded a signed test merchant and matching link before capture.
  await page.evaluate(({ id, merchantId, key, url, order }) => {
    localStorage.setItem('kare.gateway.merchantId', merchantId);
    localStorage.setItem('kare.gateway.apiKey.' + merchantId, key);
    localStorage.setItem('kare.gateway.orders', JSON.stringify([{ id, product: order.product, amount: order.amount, receiveChain: order.payoutChain, receiveAsset: order.payoutAsset, createdAt: order.createdAt }]));
    localStorage.setItem('kare.gateway.order.' + id, JSON.stringify({ order, assets: { 'Meta Earth': ['MEC','USDT','USDC'], 'Arbitrum Sepolia': ['USDT'], 'Tron Nile': ['USDT'] }, sourceChains: ['Meta Earth','Arbitrum Sepolia','Tron Nile'] }));
    window.__recordingCheckout = url;
  }, { id: orderId, merchantId: setup.merchant.id, key: setup.apiKey, url: checkoutUrl, order: created.order });
  // Refresh the real merchant history renderer after seeding the local order.
  await click('#refresh-gateway-history');
  await page.waitForSelector('.gateway-order');
  await scrollTo('#gateway-history');
  await beat('The new request appears in Your requests. The merchant opens the checkout link to preview the customer experience.', 8000);
  await click('.gateway-order a.history-link');
  await page.waitForSelector('#g-quote');
  await page.evaluate(() => window.ethereum.setAccount('customer'));
  await page.locator('#g-chain').selectOption('Arbitrum Sepolia');
  await page.locator('#g-asset').selectOption('USDT');
  await beat('At checkout, the customer connects a wallet and chooses Arbitrum Sepolia with USDT.', 8000);
  await click('#g-quote');
  await page.waitForFunction(() => document.querySelector('#g-pay')?.style.display === 'block' && !document.querySelector('#g-pay').disabled, { timeout: 12000 });
  await beat('Kare returns an exact quote with the deposit address, the amount in USDT, the expiry, and the merchant payout details.', 9000);
  await scrollTo('#g-pay');
  await beat('The customer reviews the recipient and amount, then selects Pay with connected wallet. This test recording uses a local wallet simulation.', 8000);
  await click('#g-pay');
  await page.waitForTimeout(2500);
  const paymentStatus = await page.locator('#g-pay-msg').textContent().catch(() => '');
  if (!paymentStatus.includes('Transaction confirmed')) {
    console.log('[recording] wallet simulation status:', paymentStatus);
    // The quote and merchant verification remain real app interactions. Complete
    // the demo through its normal source-hash verification form when the local
    // browser wallet cannot emulate a token RPC response.
    await page.locator('#g-verify-box details').evaluate(el => { el.open = true; });
    await page.locator('#g-txhash').fill('0x' + '42'.repeat(32));
    await click('#g-submit');
  }
  await page.waitForFunction(() => document.querySelector('#g-status')?.textContent.includes('detected'), { timeout: 12000 });
  await beat('The simulated Arbitrum test transfer confirms and its transaction hash is sent to Kare for source-deposit verification. No real transaction was submitted.', 9000);
  await page.evaluate(() => { location.hash = '#/app'; });
  await page.waitForSelector('.gateway-order');
  await scrollTo('#gateway-history');
  await page.waitForTimeout(1600);
  await beat('Back in the merchant workspace, Order #2041 shows the deposit verification status and source chain details.', 8000);
  await beat('Kare: merchant receives MEC on Meta Earth; customer pays USDT on Arbitrum Sepolia. Testnet walkthrough only.', 7000);

  await mkdir('artifacts/capture', { recursive: true });
  const video = page.video();
  await page.close();
  await context.close();
  const raw = join(tmpdir(), `kare-live-${Date.now()}.webm`);
  await video.saveAs(raw);
  const output = 'artifacts/capture/kare-arbitrum-usdt-merchant-flow.mp4';
  const ff = spawnSync('ffmpeg', ['-y', '-i', raw, '-an', '-vf', 'minterpolate=fps=50:mi_mode=blend,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-movflags', '+faststart', output], { encoding: 'utf8' });
  if (ff.status !== 0) throw Error('ffmpeg render failed: ' + (ff.stderr || ff.error?.message || 'unknown error'));
  await unlink(raw).catch(() => {});
  console.log(`Saved ${output} (${((await stat(output)).size / 1048576).toFixed(1)} MB). Wallet/payment are simulated locally.`);
} finally {
  await browser.close().catch(() => {});
  await demo.close().catch(() => {});
  await new Promise(resolve => authServer.close(resolve));
}
