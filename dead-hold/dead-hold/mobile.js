"use strict";
// Dead Hold: touch controls for phones and tablets
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ MOBILE TOUCH ============================ */
// A touch-first device: coarse pointer, or a touchscreen with no mouse. (Touchscreen
// laptops with a mouse keep the desktop controls.)
const isTouch = (window.matchMedia && window.matchMedia('(pointer:coarse)').matches) ||
  ((navigator.maxTouchPoints > 0 || 'ontouchstart' in window) && !(window.matchMedia && window.matchMedia('(pointer:fine)').matches));
if(isTouch){ document.body.classList.add('touch'); quality.max = Math.min(window.devicePixelRatio || 1, 1.25); quality.set(quality.max); }
const touchUI = document.getElementById('touchUI');
const joyBase = document.getElementById('joyBase');
const joyThumb = document.getElementById('joyThumb');
const lookArea = document.getElementById('lookArea');
const btnFire = document.getElementById('btnFire');
const btnWorkbench = document.getElementById('btnWorkbench');
const tSlots = document.getElementById('tSlots');
const joyVec = {x:0, y:0};
let fireHeld = false;

function buildTouchSlots(){
  tSlots.innerHTML = weaponList().map((w,i)=>{
    const empty = (mags[w] <= 0 && reserves[w] <= 0);
    return '<div class="tslot'+(w===activeWeapon?' active':'')+(empty?' empty':'')+'" data-w="'+w+'">'+(i+1)+'<small>'+weaponName(w)+'</small></div>';
  }).join('');
}
function updateTouchSlots(){
  tSlots.querySelectorAll('.tslot').forEach(el=> el.classList.toggle('active', el.dataset.w===activeWeapon));
}
function touchLook(dx, dy){
  const sens = 0.0008 * settings.touchSens * (adsActive ? ADS_SENS : 1);
  player.yaw   -= dx * sens;
  player.pitch -= dy * sens;
  clampPitch();
}
// Press/release handlers for a button
function bindTouch(el, onDown, onUp){
  if(!el) return;
  el.addEventListener('touchstart', e=>{ e.preventDefault(); ensureAudio(); setLastInput('touch'); el.classList.add('pressed'); onDown(e); }, {passive:false});
  const up = e=>{ e.preventDefault(); el.classList.remove('pressed'); onUp && onUp(e); };
  el.addEventListener('touchend', up, {passive:false});
  el.addEventListener('touchcancel', up, {passive:false});
}
// Find our finger in a touch list
function findTouch(list, id){ for(const t of list) if(t.identifier === id) return t; return null; }

