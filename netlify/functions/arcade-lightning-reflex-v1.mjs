// Frozen LR-C5: independently signed individual monitor results. No score reconstruction.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
export const LR_DOMAIN=Buffer.from('ZDAIRSOFT_LR_PARTICIPANT_V1\0','ascii');
export const LR_MODES=Object.freeze(['quick-draw','rapid-fire','split-decision','reflex-duel']);
export const uint=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export const uuidV4=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const fail=(code='malformed_receipt')=>{throw Error(code)};
function b64(s){if(typeof s!=='string'||! /^[A-Za-z0-9_-]+$/.test(s))fail();const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s)fail();return b}
function hexUuid(h){return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
export function validLightningAggregate(r){
 const {modeCode:m,quickDrawCount:n,targetsPresented:p,targetsCompleted:c,registeredImpacts:v,decoyImpacts:d,speedRating:s,responseSumMs:sum,responseMinMs:lo,responseMaxMs:hi,longestStreak:l,durationMs:t,score}=r;
 if(!uint(m,1,4)||r.scoringRevision!==1||r.performanceRevision!==1||r.scheduleRevision!==2||!(m===1?uint(n,10,99):n===0)||p!==[n,42,21,27][m-1]||!uint(c,0,p)||!uint(v,c,10000)||!uint(d,0,m===3?v-c:0)||!uint(score,0,150*c)||!uint(s,0,Math.floor((200*c+p)/(2*p)))||!(m===1?uint(t,1,250000):t===30000)||!uint(l,c?1:0,c)||!uint(lo,0,t)||!uint(hi,lo,t)||!uint(sum,0,c*t))return false;
 if(!c?sum!==0||lo!==0||hi!==0:c===1?sum!==lo||lo!==hi:sum<(c-1)*lo+hi||sum>lo+(c-1)*hi)return false;
 if(m!==4)return r.networkRevision===null&&r.matchId===null&&r.localSlot===null&&r.participantCount===1&&r.rosterStationIds.length===0&&r.rosterScores.length===0;
 return r.networkRevision===1&&uuidV4(r.matchId)&&uint(r.participantCount,2,4)&&uint(r.localSlot,0,r.participantCount-1)&&r.rosterStationIds.length===r.participantCount&&new Set(r.rosterStationIds).size===r.participantCount&&r.rosterStationIds.every(uuidV4)&&r.rosterScores.length===r.participantCount&&r.rosterScores.every(x=>uint(x,0,4050))&&r.rosterScores[r.localSlot]===score;
}
export function parseLightningWire(wire){
 if(typeof wire!=='string'||wire.length>335||!wire.startsWith('zdlr1:'))fail();const parts=wire.slice(6).split('.');if(parts.length!==2)fail();const payload=b64(parts[0]),signature=b64(parts[1]);if(payload.length<1||payload.length>181||signature.length!==64)fail();
 let pos=0;const take=()=>{if(pos>=payload.length)fail();return payload[pos++]};const readUInt=()=>{const h=take();if(h<24)return h;const width=h===24?1:h===25?2:h===26?4:0;if(!width||pos+width>payload.length)fail();let n=0;for(let i=0;i<width;i++)n=n*256+take();if(!uint(n,{1:24,2:256,4:65536}[width]))fail();return n};
 const bytes=n=>{if(take()!==0x40+n||pos+n>payload.length)fail();const b=payload.subarray(pos,pos+n);pos+=n;return b};const id=()=>{const x=hexUuid(bytes(16).toString('hex'));if(!uuidV4(x))fail();return x};const array=()=>{const h=take();if(h<0x80||h>0x97)fail();return h-0x80};
 if(array()!==23)fail();const version=readUInt(),scope=readUInt(),gameCode=readUInt(),modeCode=readUInt(),scoringRevision=readUInt(),performanceRevision=readUInt(),resultId=id(),keyId='K'+bytes(8).toString('hex').toUpperCase(),monitor=readUInt(),completedAtSec=readUInt();
 if(!uint(monitor,1,99)||!uint(completedAtSec,0,4102444800))fail();if(version!==1||scope!==3||gameCode!==12||!uint(modeCode,1,4)||scoringRevision!==1||performanceRevision!==1)fail('unsupported_result');
 const r={version,scope,gameCode,gameId:'lightning-reflex',modeCode,modeId:LR_MODES[modeCode-1],scoringRevision,performanceRevision,resultId,keyId,monitor,monitorId:String(monitor).padStart(2,'0'),completedAtSec,quickDrawCount:readUInt(),score:readUInt(),targetsPresented:readUInt(),targetsCompleted:readUInt(),registeredImpacts:readUInt(),decoyImpacts:readUInt(),speedRating:readUInt(),responseSumMs:readUInt(),responseMinMs:readUInt(),responseMaxMs:readUInt(),longestStreak:readUInt(),durationMs:readUInt(),scheduleRevision:2,networkRevision:null,matchId:null,localSlot:null,participantCount:1,rosterStationIds:[],rosterScores:[]};
 const n=array();if(modeCode===4){if(n!==6)fail();r.matchId=id();r.scheduleRevision=readUInt();r.networkRevision=readUInt();r.participantCount=array();if(!uint(r.participantCount,2,4))fail('unsupported_result');r.rosterStationIds=Array.from({length:r.participantCount},id);if(array()!==r.participantCount)fail();r.rosterScores=Array.from({length:r.participantCount},readUInt);r.localSlot=readUInt()}else if(n!==0)fail();
 if(pos!==payload.length)fail();if(!validLightningAggregate(r))fail('unsupported_result');return {receipt:r,payload,signature,payloadDigest:createHash('sha256').update(payload).digest('hex')};
}
export function lightningMetrics(r){const {quickDrawCount,participantCount,scheduleRevision,networkRevision,targetsPresented,targetsCompleted,registeredImpacts,decoyImpacts,speedRating,responseSumMs,responseMinMs,responseMaxMs,longestStreak,durationMs,matchId,localSlot}=r;return {quickDrawCount,participantCount,scheduleRevision,networkRevision,targetsPresented,targetsCompleted,registeredImpacts,successfulImpacts:targetsCompleted,decoyImpacts,speedRating,responseSumMs,responseMinMs:targetsCompleted?responseMinMs:null,responseMaxMs:targetsCompleted?responseMaxMs:null,longestStreak,durationMs,matchId,localSlot,placement:matchId?1+r.rosterScores.filter(s=>s>r.score).length:null}}
export function verifyLightningReceipt(parsed,record){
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
  if(!verifySignature('sha256',Buffer.concat([LR_DOMAIN,payload]),{key,dsaEncoding:'ieee-p1363'},signature))return {ok:false,code:'invalid_signature'};
  return {ok:true,fingerprint};
 }catch{return {ok:false,code:'verification_unavailable'}}
}
