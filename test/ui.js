'use strict';
// 界面层的自动冒烟测试：用假画布和假触屏，把"开机 → 主页 → 各页面 → 开局 → 征兵 → 拖卡上阵 → 拼武将
// → 暂停 → 打完 → 结算 → 回主页"走一遍，确认不报错、状态对得上。画得好不好看要靠眼睛看截图。
var boot = require('../minigame/src/main.js').boot;
var layout = require('../minigame/src/render/layout.js');
var cfg = require('../minigame/src/config/index.js');
var meta = require('../minigame/src/meta.js');

var drawCalls = 0;
function StubCtx() {}
['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'arc', 'arcTo', 'closePath', 'fill', 'stroke', 'clip',
  'fillRect', 'strokeRect', 'drawImage', 'fillText', 'strokeText', 'setLineDash', 'translate', 'rotate', 'scale',
  'setTransform', 'clearRect', 'bezierCurveTo', 'quadraticCurveTo', 'ellipse'
].forEach(function (name) { StubCtx.prototype[name] = function () { drawCalls++; }; });
StubCtx.prototype.measureText = function (s) { return { width: String(s).length * 12 }; };
StubCtx.prototype.createLinearGradient = function () { return { addColorStop: function () {} }; };
StubCtx.prototype.createRadialGradient = function () { return { addColorStop: function () {} }; };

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
Platform.prototype.share = function () { return true; };
Platform.prototype.copyText = function () { return true; };
Platform.prototype.debugOptions = function () { return this.dbg; };
Platform.prototype.run = function (ms) {
  var n = Math.round(ms / 16), i, cb;
  for (i = 0; i < n; i++) { this.t += 16; cb = this.frameCb; this.frameCb = null; if (cb) cb(); }
};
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
function tapButton(p, game, id) {
  p.run(32);
  var bs = game.buttons, i;
  for (i = 0; i < bs.length; i++) if (bs[i].id === id) {
    var c = bs[i].r !== undefined ? { x: bs[i].x, y: bs[i].y } : center(bs[i]);
    p.touch('down', c.x, c.y); p.touch('up', c.x, c.y); return true;
  }
  return false;
}
function drag(p, from, to) {
  p.touch('down', from.x, from.y);
  p.touch('move', (from.x + to.x) / 2, (from.y + to.y) / 2 - 14);
  p.touch('move', to.x, to.y);
  p.touch('up', to.x, to.y);
}
function cellCenter(L, c) {
  var r = L.board;
  return { x: r.x + (c % 8 + 0.5) * r.cell, y: r.y + (Math.floor(c / 8) + 0.5) * r.cell };
}
function findFree(B) { var f = B.freeCells(); return f.length ? f[0] : -1; }
function pairFree(B) {
  var free = B.freeCells(), i;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 8 < 7) return free[i];
  return -1;
}

console.log('=== 界面流程测试 ===');
var p = new Platform();
var game = boot(p);
p.run(200);

console.log('[主页]');
check('开机停在主页', game.screen === 'home' && game.overlay === null, [game.screen, game.overlay]);
// 2026-12-17 用户追问「金币呢、头像呢、公告呢」后恢复头像/刀币/公告：首页入口 = 头像、公告、设置齿轮、体力加号、开始游戏、排行榜、武器背包
check('主页入口有 头像/公告/开始/武将配置/排行榜/设置/体力加号/桃园结义/技能（按原版取消天赋树，无天赋入口）',
  ['avatar', 'notice', 'start', 'weapons', 'rank', 'settings', 'stamina', 'taoyuan', 'skills'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }) && !game.buttons.some(function (b) { return b.id === 'talents'; }), game.buttons.map(function (b) { return b.id; }));
check('按原版取消天赋树：首页无天赋入口；排行榜/武将配置两枚 logo 同重心线、开始/技能/桃园三按钮同重心', function () {
  var st = game.buttons.filter(function (b) { return b.id === 'start'; })[0];
  var sk = game.buttons.filter(function (b) { return b.id === 'skills'; })[0];
  var ty = game.buttons.filter(function (b) { return b.id === 'taoyuan'; })[0];
  var G = game.L.homeGeom;
  if (!st || !sk || !ty || !G) return false;
  var cys = function (b) { return b.y + b.h / 2; };
  return !game.buttons.some(function (b) { return b.id === 'talents'; }) &&
    Math.abs(G.rank.cy - G.bag.cy) < 2 &&
    Math.abs(cys(st) - cys(sk)) < 2 && Math.abs(cys(st) - cys(ty)) < 2;
}(), game.buttons.filter(function (b) { return /taoyuan|weapons|rank|talents|skills|start/.test(b.id); }));
check('主页桃园结义入口在背包上方、与技能左右对称、不压开始按钮/背包/排行榜', function () {
  var ty = game.buttons.filter(function (b) { return b.id === 'taoyuan'; })[0];
  var bg = game.buttons.filter(function (b) { return b.id === 'weapons'; })[0];
  var rk = game.buttons.filter(function (b) { return b.id === 'rank'; })[0];
  var sk = game.buttons.filter(function (b) { return b.id === 'skills'; })[0];
  var st = game.buttons.filter(function (b) { return b.id === 'start'; })[0];
  if (!ty || !bg || !rk || !sk || !st) return false;
  var overlap = function (a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; };
  return ty.y + ty.h <= bg.y && !overlap(ty, rk) && !overlap(ty, st) && !overlap(sk, st) &&
    Math.abs((sk.x + sk.w / 2) + (ty.x + ty.w / 2) - 750) < 0.01 &&
    ty.x >= 0 && ty.x + ty.w <= 750;
}(), game.buttons.filter(function (b) { return /taoyuan|weapons|rank|skills|start/.test(b.id); }));
check('画布一直在画东西', drawCalls > 50, drawCalls);
var homePlain = (game.homeText || '').replace(/\|/g, '');
check('主页有"赵云与阿斗"和"开始游戏"，没有电脑/AI/难度字样', /赵云与阿斗/.test(homePlain) && /开始游戏/.test(homePlain) && !/电脑|人机|难度|AI/.test(homePlain), game.homeText);
check('主页文字有段位/武将配置/排行榜/公告/桃园结义，没有天赋序列/暂未开放',
  /武将配置/.test(homePlain) && /排行榜/.test(homePlain) && /公告/.test(homePlain) && /桃园结义/.test(homePlain) &&
  !/天赋序列/.test(homePlain) && !/暂未开放/.test(homePlain), game.homeText);

console.log('[布局]');
[[1623, 81, 59], [1334, 0, 0], [1000, 0, 0]].forEach(function (s) {
  var L = layout.compute(s[0], s[1], s[2]), b = L.board;
  check('屏幕高 ' + s[0] + '：棋盘 8 列 × 10 行、整块在屏内、没有框外通道',
    b.w === b.cell * 8 && b.h === b.cell * 10 && b.x >= 0 && b.x + b.w <= L.W && b.lane === undefined && b.y >= L.topBar.y + L.topBar.h && b.y + b.h <= L.benchY && b.cell >= 40,
    { cell: b.cell, x: b.x, y: b.y, w: b.w, h: b.h, lane: b.lane });
  // 内嵌路径（37 文档）：路径角标在棋盘格子内部；屏幕偏矮时棋盘等比缩小、水平居中
  check('屏幕高 ' + s[0] + '：棋盘水平居中且不出屏（偏矮的屏不硬撑满宽）',
    Math.abs(b.x - (L.W - b.x - b.w)) <= 1 && b.x >= 0 && b.x + b.w <= L.W, { cell: b.cell, x: b.x, right: L.W - (b.x + b.w) });
  check('屏幕高 ' + s[0] + '：征兵栏 5 格、行动按钮都在屏内', L.hand.length === 5 && L.hand[4].x + L.hand[4].w <= L.W && L.summon.y + L.summon.h <= L.H, L.summon);
  check('屏幕高 ' + s[0] + '：操作区贴屏幕底边、征兵钮够宽（33 文档事实 1/2）',
    L.H - L.safeBottom - (L.summon.y + L.summon.h) <= Math.round(s[0] * 0.05) + 2 && L.summon.w >= Math.round(L.W * 0.42) && L.summon.h >= Math.max(64, Math.round(s[0] * 0.07)),
    { gapBottom: L.H - L.safeBottom - (L.summon.y + L.summon.h), w: L.summon.w, h: L.summon.h });
});
// 巨鹿分界石脊（8 列版）：左低右高，第 4 列处上折两行（37 文档）
var jd = cfg.MAPS.julu.divider;
check('巨鹿分界折线左低右高、在第 4 列上折两行',
  jd.length === 4 && jd[0][1] === 6 && jd[1][1] === 6 && jd[1][0] === 4 && jd[2][1] === 4 && jd[3][1] === 4,
  jd);

console.log('[局外页面]');
// 天赋序列暂不开放（需求第 9 条）：只保留首页按钮，不在这里进页；天赋页流程在下方「第二版开关打开」段测
['weapons', 'rank', 'settings', 'taoyuan'].forEach(function (page) {
  check('能打开 ' + page, tapButton(p, game, page) && game.screen === page, { screen: game.screen });
  p.run(32);
  check(page + ' 页面画出了内容、有返回按钮', game.buttons.some(function (b) { return b.id === 'back'; }), game.buttons.map(function (b) { return b.id; }).slice(0, 12));
  tapButton(p, game, 'back');
  p.run(32);
  check(page + ' 返回主页', game.screen === 'home', game.screen);
});
// 公告页已从首页恢复入口；这里补测直接切屏也能画、能返回
['notice'].forEach(function (page) {
  game.screen = page; game.overlay = null;
  p.run(32);
  check(page + ' 页面能画出并有返回按钮', game.buttons.some(function (b) { return b.id === 'back'; }), game.buttons.map(function (b) { return b.id; }).slice(0, 12));
  tapButton(p, game, 'back');
  p.run(32);
  check(page + ' 返回到主页', game.screen === 'home', game.screen);
});

console.log('[桃园结义玩法]');
tapButton(p, game, 'taoyuan');
p.run(32);
var tyText = (game.visibleText || '').replace(/\|/g, ' ');
check('桃园：三条规则/分享按钮/十二技能名牌齐全',
  game.screen === 'taoyuan' && /好友上线每日/.test(tyText) && /前2名好友生效/.test(tyText) &&
  /我兄弟呢/.test(tyText) && game.buttons.filter(function (b) { return /^taoyuan:card:/.test(b.id); }).length === 12,
  { screen: game.screen, cards: game.buttons.filter(function (b) { return /^taoyuan:card:/.test(b.id); }).length });
tapButton(p, game, 'taoyuan:card:0');
p.run(32);
check('点技能名牌给出可读反馈', /有福同享/.test(game.toastMsg || ''), game.toastMsg);
tapButton(p, game, 'share');
p.run(32);
check('我兄弟呢按钮走分享流程', /分享/.test(game.toastMsg || ''), game.toastMsg);
tapButton(p, game, 'back');
p.run(32);
check('桃园返回主页', game.screen === 'home', game.screen);

console.log('[二级界面文案与控件]');
function screenText(page, setup) {
  game.screen = page; game.overlay = null;
  if (setup) setup();
  p.run(32);
  return (game.visibleText || '').replace(/\|/g, ' ');
}
var nt = screenText('notice');
check('公告：四条文案准确（20 将段位解锁、补给共用、签到与体力暂存、匹配口径），且面板内无本地复刻说明',
  /桃园结义/.test(nt) && /约战/.test(nt) && /初始 12 名武将/.test(nt) &&
  /20 个武将碎片兑换/.test(nt) && /新解锁\s*只进候补/.test(nt) && /字池 12~15/.test(nt) &&
  /每局结束得 1 次补给机会/.test(nt) && /固定 1 级、每天 0 点清空/.test(nt) &&
  /取消购买保留机会/.test(nt) && /取消不替换才\s*消耗机会/.test(nt) &&
  /每日签到/.test(nt) && /暂存上限 30/.test(nt) && /匹配实力相近的对手/.test(nt) &&
  /已阅/.test(nt) && !/19 名武将全部默认解锁/.test(nt) && !/已上线/.test(nt) &&
  !/击杀对应boss/.test(nt) && !/本地复刻说明/.test(nt) && !/没有真人|对面是电脑|镜像/.test(nt), nt.slice(0, 340));
var st = screenText('settings');
check('设置：勾选/音乐/音效/uid/复制齐全', /显示伤害数字/.test(st) && /流畅模式/.test(st) && /低配手机建议开启/.test(st) && /音乐/.test(st) && /音效/.test(st) && /uid/.test(st) && /复制/.test(st), st.slice(0, 200));
check('设置：两条滑条按钮存在', ['musicSlide', 'soundSlide'].every(function (id) { return game.buttons.some(function (b) { return b.id === id; }); }), game.buttons.map(function (b) { return b.id; }));
var vt = screenText('stamina');
check('体力：获取体力/体力状态/看视频与刀币购买入口齐全',
  /获取体力/.test(vt) && /(体力充沛|体力未满|暂存已满)/.test(vt) && /看视频/.test(vt) &&
  /刀币 30 买 \+5/.test(vt) && /暂存上限 30/.test(vt), vt.slice(0, 220));
check('体力：只有看视频/刀币购买两按钮（D7 取消分享补体力）',
  ['back', 'buyStamina', 'staminaVideo'].every(function (id) { return game.buttons.some(function (b) { return b.id === id; }); }) &&
  !game.buttons.some(function (b) { return b.id === 'staminaShare'; }), game.buttons.map(function (b) { return b.id; }));
var rt = screenText('rank', function () { game.rankTab = 'total'; });
check('排行榜：牌坊标题/两tab/俸禄小钮/本机真实战绩标注齐全（无假玩家）',
  /排行榜/.test(rt) && /省榜/.test(rt) && /总榜/.test(rt) && /俸/.test(rt) && /士兵 1-1/.test(rt) && /本机真实战绩/.test(rt) && /未联网/.test(rt) && !/一页风云散/.test(rt), rt.slice(0, 200));
var wt = screenText('weapons', function () { game.data.newWeapons = []; });
check('武将配置：标题/基础兵种/我的武将/回收齐全',
  /武将配置/.test(wt) && /基础兵种/.test(wt) && /我的武将/.test(wt) && /一键回收/.test(wt) &&
  /刀兵/.test(wt) && /锤兵/.test(wt) && /矛兵/.test(wt) && !/武器装备|武器背包/.test(wt), wt.slice(0, 200));
game.screen = 'home'; game.overlay = null; p.run(32);

console.log('[武器背包]');
tapButton(p, game, 'weapons');
p.run(32);
check('武器格按实例画出来', game.buttons.filter(function (b) { return /^w:\d+$/.test(b.id); }).length >= 6, game.buttons.map(function (b) { return b.id; }));
check('我的武将 20 格（D1 张翼补入基础 12、总名单 20 将）', game.buttons.filter(function (b) { return /^hero:/.test(b.id); }).length === 20);
check('基础兵种 7 格（刀弓枪锤矛骑弩）且独占第一行（在武将格上方）', function () {
  var tb = game.buttons.filter(function (b) { return b.id.indexOf('troop:') === 0; });
  var hb = game.buttons.filter(function (b) { return b.id.indexOf('hero:') === 0; });
  if (tb.length !== 7 || !hb.length) return false;
  var maxT = 0, minH = 1e9, i;
  for (i = 0; i < tb.length; i++) maxT = Math.max(maxT, tb[i].y + tb[i].h);
  for (i = 0; i < hb.length; i++) minH = Math.min(minH, hb[i].y);
  return ['dao', 'gong', 'qiang', 'chui', 'mao', 'qi', 'nu'].every(function (t) {
    return tb.some(function (b) { return b.id === 'troop:' + t; });
  }) && maxT <= minH;
}(), game.buttons.filter(function (b) { return /^troop:|^hero:/.test(b.id); }).map(function (b) { return b.id; }));
// 独孤九剑（剑类）拖给基础兵种刀兵：拖动时适用目标高亮（可装备角标），松手完成装备
game.data.weapons.w993 = { d: 'dugu', q: 'gold' };
game.data.weapons.w994 = { d: 'dugu', q: 'gold' };
p.run(32);
var duguStack = -1, duguBtn = null, troopDaoBtn = null, kk2;
for (kk2 = 0; kk2 < game.weaponStacks().length; kk2++) if (game.weaponStacks()[kk2].d === 'dugu') { duguStack = kk2; break; }
p.run(32);
for (kk2 = 0; kk2 < game.buttons.length; kk2++) {
  if (game.buttons[kk2].id === 'w:' + duguStack) duguBtn = game.buttons[kk2];
  if (game.buttons[kk2].id === 'troop:dao') troopDaoBtn = game.buttons[kk2];
}
check('独孤九剑标签与刀兵格都在', !!duguBtn && !!troopDaoBtn, { stack: duguStack, w: !!duguBtn, troop: !!troopDaoBtn });
if (duguBtn && troopDaoBtn) {
  var dgc = center(duguBtn), tdc = center(troopDaoBtn);
  p.touch('down', dgc.x, dgc.y);
  p.touch('move', (dgc.x + tdc.x) / 2, (dgc.y + tdc.y) / 2);
  p.touch('move', tdc.x, tdc.y);
  p.run(32);
  check('拖动独孤九剑时适用目标高亮（可装备角标）', /可装备/.test(game.visibleText || '') && !!game.metaDrag && game.metaDrag.moved,
    (game.visibleText || '').slice(-80));
  p.touch('up', tdc.x, tdc.y);
  p.run(32);
  var eqTroop = game.data.equipped['troop:dao'];
  check('独孤九剑能拖给基础兵种刀兵并完成装备', !!eqTroop && game.data.weapons[eqTroop] && game.data.weapons[eqTroop].d === 'dugu',
    { equipped: eqTroop, toast: game.toastMsg });
  check('基础兵种格显示已装备武器名', /独孤九剑/.test(game.visibleText || ''), (game.visibleText || '').slice(-120));
}
tapButton(p, game, 'w:0');
p.run(32);
check('点武器打开详情', game.overlay === 'detail', game.overlay);
check('详情页按原版：有关闭大叉、没有装备按钮',
  game.buttons.some(function (b) { return b.id === 'closeDetail'; }) &&
  !game.buttons.some(function (b) { return b.id === 'equip'; }), game.buttons.map(function (b) { return b.id; }));
check('详情页提示拖放装备', /拖到对应武将/.test(game.visibleText), game.visibleText.slice(-80));
tapButton(p, game, 'closeDetail');
p.run(32);
check('详情大叉能关闭且不误触底层武器签', game.overlay === null, game.overlay);

// 拖放装备（原版核心玩法）：找一件龙胆亮银枪实例，拖到赵云身上。
game.data.weapons.w991 = { d: 'longdan', q: 'gold' };
game.data.weapons.w992 = { d: 'longdan', q: 'gold' };
game.data.heroUnlocked.zhaoyun = true;
delete game.data.equipped.zhaoyun;
p.run(32);
var stackList = game.weaponStacks(), dragIdx = -1, si;
for (si = 0; si < stackList.length; si++) if (stackList[si].d === 'longdan') { dragIdx = si; break; }
check('同名武器聚合成栈并带数量', dragIdx >= 0 && game.weaponStacks()[dragIdx].count >= 2,
  dragIdx >= 0 ? { d: stackList[dragIdx].d, count: stackList[dragIdx].count } : dragIdx);
var wbtn = null, hbtn = null, hb, wb;
for (si = 0; si < game.buttons.length; si++) {
  wb = game.buttons[si]; hb = game.buttons[si];
  if (wb.id === 'w:' + dragIdx) wbtn = wb;
  if (hb.id === 'hero:zhaoyun') hbtn = hb;
}
check('拖动源与目标按钮都在', !!wbtn && !!hbtn, { w: !!wbtn, h: !!hbtn });
if (wbtn && hbtn) {
  drag(p, center(wbtn), center(hbtn));
  p.run(32);
  check('拖武器到对应武将完成装备', !!game.data.equipped.zhaoyun,
    { equipped: game.data.equipped.zhaoyun, stack: stackList[dragIdx].ids });
  check('装备实例来自被拖的那把武器', stackList[dragIdx].ids.indexOf(game.data.equipped.zhaoyun) >= 0,
    game.data.equipped.zhaoyun);
  // 错误目标：同样是拖放，拖到武器类型不符的张飞应被拒绝
  var beforeZhang = game.data.equipped.zhangfei || '';
  p.run(32);
  var wbtn2 = null, zbtn = null;
  for (si = 0; si < game.buttons.length; si++) {
    if (game.buttons[si].id === 'w:' + dragIdx) wbtn2 = game.buttons[si];
    if (game.buttons[si].id === 'hero:zhangfei') zbtn = game.buttons[si];
  }
  if (wbtn2 && zbtn) {
    drag(p, center(wbtn2), center(zbtn));
    p.run(32);
    check('拖到不匹配的武将不改变装备', (game.data.equipped.zhangfei || '') === beforeZhang && /专属/.test(game.toastMsg || ''),
      { before: beforeZhang, after: game.data.equipped.zhangfei, toast: game.toastMsg });
  }
  // 未解锁武将：貂蝉仍显示碎片状态，拖上去应提示且数据不变
  p.run(32);
  var wbtn3 = null, dbtn = null;
  for (si = 0; si < game.buttons.length; si++) {
    if (game.buttons[si].id === 'w:' + dragIdx) wbtn3 = game.buttons[si];
    if (game.buttons[si].id === 'hero:diaochan') dbtn = game.buttons[si];
  }
  if (wbtn3 && dbtn) {
    drag(p, center(wbtn3), center(dbtn));
    p.run(32);
    check('未解锁武将拒绝装备并给出原因', !game.data.equipped.diaochan && /碎片/.test(game.toastMsg || ''),
      { diaochan: game.data.equipped.diaochan, toast: game.toastMsg });
  }
}
// 点武将：打开武将详情，能一键装备
tapButton(p, game, 'hero:zhaoyun');
p.run(32);
check('点武将打开详情并有一键装备', game.overlay === 'heroDetail' && game.buttons.some(function (b) { return b.id === 'equipHeroWeapon'; }));
(function () {
  var hd = (game.visibleText || '').replace(/\|/g, ' ');
  check('2026-12-27 武将详情：等级/攻击力/攻速同一行、不写射程、主动技能带当前伤害、武器效果按实际生效写',
    /等级 1\/5　攻击力 10\.00　攻速 [0-9]+\.[0-9][0-9]/.test(hd) && !/射程/.test(hd) && !/原版原文/.test(hd) && !/工作默认/.test(hd) &&
    /主动技能「七进七出」/.test(hd) && /每 8 次普攻触发/.test(hd) && /每段 [0-9]+ 伤害/.test(hd) && /武器效果/.test(hd) &&
    /专属武器：龙胆亮银枪（枪系 · 攻击力 10/.test(hd) && /每击杀 6 名敌人触发「枪出如龙」/.test(hd), hd.slice(-360));
})();
// D2：图鉴已收录不等于实战资格；先测 0 星锁定详情，再升 30 星测解锁后的默认武器详情
game.data.heroUnlocked.zhanghe = true;
game.metaHero = 'zhanghe'; game.overlay = 'heroDetail'; p.run(32);
(function () {
  var hd = (game.visibleText || '').replace(/\|/g, ' ');
  check('张郃 0 星图鉴已收录但实战资格未达成：只显示门槛与“李典专属”不出现',
    /图鉴已收录 · 实战资格未达成/.test(hd) && /星数门槛：30 星解锁/.test(hd) &&
    !/默认武器：梨花枪/.test(hd) && !/李典专属/.test(hd), hd.slice(-260));
})();
game.data.stars = 30;
p.run(32);
(function () {
  var hd = (game.visibleText || '').replace(/\|/g, ' ');
  var i = hd.lastIndexOf('张郃 等级 1/3'), tail = i >= 0 ? hd.slice(i) : hd;
  check('张郃武将详情：默认武器梨花枪只写基础效果，不出现“李典专属”',
    /默认武器：梨花枪（枪系 · 攻击力 6/.test(tail) && !/李典/.test(tail) && !/追踪最靠前/.test(tail) &&
    /随机打击 8 个敌人，每朵 50% 攻击力/.test(tail) && /每 5 次普攻触发/.test(tail), tail.slice(0, 420));
})();
game.data.stars = 0;
game.overlay = null; game.metaHero = 'zhaoyun'; p.run(32);
tapButton(p, game, 'equipHeroWeapon');
p.run(32);
check('一键装备后赵云仍有专属武器', !!game.data.equipped.zhaoyun, game.data.equipped.zhaoyun);
tapButton(p, game, 'closeHeroDetail');
p.run(32);
check('关闭武将详情', game.overlay === null);
// 一键回收：手动加一件没装备的武器
game.data.weapons.w999 = { d: 'qixing', q: 'green' };
var coins0 = game.data.coins;
tapButton(p, game, 'recycle');
p.run(32);
check('一键回收只回收没装备的武器并给刀币', game.data.coins > coins0 && !game.data.weapons.w999, { coins: game.data.coins, has: !!game.data.weapons.w999 });
// v0.6.26：武器页展示每种未合成武器的碎片数，可翻页；点碎片只提示不拖拽
game.data.shards = { dugu: 4, longdan: 7 };
p.run(32);
var shardBtns = game.buttons.filter(function (b) { return b.id.indexOf('shard:') === 0; });
check('武器页展示未合成武器碎片数量（n/10）',
  /武器碎片/.test(game.visibleText || '') && /4\/10/.test(game.visibleText || '') && /7\/10/.test(game.visibleText || '') &&
  shardBtns.length === 2 && shardBtns.some(function (b) { return b.id === 'shard:dugu'; }) && shardBtns.some(function (b) { return b.id === 'shard:longdan'; }),
  { text: (game.visibleText || '').slice(-180), ids: shardBtns.map(function (b) { return b.id; }) });
