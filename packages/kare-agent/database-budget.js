// Server-only adapter for an operator-provisioned testnet budget in PostgreSQL.
// A reservation is deliberately retained on ambiguous payment outcomes.
export function createDatabaseBudget({client,budgetId}){
 if(!client||typeof client.schema!=='function'||typeof budgetId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(budgetId))throw Error('Invalid budget configuration.');
 const db=client.schema('kare_agent');async function rpc(name,args){const {data,error}=await db.rpc(name,args);if(error)throw Error('Budget operation rejected or unavailable.');return data}
 return Object.freeze({
  async reserve({network,asset,amount}){const id=await rpc('reserve',{p_budget:budgetId,p_network:network,p_asset:asset,p_amount:amount});if(typeof id!=='string')throw Error('Invalid reservation.');return id},
  async commit(id){await rpc('resolve',{p_budget:budgetId,p_id:id,p_settled:true})},
  async releaseBeforeBroadcast(id){await rpc('resolve',{p_budget:budgetId,p_id:id,p_settled:false})}
 });
}
