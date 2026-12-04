"use strict";
// Dead Hold: setup (renderer, scene, camera), weapon table, game state, audio, collision
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ STUB ============================ */
if(!window.botScore){
  window.botScore = function(st){
    console.log("DEAD HOLD — " + JSON.stringify(st));
  };
}

/* ============================ SETUP ============================ */
const canvas = document.getElementById('game');
canvas.style.touchAction = 'none';
const renderer = new THREE.WebGLRenderer({canvas, antialias:false, powerPreference:'high-performance'});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a4a5e);
scene.fog = new THREE.Fog(0x3a4a5e, 5, 50);

const BASE_FOV = 74;
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth/window.innerHeight, 0.1, 360);
camera.rotation.order = 'YXZ';
camera.position.set(0, 1.7, 0);

/* ---- Render quality: one place decides the pixel ratio ----
   Starts at the device ratio (capped) and steps down when the frame rate drops,
   back up when there is headroom. main.js feeds it frame times. */
const quality = {
  max: Math.min(window.devicePixelRatio || 1, 1.0),
  min: 0.5,
  ratio: 0,
  set(r){
    r = Math.max(this.min, Math.min(this.max, r));
    if(Math.abs(r - this.ratio) < 0.01) return;
    this.ratio = r;
    renderer.setPixelRatio(r);
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
};
quality.set(quality.max);

/* ============================ WEAPONS ============================ */
// One table for every gun. damage is per bullet/pellet to the body; a headshot
// multiplies it by getHeadshotMultiplier() (2x base). rate = shots per second.
// spread = hip-fire cone (radians); aiming, crouching and the grip tighten it.
const WEAPONS = {
  pistol:        {name:'Pistol',     mag:12,  reserve:120, reload:1.0, rate:5.5, auto:false, dmg:25,  pellets:1,  spread:0.010, price:0},
  deagle:        {name:'Deagle',     mag:7,   reserve:56,  reload:1.3, rate:2.6, auto:false, dmg:60,  pellets:1,  spread:0.012, price:660},
  smg:           {name:'SMG',        mag:30,  reserve:300, reload:1.4, rate:13,  auto:true,  dmg:12,  pellets:1,  spread:0.030, price:450},
  uzi:           {name:'Uzi',        mag:32,  reserve:320, reload:1.2, rate:17,  auto:true,  dmg:10,  pellets:1,  spread:0.040, price:540},
  rifle:         {name:'Rifle',      mag:30,  reserve:240, reload:1.4, rate:9,   auto:true,  dmg:26,  pellets:1,  spread:0.018, price:750},
  m4a1:          {name:'M4A1',       mag:30,  reserve:270, reload:1.5, rate:11,  auto:true,  dmg:24,  pellets:1,  spread:0.016, price:900},
  shotgun:       {name:'Shotgun',    mag:6,   reserve:48,  reload:1.6, rate:1.4, auto:false, dmg:16,  pellets:8,  spread:0.090, price:600},
  doubleShotgun: {name:'DB Shotgun', mag:2,   reserve:30,  reload:1.2, rate:3.5, auto:false, dmg:20,  pellets:10, spread:0.110, price:840},
  awp:           {name:'AWP',        mag:5,   reserve:40,  reload:2.0, rate:0.9, auto:false, dmg:130, pellets:1,  spread:0.060, adsSpread:0, price:1200},
  minigun:       {name:'Minigun',    mag:200, reserve:800, reload:3.0, rate:22,  auto:true,  dmg:12,  pellets:1,  spread:0.045, price:1500},
  rpg:           {name:'RPG-7',      mag:3,   reserve:12,  reload:3.0, rate:1.0, auto:false, dmg:0,   pellets:0,  spread:0,     price:1050}
};
const WEAPON_ORDER = ['pistol','smg','uzi','shotgun','doubleShotgun','rifle','m4a1','deagle','awp','minigun','rpg'];
function weaponName(w){ return (WEAPONS[w] && WEAPONS[w].name) || w; }

const mags = {}, reserves = {};
for(const w in WEAPONS){ mags[w] = WEAPONS[w].mag; reserves[w] = WEAPONS[w].reserve; }

// Magazine size including the Extended Mag attachment and the Mag Size upgrade.
function magCap(w){
  const base = WEAPONS[w].mag;
  const ext = wbGet(w).extMag ? Math.ceil(base * 1.3) : base;
  return ext + Math.ceil(base * getMagSizeBonus());
}
function refillMag(w){
  const take = Math.min(magCap(w) - mags[w], reserves[w]);
  if(take <= 0) return;
  mags[w] += take;
  reserves[w] -= take;
}
function startReload(){
  const w = activeWeapon;
  if(w === 'rpg' || state.reloading) return;      // the RPG reloads itself (rpg.js)
  if(mags[w] >= magCap(w) || reserves[w] <= 0) return;
  state.reloading = true;
  state.reloadT = 0;
  state.reloadDur = WEAPONS[w].reload * getReloadSpeedMultiplier();
  playReload();
}

/* ============================ GAME STATE ============================ */
const MAX_ZOMBIES = 22;     // alive at once; the rest wait in spawnQueue
const ARENA = 76;           // soft edge: the terrain ends at 80
const zombies = [];
const spawnQueue = [];

const state = {
  running:false, over:false, paused:false,
  health:100, stamina:100,
  wave:1, points:0, kills:0, headshots:0,
  shotsFired:0, shotsHit:0,
  seconds:0,
  lastHitTime:-99, lastKillTime:0,
  reloading:false, reloadT:0, reloadDur:1,
  recoil:0, muzzleT:0,
  groanTimer:0,
  damageFlash:0,
  waveGap:0, spawnT:0,
  boss:null,
  bossWarnT:0,
  bossSpawnT:0,
  bossPending:false,
  spawnShieldT:0,
  rpgReloading:false, rpgReloadT:0, rpgReloadDur:0, rpgFullReload:false,
  rocketJumpT:0,
  godMode:false
};

const player = {
  pos:new THREE.Vector3(0,1.7,0),
  vel:new THREE.Vector3(0,0,0),
  yaw:0, pitch:0,
  radius:0.4,
  bob:0,
  grounded:true
};
const JUMP_V = 6.6;   // initial upward velocity (m/s)
const GRAVITY = 14;   // downward acceleration (m/s^2)
const EYE = 1.7;      // standing eye height
const PITCH_LIMIT = 1.45;
function clampPitch(){ player.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, player.pitch)); }
// Smallest signed difference between two angles (handles yaw that has wrapped many times)
function angleDiff(a, b){ let d = (a - b) % (Math.PI*2); if(d > Math.PI) d -= Math.PI*2; if(d < -Math.PI) d += Math.PI*2; return d; }

