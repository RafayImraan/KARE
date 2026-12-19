import {getAddress,isAddress,verifyMessage,ZeroAddress} from 'ethers';
export const PROFILE_KEY='kare.merchant.local.v1';
export function profileChallenge({origin,name,address,asset,nonce,issuedAt}){
 if(typeof origin!=='string'||!/^https?:\/\//.test(origin)||origin.length>300)throw Error('Invalid origin.');
 if(typeof name!=='string'||name.trim()!==name||name.length<1||name.length>60||/[\r\n\u0000-\u001f\u007f]/.test(name))throw Error('Business name must be 1–60 characters on one line.');
 if(!isAddress(address)||getAddress(address)===ZeroAddress)throw Error('Enter a valid payout wallet.');
 if(!['MEC','kUSD'].includes(asset))throw Error('Unsupported test settlement asset.');
 if(typeof nonce!=='string'||!/^0x[0-9a-f]{32}$/i.test(nonce)||!Number.isSafeInteger(issuedAt)||issuedAt<1)throw Error('Invalid verification challenge.');
 return `Kare local testnet merchant profile\nOrigin: ${origin}\nBusiness: ${name}\nPayout wallet: ${getAddress(address)}\nNetwork: ME EVM Testnet (400)\nSettlement asset: ${asset}\nNonce: ${nonce}\nIssued at: ${new Date(issuedAt).toISOString()}\n\nThis signature proves control for this local profile only. It does not create an account or move funds.`;
}
export function validProfile(p,origin){try{
 if(!p||p.version!==1||p.origin!==origin||typeof p.signature!=='string')return false;
 if(p.logo!==null&&(typeof p.logo!=='string'||p.logo.length>150000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p.logo)))return false;
 return getAddress(verifyMessage(profileChallenge(p),p.signature))===getAddress(p.address);
}catch{return false}}
export function readProfile(storage,origin){try{let p=JSON.parse(storage.getItem(PROFILE_KEY)||'null');return validProfile(p,origin)?p:null}catch{return null}}
