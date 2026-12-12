'use strict';
// 游戏外壳：界面切换、触屏操作、固定节拍推进、把对局事件变成画面效果。
// 规则本身都在 core 里，这里只负责"什么时候推一帧"和"把命令递进去"。
var cfg = require('./config/index.js');
var Battle = require('./core/battle.js').Battle;
var layout = require('./render/layout.js');
var Draw = require('./render/draw.js').Draw;
var hints = require('./hints.js');
var save = require('./save.js');

var MAX_FX = 90;            // 同屏特效上限，防止越攒越多拖慢手机

function Game(platform) {
  this.p = platform;
  this.data = save.load(platform);
  this.canvas = platform.createCanvas();
  this.ctx = this.canvas.getContext('2d');
  this.draw = new Draw(platform);
  this.k = 1;               // 画布实际像素 / 设计宽度
  this.sx = 1;              // 屏幕逻辑像素 → 设计坐标 的换算比例
  this.L = null;            // 布局
  this.screen = 'home';     // home | battle
  this.overlay = 'home';    // home | help | pause | result | none
  this.helpBack = 'home';   // 关掉玩法说明后回到哪一层
  this.buttons = [];        // 当前这一层上的按钮，点击时用
  this.battle = null;
  this.match = null;        // 这一局的种子、地图、难度
  this.result = null;
  this.resultAt = 0;
  this.resultShown = false;
  this.acc = 0;             // 距离上一个逻辑帧过去的时间
  this.time = 0;
  this.last = platform.now();
  this.hidden = false;
  this.quiet = false;       // 快速推进时不产生画面效果
  this.touchId = null;
  this.drag = null;         // 正在拖的东西 { from, idx, x, y, sx, sy, moved, cell }
  this.selected = null;     // 轻点选中的东西 { from, idx }
  this.pickCur = null;      // 这一帧用于画提示的：正在拖的，或选中的
  this.fx = [];
  this.toastMsg = null;
  this.toastAt = 0;
  this.banner = null;
  this.bannerAt = 0;
  this.shake = [0, 0];      // 两块棋盘各自的震动强度
  var self = this;
  platform.onTouchStart(function (pts) { self.touchStart(pts && pts[0]); });
  platform.onTouchMove(function (pts) { self.touchMove(pts && pts[0]); });
  platform.onTouchEnd(function (pts) { self.touchEnd(pts && pts[0]); });
  platform.onTouchCancel(function () { self.drag = null; self.touchId = null; });
  platform.onShow(function () { self.hidden = false; self.last = platform.now(); });
  platform.onHide(function () {
    self.hidden = true;
    if (self.screen === 'battle' && self.overlay === 'none') self.overlay = 'pause';
  });
  platform.onResize(function () { self.resize(); });
  this.resize();
}

Game.prototype.start = function () {
  var self = this;
  if (this.p.setupShare) this.p.setupShare('守阿斗：文字合成守城，来比比谁守得久');
  // 先约下一帧再画这一帧：就算某一帧出错，循环也不会停
  function frame() { self.p.requestFrame(frame); self.frame(); }
  this.p.requestFrame(frame);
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
  if (dt > 250) dt = 250;                       // 切到后台再回来：不要一口气补几百帧
  this.time += dt;
  if (this.screen === 'battle' && this.overlay === 'none' && !this.hidden && !this.battle.ended) {
    this.acc += dt;
    while (this.acc >= cfg.eco.tickMs && n < 5) { this.acc -= cfg.eco.tickMs; this.step(); n++; }
    if (n >= 5) this.acc = 0;                   // 机器跟不上就丢掉时间，不要越积越多
  }
  this.updateFx(dt);
  if (this.result && !this.resultShown && now >= this.resultAt) { this.resultShown = true; this.overlay = 'result'; }
  this.pickCur = this.drag && this.drag.moved ? this.drag : this.selected;
  this.render(this.battle && this.battle.ended ? 1 : this.acc / cfg.eco.tickMs);
};

Game.prototype.step = function () {
  var bt = this.battle, evs, i;
  bt.step();
  if (this.quiet) return;
  evs = bt.events;
  for (i = 0; i < evs.length; i++) this.onEvent(evs[i]);
  if (bt.ended) this.finish();
};

Game.prototype.render = function (alpha) {
  var ctx = this.ctx;
  ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
  this.draw.background(ctx, this.L);
  if (this.screen === 'home') {
    this.buttons = this.draw.home(ctx, this.L, this);
    if (this.overlay === 'help') this.buttons = this.draw.help(ctx, this.L, this);
  } else this.buttons = this.draw.battle(ctx, this.L, this, alpha);
};

