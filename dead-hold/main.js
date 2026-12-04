"use strict";
// Dead Hold: the main loop, resize, buttons, start-up
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ ADAPTIVE QUALITY ============================ */
// Every 2 seconds look at the average frame time: drop the render resolution a
// step when it's slow, raise it again when there's plenty of headroom.
const perf = {t:0, frames:0, goodStreak:0};
function adaptQuality(dt){
  perf.t += dt; perf.frames++;
  if(perf.t < 2) return;
  const fps = perf.frames / perf.t;
  perf.t = 0; perf.frames = 0;
  if(fps < 45){ quality.set(quality.ratio - 0.125); perf.goodStreak = 0; }
  else if(fps > 57){ if(++perf.goodStreak >= 3){ quality.set(quality.ratio + 0.125); perf.goodStreak = 0; } }
  else perf.goodStreak = 0;
}

/* ============================ MAIN LOOP ============================ */
let lastT = performance.now();
let shownModel = null;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0,0,0,'YXZ');
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _move = new THREE.Vector3();
const cdEl = document.getElementById('waveCountdown'), cdNumEl = document.getElementById('cdNum');
const vignetteEl = document.getElementById('vignette');

function loop(){
  requestAnimationFrame(loop);
  const nowMs = performance.now();
  let dt = (nowMs - lastT)/1000;
  lastT = nowMs;
  if(dt > 0.05) dt = 0.05;
  if(document.hidden) return;

  // flicker lights always
  for(const f of flickerLights){
    f.next -= dt;
    if(f.next<=0){ f.next = 0.05+Math.random()*0.2; f.phase = Math.random(); }
    const flick = 0.7 + 0.3*Math.sin(nowMs*0.008 + f.phase*10) + (Math.random()-0.5)*0.25;
    f.light.intensity = f.base * Math.max(0.3, flick);
  }

  // controller: read once per frame (drives menus when one is open, gameplay otherwise)
  gpUpdate(dt);
  updateSettingsSticks();

  if(!state.running){
    renderer.render(scene, camera);
    return;
  }
  adaptQuality(dt);
  state.seconds += dt;

  /* ---- weapon viewmodel: swap the model only when the weapon changes ---- */
  if(shownModel !== activeWeapon){
    for(const m of Object.values(weaponModels)) if(m.parent === gun) gun.remove(m);
    gun.add(weaponModels[activeWeapon] || weaponModels.pistol);
    shownModel = activeWeapon;
  }

  /* ---- boss warning / spawn ---- */
  if(state.bossPending){
    state.bossWarnT -= dt;
    if(state.bossWarnT <= 0){
      state.bossSpawnT -= dt;
      if(state.bossSpawnT <= 0){
        state.bossPending = false;
        spawnBoss(state.wave);
      }
    }
  }

  /* ---- reload ---- */
  if(state.reloading){
    state.reloadT += dt;
    hudDirty = true;
    if(state.reloadT >= state.reloadDur){
      state.reloading = false;
      refillMag(activeWeapon);
      updateWeaponSlots();
    }
  }
  // Out of everything on this gun? Switch to one that still has ammo.
  if(mags[activeWeapon] <= 0 && reserves[activeWeapon] <= 0 && !state.reloading && !state.rpgReloading){
    const list = weaponList();
    if(list.length) switchWeapon(list[0]);
  }

  if(state.rocketJumpT > 0) state.rocketJumpT = Math.max(0, state.rocketJumpT - dt);
  if(state.spawnShieldT > 0) state.spawnShieldT = Math.max(0, state.spawnShieldT - dt);

  /* ---- RPG reload animation ---- */
  if(state.rpgReloading) updateRpgReload(dt);

  /* ---- auto fire (held trigger on automatic weapons) ---- */
  if((mouseDown || (isTouch && fireHeld)) && isAuto()) shoot();

  /* ---- spawning (a few at a time) ---- */
  updateSpawning(dt);

  /* ---- wave gap countdown (also handles "wave cleared") ---- */
  const waveClear = zombies.length===0 && spawnQueue.length===0 && !state.boss && !state.bossPending;
  if(waveClear && state.waveGap <= 0) state.waveGap = state.wave === 0 ? 3 : WAVE_GAP;
  if(waveClear && state.waveGap > 0){
    state.waveGap -= dt;
    if(state.waveGap <= 0) startWave(state.wave + 1);
  }
  const showCd = waveClear && state.waveGap > 0 && state.wave > 0;
  if(showCd !== cdEl.classList.contains('show')) cdEl.classList.toggle('show', showCd);
  if(showCd){
    const cdVal = String(Math.ceil(state.waveGap));
    if(cdNumEl.textContent !== cdVal) cdNumEl.textContent = cdVal;
  }

  /* ---- movement input: keyboard + touch stick + controller stick ---- */
  _e.set(0, player.yaw, 0); _q.setFromEuler(_e);
  _fwd.set(0,0,-1).applyQuaternion(_q);
  _right.set(1,0,0).applyQuaternion(_q);
  _move.set(0,0,0);
  let kx = (keys['d']?1:0) - (keys['a']?1:0), ky = (keys['w']?1:0) - (keys['s']?1:0);
  if(kx || ky){ const l = Math.hypot(kx, ky); kx /= l; ky /= l; }
  // analog sticks keep their magnitude, so a gentle push walks slowly
  const mx = kx + joyVec.x + gp.move.x;
  const my = ky - joyVec.y + gp.move.y;
  _move.addScaledVector(_right, mx).addScaledVector(_fwd, my);
  const mlen = _move.length();
  if(mlen > 1) _move.divideScalar(mlen);
  moving = mlen > 0.05;

  /* ---- sprint + stamina ---- */
  const sprinting = isSprinting();
  const maxStam = getMaxStamina();
  if(sprinting){
    state.stamina = Math.max(0, state.stamina - 25*dt);
    if(state.stamina <= 0) staminaLockout = true; // out of breath until it's back to 25
    hudDirty = true;
  } else if(state.stamina < maxStam){
    state.stamina = Math.min(maxStam, state.stamina + getStaminaRegenRate()*dt);
    if(staminaLockout && state.stamina >= 25) staminaLockout = false;
    hudDirty = true;
  }
  {
    const want = sprinting ? 1 : 0;
    const sStep = SPRINT_BLEND_SPEED*dt;
    sprintBlend = sprintBlend < want ? Math.min(want, sprintBlend+sStep) : Math.max(want, sprintBlend-sStep);
  }
  lerpCrouch(dt);

  let speed = 4.2 * getSpeedMultiplier();
  if(adsActive) speed *= ADS_SPEED;
  if(sprinting) speed *= SPRINT_MULT;
  if(crouchBlend > 0.01) speed *= (1 - CROUCH_SPEED_MULT * crouchBlend);
  const tvx = _move.x * speed, tvz = _move.z * speed;

  if(!player.grounded){
    // air control: strong during a rocket jump (3s after an RPG blast), slight otherwise
    const thrust = state.rocketJumpT > 0 ? 8.0 : 1.5;
    const drag = state.rocketJumpT > 0 ? 0.3 : 0.1;
    if(moving){ player.vel.x += tvx * thrust * dt; player.vel.z += tvz * thrust * dt; }
    player.vel.x *= Math.max(0, 1 - drag*dt);
    player.vel.z *= Math.max(0, 1 - drag*dt);
  } else {
    const k = 1 - Math.pow(0.001, dt);
    player.vel.x += (tvx - player.vel.x) * k;
    player.vel.z += (tvz - player.vel.z) * k;
  }
  _move.set(player.pos.x + player.vel.x*dt, player.pos.y, player.pos.z + player.vel.z*dt);
  resolveCollision(_move);
  player.pos.x = _move.x; player.pos.z = _move.z;

  // jump / gravity: land back on the terrain surface (eye height follows crouch)
  const eye = currentEye();
  const groundY = terrainHeight(player.pos.x, player.pos.z);
  if(!player.grounded){
    player.vel.y -= GRAVITY*dt;
    player.pos.y += player.vel.y*dt;
    if(player.pos.y <= groundY + EYE){
      player.pos.y = groundY + EYE;
      player.vel.y = 0;
      player.grounded = true;
    }
  } else {
    player.pos.y = groundY + EYE;
  }

  // head bob (subtle vertical bob only while moving)
  if(moving && player.grounded) player.bob += dt * (sprinting ? 12 : 9);
  const bobY = (moving && player.grounded) ? Math.sin(player.bob)*0.03 : 0;
  camera.position.set(player.pos.x, player.pos.y - (EYE - eye) + bobY, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);

  /* ---- viewmodel: recoil, sway, sprint pose, reload dip ---- */
  if(state.recoil>0) state.recoil = Math.max(0, state.recoil - dt*8);
  swayX = (moving && player.grounded) ? Math.sin(state.seconds * 10) * 0.05 : 0;
  swayY = 0;
  const pistolLike = (activeWeapon === 'pistol' || activeWeapon === 'deagle');
  sprintLean = 0;
  sprintTilt = pistolLike ? -sprintBlend * 1.15 : 0;  // pistols point up at the sky
  sprintYaw  = pistolLike ? 0 : sprintBlend * 1.15;   // long guns swing across the body
  kickZ = state.recoil * 0.05;
  kickY = state.recoil * 0.03;
  dipY = 0; dipRot = 0;
  if(state.reloading){
    const dip = Math.sin(Math.min(1, state.reloadT / state.reloadDur) * Math.PI);
    dipY = -0.22 * dip;
    dipRot = 0.55 * dip;
  }
  lerpAds(dt);

  // Muzzle flash
  if(state.muzzleT>0){
    state.muzzleT -= dt;
    const f = Math.max(0, state.muzzleT/0.05);
    const sup = wbGet(activeWeapon).suppressor ? 0.45 : 1;
    flash.visible = true;
    flashMat.opacity = f * sup;
    flashLight.intensity = 12*f * sup;
    flash.scale.setScalar((0.8+Math.random()*0.6) * sup);
    flashSprite.visible = true;
    flashSpriteMat.opacity = f * sup;
    flashSprite.scale.setScalar((0.25 + Math.random()*0.15) * sup);
  } else if(flash.visible){
    flash.visible=false; flashMat.opacity=0; flashLight.intensity=0;
    flashSprite.visible=false; flashSpriteMat.opacity=0;
  }

  /* ---- health regen (4s after the last hit) ---- */
  if(state.seconds - state.lastHitTime > 4 && state.health < getMaxHealth()){
    state.health = Math.min(getMaxHealth(), state.health + getRegenRate()*dt);
    hudDirty = true;
  }

  /* ---- damage flash ---- */
  if(state.damageFlash>0 || vignetteEl.style.opacity !== '0'){
    state.damageFlash = Math.max(0, state.damageFlash - dt*2.2);
    vignetteEl.style.opacity = state.damageFlash.toFixed(2);
  }

  /* ---- world ---- */
  wbUpdateNear();
  if(isTouch) updateTouchSlots();
  updateZombies(dt);
  updateRPGRockets(dt);
  updateParticles(dt);
  updateBoss(dt);
  updateLightningProjectiles(dt);
  updateZombieBeacons();

  /* ---- groans ---- */
  state.groanTimer -= dt;
  if(state.groanTimer<=0){
    state.groanTimer = 2 + Math.random()*3;
    const alive = zombies.filter(z=>z.alive);
    if(alive.length){
      const z = alive[Math.floor(Math.random()*alive.length)];
      if(z.group.position.distanceTo(camera.position) < 18) playGroan();
    }
  }

  if(hudDirty) updateHUD();
  renderer.render(scene, camera);
}