tapButton(p, game, 'shard:dugu');
p.run(32);
check('点碎片小签提示进度与合成规则，且不打开装备详情', /碎片 4\/10/.test(game.toastMsg || '') && game.overlay === null, { toast: game.toastMsg, overlay: game.overlay });
game.data.shards = {};
var kkSh;
for (kkSh = 0; kkSh < 12 && kkSh < cfg.units.WEAPON_ORDER.length; kkSh++) game.data.shards[cfg.units.WEAPON_ORDER[kkSh]] = (kkSh % 9) + 1;
p.run(32);
check('碎片超过 10 种时分页展示（每页 10 种 + 翻页箭头）',
  game.buttons.filter(function (b) { return b.id.indexOf('shard:') === 0; }).length === 10 &&
  game.buttons.some(function (b) { return b.id === 'shardPageNext'; }),
  game.buttons.filter(function (b) { return b.id.indexOf('shard') === 0; }).map(function (b) { return b.id; }));
tapButton(p, game, 'shardPageNext');
p.run(32);
check('碎片翻到第 2 页显示剩余种类',
  game.buttons.filter(function (b) { return b.id.indexOf('shard:') === 0; }).length === 2 &&
  game.buttons.some(function (b) { return b.id === 'shardPagePrev'; }), game.buttons.filter(function (b) { return b.id.indexOf('shard') === 0; }).map(function (b) { return b.id; }));
game.data.shards = {};
p.run(32);
tapButton(p, game, 'back');

console.log('[排行榜与俸禄]');
tapButton(p, game, 'rank');
p.run(32);
check('排行榜默认总榜、两张可见标签 + 俸禄小钮', game.rankTab === 'total' && ['tab:province', 'tab:total', 'tab:salary'].every(function (id) {
  return game.buttons.some(function (b) { return b.id === id; });
}));
tapButton(p, game, 'tab:province');
check('切到省榜', game.rankTab === 'province');
tapButton(p, game, 'tab:salary');
p.run(32);
var coins1 = game.data.coins, salary = game.salaryInfo().coins;
tapButton(p, game, 'claimSalary');
check('领俸禄：刀币增加、同一天只能领一次', game.data.coins === coins1 + salary && game.salaryInfo().available === false, { before: coins1, after: game.data.coins });
tapButton(p, game, 'claimSalary');
check('重复领取被拦下', game.data.coins === coins1 + salary);
tapButton(p, game, 'back');

console.log('[设置与公告]');
tapButton(p, game, 'settings');
p.run(32);
var dmg = game.data.settings.damage;
tapButton(p, game, 'toggleDamage');
check('显示伤害数字开关真的写进存档', game.data.settings.damage === !dmg);
// 2026-12-28 WD-178：流畅模式真正生效——开启时把内部画布宽封顶 750，关闭恢复设备像素比；render 同步到绘制层
(function () {
  var stg = game.p.stage(), smooth0 = game.data.settings.smooth;
  var wSmooth = game.canvas.width;
  tapButton(p, game, 'toggleSmooth');
  var offW = game.canvas.width, offSmooth = game.data.settings.smooth;
  tapButton(p, game, 'toggleSmooth');
  var backW = game.canvas.width, backSmooth = game.data.settings.smooth;
  check('流畅模式开关：立即切换画布分辨率（开=内部宽≤750，关=设备像素比）并写进存档',
    smooth0 === true && offSmooth === false && offW === Math.round(stg.width * stg.pixelRatio) &&
    backSmooth === true && backW <= 750 && wSmooth <= 750 && game.canvas.width === backW,
    { old: wSmooth, offW: offW, backW: backW, ratio: stg.pixelRatio });
})();
game.render(0);
check('流畅模式设置同步到绘制层（draw.smooth=true）', game.draw.smooth === true, game.draw.smooth);
tapButton(p, game, 'musicPlus');
check('音乐滑条能调', game.data.settings.music >= 70);
check('设置面板不再显示清除存档按钮（原版无此项）', !game.buttons.some(function (b) { return b.id === 'resetAsk'; }));
tapButton(p, game, 'back');
// 公告页已无首页入口：直接切屏验证"已阅"仍能回主页并存下已读状态
game.screen = 'notice'; game.overlay = null;
p.run(32);
check('公告页有正文和已阅按钮', game.buttons.some(function (b) { return b.id === 'noticeRead'; }));
tapButton(p, game, 'noticeRead');
check('已阅后回到主页，已读状态存下来', game.screen === 'home' && game.data.noticeRead === true);
p.run(32);
// 体力二级界面：加号打开，含看视频+10 / 分享+5 / 刀币买+5
var plus = game.buttons.filter(function (b) { return b.id === 'stamina'; })[0];
check('首页有体力加号入口（打开体力页）', !!plus && plus.x >= 0 && plus.y >= 0 && plus.x + plus.w <= 750, plus);
if (plus) {
  p.touch('down', plus.x + plus.w / 2, plus.y + plus.h / 2);
  p.touch('up', plus.x + plus.w / 2, plus.y + plus.h / 2);
  p.run(32);
}
check('点加号进入体力二级界面', game.screen === 'stamina', game.screen);
check('体力页只有 看视频/刀币购买 两入口（D7 取消分享补体力）',
  ['back', 'buyStamina', 'staminaVideo'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }) && !game.buttons.some(function (b) { return b.id === 'staminaShare'; }), game.buttons.map(function (b) { return b.id; }));
// D7：真看广告 +5、每日限 3 次、暂存上限 30；另有 30 刀币买 +5
p.adReady = true;
p.showAd = function (cb) { cb(true); };
game.data.energy = 5;
game.data.energyDate = meta.dateKey(p.now());
game.data.staminaAd = { date: meta.dateKey(p.now()), count: 0 };
game.data.timeHigh = p.now();
p.run(32);
var enV = game.data.energy;
tapButton(p, game, 'staminaVideo');
p.run(32);
check('看视频补体力 +5（D7 真广告、每日限 3 次）',
  game.data.energy === enV + 5 && game.data.staminaAd.count === 1 && /体力 \+5/.test(game.toastMsg || ''),
  { energy: game.data.energy, ad: game.data.staminaAd, toast: game.toastMsg });
tapButton(p, game, 'staminaVideo'); p.run(32);
tapButton(p, game, 'staminaVideo'); p.run(32);
var tap4 = tapButton(p, game, 'staminaVideo');
p.run(32);
check('广告补体力满 3 次后拒绝第 4 次',
  tap4 && game.data.energy === enV + 15 && game.data.staminaAd.count === 3 && /今日广告次数已用完/.test(game.toastMsg || ''),
  { tap4: tap4, energy: game.data.energy, ad: game.data.staminaAd, toast: game.toastMsg, screen: game.screen, overlay: game.overlay, ids: game.buttons.map(function (b) { return b.id; }) });
game.data.coins = 60;
var enS = game.data.energy;
tapButton(p, game, 'buyStamina');
p.run(32);
check('刀币 30 买体力 +5（不超暂存上限 30）',
  game.data.coins === 30 && game.data.energy === enS + 5, { coins: game.data.coins, energy: game.data.energy, toast: game.toastMsg });
p.adReady = false; // 还原广告开关，保证后续「未接广告不出现广告铲子」用例条件成立
tapButton(p, game, 'back');
p.run(32);
check('体力页返回主页', game.screen === 'home', game.screen);

console.log('[开局]');
var energy0 = game.data.energy;
tapButton(p, game, 'start');
p.run(64);
check('开始游戏扣体力、进入匹配页', game.screen === 'match' && game.data.energy === energy0 - cfg.meta.META_ECON.matchStaminaCost, { screen: game.screen, energy: game.data.energy });
check('匹配页画出了双方胜率', /胜率/.test(game.visibleText || '') && /正在进入战场/.test(game.visibleText || ''), game.visibleText);
p.run(3200);
check('匹配页自动进入战斗（过渡 3000ms）', game.screen === 'battle' && game.battle, game.screen);
p.run(700);
check('开局 VS 横幅画出双方胜率', /胜率/.test(game.visibleText || '') && /主公/.test(game.visibleText || ''), game.visibleText);
// 2026-12-27 用户要求：开局我方信息在右侧（右下）、对方信息在左侧（左上）
var introBanners = [], origHangBanner = game.draw.hangBanner;
game.draw.hangBanner = function (c, x, y, w, h, fill, edge) {
  introBanners.push({ x: x, y: y, w: w, fill: fill, edge: edge });
  return origHangBanner.apply(this, arguments);
};
game.draw.intro(new StubCtx(), game.L, game);
game.draw.hangBanner = origHangBanner;
var bannerTop = introBanners[0], bannerBottom = introBanners[1];
check('开局 VS 横幅：对手蓝旗在左上、我方红旗在右下，且底色为半透明浅色（不遮完地图）',
  introBanners.length === 2 && bannerTop.y < bannerBottom.y &&
  bannerTop.x < bannerBottom.x &&
  bannerTop.x + bannerTop.w / 2 < 360 && bannerBottom.x + bannerBottom.w / 2 > 360 &&
  bannerTop.fill === 'rgba(132,180,212,0.5)' && bannerTop.edge === 'rgba(52,92,126,0.8)' &&
  bannerBottom.fill === 'rgba(224,140,124,0.5)' && bannerBottom.edge === 'rgba(140,54,42,0.8)', introBanners);
p.run(3200);
check('开局入场动画结束、对局开始走', game.overlay === null && game.battle.tick > 0, [game.overlay, game.battle.tick]);
var B = game.battle.boards[0];
// 2026-12-21 按原版 frame-63/64 改为开局空营空盘：棋盘无兵、征兵栏空白、馒头 20。
check('开局空营空盘（棋盘无兵、征兵栏空、20 馒头）', B.units.length === 0 && B.bench.filter(Boolean).length === 0 && B.gold === 20, { units: B.units.length, bench: B.bench.filter(Boolean).length, gold: B.gold });

console.log('[文字笔画幻化：攻击动画映射]');
function hasFx(k, gold) {
  var i;
  for (i = 0; i < game.fx.length; i++) {
    if (game.fx[i].k === k && (gold === undefined || !!game.fx[i].gold === gold)) return true;
  }
  return false;
}
function clearFx() { game.fx.length = 0; game.anims.length = 0; }
function lastAnim() { return game.anims[game.anims.length - 1] || null; }
function shoot(extra) {
  var ev = { t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000 }, k;
  for (k in extra) ev[k] = extra[k];
  game.onEvent(ev);
}
game.onEvent({ t: 'death', b: 0, x: 3000, y: 7000, g: 1 });
check('死亡推墨溅和馒头掉落特效', hasFx('ink') && hasFx('bun'), game.fx.map(function (f) { return f.k; }).join(','));

// ---- 六个兵种普攻：字里的兵器笔脱出/长出/变形，不再走旧的独立武器贴图 ----
var oldFx = ['slash', 'proj', 'charge', 'smash', 'swordfly'];
function noOldWeaponFx() { return oldFx.every(function (k) { return !hasFx(k); }); }
clearFx(); shoot({ unitType: 'dao' });
var aDao = lastAnim();
check('刀兵普攻：整字弯折→源格朝目标扫出月牙（rig=dao / kind=morphSlash / cls=dao），不出飞行物',
  game.anims.length === 1 && aDao.rig === 'dao' && aDao.kind === 'morphSlash' && aDao.cls === 'dao' && !aDao.gold && noOldWeaponFx(), aDao);
check('刀兵发射源锚点在字框内（不是刀兵格心）', aDao.x1 < 3000 && Math.abs(aDao.y1 - 7000) < 0.01, [aDao.x1, aDao.y1]);
clearFx(); shoot({ unitType: 'qiang' });
var aQiang = lastAnim();
check('枪兵普攻：木字旁整组化黑毛笔箭离格、原格只剩仓（rig=qiang / kind=muArrow / cls=qiang）',
  aQiang.rig === 'qiang' && aQiang.kind === 'muArrow' && aQiang.cls === 'qiang' && noOldWeaponFx(), aQiang);
check('枪兵锚点在木字旁（x 偏左、y 偏下）', aQiang.x1 < 3000 && aQiang.y1 > 7000, [aQiang.x1, aQiang.y1]);
clearFx(); shoot({ unitType: 'gong' });
var aGong = lastAnim();
check('弓兵普攻：整字拉弯→回弹射小号细线墨箭→回正（rig=gong / kind=bowWarp / cls=gong）',
  aGong.rig === 'gong' && aGong.kind === 'bowWarp' && aGong.cls === 'gong' && noOldWeaponFx(), aGong);
clearFx(); shoot({ unitType: 'chui' });
var aChui = lastAnim();
check('锤兵普攻：锤字中竖变木柄、横画变锤头（rig=chui / kind=hammer / cls=chui）',
  aChui.rig === 'chui' && aChui.kind === 'hammer' && aChui.cls === 'chui' && noOldWeaponFx(), aChui);
clearFx(); shoot({ unitType: 'mao' });
var aMao = lastAnim();
check('矛兵普攻：弓式后弯蓄力、撇笔直线刺出（rig=mao / kind=thrust / cls=maopie）',
  aMao.rig === 'mao' && aMao.kind === 'thrust' && aMao.cls === 'maopie' && noOldWeaponFx(), aMao);
clearFx(); shoot({ unitType: 'qi' });
var aQi = lastAnim();
check('骑兵普攻：字不动，右上「一」末端附着伸出极细墨线（rig=qi / kind=attachedLine / cls=qi）',
  aQi.rig === 'qi' && aQi.kind === 'attachedLine' && aQi.cls === 'qi' && !aQi.gold && noOldWeaponFx(), aQi);
check('骑兵锚点在字右上（x 偏右、y 偏上）', aQi.x1 > 3000 && aQi.y1 < 7000, [aQi.x1, aQi.y1]);
// 装备武器只换「变成什么形状」（cls），不换发射的那一笔
clearFx(); shoot({ unitType: 'dao', weapon: 'dugu' });
var aEq = lastAnim();
check('刀兵装剑类武器（独孤九剑）：仍整字弯折→月牙，命中轮廓按武器 cls=jian', aEq && aEq.rig === 'dao' && aEq.kind === 'morphSlash' && aEq.cls === 'jian', aEq);
// 武将从卡片右缘神兵位长出专属神兵（2026-12-23 v0.6.21：逐将普攻 kind=ha_<id> + 专属轮廓）
clearFx(); shoot({ hero: '黄忠', weapon: 'luori', unitKind: 'hero' });
var aHz = lastAnim();
check('武将黄忠普攻：从卡片右缘神兵位长出金色落日弓（rig=hero / kind=ha_huangzhong / shape=luoriBow / cls=gong / gold）',
  aHz.rig === 'hero' && aHz.kind === 'ha_huangzhong' && aHz.heroId === 'huangzhong' && aHz.shape === 'luoriBow' &&
  aHz.cls === 'gong' && aHz.gold && aHz.hero && noOldWeaponFx(), aHz);
check('黄忠神兵位锚点在 40 号格对应卡片右缘（1000, 5450 毫格）', aHz.x1 === 1000 && aHz.y1 === 5450, [aHz.x1, aHz.y1]);
check('黄忠普攻字面中心带出（cx=500, cy=5500），供字身/弓弦受力定位', aHz.cx === 500 && aHz.cy === 5500, [aHz.cx, aHz.cy]);
clearFx(); shoot({ hero: '刘备', weapon: 'xuanyuan', unitKind: 'hero' });
var aLb = lastAnim();
check('武将刘备普攻：轩辕剑从卡片右缘长出（kind=ha_liubei / shape=xuanyuan / gold），同张翼竖劈剑气分镜',
  aLb.rig === 'hero' && aLb.kind === 'ha_liubei' && aLb.heroId === 'liubei' && aLb.shape === 'xuanyuan' &&
  aLb.cls === 'jian' && aLb.gold && aLb.hero && noOldWeaponFx(), aLb);
clearFx(); shoot({ hero: '黄盖', weapon: 'xuanyuan', unitKind: 'hero' });
var aHg = lastAnim();
check('武将黄盖换装轩辕剑：动作仍是长刀分镜 ha_huanggai，但外观按装备出轩辕剑 xuanyuan',
  aHg.rig === 'hero' && aHg.kind === 'ha_huanggai' && aHg.heroId === 'huanggai' && aHg.shape === 'xuanyuan' &&
  aHg.cls === 'jian' && aHg.gold && noOldWeaponFx(), aHg);
// 派发优先级：武将名 > heroId > 武器（动作分镜按武将；兵器外观按实际装备武器 look）
clearFx(); shoot({ hero: '张飞', weapon: 'gouliang', unitKind: 'hero' });
var pf1 = lastAnim();
check('张飞拿钩镰枪：动作仍是 ha_zhangfei 蛇矛分镜，但外观按装备出钩镰枪 hookSpear',
  pf1.kind === 'ha_zhangfei' && pf1.heroId === 'zhangfei' && pf1.shape === 'hookSpear' && pf1.cls === 'qiang', pf1);
clearFx(); shoot({ heroId: 'zhaoyun', weapon: 'hutou', unitKind: 'hero' });
var pf2 = lastAnim();
check('zhaoyun 拿虎头枪：动作仍是 ha_zhaoyun 穿刺，外观按装备出虎头金枪 goldSpear',
  pf2.kind === 'ha_zhaoyun' && pf2.heroId === 'zhaoyun' && pf2.shape === 'goldSpear', pf2);
clearFx(); shoot({ weapon: 'fangtian', unitKind: 'hero' });
var pf3 = lastAnim();
check('无武将名/heroId 时按专属武器兜底（fangtian → 吕布 ha_lvbu / halberd）',
  pf3.kind === 'ha_lvbu' && pf3.heroId === 'lvbu' && pf3.shape === 'halberd', pf3);
// 技能事件不改：通用技能仍走 seed，便于旧技能兼容路径
clearFx(); game.onEvent({ t: 'skill', b: 0, k: 'burst', x: 3000, y: 7000, hero: '张飞', weapon: 'zhangba', pts: [[4500, 7000]] });
check('技能事件保持 kind=seed（不误套普攻 ha_ 分镜）', lastAnim().kind === 'seed' && lastAnim().hero, lastAnim());
// 没有任何来源信息的旧事件才走旧贴图兜底
clearFx();
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000 });
check('无兵种/武将来源的旧 shoot 事件仍走旧贴图兜底（slash + spark）', game.anims.length === 0 && hasFx('slash') && hasFx('spark'), game.fx.map(function (f) { return f.k; }).join(','));

// ---- 命中同步：墨溅/金爆延迟到飞笔抵达帧，伤害数字仍即时 ----
clearFx();
shoot({ unitType: 'dao' });
var aHit = lastAnim();
game.updateFx(aHit.hitAt - 5);
check('飞笔未抵达前不播墨溅（命中同步）', aHit.hit === false && !hasFx('ink'), game.fx.map(function (f) { return f.k; }).join(','));
game.updateFx(10);
check('飞笔抵达帧补播墨溅 ink，并标记已命中', aHit.hit === true && hasFx('ink'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
shoot({ unitType: 'chui' });
var aHam = lastAnim();
game.updateFx(aHam.hitAt + 1);
check('锤兵命中：落点补播墨溅 + 冲击环', hasFx('ink') && hasFx('ring') && aHam.hit, game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.data.settings.damage = true;
game.onEvent({ t: 'damage', b: 0, x: 4500, y: 7000, n: 3 });
check('伤害数字仍即时产生、即时墨溅已移除', hasFx('dmg') && !hasFx('ink'), game.fx.map(function (f) { return f.k; }).join(','));
// v0.6.23 方案 A：同步动画由 impact 事件触发命中反馈；动画时长超过攻击间隔时按比例加速播放
clearFx();
shoot({ unitType: 'dao', ids: [501], fx: 77, interval: 460 });
var aSync = lastAnim();
check('带目标 id/fx 的出手动画为同步动画（等待 impact，不靠定时自动命中）', aSync.synced === true && aSync.fx === 77 && aSync.eids && aSync.eids[0] === 501 && aSync.rate === 1, aSync);
game.onEvent({ t: 'impact', b: 0, fx: 77, src: 'shoot', idx: 0, eid: 501, x: 4700, y: 7010, c: 40, unitKind: 'troop', unitType: 'dao' });
check('impact 在目标当前坐标播墨溅，并把对应动画推进到命中帧', aSync.hit === true && hasFx('ink') && aSync.x2 === 4700 && aSync.y2 === 7010, { hit: aSync.hit, x2: aSync.x2, fx: game.fx.map(function (f) { return f.k; }).join(',') });
clearFx();
shoot({ unitType: 'dao', interval: 200 });
var aFast = lastAnim();
check('攻击间隔比动画总长短时按比例加速播放（460/200=2.3 倍），只影响画面', Math.abs(aFast.rate - 2.3) < 1e-9, aFast.rate);

// ---- 技能：武将神兵（seed）+ 多目标错开；状态类保留次要特效 ----
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', x: 3000, y: 7000, hero: '赵云', weapon: 'longdan', pts: [[4500, 7000], [5500, 7000], [6500, 7000]] });
check('枪系飞枪阵（赵云·龙胆亮银枪）：每个目标 1 支金色长枪、两两齐射（0/0/70ms）',
  game.anims.length === 3 && game.anims.every(function (a) { return a.kind === 'seed' && a.rig === 'hero' && a.cls === 'qiang' && a.gold && a.skill; }) &&
  game.anims[0].delay === 0 && game.anims[1].delay === 0 && game.anims[2].delay === 70 &&
  game.anims[0].x1 === 3000 && game.anims[0].y1 === 7000,
  game.anims.map(function (a) { return a.cls + ':' + a.delay; }).join(','));
check('飞枪阵每个目标各一支（命中点各不相同）', game.anims[0].x2 === 4500 && game.anims[1].x2 === 5500 && game.anims[2].x2 === 6500);
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', c: 16, x: 1000, y: 3000, hero: '马超', weapon: 'hutou', unitKind: 'hero', pts: [[2000, 3000], [3000, 3000], [4000, 3000], [5000, 3000]] });
check('武将技能从该武将卡片右缘神兵位长出（马超 16 号格 → 1000, 2450 毫格；4 目标两两齐射 0/0/70/70）',
  game.anims.length === 4 && game.anims[0].x1 === 1000 && game.anims[0].y1 === 2450 && game.anims[0].cls === 'qiang' &&
  game.anims.map(function (a) { return a.delay; }).join(',') === '0,0,70,70', game.anims[0]);
// 马超技能命中：插地尘点 + 白烟团 + 黄星（一手帧 WD-102）
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', c: 16, x: 1000, y: 3000, hero: '马超', weapon: 'hutou', unitKind: 'hero', pts: [[2000, 3000]] });
var aMc = lastAnim();
game.updateFx(aMc.hitAt + 1);
check('马超虎头湛金枪技能命中：墨溅 + 金爆 + 白烟团 smoke + 黄星 star', aMc.hit && hasFx('ink') && hasFx('hitburst') && hasFx('smoke') && hasFx('star'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'burst', x: 3000, y: 7000, hero: '关羽', weapon: 'qinglong', pts: [[4500, 7000]] });
var aBurst = lastAnim();
game.updateFx(aBurst.hitAt + 1);
check('刀系重击（青龙偃月刀）：放大的金色撇笔（cls=dao / big），命中时金爆', aBurst.cls === 'dao' && aBurst.big === true && aBurst.gold && hasFx('hitburst'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'stun', x: 3000, y: 7000, hero: '刘备', weapon: 'xuanyuan', pts: [[4200, 7000]] });
check('剑系震晕（轩辕剑）：剑系神兵飞笔 + 晕圈 + 绕头金星', lastAnim().cls === 'jian' && hasFx('ring') && hasFx('dizzy') && hasFx('area'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'burn', x: 3000, y: 7000, hero: '关平', weapon: 'guding', pts: [[4200, 7000]] });
check('古锭刀灼烧：刀系飞笔 + 目标火舌 flame', lastAnim().cls === 'dao' && hasFx('flame'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'knock', x: 3000, y: 7000, hero: '张飞', weapon: 'gouliang', pts: [[4200, 7000]] });
check('钩镰枪拖拽：枪系飞笔 + 铁链钩 hook + 金环', lastAnim().cls === 'qiang' && hasFx('hook') && hasFx('ring'), game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', x: 3000, y: 7000, hero: '黄忠', weapon: 'luori', pts: [[4500, 7000], [5500, 7000]] });
check('弓系连珠箭（落日弓）：2 支金色毛笔箭（cls=gong）间隔 70ms', game.anims.length === 2 && game.anims.every(function (a) { return a.cls === 'gong' && a.gold; }) && game.anims[1].delay === 70, game.anims.map(function (a) { return a.cls + ':' + a.delay; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'burst', x: 3000, y: 7000, hero: '马超', weapon: 'hutou', pts: [[4500, 7000]] });
check('马超（虎头湛金枪）重击：放大长枪（cls=qiang / big），不出旧飞剑 swordfly', lastAnim().cls === 'qiang' && lastAnim().big === true && lastAnim().gold && !hasFx('swordfly'), game.fx.map(function (f) { return f.k; }).join(','));
// 小兵技能：从自己字里的兵器笔脱出（不是神兵位）
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', c: 40, x: 3000, y: 7000, unitKind: 'troop', unitType: 'qiang', pts: [[4500, 7000], [5500, 7000]] });
check('小兵技能（枪兵）：木字旁整组化黑箭（rig=qiang / kind=muArrow / 非金色）、每目标 1 支',
  game.anims.length === 2 && game.anims.every(function (a) { return a.rig === 'qiang' && a.kind === 'muArrow' && a.cls === 'qiang' && !a.gold; }) &&
  game.anims[0].x1 < 3000 && game.anims[1].delay === 70, game.anims[0]);
// 多目标上限 8 支、间隔 70ms
clearFx();
var manyPts = [], pi;
for (pi = 0; pi < 12; pi++) manyPts.push([4500 + pi * 100, 7000]);
game.onEvent({ t: 'skill', b: 0, k: 'spears', x: 3000, y: 7000, hero: '赵云', weapon: 'longdan', unitKind: 'hero', pts: manyPts });
check('多目标飞枪阵最多 8 支、两两齐射（0/0/70/70/…/210）',
  game.anims.length === 8 && game.anims[7].delay === 210 && game.anims.every(function (a, ai) { return a.delay === Math.floor(ai / 2) * 70; }), game.anims.length);
// 没有来源信息的旧技能事件才兜底
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'burst', x: 3000, y: 7000, pts: [[4500, 7000]] });
check('无兵种/武将来源的旧技能事件仍走旧贴图兜底（slash + hitburst）', game.anims.length === 0 && hasFx('slash') && hasFx('hitburst'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'levelup', b: 0, c: 45 });
check('升级推金色光柱特效', hasFx('levelup'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'hero', b: 0, c: 45, hero: 'machao' });
check('合成武将推黄底高亮、深环、毛笔、黄字四件特效', hasFx('glow') && hasFx('heroring') && hasFx('brush') && hasFx('herotext'), game.fx.map(function (f) { return f.k; }).join(','));
// 2026-12-21 v0.6.10 审计修复：练兵升级 / 兵种同名合成也要有清楚的升级动画
clearFx();
game.onEvent({ t: 'train', b: 0, c: 45, level: 2 });
var fxTrain = game.fx.map(function (f) { return f.k; });
check('练兵升级推上升光柱 + 放射光束 + 升级字', fxTrain.indexOf('levelup') >= 0 && fxTrain.indexOf('rays') >= 0 && fxTrain.indexOf('text') >= 0, fxTrain.join(','));
clearFx();
game.onEvent({ t: 'merge', b: 0, c: 45, level: 2, kind: 'troop' });
var fxMerge = game.fx.map(function (f) { return f.k; });
check('兵种同名合成升 1 级也推上升光柱 + 放射光束 + 升级字', fxMerge.indexOf('levelup') >= 0 && fxMerge.indexOf('rays') >= 0 && fxMerge.indexOf('text') >= 0, fxMerge.join(','));
// 铲子开辟荒地：新增入土 + 土块动画（dig）
clearFx();
game.onEvent({ t: 'shovel', b: 0, c: 45 });
check('铲子挖荒地：扩散环 + 铁锹入土/土块飞溅 dig', hasFx('ring') && hasFx('dig'), game.fx.map(function (f) { return f.k; }).join(','));
// 并发上限：超过 32 条丢最旧
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'spears', x: 3000, y: 7000, hero: '赵云', weapon: 'longdan', unitKind: 'hero', pts: [[4500, 7000]] });
var firstTag = game.anims[0] && game.anims[0].x2, sp;
for (sp = 0; sp < 40; sp++) game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4600 + sp, y2: 7000, unitType: 'dao' });
check('笔画动画并发上限 32 条、超出丢弃最旧记录', game.anims.length === 32 && !game.anims.some(function (a) { return a.skill && a.x2 === firstTag; }), game.anims.length);
clearFx();

