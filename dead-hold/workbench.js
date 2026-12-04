"use strict";
// Dead Hold: the workbench shop, attachments, upgrades and its menus
// Loaded in this order by index.html: core, world, guns-1, guns-2, weapons, rpg, zombies, boss,
// workbench, mobile, gamepad, controls, game, main. Code that runs when the page loads can only
// use things from files loaded before it; functions used later (in the main loop, on clicks) can live anywhere.

/* ============================ WORKBENCH ============================ */
const wbGroup = new THREE.Group();
const wbWoodMat = new THREE.MeshLambertMaterial({color:0x6b4a2a});
const wbWoodDark = new THREE.MeshLambertMaterial({color:0x4a3320});
// Workbench position: center of arena, in front of player spawn (0,0,0)
// Placed at (0, 0, 5) so it's immediately visible when the game starts
const WB = {x:0, z:5};
const WB_GROUND_Y = terrainHeight(WB.x, WB.z);
const wbMetalMat = new THREE.MeshLambertMaterial({color:0x555c66});
const wbMetalDark = new THREE.MeshLambertMaterial({color:0x33383f});
const wbToolMat = new THREE.MeshLambertMaterial({color:0x8890a0});
const wbLampMat = new THREE.MeshLambertMaterial({color:0x222a30});
const wbLampGlow = new THREE.MeshLambertMaterial({color:0xfff2c0, emissive:0xffd98a, emissiveIntensity:2.5});
// Table top — 3 units wide, 1.5 deep, 1 unit tall (top at y=1.0)
const wbTop = new THREE.Mesh(new THREE.BoxGeometry(3.0,0.12,1.5), wbWoodMat); wbTop.position.set(0,0.94,0); wbGroup.add(wbTop);
// Table legs (4) — positioned at corners of the 3x1.5 table
[[-1.35,-0.6],[1.35,-0.6],[-1.35,0.6],[1.35,0.6]].forEach(l=>{
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.9,0.12), wbWoodDark);
  leg.position.set(l[0],0.45,l[1]); wbGroup.add(leg);
});
// Lower shelf
const wbShelf = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.06,1.0), wbWoodDark); wbShelf.position.set(0,0.35,0); wbGroup.add(wbShelf);
// Metal vise (right side)
const wbViseBase = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.18,0.3), wbMetalMat); wbViseBase.position.set(0.7,1.0,0.2); wbGroup.add(wbViseBase);
const wbViseJaw1 = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.3,0.22), wbMetalDark); wbViseJaw1.position.set(0.7,1.2,0.12); wbGroup.add(wbViseJaw1);
const wbViseJaw2 = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.3,0.22), wbMetalDark); wbViseJaw2.position.set(0.7,1.2,0.28); wbGroup.add(wbViseJaw2);
const wbViseScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,0.3,8), wbToolMat); wbViseScrew.rotation.x = Math.PI/2; wbViseScrew.position.set(0.7,1.2,0.2); wbGroup.add(wbViseScrew);
// Hanging work lamp (left side, on a stand)
const wbLampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.04,1.4,8), wbMetalDark); wbLampPole.position.set(-0.8,1.6,-0.3); wbGroup.add(wbLampPole);
const wbLampArm = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.06,0.06), wbMetalDark); wbLampArm.position.set(-0.55,2.25,-0.15); wbLampArm.rotation.z = 0.3; wbGroup.add(wbLampArm);
const wbLampShade = new THREE.Mesh(new THREE.ConeGeometry(0.18,0.2,12,1,true), wbLampMat); wbLampShade.position.set(-0.35,2.15,0); wbLampShade.rotation.z = 0.4; wbGroup.add(wbLampShade);
const wbLampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.1,10,10), wbLampGlow); wbLampBulb.position.set(-0.35,2.05,0); wbGroup.add(wbLampBulb);
// Scattered tools: wrench (L-shape)
const wbWrench1 = new THREE.Mesh(new THREE.BoxGeometry(0.3,0.04,0.06), wbToolMat); wbWrench1.position.set(-0.2,0.98,0.1); wbWrench1.rotation.y = 0.4; wbGroup.add(wbWrench1);
const wbWrench2 = new THREE.Mesh(new THREE.BoxGeometry(0.06,0.04,0.2), wbToolMat); wbWrench2.position.set(-0.35,0.98,0.15); wbGroup.add(wbWrench2);
// Hammer (head + handle)
const wbHammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.06,0.08), wbMetalMat); wbHammerHead.position.set(0.4,1.02,0.3); wbGroup.add(wbHammerHead);
const wbHammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.2,8), wbWoodMat); wbHammerHandle.rotation.z = Math.PI/2; wbHammerHandle.position.set(0.52,1.0,0.3); wbGroup.add(wbHammerHandle);
// Screwdriver
const wbScrew1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.25,8), wbToolMat); wbScrew1.rotation.z = Math.PI/2; wbScrew1.position.set(0.1,0.98,-0.15); wbGroup.add(wbScrew1);
const wbScrew2 = new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.035,0.08,8), wbMetalDark); wbScrew2.rotation.z = Math.PI/2; wbScrew2.position.set(0.22,0.98,-0.15); wbGroup.add(wbScrew2);
// Small "WORKBENCH" sign (emissive plane)
const wbSignTex = new THREE.CanvasTexture((function(){
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#1a2a12'; g.fillRect(0,0,256,64);
  g.fillStyle = '#c8ff4d'; g.font = 'bold 30px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('WORKBENCH', 128, 32);
  return c;
})());
const wbSignMat2 = new THREE.MeshLambertMaterial({map:wbSignTex, emissive:0x334422, emissiveIntensity:0.8});
const wbSign = new THREE.Mesh(new THREE.PlaneGeometry(1.8,0.45), wbSignMat2); wbSign.position.set(0,1.6,0.78); wbGroup.add(wbSign);
// Warm point light for the workbench
wbGroup.position.set(WB.x, WB_GROUND_Y, WB.z);
const wbLight = new THREE.PointLight(0xffd98a, 12.0, 15, 2);
wbLight.castShadow = false;
wbLight.position.set(0, 2.2, 0);
wbGroup.add(wbLight);
// Workbench collider — placed at (0,0,5), in front of player spawn (0,1.7,0)
// The table is 3 units wide, 1.5 deep, 1 unit tall
addCollider(0, 5, 1.5, 0.75, 1.0);
scene.add(wbGroup);

