// Shared demo gateway API — used by local demo server and Vercel serverless functions.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { verifyMessage } from 'ethers';
import { TronWeb } from 'tronweb';
import { signWebhook, verifyWebhook } from '../packages/kare-webhooks/index.js';
import { createSolverRelayer } from './solver-relayer.js';
import { createStore } from './store.js';

export const SOURCE_CHAINS = ['Meta Earth','Arbitrum Sepolia','Tron Nile'];
export const LOGIN_OPTIONS = ['Email magic link', 'Meta Earth wallet', 'Arbitrum Sepolia wallet', 'Tron Nile wallet'];
export const ASSETS = {
  'Meta Earth': ['MEC','USDT','USDC'],
  'Arbitrum Sepolia': ['USDT'],
  'Tron Nile': ['USDT']
};
const DEFAULT_ME_RPC = 'http://118.175.0.249:8545';
const DEFAULT_ME_GENESIS = '0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';

async function meRpc(rpcUrl, method, params) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
  const res = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let r; try { r = JSON.parse(text); } catch { throw Error('ME RPC bad response'); }
  if (!res.ok || r.error || !Object.hasOwn(r, 'result')) throw Error(r?.error?.message || 'ME RPC request failed.');
  return r.result;
}

function exactUnits(value, decimals) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(value)) throw Error('Order amount is invalid.');
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) throw Error('Order amount has too many decimal places for its payout asset.');
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals));
}

async function verifyMeTxHash(txHash, rpcUrl = DEFAULT_ME_RPC, genesisExpected = DEFAULT_ME_GENESIS, expected) {
  if (typeof txHash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw Error('Enter a valid ME testnet tx hash (0x + 64 hex chars).');
  const [chainId, genesis, receipt, tx] = await Promise.all([
    meRpc(rpcUrl, 'eth_chainId', []),
    meRpc(rpcUrl, 'eth_getBlockByNumber', ['0x0', false]),
    meRpc(rpcUrl, 'eth_getTransactionReceipt', [txHash]),
    meRpc(rpcUrl, 'eth_getTransactionByHash', [txHash])
  ]);
  if (BigInt(chainId) !== 400n) throw Error('RPC is not ME chain 400.');
  if ((genesis?.hash || '').toLowerCase() !== genesisExpected.toLowerCase()) throw Error('ME genesis hash mismatch.');
  if (!receipt) throw Error('Transaction not found on ME testnet.');
  if (receipt.status !== '0x1') throw Error('Transaction found but failed (status != success).');
  if (!tx) throw Error('Transaction details are unavailable on ME testnet.');
  if (!expected?.merchant?.payoutWallet || expected.order?.payoutChain !== 'Meta Earth') throw Error('This manual verifier only accepts an ME payout for a configured Meta Earth order.');
  const wallet = expected.merchant.payoutWallet.toLowerCase();
  const asset = expected.order.payoutAsset;
  const amount = exactUnits(expected.order.amount, asset === 'MEC' ? 18 : 6);
  if (asset === 'MEC') {
    if ((tx.to || '').toLowerCase() !== wallet || BigInt(tx.value || '0x0') !== amount) {
      throw Error('ME transaction recipient and exact MEC amount do not match this order.');
    }
  } else {
    if (!['USDT', 'USDC'].includes(asset)) throw Error('Unsupported ME payout asset for transaction verification.');
    const tokenAddress = expected.tokenAddress;
    if (!tokenAddress) throw Error(`ME payout token for ${asset} is not configured.`);
    const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    const recipientTopic = '0x' + wallet.slice(2).toLowerCase().padStart(64, '0');
    const match = (receipt.logs || []).some(log =>
      (log.address || '').toLowerCase() === tokenAddress.toLowerCase() &&
      (log.topics?.[0] || '').toLowerCase() === transferTopic &&
      (log.topics?.[2] || '').toLowerCase() === recipientTopic &&
      BigInt(log.data || '0x0') === amount
    );
    if (!match) throw Error(`ME transaction has no exact ${asset} transfer to this order's merchant wallet.`);
  }
  return {
    verified: true,
    chainId: 400,
    rpc: rpcUrl,
    txHash: txHash.toLowerCase(),
    blockNumber: receipt.blockNumber,
    from: tx?.from || null,
    to: tx?.to || null,
    value: tx?.value || null,
    status: 'success'
  };
}

const parseUnits = s => { if (typeof s !== 'string' || !/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,6})?$/.test(s)) throw Error('Enter amount with up to 6 decimals.'); const [a, b = ''] = s.split('.'); const n = BigInt(a) * 1000000n + BigInt((b + '000000').slice(0, 6)); if (n === 0n) throw Error('Amount must be positive.'); return n; };
const fmt = n => { const a = n / 1000000n, b = (n % 1000000n).toString().padStart(6, '0').replace(/0+$/, ''); return a.toString() + (b ? '.' + b : ''); };
const pick = (arr, v) => arr.includes(v) ? v : null;
const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : null;
const addr = (v, chain) => { if (typeof v !== 'string') return null; const s = v.trim(); if (chain === 'Tron Nile') return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s) ? s : null; return /^0x[0-9a-fA-F]{40}$/.test(s) ? s : null; };
function safeReturnUrl(value, env) { if (!value) return null; try { const u = new URL(value); if (u.username || u.password || !(u.protocol === 'https:' || (env.NODE_ENV !== 'production' && u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname)))) return null; return u.href; } catch { return null; } }
function recordOrderEvent(order, type, details = {}) {
  order.events ||= [];
  order.events.push({ type, at: new Date().toISOString(), ...details });
}

function postLedgerJournal(state, order, { kind, chain, asset, amount, txHash, logIndex = null }) {
  state.ledger ||= [];
  const id = `${kind}:${order.id}`;
  const existing = state.ledger.find(entry => entry.id === id);
  if (existing) return existing;
  const value = String(amount);
  const accounts = kind === 'source_deposit'
    ? ['assets:source_custody', 'liabilities:customer_deposits']
    : kind === 'late_deposit'
      ? ['assets:source_custody', 'liabilities:late_payment_review']
      : ['liabilities:merchant_payouts', 'assets:settlement_inventory'];
  const journal = {
    id, orderId: order.id, merchantId: order.merchantId, kind, chain, asset,
    amount: value, txHash: txHash || null, logIndex: logIndex === null ? null : String(logIndex),
    postings: [
      { account: accounts[0], side: 'debit', amount: value },
      { account: accounts[1], side: 'credit', amount: value }
    ],
    createdAt: new Date().toISOString()
  };
  state.ledger.push(journal);
  recordOrderEvent(order, 'ledger.journal_posted', { journalId: id, kind, chain, asset, amount: value, txHash: journal.txHash });
  return journal;
}

