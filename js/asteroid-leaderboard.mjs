// Public display only. No client-side scoring, sorting or identity lookup.
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validateBoard(d,size){
 if(![1,2].includes(size)||!d||d.schemaVersion!==2||d.verified!==true||d.gameId!=='asteroid-assault'||d.mode!=='survival'||d.difficulty!=='hard'||d.scoringRevision!==1||d.teamSize!==size||d.evidenceClass!==0||!Array.isArray(d.rows)||d.rows.length>50)throw Error('invalid_feed');
 return d.rows.map((r,i)=>{
  if(!r||r.rank!==i+1||!integer(r.teamScore,0,34500*size)||!integer(r.wavesCompleted,0,12)||![2,3].includes(r.outcomeCode)||!integer(r.finalShield,0,100)||!integer(r.elapsedMs,0,660000)||!Array.isArray(r.participants)||r.participants.length!==size||!r.participants.every(n=>typeof n==='string'&&/^[A-Za-z0-9][A-Za-z0-9 -]{1,15}$/.test(n)&&n===n.trim()))throw Error('invalid_row');
  return {rank:r.rank,teamScore:r.teamScore,wavesCompleted:r.wavesCompleted,outcomeCode:r.outcomeCode,finalShield:r.finalShield,elapsedMs:r.elapsedMs,participants:r.participants.slice()};
 });
}
export async function loadBoard(size,fetcher=fetch,signal){
 const response=await fetcher('/arcade/api/asteroid-verified-leaderboard?teamSize='+size+'&limit=50',{cache:'no-store',signal});
 if(response.status===503)return {state:'unavailable',rows:[]};
 if(!response.ok)throw Error('feed_error');
 const rows=validateBoard(await response.json(),size);
 return {state:rows.length?'ready':'empty',rows};
}
function renderRow(r){
 const li=document.createElement('li');li.className='aa-row';
 const rank=document.createElement('span');rank.className='aa-rank';rank.textContent='#'+r.rank;
 const middle=document.createElement('div'),name=document.createElement('div'),details=document.createElement('div');
 name.className='aa-name';name.textContent=r.participants.join(' & ');
 details.className='aa-details';details.textContent=r.wavesCompleted+' waves · '+(r.outcomeCode===2?'Completed':'Shield depleted')+' · Shield '+r.finalShield+'% · '+(r.elapsedMs/1000).toFixed(1)+' s';
 middle.append(name,details);const score=document.createElement('span');score.className='aa-score';score.textContent=r.teamScore.toLocaleString('en-US');li.append(rank,middle,score);return li;
}
if(typeof document!=='undefined'){
 const status=document.getElementById('aa-status'),results=document.getElementById('aa-results'),retry=document.getElementById('aa-retry'),buttons=[...document.querySelectorAll('[data-size]')];
 let size=1,request=0,controller;
 async function refresh(){
  const id=++request;controller?.abort();controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  results.replaceChildren();retry.hidden=true;status.textContent='Loading rankings…';
  for(const button of buttons)button.setAttribute('aria-pressed',String(Number(button.dataset.size)===size));
  try{const board=await loadBoard(size,fetch,controller.signal);if(id!==request)return;
   if(board.state==='unavailable'){status.textContent='Leaderboard currently unavailable.';retry.hidden=false;}
   else if(board.state==='empty')status.textContent='No verified scores yet.';
   else{status.textContent='';results.replaceChildren(...board.rows.map(renderRow));}
  }catch{if(id===request){status.textContent='Unable to load rankings. Please try again.';retry.hidden=false;}}
  finally{clearTimeout(timer);}
 }
 for(const button of buttons)button.addEventListener('click',()=>{size=Number(button.dataset.size);refresh();});
 retry.addEventListener('click',refresh);refresh();
}
