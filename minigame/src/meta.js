'use strict';
// 局外存档与经济规则。这里允许使用本地日期和伪随机（按 uid+序号播种），
// 严禁被 core/ai 引入，避免把时间或设备随机数带进战斗确定性路径。
// 返回约定：成功 {ok:true,...}；失败 {ok:false,error:'原因'}。normalize/resetProfile 返回新对象。
//
// 2026-12-19 用户裁决后的规则：
//   段位：士兵→伍长→什长→百户→千户→校尉→都尉→指挥使→总兵→都统→将军→大将军；
//         每段 5 级、每级 3 星；赢一局 +1 星，输不扣星。显示「伍长 5-3」= 5 级 3 星。
//   经济：新玩家 0 刀币；体力上限 10，每天 0 点回满，每局扣 1；胜 +10 刀币，负 +0。
//   技能（2026-12-29 D4 B / D5 裁决）：技能固定 1 级、每天 0 点清空；每局最多持有 1 次补给机会（不叠加），
//         商店购买与转盘抽奖共用这一次机会：商店 3 候选与抽奖抽中结果分仓缓存，切界面不清；
//         商店空槽点价格直接买、满槽先预览选槽（未成交不扣钱，取消购买/退出界面保留机会）；
//         抽奖必须先看完广告（白名单除外），抽中后确认装槽或「取消不替换」（消耗本次机会、不扣刀币）。
//         今日已获得的技能进 skillBag，不再进入商店/转盘候选；玩家可从背包自由装槽/对调/卸下。
//   匹配：校尉及以上进入外部匹配通道，其余或超时由本地生成对手；玩家可见文案统一「匹配实力相近的对手」（D6）。
//   好友约战：分享携带「约战码」，好友用同一地图、同一种子、镜像段位应战（无服务端，异步约战）。
var C = require('./config/meta.js');
var S = require('./config/skills.js');
var U = require('./config/units.js');
var UNL = require('./config/unlocks.js');   // 2026-12-29 WD-185：段位解锁表（技能/兵种/武将/地图 + 池容量）
var TAL = require('./config/talents.js');
var EN = require('./config/enemies.js');
var adminMod = require('./admin.js');
var MAP_CFG = require('./config/maps.js');
var MAPS = MAP_CFG.MAPS, MAP_ORDER = MAP_CFG.MAP_ORDER;

var SAVE_VERSION = 6;   // v6：技能背包 skillBag、商店/抽奖双候选仓、签到/武将碎片/体力广告计数；必须与 save.js VERSION 同步
var DAY_MS = 24 * 60 * 60 * 1000;
var MAX_COINS = 999999999;
var MAX_TS = 8640000000000000;
var MAX_DUELS = 12;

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

// 用字符串播一个确定性随机源，排行榜、技能抽奖这种"看起来随机但可复现"的地方用它。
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

// ---------- 武器实例 ----------
// d 是武器定义 id，q 是品质（white..gold）。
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
  if (!hero || !canUseHero(p, hero)) return '';
  for (var i = 0; i < U.HERO_ORDER.length; i++) {
    heroId = U.HERO_ORDER[i];
    if (U.HEROES[heroId].weapon !== inst.d || !canUseHero(p, heroId)) continue;
    cur = p.equipped[heroId];
    curInst = cur ? p.weapons[cur] : null;
    if (!curInst || qualityRank(curInst.q) < qualityRank(inst.q)) {
      p.equipped[heroId] = instanceId;
      return heroId;
    }
  }
  return '';
}

// ---------- 段位解锁与实战资格（2026-12-29 D1/D2/D3/D8） ----------
// heroUnlocked = 图鉴荣誉收录（星数曾达标或碎片解锁过就保留，不随后台临时调高门槛被收回）；
// canUseHero / canUseTroop = 实战资格（当前星数达标，或马忠这类已用碎片兑换；后台 unlockOverrides 门槛即时生效）。
function starsUnlockHero(id, stars, admin) {
  if (!U.HEROES[id]) return false;
  var t = adminMod.unlockStarsFor(admin, 'heroes', id, UNL.heroes);
  if (t === undefined) return false;
  var s = (typeof stars === 'number' && isFinite(stars)) ? stars : 0;
  return s >= t;
}
function starsUnlockTroop(id, stars, admin) {
  if (!U.TROOPS[id]) return false;
  var t = adminMod.unlockStarsFor(admin, 'troops', id, UNL.troops);
  if (t === undefined) return false;
  var s = (typeof stars === 'number' && isFinite(stars)) ? stars : 0;
  return s >= t;
}
function starsUnlockSkill(id, stars, admin) {
  if (!S.typeOf(id)) return false;
  var t = adminMod.unlockStarsFor(admin, 'skills', id, UNL.skills);
  if (t === undefined) return false;
  var s = (typeof stars === 'number' && isFinite(stars)) ? stars : 0;
  return s >= t;
}
function starsUnlockMap(id, stars, admin) {
  if (!MAPS[id]) return false;
  var t = adminMod.unlockStarsFor(admin, 'maps', id, UNL.maps);
  if (t === undefined) return false;
  var s = (typeof stars === 'number' && isFinite(stars)) ? stars : 0;
  return s >= t;
}
function canUseHero(p, id, admin) {
  if (!p || !U.HEROES[id]) return false;
  if (starsUnlockHero(id, p.stars, admin)) return true;
  return !!(isObject(p.heroShardUnlock) && p.heroShardUnlock[id] === true);
}
function canUseTroop(p, id, admin) {
  if (!p || !U.TROOPS[id]) return false;
  return starsUnlockTroop(id, p.stars, admin);
}

// 保证每个实战可用武将都有一把武器可装（白武器按模板发）。
function instanceFor(p, d, heroId) {
  var k, used = {}, h;
  for (h in p.equipped) if (h !== heroId) used[p.equipped[h]] = 1;
  for (k in p.weapons) if (p.weapons[k].d === d && !used[k]) return k;
  return makeInstance(p, d, 'white').id;
}

function ensureBasics(p) {
  if (!isObject(p.heroUnlocked)) p.heroUnlocked = {};
  if (!isObject(p.heroShardUnlock)) p.heroShardUnlock = {};
  if (!isObject(p.equipped)) p.equipped = {};
  var i, id, h;
  for (i = 0; i < U.HERO_ORDER.length; i++) {
    id = U.HERO_ORDER[i];
    if (!canUseHero(p, id)) continue;
    h = U.HEROES[id];
    p.heroUnlocked[id] = true;
    if (p.equipped[id] && p.weapons[p.equipped[id]]) continue;
    p.equipped[id] = instanceFor(p, h.weapon, id);
  }
}

// 默认/推荐武将池：兵种取可用前 4（TROOP_ORDER：刀弓枪锤恒定前 4）；武将按 rosterPriority 取可用前 15（0 星为基础 12）。
function defaultRoster(p, admin) {
  var troops = [], heroes = [], i, id, seen = {};
  var prio = UNL.rosterPriority || U.HERO_ORDER;
  for (i = 0; i < U.TROOP_ORDER.length && troops.length < UNL.limits.rosterTroops; i++) {
    id = U.TROOP_ORDER[i];
    if (canUseTroop(p, id, admin)) { troops.push(id); seen[id] = 1; }
  }
  if (troops.length < UNL.limits.rosterTroops) {
    for (i = 0; i < U.TROOP_ORDER.length && troops.length < UNL.limits.rosterTroops; i++) {
      id = U.TROOP_ORDER[i];
      if (!seen[id] && canUseTroop(p, id)) { troops.push(id); seen[id] = 1; }
    }
  }
  seen = {};
  for (i = 0; i < prio.length && heroes.length < UNL.limits.rosterHeroesMax; i++) {
    id = prio[i];
    if (!seen[id] && canUseHero(p, id, admin)) { heroes.push(id); seen[id] = 1; }
  }
  for (i = 0; i < U.HERO_ORDER.length && heroes.length < UNL.limits.rosterHeroesMax; i++) {
    id = U.HERO_ORDER[i];
    if (!seen[id] && canUseHero(p, id, admin)) { heroes.push(id); seen[id] = 1; }
  }
  // 极端后台门槛兜底：不因后台临时调高门槛把池子缩到 12 人以下（不回写存档，开局另有净化）
  if (heroes.length < UNL.limits.rosterHeroesMin) {
    for (i = 0; i < prio.length && heroes.length < UNL.limits.rosterHeroesMin; i++) {
      id = prio[i];
      if (!seen[id] && U.HEROES[id] && canUseHero(p, id)) { heroes.push(id); seen[id] = 1; }
    }
  }
  return { troops: troops, heroes: heroes };
}

// 归一化玩家阵容（不带临时 admin 门槛，避免后台热配改写存档阵容）：
// 保留玩家原顺序与池内选择；只过滤实战不可用与重复；不足 12 才从默认/可用候补补齐；新解锁绝不自动塞入。
function normalizeRoster(p, raw) {
  var def = defaultRoster(p), troops = [], heroes = [], i, id, seenT = {}, seenH = {};
  var r = isObject(raw) && isObject(raw.roster) ? raw.roster : null;
  if (r && r.troops && r.troops.length) {
    for (i = 0; i < r.troops.length && troops.length < UNL.limits.rosterTroops; i++) {
      id = r.troops[i];
      if (typeof id !== 'string' || !U.TROOPS[id] || seenT[id] || !canUseTroop(p, id)) continue;
      seenT[id] = 1; troops.push(id);
    }
  }
  for (i = 0; i < def.troops.length && troops.length < UNL.limits.rosterTroops; i++) {
    id = def.troops[i];
    if (!seenT[id]) { seenT[id] = 1; troops.push(id); }
  }
  if (r && r.heroes && r.heroes.length) {
    for (i = 0; i < r.heroes.length && heroes.length < UNL.limits.rosterHeroesMax; i++) {
      id = r.heroes[i];
      if (typeof id !== 'string' || !U.HEROES[id] || seenH[id] || !canUseHero(p, id)) continue;
      seenH[id] = 1; heroes.push(id);
    }
  } else {
    for (i = 0; i < def.heroes.length; i++) {
      id = def.heroes[i];
      if (!seenH[id]) { seenH[id] = 1; heroes.push(id); }
    }
  }
  if (heroes.length < UNL.limits.rosterHeroesMin) {
    for (i = 0; i < def.heroes.length && heroes.length < UNL.limits.rosterHeroesMin; i++) {
      id = def.heroes[i];
      if (!seenH[id]) { seenH[id] = 1; heroes.push(id); }
    }
    for (i = 0; i < U.HERO_ORDER.length && heroes.length < UNL.limits.rosterHeroesMin; i++) {
      id = U.HERO_ORDER[i];
      if (!seenH[id] && canUseHero(p, id)) { seenH[id] = 1; heroes.push(id); }
    }
  }
  return { troops: troops, heroes: heroes };
}

