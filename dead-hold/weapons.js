"use strict";
// Dead Hold: red-dot optic on the gun, shooting, hit detection, aiming (ADS), recoil, reload
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ---- Red-dot optic attached to the WEAPON, in weapon-local coordinates. ----
   Previous code added the ADS camera-Z offset to an optic already parented to
   the gun (which itself moves during ADS). That shifted the optic away from the
   rail, and the render loop reset its location on every frame.
   This mount never moves relative to the gun; the eye/reticle are handled below. */
const SCOPE_MOUNT_Y = 0.194; // chosen so the optic's optical axis is screen-center at full ADS
const SCOPE_MOUNT_Z = 0.08;  // sits on the receiver/slide, NOT in camera space
const SCOPE_LENS_Z = -0.065; // reticle is projected inside the front of the tube
const scopeGroup = new THREE.Group();
scopeGroup.position.set(0, SCOPE_MOUNT_Y, SCOPE_MOUNT_Z);
const scopeTubeMat = new THREE.MeshLambertMaterial({color:0x14191e, side:THREE.DoubleSide});
const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.081,0.081,0.22,24,1,true), scopeTubeMat);
scopeTube.rotation.x = Math.PI/2; // open tube axis runs down the barrel (-Z)
scopeGroup.add(scopeTube);
const scopeRimMat = new THREE.MeshLambertMaterial({color:0x343d45});
for(const z of [-0.11, 0.11]){
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.081,0.012,10,28), scopeRimMat);
  rim.position.z = z;
  scopeGroup.add(rim);
}
// A pair of machined mount pieces connects the sight to the top rail.
const scopeFoot = new THREE.Mesh(new THREE.BoxGeometry(0.095,0.018,0.12), scopeRimMat);
scopeFoot.position.set(0,-0.105,0);
scopeGroup.add(scopeFoot);
const scopePost = new THREE.Mesh(new THREE.BoxGeometry(0.05,0.057,0.060), scopeTubeMat);
scopePost.position.set(0,-0.072,0);
scopeGroup.add(scopePost);
// The glass remains transparent. Never use a fullscreen dark overlay.
const scopeGlass = new THREE.Mesh(new THREE.CircleGeometry(0.076,28),
  new THREE.MeshBasicMaterial({color:0x508a80, transparent:true, opacity:0.07,
    side:THREE.DoubleSide, depthWrite:false}));
scopeGlass.position.z = SCOPE_LENS_Z-0.004;
scopeGroup.add(scopeGlass);
// The red dot reticle is now a 2D HTML overlay anchored to screen center.
// The 3D scope housing (tube, rim, etc.) remains attached to the weapon,
// but the actual aiming dot is always at 50% width, 50% height.
scopeGroup.visible = false;
gun.add(scopeGroup);

// Attach gun to camera as viewmodel
camera.add(gun);
gun.position.set(0.35, -0.3, -0.6);
gun.rotation.set(0.1, 0, 0);


/* ============================ WEAPON LOGIC ============================ */
let activeWeapon = 'pistol';
let lastWeapon = 'pistol';   // for quick-swap (Y on a controller)
let lastShotTime = 0;
/* ---- Player loadout: starts with ONLY the pistol. Other weapons are bought at the workbench. ---- */
const ownedWeapons = ['pistol'];
function isOwned(w){ return ownedWeapons.indexOf(w) >= 0; }
function isAuto(){ return !!WEAPONS[activeWeapon].auto; }
function fireRate(){ return WEAPONS[activeWeapon].rate * getFireRateMultiplier(); }

