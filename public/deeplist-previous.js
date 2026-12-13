const panel = document.getElementById('previousPanel');
const tracks = document.getElementById('previousTracks');
const status = document.getElementById('previousStatus');
const share = document.getElementById('previousShare');
const shareStatus = document.getElementById('previousShareStatus');
const channel = document.getElementById('channelSelect');
const clock = new Intl.DateTimeFormat('en-IN', {
 timeZone:'Asia/Kolkata', day:'2-digit', month:'short', year:'numeric',
 hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
});
let generation=0, preference=null;
const prefEndpoint='/api/deeplist/previous-sharing';
const prefHeaders={'X-Deeplist-Action':'previous-sharing'};
async function json(path, options={}) {
 const res=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(4500),...options});
 if(!res.ok) throw Error('Request failed');
 return res.json();
}
async function loadPrevious() {
 const request=++generation;
 tracks.replaceChildren();
 if(!panel.open)return;
 const user=channel.value;
 const endpoint=user?'/api/deeplist/previous?user='+encodeURIComponent(user):'/api/deeplist/history';
 status.textContent='Loading shared history…';
 try{
  const data=await json(endpoint);
  if(request!==generation||!panel.open||user!==channel.value)return;
  if(data.sharing===false){status.textContent='This listener has not shared their history.';return;}
  status.textContent=data.tracks?.length?'Playback first detected · IST':'No plays to show yet.';
  for(const track of data.tracks??[]){
   const row=document.createElement('li');
   row.textContent=track.name+(track.artist?' · '+track.artist:'')+' · '+clock.format(new Date(track.played_at*1000))+' IST';
   tracks.append(row);
  }
 }catch{if(request===generation&&panel.open)status.textContent='History is unavailable. Close and reopen Previous to retry.';}
}
function showPreference(data) {
 preference=data;
 share.disabled=!data.paired||!data.repeat;
 share.textContent=data.sharing?'Stop sharing Previous':'Share my Previous history publicly';
 shareStatus.textContent=!data.paired?'Connect your player first.':!data.repeat?'Enable On Repeat sharing first.':data.sharing?'Previous is public.':'Previous is private.';
}
async function loadPreference(){
 try{showPreference(await json(prefEndpoint,{headers:prefHeaders}));}
 catch{share.disabled=true;shareStatus.textContent='Could not check sharing.';}
}
panel.addEventListener('toggle',()=>{loadPrevious();if(panel.open)loadPreference();});
document.addEventListener('deeplist-channel-changed',loadPrevious);
share.addEventListener('click',async()=>{
 if(!preference||share.disabled)return;
 share.disabled=true;
 try{
  const data=await json(prefEndpoint,{method:'POST',headers:{...prefHeaders,'Content-Type':'application/json'},body:JSON.stringify({enabled:!preference.sharing})});
  showPreference(data);
  await loadPrevious();
 }catch{await loadPreference();shareStatus.textContent='Sharing could not be updated. Check your connection and try again.';}
});
