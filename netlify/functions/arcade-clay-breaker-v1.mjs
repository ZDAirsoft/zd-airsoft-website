// CB-S1 / P05b. The game reports performance; this verifier checks aggregate bounds, not gameplay arithmetic.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
export const COMPACT_DOMAIN=Buffer.from('ZDAIRSOFT_COMPACT_SCORE_V1\0','ascii');
export const CLAY_GAME_CODE=11;
export const CLAY_MODES=Object.freeze(['trap-10','trap-15','trap-25','skeet-10','skeet-15','skeet-25','sporting-clays-10','sporting-clays-15','sporting-clays-25','clay-frenzy-30s']);
export const SCORE_CEILINGS=Object.freeze([[1500,1870,2175],[2250,2768,3375],[3750,4638,5550],[1600,1970,2275],[2400,2918,3525],[4000,4888,5800],[1650,2020,2325],[2475,2993,3600],[4125,5013,5925],[6105,14948,26640]].map(Object.freeze));
export const PER_BREAK=Object.freeze([[150,187,225],[160,197,235],[165,202,240]].map(Object.freeze));
export const uint=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export const uuidV4=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const fail=(code='malformed_receipt')=>{throw Error(code)};
function b64(s){if(typeof s!=='string'||! /^[A-Za-z0-9_-]+$/.test(s))fail();const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s)fail();return b}
function hexUuid(h){return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
export function validClayAggregate(r){
 const m=r.modeCode,x=r.selectedMaximum,p=r.claysPresented,b=r.claysBroken,v=r.registeredImpacts,s=r.score,sp=r.speedRating;
 if(!uint(m,1,10)||!uint(x,1,3)||r.scoringRevision!==1||r.performanceRevision!==1||!uint(p,1,111)||!uint(b,0,p)||!uint(v,b,10000)||!uint(sp,0,Math.floor(100*b/p)))return false;
 if(m===10?p>37*x:p!==[10,15,25][(m-1)%3])return false;
 const cap=PER_BREAK[m<=3?0:m<=6?1:2][x-1];
 return uint(s,100*b,Math.min(SCORE_CEILINGS[m-1][x-1],cap*b));
}
export function parseCompactWire(wire){
 if(typeof wire!=='string'||wire.length>163||!wire.startsWith('zdc1:'))fail();
 const parts=wire.slice(5).split('.');if(parts.length!==2)fail();
 const payload=b64(parts[0]),signature=b64(parts[1]);if(payload.length<1||payload.length>53||signature.length!==64)fail();
 let pos=0;const take=()=>{if(pos>=payload.length)fail();return payload[pos++]};
 const readUInt=()=>{const h=take();if(h<24)return h;const width=h===24?1:h===25?2:h===26?4:h===27?8:0;if(!width||pos+width>payload.length)fail();let n=0;for(let i=0;i<width;i++)n=n*256+take();if(!uint(n,[0,24,256,0,65536,0,0,0,4294967296][width]))fail();return n};
 const bytes=n=>{if(take()!==(0x40+n)||pos+n>payload.length)fail();const b=payload.subarray(pos,pos+n);pos+=n;return b};
 if(take()!==0x90)fail();
 const version=readUInt(),scope=readUInt(),gameCode=readUInt(),modeCode=readUInt(),scoringRevision=readUInt(),performanceRevision=readUInt(),selectedMaximum=readUInt();
 const resultId=hexUuid(bytes(16).toString('hex')),keyId='K'+bytes(8).toString('hex').toUpperCase();
 const monitor=readUInt(),completedAtSec=readUInt(),score=readUInt(),claysPresented=readUInt(),claysBroken=readUInt(),registeredImpacts=readUInt(),speedRating=readUInt();
 if(pos!==payload.length||!uuidV4(resultId)||!uint(monitor,1,99)||!uint(completedAtSec,0,4102444800))fail();
 if(version!==1||scope!==3||gameCode!==CLAY_GAME_CODE||!uint(modeCode,1,10)||scoringRevision!==1||performanceRevision!==1)fail('unsupported_result');
 const r={version,scope,gameCode,gameId:'clay-breaker',modeCode,modeId:CLAY_MODES[modeCode-1],scoringRevision,performanceRevision,selectedMaximum,resultId,keyId,monitor,monitorId:String(monitor).padStart(2,'0'),completedAtSec,score,claysPresented,claysBroken,registeredImpacts,speedRating};
 if(!validClayAggregate(r))fail('unsupported_result');
 return {receipt:r,payload,signature,payloadDigest:createHash('sha256').update(payload).digest('hex')};
}
export function verifyCompactReceipt(parsed,record){
 const {receipt:r,payload,signature}=parsed;
 if(!record)return {ok:false,code:'registry_unavailable'};
 if(record.keyId!==r.keyId||record.monitor!==r.monitor||record.scope!==3)return {ok:false,code:'registry_mismatch'};
 if(record.status!=='active'||record.fleetStatus!=='active')return {ok:false,code:'untrusted_key'};
 try{
  if(typeof record.spkiHex!=='string'||! /^(?:[0-9a-f]{2}){70,160}$/.test(record.spkiHex))return {ok:false,code:'invalid_registered_key'};
  const spki=Buffer.from(record.spkiHex,'hex'),fingerprint=createHash('sha256').update(spki).digest('hex');
  if(fingerprint!==record.fingerprint||'K'+fingerprint.slice(0,16).toUpperCase()!==r.keyId)return {ok:false,code:'registry_fingerprint_mismatch'};
  const key=createPublicKey({key:spki,format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')return {ok:false,code:'invalid_registered_key'};
  if(!verifySignature('sha256',Buffer.concat([COMPACT_DOMAIN,payload]),{key,dsaEncoding:'ieee-p1363'},signature))return {ok:false,code:'invalid_signature'};
  return {ok:true,fingerprint};
 }catch{return {ok:false,code:'verification_unavailable'}}
}
export function clayMetrics(r){return {selectedMaximum:r.selectedMaximum,claysPresented:r.claysPresented,claysBroken:r.claysBroken,registeredImpacts:r.registeredImpacts,successfulImpacts:r.claysBroken,speedRating:r.speedRating}}