function initTouch(){
  if(!isTouch) return;
  touchUI.classList.add('active');
  buildTouchSlots();

  /* ---- Joystick (tracks its own finger, so a second finger elsewhere can't hijack it) ---- */
  let joyId = null;
  function joyMove(t){
    const r = joyBase.getBoundingClientRect();
    let dx = (t.clientX - (r.left + r.width/2)) / (r.width/2);
    let dy = (t.clientY - (r.top + r.height/2)) / (r.height/2);
    const len = Math.hypot(dx, dy);
    if(len > 1){ dx /= len; dy /= len; }
    // small deadzone in the middle so resting a thumb doesn't drift
    const m = Math.hypot(dx, dy), dz = 0.12;
    const k = m < dz ? 0 : (m - dz) / (1 - dz) / m;
    joyVec.x = dx*k; joyVec.y = dy*k;
    joyThumb.style.transform = 'translate(calc(-50% + '+(dx*42)+'px), calc(-50% + '+(dy*42)+'px))';
  }
  function joyReset(){
    joyId = null; joyVec.x = 0; joyVec.y = 0;
    joyThumb.style.transform = 'translate(-50%,-50%)';
  }
  joyBase.addEventListener('touchstart', e=>{ e.preventDefault(); ensureAudio(); setLastInput('touch'); const t = e.changedTouches[0]; joyId = t.identifier; joyMove(t); }, {passive:false});
  joyBase.addEventListener('touchmove', e=>{ e.preventDefault(); const t = findTouch(e.changedTouches, joyId); if(t) joyMove(t); }, {passive:false});
  const joyEnd = e=>{ e.preventDefault(); if(findTouch(e.changedTouches, joyId)) joyReset(); };
  joyBase.addEventListener('touchend', joyEnd, {passive:false});
  joyBase.addEventListener('touchcancel', joyEnd, {passive:false});

  /* ---- Look area: drag to look, quick double-tap to toggle aim ---- */
  let lookId = null, lastTapT = 0;
  const lookLast = {x:0, y:0}, lookStart = {x:0, y:0, t:0};
  lookArea.addEventListener('touchstart', e=>{
    e.preventDefault(); ensureAudio(); setLastInput('touch');
    if(lookId !== null) return;
    const t = e.changedTouches[0];
    lookId = t.identifier;
    lookLast.x = lookStart.x = t.clientX; lookLast.y = lookStart.y = t.clientY; lookStart.t = performance.now();
  }, {passive:false});
  lookArea.addEventListener('touchmove', e=>{
    e.preventDefault();
    const t = findTouch(e.changedTouches, lookId);
    if(!t || !state.running) return;
    touchLook(t.clientX - lookLast.x, t.clientY - lookLast.y);
    lookLast.x = t.clientX; lookLast.y = t.clientY;
  }, {passive:false});
  const lookEnd = e=>{
    e.preventDefault();
    const t = findTouch(e.changedTouches, lookId);
    if(!t) return;
    lookId = null;
    // a tap = short and barely moved; two taps close together toggle aim
    const tap = performance.now() - lookStart.t < 220 && Math.hypot(t.clientX - lookStart.x, t.clientY - lookStart.y) < 12;
    if(tap && state.running){
      const nowT = performance.now();
      if(nowT - lastTapT < 320){ adsActive = !adsActive; lastTapT = 0; }
      else lastTapT = nowT;
    }
  };
  lookArea.addEventListener('touchend', lookEnd, {passive:false});
  lookArea.addEventListener('touchcancel', lookEnd, {passive:false});

  /* ---- Fire: hold to shoot; slide your thumb while holding to aim at the same time ---- */
  let fireId = null;
  const fireLast = {x:0, y:0};
  btnFire.addEventListener('touchstart', e=>{
    e.preventDefault(); ensureAudio(); setLastInput('touch');
    const t = e.changedTouches[0];
    fireId = t.identifier; fireLast.x = t.clientX; fireLast.y = t.clientY;
    fireHeld = true; btnFire.classList.add('pressed');
    if(state.running && !isAuto()) shoot();
  }, {passive:false});
  btnFire.addEventListener('touchmove', e=>{
    e.preventDefault();
    const t = findTouch(e.changedTouches, fireId);
    if(!t || !state.running) return;
    touchLook(t.clientX - fireLast.x, t.clientY - fireLast.y);
    fireLast.x = t.clientX; fireLast.y = t.clientY;
  }, {passive:false});
  const fireEnd = e=>{ e.preventDefault(); if(!findTouch(e.changedTouches, fireId)) return; fireId = null; fireHeld = false; btnFire.classList.remove('pressed'); };
  btnFire.addEventListener('touchend', fireEnd, {passive:false});
  btnFire.addEventListener('touchcancel', fireEnd, {passive:false});

  /* ---- The other buttons ---- */
  bindTouch(document.getElementById('btnJump'), ()=> tryJump());
  bindTouch(document.getElementById('btnReload'), ()=> startReload());
  bindTouch(document.getElementById('btnCycle'), ()=>{ if(state.running) cycleWeapon(1); });
  bindTouch(document.getElementById('btnCrouch'), ()=>{ if(state.running) setCrouch(!crouching); });
  bindTouch(document.getElementById('btnScope'), ()=>{ if(state.running) adsActive = !adsActive; });
  bindTouch(document.getElementById('btnDash'), ()=>{ sprintReq.touch = true; }, ()=>{ sprintReq.touch = false; });
  bindTouch(document.getElementById('btnPause'), ()=>{ if(state.running) pauseGame(); });
  // Workbench: like E on a keyboard, it only opens when you're standing at the bench (the button glows then)
  bindTouch(btnWorkbench, ()=>{
    if(wbMenuOpen) wbCloseMenu();
    else if(wbNear) wbOpenMenu();
    else if(state.running) showToast('Walk to the workbench first', 1500);
  });
  // Weapon slots: tap to switch
  tSlots.addEventListener('touchstart', e=>{
    const slot = e.target.closest('.tslot');
    if(!slot) return;
    e.preventDefault();
    if(state.running) switchWeapon(slot.dataset.w);
  }, {passive:false});
  // Tap the "next wave" countdown to start it now
  document.getElementById('cdSkip').addEventListener('touchstart', e=>{ e.preventDefault(); skipWaveGap(); }, {passive:false});

  /* ---- Stop the browser from scrolling / zooming the page ---- */
  for(const ev of ['touchstart','touchmove','touchend','touchcancel']) canvas.addEventListener(ev, e=>e.preventDefault(), {passive:false});
  document.addEventListener('gesturestart', e=>{ e.preventDefault(); });
  document.addEventListener('dblclick', e=>{ e.preventDefault(); });
  document.addEventListener('touchstart', e=>{ if(e.touches && e.touches.length>1 && !e.target.closest('#wbMenu,#calibMenu,.screen')) e.preventDefault(); }, {passive:false});
  document.addEventListener('touchmove', e=>{ if(e.target.closest('#touchUI')||e.target===canvas) e.preventDefault(); }, {passive:false});
}

/* ============================ RESIZE ============================ */
function onResize(){
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight); // keeps the current quality pixel ratio
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', ()=>{ setTimeout(onResize, 120); });
if(window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
initTouch();
