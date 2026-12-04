"use strict";
// Dead Hold: damage and regen, game flow (title, start, game over), HUD
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ DAMAGE / REGEN ============================ */
function damagePlayer(amount){
  if(!state.running) return;
  if(state.godMode){ state.health = getMaxHealth(); return; }
  // Hit Shield upgrade: half damage for a moment after each hit
  const shield = state.spawnShieldT > 0 ? 0.5 : 1.0;
  let finalDamage = amount * (1 - getDefenseReduction()) * shield;
  finalDamage = Math.max(1, finalDamage - getArmorReduction());
  state.health -= finalDamage;
  state.lastHitTime = state.seconds;
  state.damageFlash = Math.min(1, 0.45 + finalDamage/40);
  state.spawnShieldT = getSpawnShieldDuration();
  playHurt();
  if(typeof padRumble === 'function') padRumble(Math.min(1, 0.3 + finalDamage/30), 0.4, 160);
  if(state.health<=0){ state.health=0; endGame(); }
  hudDirty = true;
}

/* ============================ GAME FLOW ============================ */
function clearWorld(){
  for(const z of zombies.slice()) removeZombie(z);
  spawnQueue.length = 0;
  if(state.boss) removeBoss();
  for(let i = lightningProjectiles.length-1; i >= 0; i--) removeFireball(lightningProjectiles[i], i);
  for(const r of rpgRockets) scene.remove(r.group);
  rpgRockets.length = 0;
  updateZombieBeacons();
}
function resetGame(){
  clearWorld();
  setCrouch(false); crouchBlend = 0;
  for(const k in sprintReq) sprintReq[k] = false;
  staminaLockout = false;
  for(const k in statUpgrades) statUpgrades[k] = 0;
  for(const k in wbAttachments) delete wbAttachments[k];
  state.health=getMaxHealth(); state.stamina=getMaxStamina();
  state.wave=0; state.points=0; state.kills=0; state.headshots=0;
  state.shotsFired=0; state.shotsHit=0;
  state.seconds=0; state.lastHitTime=-99; state.lastKillTime=0;
  state.reloading=false; state.reloadT=0; state.reloadDur=1;
  state.recoil=0; state.muzzleT=0;
  state.groanTimer=0; state.damageFlash=0;
  state.bossPending=false; state.bossWarnT=0; state.bossSpawnT=0;
  state.spawnShieldT=0;
  state.rpgReloading=false; state.rpgReloadT=0; state.rpgReloadDur=0; state.rpgFullReload=false;
  state.rocketJumpT=0;
  state.paused=false;

  // Back to a lone pistol with a full magazine
  ownedWeapons.length = 0; ownedWeapons.push('pistol');
  for(const w in WEAPONS){ mags[w] = WEAPONS[w].mag; reserves[w] = WEAPONS[w].reserve; }
  activeWeapon = 'pistol'; lastWeapon = 'pistol';

  player.pos.set(0, terrainHeight(0,0) + EYE, 0); player.vel.set(0,0,0);
  player.yaw=0; player.pitch=0; player.bob=0;
  player.grounded=true;
  camera.position.copy(player.pos);
  resetAds();
  updateRedDot();
  updateWeaponSlots();
  state.over=false; state.running=true;
  // 3-second countdown before wave 1
  state.waveGap = 3.0;
  showBanner('GET READY', false);
  hudDirty = true;
}
function startGame(){
  ensureAudio();
  menuNav.closeAll();
  document.getElementById('startScreen').classList.add('hidden');
  document.getElementById('overScreen').classList.add('hidden');
  document.getElementById('pauseScreen').classList.add('hidden');
  const bs = document.getElementById('bot-score'); if(bs) bs.remove();
  resetGame();
  lastT = performance.now();
  if(lastInput !== 'pad' && !isTouch) canvas.requestPointerLock && canvas.requestPointerLock();
}
function showTitle(){
  state.running = false; state.over = false; state.paused = false;
  clearWorld();
  document.getElementById('bossBar').classList.add('hidden');
  document.getElementById('startScreen').classList.remove('hidden');
  menuNav.closeAll();
  menuNav.open(document.getElementById('startScreen'), {selector:'.btn', onStart: startGame});
}
function endGame(){
  state.running=false; state.over=true;
  resetAds();
  mouseDown = false;
  if(state.boss) removeBoss();
  releasePointer();
  const secs = Math.floor(state.seconds);
  const acc = state.shotsFired>0 ? Math.round(state.shotsHit/state.shotsFired*100) : 0;
  document.getElementById('oWave').textContent = state.wave;
  document.getElementById('oKills').textContent = state.kills;
  document.getElementById('oPoints').textContent = state.points;
  document.getElementById('oHead').textContent = state.headshots;
  document.getElementById('oTime').textContent = Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
  document.getElementById('oAcc').textContent = acc+'%';
  document.getElementById('bossBar').classList.add('hidden');
  document.getElementById('waveCountdown').classList.remove('show');
  document.getElementById('overScreen').classList.remove('hidden');
  menuNav.closeAll();
  menuNav.open(document.getElementById('overScreen'), {selector:'.btn', onStart: startGame});
  if(window.botScore){
    try{ window.botScore({wave:state.wave, kills:state.kills, points:state.points, headshots:state.headshots, seconds:secs}); }catch(e){}
  }
}