function updateWeaponSlots(){
  const slotsEl = document.getElementById('slots');
  const list = weaponList();
  slotsEl.innerHTML = list.map((w,i)=>{
    const empty = (mags[w] <= 0 && reserves[w] <= 0);
    return '<div class="slot'+(w===activeWeapon?' active':'')+(empty?' empty':'')+'"><span class="num">'+(i+1)+'</span>'+weaponName(w)+'</div>';
  }).join('');
  if(isTouch) buildTouchSlots();
}
function addWeapon(w){
  if(!isOwned(w)) ownedWeapons.push(w);
  // full magazine and a full reserve (topping off if it was already owned)
  mags[w] = magCap(w);
  reserves[w] = Math.max(reserves[w], WEAPONS[w].reserve);
  updateWeaponSlots();
}
// Owned weapons that still have ammo, in a fixed order (this is what 1-9 / cycling walk through)
function weaponList(){
  return WEAPON_ORDER.filter(w => isOwned(w) && (mags[w] > 0 || reserves[w] > 0));
}
function switchWeapon(w){
  if(!w || !isOwned(w) || w===activeWeapon) return;
  lastWeapon = activeWeapon;
  activeWeapon = w;
  state.reloading = false;
  lastShotTime = performance.now() - 1000/fireRate() + 150; // short raise time
  updateRedDot();
  updateWeaponSlots();
  hudDirty = true;
}
function cycleWeapon(dir){
  const list = weaponList();
  if(!list.length) return;
  const i = list.indexOf(activeWeapon);
  switchWeapon(list[((i < 0 ? 0 : i) + (dir||1) + list.length) % list.length]);
}

function updateRedDot(){
  const el = document.getElementById('crosshair');
  const on = wbGet(activeWeapon).redDot;
  el.classList.toggle('rd', on);
  document.getElementById('hud').classList.toggle('rd-active', on);
}

/* ---- ADS (Aim Down Sights) state ---- */
const ADS_FOV = 60;
const ADS_SENS = 0.5;
const ADS_SPEED = 0.6;
let adsActive = false;
let adsBlend = 0;
const ADS_BLEND_SPEED = 1/0.12;

/* ---- Sprint: Shift / DASH / L3 boosts speed, gun turns to a side pose, no shooting ----
   Each input sets its own flag; isSprinting() combines them with the rules. */
const SPRINT_MULT = 1.6;
const SPRINT_BLEND_SPEED = 1/0.15;
let sprintBlend = 0; // 0 = normal, 1 = full sprint (drives the gun Y rotation)
let sprintYaw = 0;   // Y-axis (yaw) rotation applied to the gun while sprinting
const sprintReq = {key:false, touch:false, pad:false};
let staminaLockout = false; // set when stamina runs out; cleared once it refills to 25
function isSprinting(){
  if(!state.running || crouching || adsActive || !moving || staminaLockout) return false;
  return sprintReq.key || sprintReq.touch || sprintReq.pad;
}