/* ============================ AUDIO ============================ */
let audioCtx = null;
let noiseBuf = null; // one second of white noise, shared by every noisy sound
function ensureAudio(){
  if(!audioCtx){
    try{ audioCtx = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ audioCtx=null; }
    if(audioCtx){
      noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for(let i=0;i<d.length;i++) d[i] = Math.random()*2-1;
    }
  }
  if(audioCtx && audioCtx.state==='suspended') audioCtx.resume();
}
function now(){ return audioCtx ? audioCtx.currentTime : 0; }
// Filtered noise burst that fades out over `dur` seconds.
function playNoise(type, freq, gain, dur, t){
  t = t || now();
  const src = audioCtx.createBufferSource(); src.buffer = noiseBuf;
  const filt = audioCtx.createBiquadFilter(); filt.type = type; filt.frequency.value = freq;
  const g = audioCtx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t+dur);
  src.connect(filt).connect(g).connect(audioCtx.destination);
  src.start(t, Math.random()*0.5); src.stop(t+dur);
  return filt;
}
function playTone(type, f0, f1, gain, dur, t){
  t = t || now();
  const o = audioCtx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); if(f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t+dur*0.85);
  const g = audioCtx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t+dur);
  o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t+dur+0.01);
}

function playShot(){
  if(!audioCtx) return;
  const sup = wbGet(activeWeapon).suppressor ? 0.4 : 1;
  playNoise('lowpass', 1800*sup, 0.5*sup, 0.18);
  playTone('sine', 120, 40, 0.4*sup, 0.14);
}
function playHit(){
  if(!audioCtx) return;
  playTone('triangle', 300, 90, 0.25, 0.1);
}
function playGroan(){
  if(!audioCtx) return;
  const t=now();
  const o=audioCtx.createOscillator(); o.type='sawtooth';
  o.frequency.setValueAtTime(70,t);
  o.frequency.linearRampToValueAtTime(55,t+0.5);
  o.frequency.linearRampToValueAtTime(80,t+0.9);
  const lfo=audioCtx.createOscillator(); lfo.frequency.value=6;
  const lfoG=audioCtx.createGain(); lfoG.gain.value=12;
  lfo.connect(lfoG).connect(o.frequency);
  const g=audioCtx.createGain(); g.gain.setValueAtTime(0.0001,t);
  g.gain.linearRampToValueAtTime(0.18,t+0.15);
  g.gain.linearRampToValueAtTime(0.0001,t+1.0);
  const filt=audioCtx.createBiquadFilter(); filt.type='lowpass'; filt.frequency.value=400;
  o.connect(filt).connect(g).connect(audioCtx.destination);
  o.start(t); lfo.start(t); o.stop(t+1.05); lfo.stop(t+1.05);
}
function playReload(){
  if(!audioCtx) return;
  const t=now();
  [0,0.18,0.4].forEach((off,i)=> playTone('square', i===2?180:240, i===2?180:240, 0.12, 0.06, t+off));
}
function playHurt(){
  if(!audioCtx) return;
  playTone('sawtooth', 160, 60, 0.3, 0.2);
}
function playEmpty(){
  if(!audioCtx) return;
  playTone('square', 1400, 700, 0.18, 0.06);
}
function playJump(){
  if(!audioCtx) return;
  playTone('sine', 180, 320, 0.16, 0.16);
}
function playClick(freq){
  ensureAudio();
  if(!audioCtx) return;
  playTone('square', freq||600, freq||600, 0.15, 0.08);
}

