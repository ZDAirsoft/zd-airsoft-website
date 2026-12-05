// CM-C2: private individual receipts; bounded aggregate validation, not physics reconstruction.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
export const CM_DOMAIN=Buffer.from('ZDAIRSOFT_CM_PARTICIPANT_V1\0','ascii');
export const CM_MODES=Object.freeze(['duck-derby','can-knockdown','wheel-of-wonders','midway-madness']);
export const uint=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
export const uuidV4=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const fail=(code='malformed_receipt')=>{throw Error(code)};
function b64(s){if(typeof s!=='string'||! /^[A-Za-z0-9_-]+$/.test(s))fail();const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s)fail();return b}
function hexUuid(h){return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
export function validCarnivalAggregate(r){
 const {modeCode:m,allowance:a,themeCode:theme,seed,completionCode:c,elapsedMs:t,lastImpactMs:last,score,registeredImpacts:v,bestStreak:l,attractionCounts:rows}=r;
 if(!uint(m,1,4)||r.scoringRevision!==2||r.performanceRevision!==1||![10,20,30].includes(a)||!uint(theme,1,2)||!uint(seed,0,4294967295)||!uint(v,1,a)||!uint(last,0,58499)||!uint(t,0,60000)||!(c===1?v===a&&t>=last+1500&&t<=Math.min(60000,last+1750):c===2&&v<a&&t===60000)||!Array.isArray(rows)||rows.length!==3||!rows.every(x=>Array.isArray(x)&&x.length===6&&x.every(n=>uint(n,0,150))))return false;
 const quota=[0,0,0];for(let i=0;i<v;i++)quota[m<4?m-1:i%10<3?0:i%10<6?1:2]++;
 let H=0,M=0,points=0;
 for(let j=0;j<3;j++){const [s,g,re,miss,ind,clear]=rows[j],h=s+g+re;if(h+miss!==quota[j])return false;
  if(j===1){if((re>0&&s+g===0)||ind>5*(s+g)||clear>s+g||3*clear>s+g+ind)return false;}
  else {const n=j===0?3:4;if(re!==0||ind!==0||clear>Math.floor(h/n)||g<clear||s<(n-1)*clear)return false;}
  H+=h;M+=miss;points+=100*s+250*g+50*ind+[100,150,200][j]*clear;
 }
 if(!uint(score,0,650*H)||score!==points||!uint(l,H?Math.ceil(H/(M+1)):0,H))return false;
 if(!Array.isArray(r.rosterStationIds))return false;
 return r.matchId===null?r.networkRevision===null&&r.localSlot===null&&r.participantCount===1&&r.rosterStationIds.length===0:r.networkRevision===1&&uuidV4(r.matchId)&&uint(r.participantCount,2,4)&&uint(r.localSlot,0,r.participantCount-1)&&r.rosterStationIds.length===r.participantCount&&new Set(r.rosterStationIds).size===r.participantCount&&r.rosterStationIds.every(uuidV4);
}
export function parseCarnivalWire(wire){
 if(typeof wire!=='string'||wire.length>435||!wire.startsWith('zdcm1:'))fail();const parts=wire.slice(6).split('.');if(parts.length!==2)fail();const payload=b64(parts[0]),signature=b64(parts[1]);if(payload.length<1||payload.length>256||signature.length!==64)fail();
 const order=0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;for(const part of [signature.subarray(0,32),signature.subarray(32)]){const n=BigInt('0x'+part.toString('hex'));if(n===0n||n>=order)fail();}
 let pos=0;const take=()=>{if(pos>=payload.length)fail();return payload[pos++]};const readUInt=()=>{const h=take();if(h<24)return h;const width=h===24?1:h===25?2:h===26?4:0;if(!width||pos+width>payload.length)fail();let n=0;for(let i=0;i<width;i++)n=n*256+take();if(!uint(n,{1:24,2:256,4:65536}[width]))fail();return n};
 const bytes=n=>{if(take()!==0x40+n||pos+n>payload.length)fail();const b=payload.subarray(pos,pos+n);pos+=n;return b};const id=()=>{const x=hexUuid(bytes(16).toString('hex'));if(!uuidV4(x))fail();return x};const array=()=>{const h=take();if(h<0x80||h>0x97)fail();return h-0x80};
 if(array()!==21)fail();const version=readUInt(),scope=readUInt(),gameCode=readUInt(),modeCode=readUInt(),scoringRevision=readUInt(),performanceRevision=readUInt(),resultId=id(),keyId='K'+bytes(8).toString('hex').toUpperCase(),monitor=readUInt(),completedAtSec=readUInt();
 if(!uint(monitor,1,99)||!uint(completedAtSec,0,4102444800))fail();if(version!==1||scope!==3||gameCode!==14||!uint(modeCode,1,4)||scoringRevision!==2||performanceRevision!==1)fail('unsupported_result');
 const r={version,scope,gameCode,gameId:'carnival-midway',modeCode,modeId:CM_MODES[modeCode-1],scoringRevision,performanceRevision,resultId,keyId,monitor,monitorId:String(monitor).padStart(2,'0'),completedAtSec,allowance:readUInt(),themeCode:readUInt(),seed:readUInt(),completionCode:readUInt(),elapsedMs:readUInt(),lastImpactMs:readUInt(),score:readUInt(),registeredImpacts:readUInt(),bestStreak:readUInt(),networkRevision:null,matchId:null,localSlot:null,participantCount:1,rosterStationIds:[]};
 if(array()!==3)fail();r.attractionCounts=Array.from({length:3},()=>{if(array()!==6)fail();return Array.from({length:6},readUInt)});
 const n=array();if(n!==0){if(n!==4)fail();r.matchId=id();r.networkRevision=readUInt();r.participantCount=array();if(!uint(r.participantCount,2,4))fail('unsupported_result');r.rosterStationIds=Array.from({length:r.participantCount},id);r.localSlot=readUInt()}
 if(pos!==payload.length)fail();if(!validCarnivalAggregate(r))fail('unsupported_result');return {receipt:r,payload,signature,payloadDigest:createHash('sha256').update(payload).digest('hex')};
}
export function carnivalMetrics(r){const {allowance,participantCount,themeCode,completionCode,elapsedMs,lastImpactMs,registeredImpacts,bestStreak,networkRevision,matchId,localSlot,attractionCounts}=r;const sum=i=>attractionCounts.reduce((n,x)=>n+x[i],0);const standardHits=sum(0),goldenHits=sum(1),canRehits=sum(2),missedImpacts=sum(3),indirectFalls=sum(4);return {allowance,participantCount,themeCode,completionCode,elapsedMs,lastImpactMs,registeredImpacts,successfulImpacts:standardHits+goldenHits+canRehits,missedImpacts,standardHits,goldenHits,canRehits,indirectFalls,duckClears:attractionCounts[0][5],canClears:attractionCounts[1][5],wheelClears:attractionCounts[2][5],bestStreak,networkRevision,matchId,localSlot,attractionCounts}}
export function verifyCarnivalReceipt(parsed,record){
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
  if(!verifySignature('sha256',Buffer.concat([CM_DOMAIN,payload]),{key,dsaEncoding:'ieee-p1363'},signature))return {ok:false,code:'invalid_signature'};
  return {ok:true,fingerprint};
 }catch{return {ok:false,code:'verification_unavailable'}}
}
