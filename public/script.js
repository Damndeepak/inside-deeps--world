(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'insideDeepWorldTheme';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  const compact = matchMedia('(max-width: 700px), (hover: none) and (pointer: coarse)');
  const currentlyDark = () => root.dataset.daybreakTheme === 'dark';
  const apply = (dark) => { root.dataset.daybreakTheme = dark ? 'dark' : 'daylight'; };
  try { apply(localStorage.getItem(key) !== 'daylight'); } catch { apply(true); }

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('dbTheme');
    const tint = document.querySelector('meta[name="theme-color"]');
    function sync() {
      const dark = currentlyDark();
      button.setAttribute('aria-pressed', String(dark));
      button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
      tint?.setAttribute('content', dark ? '#050508' : '#eeecf2');
    }
    sync();
    button.hidden = false;
    button.addEventListener('click', () => {
      const change = () => {
        apply(!currentlyDark());
        sync();
        try { localStorage.setItem(key, root.dataset.daybreakTheme); } catch {}
      };
      if (typeof document.startViewTransition === 'function' && !motion.matches) {
        document.startViewTransition(change);
      } else change();
    });

    const ease = 'cubic-bezier(.18,.75,.23,1)';
    const show = (el, shift, delay=0, fade=.66) => {
      if (!el?.animate || motion.matches || document.hidden) return;
      el.animate([{translate:'0 '+shift+'px',opacity:fade},{translate:'0 0',opacity:1}],
        {duration:590,delay,easing:ease,fill:'backwards'});
    };
    const opener = document.querySelector('.db-hero');
    opener?.querySelectorAll('.db-overline, h1, .db-lede, .db-actions, .db-hero-foot').forEach((node,i)=>show(node,17,i*82,.35));
    const updateHero = visible => root.classList.toggle('db-hero-out-of-view', !visible);
    const readHero = () => {
      const box = opener?.getBoundingClientRect();
      updateHero(Boolean(box && box.bottom > 0 && box.top < innerHeight));
    };
    readHero();
    if ('IntersectionObserver' in window) {
      if (opener) new IntersectionObserver(([entry]) => {
        updateHero(entry.isIntersecting && entry.intersectionRatio > 0);
      }, {threshold:[0,.01]}).observe(opener);
      const entrance = new IntersectionObserver((entries) => {
        for (const {isIntersecting,target} of entries) if (isIntersecting) {
          entrance.unobserve(target); show(target,12);
        }
      },{threshold:.08});
      document.querySelectorAll('.deep-socials,.deep-section-intro,#memoryFilm,#homeMusicTitle,.deep-footer').forEach(el=>entrance.observe(el));
      const gallery=document.getElementById('homeMemories');
      const photos=()=>gallery?.querySelectorAll('.public-memory:not([data-daybreak-seen])').forEach(el=>{
        el.dataset.daybreakSeen='';entrance.observe(el);
      });
      if(gallery){photos();new MutationObserver(photos).observe(gallery,{childList:true});}
      const now=document.getElementById('lfm');
      if(now)new IntersectionObserver(([entry])=>now.classList.toggle('db-in-view',entry.isIntersecting)).observe(now);
    }

    const drift=document.querySelector('.db-drift');
    const station=document.getElementById('groundControl');
    const soften=x=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};
    let planetPassed=-1,stationArrived=-1,lastOffset;
    let active=null, bounds=null, pointerX=0,pointerY=0, ticket=0;
    const reset=()=>{
      active?.style.removeProperty('--db-rx');
      active?.style.removeProperty('--db-ry');
      active=null;bounds=null;
    };
    const draw=()=>{
      ticket=0;
      if(document.hidden||motion.matches)return;
      if (!('IntersectionObserver' in window)) readHero();
      if(compact.matches)return;
      if(opener&&station){
        const viewport=document.documentElement.clientHeight;
        const hero=opener.getBoundingClientRect();
        const dock=station.getBoundingClientRect();
        const passed=Math.round(100*soften((viewport*.7-hero.bottom)/(viewport*.65)));
        const arrived=Math.round(100*soften((viewport*.96-dock.top)/(viewport*.43)));
        if(planetPassed!==passed){opener.style.setProperty('--orbit-out',passed/100);planetPassed=passed;}
        if(stationArrived!==arrived){station.style.setProperty('--dock-in',arrived/100);stationArrived=arrived;}
      }
      const offset=-Math.round(Math.min(84,Math.max(0,scrollY*.075)));
      if(lastOffset!==offset){drift?.style.setProperty('--db-offset',offset+'px');lastOffset=offset;}
      if(active&&bounds?.width&&bounds?.height){
        const clamp=x=>Math.min(1,Math.max(-1,x));
        active.style.setProperty('--db-rx',(clamp((pointerX-bounds.left)/bounds.width*2-1)*3.5).toFixed(2)+'deg');
        active.style.setProperty('--db-ry',(clamp((pointerY-bounds.top)/bounds.height*2-1)*-3).toFixed(2)+'deg');
      }
    };
    const request=()=>{
      if(!ticket&&!motion.matches&&!document.hidden&&(!compact.matches||!('IntersectionObserver' in window)))ticket=requestAnimationFrame(draw);
    };
    const canTilt='.corner-card,.media-entry-card,.song-player,.public-video-player';
    document.querySelectorAll(canTilt).forEach(el=>{
      el.classList.add('db-tilt');
      const gloss=document.createElement('span');gloss.className='db-gloss';gloss.setAttribute('aria-hidden','true');el.append(gloss);
    });
    document.addEventListener('pointermove',event=>{
      if(event.pointerType!=='mouse'||motion.matches||!hover.matches)return;
      const card=event.target.closest?.('.db-tilt')||null;
      if(card!==active){reset();active=card;bounds=card?.getBoundingClientRect()||null;}
      pointerX=event.clientX;pointerY=event.clientY;request();
    },{passive:true});
    root.addEventListener('pointerleave',reset);
    addEventListener('blur',reset);
    addEventListener('scroll',()=>{reset();request()},{passive:true});
    addEventListener('resize',()=>{reset();request()},{passive:true});
    const manage=()=>{
      root.classList.toggle('db-paused',document.hidden||motion.matches);
      if(document.hidden||motion.matches){reset();cancelAnimationFrame(ticket);ticket=0;}
      else request();
    };
    document.addEventListener('visibilitychange',manage);
    motion.addEventListener('change',manage);
    hover.addEventListener('change',reset);
    compact.addEventListener('change',()=>{reset();request();});
    manage();
  });
})();

