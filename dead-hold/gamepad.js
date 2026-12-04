"use strict";
// Dead Hold: controller support — button snapshot, movement/look curves, aim assist, rumble, menu navigation
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.
//
// Standard (Xbox-style) layout:
//   Left stick  move          L3  sprint (toggle)     RT  fire        LT  aim (hold or toggle)
//   Right stick look          R3  crouch (toggle)     RB  next gun    LB  previous gun
//   A  jump      B  workbench when near, else crouch  X  reload       Y   swap to last gun
//   D-pad ←/→ previous/next gun, ↓ crouch, ↑ or View/Back start the next wave now
//   Start  pause menu
// In menus: D-pad / left stick move, ←/→ change sliders, A select, B back.

const PAD = { A:0, B:1, X:2, Y:3, LB:4, RB:5, LT:6, RT:7, BACK:8, START:9, L3:10, R3:11, UP:12, DOWN:13, LEFT:14, RIGHT:15 };
const gp = {
  index: -1,          // which navigator.getGamepads() slot we're listening to
  connected: false,
  id: '',
  cur: [], prev: [],  // button values this frame / last frame (0..1)
  axes: [0,0,0,0],
  move: {x:0, y:0},   // left stick after deadzone (y = forward)
  sprintOn: false,
  adsToggled: false,
  turnHeld: 0,        // how long the right stick has been pushed to the edge (turn boost)
  snapT: 0, snapTarget: null,
  rumbleUntil: 0, rumbleLevel: 0,
  menuRepeat: {dir:0, t:0}
};
const TRIGGER_ON = 0.3, TRIGGER_OFF = 0.18; // hysteresis so a resting finger doesn't flicker the trigger

function gpVal(i){ return gp.cur[i] || 0; }
function gpDown(i){
  // triggers use a threshold, digital buttons anything above 0.5
  if(i === PAD.LT || i === PAD.RT) return gpVal(i) > ((gp.prev[i]||0) > TRIGGER_OFF ? TRIGGER_OFF : TRIGGER_ON);
  return gpVal(i) > 0.5;
}
function gpWasDown(i){
  const v = gp.prev[i] || 0;
  return (i === PAD.LT || i === PAD.RT) ? v > TRIGGER_ON : v > 0.5;
}
function gpPressed(i){ return gpDown(i) && !gpWasDown(i); }
function gpReleased(i){ return !gpDown(i) && gpWasDown(i); }

// Radial deadzone with a small outer zone, rescaled to 0..1
function stickDeadzone(x, y){
  const dz = settings.deadzone, outer = 0.95;
  const m = Math.hypot(x, y);
  if(m < dz) return [0, 0];
  const s = Math.min(1, (m - dz) / (outer - dz)) / m;
  return [x*s, y*s];
}

// Pick the pad to listen to: keep the current one, or take whichever pad presses something.
function gpFindPad(){
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  if(gp.index >= 0 && pads[gp.index] && pads[gp.index].connected) return pads[gp.index];
  for(const p of pads){
    if(!p || !p.connected) continue;
    if(p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5) || gp.index < 0){
      gp.index = p.index;
      return p;
    }
  }
  return null;
}

window.addEventListener('gamepadconnected', e => {
  showToast('Controller connected', 2000);
  if(gp.index < 0) gp.index = e.gamepad.index;
});
window.addEventListener('gamepaddisconnected', e => {
  if(e.gamepad.index !== gp.index) return;
  gp.index = -1; gp.connected = false;
  gpResetHeld();
  if(state.running && lastInput === 'pad') pauseGame('Controller disconnected');
  else showToast('Controller disconnected', 2000);
});
function gpResetHeld(){
  gp.cur = []; gp.prev = [];
  gp.move.x = gp.move.y = 0;
  gp.sprintOn = false; sprintReq.pad = false;
  if(gp.adsToggled || lastInput === 'pad') adsActive = false;
  gp.adsToggled = false;
}

/* ---- Rumble ---- */
function padRumble(strong, weak, ms){
  if(!settings.vibration || lastInput !== 'pad' || !gp.connected) return;
  const pad = gpFindPad();
  const act = pad && pad.vibrationActuator;
  if(!act || !act.playEffect) return;
  const t = performance.now();
  // don't let rapid fire cut off a big rumble that's still playing
  if(t < gp.rumbleUntil && strong < gp.rumbleLevel) return;
  gp.rumbleUntil = t + ms; gp.rumbleLevel = strong;
  try{ act.playEffect('dual-rumble', {duration: ms, strongMagnitude: Math.min(1,strong), weakMagnitude: Math.min(1,weak)}).catch(()=>{}); }catch(e){}
}

