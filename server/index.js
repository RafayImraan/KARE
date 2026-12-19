import {JsonRpcProvider} from 'ethers';
import {createVerifier} from './verifier.js';
import {createHttpServer} from './http.js';
import {createCurlRpc} from './curl-rpc.js';

// The upstream is operator configuration, never supplied by an HTTP caller.
const rpc=process.env.KARE_RPC_URL || 'https://beta-hub-8545.explorer-testnet.me';
const url=new URL(rpc);
if(!['https:','http:'].includes(url.protocol)||url.username||url.password) throw Error('Invalid RPC configuration.');
const confirmations=Number(process.env.KARE_CONFIRMATIONS || 3);
const port=Number(process.env.PORT || 8787);
if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid PORT.');
const provider=process.env.KARE_RPC_TRANSPORT==='curl'?createCurlRpc(rpc):new JsonRpcProvider(rpc,undefined,{batchMaxCount:1});
const verify=createVerifier({provider,contractAddress:process.env.KARE_CONTRACT,merchantAddress:process.env.KARE_MERCHANT,genesisHash:process.env.KARE_GENESIS_HASH,confirmations});
createHttpServer(verify).listen(port,process.env.HOST||'127.0.0.1',()=>console.log(`Kare testnet verifier listening on port ${port}`));
