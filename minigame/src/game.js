'use strict';
// 游戏外壳：界面切换、触屏操作、固定节拍推进、把对局事件变成画面效果。
// 规则都在 core 里；这里只负责"什么时候推一帧"和"把命令递进去"。
// 我方是 boards[0]（棋盘下半），对手是 boards[1]（棋盘上半）。
var cfg = require('./config/index.js');
var metaCfg = require('./config/meta.js');
var Battle = require('./core/battle.js').Battle;
var layout = require('./render/layout.js');
var Draw = require('./render/draw.js').Draw;
var hints = require('./hints.js');
var save = require('./save.js');
var meta = require('./meta.js');

var MAX_FX = 80;
var MATCH_MS = 1700;
var INTRO_MS = 2600; // 开局横幅要停得住（VS 横幅滑入 600ms + 停留 + 滑出 500ms）

function Game(platform) {
  this.p = platform;
  this.data = meta.normalize(save.load(platform), platform.now());
  this.canvas = platform.createCanvas();
  this.ctx = this.canvas.getContext('2d');
  this.draw = new Draw(platform);
  this.k = 1;
  this.sx = 1;
  this.L = null;
  this.screen = 'home';
  this.overlay = null;
  this.homeAt = 0;          // 进入首页的时间点，驱动首页入场动画
  this.buttons = [];
  this.battle = null;
  this.match = null;
  this.matchAt = 0;
  this.result = null;
  this.resultAt = 0;
  this.resultShown = false;
  this.acc = 0;
  this.time = 0;
  this.last = platform.now();
  this.hidden = false;
  this.quiet = false;
  this.touchId = null;
  this.drag = null;
  this.metaDrag = null;      // 局外武器页的拖放状态，和战斗页的 this.drag 完全独立
  this.selected = null;
  this.pickCur = null;
  this.hintCache = { key: '', val: null };
  this.pre = [{}, {}];
  this.poses = [{}, {}];
  this.fx = [];
  this.toastMsg = null;
  this.toastAt = 0;
  this.banner = null;
  this.bannerAt = 0;
  this.introT = 0;
  this.metaPage = 0;
  this.metaSel = 0;
  this.rankTab = 'total';
  this.resetAsk = false;
  this.farmerMode = false;
  var self = this;
  platform.onTouchStart(function (pts) { self.touchStart(pts && pts[0]); });
  platform.onTouchMove(function (pts) { self.touchMove(pts && pts[0]); });
  platform.onTouchEnd(function (pts) { self.touchEnd(pts && pts[0]); });
  platform.onTouchCancel(function () { self.drag = null; self.metaDrag = null; self.touchId = null; self.farmerMode = false; });
  platform.onShow(function () {
    self.hidden = false;
    self.last = platform.now();
    if (self._audioStarted) self.syncMusic();
  });
  platform.onHide(function () {
    self.hidden = true;
    if (self.p.music) self.p.music(0);
    if (self.screen === 'battle' && self.overlay === null) self.overlay = 'pause';
  });
  platform.onResize(function () { self.resize(); });
  this.resize();
}

Game.prototype.start = function () {
  var self = this;
  if (this.p.setupShare) this.p.setupShare('赵云与阿斗（本地复刻）：文字合成守城，来比比谁守得久');
  if (this.p.expose) this.p.expose(this);
  // 调试：网页版地址里加 play=1 就直接开一局，方便截图和复现（微信里没有这个开关）
  var dbg = this.p.debugOptions ? this.p.debugOptions() : null;
  if (dbg && dbg.play) this.startMatch();
  function frame() { self.p.requestFrame(frame); self.frame(); }
  this.p.requestFrame(frame);
};

// 声音：第一次点屏幕时再初始化，绕开浏览器的自动播放限制
Game.prototype.audioReady = function () {
  if (this.p.audioInit) this.p.audioInit();
};
Game.prototype.playSound = function (name) {
  var v = this.data.settings.sound / 100;
  if (v <= 0 || !this.p.sound) return;
  this.audioReady();
  this.p.sound(name, v);
};
Game.prototype.syncMusic = function () {
  if (!this.p.music) return;
  if (this.data.settings.music > 0) this.audioReady();
  this.p.music(this.data.settings.music / 100);
};

Game.prototype.resize = function () {
  var st = this.p.stage(), s = layout.W / st.width;
  this.canvas.width = Math.round(st.width * st.pixelRatio);
  this.canvas.height = Math.round(st.height * st.pixelRatio);
  if (this.p.fit) this.p.fit(this.canvas, st);
  this.k = this.canvas.width / layout.W;
  this.sx = s;
  this.L = layout.compute(this.canvas.height / this.k, st.safeTop * s, st.safeBottom * s);
  this.draw.setK(this.k);
};

