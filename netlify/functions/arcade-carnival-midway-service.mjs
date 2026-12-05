// Private compact score ingress and scoped history; no public ranking service.
import {parseCarnivalWire,verifyCarnivalReceipt,carnivalMetrics,CM_MODES,uint,uuidV4} from './arcade-carnival-midway-v1.mjs';
const HEADERS={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','pragma':'no-cache','x-content-type-options':'nosniff'};
const reply=(s,b)=>new Response(JSON.stringify(b),{status:s,headers:HEADERS});
const deny=(s,code)=>reply(s,{status:s===503?'unavailable':'denied',code,claimed:false,ranked:false});
const authId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const origin=v=>{try{const u=new URL(v);return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(u.origin)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash?u.origin:null}catch{return null}};
const configured=e=>e.ARCADE_SIGNED_CLAIMS_ENABLED==='true'&&e.ARCADE_FLEET_CLAIMS_ENABLED==='true'&&e.ARCADE_CARNIVAL_MIDWAY_CLAIMS_ENABLED==='true';
function client(e,fetcher,token){
 const project=origin(e.SUPABASE_URL),pk=e.SUPABASE_PUBLISHABLE_KEY,sk=e.SUPABASE_SECRET_KEY;
 if(!project||(token&&!/^sb_publishable_[\w-]{12,}$/.test(pk||''))||!/^sb_secret_[\w-]{12,}$/.test(sk||''))return null;
 return async(name,data)=>{const auth=name==='auth',r=await fetcher(project+(auth?'/auth/v1/user':'/rest/v1/rpc/'+name),{method:auth?'GET':'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{apikey:auth?pk:sk,'content-type':'application/json',accept:'application/json',...(auth?{authorization:'Bearer '+token}:{})},...(auth?{}:{body:JSON.stringify(data)})});const text=await r.text();if(Buffer.byteLength(text)>131072)throw Error('upstream_unavailable');return {ok:r.ok,status:r.status,data:JSON.parse(text)}};
}
export async function handleCarnivalClaim(body,token,env,fetcher){
 let parsed;try{parsed=parseCarnivalWire(body.wire)}catch(e){return deny(422,e.message==='unsupported_result'?'unsupported_result':'malformed_receipt')}
 const r=parsed.receipt; if(r.participantCount>2)return deny(422,'unsupported_result'); const rpc=client(env,fetcher,token);if(!rpc)return deny(503,'server_not_configured');
 try{
  const auth=await rpc('auth');if(!auth.ok||!authId(auth.data?.id)||auth.data.is_anonymous===true)return deny(401,'invalid_session');
  const user=auth.data.id;
  const registry=await rpc('arcade_aa_registry_v1',{p_key:r.keyId});if(!registry.ok)return deny(503,'registry_unavailable');
  if(!registry.data)return deny(422,'untrusted_key');
  const v=verifyCarnivalReceipt(parsed,registry.data);if(!v.ok)return deny(v.code==='verification_unavailable'||v.code==='registry_unavailable'?503:422,v.code);
  // All claim writes use one transaction, which rechecks trust and owner under locks.
  if(body.mode==='claim'&&!configured(env))return deny(503,'signed_claims_not_activated');
  const result=await rpc('arcade_cm_claim_v1',{p_user:user,p_action:body.mode,p_result:r.resultId,p_key:r.keyId,p_monitor:r.monitorId,p_completed:r.completedAtSec,p_mode:r.modeCode,p_allowance:r.allowance,p_theme:r.themeCode,p_seed:r.seed,p_completion:r.completionCode,p_elapsed:r.elapsedMs,p_last:r.lastImpactMs,p_score:r.score,p_impacts:r.registeredImpacts,p_streak:r.bestStreak,p_counts:r.attractionCounts,p_match:r.matchId,p_roster:r.rosterStationIds,p_slot:r.localSlot,p_payload:parsed.payload.toString('hex'),p_signature:parsed.signature.toString('hex'),p_digest:parsed.payloadDigest,p_fingerprint:v.fingerprint});
  if(!result.ok)return deny(result.status===403?403:result.status===400&&result.data?.code==='22023'?422:503,result.status===403?'account_not_eligible':result.status===400&&result.data?.code==='22023'?'claim_rejected':'claim_unconfirmed');
  const state=result.data?.state;
  if(state==='match_conflict')return deny(409,'match_conflict');
  if(state==='conflict')return deny(409,'receipt_already_claimed');
  if(state==='account_not_eligible')return deny(403,'account_not_eligible');
  if(state==='untrusted_key')return deny(422,'untrusted_key');
  if(state==='unsupported_result')return deny(422,'unsupported_result');
  if(state==='disabled')return deny(503,'signed_claims_not_activated');
  if(body.mode==='verify'&&['new','existing'].includes(state)&&typeof result.data.enabled==='boolean')return reply(200,{status:'verified_only',signatureValid:true,claimable:configured(env)&&result.data.enabled,claimed:false,ranked:false,rankEligible:false,gameId:r.gameId,modeId:r.modeId,score:r.score,scoringRevision:2,performanceRevision:1,metrics:carnivalMetrics(r)});
  if(body.mode==='claim'&&['created','existing'].includes(state))return reply(state==='created'?201:200,{status:state==='created'?'claimed':'already_claimed',claimed:true,ranked:false,resultId:r.resultId,gameId:r.gameId,score:r.score});
  return deny(503,'claim_unconfirmed');
 }catch{return deny(503,'upstream_unavailable')}
}
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const configKeys=['gameId','modeId','allowance','participantCount','scoringRevision','networkRevision'];
const metricKeys=['allowance','participantCount','themeCode','completionCode','elapsedMs','lastImpactMs','registeredImpacts','successfulImpacts','missedImpacts','standardHits','goldenHits','canRehits','indirectFalls','duckClears','canClears','wheelClears','bestStreak','networkRevision','matchId','localSlot','attractionCounts'];
const roundKeys=['resultId','gameId','modeId','score','scoringRevision','performanceRevision','completedAtSec','claimedAt','centerHits','headshots',...metricKeys];
const totalKeys=['attempts','totalScore','totalAllowance','registeredImpacts','successfulImpacts','missedImpacts','standardHits','goldenHits','canRehits','indirectFalls','duckClears','canClears','wheelClears','bestStreak','durationMs','allowanceCompletions','timeCompletions','centerHits','headshots'];
const cardKeys=['gamesPlayed','roundsImpacted','centerHits','headshots','gamesExplored','averageImpactsPerGame'];
const integerFields=(o,keys)=>keys.every(k=>uint(o[k]));
function cfg(r){return r?.gameId==='carnival-midway'&&CM_MODES.includes(r.modeId)&&uint(r.scoringRevision,1,2147483647)&&[10,20,30].includes(r.allowance)&&uint(r.participantCount,1,4)&&(r.participantCount===1?r.networkRevision===null:uint(r.networkRevision,1,2147483647))}
function round(r){if(!exact(r,roundKeys)||!cfg(r)||!uuidV4(r.resultId)||!uint(r.performanceRevision,1)||!uint(r.completedAtSec,0,4102444800)||typeof r.claimedAt!=='string'||!Number.isFinite(Date.parse(r.claimedAt))||!integerFields(r,['score',...metricKeys.filter(k=>!['networkRevision','matchId','localSlot','attractionCounts'].includes(k))])||!uint(r.registeredImpacts,1,r.allowance)||r.successfulImpacts!==r.standardHits+r.goldenHits+r.canRehits||r.registeredImpacts!==r.successfulImpacts+r.missedImpacts||r.centerHits!==0||r.headshots!==0||!(r.participantCount>1?uuidV4(r.matchId)&&uint(r.localSlot,0,r.participantCount-1):r.matchId===null&&r.localSlot===null)||!Array.isArray(r.attractionCounts)||r.attractionCounts.length!==3||!r.attractionCounts.every(x=>Array.isArray(x)&&x.length===6&&x.every(n=>uint(n,0,150))))throw Error('bad_round');const m=carnivalMetrics(r);if(metricKeys.some(k=>JSON.stringify(m[k])!==JSON.stringify(r[k])))throw Error('bad_metrics');return r}
function totals(r){if(!exact(r,totalKeys)||!integerFields(r,totalKeys)||r.attempts<1||r.successfulImpacts!==r.standardHits+r.goldenHits+r.canRehits||r.registeredImpacts!==r.successfulImpacts+r.missedImpacts||r.registeredImpacts>r.totalAllowance||r.allowanceCompletions+r.timeCompletions!==r.attempts||r.centerHits!==0||r.headshots!==0)throw Error('bad_totals');return r}
export function safeCarnivalHistory(d,section,limit){
 if(!exact(d,['schemaVersion','gameId','section','maxRecent','rows','hasMore','nextCursor','rangeCardContribution'])||d.schemaVersion!==1||d.gameId!=='carnival-midway'||d.section!==section||d.maxRecent!==50||!Array.isArray(d.rows)||d.rows.length>limit||typeof d.hasMore!=='boolean'||!(d.hasMore?section!=='recent'&&typeof d.nextCursor==='string'&&/^(?:[0-9a-f]{2}){1,1024}$/.test(d.nextCursor):d.nextCursor===null))throw Error('bad_history');
 const c=d.rangeCardContribution;if(!exact(c,cardKeys)||!uint(c.gamesPlayed)||!uint(c.roundsImpacted)||c.centerHits!==0||c.headshots!==0||c.gamesExplored!==(c.gamesPlayed?1:0)||!(c.gamesPlayed?typeof c.averageImpactsPerGame==='number'&&Number.isFinite(c.averageImpactsPerGame)&&Math.abs(c.averageImpactsPerGame-c.roundsImpacted/c.gamesPlayed)<1e-6:c.averageImpactsPerGame===null&&c.roundsImpacted===0))throw Error('bad_range_card');
 const ids=new Set();for(const r of d.rows){let k;if(section==='recent'){round(r);k=r.resultId}else{if(!exact(r,section==='configurations'?['configuration','personalBest','lifetime']:['configuration','performanceRevision','lifetime'])||!exact(r.configuration,configKeys)||!cfg(r.configuration))throw Error('bad_configuration');totals(r.lifetime);k=JSON.stringify(configKeys.map(k=>r.configuration[k]));if(section==='configurations'){round(r.personalBest);if(configKeys.some(k=>r.configuration[k]!==r.personalBest[k]))throw Error('bad_best')}else{if(!uint(r.performanceRevision,1))throw Error('bad_performance');k+='/'+r.performanceRevision}}if(ids.has(k))throw Error('duplicate');ids.add(k)}return d;
}
export async function handleCarnivalHistory(req,env,fetcher){
 const p=new URL(req.url).searchParams,section=p.get('section')??'recent',limit=p.get('limit')??'50',cursor=p.get('cursor');if([...p.keys()].some(k=>!['gameId','section','limit','cursor'].includes(k)||p.getAll(k).length!==1)||p.get('gameId')!=='carnival-midway'||!['recent','configurations','performance'].includes(section)||!/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)||(cursor!==null&&(section==='recent'||! /^(?:[0-9a-f]{2}){1,1024}$/.test(cursor))))return reply(400,{error:'invalid_request'});
 const token=(req.headers.get('authorization')||'').match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];if(!token)return reply(401,{error:'authentication_required'});const rpc=client(env,fetcher,token);if(!rpc)return reply(503,{error:'service_not_configured'});
 try{const a=await rpc('auth');if(!a.ok||!authId(a.data?.id)||a.data.is_anonymous===true)return reply(401,{error:'invalid_session'});const r=await rpc('arcade_cm_history_v1',{p_user:a.data.id,p_section:section,p_limit:Number(limit),p_cursor:cursor});if(!r.ok)return reply(r.status===403?403:r.status===400&&r.data?.code==='22023'?400:503,{error:r.status===403?'account_not_eligible':r.status===400&&r.data?.code==='22023'?'invalid_request':'private_history_unavailable'});return reply(200,safeCarnivalHistory(r.data,section,Number(limit)))}catch{return reply(503,{error:'private_history_unavailable'})}
}