// Golf flag landmark — placed at (-10, -10), visible from spawn, in an open spot
const flagPoleMat = new THREE.MeshLambertMaterial({color:0xcccccc});
const flagGroundY = terrainHeight(-10, -10);
const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04,0.04,4,8), flagPoleMat);
flagPole.position.set(-10, flagGroundY + 2, -10); scene.add(flagPole);
const flagMat = new THREE.MeshLambertMaterial({color:0xff3333, side:THREE.DoubleSide});
const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8,0.5), flagMat);
flag.position.set(-9.6, flagGroundY + 3.7, -10); flag.rotation.y = Math.PI/4; scene.add(flag);
const flagBase = new THREE.Mesh(new THREE.CylinderGeometry(0.3,0.4,0.15,12), new THREE.MeshLambertMaterial({color:0x3a8a30}));
flagBase.position.set(-10, flagGroundY + 0.075, -10); scene.add(flagBase);
// Workbench attachment state: { weaponName: { redDot, extMag, suppressor, vGrip } }
const wbAttachments = {};
function wbGet(w){ if(!wbAttachments[w]) wbAttachments[w] = {redDot:false, extMag:false, suppressor:false, vGrip:false}; return wbAttachments[w]; }
let wbMenuOpen = false;
let wbNear = false;
const WB_ATTACH_DEFS = [
  {key:'redDot', name:'Red Dot Sight'},
  {key:'extMag', name:'Extended Magazine'},
  {key:'suppressor', name:'Suppressor'},
  {key:'vGrip', name:'Vertical Grip'}
];
const UPGRADE_ALL_COST = 750;   // installs every missing attachment on one weapon
// Ammo for a weapon you own: refills the reserve to full. Price scales with the gun.
function ammoCost(w){ return Math.max(100, Math.round(WEAPONS[w].price * 0.2 / 10) * 10); }

