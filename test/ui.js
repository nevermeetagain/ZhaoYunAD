'use strict';
// 界面层的自动冒烟测试：用假的画布和假的触屏，把"开机 → 主页 → 开局 → 征兵 → 拖字上阵 → 暂停 → 打完 → 结算 → 再来一局"
// 整个流程走一遍，确认不报错、状态对得上。画得好不好看这里管不了，要靠眼睛看截图。
var boot = require('../minigame/src/main.js').boot;
var cfg = require('../minigame/src/config/index.js');

// ---- 假的画布：所有绘制动作都是空操作，只记录调用了多少次 ----
var drawCalls = 0;
function StubCtx() {}
['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'fill', 'stroke', 'clip',
  'fillRect', 'strokeRect', 'drawImage', 'fillText', 'strokeText', 'setLineDash', 'translate', 'rotate', 'setTransform', 'clearRect'
].forEach(function (name) { StubCtx.prototype[name] = function () { drawCalls++; }; });
StubCtx.prototype.measureText = function (s) { return { width: String(s).length * 12 }; };

// ---- 假的平台：和微信 / 网页适配层的接口一样 ----
function Platform() {
  this.h = {};
  this.store = {};
  this.t = 1000;
  this.frameCb = null;
  this.dbg = null;
}
Platform.prototype.createCanvas = function () { return { width: 0, height: 0, getContext: function () { return new StubCtx(); } }; };
Platform.prototype.stage = function () { return { width: 390, height: 844, pixelRatio: 3, safeTop: 47, safeBottom: 34, platform: 'stub', benchmarkLevel: 50 }; };
Platform.prototype.now = function () { return this.t; };
Platform.prototype.requestFrame = function (cb) { this.frameCb = cb; };
Platform.prototype.onTouchStart = function (cb) { this.h.down = cb; };
Platform.prototype.onTouchMove = function (cb) { this.h.move = cb; };
Platform.prototype.onTouchEnd = function (cb) { this.h.up = cb; };
Platform.prototype.onTouchCancel = function (cb) { this.h.cancel = cb; };
Platform.prototype.onShow = function (cb) { this.h.show = cb; };
Platform.prototype.onHide = function (cb) { this.h.hide = cb; };
Platform.prototype.onResize = function (cb) { this.h.resize = cb; };
Platform.prototype.storageGet = function (k) { return this.store[k] || null; };
Platform.prototype.storageSet = function (k, v) { this.store[k] = v; return true; };
Platform.prototype.vibrate = function () { this.vibrated = (this.vibrated || 0) + 1; };
Platform.prototype.setupShare = function () {};
Platform.prototype.debugOptions = function () { return this.dbg; };

// 按每帧 16 毫秒往前跑
Platform.prototype.run = function (ms) {
  var n = Math.round(ms / 16), i, cb;
  for (i = 0; i < n; i++) { this.t += 16; cb = this.frameCb; this.frameCb = null; if (cb) cb(); }
};
// 设计坐标（750 宽）换算成屏幕坐标再点下去
Platform.prototype.touch = function (type, x, y) {
  var cb = this.h[type];
  if (cb) cb([{ x: x * 390 / 750, y: y * 390 / 750, id: 1 }]);
};

var passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  通过  ' + name); }
  else { failed++; console.log('  失败  ' + name + (detail !== undefined ? '  → 实际是 ' + JSON.stringify(detail) : '')); }
}
function center(r) { return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }
// 点一个按钮。先跑两帧，保证按钮列表是最新画面的（真机上画面一直在刷新，这里要手动跑）
function tapButton(p, game, id) {
  p.run(32);
  var bs = game.buttons, i;
  for (i = 0; i < bs.length; i++) if (bs[i].id === id) { var c = center(bs[i]); p.touch('down', c.x, c.y); p.touch('up', c.x, c.y); return true; }
  return false;
}
function drag(p, game, from, to) {
  p.touch('down', from.x, from.y);
  p.touch('move', (from.x + to.x) / 2, (from.y + to.y) / 2 - 14);
  p.touch('move', to.x, to.y);
  p.touch('up', to.x, to.y);
}
function cellCenter(game, c) {
  var r = game.L.mine, cols = game.battle.map.cols;
  return { x: r.x + (c % cols + 0.5) * r.cell, y: r.y + (Math.floor(c / cols) + 0.5) * r.cell };
}

