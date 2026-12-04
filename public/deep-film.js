(() => {
 'use strict';
 const el=id=>document.getElementById(id),film=el('dwFilm');
 if(!film)return;
 const screen=film.querySelector('.dw-screen'), intro=film.querySelector('.dw-intro'), track=el('dwTrack');
 const audio=el('aditiAudio'), host=el('aditiVisual'), play=el('dwPlay'), live=el('dwCueLive');
 const reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const clamp=x=>Math.max(0,Math.min(1,x));
 const unit=(x,a,b)=>clamp((x-a)/(b-a));
 const smooth=(x,a,b)=>{const u=unit(x,a,b);return u*u*(3-2*u);};
 const mix=(a,b,t)=>a+(b-a)*t;
 const css=(key,n)=>film.style.setProperty(key,n);
 const title=['BLUE HOUR','THE RECORD','THE WORDS','COMMON ROOM'];
 let geometry=0, stickyTop=0, sceneDirty=true, frame=0, inView=true, currentGroup=-1, p=-1, previousCue=-2, previousWord=-2, lastTime=-1, previousActive=-1;
 let previouslyPlaying=false;
 let audioButton=null;
 function useMotion(){
  film.classList.toggle('dw-motion',!reduce.matches);
  if(reduce.matches){intro.inert=false;track.inert=false;track.style.removeProperty('visibility');film.removeAttribute('style');}
  p=-1;schedule();
 }
 function setChapters(v){
  const move=smooth(v,0,.37), record=smooth(v,.12,.37), split=smooth(v,.43,.70), seam=smooth(v,.70,.98);
  const introAmt=1-smooth(v,.05,.26), trackAmt=smooth(v,.23,.38)*(1-smooth(v,.79,.94));
  const lyricAmt=smooth(v,.54,.71)*(1-smooth(v,.76,.91));
  const wide=film.clientWidth>660;
  css('--p',v.toFixed(4));
  css('--sky',(1-.78*record-.22*seam).toFixed(3));
  css('--sun',(1-record).toFixed(3));css('--vinyl',(record*(1-split)).toFixed(3));css('--line',(split*(1-seam*.76)).toFixed(3));
  css('--ox',mix(wide?37:23,wide?18:2,move)+(wide?0:-3*split)+'%');css('--oy',mix(wide?-25:-30,wide?-8:-18,move)+'%');
  css('--s',(mix(.58,1.02,move)+split*.25).toFixed(3));css('--rot',(v*315).toFixed(2)+'deg');
  css('--flat',mix(1,.002,split).toFixed(5));css('--spread',mix(0,wide?23:17,split)*(1-seam*.92)+'px');
  css('--label',(record*(1-split)).toFixed(3));css('--intro',introAmt.toFixed(3));css('--track',trackAmt.toFixed(3));
  css('--ly',lyricAmt.toFixed(3));css('--room',seam.toFixed(3));css('--seam',seam.toFixed(3));
  intro.inert=introAmt<.33;track.inert=trackAmt<.33;track.style.visibility=trackAmt<.01?'hidden':'visible';
  const group=v<.22?0:v<.5?1:v<.79?2:3;
  if(group!==currentGroup){currentGroup=group;el('dwScene').textContent='0'+(group+1)+' / 04';el('dwChapter').textContent=title[group];}
 }
 function timestamp(s){return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');}
 function showLyric(){
  const cue=host?.deepWorldCueSheet, t=audio?.currentTime||0;
  if(Math.floor(t)!==lastTime){lastTime=Math.floor(t);el('dwTime').textContent=timestamp(t)+' / '+timestamp(audio?.duration||35);}
  if(!cue){if(previousCue!==-1){previousCue=-1;live.textContent='A song, a little closer.';}return;}
  if(!previouslyPlaying&&!t){
   if(previousCue!==-1){previousCue=-1;el('dwCuePrev').textContent='';live.textContent='A song, a little closer.';el('dwCueNext').textContent='Tap play when the record comes into view.';}
   return;
  }
  let i=0;for(let k=1;k<cue.lines.length&&t>=cue.lines[k][0];k++)i=k;
  const marks=cue.wordTimes[i]||[];
  let word=-1;for(let k=0;k<marks.length&&t>=marks[k];k++)word=k;
  if(i!==previousCue){
   previousCue=i;previousWord=-2;live.replaceChildren();
   el('dwCuePrev').textContent=cue.lines[i-1]?.[1]||'';
   el('dwCueNext').textContent=cue.lines[i+1]?.[1]||'';
   cue.lines[i][1].split(/\s+/u).forEach((text,j)=>{
    if(j)live.append(' ');
    const b=document.createElement('span');b.textContent=text;live.append(b);
   });
  }
  if(word!==previousWord){
   if(previousActive>=0)live.children[previousActive]?.classList.remove('dw-hot');
   if(word>=0)live.children[word]?.classList.add('dw-hot');
   previousActive=word;previousWord=word;
  }
 }
 function update(){
  frame=0;
  if(!reduce.matches&&inView&&sceneDirty){
   sceneDirty=false;
   const next=unit(stickyTop-film.getBoundingClientRect().top,0,geometry);
   if(Math.abs(next-p)>.0004){p=next;setChapters(p);}
  }
  if(inView||reduce.matches)showLyric();
  if(inView&&audio&&!audio.paused&&!document.hidden)schedule();
 }
 function schedule(){if(!frame&&!document.hidden)frame=requestAnimationFrame(update);}
 function requestScene(){sceneDirty=true;schedule();}
 function measure(){geometry=Math.max(1,film.getBoundingClientRect().height-screen.offsetHeight);stickyTop=parseFloat(getComputedStyle(screen).top)||0;p=-1;requestScene();}
 function syncControls(){
  const playing=!!audio&&!audio.paused&&!audio.ended;
  if(playing)previouslyPlaying=true;
  play.textContent=playing?'❚❚ Pause':'▶ Play track';schedule();
 }
 window.addEventListener('scroll',requestScene,{passive:true});
 new ResizeObserver(measure).observe(film);
 new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;requestScene();},{rootMargin:'100px'}).observe(screen);
 reduce.addEventListener?.('change',()=>{useMotion();measure();});
 document.addEventListener('visibilitychange',schedule);
 function ready(){
  audioButton=host?.shadowRoot?.getElementById('play');
  if(audio&&audioButton){
   play.hidden=false;
   play.addEventListener('click',()=>{audioButton.click();schedule();});
   for(const evt of ['play','pause','ended','loadedmetadata','seeked'])audio.addEventListener(evt,syncControls);
   audio.addEventListener('error',()=>{play.hidden=true;});
  }
  showLyric();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
 useMotion();measure();
})();