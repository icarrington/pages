"use strict";
// Dead Hold: settings (saved), keyboard + mouse, pause menu, on-screen button prompts
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ SETTINGS ============================ */
const SETTINGS_KEY = 'deadhold_settings_v2';
const SETTINGS_DEFAULTS = {
  padLook: 5, padAdsLook: 0.55, invertY: false, deadzone: 0.12, moveSens: 1.0,
  aimAssist: true, aimAssistStrength: 60, adsSnap: true, adsToggle: false, vibration: true,
  flipLX: false, flipLY: false, flipRX: false,
  mouseSens: 5, touchSens: 5
};
const settings = Object.assign({}, SETTINGS_DEFAULTS);
function loadSettings(){
  try{
    const raw = localStorage.getItem(SETTINGS_KEY);
    if(raw){
      const o = JSON.parse(raw);
      for(const k in SETTINGS_DEFAULTS) if(typeof o[k] === typeof SETTINGS_DEFAULTS[k]) settings[k] = o[k];
      return;
    }
    // carry over the old calibration (aim assist + strength) if there is one
    const old = JSON.parse(localStorage.getItem('deadhold_calibration') || 'null');
    if(old && typeof old === 'object'){
      if(typeof old.aimAssist === 'boolean') settings.aimAssist = old.aimAssist;
      if(isFinite(+old.aimAssistStrength)) settings.aimAssistStrength = Math.max(0, Math.min(100, +old.aimAssistStrength));
      if(typeof old.flipRY === 'boolean') settings.invertY = old.flipRY;
    }
  }catch(e){}
}
function saveSettings(){ try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }catch(e){} }
loadSettings();

// Settings screen, built from this list. 'pct' shows a 0..1 value as a percentage.
const SETTINGS_UI = [
  {sec:'CONTROLLER'},
  {key:'padLook', label:'Look sensitivity', min:1, max:10, step:0.5},
  {key:'padAdsLook', label:'Look sensitivity while aiming', min:0.2, max:1, step:0.05, pct:true},
  {key:'invertY', label:'Invert look up/down'},
  {key:'aimAssist', label:'Aim assist'},
  {key:'aimAssistStrength', label:'Aim assist strength', min:0, max:100, step:5, unit:'%'},
  {key:'adsSnap', label:'Snap to target when you aim (LT)'},
  {key:'adsToggle', label:'LT toggles aim (instead of hold)'},
  {key:'vibration', label:'Vibration'},
  {key:'deadzone', label:'Stick deadzone', min:0.04, max:0.3, step:0.01, pct:true},
  {key:'moveSens', label:'Movement stick speed', min:0.5, max:1.5, step:0.05, pct:true},
  {sec:'STICK FLIPS (only if your controller reads backwards)'},
  {key:'flipLX', label:'Flip left stick left/right'},
  {key:'flipLY', label:'Flip left stick up/down'},
  {key:'flipRX', label:'Flip right stick left/right'},
  {sec:'MOUSE'},
  {key:'mouseSens', label:'Mouse sensitivity', min:1, max:10, step:0.5},
  {sec:'TOUCH'},
  {key:'touchSens', label:'Touch look sensitivity', min:1, max:10, step:0.5}
];
function fmtSetting(d, v){ return d.pct ? Math.round(v*100)+'%' : (d.unit ? v + d.unit : (+v).toFixed(d.step < 1 ? 1 : 0)); }
function buildSettingsUI(){
  const host = document.getElementById('settingsRows');
  let html = '', open = false;
  for(const d of SETTINGS_UI){
    if(d.sec){ if(open) html += '</div>'; html += '<div class="set-sec"><div class="calib-sec-label">'+d.sec+'</div>'; open = true; continue; }
    const v = settings[d.key];
    if(typeof v === 'boolean'){
      html += '<label class="calib-row set-row"><span class="calib-name">'+d.label+'</span><input type="checkbox" data-key="'+d.key+'"'+(v?' checked':'')+'></label>';
    } else {
      html += '<label class="calib-row set-row"><span class="calib-name">'+d.label+'</span><input type="range" data-key="'+d.key+'" min="'+d.min+'" max="'+d.max+'" step="'+d.step+'" value="'+v+'"><span class="calib-val">'+fmtSetting(d, v)+'</span></label>';
    }
  }
  if(open) html += '</div>';
  host.innerHTML = html;
}
document.getElementById('settingsRows').addEventListener('input', e => {
  const k = e.target.dataset.key; if(!k || e.target.type !== 'range') return;
  settings[k] = +e.target.value;
  e.target.nextElementSibling.textContent = fmtSetting(SETTINGS_UI.find(d=>d.key===k), settings[k]);
  saveSettings();
});
document.getElementById('settingsRows').addEventListener('change', e => {
  const k = e.target.dataset.key; if(!k || e.target.type !== 'checkbox') return;
  settings[k] = e.target.checked;
  saveSettings();
});
let settingsOpen = false;
function openSettings(){
  ensureAudio();
  buildSettingsUI();
  settingsOpen = true;
  document.getElementById('calibMenu').classList.remove('hidden');
  menuNav.open(document.getElementById('calibMenu'), {selector:'.set-row, .calib-btn, .calib-x', first:'.set-row', onBack: closeSettings});
}
function closeSettings(){
  if(!settingsOpen) return;
  settingsOpen = false;
  document.getElementById('calibMenu').classList.add('hidden');
  menuNav.close();
}
// Live stick readout in the settings screen
function updateSettingsSticks(){
  if(!settingsOpen) return;
  const pad = gpFindPad();
  const a = pad ? pad.axes : [0,0,0,0];
  const f = v => (v>=0?'+':'') + (+v||0).toFixed(2);
  document.getElementById('calibLX').textContent = 'X ' + f(a[0]);
  document.getElementById('calibLY').textContent = 'Y ' + f(a[1]);
  document.getElementById('calibRX').textContent = 'X ' + f(a[2]);
  document.getElementById('calibRY').textContent = 'Y ' + f(a[3]);
  document.getElementById('calibPad').textContent = pad ? pad.id.replace(/\(.*?\)/g,'').trim().slice(0,48) : 'No controller detected — press any button';
}
document.getElementById('calibCloseBtn').addEventListener('click', closeSettings);
document.getElementById('calibResetBtn').addEventListener('click', ()=>{
  Object.assign(settings, SETTINGS_DEFAULTS); saveSettings(); buildSettingsUI(); menuNav.refresh();
});

