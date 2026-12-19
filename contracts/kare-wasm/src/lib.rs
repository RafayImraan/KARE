//! Experimental unaudited ME testnet native-token settlement. No cross-chain, no token swap.
use cosmwasm_std::{entry_point,to_json_binary,Addr,BankMsg,Binary,Coin,Deps,DepsMut,Env,MessageInfo,Response,StdResult,Uint128};
use cw_storage_plus::Map;
use schemars::JsonSchema;
use serde::{Deserialize,Serialize};
use thiserror::Error;

#[derive(Serialize,Deserialize,Clone,Debug,PartialEq,JsonSchema)]
pub struct InstantiateMsg {}
#[derive(Serialize,Deserialize,Clone,Debug,PartialEq,JsonSchema)]
#[serde(rename_all="snake_case")]
pub enum ExecuteMsg { Create {id:String,amount:Uint128,expires_at:u64}, Pay {id:String}, Cancel {id:String} }
#[derive(Serialize,Deserialize,Clone,Debug,PartialEq,JsonSchema)]
#[serde(rename_all="snake_case")]
pub enum QueryMsg { Invoice {id:String} }
#[derive(Serialize,Deserialize,Clone,Debug,PartialEq,JsonSchema)]
pub struct Invoice {pub merchant:Addr,pub amount:Uint128,pub expires_at:u64,pub paid:bool,pub cancelled:bool}
const INVOICES:Map<&str,Invoice>=Map::new("invoices");
const DENOM:&str="umec";
#[derive(Error,Debug,PartialEq)]
pub enum ContractError {
 #[error("{0}")] Std(#[from] cosmwasm_std::StdError),
 #[error("Invalid invoice")] InvalidInvoice,
 #[error("Invoice already exists")] AlreadyExists,
 #[error("Invoice is not payable")] NotPayable,
 #[error("Unauthorized")] Unauthorized,
}
fn valid_id(id:&str)->bool{id.len()==64 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) && id.bytes().any(|b|b!=b'0')}
fn no_funds(info:&MessageInfo)->Result<(),ContractError>{if info.funds.is_empty(){Ok(())}else{Err(ContractError::InvalidInvoice)}}
#[entry_point]
pub fn instantiate(_deps:DepsMut,_env:Env,info:MessageInfo,_msg:InstantiateMsg)->Result<Response,ContractError>{no_funds(&info)?;Ok(Response::new().add_attribute("action","instantiate"))}
#[entry_point]
pub fn execute(deps:DepsMut,env:Env,info:MessageInfo,msg:ExecuteMsg)->Result<Response,ContractError>{
 match msg {
  ExecuteMsg::Create{id,amount,expires_at}=>{
   no_funds(&info)?;if !valid_id(&id) || amount.is_zero() || expires_at<=env.block.time.seconds(){return Err(ContractError::InvalidInvoice)}
   if INVOICES.has(deps.storage,&id){return Err(ContractError::AlreadyExists)}
   let invoice=Invoice{merchant:info.sender.clone(),amount,expires_at,paid:false,cancelled:false};INVOICES.save(deps.storage,&id,&invoice)?;
   Ok(Response::new().add_attribute("action","invoice_created").add_attribute("id",id).add_attribute("merchant",info.sender).add_attribute("amount",amount))
  }
  ExecuteMsg::Pay{id}=>{
   if !valid_id(&id){return Err(ContractError::InvalidInvoice)}
   let mut invoice=INVOICES.may_load(deps.storage,&id)?.ok_or(ContractError::NotPayable)?;
   if invoice.paid || invoice.cancelled || env.block.time.seconds()>invoice.expires_at || info.funds.len()!=1 || info.funds[0]!=(Coin{denom:DENOM.to_string(),amount:invoice.amount}){return Err(ContractError::NotPayable)}
   invoice.paid=true; INVOICES.save(deps.storage,&id,&invoice)?;
   // BankMsg and state changes commit atomically; a failed send reverts the transaction.
   Ok(Response::new().add_message(BankMsg::Send{to_address:invoice.merchant.to_string(),amount:vec![Coin{denom:DENOM.to_string(),amount:invoice.amount}]}).add_attribute("action","payment_settled").add_attribute("id",id).add_attribute("payer",info.sender).add_attribute("merchant",invoice.merchant).add_attribute("amount",invoice.amount))
  }
  ExecuteMsg::Cancel{id}=>{
   no_funds(&info)?;if !valid_id(&id){return Err(ContractError::InvalidInvoice)}
   let mut invoice=INVOICES.may_load(deps.storage,&id)?.ok_or(ContractError::InvalidInvoice)?;
   if invoice.merchant!=info.sender{return Err(ContractError::Unauthorized)}if invoice.paid || invoice.cancelled{return Err(ContractError::NotPayable)}
   invoice.cancelled=true;INVOICES.save(deps.storage,&id,&invoice)?;Ok(Response::new().add_attribute("action","invoice_cancelled").add_attribute("id",id))
  }
 }
}
#[entry_point]
pub fn query(deps:Deps,_env:Env,msg:QueryMsg)->StdResult<Binary>{match msg{QueryMsg::Invoice{id}=>to_json_binary(&INVOICES.may_load(deps.storage,&id)?)}}