// 段位/资格刷新：只更新图鉴荣誉与白武器并返回新解锁列表，不自动改玩家字池。
function refreshStarUnlocks(p, admin) {
  var out = [], i, id;
  if (!isObject(p.heroUnlocked)) p.heroUnlocked = {};
  for (i = 0; i < U.HERO_ORDER.length; i++) {
    id = U.HERO_ORDER[i];
    if (!canUseHero(p, id, admin)) continue;
    if (p.heroUnlocked[id] && p.equipped[id]) continue;
    var wasNew = !p.heroUnlocked[id];
    p.heroUnlocked[id] = true;
    if (!p.equipped[id]) p.equipped[id] = instanceFor(p, U.HEROES[id].weapon, id);
    if (wasNew) out.push(id);
  }
  return out;
}

function unlockDiff(p, starsBefore, admin) {
  var out = { heroes: [], skills: [], troops: [], maps: [] }, i, id;
  for (i = 0; i < U.HERO_ORDER.length; i++) {
    id = U.HERO_ORDER[i];
    if (!starsUnlockHero(id, starsBefore, admin) && starsUnlockHero(id, p.stars, admin)) out.heroes.push(id);
  }
  for (i = 0; i < S.ALL_ORDER.length; i++) {
    id = S.ALL_ORDER[i];
    if (!starsUnlockSkill(id, starsBefore, admin) && starsUnlockSkill(id, p.stars, admin)) out.skills.push(id);
  }
  for (i = 0; i < U.TROOP_ORDER.length; i++) {
    id = U.TROOP_ORDER[i];
    if (!starsUnlockTroop(id, starsBefore, admin) && starsUnlockTroop(id, p.stars, admin)) out.troops.push(id);
  }
  for (i = 0; i < MAP_ORDER.length; i++) {
    id = MAP_ORDER[i];
    if (!starsUnlockMap(id, starsBefore, admin) && starsUnlockMap(id, p.stars, admin)) out.maps.push(id);
  }
  return out;
}

function rosterCfg(p) {
  var r = isObject(p.roster) ? p.roster : defaultRoster(p);
  return { troops: r.troops.slice(), heroes: r.heroes.slice() };
}
function setRosterTroops(p, ids) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  var arr = [], i, id;
  if (!ids || !ids.length) return { ok: false, error: 'bad_list' };
  for (i = 0; i < ids.length && arr.length < UNL.limits.rosterTroops; i++) {
    id = ids[i];
    if (typeof id !== 'string' || !U.TROOPS[id]) continue;
    if (!canUseTroop(p, id)) return { ok: false, error: 'locked_troop', id: id };
    if (arr.indexOf(id) >= 0) continue;
    arr.push(id);
  }
  if (arr.length !== UNL.limits.rosterTroops) return { ok: false, error: 'bad_count', need: UNL.limits.rosterTroops };
  p.roster = { troops: arr, heroes: (isObject(p.roster) && p.roster.heroes ? p.roster.heroes.slice() : defaultRoster(p).heroes) };
  return { ok: true, troops: arr.slice() };
}
function rosterAddHero(p, id, admin) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (typeof id !== 'string' || !U.HEROES[id]) return { ok: false, error: 'bad_hero' };
  if (!canUseHero(p, id, admin)) return { ok: false, error: 'locked_hero' };
  if (!isObject(p.roster) || !p.roster.heroes) p.roster = defaultRoster(p);
  var arr = p.roster.heroes.slice();
  if (arr.indexOf(id) >= 0) return { ok: true, heroes: arr, already: true };
  if (arr.length >= UNL.limits.rosterHeroesMax) return { ok: false, error: 'pool_full', max: UNL.limits.rosterHeroesMax };
  arr.push(id);
  p.roster = { troops: p.roster.troops.slice(), heroes: arr };
  return { ok: true, heroes: arr.slice() };
}
function rosterReplaceHero(p, oldId, newId, admin) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (typeof oldId !== 'string' || typeof newId !== 'string' || !U.HEROES[newId]) return { ok: false, error: 'bad_hero' };
  if (!canUseHero(p, newId, admin)) return { ok: false, error: 'locked_hero' };
  var arr = (isObject(p.roster) && p.roster.heroes ? p.roster.heroes : defaultRoster(p).heroes).slice();
  var i = arr.indexOf(oldId);
  if (i < 0) return { ok: false, error: 'not_in_pool' };
  if (arr.indexOf(newId) >= 0) return { ok: false, error: 'already_in_pool' };
  arr[i] = newId;
  p.roster = { troops: p.roster.troops.slice(), heroes: arr };
  return { ok: true, heroes: arr.slice() };
}
// D3 A：允许玩家把池内武将撤出到候补，最少保留 12 人（防 2~3 将刷字漏洞，同时把池子自主权还给玩家）。
function rosterRemoveHero(p, id) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  var cur = (isObject(p.roster) && p.roster.heroes ? p.roster.heroes : defaultRoster(p).heroes).slice();
  var idx = cur.indexOf(id);
  if (idx < 0) return { ok: false, error: 'not_in_pool' };
  if (cur.length <= UNL.limits.rosterHeroesMin) return { ok: false, error: 'min_pool', min: UNL.limits.rosterHeroesMin };
  cur.splice(idx, 1);
  p.roster = { troops: p.roster.troops.slice(), heroes: cur };
  return { ok: true, heroes: cur.slice(), removed: id };
}
function applyRecommendedRoster(p, admin) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  var rec = defaultRoster(p, admin);
  var troops = (isObject(p.roster) && p.roster.troops && p.roster.troops.length === UNL.limits.rosterTroops)
    ? p.roster.troops.slice() : rec.troops.slice();
  p.roster = { troops: troops, heroes: rec.heroes.slice() };
  return { ok: true, troops: troops.slice(), heroes: rec.heroes.slice() };
}

// ---------- 技能槽（按下标保留空位；D4 B 固定 1 级） ----------
function emptySkillArray(slots) {
  var a = [], i;
  for (i = 0; i < slots; i++) a.push(null);
  return a;
}
function normalizeSkillList(raw, type, slots) {
  var out = emptySkillArray(slots), table = type === 'active' ? S.ACTIVE : S.PASSIVE;
  var i, it, id, used = {};
  if (raw && raw.length) {
    for (i = 0; i < raw.length && i < slots; i++) {
      it = raw[i];
      if (!isObject(it)) continue;
      id = typeof it.id === 'string' ? it.id : '';
      if (!table[id] || used[id]) continue;
      used[id] = true;
      out[i] = { id: id, level: 1 };   // 不再 out[k++] 压缩：卸下中间槽后 persist 也不前移
    }
  }
  return out;
}
function freshSkills() {
  return { active: emptySkillArray(S.SLOTS.active), passive: emptySkillArray(S.SLOTS.passive) };
}
// 技能候选快照归一化。2026-12-29 WD-185：抽奖 = 随机 8 个候选 + 抽中下标 pick；
// 商店 = 3 个候选 + 可选免广告下标。旧档（抽奖 1 个候选）也兼容，pick 缺省取 0。
function normalizeSkillOffer(raw, forcedMode) {
  var maxLen = forcedMode === 'shop' ? UNL.limits.shopCandidates : UNL.limits.drawCandidates;
  if (!isObject(raw) || !raw.ids || !raw.ids.length || raw.ids.length > maxLen) return null;
  var ids = [], prices = [], used = {}, i, id, mode, adFree = -1;
  for (i = 0; i < raw.ids.length; i++) {
    id = typeof raw.ids[i] === 'string' ? raw.ids[i] : '';
    if (!S.typeOf(id) || used[id]) return null;
    used[id] = true;
    ids.push(id);
    prices.push(intVal(raw.prices && raw.prices[i], S.priceOf(id), 0, 9999));
  }
  mode = forcedMode || (raw.mode === 'draw' || raw.mode === 'shop' ? raw.mode : (ids.length === 1 ? 'draw' : 'shop'));
  if (mode === 'shop' && raw.adFree !== undefined && raw.adFree !== null) {
    adFree = intVal(raw.adFree, -1, -1, ids.length - 1);
  }
  var pick = mode === 'draw' ? intVal(raw.pick, 0, 0, ids.length - 1) : -1;
  return {
    ids: ids, mode: mode, source: mode === 'draw' ? 'draw' : 'shop', pick: pick,
    prices: mode === 'draw' ? [] : prices, adFree: mode === 'shop' ? adFree : -1,
    adFreePaid: mode === 'shop' && adFree >= 0 && boolVal(raw.adFreePaid, false)
  };
}
function copyOffer(o) {
  if (!o) return null;
  return {
    ids: o.ids.slice(), mode: o.mode, source: o.source, pick: o.pick !== undefined ? o.pick : -1,
    prices: (o.prices || []).slice(), adFree: o.adFree, adFreePaid: o.adFreePaid === true
  };
}
function freshSignin() {
  return { date: '', streak: 0, total: 0, missStreak: 0, doubleDate: '', lastCoins: 0, lastShards: 0, lastStamina: 0 };
}
function copySkills(sk) {
  var out = { active: [], passive: [] }, keys = ['active', 'passive'], i, j, a;
  for (i = 0; i < keys.length; i++) {
    a = sk[keys[i]];
    for (j = 0; j < a.length; j++) out[keys[i]].push(a[j] ? { id: a[j].id, level: a[j].level } : null);
  }
  return out;
}
// 把档案里的技能装配转成可序列化的 {active, passive}（给 Battle / 约战码用）
function skillLoadOf(p) { return copySkills(p.skills || freshSkills()); }

function freshProfile(now) {
  var p = {
    v: SAVE_VERSION,
    uid: String(1040000000000 + (now % 100000000000)),
    avatar: 'zhaoyun',
    coins: C.META_ECON.initialCoins,
    stars: 0,
    energy: C.META_ECON.initialStamina,
    energyDate: dateKey(now),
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
    shards: {},                                // 未合成的武器碎片：{ 武器id: 1..9 }
    minLevel: EN.WAVES.levelBase,              // 敌方波次最小等级：胜 +1、负 -1（1..WAVES.levelMax）
    skills: freshSkills(),
    skillsDay: dateKey(now),                   // 技能道具仅当天有效，跨天 0 点重置
    talents: {},
    skillReward: { open: false, mode: '' },
    drawSeq: 0,
    skillOffer: null,          // 旧字段兼容镜像，新流程读 skillShopOffer / skillDrawResult
    skillBag: [],              // D4 B：今日已获得的技能 id（含已上阵），跨天清空
    skillShopOffer: null,      // 商店 3 候选缓存（与抽中结果分仓，切 tab 不互洗）
    skillDrawResult: null,     // 转盘抽中待确认结果
    heroShard: 0,              // 武将碎片（每日签到抽取，用于马忠等兑换）
    heroShardUnlock: {},       // 通过碎片解锁实战资格的武将（保留 120 星双轨）
    signin: freshSignin(),
    staminaAd: { date: '', count: 0 },
    lastDailyMap: null,        // { date, mapId } 同日缓存，避免同日升段跳图
    duels: [],
    salary: { date: '', claimed: false },
    matchRewards: {},
    newWeapons: [],
    settings: copy(C.SETTINGS),
    stats: { matches: 0, wins: 0, kills: 0, summons: 0, heroes: 0, drops: 0, bestWave: 0 },
    roster: null   // 2026-12-29 WD-185：玩家阵容（兵种 4 + 武将池 12..15），ensureBasics 后填默认
  };
  ensureBasics(p);
  p.roster = defaultRoster(p);
  return p;
}

function resetProfile(now) { return freshProfile(resolveNow(now)); }