/* ============================ PER-FRAME UPDATE ============================ */
// Called once per frame from loop(), before movement. Reads the pad once, then
// routes input to whichever menu is open, or to gameplay.
function gpUpdate(dt){
  const pad = gpFindPad();
  if(!pad){ if(gp.connected){ gp.connected = false; gpResetHeld(); } return; }
  gp.connected = true;
  gp.id = pad.id;
  gp.prev = gp.cur;
  gp.cur = pad.buttons.map(b => b.value > 0 ? b.value : (b.pressed ? 1 : 0));
  const ax = pad.axes;
  let [lx, ly] = stickDeadzone(ax[0]||0, ax[1]||0);
  let [rx, ry] = stickDeadzone(ax[2]||0, ax[3]||0);
  if(settings.flipLX) lx = -lx;
  if(settings.flipLY) ly = -ly;
  if(settings.flipRX) rx = -rx;
  gp.axes = [lx, ly, rx, ry];

  // Any real input from the pad makes it the active device (switches the on-screen prompts)
  const active = lx || ly || rx || ry || gp.cur.some((v,i) => v > 0.5 && !(gp.prev[i] > 0.5));
  if(active){ setLastInput('pad'); releasePointer(); }

  if(menuNav.active){ gpMenuInput(dt); return; }
  if(!state.running) return;
  gpGameplay(dt, lx, ly, rx, ry);
}

function gpMenuInput(dt){
  const [lx, ly] = gp.axes;
  let dir = 0, side = 0;
  if(gpDown(PAD.UP) || ly < -0.5) dir = -1;
  else if(gpDown(PAD.DOWN) || ly > 0.5) dir = 1;
  else if(gpDown(PAD.LEFT) || lx < -0.5) side = -1;
  else if(gpDown(PAD.RIGHT) || lx > 0.5) side = 1;
  const code = dir ? dir : side*2;
  // first press moves at once, holding repeats after 0.35s, then every 0.09s
  const r = gp.menuRepeat;
  if(!code){ r.dir = 0; }
  else if(code !== r.dir){ r.dir = code; r.t = 0.35; fire(); }
  else { r.t -= dt; if(r.t <= 0){ r.t = 0.09; fire(); } }
  function fire(){ if(dir) menuNav.move(dir); else menuNav.side(side); }
  if(gpPressed(PAD.A)) menuNav.activate();
  else if(gpPressed(PAD.B)) menuNav.back();
  else if(gpPressed(PAD.START)) menuNav.start();
  else if(gpPressed(PAD.LB)) menuNav.jump(-1);
  else if(gpPressed(PAD.RB)) menuNav.jump(1);
}

function gpGameplay(dt, lx, ly, rx, ry){
  // ---- movement (analog: a half push walks at half speed) ----
  gp.move.x = lx * settings.moveSens;
  gp.move.y = -ly * settings.moveSens;
  const moveMag = Math.hypot(lx, ly);

  // ---- sprint: click L3 to toggle; it switches off when you stop moving or run out of stamina ----
  if(gpPressed(PAD.L3)) gp.sprintOn = !gp.sprintOn;
  if(moveMag < 0.3 || staminaLockout || crouching) gp.sprintOn = false;
  sprintReq.pad = gp.sprintOn;

  // ---- aim ----
  const adsWas = adsActive;
  if(settings.adsToggle){
    if(gpPressed(PAD.LT)) gp.adsToggled = !gp.adsToggled;
    adsActive = gp.adsToggled;
  } else if(gpDown(PAD.LT) || gpReleased(PAD.LT)){
    adsActive = gpDown(PAD.LT);
  }
  if(adsActive){ gp.sprintOn = false; sprintReq.pad = false; }
  if(adsActive && !adsWas) aimSnapStart();

  // ---- look: curved response, turn boost at the edge, slower while aiming ----
  const target = aimAssistTarget();
  lookWithStick(dt, rx, ry, target);
  aimAssistPull(dt, target, moveMag > 0.1 || Math.hypot(rx, ry) > 0.05);

  // ---- buttons ----
  if(gpDown(PAD.RT)){
    if(isAuto() || gpPressed(PAD.RT)) shoot();
  }
  if(gpPressed(PAD.A)) tryJump();
  if(gpPressed(PAD.X)) startReload();
  if(gpPressed(PAD.Y)){ if(lastWeapon !== activeWeapon && weaponList().includes(lastWeapon)) switchWeapon(lastWeapon); else cycleWeapon(1); }
  if(gpPressed(PAD.RB) || gpPressed(PAD.RIGHT)) cycleWeapon(1);
  if(gpPressed(PAD.LB) || gpPressed(PAD.LEFT)) cycleWeapon(-1);
  if(gpPressed(PAD.B)){
    if(wbNear) wbOpenMenu();
    else setCrouch(!crouching);
  }
  if(gpPressed(PAD.R3) || gpPressed(PAD.DOWN)) setCrouch(!crouching);
  if(gpPressed(PAD.UP) || gpPressed(PAD.BACK)) skipWaveGap();
  if(gpPressed(PAD.START)) pauseGame();
}