// 备选栏里第一个"兵种字"的下标
function firstTroop(B) {
  for (var i = 0; i < B.hand.length; i++) if (B.hand[i] && B.hand[i].kind === 'troop') return i;
  return -1;
}
function unitsOnBoard(B) { return B.cellUnit.filter(function (u) { return !!u; }).length; }

console.log('=== 界面流程测试 ===');
var p = new Platform();
var game = boot(p);
p.run(200);

console.log('[主页]');
check('开机停在主页', game.screen === 'home' && game.overlay === 'home', [game.screen, game.overlay]);
check('主页有开始 / 玩法说明 / 两档难度按钮', ['start', 'help', 'diff:easy', 'diff:normal'].every(function (id) { return game.buttons.some(function (b) { return b.id === id; }); }), game.buttons.map(function (b) { return b.id; }));
check('每帧都在画东西', drawCalls > 50, drawCalls);
check('默认难度是简单', game.data.difficulty === 'easy', game.data.difficulty);
tapButton(p, game, 'diff:normal');
check('能切到普通难度并保存', game.data.difficulty === 'normal' && JSON.parse(p.store.zyad_save).difficulty === 'normal', game.data.difficulty);
tapButton(p, game, 'diff:easy');
tapButton(p, game, 'help');
p.run(100);
check('打开玩法说明', game.overlay === 'help', game.overlay);
check('玩法说明只有"知道了"一个按钮', game.buttons.length === 1 && game.buttons[0].id === 'closeHelp', game.buttons.map(function (b) { return b.id; }));
tapButton(p, game, 'closeHelp');
check('关掉后回到主页', game.overlay === 'home', game.overlay);

console.log('[开局]');
var L = game.L;
check('棋盘没有超出屏幕', L.mine.y + L.mine.h < L.summon.y && L.summon.y + L.summon.h < L.H && L.opp.y > L.safeTop, { opp: L.opp.y, mineBottom: L.mine.y + L.mine.h, hud: L.summon.y, H: L.H });
check('两侧信息栏没有压住棋盘', L.left.x + L.left.w <= L.mine.x && L.right.x >= L.mine.x + L.mine.w, { l: L.left.x + L.left.w, mx: L.mine.x, r: L.right.x, mr: L.mine.x + L.mine.w });
tapButton(p, game, 'start');
check('第一次开局先弹玩法说明，并且没开始计时', game.screen === 'battle' && game.overlay === 'help' && game.battle.tick === 0, [game.screen, game.overlay, game.battle.tick]);
p.run(500);
check('看说明的时候对局不走', game.battle.tick === 0, game.battle.tick);
tapButton(p, game, 'closeHelp');
check('关掉说明后开始计时', game.overlay === 'none', game.overlay);
p.run(1000);
check('过了 1 秒大约推进 20 帧', game.battle.tick >= 19 && game.battle.tick <= 21, game.battle.tick);
check('玩家这边由真人控制（电脑不代打）', game.battle.controllers[1] === null, game.battle.controllers[1]);
check('对手是电脑', !!game.battle.controllers[0] && game.battle.controllers[0].difficulty === 'easy', game.battle.controllers[0]);

console.log('[征兵与上阵]');
var B = game.battle.boards[1], g0 = B.gold, sc = center(L.summon);
tapButton(p, game, 'diff:easy');
p.touch('down', sc.x, sc.y); p.touch('up', sc.x, sc.y);
p.run(200);
check('点征兵：扣 5 馒头、备选栏抽满', B.gold === g0 - 5 && B.hand.every(function (it) { return !!it; }), { gold: B.gold, hand: B.hand.map(function (it) { return it && it.kind; }) });
check('真人下的命令被记进回放', game.battle.log.length === 1 && game.battle.log[0][2].t === 'summon', game.battle.log);

var h = firstTroop(B), before = unitsOnBoard(B);
var hc = center(L.hand[h]);
var free = -1;
(function () { for (var c = 0; c < B.cells.length; c++) if (B.cells[c] === 1 && !B.cellUnit[c]) { free = c; break; } })();
drag(p, game, hc, cellCenter(game, free));
p.run(200);
check('把兵种字拖到空格子：上阵了', unitsOnBoard(B) === before + 1 && !!B.cellUnit[free] && !B.hand[h], { free: free, unit: B.cellUnit[free] && B.cellUnit[free].type, hand: B.hand[h] });