console.log('[字身本体：攻击期仍用系统行楷、白格/等级数字不动]');
(function () {
  function makeRec() {
    var c = new StubCtx();
    var log = { moves: 0, moveX: 0, moveY: 0, texts: [], imgs: [], translates: [], clips: 0 };
    c.moveTo = function (x, y) { if (!log.moves) { log.moves++; log.moveX = x; log.moveY = y; } };
    c.fillText = function (t, x, y) { log.texts.push({ t: String(t), x: x, y: y }); };
    c.drawImage = function (img, x, y, w, h) { log.imgs.push({ img: img, x: x, y: y, w: w, h: h }); };
    c.translate = function (x, y) { log.translates.push({ x: x, y: y }); };
    c.clip = function () { log.clips++; };
    return { ctx: c, log: log };
  }
  var cr = { x: 100, y: 200, w: 50, h: 50 };
  var uDao = { kind: 'troop', type: 'dao', level: 3, cell: 63 };
  clearFx(); game.poses[0] = {}; game.poses[1] = {};
  var rs = makeRec();
  game.draw.unitTile(rs.ctx, cr, uDao, game, 0);
  var skCalls = 0, origSk = game.draw.sk.draw;
  game.draw.sk.draw = function () { skCalls++; };
  var fonts = [], origGet = game.draw.g.get;
  game.draw.g.get = function (text, size, color, stroke, font, sw) {
    fonts.push({ text: text, font: font });
    return origGet.apply(this, arguments);
  };
  clearFx();
  game.onEvent({ t: 'shoot', b: 0, c: 63, x1: 2600, y1: 6000, x2: 4600, y2: 6000, unitType: 'dao' });
  game.anims[0].t = 180;
  // 仍保留旧的整块棋子 pose：新逻辑应忽略它，白格与等级数字不得平移
  game.poses[0][63] = { t: 60, dur: 300, ux: 0.8, uy: 0.6, ranged: false };
  var ra = makeRec();
  game.draw.unitTile(ra.ctx, cr, uDao, game, 0);
  var lvS = rs.log.texts.filter(function (t) { return t.t === '3'; })[0];
  var lvA = ra.log.texts.filter(function (t) { return t.t === '3'; })[0];
  check('刀攻击期不调用骨架 sk.draw 画字身、仍读取系统行楷缓存图「刀」(font=troop)',
    skCalls === 0 && fonts.some(function (f) { return f.text === '刀' && f.font === 'troop'; }) &&
    ra.log.imgs.length >= 1 && rs.log.imgs.length >= 1 && ra.log.imgs[0].img === rs.log.imgs[0].img,
    { skCalls: skCalls, fonts: fonts, imgs: ra.log.imgs.length });
  check('白格起点与等级数字不随 pose/字身动作移动（与静态帧坐标完全一致）',
    ra.log.moveX === rs.log.moveX && ra.log.moveY === rs.log.moveY &&
    lvS && lvA && lvA.x === lvS.x && lvA.y === lvS.y &&
    Math.abs(lvS.x - (cr.x + cr.w - Math.min(cr.w, cr.h) * 0.185)) < 1e-9 &&
    Math.abs(lvS.y - (cr.y + Math.min(cr.w, cr.h) * 0.185)) < 1e-9,
    { staticMove: [rs.log.moveX, rs.log.moveY], atkMove: [ra.log.moveX, ra.log.moveY], lvS: lvS, lvA: lvA });
  check('刀攻击期字身本体真的平移动作（translate 偏离字格中心）',
    ra.log.translates.length >= 1 && Math.abs(ra.log.translates[0].x - (cr.x + cr.w / 2)) > 2,
    ra.log.translates);
  // 枪：攻击期也读系统行楷「枪」字图，缺木旁用同一张字图裁切（clip），不调用骨架
  var uQiang = { kind: 'troop', type: 'qiang', level: 1, cell: 63 };
  fonts = []; clearFx(); game.poses[0] = {};
  game.onEvent({ t: 'shoot', b: 0, c: 63, x1: 2600, y1: 6000, x2: 4600, y2: 6000, unitType: 'qiang' });
  game.anims[0].t = 240; // 定稿：前 80ms 待机+120ms 后坐蓄势仍完整「枪」，240ms 仓前冲时木旁由直矛代替
  var rq = makeRec();
  game.draw.unitTile(rq.ctx, cr, uQiang, game, 0);
  check('枪攻击期仍用系统行楷「枪」字图 + 同图裁切木旁，不调用骨架',
    skCalls === 0 && fonts.some(function (f) { return f.text === '枪' && f.font === 'troop'; }) &&
    rq.log.imgs.length >= 1 && rq.log.clips >= 1,
    { skCalls: skCalls, fonts: fonts, imgs: rq.log.imgs.length, clips: rq.log.clips });
  game.draw.sk.draw = origSk;
  game.draw.g.get = origGet;
  clearFx(); game.poses[0] = {};
})();

console.log('[刘备普攻期间不显示第二把常驻短剑]');
(function () {
  var cr = { x: 100, y: 200, w: 100, h: 50 };
  var uHero = { kind: 'hero', hero: 'liubei', cell: 58, ext: 2, dir: 0, level: 1, weapon: 'xuanyuan', weaponQuality: 'white' };
  var weaponCalls = 0, origDW = game.draw.sk.drawWeapon;
  game.draw.sk.drawWeapon = function () { weaponCalls++; };
  clearFx();
  game.anims.length = 0;
  var rc = new StubCtx();
  game.draw.unitTile(rc, cr, uHero, game, 0);
  var idleCalls = weaponCalls;
  weaponCalls = 0;
  game.anims.push({ k: 'stroke', kind: 'ha_liubei', b: 0, c: 58, t: 120, delay: 0, dur: 560, rate: 1,
    x1: 4000, y1: 7450, x2: 1500, y2: 7500, shape: 'xuanyuan', hero: true });
  game.draw.unitTile(rc, cr, uHero, game, 0);
  var atkCalls = weaponCalls;
  game.anims.length = 0;
  weaponCalls = 0;
  game.draw.unitTile(rc, cr, uHero, game, 0);
  var afterCalls = weaponCalls;
  game.draw.sk.drawWeapon = origDW;
  check('刘备待机时照常画左侧常驻兵器', idleCalls === 1, { idleCalls: idleCalls });
  check('刘备普攻期间跳过常驻短剑（避免和挥出的剑叠成两把武器）', atkCalls === 0, { atkCalls: atkCalls });
  check('普攻结束后恢复左侧常驻兵器', afterCalls === 1, { afterCalls: afterCalls });
})();

console.log('[征兵与拖卡]');
B.gold = 100;
var cost = B.summonCost();
tapButton(p, game, 'summon');
p.run(120);
check('点征兵扣馒头、补满征兵栏', B.gold === 100 - cost && B.bench.every(Boolean), { gold: B.gold, bench: B.bench });
check('征兵事件让界面记下新补的格子（0..4，按从左到右出现）',
  game.benchReveal && game.benchReveal.slots && game.benchReveal.slots.length === 5 &&
  game.benchReveal.slots[0] === 0 && game.benchReveal.slots[4] === 4, game.benchReveal);
// 2026-12-27：征兵刷新时文字逐个出现，整体 ≤0.5 秒（已有牌不参与动画）
(function () {
  var saved = B.bench.slice(), t0 = game.time;
  B.bench = [
    { kind: 'char', ch: '甲', level: 1 },
    { kind: 'char', ch: '乙', level: 1 },
    { kind: 'char', ch: '丙', level: 1 },
    { kind: 'char', ch: '丁', level: 1 },
    { kind: 'char', ch: '戊', level: 1 }
  ];
  game.benchReveal = { at: t0, slots: [1, 2, 3, 4] };
  function visAt(ms) { game.time = t0 + ms; game.render(0); return (game.visibleText || ''); }
  var v0 = visAt(0), v70 = visAt(70), v150 = visAt(150), v430 = visAt(430);
  check('征兵逐个出现：0ms 已有“甲”和首张新牌“乙”，后面的“丙/丁”还没出',
    v0.indexOf('甲') >= 0 && v0.indexOf('乙') >= 0 && v0.indexOf('丙') < 0 && v0.indexOf('丁') < 0);
  check('征兵逐个出现：70ms 出到“丙”，150ms 出到“丁”，按顺序推进',
    v70.indexOf('丙') >= 0 && v70.indexOf('丁') < 0 && v150.indexOf('丁') >= 0 && v150.indexOf('戊') < 0);
  check('征兵逐个出现：430ms 时 5 张全部出现（整体 ≤0.5 秒）',
    v430.indexOf('甲') >= 0 && v430.indexOf('乙') >= 0 && v430.indexOf('丙') >= 0 && v430.indexOf('丁') >= 0 && v430.indexOf('戊') >= 0);
  B.bench = saved; game.benchReveal = null; game.time = t0; p.run(32);
})();
// 2026-12-28 审查 E3：未接真实广告 SDK 时按钮不出现；平台置 adReady=true 后才出现并固定发 2 把
var adShovelCalls = 0, adShovelWaste0 = B.wasteCells().length;
p.showAd = function (cb) { adShovelCalls++; cb(true); };
p.run(32);
check('未接广告（adReady 未开）：征兵栏满 5 张也不出现广告铲子按钮',
  !game.buttons.some(function (b) { return b.id === 'adShovel'; }), game.buttons.map(function (b) { return b.id; }));
p.adReady = true;
p.run(32);
var adBtnText = (game.visibleText || '').replace(/\|/g, '');
check('接入广告（adReady=true）：满栏显示“看广告 +2 铲子”按钮',
  game.buttons.some(function (b) { return b.id === 'adShovel'; }) && /看广告/.test(adBtnText) && /\+2/.test(adBtnText), adBtnText.slice(-180));
tapButton(p, game, 'adShovel');
p.run(200);
check('点广告铲子：走广告钩子、满栏时固定挖开 2 格荒地',
  adShovelCalls === 1 && B.wasteCells().length === adShovelWaste0 - 2 && /获得 2 把铲子/.test(game.toastMsg || ''),
  { calls: adShovelCalls, before: adShovelWaste0, after: B.wasteCells().length, toast: game.toastMsg });
p.adReady = false;
var h = -1, i;
for (i = 0; i < B.bench.length; i++) if (B.bench[i] && B.bench[i].kind === 'troop') { h = i; break; }
var free = findFree(B), L = game.L;
if (h >= 0 && free >= 0) {
  drag(p, center(L.hand[h]), cellCenter(L, free));
  p.run(150);
  check('拖小兵卡到空格：上阵、栏里空出来', !!B.cellUnit[free] && !B.bench[h], { unit: B.cellUnit[free] && B.cellUnit[free].kind });
} else check('拖小兵卡到空格：上阵、栏里空出来', false, { h: h, free: free });

console.log('[征兵栏自由换位（界面操作）]');
(function () {
  var i, Lb = game.L;
  for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
  B.bench[0] = { kind: 'char', ch: '关', level: 1 };
  B.bench[4] = { kind: 'char', ch: '张', level: 1 };
  drag(p, center(Lb.hand[4]), center(Lb.hand[0]));
  p.run(150);
  check('拖征兵栏第 5 格到第 1 格：两张文字牌交换位置',
    B.bench[0] && B.bench[0].ch === '张' && B.bench[4] && B.bench[4].ch === '关',
    [B.bench[0] && B.bench[0].ch, B.bench[4] && B.bench[4].ch]);
  // 拖到空位：直接移动
  B.bench[2] = null;
  drag(p, center(Lb.hand[0]), center(Lb.hand[2]));
  p.run(150);
  check('拖征兵栏文字到空位：直接移过去，原格空出',
    B.bench[2] && B.bench[2].ch === '张' && !B.bench[0], [B.bench[2] && B.bench[2].ch, B.bench[0]]);
  // 点选后再点另一格：同样可以交换
  B.bench[0] = { kind: 'char', ch: '赵', level: 1 };
  p.touch('down', center(Lb.hand[2]).x, center(Lb.hand[2]).y);
  p.touch('up', center(Lb.hand[2]).x, center(Lb.hand[2]).y);
  p.run(40);
  p.touch('down', center(Lb.hand[0]).x, center(Lb.hand[0]).y);
  p.touch('up', center(Lb.hand[0]).x, center(Lb.hand[0]).y);
  p.run(150);
  check('先点征兵栏一格再点另一格：也能交换位置',
    B.bench[0] && B.bench[0].ch === '张' && B.bench[2] && B.bench[2].ch === '赵',
    [B.bench[0] && B.bench[0].ch, B.bench[2] && B.bench[2].ch]);
  // 同兵种同等级拖到一起：仍按原规则合成
  for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
  B.bench[0] = { kind: 'troop', type: 'gong', level: 1 };
  B.bench[1] = { kind: 'troop', type: 'gong', level: 1 };
  drag(p, center(Lb.hand[0]), center(Lb.hand[1]));
  p.run(150);
  check('征兵栏同兵种同等级拖到一起：仍优先合成 2 级',
    !B.bench[0] && B.bench[1] && B.bench[1].level === 2, [B.bench[0], B.bench[1]]);
})();

console.log('[拼武将（界面操作）]');
// 清空场上单位（不能边 forEach 边删，会被 splice 跳过）
(function (BB) { while (BB.units.length) BB.removeUnit(BB.units[0]); })(B);
var c = pairFree(B);
if (c >= 0) {
  B.bench[0] = { kind: 'char', ch: '马', level: 1 };
  B.bench[1] = { kind: 'char', ch: '超', level: 1 };
  drag(p, center(L.hand[0]), cellCenter(L, c));
  p.run(150);
  drag(p, center(L.hand[1]), cellCenter(L, c + 1));
  p.run(150);
  check('两张名字字拖到相邻格，合成马超', B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'machao', B.cellUnit[c] && B.cellUnit[c].kind);
  check('马超是两格宽牌，第二格也归它', B.cellUnit[c] && B.cellUnit[c].ext === 2 && B.cellUnit[c + 1] === B.cellUnit[c], B.cellUnit[c] && B.cellUnit[c].ext);
} else check('两张名字字拖到相邻格，合成马超', false);

console.log('[武将换字（界面操作）]');
// 清空场上单位（不能边 forEach 边删，会被 splice 跳过）
(function (BB) { while (BB.units.length) BB.removeUnit(BB.units[0]); })(B);
if (c >= 0) {
  B.bench[0] = { kind: 'char', ch: '黄', level: 1 };
  B.bench[1] = { kind: 'char', ch: '忠', level: 1 };
  drag(p, center(L.hand[0]), cellCenter(L, c));
  p.run(150);
  drag(p, center(L.hand[1]), cellCenter(L, c + 1));
  p.run(150);
  B.cellUnit[c].level = 5;
  B.bench[2] = { kind: 'char', ch: '盖', level: 1 };
  drag(p, center(L.hand[2]), cellCenter(L, c + 1));
  p.run(150);
  check('把"忠"换成"盖"：5 级黄忠当场重组黄盖、封顶 4 级', B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'huanggai' && B.cellUnit[c].level === 4,
    B.cellUnit[c] && { hero: B.cellUnit[c].hero, level: B.cellUnit[c].level });
  check('被换下的"忠"回到征兵栏', B.bench[2] && B.bench[2].kind === 'char' && B.bench[2].ch === '忠', B.bench[2]);
} else check('把"忠"换成"盖"：5 级黄忠当场重组黄盖、封顶 4 级', false);

console.log('[武将同字吃字升级（界面操作）]');
(function (BB) { while (BB.units.length) BB.removeUnit(BB.units[0]); })(B);
for (i = 0; i < B.bench.length; i++) B.bench[i] = null;
if (c >= 0) {
  B.bench[0] = { kind: 'char', ch: '张', level: 1 };
  B.bench[1] = { kind: 'char', ch: '苞', level: 1 };
  drag(p, center(L.hand[0]), cellCenter(L, c));
  p.run(150);
  drag(p, center(L.hand[1]), cellCenter(L, c + 1));
  p.run(150);
  B.bench[2] = { kind: 'char', ch: '苞', level: 1 };
  drag(p, center(L.hand[2]), cellCenter(L, c + 1));
  p.run(150);
  check('1 级张苞 + 1 级苞：直接升到 2 级张苞，拖入的苞被消耗',
    B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'zhangbao' && B.cellUnit[c].level === 2 && !B.bench[2],
    B.cellUnit[c] && { hero: B.cellUnit[c].hero, level: B.cellUnit[c].level, bench2: B.bench[2] });
  B.cellUnit[c].level = 5;   // 模拟毛笔突破后的超上限蓝将
  B.bench[3] = { kind: 'char', ch: '苞', level: 1 };
  drag(p, center(L.hand[3]), cellCenter(L, c + 1));
  p.run(150);
  check('5 级张苞 + 1 级苞：武将保持 5 级不降级，苞升到 5 级退回征兵栏',
    B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'zhangbao' && B.cellUnit[c].level === 5 &&
    B.bench[3] && B.bench[3].kind === 'char' && B.bench[3].ch === '苞' && B.bench[3].level === 5,
    B.cellUnit[c] && { hero: B.cellUnit[c].hero, level: B.cellUnit[c].level, bench3: B.bench[3] });
} else check('1 级张苞 + 1 级苞：直接升到 2 级张苞，拖入的苞被消耗', false);