// ---------- 画面效果 ----------
Game.prototype.addFx = function (f) {
  f.t = 0;
  if (this.fx.length >= MAX_FX) this.fx.shift();
  this.fx.push(f);
};
Game.prototype.updateFx = function (dt) {
  var fx = this.fx, keep = [], i;
  for (i = 0; i < fx.length; i++) { fx[i].t += dt; if (fx[i].t < fx[i].dur) keep.push(fx[i]); }
  this.fx = keep;
  this.shake[0] = Math.max(0, this.shake[0] - dt / 450);
  this.shake[1] = Math.max(0, this.shake[1] - dt / 450);
};
Game.prototype.toast = function (msg, ms) { this.toastMsg = msg; this.toastAt = this.time + (ms || 1600); };
Game.prototype.showBanner = function (msg, ms) { this.banner = msg; this.bannerAt = this.time + (ms || 1600); };

Game.prototype.onEvent = function (ev) {
  var b = ev.b, name;
  if (ev.t === 'shoot') {
    this.addFx({ k: 'shot', b: b, x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, mode: ev.mode, hero: !!ev.hero, dur: ev.hero ? 220 : 150 });
  } else if (ev.t === 'death') {
    this.addFx({ k: 'die', b: b, x: ev.x, y: ev.y, big: ev.k === 'jiang', dur: 320 });
  } else if (ev.t === 'merge') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GOLD, dur: 340 });
  } else if (ev.t === 'shovel') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GREEN, dur: 340 });
  } else if (ev.t === 'hero') {
    name = cfg.units.HEROES[ev.hero].name;
    this.match.heroes[b]++;
    this.addFx({ k: 'ring', b: b, c: ev.c, color: C_GOLD, big: 1, dur: 700 });
    if (b === 1) { this.toast('召唤武将「' + name + '」！', 1800); this.p.vibrate(); }
    else this.toast('对手召唤了「' + name + '」', 1400);
  } else if (ev.t === 'skill') {
    if (ev.k === 'aoe' || ev.k === 'stun') {
      this.addFx({ k: 'area', b: b, x: ev.x, y: ev.y, r: ev.r, color: ev.k === 'stun' ? 'rgba(47,111,208,0.22)' : 'rgba(184,50,39,0.22)', dur: 420 });
    } else if (ev.k === 'line') {
      this.addFx({ k: 'beam', b: b, x: ev.x, y: ev.y, x2: ev.x2, y2: ev.y2, w: ev.w, dur: 260 });
    } else if (ev.k === 'gold') {
      this.addFx({ k: 'text', b: b, x: ev.x, y: ev.y, text: '+' + ev.n, dur: 800 });
    }
  } else if (ev.t === 'adou') {
    this.addFx({ k: 'adou', b: b, dur: 380 });
    this.shake[b] = 1;
    if (b === 1) this.toast('阿斗被碰到了！命 −' + cfg.enemies.ENEMIES[ev.k].adouDamage + '，补偿 ' + ev.g + ' 馒头', 1800);
  } else if (ev.t === 'overtime') {
    this.showBanner('命一样多，进入加时赛：每一波谁先把怪清完，谁就赢', 3200);
  } else if (ev.t === 'wave' && b === 1) {
    var count = cfg.enemies.WAVES.count;
    if (ev.n > count) { if (this.battle.phase === 2) this.showBanner('加时第 ' + (ev.n - count) + ' 波', 1500); }
    else this.showBanner(ev.n % cfg.enemies.WAVES.eliteEvery === 0 ? '第 ' + ev.n + ' 波 · 敌将来袭！' : '第 ' + ev.n + ' 波', 1500);
  }
};

// 波次的显示文字：常规是"3 / 12"，加时赛是"加时 1"
Game.prototype.waveText = function (B) {
  var n = cfg.enemies.WAVES.count;
  return B.wave > n ? '加时 ' + (B.wave - n) : B.wave + ' / ' + n;
};
var C_GOLD = '#c8922a', C_GREEN = '#3f9a52';

