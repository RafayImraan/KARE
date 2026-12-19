// Local test only: Ganache and wallet provider are simulated; the reported genesis is mocked.
import {chromium} from 'playwright';
import ganache from 'ganache';
import {BrowserProvider,ContractFactory,Wallet,getBytes} from 'ethers';
import {createServer} from 'vite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const artifact=JSON.parse(fs.readFileSync('src/settlement-artifact.json'));
const tokenArtifact=JSON.parse(fs.readFileSync('src/token-artifact.json'));
const server=await createServer({configFile:'vite.config.js',server:{port:0,host:'127.0.0.1',strictPort:false}});await server.listen();const base='http://127.0.0.1:'+server.httpServer.address().port;
const chain=ganache.provider({logging:{quiet:true},chain:{chainId:400,hardfork:'shanghai'}});const p=new BrowserProvider(chain,undefined,{cacheTimeout:-1});
const merchant=await p.getSigner(0),payer=await p.getSigner(1), merchantAddr=await merchant.getAddress(),payerAddr=await payer.getAddress();let selected=merchantAddr;
const c=await new ContractFactory(artifact.abi,artifact.bytecode,merchant).deploy();await c.waitForDeployment();const token=await new ContractFactory(tokenArtifact.abi,tokenArtifact.bytecode,merchant).deploy();await token.waitForDeployment();await(await token.connect(payer).faucet()).wait();
const contract=await c.getAddress(),tokenAddr=await token.getAddress();
const b=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox']});const page=await b.newPage({viewport:{width:1280,height:900}});let errors=[];page.on('pageerror',e=>errors.push(e.message));
try{
 await page.exposeFunction('__walletRequest',async req=>{if(req.method==='eth_accounts'||req.method==='eth_requestAccounts')return [selected];if(req.method==='wallet_switchEthereumChain')return null;if(req.method==='personal_sign'){const accounts=chain.getInitialAccounts();return new Wallet(accounts[selected.toLowerCase()].secretKey).signMessage(getBytes(req.params[0]))};if(req.method==='eth_getBlockByNumber'&&req.params[0]==='0x0'){const block=await chain.request(req);return {...block,hash:'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a'}}return chain.request(req)});
 await page.addInitScript(({contract,token})=>{localStorage.setItem('kare.testnet.contract',contract);localStorage.setItem('kare.testnet.token',token);window.ethereum={isMetaMask:true,request:args=>window.__walletRequest(args),on:()=>{},removeListener:()=>{}};window.addEventListener('eip6963:requestProvider',()=>window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:{info:{uuid:'11111111-1111-4111-8111-111111111111',name:'Simulated EVM Wallet'},provider:window.ethereum}})))},{contract,token:tokenAddr});
 await page.goto(base+'/#/app',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>document.querySelector('#evm-wallet-choice')?.options.length===2);await Promise.all([page.waitForEvent('load'),page.selectOption('#evm-wallet-choice','11111111-1111-4111-8111-111111111111')]);await page.waitForFunction(()=>document.querySelector('#evm-wallet-choice')?.value==='11111111-1111-4111-8111-111111111111');console.log('simulated EIP-6963 wallet discovered and selected');await page.locator('#connect').click();await page.waitForFunction(()=>document.querySelector('#merchant-account')?.textContent.includes('Merchant wallet'));await page.fill('#profile-name','North Star');await page.selectOption('#profile-asset','kUSD');await page.locator('#profile-save').click();try{await page.waitForFunction(()=>document.querySelector('#profile-message')?.textContent.includes('Local profile verified'),{timeout:10000})}catch(e){console.error('Profile message:',await page.locator('#profile-message').innerText());throw e};assert.equal(await page.locator('#profile-name').inputValue(),'North Star');console.log('local merchant profile saved with simulated wallet signature');
 for(const [kind,amount] of [['native','0.01'],['token','10']]){
  selected=merchantAddr;await page.goto(base+'/#/app',{waitUntil:'domcontentloaded'});await page.locator('#connect').click();await page.waitForFunction(()=>document.querySelector('#merchant-account')?.textContent.includes('Merchant wallet'),{timeout:30000});
  await page.selectOption('#asset',kind==='native'?'native':'token');await page.fill('#amount',amount);await page.locator('#invoice-form button[type=submit]').click();
  await page.waitForSelector('#message .success-card code',{state:'attached',timeout:60000});const link=await page.locator('#message .success-card code').textContent();const invoice=link.split('/').pop();assert.match(invoice,/^0x[0-9a-f]{64}$/i);console.log(kind,'created from merchant UI:',invoice);
  selected=payerAddr;await page.goto(link,{waitUntil:'domcontentloaded'});await page.waitForSelector('#pay-button',{timeout:30000});assert.equal(await page.locator('#checkout-status').innerText(),'Awaiting payment');await page.locator('#pay-button').click();
  await page.waitForFunction(()=>document.querySelector('#checkout-status')?.textContent==='Paid',{timeout:60000});assert.equal((await c.invoices(invoice)).paid,true);console.log(kind,'simulated UI paid; local invoice state confirmed');
 }
 assert.equal(await token.balanceOf(merchantAddr),10000000n);assert.deepEqual(errors,[]);console.log('LOCAL BROWSER E2E PASSED: invoice creation and native/token checkout with distinct simulated wallets. Mocked network and genesis; NOT ME testnet.');
}finally{await b.close();await chain.disconnect();await server.close()}
