'use strict';
// 局外存档与经济规则。这里允许使用本地日期和伪随机（按 uid+序号播种），
// 严禁被 core/ai 引入，避免把时间或设备随机数带进战斗确定性路径。
// 返回约定：成功 {ok:true,...}；失败 {ok:false,error:'原因'}。normalize/resetProfile 返回新对象。
//
// 2026-12-19 用户裁决后的规则：
//   段位：士兵→伍长→什长→百户→千户→校尉→都尉→指挥使→总兵→都统→将军→大将军；
//         每段 5 级、每级 3 星；赢一局 +1 星，输不扣星。显示「伍长 5-3」= 5 级 3 星。
//   经济：新玩家 0 刀币；体力上限 10，每天 0 点回满，每局扣 1；胜 +10 刀币，负 +0。
//   技能：每局结束 +1 次免费技能抽奖（最多攒 9 次）；也能花 20 刀币 / 分享(每天1次) / 看广告(每天3次)抽；
//         每次随机 3 个候选，玩家选 1 个；主动槽 2 个、被动槽 5 个；重复抽到同名技能就升 1 级（最高 3 级）。
//   匹配：校尉及以上进入匹配（平台层钩子；当前原型无服务端，5 秒超时必落同图同段位电脑镜像），短提示不写来源标签，帮助/公告明示电脑镜像。
//   好友约战：分享携带「约战码」，好友用同一地图、同一种子、镜像段位应战（无服务端，异步约战）。
var C = require('./config/meta.js');
var S = require('./config/skills.js');
var U = require('./config/units.js');
var TAL = require('./config/talents.js');
var EN = require('./config/enemies.js');
var MAP_CFG = require('./config/maps.js');
var MAPS = MAP_CFG.MAPS, MAP_ORDER = MAP_CFG.MAP_ORDER;

var SAVE_VERSION = 4;
var DAY_MS = 24 * 60 * 60 * 1000;
var MAX_COINS = 999999999;
var MAX_TS = 8640000000000000;
var BASE_HEROES = U.HERO_ORDER.length;   // 2026-12-28 审查 B1：19 名武将全部默认解锁，不再有隐藏武将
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
  if (!hero || !p.heroUnlocked[hero]) return '';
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