// Player stat upgrades (multi-level). Each description matches the getter below it.
const WB_STAT_UPGRADES = [
  {key:'defense',     name:'Defense Plating',  baseCost:240, costMult:1.5, maxLevel:5, desc:'-5% damage taken per level'},
  {key:'speed',       name:'Player Speed',     baseCost:250, costMult:1.5, maxLevel:5, desc:'+6% movement speed per level'},
  {key:'damage',      name:'Damage Boost',     baseCost:360, costMult:1.6, maxLevel:5, desc:'+8% weapon damage per level'},
  {key:'fireRate',    name:'Fire Rate',        baseCost:300, costMult:1.6, maxLevel:5, desc:'+6% fire rate per level'},
  {key:'magSize',     name:'Mag Size',         baseCost:270, costMult:1.5, maxLevel:5, desc:'+10% magazine size per level'},
  {key:'reloadSpeed', name:'Reload Speed',     baseCost:240, costMult:1.5, maxLevel:5, desc:'-8% reload time per level'},
  {key:'headshot',    name:'Headshot Bonus',   baseCost:450, costMult:1.7, maxLevel:5, desc:'+0.4x headshot damage per level (base 2x)'},
  {key:'critChance',  name:'Crit Chance',      baseCost:390, costMult:1.6, maxLevel:5, desc:'+5% chance per level to deal 2x damage'},
  {key:'maxHealth',   name:'Max Health',       baseCost:300, costMult:1.5, maxLevel:5, desc:'+15 max HP per level'},
  {key:'regen',       name:'Regen',            baseCost:270, costMult:1.5, maxLevel:5, desc:'+2 HP/s regen per level (base 10)'},
  {key:'armor',       name:'Armor',            baseCost:330, costMult:1.6, maxLevel:5, desc:'-1.5 damage from every hit per level'},
  {key:'staminaPool', name:'Stamina Pool',     baseCost:240, costMult:1.5, maxLevel:5, desc:'+15 max stamina per level'},
  {key:'staminaRegen',name:'Stamina Regen',    baseCost:210, costMult:1.5, maxLevel:5, desc:'+4 stamina/s regen per level (base 15)'},
  {key:'pointMult',   name:'Point Multiplier', baseCost:420, costMult:1.6, maxLevel:5, desc:'+10% points per kill per level'},
  {key:'discount',    name:'Workbench Discount', baseCost:600, costMult:1.8, maxLevel:5, desc:'-6% upgrade cost per level'},
  {key:'startAmmo',   name:'Ammo Cache',       baseCost:300, costMult:1.5, maxLevel:5, desc:'+1 spare magazine for every gun at the start of each wave, per level'},
  {key:'zombieSlow',  name:'Zombie Slow',      baseCost:390, costMult:1.6, maxLevel:5, desc:'-4% zombie speed per level'},
  {key:'grenade',     name:'Bloodlust',        baseCost:480, costMult:1.7, maxLevel:5, desc:'+2 HP for every kill, per level'},
  {key:'medkit',      name:'Field Medic',      baseCost:450, costMult:1.7, maxLevel:5, desc:'Heal 10% of max HP at the start of each wave, per level'},
  {key:'spawnShield', name:'Hit Shield',       baseCost:540, costMult:1.8, maxLevel:5, desc:'After a hit, take 50% less damage for 0.4s per level'}
];
const statUpgrades = {};
WB_STAT_UPGRADES.forEach(d => statUpgrades[d.key] = 0);
function getUpgradeCost(def, level){
  const cost = Math.floor(def.baseCost * Math.pow(def.costMult, level) * (1 - statUpgrades.discount * 0.06));
  return Math.max(1, cost);
}
function getDefenseReduction(){ return statUpgrades.defense * 0.05; }
function getSpeedMultiplier(){ return 1 + statUpgrades.speed * 0.06; }
function getDamageMultiplier(){ return 1 + statUpgrades.damage * 0.08; }
function getFireRateMultiplier(){ return 1 + statUpgrades.fireRate * 0.06; }
function getMagSizeBonus(){ return statUpgrades.magSize * 0.10; }       // fraction of the base magazine
function getReloadSpeedMultiplier(){ return 1 - statUpgrades.reloadSpeed * 0.08; }
function getHeadshotMultiplier(){ return 2 + statUpgrades.headshot * 0.4; }
function getCritChance(){ return statUpgrades.critChance * 0.05; }
function getMaxHealth(){ return 100 + statUpgrades.maxHealth * 15; }
function getRegenRate(){ return 10 + statUpgrades.regen * 2; }
function getArmorReduction(){ return statUpgrades.armor * 1.5; }
function getMaxStamina(){ return 100 + statUpgrades.staminaPool * 15; }
function getStaminaRegenRate(){ return 15 + statUpgrades.staminaRegen * 4; }
function getPointMultiplier(){ return 1 + statUpgrades.pointMult * 0.10; }
function getZombieSlowMultiplier(){ return 1 - statUpgrades.zombieSlow * 0.04; }
function getKillHeal(){ return statUpgrades.grenade * 2; }
function getWaveHeal(){ return statUpgrades.medkit * 0.10; }
function getSpawnShieldDuration(){ return statUpgrades.spawnShield * 0.4; }
function getStartAmmoBonus(){ return statUpgrades.startAmmo; }