/* ---- Crouch (toggle with C / CROUCH / B or R3) ---- */
let crouching = false;
const EYE_STAND = EYE;
const EYE_CROUCH = EYE * 0.575; // ~57% of standing eye height
const CROUCH_SPEED_MULT = 0.5;
const CROUCH_BLEND_SPEED = 1/0.12;
let crouchBlend = 0; // 0 = standing, 1 = fully crouched
function setCrouch(on){
  if(on === crouching) return;
  crouching = on;
  if(crouching) sprintReq.pad = sprintReq.touch = false;
  hudDirty = true;
}
function lerpCrouch(dt){
  const target = crouching ? 1 : 0;
  const step = CROUCH_BLEND_SPEED*dt;
  if(crouchBlend < target) crouchBlend = Math.min(target, crouchBlend+step);
  else if(crouchBlend > target) crouchBlend = Math.max(target, crouchBlend-step);
}
function currentEye(){ return EYE_STAND + (EYE_CROUCH - EYE_STAND)*crouchBlend; }
const hipPos = new THREE.Vector3(0.35,-0.42,-0.6);
let swayX = 0, swayY = 0, kickY = 0, kickZ = 0, dipY = 0, dipRot = 0;
let sprintBobX = 0, sprintBobY = 0, sprintLean = 0, sprintTilt = 0;
// ADS: push the weapon FARther back (-Z) and slightly down so it reads as
// smaller / farther away and more of the scene is visible around it.
const adsPos = new THREE.Vector3(0,-0.234*0.7225 - 0.035,-0.9);
const hipRot = new THREE.Euler(0.1,0,0);
const adsRot = new THREE.Euler(0,0,0);
const _tmpV = new THREE.Vector3();
const hudEl = document.getElementById('hud');
const scopeCrossEl = document.getElementById('scopeCrosshair');
let _adsShown = null;
function lerpAds(dt){
  const target = adsActive ? 1 : 0;
  const step = ADS_BLEND_SPEED*dt;
  if(adsBlend < target) adsBlend = Math.min(target, adsBlend+step);
  else if(adsBlend > target) adsBlend = Math.max(target, adsBlend-step);
  const b = adsBlend;
  const fov = BASE_FOV + (ADS_FOV-BASE_FOV)*b;
  if(camera.fov !== fov){ camera.fov = fov; camera.updateProjectionMatrix(); }
  _tmpV.copy(hipPos).lerp(adsPos, b);
  // Extra ADS lift (5% of the hip/ADS vertical span), 0 at hip
  const adsLift = (adsPos.y - hipPos.y) * 0.05 * b;
  // Crouch: drop the weapon to match the lowered eye height
  const crouchDrop = -0.16 * crouchBlend;
  gun.position.set(_tmpV.x + swayX + sprintBobX, _tmpV.y + swayY + kickY + dipY + sprintBobY + adsLift + crouchDrop, _tmpV.z + kickZ);
  // Sprint pose: pistols pitch up (sprintTilt), long guns yaw sideways (sprintYaw)
  gun.rotation.set(hipRot.x*(1-b) + adsRot.x*b + state.recoil*0.1 + dipRot - sprintTilt, sprintYaw, sprintLean);
  // The aiming reticle is a screen-centered 2D overlay for every weapon while ADS.
  const adsOn = b > 0.88;
  if(adsOn !== _adsShown){
    _adsShown = adsOn;
    hudEl.classList.toggle('ads-active', adsOn);
    scopeCrossEl.classList.toggle('show', adsOn);
  }
  scopeGroup.visible = wbGet(activeWeapon).redDot;
}
function resetAds(){
  adsActive = false;
  adsBlend = 0;
  camera.fov = BASE_FOV;
  camera.updateProjectionMatrix();
  _adsShown = null;
  hudEl.classList.remove('ads-active');
  scopeCrossEl.classList.remove('show');
}

/* ============================ SHOOTING ============================ */
const _ray = new THREE.Raycaster();
_ray.near = 0.1; _ray.far = 200;
const _shotOrigin = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _pelletDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _shotTargets = [];

// Current bullet spread (radians) for the active weapon
function currentSpread(){
  const W = WEAPONS[activeWeapon];
  let s = W.spread;
  if(adsBlend > 0.5) s = (W.adsSpread !== undefined) ? W.adsSpread : s * 0.35;
  if(crouching) s *= 0.8;
  if(wbGet(activeWeapon).vGrip) s *= 0.8;
  if(!player.grounded) s *= 1.6;
  return s;
}