var h2 = firstTroop(B);
if (h2 >= 0) {
  // 拖到锁着的格子：应该被拦下并提示
  var locked = -1;
  (function () { for (var c = 0; c < B.cells.length; c++) if (B.cells[c] === 0) { locked = c; break; } })();
  var hc2 = center(L.hand[h2]), cc = cellCenter(game, locked), n0 = game.battle.log.length;
  drag(p, game, hc2, cc);
  check('拖到锁着的格子：不放，并说明原因', game.battle.log.length === n0 && /锁/.test(game.toastMsg), { log: game.battle.log.length, toast: game.toastMsg });
  // 拖到已有单位的格子（不同兵种）
  var other = -1;
  (function () { for (var c = 0; c < B.cells.length; c++) if (B.cellUnit[c] && !(B.cellUnit[c].kind === 'troop' && B.cellUnit[c].type === B.hand[h2].type && B.cellUnit[c].level === 1)) { other = c; break; } })();
  var oc = cellCenter(game, other);
  drag(p, game, hc2, oc);
  check('拖到不一样的字上：不放，并说明原因', game.battle.log.length === n0 && /已经有字/.test(game.toastMsg), { toast: game.toastMsg });
}
// 轻点选中，再点格子
var h3 = firstTroop(B), free2 = -1;
(function () { for (var c = 0; c < B.cells.length; c++) if (B.cells[c] === 1 && !B.cellUnit[c]) { free2 = c; break; } })();
if (h3 >= 0 && free2 >= 0) {
  var hc3 = center(L.hand[h3]), c2 = cellCenter(game, free2);
  p.touch('down', hc3.x, hc3.y); p.touch('up', hc3.x, hc3.y);
  check('轻点一下：字被选中，出现放置提示', game.selected && game.selected.from === 0 && game.selected.idx === h3, game.selected);
  p.touch('down', c2.x, c2.y); p.touch('up', c2.x, c2.y);
  p.run(200);
  check('再点格子：放上去了', !!B.cellUnit[free2] && game.selected === null, B.cellUnit[free2] && B.cellUnit[free2].kind);
}
// 棋盘上的字：拖到另一个字上是交换，拖到空格是移动
var ua = -1, ub = -1, emp = -1;
(function () {
  for (var c = 0; c < B.cells.length; c++) {
    if (B.cellUnit[c]) { if (ua < 0) ua = c; else if (ub < 0) ub = c; }
    else if (B.cells[c] === 1 && emp < 0) emp = c;
  }
})();
if (ua >= 0 && ub >= 0 && emp >= 0) {
  var A = B.cellUnit[ua], Bb = B.cellUnit[ub];
  drag(p, game, cellCenter(game, ua), cellCenter(game, ub));
  p.run(200);
  check('拖到另一个字上：两个交换位置（或者合成）', (B.cellUnit[ub] === A && B.cellUnit[ua] === Bb) || (B.cellUnit[ub] && B.cellUnit[ua] === null && B.cellUnit[ub].level > 1), [B.cellUnit[ua] && B.cellUnit[ua].kind, B.cellUnit[ub] && B.cellUnit[ub].kind]);
  var from = B.cellUnit[ub] === A ? ub : ua;
  drag(p, game, cellCenter(game, from), cellCenter(game, emp));
  p.run(200);
  check('拖到空格子：移动过去', B.cellUnit[emp] === A, B.cellUnit[emp] === A);
}

console.log('[暂停与切后台]');
var P = L.pause;
p.touch('down', P.x, P.y); p.touch('up', P.x, P.y);
var t0 = game.battle.tick;
p.run(600);
check('点右上角暂停：对局停住', game.overlay === 'pause' && game.battle.tick === t0, [game.overlay, game.battle.tick]);
tapButton(p, game, 'resume');
p.run(200);
check('点继续：接着走', game.overlay === 'none' && game.battle.tick > t0, [game.overlay, game.battle.tick]);
p.h.hide();
p.run(600);
check('切到后台：自动暂停', game.overlay === 'pause' && game.battle.tick > t0, game.overlay);
p.h.show();
tapButton(p, game, 'resume');
p.run(100);

