// Read-only order comparison; order file must be created by the merchant, not the payer.
import {readFile} from 'node:fs/promises';
import {JsonRpcProvider} from 'ethers';
import {createVerifier} from '../server/verifier.js';
import {createCurlRpc} from '../server/curl-rpc.js';
import {compareOrder} from '../server/order-check.js';
import {createOrderStore} from '../server/order-store.js';
const filename=process.argv[2];
if(!filename){console.error('Usage: node scripts/check-order.mjs <merchant-order.json>');process.exit(2)}
try{
 let order=JSON.parse(await readFile(filename,'utf8'));if(process.env.KARE_ORDER_DIR)order=(await createOrderStore(process.env.KARE_ORDER_DIR).get(order)).order;
 // Validate trusted order before making any RPC requests.
 compareOrder(order,null);
 const rpc=process.env.KARE_RPC_URL||'https://beta-hub-8545.explorer-testnet.me';
 const genesisHash=process.env.KARE_GENESIS_HASH||'0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a';
 const confirmations=Number(process.env.KARE_CONFIRMATIONS||3);
 const provider=process.env.KARE_RPC_TRANSPORT==='curl'?createCurlRpc(rpc):new JsonRpcProvider(rpc,undefined,{batchMaxCount:1});
 const verify=createVerifier({provider,contractAddress:order.contract,merchantAddress:order.merchant,genesisHash,confirmations});
 const observed=await verify(order.id);const comparison=compareOrder(order,observed);
 console.log(JSON.stringify({comparison,observed,note:'Testnet only. This command does not fulfill orders or prevent duplicate fulfillment; independently retain expected order data and use transactional idempotency.'},null,2));
 if(!comparison.match)process.exitCode=1;
}catch(e){console.error('Unable to verify order; do not fulfill:',e.message);process.exitCode=1}
