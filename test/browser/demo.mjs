import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const server = spawn(process.execPath, ['scripts/demo-server.mjs'], {env:{...process.env,PORT:'8799'}, stdio:['ignore','pipe','pipe']});
let out=''; server.stdout.on('data',d=>out+=d); server.stderr.on('data',d=>out+=d);
const waitReady = async ()=>{ for(let i=0;i<50;i++){ try{ const r=await fetch('http://127.0.0.1:8799/api/health'); if(r.ok) return; }catch{} await delay(200);} throw new Error('server not ready\n'+out); };
try {
  await waitReady();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:8799/#/demo');
  await page.waitForSelector('#m-form');
  await page.selectOption('#m-login','ME Wallet');
  await page.fill('#m-name','North Star Studio');
  await page.selectOption('#m-chain','Meta Earth');
  await page.fill('#m-asset','MEC');
  await page.fill('#m-wallet','0x1111111111111111111111111111111111111111');
  await page.click('#m-form button[type="submit"]');
  await page.waitForSelector('#m-status:has-text("Merchant saved")');
  await page.fill('#o-amount','10');
  await page.click('#o-form button[type="submit"]');
  await page.waitForSelector('#o-status:has-text("Order created")');
  await page.selectOption('#q-chain','Arbitrum');
  await page.selectOption('#q-asset','USDC');
  await page.click('#q-form button[type="submit"]');
  await page.waitForSelector('#q-address');
  await page.click('#q-confirm');
  await page.waitForSelector('#w-status:has-text("PAID")');
  console.log('demo browser ok');
  await browser.close();
} finally {
  server.kill();
}
