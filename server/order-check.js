import {getAddress,isAddress,ZeroAddress} from 'ethers';

// Expected values must be stored by the merchant independently of the payer.
// This is a comparison helper, not an order database or a fulfillment system.
export function compareOrder(expected, observed){
 const invalid=()=>{throw Error('Invalid expected order.');};
 if(!expected||typeof expected!=='object'||expected.chainId!==400||!isAddress(expected.contract)||getAddress(expected.contract)===ZeroAddress||!isAddress(expected.merchant)||getAddress(expected.merchant)===ZeroAddress||!isAddress(expected.token)||typeof expected.id!=='string'||!/^0x[0-9a-f]{64}$/i.test(expected.id)||/^0x0{64}$/i.test(expected.id)||typeof expected.amountBaseUnits!=='string'||! /^[1-9][0-9]*$/.test(expected.amountBaseUnits)||BigInt(expected.amountBaseUnits)>=(1n<<256n))invalid();
 if(!observed||typeof observed!=='object')return {match:false,reason:'unavailable'};
 let sameAddress=(a,b)=>{try{return getAddress(a)===getAddress(b)}catch{return false}};
 const fields=observed.chainId===expected.chainId&&sameAddress(observed.contract,expected.contract)&&sameAddress(observed.merchant,expected.merchant)&&sameAddress(observed.token,expected.token)&&typeof observed.id==='string'&&observed.id.toLowerCase()===expected.id.toLowerCase()&&observed.amountBaseUnits===expected.amountBaseUnits;
 if(!fields)return {match:false,reason:'order_mismatch'};
 if(observed.status!=='paid')return {match:false,reason:'not_paid'};
 return {match:true,reason:'confirmed_paid',observedAt:observed.observedAt};
}