console.log('[馒头不够时]');
B.gold = 0;
game.overlay = 'none';
var n1 = game.battle.log.length;
p.touch('down', sc.x, sc.y); p.touch('up', sc.x, sc.y);
check('馒头不够：不下命令并提示', game.battle.log.length === n1 && /馒头不够/.test(game.toastMsg), game.toastMsg);

console.log('[打到结束]');
B.gold = 12;
var guard = 0;
while (!game.result && guard++ < 40000) p.run(16);
check('这局会自己打完（玩家不出手，电脑赢）', !!game.result && game.result.winner === 0, game.result);
check('出过手所以有回放记录', game.battle.log.length >= 2, game.battle.log.length);
check('结算先不马上弹，稍等一下才弹', game.overlay === 'none', game.overlay);
p.run(2000);
check('弹出结算', game.overlay === 'result' && game.buttons.some(function (b) { return b.id === 'restart'; }), game.overlay);
check('战绩已记录：玩过、没赢、最远波次', game.data.plays === 1 && game.data.wins === 0 && game.data.bestWave >= 1, game.data);

console.log('[再来一局 / 回主页]');
tapButton(p, game, 'restart');
check('再来一局：重新开始，不再弹玩法说明', game.overlay === 'none' && game.battle.tick === 0 && !game.result && game.data.plays === 2, [game.overlay, game.battle.tick, game.data.plays]);
p.run(500);
P = game.L.pause;
p.touch('down', P.x, P.y); p.touch('up', P.x, P.y);
p.run(100);
tapButton(p, game, 'help');
check('暂停里能打开玩法说明', game.overlay === 'help', game.overlay);
tapButton(p, game, 'closeHelp');
check('关掉后回到暂停层', game.overlay === 'pause', game.overlay);
tapButton(p, game, 'home');
check('回到主页，战绩显示在主页上', game.screen === 'home' && game.overlay === 'home' && game.data.plays === 2, [game.screen, game.overlay]);

console.log('[三张地图 + 跳帧 + 电脑代打]');
['changban', 'chibi', 'julu'].forEach(function (id) {
  p.dbg = { map: id, seed: 77, fast: 1100, auto: 1 };      // 跳到第 55 秒，双方都由电脑打
  try {
    if (game.overlay !== 'home') tapButton(p, game, 'home');
    var started = tapButton(p, game, 'start');
    p.run(600);
    var bt = game.battle, me = bt.boards[1];
    // 敌人可能刚好这一帧全被打光了，所以"场上有敌人"或"已经杀过敌"都算
    check(id + '：从主页开局、跳帧后正常显示，敌人来过、场上也有单位', started && bt.map.id === id && !bt.ended && (me.enemies.length > 0 || me.kills > 0) && me.units.length > 0, { started: started, map: bt.map.id, ended: bt.ended, tick: bt.tick, enemies: me.enemies.length, kills: me.kills, units: me.units.length });
    check(id + '：代打时不记真人命令', bt.log.length === 0, bt.log.length);
    guard = 0;
    while (!game.result && guard++ < 40000) p.run(16);
    p.run(2000);
    check(id + '：能一路打到结算', game.overlay === 'result', [game.overlay, game.result]);
  } catch (e) {
    check(id + '：不报错', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  }
});
p.dbg = null;

console.log('[存档]');
var p2 = new Platform();
p2.store.zyad_save = p.store.zyad_save;
var game2 = boot(p2);
check('重新打开后难度和战绩还在', game2.data.plays === 5 && game2.data.seenHelp === true, game2.data);
var p3 = new Platform();
p3.store.zyad_save = '{"v":99,"difficulty":"normal"}';
check('存档版本对不上：回到默认值，不崩溃', boot(p3).data.difficulty === 'easy');
var p4 = new Platform();
p4.store.zyad_save = 'not json {{{';
check('存档损坏：回到默认值，不崩溃', boot(p4).data.plays === 0);

console.log((failed ? '有 ' + failed + ' 条失败' : '全部通过') + '（' + passed + ' 条通过，' + failed + ' 条失败）');
process.exit(failed ? 1 : 0);