console.log('[营帐里的农、练兵、撤兵]');
B.gold = 100;
// 上一段把棋盘清空只留了武将，这里补一个刀兵用来测选中/练兵/撤兵
(function () { var f = B.freeCells(); if (f.length) B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: f[0] }); })();
var troopCell = -1;
for (i = 0; i < B.cellUnit.length; i++) if (B.cellUnit[i] && B.cellUnit[i].kind === 'troop') { troopCell = i; break; }
check('场上有小兵可以选中', troopCell >= 0, troopCell);
// 2026-12-23 用户第 1 条：波次提示要放在棋盘正中
(function () {
  var oldBrush = game.draw.brushTitle, got = null;
  game.banner = '第 4 波'; game.bannerAt = game.time + 1000;
  game.draw.brushTitle = function (ctx, text, cx, y) { got = { text: text, cx: cx, y: y }; };
  game.draw.toastAndBanner(new StubCtx(), game.L, game);
  game.draw.brushTitle = oldBrush;
  game.banner = null; game.bannerAt = 0;
  check('波次提示“第 4 波”画在棋盘正中间（不再偏上 30%）',
    got && got.text === '第 4 波' && Math.abs(got.y - (game.L.board.y + game.L.board.h * 0.5)) < 0.01, got);
})();
// 2026-12-28 用户反馈「战斗界面中，显示第几波不太明显，没有什么特效」：顶部波次名牌 + 中央横幅特效
(function () {
  var oldLine = game.draw.line, seen = [], oldAt = game.waveHudAt;
  game.draw.line = function (ctx, text) { seen.push(String(text)); };
  game.waveHudAt = game.time + 900;
  game.draw.waveHud(new StubCtx(), game.L, game, { wave: 4 });
  game.draw.waveHud(new StubCtx(), game.L, game, { wave: 5 });
  game.draw.line = oldLine; game.waveHudAt = oldAt;
  check('顶部波次名牌显示“第 4 波/第 5 波”并带换波脉冲/守关将波样式不报错',
    seen.indexOf('第 4 波') >= 0 && seen.indexOf('第 5 波') >= 0, seen.join('|'));
  var oldBanner = game.banner, oldAt2 = game.bannerAt, oldDur = game.bannerDur;
  game.showBanner('第 3 波', 2000);
  check('波次横幅 showBanner 记录持续时间，便于入场缩放/淡出特效计算', game.bannerDur === 2000 && game.bannerAt === game.time + 2000, game.bannerDur);
  game.banner = oldBanner; game.bannerAt = oldAt2; game.bannerDur = oldDur;
  game.banner = '第 5 波 · 敌将张梁「混乱」来袭'; game.bannerDur = 2000; game.bannerAt = game.time + 2000;
  var threw = null;
  try { game.draw.toastAndBanner(new StubCtx(), game.L, game); } catch (err) { threw = err; }
  check('守关将波次横幅“第 5 波 · 敌将张梁「混乱」来袭”的墨带/扩散环/星火绘制不报错', !threw, threw ? String(threw.stack || threw) : 'ok');
  game.banner = null; game.bannerAt = 0; game.bannerDur = 0;
  // WD-177 → WD-181：守关将波次横幅分行展示（第X波 / 守关将·名 / 技能「名」/ 技能描述），不再挤在一行
  var oldB3 = game.banner, oldAt3 = game.bannerAt, oldDur3 = game.bannerDur, oldHud2 = game.waveHudAt, savedT = game.time, oldWB = game.waveBoss;
  game.time = 25000;
  game.waveBoss = null;
  game.onEvent({ t: 'wave', b: 0, n: 5, type: 'dao', bossName: '张梁', bossSkill: 'hunluan', bossSkillName: '混乱' });
  var txt5 = game.banner, dur5 = game.bannerDur, wb5 = game.waveBoss;
  var oldLineB = game.draw.line, oldBT = game.draw.brushTitle, capB = [], seenBT = [], bThrew = null;
  game.draw.line = function (ctx, text) { capB.push(String(text)); };
  game.draw.brushTitle = function (ctx, text) { seenBT.push(String(text)); return oldBT.apply(game.draw, arguments); };
  try { game.draw.toastAndBanner(new StubCtx(), game.L, game); } catch (errB) { bThrew = errB; }
  game.draw.line = oldLineB; game.draw.brushTitle = oldBT;
  game.onEvent({ t: 'wave', b: 0, n: 6, type: 'dao', bossName: '', bossSkill: '', bossSkillName: '' });
  var txt6 = game.banner, wb6 = game.waveBoss;
  check('WD-181 守关将波次横幅分行展示：第 5 波 / 守关将·张梁 / 技能「混乱」/ 技能描述，不再和第几波挤一行',
    txt5 === '第 5 波' && dur5 === 3600 && !!wb5 && wb5.name === '张梁' && wb5.skillName === '混乱' &&
    /紫色漩涡/.test(wb5.hint || '') && wb5.until - wb5.at === 3600 &&
    !bThrew && seenBT.indexOf('第 5 波') >= 0 && capB.indexOf('守关将 · 张梁') >= 0 &&
    capB.indexOf('技能「混乱」') >= 0 && capB.some(function (s) { return /无法出手/.test(s); }) &&
    !capB.some(function (s) { return /第\s*5\s*波/.test(s) && /张梁/.test(s); }),
    { txt5: txt5, dur5: dur5, wb5: wb5, cap: capB, seenBT: seenBT, threw: bThrew ? String(bThrew.stack || bThrew) : '' });
  check('WD-181 普通波（第 6 波）仍是一行波次横幅，且不残留上一波的守关将卡片',
    txt6 === '第 6 波' && wb6 === null, { txt6: txt6, wb6: wb6 });
  // 匹配完成页：对照原版视频，两块幡按约 88% 屏宽放大，并整体以屏幕竖直中线居中
  var oldMatch2 = game.match, oldHang = game.draw.hangBanner, seenHang = [], mErr = null;
  game.match = { oppStars: 20, oppRate: '52.0', oppRankName: '校尉 1-1', state: 'reveal' };
  game.draw.hangBanner = function (ctx, x, y, w, h, fill, edge) { seenHang.push({ x: x, y: y, w: w, h: h, fill: fill, edge: edge }); };
  try { game.draw.match(new StubCtx(), game.L, game); } catch (err2) { mErr = err2; }
  game.draw.hangBanner = oldHang; game.match = oldMatch2;
  var L0 = game.L, sTop = L0.safeTop || 0, sBot = L0.safeBottom || 0;
  var midY0 = sTop + (L0.H - sTop - sBot) / 2;
  var groupMid = seenHang.length === 2 ? (seenHang[0].y + seenHang[1].y + seenHang[1].h) / 2 : -1;
  check('匹配完成页：蓝/红幡放大到约 88% 屏宽，并整体以屏幕竖直中线居中（原版布局）',
    !mErr && seenHang.length === 2 && seenHang[0].y < seenHang[1].y &&
    Math.abs(groupMid - midY0) <= 2 && seenHang[0].w >= L0.W * 0.85 &&
    seenHang[1].y > seenHang[0].y + seenHang[0].h,
    mErr ? String(mErr.stack || mErr) : seenHang);
  game.banner = oldB3; game.bannerAt = oldAt3; game.bannerDur = oldDur3; game.waveHudAt = oldHud2; game.time = savedT; game.waveBoss = oldWB;
})();
// 2026-12-23 用户第 2 条：从武将宽牌拖某一个字到别的单位上，影子只画这个字，和实际落子一致
(function () {
  var heroU = B.cellUnit[c], target = B.freeCells()[0], dummy, seen = [], oldLine, r;
  if (!heroU || heroU.kind !== 'hero' || target < 0) { check('拖字影子只显示被拖的那个字', false); return; }
  dummy = B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: target });
  r = game.L.board;
  game.drag = { from: 'board', idx: c, x: r.x + r.cell, y: r.y + r.cell, sx: r.x + r.cell, sy: r.y + r.cell, moved: true, cell: target };
  oldLine = game.draw.line;
  game.draw.line = function (ctx, text) { seen.push(String(text)); };
  game.draw.ghost(new StubCtx(), game.L, game);
  game.draw.line = oldLine;
  game.drag = null;
  B.removeUnit(dummy);
  check('从武将宽牌拖某一个字落到别的单位上时，拖动影子只显示这个字（不再显示整张武将）',
    seen.indexOf(cfg.units.HEROES[heroU.hero].name.charAt(0)) >= 0 && seen.indexOf(cfg.units.HEROES[heroU.hero].name) < 0, seen);
  // 2026-12-26：拖到空地/征兵栏/没悬停时，影子同样只画被拖的那一个字（不能整体搬走）
  seen = [];
  game.drag = { from: 'board', idx: c, x: r.x + r.cell, y: r.y + r.cell, sx: r.x + r.cell, sy: r.y + r.cell, moved: true, cell: -1 };
  game.draw.line = function (ctx, text) { seen.push(String(text)); };
  game.draw.ghost(new StubCtx(), game.L, game);
  game.draw.line = oldLine;
  game.drag = null;
  check('从武将宽牌拖字、未悬停棋盘格（拖向征兵栏/空地）时影子也只画这一个字',
    seen.indexOf(cfg.units.HEROES[heroU.hero].name.charAt(0)) >= 0 && seen.indexOf(cfg.units.HEROES[heroU.hero].name) < 0, seen);
})();
// 2026-12-26 用户裁决（界面操作）：武将只能一个字一个字地拖——拖到空地、拖进征兵栏都只动这一个字，可拆可合
(function () {
  var heroU = B.cellUnit[c], fr, target = -1, i;
  if (!heroU || heroU.kind !== 'hero') { check('武将单字拖到空地：拆开、不整张搬走', false, heroU && heroU.kind); return; }
  heroU.level = 2;   // 调成 2 级（蓝将上限 3），用来验证拆开后重组等级保留
  fr = B.freeCells();
  // 选一个不会让剩下的“张”和“苞”立刻重新拼成武将的空格（避开“张”右边和正下方）
  for (i = 0; i < fr.length; i++) {
    if (fr[i] === c || fr[i] === c + 1 || fr[i] === c + 8) continue;
    target = fr[i]; break;
  }
  drag(p, cellCenter(L, c + 1), cellCenter(L, target));
  p.run(150);
  check('武将单字拖到空地：只移动“苞”，武将拆开，“张”留在原格（不整张搬走）',
    B.cellUnit[target] && B.cellUnit[target].kind === 'char' && B.cellUnit[target].ch === '苞' &&
    B.cellUnit[c + 1] === null && B.cellUnit[c] && B.cellUnit[c].kind === 'char' && B.cellUnit[c].ch === '张',
    [B.cellUnit[target] && B.cellUnit[target].ch, B.cellUnit[c] && B.cellUnit[c].ch, B.cellUnit[c + 1]]);
  drag(p, cellCenter(L, target), center(L.hand[4]));
  p.run(150);
  check('武将单字拖到征兵栏：这一个字进征兵栏，“张”留在原格',
    B.bench[4] && B.bench[4].kind === 'char' && B.bench[4].ch === '苞' &&
    B.cellUnit[target] === null && B.cellUnit[c] && B.cellUnit[c].kind === 'char' && B.cellUnit[c].ch === '张',
    [B.bench[4] && B.bench[4].ch, B.cellUnit[target], B.cellUnit[c] && B.cellUnit[c].ch]);
  drag(p, center(L.hand[4]), cellCenter(L, c + 1));
  p.run(150);
  check('从征兵栏把“苞”拖回“张”旁边：重新组合成两格张苞、等级保留 2 级',
    B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'zhangbao' &&
    B.cellUnit[c].level === 2 && B.cellUnit[c + 1] === B.cellUnit[c] && !B.bench[4],
    [B.cellUnit[c] && B.cellUnit[c].hero, B.cellUnit[c] && B.cellUnit[c].level, B.bench[4]]);
})();
// 2026-12-23 用户第 3 条：点武将显示离下一级还有多久、进度如何
(function () {
  var heroU = B.cellUnit[c], savedSel = game.selected, savedInfo = game.unitInfoPick, txt, txt2;
  if (!heroU || heroU.kind !== 'hero') { check('点武将说明卡显示升级进度', false); return; }
  heroU.level = 1; heroU.exp = 30;   // 2026-12-27：经验以 0.1 为单位存整数 → 30 = 3.0 经验
  game.selected = { from: 'board', idx: c }; game.unitInfoPick = game.selected;
  p.run(32);
  txt = (game.visibleText || '').replace(/\|/g, ' ');
  check('点武将说明卡：等级/攻击力/攻速同一行（不写射程和攻击间隔）、主动技能写当前伤害、武器效果用短说明、经验值 (x.x/y)',
    /等级 1\/3　攻击力 [0-9]+\.[0-9][0-9]　攻速 [0-9]+\.[0-9][0-9]/.test(txt) && !/射程/.test(txt) && !/攻击间隔/.test(txt) &&
    /主动技能「燕人三连刺」：每 5 次普攻释放。/.test(txt) && /每下 5 伤害/.test(txt) && /武器效果：/.test(txt) &&
    /攻击力 [0-9]+\.[0-9][0-9]　攻速/.test(txt) && /经验值：\(3\.0\/10\)/.test(txt) && /击杀 \+1/.test(txt) && /助攻 \+/.test(txt), txt.slice(-320));
  heroU.level = 3; heroU.exp = 0;
  p.run(32);
  txt2 = (game.visibleText || '').replace(/\|/g, ' ');
  check('满级武将说明卡显示已满级', /经验值：已满级（Lv\.3）/.test(txt2), txt2.slice(-220));
  heroU.level = 1; heroU.exp = 0;
  game.selected = savedSel; game.unitInfoPick = savedInfo;
})();
// 2026-12-23 用户确认第 4 条：技能释放进度填充到整个棋子背景（按 u.hits / skill.every）
(function () {
  var h1 = game.draw.skillProgress({ kind: 'hero', hero: 'zhangliao', level: 1, hits: 3, weaponQuality: 'white' }, game, 0);
  var h2 = game.draw.skillProgress({ kind: 'hero', hero: 'zhangliao', level: 1, hits: 4, weaponQuality: 'white' }, game, 0);
  var h0 = game.draw.skillProgress({ kind: 'hero', hero: 'zhangbao', level: 1, hits: 2, weaponQuality: 'white' }, game, 0);
  check('技能进度按已命中次数/触发次数计算（张辽 3/5=60%，4/5 进入下一击就绪）',
    h1 && h1.every === 5 && h1.hits === 3 && Math.abs(h1.ratio - 0.6) < 1e-9 && !h1.ready && h2 && h2.ready, { h1: h1, h2: h2 });
  check('2026-12-26 v3：张苞也有主动技能，进度 = 2/5', h0 && h0.every === 5 && h0.hits === 2 && Math.abs(h0.ratio - 0.4) < 1e-9, h0);
  check('没有技能的单位不显示技能进度背景填充', game.draw.skillProgress({ kind: 'hero', hero: 'zhangliao', level: 1, hits: 2, weapon: 'qili', weaponQuality: 'white' }, game, 0) === null);
  var fillsCss = [], fctx = new StubCtx(), fakeU = { kind: 'hero', hero: 'zhangliao', level: 1, hits: 3, cell: 36, ext: 2, dir: 0, weaponQuality: 'white' };
  fctx.fillRect = function () { fillsCss.push(String(this.fillStyle)); };
  game.draw.unitTile(fctx, { x: 100, y: 200, w: 100, h: 100 }, fakeU, game, 0);
  check('张辽 3/5 时两格棋子背景都铺上青将色填充', fillsCss.filter(function (s) { return /47,\s*154,\s*148/.test(s); }).length >= 2, fillsCss);
})();
if (troopCell >= 0) {
  p.touch('down', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
  p.touch('up', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
  check('点小兵选中', game.selected && game.selected.from === 'board' && game.selected.idx === troopCell, game.selected);
  // 2026-12-21 第 12 条：点单位显示基础说明卡（非阻塞，不影响后续开营帐）
  check('点单位显示基础说明卡（记录 unitInfoPick）', game.unitInfoPick && game.unitInfoPick.idx === troopCell, game.unitInfoPick);
  p.run(32);
  var troopInfoText = (game.visibleText || '').replace(/\|/g, ' ');
  check('基础说明卡：等级/攻击力/攻速同一行，用攻速不用攻击间隔、不写射程，并写技能', /等级 1　攻击力 6\.00　攻速 1\.43/.test(troopInfoText) &&
    !/射程/.test(troopInfoText) && !/攻击间隔/.test(troopInfoText) && /技能：无（普通攻击）/.test(troopInfoText), troopInfoText.slice(-180));
  tapButton(p, game, 'camp');
  p.run(32);
  // 2026-12-21 农民暂不做：营帐里没有"农"按钮，只有练兵、撤兵、继续
  check('打开营帐，里面有练兵、撤兵、继续（农民暂不做，无农按钮）', ['campTrain', 'campSell', 'closeCamp'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }) && !game.buttons.some(function (b) { return b.id === 'campFarm'; }), game.buttons.map(function (b) { return b.id; }));
  var train0 = B.trainLeft;
  tapButton(p, game, 'campTrain');
  p.run(150);
  check('营帐里点练兵：次数减少、小兵升级', B.trainLeft === train0 - 1 && game.overlay === null, { left: B.trainLeft, overlay: game.overlay });
  // 再选中一个单位，打开营帐撤兵
  troopCell = -1;
  for (i = 0; i < B.cellUnit.length; i++) if (B.cellUnit[i] && B.cellUnit[i].kind !== 'hero') { troopCell = i; break; }
  if (troopCell >= 0) {
    var gold0 = B.gold, lv0 = B.cellUnit[troopCell].level;
    game.selected = null;
    game.pickCur = null;
    p.touch('down', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
    p.touch('up', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
    tapButton(p, game, 'camp');
    p.run(32);
    tapButton(p, game, 'campSell');
    p.run(150);
    check('营帐里点撤兵：单位消失、退馒头', !B.cellUnit[troopCell] && B.gold === gold0 + lv0 * cfg.eco.sellRefundPerLevel, { cell: B.cellUnit[troopCell], gold: B.gold, want: gold0 + lv0 * cfg.eco.sellRefundPerLevel });
  } else check('营帐里点撤兵：单位消失、退馒头', false);
  // 农：2026-12-21 农民暂不做（被动技能体系第二版再做）——营帐无农按钮，强制触发也不进放农民模式
  B.gold = 100;
  tapButton(p, game, 'camp');
  p.run(32);
  check('营帐里没有农按钮（农民暂不做）', !game.buttons.some(function (b) { return b.id === 'campFarm'; }), game.buttons.map(function (b) { return b.id; }));
  game.action('campFarm');
  p.run(32);
  check('强制触发 campFarm 也不会进入放农民模式', game.farmerMode === false, { farmer: game.farmerMode, overlay: game.overlay });
  tapButton(p, game, 'closeCamp');
  p.run(32);
}

console.log('[点选兵种：点空格不移动（用户问题 1）]');
// 清空棋盘，摆两个同级刀兵 + 留空格，验证「点选兵种 → 点空格只取消选中」「点另一个兵才合成/交换」
(function (BB) { while (BB.units.length) BB.removeUnit(BB.units[0]); })(B);
var tapFs = B.freeCells(), tapA = tapFs[0], tapB = tapFs[1];
B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: tapA });
B.addUnit({ kind: 'troop', type: 'dao', level: 1, cell: tapB });
p.run(32);
var tapEmpty = B.freeCells()[0];
game.selected = null; game.unitInfoPick = null;
p.touch('down', cellCenter(L, tapA).x, cellCenter(L, tapA).y);
p.touch('up', cellCenter(L, tapA).x, cellCenter(L, tapA).y);
p.run(32);
check('点棋盘兵种：选中并显示说明卡', game.selected && game.selected.from === 'board' && game.selected.idx === tapA && game.unitInfoPick && game.unitInfoPick.idx === tapA, game.selected);
check('点选棋盘兵种时不再显示可移动落点提示（移动靠拖动）', game.hintsFor(game.selected) === null, game.hintsFor(game.selected));
var pend0 = game.battle.pending.length;
var keepU = B.cellUnit[tapA];
p.touch('down', cellCenter(L, tapEmpty).x, cellCenter(L, tapEmpty).y);
p.touch('up', cellCenter(L, tapEmpty).x, cellCenter(L, tapEmpty).y);
p.run(32);
check('选中棋盘兵种后再点空格：兵不移动、没有派发移动命令、只取消选中',
  B.cellUnit[tapA] === keepU && !B.cellUnit[tapEmpty] && game.battle.pending.length === pend0 && game.selected === null && game.unitInfoPick === null,
  { still: !!B.cellUnit[tapA], moved: !!B.cellUnit[tapEmpty], pending: game.battle.pending.length - pend0, selected: game.selected });
// 点另一个有兵的格：切换选中到那个兵，不移动、不合并（拖动才会移动/合成）
p.touch('down', cellCenter(L, tapA).x, cellCenter(L, tapA).y);
p.touch('up', cellCenter(L, tapA).x, cellCenter(L, tapA).y);
p.touch('down', cellCenter(L, tapB).x, cellCenter(L, tapB).y);
p.touch('up', cellCenter(L, tapB).x, cellCenter(L, tapB).y);
p.run(32);
check('点选兵种后再点另一个有兵格：切换选中到新兵、不派发移动/合成命令',
  game.selected && game.selected.from === 'board' && game.selected.idx === tapB && B.cellUnit[tapA] && B.cellUnit[tapB] &&
  B.cellUnit[tapB].level === 1 && game.battle.pending.length === pend0,
  { selected: game.selected, aLv: B.cellUnit[tapA] && B.cellUnit[tapA].level, bLv: B.cellUnit[tapB] && B.cellUnit[tapB].level, pending: game.battle.pending.length - pend0 });
// 拖动仍能正常移动/合成：把 A 拖到 B 上应合并成 2 级
drag(p, cellCenter(L, tapA), cellCenter(L, tapB));
var tapGuard = 0;
while (game.battle.pending.length && tapGuard++ < 200) game.step();
p.run(32);
check('拖动 A 到 B：仍能合成升级（刀兵 1+1 → 2 级）',
  B.cellUnit[tapB] && B.cellUnit[tapB].kind === 'troop' && B.cellUnit[tapB].level === 2 && !B.cellUnit[tapA],
  { a: B.cellUnit[tapA], b: B.cellUnit[tapB] && B.cellUnit[tapB].level });
// 点征兵栏的牌再点空格：仍然直接上阵（保留原流程）
B.bench[0] = { kind: 'troop', type: 'gong', level: 1 };
p.run(32);
var placeC = B.freeCells()[0];
p.touch('down', center(L.hand[0]).x, center(L.hand[0]).y);
p.touch('up', center(L.hand[0]).x, center(L.hand[0]).y);
p.run(32);
check('点征兵栏兵牌：选中', game.selected && game.selected.from === 'bench' && game.selected.idx === 0, game.selected);
p.touch('down', cellCenter(L, placeC).x, cellCenter(L, placeC).y);
p.touch('up', cellCenter(L, placeC).x, cellCenter(L, placeC).y);
tapGuard = 0;
while (game.battle.pending.length && tapGuard++ < 200) game.step();
p.run(32);
check('点征兵栏兵牌后再点空格：可正常上阵（保留点选放置）',
  B.cellUnit[placeC] && B.cellUnit[placeC].kind === 'troop' && B.cellUnit[placeC].type === 'gong' && !B.bench[0],
  { placed: B.cellUnit[placeC] && B.cellUnit[placeC].type, bench: B.bench[0] });
check('棋盘/征兵牌上的自绘兵种字仍能被可见文字捕获（刀/弓）',
  /刀/.test(game.visibleText || '') && /弓/.test(game.visibleText || ''), (game.visibleText || '').slice(-120));

console.log('[武器碎片掉落与拾取]');
(function () {
  var bt = game.battle, R = game.L.board, wx = 3500, wy = 7500;
  var sx = layout.px(R, wx), sy = layout.py(R, wy), oy = layout.py(R, wy - 4500), g2 = 0;
  game.data.shards = { dugu: 9 };
  bt.drops.push({ id: 9001, b: 0, d: 'dugu', x: wx, y: wy, madeTick: bt.tick, expireTick: bt.tick + 600, picked: false });
  bt.drops.push({ id: 9002, b: 1, d: 'longdan', x: wx, y: wy - 4500, madeTick: bt.tick, expireTick: bt.tick + 600, picked: false });
  p.run(32);
  check('战场画出我方与对手的武器碎片小签', /碎/.test(game.visibleText || '') && /独孤九剑/.test(game.visibleText || '') && /对手/.test(game.visibleText || ''), (game.visibleText || '').slice(-180));
  // 点对手碎片：捡不了，不入账
  p.touch('down', sx, oy); p.touch('up', sx, oy);
  p.run(32);
  check('点对手掉落的碎片提示捡不了且不入账', /捡不了/.test(game.toastMsg || '') && !game.data.shards.longdan, { toast: game.toastMsg, shards: game.data.shards });
  // 点我方碎片：拾取后 9+1=10 自动合成 1 把武器
  var beforeW = Object.keys(game.data.weapons).length;
  p.touch('down', sx, sy); p.touch('up', sx, sy);
  while (game.battle.pending.length && g2++ < 30) game.step();
  p.run(32);
  check('点我方碎片：拾取入账，满 10 自动合成 1 把武器并进入新武器提示',
    !game.data.shards.dugu && Object.keys(game.data.weapons).length === beforeW + 1 &&
    game.data.newWeapons.length >= 1 && /合成/.test(game.toastMsg || ''),
    { shards: game.data.shards, toast: game.toastMsg, nw: game.data.newWeapons, w: Object.keys(game.data.weapons).length - beforeW });
  // 不捡的碎片到期消失，不进入背包
  var beforeShards = JSON.stringify(game.data.shards);
  bt.drops.push({ id: 9003, b: 0, d: 'qili', x: wx, y: wy, madeTick: bt.tick, expireTick: bt.tick + 2, picked: false });
  game.step(); game.step(); game.step();
  check('不捡的碎片到期消失、不进入背包', bt.drops.every(function (dr) { return dr.id !== 9003; }) &&
    JSON.stringify(game.data.shards) === beforeShards, { drops: bt.drops, shards: game.data.shards });
  game.data.shards = {};
})();

console.log('[暂停与说明]');
tapButton(p, game, 'pause');
check('暂停面板打开', game.overlay === 'pause');
tapButton(p, game, 'help');
p.run(32);
check('暂停里能打开玩法说明', game.overlay === 'help' && game.buttons.some(function (b) { return b.id === 'closeHelpBattle'; }));
tapButton(p, game, 'closeHelpBattle');
p.run(32);
check('关掉说明回到暂停', game.overlay === 'pause');
tapButton(p, game, 'resume');
p.run(64);
check('继续游戏', game.overlay === null);

console.log('[打到结算]');
game.quiet = true;
var guard = 0;
while (!game.battle.ended && guard++ < 40000) game.step();
game.quiet = false;
p.run(1800);
check('对局能自己打完并弹出战报', !!game.result && game.overlay === 'result', [game.overlay, game.battle && game.battle.tick]);
var resultPlain = (game.visibleText || '').replace(/\|/g, '');
check('战报里有胜负、波次、奖励与敌方最小等级变化', /胜利|败北|平局/.test(resultPlain) && /打到第/.test(resultPlain) && /敌方最小等级/.test(resultPlain) && /碎片/.test(resultPlain), game.visibleText);
var plays = game.data.plays;
tapButton(p, game, 'home');
p.run(32);
check('战报回主页', game.screen === 'home' && game.battle === null);
// 打完一局后打开武器背包：v0.6.26 起整把武器来自碎片合成，没有合成就不弹“新武器”
game.data.newWeapons = [];
tapButton(p, game, 'weapons');
p.run(32);
check('没有新合成武器时武器页不弹“新武器”', game.overlay === null, game.overlay);
tapButton(p, game, 'back');
game.data.newWeapons = [Object.keys(game.data.weapons)[0]];
tapButton(p, game, 'weapons');
p.run(32);
check('有合成的新武器时武器页弹出“新武器”', game.overlay === 'newWeapons' && game.data.newWeapons.length > 0, { overlay: game.overlay, n: game.data.newWeapons.length });
tapButton(p, game, 'acceptNewWeapons');
p.run(32);
check('收下后清空新武器提示', game.overlay === null && game.data.newWeapons.length === 0, game.data.newWeapons);
tapButton(p, game, 'back');
var p2 = new Platform();
p2.store = p.store;
var g2 = boot(p2);
check('重新打开后局数和刀币还在', g2.data.plays === plays && g2.data.coins >= 0, { plays: g2.data.plays, coins: g2.data.coins });

// ---------- 新版：段位 / 体力 / 技能抽奖 / 匹配队列 / 主动技按钮 / 好友约战 ----------
console.log('[新版：段位与技能抽奖界面]');
var p3 = new Platform();
var g3 = boot(p3);
p3.run(200);
check('新档：0 刀币、10 体力、士兵 1-1', g3.data.coins === 0 && g3.data.energy === 10 &&
  g3.rank().label === '士兵 1-1' && g3.rank().name === '士兵' && g3.rank().next,
  { coins: g3.data.coins, energy: g3.data.energy, label: g3.rank().label });
check('主页有技能入口（可点）', g3.buttons.some(function (b) { return b.id === 'skills'; }),
  g3.buttons.map(function (b) { return b.id; }));
tapButton(p3, g3, 'skills');
p3.run(32);
var skText = (g3.visibleText || '').replace(/\|/g, ' ');
check('技能页：主动 2 槽 / 被动 3 槽、固定 1 级每天 0 点清空、商店/转盘双 tab',
  g3.screen === 'skills' && /上阵槽位/.test(skText) && /固定 1 级 · 每天 0 点清空/.test(skText) &&
  /今日背包/.test(skText) && /当前没有可用补给机会/.test(skText) &&
  !/分享抽奖/.test(skText) && !/20 刀币抽一次/.test(skText) &&
  ['skillClose', 'skillTabShop', 'skillTabDraw'].every(function (id) { return g3.buttons.some(function (b) { return b.id === id; }); }) &&
  g3.buttons.filter(function (b) { return /^skillSlotTap:/.test(b.id); }).length === 5,
  { screen: g3.screen, ids: g3.buttons.map(function (b) { return b.id; }), text: skText.slice(0, 240) });
check('新玩家无局后奖励：不出现旧的免费抽奖钮', !g3.buttons.some(function (b) { return b.id === 'skillDrawFree'; }),
  g3.buttons.map(function (b) { return b.id; }));

// D5：商店购买与转盘抽奖共用 1 次机会，双仓互不清洗；抽奖必须先看完广告，未确认不装槽
g3.data.skillReward = { open: true, mode: '' };
g3.data.skillShopOffer = null;
g3.data.skillDrawResult = null;
p3.run(32);
check('有局后奖励时切商店 tab 自动展开 3 个候选，同时可切转盘 tab',
  tapButton(p3, g3, 'skillTabShop') && !!g3.data.skillShopOffer && g3.data.skillShopOffer.ids.length === 3 &&
  g3.buttons.some(function (b) { return b.id === 'skillTabDraw'; }),
  { shop: g3.data.skillShopOffer, ids: g3.buttons.map(function (b) { return b.id; }) });
var shopBeforeDraw = JSON.stringify(g3.data.skillShopOffer);
tapButton(p3, g3, 'skillTabDraw');
p3.run(32);
tapButton(p3, g3, 'postDraw');
p3.run(32);
check('广告没接入（adReady=false）点随机抽奖：提示不能抽、机会与商店候选都保留',
  /广告暂未接入/.test(g3.toastMsg || '') && g3.data.skillDrawResult === null &&
  g3.data.skillReward.open === true && JSON.stringify(g3.data.skillShopOffer) === shopBeforeDraw,
  { toast: g3.toastMsg, draw: g3.data.skillDrawResult, shop: g3.data.skillShopOffer });
var adCalls = 0;
p3.showAd = function (cb) { adCalls++; cb(true); };
p3.adReady = true;
var skillsBeforeDraw3 = JSON.stringify(g3.data.skills);
p3.run(32);
tapButton(p3, g3, 'postDraw');
p3.run(32);
check('看完广告后出转盘动画与抽中结果仓，但不自动装槽、商店候选不被洗掉',
  adCalls === 1 && !!g3.wheelSpin && !!g3.data.skillDrawResult &&
  g3.data.skillReward.open === true && JSON.stringify(g3.data.skillShopOffer) === shopBeforeDraw &&
  JSON.stringify(g3.data.skills) === skillsBeforeDraw3 &&
  g3.buttons.some(function (b) { return b.id === 'wheelSkip'; }),
  { calls: adCalls, wheel: !!g3.wheelSpin, draw: g3.data.skillDrawResult, shopKept: JSON.stringify(g3.data.skillShopOffer) === shopBeforeDraw });
tapButton(p3, g3, 'wheelSkip');
p3.run(32);
check('跳过转盘后显示「确认装备 / 取消不替换」，仍未装槽',
  !g3.wheelSpin && g3.buttons.some(function (b) { return b.id === 'skillDrawConfirm'; }) &&
  g3.buttons.some(function (b) { return b.id === 'skillSkipOffer'; }) &&
  JSON.stringify(g3.data.skills) === skillsBeforeDraw3,
  g3.buttons.map(function (b) { return b.id; }));
tapButton(p3, g3, 'skillDrawConfirm');
p3.run(32);
var st3 = g3.skillState();
check('确认抽中才免费装 Lv.1 槽并进背包，双仓清空、机会关闭',
  st3.reward.open === false && st3.shopOffer === null && st3.drawResult === null &&
  (st3.skills.active.some(function (x) { return !!x && x.level === 1; }) ||
   st3.skills.passive.some(function (x) { return !!x && x.level === 1; })) &&
  g3.data.skillBag.length >= 1,
  { skills: st3.skills, bag: g3.data.skillBag, toast: g3.toastMsg });

// 三选一商店购买：3 个候选、按标价扣刀币、固定 Lv.1
g3.data.skillReward = { open: true, mode: '' };
g3.data.skillShopOffer = null;
g3.data.skillDrawResult = null;
g3.data.coins = 100;
p3.run(32);
tapButton(p3, g3, 'skillTabShop');
p3.run(32);
var shop3 = g3.data.skillShopOffer;
var buyIdx3 = 0;
if (shop3 && shop3.adFree === 0) buyIdx3 = 1;
check('商店 3 选 1：3 个不重复候选，每个都有价格按钮',
  !!shop3 && shop3.ids.length === 3 &&
  g3.buttons.filter(function (b) { return /^skillBuy:\d$/.test(b.id); }).length === 3,
  { offer: shop3, ids: g3.buttons.map(function (b) { return b.id; }) });
var price3 = shop3 ? shop3.prices[buyIdx3] : 0;
tapButton(p3, g3, 'skillBuy:' + buyIdx3);
p3.run(32);
check('买下 1 个技能：按标价扣刀币、固定 Lv.1、奖励关闭',
  g3.data.skillReward.open === false && g3.data.coins === 100 - price3 && g3.data.skillShopOffer === null &&
  g3.data.skillBag.indexOf(shop3.ids[buyIdx3]) >= 0,
  { coins: g3.data.coins, price: price3, reward: g3.data.skillReward, bag: g3.data.skillBag, toast: g3.toastMsg });

// 三选一广告免费名额
g3.data.skillReward = { open: true, mode: '' };
g3.data.skillShopOffer = null;
g3.data.skillDrawResult = null;
g3.data.coins = 0;
p3.run(32);
tapButton(p3, g3, 'skillTabShop');
p3.run(32);
g3.data.skillShopOffer.adFree = 1;
g3.data.skillShopOffer.adFreePaid = false;
p3.run(32);
check('出现“看广告免费”按钮', g3.buttons.some(function (b) { return b.id === 'skillAdFree:1'; }),
  g3.buttons.map(function (b) { return b.id; }));
var adBefore = adCalls;
tapButton(p3, g3, 'skillAdFree:1');
p3.run(32);
check('看广告免费拿：走广告钩子、不扣刀币、奖励关闭',
  adCalls === adBefore + 1 && g3.data.coins === 0 && g3.data.skillReward.open === false && g3.data.skillShopOffer === null,
  { calls: adCalls, coins: g3.data.coins, reward: g3.data.skillReward, toast: g3.toastMsg });

// D4 + D5：固定 1 级、同名不再升级；满槽需选槽替换，取消购买保留机会与刀币
g3.data.skills.active = [{ id: 'gongsufu', level: 1 }, { id: 'shenbingfu', level: 1 }];
g3.data.skills.passive = [{ id: 'nongmin', level: 1 }, null, null];
g3.data.skillBag = ['gongsufu', 'shenbingfu', 'nongmin'];
g3.data.skillReward = { open: true, mode: 'shop' };
g3.data.skillShopOffer = { ids: ['maobi', 'nongmin', 'dilei'], mode: 'shop', prices: [30, 30, 30], adFree: -1, adFreePaid: false };
g3.data.skillDrawResult = null;
g3.data.coins = 100;
g3.skillReplace = null;
p3.run(32);
tapButton(p3, g3, 'skillBuy:0');
p3.run(32);
check('主动槽满时点价格进入选槽预览，不扣刀币、不消耗机会',
  !!g3.skillReplace && g3.skillReplace.type === 'active' && g3.data.coins === 100 &&
  g3.data.skillReward.open === true && /槽位已满/.test(g3.toastMsg || ''),
  { replace: g3.skillReplace, coins: g3.data.coins, toast: g3.toastMsg });
tapButton(p3, g3, 'skillReplaceCancel');
p3.run(32);
check('取消购买保留机会与商店候选', !g3.skillReplace && g3.data.skillReward.open === true &&
  !!g3.data.skillShopOffer && g3.data.coins === 100, { toast: g3.toastMsg });
tapButton(p3, g3, 'skillBuy:0');
p3.run(32);
tapButton(p3, g3, 'skillSlotTap:active:0');
p3.run(32);
check('选主动槽完成替换：固定 Lv.1、扣价、双仓与机会同清',
  g3.data.skills.active[0].id === 'maobi' && g3.data.skills.active[0].level === 1 &&
  g3.data.skills.active[1].id === 'shenbingfu' && g3.data.coins === 70 &&
  g3.data.skillReward.open === false && g3.data.skillShopOffer === null,
  { active: g3.data.skills.active, coins: g3.data.coins, reward: g3.data.skillReward });
g3.data.skillReward = { open: true, mode: 'shop' };
g3.data.skillShopOffer = { ids: ['nongmin', 'dilei', 'baozi'], mode: 'shop', prices: [30, 30, 25], adFree: -1, adFreePaid: false };
g3.data.coins = 100;
p3.run(32);
tapButton(p3, g3, 'skillBuy:0');
p3.run(32);
check('同名技能不升级（固定 1 级、当日不重复获得）',
  g3.data.skills.passive[0].id === 'nongmin' && g3.data.skills.passive[0].level === 1 &&
  g3.data.coins === 100 && g3.data.skillReward.open === true && /已经获得过/.test(g3.toastMsg || ''),
  { passive: g3.data.skills.passive, coins: g3.data.coins, toast: g3.toastMsg });
tapButton(p3, g3, 'skillClose');
p3.run(32);
check('技能页返回主页（保留未用机会）', g3.screen === 'home' && g3.data.skillReward.open === true, g3.screen);

console.log('[新版：匹配页与主动技释放]');
// 士兵段位：不进队列，直接展示对手段位后再开战
g3.data.energy = 10;
g3.data.skills.active = [{ id: 'baozi', level: 1 }, null];
p3.run(32);
tapButton(p3, g3, 'start');
p3.run(32);
check('士兵开局：扣 1 体力和进入匹配页', g3.data.energy === 9 && g3.screen === 'match' && g3.match && g3.match.state === 'reveal',
  { energy: g3.data.energy, screen: g3.screen, state: g3.match && g3.match.state });
var mText = (g3.visibleText || '').replace(/\|/g, ' ');
check('匹配页不暴露对手来源（无真人/电脑/镜像/机器人字样）', /正在进入战场/.test(mText) && /胜率/.test(mText) &&
  !/真人|电脑|镜像|机器人|人机/.test(mText), mText.slice(0, 200));
p3.run(3200);
check('匹配展示结束自动进入战斗（过渡 3000ms）', g3.screen === 'battle' && !!g3.battle && g3.battle.boards[0].activeSkills.length === 2 &&
  g3.battle.boards[0].activeSkills[0] && g3.battle.boards[0].activeSkills[0].id === 'baozi',
  { screen: g3.screen, active: g3.battle && g3.battle.boards[0].activeSkills });
p3.run(2800);
var B3 = g3.battle.boards[0];
check('战斗页右上角有主动技按钮 active:0', g3.overlay !== 'intro' && g3.buttons.some(function (b) { return b.id === 'active:0'; }),
  g3.buttons.map(function (b) { return b.id; }).filter(function (id) { return /^active/.test(id); }));
var heartsBefore3 = B3.hearts;
tapButton(p3, g3, 'active:0');
p3.run(320);
check('点 active:0 释放包子：阿斗命数变化 1 条且进入冷却',
  (B3.hearts === heartsBefore3 + 1 || B3.hearts === Math.max(0, heartsBefore3 - 1) || B3.hearts === Math.min(B3.maxHearts, heartsBefore3 + 1)) &&
  B3.activeSkills[0].cd > 0,
  { before: heartsBefore3, after: B3.hearts, cd: B3.activeSkills[0].cd });
tapButton(p3, g3, 'active:0');
p3.run(32);
check('冷却中再点：提示冷却中、不重复释放', /冷却中/.test(g3.toastMsg || '') && B3.activeSkills[0].cd > 0,
  { toast: g3.toastMsg, cd: B3.activeSkills[0].cd });
p3.run(4000);

// 校尉以上：先进真人匹配队列，5 秒没人 → 同地图同段位镜像
console.log('[新版：校尉以上匹配队列]');
var p8 = new Platform();
var g8 = boot(p8);
p8.run(200);
g8.data.stars = 75; // 校尉 1-1 的门槛
g8.data.skills.active[0] = { id: 'gongsufu', level: 1 };
var matchCalls = [], lastMatchCb = null;
p8.findRealMatch = function (opts, cb) { matchCalls.push(opts); lastMatchCb = cb; };
p8.run(32);
check('校尉段位核对', g8.rank().name === '校尉' && g8.rank().index === 5 && g8.rank().label === '校尉 1-1', g8.rank());
tapButton(p8, g8, 'start');
p8.run(32);
check('校尉开局：进入匹配队列并请求真人匹配（不超 5 秒）', g8.screen === 'match' && g8.match.state === 'queue' &&
  matchCalls.length === 1 && matchCalls[0].timeoutMs === 5000 && matchCalls[0].mapId === g8.match.mapId &&
  matchCalls[0].rankIndex === 5, { state: g8.match && g8.match.state, calls: matchCalls });
var qText = (g8.visibleText || '').replace(/\|/g, ' ');
check('队列界面同样不显示真人/匹配中/镜像等字样', !/真人|镜像|机器人|电脑|人机|匹配中/.test(qText), qText.slice(0, 160));
p8.run(5200);
check('5 秒没人应战：落到同图同段位镜像并进入揭示', g8.match.state === 'reveal' && g8.match.oppRankName &&
  g8.match.oppRankName.split(' ')[0] === g8.rank().name && g8.match.oppSkills &&
  JSON.stringify(g8.match.oppSkills) === JSON.stringify(g8.match.mySkills),
  { state: g8.match.state, opp: g8.match.oppRankName, mine: g8.rank().label });
p8.run(3200);
check('揭示结束进入战斗（过渡 3000ms）', g8.screen === 'battle' && !!g8.battle, g8.screen);
// 真人匹配回调：把服务端给的对手接进战斗
g8.goHome();
p8.run(64);
tapButton(p8, g8, 'start');
p8.run(32);
check('再次开局重新进队列', g8.screen === 'match' && g8.match.state === 'queue' && matchCalls.length === 2, { calls: matchCalls.length, state: g8.match && g8.match.state });
if (lastMatchCb) lastMatchCb({ stars: 80, rate: '61.5', skills: { active: [{ id: 'gongsufu', level: 2 }, null], passive: [] } });
p8.run(32);
check('真人匹配回调：对手段位/胜率/技能用服务端数据', g8.match.state === 'reveal' && g8.match.oppStars === 80 &&
  g8.match.oppRate === '61.5' && g8.match.oppRankName === '校尉 2-3', { stars: g8.match.oppStars, rate: g8.match.oppRate, name: g8.match.oppRankName });
p8.run(3200);
check('外部对手进战斗：对手技能装进 AI 方并按 D4 固定压为 1 级', g8.screen === 'battle' &&
  g8.battle.boards[1].activeSkills[0] && g8.battle.boards[1].activeSkills[0].id === 'gongsufu' && g8.battle.boards[1].activeSkills[0].level === 1,
  g8.battle && g8.battle.boards[1].activeSkills);
// 跳过匹配：等待中点跳过立刻开打
g8.goHome();
p8.run(64);
tapButton(p8, g8, 'start');
p8.run(32);
tapButton(p8, g8, 'skipMatch');
p8.run(32);
check('队列里点跳过匹配：立刻开打', g8.screen === 'battle' && !!g8.battle, { screen: g8.screen, state: g8.match && g8.match.state });

console.log('[新版：战报与好友约战]');
// 把这一局打完看战报
g8.quiet = true;
var guard8 = 0;
while (!g8.battle.ended && guard8++ < 40000) g8.step();
g8.quiet = false;
p8.run(1800);
var rp8 = (g8.visibleText || '').replace(/\|/g, '');
check('战报结算：直接弹出共用补给面板（商店 3 候选 + 转盘双 tab + 槽位条）',
  g8.overlay === 'result' && g8.screen === 'battle' &&
  /战报结算/.test(rp8) && /战后补给/.test(rp8) && /刀币 \+/.test(rp8) &&
  !!g8.data.skillShopOffer && g8.data.skillShopOffer.ids.length === 3 &&
  ['merchantClose', 'restart', 'roster', 'home', 'skillTabShop', 'skillTabDraw',
   'skillSlotTap:active:0', 'skillSlotTap:passive:2'].every(function (id) {
    return g8.buttons.some(function (b) { return b.id === id; });
  }) && g8.buttons.filter(function (b) { return /^skillBuy:\d$/.test(b.id); }).length === 3,
  { overlay: g8.overlay, screen: g8.screen, offer: g8.data.skillShopOffer, text: rp8.slice(0, 260), ids: g8.buttons.map(function (b) { return b.id; }) });
p8.run(32);
var buyIdx8 = g8.data.skillShopOffer.adFree === 0 ? 1 : 0;
var price8 = g8.data.skillShopOffer.prices[buyIdx8];
var offerId8 = g8.data.skillShopOffer.ids[buyIdx8];
g8.data.coins = 100;
tapButton(p8, g8, 'skillBuy:' + buyIdx8);
p8.run(32);
var rp8b = (g8.visibleText || '').replace(/\|/g, '');
check('战报里商店购买：按标价扣刀币、固定 Lv.1、不跳页',
  g8.screen === 'battle' && g8.overlay === 'result' && g8.data.skillReward.open === false &&
  g8.data.skillShopOffer === null && g8.data.coins === 100 - price8 &&
  g8.data.skillBag.indexOf(offerId8) >= 0 &&
  !g8.buttons.some(function (b) { return /^skillBuy:/.test(b.id); }),
  { screen: g8.screen, overlay: g8.overlay, coins: g8.data.coins, price: price8, reward: g8.data.skillReward, toast: g8.toastMsg, text: rp8b.slice(0, 200) });
// 同一份战报里补测转盘：看完广告出转盘动画，未确认不装槽，确认后才成交
g8.data.skillReward = { open: true, mode: '' };
g8.data.skillShopOffer = null;
g8.data.skillDrawResult = null;
g8.skillViewMode = 'draw';
p8.run(32);
p8.adReady = true;
p8.showAd = function (cb) { cb(true); };
var skillsBeforeDraw8 = JSON.stringify(g8.data.skills);
tapButton(p8, g8, 'postDraw');
p8.run(32);
check('战报里点转盘抽奖：看完广告出转盘轮转动画，未确认不装槽',
  g8.screen === 'battle' && g8.overlay === 'result' && g8.data.skillReward.open === true &&
  !!g8.data.skillDrawResult && JSON.stringify(g8.data.skills) === skillsBeforeDraw8 &&
  !!g8.wheelSpin && /转盘抽奖/.test((g8.visibleText || '').replace(/\|/g, '')) &&
  g8.buttons.some(function (b) { return b.id === 'wheelSkip'; }),
  { screen: g8.screen, overlay: g8.overlay, reward: g8.data.skillReward, draw: g8.data.skillDrawResult, wheel: !!g8.wheelSpin, ids: g8.buttons.map(function (b) { return b.id; }) });
p8.run(2680);
var wt8 = (g8.visibleText || '').replace(/\|/g, '');
check('转盘转完停在抽到的技能上并展示结果', !!g8.wheelSpin && /抽中|抽到|待你确认/.test(wt8), { wheel: !!g8.wheelSpin, text: wt8.slice(-140) });
tapButton(p8, g8, 'wheelSkip');
p8.run(32);
check('跳过转盘后回到战报补给面板并显示确认装备', !g8.wheelSpin &&
  g8.buttons.some(function (b) { return b.id === 'skillDrawConfirm'; }),
  { wheel: !!g8.wheelSpin, ids: g8.buttons.map(function (b) { return b.id; }) });
tapButton(p8, g8, 'skillDrawConfirm');
p8.run(32);
check('确认抽中才装 Lv.1 槽并关闭机会', g8.data.skillReward.open === false &&
  g8.data.skillDrawResult === null &&
  (g8.data.skills.active.some(function (x) { return !!x && x.level === 1; }) ||
   g8.data.skills.passive.some(function (x) { return !!x && x.level === 1; })),
  { skills: g8.data.skills, reward: g8.data.skillReward, toast: g8.toastMsg });
tapButton(p8, g8, 'home');
p8.run(32);
check('战报回到主页（保留未用机会）', g8.screen === 'home', g8.screen);
// 道具仅当天有效：在线跨过本地 0 点后清空技能并提示
var dayT8 = meta.dateKey(p8.now());
g8.data.skills.active[0] = { id: 'gongsufu', level: 1 };
g8.data.skillsDay = dayT8;
g8.persist();
p8.t += 24 * 60 * 60 * 1000;
p8.run(120);
check('在线跨过 0 点：道具每天重置清空并提示', g8.data.skills.active[0] === null &&
  g8.data.skillsDay !== dayT8 && /今日技能与补给机会已重置/.test(g8.toastMsg || ''),
  { skills: g8.data.skills, day: g8.data.skillsDay, oldDay: dayT8, toast: g8.toastMsg });

// 我发出约战加好友应战
var p5 = new Platform();
var g5 = boot(p5);
p5.run(200);
g5.data.stars = 45; // 百户 1-1
g5.data.skills.active[0] = { id: 'gongsufu', level: 2 };
g5.data.skills.passive[1] = { id: 'nongmin', level: 1 };
var payload5 = meta.makeDuelPayload(g5.data, 'julu', 123456);
var p6 = new Platform();
p6.getLaunchQuery = function () { return { duel: encodeURIComponent(payload5) }; };
var g6 = boot(p6);
p6.run(100);
check('点好友约战链接：弹出应战面板并保留约战码', g6.screen === 'home' && g6.overlay === 'duelInvite' &&
  g6.duelInvite && g6.duelInvite.stars === 45 && g6.duelInvite.mapId === 'julu' && g6.duelInvite.seed === 123456,
  { overlay: g6.overlay, invite: g6.duelInvite });
var diText = (g6.visibleText || '').replace(/\|/g, ' ');
check('应战面板：显示对手段位/地图/应战与不应战按钮', /好友约战/.test(diText) && /百户 1-1/.test(diText) && /巨鹿/.test(diText) &&
  g6.buttons.some(function (b) { return b.id === 'duelAccept'; }) && g6.buttons.some(function (b) { return b.id === 'duelDecline'; }),
  { text: diText.slice(0, 160), ids: g6.buttons.map(function (b) { return b.id; }) });
tapButton(p6, g6, 'duelAccept');
p6.run(64);
check('点应战：扣 1 体力、用好友的地图/种子/段位/技能开局', g6.data.energy === 9 && g6.screen === 'match' &&
  g6.match.duel && g6.match.mapId === 'julu' && g6.match.seed === 123456 && g6.match.oppStars === 45 &&
  g6.match.oppSkills.active[0] && g6.match.oppSkills.active[0].id === 'gongsufu' && g6.match.oppSkills.active[0].level === 1 &&
  g6.match.oppSkills.passive[1] && g6.match.oppSkills.passive[1].id === 'nongmin',
  { screen: g6.screen, energy: g6.data.energy, map: g6.match.mapId, seed: g6.match.seed, stars: g6.match.oppStars, oppSkills: g6.match.oppSkills, duel: !!g6.match.duel });
p6.run(3200);
check('应战进入战斗（过渡 3000ms）', g6.screen === 'battle' && !!g6.battle, g6.screen);
g6.quiet = true;
var guard6 = 0;
while (!g6.battle.ended && guard6++ < 40000) g6.step();
g6.quiet = false;
p6.run(1800);
var rp6 = (g6.visibleText || '').replace(/\|/g, '');
check('约战战报：显示好友约战结果和分享按钮', g6.overlay === 'result' && /好友约战：/.test(rp6) &&
  g6.buttons.some(function (b) { return b.id === 'shareDuelResult'; }) && g6.duelLast &&
  g6.data.duels.length >= 1 && g6.data.duels[0].kind === 'result', { overlay: g6.overlay, duelLast: g6.duelLast, records: g6.data.duels.length });
p6.run(32);
tapButton(p6, g6, 'shareDuelResult');
p6.run(32);
check('分享约战结果：生成 r1 结果码并提示已发出', /^r1\|/.test(g6.duelResultPayload || '') && /已分享/.test(g6.toastMsg || ''),
  { payload: g6.duelResultPayload, toast: g6.toastMsg });
// 房主收到好友的应战结果
var p7 = new Platform();
p7.getLaunchQuery = function () { return { duelres: encodeURIComponent(g6.duelResultPayload) }; };
var g7 = boot(p7);
p7.run(100);
check('点应战结果链接：记一条约战记录并提示', g7.data.duels.length === 1 && g7.data.duels[0].kind === 'result' &&
  g7.data.duels[0].uid === g5.data.uid && /好友应战结果/.test(g7.toastMsg || ''),
  { duels: g7.data.duels, toast: g7.toastMsg });
// 不应战
var p9 = new Platform();
p9.getLaunchQuery = function () { return { duel: encodeURIComponent(payload5) }; };
var g9 = boot(p9);
p9.run(64);
tapButton(p9, g9, 'duelDecline');
p9.run(32);
check('点暂不应战：关掉面板不出门、不扣体力', g9.overlay === null && g9.screen === 'home' && g9.data.energy === 10 && g9.duelInvite === null,
  { overlay: g9.overlay, energy: g9.data.energy });

// ---------- 2026-12-19 新版：更换头像 / 天赋序列 / 弹窗点背景板关闭 ----------
function tapBg(pp, x, y) { pp.touch('down', x, y); pp.touch('up', x, y); }
console.log('[新版：更换头像]');
game.goHome(); p.run(32);
check('首页点头像打开「更换头像」弹窗', tapButton(p, game, 'avatar') && game.overlay === 'avatarPick', game.overlay);
p.run(32);
var avText = (game.visibleText || '').replace(/\|/g, ' ');
check('更换头像弹窗：四个头像（赵云/关羽/张飞/黄忠）+ 关闭按钮 + 当前标记',
  game.buttons.filter(function (b) { return /^pickAvatar:/.test(b.id); }).length === 4 &&
  /更换头像/.test(avText) && /赵云/.test(avText) && /关羽/.test(avText) && /张飞/.test(avText) && /黄忠/.test(avText) &&
  /当前/.test(avText) && game.buttons.some(function (b) { return b.id === 'closeAvatar'; }), avText.slice(0, 120));
tapButton(p, game, 'pickAvatar:guanyu'); p.run(32);
check('点关羽头像：立即更换并关闭弹窗、给出提示', game.data.avatar === 'guanyu' && game.overlay === null && /已更换头像：关羽/.test(game.toastMsg || ''),
  { avatar: game.data.avatar, overlay: game.overlay, toast: game.toastMsg });
var avSaved = p.store.zyad_save ? (typeof p.store.zyad_save === 'string' ? JSON.parse(p.store.zyad_save) : p.store.zyad_save) : null;
check('头像更换写进存档', avSaved && avSaved.avatar === 'guanyu', avSaved && avSaved.avatar);
// 点面板内空白不关闭；点面板外背景板关闭并露出正常首页
tapButton(p, game, 'avatar'); p.run(32);
var avPanel = { x: 95, y: Math.max(game.L.safeTop + 30, Math.round(game.L.H * 0.22)), w: 560, h: 560 };
tapBg(p, avPanel.x + 16, avPanel.y + 16); p.run(32);
check('换头像弹窗：点面板内空白不会误关', game.overlay === 'avatarPick', game.overlay);
tapBg(p, 8, 8); p.run(32);
check('换头像弹窗：点背景板关闭、首页入口恢复可点', game.overlay === null && game.buttons.some(function (b) { return b.id === 'start'; }) &&
  game.buttons.some(function (b) { return b.id === 'avatar'; }), { overlay: game.overlay, ids: game.buttons.map(function (b) { return b.id; }).slice(0, 8) });
// 换回默认头像，避免影响后续断言
game.data.avatar = 'zhaoyun'; game.persist();

console.log('[2026-12-20 按原版取消天赋树体系]');
game.goHome(); p.run(32);
game.data.stars = 120;
p.run(32);
check('取消天赋树：首页没有天赋序列按钮，也没有暂未开放提示',
  !game.buttons.some(function (b) { return b.id === 'talents'; }) &&
  !/暂\s*未\s*开\s*放/.test((game.homeText || '').replace(/\|/g, '')), game.buttons.map(function (b) { return b.id; }));
// 尝试点原来天赋入口的位置（正中原底栏），不应进天赋页、不应弹任何弹窗
var oldTalentCx = game.L.homeGeom.talent.cx, oldTalentCy = game.L.homeGeom.talent.cy;
tapBg(p, oldTalentCx, oldTalentCy); p.run(32);
check('取消天赋树：点原天赋入口位置不会进天赋页、不弹暂未开放弹窗',
  game.screen === 'home' && game.overlay === null, { screen: game.screen, overlay: game.overlay });
// 未开放时存档里的旧天赋也不能带进战斗（避免第二版前偷跑）
var p14 = new Platform(), g14 = boot(p14);
p14.run(200);
g14.data.energy = 10;
g14.data.talents = { 'dao:0': 5, 'qiang:1': 1 };
g14.startMatch();
p14.run(3200);
check('天赋未开放：存档里的旧天赋不带进战斗（2026-12-28 审查 F1：关闭时直接为空对象，不跑 calcTalents）', g14.screen === 'battle' && !!g14.battle &&
  Object.keys(g14.battle.talents[0]).length === 0 && Object.keys(g14.battle.talents[1]).length === 0, g14.screen === 'battle' ? g14.battle.talents[0] : g14.screen);
// 第二版开放开关：临时打开后，天赋页整套流程照常可用（确保代码保留完好、第二版只改开关）
console.log('[新版：天赋序列第二版开关打开后的天赋页]');
cfg.talents.OPEN = true;
game.goHome(); p.run(32);
check('开放后首页点「天赋序列」进入天赋页', tapButton(p, game, 'talents') && game.screen === 'talents', game.screen);
p.run(32);
var tnText = (game.visibleText || '').replace(/\|/g, ' ');
check('天赋页：标题/可用技能点/六个分支 tab/当前分支 6 个节点',
  /天\s*赋\s*序\s*列/.test(tnText) && /可用技能点 8/.test(tnText) && /已用 0/.test(tnText) &&
  game.buttons.filter(function (b) { return /^talentTab:/.test(b.id); }).length === 6 &&
  game.buttons.filter(function (b) { return /^talentNode:\d$/.test(b.id); }).length === 6 &&
  /刀意·迟滞/.test(tnText) && !/锤意·震魂/.test(tnText), tnText.slice(0, 400));
check('六个分支 tab 顺序为刀剑枪弓锤矛', ['dao', 'jian', 'qiang', 'gong', 'chui', 'mao'].every(function (t) {
  return game.buttons.some(function (b) { return b.id === 'talentTab:' + t; });
}));
check('未选节点时显示操作提示、没有升级按钮', /点一个节点查看说明/.test(tnText) && !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }), tnText.slice(-80));
tapButton(p, game, 'talentNode:1'); p.run(32);
var selTxt = (game.visibleText || '').replace(/\|/g, ' ');
check('点未解锁的大格：展示说明并提示先点满上一格，无升级按钮', /先点满上一格才能解锁/.test(selTxt) && /再点一次取消/.test(selTxt) &&
  !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }), selTxt.slice(-140));
