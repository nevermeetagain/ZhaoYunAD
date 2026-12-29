'use strict';
// 2026-12-29 WD-183：后台管理系统的本地配置归一化 + 只读判定。
// 后台页面把配置写到平台存储（web localStorage / 微信 storage 的 zyad_admin_config），
// 前台只读这份配置决定资料库各项是否启用、活动时间、免广告用户与运营开关。
// 这里全部是纯函数：不读系统时间、不读存储、不用随机数，时间与 uid 由调用方传入，
// 核心对局拿到同一份 admin 配置时仍然可以确定性重演。
var cfg = require('./config/index.js');

function isObj(v) { return !!v && typeof v === 'object'; }

function normOrder(order, src) {
  var out = {}, i, id;
  if (!order) return out;
  for (i = 0; i < order.length; i++) {
    id = order[i];
    out[id] = !(isObj(src) && src[id] === false);
  }
  return out;
}

// 进攻方武将 = 12 张地图的守关将去重列表（按地图顺序）
function enemyHeroOrder() {
  var out = [], seen = {}, mi, m, bi, name;
  for (mi = 0; mi < cfg.MAP_ORDER.length; mi++) {
    m = cfg.MAPS[cfg.MAP_ORDER[mi]];
    if (!m || !m.bosses) continue;
    for (bi = 0; bi < m.bosses.length; bi++) {
      name = String(m.bosses[bi] || '');
      if (!name || seen[name]) continue;
      seen[name] = 1;
      out.push(name);
    }
  }
  return out;
}

function parseTime(v) {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'number') return isFinite(v) && v > 0 ? Math.floor(v) : 0;
  var t = Date.parse(String(v));
  return isFinite(t) && t > 0 ? t : 0;
}

// 解锁门槛热配覆盖（P2）：四组键固定，非法 id / 空串 / NaN / 负数一律丢弃；空对象表示全部走默认门槛。
function normUnlockGroup(src, order) {
  var out = {}, i, id, v, allowed = {};
  for (i = 0; i < order.length; i++) allowed[order[i]] = 1;
  if (!isObj(src)) return out;
  for (id in src) {
    if (!Object.prototype.hasOwnProperty.call(src, id) || !allowed[id]) continue;
    v = src[id];
    if (typeof v === 'string') {
      v = v.replace(/^\s+|\s+$/g, '');
      if (!v) continue;
      v = Number(v);
    }
    if (typeof v !== 'number' || !isFinite(v) || v < 0) continue;
    v = Math.floor(v);
    if (v > 100000) v = 100000;
    out[id] = v;
  }
  return out;
}
function normUnlockOverrides(raw) {
  if (!isObj(raw)) raw = {};
  return {
    skills: normUnlockGroup(raw.skills, cfg.skills.ALL_ORDER),
    troops: normUnlockGroup(raw.troops, cfg.units.TROOP_ORDER),
    heroes: normUnlockGroup(raw.heroes, cfg.units.HERO_ORDER),
    maps: normUnlockGroup(raw.maps, cfg.MAP_ORDER)
  };
}

function normalize(raw) {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch (e) { raw = null; }
  }
  if (!isObj(raw)) raw = {};
  var out = {
    v: 1,
    heroes: normOrder(cfg.units.HERO_ORDER, raw.heroes),
    troops: normOrder(cfg.units.TROOP_ORDER, raw.troops),
    activeSkills: normOrder(cfg.skills.ACTIVE_ORDER, raw.activeSkills),
    passiveSkills: normOrder(cfg.skills.PASSIVE_ORDER, raw.passiveSkills),
    weapons: normOrder(cfg.units.WEAPON_ORDER, raw.weapons),
    maps: normOrder(cfg.MAP_ORDER, raw.maps),
    enemyHeroes: normOrder(enemyHeroOrder(), raw.enemyHeroes),
    enemyTroops: normOrder(cfg.enemies.ENEMY_TYPE_ORDER, raw.enemyTroops),
    activities: [], adFreeUsers: [],
    adFreeGlobal: raw.adFreeGlobal === true,
    freeStamina: raw.freeStamina === true,
    noticeExtra: typeof raw.noticeExtra === 'string' ? raw.noticeExtra.slice(0, 400) : '',
    unlockOverrides: normUnlockOverrides(raw.unlockOverrides)
  };
  var i, a, arr = raw.activities, seen = {}, id, act;
  if (Object.prototype.toString.call(arr) === '[object Array]') {
    for (i = 0; i < arr.length; i++) {
      a = arr[i];
      if (!isObj(a)) continue;
      id = String(a.id || ('act_' + (i + 1))).slice(0, 40);
      while (seen[id]) id += '_';
      seen[id] = 1;
      act = {
        id: id,
        name: String(a.name || '未命名活动').slice(0, 60),
        desc: String(a.desc || '').slice(0, 300),
        enabled: a.enabled !== false,
        startAt: parseTime(a.startAt !== undefined ? a.startAt : a.start),
        endAt: parseTime(a.endAt !== undefined ? a.endAt : a.end)
      };
      out.activities.push(act);
    }
  }
  arr = raw.adFreeUsers;
  seen = {};
  if (Object.prototype.toString.call(arr) === '[object Array]') {
    for (i = 0; i < arr.length; i++) {
      id = String(arr[i] || '').replace(/^\s+|\s+$/g, '').slice(0, 80);
      if (!id || seen[id]) continue;
      seen[id] = 1;
      out.adFreeUsers.push(id);
    }
  } else if (typeof arr === 'string') {
    // 兼容后台按换行/空格/逗号输入的白名单文本
    id = arr.split(/[\s,，;；]+/);
    for (i = 0; i < id.length; i++) {
      a = String(id[i] || '').replace(/^\s+|\s+$/g, '').slice(0, 80);
      if (!a || seen[a]) continue;
      seen[a] = 1;
      out.adFreeUsers.push(a);
    }
  }
  return out;
}