// ---------- 主循环 ----------
Game.prototype.frame = function () {
  var now = this.p.now(), dt = now - this.last, n = 0;
  this.last = now;
  if (dt < 0) dt = 0;
  if (dt > 250) dt = 250;
  this.time += dt;
  // 每次回到首页都重放入场动画（覆盖所有返回路径）
  if (this.screen === 'home' && this._lastScreen !== 'home') this.homeAt = this.time;
  this._lastScreen = this.screen;
  if (this.screen === 'match' && now >= this.matchAt) {
    this.screen = 'battle';
    this.overlay = 'intro';
    this.introT = 0;
  }
  if (this.overlay === 'intro') {
    this.introT += dt;
    if (this.introT >= INTRO_MS) this.overlay = null;
  }
  if (this.screen === 'battle' && this.overlay === null && !this.hidden && this.battle && !this.battle.ended) {
    this.acc += dt;
    while (this.acc >= cfg.eco.tickMs && n < 5) { this.acc -= cfg.eco.tickMs; this.step(); n++; }
    if (n >= 5) this.acc = 0;
  }
  this.updateFx(dt);
  if (this.result && !this.resultShown && now >= this.resultAt) { this.resultShown = true; this.overlay = 'result'; }
  this.pickCur = this.drag && this.drag.moved ? this.drag : this.selected;
  this.render(this.acc / cfg.eco.tickMs);
};

Game.prototype.step = function () {
  var bt = this.battle, evs, i, b, e, es;
  for (b = 0; b < 2; b++) {
    es = bt.boards[b].enemies;
    for (i = 0; i < es.length; i++) { e = es[i]; this.pre[b][e.id] = [e.x, e.y]; }
  }
  bt.step();
  if (bt.ended) this.finish();
  if (this.quiet) return;
  evs = bt.events;
  for (i = 0; i < evs.length; i++) this.onEvent(evs[i]);
};

Game.prototype.prevOf = function (b, id) {
  var p = this.pre[b][id];
  return p ? { x: p[0], y: p[1] } : null;
};
Game.prototype.poseOf = function (b, c) { return this.poses[b][c] || null; };

Game.prototype.render = function (alpha) {
  var ctx = this.ctx;
  ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
  this.draw.background(ctx, this.L, this.screen === 'home' ? 'home' : this.screen === 'weapons' ? 'green' : this.screen === 'match' ? 'blue' : 'paper', (this.time - (this.homeAt || 0)) / 1000);
  this.draw.capture = [];
  if (this.screen === 'home') this.buttons = this.draw.home(ctx, this.L, this);
  else if (this.screen === 'match') this.buttons = this.draw.match(ctx, this.L, this);
  else if (this.screen === 'battle') this.buttons = this.draw.battle(ctx, this.L, this, alpha);
  else if (this.screen === 'weapons') this.buttons = this.draw.weapons(ctx, this.L, this);
  else if (this.screen === 'rank') this.buttons = this.draw.rank(ctx, this.L, this);
  else if (this.screen === 'settings') this.buttons = this.draw.settings(ctx, this.L, this);
  else if (this.screen === 'notice') this.buttons = this.draw.notice(ctx, this.L, this);
  else if (this.screen === 'stamina') this.buttons = this.draw.stamina(ctx, this.L, this);
  else if (this.screen === 'taoyuan') this.buttons = this.draw.taoyuan(ctx, this.L, this);
  this.visibleText = this.draw.capture.join('|');
  if (this.screen === 'home') this.homeText = this.visibleText;
};

// ---------- 画面效果 ----------
Game.prototype.addFx = function (f) {
  f.t = 0;
  var q = this.data && this.data.settings ? this.data.settings.quality : 'auto';
  var cap = q === 'low' ? 26 : q === 'medium' ? 48 : MAX_FX;
  if (this.fx.length >= cap) this.fx.shift();
  this.fx.push(f);
};
Game.prototype.updateFx = function (dt) {
  var fx = this.fx, keep = [], i, b, c, pose;
  for (i = 0; i < fx.length; i++) { fx[i].t += dt; if (fx[i].t < fx[i].dur) keep.push(fx[i]); }
  this.fx = keep;
  for (b = 0; b < 2; b++) {
    for (c in this.poses[b]) {
      pose = this.poses[b][c];
      pose.t += dt;
      if (pose.t >= pose.dur) delete this.poses[b][c];
    }
  }
};

function attackStyle(ev) {
  var w = ev.weapon && cfg.units.WEAPONS[ev.weapon];
  if (w) return w.cls;
  if (ev.unitType === 'qiang') return 'qiang';
  if (ev.unitType === 'qi') return 'qi';
  if (ev.unitType === 'gong') return 'gong';
  return 'dao';
}