function shoot(){
  if(!state.running) return;
  if(state.reloading) return;
  if(state.rpgReloading && activeWeapon === 'rpg') return;
  if(isSprinting()) return;
  const W = WEAPONS[activeWeapon];
  const nowMs = performance.now();
  if(nowMs - lastShotTime < 1000/fireRate()) return;
  lastShotTime = nowMs;

  if(mags[activeWeapon] <= 0){
    playEmpty();
    if(reserves[activeWeapon] > 0) startReload();
    hudDirty = true;
    return;
  }
  mags[activeWeapon]--;
  state.shotsFired++;
  hudDirty = true;
  if(typeof padRumble === 'function') padRumble(activeWeapon==='rpg' ? 0.9 : 0.25, activeWeapon==='rpg' ? 0.6 : 0.15, activeWeapon==='rpg' ? 180 : 60);

  // RPG: fire a rocket projectile, then the launcher reloads itself (see rpg.js / main.js)
  if(activeWeapon === 'rpg'){
    state.recoil = 2.0; state.muzzleT = 0.1;
    playRPGShot();
    spawnRPGRocket();
    state.rpgReloading = true;
    state.rpgReloadT = 0;
    state.rpgFullReload = (mags.rpg <= 0);
    state.rpgReloadDur = state.rpgFullReload ? 3 : 1;
    return;
  }

  const grip = wbGet(activeWeapon).vGrip ? 0.8 : 1;
  state.recoil = (W.pellets > 1 ? 1.5 : (W.dmg >= 60 ? 1.6 : 1)) * grip;
  state.muzzleT = W.pellets > 1 ? 0.08 : 0.06;
  playShot();

  // Hitscan. Bullets go through scenery and through zombies (each zombie in the
  // line is hit), but each pellet can only hit a given zombie once.
  camera.updateMatrixWorld();
  _shotOrigin.setFromMatrixPosition(camera.matrixWorld);
  _shotDir.set(0,0,-1).applyQuaternion(camera.quaternion);
  _camRight.set(1,0,0).applyQuaternion(camera.quaternion);
  _camUp.set(0,1,0).applyQuaternion(camera.quaternion);
  _shotTargets.length = 0;
  for(const z of zombies) if(z.alive) _shotTargets.push(z.group);
  if(state.boss && state.boss.alive) _shotTargets.push(state.boss.group);

  const spread = currentSpread();
  const hitThisShot = new Set(); // zombies touched by any pellet (for points/accuracy)
  let anyHead = false, anyHit = false;
  for(let p = 0; p < W.pellets; p++){
    // random point in a disc so pellets fill the cone evenly
    const a = Math.random()*Math.PI*2, r = Math.sqrt(Math.random()) * spread;
    _pelletDir.copy(_shotDir).addScaledVector(_camRight, Math.cos(a)*r).addScaledVector(_camUp, Math.sin(a)*r).normalize();
    _ray.set(_shotOrigin, _pelletDir);
    const hits = _shotTargets.length ? _ray.intersectObjects(_shotTargets, true) : [];
    const hitByPellet = new Set();
    for(const hit of hits){
      const z = findZombie(hit.object);
      if(!z || !z.alive || hitByPellet.has(z)) continue;
      hitByPellet.add(z);
      const isHead = (hit.object === z.head);
      let dmg = W.dmg * getDamageMultiplier();
      if(isHead) dmg *= getHeadshotMultiplier();
      if(Math.random() < getCritChance()) dmg *= 2;
      if(z.boss && W.pellets > 1) dmg *= 0.6; // buckshot is weaker against the boss's hide
      anyHit = true; anyHead = anyHead || isHead;
      if(!hitThisShot.has(z)){ hitThisShot.add(z); state.points += 5; }
      damageZombie(z, dmg, isHead);
    }
  }
  if(anyHit){
    state.shotsHit++;
    showHitmarker(anyHead);
    playHit();
  }
}

// Apply damage to a zombie or the boss; kills it when its health runs out.
function damageZombie(z, dmg, isHead){
  z.hp -= dmg;
  z.flash = 0.08;
  if(z.boss) updateBossBar(true);
  if(z.hp <= 0) killZombie(z, isHead);
  hudDirty = true;
}

function showHitmarker(isHead){
  const el = document.getElementById('hitmarker');
  el.classList.remove('show','headshot');
  void el.offsetWidth;
  if(isHead) el.classList.add('headshot');
  el.classList.add('show');
}

function findZombie(obj){
  let o = obj;
  while(o){
    if(o.userData.zombie) return o.userData.zombie;
    o = o.parent;
  }
  return null;
}

// Line of sight for aim assist: true if no TALL collider (trees) blocks the line.
// Low bunkers and debris never block, since bullets pass through scenery anyway.
function hasLineOfSight(ox, oz, tx, tz){
  const dx = tx-ox, dz = tz-oz;
  const len = Math.hypot(dx, dz) || 1;
  for(const c of colliders){
    if(c.height < 2) continue;
    // slab test against the collider's footprint
    let t0 = 0, t1 = len;
    const ux = dx/len, uz = dz/len;
    for(const [o,u,mn,mx] of [[ox,ux,c.minX,c.maxX],[oz,uz,c.minZ,c.maxZ]]){
      if(Math.abs(u) < 1e-8){ if(o < mn || o > mx){ t0 = 1; t1 = 0; break; } continue; }
      let a = (mn-o)/u, b = (mx-o)/u; if(a > b){ const t=a; a=b; b=t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if(t0 > t1) break;
    }
    if(t0 <= t1 && t1 > 0.3 && t0 < len - 0.3) return false;
  }
  return true;
}