function normalizeWeapons(p, raw) {
  var id, inst, q;
  p.weapons = {};
  if (isObject(raw.weapons)) {
    for (id in raw.weapons) {
      inst = raw.weapons[id];
      if (!isObject(inst)) continue;
      // 2026-12-26：旧档里作废的自拟武器（巧变枪/破军枪/虎啸枪/七里剑，原版武器库里没有）换成现在的替代品，不丢玩家的东西
      if (!U.WEAPONS[inst.d] && U.LEGACY_WEAPONS && U.LEGACY_WEAPONS[inst.d]) inst = { d: U.LEGACY_WEAPONS[inst.d], q: inst.q };
      if (!U.WEAPONS[inst.d]) continue;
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

// 未合成武器碎片：只认配置里有的武器，数量限制在 0..perCraft-1（满 10 会当场合成，不会存到 10）。
function normalizeShards(p, raw) {
  var id, n, max = C.SHARDS.perCraft - 1;
  p.shards = {};
  if (!isObject(raw.shards)) return;
  for (id in raw.shards) {
    if (!U.WEAPONS[id] && U.LEGACY_WEAPONS && U.LEGACY_WEAPONS[id]) id = U.LEGACY_WEAPONS[id];
    if (!U.WEAPONS[id]) continue;
    n = intVal(raw.shards[id], 0, 0, max);
    if (n > 0) p.shards[id] = n;
  }
}

// 碎片自动合成时的品质：按 DROP.qualityWeights 确定性抽取（用 uid + 实例序号播种，不碰设备随机数）。
function rollShardQuality(p, seq) {
  var qw = C.DROP.qualityWeights, keys = C.QUALITY_ORDER, totalW = 0, i, r, acc = 0;
  for (i = 0; i < keys.length; i++) totalW += qw[keys[i]];
  if (!(totalW > 0)) return 'white';
  r = seeded(p.uid + ':shardcraft:' + seq)() * totalW;
  for (i = 0; i < keys.length; i++) {
    acc += qw[keys[i]];
    if (r < acc) return keys[i];
  }
  return 'white';
}

// 拾取/发放武器碎片：同种累计，满 perCraft 个自动合成 1 把武器（品质按权重确定性抽），
// 合出来的武器继续走 autoEquipFor + newWeapons 提示。返回 { ok, weapon, count, crafted:[...] }。
function addShard(p, weaponId, n) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (!U.WEAPONS[weaponId]) return { ok: false, error: 'bad_weapon' };
  n = intVal(n, 1, 0, 99);
  if (n <= 0) return { ok: false, error: 'bad_count' };
  if (!isObject(p.shards)) p.shards = {};
  if (!isObject(p.weapons)) p.weapons = {};
  if (!isObject(p.equipped)) p.equipped = {};
  if (!isObject(p.heroUnlocked)) p.heroUnlocked = {};
  if (!p.newWeapons || typeof p.newWeapons.push !== 'function') p.newWeapons = [];
  if (!isObject(p.stats)) p.stats = { matches: 0, wins: 0, kills: 0, summons: 0, heroes: 0, drops: 0, bestWave: 0 };
  p.nextWeaponId = intVal(p.nextWeaponId, 1, 1, 99999999);
  var per = C.SHARDS.perCraft;
  var count = intVal(p.shards[weaponId], 0, 0, per - 1) + n;
  var crafted = [], q, inst, eq;
  while (count >= per) {
    count -= per;
    q = rollShardQuality(p, p.nextWeaponId);
    inst = makeInstance(p, weaponId, q);
    eq = autoEquipFor(p, inst.id);
    crafted.push({ id: inst.id, d: weaponId, q: q, equippedTo: eq });
    p.newWeapons.push(inst.id);
    if (p.newWeapons.length > 30) p.newWeapons.shift();
    p.stats.drops = (p.stats.drops || 0) + 1;
  }
  if (count > 0) p.shards[weaponId] = count;
  else delete p.shards[weaponId];
  return { ok: true, weapon: weaponId, count: count, crafted: crafted };
}

function isTroopKey(key) { return typeof key === 'string' && key.indexOf('troop:') === 0; }
function normalizeEquipped(p, raw) {
  var targetId, instId, used = {}, type, def;
  p.equipped = {};
  if (!isObject(raw.equipped)) return;
  for (targetId in raw.equipped) {
    instId = raw.equipped[targetId];
    if (typeof instId !== 'string' || !p.weapons[instId] || used[instId]) continue;
    if (isTroopKey(targetId)) {
      type = targetId.slice(6);
      if (!U.TROOPS[type]) continue;
      def = U.WEAPONS[p.weapons[instId].d];
      if (!def || !U.troopAcceptsWeapon(type, def.cls, p.weapons[instId].d)) continue;
      p.equipped[targetId] = instId;
      used[instId] = 1;
      continue;
    }
    if (!U.HEROES[targetId] || !canUseHero(p, targetId)) continue;
    // 2026-12-26：3 级将没有专属武器，同类（枪/剑/弓）都能装；其余武将仍只能用自己的专属（见 units.heroAcceptsWeapon）
    if (!U.heroAcceptsWeapon(targetId, p.weapons[instId].d)) continue;
    p.equipped[targetId] = instId;
    used[instId] = 1;
  }
}

// 天赋序列等级表：只收已知节点、等级 0..max、同一分支必须从上往下满级才能点下一格；
// 总花费不能超过已获得技能点（每升一个大段位 = 1 点；士兵为 0）。
function normalizeTalents(raw, stars) {
  var out = {}, earned = Math.floor(Math.max(0, stars || 0) / C.STARS_PER_RANK), used = 0;
  var ti, tab, nodes, ni, key, lv, seen = {};
  if (!isObject(raw)) return out;
  for (ti = 0; ti < TAL.TAB_ORDER.length; ti++) {
    tab = TAL.TAB_ORDER[ti]; nodes = TAL.TABS[tab].nodes;
    for (ni = 0; ni < nodes.length; ni++) {
      key = tab + ':' + ni;
      lv = intVal(raw[key], 0, 0, nodes[ni].max);
      if (used + lv > earned) lv = Math.max(0, earned - used);
      if (lv > 0) {
        if (ni > 0 && seen[tab + ':' + (ni - 1)] !== nodes[ni - 1].max) lv = 0;
        else { out[key] = lv; used += lv; }
      }
      if (lv === nodes[ni].max) seen[key] = lv;
    }
  }
  return out;
}

// 天赋状态：earned = 已晋升的大段位数（RANKS 下标），points = 可用点数。
function talentState(p) {
  var earned = rankOf(p).index, used = 0, tabs = [], ti, tab, nodes, levels, ni, lv, key;
  for (ti = 0; ti < TAL.TAB_ORDER.length; ti++) {
    tab = TAL.TAB_ORDER[ti]; nodes = TAL.TABS[tab].nodes; levels = [];
    for (ni = 0; ni < nodes.length; ni++) {
      key = tab + ':' + ni;
      lv = intVal(p.talents && p.talents[key], 0, 0, nodes[ni].max);
      levels.push(lv);
      used += lv;
    }
    tabs.push({ id: tab, name: TAL.TABS[tab].name, levels: levels });
  }
  return { earned: earned, used: used, points: Math.max(0, earned - used), tabs: tabs };
}
function upgradeTalent(p, tab, idx) {
  var def = TAL.TABS[tab], i, nodes, st, lv, key;
  if (!def) return { ok: false, error: 'bad_tab' };
  nodes = def.nodes;
  idx = intVal(idx, -1, 0, 99);
  if (idx < 0 || idx >= nodes.length) return { ok: false, error: 'bad_node' };
  if (!isObject(p.talents)) p.talents = {};
  st = talentState(p);
  key = tab + ':' + idx;
  lv = intVal(p.talents[key], 0, 0, nodes[idx].max);
  if (lv >= nodes[idx].max) return { ok: false, error: 'max' };
  for (i = 0; i < idx; i++) {
    if (intVal(p.talents[tab + ':' + i], 0, 0, nodes[i].max) < nodes[i].max) return { ok: false, error: 'locked' };
  }
  if (st.points <= 0) return { ok: false, error: 'points' };
  p.talents[key] = lv + 1;
  return { ok: true, tab: tab, idx: idx, level: lv + 1, points: st.points - 1 };
}

// 2026-12-27 后台可配置的地图轮换（启停 + 顺序）：
// 后台下发同结构 JSON（{ order: ['julu', ...], enabled: { julu: false, ... } }，可以是字符串/对象），
// 未传的字段沿用 config/maps.js 的 MAP_ROTATION 默认值。
// 规则：只保留 MAPS 里存在的地图、去重、enabled===false 的停用；全部停用/空配置时回落到默认地图 id，保证有图可开。
function resolveMapRotation(adminCfg) {
  var raw = adminCfg, def = MAP_CFG.MAP_ROTATION || {}, order, en, out = [], seen = {}, i, id;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch (e) { raw = null; }
  }
  order = (raw && raw.order && typeof raw.order.length === 'number') ? raw.order : (def.order || MAP_ORDER);
  en = (raw && isObject(raw.enabled)) ? raw.enabled : (def.enabled || {});
  for (i = 0; i < order.length; i++) {
    id = String(order[i] || '');
    if (!id || !has(MAPS, id) || seen[id]) continue;
    if (en[id] === false) continue;
    seen[id] = 1;
    out.push(id);
  }
  if (!out.length) {
    id = has(MAPS, C.MAPS_DEFAULT_ID) ? C.MAPS_DEFAULT_ID : MAP_ORDER[0];
    out.push(id);
  }
  return out;
}

// 每日地图轮换：启停/顺序由后台配置决定（默认 12 张依次轮换），按本地日历日序号取模。
// 2026-12-29 WD-185：轮换池再按玩家段位过滤（低段位看不到高段位图）；全部不可用/全停用时回落默认图。
// 本地 0 点后日期序号 +1，自动换到下一张；轮换表去重且长度 >= 2 时，相邻两天一定不同。
function dailyMapId(now, adminCfg, stars, admin) {
  var list = resolveMapRotation(adminCfg), out = [], i, id;
  for (i = 0; i < list.length; i++) {
    id = list[i];
    if (starsUnlockMap(id, stars, admin)) out.push(id);
  }
  if (!out.length) out = list.slice(0, 1);
  var d = new Date(resolveNow(now));
  var day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  var n = out.length;
  return out[((day % n) + n) % n];
}
// 按玩家档案取今日地图：同日已缓存且仍在「后台启用 ∩ 星数解锁」池内就固定不变（同日升段不跳图）；
// 跨天或缓存失效才重选，并尽量避开上一张地图。返回 mapId，并把结果写回 p.lastDailyMap（调用方 persist）。
function dailyMapForProfile(p, now, adminCfg, admin) {
  now = resolveNow(now);
  var today = dateKey(now), yesterday = dateKey(now - DAY_MS);
  var list = resolveMapRotation(adminCfg), pool = [], i, id;
  for (i = 0; i < list.length; i++) {
    id = list[i];
    if (starsUnlockMap(id, p && p.stars, admin)) pool.push(id);
  }
  if (!pool.length) pool = list.slice(0, 1);
  var last = p && isObject(p.lastDailyMap) ? p.lastDailyMap : null;
  if (last && last.date === today && pool.indexOf(last.mapId) >= 0) return last.mapId;
  var excludeId = last && (last.date === yesterday || last.date < today) ? last.mapId : '';
  var cand = [], chosen;
  for (i = 0; i < pool.length; i++) if (pool[i] !== excludeId) cand.push(pool[i]);
  if (!cand.length) cand = pool.slice();
  var d = new Date(now);
  var day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  chosen = cand[((day % cand.length) + cand.length) % cand.length];
  if (p) p.lastDailyMap = { date: today, mapId: chosen };
  return chosen;
}

function normalizeDuels(p, raw) {
  p.duels = [];
  if (!raw.duels || !raw.duels.length) return;
  var i, r, out;
  for (i = 0; i < raw.duels.length && p.duels.length < MAX_DUELS; i++) {
    r = raw.duels[i];
    if (!isObject(r)) continue;
    out = {
      kind: r.kind === 'result' ? 'result' : 'invite',
      uid: safeId(String(r.uid || ''), 20),
      stars: intVal(r.stars, 0, 0, C.MAX_STAR_VALUE),
      mapId: MAPS[r.mapId] ? String(r.mapId) : C.MAPS_DEFAULT_ID,
      seed: intVal(r.seed, 1, 1, 4294967295),
      win: intVal(r.win, -1, -1, 1),
      wave: intVal(r.wave, 0, 0, 99999),
      date: safeId(String(r.date || ''), 10)
    };
    if (!out.uid) continue;
    p.duels.push(out);
  }
}

function normalize(raw, now) {
  now = resolveNow(now);
  raw = isObject(raw) ? raw : {};
  var p = freshProfile(now), k, id, today = dateKey(now);
  p.coins = intVal(raw.coins, p.coins, 0, MAX_COINS);
  p.stars = intVal(raw.stars, 0, 0, C.MAX_STAR_VALUE);
  p.talents = normalizeTalents(raw.talents, p.stars);
  p.plays = intVal(raw.plays, 0, 0, MAX_COINS);
  p.wins = intVal(raw.wins, 0, 0, MAX_COINS);
  p.bestWave = intVal(raw.bestWave, 0, 0, 99999);
  p.seenHelp = boolVal(raw.seenHelp, false);
  p.noticeRead = boolVal(raw.noticeRead, false);
  p.uid = safeId(raw.uid, 32) || p.uid;
  p.avatar = C.AVATARS.indexOf(raw.avatar) >= 0 ? raw.avatar : 'zhaoyun';
  p.lastAt = intVal(raw.lastAt, now, 0, MAX_TS);
  p.timeHigh = Math.max(intVal(raw.timeHigh, 0, 0, MAX_TS), intVal(raw.lastAt, 0, 0, MAX_TS));
  // 防御：存档里的"未来时间"超过 7 天，多半是设备时钟不对（或旧版把页面运行时长存了进来）。
  var staleFuture = p.timeHigh > now + 7 * DAY_MS;
  if (staleFuture) { p.timeHigh = now; p.lastAt = now; }

  // 体力：每天 0 点（本地日期变化）回满到至少 maxStamina(10)，签到/广告/购买多出的体力可暂存到 storeMax(30)；时间回拨不补体力。
  p.energy = intVal(raw.energy, C.META_ECON.initialStamina, 0, C.META_ECON.staminaStoreMax);
  var rawDate = typeof raw.energyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.energyDate) ? raw.energyDate : '';
  if (!rawDate) rawDate = dateKey(intVal(raw.energyAt, now, 0, MAX_TS)) || today;
  p.energyDate = rawDate;
  var rollback = now < p.timeHigh;
  if (!rollback && today !== p.energyDate) {
    p.energy = Math.min(C.META_ECON.staminaStoreMax, Math.max(p.energy, C.META_ECON.maxStamina));
    p.energyDate = today;
  }
  p.energyAt = staleFuture ? now : intVal(raw.energyAt, p.timeHigh, 0, MAX_TS);
  if (rollback) p.energyAt = now;
  if (!rollback) { p.timeHigh = Math.max(p.timeHigh, now); p.lastAt = now; } else { p.energyAt = now; p.lastAt = now; }

  // 武将图鉴荣誉（heroUnlocked）与碎片实战资格（heroShardUnlock）分离（D2 A）：
  // 旧档 heroUnlocked 保留为图鉴荣誉，不直接等于实战资格；实战资格由 canUseHero 按星数/碎片判定。
  p.heroShard = intVal(raw.heroShard, 0, 0, 999999);
  p.heroShardUnlock = {};
  if (isObject(raw.heroShardUnlock)) {
    for (id in raw.heroShardUnlock) if (U.HEROES[id] && raw.heroShardUnlock[id] === true) p.heroShardUnlock[id] = true;
  }
  p.heroUnlocked = {};
  for (k = 0; k < U.HERO_ORDER.length; k++) {
    id = U.HERO_ORDER[k];
    if (starsUnlockHero(id, p.stars) || p.heroShardUnlock[id]) p.heroUnlocked[id] = true;
  }
  if (isObject(raw.heroUnlocked)) {
    for (id in raw.heroUnlocked) if (U.HEROES[id] && raw.heroUnlocked[id]) p.heroUnlocked[id] = true;
  }
  normalizeWeapons(p, raw);
  normalizeShards(p, raw);
  p.minLevel = intVal(raw.minLevel, EN.WAVES.levelBase, 1, EN.WAVES.levelMax);
  // 先从存档恢复已装配武器，再补齐新解锁/坏档缺失项；反序会先凭空造出孤立武器并推进 nextWeaponId，破坏 normalize 幂等。
  normalizeEquipped(p, raw);
  ensureBasics(p);
  // 2026-12-29 WD-185：玩家阵容（兵种上阵 4、武将池 12..15），新档/坏档回默认
  p.roster = normalizeRoster(p, raw);

  // 局外技能、抽奖状态：道具仅当天有效，本地日期跨天（0 点后）清空技能与未领奖励；
  // 时间回拨不重置（与体力同规则）；旧存档没有 skillsDay 时先把现有技能保留到今天，再按天重置。
  var rawSkillsDay = typeof raw.skillsDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.skillsDay) ? raw.skillsDay : '';
  var skillsReset = false;
  if (!rawSkillsDay) {
    p.skillsDay = today;
  } else if (!rollback && today !== rawSkillsDay) {
    p.skillsDay = today;
    skillsReset = true;
  } else {
    p.skillsDay = rawSkillsDay;
  }
  p.skills = freshSkills();
  if (!skillsReset && isObject(raw.skills)) {
    p.skills.active = normalizeSkillList(raw.skills.active, 'active', S.SLOTS.active);
    p.skills.passive = normalizeSkillList(raw.skills.passive, 'passive', S.SLOTS.passive);
  }
  // 当日技能背包：raw.skillBag ∪ 当前已装配技能（防止旧档/直写技能没进背包导致无法卸下或对调）；跨天清空
  p.skillBag = [];
  if (!skillsReset) {
    if (Array.isArray(raw.skillBag)) {
      for (k = 0; k < raw.skillBag.length && p.skillBag.length < S.ALL_ORDER.length; k++) {
        id = raw.skillBag[k];
        if (typeof id === 'string' && S.typeOf(id) && p.skillBag.indexOf(id) < 0) p.skillBag.push(id);
      }
    }
    var skTypes = ['active', 'passive'], ti, si, sid;
    for (ti = 0; ti < skTypes.length; ti++) {
      for (si = 0; si < p.skills[skTypes[ti]].length; si++) {
        sid = p.skills[skTypes[ti]][si] ? p.skills[skTypes[ti]][si].id : '';
        if (sid && p.skillBag.indexOf(sid) < 0 && p.skillBag.length < S.ALL_ORDER.length) p.skillBag.push(sid);
      }
    }
  }
  p.skillReward = { open: false, mode: '' };
  if (!skillsReset && isObject(raw.skillReward)) {
    p.skillReward.open = boolVal(raw.skillReward.open, false);
    p.skillReward.mode = raw.skillReward.mode === 'draw' || raw.skillReward.mode === 'shop' ? raw.skillReward.mode : '';
  }
  p.drawSeq = intVal(raw.drawSeq, 0, 0, MAX_COINS);
  // 双候选仓分仓持久化（购买机会 open=true 时才保留）；兼容旧档单 skillOffer 一次性迁移
  p.skillShopOffer = (!skillsReset && p.skillReward.open) ? normalizeSkillOffer(raw.skillShopOffer, 'shop') : null;
  p.skillDrawResult = (!skillsReset && p.skillReward.open) ? normalizeSkillOffer(raw.skillDrawResult, 'draw') : null;
  if (!skillsReset && p.skillReward.open && !p.skillShopOffer && !p.skillDrawResult && isObject(raw.skillOffer)) {
    var legacyOffer = normalizeSkillOffer(raw.skillOffer);
    if (legacyOffer) {
      if (legacyOffer.mode === 'draw') p.skillDrawResult = legacyOffer;
      else p.skillShopOffer = legacyOffer;
    }
  }
  if (!p.skillReward.open) {
    p.skillShopOffer = null; p.skillDrawResult = null; p.skillReward.mode = '';
  }
  p.skillOffer = p.skillDrawResult || p.skillShopOffer || null;
  normalizeDuels(p, raw);

  p.signin = freshSignin();
  if (isObject(raw.signin)) {
    p.signin.date = typeof raw.signin.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.signin.date) ? raw.signin.date : '';
    p.signin.streak = intVal(raw.signin.streak, 0, 0, 999999);
    p.signin.total = intVal(raw.signin.total, 0, 0, 999999);
    p.signin.missStreak = intVal(raw.signin.missStreak, 0, 0, C.SIGNIN.pityMisses);
    p.signin.doubleDate = typeof raw.signin.doubleDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.signin.doubleDate) ? raw.signin.doubleDate : '';
    p.signin.lastCoins = intVal(raw.signin.lastCoins, 0, 0, 100000);
    p.signin.lastShards = intVal(raw.signin.lastShards, 0, 0, 100000);
    p.signin.lastStamina = intVal(raw.signin.lastStamina, 0, 0, C.SIGNIN.staminaDaily);
  }
  p.staminaAd = { date: '', count: 0 };
  if (isObject(raw.staminaAd)) {
    p.staminaAd.date = typeof raw.staminaAd.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.staminaAd.date) ? raw.staminaAd.date : '';
    p.staminaAd.count = intVal(raw.staminaAd.count, 0, 0, C.META_ECON.staminaAdDailyMax);
  }
  p.lastDailyMap = null;
  if (isObject(raw.lastDailyMap) && typeof raw.lastDailyMap.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(raw.lastDailyMap.date) && MAPS[raw.lastDailyMap.mapId]) {
    p.lastDailyMap = { date: raw.lastDailyMap.date, mapId: raw.lastDailyMap.mapId };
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
  if (isObject(raw.salary) && raw.salary.date === today && raw.salary.claimed === true) p.salary.claimed = true;
  p.matchRewards = {};
  if (isObject(raw.matchRewards)) {
    for (id in raw.matchRewards) if (/^[\w:.-]{1,160}$/.test(id)) {
      putKey(p.matchRewards, id, {
        coins: intVal(raw.matchRewards[id].coins, 0, 0, MAX_COINS),
        stars: intVal(raw.matchRewards[id].stars, 0, 0, 99),
        wave: intVal(raw.matchRewards[id].wave, 0, 0, 99999),
        draw: intVal(raw.matchRewards[id].draw, 0, 0, 1)
      });
    }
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
  // 2026-12-28 审查 B1 注释更新（2026-12-29 WD-185）：武将解锁改由段位表驱动，旧档兼容分支保留。
  return p;
}

// ---------- 体力（D7 A：0 点回满到至少 10，暂存上限 30；广告 +5 每日限 3 次） ----------
function effectiveEnergy(p, now) {
  if (now >= (p.timeHigh || 0) && dateKey(now) !== p.energyDate) {
    return Math.min(C.META_ECON.staminaStoreMax, Math.max(intVal(p.energy, 0, 0, C.META_ECON.staminaStoreMax), C.META_ECON.maxStamina));
  }
  return p.energy;
}
function staminaInfo(p, now) {
  now = resolveNow(now);
  var cur = effectiveEnergy(p, now);
  return {
    cur: cur, max: C.META_ECON.maxStamina, storeMax: C.META_ECON.staminaStoreMax,
    full: cur >= C.META_ECON.staminaStoreMax, dailyFull: cur >= C.META_ECON.maxStamina,
    nextInMs: 0, resetDaily: true
  };
}
function spendStamina(p, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  var today = dateKey(now);
  if (today !== p.energyDate) {
    p.energy = Math.min(C.META_ECON.staminaStoreMax, Math.max(intVal(p.energy, 0, 0, C.META_ECON.staminaStoreMax), C.META_ECON.maxStamina));
    p.energyDate = today;
  }
  if (p.energy < C.META_ECON.matchStaminaCost) return { ok: false, error: 'insufficient_stamina' };
  p.energy -= C.META_ECON.matchStaminaCost;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return { ok: true };
}
function staminaAdInfo(p, now) {
  now = resolveNow(now);
  var today = dateKey(now);
  var count = (isObject(p.staminaAd) && p.staminaAd.date === today) ? intVal(p.staminaAd.count, 0, 0, C.META_ECON.staminaAdDailyMax) : 0;
  var cur = effectiveEnergy(p, now);
  var max = C.META_ECON.staminaAdDailyMax, storeMax = C.META_ECON.staminaStoreMax;
  var err = '';
  if (now < (p.timeHigh || 0)) err = 'time_rollback';
  else if (count >= max) err = 'ad_limit';
  else if (cur >= storeMax) err = 'stamina_full';
  return {
    count: count, max: max, remaining: Math.max(0, max - count), add: C.META_ECON.staminaAdAdd,
    cur: cur, storeMax: storeMax, canClaim: !err, full: cur >= storeMax, error: err
  };
}
function claimStaminaAd(p, now) {
  now = resolveNow(now);
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  var today = dateKey(now);
  if (today !== p.energyDate) {
    p.energy = Math.min(C.META_ECON.staminaStoreMax, Math.max(intVal(p.energy, 0, 0, C.META_ECON.staminaStoreMax), C.META_ECON.maxStamina));
    p.energyDate = today;
  }
  var info = staminaAdInfo(p, now);
  if (!info.canClaim) return { ok: false, error: info.error || 'ad_limit' };
  var add = Math.min(C.META_ECON.staminaAdAdd, C.META_ECON.staminaStoreMax - p.energy);
  p.energy += add;
  p.staminaAd = { date: today, count: info.count + 1 };
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, add: add, energy: p.energy, count: info.count + 1, max: info.max };
}

