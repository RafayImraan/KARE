
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:6});
const $=id=>document.getElementById(id);

export function demoMarkup(){
  return `<main class="demo-main">
    <a class="back" href="#/">&larr; Back</a>
    <div class="demo-header">
      <div>
        <p class="kicker">KARE / DEMO</p>
        <h1>One checkout.<br><em>Clear from start to finish.</em></h1>
        <p>Set up merchant payout, create an order, verify the deposit, and confirm with a signed webhook.</p>
      </div>
      <div class="demo-badge"><span>&#9670;</span> TESTNET DEMO</div>
    </div>
    <div class="demo-warning"><b>Test environment.</b> Use test networks and test assets only. Real payout happens only when the selected payout relayer is configured and funded.</div>
    <div class="demo-grid">
      <section class="panel demo-panel">
        <div class="panel-head"><div><span class="label">01 / MERCHANT</span><h2>Set up your business.</h2></div><span class="demo-number">01</span></div>
        <p>Choose sign-in and where you want to receive settlement.</p>
        <form id="merchant-form" class="demo-form">
          <label>Sign-in
            <select id="m-login" class="token-input">
              <option>Email magic link</option>
              <option>ME Wallet</option>
              <option>EVM Wallet</option>
              <option>Tron Wallet</option>
            </select>
          </label>
          <label>Business name <input id="m-name" class="token-input" maxlength="60" placeholder="Your business name" required /></label>
          <div class="demo-row">
            <label>Receive on chain
              <select id="m-chain" class="token-input"><option>Meta Earth</option><option>Arbitrum</option><option>Ethereum</option><option>Tron</option></select>
            </label>
            <label>Receive coin/token
              <select id="m-asset" class="token-input"><option>MEC</option><option>ETH</option><option>USDC</option><option>USDT</option><option>kUSD</option><option>TRX</option></select>
            </label>
          </div>
          <label>Payout wallet (merchant receives here)
            <input id="m-wallet" class="token-input" placeholder="0x... / Tron address" required />
          </label>
          <label>Webhook URL (optional)
            <input id="m-webhook" class="token-input" placeholder="https://merchant.example/webhooks/kare" />
          </label>
          <button class="button dark wide" id="merchant-save" type="submit">Save setup &rarr;</button>
          <div class="status" id="merchant-status">No merchant setup yet.</div>
        </form>
      </section>

      <section class="panel demo-panel">
        <div class="panel-head"><div><span class="label">02 / ORDER</span><h2>Create payment request.</h2></div><span class="demo-number">02</span></div>
        <p>Customer pays from a source chain. Merchant receives on the selected payout chain/coin.</p>
        <form id="order-form" class="demo-form">
          <label>Product / reason <input id="o-product" class="token-input" maxlength="80" placeholder="Order #1043" required /></label>
          <div class="demo-row">
            <label>Amount <input id="o-amount" class="token-input" type="number" min="0.000001" step="0.000001" value="1" required /></label>
            <label>Source chain
              <select id="o-source-chain" class="token-input"><option>Arbitrum</option><option>Ethereum</option><option>Tron</option><option>Meta Earth</option></select>
            </label>
          </div>
          <div class="demo-row">
            <label>Source coin/token
              <select id="o-source-asset" class="token-input"><option>ETH</option><option>USDC</option><option>USDT</option><option>MEC</option><option>TRX</option></select>
            </label>
            <label>Order status
              <input id="o-status" class="token-input" value="pending" readonly />
            </label>
          </div>
          <button class="button dark wide" id="order-create" type="submit">Create order &rarr;</button>
          <div class="status" id="order-status">No order yet.</div>
        </form>
      </section>

      <section class="panel demo-panel">
        <div class="panel-head"><div><span class="label">03 / QUOTE + VERIFY</span><h2>Verify and settle.</h2></div><span class="demo-number">03</span></div>
        <p>Get solver quote, send test funds to the deposit address, then paste source tx hash.</p>
        <div class="demo-form">
          <button class="button dark wide" id="q-refresh" type="button">Get quote &rarr;</button>
          <div class="quote-box"><span>SOLVER DEPOSIT ADDRESS</span><code id="q-deposit">-</code></div>
          <div class="demo-line"><span>Customer pays</span><b id="q-pay">-</b></div>
          <div class="demo-line"><span>Solver / network fee</span><b id="q-fee">-</b></div>
          <div class="demo-line"><span>Merchant receives</span><b id="q-receive">-</b></div>
          <p class="small-print" id="q-note">No quote yet.</p>
          <label>Source deposit tx hash
            <input id="source-tx" class="token-input" placeholder="0x... (EVM) or Tron tx id" />
          </label>
          <button class="button accent wide" id="q-confirm" type="button">Verify deposit &amp; settle &rarr;</button>
          <p class="small-print">Source deposit is verified by RPC. Settlement is auto-sent only when the payout relayer for the selected chain/asset is configured.</p>
          <div class="demo-terminal" style="margin-top:10px"><span>SETUP STATUS</span><strong id="setup-needed">Checking...</strong><small id="setup-needed-detail">For ME auto payout set KARE_RELAYER_PRIVATE_KEY and restart.</small></div>
          <div class="status" id="q-status">No quote yet.</div>
        </div>
      </section>

      <section class="panel demo-panel demo-webhook">
        <div class="panel-head"><div><span class="label">04 / WEBHOOK + STATUS</span><h2>Merchant confirmation.</h2></div><span class="demo-number">04</span></div>
        <p>When payment is confirmed, Kare emits a signed <code>order.paid</code> webhook.</p>
        <div class="demo-form" style="margin-top:10px">
          <label>ME testnet transaction hash (optional)
            <input id="me-tx" class="token-input" placeholder="0x..." />
          </label>
          <button class="button dark wide" id="me-verify" type="button">Verify ME transaction &rarr;</button>
          <p class="small-print">Verifies transaction success on ME testnet RPC.</p>
        </div>
        <div class="demo-terminal"><span>STATUS</span><strong id="w-status">Waiting for confirmation.</strong><code id="w-event"></code><small id="w-detail">Webhook signature is verified with HMAC-SHA256.</small></div>
      </section>
    </div>
  </main>`;
}