// ---------- 一局的开始与结束 ----------
Game.prototype.startMatch = function () {
  var t = this.p.now(), dbg = this.p.debugOptions ? this.p.debugOptions() : null, i;
  // 种子只在这里取一次（用的是真实时间）。取完之后整局都由种子决定，可以原样重演。
  var seed = ((Math.floor(t) % 1000000007) * 31 + this.data.plays * 7 + Math.floor((t % 1) * 1000)) >>> 0;
  if (!seed) seed = 1;
  var mapId = cfg.MAP_ORDER[seed % cfg.MAP_ORDER.length];
  if (dbg) { if (dbg.seed) seed = dbg.seed >>> 0; if (cfg.MAPS[dbg.map]) mapId = dbg.map; }
  var mine = dbg && dbg.auto ? { difficulty: 'normal' } : null;      // 调试用：让自己的棋盘也由电脑代打
  this.match = { seed: seed, mapId: mapId, difficulty: this.data.difficulty, heroes: [0, 0] };
  this.battle = new Battle(cfg, { seed: seed, mapId: mapId, controllers: [{ difficulty: this.data.difficulty }, mine] });
  var self = this;
  this.battle.onCommandResult = function (bi, cmd, ok, reason) {
    if (bi === 1 && !ok && !self.quiet) self.toast(self.reasonText(cmd, reason));
  };
  this.screen = 'battle';
  this.overlay = 'none';
  this.acc = 0;
  this.result = null;
  this.resultShown = false;
  this.fx.length = 0;
  this.drag = null;
  this.selected = null;
  this.toastMsg = null;
  this.banner = null;
  this.shake[0] = 0;
  this.shake[1] = 0;
  this.data.plays++;
  var first = !this.data.seenHelp;
  this.data.seenHelp = true;
  save.save(this.p, this.data);
  if (dbg && dbg.fast) {                      // 调试用：直接跳到第 N 帧
    this.quiet = true;
    for (i = 0; i < dbg.fast && !this.battle.ended; i++) this.battle.step();
    this.quiet = false;
    this.battle.events.length = 0;
  }
  if (this.battle.ended) this.finish();
  else if (this.battle.tick === 0) this.showBanner('敌人 ' + Math.round(cfg.enemies.WAVES.firstWaveDelayTicks * cfg.eco.tickMs / 1000) + ' 秒后来袭，先布好阵');
  if (first) { this.helpBack = 'none'; this.overlay = 'help'; }
};
Game.prototype.finish = function () {
  if (this.result) return;
  var bt = this.battle, r = bt.result, wave = Math.min(bt.boards[1].wave, cfg.enemies.WAVES.count);
  this.result = r;
  this.resultAt = this.p.now() + 1500;        // 稍等一下再弹结算，让最后一击的画面演完
  if (r.winner === 1) this.data.wins++;
  if (wave > this.data.bestWave) this.data.bestWave = wave;
  this.drag = null;
  this.selected = null;
  save.save(this.p, this.data);
  if (!this.quiet) this.showBanner(r.winner === 1 ? '胜利！' : r.winner === -1 ? '平局' : '阿斗被抢走了…', 1400);
};

Game.prototype.goHome = function () {
  this.screen = 'home';
  this.overlay = 'home';
  this.battle = null;
  this.result = null;
  this.fx.length = 0;
  this.drag = null;
  this.selected = null;
};

// ---------- 触屏 ----------
Game.prototype.isPicked = function (from, idx) {
  return !!(this.pickCur && this.pickCur.from === from && this.pickCur.idx === idx);
};

Game.prototype.touchStart = function (pt) {
  if (!pt) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.touchId = pt.id;
  this.drag = null;
  if (this.screen !== 'battle' || this.overlay !== 'none') return;
  var L = this.L, B = this.battle.boards[1], i;
  for (i = 0; i < L.hand.length; i++) {
    if (B.hand[i] && layout.hitRect(L.hand[i], x, y)) { this.drag = { from: 0, idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 }; return; }
  }
  for (i = 0; i < L.tray.length; i++) {
    if (B.tray[i] && layout.hitRect(L.tray[i], x, y)) { this.drag = { from: 1, idx: i, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 }; return; }
  }
  var c = layout.hitCell(L.mine, x, y, this.battle.map);
  if (c >= 0 && B.cellUnit[c]) this.drag = { from: 2, idx: c, x: x, y: y, sx: x, sy: y, moved: false, cell: -1 };
};