/* ---- Look ---- */
function lookWithStick(dt, rx, ry, target){
  const mag = Math.hypot(rx, ry);
  if(!mag){ gp.turnHeld = 0; return; }
  // response curve: small pushes are precise, full push turns fast
  const curved = Math.pow(Math.min(1, mag), 2.0) / mag;
  let yawSpeed = settings.padLook * 0.6;          // rad/s at full push (default 3.0 ≈ 170°/s)
  // turn boost: hold the stick at the edge for a moment to whip around
  if(Math.abs(rx) > 0.92 && !adsActive){ gp.turnHeld += dt; } else gp.turnHeld = 0;
  const boost = 1 + 0.7 * Math.min(1, Math.max(0, gp.turnHeld - 0.2) / 0.35);
  let mult = boost * (adsActive ? settings.padAdsLook : 1);
  // aim assist "friction": the crosshair slows down while it's over a zombie
  if(target) mult *= 1 - 0.45 * (settings.aimAssistStrength/100) * target.closeness;
  player.yaw   -= rx * curved * yawSpeed * mult * dt;
  player.pitch -= ry * curved * yawSpeed * 0.7 * mult * dt * (settings.invertY ? -1 : 1);
  clampPitch();
}

/* ---- Aim assist ----
   Only for controller players. Three parts, all gentle:
   1. friction  — look speed drops while the crosshair is over a zombie (above)
   2. pull      — a small rotation toward the target, only while you're moving or aiming the stick
   3. ADS snap  — pulling LT with a zombie near the crosshair eases the aim onto it */
function aimAssistTarget(){
  if(!settings.aimAssist || settings.aimAssistStrength <= 0 || lastInput !== 'pad') return null;
  const eyeY = player.pos.y + (currentEye() - EYE);
  let best = null;
  const consider = (z, chestY) => {
    const dx = z.group.position.x - player.pos.x;
    const dz = z.group.position.z - player.pos.z;
    const dy = (z.group.position.y + chestY) - eyeY;
    const flat = Math.hypot(dx, dz);
    if(flat < 0.6 || flat > 40) return;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(dy, flat);
    const dyaw = angleDiff(yaw, player.yaw), dpitch = pitch - player.pitch;
    const ang = Math.hypot(dyaw * Math.cos(player.pitch), dpitch);
    // the assist area is ~1.3m around the zombie, so it shrinks with distance
    const radius = Math.min(0.26, Math.max(0.05, Math.atan(1.3 / flat))) * (adsActive ? 1.2 : 0.85);
    if(ang > radius) return;
    if(!hasLineOfSight(player.pos.x, player.pos.z, z.group.position.x, z.group.position.z)) return;
    const score = ang / radius + flat / 200;
    if(!best || score < best.score) best = {z, dyaw, dpitch, ang, radius, score, closeness: 1 - ang/radius};
  };
  for(const z of zombies) if(z.alive) consider(z, z.runner ? 0.68 : 0.75);
  if(state.boss && state.boss.alive) consider(state.boss, 1.3);
  return best;
}
function aimAssistPull(dt, t, playerActive){
  if(gp.snapT > 0){
    // ADS snap in progress: ease onto the target over ~0.15s
    gp.snapT -= dt;
    const s = gp.snapTarget;
    if(s && s.alive){
      const k = Math.min(1, dt / Math.max(0.016, gp.snapT + dt));
      const st = aimAssistTarget();
      if(st && st.z === s){ player.yaw += st.dyaw * k * 0.85; player.pitch += st.dpitch * k * 0.85; clampPitch(); }
    }
    return;
  }
  if(!t || !playerActive) return;
  const rate = (settings.aimAssistStrength/100) * (adsActive ? 1.4 : 0.7) * t.closeness; // rad/s
  const step = Math.min(t.ang, rate * dt);
  if(t.ang > 1e-4){
    player.yaw += t.dyaw / t.ang * step;
    player.pitch += t.dpitch / t.ang * step;
    clampPitch();
  }
}
function aimSnapStart(){
  if(!settings.aimAssist || !settings.adsSnap || lastInput !== 'pad') return;
  // a wider search than normal assist: anything within ~14 degrees
  let best = null;
  for(const z of zombies.concat(state.boss && state.boss.alive ? [state.boss] : [])){
    if(!z.alive) continue;
    const dx = z.group.position.x - player.pos.x, dz = z.group.position.z - player.pos.z;
    const flat = Math.hypot(dx, dz);
    if(flat > 35 || flat < 0.6) continue;
    const dy = z.group.position.y + (z.boss ? 1.3 : 0.75) - player.pos.y;
    const ang = Math.hypot(angleDiff(Math.atan2(-dx,-dz), player.yaw), Math.atan2(dy, flat) - player.pitch);
    if(ang < 0.25 && (!best || ang < best.ang) && hasLineOfSight(player.pos.x, player.pos.z, z.group.position.x, z.group.position.z)) best = {z, ang};
  }
  if(best){ gp.snapT = 0.15; gp.snapTarget = best.z; }
}