// ---------- 段位（D6 A：星数不设 179 封顶；≥180 星显示「大将军 · ★N」，不泄露对手来源） ----------
function rankOf(p) {
  var raw = isObject(p) ? p.stars : p;
  raw = typeof raw === 'number' && isFinite(raw) ? Math.floor(raw) : 0;
  if (raw < 0) raw = 0;
  var max = C.MAX_STAR_VALUE;
  var topIdx = C.RANKS.length - 1;
  if (raw > C.MAX_STARS) {
    var tr = C.RANKS[topIdx];
    return {
      name: tr.name, index: topIdx, minStars: tr.minStars, salary: tr.salary,
      level: C.RANK_RULES.levelsPerRank, star: C.RANK_RULES.starsPerLevel,
      label: tr.name + ' · ★' + raw, stars: raw, max: max, next: null, topped: true, rankIndex: topIdx
    };
  }
  var total = raw;
  var idx = Math.floor(total / C.STARS_PER_RANK);
  if (idx >= C.RANKS.length) idx = topIdx;
  var r = C.RANKS[idx], pos = total - r.minStars;
  var level = Math.floor(pos / C.RANK_RULES.starsPerLevel) + 1;
  var star = pos % C.RANK_RULES.starsPerLevel + 1;
  return {
    name: r.name, index: idx, minStars: r.minStars, salary: r.salary,
    level: level, star: star, label: r.name + ' ' + level + '-' + star,
    stars: total, max: C.MAX_STARS,
    next: idx + 1 < C.RANKS.length ? C.RANKS[idx + 1] : null,
    topped: false, rankIndex: idx
  };
}
function rankLabelFor(stars) { return rankOf(stars).label; }
function salaryInfo(p, now) {
  var today = dateKey(resolveNow(now)), rank = rankOf(p);
  return { available: !(p.salary.date === today && p.salary.claimed), coins: rank.salary, rank: rank.name, rankLabel: rank.label, date: today };
}
function claimSalary(p, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  var info = salaryInfo(p, now);
  if (!info.available) return { ok: false, error: 'already_claimed' };
  p.salary.date = dateKey(now);
  p.salary.claimed = true;
  p.coins += info.coins;
  return { ok: true, coins: info.coins, rank: info.rank, rankLabel: info.rankLabel };
}