Game.prototype.onEvent = function (ev) {
  var b = ev.b, name, hero, style, dx, dy, len, pose, i;
  if (ev.t === 'shoot') {
    style = attackStyle(ev);
    dx = ev.x2 - ev.x1; dy = ev.y2 - ev.y1;
    len = Math.sqrt(dx * dx + dy * dy) || 1;
    pose = { t: 0, dur: ev.hero ? 280 : 200, ux: dx / len, uy: dy / len };
    this.poses[b][ev.c] = pose;
    if (style === 'gong') {
      this.addFx({ k: 'proj', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, dur: 220 });
    } else if (style === 'dao' || style === 'qi') {
      // 原版近战：黑色长剑飞向目标 + 灰墨旋涡拖尾（32 文档事实 16）
      this.addFx({ k: 'swordfly', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, dur: 240, big: style === 'qi' });
    } else {
      this.addFx({ k: 'thrust', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, dur: 200 });
    }
    this.addFx({ k: 'spark', x2: ev.x2, y2: ev.y2, dur: 170 });
  } else if (ev.t === 'damage') {
    if (this.data.settings.damage) this.addFx({ k: 'dmg', x2: ev.x, y2: ev.y, n: ev.n, seed: (ev.n + ev.x) % 3 - 1, size: ev.n >= 8 ? 24 : 18, dur: 560 });
    // 命中处一小团黑墨溅
    this.addFx({ k: 'ink', x2: ev.x, y2: ev.y, dur: 380, small: true });
  } else if (ev.t === 'death') {
    // 死亡：大团墨溅 + 掉馒头 +1（原版样式，32 文档事实 17）
    this.addFx({ k: 'ink', x2: ev.x, y2: ev.y, dur: 620 });
    this.addFx({ k: 'bun', x2: ev.x, y2: ev.y, n: ev.g || 1, dur: 900 });
  } else if (ev.t === 'merge') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: metaCfg.QUALITIES.purple.color, dur: 320 });
    this.playSound('merge');
  } else if (ev.t === 'shovel') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: '#8a9a6a', dur: 320 });
  } else if (ev.t === 'hero') {
    name = cfg.units.HEROES[ev.hero].name;
    // 原版合成武将动画：黄底高亮 + 深环收拢 + 金毛笔飞过 + 黄字大标（32 文档事实 11–14，33 文档事实 6）
    this.addFx({ k: 'glow', b: b, c: ev.c, dur: 420 });
    this.addFx({ k: 'heroring', b: b, c: ev.c, dur: 640 });
    this.addFx({ k: 'brush', b: b, c: ev.c, dur: 640 });
    this.addFx({ k: 'herotext', b: b, c: ev.c, text: '合成武将', dur: 900 });
    this.playSound('hero');
    if (b === 0) {
      this.toast('合成武将「' + name + '」！', 1800);
      if (this.data.settings.vibrate) this.p.vibrate();
    } else this.toast('对手合成了「' + name + '」', 1400);
  } else if (ev.t === 'skill') {
    hero = heroByName(ev.hero);
    if (ev.k === 'stun' || ev.k === 'burst' || ev.k === 'spears') {
      this.addFx({ k: 'area', x2: ev.x, y2: ev.y, color: 'rgba(184,120,40,0.20)', dur: 380 });
    } else {
      this.addFx({ k: 'ring', b: b, x2: ev.x, y2: ev.y, color: GOLD, dur: 340 });
    }
    // 主技能触发：金色剑光从武将位置飞向目标（32 文档第三节）
    if (ev.pts && ev.pts.length) {
      this.addFx({ k: 'swordfly', x1: ev.x, y1: ev.y, x2: ev.pts[0][0], y2: ev.pts[0][1], dur: 300, gold: true });
    }
    this.addFx({ k: 'text', x2: ev.x, y2: ev.y - 30, text: hero && hero.skill ? hero.skill.name : '技能', color: GOLD, dur: 760 });
  } else if (ev.t === 'levelup') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: GREEN, dur: 340 });
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '升级', color: GREEN, dur: 760 });
  } else if (ev.t === 'bun') {
    if (b === 0) this.addFx({ k: 'text', b: b, c: ev.c, text: '+1', color: '#8a6a20', dur: 700 });
  } else if (ev.t === 'adou') {
    this.addFx({ k: 'adou', b: b, dur: 420 });
    this.playSound('hit');
    if (b === 0) this.toast('阿斗被打到了！补 ' + cfg.eco.hitGold + ' 个馒头', 1600);
    else this.toast('对手的阿斗被打到了', 1200);
  } else if (ev.t === 'wave') {
    if (ev.n === 1) return;
    if (b === 0) this.showBanner(ev.n % cfg.enemies.WAVES.bossEvery === 0 ? '第 ' + ev.n + ' 波 · 敌将来袭' : '第 ' + ev.n + ' 波', 1400);
  } else if (ev.t === 'train') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: GOLD, dur: 360 });
    this.playSound('coin');
  } else if (ev.t === 'sell') {
    this.addFx({ k: 'text', b: b, c: ev.c, text: '+' + ev.g, color: '#8a6a20', dur: 700 });
    this.playSound('coin');
  }
};
var GOLD = '#d9a63c', GREEN = '#3f9a52';

function heroByName(name) {
  var i;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) if (cfg.units.HEROES[cfg.units.HERO_ORDER[i]].name === name) return cfg.units.HEROES[cfg.units.HERO_ORDER[i]];
  return null;
}

Game.prototype.tipText = function () { return ''; };
Game.prototype.toast = function (msg, ms) { this.toastMsg = msg; this.toastAt = this.time + (ms || 1600); };
Game.prototype.showBanner = function (msg, ms) { this.banner = msg; this.bannerAt = this.time + (ms || 1500); };

