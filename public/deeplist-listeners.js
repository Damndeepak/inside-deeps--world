import {identityColor,identityLabel} from './chat-identity.js';
(()=>{
const box=document.getElementById('deeplistListeners');if(!box)return;let timer,loading=false,expiryTimers=[],failures=0;
const cards=new Map();let hasLive=false;
const royalBadge = badge => badge === 'king' || badge === 'queen' ? badge : '';
const crown = badge => badge === 'king' ? '♚ K' : badge === 'queen' ? '♛ Q' : '';
function clearExpiries(){expiryTimers.forEach(clearTimeout);expiryTimers=[];}
async function load(){
 clearTimeout(timer);if(document.hidden||loading)return;loading=true;const pollStarted=performance.now();
 try{
  const started=performance.now(),r=await fetch('/api/deeplist/listeners',{cache:'no-store',signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error();const d=await r.json();
  hasLive=(d.listeners||[]).some(visitor=>visitor.live);
  const owner=document.getElementById('lfm')?.closest?.('.chalk-live-wrap');if(owner){owner.style.order='-1';owner.setAttribute?.('data-royal-player',royalBadge(d.owner?.badge));}
  const mainBadge=document.getElementById('deeplistOwnerBadge');
  if(mainBadge){mainBadge.textContent=crown(d.owner?.badge);mainBadge.hidden=!mainBadge.textContent;}
  const queenSlot=document.getElementById('deeplistQueenSlot');
  const queen=(d.listeners||[]).find(visitor=>visitor.badge==='queen');
  if(queenSlot)queenSlot.hidden=!queen;
  const count=document.getElementById('deeplistConnectionCount');if(count)count.textContent=Number.isInteger(d.totalConnected)?d.totalConnected+' music connections recorded':'';
  clearExpiries();
  const wanted=new Set((d.listeners||[]).map(v=>v.channel));
  for(const [channel,card] of cards)if(!wanted.has(channel)){card.remove();cards.delete(channel)}
  if(!queen||(d.listeners||[]).some(visitor=>visitor!==queen))box.querySelector('.listener-empty-note')?.remove();
  if(!cards.size&&d.listeners?.length)box.replaceChildren();
  if(!d.listeners?.length){const message='No other listeners are sharing right now. Connect your Deeplist to join.';if(box.textContent!==message){const empty=document.createElement('p');empty.className='world-note';empty.textContent=message;box.replaceChildren(empty);}}
  let index=0;
  const isPlaying = visitor => visitor.live === true && visitor.playing === true &&
    (d.serverNow ?? Date.now()) - visitor.lastPlayedAt < 15000;
  const listeners = [...(d.listeners || [])].sort((a,b) =>
    Number(Boolean(royalBadge(b.badge))) - Number(Boolean(royalBadge(a.badge))) ||
    Number(isPlaying(b)) - Number(isPlaying(a)));
  for(const visitor of listeners){
   let card=cards.get(visitor.channel);
   if(!card){
   card=document.createElement('a');card.className='world-track deeplist-listener-card';card.href='/deeplist.html?user='+encodeURIComponent(visitor.channel);
   const cover=document.createElement('div');cover.className='deeplist-listener-cover';cover.textContent='d.';
   const info=document.createElement('div');info.className='deeplist-listener-info';const name=document.createElement('strong'),song=document.createElement('span'),status=document.createElement('small');
   const graph=document.createElement('div');graph.className='frequency-bars';graph.setAttribute?.('aria-hidden','true');for(let i=0;i<12;i++){const bar=document.createElement('i');bar.style.cssText='--n:'+i;graph.append(bar)}info.append(name,song,status,graph);card.append(cover,info);card._parts={cover,name,song,status};cards.set(visitor.channel,card);
   }
   const {cover,name,song,status}=card._parts;
   if(card._coverId!==visitor.id){
    card._coverId=visitor.id;cover.textContent='d.';
    if(/^[A-Za-z0-9_-]{11}$/.test(visitor.id||'')){const img=document.createElement('img');img.src='https://i.ytimg.com/vi/'+visitor.id+'/hqdefault.jpg';img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>{cover.textContent='d.'};cover.replaceChildren(img)}
   }
   const label=identityLabel(visitor===queen?'Deeptea':visitor.label,visitor.symbol),track=visitor.title+' · '+visitor.artist;
   const icon=crown(visitor.badge),badge=icon?'  '+icon:'';
   card.setAttribute?.('data-royal-player',royalBadge(visitor.badge));
   if(name.textContent!==label+badge)name.textContent=label+badge;
   name.style.color=visitor.color?identityColor(visitor.color):'';
   if(song.textContent!==track)song.textContent=track;
   const lastShared='Last shared · '+new Date(visitor.lastPlayedAt).toLocaleDateString();
   const remaining=15000-Math.max(0,(d.serverNow??Date.now())-visitor.lastPlayedAt)-(performance.now()-started);
   const live=visitor.live===true&&remaining>0;
   card.className='world-track deeplist-listener-card'+(live&&visitor.playing===true?' is-playing':'');
   name.className=live&&visitor.playing===true?'deeplist-live-indicator':'';
   status.textContent=live?(visitor.playing?'Live · open synced lyrics':'Paused · open synced lyrics'):lastShared;
   if(live)expiryTimers.push(setTimeout(()=>{name.className='';card.className='world-track deeplist-listener-card';status.textContent=lastShared;},remaining));
   if(visitor===queen&&queenSlot){
    if(queenSlot.firstElementChild!==card)queenSlot.replaceChildren(card);
   }else{
    if(box.children[index]!==card)box.insertBefore(card,box.children[index]||null);
    index++;
   }
  }
  if(queen&&index===0&&!box.querySelector('.listener-empty-note')){
   const note=document.createElement('p');note.className='world-note listener-empty-note';note.textContent='No other listeners are sharing right now.';
   box.replaceChildren(note);
  }
 failures=0;
 }catch{failures++;if(!cards.size){const message='Connected listeners are unavailable right now.';if(box.textContent!==message)box.textContent=message;}}
 finally{loading=false;}
 timer=setTimeout(()=>{if((window.worldIsVisible||(()=>!document.hidden))(box.closest('section')))load();else timer=setTimeout(()=>{if((window.worldIsVisible||(()=>!document.hidden))(box.closest('section')))load()},15000);},failures?Math.min(10000,1000*2**(failures-1)):Math.max(250,(window.worldPollDelay?.(hasLive?1500:10000,5000)??(hasLive?1500:10000))-(performance.now()-pollStarted)));
}
box.closest('section').addEventListener?.('world-visible',load);
document.addEventListener('visibilitychange',()=>{if(document.hidden){for(const card of cards.values())card.className='world-track deeplist-listener-card';clearTimeout(timer);box.querySelectorAll('.deeplist-live-indicator').forEach(node=>node.classList.remove('deeplist-live-indicator'));}else load();});document.addEventListener('deeplist-identity-updated',load);
  load();
})();
