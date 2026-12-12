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

  // Work on the existing artwork only. No layer above links and no scroll driver.
  function animateHero(hero) {
    const find = selector => hero.querySelector(selector);
    const art = find('.db-visual'), disc = find('.db-disc'), ring = find('.db-orbit');
    if (!art || !disc || !ring || !art.animate) return false;
    const axis = find('.db-axis'), light = find('.db-halo'), sheen = find('.orbitpass-glint');
    const inner = find('.db-disc i'), outer = find('.db-disc i:nth-of-type(2)');
    const stars = [find('.db-star-a'), find('.db-star-b')];
    const first = find('.db-first'), world = find('.db-world'), flash = find('.db-title-shine');
    // The specular sweep must stay inside the same circular silhouette,
    // including on browsers flattening the blended texture to a rectangle.
    if (sheen) {
      const aperture = document.createElement('span');
      aperture.className = 'db-glint-window';
      sheen.replaceWith(aperture);
      aperture.append(sheen);
    }
    const easeOut = 'cubic-bezier(.16,.85,.22,1)';
    const glide = 'cubic-bezier(.33,0,.18,1)';
    const running = new Map();
    const asleep = () => document.hidden || motion.matches || root.classList.contains('db-hero-out-of-view');
    function play(node, frames, duration, delay = 0, easing = easeOut) {
      if (!node || asleep()) return;
      running.get(node)?.cancel();
      const anim = node.animate(frames, {duration,delay,easing,fill:'backwards'});
      running.set(node,anim);
      const done = () => { if (running.get(node) === anim) running.delete(node); };
      anim.onfinish = anim.oncancel = done;
    }

    // Follow the existing inclined ellipse. Fade the points behind the disc,
    // bring them closer on the near side, then land on their original pixels.
    function arc(star, index, direction, duration, delay) {
      if (!star) return;
      const w = art.clientWidth;
      const ox = star.offsetLeft + star.offsetWidth / 2, oy = star.offsetTop + star.offsetHeight / 2;
      const frames = [];
      for (let i = 0; i <= 48; i++) {
        const t = i / 48, a = (index ? .10 : 2.25) + direction * t * Math.PI * 2;
        const depth = Math.sin(a), x = .47 * Math.cos(a), y = .108 * depth;
        const fit = Math.min(1,t * 8,(1 - t) * 8);
        const dx = (w * (.46 + x * .875 + y * .485) - ox) * fit;
        const dy = (w * (.49 - x * .485 + y * .875) - oy) * fit;
        const size = 1 + fit * (.16 + depth * .6);
        frames.push({transform:'translate3d('+dx+'px,'+dy+'px,0) scale('+size+')',
          opacity:1 - fit * Math.min(1, Math.max(0, -depth * 4 - 1.75))});
      }
      play(star, frames, duration, delay, 'cubic-bezier(.3,0,.2,1)');
    }
    function polish(delay) {
      // Move the light across the letters without translating the glyphs.
      play(flash,[
        {opacity:0,transform:'none',clipPath:'polygon(-30% 0,-10% 0,-24% 100%,-44% 100%)'},
        {opacity:.65,transform:'none',offset:.5},
        {opacity:0,transform:'none',clipPath:'polygon(126% 0,146% 0,132% 100%,112% 100%)'}
      ],700,delay,'ease-in-out');
    }
    // On phones the heavy ambient layers are static. Let only the two
    // tiny existing points travel between interactions, then give them a rest.
    let coastTimer;
    function coast() {
      clearTimeout(coastTimer);
      if (!compact.matches || asleep() || navigator.connection?.saveData) return;
      coastTimer = setTimeout(() => {
        if (asleep()) return;
        arc(stars[0],0,1,7600,0);
        arc(stars[1],1,1,7300,380);
        coast();
      }, 10800);
    }
    if (!asleep()) {
      arc(stars[0],0,1,1670,45);
      arc(stars[1],1,1,1880,115);
      // Separate transform components keep the site's slow ambient drift intact.
      play(disc,[{scale:'.60',rotate:'-32deg',opacity:.2},
        {scale:'1.026',rotate:'2deg',opacity:1,offset:.76},
        {scale:'1',rotate:'0deg',opacity:1}],1250,0,'cubic-bezier(.16,.76,.3,1)');
      play(ring,[{scale:'.45 .08',rotate:'67deg',opacity:0},
        {scale:'1.06 1.15',rotate:'-7deg',opacity:1,offset:.68},
        {scale:'1',rotate:'0deg'}],1450,60,'cubic-bezier(.2,.68,.19,1)');
      play(inner,[{rotate:'-54deg'},{rotate:'0deg'}],1320,70);
      play(outer,[{rotate:'51deg'},{rotate:'0deg'}],1460,95);
      play(light,[{scale:'.52',opacity:.15},{scale:'1.13',opacity:1},{scale:'1'}],1420,0,glide);
      play(axis,[{scale:'1.12',opacity:.1},{scale:'1',opacity:1}],1200);
      [first,world].forEach((line,i) => play(line,[
        {opacity:.05,transform:'perspective(850px) translate3d(0,.49em,-85px) rotateX(-63deg)'},
        {opacity:1,transform:'perspective(850px) translate3d(0,-.02em,0) rotateX(2deg)',offset:.78},
        {opacity:1,transform:'none'}
      ],880,i ? 180 : 55,'cubic-bezier(.18,.75,.2,1)'));
      polish(590);
      coast();
    }

    // Only a short, still tap counts. The browser keeps native scrolling,
    // pinch zoom, selection and every original control.
    const control = 'a,button,input,textarea,select,summary,[role="button"],[contenteditable]';
    let press = null, nextPulse = 0;
    hero.addEventListener('pointerdown', e => {
      press = !asleep() && e.isPrimary && e.button === 0 && !e.target.closest(control)
        ? {id:e.pointerId,x:e.clientX,y:e.clientY,at:e.timeStamp} : null;
    }, {passive:true});
    hero.addEventListener('pointercancel', () => { press = null; }, {passive:true});
    hero.addEventListener('pointerup', e => {
      const start = press;
      press = null;
      if (!start || start.id !== e.pointerId || e.target.closest(control) || asleep() ||
          e.timeStamp < nextPulse || e.timeStamp - start.at > 450 ||
          Math.hypot(e.clientX - start.x, e.clientY - start.y) > 9) return;
      nextPulse = e.timeStamp + 950;
      coast();
      const bounds = disc.getBoundingClientRect();
      const sign = e.clientX < bounds.left + bounds.width / 2 ? -1 : 1;
      arc(stars[0],0,sign,1460,0);
      arc(stars[1],1,sign,1590,65);
      function kick(node, angle, swell, duration, delay = 0) {
        const turn = sign * angle;
        play(node,[
          {offset:0, easing:'cubic-bezier(.16,.7,.26,1)'},
          {offset:.24,rotate:turn+'deg',scale:String(swell),easing:glide},
          {offset:.68,rotate:(-.16*turn)+'deg',scale:'0.993',easing:glide},
          {offset:1,rotate:'0deg',scale:'1'}
        ],duration,delay,'linear');
      }
      kick(disc,8,.955,1000);
      kick(inner,26,1.12,1250);
      kick(outer,-29,1.07,1350,40);
      kick(ring,-22,1.085,1380);
      kick(light,0,1.22,1080,35);
      // Sweep from the tapped side, then yield to the original slow reflection.
      play(sheen,[{}, {offset:.12,opacity:0},
        {offset:.16,transform:'translate3d('+(-62*sign)+'%,0,0) rotate(-8deg)',opacity:0},
        {offset:.48,transform:'rotate(-6deg)',opacity:.74},
        {offset:.78,transform:'translate3d('+(62*sign)+'%,0,0) rotate(-4deg)',opacity:0},
        {offset:.81,opacity:0},{}],1150,0,'linear');
      polish(100);
      hero.dispatchEvent(new CustomEvent('deep:gust',{detail:{x:e.clientX,y:e.clientY}}));
    }, {passive:true});
    // Smoothed depth on mouse only. Read geometry once on entry, write to
    // artwork children only, and release all overrides when the spring rests.
    let x=0,y=0,tx=0,ty=0,last=0,frame=0,rect=null;
    const planes = [[axis,-9],[light,17],[disc,11],[ring,22]];
    function reset() {
      cancelAnimationFrame(frame);
      x=y=tx=ty=frame=last=0; rect=press=null;
      for (const [node] of planes) node?.style.removeProperty('translate');
    }
    function step(t) {
      frame=0;
      if (asleep() || compact.matches || !hover.matches) { reset(); return; }
      const k=1-Math.exp(-Math.min(48,last ? t-last : 16)/105);
      last=t;
      x+=(tx-x)*k; y+=(ty-y)*k;
      const still = Math.abs(tx-x)+Math.abs(ty-y) < .002;
      if (still && !tx && !ty) { reset(); return; }
      for (const [node,d] of planes) if(node) {
        node.style.translate=(x*d).toFixed(2)+'px '+(y*d).toFixed(2)+'px';
      }
      if (!still) frame=requestAnimationFrame(step);
      else last=0;
    }
    function home() {
      rect=press=null;
      tx=ty=0;
      if (!frame && (x || y)) frame=requestAnimationFrame(step);
    }
    hero.addEventListener('pointermove', e => {
      if (press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>9) press=null;
      if (e.pointerType!=='mouse' || compact.matches || !hover.matches || asleep()) return;
      if (e.target.closest(control)) { home(); return; }
      rect ||= hero.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      tx=(e.clientX-rect.left)/rect.width*2-1;
      ty=(e.clientY-rect.top)/rect.height*2-1;
      if (!frame) frame=requestAnimationFrame(step);
    }, {passive:true});
    hero.addEventListener('pointerleave',home);
    addEventListener('blur',home);
    addEventListener('resize',home,{passive:true});
    addEventListener('scroll',home,{passive:true});
    function onState() {
      coast();
      if (!asleep()) return;
      reset();
      for (const anim of running.values()) anim.cancel();
      running.clear();
    }
    document.addEventListener('visibilitychange',onState);
    motion.addEventListener('change',onState);
    compact.addEventListener('change',onState);
    return onState;
  }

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

    let staged;
    const updateHero = visible => {
      const changed=visible === root.classList.contains('db-hero-out-of-view');
      root.classList.toggle('db-hero-out-of-view', !visible);
      if(changed && staged) staged();
    };
    const readHero = () => {
      const box = opener?.getBoundingClientRect();
      updateHero(Boolean(box && box.bottom > 0 && box.top < innerHeight));
    };
    readHero();
    staged = opener && animateHero(opener);
    opener?.querySelectorAll('.db-overline, h1, .db-lede, .db-actions, .db-hero-foot').forEach((node,i)=>{
      if (!staged || !node.matches('h1')) show(node,17,i*82,.35);
    });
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
    let planetPassed=-1,stationArrived=-1,lastOffset,layoutDirty=true;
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
      if(layoutDirty && opener && station){
        const viewport=document.documentElement.clientHeight;
        const hero=opener.getBoundingClientRect();
        const dock=station.getBoundingClientRect();
        const passed=Math.round(100*soften((viewport*.7-hero.bottom)/(viewport*.65)));
        const arrived=Math.round(100*soften((viewport*.96-dock.top)/(viewport*.43)));
        if(planetPassed!==passed){opener.style.setProperty('--orbit-out',passed/100);planetPassed=passed;}
        if(stationArrived!==arrived){station.style.setProperty('--dock-in',arrived/100);stationArrived=arrived;}
      }
      layoutDirty=false;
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
      if(active){pointerX=event.clientX;pointerY=event.clientY;request();}
    },{passive:true});
    root.addEventListener('pointerleave',reset);
    addEventListener('blur',reset);
    const moved=()=>{layoutDirty=true;reset();request()};
    addEventListener('scroll',moved,{passive:true});
    addEventListener('resize',moved,{passive:true});
    const manage=()=>{
      root.classList.toggle('db-paused',document.hidden||motion.matches);
      if(document.hidden||motion.matches){reset();cancelAnimationFrame(ticket);ticket=0;}
      else request();
    };
    document.addEventListener('visibilitychange',manage);
    motion.addEventListener('change',manage);
    hover.addEventListener('change',reset);
    compact.addEventListener('change',moved);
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
  // The existing flake canvas doubles as a short travelling pressure wave.
  // Reuse the sprite atlas, particle count and animation clock.
  let gust=null, deadline=0, lastScroll=-Infinity;
  hero?.addEventListener('deep:gust',({detail})=>{
    if(sleeping())return;
    gust={x:detail.x,y:detail.y,start:performance.now(),radius:Math.min(730,width*.8)};
    deadline=0;
  });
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
    compact=nextCompact;width=w;height=h;scale=dpr;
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
    // Stable cadence also on 90/120 Hz screens. Ease off while scrolling.
    if(now < deadline-1){frame=requestAnimationFrame(draw);return;}
    const moving=now-lastScroll < 120;
    const fps=moving ? (compact?15:24) : gust ? 60 : compact ? 24 : 30;
    deadline=(now-deadline>1000/fps ? now : deadline)+1000/fps;
    let age=gust ? (now-gust.start)/1000 : 1;
    if(age>=1 || moving)gust=null;
    const front=gust ? gust.radius*(1-(1-age)*(1-age)) : 0;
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
      let dx=0,dy=0;
      if(gust){
        const ax=p.x-gust.x,ay=p.y-gust.y;
        const distance=Math.max(1,Math.sqrt(ax*ax+ay*ay));
        const band=Math.max(0,1-Math.abs(front-distance)/Math.min(160,gust.radius*.5));
        const force=band*band*(1-age)*Math.min(1,age*14)*(18+52*p.depth)/distance;
        dx=(ax-ay*.38)*force;dy=(ay+ax*.38)*force;
      }
      ctx.globalAlpha=p.opacity*dim;
      ctx.drawImage(atlas,p.size*20,0,20,20,p.x+dx-10,p.y+dy-10,20,20);
    }
    ctx.globalAlpha=1;
    frame=requestAnimationFrame(draw);
  }
  function stop(){
    cancelAnimationFrame(frame);frame=0;previous=deadline=0;gust=null;
    if(width&&height&&canvas.dataset.snowRunning!=='false')ctx.clearRect(0,0,width,height);
    canvas.dataset.snowRunning='false';
  }
  function reconcile(){
    if(sleeping()){stop();return;}
    if(!frame){resize();dirty=true;canvas.dataset.snowRunning='true';frame=requestAnimationFrame(draw);}
  }
  addEventListener('resize',()=>{if(!sleeping())resize();},{passive:true});
  addEventListener('scroll',()=>{dirty=true;lastScroll=performance.now();},{passive:true});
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