// ---------- 结算 ----------
function settleMatch(p, summary, now, admin) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (!isObject(summary)) return { ok: false, error: 'bad_summary' };
  var matchId = summary.matchId === undefined || summary.matchId === null ? '' : safeId(String(summary.matchId), 200);
  if (!matchId) return { ok: false, error: 'bad_match_id' };
  if (!isObject(p.matchRewards)) p.matchRewards = {};
  if (has(p.matchRewards, matchId)) {
    var dupLv = intVal(p.minLevel, EN.WAVES.levelBase, 1, EN.WAVES.levelMax);
    return { ok: true, duplicate: true, matchId: matchId, coins: 0, stars: 0, draws: 0, skillReward: 0, drops: [], firstHeroes: [],
      skillCarryOver: false, minLevel: dupLv, minLevelBefore: dupLv, minLevelDelta: 0 };
  }
  ensureSkillsDay(p, now);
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
  var beforeStars = p.stars;
  p.stars = Math.min(C.MAX_STAR_VALUE, p.stars + starGain);
  starGain = p.stars - beforeStars;
  p.stats.matches += 1;
  if (win) p.stats.wins += 1;
  if (wave > p.stats.bestWave) p.stats.bestWave = wave;
  p.stats.kills += kills;
  p.stats.summons += summons;
  p.stats.heroes += heroes.length;

  var totalCoins = win ? C.META_ECON.winCoins : C.META_ECON.lossCoins;
  var firstHeroes = [], firstCoins = 0;
  // D2 A / D3 A：首次召唤不再绕过星数解锁图鉴/实战资格；新达星解锁只发图鉴荣誉与白武器，不自动塞入玩家字池。
  refreshStarUnlocks(p, admin);
  var unlocks = unlockDiff(p, beforeStars, admin);
  p.coins = Math.min(MAX_COINS, p.coins + totalCoins + firstCoins);

  // D5：每局最多持有 1 次机会。上局机会未用就结算下一局时结转旧机会与候选仓，不覆盖、不囤第 2 次。
  var skillCarryOver = !!(isObject(p.skillReward) && p.skillReward.open === true);
  var drawGain = skillCarryOver ? 0 : 1;
  if (!skillCarryOver) {
    p.skillReward = { open: true, mode: '' };
    p.skillShopOffer = null;
    p.skillDrawResult = null;
    p.skillOffer = null;
  }

  // 2026-12-23 v0.6.26 用户第 3 条：敌方波次最小等级，胜利 +1、失败 -1（平局不变），限制 1..WAVES.levelMax。
  // 整把武器不再每局结算赠送：改成战场里由敌将掉碎片、玩家点击拾取、满 10 自动合成（见 addShard）。
  var draw = summary.draw === true || summary.draw === 1;
  var lvBefore = intVal(p.minLevel, EN.WAVES.levelBase, 1, EN.WAVES.levelMax);
  var lvAfter = lvBefore;
  if (win) lvAfter = Math.min(EN.WAVES.levelMax, lvBefore + 1);
  else if (!draw) lvAfter = Math.max(1, lvBefore - 1);
  p.minLevel = lvAfter;

  putKey(p.matchRewards, matchId, { coins: totalCoins + firstCoins, stars: starGain, wave: wave, draw: drawGain });
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return {
    ok: true, duplicate: false, matchId: matchId, win: win,
    coins: totalCoins + firstCoins, matchCoins: totalCoins, stars: starGain,
    starsTotal: p.stars, rank: rankOf(p), draws: drawGain, skillReward: drawGain,
    skillCarryOver: skillCarryOver,
    drops: [], firstHeroes: firstHeroes, unlocks: unlocks,
    minLevel: lvAfter, minLevelBefore: lvBefore, minLevelDelta: lvAfter - lvBefore
  };
}

// ---------- 技能获取与背包（D4 B + D5：固定 1 级、每日 0 点清空、机会共用 1 次、双仓分存） ----------
function ensureSkillBag(p) {
  if (!Array.isArray(p.skillBag)) p.skillBag = [];
  if (isObject(p.skills)) {
    var types = ['active', 'passive'], ti, si, id, arr;
    for (ti = 0; ti < types.length; ti++) {
      arr = p.skills[types[ti]];
      if (!arr) continue;
      for (si = 0; si < arr.length; si++) {
        id = arr[si] ? arr[si].id : '';
        if (id && S.typeOf(id) && p.skillBag.indexOf(id) < 0 && p.skillBag.length < S.ALL_ORDER.length) p.skillBag.push(id);
      }
    }
  }
}
function ensureSkillFields(p) {
  if (!isObject(p.skills)) p.skills = freshSkills();
  if (!p.skills.active) p.skills.active = emptySkillArray(S.SLOTS.active);
  if (!p.skills.passive) p.skills.passive = emptySkillArray(S.SLOTS.passive);
  ensureSkillBag(p);
  if (p.skillShopOffer === undefined) p.skillShopOffer = null;
  if (p.skillDrawResult === undefined) p.skillDrawResult = null;
}
function ensureSkillsDay(p, now) {
  now = resolveNow(now);
  if (!isObject(p.skills)) p.skills = freshSkills();
  var today = dateKey(now);
  if (!p.skillsDay) { p.skillsDay = today; ensureSkillFields(p); return false; }
  if (p.skillsDay !== today && !(now < (p.timeHigh || 0))) {
    p.skills = freshSkills();
    p.skillBag = [];
    p.skillsDay = today;
    p.skillReward = { open: false, mode: '' };
    p.skillShopOffer = null;
    p.skillDrawResult = null;
    p.skillOffer = null;
    return true;
  }
  ensureSkillFields(p);
  return false;
}
function ensureSkillReward(p) {
  if (!isObject(p.skillReward)) p.skillReward = { open: false, mode: '' };
  p.skillReward.open = p.skillReward.open === true;
  if (p.skillReward.mode !== 'draw' && p.skillReward.mode !== 'shop') p.skillReward.mode = '';
  if (!p.skillReward.open) p.skillReward.mode = '';
}