function weaponIcon(w){
  const paths = {
    pistol:'<path d="M3 8h13v3H9l-1 6H5l1-6H3z"/>',
    smg:'<path d="M2 9h16v3H8l-1 5H5l1-5H2z"/>',
    shotgun:'<path d="M1 8h20v3H7l-1 6H4l1-6H1z"/>',
    rifle:'<path d="M1 9h21v2H8l-1 5H5l1-5H1z"/>',
    doubleShotgun:'<path d="M1 7h20v2H7l-1 6H4l1-6H1zM1 11h20v2H7l-1 6H4l1-6H1z"/>',
    uzi:'<path d="M4 8h12v3H9l-1 6H6l1-6H4z"/>',
    m4a1:'<path d="M1 9h21v2H8l-1 5H5l1-5H1z"/>',
    awp:'<path d="M1 10h21v2H8l-1 5H5l1-5H1z"/><rect x="9" y="6" width="6" height="3" rx="1"/>',
    deagle:'<path d="M3 7h14v4H9l-1 7H5l1-7H3z"/>',
    minigun:'<path d="M2 8h18v2H8l-1 5H5l1-5H2zM2 11h18v2H8l-1 5H5l1-5H2z"/>',
    rpg:'<path d="M2 9h19v3H8l-1 5H5l1-5H2z"/><path d="M21 9l2 1.5L21 12z"/>'
  };
  return paths[w] ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" style="vertical-align:-2px;margin-right:6px;flex:none">'+paths[w]+'</svg>' : '';
}
function wbOpenMenu(){
  if(!state.running && !wbMenuOpen) return;
  const firstOpen = !wbMenuOpen;
  wbMenuOpen = true;
  state.running = false;
  mouseDown = false;
  releasePointer();
  wbRender();
  document.getElementById('wbMenu').classList.remove('hidden');
  document.getElementById('wbHint').classList.remove('show');
  // controller / keyboard cursor: start at the top on open, stay put after a purchase
  menuNav.open(document.getElementById('wbMenu'), {
    selector: '.wb-row, .wb-upgrade-btn, .wb-tab, .wb-pin-btn, .wb-dev-btn, #wbCloseBtn',
    keepIndex: !firstOpen,
    onBack: wbCloseMenu
  });
}
function wbCloseMenu(){
  if(!wbMenuOpen) return;
  wbMenuOpen = false;
  state.running = true;
  document.getElementById('wbMenu').classList.add('hidden');
  menuNav.close();
  wbNear = false; // re-show the "open workbench" hint
  hudDirty = true;
  if(lastInput === 'kbm' && !isTouch) canvas.requestPointerLock && canvas.requestPointerLock();
}
// Build the menu contents from the current state (called on open and after every purchase)
function wbRender(){
  const menu = document.getElementById('wbMenu');
  const w = activeWeapon;
  let weaponRowsHTML = '';
  for(const key of WEAPON_ORDER){
    if(key === 'pistol') continue;
    const W = WEAPONS[key];
    const owned = isOwned(key);
    let cls, right, desc;
    if(owned){
      const ac = ammoCost(key);
      const full = reserves[key] >= W.reserve;
      cls = 'wb-row owned' + (full || state.points < ac ? ' poor' : '');
      right = '<span class="wb-cost">'+(full ? 'AMMO FULL' : 'REFILL AMMO: '+ac+' pts')+'</span>';
      desc = full ? 'Reserve ammo is full' : 'Refill reserve ammo ('+Math.floor(reserves[key])+' / '+W.reserve+')';
      const missing = WB_ATTACH_DEFS.filter(d=>!wbGet(key)[d.key]);
      if(missing.length === 0){
        right += '<button class="wb-upgrade-btn maxed" disabled>ATTACHMENTS MAXED ✓</button>';
      } else {
        const canUpg = state.points >= UPGRADE_ALL_COST;
        right += '<button class="wb-upgrade-btn '+(canUpg?'':'locked')+'" data-upgrade="'+key+'">'+(canUpg?('UPGRADE ALL: '+UPGRADE_ALL_COST+' pts'):('Upgrade all: need '+(UPGRADE_ALL_COST-state.points)+' more'))+'</button>';
      }
    } else {
      const canBuy = state.points >= W.price;
      cls = canBuy ? 'wb-row avail' : 'wb-row poor';
      right = canBuy ? '<span class="wb-cost">'+W.price+' pts</span>' : '<span class="wb-cost">Need '+(W.price-state.points)+' more pts</span>';
      desc = W.auto ? 'Automatic · '+W.dmg+' dmg · '+W.rate+'/s' : (key==='rpg' ? 'Rocket launcher · splash damage' : (W.pellets>1 ? W.pellets+' pellets × '+W.dmg+' dmg' : W.dmg+' dmg · semi-auto'));
    }
    weaponRowsHTML += '<div class="'+cls+'" data-weapon="'+key+'"><div class="wb-name" style="display:flex;align-items:center">'+weaponIcon(key)+W.name+'</div><div class="wb-desc">'+desc+'</div><div class="wb-right" style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">'+right+'</div></div>';
  }

  const categories = [
    {name:'COMBAT', keys:['damage','fireRate','magSize','reloadSpeed','headshot','critChance']},
    {name:'MOVEMENT', keys:['speed','staminaPool','staminaRegen']},
    {name:'SURVIVAL', keys:['maxHealth','regen','armor','defense','spawnShield','grenade','medkit']},
    {name:'ECONOMY / META', keys:['pointMult','discount','startAmmo','zombieSlow']}
  ];
  let statRowsHTML = '';
  for(const cat of categories){
    let catRows = '';
    for(const key of cat.keys){
      const def = WB_STAT_UPGRADES.find(d=>d.key===key);
      const level = statUpgrades[key];
      const maxed = level >= def.maxLevel;
      const cost = maxed ? 0 : getUpgradeCost(def, level);
      const canBuy = !maxed && state.points >= cost;
      const cls = maxed ? 'wb-row owned' : (canBuy ? 'wb-row avail' : 'wb-row poor');
      const right = maxed ? '<span class="wb-check">MAXED ✓</span>' : (canBuy ? '<span class="wb-cost">'+cost+' pts</span>' : '<span class="wb-cost">Need '+(cost-state.points)+' more pts</span>');
      catRows += '<div class="'+cls+'" data-statkey="'+key+'"><div class="wb-name">'+def.name+' <span style="color:var(--dim);font-size:11px">Lv.'+level+'/'+def.maxLevel+'</span></div><div class="wb-desc">'+def.desc+'</div><div class="wb-right">'+right+'</div></div>';
    }
    statRowsHTML += '<div class="wb-section"><div class="wb-name wb-sec-title">'+cat.name+'</div>' + catRows + '</div>';
  }

  menu.querySelector('.wb-weapon').textContent = weaponName(w);
  menu.querySelector('.wb-mag').textContent = 'Mag: ' + magCap(w) + ' rounds · Reserve: ' + Math.floor(reserves[w]);
  menu.querySelector('.wb-pts').textContent = 'Points: ' + state.points;
  menu.querySelector('.wb-rows').innerHTML = '<div class="wb-section" style="width:100%"><div class="wb-name wb-sec-title">WEAPONS</div><div class="wb-weapon-grid">' + weaponRowsHTML + '</div></div>' + statRowsHTML;
  wbEnsureDevMenu();
}