/* ---- RPG reload: the rocket slides back in, then the magazine refills ---- */
function updateRpgReload(dt){
  state.rpgReloadT += dt;
  if(activeWeapon === 'rpg') hudDirty = true;
  const p = Math.min(1, state.rpgReloadT / state.rpgReloadDur);
  const rpgModel = weaponModels.rpg;
  const body = rpgModel.children[0], tip = rpgModel.children[1];
  let slide;
  if(state.rpgFullReload) slide = p < 0.5 ? Math.sin(p/0.5 * Math.PI*0.5) * 0.3 : 0.3 - Math.sin((p-0.5)/0.5 * Math.PI*0.5) * 0.3;
  else slide = Math.sin(p * Math.PI) * 0.15;
  if(body && tip){ body.position.z = -0.12 + slide; tip.position.z = -0.25 + slide; }
  if(p >= 1){
    state.rpgReloading = false;
    state.rpgReloadT = 0;
    state.rpgFullReload = false;
    if(mags.rpg === 0) refillMag('rpg');
    if(body && tip){ body.position.z = -0.12; tip.position.z = -0.25; }
    hudDirty = true;
  }
}

/* ============================ BUTTONS ============================ */
document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('restartBtn').addEventListener('click', startGame);
document.getElementById('overTitleBtn').addEventListener('click', showTitle);
document.getElementById('calibStartBtn').addEventListener('click', openSettings);

/* ============================ INIT ============================ */
document.body.dataset.input = lastInput;
refreshPrompts();
updateWeaponSlots();
updateHUD();
showTitle();
requestAnimationFrame(loop);