// 可进候选池：后台启用、未 off、当前星数（含后台门槛覆盖）达标、且不在今日 skillBag（已获得过不再重复出现）。
function skillPoolFor(p, admin) {
  var bag = Array.isArray(p.skillBag) ? p.skillBag : [];
  return S.ALL_ORDER.filter(function (id) {
    var d = S.ACTIVE[id] || S.PASSIVE[id];
    if (d && d.off) return false;
    if (!adminMod.skillOn(admin, id)) return false;
    if (!starsUnlockSkill(id, p.stars, admin)) return false;
    if (bag.indexOf(id) >= 0) return false;
    var type = S.typeOf(id), arr = (p.skills && p.skills[type]) || [], k;
    for (k = 0; k < arr.length; k++) if (arr[k] && arr[k].id === id) return false;
    return true;
  });
}
function skillState(p, now, admin) {
  now = resolveNow(now);
  ensureSkillsDay(p, now);
  ensureSkillReward(p);
  ensureSkillFields(p);
  if (!p.skillReward.open) { p.skillShopOffer = null; p.skillDrawResult = null; }
  p.skillOffer = p.skillDrawResult || p.skillShopOffer || null;
  return {
    skills: copySkills(p.skills),
    bag: p.skillBag.slice(),
    reward: { open: p.skillReward.open, mode: p.skillReward.mode },
    offer: copyOffer(p.skillOffer),
    shopOffer: copyOffer(p.skillShopOffer),
    drawResult: copyOffer(p.skillDrawResult),
    draws: p.skillReward.open ? 1 : 0,
    cost: S.DRAW.shopPrice,
    maxLevel: 1,
    slots: S.SLOTS,
    adFreeChancePct: S.DRAW.adFreeChancePct
  };
}

// 抽奖前置预检（game.js 在播广告前调用，防浪费广告）：不碰任何奖励字段。
// 允许商店候选已缓存时抽奖；已有未确认抽中结果时不允许重复看广告洗结果。
function canStartDraw(p, now, admin) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  ensureSkillsDay(p, now);
  ensureSkillReward(p);
  if (!p.skillReward.open) return { ok: false, error: 'no_reward' };
  if (p.skillDrawResult) return { ok: false, error: 'draw_pending' };
  var pool = skillPoolFor(p, admin);
  if (!pool.length) return { ok: false, error: 'pool_empty' };
  return { ok: true, candidates: Math.min(UNL.limits.drawCandidates, pool.length) };
}

// 看完广告后执行抽奖：只写 skillDrawResult（抽中结果仓），不动商店候选仓、不装槽、不扣刀币、机会仍 open。
function startDrawSkill(p, now, admin) {
  var pre = canStartDraw(p, now, admin);
  if (!pre.ok) return pre;
  now = resolveNow(now);
  var pool = skillPoolFor(p, admin);
  var rng = seeded(p.uid + ':skilldraw:' + (p.drawSeq || 0));
  var n = Math.min(UNL.limits.drawCandidates, pool.length);
  var ids = pool.slice(), candidates = [], i, j, tmp;
  for (i = 0; i < n; i++) {
    j = i + Math.floor(rng() * (ids.length - i));
    if (j >= ids.length) j = ids.length - 1;
    tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp;
    candidates.push(ids[i]);
  }
  var pick = Math.floor(rng() * candidates.length);
  if (pick < 0) pick = 0;
  if (pick >= candidates.length) pick = candidates.length - 1;
  p.drawSeq = (p.drawSeq || 0) + 1;
  p.skillDrawResult = { ids: candidates, mode: 'draw', source: 'draw', pick: pick, prices: [], adFree: -1, adFreePaid: false };
  p.skillReward.mode = 'draw';
  p.skillOffer = p.skillDrawResult;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, offer: copyOffer(p.skillDrawResult), coins: p.coins };
}

// 商店 3 候选：已生成过就直接复用（绝不因切 tab / 重进界面重洗）；与抽中结果仓互不覆盖。
function openSkillShop(p, now, admin) {
  now = resolveNow(now);
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  ensureSkillsDay(p, now);
  ensureSkillReward(p);
  ensureSkillFields(p);
  if (!p.skillReward.open) return { ok: false, error: 'no_reward' };
  if (p.skillShopOffer) {
    return { ok: true, already: true, offer: copyOffer(p.skillShopOffer), coins: p.coins };
  }
  var pool = skillPoolFor(p, admin);
  if (!pool.length) return { ok: false, error: 'pool_empty' };
  var rng = seeded(p.uid + ':skillshop:' + (p.drawSeq || 0)), i, j, tmp, n = pool.length;
  var ids = [], prices = [], adFree = -1;
  p.drawSeq = (p.drawSeq || 0) + 1;
  for (i = 0; i < UNL.limits.shopCandidates && i < n; i++) {
    j = i + Math.floor(rng() * (n - i));
    if (j >= n) j = n - 1;
    tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    ids.push(pool[i]);
    prices.push(S.priceOf(pool[i]));
  }
  if (ids.length && rng() * 100 < S.DRAW.adFreeChancePct) adFree = Math.floor(rng() * ids.length);
  p.skillShopOffer = { ids: ids, mode: 'shop', source: 'shop', prices: prices, adFree: adFree, adFreePaid: false };
  if (!p.skillDrawResult) p.skillReward.mode = 'shop';
  p.skillOffer = p.skillDrawResult || p.skillShopOffer;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, offer: copyOffer(p.skillShopOffer), coins: p.coins };
}

// 兼容旧调用保留；新 UI 主流程不提前调用（广告看完直接 chooseSkill({freeByAd:true})，取消购买不浪费免费名额）。
function markAdFreePaid(p, idx) {
  var i = intVal(idx, -1, 0, 99), o = p.skillShopOffer || (p.skillOffer && p.skillOffer.mode === 'shop' ? p.skillOffer : null);
  if (!o || o.mode !== 'shop') return { ok: false, error: 'no_offer' };
  if (o.adFree < 0 || o.adFree !== i) return { ok: false, error: 'no_ad_free' };
  o.adFreePaid = true;
  p.skillShopOffer = o;
  return { ok: true, offer: o };
}

// 购买 / 抽中确认装槽（统一事务）：全部校验通过后才扣币/写槽/写背包/清两个候选仓与机会。
// opts.source: 'shop' | 'draw'（显式指定读哪个候选仓）；opts.freeByAd: 广告回调已成功（或白名单）后的免单凭证。
function chooseSkill(p, idx, replaceSlot, now, opts) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  ensureSkillsDay(p, now);
  ensureSkillReward(p);
  ensureSkillFields(p);
  if (!p.skillReward.open) return { ok: false, error: 'no_reward' };
  var source = '';
  if (opts && (opts.source === 'shop' || opts.source === 'draw')) source = opts.source;
  else if (p.skillDrawResult && !p.skillShopOffer) source = 'draw';
  else if (p.skillShopOffer) source = 'shop';
  else if (p.skillDrawResult) source = 'draw';
  var offer = source === 'draw' ? p.skillDrawResult : source === 'shop' ? p.skillShopOffer : null;
  if (!offer) return { ok: false, error: 'no_offer' };
  var ids = offer.ids, i = intVal(idx, -1, 0, 99);
  if (idx === undefined || idx === null || i < 0 || i >= ids.length) return { ok: false, error: 'bad_index' };
  if (source === 'draw' && i !== offer.pick) return { ok: false, error: 'not_picked' };
  var id = ids[i], type = S.typeOf(id);
  if (!type) return { ok: false, error: 'bad_skill' };
  if (p.skillBag.indexOf(id) >= 0) return { ok: false, error: 'already_owned', id: id };
  if (!isObject(p.skills)) p.skills = freshSkills();
  var arr = p.skills[type];
  if (!arr) { arr = emptySkillArray(S.SLOTS[type]); p.skills[type] = arr; }
  var k, empty = -1;
  for (k = 0; k < arr.length; k++) if (!arr[k] && empty < 0) empty = k;
  var targetSlot = -1, replaced = '', action = 'equipped';
  if (replaceSlot !== undefined && replaceSlot !== null) {
    var rs = intVal(replaceSlot, -1, 0, 99);
    if (rs < 0 || rs >= arr.length) return { ok: false, error: 'bad_slot' };
    targetSlot = rs;
    replaced = arr[rs] ? arr[rs].id : '';
    action = replaced ? 'replaced' : 'equipped';
  } else {
    if (empty < 0) return { ok: false, error: 'slots_full', need: type };
    targetSlot = empty;
  }
  var price = 0, freeByAd = false;
  if (source === 'shop') {
    freeByAd = (offer.adFree === i && (offer.adFreePaid === true || !!(opts && opts.freeByAd === true)));
    price = offer.prices && offer.prices[i] !== undefined ? offer.prices[i] : S.priceOf(id);
    if (freeByAd) price = 0;
    else if (p.coins < price) return { ok: false, error: 'coins', price: price };
  }
  // —— 以下才开始落状态（原子提交）——
  arr[targetSlot] = { id: id, level: 1 };
  p.skillBag.push(id);
  if (price > 0) p.coins -= price;
  p.skillShopOffer = null;
  p.skillDrawResult = null;
  p.skillOffer = null;
  p.skillReward = { open: false, mode: '' };
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return {
    ok: true, action: action, type: type, slot: targetSlot, id: id, level: 1, replaced: replaced,
    paid: price, freeByAd: freeByAd, mode: source, coins: p.coins
  };
}

// 背包技能装槽 / 对调：主被动不可混装；已在同类型其他槽则两槽对调；被顶下或换下的旧技能仍在背包不丢。
function equipBagSkill(p, id, type, slotIdx, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  ensureSkillsDay(p, now);
  ensureSkillFields(p);
  if (p.skillBag.indexOf(id) < 0) return { ok: false, error: 'not_in_bag' };
  if ((type !== 'active' && type !== 'passive') || S.typeOf(id) !== type) return { ok: false, error: 'wrong_slot_type' };
  var si = intVal(slotIdx, -1, 0, 99);
  if (si < 0 || si >= S.SLOTS[type]) return { ok: false, error: 'bad_slot' };
  var arr = p.skills[type], k, existing = -1, replaced = '', action = 'equipped', fromSlot = -1;
  for (k = 0; k < arr.length; k++) if (arr[k] && arr[k].id === id) { existing = k; break; }
  if (existing === si) return { ok: true, action: 'noop', type: type, slot: si, id: id, replaced: '' };
  if (existing >= 0) {
    replaced = arr[si] ? arr[si].id : '';
    arr[existing] = replaced ? { id: replaced, level: 1 } : null;
    arr[si] = { id: id, level: 1 };
    action = 'swapped'; fromSlot = existing;
  } else {
    replaced = arr[si] ? arr[si].id : '';
    if (replaced) action = 'replaced';
    arr[si] = { id: id, level: 1 };
  }
  if (replaced && p.skillBag.indexOf(replaced) < 0) p.skillBag.push(replaced);
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, action: action, type: type, slot: si, id: id, replaced: replaced, fromSlot: fromSlot };
}

