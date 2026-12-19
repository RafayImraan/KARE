// Manual operator-triggered testnet webhook. Does not run automatically.
import {readFile} from 'node:fs/promises';
import {JsonRpcProvider} from 'ethers';
import {createVerifier} from '../server/verifier.js';
import {createCurlRpc} from '../server/curl-rpc.js';
import {dispatchConfirmedOrder} from '../server/webhook-dispatch.js';
import {createOrderStore} from '../server/order-store.js';
if(!process.argv[2]){console.error('Usage: node scripts/send-webhook.mjs <merchant-controlled-order.json>');process.exit(2)}
try{
 let order=JSON.parse(await readFile(process.argv[2],'utf8'));if(process.env.KARE_ORDER_DIR)order=(await createOrderStore(process.env.KARE_ORDER_DIR).get(order)).order;const rpc=process.env.KARE_RPC_URL||'https://beta-hub-8545.explorer-testnet.me';
 const provider=process.env.KARE_RPC_TRANSPORT==='curl'?createCurlRpc(rpc):new JsonRpcProvider(rpc,undefined,{batchMaxCount:1});
 const verify=createVerifier({provider,contractAddress:order.contract,merchantAddress:order.merchant,genesisHash:process.env.KARE_GENESIS_HASH||'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a',confirmations:Number(process.env.KARE_CONFIRMATIONS||3)});
 const result=await dispatchConfirmedOrder({order,verify,destination:process.env.KARE_WEBHOOK_URL,secret:process.env.KARE_WEBHOOK_SECRET});
 console.log(JSON.stringify({result,note:'Testnet only. Manual delivery, no persistent queue. Recipients must deduplicate and independently verify settlement.'},null,2));
}catch(e){console.error('Webhook was not confirmed delivered:',e.message);process.exitCode=1}
