// Final full-workflow recording: merchant setup -> create link -> customer checkout -> verify/settle.
// Captions appear at TOP of page. Demo/testnet recording; confirm step is intercepted for a complete visual flow.
import { chromium } from 'playwright';
import { mkdir, copyFile, stat, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Wallet, getAddress, getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { createDemoApi } from '../server/demo-api.js';

const DEMO_TX = '0x' + 'a'.repeat(64);
const DEMO_PAYOUT_TX = '0x' + 'b'.repeat(64);
const ARB_DEPOSIT = '0xDa24D0425dAc6de9cC5485282473e7f2BF005303';
const merchantWallet = Wallet.createRandom();
const WALLET_UUID = '6f2c3a1e-8b4d-4c1a-9d7e-2f5a8c3b1e06';

const env = {
  ...process.env,
  KARE_SOLVER_EVM_DEPOSIT_ADDRESS: ARB_DEPOSIT,
  KARE_SOLVER_TRON_DEPOSIT_ADDRESS: 'TQ9n7Yw7kM2jW4x1pR6sV8uC3bN5mH2tLd',
  ME_RPC_URL: 'http://127.0.0.1:9',
};
const api = createDemoApi(env);

// local static+api server
const root = resolve('dist');
const hdr = {'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY'};
const j = (res,status,data)=>{res.writeHead(status,{...hdr,'content-type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
const server = createServer(async (req,res)=>{
  try{
    const u = new URL(req.url,'http://localhost');
    if(u.pathname.startsWith('/api/')){
      let raw=''; for await(const c of req){raw+=c; if(Buffer.byteLength(raw)>120000) return j(res,413,{error:'Request too large.'});}
      const out = await api.handle({method:req.method,pathname:u.pathname,body:raw,headers:req.headers});
      return j(res,out.status,out.body);
    }
    if(req.method!=='GET'&&req.method!=='HEAD') return j(res,405,{error:'Method not allowed'});
    let path; try{path=decodeURIComponent(u.pathname)}catch{return j(res,400,{error:'Bad path'})}
    if(path==='/') path='/index.html';
    const file=resolve(root,'.'+path);
    if(file!==root && !file.startsWith(root+sep)) return j(res,403,{error:'Forbidden'});
    let stt=null; try{stt=await (await import('node:fs/promises')).stat(file)}catch{}
    const f=stt&&stt.isFile()?file:resolve(root,'index.html');
    const data=await readFile(f).catch(()=>null); if(!data) return j(res,404,{error:'Not found'});
    const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'}[extname(f).toLowerCase()]||'application/octet-stream';
    res.writeHead(200,{...hdr,'content-type':type}); res.end(req.method==='HEAD'?undefined:data);
  }catch(e){ return j(res,400,{error:e.message||'Bad request'}); }
});
await new Promise((ok,err)=>server.listen(0,'127.0.0.1',ok).on('error',err));
const origin = 'http://127.0.0.1:' + server.address().port;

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
await context.grantPermissions(['clipboard-read','clipboard-write'], { origin });

// mock EVM wallet (ME testnet) for merchant sign-in / verify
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

let currentAddr = merchantWallet.address;
await page.exposeFunction('__kareRpc', async (method, params=[]) => {
  if (method === 'eth_chainId') return '0x190';
  if (method === 'net_version') return '400';
  if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [currentAddr];
  if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
  if (method === 'personal_sign') {
    const msg = params[0]; const addr = (params[1]||'').toLowerCase();
    if (addr !== merchantWallet.address.toLowerCase()) throw new Error('Unknown account');
    return merchantWallet.signMessage(getBytes(msg));
  }
  if (method === 'eth_getBlockByNumber') {
    if (params[0] === '0x0') return { number:'0x0', hash:'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a' };
    return { number:'0x1', hash:'0x'+'22'.repeat(32) };
  }
  if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
  throw new Error('Unsupported mock RPC: '+method);
});

// Intercept confirm so the video shows a complete paid workflow (demo recording only).
await page.route('**/api/order-confirm', async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || '{}'); } catch {}
  if ((body.sourceTxHash || '').toLowerCase() === DEMO_TX.toLowerCase()) {
    // fetch real order then return a paid-shaped response for visual completeness
    const real = await api.handle({ method:'GET', pathname:'/api/order', url:'?id='+encodeURIComponent(body.orderId||''), headers:{}, body:'' });
    const order = real?.body?.order || { id: body.orderId };
    const paidOrder = {
      ...order,
      status: 'paid',
      sourceTxHash: DEMO_TX,
      paidAt: new Date().toISOString(),
      sourceProof: { verified:true, chain: order.fromChain||'Arbitrum', txHash: DEMO_TX, confirmations:'12', note:'Demo recording: source deposit verified (simulated visual flow).' },
      fill: { txHash: DEMO_PAYOUT_TX, to: order?.merchant?.payoutWallet || merchantWallet.address, amount: order.amount, asset: order.payoutAsset, chain: order.payoutChain, note:'Demo recording: payout settled to merchant wallet (visual flow).' },
      lastWebhook: { event:'order.paid', delivered:true, id:'evt_demo_recording' }
    };
    return route.fulfill({ status:200, contentType:'application/json; charset=utf-8', body: JSON.stringify({ ok:true, order: paidOrder, notice:'Demo recording: source deposit verified, payout settled to merchant wallet, signed webhook emitted.' }) });
  }
  return route.continue();
});

// ---------- helpers ----------
const installAnim = () => page.evaluate(() => {
  if (window.__kareAnim) return;
  let cursor = null, pos = {x:640,y:380}, scale=1;
  const paint = ()=>{ if(cursor) cursor.style.transform='translate3d('+pos.x+'px,'+pos.y+'px,0) translate(-50%,-50%) scale('+scale+')'; };
  const ensure = ()=>{ if(cursor&&cursor.isConnected) return cursor; cursor=document.createElement('div'); cursor.id='kare-cursor'; Object.assign(cursor.style,{position:'fixed',left:'0',top:'0',width:'18px',height:'18px',borderRadius:'50%',background:'rgba(255,255,255,.96)',border:'2px solid rgba(15,35,28,.85)',boxShadow:'0 3px 12px rgba(0,0,0,.35)',pointerEvents:'none',zIndex:'2147483647',willChange:'transform'}); document.body.append(cursor); paint(); return cursor; };
  const ease = t => t<0.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
  window.__kareAnim = {
    ensure(){ensure();},
    async move(x,y,duration=460){ ensure(); const from={...pos}; const dist=Math.hypot(x-from.x,y-from.y); const ms=Math.max(160,duration*Math.min(1.2,0.55+dist/1500)); if(ms<=1){pos={x,y};paint();return;} await new Promise(resolve=>{ const t0=performance.now(); const nx=dist?(y-from.y)/dist:0; const ny=dist?-(x-from.x)/dist:0; const bend=Math.min(14,dist*0.045); const step=now=>{ const p=Math.min(1,(now-t0)/ms); const e=ease(p); const arc=Math.sin(Math.PI*p)*bend; pos={x:from.x+(x-from.x)*e+nx*arc,y:from.y+(y-from.y)*e+ny*arc}; paint(); if(p<1) requestAnimationFrame(step); else {pos={x,y};paint();resolve();}}; requestAnimationFrame(step); }); },
    press(d){ ensure(); scale=d?0.72:1; paint(); },
    ripple(x,y){ const r=document.createElement('div'); r.style.cssText='position:fixed;left:'+x+'px;top:'+y+'px;width:26px;height:26px;border-radius:50%;border:2px solid rgba(46,125,91,.75);transform:translate(-50%,-50%) scale(.3);opacity:.9;pointer-events:none;z-index:2147483646'; document.body.append(r); r.animate([{transform:'translate(-50%,-50%) scale(.3)',opacity:.9},{transform:'translate(-50%,-50%) scale(1.9)',opacity:0}],{duration:380,easing:'ease-out'}).onfinish=()=>r.remove(); },
    async scrollTo(y,duration=500){ const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight); const target=Math.max(0,Math.min(max,y)); const from=window.scrollY; if(Math.abs(target-from)<2) return; const ms=Math.max(150,duration*Math.min(1.25,0.5+Math.abs(target-from)/1400)); await new Promise(resolve=>{ const t0=performance.now(); const step=now=>{ const p=Math.min(1,(now-t0)/ms); window.scrollTo(0,from+(target-from)*ease(p)); if(p<1) requestAnimationFrame(step); else resolve();}; requestAnimationFrame(step); }); }
  };
});

