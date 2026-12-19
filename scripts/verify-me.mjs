// Read-only verification of Kare's recorded ME testnet deployment and native payment.
// No wallet, signature, secrets or transaction broadcasts are used.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {Interface,formatEther} from 'ethers';
const rpcUrl=process.env.ME_RPC_URL||'https://beta-hub-8545.explorer-testnet.me';
const url=new URL(rpcUrl);
if(url.protocol!=='https:' && url.hostname!=='localhost' && url.hostname!=='127.0.0.1')throw Error('Use an HTTPS RPC or localhost.');
const artifact=JSON.parse(readFileSync('src/settlement-artifact.json','utf8'));
const deploy=JSON.parse(readFileSync('evidence/me-testnet-deployment.json','utf8'));
const payment=JSON.parse(readFileSync('evidence/me-testnet-payment.json','utf8'));
const token=JSON.parse(readFileSync('evidence/me-testnet-token.json','utf8'));
const tokenArtifact=JSON.parse(readFileSync('src/token-artifact.json','utf8'));
const iface=new Interface(artifact.abi);
function rpc(method,params){
 const payload=JSON.stringify({jsonrpc:'2.0',id:1,method,params});
 const raw=execFileSync('curl',['--fail','--silent','--show-error','--max-time','15','-H','content-type: application/json','--data',payload,rpcUrl],{encoding:'utf8'});
 const result=JSON.parse(raw);if(result.error)throw Error(method+': '+JSON.stringify(result.error));if(!('result'in result))throw Error(method+': no result');return result.result;
}
const chain=BigInt(rpc('eth_chainId',[]));if(chain!==400n)throw Error('Unexpected chain ID '+chain);
const genesis=rpc('eth_getBlockByNumber',['0x0',false]);
if(genesis?.hash?.toLowerCase()!=='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a')throw Error('RPC genesis does not match ME testnet.');
const deployment=rpc('eth_getTransactionReceipt',[deploy.deploymentTransaction]);
if(!deployment||deployment.status!=='0x1'||deployment.contractAddress.toLowerCase()!==deploy.address.toLowerCase())throw Error('Deployment receipt does not match.');
const code=rpc('eth_getCode',[deploy.address,'latest']);
if(code.toLowerCase()!==artifact.deployedBytecode.toLowerCase())throw Error('Deployed runtime bytecode does not match this build.');
const tokenCode=rpc('eth_getCode',[token.address,'latest']);
if(tokenCode.toLowerCase()!==tokenArtifact.deployedBytecode.toLowerCase())throw Error('Test kUSD runtime bytecode does not match this build.');
const receipt=rpc('eth_getTransactionReceipt',[payment.transactionHash]);if(!receipt||receipt.status!=='0x1'||receipt.to.toLowerCase()!==deploy.address.toLowerCase())throw Error('Payment receipt does not match.');
const head=BigInt(rpc('eth_blockNumber',[]));const block=BigInt(receipt.blockNumber);const confirmations=head-block+1n;if(confirmations<3n)throw Error('Payment needs at least 3 confirmations.');
const event=receipt.logs.filter(x=>x.address.toLowerCase()===deploy.address.toLowerCase()).map(x=>{try{return iface.parseLog(x)}catch{return null}}).find(x=>x?.name==='PaymentSettled'&&x.args.id.toLowerCase()===payment.invoiceId.toLowerCase());
if(!event||event.args.merchant.toLowerCase()!==payment.merchant.toLowerCase()||event.args.payer.toLowerCase()!==payment.payer.toLowerCase()||event.args.amount!==10000000000000000n||event.args.token!=='0x0000000000000000000000000000000000000000')throw Error('Settlement event does not match the recorded native test payment.');
const data=iface.encodeFunctionData('invoices',[payment.invoiceId]);
const onchain=iface.decodeFunctionResult('invoices',rpc('eth_call',[{to:deploy.address,data},'latest']));if(!onchain.paid||onchain.cancelled||onchain.merchant.toLowerCase()!==payment.merchant.toLowerCase()||onchain.amount!==event.args.amount||onchain.token!=='0x0000000000000000000000000000000000000000')throw Error('Current invoice state does not match settlement.');
console.log(JSON.stringify({chainId:Number(chain),genesisMatches:true,confirmations:confirmations.toString(),contract:deploy.address,bytecodeMatches:true,testToken:token.address,testTokenBytecodeMatches:true,deploymentTransaction:deploy.deploymentTransaction,paymentTransaction:payment.transactionHash,paymentBlock:parseInt(receipt.blockNumber,16),invoiceId:payment.invoiceId,merchant:event.args.merchant,payer:event.args.payer,amount:formatEther(event.args.amount)+' test MEC',invoicePaid:onchain.paid,note:'Same-chain testnet self-payment. This does not prove cross-chain, ME Pass, or real-value settlement.'},null,2));