export function setupDemo(){
  const state = {merchant:null, order:null, config:null};
  const show=(id,ok,msg)=>{ const n=$(id); if(!n) return; n.className='status '+(ok?'ok':'err'); n.textContent=msg; };
  const set=(id,v)=>{ const n=$(id); if(n) n.textContent=v; };
  const api=async(path,body)=>{
    const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'content-type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
    const t=await r.text(); let d; try{d=JSON.parse(t);}catch{d={error:t||'Bad response'}};
    if(!r.ok) throw Object.assign(new Error(d.error||('HTTP '+r.status)), d);
    return d;
  };

  function renderOrder(){
    const o=state.order; if(!o) return;
    set('o-status', o.status);
    set('w-status', o.status.toUpperCase());
    if(o.lastWebhook) set('w-event', JSON.stringify(o.lastWebhook, null, 2));
  }

  async function loadConfig(){
    try{
      const cfg = await api('/api/config');
      state.config = cfg;
      const mode = `Mode: ${cfg.mode}. Relayer: ${cfg.relayer||'not configured'} | deposit: ${cfg.depositAddress||'not configured'}`;
      // setup note
      const setup = [];
      if(!cfg.depositAddress) setup.push('Missing solver deposit address.');
      if(!cfg.relayer) setup.push('Automatic payout relayer not configured.');
      const sn=document.getElementById('setup-needed'); const sd=document.getElementById('setup-needed-detail');
      if(sn) sn.textContent = setup.length ? ('Action needed: ' + setup.join(' ')) : 'Solver ready (ME auto payout available when selected).';
      if(sd && !setup.length) sd.textContent = `Supported source chains: ${(cfg.sourceChains||[]).join(', ')}. Merchant receives on selected payout chain/asset.`;
      return cfg;
    }catch(e){
      set('setup-needed','Demo server not reachable.'); set('setup-needed-detail','Start with: npm run demo');
    }
  }

  async function loadOrder(id){
    const r = await api('/api/orders/'+encodeURIComponent(id));
    state.order = r.order;
    renderOrder();
    return r.order;
  }

  $('merchant-form').addEventListener('submit', async (e)=>{
    e.preventDefault();
    try{
      $('merchant-save').disabled=true;
      const r = await api('/api/merchant/setup', {
        login: $('m-login').value, name: $('m-name').value.trim(),
        payoutChain: $('m-chain').value, payoutAsset: $('m-asset').value,
        payoutWallet: $('m-wallet').value.trim(), webhookUrl: $('m-webhook').value.trim()
      });
      state.merchant = r.merchant;
      show('merchant-status', true, `Saved: ${r.merchant.name}. Receives ${r.merchant.payoutAsset} on ${r.merchant.payoutChain}.`);
    }catch(err){ show('merchant-status', false, err.message); }
    finally{ $('merchant-save').disabled=false; }
  });

  $('order-form').addEventListener('submit', async (e)=>{
    e.preventDefault();
    if(!state.merchant) return show('order-status', false, 'Save merchant setup first.');
    try{
      $('order-create').disabled=true;
      const r = await api('/api/orders', { merchantId: state.merchant.id, product: $('o-product').value.trim(), amount: $('o-amount').value });
      state.order = r.order;
      renderOrder();
      show('order-status', true, `Order created: ${r.order.id}`);
      history.replaceState(null,'',`#/demo?order=${encodeURIComponent(r.order.id)}`);
    }catch(err){ show('order-status', false, err.message); }
    finally{ $('order-create').disabled=false; }
  });

  $('q-refresh').addEventListener('click', async ()=>{
    if(!state.order) return show('q-status', false, 'Create an order first.');
    try{
      $('q-refresh').disabled=true;
      const r = await api('/api/quote', { orderId: state.order.id, fromChain: $('o-source-chain').value, fromAsset: $('o-source-asset').value });
      state.order = await loadOrder(state.order.id);
      const q=r.quote||{};
      set('q-deposit', q.depositAddress || '-');
      set('q-pay', q.amountIn ? `${q.amountIn} ${q.fromAsset} (${q.fromChain})` : '-');
      set('q-fee', q.solverFee ? `${q.solverFee} ${q.solverFeeAsset||''}` : '0');
      set('q-receive', `${r.merchantReceives.amount} ${r.merchantReceives.asset} (${r.merchantReceives.chain})`);
      set('q-note', `${q.label||q.provider||'Quote'}. ${q.notice||''} ${q.depositAddressNote||''}`.trim());
      show('q-status', true, `Quote ready (${r.mode}).`);
    }catch(err){ show('q-status', false, err.message); }
    finally{ $('q-refresh').disabled=false; }
  });

  $('q-confirm').addEventListener('click', async ()=>{
    if(!state.order) return show('q-status', false, 'Create an order first.');
    const sourceTxHash = ($('source-tx')?.value||'').trim();
    try{
      $('q-confirm').disabled=true;
      set('q-status','Verifying source deposit / processing settlement...');
      const r = await api('/api/orders/confirm',{orderId:state.order.id,sourceTxHash});
      if(r && r.ok===false){
        state.order = r.order || state.order;
        renderOrder();
        show('q-status', r.fill?.status==='SUCCESS', (r.notice || r.error || 'Pending') + (r.fill?.status?` [${r.fill.status}]`:'') + (r.reason?` ${r.reason}`:''));
        set('w-event', JSON.stringify({sourceProof:r.sourceProof,fill:r.fill,error:r.error,reason:r.reason} , null, 2));
        return;
      }
      state.order = r.order;
      renderOrder();
      show('q-status', true, `Confirmed. ${r.fill?.status||'paid'}`);
      set('w-event', JSON.stringify(r.webhook || r.fill || {}, null, 2));
      set('w-detail', r.fill?.status==='SUCCESS' ? `Payout tx: ${r.fill?.payout?.txHash||'-'}` : (r.fill?.note || 'Webhook emitted.'));
    }catch(err){ show('q-status', false, err.message + (err.reason? ' '+err.reason:'')); }
    finally{ $('q-confirm').disabled=false; }
  });

  $('me-verify').addEventListener('click', async ()=>{
    if(!state.order) return show('q-status',false,'Create/load an order first.');
    const txHash=$('me-tx').value.trim();
    try{
      $('me-verify').disabled=true; set('q-status','Verifying ME testnet tx via RPC...');
      const r = await api('/api/orders/verify-me-tx',{orderId:state.order.id,txHash});
      state.order = r.order; renderOrder();
      show('q-status', true, 'ME tx verified and webhook emitted.');
      set('w-event', JSON.stringify(r.webhook || r.verification || {}, null, 2));
      set('w-detail', `ME tx verified: ${r.verification?.txHash||txHash}`);
    }catch(err){ show('q-status',false,err.message + (err.reason? ' '+err.reason:'')); }
    finally{ $('me-verify').disabled=false; }
  });

  loadConfig();
  const m = location.hash.match(/order=([^&]+)/);
  if(m){ loadOrder(decodeURIComponent(m[1])).then(()=>show('order-status',true,'Loaded order from link.')).catch(()=>{}); }
}