/* ============================ BUTTON PROMPTS ============================ */
// What to show for an action on the current device, e.g. "[E]", a green B, or "Tap WORKBENCH".
const PROMPTS = {
  workbench: {kbm:'E', pad:'B', touch:'WORKBENCH'},
  skipWave:  {kbm:'N', pad:'View', touch:'tap'},
  resume:    {kbm:'P', pad:'Start', touch:'tap'}
};
function promptFor(action){
  const p = PROMPTS[action];
  if(lastInput === 'pad') return '<span class="pad-glyph g-'+p.pad.toLowerCase()+'">'+p.pad+'</span>';
  if(lastInput === 'touch' || isTouch) return p.touch === 'tap' ? 'Tap' : 'Tap '+p.touch;
  return '<span class="key">'+p.kbm+'</span>';
}
function refreshPrompts(){
  const hint = document.getElementById('wbHint');
  if(hint.classList.contains('show')) hint.innerHTML = promptFor('workbench') + ' Open Workbench';
  document.getElementById('cdSkip').innerHTML = promptFor('skipWave') + ' Start now';
  document.body.classList.toggle('pad-ui', lastInput === 'pad');
}

/* ============================ PAUSE ============================ */
function pauseGame(reason){
  if(!state.running || state.over) return;
  state.running = false;
  state.paused = true;
  mouseDown = false;
  releasePointer();
  document.getElementById('pauseReason').textContent = reason || '';
  document.getElementById('pauseScreen').classList.remove('hidden');
  menuNav.open(document.getElementById('pauseScreen'), {selector:'.btn', onBack: resumeGame, onStart: resumeGame});
}
function resumeGame(){
  if(!state.paused) return;
  closeSettings();
  state.paused = false;
  state.running = true;
  document.getElementById('pauseScreen').classList.add('hidden');
  menuNav.closeAll();
  lastT = performance.now();
  if(lastInput === 'kbm' && !isTouch) canvas.requestPointerLock && canvas.requestPointerLock();
}
document.getElementById('resumeBtn').addEventListener('click', resumeGame);
document.getElementById('pauseSettingsBtn').addEventListener('click', openSettings);
document.getElementById('pauseRestartBtn').addEventListener('click', ()=>{ document.getElementById('pauseScreen').classList.add('hidden'); state.paused = false; menuNav.closeAll(); startGame(); });
document.getElementById('pauseQuitBtn').addEventListener('click', ()=>{ document.getElementById('pauseScreen').classList.add('hidden'); state.paused = false; menuNav.closeAll(); showTitle(); });
// Lose focus or the mouse (Esc) mid-game → pause, so you don't die while tabbed out
document.addEventListener('pointerlockchange', ()=>{
  pointerLocked = (document.pointerLockElement === canvas);
  if(pointerLocked) return;
  if(selfUnlock){ selfUnlock = false; return; }   // we let go of the mouse ourselves
  if(state.running && lastInput === 'kbm' && !isTouch && !wbMenuOpen) pauseGame();
});
window.addEventListener('blur', ()=>{
  mouseDown = false;
  for(const k in keys) keys[k] = false;
  sprintReq.key = false;
  if(lastInput !== 'pad' || !settings.adsToggle) adsActive = false;
  if(state.running) pauseGame();
});
document.addEventListener('visibilitychange', ()=>{ if(document.hidden && state.running) pauseGame(); });