#[cfg(test)] mod tests {
 use super::*;use cosmwasm_std::{coin,testing::{mock_dependencies,mock_env,mock_info},CosmosMsg,from_json};
 fn id()->String{"ab".repeat(32)}
 #[test] fn create_pay_and_replay(){let mut d=mock_dependencies();let e=mock_env();let expires=e.block.time.seconds()+100;
  execute(d.as_mut(),e.clone(),mock_info("merchant",&[]),ExecuteMsg::Create{id:id(),amount:Uint128::new(100),expires_at:expires}).unwrap();
  let result=execute(d.as_mut(),e.clone(),mock_info("payer",&[coin(100,"umec")]),ExecuteMsg::Pay{id:id()}).unwrap();
  assert_eq!(result.messages[0].msg,CosmosMsg::Bank(BankMsg::Send{to_address:"merchant".into(),amount:vec![coin(100,"umec")]}));
  let val:Option<Invoice>=from_json(query(d.as_ref(),e.clone(),QueryMsg::Invoice{id:id()}).unwrap()).unwrap();assert!(val.unwrap().paid);
  assert_eq!(execute(d.as_mut(),e,mock_info("payer",&[coin(100,"umec")]),ExecuteMsg::Pay{id:id()}),Err(ContractError::NotPayable)); }
 #[test] fn invalid_amounts_and_cancel(){let mut d=mock_dependencies();let e=mock_env();let expires=e.block.time.seconds()+100;
  assert_eq!(execute(d.as_mut(),e.clone(),mock_info("merchant",&[]),ExecuteMsg::Create{id:"bad".into(),amount:Uint128::new(1),expires_at:expires}),Err(ContractError::InvalidInvoice));
  execute(d.as_mut(),e.clone(),mock_info("merchant",&[]),ExecuteMsg::Create{id:id(),amount:Uint128::new(100),expires_at:expires}).unwrap();
  assert_eq!(execute(d.as_mut(),e.clone(),mock_info("payer",&[coin(99,"umec")]),ExecuteMsg::Pay{id:id()}),Err(ContractError::NotPayable));
  assert_eq!(execute(d.as_mut(),e.clone(),mock_info("payer",&[coin(100,"fake")]),ExecuteMsg::Pay{id:id()}),Err(ContractError::NotPayable));
  assert_eq!(execute(d.as_mut(),e.clone(),mock_info("payer",&[]),ExecuteMsg::Cancel{id:id()}),Err(ContractError::Unauthorized));
  execute(d.as_mut(),e.clone(),mock_info("merchant",&[]),ExecuteMsg::Cancel{id:id()}).unwrap();
  assert_eq!(execute(d.as_mut(),e,mock_info("payer",&[coin(100,"umec")]),ExecuteMsg::Pay{id:id()}),Err(ContractError::NotPayable)); }
 #[test] fn duplicate_and_expiry(){let mut d=mock_dependencies();let mut e=mock_env();let expires=e.block.time.seconds()+10;
  execute(d.as_mut(),e.clone(),mock_info("merchant",&[]),ExecuteMsg::Create{id:id(),amount:Uint128::new(100),expires_at:expires}).unwrap();
  assert_eq!(execute(d.as_mut(),e.clone(),mock_info("other",&[]),ExecuteMsg::Create{id:id(),amount:Uint128::new(100),expires_at:expires}),Err(ContractError::AlreadyExists));
  e.block.time=e.block.time.plus_seconds(11);assert_eq!(execute(d.as_mut(),e,mock_info("payer",&[coin(100,"umec")]),ExecuteMsg::Pay{id:id()}),Err(ContractError::NotPayable)); }
}
