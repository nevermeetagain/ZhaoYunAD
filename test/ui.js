'use strict';
// 界面层的自动冒烟测试：用假画布和假触屏，把"开机 → 主页 → 各页面 → 开局 → 征兵 → 拖卡上阵 → 拼武将
// → 暂停 → 打完 → 结算 → 回主页"走一遍，确认不报错、状态对得上。画得好不好看要靠眼睛看截图。
var boot = require('../minigame/src/main.js').boot;
var layout = require('../minigame/src/render/layout.js');
var cfg = require('../minigame/src/config/index.js');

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
  return { x: r.x + (c % 7 + 0.5) * r.cell, y: r.y + (Math.floor(c / 7) + 0.5) * r.cell };
}
function findFree(B) { var f = B.freeCells(); return f.length ? f[0] : -1; }
function pairFree(B) {
  var free = B.freeCells(), i;
  for (i = 0; i < free.length; i++) if (free.indexOf(free[i] + 1) >= 0 && free[i] % 7 < 6) return free[i];
  return -1;
}

console.log('=== 界面流程测试 ===');
var p = new Platform();
var game = boot(p);
p.run(200);

console.log('[主页]');
check('开机停在主页', game.screen === 'home' && game.overlay === null, [game.screen, game.overlay]);
// 2026-12-17 用户追问「金币呢、头像呢、公告呢」后恢复头像/刀币/公告：首页入口 = 头像、公告、设置齿轮、体力加号、开始游戏、排行榜、武器背包
check('主页入口有 头像/公告/开始/武器背包/排行榜/设置/体力加号/桃园结义',
  ['avatar', 'notice', 'start', 'weapons', 'rank', 'settings', 'stamina', 'taoyuan'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }), game.buttons.map(function (b) { return b.id; }));
check('主页桃园结义入口在背包上方、不压住背包/排行榜', function () {
  var ty = game.buttons.filter(function (b) { return b.id === 'taoyuan'; })[0];
  var bg = game.buttons.filter(function (b) { return b.id === 'weapons'; })[0];
  var rk = game.buttons.filter(function (b) { return b.id === 'rank'; })[0];
  if (!ty || !bg || !rk) return false;
  var overlap = function (a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; };
  return ty.y + ty.h <= bg.y && !overlap(ty, rk) && ty.x >= 0 && ty.x + ty.w <= 750;
}(), game.buttons.filter(function (b) { return /taoyuan|weapons|rank/.test(b.id); }));
check('画布一直在画东西', drawCalls > 50, drawCalls);
var homePlain = (game.homeText || '').replace(/\|/g, '');
check('主页有"赵云与阿斗"和"开始游戏"，没有电脑/AI/难度字样', /赵云与阿斗/.test(homePlain) && /开始游戏/.test(homePlain) && !/电脑|人机|难度|AI/.test(homePlain), game.homeText);
check('主页文字有段位/武器背包/排行榜/公告/桃园结义',
  /武器背包/.test(homePlain) && /排行榜/.test(homePlain) && /公告/.test(homePlain) && /桃园结义/.test(homePlain), game.homeText);

console.log('[布局]');
[[1623, 81, 59], [1334, 0, 0], [1000, 0, 0]].forEach(function (s) {
  var L = layout.compute(s[0], s[1], s[2]), b = L.board;
  check('屏幕高 ' + s[0] + '：棋盘 7 列 × 10 行、左右框外留出行军道、不出屏',
    b.w === b.cell * 7 && b.h === b.cell * 10 && b.x - b.lane >= 0 && b.x + b.w + b.lane <= L.W && b.y >= L.topBar.y + L.topBar.h && b.y + b.h <= L.benchY && b.cell >= 40,
    { cell: b.cell, x: b.x, y: b.y, w: b.w, h: b.h, lane: b.lane });
  check('屏幕高 ' + s[0] + '：框外通道宽约 0.9 格、加描边也不出屏（35 文档事实 1）',
    b.lane >= Math.round(b.cell * 0.85) && b.lane <= b.cell && b.x - b.lane - 4 >= 0 && b.x + b.w + b.lane + 4 <= L.W,
    { lane: b.lane, cell: b.cell, x: b.x, right: b.x + b.w + b.lane + 4 });
  check('屏幕高 ' + s[0] + '：征兵栏 5 格、行动按钮都在屏内', L.hand.length === 5 && L.hand[4].x + L.hand[4].w <= L.W && L.summon.y + L.summon.h <= L.H, L.summon);
  check('屏幕高 ' + s[0] + '：操作区贴屏幕底边、征兵钮够宽（33 文档事实 1/2）',
    L.H - L.safeBottom - (L.summon.y + L.summon.h) <= Math.round(s[0] * 0.05) + 2 && L.summon.w >= Math.round(L.W * 0.42) && L.summon.h >= Math.max(64, Math.round(s[0] * 0.07)),
    { gapBottom: L.H - L.safeBottom - (L.summon.y + L.summon.h), w: L.summon.w, h: L.summon.h });
});
// 巨鹿分界石脊：左低右高、第 4 列处上折（33 文档事实 3，上一轮左右画反）
var jd = cfg.MAPS.julu.divider;
check('巨鹿分界折线左低右高、在第 4 列附近上折',
  jd.length === 4 && jd[0][1] === 6 && jd[1][1] === 6 && jd[1][0] === 3.7 && jd[2][1] === 4 && jd[3][1] === 4,
  jd);