tapButton(p, game, 'talentNode:1'); p.run(32);
check('再点一次取消展示：回到提示、无升级按钮', /点一个节点查看说明/.test((game.visibleText || '').replace(/\|/g, ' ')) &&
  !/先点满上一格/.test((game.visibleText || '').replace(/\|/g, ' ')) && !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }));
tapButton(p, game, 'talentNode:0'); p.run(32);
check('点第一小格：展示攻击 +2 说明与升级按钮', /本系兵种与武将攻击力 \+2/.test((game.visibleText || '').replace(/\|/g, ' ')) &&
  game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }), (game.visibleText || '').slice(-140));
tapButton(p, game, 'talentUpgrade'); p.run(32);
check('升级第一格：等级 1、可用技能点 7、存档写入', game.data.talents['dao:0'] === 1 && game.talentState().points === 7,
  { talents: game.data.talents, st: game.talentState() });
var ui5;
for (ui5 = 1; ui5 < 5; ui5++) { tapButton(p, game, 'talentUpgrade'); p.run(32); }
check('小格最多升 5 级，满级后升级按钮消失', game.data.talents['dao:0'] === 5 && !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }),
  game.data.talents);
tapButton(p, game, 'talentNode:1'); p.run(32);
tapButton(p, game, 'talentUpgrade'); p.run(32);
check('第一小格满级后大格可升 1 级（刀系减速），剩余技能点 2', game.data.talents['dao:1'] === 1 && game.talentState().points === 2,
  { talents: game.data.talents, st: game.talentState() });