function reconcileOrderLedger(order, ledger) {
  const entries = ledger.filter(entry => entry.orderId === order.id);
  const balanced = entries.every(entry => entry.postings?.length === 2 &&
    entry.postings[0].side === 'debit' && entry.postings[1].side === 'credit' &&
    entry.postings[0].amount === entry.postings[1].amount &&
    entry.postings[0].amount === entry.amount);
  const source = entries.find(entry => entry.kind === 'source_deposit' || entry.kind === 'late_deposit');
  const payout = entries.find(entry => entry.kind === 'merchant_payout');
  const expectedPayoutHash = order.fill?.payout?.txHash || order.settlement?.fill?.payout?.txHash || order.settlement?.txHash || null;
  const sourceLogIndex = order.sourceProof?.source?.logIndex ?? order.sourceProof?.source?.paid?.logIndex ?? null;
  const sourceMatched = !!source && source.txHash?.toLowerCase() === order.sourceTxHash?.toLowerCase() &&
    source.chain === order.fromChain && source.asset === order.fromAsset && source.amount === String(order.quote?.amountIn || '') &&
    source.logIndex === (sourceLogIndex === null ? null : String(sourceLogIndex));
  const payoutMatched = order.status === 'paid' && !!payout && payout.amount === String(order.amount) &&
    payout.chain === order.payoutChain && payout.asset === order.payoutAsset &&
    !!expectedPayoutHash && payout.txHash?.toLowerCase() === expectedPayoutHash.toLowerCase();
  const complete = order.status === 'paid' && sourceMatched && payoutMatched && balanced;
  return {
    status: complete ? 'reconciled' : order.status === 'late_payment_review' ? 'manual_review' : (order.status === 'paid' ? 'mismatch' : (sourceMatched ? 'in_progress' : 'pending')),
    balanced, sourceMatched, payoutMatched,
    expectedSource: { chain: order.fromChain || null, asset: order.fromAsset || null, amount: order.quote?.amountIn || null, txHash: order.sourceTxHash || null },
    expectedPayout: { chain: order.payoutChain || null, asset: order.payoutAsset || null, amount: order.amount || null, txHash: expectedPayoutHash },
    entries
  };
}

