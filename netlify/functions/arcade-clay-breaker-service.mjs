// Private compact score ingress and scoped history; no public ranking service.
import {parseCompactWire,verifyCompactReceipt,clayMetrics,validClayAggregate,CLAY_MODES,uint,uuidV4} from './arcade-clay-breaker-v1.mjs';
const HEADERS={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','pragma':'no-cache','x-content-type-options':'nosniff'};
const reply=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:HEADERS});
const deny=(s,code)=>reply(s,{status:s===503?'unavailable':'denied',code,claimed:false,ranked:false});
const authId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const origin=v=>{try{const u=new URL(v);return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(u.origin)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.origin:null}catch{return null}};
const configured=e=>e.ARCADE_SIGNED_CLAIMS_ENABLED==='true'&&e.ARCADE_FLEET_CLAIMS_ENABLED==='true'&&e.ARCADE_CLAY_BREAKER_CLAIMS_ENABLED==='true';
function client(e,fetcher,token){
 const project=origin(e.SUPABASE_URL),pk=e.SUPABASE_PUBLISHABLE_KEY,sk=e.SUPABASE_SECRET_KEY;
 if(!project||!/^sb_publishable_[\w-]{12,}$/.test(pk||'')||!/^sb_secret_[\w-]{12,}$/.test(sk||''))return null;
 return async(name,data)=>{const auth=name==='auth',r=await fetcher(project+(auth?'/auth/v1/user':'/rest/v1/rpc/'+name),{method:auth?'GET':'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{apikey:auth?pk:sk,'content-type':'application/json',accept:'application/json',...(auth?{authorization:'Bearer '+token}:{})},...(auth?{}:{body:JSON.stringify(data)})});const text=await r.text();if(Buffer.byteLength(text)>131072)throw Error('upstream_unavailable');return {ok:r.ok,status:r.status,data:JSON.parse(text)}};
}
export async function handleCompactClaim(body,token,env,fetcher){
 let parsed;try{parsed=parseCompactWire(body.wire)}catch(e){return deny(422,e.message==='unsupported_result'?'unsupported_result':'malformed_receipt')}
 const r=parsed.receipt, rpc=client(env,fetcher,token);if(!rpc)return deny(503,'server_not_configured');
 try{
  const auth=await rpc('auth');if(!auth.ok||!authId(auth.data?.id)||auth.data.is_anonymous===true)return deny(401,'invalid_session');
  const user=auth.data.id;
  const registry=await rpc('arcade_aa_registry_v1',{p_key:r.keyId});if(!registry.ok)return deny(503,'registry_unavailable');
  if(!registry.data)return deny(422,'untrusted_key');
  const v=verifyCompactReceipt(parsed,registry.data);if(!v.ok)return deny(v.code==='verification_unavailable'||v.code==='registry_unavailable'?503:422,v.code);
  // All claim writes use one transaction, which rechecks trust and owner under locks.
  if(body.mode==='claim'&&!configured(env))return deny(503,'signed_claims_not_activated');
  const result=await rpc('arcade_cb_claim_v1',{p_user:user,p_action:body.mode,p_result:r.resultId,p_key:r.keyId,p_monitor:r.monitorId,p_completed:r.completedAtSec,p_mode:r.modeCode,p_max:r.selectedMaximum,p_score:r.score,p_presented:r.claysPresented,p_broken:r.claysBroken,p_impacts:r.registeredImpacts,p_speed:r.speedRating,p_payload:parsed.payload.toString('hex'),p_signature:parsed.signature.toString('hex'),p_digest:parsed.payloadDigest,p_fingerprint:v.fingerprint});
  if(!result.ok)return deny(result.status===403?403:result.status===400&&result.data?.code==='22023'?422:503,result.status===403?'account_not_eligible':result.status===400&&result.data?.code==='22023'?'claim_rejected':'claim_unconfirmed');
  const state=result.data?.state;
  if(state==='conflict')return deny(409,'receipt_already_claimed');
  if(state==='account_not_eligible')return deny(403,'account_not_eligible');
  if(state==='untrusted_key')return deny(422,'untrusted_key');
  if(state==='disabled')return deny(503,'signed_claims_not_activated');
  if(body.mode==='verify'&&['new','existing'].includes(state)&&typeof result.data.enabled==='boolean')return reply(200,{status:'verified_only',signatureValid:true,claimable:configured(env)&&result.data.enabled,claimed:false,ranked:false,gameId:r.gameId,modeId:r.modeId,score:r.score,scoringRevision:1,performanceRevision:1,metrics:clayMetrics(r)});
  if(body.mode==='claim'&&['created','existing'].includes(state))return reply(state==='created'?201:200,{status:state==='created'?'claimed':'already_claimed',claimed:true,ranked:false,resultId:r.resultId,gameId:r.gameId,score:r.score});
  return deny(503,'claim_unconfirmed');
 }catch{return deny(503,'upstream_unavailable')}
}
const detailKeys=['resultId','gameId','modeId','selectedMaximum','scoringRevision','performanceRevision','score','claysPresented','claysBroken','registeredImpacts','successfulImpacts','speedRating','completedAtSec','claimedAt','centerHits','headshots'];
const totalsKeys=['attempts','totalScore','claysPresented','claysBroken','registeredImpacts','successfulImpacts','centerHits','headshots'];
const configKeys=['gameId','modeId','selectedMaximum','scoringRevision'];
function pick(r,keys){return Object.fromEntries(keys.map(k=>[k,r[k]]))}
function configuration(r){return r?.gameId==='clay-breaker'&&CLAY_MODES.includes(r.modeId)&&uint(r.selectedMaximum,1,3)&&r.scoringRevision===1}
function detail(r){if(!configuration(r)||!uuidV4(r.resultId)||!validClayAggregate({...r,modeCode:CLAY_MODES.indexOf(r.modeId)+1})||r.successfulImpacts!==r.claysBroken||r.centerHits!==0||r.headshots!==0||!uint(r.completedAtSec,0,4102444800)||typeof r.claimedAt!=='string'||!Number.isFinite(Date.parse(r.claimedAt)))throw Error('bad_history_row');return pick(r,detailKeys)}
function aggregate(r){if(!configuration(r)||!totalsKeys.every(k=>uint(r[k]))||r.attempts<1||r.claysBroken>r.claysPresented||r.successfulImpacts!==r.claysBroken||r.claysBroken>r.registeredImpacts||r.centerHits!==0||r.headshots!==0)throw Error('bad_aggregate');return pick(r,[...configKeys,...totalsKeys])}
function unique(rows,key){if(new Set(rows.map(key)).size!==rows.length)throw Error('duplicate_history')}
const configKey=r=>`${r.modeId}/${r.selectedMaximum}/${r.scoringRevision}`;
function sums(rows,k){const n=rows.reduce((a,r)=>a+r[k],0);if(!uint(n))throw Error('unsafe_total');return n}
export function safeClayHistory(d){
 if(!d||d.schemaVersion!==1||d.gameId!=='clay-breaker'||d.maxRecent!==50||!Array.isArray(d.recent)||d.recent.length>50||!Array.isArray(d.personalBests)||d.personalBests.length>30||!Array.isArray(d.lifetimeByConfiguration)||d.lifetimeByConfiguration.length>30||!Array.isArray(d.performanceByRevision)||d.performanceByRevision.length>30)throw Error('bad_history');
 const recent=d.recent.map(detail),personalBests=d.personalBests.map(detail),lifetimeByConfiguration=d.lifetimeByConfiguration.map(aggregate),performanceByRevision=d.performanceByRevision.map(r=>{const a=aggregate(r);if(r.performanceRevision!==1||r.speedRatedRounds!==r.attempts||!uint(r.speedRatingSum)||r.speedRatingSum/r.speedRatedRounds>100)throw Error('bad_performance');return {...a,performanceRevision:1,speedRatingSum:r.speedRatingSum,speedRatedRounds:r.speedRatedRounds}});
 unique(recent,r=>r.resultId);unique(personalBests,configKey);unique(lifetimeByConfiguration,configKey);unique(performanceByRevision,r=>`${configKey(r)}/${r.performanceRevision}`);
 const byConfig=new Map(lifetimeByConfiguration.map(r=>[configKey(r),r]));
 if(personalBests.length!==byConfig.size||performanceByRevision.length!==byConfig.size||personalBests.some(r=>!byConfig.has(configKey(r)))||recent.some(r=>!byConfig.has(configKey(r)))||performanceByRevision.some(r=>{const a=byConfig.get(configKey(r));return !a||totalsKeys.some(k=>a[k]!==r[k])}))throw Error('incomplete_history');
 const games=sums(lifetimeByConfiguration,'attempts'),impacts=sums(lifetimeByConfiguration,'registeredImpacts'),c=d.rangeCardContribution;
 if(!c||c.gamesPlayed!==games||c.roundsImpacted!==impacts||c.centerHits!==0||c.headshots!==0||c.gamesExplored!==(games?1:0)||!(games?typeof c.averageImpactsPerGame==='number'&&Number.isFinite(c.averageImpactsPerGame)&&Math.abs(c.averageImpactsPerGame-impacts/games)<1e-6:c.averageImpactsPerGame===null))throw Error('bad_range_card');
 return {schemaVersion:1,gameId:'clay-breaker',maxRecent:50,recent,personalBests,lifetimeByConfiguration,performanceByRevision,rangeCardContribution:{gamesPlayed:games,roundsImpacted:impacts,centerHits:0,headshots:0,gamesExplored:games?1:0,averageImpactsPerGame:games?impacts/games:null}};
}
export async function handleClayHistory(req,env,fetcher){
 const token=(req.headers.get('authorization')||'').match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];if(!token)return reply(401,{error:'authentication_required'});
 const rpc=client(env,fetcher,token);if(!rpc)return reply(503,{error:'service_not_configured'});
 try{const a=await rpc('auth');if(!a.ok||!authId(a.data?.id)||a.data.is_anonymous===true)return reply(401,{error:'invalid_session'});
 const r=await rpc('arcade_cb_history_v1',{p_user:a.data.id});if(!r.ok)return reply(r.status===403?403:503,{error:r.status===403?'account_not_eligible':'private_history_unavailable'});
 return reply(200,safeClayHistory(r.data));}catch{return reply(503,{error:'private_history_unavailable'})}
}
