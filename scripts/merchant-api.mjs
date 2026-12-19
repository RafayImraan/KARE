import {createClient} from '@supabase/supabase-js';import {createMerchantApi} from '../server/merchant-api.js';
const {SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,KARE_APP_ORIGIN,KARE_SETTLEMENT_CONTRACT}=process.env;
if(!SUPABASE_URL||!SUPABASE_SERVICE_ROLE_KEY||!KARE_APP_ORIGIN||!KARE_SETTLEMENT_CONTRACT){console.error('Missing server configuration; see docs/merchant-backend.md');process.exit(2)}
const endpoint=new URL(SUPABASE_URL);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash)throw Error('Invalid Supabase URL');
const client=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}),schema=client.schema('kare');
const unwrap=r=>{if(r.error)throw Error('Database request failed');return r.data};
const db={async createChallenge(row){return unwrap(await schema.from('order_challenges').insert(row).select().single())},async getChallenge(id){return unwrap(await schema.from('order_challenges').select('*').eq('id',id).maybeSingle())},async consumeChallenge(id,user){return unwrap(await schema.rpc('consume_order_challenge',{p_challenge:id,p_user:user}))}};
const authenticate=async token=>{const r=await client.auth.getUser(token);if(r.error)return null;return r.data.user};
const port=Number(process.env.PORT||8787);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
createMerchantApi({origin:KARE_APP_ORIGIN,authenticate,db,allowedContract:KARE_SETTLEMENT_CONTRACT}).listen(port,'0.0.0.0',()=>console.log(`Kare experimental merchant API listening on ${port}`));