export function createDemoApi(env = process.env) {
  const secret = env.KARE_WEBHOOK_SECRET || randomBytes(32).toString('hex');
  const solver = createSolverRelayer(env);
  const store = createStore(env);
  const ME_RPC = env.ME_RPC_URL || DEFAULT_ME_RPC;
  const ME_GENESIS = (env.ME_GENESIS_HASH || DEFAULT_ME_GENESIS).toLowerCase();
  const authUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const authKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

  function merchantToken(headers) {
    const bearer = String(headers.authorization || '').match(/^Bearer ([^\s]{20,8192})$/)?.[1];
    if (bearer) return bearer;
    const cookie = String(headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('kare_session='));
    if (!cookie) return null;
    try { const value = decodeURIComponent(cookie.slice('kare_session='.length)); return value.length >= 20 && value.length <= 8192 ? value : null; } catch { return null; }
  }

  async function verifyMerchantSession(headers) {
    const token = merchantToken(headers);
    if (!token) return { error: 'Sign in to your merchant account before setup.' };
    if (!authUrl || !authKey) return { unavailable: true };
    try {
      const response = await fetch(`${authUrl}/auth/v1/user`, { headers: { apikey: authKey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000), redirect: 'error' });
      if (!response.ok) return { error: 'Merchant session is invalid or expired. Sign in again.' };
      const user = await response.json();
      return /^[0-9a-f-]{36}$/i.test(user?.id || '') ? { user } : { error: 'Merchant session is invalid.' };
    } catch { return { unavailable: true }; }
  }

  async function emitPaidWebhook(state, o, settlement) {
    const m = state.merchants.get(o.merchantId);
    if (o.status === 'paid') return { ok: true, order: o, webhook: o.lastWebhook };
    o.status = 'paid'; o.paidAt = o.paidAt || new Date().toISOString(); o.settlement = settlement;
    postLedgerJournal(state, o, { kind: 'merchant_payout', chain: o.payoutChain, asset: o.payoutAsset, amount: o.amount, txHash: settlement?.fill?.payout?.txHash || settlement?.txHash || null });
    recordOrderEvent(o, 'payment.settled', { sourceTxHash: o.sourceTxHash, fillTxHash: settlement?.fill?.payout?.txHash || settlement?.txHash || null });
    const event = { id: 'evt_' + randomUUID().replace(/-/g, ''), type: 'payment.settled', createdAt: o.paidAt, data: { orderId: o.id, externalOrderId: o.externalOrderId || null, metadata: o.metadata || {}, intentId: o.intent?.id || o.quote?.intentId || null, orderIdHex: o.intent?.orderIdHex || null, merchantId: o.merchantId, amount: o.amount, asset: o.payoutAsset, payoutChain: o.payoutChain, fromChain: o.fromChain, fromAsset: o.fromAsset, sourceTxHash: o.sourceTxHash || null, sourceLogIndex: o.sourceProof?.source?.logIndex ?? o.sourceProof?.source?.paid?.logIndex ?? null, fillTxHash: settlement?.fill?.payout?.txHash || settlement?.txHash || null, depositAddress: o.quote?.depositAddress || null, settlement } };
    const raw = JSON.stringify(event);
    const sig = signWebhook(raw, m?.webhookSecret || secret);
    // Built-in receiver check: verify signature in-process (works locally and on serverless).
    const verified = verifyWebhook(raw, sig, m?.webhookSecret || secret);
    const delivery = { delivered: !m?.webhookUrl, target: m?.webhookUrl ? 'merchant-endpoint' : 'built-in-receiver', signature: sig, timestamp: Number(sig.match(/^t=(\d+)/)?.[1] || 0), attempts: 0, nextAttemptAt: new Date().toISOString(), receiverStatus: verified ? 200 : 401 };
    if (m?.webhookUrl && /^https?:\/\//.test(m.webhookUrl)) {
      try {
        delivery.attempts = 1;
        const out = await fetch(m.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'kare-signature': sig, 'x-kare-timestamp': String(delivery.timestamp), 'x-kare-signature': 'v1=' + sig.split('v1=')[1], 'x-kare-event': event.type, 'idempotency-key': event.id, 'user-agent': 'Kare-Demo/0.1' }, body: raw, signal: AbortSignal.timeout(5000), redirect: 'error' });
        delivery.external = { url: m.webhookUrl, ok: out.ok, status: out.status };
        delivery.delivered = out.ok;
        if (!out.ok) delivery.nextAttemptAt = new Date(Date.now() + 10_000).toISOString();
      } catch (e) { delivery.external = { url: m.webhookUrl, ok: false, error: e.message }; delivery.nextAttemptAt = new Date(Date.now() + 10_000).toISOString(); }
    }
    if (delivery.delivered) delivery.deliveredAt = new Date().toISOString();
    else delivery.nextAttemptAt ||= new Date(Date.now() + 10_000).toISOString();
    o.lastWebhook = { eventId: event.id, signature: sig, delivery };
    state.webhooks.unshift({ event, delivery });
    return { ok: true, order: o, webhook: o.lastWebhook };
  }

  function enqueueDetectedWebhook(state, o) {
    const m = state.merchants.get(o.merchantId);
    if (!m || o.detectedWebhookId) return;
    const event = { id: 'evt_' + randomUUID().replace(/-/g, ''), type: 'payment.detected', createdAt: new Date().toISOString(), data: { orderId: o.id, externalOrderId: o.externalOrderId || null, merchantId: o.merchantId, amount: o.amount, asset: o.payoutAsset, payoutChain: o.payoutChain, fromChain: o.fromChain, fromAsset: o.fromAsset, sourceTxHash: o.sourceTxHash, depositAddress: o.quote?.depositAddress || null } };
    const signature = signWebhook(JSON.stringify(event), m.webhookSecret || secret);
    const delivered = !m.webhookUrl;
    state.webhooks.unshift({ event, delivery: { delivered, target: m.webhookUrl ? 'merchant-endpoint' : 'built-in-receiver', signature, timestamp: Number(signature.match(/^t=(\d+)/)?.[1] || 0), attempts: 0, nextAttemptAt: new Date().toISOString(), ...(delivered ? { deliveredAt: new Date().toISOString() } : {}) } });
    o.detectedWebhookId = event.id;
  }

  function enqueueFailedWebhook(state, o) {
    const m = state.merchants.get(o.merchantId);
    if (!m || o.failedWebhookId) return;
    const event = { id: 'evt_' + randomUUID().replace(/-/g, ''), type: 'payment.failed', createdAt: new Date().toISOString(), data: { orderId: o.id, externalOrderId: o.externalOrderId || null, merchantId: o.merchantId, sourceTxHash: o.sourceTxHash || null, reason: o.lastError || 'Settlement failed.' } };
    const signature = signWebhook(JSON.stringify(event), m.webhookSecret || secret);
    const delivered = !m.webhookUrl;
    state.webhooks.unshift({ event, delivery: { delivered, target: m.webhookUrl ? 'merchant-endpoint' : 'built-in-receiver', signature, timestamp: Number(signature.match(/^t=(\d+)/)?.[1] || 0), attempts: 0, nextAttemptAt: new Date().toISOString(), ...(delivered ? { deliveredAt: new Date().toISOString() } : {}) } });
    o.failedWebhookId = event.id;
  }

  function markSourceDetected(state, o, sourceTxHash, sourceProof, sourceQuote = o.quote) {
    const normalizedHash = sourceTxHash.toLowerCase();
    const logIndex = sourceProof?.source?.logIndex ?? sourceProof?.source?.paid?.logIndex ?? null;
    const duplicate = [...state.orders.values()].find(x => x.id !== o.id && x.sourceTxHash?.toLowerCase() === normalizedHash && (logIndex === null || (x.sourceProof?.source?.logIndex ?? x.sourceProof?.source?.paid?.logIndex ?? null) === logIndex));
    if (duplicate) return false;
    if (Date.parse(sourceQuote?.expiresAt || 0) <= Date.now() || (o.expiresAt && Date.parse(o.expiresAt) <= Date.now())) {
      o.sourceTxHash = normalizedHash; o.sourceProof = sourceProof; o.sourceQuote = sourceQuote; o.status = 'late_payment_review'; o.statusUpdatedAt = new Date().toISOString();
      o.lastError = 'Deposit confirmed after quote/session expiry; manual review required and no automatic payout was started.';
      recordOrderEvent(o, 'payment.late_review', { sourceTxHash: normalizedHash, logIndex, reason: o.lastError });
      postLedgerJournal(state, o, { kind: 'late_deposit', chain: sourceQuote.fromChain || o.fromChain, asset: sourceQuote.fromAsset || o.fromAsset, amount: sourceQuote.amountIn, txHash: normalizedHash, logIndex });
      return true;
    }
    if (o.sourceProof && o.sourceTxHash?.toLowerCase() === normalizedHash) return true;
    o.sourceTxHash = normalizedHash; o.sourceProof = sourceProof; o.sourceQuote = sourceQuote; o.status = 'detected'; o.statusUpdatedAt = new Date().toISOString(); o.events ||= [];
    if (!o.events.some(e => e.type === 'payment.detected' && e.sourceTxHash === normalizedHash)) recordOrderEvent(o, 'payment.detected', { sourceTxHash: normalizedHash, logIndex });
    postLedgerJournal(state, o, { kind: 'source_deposit', chain: sourceQuote.fromChain || o.fromChain, asset: sourceQuote.fromAsset || o.fromAsset, amount: sourceQuote.amountIn, txHash: normalizedHash, logIndex });
    enqueueDetectedWebhook(state, o);
    o.intent = { id: sourceQuote.intentId, orderIdHex: '0x' + createHash('sha256').update(o.externalOrderId || o.id).digest('hex'), originChain: sourceQuote.fromChain || o.fromChain, originChainId: sourceProof.source.chainId ?? null, destinationChain: o.payoutChain, fillDeadline: Math.floor(Date.parse(sourceQuote.expiresAt) / 1000) + 24 * 60 * 60, originData: { sourceTxHash: normalizedHash, blockNumber: sourceProof.source.blockNumber, logIndex: sourceProof.source.logIndex ?? sourceProof.source.paid?.logIndex ?? null }, fillerData: null, sourceAmount: sourceQuote.amountIn, destAmountExpected: sourceQuote.amountOut, status: 'SOURCE_VERIFIED', sourceTxHash: normalizedHash, createdAt: new Date().toISOString() };
    return true;
  }

  async function withState(fn) {
    return store.exclusive(async () => {
      const raw = await store.load();
      const state = {
        merchants: new Map((raw.merchants || []).map(m => [m.id, m])),
        orders: new Map((raw.orders || []).map(o => [o.id, o])),
        webhooks: raw.webhooks || [],
        ledger: raw.ledger || []
      };
      const out = await fn(state);
      await store.save(state);
      return out;
    });
  }

  // handle({method, pathname, body, headers, query}) -> {status, body}
  async function handle({ method, pathname, body = '', headers = {}, query = {} }) {
    const ok = (status, data, responseHeaders = {}) => ({ status, body: data, headers: responseHeaders });

    if (pathname === '/api/auth/session' && method === 'POST') {
      const auth = await verifyMerchantSession(headers);
      if (auth.unavailable) return ok(503, { error: 'Merchant authentication is unavailable.' });
      if (auth.error) return ok(401, { error: auth.error });
      const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
      const token = merchantToken(headers);
      return ok(200, { authenticated: true, userId: auth.user.id }, { 'set-cookie': `kare_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${secure}` });
    }
    if (pathname === '/api/auth/session' && method === 'DELETE') {
      const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
      return ok(200, { signedOut: true }, { 'set-cookie': `kare_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}` });
    }

    const hasDepositPool = ['KARE_SOLVER_META_EARTH_DEPOSIT_ADDRESSES','KARE_SOLVER_ARBITRUM_SEPOLIA_DEPOSIT_ADDRESSES','KARE_SOLVER_TRON_NILE_DEPOSIT_ADDRESSES'].some(key => String(env[key] || '').trim());
    if (pathname === '/api/health' && method === 'GET') return ok(200, { ok: true, mode: solver.mode, sourceChains: SOURCE_CHAINS, meRpc: ME_RPC, authConfigured: !!(authUrl && authKey), persistentStore: store.persistent, relayer: solver.relayerAddress, depositAddress: solver.depositAddress, depositAddressMode: hasDepositPool ? 'one-time-address-pool' : 'shared-address' });
    if (pathname === '/api/config' && method === 'GET') return ok(200, { mode: solver.mode, sourceChains: SOURCE_CHAINS, loginOptions: LOGIN_OPTIONS, assets: ASSETS, settlementChains: SOURCE_CHAINS, webhookEvent: 'payment.settled', meRpc: ME_RPC, relayer: solver.relayerAddress, depositAddress: solver.depositAddress, depositAddressMode: hasDepositPool ? 'one-time-address-pool' : 'shared-address' });

    if ((pathname === '/api/merchant/setup' || pathname === '/api/merchant-setup') && method === 'POST') {
      const auth = await verifyMerchantSession(headers);
      if (auth.unavailable) return ok(503, { error: 'Merchant authentication is unavailable. Check the server Supabase URL and publishable key.' });
      if (auth.error) return ok(401, { error: auth.error });
      const b = JSON.parse(body || '{}');
      const login = text(b.login, 40), name = text(b.name, 60), payoutChain = pick(SOURCE_CHAINS, b.payoutChain);
      if (!LOGIN_OPTIONS.includes(login)) return ok(400, { error: 'Unsupported merchant login method.' });
      const payoutAsset = text(b.payoutAsset, 24), payoutWallet = addr(b.payoutWallet, payoutChain), webhookUrl = text(b.webhookUrl, 300);
      const logo = typeof b.logo === 'string' ? b.logo : '';
      if (!login || !name || !payoutChain || !payoutAsset || !payoutWallet) return ok(400, { error: 'Complete merchant setup (login, name, payout chain/coin, payout wallet).' });
      if (!ASSETS[payoutChain]?.includes(payoutAsset)) return ok(400, { error: `Payout asset ${payoutAsset} is not listed for ${payoutChain}.` });
      const walletProof = b.walletProof;
      let proofNonce = null;
      if (walletProof?.message && walletProof?.signature) {
        const lines = String(walletProof.message).split('\n');
        const proofFields = Object.fromEntries(lines.slice(1).map(line => { const i=line.indexOf(':'); return i>0?[line.slice(0,i),line.slice(i+1)]:['','']; }));
        const signedAt = Date.parse(proofFields.time || '');
        proofNonce = proofFields.nonce || '';
        let recovered = '';
        try {
          if (walletProof.kind === 'tron') recovered = await new TronWeb({ fullHost: env.TRON_API_BASE || 'https://nile.trongrid.io' }).trx.verifyMessageV2(walletProof.message, walletProof.signature);
          else recovered = verifyMessage(walletProof.message, walletProof.signature).toLowerCase();
        } catch {}
        const isTronProof = walletProof.kind === 'tron';
        const addressMatches = isTronProof ? recovered === payoutWallet : recovered.toLowerCase() === payoutWallet.toLowerCase();
        const proofWalletMatches = isTronProof ? proofFields.wallet === payoutWallet : proofFields.wallet?.toLowerCase() === payoutWallet.toLowerCase();
        if (lines[0] !== 'Kare merchant wallet verification' || !proofWalletMatches || proofFields.chain !== payoutChain || !Number.isFinite(signedAt) || signedAt > Date.now()+60_000 || Date.now()-signedAt > 10*60_000 || !/^0x[0-9a-fA-F]{32}$/.test(proofNonce) || (isTronProof !== (payoutChain === 'Tron Nile')) || !addressMatches) {
          return ok(401, { error: 'Wallet signature does not verify this payout address and chain. Sign again.' });
        }
      } else if (pathname === '/api/merchant-setup') {
        return ok(401, { error: 'A valid wallet signature is required before creating a merchant payment link.' });
      }
      if (logo && (logo.length > 100000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo))) return ok(400, { error: 'Logo must be PNG/JPEG/WebP under 100KB.' });
      if (webhookUrl && !/^https?:\/\//.test(webhookUrl)) return ok(400, { error: 'Webhook URL must be http(s).' });
      const apiKey = 'kare_test_' + randomBytes(32).toString('hex');
      return withState(async state => {
        if (proofNonce && [...state.merchants.values()].some(x => x.proofNonce === proofNonce)) return ok(409, { error: 'This wallet verification signature was already used. Sign a fresh message.' });
        const existing = [...state.merchants.values()].find(x => x.userId === auth.user.id);
        const m = existing || { id: randomUUID(), userId: auth.user.id, createdAt: new Date().toISOString(), webhookSecret: 'whsec_' + randomBytes(32).toString('hex') };
        Object.assign(m, { login, name, payoutChain, payoutAsset, payoutWallet, webhookUrl: webhookUrl || '', apiKeyHash: createHash('sha256').update(apiKey).digest('hex'), logo, updatedAt: new Date().toISOString(), verified: !!proofNonce, simulation: !proofNonce, proofNonce });
        state.merchants.set(m.id, m);
        const token = merchantToken(headers);
        const secure = env.NODE_ENV === 'production' ? '; Secure' : '';
        const cookie = `kare_session=${encodeURIComponent(token || '')}; Path=/; HttpOnly; SameSite=Lax; Max-Age=3600${secure}`;
        return ok(existing ? 200 : 201, { merchant: { id: m.id, login: m.login, name: m.name, payoutChain: m.payoutChain, payoutAsset: m.payoutAsset, payoutWallet: m.payoutWallet, webhookUrl: m.webhookUrl, logo: m.logo ? '[set]' : '', verified: m.verified, simulation: m.simulation, createdAt: m.createdAt, updatedAt: m.updatedAt }, apiKey, webhookSecret: m.webhookSecret, notice: proofNonce ? 'Payout wallet signature verified. Merchant profile updated; save the newly issued API key.' : 'Simulation merchant saved; real settlement is disabled for this merchant.' }, { 'set-cookie': cookie });
      });
    }

    if (pathname === '/api/orders' && method === 'POST') {
      const b = JSON.parse(body || '{}');
      const amount = text(String(b.amount || ''), 20);
      const product = text(b.product || 'Order', 80);
      if (!amount) return ok(400, { error: 'Amount required.' });
      parseUnits(amount);
      if (b.metadata !== undefined && (!b.metadata || typeof b.metadata !== 'object' || Array.isArray(b.metadata) || Buffer.byteLength(JSON.stringify(b.metadata)) > 16000)) return ok(400, { error: 'Metadata must be a JSON object under 16 KB.' });
      const successUrl = b.successUrl ? safeReturnUrl(b.successUrl, env) : null;
      const cancelUrl = b.cancelUrl ? safeReturnUrl(b.cancelUrl, env) : null;
      if ((b.successUrl && !successUrl) || (b.cancelUrl && !cancelUrl)) return ok(400, { error: 'Success and cancel URLs must be HTTPS (localhost is allowed in local development).' });
      const expiryMs = b.expiresAt ? Date.parse(b.expiresAt) : null;
      if (b.expiresAt && (!Number.isFinite(expiryMs) || expiryMs <= Date.now())) return ok(400, { error: 'Checkout expiry must be a valid future date.' });
      const expiresAt = expiryMs ? new Date(expiryMs).toISOString() : new Date(Date.now() + 30 * 60_000).toISOString();
      return withState(async state => {
        const m = state.merchants.get(b.merchantId);
        if (!m) return ok(400, { error: 'Merchant and amount required.' });
        const suppliedKey = String(headers.authorization || '').replace(/^Bearer /, '');
        if (!m.apiKeyHash || !/^kare_test_[a-f0-9]{64}$/.test(suppliedKey) || createHash('sha256').update(suppliedKey).digest('hex') !== m.apiKeyHash) return ok(401, { error: 'A valid merchant API key is required to create a checkout session.' });
        if (!m.verified || m.simulation) return ok(403, { error: 'Verify the merchant payout wallet before creating a payable checkout session.' });
        const requestKey = text(headers['idempotency-key'] || headers['Idempotency-Key'] || '', 128);
        if (requestKey) {
          const prior = [...state.orders.values()].find(x => x.merchantId === m.id && x.idempotencyKey === requestKey);
          if (prior) return ok(200, { order: prior, checkoutUrl: `/pay/g/${prior.id}`, payUrl: `/pay/g/${prior.id}`, idempotentReplay: true });
        }
        const externalOrderId = text(b.orderId || '', 128);
        if (externalOrderId) {
          const priorExternal = [...state.orders.values()].find(x => x.merchantId === m.id && x.externalOrderId === externalOrderId);
          if (priorExternal) {
            if (priorExternal.amount !== amount || priorExternal.product !== product) return ok(409, { error: 'This external orderId is already bound to a different checkout.' });
            return ok(200, { order: priorExternal, checkoutUrl: `/pay/g/${priorExternal.id}`, payUrl: `/pay/g/${priorExternal.id}`, idempotentReplay: true });
          }
        }
      const order = { id: randomUUID(), idempotencyKey: requestKey, externalOrderId, metadata: b.metadata && typeof b.metadata === 'object' ? b.metadata : {}, successUrl, cancelUrl, expiresAt, merchantId: m.id, product, amount, amountAsset: m.payoutAsset, payoutChain: m.payoutChain, payoutAsset: m.payoutAsset, status: 'pending', createdAt: new Date().toISOString(), quote: null, depositQuotes: [], sourceTxHash: null, sourceProof: null, fill: null, events: [] };
      recordOrderEvent(order, 'checkout.created', { orderId: order.id, externalOrderId: externalOrderId || null, expiresAt });
        state.orders.set(order.id, order);
        const payUrl = `/pay/g/${order.id}`;
        return ok(201, { order, checkoutUrl: payUrl, payUrl });
      });
    }

    if (pathname === '/api/merchant/credentials/rotate' && method === 'POST') {
      const auth = await verifyMerchantSession(headers);
      if (auth.unavailable) return ok(503, { error: 'Merchant authentication is unavailable.' });
      if (auth.error) return ok(401, { error: auth.error });
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const merchant = state.merchants.get(String(b.merchantId || ''));
        if (!merchant || merchant.userId !== auth.user.id) return ok(404, { error: 'Merchant account not found.' });
        const apiKey = 'kare_test_' + randomBytes(32).toString('hex');
        const webhookSecret = 'whsec_' + randomBytes(32).toString('hex');
        merchant.apiKeyHash = createHash('sha256').update(apiKey).digest('hex');
        merchant.webhookSecret = webhookSecret;
        merchant.credentialsRotatedAt = new Date().toISOString();
        return ok(200, { apiKey, webhookSecret, rotatedAt: merchant.credentialsRotatedAt });
      });
    }

    if (pathname === '/api/webhooks/test' && method === 'POST') {
      const auth = await verifyMerchantSession(headers);
      if (auth.unavailable) return ok(503, { error: 'Merchant authentication is unavailable.' });
      if (auth.error) return ok(401, { error: auth.error });
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const merchant = state.merchants.get(String(b.merchantId || ''));
        if (!merchant || merchant.userId !== auth.user.id) return ok(404, { error: 'Merchant account not found.' });
        if (!merchant.webhookUrl) return ok(400, { error: 'Save a webhook URL before sending a test event.' });
        const event = { id: 'evt_' + randomUUID().replace(/-/g, ''), type: 'webhook.test', createdAt: new Date().toISOString(), data: { merchantId: merchant.id, test: true, message: 'Kare webhook endpoint test.' } };
        const signature = signWebhook(JSON.stringify(event), merchant.webhookSecret || secret);
        state.webhooks.unshift({ event, delivery: { delivered: false, target: 'merchant-endpoint', signature, timestamp: Number(signature.match(/^t=(\d+)/)?.[1] || 0), attempts: 0, nextAttemptAt: new Date().toISOString() } });
        return ok(202, { queued: true, eventId: event.id, type: event.type });
      });
    }

    if (((pathname.startsWith('/api/orders/') && pathname !== '/api/orders/confirm' && pathname !== '/api/orders/verify-me-tx' && method === 'GET') || ((pathname === '/api/order' || pathname === '/api/order-status') && (method === 'GET' || method === 'POST')))) {
      let id = pathname.startsWith('/api/orders/') ? pathname.split('/')[3] : (query.id || '');
      if (!id && method === 'POST') { try { id = JSON.parse(body||'{}').id || JSON.parse(body||'{}').orderId || ''; } catch {} }
      return withState(async state => {
        const o = state.orders.get(id);
        if (!o) return ok(404, { error: 'Order not found.' });
        const m = state.merchants.get(o.merchantId) || {};
        return ok(200, { order: { ...o, merchant: { id: m.id, name: m.name, payoutChain: m.payoutChain, payoutAsset: m.payoutAsset, payoutWallet: m.payoutWallet, logo: m.logo } }, assets: ASSETS, sourceChains: SOURCE_CHAINS });
      });
    }

    if ((pathname === '/api/quote') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      const fromChain = pick(SOURCE_CHAINS, b.fromChain), fromAsset = text(b.fromAsset, 24);
      if (!fromChain || !fromAsset) return ok(400, { error: 'Select source chain and coin.' });
      const allowed = ASSETS[fromChain] || [];
      if (!allowed.includes(fromAsset)) return ok(400, { error: 'Selected asset not available for this source chain in demo.' });
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o) return ok(404, { error: 'Order not found.' });
        if (o.expiresAt && Date.parse(o.expiresAt) <= Date.now()) { o.status = 'expired'; o.statusUpdatedAt = new Date().toISOString(); return ok(410, { error: 'Checkout session expired.' }); }
        if (['detected','swapping','settled','paid','webhook_pending'].includes(o.status)) return ok(409, { error: 'A deposit or settlement already started; this quote is locked.' });
        if (o.quote && Date.parse(o.quote.expiresAt) > Date.now()) {
          if (o.fromChain === fromChain && o.fromAsset === fromAsset) {
            o.quote.sourceTokenAddress = fromChain === 'Arbitrum Sepolia'
              ? (env[`KARE_TOKEN_ARBITRUM_${String(fromAsset).toUpperCase()}`] || '')
              : fromChain === 'Meta Earth'
                ? (env[`KARE_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || env[`KARE_PAYOUT_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || '')
                : '';
            return ok(200, { orderId: o.id, mode: solver.mode, quote: o.quote, merchantReceives: { amount: o.amount, asset: o.payoutAsset, chain: o.payoutChain }, kareFee: '0%' });
          }
          return ok(409, { error: 'An active quote is already locked. Wait for it to expire before requesting a different route.' });
        }
        if (o.quote) {
          o.depositQuotes ||= [];
          if (!o.depositQuotes.some(q => q.intentId === o.quote.intentId)) o.depositQuotes.push({ ...o.quote, fromChain: o.fromChain, fromAsset: o.fromAsset, supersededAt: new Date().toISOString() });
        }
        let quote; let mode = solver.mode;
        try { quote = await solver.quote({ fromChain, fromAsset, toChain: o.payoutChain, toAsset: o.payoutAsset, amount: o.amount }); }
        catch (e) { return ok(400, { error: 'No usable solver quote for this route.', reason: e.message }); }
        const poolKey = fromChain === 'Tron Nile' ? 'KARE_SOLVER_TRON_NILE_DEPOSIT_ADDRESSES' : fromChain === 'Arbitrum Sepolia' ? 'KARE_SOLVER_ARBITRUM_SEPOLIA_DEPOSIT_ADDRESSES' : 'KARE_SOLVER_META_EARTH_DEPOSIT_ADDRESSES';
        const addressPool = String(env[poolKey] || '').split(',').map(x => x.trim()).filter(Boolean);
        if (addressPool.length) {
          const used = new Set([...state.orders.values()].flatMap(x => [
            ...(x.fromChain === fromChain && x.quote?.depositAddress ? [x.quote.depositAddress] : []),
            ...(x.depositQuotes || []).filter(q => q.fromChain === fromChain && q.depositAddress).map(q => q.depositAddress)
          ]).map(value => value.toLowerCase()));
          const uniqueAddress = addressPool.find(x => addr(x, fromChain) && !used.has(x.toLowerCase()));
          if (!uniqueAddress) return ok(503, { error: 'Configured one-time deposit-address pool is exhausted or contains invalid addresses.', setting: poolKey });
          quote.depositAddress = uniqueAddress;
          quote.depositAddressNote = 'Unique address reserved for this checkout. Address pool entries are never reused, including after quote expiry.';
        }
        const intent = await solver.createIntent({ orderId: o.id, quote, sourceChain: fromChain, sourceToken: fromAsset, destinationChain: o.payoutChain, destinationToken: o.payoutAsset });
        quote.intentId = intent.id;
        // Expose only the public source token contract needed by the checkout
        // wallet to construct the exact ERC-20 transfer.
        quote.sourceTokenAddress = fromChain === 'Arbitrum Sepolia'
          ? (env[`KARE_TOKEN_ARBITRUM_${String(fromAsset).toUpperCase()}`] || '')
          : fromChain === 'Meta Earth'
            ? (env[`KARE_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || env[`KARE_PAYOUT_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || '')
            : '';
        o.quote = quote; o.fromChain = fromChain; o.fromAsset = fromAsset; o.status = 'quoted'; o.statusUpdatedAt = new Date().toISOString();
        recordOrderEvent(o, 'quote.locked', { intentId: quote.intentId, chain: fromChain, asset: fromAsset, depositAddress: quote.depositAddress, amountIn: quote.amountIn, expiresAt: quote.expiresAt });
        return ok(200, { orderId: o.id, mode, quote, merchantReceives: { amount: o.amount, asset: o.payoutAsset, chain: o.payoutChain }, kareFee: '0%' });
      });
    }

    if ((pathname === '/api/orders/confirm' || pathname === '/api/order-confirm') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o || !o.quote) return ok(400, { error: 'Order/quote not found.' });
        if (o.expiresAt && Date.parse(o.expiresAt) <= Date.now()) {
          const lateHash = text(String(b.sourceTxHash || ''), 120);
          if (lateHash && o.quote?.provider === 'kare-solver-relayer' && !o.sourceProof) {
            try {
              const lateProof = await solver.verifySourceDeposit({ intentId: o.quote.intentId, order: o, sourceTxHash: lateHash, sourceLogIndex: b.sourceLogIndex ?? null });
              if (!markSourceDetected(state, o, lateHash, lateProof, o.quote)) return ok(409, { error: 'This source transaction has already been recorded for another checkout.' });
              return ok(202, { ok: false, order: o, sourceProof: lateProof, notice: o.lastError || 'Payment arrived after checkout expiry and requires manual review.' });
            } catch (error) { return ok(400, { error: 'Checkout expired; submitted deposit could not be verified.', reason: error.message }); }
          }
          o.status = 'expired'; o.statusUpdatedAt = new Date().toISOString();
          return ok(410, { error: 'Checkout session expired; any later deposit requires manual review.' });
        }
        if (Date.parse(o.quote.expiresAt) <= Date.now()) {
          const lateHash = text(String(b.sourceTxHash || ''), 120);
          if (lateHash && o.quote.provider === 'kare-solver-relayer' && !o.sourceProof) {
            try {
              const lateProof = await solver.verifySourceDeposit({ intentId: o.quote.intentId, order: o, sourceTxHash: lateHash, sourceLogIndex: b.sourceLogIndex ?? null });
              o.sourceTxHash = lateHash; o.sourceProof = lateProof; o.status = 'late_payment_review'; o.statusUpdatedAt = new Date().toISOString();
              o.lastError = 'Deposit confirmed after quote expiry; manual review required and no automatic payout was started.';
              return ok(202, { ok: false, order: o, sourceProof: lateProof, notice: o.lastError });
            } catch (error) { return ok(400, { error: 'Expired quote; late deposit could not be verified.', reason: error.message }); }
          }
          o.status = 'expired'; return ok(410, { error: 'Quote expired. Do not send funds to this address; create a fresh quote. Late funds require manual review.' });
        }
        if (o.status === 'paid') return ok(200, { ok: true, order: o, webhook: o.lastWebhook || null, notice: 'Already paid.' });
        const m = state.merchants.get(o.merchantId);
        if (!m?.proofNonce || m?.simulation) return ok(403, { error: 'A verified merchant wallet is required before a real relayer payout.' });
        if (o.quote?.provider === 'kare-solver-relayer') {
          const sourceTxHash = text(String(b.sourceTxHash || ''), 120);
          if (!sourceTxHash) return ok(400, { error: 'Paste the source chain deposit transaction hash after paying.' });
          if (o.sourceTxHash && o.sourceTxHash.toLowerCase() !== sourceTxHash.toLowerCase() && o.status === 'source_verified') return ok(400, { error: 'A different source tx hash was already submitted for this order.' });
          o.sourceTxHash = sourceTxHash;
          let sourceProof;
          try { sourceProof = await solver.verifySourceDeposit({ intentId: o.quote.intentId, order: o, sourceTxHash, sourceLogIndex: b.sourceLogIndex ?? null }); }
          catch (e) { o.status = 'verification_failed'; o.statusUpdatedAt = new Date().toISOString(); return ok(400, { error: 'Source deposit verification failed.', reason: e.message, order: o }); }
          if (!markSourceDetected(state, o, sourceTxHash, sourceProof)) return ok(409, { error: 'This source transaction has already been recorded for another checkout.' });
          if (o.status === 'late_payment_review') return ok(202, { ok: false, order: o, sourceProof, notice: o.lastError });
          return ok(202, { ok: true, order: o, sourceProof, notice: 'Source deposit verified. Settlement intent is queued for the solver worker.' });
        }
        return ok(400, { error: 'This order has no verifiable solver settlement route. No payment was marked paid.' });
      });
    }

    if (pathname === '/api/deposits/scan' && method === 'POST') {
      const workerToken = env.KARE_SOLVER_WORKER_TOKEN || env.KARE_WEBHOOK_WORKER_TOKEN || (env.NODE_ENV !== 'production' ? 'kare-local-development-worker-token-rotate-for-shared-hosts' : '');
      if (workerToken.length < 32 || headers.authorization !== `Bearer ${workerToken}`) return ok(401, { error: 'Deposit watcher authentication required.' });
      const snapshot = await store.load();
      const active = (snapshot.orders || []).filter(o => ['quoted', 'expired'].includes(o.status) && (o.quote?.provider === 'kare-solver-relayer' || o.depositQuotes?.length));
      const targets = active.flatMap(order => [
        ...(order.depositQuotes || []),
        ...(order.quote?.provider === 'kare-solver-relayer' ? [{ ...order.quote, fromChain: order.fromChain, fromAsset: order.fromAsset }] : [])
      ].filter(q => q.depositAddress).map(quote => ({ order, quote, fromChain: quote.fromChain || order.fromChain, fromAsset: quote.fromAsset || order.fromAsset })));
      let detected = 0;
      const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      const addrTopic = a => '0x' + String(a).replace(/^0x/, '').toLowerCase().padStart(64, '0');
      const record = async (target, hash) => {
        try {
          const { order, quote, fromChain, fromAsset } = target;
          const observedOrder = { ...order, quote, fromChain, fromAsset };
          const sourceProof = await solver.verifySourceDeposit({ intentId: quote.intentId, order: observedOrder, sourceTxHash: hash, sourceLogIndex: target.logIndex ?? null });
          const result = await withState(async state => {
            const current = state.orders.get(order.id);
            if (!current || !['quoted', 'expired'].includes(current.status) || current.sourceProof) return false;
            return markSourceDetected(state, current, hash, sourceProof, quote) && ['detected', 'late_payment_review'].includes(current.status);
          });
          if (result) detected++;
        } catch { /* pending confirmations and unrelated transfers are retried on the next scan */ }
      };
      const evmGroups = new Map();
      for (const target of targets) {
        const { quote, fromChain, fromAsset } = target;
        if (fromChain === 'Tron Nile') continue;
        const token = fromChain === 'Arbitrum Sepolia' ? (env[`KARE_TOKEN_ARBITRUM_${String(fromAsset).toUpperCase()}`] || '') : (env[`KARE_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || env[`KARE_PAYOUT_TOKEN_META_EARTH_${String(fromAsset).toUpperCase()}`] || '');
        const native = (fromChain === 'Meta Earth' && fromAsset === 'MEC') || (fromChain === 'Arbitrum Sepolia' && fromAsset === 'ETH');
        if (!native && !token) continue;
        const key = `${fromChain}|${native ? 'native' : token.toLowerCase()}|${quote.depositAddress.toLowerCase()}|${quote.intentId}`;
        const group = evmGroups.get(key) || { chain: fromChain, token, native, address: quote.depositAddress, targets: [] };
        group.targets.push(target); evmGroups.set(key, group);
      }
      for (const group of evmGroups.values()) {
        try {
          const rpc = group.chain === 'Arbitrum Sepolia' ? (env.ARBITRUM_SEPOLIA_RPC_URL || 'https://sepolia-rollup.arbitrum.io/rpc') : ME_RPC;
          const head = Number(BigInt(await meRpc(rpc, 'eth_blockNumber', [])));
          const fromBlock = Math.max(0, head - 64);
          const candidates = [];
          if (group.native) {
            for (let number = fromBlock; number <= head; number++) {
              const block = await meRpc(rpc, 'eth_getBlockByNumber', ['0x' + number.toString(16), true]);
              for (const tx of block?.transactions || []) if (tx.to?.toLowerCase() === group.address.toLowerCase()) candidates.push({ hash: tx.hash, amount: BigInt(tx.value || '0x0') });
            }
          } else {
            const logs = await meRpc(rpc, 'eth_getLogs', [{ address: group.token, fromBlock: '0x' + fromBlock.toString(16), toBlock: '0x' + head.toString(16), topics: [transferTopic, null, addrTopic(group.address)] }]);
            for (const log of logs || []) candidates.push({ hash: log.transactionHash, amount: BigInt(log.data || '0x0'), logIndex: log.logIndex });
          }
          for (const candidate of candidates) {
            const matched = group.targets.filter(target => {
              try { const decimals = target.fromAsset === 'MEC' || target.fromAsset === 'ETH' ? 18 : 6; return exactUnits(target.quote.amountIn, decimals) === candidate.amount; } catch { return false; }
            });
            if (matched.length === 1) await record({ ...matched[0], logIndex: candidate.logIndex ?? null }, candidate.hash);
          }
        } catch { /* RPC errors are retried during the next scan */ }
      }
      for (const target of targets.filter(x => x.fromChain === 'Tron Nile')) {
        try {
          const { order: o, quote } = target;
          const token = env.KARE_TOKEN_TRON_NILE_USDT || '';
          if (!token) continue;
          const base = (env.TRON_API_BASE || 'https://nile.trongrid.io').replace(/\/$/, '');
          const url = `${base}/v1/accounts/${encodeURIComponent(quote.depositAddress)}/transactions/trc20?only_to=true&limit=200&contract_address=${encodeURIComponent(token)}`;
          const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
          if (!response.ok) continue;
          const data = await response.json();
          const expected = exactUnits(quote.amountIn, 6);
          for (const tx of data.data || []) if (String(tx.to || '') === quote.depositAddress && String(tx.token_info?.address || '').toLowerCase() === token.toLowerCase() && BigInt(tx.value || '0') === expected) await record({ ...target, logIndex: tx.event_index ?? tx.log_index ?? null }, tx.transaction_id);
        } catch { /* Tron API errors and unconfirmed transfers are retried */ }
      }
      return ok(200, { scannedOrders: active.length, detected });
    }

    if (pathname === '/api/solver/dispatch' && method === 'POST') {
      const workerToken = env.KARE_SOLVER_WORKER_TOKEN || env.KARE_WEBHOOK_WORKER_TOKEN || (env.NODE_ENV !== 'production' ? 'kare-local-development-worker-token-rotate-for-shared-hosts' : '');
      if (workerToken.length < 32 || headers.authorization !== `Bearer ${workerToken}`) return ok(401, { error: 'Solver worker authentication required.' });
      return withState(async state => {
        const now = Date.now();
        const queued = [...state.orders.values()].filter(o => (o.status === 'detected' || (o.status === 'retry_queued' && Date.parse(o.nextSolverAttemptAt || 0) <= now)) && o.sourceProof && o.quote?.provider === 'kare-solver-relayer');
        let processed = 0;
        for (const o of queued) {
          const merchant = state.merchants.get(o.merchantId);
          if (!merchant?.verified || merchant.simulation) { o.status = 'failed'; o.lastError = 'Merchant payout wallet is not verified.'; continue; }
          o.status = 'swapping'; o.statusUpdatedAt = new Date().toISOString();
          recordOrderEvent(o, 'intent.filling', { intentId: o.intent?.id || null });
          if (o.intent) o.intent.status = 'FILLING';
          try {
            const resolution = o.intent ? await solver.resolveIntent({ intent: o.intent, order: o, merchant, sourceProof: o.sourceProof }) : { configured: false };
            if (o.intent && resolution.configured) {
              o.intent.resolution = resolution;
              recordOrderEvent(o, 'intent.resolved_erc7683', { resolver: resolution.resolver, settlement: resolution.settlement, outputHash: resolution.resolvedOutputHash });
            } else if (o.intent) {
              o.intent.resolverNote = resolution.reason || 'No on-chain ERC-7683 resolver configured; using the configured direct testnet payout adapter.';
            }
            const fill = resolution.configured
              ? await solver.fillResolvedIntent({ order: o, merchant, sourceProof: o.sourceProof })
              : await solver.fillOnMe({ order: o, merchant, sourceProof: o.sourceProof });
            o.fill = fill;
            if (fill.status === 'SUCCESS') {
              if (o.intent) { o.intent.status = 'FILLED'; o.intent.fillTxHash = fill.payout?.txHash || null; o.intent.fillerData = { payout: fill.payout }; }
              recordOrderEvent(o, 'intent.filled', { intentId: o.intent?.id || null, fillTxHash: fill.payout?.txHash || null });
              await emitPaidWebhook(state, o, { provider: 'kare-solver-relayer', status: 'SUCCESS', sourceProof: o.sourceProof, fill });
            } else {
              o.lastError = fill.note || fill.status;
              if (fill.status === 'AWAITING_RELAYER' || fill.status === 'RELAYER_UNFUNDED') {
                o.solverAttempts = (o.solverAttempts || 0) + 1;
                const delays = [10, 60, 300, 1800, 7200];
                if (o.solverAttempts > delays.length) { o.status = 'failed'; if (o.intent) o.intent.status = 'FAILED'; enqueueFailedWebhook(state, o); }
                else { o.status = 'retry_queued'; o.nextSolverAttemptAt = new Date(Date.now() + delays[o.solverAttempts - 1] * 1000).toISOString(); if (o.intent) o.intent.status = 'RETRY_QUEUED'; recordOrderEvent(o, 'intent.retry_queued', { attempt: o.solverAttempts, nextAttemptAt: o.nextSolverAttemptAt }); }
              } else { o.status = 'failed'; if (o.intent) o.intent.status = 'FAILED'; enqueueFailedWebhook(state, o); }
            }
          } catch (e) { o.status = 'manual_review'; if (o.intent) o.intent.status = 'REVIEW_REQUIRED'; o.lastError = `Payout result is ambiguous; automatic retry stopped to avoid duplicate settlement. ${e.message}`; recordOrderEvent(o, 'intent.manual_review', { reason: o.lastError }); }
          o.statusUpdatedAt = new Date().toISOString(); processed++;
        }
        return ok(200, { processed });
      });
    }

    if (pathname === '/api/orders/retry' && method === 'POST') {
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const o = state.orders.get(String(b.orderId || ''));
        if (!o) return ok(404, { error: 'Order not found.' });
        const merchant = state.merchants.get(o.merchantId);
        const suppliedKey = String(headers.authorization || '').replace(/^Bearer /, '');
        if (!merchant?.apiKeyHash || !/^kare_test_[a-f0-9]{64}$/.test(suppliedKey) || createHash('sha256').update(suppliedKey).digest('hex') !== merchant.apiKeyHash) return ok(401, { error: 'A valid merchant API key is required.' });
        if (!['failed', 'retry_queued'].includes(o.status) || !o.sourceProof) return ok(409, { error: 'Only verified failed or queued payouts can be retriggered. Ambiguous/manual-review payouts must be checked on-chain first.' });
        o.status = 'detected'; o.statusUpdatedAt = new Date().toISOString(); o.nextSolverAttemptAt = null; o.lastError = null;
        if (o.intent) o.intent.status = 'SOURCE_VERIFIED';
        return ok(202, { queued: true, order: o, notice: 'Verified payout intent returned to the solver queue.' });
      });
    }

    if ((pathname === '/api/orders/verify-me-tx' || pathname === '/api/order-verify-me-tx') && method === 'POST') {
      const b = JSON.parse(body || '{}');
      return withState(async state => {
        const o = state.orders.get(b.orderId);
        if (!o) return ok(404, { error: 'Order not found.' });
        if (o.status === 'paid' && o?.settlement?.txHash?.toLowerCase() === String(b.txHash || '').toLowerCase()) return ok(200, { ok: true, order: o, webhook: o.lastWebhook || null, notice: 'Already verified.' });
        if (!o.quote) return ok(400, { error: 'Create a payment quote before verifying a settlement transaction.' });
        const merchant = state.merchants.get(o.merchantId);
        if (!merchant?.proofNonce || merchant?.simulation) return ok(403, { error: 'A verified merchant wallet is required before an order can be marked paid.' });
        let proof;
        const payoutToken = env[`KARE_PAYOUT_TOKEN_META_EARTH_${o.payoutAsset}`] || env[`KARE_TOKEN_META_EARTH_${o.payoutAsset}`] || '';
        try { proof = await verifyMeTxHash(String(b.txHash || ''), ME_RPC, ME_GENESIS, { order: o, merchant, tokenAddress: payoutToken }); }
        catch (e) { return ok(400, { error: 'ME RPC verification failed.', reason: e.message }); }
        const settlement = { provider: 'me-rpc', type: 'me_testnet_tx_verification', ...proof, note: 'Verified by ME RPC with chain identity, successful receipt, merchant recipient, and exact payout asset amount.' };
        const out = await emitPaidWebhook(state, o, settlement);
        return ok(200, { ...out, notice: 'ME testnet transaction verified by RPC. Signed order.paid webhook emitted.' });
      });
    }

    if ((pathname === '/api/webhooks/receiver' || pathname === '/api/webhooks-receiver') && method === 'POST') {
      const sig = headers['kare-signature'] || headers['Kare-Signature'];
      let event; try { event = JSON.parse(body); } catch { return ok(400, { error: 'Bad JSON' }); }
      return withState(async state => {
        const merchant = state.merchants.get(String(event?.data?.merchantId || ''));
        if (!verifyWebhook(body, sig, merchant?.webhookSecret || secret)) return ok(401, { error: 'Invalid signature' });
        return ok(200, { received: true, eventId: event.id, type: event.type });
      });
    }

    if ((pathname === '/api/webhooks/recent' || pathname === '/api/webhooks-recent') && method === 'GET') {
      const auth = await verifyMerchantSession(headers);
      if (auth.unavailable) return ok(503, { error: 'Merchant authentication is unavailable.' });
      if (auth.error) return ok(401, { error: auth.error });
      return withState(async state => {
        const merchant = [...state.merchants.values()].find(item => item.userId === auth.user.id);
        if (!merchant) return ok(404, { error: 'Merchant account not found.' });
        const items = state.webhooks.filter(item => item.event?.data?.merchantId === merchant.id).slice(0, 20);
        return ok(200, { items });
      });
    }

    if (pathname === '/api/ledger' && method === 'GET') {
      const orderId = String(query.orderId || '');
      if (!orderId) return ok(400, { error: 'orderId is required.' });
      return withState(async state => {
        const suppliedKey = String(headers.authorization || '').replace(/^Bearer /, '');
        const keyHash = /^kare_test_[a-f0-9]{64}$/.test(suppliedKey) ? createHash('sha256').update(suppliedKey).digest('hex') : '';
        const merchant = keyHash ? [...state.merchants.values()].find(item => item.apiKeyHash === keyHash) : null;
        if (!merchant) return ok(401, { error: 'A valid merchant API key is required.' });
        const order = state.orders.get(orderId);
        if (!order || order.merchantId !== merchant.id) return ok(404, { error: 'Order not found.' });
        return ok(200, { orderId, reconciliation: reconcileOrderLedger(order, state.ledger) });
      });
    }

    if (pathname === '/api/webhooks/dispatch' && method === 'POST') {
      const workerToken = env.KARE_WEBHOOK_WORKER_TOKEN || (env.NODE_ENV !== 'production' ? 'kare-local-development-worker-token-rotate-for-shared-hosts' : '');
      if (workerToken.length < 32 || headers.authorization !== `Bearer ${workerToken}`) return ok(401, { error: 'Webhook worker authentication required.' });
      return withState(async state => {
        const now = Date.now(), backoff = [10, 60, 300, 1800, 7200]; let processed = 0;
        for (const item of state.webhooks) {
          const d = item.delivery, event = item.event, merchant = state.merchants.get(event?.data?.merchantId);
          if (!d || d.delivered || d.failed || !merchant?.webhookUrl || Date.parse(d.nextAttemptAt || 0) > now) continue;
          if ((d.attempts || 0) >= 6) { d.failed = true; d.lastError = d.external?.error || `HTTP ${d.external?.status || 'delivery failure'}`; continue; }
          const raw = JSON.stringify(event), sig = signWebhook(raw, merchant.webhookSecret || secret), timestamp = Number(sig.match(/^t=(\d+)/)?.[1] || 0);
          d.attempts = (d.attempts || 0) + 1; d.signature = sig; d.timestamp = timestamp;
          try {
            const response = await fetch(merchant.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'kare-signature': sig, 'x-kare-timestamp': String(timestamp), 'x-kare-signature': 'v1=' + sig.split('v1=')[1], 'x-kare-event': event.type, 'idempotency-key': event.id, 'user-agent': 'Kare-Demo/0.1' }, body: raw, signal: AbortSignal.timeout(5000), redirect: 'error' });
            d.external = { url: merchant.webhookUrl, ok: response.ok, status: response.status };
            if (response.ok) { d.delivered = true; d.deliveredAt = new Date().toISOString(); }
            else d.lastError = `HTTP ${response.status}`;
          } catch (error) { d.external = { url: merchant.webhookUrl, ok: false, error: error.message }; d.lastError = error.message; }
          if (!d.delivered) {
            if (d.attempts >= 6) d.failed = true;
            else d.nextAttemptAt = new Date(now + backoff[Math.min(d.attempts - 1, backoff.length - 1)] * 1000).toISOString();
          }
          d.lastAttemptAt = new Date(now).toISOString();
          const order = state.orders.get(String(event?.data?.orderId || ''));
          if (order) {
            order.webhookDeliveries ||= [];
            const deliveryRecord = order.webhookDeliveries.find(record => record.eventId === event.id) || { eventId: event.id, type: event.type };
            Object.assign(deliveryRecord, { delivered: !!d.delivered, failed: !!d.failed, attempts: d.attempts || 0, nextAttemptAt: d.nextAttemptAt || null, lastError: d.lastError || null, deliveredAt: d.deliveredAt || null });
            if (!order.webhookDeliveries.some(record => record.eventId === event.id)) order.webhookDeliveries.push(deliveryRecord);
            if (order.lastWebhook?.eventId === event.id) order.lastWebhook.delivery = structuredClone(d);
          }
          processed++;
        }
        return ok(200, { processed });
      });
    }

    return ok(404, { error: 'Not found' });
  }

  return { handle, secret, mode: solver.mode, get relayerAddress() { return solver.relayerAddress; }, get depositAddress() { return solver.depositAddress; } };
}