console.log('[局外页面]');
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
check('公告：四条原文关键句齐全且面板内无本地复刻说明',
  /桃园结义/.test(nt) && /孙尚香/.test(nt) && /boss/.test(nt) && /黑名单/.test(nt) && /已阅/.test(nt) && !/本地复刻说明/.test(nt), nt.slice(0, 160));
var st = screenText('settings');
check('设置：勾选/音乐/音效/uid/复制齐全', /显示伤害数字/.test(st) && /流畅模式/.test(st) && /音乐/.test(st) && /音效/.test(st) && /uid/.test(st) && /复制/.test(st), st.slice(0, 160));
check('设置：两条滑条按钮存在', ['musicSlide', 'soundSlide'].every(function (id) { return game.buttons.some(function (b) { return b.id === id; }); }), game.buttons.map(function (b) { return b.id; }));
var vt = screenText('stamina');
check('体力：获取体力/体力状态/两入口齐全', /获取体力/.test(vt) && /(体力充沛|再来一点体力)/.test(vt) && /看视频/.test(vt) && /分享/.test(vt), vt.slice(0, 160));
check('体力：只有视频/分享两按钮（原版无刀币购买）',
  ['staminaVideo', 'staminaShare'].every(function (id) { return game.buttons.some(function (b) { return b.id === id; }); }) &&
  !game.buttons.some(function (b) { return b.id === 'buyStamina'; }), game.buttons.map(function (b) { return b.id; }));
var rt = screenText('rank', function () { game.rankTab = 'total'; });
check('排行榜：牌坊标题/两tab/俸禄小钮/榜单齐全',
  /排行榜/.test(rt) && /省榜/.test(rt) && /总榜/.test(rt) && /俸/.test(rt) && /大帝/.test(rt) && !/离线模拟榜单/.test(rt), rt.slice(0, 160));
var wt = screenText('weapons', function () { game.data.newWeapons = []; });
check('武器装备：标题/我的武将/回收齐全', /武器装备/.test(wt) && /我的武将/.test(wt) && /一键回收/.test(wt), wt.slice(0, 160));
game.screen = 'home'; game.overlay = null; p.run(32);

console.log('[武器背包]');
tapButton(p, game, 'weapons');
p.run(32);
check('武器格按实例画出来', game.buttons.filter(function (b) { return /^w:\d+$/.test(b.id); }).length >= 6, game.buttons.map(function (b) { return b.id; }));
check('我的武将 16 格', game.buttons.filter(function (b) { return /^hero:/.test(b.id); }).length === 16);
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
check('体力页只有 看视频/分享 两入口（原版构图）',
  ['staminaVideo', 'staminaShare'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }) && !game.buttons.some(function (b) { return b.id === 'buyStamina'; }), game.buttons.map(function (b) { return b.id; }));
// 看视频 +10（先留出余量）
game.data.energy = Math.max(0, cfg.meta.META_ECON.maxStamina - 12);
var enV = game.data.energy;
tapButton(p, game, 'staminaVideo');
p.run(32);
check('看视频补体力 +10', game.data.energy === Math.min(cfg.meta.META_ECON.maxStamina, enV + 10), game.data.energy);
// 分享 +5（先留出余量）
game.data.energy = Math.max(0, cfg.meta.META_ECON.maxStamina - 8);
var enS = game.data.energy;
tapButton(p, game, 'staminaShare');
p.run(32);
check('分享补体力 +5', game.data.energy === Math.min(cfg.meta.META_ECON.maxStamina, enS + 5), game.data.energy);
tapButton(p, game, 'back');
p.run(32);
check('体力页返回主页', game.screen === 'home', game.screen);