// 按启用表过滤顺序表；全部被禁用时退回第一项，保证发牌/出怪/掉落池不为空（后台里也会提示）。
function filterOrder(order, flags) {
  var out = [], i;
  if (!order) return [];
  if (!flags) return order.slice();
  for (i = 0; i < order.length; i++) if (flags[order[i]] !== false) out.push(order[i]);
  if (!out.length && order.length) out.push(order[0]);
  return out;
}

function heroOn(admin, id) { return !admin || !admin.heroes || admin.heroes[id] !== false; }
function troopOn(admin, id) { return !admin || !admin.troops || admin.troops[id] !== false; }
function weaponOn(admin, id) { return !admin || !admin.weapons || admin.weapons[id] !== false; }
function skillOn(admin, id) {
  if (!admin) return true;
  var type = cfg.skills.typeOf ? cfg.skills.typeOf(id) : '';
  if (type === 'active') return !admin.activeSkills || admin.activeSkills[id] !== false;
  if (type === 'passive') return !admin.passiveSkills || admin.passiveSkills[id] !== false;
  return true;
}
function heroes() { return cfg.units.HERO_ORDER; }
function enemyHeroOrderAll() { return enemyHeroOrder(); }

function filterHeroes(admin) { return filterOrder(cfg.units.HERO_ORDER, admin && admin.heroes); }
function filterTroops(admin) { return filterOrder(cfg.units.TROOP_ORDER, admin && admin.troops); }
function filterWeapons(admin) { return filterOrder(cfg.units.WEAPON_ORDER, admin && admin.weapons); }
function filterEnemyTroops(admin) { return filterOrder(cfg.enemies.ENEMY_TYPE_ORDER, admin && admin.enemyTroops); }

// 某张地图这次可用的守关将（已按后台禁用过滤；全部禁用时返回空数组，波次会退化成普通波）
function bossListForMap(map, admin) {
  var out = [], i, name, flags = admin && admin.enemyHeroes ? admin.enemyHeroes : null, m = map || {};
  if (!m.bosses) return out;
  for (i = 0; i < m.bosses.length; i++) {
    name = m.bosses[i];
    if (flags && flags[name] === false) continue;
    out.push({
      name: name,
      skill: (m.bossSkills && m.bossSkills[i]) || '',
      tier: (m.bossTiers && m.bossTiers[i]) || 'slow'
    });
  }
  return out;
}

// 地图轮换配置（沿用 meta.resolveMapRotation 的 { order, enabled } 结构）
function mapRotationCfg(admin) {
  return { order: cfg.MAP_ORDER.slice(), enabled: admin && admin.maps ? admin.maps : {} };
}

function adFreeFor(admin, uid) {
  if (!admin) return false;
  if (admin.adFreeGlobal) return true;
  var u = String(uid || '');
  if (!u || !admin.adFreeUsers || !admin.adFreeUsers.length) return false;
  return admin.adFreeUsers.indexOf(u) >= 0;
}

// 当前生效的活动：enabled=true 且 now 在 [startAt, endAt] 内（0 表示该侧不限制）
function activeActivities(admin, now) {
  var out = [], i, a, n = Number(now) || 0;
  if (!admin || !admin.activities) return out;
  for (i = 0; i < admin.activities.length; i++) {
    a = admin.activities[i];
    if (!a || !a.enabled) continue;
    if (a.startAt && n < a.startAt) continue;
    if (a.endAt && n > a.endAt) continue;
    out.push(a);
  }
  return out;
}

// 查询某项的生效解锁星数：后台覆盖优先，否则用默认表；默认表也没有时返回 undefined（调用方按未解锁处理）。
function unlockStarsFor(admin, group, id, defaultTable) {
  if (admin && admin.unlockOverrides && admin.unlockOverrides[group] &&
      Object.prototype.hasOwnProperty.call(admin.unlockOverrides[group], id)) {
    return admin.unlockOverrides[group][id];
  }
  return defaultTable ? defaultTable[id] : undefined;
}

module.exports = {
  normalize: normalize,
  unlockStarsFor: unlockStarsFor,
  heroOn: heroOn, troopOn: troopOn, weaponOn: weaponOn, skillOn: skillOn,
  filterOrder: filterOrder,
  filterHeroes: filterHeroes, filterTroops: filterTroops,
  filterWeapons: filterWeapons, filterEnemyTroops: filterEnemyTroops,
  bossListForMap: bossListForMap,
  mapRotationCfg: mapRotationCfg,
  adFreeFor: adFreeFor,
  activeActivities: activeActivities,
  enemyHeroOrder: enemyHeroOrder,
  parseTime: parseTime
};
