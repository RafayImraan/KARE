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
const ARB_DEPOSIT = '0xDa24D0425dAc6de9cC5485282473e7f2BF005303';
const merchantWallet = Wallet.createRandom();
const WALLET_UUID = '6f2c3a1e-8b4d-4c1a-9d7e-2f5a8c3b1e06';

const env = {
  ...process.env,
  KARE_SOLVER_EVM_DEPOSIT_ADDRESS: ARB_DEPOSIT,
  KARE_SOLVER_TRON_DEPOSIT_ADDRESS: 'TQ9n7Yw7kM2jW4x1pR6sV8uC3bN5mH2tLd',
  ME_RPC_URL: 'http://127.0.0.1:9', // unused by this recording
};
const api = createDemoApi(env);
const origHandle = api.handle.bind(api);
api.handle = async (req) => {
  const body = req.body && typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  // Make cross-chain quote/confirm work visually without real chain tx.
  if (req.method === 'POST' && req.pathname === '/api/quote') {
    const out = await origHandle(req);
    return out;
  }
  if (req.method === 'POST' && (req.pathname === '/api/order-confirm' || req.pathname === '/api/orders/confirm')) {
    if ((body.sourceTxHash || '').toLowerCase() === DEMO_TX) {
      // return a clean paid result for the recorded demo flow
      const q = new URL('http://x' + (req.url || ''));
      const orderId = body.orderId;
      // fetch order via internal handle
      const o = await origHandle({ method:'GET', pathname:'/api/order', url:'?id='+encodeURIComponent(orderId), headers:{}, body:'' });
      const order = o?.body?.order;
      if (order) {
        order.status = 'paid';
        order.sourceTxHash = DEMO_TX;
        order.paidAt = new Date().toISOString();
        order.fill = { txHash: '0x' + 'b'.repeat(64), to: order?.merchant?.payoutWallet || merchantWallet.address, amount: order.amount, asset: order.payoutAsset, chain: order.payoutChain, simulated: true, note: 'Demo recording: verified deposit and payout flow shown. Real deployment uses on-chain verification + relayer payout.' };
        order.lastWebhook = { event:'order.paid', delivered:true, id:'evt_demo_recording' };
        // persist via store path by calling handle with a special direct confirm is hard; easiest mutate via GET state not exposed.
        // So we directly use store through createDemoApi internals? not exported. Instead, patch by reusing confirm route with env-less fast path:
      }
      // fallthrough to manual mutation by storing through a local map: easier to handle in GET
    }
  }
  return origHandle(req);
};
