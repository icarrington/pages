"use strict";
// Dead Hold: zombie models, waves, spawning, death effects, zombie AI (updateZombies) and beacons
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ ZOMBIE FACTORY ============================ */
const geoBody = new THREE.BoxGeometry(0.6,0.9,0.6);
const geoHead = new THREE.BoxGeometry(0.3,0.3,0.3);
const geoArm  = new THREE.BoxGeometry(0.14,0.7,0.14);
const geoLeg  = new THREE.BoxGeometry(0.18,0.7,0.18);
const geoEye  = new THREE.BoxGeometry(0.06,0.06,0.06);

const zBodyMat = new THREE.MeshLambertMaterial({color:0x4a5a3a});
const zHeadMat = new THREE.MeshLambertMaterial({color:0x5a6a48});
const zRunnerBodyMat = new THREE.MeshLambertMaterial({color:0x6a3a32});
const zArmMat  = new THREE.MeshLambertMaterial({color:0x42523a});
const zEyeMat  = new THREE.MeshLambertMaterial({color:0x330000, emissive:0xff2a1e, emissiveIntensity:2.2});

function makeZombie(runner){
  const g = new THREE.Group();
  // Body and head get their own material copy so the hit flash only lights up
  // the zombie that was shot (they used to share one material, so all of them flashed).
  const bodyMat = (runner ? zRunnerBodyMat : zBodyMat).clone();
  const headMat = zHeadMat.clone();
  const armMat  = zArmMat;
  const eyeMat  = zEyeMat;

  const body = new THREE.Mesh(geoBody, bodyMat); body.position.y=0.45; g.add(body);
  const head = new THREE.Mesh(geoHead, headMat); head.position.y=1.05; g.add(head);
  const e1 = new THREE.Mesh(geoEye, eyeMat); e1.position.set(-0.08,1.08,0.16); g.add(e1);
  const e2 = new THREE.Mesh(geoEye, eyeMat); e2.position.set(0.08,1.08,0.16); g.add(e2);
  const aL = new THREE.Mesh(geoArm, armMat); aL.position.set(-0.4,0.6,0.1); aL.rotation.x=-0.5; g.add(aL);
  const aR = new THREE.Mesh(geoArm, armMat); aR.position.set(0.4,0.6,0.1); aR.rotation.x=-0.5; g.add(aR);
  const lL = new THREE.Mesh(geoLeg, armMat); lL.position.set(-0.16,0.35,0); g.add(lL);
  const lR = new THREE.Mesh(geoLeg, armMat); lR.position.set(0.16,0.35,0); g.add(lR);
  return {group:g, body, head, aL, aR, lL, lR, bodyMat, headMat, armMat, eyeMat};
}

function killZombie(z, isHead){
  if(!z.alive) return;
  z.alive = false;
  z.dying = true; z.deathT = 0;
  state.kills++;
  const pm = getPointMultiplier();
  state.points += Math.floor(60 * pm);
  if(isHead){ state.headshots++; state.points += Math.floor(90 * pm); }
  state.lastKillTime = state.seconds;
  const heal = getKillHeal();
  if(heal > 0) state.health = Math.min(getMaxHealth(), state.health + heal);
  if(z.boss){
    state.points += Math.floor((500 + 125*Math.floor(state.wave/5)) * pm);
    spawnParticleBurst(z.group.position, true);
    playThud();
    if(typeof padRumble === 'function') padRumble(1, 1, 450);
    showToast('BOSS DOWN', 2200);
  } else {
    spawnParticleBurst(z.group.position);
  }
  hudDirty = true;
}

/* ============================ WAVES ============================ */
// Difficulty curve: zombies get ~10% more health per wave and steadily faster,
// but their speed is capped below your sprint speed so you can always break away.
function waveZombieHp(n){ return Math.round(100 * (1 + 0.10*(n-1))); }
function waveZombieSpeed(n){ return Math.min(4.6, 2.3 + 0.16*(n-1)); }
function waveRunnerChance(n){ return n < 4 ? 0 : Math.min(0.3, 0.08 + 0.02*(n-4)); }
function waveZombieDamage(n){ return 1 + 0.03*(n-1); }
const WAVE_GAP = 12; // seconds between waves (skippable)