/* ============================ HUD ============================ */
// The HUD is redrawn once per frame at most, and only when something set hudDirty.
const hudCache = {};
const $ = id => document.getElementById(id);
function setNum(id,val){ if(hudCache[id]!==val){ hudCache[id]=val; $(id).textContent=val; } }
function setStyle(id, prop, val){ const k = id+'.'+prop; if(hudCache[k]!==val){ hudCache[k]=val; $(id).style[prop]=val; } }
function setClass(id, cls, on){ const k = id+'#'+cls; if(hudCache[k]!==on){ hudCache[k]=on; $(id).classList.toggle(cls, on); } }
function showToast(msg, dur){
  const el = $('toast');
  if(!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(()=>{ el.classList.remove('show'); }, dur || 2000);
}
function updateHUD(){
  hudDirty = false;
  const maxH = getMaxHealth(), maxS = getMaxStamina();
  setStyle('healthFill', 'transform', 'scaleX('+(Math.max(0,state.health)/maxH).toFixed(3)+')');
  setStyle('stamFill', 'transform', 'scaleX('+(Math.max(0,state.stamina)/maxS).toFixed(3)+')');
  setClass('stamFill', 'out', staminaLockout);
  setNum('healthNum', Math.max(0,Math.round(state.health)));
  setNum('wave', state.wave);
  setNum('points', state.points);
  setNum('kills', state.kills);
  setNum('headshots', state.headshots);
  let left = spawnQueue.length;
  for(const z of zombies) if(z.alive) left++;
  if(state.boss && state.boss.alive) left++;
  setNum('zombiesLeft', left);
  const w = activeWeapon;
  const mag = Math.floor(mags[w]), cap = magCap(w);
  setNum('mag', mag);
  setNum('reserve', Math.floor(Math.max(0, reserves[w])));
  setNum('weaponName', weaponName(w));
  setClass('ammo', 'low', mag <= cap*0.25);
  setClass('ammo', 'empty', mag <= 0 && reserves[w] <= 0);
  setClass('crouchInd', 'show', crouching);
  // RPG / regular reload bar
  const showReload = (w === 'rpg' && state.rpgReloading) || state.reloading;
  setClass('rpgReload', 'show', showReload);
  if(showReload){
    const p = w === 'rpg' && state.rpgReloading ? state.rpgReloadT / state.rpgReloadDur : state.reloadT / state.reloadDur;
    setStyle('rpgReloadFill', 'transform', 'scaleX('+Math.min(1, p).toFixed(2)+')');
  }
}