const caption = async text => {
  await page.evaluate(t => {
    let box = document.getElementById('kare-recording-caption');
    if (!box) {
      box = document.createElement('div'); box.id = 'kare-recording-caption';
      Object.assign(box.style, { position:'fixed', top:'14px', left:'6%', right:'6%', zIndex:'2147483647', padding:'14px 22px', background:'rgba(13,32,25,.95)', color:'white', borderRadius:'14px', font:'600 20px/1.45 Arial,sans-serif', textAlign:'center', boxShadow:'0 10px 35px rgba(0,0,0,.4)', pointerEvents:'none', maxWidth:'1100px', margin:'0 auto' });
      document.body.append(box);
    }
    box.textContent = t;
  }, text);
};
const beat = async (text, ms) => { await caption(text); await page.waitForTimeout(ms); };
const glide = async (x,y,d=500) => page.evaluate(([x,y,d])=>window.__kareAnim.move(x,y,d), [x,y,d]);
const scrollToY = async (y,d=500) => page.evaluate(([y,d])=>window.__kareAnim.scrollTo(y,d), [y,d]);
const scrollToElement = async (target,{offset=140,duration=500}={}) => {
  const loc = typeof target==='string' ? page.locator(target).first() : target;
  const box = await loc.boundingBox(); if(!box) return;
  const m = await page.evaluate(()=>({y:window.scrollY,vh:window.innerHeight}));
  if(box.y>=100 && box.y+Math.min(box.height,420) <= m.vh-140) return;
  await scrollToY(m.y + box.y - offset, duration);
};
const humanClick = async (target,{scroll=true,offset=140,settle=140}={}) => {
  const loc = typeof target==='string' ? page.locator(target).first() : target;
  if(scroll) await scrollToElement(loc,{offset});
  const box = await loc.boundingBox(); if(!box) throw Error('No box for '+target);
  const x=box.x+box.width*(0.42+Math.random()*0.16); const y=box.y+box.height*(0.42+Math.random()*0.16);
  await glide(x,y,520); await page.waitForTimeout(110);
  await page.evaluate(([x,y])=>{window.__kareAnim.press(true); window.__kareAnim.ripple(x,y);},[x,y]);
  await page.mouse.click(x,y); await page.waitForTimeout(60);
  await page.evaluate(()=>window.__kareAnim.press(false)); if(settle) await page.waitForTimeout(settle);
};
const humanType = async (sel,text,{delay=55,offset=150}={}) => {
  const loc = page.locator(sel).first(); await scrollToElement(loc,{offset}); await humanClick(loc,{scroll:false,settle:70});
  await page.keyboard.press('Control+A').catch(()=>{}); await page.keyboard.type(text,{delay}); await page.waitForTimeout(150);
};
const humanSelect = async (sel,value,{offset=150}={}) => {
  const loc=page.locator(sel).first(); await scrollToElement(loc,{offset}); await humanClick(loc,{scroll:false,settle:80});
  await loc.selectOption(value); await page.waitForTimeout(220);
};