/* ============================ MENU NAVIGATION ============================ */
// One cursor for every menu (start, pause, game over, settings, workbench).
// Driven by the controller (gpMenuInput) and the arrow keys (controls.js).
const menuNav = {
  active: false,
  root: null, opts: null, items: [], idx: 0,
  stack: [],
  open(root, opts){
    if(this.active && this.root !== root) this.stack.push({root:this.root, opts:this.opts, idx:this.idx});
    const keep = opts && opts.keepIndex && this.root === root;
    this.active = true; this.root = root; this.opts = opts || {};
    if(!keep) this.idx = 0;
    this.refresh();
    if(!keep && this.opts.first){
      const i = this.items.findIndex(el => el.matches(this.opts.first));
      if(i >= 0){ this.idx = i; this.apply(); }
    }
  },
  close(){
    this.clearSel();
    const prev = this.stack.pop();
    if(prev){ this.root = prev.root; this.opts = prev.opts; this.idx = prev.idx; this.refresh(); }
    else { this.active = false; this.root = null; this.items = []; }
  },
  closeAll(){ this.stack.length = 0; this.close(); },
  refresh(){
    if(!this.root) return;
    this.items = Array.from(this.root.querySelectorAll(this.opts.selector || 'button, .btn'))
      .filter(el => el.offsetParent !== null && !el.disabled);
    if(this.idx >= this.items.length) this.idx = this.items.length - 1;
    if(this.idx < 0) this.idx = 0;
    this.apply();
  },
  clearSel(){ document.querySelectorAll('.gp-sel').forEach(el => el.classList.remove('gp-sel')); },
  apply(){
    this.clearSel();
    const el = this.items[this.idx];
    if(!el) return;
    el.classList.add('gp-sel');
    el.scrollIntoView({block:'nearest', inline:'nearest'});
  },
  current(){ return this.items[this.idx]; },
  move(d){
    if(!this.items.length) this.refresh();
    if(!this.items.length) return;
    this.idx = (this.idx + d + this.items.length) % this.items.length;
    this.apply();
    playClick(1200);
  },
  // left/right: change a slider or checkbox, otherwise move along the row/grid
  side(d){
    const el = this.current();
    const input = el && el.querySelector('input');
    if(input && input.type === 'range'){
      const step = +input.step || 1;
      input.value = Math.max(+input.min, Math.min(+input.max, +input.value + d*step));
      input.dispatchEvent(new Event('input', {bubbles:true}));
      playClick(1500);
    } else if(input && input.type === 'checkbox'){
      if((d > 0) !== input.checked){ input.checked = d > 0; input.dispatchEvent(new Event('change', {bubbles:true})); playClick(1000); }
    } else this.move(d);
  },
  // LB/RB: jump between sections
  jump(d){
    const secs = Array.from(this.root.querySelectorAll('.wb-section, .set-sec, .wb-tabs'));
    if(!secs.length) return this.move(d*5);
    const cur = this.current();
    let si = secs.findIndex(s => s.contains(cur));
    if(si < 0) si = d > 0 ? -1 : 0;
    const next = secs[Math.max(0, Math.min(secs.length-1, si + d))];
    const i = this.items.findIndex(el => next.contains(el));
    if(i >= 0){ this.idx = i; this.apply(); playClick(1200); }
  },
  activate(){
    const el = this.current();
    if(!el) return;
    const input = el.querySelector('input[type=checkbox]');
    if(input){ input.checked = !input.checked; input.dispatchEvent(new Event('change', {bubbles:true})); playClick(1000); return; }
    if(el.querySelector('input[type=range]')) return;
    el.click();
    // the menu may have re-rendered; keep the cursor where it was
    setTimeout(() => { if(this.active) this.refresh(); }, 0);
  },
  back(){ if(this.opts.onBack) this.opts.onBack(); },
  start(){ if(this.opts.onStart) this.opts.onStart(); else this.back(); }
};
