// Local operator-controlled expected order; never accept an expected file from a payer.
import {readFile} from 'node:fs/promises';import {createOrderStore} from '../server/order-store.js';
if(!process.argv[2]||!process.env.KARE_ORDER_DIR){console.error('Usage: KARE_ORDER_DIR=<private-directory> node scripts/save-order.mjs <expected-order.json>');process.exit(2)}
try{const order=JSON.parse(await readFile(process.argv[2],'utf8'));const result=await createOrderStore(process.env.KARE_ORDER_DIR).create(order);console.log(JSON.stringify({created:result.created,record:result.record,note:'Stored locally; not proof of payment or fulfillment.'},null,2))}catch(e){console.error('Order not saved:',e.message);process.exitCode=1}