function startWave(n){
  state.wave = n;
  state.waveGap = 0;
  state.spawnT = 0;
  const count = 5 + n * 3;
  const hp = waveZombieHp(n);
  const speed = waveZombieSpeed(n);
  const runnerP = waveRunnerChance(n);
  for(let i=0;i<count;i++){
    const runner = Math.random() < runnerP;
    spawnQueue.push({
      speed: speed * (runner ? 1.35 : 1),
      hp: Math.round(hp * (runner ? 0.75 : 1)),
      runner
    });
  }
  showBanner('WAVE ' + n);
  if(n % 5 === 0){
    state.bossPending = true;
    state.bossWarnT = 2.0;
    state.bossSpawnT = 1.0;
    showBanner('⚠ BOSS INCOMING', true);
  }
  // Start-of-wave upgrades: Field Medic heal and Starting Ammo spare magazines
  const medic = getWaveHeal();
  if(medic > 0 && n > 1) state.health = Math.min(getMaxHealth(), state.health + getMaxHealth()*medic);
  const spare = getStartAmmoBonus();
  if(spare > 0 && n > 1){
    for(const w of ownedWeapons) reserves[w] += WEAPONS[w].mag * spare;
    updateWeaponSlots();
  }
  hudDirty = true;
}
// Skip the rest of the countdown between waves
function skipWaveGap(){
  if(state.running && state.waveGap > 0.5 && zombies.length===0 && spawnQueue.length===0 && !state.boss){
    state.waveGap = 0.01;
  }
}
function showBanner(text, boss){
  const el = document.getElementById('waveBanner');
  el.textContent = text;
  el.classList.toggle('boss', !!boss);
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

/* ============================ SPAWN / UPDATE ZOMBIES ============================ */
// Pull zombies out of the queue a few at a time so a wave streams in instead of popping in at once.
function updateSpawning(dt){
  if(!spawnQueue.length) return;
  state.spawnT -= dt;
  if(state.spawnT > 0) return;
  let alive = 0;
  for(const z of zombies) if(z.alive) alive++;
  if(alive >= MAX_ZOMBIES) return;
  spawnZombie(spawnQueue.shift());
  state.spawnT = Math.max(0.12, 0.35 - state.wave*0.012);
}
// A spawn point 15-30m from the player that isn't inside scenery
function findSpawnPoint(){
  for(let tries=0; tries<12; tries++){
    const angle = Math.random() * Math.PI * 2;
    const dist = 15 + Math.random() * 15;
    const x = Math.max(-ARENA+2, Math.min(ARENA-2, player.pos.x + Math.cos(angle) * dist));
    const z = Math.max(-ARENA+2, Math.min(ARENA-2, player.pos.z + Math.sin(angle) * dist));
    if(!zombieBlocked(x, z, 0.6) && Math.hypot(x-player.pos.x, z-player.pos.z) > 10) return {x, z};
  }
  return {x: player.pos.x > 0 ? -ARENA+4 : ARENA-4, z: player.pos.z > 0 ? -ARENA+4 : ARENA-4};
}
function spawnZombie(data){
  data = data || {};
  const p = (data.x !== undefined) ? data : findSpawnPoint();
  const z = makeZombie(!!data.runner);
  z.group.position.set(p.x, terrainHeight(p.x, p.z), p.z);
  z.group.userData.zombie = z;
  z.speed = data.speed || waveZombieSpeed(state.wave || 1);
  z.hp = data.hp || waveZombieHp(state.wave || 1);
  z.maxHp = z.hp;
  z.runner = !!data.runner;
  z.alive = true; z.dying = false; z.deathT = 0;
  z.flash = 0;
  z.attackCd = 0.4;
  z.bobPhase = Math.random()*Math.PI*2;
  z.speedVar = 0.85 + Math.random()*0.35;   // per-zombie variety (0.85-1.2)
  z.detourTimer = 0;
  z.detourDir = Math.random() < 0.5 ? 1 : -1;
  z.track = {t: state.seconds, x: p.x, z: p.z, dist: 0};
  z.group.rotation.y = Math.atan2(player.pos.x - p.x, player.pos.z - p.z);
  if(z.runner){ z.group.scale.set(0.92, 0.92, 0.92); }
  scene.add(z.group);
  zombies.push(z);
}
function removeZombie(z){
  const idx = zombies.indexOf(z);
  if(idx>=0) zombies.splice(idx,1);
  scene.remove(z.group);
  z.bodyMat.dispose(); z.headMat.dispose();
}

/* ---- death particle burst (pooled) ---- */
const P_MAX = 40;
const pGeo = new THREE.BoxGeometry(0.08,0.08,0.08);
const pMat = new THREE.MeshBasicMaterial({color:0x6b8a4a});
const pMatRed = new THREE.MeshBasicMaterial({color:0xff3b2f});
const particles = [];
for(let i=0;i<P_MAX;i++){
  const m = new THREE.Mesh(pGeo, pMat);
  m.visible = false; scene.add(m);
  particles.push({m, vel:new THREE.Vector3(), life:0, floor:0});
}
function spawnParticleBurst(pos, red){
  let n = 0;
  for(const p of particles){
    if(p.life>0) continue;
    p.m.visible = true;
    p.m.material = red ? pMatRed : pMat;
    p.m.position.copy(pos); p.m.position.y += 0.8;
    p.floor = terrainHeight(pos.x, pos.z) + 0.04;
    p.vel.set((Math.random()-0.5)*4, Math.random()*4+1, (Math.random()-0.5)*4);
    p.life = 0.5 + Math.random()*0.3;
    if(++n>=10) break;
  }
}
function updateParticles(dt){
  for(const p of particles){
    if(p.life<=0) continue;
    p.life -= dt;
    if(p.life<=0){ p.m.visible=false; continue; }
    p.vel.y -= 9*dt;
    p.m.position.addScaledVector(p.vel, dt);
    if(p.m.position.y<p.floor) p.m.position.y=p.floor;
  }
}

/* ============================ ZOMBIE AI ============================ */
// Called every frame from loop() in main.js: movement, pathing, anti-stuck, attacks, death animation.
function updateZombies(dt){
  for(let zi = zombies.length - 1; zi >= 0; zi--){
    const z = zombies[zi];
    if(z.dying){
      z.deathT += dt;
      const p = Math.min(1, z.deathT/0.6);
      z.group.rotation.x = p*Math.PI/2;
      z.group.position.y = terrainHeight(z.group.position.x, z.group.position.z) - p*0.4;
      if(p>=1) removeZombie(z);
      continue;
    }
    if(!z.alive) continue;

    // Hit flash (only on this zombie's own materials)
    if(z.flash>0){
      z.flash -= dt;
      const f = Math.max(0, z.flash/0.08);
      z.bodyMat.emissive.setRGB(f, f*0.2, f*0.1);
      z.headMat.emissive.setRGB(f, f*0.2, f*0.1);
    } else if(z.bodyMat.emissive.r !== 0){
      z.bodyMat.emissive.setRGB(0,0,0);
      z.headMat.emissive.setRGB(0,0,0);
    }

    const pos = z.group.position;
    const dx = player.pos.x - pos.x;
    const dz = player.pos.z - pos.z;
    const dist = Math.hypot(dx,dz);
    z.group.rotation.y = Math.atan2(dx,dz);

    if(dist > 0.9){
      const step = z.speed * z.speedVar * getZombieSlowMultiplier() * dt;
      const ux = dx/dist, uz = dz/dist;
      const px = -uz, pz = ux;          // perpendicular (left of facing)
      let dirX = ux, dirZ = uz;
      // Detour: steer mostly sideways for a moment after getting stuck
      if(z.detourTimer > 0){
        z.detourTimer -= dt;
        dirX = ux * 0.35 + px * z.detourDir * 0.9;
        dirZ = uz * 0.35 + pz * z.detourDir * 0.9;
      }
      // Separation: push away from zombies that are too close so they don't stack into one blob
      for(const o of zombies){
        if(o === z || !o.alive) continue;
        const ox = pos.x - o.group.position.x, oz = pos.z - o.group.position.z;
        const d2 = ox*ox + oz*oz;
        if(d2 < 0.81 && d2 > 1e-6){ const d = Math.sqrt(d2); dirX += ox/d * (0.9-d) * 1.6; dirZ += oz/d * (0.9-d) * 1.6; }
      }
      const dl = Math.hypot(dirX, dirZ) || 1;
      dirX /= dl; dirZ /= dl;

      const nx = pos.x + dirX * step;
      const nz = pos.z + dirZ * step;
      if(!zombieBlocked(nx, nz)){
        pos.x = nx; pos.z = nz;
      } else {
        // slide: perpendicular either way, then x-only, then z-only
        const cands = [
          [pos.x + px * z.detourDir * step, pos.z + pz * z.detourDir * step],
          [pos.x - px * z.detourDir * step, pos.z - pz * z.detourDir * step],
          [pos.x + dirX * step, pos.z],
          [pos.x, pos.z + dirZ * step]
        ];
        for(const c of cands){
          if(!zombieBlocked(c[0], c[1])){ pos.x = c[0]; pos.z = c[1]; break; }
        }
      }

      // Anti-stuck: every 0.5s, if it barely moved, take a detour
      const tr = z.track;
      tr.dist += Math.hypot(pos.x - tr.x, pos.z - tr.z);
      tr.x = pos.x; tr.z = pos.z;
      if(state.seconds - tr.t >= 0.5){
        if(tr.dist < 0.12 * (z.speed/2.3)){
          z.detourTimer = 1.0;
          z.detourDir = Math.random() < 0.5 ? 1 : -1;
        }
        tr.t = state.seconds;
        tr.dist = 0;
      }

      // Walk bob on top of the terrain
      z.bobPhase += dt * (z.runner ? 9 : 6);
      pos.y = terrainHeight(pos.x, pos.z) + Math.abs(Math.sin(z.bobPhase))*0.06;
      z.aL.rotation.x = -0.5 + Math.sin(z.bobPhase)*0.2;
      z.aR.rotation.x = -0.5 - Math.sin(z.bobPhase)*0.2;
    } else {
      // Attack
      z.attackCd -= dt;
      z.aL.rotation.x = -1.2;
      z.aR.rotation.x = -1.2;
      if(z.attackCd<=0){
        z.attackCd = 0.6 + Math.random()*0.3;
        damagePlayer((10 + Math.random()*8) * waveZombieDamage(state.wave));
      }
    }
  }
}

/* ============================ ZOMBIE BEACONS ============================ */
// Tall beams over the last couple of zombies so they're easy to find.
// Two pooled beams, no lights: adding/removing lights forced every material to
// recompile, which caused a stutter right at the end of each wave.
const BEACONS = [];
{
  const geo = new THREE.CylinderGeometry(0.35, 0.35, 8, 16, 1, true);
  const mat = new THREE.MeshBasicMaterial({color:0xff4422, transparent:true, opacity:0.35, blending:THREE.AdditiveBlending, depthWrite:false, side:THREE.DoubleSide});
  const sprMat = new THREE.SpriteMaterial({color:0xff2200, transparent:true, opacity:0.9, blending:THREE.AdditiveBlending, depthWrite:false, depthTest:false});
  for(let i=0;i<2;i++){
    const grp = new THREE.Group();
    const cyl = new THREE.Mesh(geo, mat); cyl.position.y = 4; grp.add(cyl);
    const spr = new THREE.Sprite(sprMat); spr.position.y = 8.2; spr.scale.set(1.2, 1.2, 1); grp.add(spr);
    grp.visible = false;
    scene.add(grp);
    BEACONS.push(grp);
  }
}
function updateZombieBeacons(){
  const targets = [];
  let alive = 0;
  for(const z of zombies) if(z.alive){ alive++; if(targets.length < 2) targets.push(z); }
  if(state.boss && state.boss.alive){ alive++; if(targets.length < 2) targets.push(state.boss); }
  const show = alive > 0 && alive < 3 && spawnQueue.length === 0;
  for(let i=0;i<BEACONS.length;i++){
    const b = BEACONS[i], t = show ? targets[i] : null;
    b.visible = !!t;
    if(t) b.position.set(t.group.position.x, t.group.position.y, t.group.position.z);
  }
}
