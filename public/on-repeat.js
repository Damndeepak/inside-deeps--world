(() => {
 'use strict';
 const byId=id=>document.getElementById(id);
 const select=byId('repeatPlayer'),tracks=byId('repeatTracks'),status=byId('repeatStatus'),retry=byId('repeatRetry'),
  rosterStatus=byId('repeatRosterStatus'),settings=byId('repeatSettings'),share=byId('repeatShare'),
  shareStatus=byId('repeatShareStatus'),connect=byId('repeatConnect');
 const playerID=value=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value||'');
 const preferenceHeaders={'X-Deeplist-Action':'on-repeat-sharing'};
 let current,preference,settingsLoaded=false;
 async function json(path,options={}){
  const response=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(15000),...options});
  if(!response.ok)throw new Error('Request failed');
  return response.json();
 }
 function node(tag,cls,value){
  const el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;
 }
 function allowedURL(raw,hosts){
  try{const url=new URL(raw);return url.protocol==='https:'&&hosts.includes(url.hostname)?url.href:null}catch{return null}
 }
 function row(t,i){
  const li=node('li'),href=allowedURL(t.url,['www.youtube.com']);
  const entry=node(href?'a':'div','track');
  if(href){entry.href=href;entry.target='_blank';entry.rel='noopener noreferrer'}
  const info=node('span','track-info');info.append(node('strong','',t.name||'Untitled track'),node('small','',t.artist||'Unknown artist'));
  const art=allowedURL(t.image,['i.ytimg.com']);const picture=node(art?'img':'span','track-picture');
  if(art){picture.src=art;picture.alt='';picture.loading='lazy';picture.decoding='async';picture.referrerPolicy='no-referrer'}
  const count=Number(t.plays)||0;
  entry.append(node('span','track-number',String(i+1).padStart(2,'0')),picture,info,node('span','track-count',count+(count===1?' play':' plays')));li.append(entry);
  return li;
 }
 async function chart(channel){
  current?.abort();const active=new AbortController();current=active;
  retry.hidden=true;tracks.replaceChildren();
  tracks.setAttribute('aria-busy','true');status.textContent='Finding this week’s tracks…';
  try{
   const path='/api/deeplist/on-repeat'+(channel==='owner'?'':'?user='+encodeURIComponent(channel));
   const data=await json(path,{signal:AbortSignal.any([active.signal,AbortSignal.timeout(13000)])});
   if(current!==active)return;
   (data.tracks||[]).slice(0,15).forEach((t,i)=>tracks.append(row(t,i)));
   if(tracks.children.length)status.textContent='';
   else status.textContent=data.sharing===false?'This listener isn’t sharing their weekly On Repeat.':'No eligible shared plays have been recorded this week yet.';
  }catch{
   if(current!==active)return;
   status.textContent='On Repeat is unavailable right now.';retry.hidden=false;
  }finally{if(current===active)tracks.removeAttribute('aria-busy')}
 }
 function setSelection(value){
  if(![...select.options].some(o=>o.value===value)){
   if(!playerID(value))value='owner';
   else select.add(new Option('Selected listener',value));
  }
  select.value=value;
  chart(value);
 }
 const queryPlayer=()=>new URL(location.href).searchParams.get('user')||'owner';
 select.onchange=()=>{
  const url=new URL(location.href),channel=select.value;
  if(channel==='owner')url.searchParams.delete('user');else url.searchParams.set('user',channel);
  history.replaceState(null,'',url);chart(channel);
 };
 retry.onclick=()=>chart(select.value);
 addEventListener('popstate',()=>setSelection(queryPlayer()));
 setSelection(queryPlayer());
 json('/api/deeplist/listeners').then(data=>{
  const chosen=select.value;select.options[0].textContent=data.owner?.label||'Deep';
  for(const listener of (data.listeners||[])){
   if(!playerID(listener.channel))continue;
   const name=listener.badge==='queen'?'Deeptea':listener.label||'Listener';
   const existing=[...select.options].find(o=>o.value===listener.channel);
   if(existing)existing.textContent=name;else select.add(new Option(name,listener.channel));
  }
  select.value=chosen;
 }).catch(()=>{rosterStatus.hidden=false;rosterStatus.textContent='Other listeners could not be loaded. Refresh to try again.'});
 function showSharing(state){
  preference=state;share.hidden=!state.paired;connect.hidden=state.paired;
  share.textContent=state.sharing?'Turn off and remove my list':'Share my On Repeat';
  shareStatus.textContent=!state.paired?'Connect your Deeplist from this browser to change sharing.':state.sharing?'Your On Repeat sharing is on.':'Your On Repeat sharing is off.';
 }
 async function readSharing(){
  settingsLoaded=true;shareStatus.textContent='Checking your sharing preference…';
  try{showSharing(await json('/api/deeplist/on-repeat-sharing',{headers:preferenceHeaders}));}
  catch{settingsLoaded=false;shareStatus.textContent='Could not check sharing. Close and reopen this section to try again.'}
 }
 settings.addEventListener('toggle',()=>{if(settings.open&&!settingsLoaded)readSharing()});
 share.onclick=async()=>{
  if(!preference?.paired)return;
  const enabled=!preference.sharing;
  if(!enabled&&!confirm('Turn off On Repeat and delete your current weekly list?'))return;
  share.disabled=true;
  try{
   showSharing(await json('/api/deeplist/on-repeat-sharing',{method:'POST',headers:{...preferenceHeaders,'Content-Type':'application/json'},body:JSON.stringify({enabled})}));
   if(select.value===preference.channel)chart(select.value);
  }catch{shareStatus.textContent='Could not save sharing. Please try again.'}
  finally{share.disabled=false}
 };
})();