/* ============================ INPUT STATE ============================ */
const keys = {};
let hudDirty = true;      // set when anything on the HUD changes; main.js redraws once per frame
let pointerLocked = false;
let mouseDown = false;
let moving = false;
// Release the mouse on purpose (menus, game over). The pause-on-Esc handler ignores these.
let selfUnlock = false;
function releasePointer(){
  if(document.pointerLockElement){ selfUnlock = true; document.exitPointerLock(); }
}
// Which device the player used last: 'kbm', 'pad' or 'touch'. Drives button prompts.
let lastInput = 'kbm';
function setLastInput(kind){
  if(lastInput === kind) return;
  lastInput = kind;
  document.body.dataset.input = kind;
  if(typeof refreshPrompts === 'function') refreshPrompts();
}

/* ============================ COLLISION ============================ */
function resolveCollision(pos){
  const r = player.radius;
  // soft arena edge so the player can't walk off the end of the terrain
  pos.x = Math.max(-ARENA, Math.min(ARENA, pos.x));
  pos.z = Math.max(-ARENA, Math.min(ARENA, pos.z));
  // crates/pillars — two passes for corner robustness, height-aware
  const feetY = player.pos.y - EYE - terrainHeight(pos.x, pos.z);
  for(let pass=0; pass<2; pass++){
    for(const c of colliders){
      if(feetY > c.height) continue; // standing on top of it
      if(pos.x > c.minX-r && pos.x < c.maxX+r && pos.z > c.minZ-r && pos.z < c.maxZ+r){
        const dxl = pos.x - (c.minX-r);
        const dxr = (c.maxX+r) - pos.x;
        const dzl = pos.z - (c.minZ-r);
        const dzr = (c.maxZ+r) - pos.z;
        const m = Math.min(dxl,dxr,dzl,dzr);
        if(m===dxl) pos.x = c.minX-r;
        else if(m===dxr) pos.x = c.maxX+r;
        else if(m===dzl) pos.z = c.minZ-r;
        else pos.z = c.maxZ+r;
      }
    }
  }
  return pos;
}
function zombieBlocked(x,z,r){
  r = r || 0.4;
  if(x<-ARENA||x>ARENA||z<-ARENA||z>ARENA) return true;
  for(const c of colliders){
    if(x>c.minX-r && x<c.maxX+r && z>c.minZ-r && z<c.maxZ+r) return true;
  }
  return false;
}
