// Read-only third-party testnet route research. Not an endorsement or Kare integration.
import {createCurlRpc} from '../server/curl-rpc.js';
import {Interface} from 'ethers';
const rpc=createCurlRpc(process.env.KARE_RPC_URL || 'https://beta-hub-8545.explorer-testnet.me');
const addresses={router:'0x66b0F06a3960f31B0C6a7132917fF12cD6e37Eb2',gateway:'0xd407227189D8D78E5FcAa61A9B64052A5555DAf6',wmec:'0x73bc53fB104CA39E5FBfaf870ed185C94D81893E',musdt:'0x427C9625E57d6c47d2850a2C5366AB094515C2C3',musdc:'0x61F2D51798C9644c9A42BD13fa3f13846B53aac8'};
const chainId=(await rpc.getNetwork()).chainId;if(chainId!==400n)throw Error('Wrong chain ID');
const genesis=await rpc.getBlock(0);if(genesis.hash!=='0xbb89ccca061f6a5353393ae17c6ea1d66c3fd1e40aaac2ab3fe71e5afc09fd9a')throw Error('Wrong genesis');
const block=await rpc.getBlockNumber();const i=new Interface(['function balanceOf(address) view returns(uint256)','function getAmountIn(address,address,uint256) view returns(uint256)']);
const codeBytes={},routerBalances={};for(const [name,address] of Object.entries(addresses)){const code=await rpc.getCode(address,block);codeBytes[name]=(code.length-2)/2;if(code==='0x')throw Error(`No code: ${name}`)}
for(const name of ['wmec','musdt','musdc']){const r=await rpc.call({to:addresses[name],data:i.encodeFunctionData('balanceOf',[addresses.router]),blockTag:block});routerBalances[name]=i.decodeFunctionResult('balanceOf',r)[0].toString()}
const quote=await rpc.call({to:addresses.router,data:i.encodeFunctionData('getAmountIn',[addresses.musdt,addresses.musdc,1000000]),blockTag:block});
console.log(JSON.stringify({observedAt:new Date().toISOString(),network:'ME testnet',chainId:400,block,addresses,codeBytes,routerBalancesBaseUnits:routerBalances,mockUsdtInputForOneMockUsdcBaseUnits:i.decodeFunctionResult('getAmountIn',quote)[0].toString(),warning:'Third-party test assets and owner-controlled router; live code presence does not verify source or safety. Not cross-chain. No transactions sent.'},null,2));