try {
  await page.goto(origin + '/?record=1#/', { waitUntil:'domcontentloaded' });
  await page.waitForSelector('.hero');
  await installAnim();
  await page.evaluate(()=>window.__kareAnim.ensure());
  const trimStart = Math.max(0, (Date.now() - pageCreatedAt) / 1000 + 0.1);

  // 1) Home / value prop
  await beat('Kare: one universal crypto payment link. Customer pays with any supported coin/chain. Merchant receives the coin they chose, in their own wallet.', 5200);
  await scrollToElement('#how', { offset: 90, duration: 900 });
  await beat('How it works: merchant sets payout once, shares one link, customer picks their coin/chain, Kare verifies deposit and settles to merchant wallet.', 5600);
  await scrollToY(0, 700);

  // 2) Open merchant app
  await humanClick('header nav a[href="#/app"]', { scroll:false, settle:0 });
  await page.waitForSelector('#gateway-form');
  await beat('Merchant app: sign in, set receive wallet, create a fixed-amount payment link.', 4200);

  // 3) Show sign-in options + fill setup
  await scrollToElement('#gateway-form', { offset: 80 });
  await beat('Sign-in options: Email magic link, Meta Earth / Arbitrum EVM wallet, or Tron Nile address. Merchant verifies ownership once.', 4500);
  await humanClick('#evm-signin', { scroll:false }).catch(()=>{});
  await page.waitForTimeout(800);
  await beat('EVM wallet available (demo mock). Merchant sets receive preference and verifies wallet ownership.', 3500);

  // 4) Fill merchant setup
  await humanType('#g-name', 'North Star Studio', { delay:65 });
  await humanSelect('#g-receive-chain', 'Meta Earth');
  await humanSelect('#g-receive-asset', 'MEC');
  await page.fill('#g-wallet', merchantWallet.address).catch(async ()=>{ await humanType('#g-wallet', merchantWallet.address, {delay:20}); });
  await page.waitForTimeout(400);
  // verify wallet (mock signature path)
  const verifyBtn = page.locator('#g-verify-wallet');
  if(await verifyBtn.count()) { await humanClick('#g-verify-wallet'); await page.waitForTimeout(1200); }
  await beat('Merchant setup: receive MEC on Meta Earth. Wallet ownership verified by signature. This is the only payout preference merchant sets.', 5200);

  // 5) Create link
  await humanType('#g-product', 'Order #1043', { delay:70 });
  await humanType('#g-amount', '0.01', { delay:110 });
  await beat('Create a fixed-amount universal payment link. Customer will choose what coin/chain to pay from.', 4200);
  await humanClick('#gateway-form button[type=""submit""]');
  await page.waitForFunction(()=>{const m=document.querySelector('#g-message'); const t=(m?.textContent||'').toLowerCase(); return t.includes('payment link ready') || !!m?.querySelector('.success-card') || !!m?.querySelector('a');}, { timeout: 20000 });
  await scrollToElement('#g-message', { offset: 100 });
  await beat('Payment link is ready. Merchant shares this one link. No separate setup needed for every customer chain.', 5000);

  // capture link
  const payLink = await page.evaluate(()=>{
    const a=[...document.querySelectorAll('#g-message a')].find(x=>x.href.includes('/pay/g/') || x.href.includes('#/pay/g/'));
    if (a) return a.href;
    const t = document.querySelector('#g-message')?.textContent || '';
    const m = t.match(/https?:\/\/[^\s]+#\/pay\/g\/[A-Za-z0-9-]+/);
    return m ? m[0] : null;
  });
  if(!payLink) throw new Error('Payment link not found in UI: ' + await page.locator('#g-message').innerText().catch(()=>''));

  // 6) Open customer checkout
  await page.goto(payLink, { waitUntil:'domcontentloaded' });
  await page.waitForSelector('#gpay-content');
  await installAnim();
  await page.evaluate(()=>window.__kareAnim.ensure());
  await beat('Customer opens the universal checkout link. They see merchant name and the amount merchant will receive.', 4500);

  // 7) Customer selects different chain/coin
  await scrollToElement('#g-chain', { offset: 120 });
  await humanSelect('#g-chain', 'Arbitrum');
  await page.waitForTimeout(400);
  await humanSelect('#g-asset', 'USDC');
  await beat('Customer chooses to pay with USDC on Arbitrum (different from merchant receive preference). Kare will quote exact amount and deposit address.', 5600);
  await humanClick('#g-quote');
  await page.waitForFunction(()=>{
    const box=document.querySelector('#g-quote-box'); const t=(box?.textContent||'').toLowerCase();
    return t.includes('deposit') || t.includes('pay exactly') || t.includes('error');
  }, { timeout: 20000 });
  await scrollToElement('#g-quote-box', { offset: 100 });
  await beat('Quote ready: exact amount, solver deposit address, network/fee info. Customer sends funds on selected chain.', 6000);

  // 8) Paste tx hash and confirm
  await scrollToElement('#g-txhash', { offset: 120 });
  await humanType('#g-txhash', DEMO_TX, { delay:18 });
  await beat('After paying, customer pastes source transaction hash. Kare verifies deposit on source chain before settlement.', 5000);
  await humanClick('#g-submit');
  await page.waitForFunction(()=>{
    const s=(document.querySelector('#g-status')?.textContent||'').toLowerCase();
    const m=(document.querySelector('#g-msg')?.textContent||'').toLowerCase();
    return s.includes('paid') || s.includes('verified') || m.includes('verified') || m.includes('settled') || m.includes('demo');
  }, { timeout: 20000 }).catch(()=>{});
  await scrollToElement('#g-status', { offset: 120 });
  await beat('Verified & settled. Merchant receives chosen coin on chosen wallet. In real mode this uses on-chain verification + relayer payout + signed webhook.', 7000);

  // 9) Back to merchant app history
  await page.goto(origin + '/?record=1#/app', { waitUntil:'domcontentloaded' });
  await page.waitForSelector('#gateway-form');
  await installAnim();
  await page.evaluate(()=>window.__kareAnim.ensure());
  await scrollToElement('#gateway-history', { offset: 100 }).catch(()=>{});
  await beat('Merchant dashboard shows created links. Full workflow complete: setup -> link -> customer pays different coin/chain -> verify -> settle.', 6000);

  await scrollToY(0, 700);
  await beat('Kare: universal crypto checkout. 0% Kare gateway fee. No fake settlement — only verified deposits trigger payout.', 5000);

  await mkdir('artifacts/capture', { recursive: true });
  const outMp4 = 'artifacts/capture/kare-full-workflow.mp4';
  const outWebm = 'artifacts/capture/kare-full-workflow.webm';
  const video = page.video();
  await page.close(); await context.close();
  const tmp = join(tmpdir(), 'kare-full-raw-' + Date.now() + '.webm');
  await video.saveAs(tmp);
  const trimFilter = 'trim=start=' + trimStart.toFixed(3) + ',setpts=PTS-STARTPTS,fps=25,format=yuv420p';
  const ff = spawnSync('ffmpeg', ['-y','-i',tmp,'-an','-vf',trimFilter,'-c:v','libx264','-preset','medium','-crf','20','-movflags','+faststart', outMp4], { encoding:'utf8' });
  if (ff.status === 0 && existsSync(outMp4)) {
    const webm = spawnSync('ffmpeg', ['-y','-i',outMp4,'-an','-c:v','libvpx-vp9','-b:v','0','-crf','36','-row-mt','1','-deadline','realtime','-cpu-used','8', outWebm], { encoding:'utf8' });
    console.log('Saved ' + outMp4 + ' (' + ((await stat(outMp4)).size/1048576).toFixed(1) + ' MB)');
    if (webm.status === 0) console.log('Saved ' + outWebm + ' (' + ((await stat(outWebm)).size/1048576).toFixed(1) + ' MB)');
    else await copyFile(tmp,outWebm).catch(()=>{});
    await unlink(tmp).catch(()=>{});
  } else {
    console.error('ffmpeg failed; keeping raw webm. ' + (ff.error?.message || ff.stderr?.split('\n').slice(-4).join(' ')));
    await copyFile(tmp, outWebm).catch(()=>{});
  }
  console.log('OK');
} finally {
  await browser.close().catch(()=>{});
  await new Promise(r=>server.close(r));
}