function unequipSlot(p, type, slotIdx, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  ensureSkillsDay(p, now);
  ensureSkillFields(p);
  if (type !== 'active' && type !== 'passive') return { ok: false, error: 'bad_slot' };
  var si = intVal(slotIdx, -1, 0, 99);
  if (si < 0 || si >= S.SLOTS[type]) return { ok: false, error: 'bad_slot' };
  var cur = p.skills[type][si];
  if (!cur) return { ok: false, error: 'slot_empty' };
  if (p.skillBag.indexOf(cur.id) < 0) p.skillBag.push(cur.id);
  p.skills[type][si] = null;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, id: cur.id, type: type, slot: si };
}

// 「取消不替换」：消耗本次机会、不扣刀币、不动背包/槽位，清空商店与抽奖两个候选仓。
function skipSkillOffer(p, now) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now !== undefined) {
    now = resolveNow(now);
    if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
    ensureSkillsDay(p, now);
  }
  ensureSkillReward(p);
  if (!p.skillReward.open) return { ok: false, error: 'no_offer' };
  p.skillShopOffer = null;
  p.skillDrawResult = null;
  p.skillOffer = null;
  p.skillReward = { open: false, mode: '' };
  if (now !== undefined) p.lastAt = now;
  return { ok: true };
}
// 兼容旧接口：只清抽中结果仓、保留机会与商店候选（切回抽奖可重新看广告抽）。
function resetSkillOffer(p, now) {
  if (!p.skillDrawResult && !(p.skillOffer && p.skillOffer.mode === 'draw')) return { ok: false, error: 'no_offer' };
  p.skillDrawResult = null;
  p.skillOffer = p.skillShopOffer || null;
  ensureSkillReward(p);
  if (p.skillShopOffer) p.skillReward.mode = 'shop'; else p.skillReward.mode = '';
  if (now !== undefined) p.lastAt = resolveNow(now);
  return { ok: true };
}
function skillInfo(id, level) {
  var type = S.typeOf(id), def = type === 'active' ? S.ACTIVE[id] : type === 'passive' ? S.PASSIVE[id] : null;
  if (!def) return null;
  return { id: id, name: def.name, desc: def.desc, type: type, level: 1, maxLevel: 1, price: S.priceOf(id), rarity: S.rarityOf ? S.rarityOf(id) : '卓越' };
}

// ---------- 好友约战（d2：带 1 级技能槽与 4 兵种 + 12..15 武将自定义阵容；兼容旧 d1） ----------
function encodeSkillList(arr) {
  var out = [], i, a;
  for (i = 0; i < arr.length; i++) {
    a = arr[i];
    out.push(a ? a.id + '.1' : '-');
  }
  return out.join(',');
}
function decodeSkillList(text, type, slots) {
  var out = emptySkillArray(slots), table = type === 'active' ? S.ACTIVE : S.PASSIVE;
  var parts = String(text || '').split(','), i, seg, dot, id, used = {};
  for (i = 0; i < parts.length; i++) {
    seg = parts[i];
    if (seg === '-' || seg === '') continue;
    if (i >= slots) return null;
    dot = seg.lastIndexOf('.');
    if (dot <= 0) return null;
    id = seg.slice(0, dot);
    if (intVal(seg.slice(dot + 1), 0, 0, 99) < 1) return null;
    if (!table[id] || used[id]) return null;
    used[id] = true;
    out[i] = { id: id, level: 1 };
  }
  return out;
}
function decodeIdList(text, table, minN, maxN) {
  var parts = String(text || '').split(','), out = [], seen = {}, i, id;
  if (parts.length < minN || parts.length > maxN) return null;
  for (i = 0; i < parts.length; i++) {
    id = parts[i];
    if (!id || !table[id] || seen[id]) return null;
    seen[id] = 1; out.push(id);
  }
  return out;
}
function makeDuelPayload(p, mapId, seed) {
  if (!isObject(p) || !MAPS[mapId]) return '';
  var sk = p.skills || freshSkills();
  var r = normalizeRoster(p, { roster: p.roster });
  seed = intVal(seed, 1, 1, 4294967295);
  return ['d2', String(p.uid), String(intVal(p.stars, 0, 0, C.MAX_STAR_VALUE)), mapId, String(seed),
    encodeSkillList(sk.active), encodeSkillList(sk.passive), r.troops.join(','), r.heroes.join(',')].join('|');
}
function parseDuelPayload(text) {
  try {
    if (typeof text !== 'string' || text.length < 10 || text.length > 900) return null;
    var parts = text.split('|'), isOld = parts[0] === 'd1', isNew = parts[0] === 'd2';
    if ((!isOld || parts.length !== 7) && (!isNew || parts.length !== 9)) return null;
    var uid = parts[1], stars = intVal(parts[2], -1, 0, C.MAX_STAR_VALUE);
    if (!/^\d{4,20}$/.test(uid) || stars < 0) return null;
    if (!MAPS[parts[3]]) return null;
    var seed = intVal(parts[4], -1, 1, 4294967295);
    if (seed < 1) return null;
    var active = decodeSkillList(parts[5], 'active', S.SLOTS.active);
    var passive = decodeSkillList(parts[6], 'passive', S.SLOTS.passive);
    if (!active || !passive) return null;
    var roster = null;
    if (isNew) {
      var ts = decodeIdList(parts[7], U.TROOPS, UNL.limits.rosterTroops, UNL.limits.rosterTroops);
      var hs = decodeIdList(parts[8], U.HEROES, UNL.limits.rosterHeroesMin, UNL.limits.rosterHeroesMax);
      if (!ts || !hs) return null;
      roster = { troops: ts, heroes: hs };
    }
    return { v: isNew ? 2 : 1, uid: uid, stars: stars, mapId: parts[3], seed: seed,
      skills: { active: active, passive: passive }, roster: roster };
  } catch (e) { return null; }
}
function makeDuelResultPayload(challengerUid, stars, mapId, seed, win, wave) {
  return ['r1', String(challengerUid), String(intVal(stars, 0, 0, C.MAX_STAR_VALUE)), MAPS[mapId] ? mapId : C.MAPS_DEFAULT_ID,
    String(intVal(seed, 1, 1, 4294967295)), win ? '1' : '0', String(intVal(wave, 0, 0, 99999))].join('|');
}
function parseDuelResult(text) {
  try {
    if (typeof text !== 'string' || text.length > 200) return null;
    var parts = text.split('|');
    if (parts.length !== 7 || parts[0] !== 'r1') return null;
    if (!/^\d{4,20}$/.test(parts[1]) || !MAPS[parts[3]]) return null;
    var win = parts[5] === '1' ? 1 : parts[5] === '0' ? 0 : -1;
    if (win < 0) return null;
    return {
      kind: 'result', uid: parts[1], stars: intVal(parts[2], 0, 0, C.MAX_STAR_VALUE),
      mapId: parts[3], seed: intVal(parts[4], 1, 1, 4294967295), win: win, wave: intVal(parts[6], 0, 0, 99999)
    };
  } catch (e) { return null; }
}
function addDuelRecord(p, rec, now) {
  if (!isObject(p) || !isObject(rec)) return { ok: false, error: 'bad_record' };
  if (!p.duels || typeof p.duels.push !== 'function') p.duels = [];
  p.duels.unshift({
    kind: rec.kind === 'result' ? 'result' : 'invite',
    uid: safeId(String(rec.uid || ''), 20),
    stars: intVal(rec.stars, 0, 0, C.MAX_STAR_VALUE),
    mapId: MAPS[rec.mapId] ? rec.mapId : C.MAPS_DEFAULT_ID,
    seed: intVal(rec.seed, 1, 1, 4294967295),
    win: intVal(rec.win, -1, -1, 1),
    wave: intVal(rec.wave, 0, 0, 99999),
    date: dateKey(resolveNow(now))
  });
  while (p.duels.length > MAX_DUELS) p.duels.pop();
  return { ok: true, count: p.duels.length };
}