// ---------- 技能槽 ----------
function emptySkillArray(slots) {
  var a = [], i;
  for (i = 0; i < slots; i++) a.push(null);
  return a;
}
function normalizeSkillList(raw, type, slots) {
  var out = emptySkillArray(slots), table = type === 'active' ? S.ACTIVE : S.PASSIVE;
  var i, k = 0, it, id, lv, used = {};
  if (raw && raw.length) {
    for (i = 0; i < raw.length && k < slots; i++) {
      it = raw[i];
      if (!isObject(it)) continue;
      id = typeof it.id === 'string' ? it.id : '';
      if (!table[id] || used[id]) continue;
      lv = intVal(it.level, 1, 1, S.MAX_LEVEL);
      used[id] = true;
      out[k++] = { id: id, level: lv };
    }
  }
  return out;
}
function freshSkills() {
  return { active: emptySkillArray(S.SLOTS.active), passive: emptySkillArray(S.SLOTS.passive) };
}
function normalizeSkillOffer(raw) {
  if (!isObject(raw) || !raw.ids || raw.ids.length !== S.DRAW.count) return null;
  var ids = [], used = {}, i, id;
  for (i = 0; i < raw.ids.length; i++) {
    id = typeof raw.ids[i] === 'string' ? raw.ids[i] : '';
    if (!S.typeOf(id) || used[id]) return null;
    used[id] = true;
    ids.push(id);
  }
  return { ids: ids, source: safeId(raw.source, 12) || 'free' };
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
    talents: {},
    skillDraws: 0,
    drawSeq: 0,
    skillOffer: null,
    skillDaily: { date: dateKey(now), share: 0, ad: 0 },
    duels: [],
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
    if (!U.HEROES[targetId] || !p.heroUnlocked[targetId]) continue;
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
// 本地 0 点后日期序号 +1，自动换到下一张；轮换表去重且长度 >= 2 时，相邻两天一定不同。
function dailyMapId(now, adminCfg) {
  var list = resolveMapRotation(adminCfg);
  var d = new Date(resolveNow(now));
  var day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
  var n = list.length;
  return list[((day % n) + n) % n];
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
      stars: intVal(r.stars, 0, 0, C.MAX_STARS),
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
  p.stars = intVal(raw.stars, 0, 0, C.MAX_STARS);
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

  // 体力：每天 0 点（本地日期变化）自动回满；时间回拨不补体力。
  p.energy = intVal(raw.energy, C.META_ECON.initialStamina, 0, C.META_ECON.maxStamina);
  var rawDate = typeof raw.energyDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.energyDate) ? raw.energyDate : '';
  if (!rawDate) rawDate = dateKey(intVal(raw.energyAt, now, 0, MAX_TS)) || today;
  p.energyDate = rawDate;
  var rollback = now < p.timeHigh;
  if (!rollback && today !== p.energyDate) {
    p.energy = C.META_ECON.maxStamina;
    p.energyDate = today;
  }
  p.energyAt = staleFuture ? now : intVal(raw.energyAt, p.timeHigh, 0, MAX_TS);
  if (rollback) p.energyAt = now;
  if (!rollback) { p.timeHigh = Math.max(p.timeHigh, now); p.lastAt = now; } else { p.energyAt = now; p.lastAt = now; }

  // 武将解锁记录（2026-12-28 审查 B1：19 将默认全部解锁，仍保留旧存档兼容）
  p.heroUnlocked = {};
  for (k = 0; k < BASE_HEROES; k++) p.heroUnlocked[U.HERO_ORDER[k]] = true;
  if (isObject(raw.heroUnlocked)) {
    for (id in raw.heroUnlocked) if (U.HEROES[id] && raw.heroUnlocked[id]) p.heroUnlocked[id] = true;
  }
  normalizeWeapons(p, raw);
  normalizeShards(p, raw);
  p.minLevel = intVal(raw.minLevel, EN.WAVES.levelBase, 1, EN.WAVES.levelMax);
  ensureBasics(p);
  normalizeEquipped(p, raw);
  ensureBasics(p);

  // 局外技能、抽奖状态
  p.skills = freshSkills();
  if (isObject(raw.skills)) {
    p.skills.active = normalizeSkillList(raw.skills.active, 'active', S.SLOTS.active);
    p.skills.passive = normalizeSkillList(raw.skills.passive, 'passive', S.SLOTS.passive);
  }
  p.skillDraws = intVal(raw.skillDraws, 0, 0, S.DRAW.pendingCap);
  p.drawSeq = intVal(raw.drawSeq, 0, 0, MAX_COINS);
  p.skillOffer = normalizeSkillOffer(raw.skillOffer);
  p.skillDaily = { date: today, share: 0, ad: 0 };
  if (isObject(raw.skillDaily) && raw.skillDaily.date === today) {
    p.skillDaily.share = intVal(raw.skillDaily.share, 0, 0, S.DRAW.sharePerDay);
    p.skillDaily.ad = intVal(raw.skillDaily.ad, 0, 0, S.DRAW.adPerDay);
  }
  normalizeDuels(p, raw);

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
  // 2026-12-28 审查 B1：19 将全部默认解锁，不再有隐藏武将解锁分支（旧存档照常保留 heroUnlocked）。
  return p;
}