// Snow travels through a continuous wind field. Particles reuse two tiny sprite sheets.
document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const canvas=document.querySelector('.holiday-snow');
  const ctx=canvas?.getContext('2d',{alpha:true});
  if(!ctx)return;

  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  const root=document.documentElement;
  const smallScreen=matchMedia('(max-width: 700px), (hover: none) and (pointer: coarse)');
  const hero=document.querySelector('.db-hero');
  const composer=document.getElementById('cxForm');
  const planet=document.querySelector('.db-hero .db-disc');
  const spread=(min,max)=>min+Math.random()*(max-min);
  const TWO_PI=Math.PI*2;
  const RANGE=[.8,1.45,2.3,3.15,4.1,5.2];
  let width=0,height=0,scale=1,frame=0,previous=0,sim=0;
  let wind=17,targetWind=17,gustAt=1.8,flakes=[],keepOut=null,heroBounds=null,planetShade=null,dirty=true;
  let compact=smallScreen.matches;
  let fpsStep=compact?47:22;
  const makeAtlas=(hue,edge)=>{
    const atlas=document.createElement('canvas');
    const side=20;atlas.width=side*RANGE.length;atlas.height=side;
    const pen=atlas.getContext('2d');
    if(!pen)return null;
    RANGE.forEach((radius,i)=>{
      const x=i*side+side/2,y=side/2;
      const diffuse=pen.createRadialGradient(x,y,radius*.24,x,y,radius*1.62);
      diffuse.addColorStop(0,hue);diffuse.addColorStop(.54,hue);diffuse.addColorStop(.68,edge);diffuse.addColorStop(1,'transparent');
      pen.fillStyle=diffuse;pen.fillRect(i*side,0,side,side);
    });
    return atlas;
  };
  const bright=makeAtlas('#f5fcff','#bacfffb0');
  const shade=makeAtlas('#fff','#7698dcad');
  if(!bright||!shade)return;

  const makeFlake=(inside)=>{
    const n=Math.random(), depth=n*n;
    return {
      x:spread(-24,width+24),y:inside?spread(-30,height):-20,
      depth,fall:17+depth*70+spread(-4,7),
      phase:spread(0,TWO_PI),frequency:spread(.58,1.8),
      follow:spread(.85,1.16),size:Math.min(5,Math.floor(depth*5.65)),
      opacity:spread(.34,.64)+depth*.18,
    };
  };
  function resize(){
    const nextCompact=smallScreen.matches;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const dpr=Math.min(nextCompact ? .8 : 1.25,devicePixelRatio||1);
    if(!w||!h||(w===width&&h===height&&dpr===scale&&compact===nextCompact))return;
    compact=nextCompact;fpsStep=compact?47:22;width=w;height=h;scale=dpr;
    canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    const count=compact?Math.max(17,Math.min(25,Math.round(width*height/14200))):Math.max(57,Math.min(118,Math.round(width*height/10500)));
    flakes=Array.from({length:count},()=>makeFlake(true));
    dirty=true;
  }
  const sleeping=()=>quiet.matches||document.hidden||(smallScreen.matches&&(!hero||root.classList.contains('db-hero-out-of-view')));
  function draw(now){
    frame=0;
    if(sleeping()){stop();return;}
    if(previous&&now-previous<fpsStep-1){frame=requestAnimationFrame(draw);return;}
    const dt=previous?Math.min((now-previous)/1000,.06):1/60;
    previous=now;sim+=dt;
    if(sim>=gustAt){
      targetWind=spread(-33,38)+(Math.random()<.19?18:0);
      gustAt=sim+spread(2.9,6.7);
    }
    wind+=(targetWind-wind)*(1-Math.exp(-dt*.85));
    if(dirty){
      heroBounds=compact?hero?.getBoundingClientRect():null;
      keepOut=compact?null:composer?.getBoundingClientRect()||null;
      const orb=planet?.getBoundingClientRect();
      planetShade=orb&&orb.bottom>0&&orb.top<height&&orb.width>0&&orb.height>0?
        {x:orb.left+orb.width*.5,y:orb.top+orb.height*.5,rx:orb.width*.58,ry:orb.height*.58}:null;
      dirty=false;
    }
    ctx.clearRect(0,0,width,height);
    const atlas=document.documentElement.dataset.daybreakTheme==='dark'?bright:shade;
    for(let i=0;i<flakes.length;i++){
      let p=flakes[i];
      // One shared gust; depth, eddies, and the flake’s tumble vary the response.
      const eddy=13*Math.sin(p.y*.003+sim*.58)+7*Math.sin(p.x*.005+sim*.47);
      const flutter=Math.sin(sim*p.frequency+p.phase)*(5+12*p.depth);
      p.x+=(wind*p.follow+eddy+flutter)*dt;
      p.y+=(p.fall+Math.sin(sim*.8+p.phase)*3)*dt;
      if(p.x < -24)p.x=width+23;else if(p.x>width+24)p.x=-23;
      if(p.y>height+24){flakes[i]=makeFlake(false);continue;}
      if(heroBounds&&(p.x<heroBounds.left-5||p.x>heroBounds.right+5||p.y<heroBounds.top-5||p.y>heroBounds.bottom+5))continue;
      if(keepOut&&p.y>keepOut.top-14&&p.y<keepOut.bottom+8&&p.x>keepOut.left-6&&p.x<keepOut.right+6)continue;
      // Tone down flakes across the brightest area of the opening shot.
      let dim=1;
      if(planetShade){
        const dx=(p.x-planetShade.x)/planetShade.rx,dy=(p.y-planetShade.y)/planetShade.ry;
        dim-=.63*Math.max(0,1-dx*dx-dy*dy);
      }
      ctx.globalAlpha=p.opacity*dim;
      ctx.drawImage(atlas,p.size*20,0,20,20,p.x-10,p.y-10,20,20);
    }
    ctx.globalAlpha=1;
    frame=requestAnimationFrame(draw);
  }
  function stop(){
    cancelAnimationFrame(frame);frame=0;previous=0;
    if(width&&height&&canvas.dataset.snowRunning!=='false')ctx.clearRect(0,0,width,height);
    canvas.dataset.snowRunning='false';
  }
  function reconcile(){
    if(sleeping()){stop();return;}
    if(!frame){resize();dirty=true;canvas.dataset.snowRunning='true';frame=requestAnimationFrame(draw);}
  }
  addEventListener('resize',()=>{if(!sleeping())resize();},{passive:true});
  addEventListener('scroll',()=>{dirty=true;},{passive:true});
  if(composer&&'ResizeObserver'in window)new ResizeObserver(()=>{dirty=true;}).observe(composer);
  document.addEventListener('visibilitychange',reconcile);
  quiet.addEventListener('change',reconcile);
  smallScreen.addEventListener('change',()=>{if(!sleeping())resize();reconcile();});
  // React to the hero observer without another geometry read on every scroll event.
  if ('MutationObserver' in window) {
    let out=root.classList.contains('db-hero-out-of-view');
    new MutationObserver(()=>{
      const next=root.classList.contains('db-hero-out-of-view');
      if(next!==out){out=next;reconcile();}
    }).observe(root,{attributes:true,attributeFilter:['class']});
  }
  reconcile();
},{once:true});
