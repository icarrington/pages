"use strict";
// Dead Hold: RPG rockets, explosions and rocket jumping
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ RPG ROCKET SYSTEM ============================ */
const rpgRockets = [];
const rpgRocketGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.35, 10);
const rpgRocketMat = new THREE.MeshLambertMaterial({color: 0x8899aa, emissive: 0x223344, emissiveIntensity: 0.3});
const rpgRocketTipGeo = new THREE.ConeGeometry(0.06, 0.15, 10);
const rpgRocketTipMat = new THREE.MeshLambertMaterial({color: 0xaabbcc});
const rpgExhaustGeo = new THREE.SphereGeometry(0.08, 8, 8);
const rpgExhaustMat = new THREE.MeshBasicMaterial({color: 0xffaa33, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false});
const rpgExplosionGeo = new THREE.SphereGeometry(1, 16, 16);
const rpgExplosionMat = new THREE.MeshBasicMaterial({color: 0xffcc44, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false});
const rpgExplosionGlowGeo = new THREE.SphereGeometry(1.5, 16, 16);
const rpgExplosionGlowMat = new THREE.MeshBasicMaterial({color: 0xff6611, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false});

function spawnRPGRocket(){
  const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(camera.matrixWorld);
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);

  const rocket = new THREE.Group();
  const body = new THREE.Mesh(rpgRocketGeo, rpgRocketMat);
  body.rotation.x = Math.PI / 2;
  rocket.add(body);
  const tip = new THREE.Mesh(rpgRocketTipGeo, rpgRocketTipMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = -0.25;
  rocket.add(tip);
  const exhaust = new THREE.Mesh(rpgExhaustGeo, rpgExhaustMat);
  exhaust.position.z = 0.25;
  rocket.add(exhaust);

  rocket.position.copy(origin).addScaledVector(dir, 0.5);
  scene.add(rocket);

  rpgRockets.push({
    group: rocket,
    pos: rocket.position.clone(),
    vel: dir.clone().multiplyScalar(25),
    alive: true,
    age: 0,
    firedByPlayer: true
  });
}