// One delegated click handler for everything inside the menu. (There used to be
// three listeners per row, so buying a weapon also bought ammo straight after.)
document.getElementById('wbMenu').addEventListener('click', (ev)=>{
  if(!wbMenuOpen) return;
  const upg = ev.target.closest('.wb-upgrade-btn');
  if(upg){ wbBuyAllAttachments(upg.dataset.upgrade); return; }
  const row = ev.target.closest('.wb-row');
  if(!row) return;
  if(row.dataset.weapon) wbBuyWeaponOrAmmo(row.dataset.weapon);
  else if(row.dataset.statkey) wbBuyStat(row.dataset.statkey);
});
function wbDenied(){ playClick(140); if(typeof padRumble==='function') padRumble(0.15, 0, 80); }
function wbBought(freq, msg){
  playClick(freq);
  if(msg) showToast(msg, 1800);
  updateRedDot();
  updateWeaponSlots();
  hudDirty = true;
  wbOpenMenu(); // re-render with the cursor kept in place
}
function wbBuyAllAttachments(w){
  if(!w || !isOwned(w)) return;
  const att = wbGet(w);
  if(WB_ATTACH_DEFS.every(d=>att[d.key])) return;
  if(state.points < UPGRADE_ALL_COST) return wbDenied();
  state.points -= UPGRADE_ALL_COST;
  WB_ATTACH_DEFS.forEach(d => att[d.key] = true);
  mags[w] = magCap(w); // the extended magazine comes loaded
  wbBought(900, 'Upgraded ' + weaponName(w) + ' with all attachments!');
}
function wbBuyWeaponOrAmmo(w){
  const W = WEAPONS[w];
  if(isOwned(w)){
    const cost = ammoCost(w);
    if(reserves[w] >= W.reserve) return wbDenied();
    if(state.points < cost) return wbDenied();
    state.points -= cost;
    reserves[w] = W.reserve;
    wbBought(800, W.name + ' ammo refilled');
    return;
  }
  if(state.points < W.price) return wbDenied();
  state.points -= W.price;
  addWeapon(w);
  switchWeapon(w);
  wbBought(600, 'Bought ' + W.name);
}
function wbBuyStat(key){
  const def = WB_STAT_UPGRADES.find(d=>d.key===key);
  const level = statUpgrades[key];
  if(level >= def.maxLevel) return;
  const cost = getUpgradeCost(def, level);
  if(state.points < cost) return wbDenied();
  state.points -= cost;
  statUpgrades[key]++;
  if(key === 'maxHealth') state.health += 15;     // the new max comes filled
  if(key === 'staminaPool') state.stamina += 15;
  wbBought(500, def.name + ' → Lv.' + statUpgrades[key]);
}