tapButton(p, game, 'talentNode:1'); p.run(32);
tapButton(p, game, 'talentNode:1'); p.run(32);
check('大格升满后再点：提示已满级、没有升级按钮', /这一格已满级/.test((game.visibleText || '').replace(/\|/g, ' ')) &&
  !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }));
tapButton(p, game, 'talentTab:chui'); p.run(32);
var chuiText = (game.visibleText || '').replace(/\|/g, ' ');
check('切到锤系 tab：显示锤系节点与眩晕说明', game.talentTab === 'chui' && /锤意·震魂/.test(chuiText) && /眩晕/.test(chuiText), chuiText.slice(0, 160));
tapButton(p, game, 'talentNode:1'); p.run(32);
check('锤系大格未解锁时不能跨级升级', /先点满上一格才能解锁/.test((game.visibleText || '').replace(/\|/g, ' ')) &&
  !game.buttons.some(function (b) { return b.id === 'talentUpgrade'; }));
tapButton(p, game, 'back'); p.run(32);
check('天赋页返回主页', game.screen === 'home', game.screen);
cfg.talents.OPEN = false;
p.run(32);
check('关回开关后：首页恢复无天赋入口，不再出现天赋页内容',
  game.screen === 'home' && !game.buttons.some(function (b) { return b.id === 'talents'; }) &&
  !/暂\s*未\s*开\s*放/.test((game.homeText || '').replace(/\|/g, '')) && !/可用技能点/.test(game.visibleText || ''),
  (game.homeText || '').slice(0, 160));
game.data.stars = 0; game.data.talents = {}; game.persist();
p.run(32);

console.log('[新版：弹窗点击背景板关闭]');
// 武将配置页：武器详情 / 武将详情 / 新武器弹窗
game.goHome(); p.run(32);
tapButton(p, game, 'weapons'); p.run(32);
tapButton(p, game, 'w:0'); p.run(32);
check('武器详情弹窗打开', game.overlay === 'detail');
tapBg(p, 6, 6); p.run(32);
check('武器详情：点背景板关闭并回到武将配置页（底层武器签可点）', game.overlay === null && game.screen === 'weapons' &&
  game.buttons.some(function (b) { return b.id === 'w:0'; }) && game.buttons.some(function (b) { return b.id === 'back'; }), game.overlay);
tapButton(p, game, 'hero:zhaoyun'); p.run(32);
check('武将详情弹窗打开', game.overlay === 'heroDetail');
tapBg(p, 6, 6); p.run(32);
check('武将详情：点背景板关闭并回到武将配置页', game.overlay === null && game.screen === 'weapons', game.overlay);
tapButton(p, game, 'back'); p.run(32);
// 新武器弹窗：进页自动弹出，点背景板等于收下
game.data.newWeapons = [Object.keys(game.data.weapons)[0]];
p.run(32);
tapButton(p, game, 'weapons'); p.run(32);
check('进武将配置页自动弹出新武器弹窗', game.overlay === 'newWeapons', game.overlay);
tapBg(p, 6, 6); p.run(32);
check('新武器弹窗：点背景板关闭并清空待收列表', game.overlay === null && game.data.newWeapons.length === 0, game.data.newWeapons);
tapButton(p, game, 'back'); p.run(32);
// 好友约战邀请弹窗（首页）
var p11 = new Platform();
p11.getLaunchQuery = function () { return { duel: encodeURIComponent(meta.makeDuelPayload(game.data, 'julu', 123456)) }; };
var g11 = boot(p11);
p11.run(64);
check('好友约战邀请弹窗出现', g11.overlay === 'duelInvite' && !!g11.duelInvite, g11.overlay);
tapBg(p11, 6, 6); p11.run(32);
check('约战邀请：点背景板关闭并露出正常首页', g11.overlay === null && g11.duelInvite === null && g11.screen === 'home' &&
  g11.buttons.some(function (b) { return b.id === 'start'; }), { overlay: g11.overlay, invite: !!g11.duelInvite });
// 战斗页：暂停 / 玩法说明 / 营帐 / 战报
var p12 = new Platform(), g12 = boot(p12);
p12.run(200);
tapButton(p12, g12, 'start');
p12.run(3200);
p12.run(2800);
check('进入战斗且开场横幅结束', g12.screen === 'battle' && g12.overlay === null && !!g12.battle, { screen: g12.screen, overlay: g12.overlay });
tapButton(p12, g12, 'pause'); p12.run(32);
check('暂停弹窗打开、显示继续/说明/重开/回主页', g12.overlay === 'pause' &&
  ['resume', 'help', 'restart', 'home'].every(function (id) { return g12.buttons.some(function (b) { return b.id === id; }); }), g12.buttons.map(function (b) { return b.id; }));
tapBg(p12, 6, 6); p12.run(32);
check('暂停弹窗：点背景板关闭并回到正常战斗', g12.overlay === null && g12.screen === 'battle' && g12.battle, g12.overlay);
tapButton(p12, g12, 'camp'); p12.run(32);
check('营帐弹窗打开', g12.overlay === 'camp');
tapBg(p12, 6, 6); p12.run(32);
check('营帐弹窗：点背景板关闭', g12.overlay === null && g12.screen === 'battle', g12.overlay);
tapButton(p12, g12, 'pause'); p12.run(32);
tapButton(p12, g12, 'help'); p12.run(32);
check('暂停里打开玩法说明弹窗', g12.overlay === 'help' && /玩法说明/.test(g12.visibleText || ''), g12.overlay);
tapBg(p12, 6, 6); p12.run(32);
check('玩法说明：点背景板回到暂停弹窗（再点背景板回战斗）', g12.overlay === 'pause', g12.overlay);
tapBg(p12, 6, 6); p12.run(32);
check('暂停弹窗再次点背景板：直接回到战斗', g12.overlay === null && g12.screen === 'battle', g12.overlay);
// 打完看战报：点背景板回主页
g12.quiet = true;
var g12guard = 0;
while (!g12.battle.ended && g12guard++ < 40000) g12.step();
g12.quiet = false;
p12.run(1800);
check('战报弹窗出现', g12.overlay === 'result' && !!g12.result, g12.overlay);
tapBg(p12, 6, 6); p12.run(32);
check('战报弹窗：点背景板回到主页并露出正常首页', g12.overlay === null && g12.screen === 'home' &&
  g12.buttons.some(function (b) { return b.id === 'start'; }), { screen: g12.screen, overlay: g12.overlay });

