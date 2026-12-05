(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'insideDeepWorldTheme';
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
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
    if ('IntersectionObserver' in window) {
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
    let active=null, bounds=null, pointerX=0,pointerY=0, ticket=0;
    const reset=()=>{
      active?.style.removeProperty('--db-rx');
      active?.style.removeProperty('--db-ry');
      active=null;bounds=null;
    };
    const draw=()=>{
      ticket=0;
      if(document.hidden||motion.matches)return;
      drift?.style.setProperty('--db-offset',-Math.round(Math.min(84,Math.max(0,scrollY*.075)))+'px');
      if(active&&bounds?.width&&bounds?.height){
        const clamp=x=>Math.min(1,Math.max(-1,x));
        active.style.setProperty('--db-rx',(clamp((pointerX-bounds.left)/bounds.width*2-1)*3.5).toFixed(2)+'deg');
        active.style.setProperty('--db-ry',(clamp((pointerY-bounds.top)/bounds.height*2-1)*-3).toFixed(2)+'deg');
      }
    };
    const request=()=>{ if(!ticket&&!motion.matches&&!document.hidden)ticket=requestAnimationFrame(draw); };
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
    manage();
  });
})();
