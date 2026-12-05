(()=>{
'use strict';
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n};
async function request(path){if(path==='/api/deeplist/on-repeat'&&window.worldPublicJSON)return window.worldPublicJSON(path);const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error();return r.json()}
const memoryDay=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
function museumDate(raw){
 const iso=typeof raw==='string'?raw.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:$|[T ])/i)?.[1]:null;
 if(!iso)return null;
 const date=new Date(iso+'T00:00:00Z');
 if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==iso)return null;
 const time=node('time','midnight-date',memoryDay.format(date));
 time.dateTime=iso;
 return time;
}
async function moments(){
 const box=document.getElementById('homeMemories');if(!box)return;
 try{
  const data=await request('/api/memories');
  const photos=(data.memories||[]).filter(m=>/^[A-Za-z0-9_-]+$/.test(m.id)).slice(0,6);
  if(!photos.length){
   box.replaceChildren(node('p','world-note','The wall is waiting for its first moment. Come back for a little more of my world.'));
   return;
  }
  const frames=document.createDocumentFragment();
  for(const [i,m] of photos.entries()){
   const figure=node('figure','public-memory');
   const link=node('a','midnight-frame');
   const img=node('img');
   const caption=node('figcaption');
   const title=typeof m.caption==='string'&&m.caption.trim()?m.caption.trim():'A little moment, kept.';
   const index=node('span','midnight-number',String(i+1).padStart(2,'0'));
   index.setAttribute('aria-hidden','true');
   link.href='/memories';img.src='/api/memories/'+encodeURIComponent(m.id)+'/image';img.alt='';
   img.loading=i===0?'eager':'lazy';img.decoding='async';
   img.addEventListener('error',()=>{img.hidden=true;figure.classList.add('midnight-no-image')},{once:true});
   caption.id='midnight-caption-'+i;
   caption.append(node('span','midnight-title',title));
   const time=museumDate(m.memory_date)||museumDate(m.created_at);
   if(time)caption.append(time);
   link.setAttribute('aria-labelledby',caption.id);
   link.append(img,index,node('span','midnight-open','↗\uFE0E'));link.lastChild.setAttribute('aria-hidden','true');
   figure.append(link,caption);frames.append(figure);
  }
  box.replaceChildren(frames);
 }catch{
  box.replaceChildren(node('p','world-note','Photos are taking a moment.'));
  const retry=node('button','world-button','Try again');
  retry.type='button';retry.onclick=()=>{retry.disabled=true;moments()};box.append(retry);
 }
}
async function playlist(){const box=document.getElementById('publicPlaylist');if(!box)return;try{const data=await request('/api/deeplist/on-repeat');box.replaceChildren();if(!data.tracks?.length){box.append(node('p','','This week’s playlist will grow as Deepak listens.'));return}const list=node('ol');for(const t of data.tracks.slice(0,8)){const li=node('li');let href;try{const u=new URL(t.url);if(u.protocol==='https:')href=u.href}catch{}const a=node(href?'a':'span');if(href){a.href=href;a.target='_blank';a.rel='noopener noreferrer'}a.append(node('strong','',t.name),node('span','',t.artist));li.append(a);list.append(li)}box.append(list)}catch{box.replaceChildren(node('p','','This week’s tracks are taking a moment. Open On repeat below to try again.'))}}
const gallery=document.getElementById('homeMemories');if(gallery&&'IntersectionObserver' in window){const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();moments()}},{rootMargin:'300px'});observer.observe(gallery)}else moments();if(window.worldWhenNear)window.worldWhenNear(document.getElementById('publicPlaylist'),playlist);else playlist();
// Include the public homepage video in the same one-player rule.
document.addEventListener('play',event=>{if(!event.target.matches?.('audio,video'))return;document.querySelectorAll('audio,video').forEach(media=>{if(media!==event.target&&!media.paused)media.pause()})},true);
})();