// ---------- 每日签到与武将碎片（D8：保留每日登录活动，碎片可解锁马忠实战资格） ----------
function syncEnergyDay(p, now) {
  var today = dateKey(now);
  if (today !== p.energyDate) {
    p.energy = Math.min(C.META_ECON.staminaStoreMax, Math.max(intVal(p.energy, 0, 0, C.META_ECON.staminaStoreMax), C.META_ECON.maxStamina));
    p.energyDate = today;
  }
}
function signinInfo(p, now) {
  now = resolveNow(now);
  var today = dateKey(now), yesterday = dateKey(now - DAY_MS);
  var s = isObject(p.signin) ? p.signin : freshSignin();
  var claimed = s.date === today, rollback = now < (p.timeHigh || 0);
  var nextStreak = claimed ? Math.max(1, s.streak || 1) : (s.date === yesterday && s.streak > 0 ? s.streak + 1 : 1);
  var arr = C.SIGNIN.coinsByDay;
  var coins = arr[(nextStreak - 1) % arr.length];
  var daysToWeapon = C.SIGNIN.milestoneEvery - ((s.total || 0) % C.SIGNIN.milestoneEvery);
  return {
    claimed: claimed, canClaim: !claimed && !rollback,
    streak: s.streak || 0, nextStreak: nextStreak, total: s.total || 0, nextTotal: (s.total || 0) + 1,
    coins: coins, staminaDaily: C.SIGNIN.staminaDaily,
    doubleAvailable: claimed && s.doubleDate !== today && !rollback,
    doubleDate: s.doubleDate || '', daysToWeapon: daysToWeapon,
    milestoneReady: !claimed && ((s.total || 0) + 1) % C.SIGNIN.milestoneEvery === 0,
    milestoneEvery: C.SIGNIN.milestoneEvery,
    missStreak: s.missStreak || 0, pityMisses: C.SIGNIN.pityMisses,
    lastCoins: s.lastCoins || 0, lastShards: s.lastShards || 0, lastStamina: s.lastStamina || 0,
    shards: intVal(p.heroShard, 0, 0, 999999), shardCost: UNL.heroShardCost.mazhong || 20
  };
}
function claimSignin(p, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  var info = signinInfo(p, now);
  if (info.claimed) return { ok: false, error: 'already_claimed' };
  var today = dateKey(now), yesterday = dateKey(now - DAY_MS);
  var prev = isObject(p.signin) ? p.signin : freshSignin();
  syncEnergyDay(p, now);
  var streak = prev.date === yesterday && prev.streak > 0 ? prev.streak + 1 : 1;
  var total = (prev.total || 0) + 1;
  var arr = C.SIGNIN.coinsByDay;
  var baseCoins = arr[(streak - 1) % arr.length];
  var rng = seeded(p.uid + ':signin:' + today + ':' + total);
  var shards = 0, bonusCoins = 0, missStreak = prev.missStreak || 0, pity = false;
  if (missStreak >= C.SIGNIN.pityMisses) {
    shards = C.SIGNIN.pityShards; missStreak = 0; pity = true;
  } else {
    var list = C.SIGNIN.shardChances, tw = 0, i;
    for (i = 0; i < list.length; i++) tw += list[i].weight;
    var r = rng() * tw, acc = 0, hit = list[list.length - 1];
    for (i = 0; i < list.length; i++) { acc += list[i].weight; if (r < acc) { hit = list[i]; break; } }
    if (hit.shards) { shards = hit.shards; missStreak = 0; }
    else { bonusCoins = hit.coins || 0; missStreak++; }
  }
  var staminaReq = C.SIGNIN.staminaDaily;
  var staminaAdd = Math.min(staminaReq, Math.max(0, C.META_ECON.staminaStoreMax - p.energy));
  p.energy += staminaAdd;
  p.heroShard = Math.min(999999, intVal(p.heroShard, 0, 0, 999999) + shards);
  var coinsGain = baseCoins + bonusCoins;
  p.coins = Math.min(MAX_COINS, p.coins + coinsGain);
  var milestoneWeapon = null;
  if (total % C.SIGNIN.milestoneEvery === 0 && C.SIGNIN.milestoneWeapons.length) {
    var mw = C.SIGNIN.milestoneWeapons;
    var wid = mw[Math.floor(rng() * mw.length) % mw.length];
    if (U.WEAPONS[wid]) {
      var inst = makeInstance(p, wid, 'blue');
      var eq = autoEquipFor(p, inst.id);
      if (!p.newWeapons || typeof p.newWeapons.push !== 'function') p.newWeapons = [];
      p.newWeapons.push(inst.id);
      if (p.newWeapons.length > 30) p.newWeapons.shift();
      milestoneWeapon = { id: inst.id, d: wid, q: 'blue', name: U.WEAPONS[wid].name, equippedTo: eq };
    }
  }
  p.signin = {
    date: today, streak: streak, total: total, missStreak: missStreak,
    doubleDate: prev.doubleDate || '', lastCoins: coinsGain, lastShards: shards, lastStamina: staminaAdd
  };
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return {
    ok: true, coins: coinsGain, baseCoins: baseCoins, bonusCoins: bonusCoins, shards: shards,
    stamina: staminaAdd, staminaRequested: staminaReq, streak: streak, total: total, pity: pity,
    milestoneWeapon: milestoneWeapon, heroShard: p.heroShard, energy: p.energy
  };
}
function claimSigninDouble(p, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  var today = dateKey(now);
  if (!isObject(p.signin) || p.signin.date !== today) return { ok: false, error: 'not_claimed' };
  if (p.signin.doubleDate === today) return { ok: false, error: 'already_doubled' };
  syncEnergyDay(p, now);
  var addCoins = intVal(p.signin.lastCoins, 0, 0, 100000);
  var addShards = intVal(p.signin.lastShards, 0, 0, 100000);
  var addStamina = Math.min(intVal(p.signin.lastStamina, 0, 0, C.SIGNIN.staminaDaily), Math.max(0, C.META_ECON.staminaStoreMax - p.energy));
  p.coins = Math.min(MAX_COINS, p.coins + addCoins);
  p.heroShard = Math.min(999999, intVal(p.heroShard, 0, 0, 999999) + addShards);
  p.energy += addStamina;
  p.signin.doubleDate = today;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh || 0, now);
  return { ok: true, coins: addCoins, shards: addShards, stamina: addStamina, heroShard: p.heroShard, energy: p.energy };
}
function unlockHeroWithShards(p, heroId, now) {
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (now !== undefined && resolveNow(now) < (p.timeHigh || 0)) return { ok: false, error: 'time_rollback' };
  var cost = UNL.heroShardCost ? UNL.heroShardCost[heroId] : 0;
  if (!U.HEROES[heroId] || !(cost > 0)) return { ok: false, error: 'shard_not_supported' };
  if (canUseHero(p, heroId)) return { ok: false, error: 'already_unlocked' };
  var have = intVal(p.heroShard, 0, 0, 999999);
  if (have < cost) return { ok: false, error: 'shards', need: cost, have: have };
  if (!isObject(p.heroShardUnlock)) p.heroShardUnlock = {};
  if (!isObject(p.heroUnlocked)) p.heroUnlocked = {};
  if (!isObject(p.equipped)) p.equipped = {};
  p.heroShard = have - cost;
  p.heroShardUnlock[heroId] = true;
  p.heroUnlocked[heroId] = true;
  if (!p.equipped[heroId]) p.equipped[heroId] = instanceFor(p, U.HEROES[heroId].weapon, heroId);
  // 注意：不自动加入 p.roster.heroes（D3 A 玩家自主决定字池）
  return { ok: true, hero: heroId, cost: cost, heroShard: p.heroShard };
}

// ---------- 排行榜 ----------
// 2026-12-28 审查 E1（落实 WD-30，避免虚假真人昵称）：
// 当前原型没有服务端排行榜，页面只展示本机玩家的真实战绩，不再混入 16 条固定假玩家；
// 省榜/总榜只是原版界面保留的切换位，榜单行始终只有本机记录（offline:true 给界面做标注）。
function leaderboardRows(p, tab, province) {
  var meRank = rankOf(p);
  var rows = [{ name: '我', province: province || '北京', stars: meRank.stars, rankName: meRank.label, me: true, offline: true }];
  if (tab === 'province') rows = rows.filter(function (r) { return r.province === (province || '北京'); });
  for (var i = 0; i < rows.length; i++) rows[i].place = i + 1;
  return rows;
}
function rankNameFor(stars) { return rankLabelFor(stars); }

// ---------- 武器 ----------
// 装备武器：targetId 可以是武将 id，也可以是基础兵种键 'troop:<type>'（2026-12-19）。
// 武将：有专属武器的只能用专属；3 级将没有专属，可以装同类（枪/剑/弓）里的任何武器（2026-12-26 工作默认，units.heroAcceptsWeapon）；
// 基础兵种按类别匹配（troopAcceptsWeapon）。instId=null 表示卸下。
function equipWeapon(p, targetId, instanceId) {
  var type = '', heroId = '', inst, def, k;
  if (isTroopKey(targetId)) {
    type = targetId.slice(6);
    if (!U.TROOPS[type]) return { ok: false, error: 'bad_target' };
  } else {
    heroId = targetId;
    if (!U.HEROES[heroId]) return { ok: false, error: 'bad_target' };
  }
  // 卸装备始终允许（哪怕之后门槛调整导致该将暂时不可上阵），避免武器被锁死在武将身上
  if (instanceId === null) {
    if (p.equipped[targetId]) { delete p.equipped[targetId]; return { ok: true }; }
    return { ok: false, error: 'not_equipped' };
  }
  if (heroId && !canUseHero(p, heroId)) return { ok: false, error: 'not_unlocked' };
  inst = p.weapons[instanceId];
  if (!inst) return { ok: false, error: 'bad_weapon' };
  def = U.WEAPONS[inst.d];
  if (!def) return { ok: false, error: 'bad_weapon' };
  if (type) {
    if (!U.troopAcceptsWeapon(type, def.cls, inst.d)) return { ok: false, error: 'wrong_weapon' };
  } else if (!U.heroAcceptsWeapon(heroId, inst.d)) return { ok: false, error: 'wrong_weapon' };
  for (k in p.equipped) if (p.equipped[k] === instanceId && k !== targetId) return { ok: false, error: 'in_use' };
  p.equipped[targetId] = instanceId;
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
  staminaAdInfo: staminaAdInfo,
  claimStaminaAd: claimStaminaAd,
  signinInfo: signinInfo,
  claimSignin: claimSignin,
  claimSigninDouble: claimSigninDouble,
  unlockHeroWithShards: unlockHeroWithShards,
  canUseHero: canUseHero,
  canUseTroop: canUseTroop,
  defaultRoster: defaultRoster,
  refreshStarUnlocks: refreshStarUnlocks,
  settleMatch: settleMatch,
  rankOf: rankOf,
  rankLabelFor: rankLabelFor,
  salaryInfo: salaryInfo,
  claimSalary: claimSalary,
  leaderboardRows: leaderboardRows,
  equipWeapon: equipWeapon,
  recycleWeapons: recycleWeapons,
  weaponOwner: weaponOwner,
  addShard: addShard,
  rollShardQuality: rollShardQuality,
  dateKey: dateKey,
  // 技能
  skillState: skillState,
  ensureSkillsDay: ensureSkillsDay,
  startDrawSkill: startDrawSkill,
  canStartDraw: canStartDraw,
  skillPoolFor: skillPoolFor,
  openSkillShop: openSkillShop,
  markAdFreePaid: markAdFreePaid,
  chooseSkill: chooseSkill,
  skipSkillOffer: skipSkillOffer,
  resetSkillOffer: resetSkillOffer,
  equipBagSkill: equipBagSkill,
  unequipSlot: unequipSlot,
  skillInfo: skillInfo,
  skillLoadOf: skillLoadOf,
  // 约战
  makeDuelPayload: makeDuelPayload,
  parseDuelPayload: parseDuelPayload,
  makeDuelResultPayload: makeDuelResultPayload,
  parseDuelResult: parseDuelResult,
  addDuelRecord: addDuelRecord,
  // 天赋序列 / 每日地图 / 段位解锁与阵容（2026-12-29 WD-185）
  talentState: talentState,
  upgradeTalent: upgradeTalent,
  normalizeTalents: normalizeTalents,
  dailyMapId: dailyMapId,
  dailyMapForProfile: dailyMapForProfile,
  resolveMapRotation: resolveMapRotation,
  unlockedHero: starsUnlockHero,
  unlockedTroop: starsUnlockTroop,
  unlockedSkill: starsUnlockSkill,
  unlockedMap: starsUnlockMap,
  starsUnlockHero: starsUnlockHero,
  starsUnlockTroop: starsUnlockTroop,
  starsUnlockSkill: starsUnlockSkill,
  starsUnlockMap: starsUnlockMap,
  unlockAt: function (kind, id) { return UNL[kind] && UNL[kind][id] !== undefined ? UNL[kind][id] : 0; },
  shardCostAt: function (heroId) { return UNL.heroShardCost && UNL.heroShardCost[heroId] ? UNL.heroShardCost[heroId] : 0; },
  limits: UNL.limits,
  rosterPriority: (UNL.rosterPriority || U.HERO_ORDER).slice(),
  rosterCfg: rosterCfg,
  defaultRosterFor: function (stars, admin) {
    // 给对手/AI 用：按星数与后台门槛算默认池（第 2 参若误传旧 heroUnlocked 映射不当作 admin）
    var a = (admin && (admin.unlockOverrides || admin.heroes || admin.troops)) ? admin : null;
    var s = (typeof stars === 'number' && isFinite(stars)) ? stars : 0;
    return defaultRoster({ stars: s, heroShardUnlock: {} }, a);
  },
  setRosterTroops: setRosterTroops,
  rosterAddHero: rosterAddHero,
  rosterReplaceHero: rosterReplaceHero,
  rosterRemoveHero: rosterRemoveHero,
  applyRecommendedRoster: applyRecommendedRoster
};
