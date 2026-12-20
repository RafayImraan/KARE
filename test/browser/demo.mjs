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
  await page.waitForSelector('#merchant-form');
  await page.selectOption('#m-login','ME Wallet');
  await page.fill('#m-name','North Star Studio');
  await page.selectOption('#m-chain','Meta Earth');
  await page.selectOption('#m-asset','MEC');
  await page.fill('#m-wallet','0x1111111111111111111111111111111111111111');
  await page.click('#merchant-save');
  await page.waitForFunction(()=>document.querySelector('#merchant-status').textContent.includes('Saved. Receives'));
  await page.fill('#o-product','Order #1043');
  await page.fill('#o-amount','1');
  await page.selectOption('#o-source-chain','Meta Earth');
  await page.selectOption('#o-source-asset','MEC');
  await page.click('#order-create');
  await page.waitForFunction(()=>document.querySelector('#order-status').textContent.includes('Order created'));
  await page.click('#q-refresh');
  await page.waitForFunction(()=>document.querySelector('#q-deposit').textContent.trim()!=='-');
  await page.click('#q-confirm');
  await page.waitForFunction(()=>document.querySelector('#w-status').textContent.includes('PAID'));
  const evt=await page.evaluate(()=>document.querySelector('#w-event').textContent);
  if(!/t=\d+,v1=[0-9a-f]{64}/.test(evt)) throw new Error('signed webhook missing');
  console.log('demo browser ok');
  await browser.close();
} finally {
  server.kill();
}