console.log('[新版：拖动时的攻击范围圆形预览]');
(function () {
  var p13 = new Platform(), g13 = boot(p13);
  p13.run(200);
  tapButton(p13, g13, 'start');
  p13.run(3200);
  p13.run(2800);
  check('进入战斗用于射程预览测试', g13.screen === 'battle' && g13.overlay === null && !!g13.battle, [g13.screen, g13.overlay]);
  var B13 = g13.battle.boards[0], L13 = g13.L, CC = L13.board.cell;
  (function (BB) {
    while (BB.units.length) BB.removeUnit(BB.units[0]);
    BB.enemies.length = 0; BB.spawnLeft = 0; BB.bossLeft = 0; BB.nextWaveTick = 1e9;
  })(B13);
  function spyLog() {
    var c = new StubCtx(), log = { arcs: [], fill: null, stroke: null, lw: 0, ctx: c };
    c.arc = function (x, y, r) { log.arcs.push([x, y, r]); };
    c.fill = function () { log.fill = c.fillStyle; };
    c.stroke = function () { log.stroke = c.strokeStyle; log.lw = c.lineWidth; };
    return log;
  }
  function ringNow() { var lg = spyLog(); g13.draw.rangeRing(lg.ctx, L13, g13); return lg; }
  var f = findFree(B13), fc = cellCenter(L13, f);
  B13.bench[0] = { kind: 'troop', type: 'qiang', level: 1 };
  p13.touch('down', center(L13.hand[0]).x, center(L13.hand[0]).y);
  p13.touch('move', fc.x, fc.y);
  check('拖动枪兵到格上：drag.cell 指向悬停格', !!g13.drag && g13.drag.moved && g13.drag.cell === f, g13.drag && g13.drag.cell);
  var lg = ringNow();
  check('拖动预览是圆：圆心=悬停格中心，半径=2.5 格（射程 2 格+半格）', lg.arcs.length === 1 &&
    Math.abs(lg.arcs[0][0] - fc.x) < 0.01 && Math.abs(lg.arcs[0][1] - fc.y) < 0.01 && Math.abs(lg.arcs[0][2] - 2.5 * CC) < 0.01, lg.arcs[0]);
  check('圆内半透明提亮、圆边灰线', /rgba\(255,255,255/.test(String(lg.fill)) && /rgba\(60,50,42/.test(String(lg.stroke)) && lg.lw >= 2,
    [lg.fill, lg.stroke, lg.lw]);
  [['dao', 1.5], ['gong', 3.5], ['chui', 1.5], ['mao', 2.5]].forEach(function (row) {
    B13.bench[0] = { kind: 'troop', type: row[0], level: 1 };
    p13.touch('move', fc.x + 1, fc.y);
    var l2 = ringNow();
    check('拖' + row[0] + '兵：圆半径 ' + row[1] + ' 格', l2.arcs.length === 1 && Math.abs(l2.arcs[0][2] - row[1] * CC) < 0.01, l2.arcs[0]);
  });
  B13.bench[0] = { kind: 'hero', hero: 'zhaoyun', level: 1 };
  p13.touch('move', fc.x + 1, fc.y);
  var lh = ringNow();
  check('拖武将（赵云枪系武器）：同样按圆预览 2.5 格', lh.arcs.length === 1 && Math.abs(lh.arcs[0][2] - 2.5 * CC) < 0.01, lh.arcs[0]);
  p13.touch('move', center(L13.hand[1]).x, center(L13.hand[1]).y);
  var lb = ringNow();
  check('没悬停在棋盘格上：不画圆', !!g13.drag && g13.drag.cell === -1 && lb.arcs.length === 0 && lb.fill === null, lb.arcs);
  B13.bench[0] = { kind: 'shovel' };
  p13.touch('move', fc.x + 1, fc.y);
  var ls = ringNow();
  check('拖铲子不画射程圆', ls.arcs.length === 0, ls.arcs);
  p13.touch('up', center(L13.hand[1]).x, center(L13.hand[1]).y);
  p13.run(32);
  B13.bench[0] = null;
  B13.addUnit({ kind: 'troop', type: 'gong', level: 1, cell: f });
  var f2 = findFree(B13), f2c = cellCenter(L13, f2);
  p13.touch('down', fc.x, fc.y);
  p13.touch('move', f2c.x, f2c.y);
  var lbd = ringNow();
  check('从棋盘格拖起弓兵：预览圆在目标格、半径 3.5 格', !!g13.drag && g13.drag.from === 'board' && g13.drag.cell === f2 &&
    lbd.arcs.length === 1 && Math.abs(lbd.arcs[0][0] - f2c.x) < 0.01 && Math.abs(lbd.arcs[0][2] - 3.5 * CC) < 0.01, lbd.arcs[0]);
  p13.touch('up', f2c.x, f2c.y);
  p13.run(32);
  var lz = ringNow();
  check('松手后不再画圆', g13.drag === null && lz.arcs.length === 0, lz.arcs);
  // 用户 2026-12-22：点击棋盘兵种也要显示攻击范围
  var f3 = findFree(B13), f3c = cellCenter(L13, f3);
  B13.addUnit({ kind: 'troop', type: 'gong', level: 1, cell: f3 });
  p13.run(32); g13.selected = null; g13.unitInfoPick = null;
  p13.touch('down', f3c.x, f3c.y); p13.touch('up', f3c.x, f3c.y); p13.run(32);
  var lclick = ringNow();
  check('点击棋盘兵种显示攻击范围：圆心=该单位格心、半径 3.5 格',
    g13.selected && g13.selected.from === 'board' && g13.selected.idx === f3 &&
    lclick.arcs.length === 1 && Math.abs(lclick.arcs[0][0] - f3c.x) < 0.01 &&
    Math.abs(lclick.arcs[0][1] - f3c.y) < 0.01 && Math.abs(lclick.arcs[0][2] - 3.5 * CC) < 0.01, [g13.selected, lclick.arcs, f3, f3c]);
  // 2026-12-26 用户裁决：从武将宽牌拖出只拖一个字（拆开武将），不再整张宽牌搬动/预览整张武将射程
  (function (BB) { while (BB.units.length) BB.removeUnit(BB.units[0]); })(B13);
  var pair = -1, f4 = -1, k3, fr = B13.freeCells();
  for (k3 = 0; k3 < fr.length - 1; k3++) if (fr[k3 + 1] === fr[k3] + 1 && fr[k3] % 8 <= 6) { pair = fr[k3]; break; }
  check('找到相邻两空格用来摆宽牌武将', pair >= 0, pair);
  // 再找一个空格：它旁边（右或下）也有空格，用来把拆开的第一个字搬过去再重组
  for (k3 = 0; k3 < fr.length; k3++) {
    if (fr[k3] === pair || fr[k3] === pair + 1) continue;
    if ((fr[k3] % 8 < 7 && fr.indexOf(fr[k3] + 1) >= 0 && fr[k3] + 1 !== pair && fr[k3] + 1 !== pair + 1) ||
        (Math.floor(fr[k3] / 8) < B13.map.rows - 1 && fr.indexOf(fr[k3] + 8) >= 0)) { f4 = fr[k3]; break; }
  }
  check('找到另一个可拆出单字再重组的空位', f4 >= 0, [pair, fr]);
  if (pair >= 0 && f4 >= 0) {
    B13.addUnit({ kind: 'hero', hero: 'machao', level: 1, cell: pair, ext: 2, dir: 0 });
    var pcc = cellCenter(L13, pair), f4c = cellCenter(L13, f4);
    p13.touch('down', pcc.x, pcc.y);
    p13.touch('move', f4c.x, f4c.y);
    var lwe = ringNow();
    check('从棋盘拖起武将某一格：只是拖单个名字字，不画整张武将的射程圆', !!g13.drag && g13.drag.from === 'board' &&
      g13.drag.idx === pair && lwe.arcs.length === 0 && lwe.fill === null, lwe.arcs);
    // 松手落到空地：只把“马”挪走，武将拆开，剩下的“超”留在原格
    p13.touch('up', f4c.x, f4c.y);
    p13.run(150);
    check('武将拖到空地：只移动被拖的“马”，剩下的“超”留在原格（不整张搬走）',
      B13.cellUnit[f4] && B13.cellUnit[f4].kind === 'char' && B13.cellUnit[f4].ch === '马' &&
      B13.cellUnit[pair] === null && B13.cellUnit[pair + 1] && B13.cellUnit[pair + 1].kind === 'char' && B13.cellUnit[pair + 1].ch === '超',
      [B13.cellUnit[f4] && B13.cellUnit[f4].ch, B13.cellUnit[pair] && B13.cellUnit[pair].ch, B13.cellUnit[pair + 1] && B13.cellUnit[pair + 1].ch]);
    // 把“超”拖到“马”的右边（或下边）重新组合成马超，再点击整张武将：范围圆按整张武将的中心画
    var dst2 = -1, cand = [], ci, q;
    if (f4 % 8 < 7) cand.push(f4 + 1);
    if (Math.floor(f4 / 8) < B13.map.rows - 1) cand.push(f4 + 8);
    for (ci = 0; ci < cand.length; ci++) {
      q = cand[ci];
      if (q !== pair && q !== pair + 1 && B13.cellUnit[q] === null && B13.mine(q) && (B13.cells[q] === 2 || B13.cells[q] === 3)) { dst2 = q; break; }
    }
    check('找到“马”旁边可重组的空位', dst2 >= 0, [f4, cand]);
    if (dst2 >= 0) {
      var f4b = cellCenter(L13, pair + 1), f4d = cellCenter(L13, dst2);
      p13.touch('down', f4b.x, f4b.y);
      p13.touch('move', f4d.x, f4d.y);
      p13.touch('up', f4d.x, f4d.y);
      p13.run(150);
    }
    check('“超”拖到“马”旁边重新组合成两格马超', B13.cellUnit[f4] && B13.cellUnit[f4].kind === 'hero' &&
      B13.cellUnit[f4].hero === 'machao' && B13.cellUnit[f4 + (dst2 === f4 + 8 ? 8 : 1)] === B13.cellUnit[f4], B13.cellUnit[f4] && B13.cellUnit[f4].kind);
    var pcc2 = cellCenter(L13, f4), hdirv = B13.cellUnit[f4] && B13.cellUnit[f4].dir === 1;
    p13.touch('down', pcc2.x, pcc2.y); p13.touch('up', pcc2.x, pcc2.y); p13.run(32);
    var lhe = ringNow();
    check('点击两格宽武将显示攻击范围：圆心=整张武将占格中点、半径 2.5 格',
      g13.selected && g13.selected.from === 'board' &&
      lhe.arcs.length === 1 && Math.abs(lhe.arcs[0][0] - (pcc2.x + (hdirv ? 0 : 0.5 * CC))) < 0.01 &&
      Math.abs(lhe.arcs[0][1] - (pcc2.y + (hdirv ? 0.5 * CC : 0))) < 0.01 && Math.abs(lhe.arcs[0][2] - 2.5 * CC) < 0.01, lhe.arcs[0]);
  }
})();

// ---------- 模拟的微信环境：假的 wx 接口，不是真的开发者工具 ----------
console.log('[模拟的微信环境：假的 wx 接口，不是真的开发者工具]');
(function () {
  var store = {}, handlers = {}, frameCb = null, fake = 1000, realNow = Date.now, game2 = null;
  function stubCanvas() { return { width: 0, height: 0, getContext: function () { return new StubCtx(); } }; }
  function hook(name, key) { global.wx[name] = function (cb) { handlers[key] = cb; }; }
  global.wx = {
    createCanvas: stubCanvas,
    getSystemInfoSync: function () { return { windowWidth: 375, windowHeight: 812, pixelRatio: 2, platform: 'ios', benchmarkLevel: 50, safeArea: { top: 44, bottom: 778 } }; },
    getStorageSync: function (k) { return store[k] || ''; },
    setStorageSync: function (k, v) { store[k] = v; },
    vibrateShort: function () { global.__vibrated = (global.__vibrated || 0) + 1; },
    showShareMenu: function () { global.__shared = true; },
    setClipboardData: function () {},
    getLaunchOptionsSync: function () { return { query: {} }; },
    shareAppMessage: function (o) { global.__lastShare = o; }
  };
  hook('onTouchStart', 'start'); hook('onTouchMove', 'move'); hook('onTouchEnd', 'end'); hook('onTouchCancel', 'cancel');
  hook('onShow', 'show'); hook('onHide', 'hide'); hook('onWindowResize', 'resize'); hook('onShareAppMessage', 'share');
  global.requestAnimationFrame = function (cb) { frameCb = cb; };
  Date.now = function () { return fake; };
  function run(ms) {
    var n = Math.round(ms / 16), i, cb;
    for (i = 0; i < n; i++) { fake += 16; cb = frameCb; frameCb = null; if (cb) cb(); }
  }
  function touch(type, x, y) {
    var cb = handlers[type];
    if (cb) cb({ changedTouches: [{ clientX: x * 375 / 750, clientY: y * 375 / 750, identifier: 7 }] });
  }
  function tapBtn(id) {
    var bs = game2.buttons, i;
    for (i = 0; i < bs.length; i++) if (bs[i].id === id) { touch('start', bs[i].x + bs[i].w / 2, bs[i].y + bs[i].h / 2); touch('end', bs[i].x + bs[i].w / 2, bs[i].y + bs[i].h / 2); return true; }
    return false;
  }
  try {
    game2 = require('../minigame/src/main.js').bootWechat();
    run(200);
    check('微信入口能启动，停在主页', game2 && game2.screen === 'home', game2 && game2.screen);
    check('按微信屏幕排好版：棋盘 8 列、有刘海避让', game2.L.board.w === game2.L.board.cell * 8 && game2.L.safeTop === 88, { w: game2.L.board.w, safeTop: game2.L.safeTop });
    check('注册了分享', global.__shared === true && typeof handlers.share === 'function' && /赵云与阿斗/.test(handlers.share().title), global.__shared);
    tapBtn('start'); run(4200);
    check('微信式开局能进战斗', game2.screen === 'battle' && game2.battle, game2.screen);
    var W = game2.battle.boards[0];
    W.gold = 100;
    var su = game2.L.summon;
    touch('start', su.x + su.w / 2, su.y + su.h / 2); touch('end', su.x + su.w / 2, su.y + su.h / 2);
    run(200);
    check('微信式点击能征兵', W.bench.every(Boolean), W.bench);
    handlers.hide();
    check('切到后台自动暂停', game2.overlay === 'pause');
    handlers.show(); run(100); tapBtn('resume'); run(100);
    check('回前台继续', game2.overlay === null);
    game2.quiet = true;
    var guard2 = 0;
    while (!game2.battle.ended && guard2++ < 40000) game2.step();
    game2.quiet = false;
    run(1800);
    check('微信入口能一路打到结算', !!game2.result && game2.overlay === 'result');
    check('战绩用 wx.setStorageSync 存了下来', !!store.zyad_save && JSON.parse(store.zyad_save).plays >= 1, store.zyad_save && JSON.parse(store.zyad_save).plays);
    handlers.resize(); run(100);
    check('窗口变化后重新排版不报错', game2.L.board.w === game2.L.board.cell * 8);
    // 战报直接弹出共用补给面板的商店 3 候选，点价格即可买（微信入口未配广告位也能买）
    check('微信入口结算战报直接弹出商店 3 个技能候选',
      game2.overlay === 'result' && !!game2.data.skillShopOffer && game2.data.skillShopOffer.ids.length === 3 &&
      game2.buttons.filter(function (b) { return /^skillBuy:\d$/.test(b.id); }).length === 3 &&
      game2.buttons.some(function (b) { return b.id === 'merchantClose'; }),
      { screen: game2.screen, offer: game2.data.skillShopOffer, ids: game2.buttons.map(function (b) { return b.id; }) });
    game2.data.coins = 100; run(50);
    var buyIdxW = game2.data.skillShopOffer.adFree === 0 ? 1 : 0;
    tapBtn('skillBuy:' + buyIdxW); run(100);
    check('微信入口战报里点价格直接买到手（固定 Lv.1）',
      game2.data.skillReward.open === false && game2.data.skillShopOffer === null &&
      game2.screen === 'battle' && game2.overlay === 'result' &&
      !game2.buttons.some(function (b) { return /^skillBuy:/.test(b.id); }),
      { screen: game2.screen, overlay: game2.overlay, reward: game2.data.skillReward, toast: game2.toastMsg });
    tapBtn('merchantClose'); run(100);
    check('微信入口点神秘商人左上角 × 回主页', game2.screen === 'home' && game2.overlay === null, { screen: game2.screen, overlay: game2.overlay });
    tapBtn('taoyuan'); run(100);
    tapBtn('share'); run(100);
    check('微信入口桃园分享带约战码 query', !!global.__lastShare && /^duel=d2%7C/.test(global.__lastShare.query || '') && /约战/.test(global.__lastShare.title || ''),
      global.__lastShare);
  } catch (e) {
    check('微信适配层流程不报错', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  } finally {
    Date.now = realNow;
    delete global.wx;
    delete global.requestAnimationFrame;
    delete global.__vibrated;
    delete global.__shared;
  }
})();

// ---- 2026-12-22 原版 12 将独立分镜（qiji/roar/leapslash/rocket/holy/swordrain）----
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'qiji', c: 16, x: 1000, y: 3000, hero: '赵云', weapon: 'longdan', unitKind: 'hero', pts: [[3500, 4500], [4500, 5000]] });
check('赵云七进七出：14 段幻象突进、120ms 递进、交替往返',
  game.anims.length === 14 && game.anims.every(function (a) { return a.kind === 'qiji' && a.gold && a.hero; }) &&
  game.anims[0].delay === 0 && game.anims[13].delay === 1560 && game.anims[0].x2 === 3500 && game.anims[1].x2 === 1000,
  game.anims.map(function (a) { return a.kind + ':' + a.delay + ':' + a.x2; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'roar', c: 16, x: 1000, y: 3000, hero: '张飞', weapon: 'zhangba', unitKind: 'hero', pts: [[3500, 4500]] });
check('张飞大喝：字身震圈 + 三道同心环 + 目标晕星（不附带攻击特效）',
  game.anims.length === 1 && game.anims[0].kind === 'roar' &&
  game.fx.filter(function (f) { return f.k === 'ring'; }).length === 3 && hasFx('dizzy') && !hasFx('ink'),
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'leapslash', c: 16, x: 1000, y: 3000, hero: '关羽', weapon: 'qinglong', unitKind: 'hero', pts: [[3500, 4500]] });
check('关羽跳斩：跃起下劈分镜 + 击退视觉',
  game.anims.length === 1 && game.anims[0].kind === 'leapslash' && hasFx('hook'),
  game.anims.map(function (a) { return a.kind; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'rocket', c: 16, x: 1000, y: 3000, hero: '黄忠', weapon: 'luori', unitKind: 'hero', pts: [[3500, 4500], [4500, 5000]] });
check('黄忠火箭烈：多波火箭 80ms 递进 + 灼烧火焰',
  game.anims.length === 2 && game.anims.every(function (a) { return a.kind === 'rocket'; }) &&
  game.anims[1].delay === 80 && hasFx('flame'),
  game.anims.map(function (a) { return a.kind + ':' + a.delay; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'holy', c: 16, x: 1000, y: 3000, hero: '刘备', weapon: 'xuanyuan', unitKind: 'hero', pts: [[3500, 4500]] });
check('刘备圣剑：天降金剑 + 光环 + 击倒晕星',
  game.anims.length === 1 && game.anims[0].kind === 'holy' && hasFx('ring') && hasFx('dizzy'),
  game.anims.map(function (a) { return a.kind; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'swordrain', c: 16, x: 1000, y: 3000, hero: '黄祖', weapon: 'bawang', unitKind: 'hero', pts: [[3500, 4500], [4500, 5000]] });
check('黄祖箭雨：密集细箭 90ms 递进、无火无击退',
  game.anims.length === 2 && game.anims.every(function (a) { return a.kind === 'swordrain'; }) &&
  game.anims[1].delay === 90 && !hasFx('flame') && !hasFx('hook'),
  game.anims.map(function (a) { return a.kind + ':' + a.delay; }).join(','));

// ---- 2026-12-23 v0.6.20 新设计 8 个技能分镜 ----
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'slowAll', c: 16, x: 1000, y: 3000, hero: '刘备', weapon: 'xuanyuan', unitKind: 'hero', pts: [[3500, 4500], [4500, 5000]] });
check('刘备仁德：蓝色仁德波分镜 slowAll + 蓝色光环扩散 + 全场蓝色地面波纹 + 目标环',
  game.anims.length === 1 && game.anims[0].kind === 'slowAll' && game.anims[0].gold && game.anims[0].hero && game.anims[0].skill &&
  game.fx.filter(function (f) { return f.k === 'ring'; }).length === 3 &&
  game.fx.some(function (f) { return f.k === 'area'; }) &&
  game.fx.filter(function (f) { return f.k === 'slowField'; }).length === 1 &&
  game.fx.filter(function (f) { return f.k === 'slowField'; })[0].x1 === 1000,
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'warlordKill', c: 16, x: 1000, y: 3000, hero: '关羽', weapon: 'qinglong', unitKind: 'hero', pts: [[3500, 4500]] });
check('关羽关字瞬移：金色大字突进分镜 warlordKill + 绿环 + 命中爆点',
  game.anims.length === 1 && game.anims[0].kind === 'warlordKill' && game.anims[0].gold && game.anims[0].big &&
  game.fx.some(function (f) { return f.k === 'ring' && f.color === '#5fd38a'; }) && hasFx('hitburst'),
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'feiRoar', c: 16, x: 1000, y: 3000, hero: '张飞', weapon: 'zhangba', unitKind: 'hero', pts: [[3500, 4500], [3500, 5500]] });
check('张飞怒吼：分镜 feiRoar 从张飞卡面发出（x1 取卡面中心），不再悬在屏幕正中/不再产生晕眩徽章',
  game.anims.length === 1 && game.anims[0].kind === 'feiRoar' && game.anims[0].gold &&
  game.anims[0].cx === game.anims[0].x1 && game.anims[0].x1 !== 1000 && !hasFx('dizzy'),
  game.anims.map(function (a) { return a.kind + '@' + a.x1; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'thunderSnake', c: 16, x: 1000, y: 3000, hero: '张飞', weapon: 'zhangba', unitKind: 'hero', pts: [[3500, 4500]], path: [[6500, 4500], [6500, 3500], [6500, 2000]], fx: 99 });
check('张飞 Lv5 雷蛇：分镜 thunderSnake 带路径与落点快照、从张飞卡面发出',
  game.anims.length === 1 && game.anims[0].kind === 'thunderSnake' && game.anims[0].path && game.anims[0].path.length === 3 &&
  game.anims[0].pts && game.anims[0].pts.length === 1 && game.anims[0].x1 === game.anims[0].cx,
  game.anims.map(function (a) { return a.kind + '@' + a.x1; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'qiangchurulong', c: 16, x: 1000, y: 3000, hero: '赵云', weapon: 'longdan', unitKind: 'hero', pts: [[1500, 3500], [3500, 4500], [2500, 2500]], ids: [1, 2, 3], fx: 77 });
check('赵云枪出如龙：分镜 qiangchurulong 从赵云卡面发出并带真实敌军点位快照',
  game.anims.length === 1 && game.anims[0].kind === 'qiangchurulong' && game.anims[0].gold &&
  game.anims[0].skill && game.anims[0].big && game.anims[0].x1 !== 1000 &&
  game.anims[0].pts && game.anims[0].pts.length === 3 && game.anims[0].eids && game.anims[0].eids.length === 3,
  game.anims.map(function (a) { return a.kind + '@' + a.x1; }).join(','));
clearFx();
game.onEvent({ t: 'danqi', b: 0, c: 16, hero: 'guanyu', ticks: 100 });
check('关羽单骑触发：红色火花反馈（不弹大徽章/文字）', hasFx('spark') && !hasFx('dizzy'),
  game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'roarLine', c: 16, x: 1000, y: 3000, hero: '张飞', weapon: 'zhangba', unitKind: 'hero', pts: [[3500, 4500], [3500, 5500]] });
check('张飞怒吼：旋风穿刺分镜 whirlLine + 三道同心环 + 直线目标晕星',
  game.anims.length === 1 && game.anims[0].kind === 'whirlLine' && game.anims[0].gold &&
  game.fx.filter(function (f) { return f.k === 'ring'; }).length === 3 &&
  game.fx.filter(function (f) { return f.k === 'dizzy'; }).length === 2,
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'skySpears', c: 16, x: 1000, y: 3000, hero: '马超', weapon: 'hutou', unitKind: 'hero', count: 8, topN: 3, pts: [[3500, 4500], [4500, 5000], [5200, 6000], [6000, 3500]], ids: [1, 2, 3, 4], fx: 88 });
check('马超漫天长矛：显示数量按事件 count=8 同时斜插、前 topN=3 名目标大号金枪、其余小号，真实落点+全体眩晕',
  game.anims.length === 8 && game.anims.every(function (a) { return a.kind === 'skySpears' && a.gold && a.delay === 0; }) &&
  game.anims[0].x2 === 3500 && game.anims[0].y2 === 4500 && game.anims[0].big === true &&
  game.anims.filter(function (a) { return a.big; }).length === 3 && game.anims.filter(function (a) { return !a.big; }).length === 5 &&
  game.fx.filter(function (f) { return f.k === 'dizzy'; }).length === 4,
  game.anims.map(function (a) { return a.kind + ':' + a.big + ':' + a.delay; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'judi', b: 0, id: 1, x: 1500, y: 6500, dx: 0, dy: -1, ticks: 100, level: 2, count: 3 });
check('马超拒敌枪阵召唤：不叠通用金环/火花/文字，阵地表现由 draw.spearArrays 承担',
  game.fx.length === 0 && game.fx.every(function (f) { return !f.text; }),
  game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'judiStab', b: 0, id: 1, x: 1500, y: 6500, ids: [1, 2], pts: [[1500, 7500], [1500, 6500]], level: 2, count: 3 });
check('马超拒敌枪阵穿刺命中：目标处设计图同款放射金环爆点（不叠通用金环）',
  game.fx.filter(function (f) { return f.k === 'mcBurst'; }).length === 2 && game.fx.length === 2,
  game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'skyScatter', c: 16, x: 1000, y: 3000, hero: '黄忠', weapon: 'luori', unitKind: 'hero', pts: [[3500, 4500], [4000, 5000], [4500, 5500]] });