function playRPGShot(){
  ensureAudio();
  if(!audioCtx) return;
  const t = audioCtx.currentTime;
  // Whoosh: filtered noise burst
  const bufLen = audioCtx.sampleRate * 0.4;
  const buf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for(let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filt = audioCtx.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.setValueAtTime(800, t);
  filt.frequency.exponentialRampToValueAtTime(200, t + 0.4);
  filt.Q.value = 2;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.35, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  src.connect(filt); filt.connect(gain); gain.connect(audioCtx.destination);
  src.start(t); src.stop(t + 0.4);
}

function playRPGExplosion(){
  ensureAudio();
  if(!audioCtx) return;
  const t = audioCtx.currentTime;
  // Low boom
  const osc = audioCtx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(80, t);
  osc.frequency.exponentialRampToValueAtTime(30, t + 0.6);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.6, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
  osc.connect(gain); gain.connect(audioCtx.destination);
  osc.start(t); osc.stop(t + 0.8);
  // Noise crack
  const bufLen = audioCtx.sampleRate * 0.3;
  const buf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for(let i = 0; i < bufLen; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufLen);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filt = audioCtx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 600;
  const gain2 = audioCtx.createGain();
  gain2.gain.setValueAtTime(0.4, t);
  gain2.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  src.connect(filt); filt.connect(gain2); gain2.connect(audioCtx.destination);
  src.start(t); src.stop(t + 0.3);
}

// One explosion light that stays in the scene and is simply turned up and down
// (adding a new light per explosion made every material recompile = a hitch on each blast).
const rpgExplosionLight = new THREE.PointLight(0xffaa33, 0, 14);
scene.add(rpgExplosionLight);
const RPG_RADIUS = 7;        // zombies inside this take splash damage
const RPG_SELF_RADIUS = 4.5; // you only get hurt / launched when this close
const RPG_DMG = 160;

function rpgExplode(pos, firedByPlayer, rocketVel){
  playRPGExplosion();
  state.recoil = Math.max(state.recoil, 3.0); // screen kick
  if(typeof padRumble === 'function'){
    const d = pos.distanceTo(player.pos);
    padRumble(Math.max(0.2, 1 - d/25), Math.max(0.1, 0.8 - d/25), 260);
  }
  const exp = new THREE.Mesh(rpgExplosionGeo, rpgExplosionMat.clone());
  exp.position.copy(pos);
  scene.add(exp);
  const glow = new THREE.Mesh(rpgExplosionGlowGeo, rpgExplosionGlowMat.clone());
  glow.position.copy(pos);
  scene.add(glow);
  rpgExplosionLight.position.copy(pos);
  rpgExplosionLight.intensity = 3;
  rpgExplosions.push({mesh: exp, glow, age: 0, maxAge: 0.5});

  // Splash damage to zombies and the boss: full at the centre, half at the edge
  let hitAny = false;
  const targets = zombies.slice();
  if(state.boss && state.boss.alive) targets.push(state.boss);
  for(const z of targets){
    if(!z.alive) continue;
    const dist = z.group.position.distanceTo(pos);
    if(dist < RPG_RADIUS){
      const falloff = 1 - (dist / RPG_RADIUS) * 0.5;
      z.flash = 0.15;
      state.points += 5;
      hitAny = true;
      damageZombie(z, RPG_DMG * falloff * getDamageMultiplier(), false);
    }
  }
  if(hitAny){ state.shotsHit++; showHitmarker(false); playHit(); }

  // Player self-damage and knockback (rocket-jump friendly)
  if(firedByPlayer){
    const toPlayer = player.pos.clone().sub(pos);
    toPlayer.y = Math.max(0, toPlayer.y - EYE*0.5); // measure from the body, not the eyes
    const distToPlayer = toPlayer.length();
    if(distToPlayer < RPG_SELF_RADIUS){
      const falloff = 1 - (distToPlayer / RPG_SELF_RADIUS) * 0.5;
      damagePlayer(RPG_DMG * falloff * 0.25);
      // Main impulse along the rocket's direction, plus a little push away from the blast
      const impulseDir = (rocketVel && rocketVel.lengthSq() > 0.001) ? rocketVel.clone().normalize() : new THREE.Vector3(0,1,0);
      const mainImpulse = 6.75 * falloff;
      player.vel.addScaledVector(impulseDir, mainImpulse);
      player.grounded = false;
      state.rocketJumpT = 3.0; // 3 seconds of boosted air control
      const flat = new THREE.Vector3(toPlayer.x, 0, toPlayer.z);
      if(flat.lengthSq() > 1e-4){
        flat.normalize();
        player.vel.x += flat.x * mainImpulse * 0.15;
        player.vel.z += flat.z * mainImpulse * 0.15;
      }
    }
  }
}

const rpgExplosions = [];

// Rockets also burst on trees and bunkers (anything taller than the rocket's height above the ground)
function hitsSolid(p){
  const gy = terrainHeight(p.x, p.z);
  for(const c of colliders){
    if(p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ && p.y - gy < c.height) return true;
  }
  return false;
}
function updateRPGRockets(dt){
  // Update rockets
  for(let i = rpgRockets.length - 1; i >= 0; i--){
    const r = rpgRockets[i];
    if(!r.alive) continue;
    r.age += dt;
    r.pos.addScaledVector(r.vel, dt);
    r.group.position.copy(r.pos);

    // Check collision with zombies
    let hit = false;
    for(const z of zombies){
      if(!z.alive) continue;
      const d = r.pos.distanceTo(z.group.position);
      if(d < 0.8 || (Math.hypot(r.pos.x-z.group.position.x, r.pos.z-z.group.position.z) < 0.5 && r.pos.y > z.group.position.y && r.pos.y < z.group.position.y + 1.3)){
        rpgExplode(r.pos.clone(), r.firedByPlayer, r.vel);
        hit = true;
        break;
      }
    }
    // Check collision with boss
    if(!hit && state.boss && state.boss.alive){
      const d = r.pos.distanceTo(state.boss.group.position);
      if(d < 1.2 || (Math.hypot(r.pos.x-state.boss.group.position.x, r.pos.z-state.boss.group.position.z) < 0.9 && r.pos.y > state.boss.group.position.y && r.pos.y < state.boss.group.position.y + 2.1)){
        rpgExplode(r.pos.clone(), r.firedByPlayer, r.vel);
        hit = true;
      }
    }
    // Check ground / world bounds
    if(!hit){
      // hit the hills (the old check used y=0, so rockets sailed through high ground)
      if(r.pos.y < terrainHeight(r.pos.x, r.pos.z) + 0.1 || hitsSolid(r.pos) || Math.abs(r.pos.x) > ARENA+4 || Math.abs(r.pos.z) > ARENA+4 || r.age > 5){
        rpgExplode(r.pos.clone(), r.firedByPlayer, r.vel);
        hit = true;
      }
    }
    if(hit){
      scene.remove(r.group);
      rpgRockets.splice(i, 1);
    }
  }
  // Update explosions
  for(let i = rpgExplosions.length - 1; i >= 0; i--){
    const e = rpgExplosions[i];
    e.age += dt;
    const t = e.age / e.maxAge;
    if(t >= 1){
      scene.remove(e.mesh);
      scene.remove(e.glow);
      e.mesh.material.dispose();  // the geometry is shared, only the per-blast material is freed
      e.glow.material.dispose();
      if(!rpgExplosions.some(o => o !== e)) rpgExplosionLight.intensity = 0;
      rpgExplosions.splice(i, 1);
      continue;
    }
    const scale = 1 + t * 3;
    e.mesh.scale.setScalar(scale);
    e.glow.scale.setScalar(scale * 1.2);
    e.mesh.material.opacity = 0.9 * (1 - t);
    e.glow.material.opacity = 0.5 * (1 - t);
    rpgExplosionLight.intensity = 3 * (1 - t);
  }
}