// ---------- 开局与结算 ----------
Game.prototype.startMatch = function () {
  var now = this.p.now(), st = meta.spendStamina(this.data, now), dbg = (this.p.debugOptions ? this.p.debugOptions() : null) || {}, i;
  if (!st.ok) {
    this.toast(st.error === 'time_rollback' ? '设备时间异常，暂时不能开局' : '体力不够了，等一会儿或看广告…本原型没有广告，只能等');
    return;
  }
  this.persist();
  var seed = ((Math.floor(now) % 1000000007) * 31 + this.data.plays * 7 + Math.floor((now % 1) * 1000)) >>> 0;
  if (!seed) seed = 1;
  var mapId = cfg.MAP_ORDER[seed % cfg.MAP_ORDER.length];
  if (dbg.seed) seed = dbg.seed >>> 0;
  if (dbg.map && cfg.MAPS[dbg.map]) mapId = dbg.map;
  var mine = dbg.auto ? { difficulty: 'normal' } : null;
  this.match = {
    seed: seed, mapId: mapId, id: String(now) + '-' + this.data.plays,
    oppStars: 200 + (seed % 260),
    oppRate: (50 + (seed % 45)) + '.' + (seed % 10),
    oppRank: meta.rankOf({ stars: 200 + (seed % 260) }).name
  };
  var enemyWeapons = {}, heroId;
  for (i = 0; i < 12; i++) {
    heroId = cfg.units.HERO_ORDER[i];
    enemyWeapons[heroId] = { d: cfg.units.HEROES[heroId].weapon, q: 'white' };
  }
  this.battle = new Battle(cfg, { seed: seed, mapId: mapId, controllers: [mine, { difficulty: 'normal' }], loadouts: [this.makeLoadout(), { weapons: enemyWeapons, unlocked: null }] });
  var self = this;
  this.battle.onCommandResult = function (bi, cmd, ok, reason) {
    if (bi === 0 && !ok && !self.quiet) self.toast(self.reasonText(reason));
  };
  this.screen = 'match';
  this.overlay = null;
  this.matchAt = now + MATCH_MS;
  this.acc = 0;
  this.result = null;
  this.resultShown = false;
  this.fx.length = 0;
  this.pre = [{}, {}];
  this.poses = [{}, {}];
  this.hintCache = { key: '', val: null };
  this.drag = null;
  this.selected = null;
  this.farmerMode = false;
  this.toastMsg = null;
  this.banner = null;
  this.data.seenHelp = true;
  this.data.plays++;
  this.persist();
  if (dbg.fast) {
    this.quiet = true;
    for (i = 0; i < dbg.fast && !this.battle.ended; i++) this.battle.step();
    this.quiet = false;
    this.battle.events.length = 0;
  }
  if (this.battle.ended) this.finish();
};

Game.prototype.makeLoadout = function () {
  var weapons = {}, unlocked = [], heroId, inst;
  for (heroId in this.data.equipped) {
    inst = this.data.weapons[this.data.equipped[heroId]];
    if (inst) weapons[heroId] = { d: inst.d, q: inst.q };
  }
  for (heroId in this.data.heroUnlocked) if (this.data.heroUnlocked[heroId]) unlocked.push(heroId);
  return { weapons: weapons, unlocked: unlocked };
};