/* ============================ ACTIONS ============================ */
function tryJump(){
  if(!state.running) return;
  if(player.grounded){
    player.vel.y = JUMP_V;
    player.grounded = false;
    playJump();
  }
}

/* ============================ KEYBOARD ============================ */
document.addEventListener('keydown', e=>{
  const k = e.key.toLowerCase();
  if(menuNav.active){
    // arrows / Enter / Esc drive whichever menu is open
    if(k === 'arrowdown' || k === 'arrowup'){ e.preventDefault(); document.body.classList.add('nav-keys'); menuNav.move(k==='arrowdown'?1:-1); }
    else if(k === 'arrowleft' || k === 'arrowright'){ e.preventDefault(); document.body.classList.add('nav-keys'); menuNav.side(k==='arrowright'?1:-1); }
    else if(k === 'enter' && !e.repeat){ e.preventDefault(); menuNav.activate(); }
    else if(k === ' ' && !e.repeat && document.body.classList.contains('nav-keys')){ e.preventDefault(); menuNav.activate(); }
    else if(k === 'escape' || k === 'backspace'){ e.preventDefault(); menuNav.back(); }
    else if(wbMenuOpen && k === 'e' && !e.repeat) wbCloseMenu();
    else if(state.paused && k === 'p' && !e.repeat) resumeGame();
    return;
  }
  if(['w','a','s','d',' ','shift'].includes(k)) e.preventDefault();
  keys[k] = true;
  if(k === 'shift') sprintReq.key = true;
  if(!state.running || e.repeat) return;
  setLastInput('kbm');
  if(k === 'e' && wbNear) wbOpenMenu();
  else if(k === 'p') pauseGame();
  else if(k === 'r') startReload();
  else if(k === 'q') cycleWeapon(1);
  else if(k === ' ') tryJump();
  else if(k === 'c') setCrouch(!crouching);
  else if(k === 'n') skipWaveGap();
  else if(k >= '1' && k <= '9'){
    const list = weaponList();
    const idx = parseInt(k) - 1;
    if(idx < list.length) switchWeapon(list[idx]);
  }
});
document.addEventListener('keyup', e=>{
  const k = e.key.toLowerCase();
  keys[k] = false;
  if(k === 'shift') sprintReq.key = false;
});

/* ============================ MOUSE ============================ */
canvas.addEventListener('mousedown', e=>{
  ensureAudio();
  setLastInput('kbm');
  if(!state.running) return;
  if(!pointerLocked){
    // first click only captures the mouse, it doesn't shoot
    if(!isTouch) canvas.requestPointerLock && canvas.requestPointerLock();
    return;
  }
  if(e.button === 2){ adsActive = true; return; }
  if(e.button !== 0) return;
  mouseDown = true;
  if(!isAuto()) shoot();
});
window.addEventListener('mouseup', e=>{
  if(e.button===0) mouseDown=false;
  if(e.button===2 && lastInput === 'kbm') adsActive=false;
});
canvas.addEventListener('contextmenu', e=>{ e.preventDefault(); });
document.addEventListener('mousemove', e=>{
  if(Math.abs(e.movementX) + Math.abs(e.movementY) > 2){ document.body.classList.remove('nav-keys'); if(lastInput === 'pad' && !gp.cur.some(v=>v>0.5)) setLastInput('kbm'); }
  if(!pointerLocked || !state.running) return;
  const sens = 0.00044 * settings.mouseSens * (adsActive ? ADS_SENS : 1);
  player.yaw   -= e.movementX * sens;
  player.pitch -= e.movementY * sens;
  clampPitch();
});
document.addEventListener('wheel', e=>{
  if(!state.running) return;
  cycleWeapon(e.deltaY > 0 ? 1 : -1);
}, {passive:true});