check('黄忠对天散射：每目标 3 支火箭、45ms 递进一组分镜 skyScatter + 命中橙爆',
  game.anims.length === 9 && game.anims.every(function (a) { return a.kind === 'skyScatter' && a.gold; }) &&
  game.anims[2].delay === 0 && game.anims[3].delay === 45 && game.anims[6].delay === 90 &&
  game.fx.filter(function (f) { return f.k === 'hitburst'; }).length === 3,
  game.anims.map(function (a) { return a.kind + ':' + a.delay; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'guanjian', c: 16, x: 5000, y: 5500, hero: '黄忠', heroId: 'huangzhong', weapon: 'luori', unitKind: 'hero', dirX: -1, dirY: 0, range: 3000, pts: [[3500, 5500], [2500, 5500]], ids: [1, 2], fx: 89 });
check('黄忠贯日箭：单支分镜射程末端 3000 + 各命中点橙爆（无文字徽章）',
  game.anims.length === 1 && game.anims[0].kind === 'guanjian' && game.anims[0].big &&
  game.anims[0].x1 === 5000 && game.anims[0].x2 === 2000 && game.anims[0].y2 === 5500 &&
  game.fx.filter(function (f) { return f.k === 'hitburst'; }).length === 2 && game.fx.every(function (f) { return !f.text; }),
  game.anims.map(function (a) { return a.kind + ':' + a.x1 + '->' + a.x2; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'executeCombo', c: 16, x: 1000, y: 3000, hero: '吕布', weapon: 'fangtian', unitKind: 'hero', pts: [[3500, 4500], [4500, 5000]] });
check('吕布一套连招：戟影连斩分镜 executeCombo + 每个目标红环与命中爆点',
  game.anims.length === 1 && game.anims[0].kind === 'executeCombo' && game.anims[0].big &&
  game.fx.filter(function (f) { return f.k === 'ring' && f.color === '#c9302c'; }).length === 2 &&
  game.fx.filter(function (f) { return f.k === 'hitburst'; }).length === 2,
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));
clearFx();
game.onEvent({ t: 'skill', b: 0, k: 'cavalry', c: 16, x: 1000, y: 3000, hero: '张辽', weapon: 'gouliang', unitKind: 'hero', pts: [[3500, 4500], [3500, 5500]] });
check('张辽骑兵冲锋：骑兵虚影冲锋分镜 cavalry + 直线目标钩线击退 + 眩晕',
  game.anims.length === 1 && game.anims[0].kind === 'cavalry' && game.anims[0].gold &&
  game.fx.filter(function (f) { return f.k === 'hook'; }).length === 2 &&
  game.fx.filter(function (f) { return f.k === 'dizzy'; }).length === 2,
  game.anims.map(function (a) { return a.kind; }).join(',') + '|' + game.fx.map(function (f) { return f.k; }).join(','));

// 2026-12-27 后台控制地图启停与顺序：startMatch 按平台返回的配置选当日地图
p.getMapRotationConfig = function () { return JSON.stringify({ order: ['julu', 'hefei'], enabled: { julu: false } }); };
game.data.energy = 10; game.data.energyAt = p.now(); game.match = null;
var rotOk1 = game.startMatch();
var rotMap1 = game.match && game.match.mapId;
p.getMapRotationConfig = function () { return JSON.stringify({ order: ['julu', 'hefei'], enabled: { julu: false } }); };
game.data.energy = 10; game.data.energyAt = p.now(); game.match = null;
var rotOk2 = game.startMatch();
check('后台地图启停/顺序：被停用的图不出现，启用顺序里选当日图',
  rotOk1 && rotOk2 && rotMap1 === 'hefei' && game.match && game.match.mapId === 'hefei',
  rotMap1 + ' / ' + (game.match && game.match.mapId));
delete p.getMapRotationConfig;

// ---- 2026-12-27 敌将登场/预警/施放事件与动作/技能特效渲染 ----
var Battle = require('../minigame/src/core/battle.js').Battle;
game.fx.length = 0; game.anims.length = 0;
var savedTimeBH = game.time; game.time = 20000;
game.onEvent({ t: 'bossSpawn', b: 0, id: 1, name: '张角', skill: 'huangtian', skillName: '黄天', wave: 5, x: 3500, y: 4500 });
var bh0 = game.bossHint, bhCap = [];
if (bh0) {
  game.draw.capture = [];
  game.draw.bossHintCard(new StubCtx(), game.L, game);
  bhCap = game.draw.capture.slice();
}
check('WD-176 敌将登场：spawn 特效 + 第 5 波提示卡（敌将张角 / 技能黄天 / 效果说明），持续 3 秒',
  hasFx('enemyFx') && game.fx.some(function (f) { return f.k === 'enemyFx' && f.kind === 'spawn'; }) &&
  !!bh0 && bh0.wave === 5 && bh0.name === '张角' && bh0.skillName === '黄天' &&
  /移速加快/.test(bh0.text) && /回复/.test(bh0.text) && bh0.until - bh0.at === 3000 &&
  bhCap.indexOf('第 5 波 · 敌将「张角」') >= 0 && bhCap.indexOf('技能：黄天') >= 0 &&
  bhCap.some(function (s) { return /移速加快/.test(s); }),
  { hint: bh0, cap: bhCap, fx: game.fx.map(function (f) { return f.k + ':' + (f.kind || ''); }).join(',') });
game.time = (bh0 ? bh0.until : 23000) + 1;
game.draw.capture = [];
game.draw.bossHintCard(new StubCtx(), game.L, game);
check('WD-176 守关将提示到 3 秒自动关闭（到点后不再绘制任何提示文字）',
  game.draw.capture.length === 0, game.draw.capture.join('|'));
game.time = savedTimeBH;
game.bossHint = null;
game.fx.length = 0;
game.onEvent({ t: 'enemySkillWarn', b: 0, id: 1, boss: '张角', skill: 'huangtian', skillName: '黄天', x: 3500, y: 4500, pts: [[3500, 4500]], ticks: 20 });
game.onEvent({ t: 'enemySkill', b: 0, id: 1, boss: '张角', skill: 'huangtian', skillName: '黄天', x: 3500, y: 4500, pts: [[3500, 4500]], targets: [], cells: [], interrupted: false, heal: 0, amount: 100, tier: 0 });
check('敌将预警/施放：预警浮字 + 黄天 enemyFx（仅一套自身特效，不重复叠两套）',
  game.fx.some(function (f) { return f.k === 'text' && /张角/.test(f.text) && /黄天/.test(f.text); }) &&
  game.fx.filter(function (f) { return f.k === 'enemyFx' && f.kind === 'huangtian'; }).length === 1,
  game.fx.map(function (f) { return f.k + ':' + (f.kind || f.text || ''); }).join(','));
game.fx.length = 0;
// WD-175：先发起飞事件（只画弹道），再发落地事件（命中特效 + 被命中单位的字/变化）
game.onEvent({ t: 'enemySkillLaunch', b: 0, id: 2, boss: '貂蝉', skill: 'meihuo', skillName: '魅惑', x: 3500, y: 4500, pts: [[4500, 5500]], cells: [21], travelTicks: 16, tier: 0 });
game.onEvent({ t: 'enemySkill', b: 0, id: 2, boss: '貂蝉', skill: 'meihuo', skillName: '魅惑', x: 3500, y: 4500, pts: [[4500, 5500]], targets: [1], cells: [21], interrupted: false, heal: 0, amount: 10, tier: 0, oldCh: '弓', oldLevel: 2 });
game.onEvent({ t: 'enemySkillLaunch', b: 0, id: 3, boss: '满宠', skill: 'shibing', skillName: '噬兵回血', x: 3500, y: 4500, pts: [[4500, 5500]], cells: [22], travelTicks: 13, tier: 0 });
game.onEvent({ t: 'enemySkill', b: 0, id: 3, boss: '满宠', skill: 'shibing', skillName: '噬兵回血', x: 3500, y: 4500, pts: [[4500, 5500]], targets: [2], cells: [22], interrupted: false, heal: 80, amount: 0, tier: 0, oldCh: '弓', oldLevel: 2 });
check('魅惑/噬兵回血：起飞事件只生成慢速飞行弹道（flight=1），落地事件生成命中特效（flight=0、带原兵种字）+ 回血浮字',
  game.fx.filter(function (f) { return f.k === 'enemyFx' && f.kind === 'meihuo' && f.flight === 1 && f.x2 === 4500 && f.y2 === 5500; }).length === 1 &&
  game.fx.filter(function (f) { return f.k === 'enemyFx' && f.kind === 'meihuo' && f.flight === 0 && f.oldCh === '弓'; }).length === 1 &&
  game.fx.filter(function (f) { return f.k === 'enemyFx' && f.kind === 'shibing' && f.flight === 1; }).length === 1 &&
  game.fx.filter(function (f) { return f.k === 'enemyFx' && f.kind === 'shibing' && f.flight === 0 && f.oldCh === '弓'; }).length === 1 &&
  game.fx.some(function (f) { return f.k === 'text' && /\+80/.test(f.text); }),
  game.fx.map(function (f) { return f.k + ':' + (f.kind || f.text || '') + (f.flight ? '@' + f.flight : ''); }).join(','));
game.fx.length = 0;
game.onEvent({ t: 'shieldHit', b: 0, x: 3500, y: 4500, n: 10, left: 90 });
game.onEvent({ t: 'shieldBreak', b: 0, x: 3500, y: 4500 });
game.onEvent({ t: 'unlock', b: 0, c: 21 });
game.onEvent({ t: 'enemyRegen', b: 0, id: 1, x: 3500, y: 4500, n: 8 });
check('护盾命中/破盾/解锁/黄天回复事件都有画面反馈',
  hasFx('spark') && game.fx.some(function (f) { return f.k === 'ring'; }) && game.fx.some(function (f) { return f.k === 'text' && /破盾/.test(f.text); }) &&
  game.fx.some(function (f) { return f.k === 'text' && /\+8/.test(f.text); }),
  game.fx.map(function (f) { return f.k + ':' + (f.text || f.color || ''); }).join(','));

// 用一局真实 Battle 的规则状态驱动整套画面：三态小兵 / 封印 / 锁格 / 降雨 / 断粮 / 黄天 / 敌将蓄力与护盾 / 15 技能特效 / 步态摇摆 / 西凉骑兵 / 尸字亡魂
(function () {
  var bt = new Battle(cfg, { seed: 5, mapId: 'julu', controllers: [null, null] });
  var btB = bt.boards[0], cells, i, kinds, threw = null, savedBattle = game.battle, savedScreen = game.screen, savedOverlay = game.overlay, savedPoses = game.poses, savedAnims = game.anims, savedFx = game.fx, before = drawCalls, ctx;
  btB.wave = 1;
  cells = btB.freeCells();
  var uA = btB.addUnit({ kind: 'troop', type: 'dao', level: 2, cell: cells[0] });
  uA.chaosTicks = 60; uA.fireTicks = 60; uA.firePct = 50; uA.hitPop = 8;
  var uB = btB.addUnit({ kind: 'troop', type: 'gong', level: 1, cell: cells[1] });
  uB.stunTicks = 60; uB.hitPop = 8;
  var uC = btB.addUnit({ kind: 'troop', type: 'qiang', level: 3, cell: cells[2] });
  uC.seal = true;
  btB.locked[cells[3]] = { ticks: 100, src: 99 };
  btB.rainTicks = 120; btB.rainPct = 12;
  btB.famineTicks = 100;
  btB.htTicks = 100; btB.htPct = 12;
  var boss = bt.spawnEnemy(btB, { boss: true, type: 'boss', char: '将', name: '张角', skill: 'huangtian', skillTier: 0, level: 0, hp: 1000, speed: 36, hearts: 3, reward: 1, gait: 'fast', speedTier: 'fast' });
  boss.dist = 1500; boss.walkTick = 20; bt.placeEnemy(btB, boss);
  boss.skillCd = 0;
  bt.updateBoss(btB, boss);            // 进入预警蓄力（e.cast）
  boss.shield = 100; boss.shieldTicks = 100; boss.htTicks = 100;
  bt.spawnEnemy(btB, { boss: false, type: 'qibing', char: '骑', name: '', level: 2, hp: 50, speed: 44, hearts: 1, reward: 1, dist: 500, summoned: true });
  var corpse = bt.spawnEnemy(btB, { boss: false, type: 'zei', char: '尸', name: '', level: 2, hp: 60, speed: 39, hearts: 1, reward: 1, dist: 300 });
  corpse.revived = true; corpse.corpse = true;
  bt.spawnEnemy(btB, { boss: false, type: 'converted', char: '弓', name: '', level: 2, hp: 50, speed: 20, hearts: 1, reward: 1, dist: 900 });
  kinds = ['meihuo', 'shibing', 'hunluan', 'xuanyun', 'fengyin', 'suoge', 'fuhuo', 'huangtian', 'jiangyu', 'yaji', 'duanliang', 'jushou', 'qixi', 'huoqong', 'tieji', 'spawn'];
  game.fx = [];
  for (i = 0; i < kinds.length; i++) {
    game.fx.push({ k: 'enemyFx', kind: kinds[i], x1: 2000, y1: 2000, x2: 4000, y2: 5000, t: 120, dur: 600 });
    // WD-174/175：再放一条处于飞行中途的弹道，以及一条纯飞行段（flight=1）+ 带命中字/变形字段的落地特效
    if (kinds[i] !== 'spawn') {
      game.fx.push({ k: 'enemyFx', kind: kinds[i], x1: 2000, y1: 2000, x2: 4000, y2: 5000, t: 80, dur: 720, flight: 0.56 });
      game.fx.push({ k: 'enemyFx', kind: kinds[i], x1: 2000, y1: 2000, x2: 4000, y2: 5000, t: 50, dur: 650, flight: 1 });
      game.fx.push({ k: 'enemyFx', kind: kinds[i], x1: 2000, y1: 2000, x2: 4000, y2: 5000, t: 140, dur: 780, flight: 0,
        oldCh: '弓', oldLevel: 2, corpseCh: '尸', corpse: true, fromCh: '刀', toCh: '弓', fromLevel: 2, toLevel: 1 });
    }
  }
  game.battle = bt;
  game.screen = 'battle';
  game.overlay = null;
  game.poses = [{}, {}];
  game.anims = [];
  game.selected = null;
  game.unitInfoPick = null;
  ctx = new StubCtx();
  try {
    game.draw.battle(ctx, game.L, game, 1);
  } catch (err) {
    threw = err;
  }
  check('敌将蓄力动作 + 小兵四态 + 锁格 + 天气 + 15 技能特效 + 步态/西凉骑兵/尸字整套渲染不报错',
    !threw && drawCalls > before + 100,
    threw ? String(threw.stack || threw) : (drawCalls - before));
  game.battle = savedBattle;
  game.screen = savedScreen;
  game.overlay = savedOverlay;
  game.poses = savedPoses;
  game.anims = savedAnims;
  game.fx = savedFx;
})();

// 2026-12-28（WD-171）：前期守关将不显示名字/“将”；后期直接竖排姓名；受击小兵带 hitTicks 摇晃也能画
(function () {
  var bt = new Battle(cfg, { seed: 5, mapId: 'julu', controllers: [null, null] });
  var B = bt.boards[0], savedBattle = game.battle, savedScreen = game.screen, savedOverlay = game.overlay, savedPoses = game.poses, savedAnims = game.anims, savedFx = game.fx, ctx, cap5, cap15, capHit, threw = null;
  var boss = bt.spawnEnemy(B, { boss: true, type: 'boss', char: '将', name: '张梁', skill: 'huangtian', skillTier: 0, level: 0, hp: 1000, speed: 16, hearts: 3, reward: 10, gait: 'slow', speedTier: 'slow' });
  boss.dist = 1500; bt.placeEnemy(B, boss);
  var e = bt.spawnEnemy(B, { boss: false, type: 'zei', char: '贼', name: '', level: 1, hp: 50, maxHp: 50, speed: 26, hearts: 1, reward: 1, dist: 600 });
  e.hitTicks = 4;
  game.battle = bt; game.screen = 'battle'; game.overlay = null; game.poses = [{}, {}]; game.anims = []; game.fx = [];
  ctx = new StubCtx();
  B.wave = 5;
  game.draw.capture = [];
  try { game.draw.enemies(ctx, game.L, game, 0, 1); } catch (err) { threw = err; }
  cap5 = game.draw.capture.slice();
  check('前期守关将（第5波）不显示名字、不画“将”，画放大的本波兵种字 + 受击小兵摇晃绘制不报错',
    !threw && cap5.indexOf('将') < 0 && cap5.indexOf('张') < 0 && cap5.indexOf('梁') < 0 && cap5.indexOf('张梁') < 0 && cap5.indexOf('贼') >= 0,
    threw ? String(threw.stack || threw) : cap5.join('|'));
  B.wave = 15;
  game.draw.capture = [];
  threw = null;
  try { game.draw.enemies(ctx, game.L, game, 0, 1); } catch (err2) { threw = err2; }
  cap15 = game.draw.capture.slice();
  check('后期守关将（第15波起）直接把姓名拆成单字上下排列（张/梁），不出现“将”与合并的“张梁”',
    !threw && cap15.indexOf('将') < 0 && cap15.indexOf('张') >= 0 && cap15.indexOf('梁') >= 0 && cap15.indexOf('张梁') < 0,
    threw ? String(threw.stack || threw) : cap15.join('|'));
  // WD-174：只有孙尚香是横排（三个字同一水平线 y 相等），其余仍竖排
  var origLine = game.draw.line, hPts = [];
  game.draw.line = function (c, text, x, y, fs) {
    if (text === '孙' || text === '尚' || text === '香') hPts.push([x, y]);
    return origLine.apply(game.draw, arguments);
  };
  game.draw.bossNameGlyph(ctx, '孙尚香', 16, '#4a1512');
  game.draw.line = origLine;
  boss.name = '孙尚香'; boss.skill = 'suoge';
  B.wave = 15;
  game.draw.capture = [];
  threw = null;
  try { game.draw.enemies(ctx, game.L, game, 0, 1); } catch (err3) { threw = err3; }
  var capSz = game.draw.capture.slice();
  check('WD-174：孙尚香姓名横排（孙/尚/香 同一 y、x 递增），其余守关将仍竖排；横排守关将整段绘制不报错',
    threw === null && game.draw.bossNameHoriz('孙尚香') === true && game.draw.bossNameHoriz('张梁') === false &&
    hPts.length === 3 && hPts[0][1] === hPts[1][1] && hPts[1][1] === hPts[2][1] &&
    hPts[0][0] < hPts[1][0] && hPts[1][0] < hPts[2][0] &&
    capSz.indexOf('孙') >= 0 && capSz.indexOf('尚') >= 0 && capSz.indexOf('香') >= 0 && capSz.indexOf('将') < 0,
    threw ? String(threw.stack || threw) : (hPts.join(';') + '|' + capSz.join('|')));
  game.battle = savedBattle; game.screen = savedScreen; game.overlay = savedOverlay; game.poses = savedPoses; game.anims = savedAnims; game.fx = savedFx;
})();

// 2026-12-28 WD-179：小兵状态清单、字牌徽标/封印 X 锁链、详情卡状态行、魅惑敌兵暗红粉心跨格
(function () {
  var bt = new Battle(cfg, { seed: 5, mapId: 'julu', controllers: [null, null] });
  var btB = bt.boards[0], cells = btB.freeCells(), savedBattle = game.battle, savedScreen = game.screen, savedOverlay = game.overlay,
    savedPoses = game.poses, savedAnims = game.anims, savedFx = game.fx, savedSel = game.selected, savedInfo = game.unitInfoPick, threw = null, ctx;
  var u1 = btB.addUnit({ kind: 'troop', type: 'dao', level: 2, cell: cells[0] });
  u1.seal = true;
  var u2 = btB.addUnit({ kind: 'troop', type: 'gong', level: 1, cell: cells[1] });
  u2.chaosTicks = 60; u2.fireTicks = 40; u2.firePct = 50; u2.buffTicks = 30; u2.buffSpd = 20; u2.buffAtk = 10;
  var u3 = btB.addUnit({ kind: 'troop', type: 'qiang', level: 3, cell: cells[2] });
  u3.stunTicks = 80;
  btB.rainTicks = 120; btB.rainPct = 12;
  btB.hasteTicks = 60; btB.hastePct = 20;
  var conv = bt.spawnEnemy(btB, { boss: false, type: 'converted', char: '弓', name: '', level: 2, hp: 50, speed: 20, hearts: 1, reward: 1, dist: 0, converted: true });
  conv.x = 4500; conv.y = 5500; conv.dist = 2400;
  conv.cross = { sx: 4500, sy: 5500, tx: 3000, ty: 2000, t: 4, total: 30, joinDist: 2400 };
  game.battle = bt; game.screen = 'battle'; game.overlay = null; game.poses = [{}, {}]; game.anims = []; game.fx = [];
  ctx = new StubCtx();
  var l1 = game.draw.unitStatusList(u1, btB), l2 = game.draw.unitStatusList(u2, btB), l3 = game.draw.unitStatusList(u3, btB);
  check('WD-179 小兵状态清单：封印/混乱/击晕/火攻/强化/降雨/擂鼓全部列出名称与剩余秒数',
    l1.length === 3 && l1[0].key === 'seal' && l1[0].name === '封印' && l1[0].badge === '封' && l1[0].ticks === -1 &&
    l2.some(function (s) { return s.key === 'chaos' && /3\.0 秒/.test(s.desc); }) &&
    l2.some(function (s) { return s.key === 'fire' && /50%/.test(s.desc) && /2\.0 秒/.test(s.desc); }) &&
    l2.some(function (s) { return s.key === 'buff' && /攻速 \+20%/.test(s.desc) && /攻击 \+10%/.test(s.desc); }) &&
    l2.some(function (s) { return s.key === 'rain' && /12%/.test(s.desc); }) &&
    l2.some(function (s) { return s.key === 'haste' && /20%/.test(s.desc); }) &&
    l3.length === 3 && l3.some(function (s) { return s.key === 'stun' && /4\.0 秒/.test(s.desc); }),
    JSON.stringify([l1, l2, l3]));
  game.draw.capture = [];
  try {
    game.draw.unitStatus(ctx, { x: 10, y: 10, w: 80, h: 80 }, u1, game, 0);
    game.draw.unitStatus(ctx, { x: 100, y: 10, w: 80, h: 80 }, u2, game, 0);
    game.draw.unitStatus(ctx, { x: 190, y: 10, w: 80, h: 80 }, u3, game, 0);
  } catch (err) { threw = err; }
  var capSt = game.draw.capture.slice();
  check('WD-179 字牌状态标识：封印画 X 锁链+封印，每项状态挂小徽标（封/乱/火/强/雨/鼓/晕）',
    !threw && capSt.indexOf('封') >= 0 && capSt.indexOf('乱') >= 0 && capSt.indexOf('火') >= 0 &&
    capSt.indexOf('强') >= 0 && capSt.indexOf('雨') >= 0 && capSt.indexOf('鼓') >= 0 && capSt.indexOf('晕') >= 0,
    threw ? String(threw.stack || threw) : capSt.join('|'));
  game.unitInfoPick = { from: 'board', idx: cells[1] };
  game.draw.capture = [];
  threw = null;
  try { game.draw.unitInfoPanel(ctx, game.L, game); } catch (err2) { threw = err2; }
  var capInfo = game.draw.capture.slice(), infoTxt = capInfo.join('');
  check('WD-179 点击小兵详情卡列出状态名称、剩余秒数与效果',
    !threw && /状态「混乱」/.test(infoTxt) && /无法出手/.test(infoTxt) && /状态「火攻」/.test(infoTxt) && /攻速 -50%/.test(infoTxt) && /状态「强化」/.test(infoTxt),
    threw ? String(threw.stack || threw) : infoTxt);
  game.draw.capture = [];
  threw = null;
  try { game.draw.enemies(ctx, game.L, game, 0, 1); } catch (err3) { threw = err3; }
  var capEn = game.draw.capture.slice();
  check('WD-179 魅惑敌兵：原地暗红字 + 粉心包裹 + 跨格粉心拖尾绘制不报错',
    !threw && capEn.indexOf('弓') >= 0, threw ? String(threw.stack || threw) : capEn.join('|'));
  game.unitInfoPick = savedInfo; game.selected = savedSel;
  game.battle = savedBattle; game.screen = savedScreen; game.overlay = savedOverlay;
  game.poses = savedPoses; game.anims = savedAnims; game.fx = savedFx;
})();

// 2026-12-28 WD-180：锁格直接把空白格变成不可用格（与荒地同款画法），命中到位后有快速改变过程
(function () {
  var bt = new Battle(cfg, { seed: 5, mapId: 'julu', controllers: [null, null] });
  var B = bt.boards[0], cells = B.freeCells(), cell = cells[0], ctx = new StubCtx();
  var savedBattle = game.battle, savedScreen = game.screen, savedOverlay = game.overlay, savedPoses = game.poses,
    savedAnims = game.anims, savedFx = game.fx, savedTime = game.time, savedLT = game.lockTrans, threw = null;
  var R = game.L.board, cc = cell % bt.map.cols, rr0 = Math.floor(cell / bt.map.cols);
  var expX = R.x + cc * R.cell, expY = R.y + rr0 * R.cell;
  game.battle = bt; game.screen = 'battle'; game.overlay = null; game.poses = [{}, {}]; game.anims = []; game.fx = [];
  B.locked[cell] = { ticks: 100, src: 99 };
  game.time = 5000;
  game.lockTrans = {};
  game.onEvent({ t: 'enemySkill', b: 0, id: 9, boss: '孙尚香', skill: 'suoge', skillName: '锁格', x: 1000, y: 1000,
    pts: [[cc * 1000 + 500, rr0 * 1000 + 500]], cells: [cell], interrupted: false, heal: 0, amount: 0, tier: 0 });
  check('WD-180 锁格命中到位时记录过渡起点（按半场:格子）', game.lockTrans['0:' + cell] === 5000, JSON.stringify(game.lockTrans));
  var ow = game.draw.wasteCell, ot = game.draw.lockCellTrans, wHit = 0, tHit = 0;
  game.draw.wasteCell = function (c, cr) { if (cr && cr.x === expX && cr.y === expY) wHit++; return ow.apply(game.draw, arguments); };
  game.draw.lockCellTrans = function () { tHit++; return ot.apply(game.draw, arguments); };
  try { game.draw.board(ctx, game.L, game, [], 1); } catch (e) { threw = e; }
  check('WD-180 锁格命中的首帧：被锁格与荒地共用同一套画法并播放快速改变过程',
    !threw && wHit === 1 && tHit === 1, threw ? String(threw.stack || threw) : ('w=' + wHit + ',t=' + tHit));
  wHit = 0; tHit = 0; threw = null;
  game.time = 5340;   // 过渡 280ms 已结束
  try { game.draw.board(ctx, game.L, game, [], 1); } catch (e2) { threw = e2; }
  check('WD-180 改变过程结束后：被锁格常驻为不可用（荒地）格样式，不再播放过渡',
    !threw && wHit === 1 && tHit === 0, threw ? String(threw.stack || threw) : ('w=' + wHit + ',t=' + tHit));
  game.draw.wasteCell = ow; game.draw.lockCellTrans = ot;
  game.onEvent({ t: 'unlock', b: 0, c: cell });
  check('WD-180 解锁事件清掉锁格过渡记录', game.lockTrans['0:' + cell] === undefined, JSON.stringify(game.lockTrans));
  game.battle = savedBattle; game.screen = savedScreen; game.overlay = savedOverlay; game.poses = savedPoses;
  game.anims = savedAnims; game.fx = savedFx; game.time = savedTime; game.lockTrans = savedLT;
})();

// 2026-12-29 WD-182：提示区域（波次大卡片/守关将提示卡/波次横幅）点击任意地方提前关闭，且不穿透
(function () {
  var sScreen = game.screen, sOverlay = game.overlay, sTime = game.time, sBanner = game.banner, sAt = game.bannerAt,
    sDur = game.bannerDur, sWB = game.waveBoss, sBH = game.bossHint, sDrag = game.drag, sSel = game.selected;
  game.screen = 'battle'; game.overlay = null; game.time = 30000;
  game.banner = '第 5 波'; game.bannerAt = 33000; game.bannerDur = 3600;
  game.waveBoss = { wave: 5, name: '张梁', skill: 'hunluan', skillName: '混乱', hint: '紫色漩涡命中我方小兵，数秒内无法出手', at: 30000, until: 33600 };
  game.bossHint = { wave: 5, name: '张梁', skill: 'hunluan', skillName: '混乱', text: '紫色漩涡命中我方小兵，数秒内无法出手', at: 30000, until: 33000 };
  game.drag = null; game.selected = null;
  game.touchStart({ x: 200, y: 300, id: 1 });
  check('WD-182 守关将波次卡片显示时，点击任意地方提前关闭提示区域（且这一下不穿透选中/拖动）',
    game.banner === null && game.bannerAt === 0 && game.bannerDur === 0 && game.waveBoss === null && game.bossHint === null &&
    game.drag === null && game.selected === null,
    { banner: game.banner, at: game.bannerAt, wb: game.waveBoss, bh: game.bossHint });
  // 只有守关将登场提示卡时，点一下同样提前关闭
  game.bossHint = { wave: 5, name: '张角', skill: 'huangtian', skillName: '黄天', text: '数秒内敌方小兵移速加快，敌将每秒回复生命', at: 30000, until: 33000 };
  game.drag = null; game.selected = null;
  game.touchStart({ x: 120, y: 420, id: 2 });
  check('WD-182 仅守关将登场提示卡显示时，点击任意地方也提前关闭',
    game.bossHint === null && game.drag === null && game.selected === null, { bh: game.bossHint });
  game.screen = sScreen; game.overlay = sOverlay; game.time = sTime; game.banner = sBanner; game.bannerAt = sAt;
  game.bannerDur = sDur; game.waveBoss = sWB; game.bossHint = sBH; game.drag = sDrag; game.selected = sSel;
})();

// 2026-12-29 WD-183：后台管理配置接入前台（免广告白名单直接领铲子、公告页活动/运营公告）
(function () {
  var A = require('../minigame/src/admin.js');
  var savedRaw = p.store['zyad_admin_config'], savedAdReady = p.adReady, savedShowAd = p.showAd, savedHad = p.hasOwnProperty('getAdminConfig'), savedFn = p.getAdminConfig;
  var savedBattle = game.battle, savedScreen = game.screen, savedOverlay = game.overlay, savedPoses = game.poses,
    savedAnims = game.anims, savedFx = game.fx, savedTime = game.time, savedBtns = game.buttons, savedAdmin = game.admin,
    savedAdminKey = game.adminKey, savedHas = game.hasAdminConfig, threw = null;
  var uid = (game.data && game.data.uid) || 'u_test';
  game.data.uid = uid;
  p.store['zyad_admin_config'] = JSON.stringify({
    adFreeUsers: [uid], adFreeGlobal: false,
    activities: [{ id: 't1', name: '测试活动', desc: '活动描述', enabled: true, startAt: 0, endAt: 9e15 }],
    noticeExtra: '后台公告测试'
  });
  p.getAdminConfig = function () { return p.store['zyad_admin_config'] || null; };
  game.syncAdmin();
  check('WD-183 后台配置从平台存储读入游戏（白名单/活动）',
    game.hasAdminConfig && A.adFreeFor(game.admin, uid) && game.adFree() === true,
    { has: game.hasAdminConfig, uid: uid });
  game.screen = 'notice'; game.overlay = null; p.run(32);
  var ntxt = (game.visibleText || '').replace(/\|/g, '');
  check('WD-183 公告页显示后台进行中的活动与运营公告', /测试活动/.test(ntxt) && /后台公告测试/.test(ntxt), ntxt.slice(-260));
  // 免广告铲子：adReady=false 也应出现“免广告 +2 铲子”，点击直接发 2 把且不走广告
  var bt = new Battle(cfg, { seed: 7, mapId: cfg.MAP_ORDER[0], controllers: [null, null] }), B2 = bt.boards[0], i;
  for (i = 0; i < B2.bench.length; i++) if (!B2.bench[i]) B2.bench[i] = { kind: 'troop', type: 'dao', level: 1 };
  var waste0 = B2.wasteCells().length, adCalls = 0;
  p.adReady = false;
  p.showAd = function (cb) { adCalls++; if (cb) cb(true); };
  game.battle = bt; game.screen = 'battle'; game.overlay = null; game.poses = [{}, {}]; game.anims = []; game.fx = []; game.buttons = [];
  game.time = 40000; p.run(32);
  var btxt = (game.visibleText || '').replace(/\|/g, '');
  var hasBtn = game.buttons.some(function (b) { return b.id === 'adShovel'; });
  if (hasBtn) tapButton(p, game, 'adShovel');
  p.run(160);
  check('WD-183 免广告白名单：adReady=false 也显示“免广告 +2 铲子”，点击直接发 2 把且不调用广告',
    hasBtn && /免广告/.test(btxt) && adCalls === 0 && B2.wasteCells().length === waste0 - 2,
    { hasBtn: hasBtn, adCalls: adCalls, before: waste0, after: B2.wasteCells().length, btxt: btxt.slice(-200) });
  // 还原
  if (savedHad) p.getAdminConfig = savedFn; else delete p.getAdminConfig;
  if (savedRaw === undefined) delete p.store['zyad_admin_config']; else p.store['zyad_admin_config'] = savedRaw;
  p.adReady = savedAdReady; p.showAd = savedShowAd;
  game.battle = savedBattle; game.screen = savedScreen; game.overlay = savedOverlay; game.poses = savedPoses;
  game.anims = savedAnims; game.fx = savedFx; game.time = savedTime; game.buttons = savedBtns;
  game.admin = savedAdmin; game.adminKey = savedAdminKey; game.hasAdminConfig = savedHas;
})();

console.log((failed ? '有 ' + failed + ' 条失败' : '全部通过') + '（' + passed + ' 条通过，' + failed + ' 条失败）');
process.exit(failed ? 1 : 0);