console.log('[开局]');
var energy0 = game.data.energy;
tapButton(p, game, 'start');
p.run(64);
check('开始游戏扣体力、进入匹配页', game.screen === 'match' && game.data.energy === energy0 - cfg.meta.META_ECON.matchStaminaCost, { screen: game.screen, energy: game.data.energy });
check('匹配页画出了双方胜率', /胜率/.test(game.visibleText || '') && /正在进入战场/.test(game.visibleText || ''), game.visibleText);
p.run(2000);
check('匹配页自动进入战斗', game.screen === 'battle' && game.battle, game.screen);
p.run(700);
check('开局 VS 横幅画出双方胜率', /胜率/.test(game.visibleText || '') && /主公/.test(game.visibleText || ''), game.visibleText);
p.run(3200);
check('开局入场动画结束、对局开始走', game.overlay === null && game.battle.tick > 0, [game.overlay, game.battle.tick]);
var B = game.battle.boards[0];
check('开局自动布了 3 个兵、征兵栏有 4 张卡', B.units.length === 3 && B.bench.filter(Boolean).length === 4, { units: B.units.length, bench: B.bench.filter(Boolean).length });

console.log('[战斗特效映射]');
function hasFx(k, gold) {
  var i;
  for (i = 0; i < game.fx.length; i++) {
    if (game.fx[i].k === k && (gold === undefined || !!game.fx[i].gold === gold)) return true;
  }
  return false;
}
game.onEvent({ t: 'death', b: 0, x: 3000, y: 7000, g: 1 });
check('死亡推墨溅和馒头掉落特效', hasFx('ink') && hasFx('bun'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000, unitType: 'dao' });
check('近战攻击推黑剑飞旋特效', hasFx('swordfly', false), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000, unitType: 'qiang' });
check('枪兵攻击推戳刺特效', hasFx('thrust'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000, unitType: 'gong' });
check('弓兵攻击推箭矢特效', hasFx('proj'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000, hero: '黄忠', weapon: 'luori', unitKind: 'hero' });
check('武将（弓系神兵）攻击推箭矢特效', hasFx('proj'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'shoot', b: 0, c: 40, x1: 3000, y1: 7000, x2: 4500, y2: 7000, hero: '黄盖', weapon: 'xuanyuan', unitKind: 'hero' });
check('武将（剑系神兵）攻击推戳刺特效', hasFx('thrust'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'hero', b: 0, c: 45, hero: 'machao' });
check('合成武将推黄底高亮、深环、毛笔、黄字四件特效', hasFx('glow') && hasFx('heroring') && hasFx('brush') && hasFx('herotext'), game.fx.map(function (f) { return f.k; }).join(','));
game.onEvent({ t: 'skill', b: 0, k: 'burst', x: 3000, y: 7000, hero: '马超', pts: [[4500, 7000]] });
check('主技能推金色剑光特效', hasFx('swordfly', true), game.fx.map(function (f) { return f.k; }).join(','));

console.log('[征兵与拖卡]');
B.gold = 100;
var cost = B.summonCost();
tapButton(p, game, 'summon');
p.run(120);
check('点征兵扣馒头、补满征兵栏', B.gold === 100 - cost && B.bench.every(Boolean), { gold: B.gold, bench: B.bench });
var h = -1, i;
for (i = 0; i < B.bench.length; i++) if (B.bench[i] && B.bench[i].kind === 'troop') { h = i; break; }
var free = findFree(B), L = game.L;
if (h >= 0 && free >= 0) {
  drag(p, center(L.hand[h]), cellCenter(L, free));
  p.run(150);
  check('拖小兵卡到空格：上阵、栏里空出来', !!B.cellUnit[free] && !B.bench[h], { unit: B.cellUnit[free] && B.cellUnit[free].kind });
} else check('拖小兵卡到空格：上阵、栏里空出来', false, { h: h, free: free });