// ---------- 体力 ----------
function effectiveEnergy(p, now) {
  if (now >= (p.timeHigh || 0) && dateKey(now) !== p.energyDate) return C.META_ECON.maxStamina;
  return p.energy;
}
function staminaInfo(p, now) {
  now = resolveNow(now);
  var cur = effectiveEnergy(p, now);
  return {
    cur: cur, max: C.META_ECON.maxStamina, full: cur >= C.META_ECON.maxStamina,
    nextInMs: cur >= C.META_ECON.maxStamina ? 0 : 0,
    resetDaily: true
  };
}
function spendStamina(p, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  var today = dateKey(now);
  if (today !== p.energyDate) { p.energy = C.META_ECON.maxStamina; p.energyDate = today; }
  if (p.energy < C.META_ECON.matchStaminaCost) return { ok: false, error: 'insufficient_stamina' };
  p.energy -= C.META_ECON.matchStaminaCost;
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return { ok: true };
}

// ---------- 段位 ----------
// stars = 累计胜场星数（0..179）。每段 15 星（5 级 × 3 星），显示从 1-1 起步。
// 例：stars=29 → 伍长 5-3（15+11→5级3星）；再赢一场 stars=30 → 什长 1-1。
function rankOf(p) {
  var raw = isObject(p) ? p.stars : p;
  raw = typeof raw === 'number' && isFinite(raw) ? Math.floor(raw) : 0;
  if (raw < 0) raw = 0;
  var max = C.MAX_STARS;
  var total = raw > max ? max : raw;
  var idx = Math.floor(total / C.STARS_PER_RANK);
  if (idx >= C.RANKS.length) idx = C.RANKS.length - 1;
  var r = C.RANKS[idx], pos = total - r.minStars;
  var level = Math.floor(pos / C.RANK_RULES.starsPerLevel) + 1;
  var star = pos % C.RANK_RULES.starsPerLevel + 1;
  var topped = raw >= max;
  return {
    name: r.name, index: idx, minStars: r.minStars, salary: r.salary,
    level: level, star: star, label: r.name + ' ' + level + '-' + star,
    stars: total, max: max,
    next: idx + 1 < C.RANKS.length ? C.RANKS[idx + 1] : null,
    rankIndex: idx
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
function settleMatch(p, summary, now) {
  now = resolveNow(now);
  if (!isObject(p)) return { ok: false, error: 'bad_profile' };
  if (!isObject(summary)) return { ok: false, error: 'bad_summary' };
  var matchId = summary.matchId === undefined || summary.matchId === null ? '' : safeId(String(summary.matchId), 200);
  if (!matchId) return { ok: false, error: 'bad_match_id' };
  if (!isObject(p.matchRewards)) p.matchRewards = {};
  if (has(p.matchRewards, matchId)) {
    var dupLv = intVal(p.minLevel, EN.WAVES.levelBase, 1, EN.WAVES.levelMax);
    return { ok: true, duplicate: true, matchId: matchId, coins: 0, stars: 0, draws: 0, drops: [], firstHeroes: [],
      minLevel: dupLv, minLevelBefore: dupLv, minLevelDelta: 0 };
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
  var beforeStars = p.stars;
  p.stars = Math.min(C.MAX_STARS, p.stars + starGain);
  starGain = p.stars - beforeStars;
  p.stats.matches += 1;
  if (win) p.stats.wins += 1;
  if (wave > p.stats.bestWave) p.stats.bestWave = wave;
  p.stats.kills += kills;
  p.stats.summons += summons;
  p.stats.heroes += heroes.length;

  var totalCoins = win ? C.META_ECON.winCoins : C.META_ECON.lossCoins;
  var firstHeroes = [], firstCoins = 0, wasLocked;
  // 图鉴：第一次召唤到的武将解锁并配专属武器（2026-12-28 审查 B1：19 将开局全解锁，无隐藏将分支）。
  for (i = 0; i < heroes.length; i++) {
    wasLocked = !p.heroUnlocked[heroes[i]];
    if (wasLocked) {
      p.heroUnlocked[heroes[i]] = true;
      if (!p.equipped[heroes[i]]) p.equipped[heroes[i]] = instanceFor(p, U.HEROES[heroes[i]].weapon, heroes[i]);
      firstHeroes.push(heroes[i]);
      firstCoins += C.META_ECON.firstHeroCoins;
    }
  }
  p.coins = Math.min(MAX_COINS, p.coins + totalCoins + firstCoins);

  // 每完成一局 +1 次技能抽奖（最多攒 9 次）
  var drawGain = 0;
  if (p.skillDraws < S.DRAW.pendingCap) { p.skillDraws += 1; drawGain = 1; }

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
    starsTotal: p.stars, rank: rankOf(p), draws: drawGain, skillDraws: p.skillDraws,
    drops: [], firstHeroes: firstHeroes,
    minLevel: lvAfter, minLevelBefore: lvBefore, minLevelDelta: lvAfter - lvBefore
  };
}

// ---------- 技能抽奖 ----------
function ensureSkillDaily(p, now) {
  var today = dateKey(now);
  if (!isObject(p.skillDaily) || p.skillDaily.date !== today) {
    p.skillDaily = { date: today, share: 0, ad: 0 };
  }
  if (p.skillDaily.share === undefined) p.skillDaily.share = 0;
  if (p.skillDaily.ad === undefined) p.skillDaily.ad = 0;
}
function skillState(p, now) {
  now = resolveNow(now);
  ensureSkillDaily(p, now);
  return {
    skills: copySkills(p.skills || freshSkills()),
    draws: p.skillDraws || 0,
    offer: p.skillOffer ? { ids: p.skillOffer.ids.slice(), source: p.skillOffer.source } : null,
    cost: S.DRAW.cost,
    shareLeft: Math.max(0, S.DRAW.sharePerDay - p.skillDaily.share),
    adLeft: Math.max(0, S.DRAW.adPerDay - p.skillDaily.ad),
    maxLevel: S.MAX_LEVEL,
    slots: S.SLOTS
  };
}
// 开始一次抽奖：source = 'free'(用攒下的次数) | 'coin' | 'share' | 'ad'
function drawSkill(p, source, now) {
  now = resolveNow(now);
  if (now < p.timeHigh) return { ok: false, error: 'time_rollback' };
  if (!isObject(p.skills)) p.skills = freshSkills();
  if (p.skillOffer) return { ok: false, error: 'offer_pending' };
  ensureSkillDaily(p, now);
  if (source === 'free') {
    if ((p.skillDraws || 0) <= 0) return { ok: false, error: 'no_draw' };
    p.skillDraws -= 1;
  } else if (source === 'coin') {
    if (p.coins < S.DRAW.cost) return { ok: false, error: 'coins' };
    p.coins -= S.DRAW.cost;
  } else if (source === 'share') {
    if (p.skillDaily.share >= S.DRAW.sharePerDay) return { ok: false, error: 'share_limit' };
    p.skillDaily.share += 1;
  } else if (source === 'ad') {
    if (p.skillDaily.ad >= S.DRAW.adPerDay) return { ok: false, error: 'ad_limit' };
    p.skillDaily.ad += 1;
  } else return { ok: false, error: 'bad_source' };

  // 暂未开放（off，如农民未做时的农庄）不进抽奖池，避免抽到死技能。
  var rng = seeded(p.uid + ':skilldraw:' + p.drawSeq), pool = S.ALL_ORDER.filter(function (id) {
    var d = S.ACTIVE[id] || S.PASSIVE[id];
    return !d || !d.off;
  });
  var ids = [], i, j, tmp, n = pool.length;
  p.drawSeq = (p.drawSeq || 0) + 1;
  for (i = 0; i < S.DRAW.count && i < n; i++) {
    j = i + Math.floor(rng() * (n - i));
    if (j >= n) j = n - 1;
    tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    ids.push(pool[i]);
  }
  p.skillOffer = { ids: ids, source: source };
  p.lastAt = now;
  p.timeHigh = Math.max(p.timeHigh, now);
  return { ok: true, offer: { ids: ids.slice(), source: source }, coins: p.coins, draws: p.skillDraws };
}
// 三选一：idx 是候选下标。槽满又没有传 replaceSlot 时返回 {ok:false,error:'slots_full',need:'active'|'passive'}，
// 调用方让玩家点一个要替换的槽位后再调一次（技能卡保留）。
function chooseSkill(p, idx, replaceSlot, now) {
  now = resolveNow(now);
  if (!p.skillOffer) return { ok: false, error: 'no_offer' };
  var ids = p.skillOffer.ids, i = intVal(idx, -1, 0, 99);
  if (idx === undefined || idx === null || i < 0 || i >= ids.length) return { ok: false, error: 'bad_index' };
  var id = ids[i], type = S.typeOf(id);
  if (!type) return { ok: false, error: 'bad_skill' };
  var arr = p.skills && p.skills[type];
  if (!arr) return { ok: false, error: 'bad_skill' };
  var k, found = -1;
  for (k = 0; k < arr.length; k++) if (arr[k] && arr[k].id === id) { found = k; break; }
  if (found >= 0) {
    if (arr[found].level >= S.MAX_LEVEL) return { ok: false, error: 'skill_max' };
    arr[found].level += 1;
    p.skillOffer = null;
    p.lastAt = now;
    return { ok: true, action: 'levelup', type: type, slot: found, id: id, level: arr[found].level };
  }
  var empty = -1;
  for (k = 0; k < arr.length; k++) if (!arr[k]) { empty = k; break; }
  if (empty < 0) {
    if (replaceSlot === undefined || replaceSlot === null) return { ok: false, error: 'slots_full', need: type };
    var rs = intVal(replaceSlot, -1, 0, 99);
    if (rs < 0 || rs >= arr.length) return { ok: false, error: 'bad_slot' };
    var oldId = arr[rs] ? arr[rs].id : '';
    arr[rs] = { id: id, level: 1 };
    p.skillOffer = null;
    p.lastAt = now;
    return { ok: true, action: 'replaced', type: type, slot: rs, id: id, level: 1, replaced: oldId };
  }
  arr[empty] = { id: id, level: 1 };
  p.skillOffer = null;
  p.lastAt = now;
  return { ok: true, action: 'equipped', type: type, slot: empty, id: id, level: 1 };
}
function skipSkillOffer(p) {
  if (!p.skillOffer) return { ok: false, error: 'no_offer' };
  p.skillOffer = null;
  return { ok: true };
}
function skillInfo(id, level) {
  var type = S.typeOf(id), def = type === 'active' ? S.ACTIVE[id] : type === 'passive' ? S.PASSIVE[id] : null;
  if (!def) return null;
  return { id: id, name: def.name, desc: def.desc, type: type, level: level || 1, maxLevel: S.MAX_LEVEL };
}

// ---------- 好友约战（无服务端：分享携带快照，异步镜像应战） ----------
function encodeSkillList(arr) {
  var out = [], i, a;
  for (i = 0; i < arr.length; i++) {
    a = arr[i];
    out.push(a ? a.id + '.' + a.level : '-');
  }
  return out.join(',');
}
function decodeSkillList(text, type, slots) {
  var out = emptySkillArray(slots), table = type === 'active' ? S.ACTIVE : S.PASSIVE;
  var parts = String(text || '').split(','), i, seg, dot, id, lv, used = {};
  // 槽位顺序要保留：'-,qiangbing.1,-,-,-' 里的强兵在被动第 2 格，不能压缩到第 1 格
  for (i = 0; i < parts.length; i++) {
    seg = parts[i];
    if (seg === '-' || seg === '') continue;
    if (i >= slots) return null;
    dot = seg.lastIndexOf('.');
    if (dot <= 0) return null;
    id = seg.slice(0, dot);
    lv = intVal(seg.slice(dot + 1), 1, 1, S.MAX_LEVEL);
    if (!table[id] || used[id]) return null;
    used[id] = true;
    out[i] = { id: id, level: lv };
  }
  return out;
}
// 发起约战：用我的段位/技能作为好友要挑战的镜像
function makeDuelPayload(p, mapId, seed) {
  if (!isObject(p) || !MAPS[mapId]) return '';
  var sk = p.skills || freshSkills();
  seed = intVal(seed, 1, 1, 4294967295);
  return ['d1', String(p.uid), String(intVal(p.stars, 0, 0, C.MAX_STARS)), mapId, String(seed),
    encodeSkillList(sk.active), encodeSkillList(sk.passive)].join('|');
}
function parseDuelPayload(text) {
  try {
    if (typeof text !== 'string' || text.length < 10 || text.length > 400) return null;
    var parts = text.split('|');
    if (parts.length !== 7 || parts[0] !== 'd1') return null;
    var uid = parts[1], stars = intVal(parts[2], -1, 0, C.MAX_STARS);
    if (!/^\d{4,20}$/.test(uid) || stars < 0) return null;
    if (!MAPS[parts[3]]) return null;
    var seed = intVal(parts[4], -1, 1, 4294967295);
    if (seed < 1) return null;
    var active = decodeSkillList(parts[5], 'active', S.SLOTS.active);
    var passive = decodeSkillList(parts[6], 'passive', S.SLOTS.passive);
    if (!active || !passive) return null;
    // 去重：同一个技能不能同时出现在主被动以外的重复里（decode 已按类型去重），再防一次跨位重复
    return { v: 1, uid: uid, stars: stars, mapId: parts[3], seed: seed, skills: { active: active, passive: passive } };
  } catch (e) { return null; }
}
// 应战结果回传码：r1|uid|stars|mapId|seed|win|wave
function makeDuelResultPayload(challengerUid, stars, mapId, seed, win, wave) {
  return ['r1', String(challengerUid), String(intVal(stars, 0, 0, C.MAX_STARS)), MAPS[mapId] ? mapId : C.MAPS_DEFAULT_ID,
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
      kind: 'result', uid: parts[1], stars: intVal(parts[2], 0, 0, C.MAX_STARS),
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
    stars: intVal(rec.stars, 0, 0, C.MAX_STARS),
    mapId: MAPS[rec.mapId] ? rec.mapId : C.MAPS_DEFAULT_ID,
    seed: intVal(rec.seed, 1, 1, 4294967295),
    win: intVal(rec.win, -1, -1, 1),
    wave: intVal(rec.wave, 0, 0, 99999),
    date: dateKey(resolveNow(now))
  });
  while (p.duels.length > MAX_DUELS) p.duels.pop();
  return { ok: true, count: p.duels.length };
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
    if (!U.HEROES[heroId] || !p.heroUnlocked[heroId]) return { ok: false, error: 'not_unlocked' };
  }
  if (instanceId === null) {
    if (p.equipped[targetId]) { delete p.equipped[targetId]; return { ok: true }; }
    return { ok: false, error: 'not_equipped' };
  }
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
  drawSkill: drawSkill,
  chooseSkill: chooseSkill,
  skipSkillOffer: skipSkillOffer,
  skillInfo: skillInfo,
  skillLoadOf: skillLoadOf,
  // 约战
  makeDuelPayload: makeDuelPayload,
  parseDuelPayload: parseDuelPayload,
  makeDuelResultPayload: makeDuelResultPayload,
  parseDuelResult: parseDuelResult,
  addDuelRecord: addDuelRecord,
  // 天赋序列 / 每日地图
  talentState: talentState,
  upgradeTalent: upgradeTalent,
  normalizeTalents: normalizeTalents,
  dailyMapId: dailyMapId,
  resolveMapRotation: resolveMapRotation
};