Game.prototype.finish = function () {
  if (this.result) return;
  var bt = this.battle, r = bt.result, B = bt.boards[0], heroes = [], i;
  for (i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero') heroes.push(B.units[i].hero);
  r.heroes = heroes;
  r.metaReward = meta.settleMatch(this.data, {
    matchId: this.match.id, started: true, win: r.winner === 0, tick: r.tick,
    wave: B.wave, heroes: heroes, kills: B.kills, summons: B.summons
  }, this.p.now());
  this.result = r;
  this.resultAt = this.p.now() + 1400;
  this.playSound(r.winner === 0 ? 'win' : 'lose');
  this.drag = null;
  this.selected = null;
  this.persist();
};

Game.prototype.goHome = function () {
  this.persist();
  this.screen = 'home';
  this.overlay = null;
  this.battle = null;
  this.match = null;
  this.result = null;
  this.fx.length = 0;
  this.drag = null;
  this.selected = null;
  this.farmerMode = false;
};

Game.prototype.persist = function () {
  this.data.lastAt = this.p.now();
  this.data = meta.normalize(this.data, this.p.now());
  save.save(this.p, this.data);
};

// ---------- 查询（给绘制用） ----------
Game.prototype.staminaInfo = function () { return meta.staminaInfo(this.data, this.p.now()); };
Game.prototype.rank = function () { return meta.rankOf(this.data); };
Game.prototype.partners = function (ch) { return require('./hints.js').partnersOf(ch); };
Game.prototype.weaponList = function () {
  var out = [], id, inst, equipped = {}, heroId;
  for (heroId in this.data.equipped) equipped[this.data.equipped[heroId]] = heroId;
  for (id in this.data.weapons) {
    inst = this.data.weapons[id];
    out.push({ id: id, d: inst.d, q: inst.q, equippedTo: equipped[id] || '' });
  }
  out.sort(function (a, b) {
    var qa = metaCfg.QUALITY_ORDER.indexOf(a.q), qb = metaCfg.QUALITY_ORDER.indexOf(b.q);
    if (qa !== qb) return qb - qa;
    return a.d < b.d ? -1 : a.d > b.d ? 1 : 0;
  });
  return out;
};
// 原版武器页按「武器名 + 品质」聚合成一张标签，右上角写数量；这里把逐实例列表折成栈。
// 顺序沿用 weaponList 的排序（品质从高到低，再按武器 ID），所以分页索引稳定。
Game.prototype.weaponStacks = function () {
  var list = this.weaponList(), map = {}, order = [], out = [], i, one, key, st;
  for (i = 0; i < list.length; i++) {
    one = list[i];
    key = one.d + '|' + one.q;
    st = map[key];
    if (!st) {
      st = { key: key, d: one.d, q: one.q, count: 0, ids: [], equippedTo: '' };
      map[key] = st;
      order.push(st);
    }
    st.ids.push(one.id);
    st.count++;
    if (one.equippedTo) st.equippedTo = one.equippedTo;
  }
  for (i = 0; i < order.length; i++) out.push(order[i]);
  return out;
};
Game.prototype.weaponEquippedTo = function (instId) {
  var heroId;
  for (heroId in this.data.equipped) if (this.data.equipped[heroId] === instId) return heroId;
  return '';
};
Game.prototype.leaderRows = function (tab) {
  return meta.leaderboardRows(this.data, tab === 'province' ? 'province' : 'total', '北京');
};
Game.prototype.myRankRow = function (tab) {
  var rows = this.leaderRows(tab), i;
  for (i = 0; i < rows.length; i++) if (rows[i].me) return rows[i];
  return null;
};
Game.prototype.salaryInfo = function () { return meta.salaryInfo(this.data, this.p.now()); };
Game.prototype.oppRankName = function () { return this.match ? this.match.oppRank : '大帝'; };
Game.prototype.myRate = function () {
  var plays = this.data.plays, wins = this.data.wins;
  if (!plays) return '0.0';
  return (wins / plays * 100).toFixed(1);
};

// ---------- 触屏 ----------
Game.prototype.isPicked = function (from, idx) {
  return !!(this.pickCur && this.pickCur.from === from && this.pickCur.idx === idx);
};
Game.prototype.hintsFor = function (pick) {
  if (!pick || !this.battle) return null;
  var key = pick.from + ':' + pick.idx + '@' + this.battle.tick;
  if (this.hintCache.key !== key) this.hintCache = { key: key, val: hints.targets(this.battle, pick) };
  return this.hintCache.val;
};

Game.prototype.touchStart = function (pt) {
  if (!pt) return;
  if (!this._audioStarted) { this._audioStarted = true; this.audioReady(); this.syncMusic(); }
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.touchId = pt.id;
  this.drag = null;
  this.metaDrag = null;
  // 武器页：按下武器标签即准备拖动；弹窗打开时不接管，交给弹窗按钮。
  if (this.screen === 'weapons' && this.overlay === null) {
    var bs = this.buttons, j, b;
    for (j = 0; j < bs.length; j++) {
      b = bs[j];
      if (b.id.indexOf('w:') === 0 && layout.hitRect(b, x, y)) {
        this.metaDrag = {
          idx: +b.id.slice(2), stack: b.stack || null,
          x: x, y: y, sx: x, sy: y, moved: false
        };
        return;
      }
    }
    return;
  }
  if (this.screen !== 'battle' || this.overlay === 'pause' || this.overlay === 'result' || this.overlay === 'help') return;
  var L = this.L, bt = this.battle, B = bt.boards[0], i, c;
  if (!bt || bt.ended) return;
  for (i = 0; i < L.hand.length; i++) {
    if (B.bench[i] && layout.hitRect(L.hand[i], x, y)) {
      this.drag = { from: 'bench', idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
      return;
    }
  }
  c = layout.hitCell(L.board, x, y);
  if (c >= 0 && B.cellUnit[c]) this.drag = { from: 'board', idx: c, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
};

Game.prototype.touchMove = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  if (this.metaDrag) {
    this.metaDrag.x = x;
    this.metaDrag.y = y;
    if (!this.metaDrag.moved && (Math.abs(x - this.metaDrag.sx) > 12 || Math.abs(y - this.metaDrag.sy) > 12)) this.metaDrag.moved = true;
    return;
  }
  if (!this.drag) return;
  this.drag.x = x;
  this.drag.y = y;
  if (!this.drag.moved && (Math.abs(x - this.drag.sx) > 10 || Math.abs(y - this.drag.sy) > 10)) this.drag.moved = true;
  this.drag.cell = this.drag.moved ? layout.hitCell(this.L.board, x, y) : -1;
};

Game.prototype.touchEnd = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx, d = this.drag, md = this.metaDrag, bt = this.battle, c, i;
  var px = md ? md.sx : x, py = md ? md.sy : y, all, from;
  this.drag = null;
  this.metaDrag = null;
  this.touchId = null;
  if (this.screen === 'weapons') {
    if (md && md.moved) { this.dropWeaponOnHero(md, x, y); return; }
    // 弹窗打开时只让弹窗按钮响应，防止大叉位置正好压在底层武器签上。
    if (this.overlay !== null) {
      all = this.buttons;
      from = all.overlayStart || 0;
      this.buttons = all.slice(from);
      this.tap(px, py);
      this.buttons = all;
      return;
    }
    // 没拖动就是普通点按；用起点判定，避免手指微移后点空。
    this.tap(px, py);
    return;
  }
  if (this.screen !== 'battle') { this.tap(x, y); return; }
  if (this.overlay === 'pause' || this.overlay === 'result' || this.overlay === 'help' || this.overlay === 'camp') { this.tap(x, y); return; }
  if (!bt || bt.ended) return;
  if (d) {
    if (!d.moved) {
      this.selected = this.isPicked(d.from, d.idx) ? null : { from: d.from, idx: d.idx };
      return;
    }
    this.selected = null;
    c = layout.hitCell(this.L.board, x, y);
    if (c >= 0) { this.tryDrop(d, c); return; }
    if (d.from === 'board') {
      for (i = 0; i < this.L.hand.length; i++) if (layout.hitRect(this.L.hand[i], x, y)) { this.tryBack(d.idx, i); return; }
    }
    return;
  }
  this.tap(x, y);
};

// 局外武器页：把武器标签拖到武将格上完成换装。规则统一走 meta.equipWeapon，
// 这里只负责找目标、选一件没被别人占用的实例，以及给出可读的失败原因。
Game.prototype.dropWeaponOnHero = function (md, x, y) {
  var bs = this.buttons, i, b, hid = null, st = md.stack, def, used = {}, ids, instId = '', r, k;
  for (i = 0; i < bs.length; i++) {
    b = bs[i];
    if (b.id.indexOf('hero:') === 0 && layout.hitRect(b, x, y)) { hid = b.id.slice(5); break; }
  }
  if (!hid) { this.toast('把武器拖到武将身上'); return; }
  if (!this.data.heroUnlocked[hid]) {
    this.toast(hid === 'mazhong' ? '马忠需要头像解锁' : (hid === 'diaochan' ? '貂蝉需要收集碎片' : '这位武将尚未解锁'));
    return;
  }
  if (!st) { this.toast('这件武器不能装备'); return; }
  def = cfg.units.WEAPONS[st.d];
  if (!def || cfg.units.HEROES[hid].weapon !== st.d) { this.toast('这不是' + cfg.units.HEROES[hid].name + '的专属武器'); return; }
  for (k in this.data.equipped) used[this.data.equipped[k]] = 1;
  ids = st.ids;
  for (k = 0; k < ids.length; k++) {
    if (!used[ids[k]] || this.data.equipped[hid] === ids[k]) { instId = ids[k]; break; }
  }
  if (!instId) { this.toast('这件武器都已装备在其他武将身上'); return; }
  r = meta.equipWeapon(this.data, hid, instId);
  if (!r.ok) { this.toast('装备失败'); return; }
  this.playSound('coin');
  this.toast('已给' + cfg.units.HEROES[hid].name + '换上' + def.name);
  this.persist();
};

Game.prototype.tryDrop = function (pick, c) {
  var bt = this.battle, why;
  if (pick.from === 'board' && pick.idx === c) return;
  why = hints.rejectText(bt, pick, c);
  if (why) { this.toast(why); return; }
  bt.addCommand(0, pick.from === 'board' ? { t: 'move', f: pick.idx, c: c } : { t: 'place', h: pick.idx, c: c });
};

Game.prototype.tryBack = function (f, h) {
  var bt = this.battle, why = bt.would(0, { t: 'back', f: f, h: h });
  if (why === 'ok') { bt.addCommand(0, { t: 'back', f: f, h: h }); return; }
  this.toast(why === 'kind' ? '武将不能放回征兵栏' : why === 'none' ? '这里已经空了' : '这个位置放不回去');
};

Game.prototype.reasonText = function (reason) {
  if (reason === 'gold') return '馒头不够';
  if (reason === 'charge') return '练兵次数用完了';
  if (reason === 'none') return '这里已经空了';
  return '这里放不了';
};

// ---------- 按钮 ----------
Game.prototype.tap = function (x, y) {
  var bs = this.buttons, i, b;
  for (i = 0; i < bs.length; i++) {
    b = bs[i];
    if (b.r !== undefined) {
      if (layout.hitCircle(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
    } else if (layout.hitRect(b, x, y)) { this.playSound('tap'); this.action(b.id, b, x, y); return; }
  }
};

Game.prototype.action = function (id, b, x, y) {
  var now = this.p.now(), r, i;
  if (id === 'start' || id === 'restart') {
    if (this.result) this.goHome();
    this.startMatch();
  } else if (id === 'skipMatch') {
    if (this.screen === 'match') { this.screen = 'battle'; this.overlay = 'intro'; this.introT = 0; }
  } else if (id === 'help') { this.helpBack = this.overlay; this.overlay = 'help'; }
  else if (id === 'closeHelp' || id === 'closeHelpBattle') {
    this.overlay = this.helpBack !== undefined ? this.helpBack : null;
    if (this.screen === 'battle' && this.battle && this.battle.ended && this.resultShown) this.overlay = 'result';
  }
  else if (id === 'resume') { this.overlay = null; this.last = now; }
  else if (id === 'home') this.goHome();
  else if (id === 'pause') this.overlay = 'pause';
  else if (id === 'camp') this.overlay = 'camp';
  else if (id === 'closeCamp') this.overlay = null;
  else if (id === 'campFarm') {
    this.overlay = null;
    this.farmerMode = true;
    this.toast('点一个空格放农民（' + cfg.eco.farmerCost + ' 馒头）');
  }
  else if (id === 'campTrain') {
    var Bt = this.battle.boards[0];
    if (Bt.trainLeft <= 0) { this.toast('练兵次数用完了'); return; }
    this.battle.addCommand(0, { t: 'train' });
    this.overlay = null;
  }
  else if (id === 'campSell') {
    if (this.selected && this.selected.from === 'board') {
      this.battle.addCommand(0, { t: 'sell', c: this.selected.idx });
      this.selected = null;
      this.overlay = null;
    } else this.toast('先点一下自己的单位，再打开营帐');
  }
  // 新版首页入口只有齿轮（settings）和底部两个入口；avatar/notice/taoyuan 保留分支但首页已不再出现
  else if (id === 'settings' || id === 'avatar') { this.screen = 'settings'; this.overlay = null; }
  else if (id === 'notice') { this.screen = 'notice'; this.data.noticeRead = true; this.persist(); }
  else if (id === 'stamina') { this.screen = 'stamina'; this.overlay = null; }
  else if (id === 'rank') { this.screen = 'rank'; this.rankTab = 'total'; }
  else if (id === 'weapons') { this.screen = 'weapons'; this.metaPage = 0; this.metaSel = 0; this.overlay = this.data.newWeapons.length ? 'newWeapons' : null; }
  else if (id === 'acceptNewWeapons') {
    this.data.newWeapons = [];
    this.overlay = null;
    this.persist();
    this.toast('新武器已放进背包');
  }
  else if (id === 'taoyuan') { this.screen = 'taoyuan'; }
  else if (id.indexOf('taoyuan:card:') === 0) {
    this.toast((b && b.label ? b.label : '桃园技能') + ' · 单机原型未开放好友技能');
  }
  else if (id === 'back') { this.screen = 'home'; this.overlay = null; this.resetAsk = false; }
  else if (id === 'noticeRead') { this.screen = 'home'; this.data.noticeRead = true; this.persist(); }
  else if (id === 'share') {
    var shared = this.p.share && this.p.share('赵云与阿斗（本地复刻）：文字合成守城，来比比谁守得久');
    this.toast(shared ? '已打开分享' : '分享没有奖励，也不会组队');
  }
  else if (id === 'buyStamina') {
    if (this.data.coins < 30) { this.toast('刀币不够'); return; }
    if (this.data.energy >= metaCfg.META_ECON.maxStamina) { this.toast('体力已经满了'); return; }
    this.data.coins -= 30;
    this.data.energy = Math.min(metaCfg.META_ECON.maxStamina, this.data.energy + 5);
    this.persist();
    this.toast('体力 +5');
  }
  else if (id === 'staminaVideo' || id === 'staminaShare') {
    var add = id === 'staminaVideo' ? 10 : 5;
    if (this.data.energy >= metaCfg.META_ECON.maxStamina) { this.toast('体力已经满了'); return; }
    if (this.data.energyAt > now) this.data.energyAt = now;
    this.data.energy = Math.min(metaCfg.META_ECON.maxStamina, this.data.energy + add);
    this.persist();
    if (id === 'staminaVideo') this.toast('原型无广告，直接补体力 +' + add);
    else {
      var okShare = this.p.share && this.p.share('赵云与阿斗（本地复刻）：文字合成守城，来比比谁守得久');
      this.toast((okShare ? '已分享，' : '原型无分享 SDK，') + '体力 +' + add);
    }
  }
  else if (id === 'musicSlide' || id === 'soundSlide') {
    var sl = b.slide;
    if (sl) {
      var val = Math.max(0, Math.min(100, Math.round((x - sl.x) / sl.w * 100)));
      if (id === 'musicSlide') this.data.settings.music = val;
      else this.data.settings.sound = val;
      this.persist();
      if (id === 'musicSlide') this.syncMusic();
      else if (val > 0) { this.audioReady(); this.playSound('coin'); }
    }
  }
  else if (id.indexOf('tab:') === 0) { this.rankTab = id.slice(4); this.persist(); }
  else if (id === 'claimSalary') {
    r = meta.claimSalary(this.data, now);
    this.toast(r.ok ? '俸禄 +' + r.coins + ' 刀币' : r.error === 'time_rollback' ? '设备时间异常' : '今天已经领过了');
    this.persist();
  }
  else if (id.indexOf('w:') === 0) { this.metaSel = +id.slice(2); this.overlay = 'detail'; }
  else if (id.indexOf('hero:') === 0) { this.metaHero = id.slice(5); this.overlay = 'heroDetail'; }
  else if (id === 'closeHeroDetail') this.overlay = null;
  else if (id === 'equipHeroWeapon') {
    var heroId2 = this.metaHero || cfg.units.HERO_ORDER[0], inst2 = null, used2 = {}, q2 = -1, kk, wDef = cfg.units.HEROES[heroId2].weapon;
    for (kk in this.data.equipped) if (kk !== heroId2) used2[this.data.equipped[kk]] = 1;
    for (kk in this.data.weapons) {
      if (used2[kk] || this.data.weapons[kk].d !== wDef) continue;
      var qr = metaCfg.QUALITY_ORDER.indexOf(this.data.weapons[kk].q);
      if (qr > q2) { q2 = qr; inst2 = kk; }
    }
    if (!inst2) this.toast('背包里还没有这件专属武器，打几局会掉落');
    else {
      r = meta.equipWeapon(this.data, heroId2, inst2);
      this.toast(r.ok ? '已换上品质最高的' + cfg.units.WEAPONS[wDef].name : '装备失败');
      this.persist();
    }
  }
  else if (id === 'closeDetail') this.overlay = null;
  else if (id === 'equip') {
    // 兜底入口：详情弹窗按原版已删掉按钮，这里仍按栈索引取代表实例，避免旧调用错位。
    var stList = this.weaponStacks(), stPick = stList[this.metaSel || 0];
    var inst = stPick ? this.data.weapons[stPick.ids[0]] : null, heroId, ok = false;
    if (!inst) return;
    for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
      heroId = cfg.units.HERO_ORDER[i];
      if (cfg.units.HEROES[heroId].weapon !== inst.d || !this.data.heroUnlocked[heroId]) continue;
      r = meta.equipWeapon(this.data, heroId, inst.id);
      if (r.ok) { ok = true; break; }
    }
    this.toast(ok ? '已装备给 ' + cfg.units.HEROES[heroId].name : '这件武器没有可装备的武将');
    this.persist();
  }
  else if (id === 'pagePrev' || id === 'pageNext') {
    var total = Math.max(1, Math.ceil(this.weaponStacks().length / 30));
    this.metaPage = ((this.metaPage || 0) + (id === 'pageNext' ? 1 : -1) + total) % total;
    this.metaSel = 0;
  }
  else if (id === 'recycle') {
    var ids = [], wl = this.weaponList(), k;
    for (k = 0; k < wl.length; k++) if (!wl[k].equippedTo) ids.push(wl[k].id);
    r = meta.recycleWeapons(this.data, ids);
    this.toast(r.ok ? '回收 ' + r.count + ' 件，得 ' + r.coins + ' 刀币' : '没有可回收的武器');
    this.metaSel = 0;
    this.persist();
  }
  else if (id === 'toggleDamage') { this.data.settings.damage = !this.data.settings.damage; this.persist(); }
  else if (id === 'toggleSmooth') { this.data.settings.smooth = !this.data.settings.smooth; this.persist(); }
  else if (id === 'toggleVibrate') { this.data.settings.vibrate = !this.data.settings.vibrate; this.persist(); }
  else if (id === 'musicMinus' || id === 'musicPlus') {
    this.data.settings.music = Math.max(0, Math.min(100, this.data.settings.music + (id === 'musicPlus' ? 10 : -10)));
    this.persist();
    this.syncMusic();
  } else if (id === 'soundMinus' || id === 'soundPlus') {
    this.data.settings.sound = Math.max(0, Math.min(100, this.data.settings.sound + (id === 'soundPlus' ? 10 : -10)));
    this.persist();
    this.playSound('coin');
  } else if (id === 'copyUid') {
    if (this.p.copyText) { this.p.copyText(this.data.uid); this.toast('uid 已复制'); }
    else this.toast('uid：' + this.data.uid);
  } else if (id === 'resetAsk') this.resetAsk = true;
  else if (id === 'resetNo') this.resetAsk = false;
  else if (id === 'resetYes') {
    this.data = meta.resetProfile(now);
    this.resetAsk = false;
    this.screen = 'home';
    this.persist();
    this.toast('本地存档已清除');
  }
  else if (id === 'summon') {
    var B = this.battle.boards[0];
    if (this.battle.ended) return;
    if (B.gold < B.summonCost()) { this.toast('馒头不够：征兵要 ' + B.summonCost() + ' 个'); return; }
    this.battle.addCommand(0, { t: 'summon' });
  }
  else if (id === 'board') {
    var c = layout.hitCell(this.L.board, x, y), B3 = this.battle.boards[0];
    if (c < 0) return;
    if (this.farmerMode) {
      this.battle.addCommand(0, { t: 'farmer', c: c });
      this.farmerMode = false;
      return;
    }
    if (this.selected) {
      if (!(this.selected.from === 'board' && c === this.selected.idx)) this.tryDrop(this.selected, c);
      this.selected = null;
      return;
    }
    if (B3.cellUnit[c]) this.selected = { from: 'board', idx: c };
    return;
  }
  else if (id.indexOf('bench:') === 0) {
    var hi = +id.slice(6), B4 = this.battle.boards[0];
    if (!B4.bench[hi]) return;
    this.selected = this.isPicked('bench', hi) ? null : { from: 'bench', idx: hi };
    return;
  }
  else if (id === 'board-cell') { return; }
};

module.exports = { Game: Game };
