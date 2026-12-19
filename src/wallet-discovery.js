// EIP-6963 provider discovery. Wallet metadata is untrusted; never insert it as HTML.
export function createWalletDiscovery({target,legacyProvider,storage,onChange=()=>{},onWalletEvent=()=>{}}){
 const providers=new Map(),bound=new WeakSet();let selected='';try{selected=storage.getItem('kare.evm.wallet')||''}catch{}
 function bind(provider){if(!provider||typeof provider.on!=='function'||bound.has(provider))return;bound.add(provider);for(const event of ['accountsChanged','chainChanged'])provider.on(event,value=>{if(current()===provider)onWalletEvent(event,value)})}
 function current(){return selected?(providers.get(selected)?.provider||null):(legacyProvider||null)}
 function announce(e){const d=e?.detail,info=d?.info,p=d?.provider;if(!info||typeof info.uuid!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(info.uuid)||typeof info.name!=='string'||!info.name.trim()||info.name.length>80||/[\x00-\x1f\x7f]/.test(info.name)||!p||typeof p.request!=='function'||providers.has(info.uuid))return;providers.set(info.uuid,{uuid:info.uuid,name:info.name.trim(),provider:p});bind(p);onChange()}
 target.addEventListener('eip6963:announceProvider',announce);bind(legacyProvider);target.dispatchEvent(new Event('eip6963:requestProvider'));
 return Object.freeze({current,list:()=>[{uuid:'',name:'Browser default wallet'},...[...providers.values()].map(({uuid,name})=>({uuid,name}))],selected:()=>selected,select(uuid){if(uuid&&!providers.has(uuid))throw Error('Wallet not found.');selected=uuid;try{if(uuid)storage.setItem('kare.evm.wallet',uuid);else storage.removeItem('kare.evm.wallet')}catch{}},close(){target.removeEventListener('eip6963:announceProvider',announce)}});
}
