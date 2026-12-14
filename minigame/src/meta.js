'use strict';
// 局外存档与经济规则。这里允许使用本地日期和伪随机（按 uid+日期播种），
// 严禁被 core/ai 引入，避免把时间或设备随机数带进战斗确定性路径。
// 返回约定：成功 {ok:true,...}；失败 {ok:false,error:'原因'}。normalize/resetProfile 返回新对象。
var C = require('./config/meta.js');
var U = require('./config/units.js');

var SAVE_VERSION = 3;
var DAY_MS = 24 * 60 * 60 * 1000;
var MAX_COINS = 999999999;
var MAX_TS = 8640000000000000;
var BASE_HEROES = 12;   // 前 12 名是基础武将，后 4 名是隐藏武将

var hasOwn = Object.prototype.hasOwnProperty;

function has(obj, key) { return hasOwn.call(obj, key); }
function isObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

function putKey(obj, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, { configurable: true, enumerable: true, writable: true, value: value });
  } else obj[key] = value;
}

function intVal(v, fallback, min, max) {
  var n = typeof v === 'string' && v !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !isFinite(n)) return fallback;
  n = Math.floor(n);
  if (n < min) n = min;
  if (max !== undefined && n > max) n = max;
  return n;
}
function boolVal(v, fallback) {
  if (typeof v === 'boolean') return v;
  if (v === 1) return true;
  if (v === 0) return false;
  return fallback;
}
function safeId(v, maxLength) {
  if (typeof v !== 'string') return '';
  if (!v.length || v.length > (maxLength || 80)) return '';
  return v;
}
function resolveNow(now) {
  if (typeof now === 'number' && isFinite(now) && now >= 0 && now <= MAX_TS) return Math.floor(now);
  return Date.now();
}
function pad2(n) { return n < 10 ? '0' + n : String(n); }
function dateKey(ts) {
  var d = ts === undefined || ts === null ? new Date() : new Date(ts);
  if (isNaN(d.getTime())) return '';
  return String(d.getFullYear()) + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function copy(o) { var k, r = {}; for (k in o) r[k] = o[k]; return r; }

// 用字符串播一个确定性随机源，排行榜、商店这种"看起来随机但每天稳定"的地方用它。
function hashText(text) {
  var h = 2166136261, i;
  text = String(text || '');
  for (i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul ? Math.imul(h, 16777619) : (h * 16777619) | 0; }
  return h >>> 0;
}
function seeded(text) {
  var s = hashText(text) || 1;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// 武器实例：d 是武器定义 id，q 是品质（white..gold）。
function makeInstance(p, d, q) {
  var id = 'w' + (p.nextWeaponId++);
  p.weapons[id] = { d: d, q: q };
  return { id: id, d: d, q: q };
}
function weaponOwner(d) {
  var i, h;
  for (i = 0; i < U.HERO_ORDER.length; i++) {
    h = U.HEROES[U.HERO_ORDER[i]];
    if (h.weapon === d) return U.HERO_ORDER[i];
  }
  return '';
}
function qualityRank(q) {
  var i = C.QUALITY_ORDER.indexOf(q);
  return i < 0 ? 0 : i;
}

// 这把武器该归谁用；如果这个武将还没装更好的，就自动装上。
function autoEquipFor(p, instanceId) {
  var inst = p.weapons[instanceId], hero = inst ? weaponOwner(inst.d) : '';
  var cur, curInst, heroId;
  if (!hero || !p.heroUnlocked[hero]) return '';
  // 同一把武器可能对应多个武将（关平/关兴都是方天画戟），找第一个没装或装得更差的
  for (var i = 0; i < U.HERO_ORDER.length; i++) {
    heroId = U.HERO_ORDER[i];
    if (U.HEROES[heroId].weapon !== inst.d || !p.heroUnlocked[heroId]) continue;
    cur = p.equipped[heroId];
    curInst = cur ? p.weapons[cur] : null;
    if (!curInst || qualityRank(curInst.q) < qualityRank(inst.q)) {
      p.equipped[heroId] = instanceId;
      return heroId;
    }
  }
  return '';
}

// 保证每个解锁的武将都有一把武器可装（新档送白色专属武器）。
function instanceFor(p, d, heroId) {
  var k, used = {}, h;
  for (h in p.equipped) if (h !== heroId) used[p.equipped[h]] = 1;
  for (k in p.weapons) if (p.weapons[k].d === d && !used[k]) return k;
  return makeInstance(p, d, 'white').id;
}
function ensureBasics(p) {
  var i, id, h;
  for (i = 0; i < BASE_HEROES; i++) {
    id = U.HERO_ORDER[i];
    h = U.HEROES[id];
    p.heroUnlocked[id] = true;
    if (p.equipped[id] && p.weapons[p.equipped[id]]) continue;
    p.equipped[id] = instanceFor(p, h.weapon, id);
  }
}

function freshProfile(now) {
  var p = {
    v: SAVE_VERSION,
    uid: String(1040000000000 + (now % 100000000000)),
    avatar: 'zhaoyun',
    coins: C.META_ECON.initialCoins,
    stars: 0,
    energy: C.META_ECON.initialStamina,
    energyAt: now,
    lastAt: now,
    timeHigh: now,
    plays: 0,
    wins: 0,
    bestWave: 0,
    seenHelp: false,
    noticeRead: false,
    weapons: {},
    nextWeaponId: 1,
    equipped: {},
    heroUnlocked: {},
    salary: { date: '', claimed: false },
    matchRewards: {},
    newWeapons: [],
    settings: copy(C.SETTINGS),
    stats: { matches: 0, wins: 0, kills: 0, summons: 0, heroes: 0, drops: 0, bestWave: 0 }
  };
  ensureBasics(p);
  return p;
}

function resetProfile(now) { return freshProfile(resolveNow(now)); }

function normalizeWeapons(p, raw) {
  var id, inst, q;
  p.weapons = {};
  if (isObject(raw.weapons)) {
    for (id in raw.weapons) {
      inst = raw.weapons[id];
      if (!isObject(inst) || !U.WEAPONS[inst.d]) continue;
      q = C.QUALITY_ORDER.indexOf(String(inst.q)) >= 0 ? String(inst.q) : 'white';
      if (!/^w\d{1,9}$/.test(id)) continue;
      p.weapons[id] = { d: String(inst.d), q: q };
    }
  }
  p.nextWeaponId = intVal(raw.nextWeaponId, 1, 1, 99999999);
  var maxId = 0;
  for (id in p.weapons) maxId = Math.max(maxId, parseInt(id.slice(1), 10) || 0);
  if (p.nextWeaponId <= maxId) p.nextWeaponId = maxId + 1;
}

function normalizeEquipped(p, raw) {
  var heroId, instId;
  p.equipped = {};
  if (isObject(raw.equipped)) {
    for (heroId in raw.equipped) {
      instId = raw.equipped[heroId];
      if (!U.HEROES[heroId] || !p.heroUnlocked[heroId]) continue;
      if (typeof instId !== 'string' || !p.weapons[instId]) continue;
      if (U.HEROES[heroId].weapon !== p.weapons[instId].d) continue;
      p.equipped[heroId] = instId;
    }
  }
}

function normalize(raw, now) {
  now = resolveNow(now);
  raw = isObject(raw) ? raw : {};
  var p = freshProfile(now), k, id;
  p.coins = intVal(raw.coins, p.coins, 0, MAX_COINS);
  p.stars = intVal(raw.stars, 0, 0, MAX_COINS);
  p.plays = intVal(raw.plays, 0, 0, MAX_COINS);
  p.wins = intVal(raw.wins, 0, 0, MAX_COINS);
  p.bestWave = intVal(raw.bestWave, 0, 0, 99999);
  p.seenHelp = boolVal(raw.seenHelp, false);
  p.noticeRead = boolVal(raw.noticeRead, false);
  p.uid = safeId(raw.uid, 32) || p.uid;
  p.avatar = C.AVATARS.indexOf(raw.avatar) >= 0 ? raw.avatar : 'zhaoyun';
  p.energy = intVal(raw.energy, C.META_ECON.initialStamina, 0, C.META_ECON.maxStamina);
  p.lastAt = intVal(raw.lastAt, now, 0, MAX_TS);
  p.timeHigh = Math.max(intVal(raw.timeHigh, 0, 0, MAX_TS), intVal(raw.lastAt, 0, 0, MAX_TS));
  // 防御：存档里的"未来时间"超过 7 天，多半是设备时钟不对（或旧版把页面运行时长存了进来）。
  // 不清掉的话玩家会永远被当成时间回拨，体力一直不恢复。
  var staleFuture = p.timeHigh > now + 7 * DAY_MS;
  if (staleFuture) { p.timeHigh = now; p.lastAt = now; }
  p.energyAt = staleFuture ? now : intVal(raw.energyAt, p.timeHigh, 0, MAX_TS);
  // 隐藏武将解锁
  p.heroUnlocked = {};
  for (k = 0; k < BASE_HEROES; k++) p.heroUnlocked[U.HERO_ORDER[k]] = true;
  if (isObject(raw.heroUnlocked)) {
    for (id in raw.heroUnlocked) if (U.HEROES[id] && raw.heroUnlocked[id]) p.heroUnlocked[id] = true;
  }
  normalizeWeapons(p, raw);
  ensureBasics(p);
  normalizeEquipped(p, raw);
  ensureBasics(p);
  // 时间回拨：不补体力，也不清掉回拨标志
  if (now < p.timeHigh) {
    p.energyAt = now;
    p.lastAt = now;
  } else {
    var gained = Math.floor((now - p.energyAt) / C.META_ECON.staminaRecoverMs);
    if (gained > 0) {
      p.energy = Math.min(C.META_ECON.maxStamina, p.energy + gained);
      p.energyAt += gained * C.META_ECON.staminaRecoverMs;
    }
    if (p.energy >= C.META_ECON.maxStamina) p.energyAt = now;
    p.timeHigh = now;
    p.lastAt = now;
  }
  p.settings = copy(C.SETTINGS);
  if (isObject(raw.settings)) {
    p.settings.vibrate = boolVal(raw.settings.vibrate, p.settings.vibrate);
    p.settings.quality = C.QUALITY_SETTINGS.indexOf(raw.settings.quality) >= 0 ? raw.settings.quality : 'auto';
    p.settings.music = intVal(raw.settings.music, 70, 0, 100);
    p.settings.sound = intVal(raw.settings.sound, 80, 0, 100);
    p.settings.damage = boolVal(raw.settings.damage, true);
    p.settings.smooth = boolVal(raw.settings.smooth, true);
  }
  p.salary = { date: typeof raw.salary === 'object' && raw.salary ? safeId(raw.salary.date, 10) : '', claimed: false };
  if (isObject(raw.salary) && raw.salary.date === dateKey(now) && raw.salary.claimed === true) p.salary.claimed = true;
  p.matchRewards = {};
  if (isObject(raw.matchRewards)) {
    for (id in raw.matchRewards) if (/^[\w:.-]{1,160}$/.test(id)) putKey(p.matchRewards, id, { coins: intVal(raw.matchRewards[id].coins, 0, 0, MAX_COINS) });
  }
  // 还没在武器页"收下"的新武器
  p.newWeapons = [];
  if (raw.newWeapons && raw.newWeapons.length) {
    for (k = 0; k < raw.newWeapons.length && p.newWeapons.length < 30; k++) {
      id = String(raw.newWeapons[k]);
      if (p.weapons[id] && p.newWeapons.indexOf(id) < 0) p.newWeapons.push(id);
    }
  }
  if (isObject(raw.stats)) {
    p.stats.matches = intVal(raw.stats.matches, 0, 0, MAX_COINS);
    p.stats.wins = intVal(raw.stats.wins, 0, 0, MAX_COINS);
    p.stats.kills = intVal(raw.stats.kills, 0, 0, MAX_COINS);
    p.stats.summons = intVal(raw.stats.summons, 0, 0, MAX_COINS);
    p.stats.heroes = intVal(raw.stats.heroes, 0, 0, MAX_COINS);
    p.stats.drops = intVal(raw.stats.drops, 0, 0, MAX_COINS);
    p.stats.bestWave = intVal(raw.stats.bestWave, 0, 0, 99999);
  }
  // 达到大帝后解锁隐藏武将（马忠按原版显示"头像解锁"，这里永远保持未解锁）
  if (p.stars >= C.RANKS[C.RANKS.length - 1].minStars) {
    for (k = BASE_HEROES; k < U.HERO_ORDER.length - 1; k++) {
      id = U.HERO_ORDER[k];
      p.heroUnlocked[id] = true;
      if (!p.equipped[id]) p.equipped[id] = instanceFor(p, U.HEROES[id].weapon, id);
    }
  }
  return p;
}

// ---------- 体力 ----------
function staminaInfo(p, now) {
  now = resolveNow(now);
  var full = p.energy >= C.META_ECON.maxStamina;
  return {
    cur: p.energy, max: C.META_ECON.maxStamina, full: full,
    nextInMs: full ? 0 : Math.max(0, C.META_ECON.staminaRecoverMs - (now - p.energyAt))
  };
}
function spendStamina(p, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  if (p.energy < C.META_ECON.matchStaminaCost) return { ok: false, error: 'insufficient_stamina' };
  p.energy -= C.META_ECON.matchStaminaCost;
  if (p.energyAt > now) p.energyAt = now;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return { ok: true };
}

// ---------- 结算 ----------
function settleMatch(p, summary, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (!isObject(summary)) return { ok: false, error: 'bad_summary' };
  var matchId = summary.matchId === undefined || summary.matchId === null ? '' : safeId(String(summary.matchId), 200);
  if (!matchId) return { ok: false, error: 'bad_match_id' };
  if (!isObject(p.matchRewards)) p.matchRewards = {};
  if (has(p.matchRewards, matchId)) {
    return { ok: true, duplicate: true, matchId: matchId, coins: 0, stars: 0, drops: [], firstHeroes: [] };
  }
  var win = summary.win === true || summary.win === 1;
  var wave = intVal(summary.wave, 0, 0, 99999);
  var kills = intVal(summary.kills, 0, 0, MAX_COINS);
  var summons = intVal(summary.summons, 0, 0, MAX_COINS);
  var heroes = [], i, h;
  if (summary.heroes && summary.heroes.length) {
    for (i = 0; i < summary.heroes.length; i++) {
      h = String(summary.heroes[i]);
      if (U.HEROES[h] && heroes.indexOf(h) < 0) heroes.push(h);
    }
  }
  if (summary.started !== true) p.plays += 1;
  if (win) p.wins += 1;
  if (wave > p.bestWave) p.bestWave = wave;
  var starGain = win ? 1 : 0;
  p.stars += starGain;
  p.stats.matches += 1;
  if (win) p.stats.wins += 1;
  if (wave > p.stats.bestWave) p.stats.bestWave = wave;
  p.stats.kills += kills;
  p.stats.summons += summons;
  p.stats.heroes += heroes.length;

  var baseCoins = win ? C.META_ECON.winCoins : C.META_ECON.lossCoins;
  var waveCoins = Math.min(wave, C.META_ECON.waveCoinCap) * C.META_ECON.waveCoins;
  var totalCoins = baseCoins + waveCoins;
  var firstHeroes = [], firstCoins = 0, wasLocked;
  // 图鉴：第一次召唤到的武将发奖励，并解锁图鉴里的记录
  for (i = 0; i < heroes.length; i++) {
    wasLocked = !p.heroUnlocked[heroes[i]];
    if (wasLocked) {
      p.heroUnlocked[heroes[i]] = true;
      if (!p.equipped[heroes[i]]) p.equipped[heroes[i]] = instanceFor(p, U.HEROES[heroes[i]].weapon, heroes[i]);
      firstHeroes.push(heroes[i]);
      firstCoins += C.META_ECON.firstHeroCoins;
    }
  }
  p.coins += totalCoins + firstCoins;

  // 大帝解锁隐藏武将（马忠是"头像解锁"，不在这里放出来）
  if (p.stars >= C.RANKS[C.RANKS.length - 1].minStars) {
    for (i = BASE_HEROES; i < U.HERO_ORDER.length - 1; i++) {
      var hid = U.HERO_ORDER[i];
      p.heroUnlocked[hid] = true;
      if (!p.equipped[hid]) p.equipped[hid] = instanceFor(p, U.HEROES[hid].weapon, hid);
    }
  }

  // 掉落：每局至少一把武器（见 DROP.baseRate），品质按权重
  var drops = [], rng = seeded(p.uid + ':' + matchId), qw = C.DROP.qualityWeights;
  var totalW = 0, r, acc, q = 'white', d, k, keys = C.QUALITY_ORDER;
  for (i = 0; i < keys.length; i++) totalW += qw[keys[i]];
  r = rng() * totalW;
  acc = 0;
  for (i = 0; i < keys.length; i++) { acc += qw[keys[i]]; if (r < acc) { q = keys[i]; break; } }
  d = U.WEAPON_ORDER[Math.floor(rng() * U.WEAPON_ORDER.length) % U.WEAPON_ORDER.length];
  var inst = makeInstance(p, d, q);
  var equippedTo = autoEquipFor(p, inst.id);
  drops.push({ id: inst.id, d: d, q: q, equippedTo: equippedTo });
  p.stats.drops += 1;
  p.newWeapons.push(inst.id);
  if (p.newWeapons.length > 30) p.newWeapons.shift();

  putKey(p.matchRewards, matchId, { coins: totalCoins + firstCoins, stars: starGain, wave: wave });
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return {
    ok: true, duplicate: false, matchId: matchId, win: win,
    coins: totalCoins + firstCoins, matchCoins: totalCoins, stars: starGain,
    starsTotal: p.stars, rank: rankOf(p), drops: drops, firstHeroes: firstHeroes
  };
}

// ---------- 军衔、俸禄、排行榜 ----------
function rankOf(p) {
  var i, r = C.RANKS[0], next = null;
  for (i = 0; i < C.RANKS.length; i++) {
    if (p.stars >= C.RANKS[i].minStars) r = C.RANKS[i];
    else { next = C.RANKS[i]; break; }
  }
  return { name: r.name, index: r.index, minStars: r.minStars, next: next, salary: r.salary };
}

function salaryInfo(p, now) {
  var today = dateKey(now), rank = rankOf(p);
  return { available: !(p.salary.date === today && p.salary.claimed), coins: rank.salary, rank: rank.name, date: today };
}

function claimSalary(p, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  var info = salaryInfo(p, now);
  if (!info.available) return { ok: false, error: 'already_claimed' };
  p.salary.date = dateKey(now);
  p.salary.claimed = true;
  p.coins += info.coins;
  return { ok: true, coins: info.coins, rank: info.rank };
}

// 排行榜：总榜按星级排序；省榜只显示同省的。自己永远插在正确位置，并标出"我"。
function leaderboardRows(p, tab, province) {
  var rows = [], i, item, rank, meRank = rankOf(p);
  for (i = 0; i < C.LEADERBOARD.length; i++) {
    item = C.LEADERBOARD[i];
    rows.push({ name: item.name, province: item.province, stars: item.stars, rankName: rankNameFor(item.stars) });
  }
  rows.push({ name: '我', province: province || '北京', stars: p.stars, rankName: meRank.name, me: true });
  rows.sort(function (a, b) { return b.stars - a.stars; });
  if (tab === 'province') rows = rows.filter(function (r) { return r.province === (province || '北京'); });
  for (i = 0; i < rows.length; i++) rows[i].place = i + 1;
  return rows.slice(0, 20);
}
function rankNameFor(stars) {
  var i, name = C.RANKS[0].name;
  for (i = 0; i < C.RANKS.length; i++) if (stars >= C.RANKS[i].minStars) name = C.RANKS[i].name;
  return name;
}

// ---------- 武器 ----------
function equipWeapon(p, heroId, instanceId) {
  if (!U.HEROES[heroId] || !p.heroUnlocked[heroId]) return { ok: false, error: 'not_unlocked' };
  if (instanceId === null) {
    if (p.equipped[heroId]) { delete p.equipped[heroId]; return { ok: true }; }
    return { ok: false, error: 'not_equipped' };
  }
  var inst = p.weapons[instanceId];
  if (!inst) return { ok: false, error: 'bad_weapon' };
  if (U.HEROES[heroId].weapon !== inst.d) return { ok: false, error: 'wrong_weapon' };
  var k;
  for (k in p.equipped) if (p.equipped[k] === instanceId && k !== heroId) return { ok: false, error: 'in_use' };
  p.equipped[heroId] = instanceId;
  return { ok: true };
}

function recycleWeapons(p, ids) {
  var used = {}, k, i, refund = 0, count = 0, refundByQ = { white: 10, green: 20, blue: 40, purple: 80, gold: 160 };
  for (k in p.equipped) used[p.equipped[k]] = 1;
  for (i = 0; i < ids.length; i++) {
    var id = ids[i], inst = p.weapons[id];
    if (!inst || used[id]) continue;
    refund += refundByQ[inst.q] || 10;
    delete p.weapons[id];
    count++;
  }
  p.coins = Math.min(MAX_COINS, p.coins + refund);
  return { ok: count > 0, count: count, coins: refund };
}

module.exports = {
  SAVE_VERSION: SAVE_VERSION,
  normalize: normalize,
  resetProfile: resetProfile,
  staminaInfo: staminaInfo,
  spendStamina: spendStamina,
  settleMatch: settleMatch,
  rankOf: rankOf,
  salaryInfo: salaryInfo,
  claimSalary: claimSalary,
  leaderboardRows: leaderboardRows,
  equipWeapon: equipWeapon,
  recycleWeapons: recycleWeapons,
  weaponOwner: weaponOwner,
  dateKey: dateKey
};