Game.prototype.touchMove = function (pt) {
  if (!pt || !this.drag || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.drag.x = x;
  this.drag.y = y;
  if (!this.drag.moved && (Math.abs(x - this.drag.sx) > 10 || Math.abs(y - this.drag.sy) > 10)) this.drag.moved = true;
  this.drag.cell = this.drag.moved ? layout.hitCell(this.L.mine, x, y, this.battle.map) : -1;
};

Game.prototype.touchEnd = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx, d = this.drag, c;
  this.drag = null;
  this.touchId = null;
  if (this.screen !== 'battle' || this.overlay !== 'none') { this.tap(x, y); return; }
  if (d) {
    if (!d.moved) {                           // 轻点：选中或取消选中（点一下字，再点格子也行）
      this.selected = this.isPicked(d.from, d.idx) ? null : { from: d.from, idx: d.idx };
      return;
    }
    this.selected = null;
    c = layout.hitCell(this.L.mine, x, y, this.battle.map);
    if (c >= 0 && !(d.from === 2 && c === d.idx)) this.tryPlace(d.from, d.idx, c);
    return;
  }
  // 没按在字上：看是不是按钮，或者是"选中后再点的目标格"
  if (layout.hitRect(this.L.summon, x, y)) { this.doSummon(); return; }
  var P = this.L.pause, dx = x - P.x, dy = y - P.y, rr2 = (P.r + 12) * (P.r + 12);
  if (dx * dx + dy * dy < rr2) { this.overlay = 'pause'; return; }
  if (this.selected) {
    c = layout.hitCell(this.L.mine, x, y, this.battle.map);
    if (c >= 0 && !(this.selected.from === 2 && c === this.selected.idx)) this.tryPlace(this.selected.from, this.selected.idx, c);
    this.selected = null;
  }
};

Game.prototype.tryPlace = function (from, idx, c) {
  var tg = hints.targets(this.battle, { from: from, idx: idx });
  if (!tg || (!tg.soft[c] && !tg.gold[c])) { this.toast(this.rejectText(from, idx, c)); return; }
  if (from === 2) this.battle.addCommand(1, { t: 'move', f: idx, c: c });
  else this.battle.addCommand(1, { t: 'place', src: from, h: idx, c: c });
};

// 为什么放不了：在手指松开的那一刻就告诉玩家，不用等命令生效
Game.prototype.rejectText = function (from, idx, c) {
  var B = this.battle.boards[1];
  var item = from === 2 ? B.cellUnit[idx] : from === 1 ? B.tray[idx] : B.hand[idx];
  if (!item) return '';
  if (item.kind === 'shovel') return '铲子只能用在锁着的格子上';
  if (B.cells[c] === 2) return '路线上不能放字';
  if (B.cells[c] === 0) return '这个格子还锁着，要用铲子打开';
  if (B.cellUnit[c]) return '这里已经有字了：一样的字才能合在一起';
  return '这里放不了';
};

// 命令生效时才发现失败（很少见）用的简短提示
Game.prototype.reasonText = function (cmd, reason) {
  if (reason === 'gold') return '馒头不够';
  if (reason === 'none') return '这里已经空了';
  return '这里放不了';
};

Game.prototype.doSummon = function () {
  var B = this.battle.boards[1], cost = B.summonCost();
  if (this.battle.ended) return;
  if (B.gold < cost) { this.toast('馒头不够：征兵要 ' + cost + ' 个，现在只有 ' + B.gold + ' 个'); return; }
  this.selected = null;                       // 征兵会换掉整个备选栏
  this.battle.addCommand(1, { t: 'summon' });
};

// ---------- 按钮层 ----------
Game.prototype.tap = function (x, y) {
  var bs = this.buttons, i;
  for (i = 0; i < bs.length; i++) {
    if (layout.hitRect(bs[i], x, y)) { this.action(bs[i].id); return; }
  }
};

Game.prototype.action = function (id) {
  if (id === 'start' || id === 'restart') this.startMatch();
  else if (id === 'diff:easy' || id === 'diff:normal') { this.data.difficulty = id.slice(5); save.save(this.p, this.data); }
  else if (id === 'help') { this.helpBack = this.overlay; this.overlay = 'help'; }
  else if (id === 'closeHelp') {
    this.overlay = this.helpBack;
    // 开局先看说明的：关掉说明时重新提示一次，横幅刚才在说明底下已经播完了
    if (this.overlay === 'none' && this.battle && this.battle.tick === 0) this.showBanner('敌人 ' + Math.round(cfg.enemies.WAVES.firstWaveDelayTicks * cfg.eco.tickMs / 1000) + ' 秒后来袭，先布好阵');
  }
  else if (id === 'resume') { this.overlay = 'none'; this.last = this.p.now(); }
  else if (id === 'home') this.goHome();
};

module.exports = { Game: Game };
