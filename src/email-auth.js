// Optional client-side email auth. Public anon/publishable key only: never use service_role keys.
import {createClient} from '@supabase/supabase-js';
export function authConfigValid(url,key){try{
 if(typeof url!=='string'||typeof key!=='string'||key.length>4096)return false;const u=new URL(url);
 if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))))return false;
 if(key.startsWith('sb_publishable_'))return key.length>25;
 if(!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key))return false;
 const p=JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return p.role==='anon';
}catch{return false}}
export function emailRedirect(href){const u=new URL(href);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('Invalid redirect origin.');u.hash='';u.search='';u.searchParams.set('kare_auth','1');return u.href}
export function createEmailAuth({url,key,clientFactory=createClient}){
 if(!authConfigValid(url,key))return null;
 const client=clientFactory(url,key,{auth:{flowType:'pkce',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true}});
 async function syncBackendSession(token){try{await fetch('/api/auth/session',{method:'POST',credentials:'same-origin',headers:{authorization:'Bearer '+token}})}catch{}}
 return Object.freeze({
  client,
  async requestLink(email,href){if(typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||/[\r\n]/.test(email))throw Error('Enter a valid email address.');const {error}=await client.auth.signInWithOtp({email:email.trim(),options:{emailRedirectTo:emailRedirect(href)}});if(error)throw Error('Could not send the sign-in link. Check your configuration and try again.');},
  async currentUser(){const {data,error}=await client.auth.getUser();if(error||!data?.user)return null;if(typeof client.auth.getSession==='function'){const session=await client.auth.getSession();if(!session.error&&session.data?.session?.access_token)await syncBackendSession(session.data.session.access_token)}return {email:typeof data.user.email==='string'?data.user.email:''}},
  async accessToken(){const {data,error}=await client.auth.getSession();if(error||!data?.session?.access_token)return null;await syncBackendSession(data.session.access_token);return data.session.access_token},
  async signOut(){const {error}=await client.auth.signOut({scope:'local'});if(error)throw Error('Sign-out failed. Please try again.')}
 });
}