/* ---- Dev menu (PIN 1234): built once, kept across opens ---- */
const devState = { unlocked:false, pin:'' };
function wbEnsureDevMenu(){
  const menu = document.getElementById('wbMenu');
  if(document.getElementById('devTab')) return;
  const devActions = [
    ['allWeapons','Give All Weapons'],['maxAmmo','Max Ammo'],['fullHealth','Full Health'],['give1000','Give 1000 Points'],
    ['spawn5','Spawn 5 Enemies'],['spawnBoss','Spawn Boss'],['nextWave','Start Next Wave'],['resetWave','Reset Wave'],
    ['teleportWB','Teleport to Workbench'],['godMode','God Mode Toggle'],['resetDev','Lock Dev Menu']
  ];
  const pins = ['1','2','3','4','5','6','7','8','9','back','0','submit'];
  const html =
    '<div class="wb-tabs"><button class="wb-tab locked" id="devTab"><span class="lock-ico">🔒</span><span class="dev-badge">DEV</span>Dev Menu</button></div>' +
    '<div class="wb-panel" id="devPanel" style="display:none">' +
      '<div class="wb-pin" id="pinPad" style="display:none"><div class="wb-pin-display" id="pinDisplay"></div><div class="wb-pin-grid">' +
      pins.map(p=>'<button class="wb-pin-btn" data-pin="'+p+'">'+(p==='back'?'⌫':p==='submit'?'OK':p)+'</button>').join('') +
      '</div><div class="wb-pin-msg" id="pinMsg"></div></div>' +
      '<div class="wb-dev-grid" id="devBtns" style="display:none">' +
      devActions.map(a=>'<button class="wb-dev-btn'+(a[0]==='resetDev'?' danger':'')+'" data-dev="'+a[0]+'">'+a[1]+'</button>').join('') +
      '</div><div class="wb-dev-msg" id="devMsg"></div>' +
    '</div>';
  menu.querySelector('.wb-close').insertAdjacentHTML('beforebegin', html);
  const devTab = document.getElementById('devTab'), devPanel = document.getElementById('devPanel');
  const pinPad = document.getElementById('pinPad'), pinDisplay = document.getElementById('pinDisplay');
  const pinMsg = document.getElementById('pinMsg'), devBtns = document.getElementById('devBtns'), devMsg = document.getElementById('devMsg');
  const showPanel = ()=>{
    devPanel.style.display = 'block';
    pinPad.style.display = devState.unlocked ? 'none' : 'block';
    devBtns.style.display = devState.unlocked ? 'grid' : 'none';
    menuNav.refresh();
  };
  devTab.addEventListener('click', ()=>{ devState.pin=''; pinDisplay.textContent=''; pinMsg.textContent=''; showPanel(); });
  pinPad.addEventListener('click', (e)=>{
    const btn = e.target.closest('.wb-pin-btn'); if(!btn) return;
    const v = btn.dataset.pin;
    if(v === 'back') devState.pin = devState.pin.slice(0,-1);
    else if(v === 'submit'){
      if(devState.pin === '1234'){
        devState.unlocked = true;
        devTab.classList.add('unlocked'); devTab.querySelector('.lock-ico').textContent = '🔓';
        pinMsg.textContent = ''; showPanel();
      } else {
        pinPad.classList.add('shake'); setTimeout(()=>pinPad.classList.remove('shake'), 400);
        pinMsg.textContent = 'Wrong PIN'; pinMsg.className = 'wb-pin-msg err';
      }
      devState.pin = '';
    } else if(devState.pin.length < 8) devState.pin += v;
    pinDisplay.textContent = devState.pin.replace(/./g,'•');
  });
  devBtns.addEventListener('click', (e)=>{
    const btn = e.target.closest('.wb-dev-btn'); if(!btn) return;
    const msg = devAction(btn.dataset.dev, btn);
    devMsg.textContent = msg; devMsg.className = 'wb-dev-msg ok';
    hudDirty = true;
    if(btn.dataset.dev === 'resetDev'){ devTab.classList.remove('unlocked'); devTab.querySelector('.lock-ico').textContent = '🔒'; showPanel(); }
  });
}
function devAction(action, btn){
  switch(action){
    case 'allWeapons': WEAPON_ORDER.forEach(addWeapon); return 'All weapons granted!';
    case 'maxAmmo': ownedWeapons.forEach(w=>{ mags[w] = magCap(w); reserves[w] = WEAPONS[w].reserve; }); updateWeaponSlots(); return 'Ammo maxed!';
    case 'fullHealth': state.health = getMaxHealth(); return 'Health restored!';
    case 'give1000': state.points += 1000; return '+1000 points!';
    case 'spawn5': for(let i=0;i<5;i++) spawnZombie({}); return '5 enemies spawned!';
    case 'spawnBoss': if(state.boss && state.boss.alive) return 'Boss already active'; spawnBoss(Math.max(5, state.wave)); return 'Boss spawned!';
    case 'nextWave': startWave(state.wave + 1); return 'Wave ' + state.wave + ' started!';
    case 'resetWave':
      for(const z of zombies.slice()) removeZombie(z);
      spawnQueue.length = 0;
      if(state.boss) removeBoss();
      state.bossPending = false;
      state.waveGap = 3.0;
      state.wave = Math.max(0, state.wave - 1);
      return 'Wave reset!';
    case 'teleportWB': player.pos.set(WB.x, terrainHeight(WB.x, WB.z-2.5)+EYE, WB.z-2.5); player.vel.set(0,0,0); player.yaw = Math.PI; player.pitch = 0; return 'Teleported to workbench!';
    case 'godMode': state.godMode = !state.godMode; btn.classList.toggle('on', state.godMode); return 'God Mode ' + (state.godMode ? 'ON' : 'OFF');
    case 'resetDev': devState.unlocked = false; return 'Dev menu locked';
  }
  return '';
}
document.getElementById('wbCloseBtn').addEventListener('click', wbCloseMenu);

function wbUpdateNear(){
  const near = Math.hypot(player.pos.x - WB.x, player.pos.z - WB.z) < 3.0;
  if(near === wbNear) return;
  wbNear = near;
  const hint = document.getElementById('wbHint');
  if(near && state.running && !wbMenuOpen){
    hint.innerHTML = promptFor('workbench') + ' Open Workbench';
    hint.classList.add('show');
  } else hint.classList.remove('show');
  if(typeof btnWorkbench !== 'undefined' && btnWorkbench) btnWorkbench.classList.toggle('near', near);
}