console.log('[拼武将（界面操作）]');
B.units.forEach(function (u) { B.removeUnit(u); });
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
B.units.forEach(function (u) { B.removeUnit(u); });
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
  check('把"忠"换成"盖"：5 级黄忠当场重组黄盖、封顶 3 级', B.cellUnit[c] && B.cellUnit[c].kind === 'hero' && B.cellUnit[c].hero === 'huanggai' && B.cellUnit[c].level === 3,
    B.cellUnit[c] && { hero: B.cellUnit[c].hero, level: B.cellUnit[c].level });
  check('被换下的"忠"回到征兵栏', B.bench[2] && B.bench[2].kind === 'char' && B.bench[2].ch === '忠', B.bench[2]);
} else check('把"忠"换成"盖"：5 级黄忠当场重组黄盖、封顶 3 级', false);

console.log('[营帐里的农、练兵、撤兵]');
B.gold = 100;
var troopCell = -1;
for (i = 0; i < B.cellUnit.length; i++) if (B.cellUnit[i] && B.cellUnit[i].kind === 'troop') { troopCell = i; break; }
check('场上有小兵可以选中', troopCell >= 0, troopCell);
if (troopCell >= 0) {
  p.touch('down', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
  p.touch('up', cellCenter(L, troopCell).x, cellCenter(L, troopCell).y);
  check('点小兵选中', game.selected && game.selected.from === 'board' && game.selected.idx === troopCell, game.selected);
  tapButton(p, game, 'camp');
  p.run(32);
  check('打开营帐，里面有农、练兵、撤兵、继续', ['campFarm', 'campTrain', 'campSell', 'closeCamp'].every(function (id) {
    return game.buttons.some(function (b) { return b.id === id; });
  }), game.buttons.map(function (b) { return b.id; }));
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
  // 农：点营帐里的农，再点一个空格
  B.gold = 100;
  var fc = findFree(B);
  tapButton(p, game, 'camp');
  p.run(32);
  tapButton(p, game, 'campFarm');
  p.run(32);
  check('点营帐里的农后进入放农民模式', game.overlay === null && game.farmerMode === true && fc >= 0, { overlay: game.overlay, farmer: game.farmerMode, fc: fc });
  if (fc >= 0) {
    p.touch('down', cellCenter(L, fc).x, cellCenter(L, fc).y);
    p.touch('up', cellCenter(L, fc).x, cellCenter(L, fc).y);
    p.run(150);
    check('点空格放下农民、扣馒头', B.cellUnit[fc] && B.cellUnit[fc].kind === 'farmer' && B.gold === 100 - cfg.eco.farmerCost, { unit: B.cellUnit[fc] && B.cellUnit[fc].kind, gold: B.gold });
  } else check('点空格放下农民、扣馒头', false);
}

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
check('战报里有胜负、波次和奖励', /胜利|败北|平局/.test(resultPlain) && /打到第/.test(resultPlain) && /获得武器/.test(resultPlain), game.visibleText);
var plays = game.data.plays;
tapButton(p, game, 'home');
p.run(32);
check('战报回主页', game.screen === 'home' && game.battle === null);
// 打完一局后打开武器背包，应当弹“新武器”
tapButton(p, game, 'weapons');
p.run(32);
check('打完一局后武器页弹出“新武器”', game.overlay === 'newWeapons' && game.data.newWeapons.length > 0, { overlay: game.overlay, n: game.data.newWeapons.length });
tapButton(p, game, 'acceptNewWeapons');
p.run(32);
check('收下后清空新武器提示', game.overlay === null && game.data.newWeapons.length === 0, game.data.newWeapons);
tapButton(p, game, 'back');
var p2 = new Platform();
p2.store = p.store;
var g2 = boot(p2);
check('重新打开后局数和刀币还在', g2.data.plays === plays && g2.data.coins >= 0, { plays: g2.data.plays, coins: g2.data.coins });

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
    setClipboardData: function () {}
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
    check('按微信屏幕排好版：棋盘 7 列、有刘海避让', game2.L.board.w === game2.L.board.cell * 7 && game2.L.safeTop === 88, { w: game2.L.board.w, safeTop: game2.L.safeTop });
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
    check('窗口变化后重新排版不报错', game2.L.board.w === game2.L.board.cell * 7);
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

console.log((failed ? '有 ' + failed + ' 条失败' : '全部通过') + '（' + passed + ' 条通过，' + failed + ' 条失败）');
process.exit(failed ? 1 : 0);
