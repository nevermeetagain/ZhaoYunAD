(function () {
'use strict';
var __m = {};
__m["src/ai/opponent.js"] = function (module, exports, require) {
'use strict';
// 电脑对手。和真人走同一条路：读棋盘、下命令，从不直接改棋盘数据。
// 每次决策先拿一份棋盘副本，在副本上用同一份规则代码预演；预演不通的命令不会发出去。
// 这样电脑下的命令一定合法，而且同一局可以原样重演。
var Rng = require('../core/rng.js').Rng;

var DUMMY = { emit: function () {} };

function AI(controller, cfg) {
  this.name = controller.difficulty;
  this.cfg = cfg.eco.ai[controller.difficulty] || cfg.eco.ai.normal;
}

function tryCmd(B, cmd) {
  if (cmd.t === 'place') return B.doPlace(DUMMY, cmd.h, cmd.c);
  if (cmd.t === 'move') return B.doMove(DUMMY, cmd.f, cmd.c);
  if (cmd.t === 'back') return B.doBack(DUMMY, cmd.f, cmd.h);
  if (cmd.t === 'summon') return B.doSummon(DUMMY);
  if (cmd.t === 'train') return B.doTrain(DUMMY);
  if (cmd.t === 'farmer') return B.doFarmer(DUMMY, cmd.c);
  return 'none';
}

AI.prototype.decide = function (battle, bi) {
  var R = battle.boards[bi], cfg = this.cfg, rules = battle.cfg, names = rules.units.NAMES, maxLv = rules.eco.maxLevel;
  if (R.dead) return 0;
  if (R.aiRng.int(100) < cfg.idlePct) return 0;

  var B = R.clone(), issued = 0, n = B.cells.length, cols = B.map.cols, h, c, i, j;
  B.rng = new Rng(R.rng.s);
  B.aiRng = new Rng(R.aiRng.s);

  function go(cmd) {
    if (tryCmd(B, cmd) !== 'ok') return false;
    battle.addCommand(bi, cmd);
    issued++;
    return issued < cfg.maxCmds;
  }
  function empties() {
    var r = [], x;
    for (x = 0; x < n; x++) if (B.buildable(x) && !B.cellUnit[x]) r.push(x);
    return r;
  }
  function wastes() {
    var r = [], x;
    for (x = 0; x < n; x++) if (B.mine(x) && B.cells[x] === 1) r.push(x);
    return r;
  }
  function benchWhere(pred) {
    for (var x = 0; x < B.bench.length; x++) if (B.bench[x] && pred(B.bench[x])) return x;
    return -1;
  }
  function benchCount() {
    var k = 0, x;
    for (x = 0; x < B.bench.length; x++) if (B.bench[x]) k++;
    return k;
  }
  function unitWhere(pred) {
    var x;
    for (x = 0; x < n; x++) if (B.cellUnit[x] && B.cellUnit[x].cell === x && pred(B.cellUnit[x])) return x;
    return -1;
  }
  function charAt(x) { var u = B.cellUnit[x]; return u && u.kind === 'char' ? u.ch : ''; }
  // 找一个能给两个字并排的位置。返回 {a: 放第一个字的格, b: 第二个字应该放的格}
  function pairSpot(chA, chB) {
    var free = empties(), k, cell, right, down;
    for (k = 0; k < free.length; k++) {
      cell = free[k];
      right = cell + 1;
      down = cell + cols;
      if (cell % cols < cols - 1 && B.buildable(right) && !B.cellUnit[right]) return { a: cell, b: right };
      if (Math.floor(down / cols) < B.map.rows && B.buildable(down) && !B.cellUnit[down]) return { a: cell, b: down };
    }
    return null;
  }

  var more = true;

  // 1 凑武将：征兵栏里两个字能拼成两字名，就并排放下（一次最多下两条命令）
  if (more) {
    var h1, h2, ca, cb, spot;
    for (h1 = 0; h1 < B.bench.length && more; h1++) {
      ca = B.bench[h1];
      if (!ca || ca.kind !== 'char') continue;
      for (h2 = 0; h2 < B.bench.length && more; h2++) {
        if (h2 === h1) continue;
        cb = B.bench[h2];
        if (!cb || cb.kind !== 'char' || !names[ca.ch + cb.ch]) continue;
        if (B.hasHero(names[ca.ch + cb.ch])) continue;
        spot = pairSpot(ca.ch, cb.ch);
        if (!spot) continue;
        if (go({ t: 'place', h: h1, c: spot.a })) {
          // 第一个字放好了，第二个字放到旁边
          more = go({ t: 'place', h: h2, c: spot.b });
        }
      }
    }
  }

  // 2 场上有落单的字：把搭档放到它旁边（左、右、上、下）
  if (more && issued < cfg.maxCmds) {
    var placed = false;
    for (h = 0; h < B.bench.length && more && !placed; h++) {
      var card = B.bench[h];
      if (!card || card.kind !== 'char') continue;
      for (c = 0; c < n && more && !placed; c++) {
        var mateCh = charAt(c);
        if (!mateCh || mateCh === card.ch) continue;
        var opts = [];
        if (names[card.ch + mateCh] && !B.hasHero(names[card.ch + mateCh])) {
          if (c % cols > 0) opts.push(c - 1);
          if (c - cols >= 0) opts.push(c - cols);
        }
        if (names[mateCh + card.ch] && !B.hasHero(names[mateCh + card.ch])) {
          if (c % cols < cols - 1) opts.push(c + 1);
          if (c + cols < n) opts.push(c + cols);
        }
        for (i = 0; i < opts.length; i++) {
          if (!B.buildable(opts[i]) || B.cellUnit[opts[i]]) continue;
          if (go({ t: 'place', h: h, c: opts[i] })) placed = true;
          break;
        }
      }
    }
  }

  // 3 格子满了：先合成同级小兵，再铲荒地
  if (more && empties().length === 0) {
    var merged = false;
    for (h = 0; h < B.bench.length && more && !merged; h++) {
      var it0 = B.bench[h];
      if (!it0 || it0.kind !== 'troop') continue;
      var buddy = unitWhere(function (x) { return x.kind === 'troop' && x.type === it0.type && x.level === it0.level && x.level < maxLv; });
      if (buddy >= 0) { if (go({ t: 'place', h: h, c: buddy })) merged = true; }
    }
    if (more && !merged) {
      var hs = benchWhere(function (x) { return x.kind === 'shovel'; }), ws = wastes(), dig = -1, best = -1, sc;
      for (i = 0; i < ws.length; i++) {
        sc = battle.coverage(bi, ws[i], 'dao') + battle.coverage(bi, ws[i], 'gong');
        if (sc > best) { best = sc; dig = ws[i]; }
      }
      if (hs >= 0 && dig >= 0) go({ t: 'place', h: hs, c: dig });
    }
  }

  // 3.5 手里有铲子、场上有荒地：偶尔先挖开一块（荒地是死格，挖开能多放单位）
  if (more && issued < cfg.maxCmds) {
    var hs1 = benchWhere(function (x) { return x.kind === 'shovel'; }), ws1 = wastes(), dig1 = -1, best1 = -1, sc1;
    if (hs1 >= 0 && ws1.length && B.aiRng.int(100) < 40) {
      for (i = 0; i < ws1.length; i++) {
        sc1 = battle.coverage(bi, ws1[i], 'dao') + battle.coverage(bi, ws1[i], 'gong');
        if (sc1 > best1) { best1 = sc1; dig1 = ws1[i]; }
      }
      if (dig1 >= 0) more = go({ t: 'place', h: hs1, c: dig1 });
    }
  }

  // 4 上阵：小兵放到最能打到敌人路线的空格；名字字在空格宽裕时才拿出来
  if (more && issued < cfg.maxCmds) {
    var free = empties();
    for (h = 0; h < B.bench.length && more; h++) {
      var it = B.bench[h];
      if (!it) continue;
      if (it.kind === 'troop') {
        if (!free.length) continue;
        var buddy2 = unitWhere(function (x) { return x.kind === 'troop' && x.type === it.type && x.level === it.level && x.level < maxLv; });
        if (free.length <= 1 && buddy2 >= 0) { more = go({ t: 'place', h: h, c: buddy2 }); continue; }
        more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, it.type, true) });
        free = empties();
      } else if (it.kind === 'char' && (free.length >= 4 || benchCount() >= B.bench.length)) {
        more = go({ t: 'place', h: h, c: battle.pickCell(bi, free, 'dao', false) });
        free = empties();
      }
    }
    // 空着两个以上的格子、馒头也宽裕时，放一个农民
    if (more && free.length >= 3 && B.gold >= rules.eco.farmerCost + 20 && B.aiRng.int(100) < 35) {
      go({ t: 'farmer', c: battle.pickCell(bi, free, 'dao', false) });
    }
  }

  // 5 征兵：馒头够（留一点余量）或者征兵栏空了
  if (more) {
    var cost = B.summonCost();
    if (B.gold >= cost + cfg.summonReserve || (benchCount() === 0 && B.gold >= cost)) go({ t: 'summon' });
  }
  return issued;
};

module.exports = { AI: AI };

};
__m["src/config/economy.js"] = function (module, exports, require) {
'use strict';
// 局内经济与节奏。界面上的"馒头"就是这个 gold。
// 来自原版视频/报道：开局 10 个馒头、征兵 12 起每次加 2、阿斗 10 颗心（两排各 5 颗）、征兵栏 5 格；
// 其余（击杀奖励、卖血补偿、农、练兵）是工作默认，登记在 docs/02-需求/20。
module.exports = {
  tickMs: 50,             // 一个逻辑帧 50 毫秒
  inputDelayTicks: 2,     // 命令隔两帧生效（留出网络余量）
  maxLevel: 5,            // 小兵和名字字最高 5 级
  startGold: 10,          // 开局馒头
  summonBaseCost: 12,     // 第一次征兵 12
  summonStepCost: 2,      // 之后每次贵 2
  hearts: 10,             // 阿斗的命：视频里是两排红果，共 10 颗
  maxHearts: 10,
  hitGold: 2,             // 阿斗每被打一下补 2 个馒头（卖血经济）
  handSize: 5,            // 征兵栏 5 格
  benchStart: 4,          // 开局送 4 张卡
  autoPlace: 3,           // 开局自动布 3 个单位
  // 征兵抽卡权重：小兵 / 名字字 / 铲子
  rollWeights: { troop: 62, char: 28, shovel: 10 },
  // 抽名字字时，有多大比例直接抽"场上落单的字"的搭档（%）。不设这个值很难凑出武将。
  partnerBiasPct: 70,
  // 农民：点"农"花 20 个馒头放一个农民，每 15 秒产 1 个馒头
  farmerCost: 20,
  farmerTicks: 300,
  // 练兵：每局 2 次，点一次把场上等级最低的一个兵升 1 级
  lianbingCharges: 2,
  // 撤兵：把一个单位收回，退还等级 × 2 个馒头
  sellRefundPerLevel: 2,
  // 编队自动摆放时优先选离敌人路线近的格子
  ai: {
    easy:   { interval: 55, idlePct: 20, maxCmds: 1, summonReserve: 4 },
    normal: { interval: 28, idlePct: 6,  maxCmds: 2, summonReserve: 2 }
  }
};

};
__m["src/config/enemies.js"] = function (module, exports, require) {
'use strict';
// 敌人与波次。数值是工作默认（原版没有公开），用 tools/sim.js 调出来的。
// 等级：敌人头上的小数字；hpPerLevel 每级生命；speed 每帧前进的毫格（1000 = 1 格）；
// hearts 走到阿斗面前扣几颗心；reward 击杀得到的馒头。
module.exports = {
  ENEMY_ORDER: ['zei', 'boss'],
  ENEMIES: {
    zei:  { char: '贼', hpPerLevel: 3, speed: 26, hearts: 1, reward: 1 },
    boss: { char: '将', hpMult: 10, speed: 16, hearts: 3, reward: 6 }
  },
  WAVES: {
    firstDelayTicks: 100,   // 开局准备 5 秒，先看清棋盘
    spawnGapBase: 42,       // 同一波两只敌人出生间隔
    spawnGapStep: 2,
    spawnGapMin: 10,
    waveGapTicks: 360,      // 上一波出完后到下一波开始（18 秒，视频第 2/3 波间隔约 15-20 秒）
    countBase: 3,
    countStep: 1,
    countCap: 18,
    countJitter: 2,
    levelBase: 2,
    levelStepWaves: 4,
    levelMax: 6,
    levelJitterPct: 35,
    hpStepPct: 20,          // 每波生命复利增长 20%
    bossEvery: 5,
    knockGuardTicks: 100
  }
};

};
__m["src/config/home-layout.js"] = function (module, exports, require) {
'use strict';
// 首页布局基准 v2.0（2026-12-17 重定）。
//
// 依据两件事实：
//   1. TapTap 官方商店首页截图（608×1080）逐像素扫描量取（脚本量出的包围盒与行列分界）；
//   2. 用户 2026-12-17 按新版本客户端实测的裁决：
//      - 「开始游戏」上方没有交叉双剑；
//      - 按钮右侧没有图标（没有桃园结义印章）；
//      - 左上角只有齿轮设置 + 体力条（没有头像、刀币条、公告木牌）。
//      本轮同时删掉了原实现里的右上假胶囊。
//
// 单位：750 宽画布的设计单位 = 原图 608×1080 像素 × 750/608（×1.2336）。
// 结构：顶栏 → 标题块 → 棋盘块 → 开始按钮块 → 底部入口块，按序流式堆叠。
//   参考比例（16:9，H≈1332）下各元素与原图逐项对齐；其他比例整页等比缩放，
//   多出来的高度按 slack 权重分给块与块之间的间隙（不进内容内部，所以永不重叠）。

module.exports = {
  // 顶栏：齿轮（设置）+ 体力条（内置大闪电、当前/上限、右端绿色加号）。
  // 原图：齿轮 bbox 17..90 / 7..80 px；体力条芯 117..325 / 15..75 px；加号圆心 (300,45) px。
  header: {
    h: 100, compactH: 96, compactBelow: 900,
    gear: { cx: 66, cy: 54, r: 45 },
    bar: { x: 144, y: 18, w: 258, h: 74, r: 37 },
    bolt: { cx: 174, cy: 54, w: 36, h: 58 },
    plus: { cx: 372, cy: 55, r: 27 },
    hitPad: 12
  },

  // 标题块：红题字 → 金段位 → 五格大星槽（后面衬白色祥云纹带）。
  // 原图：题字 129..481 / 87..174 px（中心 376,161）；段位中心 y 237；
  //       星槽中心 y 305、外半径 36.4、相邻中心距 64.6px→80 单位。
  title: {
    h: 238,
    brushSize: 100,
    brushDY: 54,
    cloudDY: 146,
    cloudS: 120,
    rankDY: 130,
    rankSize: 38,
    starDY: 198,
    starSize: 36,
    starGap: 80,
    starCount: 5
  },

  // 棋盘块：3 列 × 3 行透视木牌（不是等距菱形），中心格铺深橄榄草席。
  // 2026-12-17 复核（按原图像素描线重新量取，替换首版量错的四角）：
  //   原图四角 px：TL(192,349) TR(506,351) BR(439,510) BL(110,508)；棋盘质心 (308,431.5)；
  //   相对 W/2 的设计单位偏移（×750/608=1.2336）：TL(-138,-102) TR(249,-99) BR(167,97) BL(-239,94)。
  // 列分界不是三等分（原图中列更宽）：u = 0 / 0.30 / 0.767 / 1。
  // 行分界实测：y = 349 / 407 / 475 / 514（底行更矮）→ v = 0 / 0.352 / 0.764 / 1。
  board: {
    h: 395, cyInBlock: 123,
    rows: 3, cols: 3,
    colU: [0, 0.30, 0.767, 1],
    rowV: [0, 0.352, 0.764, 1],
    tl: [-138, -102], tr: [249, -99], br: [167, 97], bl: [-239, 94],
    line: 11, lineColor: '#877865',
    tile: '#fbf5e7', tileEdge: '#eadfc9',
    // 中心草席（原图四角 TL(284,419) TR(378,412) BR(352,468) BL(254,471) px，比中心格略内收）
    mat: { tl: [-25, -15], tr: [91, -24], br: [59, 45], bl: [-62, 49] },
    matColor: '#8a7c4c', matLine: '#5d5330',
    // 大黑「斗」（手绘笔画，不用字体）：原图墨迹 x256..341 / y354..482 px，字心换算 (−7,−17)
    dou: { dx: -7, dy: -17 },
    // 「斗」头顶的金色华盖：原图 x266..348 / y326..352 px，流苏垂到 y≈362
    canopy: { dx: 4, dy: -114, w: 100, h: 36, tassel: 22 },
    // 赭色「赵云」：原图 赵 x195..262、云 x285..350，y≈498..552 px；字心 (−38,116)，两字中心距 108
    zhaoyun: { dx: -38, dy: 116, gap: 108, size: 86 },
    // 长枪：原图枪尾 (277,583) → 枪尖 (318,452) px；红缨在枪头下方
    spear: { bx: -33, by: 187, tx: 17, ty: 25, blade: 40, bladeW: 22 },
    // 骑驴斗笠武将（右下，压在棋盘右前角外）：原图包围盒 x338..508 / y478..650 px，中心 (423,564)
    rider: { dx: 147, dy: 166, s: 186 },
    // 两侧灌木丛 [cx, cy, rx, ry]（相对质心），叶色灰绿 + 墨线
    bushL: [[-286, -46, 34, 40], [-262, -6, 40, 48], [-276, 52, 38, 44], [-244, 96, 46, 40], [-214, 130, 40, 28], [-214, 36, 30, 44]],
    bushR: [[262, -66, 34, 36], [290, -18, 34, 44], [284, 46, 40, 46], [252, 92, 44, 40], [224, 124, 38, 28], [240, 30, 30, 42]],
    bushFill: '#c4cbb4', bushLine: '#8d9880', bushDark: '#7c876f'
  },

  // 开始按钮块：砖红漆木牌匾，只有「开始游戏」+ 右侧黄色闪电（新版无上方双剑、无右侧印章）。
  // 原图外框 x 140..464 / y 727..855 px → 400×158 单位，中心 y 976；
  // 文字（白字粗描边）中心在按钮中心左 20；闪电中心在按钮中心右 108。
  start: {
    h: 190, w: 400, btnH: 158, btnDY: 24,
    textDX: -20, textSize: 54,
    boltDX: 108, boltW: 34, boltH: 50
  },

  // 底部入口块：左下排行榜小屋（匾上即「排行榜」，屋下无文字）+ 右下武器背包（下方金色标签）。
  // 原图：小屋中心 (84,935) px、约 92×102 px；背包中心 (535,938) px、约 106×100 px；
  //       「武器背包」标签中心 (529,992) px。
  footer: {
    h: 160, iconDY: 0,
    rankCx: 104, rankSize: 116, rankRatio: 1.12,
    bagCxFromRight: 92, bagSize: 130, bagTextDY: 134, bagTextSize: 30
  },

  // 块间隙基准（参考屏 16:9 下的原始距离）
  gap: { title: 7, board: 65, start: 68, footer: 27 },
  // 顶部留白（安全区下沿再留 6）
  topPad: 6,
  // 底部留白：参考屏底部到页脚块下沿的距离（原图背包标签下方还有约 97 单位墨石空地）
  margin: 76,
  // 底部说明文字（非原版内容：本地复刻声明，压在最底下墨色里，尽量不抢画面）
  version: { dy: 150, size: 14 },
  // 整页缩放：参考屏 16:9 = 1.0；长屏（20:9、21:9）允许小幅放大到 1.12 填补纵向留白，
  // 再多的余量仍只分给块间隙（内容不被拉变形）；矮屏/方屏等比缩小。
  minScale: 0.12, maxScale: 1.12,
  // 多余高度分给 4 段间隙的权重：标题上 / 标题-棋盘 / 棋盘-按钮 / 按钮-底部
  slack: [0.06, 0.26, 0.40, 0.28]
};

};
__m["src/config/index.js"] = function (module, exports, require) {
'use strict';
// 配置入口。游戏里一切可调的数值都在这几张表里，改数值不需要改代码。
var units = require('./units.js');
var enemies = require('./enemies.js');
var maps = require('./maps.js');
var eco = require('./economy.js');
var meta = require('./meta.js');
var homeLayout = require('./home-layout.js');

var CONFIG_VERSION = '0.4.0';

// 每种攻击方式一个编号，从 0 开始不重复（电脑算格子覆盖率时用它做缓存下标）
var coverId = 0;
units.TROOP_ORDER.forEach(function (t) { units.TROOPS[t].coverId = coverId++; });
units.HERO_ORDER.forEach(function (h) { units.HEROES[h].coverId = coverId++; });

// 五种品质的顺序：白→绿→蓝→紫→金。武器实例上的 q 用这里的字符串。
units.qualityOrder = ['white', 'green', 'blue', 'purple', 'gold'];
units.QUALITY_COLORS = { white: '#e8e8e8', green: '#7acb6a', blue: '#5aa8e8', purple: '#b078e8', gold: '#f0b840' };
units.QUALITY_NAMES = { white: '白', green: '绿', blue: '蓝', purple: '紫', gold: '金' };

module.exports = {
  version: CONFIG_VERSION,
  units: units,
  enemies: enemies,
  eco: eco,
  meta: meta,
  homeLayout: homeLayout,
  MAP_ORDER: maps.MAP_ORDER,
  MAPS: maps.MAPS
};

};
__m["src/config/maps.js"] = function (module, exports, require) {
'use strict';
// 地图表。按原版视频逐帧重画：玩法区 7 列 × 10 行，上下各 5 行；
// 左右各有一条 1 格宽的敌人行军道，位于棋盘框外，贯穿整个棋盘高度（走完约 9 格）。
// 格子符号：o = 空地（青色，可放，放下后变白）；. = 荒地（褐色，铲子挖开）；
//           # = 石墙（不能放、不能挖）；S = 开局白格。
// 每张图只写上半边（5 行 × 7 列），下半边由上半边旋转 180° 得到，保证两边完全对称。
// 依据：巨鹿视频里分界是一条 Z 字形荒地（我方左侧缺两行、对方右侧缺两行）、
//       云梦泽截图里分界是直的一条装饰草带；白色开局块固定 3 列 × 2 行。
var COLS = 7, ROWS = 10;

function parseHalf(half) {
  var grid = [], out = [], r, c, ch;
  for (r = 0; r < 5; r++) {
    grid.push([]);
    for (c = 0; c < COLS; c++) {
      ch = half[r].charAt(c);
      grid[r].push(ch === '#' ? 0 : ch === '.' ? 1 : ch === 'S' ? 3 : 2);
    }
  }
  for (r = 0; r < 5; r++) {
    out.push([]);
    for (c = 0; c < COLS; c++) out[r].push(grid[r][c]);
  }
  for (r = 4; r >= 0; r--) {
    out.push([]);
    for (c = COLS - 1; c >= 0; c--) out[out.length - 1].push(grid[r][c]);
  }
  return out;
}

var MAP_ORDER = ['julu', 'yunmeng', 'chibi', 'changban'];
var MAPS = {
  julu: {
    id: 'julu', name: '巨鹿', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'green',
    half: [
      'ooooooo',
      'oooSSSo',
      'oooSSSo',
      'ooooooo',
      'ooo....'
    ],
    bosses: ['张角', '张宝', '张梁']
  },
  yunmeng: {
    id: 'yunmeng', name: '云梦泽', cols: COLS, rows: ROWS,
    enemyChar: '娥', tone: 'pink', straight: true,
    half: [
      'ooooooo',
      'oooSSSo',
      'oooSSSo',
      'ooooooo',
      'ooooooo'
    ],
    bosses: ['孙尚香', '甄宓', '貂蝉']
  },
  chibi: {
    id: 'chibi', name: '赤壁', cols: COLS, rows: ROWS,
    enemyChar: '娥', tone: 'blue',
    half: [
      'o.o.o.o',
      'oooSSSo',
      'oooSSSo',
      '..o.o..',
      '.......'
    ],
    bosses: ['曹操', '夏侯惇', '张辽']
  },
  changban: {
    id: 'changban', name: '长坂坡', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'tan',
    half: [
      '#ooooo#',
      'oooSSSo',
      'oooSSSo',
      'o.....o',
      '.......'
    ],
    bosses: ['曹纯', '张郃', '许褚']
  }
};

// 敌方行军道：左道从下往上（走到左上角的斗），右道从上往下（走到右下角的斗）。
// 坐标单位是毫格（1000 = 1 格），x 在棋盘框外半格处；整条道长度 9000（9 格）。
var LANE = [
  [[-420, 9500], [-420, 500]],
  [[7420, 500], [7420, 9500]]
];
var DOU = [[-420, 430], [7420, 9570]];

(function () {
  var i, id, m, r, c, idx, cells;
  for (i = 0; i < MAP_ORDER.length; i++) {
    id = MAP_ORDER[i];
    m = MAPS[id];
    cells = parseHalf(m.half);
    m.cells = [];
    m.zone = [[], []];
    m.start = [[], []];
    for (r = 0; r < ROWS; r++) {
      for (c = 0; c < COLS; c++) {
        idx = r * COLS + c;
        m.cells.push(cells[r][c]);
        m.zone[r < 5 ? 1 : 0].push(1);
        if (cells[r][c] === 3) m.start[r < 5 ? 1 : 0].push(idx);
      }
    }
    m.paths = LANE;
    m.dou = DOU;
  }
})();

module.exports = { MAP_ORDER: MAP_ORDER, MAPS: MAPS, COLS: COLS, ROWS: ROWS };

};
__m["src/config/meta.js"] = function (module, exports, require) {
'use strict';
// 局外系统数值。全部是工作默认（原版没有公开），登记在 docs/02-需求/20。
// 本文件只放纯数据：不读时间、不调随机数、不碰平台接口。
var META_ECON = {
  initialCoins: 600,
  initialStamina: 30,
  maxStamina: 30,
  staminaRecoverMs: 5 * 60 * 1000,   // 每 5 分钟恢复 1 点
  matchStaminaCost: 5,
  winCoins: 80,
  lossCoins: 30,
  waveCoins: 2,        // 每打过一个波次额外给 2 刀币
  waveCoinCap: 30,
  firstHeroCoins: 100  // 图鉴里第一次召唤到某武将的奖励
};
META_ECON.staminaCost = META_ECON.matchStaminaCost;
META_ECON.staminaMax = META_ECON.maxStamina;

var QUALITY_ORDER = ['white', 'green', 'blue', 'purple', 'gold'];
var QUALITIES = {
  white:  { name: '白', color: '#e8e8e8', order: 0 },
  green:  { name: '绿', color: '#7acb6a', order: 1 },
  blue:   { name: '蓝', color: '#5aa8e8', order: 2 },
  purple: { name: '紫', color: '#b078e8', order: 3 },
  gold:   { name: '金', color: '#f0b840', order: 4 }
};

// 武器掉落：先抽品质，再在该品质里等概率抽一把武器。任何武器都能掉，品质决定实例强度。
var DROP = {
  baseRate: 1,           // 每局必掉一把（原版没有公开，先保证单机体验能看到成长）
  winBonusRate: 0,       // 胜负只影响刀币和星级
  maxRate: 1,
  pityAfter: 3,
  qualityWeights: { white: 40, green: 28, blue: 18, purple: 10, gold: 4 }
};

// 军衔：只看累计星级（赢一局 +1 星，输了不掉）。名称按原版截图"军士伍""大帝"来。
var RANKS = [
  { name: '新兵',     minStars: 0 },
  { name: '军士伍',   minStars: 5 },
  { name: '军士肆',   minStars: 12 },
  { name: '军士叁',   minStars: 22 },
  { name: '军士贰',   minStars: 35 },
  { name: '军士壹',   minStars: 50 },
  { name: '都尉',     minStars: 70 },
  { name: '校尉',     minStars: 95 },
  { name: '中郎将',   minStars: 125 },
  { name: '偏将军',   minStars: 160 },
  { name: '将军',     minStars: 200 },
  { name: '大将军',   minStars: 250 },
  { name: '大帝',     minStars: 320 }
];
RANKS.forEach(function (r, i) {
  r.index = i;
  // 每日俸禄：新兵 40，每升一段 +20，大帝 280
  r.salary = 40 + i * 20;
});

// 排行榜（离线模拟）。原版是真实省榜/总榜，这里没有服务器，用固定数据的"模拟榜单"，
// 界面会注明"本地模拟榜单"。省榜从这张表里按省份筛。
var PROVINCES = ['北京', '上海', '广东', '四川', '江苏', '浙江', '山东', '河南', '湖北', '湖南', '河北', '福建', '江西', '云南', '重庆', '陕西'];
var LEADERBOARD = [
  { name: '一页风云散', province: '四川', stars: 8399 },
  { name: '桃园小霸王', province: '上海', stars: 7429 },
  { name: '子龙护卫',   province: '云南', stars: 7237 },
  { name: '阿斗别怕',   province: '江西', stars: 7206 },
  { name: '长坂坡剑神', province: '重庆', stars: 7123 },
  { name: '常山赵子龙', province: '福建', stars: 7087 },
  { name: '锦马超',     province: '陕西', stars: 6590 },
  { name: '青龙偃月',   province: '河北', stars: 6412 },
  { name: '丈八蛇矛',   province: '河南', stars: 6230 },
  { name: '老当益壮',   province: '湖北', stars: 6018 },
  { name: '新野守城人', province: '湖南', stars: 5872 },
  { name: '单骑救主',   province: '山东', stars: 5640 },
  { name: '白袍小将',   province: '江苏', stars: 5412 },
  { name: '荆州牧',     province: '浙江', stars: 5203 },
  { name: '汉室宗亲',   province: '广东', stars: 4988 },
  { name: '八门金锁',   province: '北京', stars: 4712 }
];

var SETTINGS = {
  vibrate: true,
  quality: 'auto',      // auto | high | medium | low
  music: 70,
  sound: 80,
  damage: true,         // 显示伤害数字
  smooth: true          // 流畅模式
};
var QUALITY_SETTINGS = ['auto', 'high', 'medium', 'low'];
var AVATARS = ['zhaoyun', 'guanyu', 'zhangfei', 'huangzhong'];

module.exports = {
  META_ECON: META_ECON,
  QUALITY_ORDER: QUALITY_ORDER,
  QUALITIES: QUALITIES,
  DROP: DROP,
  RANKS: RANKS,
  PROVINCES: PROVINCES,
  LEADERBOARD: LEADERBOARD,
  SETTINGS: SETTINGS,
  QUALITY_SETTINGS: QUALITY_SETTINGS,
  AVATARS: AVATARS
};

};
__m["src/config/units.js"] = function (module, exports, require) {
'use strict';
// 兵种、武将、武器。所有数值集中在这里；改了这里所有对局都会变。
// 依据：原版体验视频逐帧 + 玩家截图 + 公开报道。
//   - 7 列 × 10 行、上下各一半、刀弓枪骑四种兵、"斗"（阿斗）在角落、馒头征兵
//   - 武将不是直接抽到，而是抽"赵""云"这样的名字字，按顺序摆在一起才合成
//   - 每位武将有专属武器，武器描述就是技能（龙胆亮银枪、丈八蛇矛、方天画戟来自视频原文）
// 视频里看不清的数值（攻击力、攻速、技能触发次数等）是工作默认，已在文档登记。

// 每秒 20 个逻辑帧（1 帧 = 50 毫秒）
var TROOP_ORDER = ['dao', 'gong', 'qiang', 'qi'];

// 兵种：attack 决定打几个 target
//   single 打一个；line 打同一直线一串（枪）；area 打目标周围一片（骑）
// dmg 单次伤害，cd 攻击间隔（帧），range 射程（毫格，1000 = 1 格）
var TROOPS = {
  dao:   { char: '刀', name: '刀兵', attack: 'single', dmg: 3, cd: 14, range: 1000 },
  gong:  { char: '弓', name: '弓兵', attack: 'single', dmg: 2, cd: 12, range: 3000 },
  qiang: { char: '枪', name: '枪兵', attack: 'line',   dmg: 2, cd: 16, range: 2000, lane: 500 },
  qi:    { char: '骑', name: '骑兵', attack: 'area',   dmg: 3, cd: 20, range: 1500, splash: 700 }
};

// 兵器类别决定武将怎么出手，也决定画什么动作：
//   dao 挥砍  qiang 突刺  mao 长矛横扫  gong 射箭  jian 剑刺
var WEAPONS = {
  longdan:   { name: '龙胆亮银枪', cls: 'qiang', atk: 10, desc: '每次攻击有10%概率召唤飞枪，对所有敌人无差别打击', skill: { every: 8, kind: 'spears', count: 8 } },
  zhangba:   { name: '丈八蛇矛',   cls: 'mao',   atk: 9,  desc: '释放灵蛇拦路攻击敌人；英雄每升一级多一条灵蛇', skill: { every: 6, kind: 'burst', mult: 3 } },
  hutou:     { name: '虎头湛金枪', cls: 'qiang', atk: 10, desc: '每次攻击有概率甩出枪阵，同时刺穿一排敌人', skill: { every: 5, kind: 'spears', count: 5 } },
  qinglong:  { name: '青龙偃月刀', cls: 'dao',   atk: 10, desc: '每几次攻击挥出一记横扫，对一整条线上的敌人造成3倍伤害', skill: { every: 5, kind: 'burst', mult: 3 } },
  fangtian:  { name: '方天画戟',   cls: 'mao',   atk: 10, desc: '每次攻击有概率将敌人挑起扔在地上，造成5倍伤害，并砸倒一片敌人', skill: { every: 7, kind: 'burst', mult: 5 } },
  luori:     { name: '落日弓',     cls: 'gong',  atk: 9,  desc: '蓄力射出一支贯日箭，穿透一整列敌人', skill: { every: 6, kind: 'spears', count: 4 } },
  yitian:    { name: '倚天剑',     cls: 'jian',  atk: 11, desc: '剑锋所至有概率震晕目标', skill: { every: 6, kind: 'stunOne', ticks: 40 } },
  xuanyuan:  { name: '轩辕剑',     cls: 'jian',  atk: 10, desc: '剑气爆发，震晕周围所有敌人', skill: { every: 7, kind: 'stun', radius: 1600, ticks: 40 } },
  zhuge:     { name: '诸葛连弩',   cls: 'gong',  atk: 8,  desc: '一次同时射击两个目标', skill: { every: 4, kind: 'spears', count: 2 } },
  bawang:    { name: '霸王弓',     cls: 'gong',  atk: 11, desc: '拉满弓弦，射出一记双倍伤害的重箭', skill: { every: 5, kind: 'burst', mult: 2 } },
  guding:    { name: '古锭刀',     cls: 'dao',   atk: 8,  desc: '刀锋带火，命中后让敌人持续灼烧', skill: { every: 6, kind: 'burn', ticks: 60 } },
  huxiao:    { name: '虎啸战刀',   cls: 'dao',   atk: 9,  desc: '一刀劈下，砸倒目标周围一片敌人', skill: { every: 6, kind: 'stun', radius: 1200, ticks: 30 } },
  qixing:    { name: '七星刀',     cls: 'dao',   atk: 9,  desc: '连斩两次，第二刀伤害翻倍', skill: { every: 4, kind: 'burst', mult: 2 } },
  santian:   { name: '三尖刀',     cls: 'dao',   atk: 9,  desc: '三尖齐出，同时刺穿三个敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  changdao:  { name: '长刀',       cls: 'dao',   atk: 7,  desc: '普通的长柄刀，攻击稳定', skill: { every: 6, kind: 'burst', mult: 2 } },
  diangang:  { name: '点钢枪',     cls: 'qiang', atk: 9,  desc: '枪尖点钢，刺穿一条线上的敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  lihua:     { name: '梨花枪',     cls: 'qiang', atk: 8,  desc: '枪花一抖，连刺三个敌人', skill: { every: 5, kind: 'spears', count: 3 } },
  gouliang:  { name: '钩镰枪',     cls: 'qiang', atk: 8,  desc: '钩住敌人往回拖，打退一段距离', skill: { every: 6, kind: 'knock', cells: 1200 } },
  daji:      { name: '大戟',       cls: 'mao',   atk: 9,  desc: '大戟横扫，同时打倒一排敌人', skill: { every: 6, kind: 'burst', mult: 2 } },
  shendiao:  { name: '射雕弓',     cls: 'gong',  atk: 8,  desc: '射程极远的强弓', skill: { every: 5, kind: 'burst', mult: 2 } },
  tietai:    { name: '铁胎弓',     cls: 'gong',  atk: 8,  desc: '铁胎硬弓，箭势沉重', skill: { every: 6, kind: 'burst', mult: 2 } },
  shenbi:    { name: '神臂弓',     cls: 'gong',  atk: 9,  desc: '神臂开弓，一支箭穿透一排敌人', skill: { every: 6, kind: 'spears', count: 3 } },
  luoyue:    { name: '落月弓',     cls: 'gong',  atk: 8,  desc: '月落箭出，射程很远', skill: { every: 5, kind: 'burst', mult: 2 } },
  jiao:      { name: '角弓',       cls: 'gong',  atk: 7,  desc: '轻巧的角弓，出手快', skill: { every: 6, kind: 'burst', mult: 2 } },
  changgong: { name: '长弓',       cls: 'gong',  atk: 7,  desc: '射程长的普通长弓', skill: { every: 6, kind: 'burst', mult: 2 } },
  moye:      { name: '莫邪',       cls: 'jian',  atk: 9,  desc: '雌剑出鞘，连刺两个敌人', skill: { every: 5, kind: 'spears', count: 2 } },
  ganjiang:  { name: '干将',       cls: 'jian',  atk: 9,  desc: '雄剑出鞘，重击目标', skill: { every: 5, kind: 'burst', mult: 3 } },
  dugu:      { name: '独孤九剑',   cls: 'jian',  atk: 10, desc: '剑意连绵，同时击中多个敌人', skill: { every: 5, kind: 'spears', count: 4 } },
  longyuan:  { name: '龙渊剑',     cls: 'jian',  atk: 10, desc: '剑气如龙，震晕周围敌人', skill: { every: 6, kind: 'stun', radius: 1400, ticks: 30 } },
  shuanggu:  { name: '双股剑',     cls: 'jian',  atk: 8,  desc: '双剑齐出，攻击两个目标', skill: { every: 5, kind: 'spears', count: 2 } },
  qinggang:  { name: '青釭剑',     cls: 'jian',  atk: 9,  desc: '削铁如泥，暴击目标', skill: { every: 5, kind: 'burst', mult: 2 } },
  qili:      { name: '七里剑',     cls: 'jian',  atk: 8,  desc: '剑光七里，穿透一排敌人', skill: { every: 6, kind: 'spears', count: 3 } },
  langya:    { name: '狼牙棒',     cls: 'dao',   atk: 8,  desc: '重棒砸地，震晕一片敌人', skill: { every: 7, kind: 'stun', radius: 1200, ticks: 30 } },
  tiejili:   { name: '铁蒺藜骨朵', cls: 'dao',   atk: 8,  desc: '骨朵横扫，砸倒一排敌人', skill: { every: 6, kind: 'burst', mult: 2 } }
};

// 武器掉落池：q 是品质档（1~5），atk 在基础值上加 (q-1)
var WEAPON_ORDER = [];
(function () {
  var k;
  for (k in WEAPONS) WEAPON_ORDER.push(k);
})();

// 16 名武将。chars 是名字字，按顺序摆在一起才合成；quality 金/紫决定最高等级。
// weapon 是专属武器；range/attack 从武器类别推出来，这里只写不同的地方。
// 来源：原版截图"我的武将"一栏（赵云/张飞/马超/关羽/黄忠/关平/关兴/张苞/张翼/黄盖/刘备/黄祖/孙尚香/甄宓/貂蝉/马忠）。
var HERO_ORDER = ['zhaoyun', 'zhangfei', 'machao', 'guanyu', 'huangzhong', 'guanping', 'guanxing', 'zhangbao',
                  'zhangyi', 'huanggai', 'liubei', 'huangzu', 'sunshangxiang', 'zhenmi', 'diaochan', 'mazhong'];
var HEROES = {
  zhaoyun:       { name: '赵云', chars: ['赵', '云'], quality: 'gold',   weapon: 'longdan' },
  zhangfei:      { name: '张飞', chars: ['张', '飞'], quality: 'gold',   weapon: 'zhangba' },
  machao:        { name: '马超', chars: ['马', '超'], quality: 'gold',   weapon: 'hutou' },
  guanyu:        { name: '关羽', chars: ['关', '羽'], quality: 'gold',   weapon: 'qinglong' },
  huangzhong:    { name: '黄忠', chars: ['黄', '忠'], quality: 'gold',   weapon: 'luori' },
  guanping:      { name: '关平', chars: ['关', '平'], quality: 'purple', weapon: 'fangtian' },
  guanxing:      { name: '关兴', chars: ['关', '兴'], quality: 'purple', weapon: 'fangtian' },
  zhangbao:      { name: '张苞', chars: ['张', '苞'], quality: 'purple', weapon: 'longdan' },
  zhangyi:       { name: '张翼', chars: ['张', '翼'], quality: 'purple', weapon: 'xuanyuan' },
  huanggai:      { name: '黄盖', chars: ['黄', '盖'], quality: 'purple', weapon: 'xuanyuan' },
  liubei:        { name: '刘备', chars: ['刘', '备'], quality: 'purple', weapon: 'xuanyuan' },
  huangzu:       { name: '黄祖', chars: ['黄', '祖'], quality: 'purple', weapon: 'luori' },
  // 隐藏武将：公告原文"玩家大帝段后通过击杀对应boss解锁"
  sunshangxiang: { name: '孙尚香', chars: ['孙', '尚', '香'], quality: 'gold',   weapon: 'luori', hidden: true },
  zhenmi:        { name: '甄宓', chars: ['甄', '宓'], quality: 'gold',   weapon: 'gong',  hidden: true },
  diaochan:      { name: '貂蝉', chars: ['貂', '蝉'], quality: 'gold',   weapon: 'jian',  hidden: true },
  mazhong:       { name: '马忠', chars: ['马', '忠'], quality: 'purple', weapon: 'gong',  hidden: true }
};
// 没写专属武器的隐藏武将用类别名代替具体武器，这里补一把同类别的基础武器。
HEROES.zhenmi.weapon = 'changgong';
HEROES.diaochan.weapon = 'shuanggu';
HEROES.mazhong.weapon = 'jiao';

// 012345 名字字表（去重）。抽字时按这张表等概率抽；隐藏武将没解锁时把他的字剔掉。
var CHARS = [];
(function () {
  var seen = {}, i, k, cs, c;
  for (i = 0; i < HERO_ORDER.length; i++) {
    cs = HEROES[HERO_ORDER[i]].chars;
    for (k = 0; k < cs.length; k++) {
      c = cs[k];
      if (!seen[c]) { seen[c] = 1; CHARS.push(c); }
    }
  }
})();

// 名字 → 武将 id。两个字、三个字都支持。
var NAMES = {};
(function () {
  var i, h;
  for (i = 0; i < HERO_ORDER.length; i++) {
    h = HEROES[HERO_ORDER[i]];
    NAMES[h.chars.join('')] = HERO_ORDER[i];
  }
})();

function heroBase(id) {
  var h = HEROES[id], w = WEAPONS[h.weapon];
  var range = w.cls === 'gong' ? 3000 : w.cls === 'jian' ? 1200 : w.cls === 'dao' ? 1000 : 2000;
  return { attack: w.cls === 'gong' ? 'single' : w.cls === 'dao' ? 'single' : 'line', range: range, cd: w.cls === 'gong' ? 18 : 15 };
}
// 给每个武将补上攻击方式/射程/攻速，地图、AI、战斗都从这里读。
(function () {
  var i, id, b;
  for (i = 0; i < HERO_ORDER.length; i++) {
    id = HERO_ORDER[i];
    b = heroBase(id);
    HEROES[id].attack = b.attack;
    HEROES[id].range = b.range;
    HEROES[id].cd = b.cd;
  }
})();

// 每升一级的攻击/攻速倍率（千分比）
var LEVEL_MUL = [1000, 1400, 1900, 2400, 3000];
var HERO_MUL = [1000, 1300, 1650, 2000, 2400];

module.exports = {
  TROOP_ORDER: TROOP_ORDER,
  TROOPS: TROOPS,
  WEAPONS: WEAPONS,
  WEAPON_ORDER: WEAPON_ORDER,
  HERO_ORDER: HERO_ORDER,
  HEROES: HEROES,
  CHARS: CHARS,
  NAMES: NAMES,
  levelMul: LEVEL_MUL,
  heroMul: HERO_MUL,
  heroMaxLevel: { gold: 5, purple: 3 },
  heroExpStep: 8,
  burnEvery: 10,
  burnDmg: 1
};

};
__m["src/core/battle.js"] = function (module, exports, require) {
'use strict';
// 对局：驱动双方按固定节拍推进，处理命令，判断胜负。
// 不出现任何与设备、时间、随机（非种子）有关的调用，所以同一局可以在任何设备上原样重演。
// boards[0] 是我方（棋盘下半，真人默认控制），boards[1] 是对手（棋盘上半，电脑控制）。
// 两边的敌人各走各的路线：我方这边的敌人沿左边缘往上，对手的敌人沿右边缘往下。
var Rng = require('./rng.js').Rng;
var ck = require('./checksum.js');
var Board = require('./board.js').Board;
var cardCode = require('./board.js').cardCode;
var unitCells = require('./board.js').unitCells;
var AI = require('../ai/opponent.js').AI;

var MILLI = 1000;
var REACH = 500;   // 射程判断加半格，敌人在相邻格远端时也算够得着

// 单位的"出手位置"：普通单位就是格子中心；武将宽牌取所有占用格的中心。
// 这样两格宽的武将打两边的敌人都不会偏。
function unitCenter(map, u) {
  var cols = map.cols, cells = unitCells(u, cols), sx = 0, sy = 0, i, c;
  if (!cells.length) return { x: 0, y: 0 };
  for (i = 0; i < cells.length; i++) {
    c = cells[i];
    sx += (c % cols) * MILLI + 500;
    sy += Math.floor(c / cols) * MILLI + 500;
  }
  return { x: Math.floor(sx / cells.length), y: Math.floor(sy / cells.length) };
}

function mix(seed, a, b) {
  return ck.fnvInt(ck.fnvInt(ck.fnvInt(ck.FNV_OFFSET, seed), a), b);
}
function segLen(pts, i) {
  return Math.abs(pts[i + 1][0] - pts[i][0]) + Math.abs(pts[i + 1][1] - pts[i][1]);
}
function pathLen(pts) {
  var s = 0, i;
  for (i = 0; i + 1 < pts.length; i++) s += segLen(pts, i);
  return s;
}
// 沿路线每隔 250 毫格取一个点，用来算格子的"覆盖率"（电脑选位置用）
function buildSamples(map) {
  var out = [], p, i, d, a, b, len, list;
  for (p = 0; p < map.paths.length; p++) {
    list = [];
    for (i = 0; i + 1 < map.paths[p].length; i++) {
      a = map.paths[p][i]; b = map.paths[p][i + 1]; len = segLen(map.paths[p], i);
      for (d = 0; d < len; d += 250) list.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len]);
    }
    out.push(list);
  }
  return out;
}

// 单位在某个等级的攻击力、攻击间隔和射程。武将的攻击力来自武器，品质每高 1 档加 1。
function unitStats(cfg, u) {
  var def, dmgMul, cdMul, atk, range, weapon, qc;
  if (u.kind === 'hero') {
    def = cfg.units.HEROES[u.hero];
    dmgMul = cfg.units.heroMul[u.level - 1];
    weapon = cfg.units.WEAPONS[u.weapon || def.weapon] || cfg.units.WEAPONS[def.weapon];
    atk = weapon.atk;
    qc = cfg.units.qualityOrder.indexOf(u.weaponQuality || 'white');
    if (qc > 0) atk += qc;
    range = def.range;
  } else {
    def = cfg.units.TROOPS[u.type];
    dmgMul = cfg.units.levelMul[u.level - 1];
    atk = def.dmg;
    range = def.range;
  }
  cdMul = cfg.units.levelMul[u.level - 1];
  return {
    dmg: Math.max(1, Math.floor(atk * dmgMul / 1000)),
    cd: Math.max(1, Math.floor(def.cd * 1000 / cdMul)),
    range: range,
    weapon: weapon || null,
    weaponId: u.kind === 'hero' ? (u.weapon || def.weapon) : '',
    quality: u.weaponQuality || 'white',
    skill: u.kind === 'hero' && weapon ? weapon.skill : null
  };
}

// 只接受可序列化的武器 id / 品质 / 解锁武将，避免把整个局外存档带进核心。
function normalizeLoadout(raw) {
  var out = { weapons: {}, unlocked: [] }, k, i;
  raw = raw || {};
  if (raw.weapons) for (k in raw.weapons) {
    out.weapons[k] = raw.weapons[k] && typeof raw.weapons[k] === 'object' ?
      { d: String(raw.weapons[k].d), q: String(raw.weapons[k].q || 'white') } : { d: String(raw.weapons[k]), q: 'white' };
  }
  if (raw.unlocked) for (i = 0; i < raw.unlocked.length; i++) out.unlocked.push(String(raw.unlocked[i]));
  return out;
}

function Battle(cfg, opts) {
  opts = opts || {};
  this.cfg = cfg;
  this.map = cfg.MAPS[opts.mapId] || cfg.MAPS[cfg.MAP_ORDER[0]];
  this.seed = (opts.seed >>> 0) || 1;
  this.tick = 0;
  this.ended = false;
  this.result = null;
  this.events = [];
  this.pending = [];
  this.log = [];
  this.onCommandResult = null;
  this.controllers = opts.controllers || [null, null];
  this.loadout = [normalizeLoadout(opts.loadouts && opts.loadouts[0]), normalizeLoadout(opts.loadouts && opts.loadouts[1])];
  this.replayMeta = opts.replayMeta || null;
  this.cover = {};
  this.samples = buildSamples(this.map);
  if (!this.map.pathLen) this.map.pathLen = [pathLen(this.map.paths[0]), pathLen(this.map.paths[1])];
  var setupRng = new Rng(mix(this.seed, 0, 0));
  var flip = setupRng.int(2);   // 随机决定哪一方用 1 号随机流，长期看两边完全对称
  var b, i, board, lane, initialWeapons, heroId, weaponDef, k;
  this.boards = [];
  this.ais = [];
  for (b = 0; b < 2; b++) {
    board = new Board(b, this.map, cfg);
    lane = b === flip ? 1 : 2;
    board.lane = lane;
    board.rng = new Rng(mix(this.seed, lane, 1));
    board.aiRng = new Rng(mix(this.seed, lane, 3));
    for (i = 0; i < this.loadout[b].unlocked.length; i++) board.unlocked[this.loadout[b].unlocked[i]] = true;
    initialWeapons = this.loadout[b].weapons;
    for (heroId in initialWeapons) {
      weaponDef = cfg.units.WEAPONS[initialWeapons[heroId].d];
      // 每名武将只能用自己的专属武器；不认识的武器不带进对局，防止旧存档改变规则。
      if (weaponDef && cfg.units.HEROES[heroId] && cfg.units.HEROES[heroId].weapon === initialWeapons[heroId].d) {
        board.heroWeapons[heroId] = { d: initialWeapons[heroId].d, q: initialWeapons[heroId].q };
      }
    }
    this.boards.push(board);
    this.ais.push(this.controllers[b] ? new AI(this.controllers[b], cfg) : null);
  }
  // 开局发牌和自动布阵。两边都用各自的随机流，结果确定。
  for (b = 0; b < 2; b++) this.boards[b].dealStart(this);
  this.events.length = 0;
}

Battle.prototype.emit = function (ev) { this.events.push(ev); };

Battle.prototype.addCommand = function (b, cmd, at) {
  if (this.ended || !this.boards[b]) return false;
  this.pending.push({ at: (at === undefined ? this.tick + this.cfg.eco.inputDelayTicks : at), b: b, cmd: cmd });
  return true;
};

Battle.prototype.exec = function (bi, cmd) {
  var B = this.boards[bi], r = 'none';
  if (!B || B.dead || !cmd) return;
  if (cmd.t === 'summon') r = B.doSummon(this);
  else if (cmd.t === 'place') r = B.doPlace(this, cmd.h, cmd.c);
  else if (cmd.t === 'move') r = B.doMove(this, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = B.doBack(this, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = B.doSell(this, cmd.c);
  else if (cmd.t === 'train') r = B.doTrain(this);
  else if (cmd.t === 'farmer') r = B.doFarmer(this, cmd.c);
  if (this.onCommandResult) this.onCommandResult(bi, cmd, r === 'ok', r);
};

// 预判用的假对局：只发事件，不推进时间
var REC = {
  last: null,
  emit: function (ev) { this.last = ev; }
};

// 预判一条命令能不能执行，不改任何数据。返回 'ok' 或失败原因。
Battle.prototype.would = function (b, cmd, out) {
  var B = this.boards[b], copy, r = 'none';
  if (out) { out.why = 'none'; out.ev = null; }
  if (this.ended || !B || B.dead || !cmd) return 'none';
  copy = B.clone();
  REC.last = null;
  if (cmd.t === 'place') r = copy.doPlace(REC, cmd.h, cmd.c);
  else if (cmd.t === 'move') r = copy.doMove(REC, cmd.f, cmd.c);
  else if (cmd.t === 'back') r = copy.doBack(REC, cmd.f, cmd.h);
  else if (cmd.t === 'sell') r = copy.cellUnit[cmd.c] ? 'ok' : 'none';
  else if (cmd.t === 'train') r = B.trainLeft > 0 ? 'ok' : 'charge';
  else if (cmd.t === 'farmer') r = B.gold < this.cfg.eco.farmerCost ? 'gold' : (copy.buildable(cmd.c) && !copy.cellUnit[cmd.c] ? 'ok' : 'cell');
  else if (cmd.t === 'summon') r = B.gold >= B.summonCost() ? 'ok' : 'gold';
  if (out) { out.why = r; out.ev = REC.last; }
  return r;
};

Battle.prototype.step = function () {
  if (this.ended) return;
  this.tick++;
  this.events.length = 0;
  var b, i, ai, keep, p;
  for (b = 0; b < this.boards.length; b++) {
    ai = this.ais[b];
    if (ai && this.tick % ai.cfg.interval === 0) ai.decide(this, b);
  }
  keep = [];
  for (i = 0; i < this.pending.length; i++) {
    p = this.pending[i];
    if (p.at <= this.tick) {
      this.exec(p.b, p.cmd);
      if (!this.controllers[p.b]) this.log.push([this.tick, p.b, p.cmd]);
    } else keep.push(p);
  }
  this.pending = keep;
  for (i = 0; i < this.boards.length; i++) this.updateSide(this.boards[i]);
  this.checkEnd();
};

Battle.prototype.updateSide = function (B) {
  var i, e, c, u, burnEvery = this.cfg.units.burnEvery, burnDmg = this.cfg.units.burnDmg;
  if (B.dead) return;
  this.updateWaves(B);
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u && u.cell === c) this.unitAct(B, u);
  }
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0) continue;
    if (e.burn > 0) {
      e.burn--;
      if (e.burn % burnEvery === 0) this.hit(B, e, burnDmg, null);
      if (e.hp <= 0) continue;
    }
    if (e.guard > 0) e.guard--;
    if (e.stun > 0) { e.stun--; continue; }
    this.moveEnemy(B, e);
  }
  this.sweep(B);
  if (B.hearts <= 0) B.dead = true;
};

Battle.prototype.sweep = function (B) {
  var alive = [], i;
  for (i = 0; i < B.enemies.length; i++) if (B.enemies[i].hp > 0 && !B.enemies[i].gone) alive.push(B.enemies[i]);
  B.enemies = alive;
};

// ---------- 出怪 ----------
Battle.prototype.updateWaves = function (B) {
  var W = this.cfg.enemies.WAVES;
  if (B.spawnLeft > 0 || B.bossLeft > 0) {
    if (this.tick < B.spawnTick) return;
    this.spawnEnemy(B, this.rollEnemy(B, B.spawnLeft === 0));
    if (B.spawnLeft > 0) B.spawnLeft--;
    else B.bossLeft--;
    B.spawnTick = this.tick + Math.max(W.spawnGapMin, W.spawnGapBase - W.spawnGapStep * B.wave);
    if (B.spawnLeft === 0 && B.bossLeft === 0) B.nextWaveTick = this.tick + W.waveGapTicks;
    return;
  }
  if (this.tick < B.nextWaveTick) return;
  B.wave++;
  B.spawnLeft = this.waveSize(B);
  B.bossLeft = (B.wave % W.bossEvery === 0) ? 1 : 0;
  this.emit({ t: 'wave', b: B.idx, n: B.wave });
  this.updateWaves(B);
};

Battle.prototype.waveSize = function (B) {
  var W = this.cfg.enemies.WAVES;
  return Math.min(W.countCap, W.countBase + W.countStep * (B.wave - 1) + B.rng.int(W.countJitter + 1));
};

var hpMul = { pct: null, list: [] };
function waveMul(W, w) {
  if (hpMul.pct !== W.hpStepPct) { hpMul.pct = W.hpStepPct; hpMul.list = [1000]; }
  while (hpMul.list.length < w) hpMul.list.push(Math.floor(hpMul.list[hpMul.list.length - 1] * (100 + W.hpStepPct) / 100));
  return hpMul.list[w - 1];
}

Battle.prototype.rollEnemy = function (B, boss) {
  var W = this.cfg.enemies.WAVES, E = this.cfg.enemies.ENEMIES;
  var lvl = Math.min(W.levelMax, W.levelBase + Math.floor((B.wave - 1) / W.levelStepWaves));
  if (B.rng.int(100) < W.levelJitterPct) lvl = Math.min(W.levelMax, lvl + 1);
  var hp = Math.floor(E.zei.hpPerLevel * lvl * waveMul(W, B.wave) / 1000);
  if (!boss) return { boss: false, name: '', level: lvl, hp: hp, speed: E.zei.speed, hearts: E.zei.hearts, reward: E.zei.reward };
  return { boss: true, name: this.map.bosses[B.bossCount++ % this.map.bosses.length], level: 0, hp: hp * E.boss.hpMult,
           speed: E.boss.speed, hearts: E.boss.hearts, reward: E.boss.reward };
};

Battle.prototype.spawnEnemy = function (B, s) {
  var pts = this.map.paths[B.idx];
  B.enemies.push({
    id: B.nextEnemyId++, code: s.boss ? 2 : 1, boss: s.boss, name: s.name, level: s.level,
    hp: s.hp, maxHp: s.hp, speed: s.speed, hearts: s.hearts, reward: s.reward,
    dist: 0, stun: 0, guard: 0, burn: 0, gone: false, x: pts[0][0], y: pts[0][1]
  });
};

Battle.prototype.moveEnemy = function (B, e) {
  var total = this.map.pathLen[B.idx];
  e.dist += e.speed;
  if (e.dist >= total) e.dist = total;
  this.placeEnemy(B, e);
  if (e.dist >= total) this.reachDou(B, e);
};

Battle.prototype.placeEnemy = function (B, e) {
  var pts = this.map.paths[B.idx], d = e.dist, i, len;
  for (i = 0; i + 1 < pts.length; i++) {
    len = segLen(pts, i);
    if (d < len || i + 2 === pts.length) break;
    d -= len;
  }
  var a = pts[i], b = pts[i + 1];
  e.x = a[0] + Math.floor((b[0] - a[0]) * d / len);
  e.y = a[1] + Math.floor((b[1] - a[1]) * d / len);
};

Battle.prototype.reachDou = function (B, e) {
  e.gone = true;
  B.hearts -= e.hearts;
  if (B.hearts < 0) B.hearts = 0;
  B.gold += this.cfg.eco.hitGold;
  this.emit({ t: 'adou', b: B.idx, boss: e.boss });
};

// ---------- 单位行动 ----------
Battle.prototype.unitAct = function (B, u) {
  if (u.kind === 'char') return;
  if (u.kind === 'farmer') {
    u.timer++;
    if (u.timer >= this.cfg.eco.farmerTicks) {
      u.timer = 0;
      B.gold++;
      this.emit({ t: 'bun', b: B.idx, c: u.cell });
    }
    return;
  }
  if (u.cd > 0) { u.cd--; return; }
  var def = u.kind === 'hero' ? this.cfg.units.HEROES[u.hero] : this.cfg.units.TROOPS[u.type];
  var st = unitStats(this.cfg, u), list = this.pickTargets(B, u, def, st);
  if (!list.length) return;
  this.fire(B, u, def, st, list);
  u.cd = st.cd;
};

// 刀、弓：射程内走得最远的那个。枪、矛：同一条线上的最远目标 + 身后那串。骑：目标周围一片。
// u 可以是单位对象（武将宽牌按中心算），也可以直接是格子号（给测试和工具用）。
Battle.prototype.pickTargets = function (B, u, def, st) {
  var cols = this.map.cols, p = typeof u === 'number' ? { x: (u % cols) * MILLI + 500, y: Math.floor(u / cols) * MILLI + 500 } : unitCenter(this.map, u);
  var cx = p.x, cy = p.y, lane, target;
  if (def.attack === 'line') {
    lane = this.laneTarget(B, cx, cy, st.range, def.lane || 500);
    if (!lane) return [];
    return this.laneList(B, cx, cy, st.range, def.lane || 500, lane[0], lane[1]);
  }
  target = this.farthest(B, cx, cy, st.range);
  if (!target) return [];
  return def.attack === 'area' ? this.around(B, target, def.splash) : [target];
};

Battle.prototype.farthest = function (B, cx, cy, range) {
  var r = range + REACH, r2 = r * r, best = null, i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    if (dx * dx + dy * dy > r2) continue;
    if (!best || e.dist > best.dist) best = e;
  }
  return best;
};

Battle.prototype.laneTarget = function (B, cx, cy, range, lane) {
  var best = null, bestRow = false, i, e, dx, dy, inRow, along = range + REACH;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - cx; dy = e.y - cy;
    inRow = Math.abs(dy) <= lane && Math.abs(dx) <= along;
    if (!inRow && !(Math.abs(dx) <= lane && Math.abs(dy) <= along)) continue;
    if (!best || e.dist > best.dist) { best = e; bestRow = inRow; }
  }
  return best ? [best, bestRow] : null;
};

Battle.prototype.laneList = function (B, cx, cy, range, lane, t, isRow) {
  var out = [], i, e, along, across, tAlong = isRow ? t.x - cx : t.y - cy, reach = range + REACH;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    along = isRow ? e.x - cx : e.y - cy;
    across = isRow ? e.y - cy : e.x - cx;
    if (Math.abs(across) > lane) continue;
    if (tAlong > 0 ? (along < 0 || along > reach) : (along > 0 || along < -reach)) continue;
    out.push(e);
  }
  return out;
};

Battle.prototype.around = function (B, center, radius) {
  var r = radius + REACH, r2 = r * r, list = [], i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - center.x; dy = e.y - center.y;
    if (dx * dx + dy * dy <= r2) list.push(e);
  }
  list.sort(function (a, b) { return a.id - b.id; });
  return list;
};

Battle.prototype.hit = function (B, e, dmg, src) {
  if (e.hp <= 0 || e.gone) return;
  e.hp -= dmg;
  this.emit({ t: 'damage', b: B.idx, x: e.x, y: e.y, n: dmg });
  if (e.hp <= 0) {
    B.gold += e.reward;
    B.kills++;
    if (src && src.kind === 'hero') this.gainExp(B, src);
    this.emit({ t: 'death', b: B.idx, x: e.x, y: e.y, boss: e.boss, g: e.reward });
  }
};

Battle.prototype.fire = function (B, u, def, st, list) {
  var i, c = unitCenter(this.map, u), from = { x: c.x, y: c.y };
  for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg, u);
  this.emit({
    t: 'shoot', b: B.idx, c: u.cell, x1: from.x, y1: from.y, x2: list[0].x, y2: list[0].y,
    mode: def.attack, hero: u.kind === 'hero' ? def.name : '', weapon: st.weaponId || '',
    unitKind: u.kind, unitType: u.type || ''
  });
  if (!st.skill) return;
  u.hits++;
  if (u.hits >= st.skill.every && this.castSkill(B, u, st, st.skill, list[0])) u.hits = 0;
};

// 武器技能：按攻击次数触发。返回 false 表示这次没有打中，留到下次。
Battle.prototype.castSkill = function (B, u, st, sk, target) {
  var c = unitCenter(this.map, u);
  var list, i, e, any = false, pts = [], G = this.cfg.enemies.WAVES.knockGuardTicks, heroName = this.cfg.units.HEROES[u.hero].name;
  if (sk.kind === 'knock') {
    if (target.hp <= 0 || target.guard > 0) return false;
    target.dist = Math.max(0, target.dist - sk.cells);
    target.guard = G;
    this.placeEnemy(B, target);
    pts.push([target.x, target.y]);
    any = true;
  } else if (sk.kind === 'stunOne' || sk.kind === 'burn') {
    if (target.hp <= 0) return false;
    if (sk.kind === 'burn') { if (sk.ticks > target.burn) target.burn = sk.ticks; }
    else if (sk.ticks > target.stun) target.stun = sk.ticks;
    pts.push([target.x, target.y]);
    any = true;
  } else if (sk.kind === 'stun') {
    list = this.around(B, c, sk.radius);
    for (i = 0; i < list.length; i++) if (sk.ticks > list[i].stun) list[i].stun = sk.ticks;
    any = list.length > 0;
  } else if (sk.kind === 'burst') {
    list = this.pickTargets(B, u, this.cfg.units.HEROES[u.hero], st);
    for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg * sk.mult, u);
    any = list.length > 0;
  } else if (sk.kind === 'spears') {
    list = this.inRange(B, c, st.range).slice(0, sk.count);
    for (i = 0; i < list.length; i++) this.hit(B, list[i], st.dmg, u);
    any = list.length > 0;
  }
  if (any) {
    if (list) for (i = 0; i < list.length; i++) pts.push([list[i].x, list[i].y]);
    this.emit({ t: 'skill', b: B.idx, k: sk.kind, x: c.x, y: c.y, hero: heroName, pts: pts });
  }
  return any;
};

Battle.prototype.inRange = function (B, c, range) {
  var r = range + REACH, r2 = r * r, list = [], i, e, dx, dy;
  for (i = 0; i < B.enemies.length; i++) {
    e = B.enemies[i];
    if (e.hp <= 0 || e.gone) continue;
    dx = e.x - c.x; dy = e.y - c.y;
    if (dx * dx + dy * dy <= r2) list.push(e);
  }
  list.sort(function (a, b) { return a.dist === b.dist ? a.id - b.id : b.dist - a.dist; });
  return list;
};

Battle.prototype.gainExp = function (B, hero) {
  var def = this.cfg.units.HEROES[hero.hero], need;
  if (hero.level >= this.cfg.units.heroMaxLevel[def.quality]) return;
  hero.exp++;
  need = this.cfg.units.heroExpStep * hero.level;
  if (hero.exp >= need) {
    hero.exp -= need;
    hero.level++;
    this.emit({ t: 'levelup', b: B.idx, c: hero.cell, hero: hero.hero, level: hero.level });
  }
};

Battle.prototype.checkEnd = function () {
  var d0 = this.boards[0].dead, d1 = this.boards[1].dead;
  if (d0 || d1) this.finish(d0 && d1 ? -1 : (d0 ? 1 : 0), 'hearts');
};

Battle.prototype.finish = function (winner, reason) {
  this.ended = true;
  this.result = { winner: winner, reason: reason, tick: this.tick, wave0: this.boards[0].wave, wave1: this.boards[1].wave };
  this.emit({ t: 'end', result: this.result });
};

// ---------- 给电脑用的工具 ----------
Battle.prototype.coverage = function (b, cell, key) {
  var def = this.cfg.units.TROOPS[key] || this.cfg.units.HEROES[key];
  var id = (b * this.map.cols * this.map.rows + cell) * 40 + def.coverId, hit = this.cover[id];
  if (hit !== undefined) return hit;
  var cols = this.map.cols, cx = (cell % cols) * MILLI + 500, cy = Math.floor(cell / cols) * MILLI + 500;
  var list = this.samples[b], r = def.range + REACH, r2 = r * r, i, dx, dy, along = def.range + REACH;
  hit = 0;
  for (i = 0; i < list.length; i++) {
    dx = list[i][0] - cx; dy = list[i][1] - cy;
    if (def.attack === 'line') {
      if ((Math.abs(dy) <= (def.lane || 500) && Math.abs(dx) <= along) || (Math.abs(dx) <= (def.lane || 500) && Math.abs(dy) <= along)) hit++;
    } else if (dx * dx + dy * dy <= r2) hit++;
  }
  this.cover[id] = hit;
  return hit;
};

Battle.prototype.pickCell = function (b, cells, key, best) {
  var pick = cells.length ? cells[0] : -1, score = pick < 0 ? 0 : this.coverage(b, pick, key), i, s;
  for (i = 1; i < cells.length; i++) {
    s = this.coverage(b, cells[i], key);
    if ((best && s > score) || (!best && s < score)) { pick = cells[i]; score = s; }
  }
  return pick;
};

// 校验和与回放
Battle.prototype.checksum = function () {
  var h = ck.fnvInt(ck.FNV_OFFSET, this.tick), b, i, u, it, e, B;
  for (b = 0; b < this.boards.length; b++) {
    B = this.boards[b];
    h = ck.fnvInt(h, B.gold);
    h = ck.fnvInt(h, B.summons);
    h = ck.fnvInt(h, B.hearts);
    h = ck.fnvInt(h, B.kills);
    h = ck.fnvInt(h, B.wave);
    h = ck.fnvInt(h, B.spawnLeft * 2 + B.bossLeft);
    h = ck.fnvInt(h, B.spawnTick);
    h = ck.fnvInt(h, B.nextWaveTick);
    h = ck.fnvInt(h, B.bossCount);
    h = ck.fnvInt(h, B.trainLeft);
    h = ck.fnvInt(h, B.rng.s);
    h = ck.fnvInt(h, B.aiRng.s);
    for (var heroKey in B.heroWeapons) h = ck.fnvInt(h, this.cfg.units.HERO_ORDER.indexOf(heroKey) * 97 + this.cfg.units.WEAPON_ORDER.indexOf(B.heroWeapons[heroKey].d) * 7 + this.cfg.units.qualityOrder.indexOf(B.heroWeapons[heroKey].q) + 43);
    for (i = 0; i < B.cells.length; i++) h = ck.fnvInt(h, B.cells[i]);
    for (i = 0; i < B.cellUnit.length; i++) {
      u = B.cellUnit[i];
      if (!u) { h = ck.fnvInt(h, -1); continue; }
      h = ck.fnvInt(h, u.code);
      h = ck.fnvInt(h, u.level);
      h = ck.fnvInt(h, (u.ext || 1) * 2 + (u.dir || 0));
      h = ck.fnvInt(h, u.cd + u.id);
      if (u.kind === 'farmer') h = ck.fnvInt(h, u.timer);
      if (u.kind === 'hero') {
        h = ck.fnvInt(h, u.exp + 3); h = ck.fnvInt(h, u.hits + 7);
        if (u.weapon) h = ck.fnvInt(h, this.cfg.units.WEAPON_ORDER.indexOf(u.weapon) * 7 + this.cfg.units.qualityOrder.indexOf(u.weaponQuality) + 31);
      }
    }
    for (i = 0; i < B.bench.length; i++) {
      it = B.bench[i];
      h = ck.fnvInt(h, it ? cardCode(this.cfg, it) : -1);
      h = ck.fnvInt(h, it ? it.level : -1);
    }
    for (i = 0; i < B.enemies.length; i++) {
      e = B.enemies[i];
      h = ck.fnvInt(h, e.id);
      h = ck.fnvInt(h, e.code);
      h = ck.fnvInt(h, e.hp);
      h = ck.fnvInt(h, e.dist);
      h = ck.fnvInt(h, e.stun);
      h = ck.fnvInt(h, e.guard + 1);
      h = ck.fnvInt(h, e.burn);
    }
  }
  return h >>> 0;
};

Battle.prototype.getReplay = function () {
  return {
    v: this.cfg.version, seed: this.seed, mapId: this.map.id,
    controllers: this.controllers, loadouts: this.loadout, replayMeta: this.replayMeta,
    cmds: this.log.slice(), result: this.result
  };
};

module.exports = { Battle: Battle, unitStats: unitStats, segLen: segLen, buildSamples: buildSamples };

};
__m["src/core/board.js"] = function (module, exports, require) {
'use strict';
// 一方（我方或对手）的全部状态与规则操作。
// 棋盘 7 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。每一方只能在自己的 5 行里放单位。
// 格子：0 石墙（不能放）、1 荒地（用铲子挖开）、2 空地、3 白格（开局白格，或放下单位后变白）。
// 名字字按顺序相邻（横着或竖着）会合成一个武将；武将是一张宽牌，
// 两字名横着占 2 格、竖着占 2 格，三字名占 3 格（视频里"马超"横跨两格）。
// 棋盘自己不推进时间，时间由 battle.js 驱动。这里只改数据、发事件，不画任何东西。
var Rng = require('./rng.js').Rng;

var KIND_CODE = { troop: 1, char: 2, hero: 3, farmer: 4 };
var CARD_CODE = { troop: 1, char: 2, shovel: 3 };
var TROOP_CODE = { dao: 1, gong: 2, qiang: 3, qi: 4 };

function Board(idx, map, cfg) {
  var n = map.cols * map.rows, i;
  this.idx = idx;
  this.map = map;
  this.cfg = cfg;
  this.gold = cfg.eco.startGold;
  this.summons = 0;
  this.hearts = cfg.eco.hearts;
  this.dead = false;
  this.kills = 0;
  this.wave = 0;
  this.cells = [];
  this.cellUnit = [];
  // 自己这一半：我方是第 5–9 行，对手是第 0–4 行。格子状态照抄地图。
  for (i = 0; i < n; i++) {
    this.cells.push(map.cells[i]);
    this.cellUnit.push(null);
  }
  this.units = [];
  this.nextUnitId = 1;
  this.bench = [];
  for (i = 0; i < cfg.eco.handSize; i++) this.bench.push(null);
  this.enemies = [];
  this.nextEnemyId = 1;
  this.spawnLeft = 0;
  this.bossLeft = 0;
  this.spawnTick = 0;
  this.nextWaveTick = cfg.enemies.WAVES.firstDelayTicks;
  this.bossCount = 0;
  this.rng = null;
  this.aiRng = null;
  this.heroWeapons = {};   // 武将 id → {d, q}
  this.unlocked = {};      // 已解锁的隐藏武将
  this.trainLeft = cfg.eco.lianbingCharges;  // 练兵次数
  this.autoPlaced = 0;     // 开局自动布了几个
}

Board.prototype.mine = function (c) {
  var cols = this.map.cols, half = Math.floor(this.map.rows / 2), row = Math.floor(c / cols);
  return c >= 0 && c < this.cells.length && (this.idx === 0 ? row >= half : row < half);
};

// 一个单位占的格子：普通单位 1 格，武将横着占 ext 格（竖着就是每格 +cols）。
// dir：0 = 横排，1 = 竖排；ext：占几格。
function unitCells(u, cols) {
  var out = [], i, cell;
  for (i = 0; i < (u.ext || 1); i++) {
    cell = u.dir === 1 ? u.cell + i * cols : u.cell + i;
    out.push(cell);
  }
  return out;
}

// 武将横排时不能从最右边折到下一行；竖排时不能越过棋盘底部。
Board.prototype.fits = function (c, ext, dir) {
  var cols = this.map.cols, row = Math.floor(c / cols);
  if (c < 0 || c >= this.cells.length) return false;
  if (dir === 1) return row + ext <= this.map.rows;
  return c % cols + ext <= cols;
};

// 一块宽牌能不能放在 c：每一格都得是自己的地盘、能放、且没有别的单位。
Board.prototype.footprintOk = function (u, c) {
  var cells, i, x, own, cols = this.map.cols;
  if (!this.fits(c, u.ext || 1, u.dir || 0)) return false;
  cells = unitCells({ cell: c, ext: u.ext, dir: u.dir }, cols);
  for (i = 0; i < cells.length; i++) {
    x = cells[i];
    if (!this.mine(x) || this.cells[x] < 2) return false;
    own = this.cellUnit[x];
    if (own && own !== u) return false;
  }
  return true;
};

// 单位落到格子上之后，脚下的格子变成白格，并一直保持白色（原版视频里的表现）。
Board.prototype.whiten = function (cells) {
  var i, x;
  for (i = 0; i < cells.length; i++) {
    x = cells[i];
    if (this.cells[x] === 2) this.cells[x] = 3;
  }
};

Board.prototype.buildable = function (c) {
  return this.mine(c) && this.cells[c] >= 2;
};

Board.prototype.summonCost = function () {
  return this.cfg.eco.summonBaseCost + this.cfg.eco.summonStepCost * this.summons;
};

Board.prototype.openedCount = function () {
  var k = 0, i;
  for (i = 0; i < this.cells.length; i++) if (this.mine(i) && this.cells[i] >= 2) k++;
  return k;
};

Board.prototype.freeCells = function () {
  var out = [], i;
  for (i = 0; i < this.cells.length; i++) if (this.buildable(i) && !this.cellUnit[i]) out.push(i);
  return out;
};

Board.prototype.wasteCells = function () {
  var out = [], i;
  for (i = 0; i < this.cells.length; i++) if (this.mine(i) && this.cells[i] === 1) out.push(i);
  return out;
};

// 给单位和卡各编一个整数号，只用于计算校验和。
function unitCode(cfg, u) {
  if (u.kind === 'troop') return 10 + TROOP_CODE[u.type];
  if (u.kind === 'farmer') return 20;
  if (u.kind === 'char') return 30 + cfg.units.CHARS.indexOf(u.ch);
  return 100 + cfg.units.HERO_ORDER.indexOf(u.hero);
}
function cardCode(cfg, it) {
  if (it.kind === 'char') return 30 + cfg.units.CHARS.indexOf(it.ch);
  if (it.kind === 'shovel') return CARD_CODE.shovel;
  return 10 + TROOP_CODE[it.type];
}

Board.prototype.addUnit = function (u) {
  var cells, i, cols = this.map.cols;
  u.id = this.nextUnitId++;
  u.code = unitCode(this.cfg, u);
  u.cd = 0;
  u.ext = u.ext || 1;
  u.dir = u.dir || 0;
  if (u.kind === 'farmer') u.timer = 0;
  if (u.kind === 'hero') { u.hits = 0; u.exp = 0; }
  this.units.push(u);
  cells = unitCells(u, cols);
  for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = u;
  this.whiten(cells);
  return u;
};

Board.prototype.removeUnit = function (u) {
  var i = this.units.indexOf(u), cells, k;
  if (i >= 0) this.units.splice(i, 1);
  cells = unitCells(u, this.map.cols);
  for (k = 0; k < cells.length; k++) if (this.cellUnit[cells[k]] === u) this.cellUnit[cells[k]] = null;
};

Board.prototype.hasHero = function (id) {
  for (var i = 0; i < this.units.length; i++) if (this.units[i].kind === 'hero' && this.units[i].hero === id) return true;
  return false;
};

// 这一方可以抽到哪些名字字。隐藏武将（孙尚香/甄宓/貂蝉/马忠）没解锁时，他们的字不会出现。
Board.prototype.charPool = function () {
  var pool = [], i, id, h;
  for (i = 0; i < this.cfg.units.HERO_ORDER.length; i++) {
    id = this.cfg.units.HERO_ORDER[i];
    h = this.cfg.units.HEROES[id];
    if (h.hidden && !this.unlocked[id]) continue;
    pool.push(id);
  }
  return pool;
};

Board.prototype.rollTroopCard = function () {
  return { kind: 'troop', type: this.cfg.units.TROOP_ORDER[this.rng.int(this.cfg.units.TROOP_ORDER.length)], level: 1 };
};

// 场上和征兵栏里"落单的"名字字：找不到搭档的是哪几个（每个字一张）。
Board.prototype.looseSingles = function () {
  var ids = this.charPool(), counts = {}, paired = {}, out = [], i, id, h, cs, k, left, it;
  for (i = 0; i < this.units.length; i++) if (this.units[i].kind === 'char') counts[this.units[i].ch] = (counts[this.units[i].ch] || 0) + 1;
  for (i = 0; i < this.bench.length; i++) {
    it = this.bench[i];
    if (it && it.kind === 'char') counts[it.ch] = (counts[it.ch] || 0) + 1;
  }
  // 只有两字武将参与"落单"配对（三字武将先不偏向，避免干扰判断）
  for (i = 0; i < ids.length; i++) {
    h = this.cfg.units.HEROES[ids[i]];
    cs = h.chars;
    if (cs.length !== 2 || this.hasHero(ids[i])) continue;
    var m = Math.min(counts[cs[0]] || 0, counts[cs[1]] || 0);
    paired[cs[0]] = (paired[cs[0]] || 0) + m;
    paired[cs[1]] = (paired[cs[1]] || 0) + m;
  }
  for (var ch in counts) {
    left = counts[ch] - (paired[ch] || 0);
    for (i = 0; i < left; i++) out.push(ch);
  }
  return out;
};

// 抽一张名字字：一定概率直接抽"场上落单的字"的搭档，否则在可抽的字里等概率。
Board.prototype.rollCharCard = function () {
  var pool = this.charPool(), chars = [], i, j, id, h, cs, k, s, singles, mates = [], x;
  for (i = 0; i < pool.length; i++) {
    h = this.cfg.units.HEROES[pool[i]];
    for (k = 0; k < h.chars.length; k++) if (chars.indexOf(h.chars[k]) < 0) chars.push(h.chars[k]);
  }
  if (this.rng.int(100) < this.cfg.eco.partnerBiasPct) {
    singles = this.looseSingles();
    if (singles.length) {
      s = singles[this.rng.int(singles.length)];
      for (i = 0; i < pool.length; i++) {
        id = pool[i];
        h = this.cfg.units.HEROES[id];
        if (h.chars.length === 2 && !this.hasHero(id)) {
          if (h.chars[0] === s && mates.indexOf(h.chars[1]) < 0) mates.push(h.chars[1]);
          if (h.chars[1] === s && mates.indexOf(h.chars[0]) < 0) mates.push(h.chars[0]);
        }
      }
      if (mates.length) return { kind: 'char', ch: mates[this.rng.int(mates.length)], level: 1 };
    }
  }
  return { kind: 'char', ch: chars[this.rng.int(chars.length)], level: 1 };
};

Board.prototype.rollCard = function () {
  var w = this.cfg.eco.rollWeights, total = w.troop + w.char + w.shovel, r = this.rng.int(total);
  if (r < w.troop) return this.rollTroopCard();
  if (r < w.troop + w.char) return this.rollCharCard();
  return { kind: 'shovel', level: 1 };
};

// 征兵：花馒头，把空着的格子补满新卡（已经有卡的位置不动）。
Board.prototype.doSummon = function (battle) {
  var cost = this.summonCost(), i, filled = 0;
  if (this.gold < cost) return 'gold';
  this.gold -= cost;
  this.summons++;
  for (i = 0; i < this.bench.length; i++) {
    if (!this.bench[i]) { this.bench[i] = this.rollCard(); filled++; }
  }
  battle.emit({ t: 'summon', b: this.idx, cost: cost, n: filled });
  return 'ok';
};

// 开局：发 4 张卡，再在开好的白格里自动放 3 个兵（原版开局就有一小队人马）。
Board.prototype.dealStart = function (battle) {
  var eco = this.cfg.eco, i, c, card, start = this.map.start[this.idx].slice(), troops = 0;
  // 手牌：保证至少 2 个小兵，其余随机
  for (i = 0; i < eco.benchStart; i++) {
    if (i < 2) { this.bench[i] = this.rollTroopCard(); troops++; }
    else this.bench[i] = this.rollCard();
  }
  // 自动布阵：从白格里随机挑 3 个，放小兵
  while (start.length && this.autoPlaced < eco.autoPlace) {
    c = start.splice(this.rng.int(start.length), 1)[0];
    card = this.rollTroopCard();
    this.putDown(battle, card, c);
    this.autoPlaced++;
  }
};

// ---------- 预判（只读）----------
Board.prototype.clone = function () {
  var b = new Board(this.idx, this.map, this.cfg), i, u, c, k, fc;
  b.gold = this.gold;
  b.summons = this.summons;
  b.hearts = this.hearts;
  b.dead = this.dead;
  b.kills = this.kills;
  b.wave = this.wave;
  b.spawnLeft = this.spawnLeft;
  b.bossLeft = this.bossLeft;
  b.spawnTick = this.spawnTick;
  b.nextWaveTick = this.nextWaveTick;
  b.bossCount = this.bossCount;
  b.trainLeft = this.trainLeft;
  b.autoPlaced = this.autoPlaced || 0;
  for (i = 0; i < this.cells.length; i++) b.cells[i] = this.cells[i];
  b.nextUnitId = this.nextUnitId;
  b.units = [];
  for (i = 0; i < this.units.length; i++) {
    c = {};
    u = this.units[i];
    for (k in u) c[k] = u[k];
    b.units.push(c);
    fc = unitCells(c, this.map.cols);
    for (k = 0; k < fc.length; k++) b.cellUnit[fc[k]] = c;
  }
  b.bench = [];
  for (i = 0; i < this.bench.length; i++) {
    c = null;
    if (this.bench[i]) { c = {}; for (k in this.bench[i]) c[k] = this.bench[i][k]; }
    b.bench.push(c);
  }
  b.enemies = this.enemies;
  b.rng = new Rng(this.rng.s);
  b.unlocked = {};
  for (k in this.unlocked) b.unlocked[k] = this.unlocked[k];
  b.heroWeapons = {};
  for (k in this.heroWeapons) b.heroWeapons[k] = this.heroWeapons[k];
  return b;
};

// 同一种兵、同等级、没满级才能叠。
function stackable(a, b, maxLv) {
  return a.kind === 'troop' && b.kind === 'troop' && a.type === b.type && a.level === b.level && b.level < maxLv;
}
function toCard(u) {
  var card = { kind: u.kind, level: u.level };
  if (u.kind === 'troop') card.type = u.type;
  if (u.kind === 'char') { card.kind = 'char'; card.ch = u.ch; }
  if (u.kind === 'hero') { card.kind = 'hero'; card.hero = u.hero; }
  return card;
}

// 把征兵栏第 h 格的卡放到格子 c 上。
Board.prototype.doPlace = function (battle, h, c) {
  var it = this.bench[h], r, cur;
  if (!it) return 'none';
  if (!this.mine(c)) return 'cell';
  if (it.kind === 'shovel') {
    r = this.dig(battle, c);
    if (r === 'ok') this.bench[h] = null;
    return r;
  }
  cur = this.cellUnit[c];
  if (cur && cur.kind !== 'hero' && !this.canStack(it, cur, c)) return this.swapWithBench(battle, h, c);
  r = this.putDown(battle, it, c);
  if (r === 'ok') this.bench[h] = null;
  return r;
};

Board.prototype.canStack = function (card, cur, c) {
  return stackable(card, cur, this.cfg.eco.maxLevel);
};

Board.prototype.swapWithBench = function (battle, h, c) {
  var card = this.bench[h], u = this.cellUnit[c];
  this.bench[h] = toCard(u);
  this.removeUnit(u);
  this.placeNew(battle, card, c);
  battle.emit({ t: 'swap', b: this.idx, f: c, h: h });
  return 'ok';
};

Board.prototype.dig = function (battle, c) {
  if (!this.mine(c) || this.cells[c] !== 1) return 'cell';
  this.cells[c] = 2;
  battle.emit({ t: 'shovel', b: this.idx, c: c });
  return 'ok';
};

Board.prototype.mergeInto = function (battle, u, c) {
  var keep = this.cellUnit[c];
  this.removeUnit(u);
  keep.level += 1;
  battle.emit({ t: 'merge', b: this.idx, c: c, level: keep.level, kind: keep.kind });
};

// 一张卡落到格子 c 上：空地就放；同类同级就合；别的交给 doPlace 去交换。
Board.prototype.putDown = function (battle, card, c) {
  var maxLv = this.cfg.eco.maxLevel, cur = this.cellUnit[c];
  if (cur) {
    if (stackable(card, cur, maxLv)) {
      cur.level += 1;
      battle.emit({ t: 'merge', b: this.idx, c: c, level: cur.level, kind: cur.kind });
      return 'ok';
    }
    return 'cell';
  }
  if (this.cells[c] < 2) return 'cell';
  return this.placeNew(battle, card, c);
};

Board.prototype.placeNew = function (battle, card, c) {
  var u = this.addUnit({ kind: card.kind, cell: c, level: card.level,
    type: card.kind === 'troop' ? card.type : undefined,
    ch: card.kind === 'char' ? card.ch : undefined,
    hero: card.kind === 'hero' ? card.hero : undefined });
  battle.emit({ t: 'place', b: this.idx, c: c, kind: card.kind });
  if (card.kind === 'char') this.tryFormHero(battle, c);
  return 'ok';
};

// 把格子 f 上的单位挪到格子 c。
Board.prototype.doMove = function (battle, f, c) {
  var u = this.cellUnit[f], cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  var cols = this.map.cols, cells, i;
  if (!u || f === c) return 'none';
  if (!this.mine(c)) return 'cell';
  if (u.kind === 'hero') {
    if (!this.footprintOk(u, c)) return 'cell';
    cells = unitCells(u, cols);
    for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = null;
    u.cell = c;
    cells = unitCells(u, cols);
    for (i = 0; i < cells.length; i++) this.cellUnit[cells[i]] = u;
    this.whiten(cells);
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    return 'ok';
  }
  if (this.cells[c] < 2) return 'cell';
  if (!cur) {
    this.cellUnit[f] = null;
    this.cellUnit[c] = u;
    u.cell = c;
    this.whiten([c]);
    battle.emit({ t: 'move', b: this.idx, f: f, c: c });
    if (u.kind === 'char') this.tryFormHero(battle, c);
    return 'ok';
  }
  // 目标格是武将宽牌的一部分：不能叠、不能换。
  if (cur.kind === 'hero') return 'cell';
  if (stackable(u, cur, maxLv)) {
    this.mergeInto(battle, u, c);
    return 'ok';
  }
  this.cellUnit[f] = cur; cur.cell = f;
  this.cellUnit[c] = u; u.cell = c;
  this.whiten([c]);
  battle.emit({ t: 'move', b: this.idx, f: f, c: c, swap: true });
  if (u.kind === 'char') this.tryFormHero(battle, c);
  if (cur.kind === 'char') this.tryFormHero(battle, f);
  return 'ok';
};

Board.prototype.doBack = function (battle, f, h) {
  var u = this.cellUnit[f], it;
  if (!u) return 'none';
  if (u.kind === 'hero') return 'kind';
  if (h < 0 || h >= this.bench.length) return 'cell';
  it = this.bench[h];
  if (it) {
    if (it.kind === 'shovel') return 'cell';
    if (it.kind === 'hero') return 'kind';
    this.bench[h] = toCard(u);
    this.removeUnit(u);
    this.placeNew(battle, it, f);
    battle.emit({ t: 'swap', b: this.idx, f: f, h: h });
    return 'ok';
  }
  this.removeUnit(u);
  this.bench[h] = toCard(u);
  battle.emit({ t: 'back', b: this.idx, f: f, h: h });
  return 'ok';
};

// 撤兵：卖掉场上一个单位，退还等级 × 2 个馒头。
Board.prototype.doSell = function (battle, c) {
  var u = this.cellUnit[c], refund;
  if (!u) return 'none';
  refund = u.level * this.cfg.eco.sellRefundPerLevel;
  this.removeUnit(u);
  this.gold += refund;
  battle.emit({ t: 'sell', b: this.idx, c: c, g: refund });
  return 'ok';
};

// 练兵：把场上等级最低的一个兵升 1 级，每局 2 次。
Board.prototype.doTrain = function (battle) {
  var best = null, i, u, maxLv = this.cfg.eco.maxLevel;
  if (this.trainLeft <= 0) return 'charge';
  for (i = 0; i < this.units.length; i++) {
    u = this.units[i];
    if (u.kind !== 'troop' || u.level >= maxLv) continue;
    if (!best || u.level < best.level) best = u;
  }
  if (!best) return 'cell';
  best.level += 1;
  this.trainLeft--;
  battle.emit({ t: 'train', b: this.idx, c: best.cell, level: best.level });
  return 'ok';
};

// 农：在一个空白的可放格上放一个农民。
Board.prototype.doFarmer = function (battle, c) {
  var cost = this.cfg.eco.farmerCost;
  if (this.gold < cost) return 'gold';
  if (!this.buildable(c) || this.cellUnit[c]) return 'cell';
  this.gold -= cost;
  this.addUnit({ kind: 'farmer', cell: c, level: 1 });
  battle.emit({ t: 'farmer', b: this.idx, c: c });
  return 'ok';
};

// 只读：这个格子上放一张卡会发生什么（给提示用）：'merge' | 'hero' | 'place' | 'swap' | ''
Board.prototype.whatIf = function (card, c) {
  var cur = this.cellUnit[c], maxLv = this.cfg.eco.maxLevel;
  if (!this.mine(c)) return '';
  if (card.kind === 'shovel') return this.cells[c] === 1 ? 'dig' : '';
  if (!cur) return this.cells[c] >= 2 ? 'place' : '';
  if (cur.kind === 'hero') return '';
  if (stackable(cur, card, maxLv)) return 'merge';
  if (card.kind === 'char' && cur.kind === 'char') return 'char';
  return 'swap';
};

// 格子 c 上刚放好或挪好一个名字字：横着或竖着找能组成名字的连续字。
// 两字名要两个字、三字名要三个字，且必须按名字的先后顺序。合成后占最左边/最上边那一格。
Board.prototype.tryFormHero = function (battle, c) {
  var cols = this.map.cols, names = this.cfg.units.NAMES, rows = this.map.rows;
  var dirs = [[1, 0], [0, 1]], d, len, off, start, row, col, chs, list, uu, k, cell, id, lv, at, hero, load;
  if (!this.cellUnit[c] || this.cellUnit[c].kind !== 'char') return false;
  for (d = 0; d < dirs.length; d++) {
    for (len = 2; len <= 3; len++) {
      for (off = len - 1; off >= 0; off--) {
        start = c - off * (dirs[d][0] + dirs[d][1] * cols);
        row = Math.floor(start / cols);
        col = start % cols;
        if (row < 0 || row >= rows) continue;
        if (d === 0 && col + len > cols) continue;
        if (d === 1 && row + len > rows) continue;
        chs = '';
        list = [];
        for (k = 0; k < len; k++) {
          cell = start + k * (dirs[d][0] + dirs[d][1] * cols);
          uu = this.cellUnit[cell];
          if (!uu || uu.kind !== 'char') { chs = ''; break; }
          chs += uu.ch;
          list.push(uu);
        }
        if (!chs || !names[chs]) continue;
        id = names[chs];
        if (this.hasHero(id)) continue;
        at = start;
        lv = 1;
        for (k = 0; k < list.length; k++) {
          if (list[k].level > lv) lv = list[k].level;
          this.removeUnit(list[k]);
        }
        load = this.heroWeapons[id];
        // 合成后的武将保持原来的排列方向：横着合成就横着占 len 格，竖着合成就竖着占 len 格。
        hero = this.addUnit({ kind: 'hero', hero: id, level: lv, cell: at,
          ext: len, dir: d === 1 ? 1 : 0,
          weapon: load ? load.d : null, weaponQuality: load ? load.q : 'white' });
        battle.emit({ t: 'hero', b: this.idx, c: at, hero: id });
        return true;
      }
    }
  }
  return false;
};

module.exports = { Board: Board, unitCode: unitCode, cardCode: cardCode, unitCells: unitCells };

};
__m["src/core/checksum.js"] = function (module, exports, require) {
'use strict';
// 校验和（FNV-1a，只用整数运算）。用来判断两份模拟结果是否完全一致：
// 每隔若干帧把局面算成一个数，两边数字相同就说明没有分歧。
var FNV_OFFSET = 2166136261;

function fnvInt(h, v) {
  v = v | 0;
  h = (Math.imul(h ^ (v & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 8) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 16) & 0xff), 16777619)) >>> 0;
  h = (Math.imul(h ^ ((v >>> 24) & 0xff), 16777619)) >>> 0;
  return h;
}

module.exports = { fnvInt: fnvInt, FNV_OFFSET: FNV_OFFSET };

};
__m["src/core/replay.js"] = function (module, exports, require) {
'use strict';
// 回放：按记录的生效帧把命令原样注入，重现和原对局完全一样的过程。
// 用途：核对两台设备有没有算出不一样的结果（校验和）、复盘、排查问题。
var cfg = require('../config/index.js');
var Battle = require('./battle.js').Battle;

// replay 的结构见 Battle.prototype.getReplay。onTick 每推进一帧被调用一次。
function runReplay(replay, onTick) {
  var battle = new Battle(cfg, { seed: replay.seed, mapId: replay.mapId, controllers: replay.controllers, loadouts: replay.loadouts, replayMeta: replay.replayMeta });
  var next = 0, cmds = replay.cmds;
  while (!battle.ended && battle.tick < 40000) {
    while (next < cmds.length && cmds[next][0] <= battle.tick + 1) {
      battle.addCommand(cmds[next][1], cmds[next][2], cmds[next][0]);
      next++;
    }
    battle.step();
    if (onTick) onTick(battle);
  }
  return battle;
}

module.exports = { runReplay: runReplay };

};
__m["src/core/rng.js"] = function (module, exports, require) {
'use strict';
// 确定性随机数（mulberry32）。只用整数运算，同样的种子在任何设备上都得到同样的序列。
// 逻辑核心里禁止使用 JS 自带的随机数，一律用这里的 Rng。
function Rng(seed) {
  this.s = seed >>> 0;
}

Rng.prototype.next = function () {
  var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
};

// 0 到 n-1 之间的整数。用的是随机数的高位（生成器的低位质量较差，而取余数恰恰只用低位）。
// next() × n 在 n < 2^21 时是精确的整数运算，再除以 2^32 只是移动小数点，所以任何设备上结果都一样。
Rng.prototype.int = function (n) {
  return Math.floor(this.next() * n / 4294967296);
};

module.exports = { Rng: Rng };

};
__m["src/game.js"] = function (module, exports, require) {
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
var INTRO_MS = 1500;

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
  platform.onTouchCancel(function () { self.drag = null; self.touchId = null; self.farmerMode = false; });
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
    } else if (style === 'dao') {
      this.addFx({ k: 'slash', x2: ev.x2, y2: ev.y2, dur: 240 });
    } else {
      this.addFx({ k: 'thrust', x1: ev.x1, y1: ev.y1, x2: ev.x2, y2: ev.y2, dur: 200 });
    }
    this.addFx({ k: 'spark', x2: ev.x2, y2: ev.y2, dur: 170 });
  } else if (ev.t === 'damage') {
    if (this.data.settings.damage) this.addFx({ k: 'dmg', x2: ev.x, y2: ev.y, n: ev.n, seed: (ev.n + ev.x) % 3 - 1, size: ev.n >= 8 ? 24 : 18, dur: 560 });
  } else if (ev.t === 'death') {
    this.addFx({ k: 'spark', x2: ev.x, y2: ev.y, color: 'rgba(240,220,160,0.9)', dur: 260 });
  } else if (ev.t === 'merge') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: metaCfg.QUALITIES.purple.color, dur: 320 });
    this.playSound('merge');
  } else if (ev.t === 'shovel') {
    this.addFx({ k: 'ring', b: b, c: ev.c, color: '#8a9a6a', dur: 320 });
  } else if (ev.t === 'hero') {
    name = cfg.units.HEROES[ev.hero].name;
    this.addFx({ k: 'ring', b: b, c: ev.c, color: GOLD, dur: 640 });
    this.addFx({ k: 'text', b: b, c: ev.c, text: '合成武将', color: GOLD, dur: 900 });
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
  if (!pt || !this.drag || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx;
  this.drag.x = x;
  this.drag.y = y;
  if (!this.drag.moved && (Math.abs(x - this.drag.sx) > 10 || Math.abs(y - this.drag.sy) > 10)) this.drag.moved = true;
  this.drag.cell = this.drag.moved ? layout.hitCell(this.L.board, x, y) : -1;
};

Game.prototype.touchEnd = function (pt) {
  if (!pt || pt.id !== this.touchId) return;
  var x = pt.x * this.sx, y = pt.y * this.sx, d = this.drag, bt = this.battle, c, i;
  this.drag = null;
  this.touchId = null;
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
  else if (id === 'rank') { this.screen = 'rank'; this.rankTab = 'total'; }
  else if (id === 'weapons') { this.screen = 'weapons'; this.metaPage = 0; this.metaSel = 0; this.overlay = this.data.newWeapons.length ? 'newWeapons' : null; }
  else if (id === 'acceptNewWeapons') {
    this.data.newWeapons = [];
    this.overlay = null;
    this.persist();
    this.toast('新武器已放进背包');
  }
  else if (id === 'taoyuan') { this.screen = 'taoyuan'; }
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
    var list = this.weaponList(), inst = list[this.metaSel || 0], heroId, ok = false;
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
    var total = Math.max(1, Math.ceil(this.weaponList().length / 30));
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

};
__m["src/hints.js"] = function (module, exports, require) {
'use strict';
// 只读的提示查询：手里拿着的东西能放到哪些格子、放不下去是为什么。
// 能不能放一律问 core 的预判（battle.would），它是在棋盘副本上用同一份规则代码真做一遍。
var cfg = require('./config/index.js');

// pick：{ from: 'bench' | 'board', idx }
// 返回 { soft: {格子:true}, gold: {格子:true}, back: {征兵栏格子:true}, item }
function targets(battle, pick) {
  var B = battle.boards[0], soft = {}, gold = {}, back = {}, c, h, out, item;
  if (!battle || battle.ended || B.dead) return null;
  item = pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
  if (!item) return null;
  out = {};
  for (c = 0; c < B.cells.length; c++) {
    if (!B.mine(c)) continue;
    if (battle.would(0, cmdFor(pick, c), out) !== 'ok') continue;
    if (out.ev && (out.ev.t === 'shovel' || out.ev.t === 'merge' || out.ev.t === 'hero')) gold[c] = true;
    else soft[c] = true;
  }
  if (pick.from === 'board') {
    for (h = 0; h < B.bench.length; h++) if (battle.would(0, { t: 'back', f: pick.idx, h: h }) === 'ok') back[h] = true;
  }
  return { soft: soft, gold: gold, back: back, item: item };
}

function cmdFor(pick, c) {
  return pick.from === 'board' ? { t: 'move', f: pick.idx, c: c } : { t: 'place', h: pick.idx, c: c };
}

function itemAt(B, pick) {
  if (!pick) return null;
  return pick.from === 'board' ? B.cellUnit[pick.idx] : B.bench[pick.idx];
}

function rejectText(battle, pick, c) {
  var B = battle.boards[0], item = itemAt(B, pick), out = {}, cur, why;
  if (!item) return '';
  why = battle.would(0, cmdFor(pick, c), out);
  if (why === 'ok') return '';
  if (why === 'gold') return '馒头不够';
  if (why === 'none') return '这里已经空了';
  if (why === 'kind') return '武将不能放回征兵栏';
  if (!B.mine(c)) return '那不是你的地盘';
  if (item.kind === 'shovel') return '铲子只能用在荒地上';
  cur = B.cellUnit[c];
  if (cur && cur.kind === 'hero') return '武将格上不能再放东西';
  if (B.cells[c] === 1) return '荒地要先用铲子挖开';
  if (B.cells[c] === 0) return '石墙不能放';
  return '这里放不了';
}

function rangeOf(u) {
  if (!u) return 0;
  if (u.kind === 'hero') return cfg.units.HEROES[u.hero].range;
  if (u.kind === 'troop') return cfg.units.TROOPS[u.type].range;
  return 0;
}

// 这个字能和哪些字拼成名字（给征兵栏的提示小字用）
function partnersOf(ch) {
  var names = cfg.units.NAMES, out = [], name, i;
  for (name in names) {
    i = name.indexOf(ch);
    if (i < 0) continue;
    if (i > 0) out.push(name.charAt(i - 1));
    if (i < name.length - 1) out.push(name.charAt(i + 1));
  }
  return out;
}

module.exports = { targets: targets, rejectText: rejectText, rangeOf: rangeOf, partnersOf: partnersOf, itemAt: itemAt };

};
__m["src/main.js"] = function (module, exports, require) {
'use strict';
// 启动入口：选一个平台适配层，交给游戏外壳。微信和网页用同一份游戏代码。
var Game = require('./game.js').Game;

function boot(platform) {
  var game = new Game(platform);
  game.start();
  return game;
}

module.exports = {
  boot: boot,
  bootWechat: function () {
    var p = new (require('./platform/wechat.js').WechatPlatform)(), game = boot(p);
    if (p.expose) p.expose(game);
    return game;
  },
  // 网页版把游戏对象挂在 window 上（名字是 __zyad），方便在浏览器控制台和自动化测试里查看局面
  bootWeb: function () {
    var p = new (require('./platform/web.js').WebPlatform)(), game = boot(p);
    if (p.expose) p.expose(game);
    return game;
  }
};

};
__m["src/meta.js"] = function (module, exports, require) {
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

};
__m["src/platform/web.js"] = function (module, exports, require) {
'use strict';
// 平台适配层：网页。接口和 wechat.js 完全一样，用来在电脑浏览器里快速预览和自测。
// 微信小游戏正式运行时不使用这个文件。

function WebPlatform() {
  this._screen = null;
  this._resize = null;
}

WebPlatform.prototype.createCanvas = function () {
  if (!this._screen) {
    var c = document.createElement('canvas'), self = this;
    c.style.display = 'block';
    c.style.touchAction = 'none';
    document.body.appendChild(c);
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    document.body.style.background = '#2b2b2b';
    this._screen = c;
    window.addEventListener('resize', function () { if (self._resize) self._resize(); });
    document.addEventListener('visibilitychange', function () {
      if (self._vis) self._vis(document.visibilityState !== 'hidden');
    });
    this._bind(c);
  } else {
    return document.createElement('canvas');
  }
  return this._screen;
};

WebPlatform.prototype._bind = function (c) {
  var self = this;
  function pt(e) { var r = c.getBoundingClientRect(); return [{ x: e.clientX - r.left, y: e.clientY - r.top, id: e.pointerId }]; }
  c.addEventListener('pointerdown', function (e) { e.preventDefault(); if (self._down) self._down(pt(e)); });
  c.addEventListener('pointermove', function (e) { if (self._move) self._move(pt(e)); });
  c.addEventListener('pointerup', function (e) { if (self._up) self._up(pt(e)); });
  c.addEventListener('pointercancel', function (e) { if (self._cancel) self._cancel(pt(e)); });
  c.addEventListener('contextmenu', function (e) { e.preventDefault(); });
};

// 画布按手机的形状来：高度撑满窗口，宽度最多是高度的 0.47 倍（可用 #ar=0.5625 换成 16:9 的旧手机比例）。
WebPlatform.prototype.stage = function () {
  var h = window.innerHeight, m = /ar=([\d.]+)/.exec(window.location.hash), ar = m ? parseFloat(m[1]) : 0.47;
  return {
    width: Math.min(window.innerWidth, Math.round(h * ar)), height: h,
    pixelRatio: window.devicePixelRatio || 1,
    platform: 'web', benchmarkLevel: 50,
    safeTop: 0, safeBottom: 0
  };
};

WebPlatform.prototype.fit = function (c, st) {
  c.style.width = st.width + 'px';
  c.style.height = st.height + 'px';
  c.style.margin = '0 auto';                   // 窗口比手机宽时居中
};

// 调试开关：网址后面加 #seed=7&map=chibi&fast=3000&auto=1 可以复现某一局、直接跳到某一帧。
WebPlatform.prototype.debugOptions = function () {
  var out = {}, parts = window.location.hash.replace('#', '').split('&'), i, kv;
  for (i = 0; i < parts.length; i++) {
    kv = parts[i].split('=');
    if (kv[0]) out[kv[0]] = decodeURIComponent(kv[1] || '');
  }
  return out;
};

// 把游戏对象挂到 window.__zyad 上，方便在浏览器控制台里查看局面（微信版没有这个）
WebPlatform.prototype.expose = function (game) { window.__zyad = game; };

// 网页版：帧间隔和存档时间都用真实时钟。以前这里用 performance.now()（页面启动后的毫秒数），
// 会把"上次玩的页面运行时长"存进存档，下次打开时被当成时间回拨，体力永远不恢复。
WebPlatform.prototype.now = function () { return Date.now(); };
WebPlatform.prototype.requestFrame = function (cb) { requestAnimationFrame(cb); };

WebPlatform.prototype.onTouchStart = function (cb) { this._down = cb; };
WebPlatform.prototype.onTouchMove = function (cb) { this._move = cb; };
WebPlatform.prototype.onTouchEnd = function (cb) { this._up = cb; };
WebPlatform.prototype.onTouchCancel = function (cb) { this._cancel = cb; };
WebPlatform.prototype.onShow = function (cb) { this._show = cb; };
WebPlatform.prototype.onHide = function (cb) { this._hide = cb; };
WebPlatform.prototype.onResize = function (cb) { this._resize = cb; };
WebPlatform.prototype._vis = function (visible) { if (visible) { if (this._show) this._show(); } else if (this._hide) this._hide(); };

WebPlatform.prototype.storageGet = function (key) {
  try { return window.localStorage.getItem(key); } catch (e) { return null; }
};
WebPlatform.prototype.storageSet = function (key, value) {
  try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
};

WebPlatform.prototype.vibrate = function () { /* 网页没有震动 */ };
WebPlatform.prototype.setupShare = function () { /* 网页没有分享 */ };
WebPlatform.prototype.share = function () { return false; };
WebPlatform.prototype.copyText = function (text) {
  try {
    if (navigator.clipboard) { navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* 忽略 */ }
  return false;
};

// ---------- 声音：不加载任何音频文件，用 WebAudio 现场合成短音 ----------
WebPlatform.prototype._audio = function () {
  if (this._ac !== undefined) return this._ac;
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    this._ac = AC ? new AC() : null;
  } catch (e) { this._ac = null; }
  return this._ac;
};
WebPlatform.prototype.audioInit = function () {
  var ac = this._audio();
  try { if (ac && ac.state === 'suspended') ac.resume(); } catch (e) { /* 忽略 */ }
};
WebPlatform.prototype.sound = function (name, volume) {
  var ac = this._audio(), freqs = { tap: 520, merge: 680, hero: 880, hit: 170, coin: 980, win: 990, lose: 150 };
  var dur = name === 'hero' || name === 'win' ? 0.34 : 0.12, osc, gain;
  if (!ac || !volume) return;
  try {
    osc = ac.createOscillator();
    gain = ac.createGain();
    osc.type = name === 'hit' ? 'sawtooth' : 'sine';
    osc.frequency.value = freqs[name] || 440;
    gain.gain.setValueAtTime(0.0001, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.16 * volume), ac.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur + 0.03);
  } catch (e) { /* 浏览器不支持就算了 */ }
};
WebPlatform.prototype.music = function (volume) {
  var self = this, notes = [392, 440, 523, 440, 349, 392, 294, 349], i = 0;
  if (this._musicTimer) { clearInterval(this._musicTimer); this._musicTimer = null; }
  if (!volume) return;
  this._musicTimer = setInterval(function () {
    var ac = self._audio(), osc, gain;
    if (!ac) return;
    try {
      osc = ac.createOscillator();
      gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.value = notes[i++ % notes.length];
      gain.gain.setValueAtTime(0.0001, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.045 * volume), ac.currentTime + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 1.1);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + 1.2);
    } catch (e) { /* 忽略 */ }
  }, 1200);
};

module.exports = { WebPlatform: WebPlatform };

};
__m["src/render/draw.js"] = function (module, exports, require) {
'use strict';
// 画面：水墨纸感 + 木牌弹窗 + 红色布幡按钮。全部用 canvas 基本形状画，
// 不使用任何原版美术资源（不复制受保护素材），只对齐它的结构和气质。
// 这里只读游戏状态、不改规则。所有可点的东西都通过返回值交给 game.js。
var cfg = require('../config/index.js');
var metaCfg = require('../config/meta.js');
var Glyphs = require('./glyph.js').Glyphs;
var layout = require('./layout.js');
var HOME = require('../config/home-layout.js');

var W = 750;
var INK = '#2f2a25';
var INK2 = '#6b5f52';
var INK3 = '#9a8b78';
var PAPER = '#efe5d1';
var PAPER2 = '#e3d6bd';
var RED = '#a8382c';
var RED2 = '#c04a38';
var GOLD = '#d9a63c';
var GOLDD = '#a87a20';
var GREEN = '#3f9a52';
var WOOD = '#8b6a48';
var WOOD2 = '#6d4f34';
var TEAL = '#9fc9b8';
var TEAL2 = '#8ab8a6';
// 每张地图的棋盘底色：my 是我方半场，enemy 是对手半场（整体更暗），edge 是格子线
var TONES = {
  green: { my: '#9fc9b8', enemy: '#7fae9c', edge: 'rgba(50,70,60,0.30)' },
  pink:  { my: '#d8bdb4', enemy: '#b99a92', edge: 'rgba(90,60,50,0.25)' },
  blue:  { my: '#b9c8d4', enemy: '#9bafc0', edge: 'rgba(50,60,80,0.25)' },
  tan:   { my: '#cfbfa4', enemy: '#b3a084', edge: 'rgba(80,65,45,0.25)' }
};
var WASTE = '#b79f86';
var WASTE2 = '#a99074';
var TWO_PI = Math.PI * 2;

function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TWO_PI); }
function seg(ctx, x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
// ---------- 动画缓动（首页入场与常驻动效用） ----------
function clamp01(p) { return p < 0 ? 0 : (p > 1 ? 1 : p); }
function seg01(t, a, b) { return clamp01((t - a) / (b - a)); }
function easeOutCubic(p) { p = clamp01(p); return 1 - Math.pow(1 - p, 3); }
function easeOutBack(p) {
  p = clamp01(p);
  var c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
}
// 带透明度的绘制：包一层 save/restore，避免 globalAlpha 泄漏到后面的绘制。
// 注意：入场动画不从 0 起（最低 0.35），否则元素在动画初期完全不可见，
// 用户会以为按钮失效，自动化测试也捕获不到文字。
function withAlpha(ctx, a, fn) {
  if (a <= 0.001) return;
  if (a >= 0.999) { fn(); return; }
  ctx.save();
  ctx.globalAlpha = a;
  fn();
  ctx.restore();
}
// 入场透明度：从 0.35 淡入到 1，元素始终可见
function fadeIn(p) { return 0.35 + 0.65 * clamp01(p); }
// 以某点为中心缩放绘制（按钮呼吸、星星回弹）
function withScale(ctx, cx, cy, s, fn) {
  if (Math.abs(s - 1) < 0.001) { fn(); return; }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  fn();
  ctx.restore();
}

// 圆角多边形：每个顶点用二次曲线倒圆，factor 越大越圆（0.2~0.35 适合卡通风）。
function roundedPoly(ctx, pts, factor) {
  var n = pts.length, i, p0, p1, p2, ax, ay, bx, by;
  ctx.beginPath();
  for (i = 0; i < n; i++) {
    p0 = pts[(i + n - 1) % n];
    p1 = pts[i];
    p2 = pts[(i + 1) % n];
    ax = p1[0] + (p0[0] - p1[0]) * factor;
    ay = p1[1] + (p0[1] - p1[1]) * factor;
    bx = p1[0] + (p2[0] - p1[0]) * factor;
    by = p1[1] + (p2[1] - p1[1]) * factor;
    if (i === 0) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
    ctx.quadraticCurveTo(p1[0], p1[1], bx, by);
  }
  ctx.closePath();
}
// 粗描边 + 渐变的圆角五角星（原版首页星星：胖、圆角、深褐粗描边）
function star(ctx, x, y, r, fillTop, fillBot, stroke, lw) {
  var pts = [], i, a, rr2;
  for (i = 0; i < 10; i++) {
    a = -Math.PI / 2 + i * Math.PI / 5;
    rr2 = i % 2 === 0 ? r : r * 0.52;
    pts.push([x + Math.cos(a) * rr2, y + Math.sin(a) * rr2]);
  }
  roundedPoly(ctx, pts, 0.24);
  // 旧的 5 参数调用（star(ctx,x,y,r,color)）只填单色，保持兼容
  if (fillBot === undefined) { ctx.fillStyle = fillTop; ctx.fill(); return; }
  var gr = ctx.createLinearGradient(x, y - r, x, y + r);
  gr.addColorStop(0, fillTop);
  gr.addColorStop(1, fillBot);
  ctx.fillStyle = gr;
  ctx.fill();
  if (lw) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}
// 原版首页是「五格大星槽」：已得星数决定前几颗点亮金黄，未得的是暗橄榄褐。
// t 是进入首页后的秒数：入场时逐颗点亮并回弹，之后常驻轻微闪烁。
function starSlots(ctx, cx, y, count, stars, r, gap, t) {
  var i, x0 = cx - (count - 1) * gap / 2, lit, p, s, a, sx, sy, lw = Math.max(2, r * 0.16);
  for (i = 0; i < count; i++) {
    lit = stars > i;
    // 入场：第 i 颗在 0.30 + i*0.10 秒点亮，带一次放大回弹
    p = easeOutBack(seg01(t, 0.30 + i * 0.10, 0.62 + i * 0.10));
    s = 0.4 + 0.6 * p;
    // 常驻：每颗相位不同地轻微闪烁；入场期不低于 0.35（始终可见）
    a = fadeIn(seg01(t, 0.30 + i * 0.10, 0.62 + i * 0.10)) * (0.88 + 0.12 * Math.sin(t * 2.4 + i * 1.3));
    sx = x0 + i * gap;
    sy = y;
    withAlpha(ctx, a, function () {
      withScale(ctx, sx, sy, s, function () {
        if (lit) {
          star(ctx, sx, sy, r, '#ffe95f', '#f0b220', '#3a2a14', lw);
          // 左上高光小椭圆
          ovalFill(ctx, sx - r * 0.22, sy - r * 0.26, r * 0.16, r * 0.10, 'rgba(255,255,255,0.55)');
        } else {
          star(ctx, sx, sy, r, '#96854a', '#7a6a36', '#3a2a14', lw);
        }
      });
    });
  }
}
function coin(ctx, x, y, r) {
  circle(ctx, x, y, r);
  ctx.fillStyle = '#e8b53e';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.12);
  ctx.strokeStyle = '#9a6d18';
  ctx.stroke();
  circle(ctx, x, y, r * 0.64);
  ctx.strokeStyle = 'rgba(122,84,18,0.65)';
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.stroke();
  ctx.fillStyle = '#7a5412';
  ctx.font = 'bold ' + Math.round(r * 1.1) + 'px "KaiTi","SimSun",serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('刀', x, y + r * 0.05);
}
function bread(ctx, x, y, r) {
  ovalFill(ctx, x, y, r * 1.25, r * 0.85, '#f3ead6');
  ovalStroke(ctx, x, y, r * 1.25, r * 0.85, '#a3927a', Math.max(1, r * 0.1));
  ovalFill(ctx, x - r * 0.1, y - r * 0.15, r * 0.55, r * 0.4, 'rgba(255,255,255,0.55)');
}
function berry(ctx, x, y, r, color) {
  circle(ctx, x, y, r);
  ctx.fillStyle = color || '#c0392b';
  ctx.fill();
  ctx.strokeStyle = 'rgba(80,20,12,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.stroke();
  circle(ctx, x - r * 0.3, y - r * 0.32, r * 0.26);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fill();
}
// 粗黑描边 + 黄橙渐变的胖闪电（原版体力条/开始按钮上的那枚），(cx,cy) 为中心，w×h 为外框。
// 换过签名：v0.8 起按「中心 + 宽高」画，不再是旧的 (x,y,s,color)。
function bolt(ctx, cx, cy, w, h) {
  var pts = [
    [cx + 0.14 * w, cy - 0.50 * h], [cx + 0.52 * w, cy - 0.50 * h],
    [cx + 0.12 * w, cy - 0.05 * h], [cx + 0.44 * w, cy - 0.05 * h],
    [cx - 0.34 * w, cy + 0.50 * h], [cx - 0.06 * w, cy + 0.08 * h],
    [cx - 0.42 * w, cy + 0.08 * h]
  ];
  roundedPoly(ctx, pts, 0.10);
  var gr = ctx.createLinearGradient(cx, cy - h * 0.5, cx, cy + h * 0.5);
  gr.addColorStop(0, '#ffec57');
  gr.addColorStop(0.55, '#ffd02e');
  gr.addColorStop(1, '#f2a81c');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = '#241a10';
  ctx.lineWidth = Math.max(2.5, h * 0.085);
  ctx.lineJoin = 'round';
  ctx.stroke();
}
function sword(ctx, cx, cy, s, a) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(a || 0);
  // 剑身：实体金属，带一道高光（原版是交叉的实体双剑，不是细线叉）
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.60);
  ctx.lineTo(s * 0.075, -s * 0.38);
  ctx.lineTo(s * 0.06, s * 0.28);
  ctx.lineTo(-s * 0.06, s * 0.28);
  ctx.lineTo(-s * 0.075, -s * 0.38);
  ctx.closePath();
  ctx.fillStyle = '#c2ced8'; ctx.fill();
  ctx.strokeStyle = '#68757e'; ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
  seg(ctx, 0, -s * 0.56, 0, s * 0.24);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, s * 0.025);
  // 护手 + 剑柄
  ctx.strokeStyle = '#8a6a2e'; ctx.lineWidth = Math.max(3, s * 0.09);
  seg(ctx, -s * 0.20, s * 0.28, s * 0.20, s * 0.28);
  ctx.strokeStyle = '#6a4a22'; ctx.lineWidth = Math.max(3, s * 0.07);
  seg(ctx, 0, s * 0.28, 0, s * 0.5);
  circle(ctx, 0, s * 0.52, s * 0.06); ctx.fillStyle = '#d9a63c'; ctx.fill();
  ctx.restore();
}
function mountain(ctx, x, baseY, w, h, color) {
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.lineTo(x + w * 0.22, baseY - h * 0.55);
  ctx.lineTo(x + w * 0.4, baseY - h * 0.25);
  ctx.lineTo(x + w * 0.62, baseY - h);
  ctx.lineTo(x + w * 0.82, baseY - h * 0.4);
  ctx.lineTo(x + w, baseY);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}
function cloud(ctx, x, y, s, color) {
  ovalFill(ctx, x, y, s * 1.2, s * 0.42, color);
  ovalFill(ctx, x - s * 0.5, y - s * 0.18, s * 0.45, s * 0.3, color);
  ovalFill(ctx, x + s * 0.55, y - s * 0.12, s * 0.5, s * 0.28, color);
}
function tuft(ctx, x, y, h, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, h * 0.12);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x - h * 0.25, y - h * 0.6, x - h * 0.35, y - h);
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + h * 0.1, y - h * 0.7, x + h * 0.05, y - h * 1.1);
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + h * 0.3, y - h * 0.5, x + h * 0.45, y - h * 0.9);
  ctx.stroke();
}
function crown(ctx, x, y, s, color) {
  ctx.beginPath();
  ctx.moveTo(x - s * 0.5, y);
  ctx.lineTo(x - s * 0.5, y - s * 0.55);
  ctx.lineTo(x - s * 0.2, y - s * 0.25);
  ctx.lineTo(x, y - s * 0.65);
  ctx.lineTo(x + s * 0.2, y - s * 0.25);
  ctx.lineTo(x + s * 0.5, y - s * 0.55);
  ctx.lineTo(x + s * 0.5, y);
  ctx.closePath();
  ctx.fillStyle = color || GOLD;
  ctx.fill();
  ctx.strokeStyle = GOLDD;
  ctx.lineWidth = Math.max(1, s * 0.06);
  ctx.stroke();
}
function nail(ctx, x, y, r) {
  circle(ctx, x, y, r);
  ctx.fillStyle = '#5a4a36';
  ctx.fill();
  circle(ctx, x - r * 0.25, y - r * 0.25, r * 0.3);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fill();
}
function sealTag(ctx, x, y, w, h, lines) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.04);
  rr(ctx, 0, 0, w, h, 6);
  ctx.fillStyle = '#e7b9c4';
  ctx.fill();
  ctx.strokeStyle = '#b8687a';
  ctx.lineWidth = 2;
  ctx.stroke();
  rr(ctx, 5, 5, w - 10, h - 10, 4);
  ctx.strokeStyle = 'rgba(184,104,122,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}
function isObj(v) { return v !== null && typeof v === 'object'; }
// 椭圆：老版微信 canvas 不一定有 ctx.ellipse，用缩放 + arc 代替
function ovalFill(ctx, x, y, rx, ry, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(0.01, rx));
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.1, rx), 0, TWO_PI);
  ctx.restore();
  ctx.fillStyle = color;
  ctx.fill();
}
function ovalStroke(ctx, x, y, rx, ry, color, lw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(0.01, rx));
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.1, rx), 0, TWO_PI);
  ctx.restore();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function Draw(platform) {
  this.g = new Glyphs(platform);
  this.paras = {};
  this.capture = null;
}
Draw.prototype.setK = function (k) { this.g.setK(k); };
Draw.prototype.t = function (ctx, text, x, y, size, color, stroke, font, sw) {
  this.recordText(text);
  this.g.text(ctx, text, x, y, size, color, stroke, font, sw);
};
Draw.prototype.recordText = function (text) { if (this.capture) this.capture.push(String(text)); };
// 写一段文字。align: 'left' | 'right' | 其他=居中；stroke/sw/font 可选（见 glyph.js）。
Draw.prototype.line = function (ctx, text, x, y, size, color, align, stroke, font, sw) {
  this.recordText(text);
  var g = this.g.get(text, size, color || INK, stroke, font, sw);
  ctx.drawImage(g.canvas, align === 'left' ? x : align === 'right' ? x - g.w : x - g.w / 2, y - g.h / 2, g.w, g.h);
};
// 会变的数字直接写，不进缓存
Draw.prototype.dyn = function (ctx, text, x, y, size, color, align) {
  this.recordText(text);
  ctx.font = 'bold ' + Math.round(size) + 'px "KaiTi","STKaiti","SimSun",serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color || INK;
  ctx.fillText(text, x, y);
};
Draw.prototype.para = function (ctx, text, x, y, maxW, size, color, lineH) {
  var key = text + '|' + maxW + '|' + size, lines = this.paras[key], i, ch, cur = '';
  ctx.font = 'bold ' + Math.round(size) + 'px "KaiTi","STKaiti","SimSun",serif';
  if (!lines) {
    lines = [];
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; }
      else cur += ch;
    }
    if (cur) lines.push(cur);
    this.paras[key] = lines;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = color || INK;
  for (i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineH);
    this.recordText(lines[i]);
  }
  return lines.length;
};

// ---------- 首页背景（水墨暖纸 + 暖光 + 祥云纹 + 远山雾 + 底栏墨石） ----------
// 原版：暖米黄宣纸底，题字后面一团暖白光晕，题字下方横贯一条白色祥云纹带；
// 左右远处有淡灰绿山影和白雾；下半部是土黄坡地，左右与底部压着深褐墨石、墨树丛。
// 全部用 canvas 基本形状程序化绘制（不复制任何原版美术素材），t 只驱动云雾与光晕的缓慢漂移。

// 一团墨云：几个椭圆并成一个路径一次填充（分多次填会在重叠处叠深，变成"气泡"）。
function inkPuff(ctx, x, y, rx, ry, color) {
  // 4 个椭圆都是相对主椭圆的系数：[中心dx, 中心dy, 横半径系数, 纵半径系数]
  var parts = [[0, 0, 1, 1], [-0.55, 0.32, 0.55, 0.6], [0.58, 0.26, 0.5, 0.55], [0.1, -0.42, 0.55, 0.6]];
  ctx.fillStyle = color;
  ctx.beginPath();
  for (var i = 0; i < parts.length; i++) {
    var q = parts[i], ex = x + q[0] * rx, ey = y + q[1] * ry, erx = q[2] * rx, ery = q[3] * ry;
    ctx.moveTo(ex + erx, ey);
    if (ctx.ellipse) ctx.ellipse(ex, ey, erx, ery, 0, 0, TWO_PI);
    else ctx.arc(ex, ey, erx, 0, TWO_PI);
  }
  ctx.fill();
}
// 放射光芒：从 (cx,cy) 向外 n 道窄楔形
function sunRays(ctx, cx, cy, r0, r1, n, color, rot) {
  var i, a, half = Math.PI / n * 0.42, k;
  ctx.fillStyle = color;
  for (i = 0; i < n; i++) {
    a = rot + i * TWO_PI / n;
    k = 0.72 + 0.28 * Math.sin(i * 1.7);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a - half * 0.3) * r0, cy + Math.sin(a - half * 0.3) * r0);
    ctx.lineTo(cx + Math.cos(a - half) * r1 * k, cy + Math.sin(a - half) * r1 * k);
    ctx.lineTo(cx + Math.cos(a + half) * r1 * k, cy + Math.sin(a + half) * r1 * k);
    ctx.lineTo(cx + Math.cos(a + half * 0.3) * r0, cy + Math.sin(a + half * 0.3) * r0);
    ctx.closePath();
    ctx.fill();
  }
}
// 一朵卷云：一根内卷的螺旋线 + 一段拖尾（祥云纹的卷头）
function cloudCurl(ctx, x, y, r, dir, lw, color) {
  var i, a, rr2;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  // 螺旋卷头：从外圈绕到内圈
  ctx.beginPath();
  for (i = 0; i <= 26; i++) {
    a = dir * (i / 26) * Math.PI * 1.55;
    rr2 = r * (1 - i / 26 * 0.78);
    var px = x + Math.cos(a + Math.PI) * rr2 * dir, py = y + Math.sin(a + Math.PI) * rr2 * 0.78;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // 拖尾：一段水平波浪
  ctx.beginPath();
  ctx.moveTo(x + dir * r * 0.95, y + r * 0.10);
  ctx.quadraticCurveTo(x + dir * r * 1.75, y - r * 0.55, x + dir * r * 2.55, y + r * 0.12);
  ctx.stroke();
}
// 标题下方的白色祥云纹带：左右对称，中间托住段位与星星
function cloudBand(ctx, cx, y, s, alpha, drift) {
  var col = 'rgba(255,252,244,' + alpha.toFixed(3) + ')';
  var lw = Math.max(2.2, 4.2 * s);
  var dx = drift * 0.6;
  // 中段横向云带（两条一粗一细的波浪）
  ctx.strokeStyle = col;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 330 * s + dx, y + 30 * s);
  ctx.bezierCurveTo(cx - 190 * s + dx, y - 26 * s, cx - 80 * s + dx, y + 48 * s, cx + dx, y + 16 * s);
  ctx.bezierCurveTo(cx + 80 * s + dx, y - 18 * s, cx + 190 * s + dx, y + 30 * s, cx + 330 * s + dx, y - 8 * s);
  ctx.stroke();
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - 300 * s + dx, y + 56 * s);
  ctx.bezierCurveTo(cx - 170 * s + dx, y + 34 * s, cx - 60 * s + dx, y + 66 * s, cx + dx, y + 50 * s);
  ctx.bezierCurveTo(cx + 70 * s + dx, y + 34 * s, cx + 180 * s + dx, y + 60 * s, cx + 310 * s + dx, y + 36 * s);
  ctx.stroke();
  // 对称卷头：由内向外 4 对，越往外越小
  var xs = [92, 178, 252, 318], rs = [46, 38, 30, 23], i;
  for (i = 0; i < xs.length; i++) {
    cloudCurl(ctx, cx + (xs[i] + drift) * s, y + (i % 2 === 0 ? 4 : 22) * s, rs[i] * s, 1, lw, col);
    cloudCurl(ctx, cx - (xs[i] + drift) * s, y + (i % 2 === 0 ? 4 : 22) * s, rs[i] * s, -1, lw, col);
  }
}

function homeInkBackground(ctx, L, G, t) {
  var H = L.H, W = 750;
  var sway = Math.sin((t || 0) * 0.26) * 10;
  // 1. 暖米黄宣纸底
  var grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#f1e8d4');
  grad.addColorStop(0.30, '#efe4cd');
  grad.addColorStop(0.56, '#e8dbc1');
  grad.addColorStop(0.80, '#d9c7a8');
  grad.addColorStop(1, '#c6b392');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // 左右边缘压暗一点，形成旧纸/山谷的包围感
  var eg = ctx.createLinearGradient(0, 0, W, 0);
  eg.addColorStop(0, 'rgba(120,104,80,0.20)');
  eg.addColorStop(0.12, 'rgba(120,104,80,0)');
  eg.addColorStop(0.88, 'rgba(120,104,80,0)');
  eg.addColorStop(1, 'rgba(120,104,80,0.20)');
  ctx.fillStyle = eg;
  ctx.fillRect(0, 0, W, H);

  // 2. 题字背后的暖白光晕（层层叠出的椭圆，不用径向渐变以兼容老 canvas）
  ovalFill(ctx, W / 2, G.title.y + 10, 340, 170, 'rgba(255,249,234,0.42)');
  ovalFill(ctx, W / 2, G.title.y + 6, 250, 120, 'rgba(255,251,239,0.46)');
  ovalFill(ctx, W / 2, G.title.y, 160, 78, 'rgba(255,253,243,0.5)');

  // 3. 体力条背后的金色放射光芒（原图只在体力条周围淡淡一圈）
  var hd = G.header;
  sunRays(ctx, hd.bar.x + hd.bar.w * 0.42, hd.bar.y + hd.bar.h * 0.52, hd.bar.h * 0.5, hd.bar.w * 0.72,
    14, 'rgba(236,188,86,0.10)', Math.sin(t * 0.18) * 0.08 + 0.22);

  // 4. 远山与雾（淡灰绿山影，左右两侧与棋盘后方）
  var midY = G.board.cy;
  inkPuff(ctx, W * 0.02, midY - 40, 150, 70, 'rgba(152,162,142,0.22)');
  inkPuff(ctx, W * 0.98, midY - 20, 160, 80, 'rgba(150,160,140,0.20)');
  ovalFill(ctx, W * 0.24, G.title.cloudY + 110, 230, 46, 'rgba(250,246,234,0.42)');
  ovalFill(ctx, W * 0.76, G.title.cloudY + 130, 240, 50, 'rgba(250,246,234,0.38)');
  ovalFill(ctx, W * 0.08, midY + 80, 200, 46, 'rgba(250,247,238,0.36)');
  ovalFill(ctx, W * 0.93, midY + 110, 210, 48, 'rgba(250,247,238,0.34)');

  // 5. 标题下方的白色祥云纹带
  cloudBand(ctx, W / 2, G.title.cloudY, G.title.cloudS / 120, 0.72, sway);

  // 6. 顶部两角的墨云树冠（深褐墨块 + 垂下的枝条墨点）
  var topY = 0;
  inkPuff(ctx, 34 + sway * 0.3, topY - 12, 128, 74, 'rgba(54,46,36,0.86)');
  inkPuff(ctx, 118 + sway * 0.3, topY + 4, 74, 44, 'rgba(58,49,38,0.72)');
  inkPuff(ctx, 10 + sway * 0.3, topY + 62, 52, 40, 'rgba(58,49,38,0.55)');
  // 左上垂枝 + 叶片
  ctx.strokeStyle = 'rgba(52,44,34,0.72)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 34); ctx.quadraticCurveTo(58, 88, 48, 140);
  ctx.moveTo(74, 40); ctx.quadraticCurveTo(104, 78, 122, 118);
  ctx.stroke();
  ovalFill(ctx, 50, 126, 16, 8, 'rgba(52,44,34,0.7)');
  ovalFill(ctx, 108, 104, 15, 7, 'rgba(52,44,34,0.66)');
  ovalFill(ctx, 78, 150, 12, 6, 'rgba(52,44,34,0.5)');

  inkPuff(ctx, W - 26 - sway * 0.3, topY + 6, 148, 86, 'rgba(50,42,33,0.86)');
  inkPuff(ctx, W - 130 - sway * 0.3, topY - 6, 84, 48, 'rgba(54,46,36,0.74)');
  inkPuff(ctx, W - 62 - sway * 0.3, topY + 108, 46, 34, 'rgba(56,48,38,0.5)');
  inkPuff(ctx, W - 140 - sway * 0.3, topY + 132, 38, 26, 'rgba(56,48,38,0.4)');
  ovalFill(ctx, W - 196 - sway * 0.3, topY + 64, 26, 14, 'rgba(54,46,36,0.5)');

  // 7. 下半部坡地 + 左右墨石 + 底部墨团（把"下方空洞"填满的墨色画面）
  var gy = G.start.y - 30;
  ovalFill(ctx, W * 0.14, gy + 30, 240, 86, 'rgba(203,184,152,0.5)');
  ovalFill(ctx, W * 0.86, gy + 40, 250, 96, 'rgba(196,176,144,0.5)');
  ovalFill(ctx, W * 0.5, H - 30, 470, 120, 'rgba(176,156,126,0.42)');
  // 左侧墨石群
  inkPuff(ctx, 34, gy + 34, 74, 40, 'rgba(92,80,64,0.62)');
  inkPuff(ctx, 88, gy + 70, 52, 30, 'rgba(86,74,60,0.5)');
  ovalFill(ctx, 26, gy + 20, 46, 18, 'rgba(64,54,42,0.5)');
  // 右侧墨石群（更大更深）
  inkPuff(ctx, W - 36, gy + 30, 84, 46, 'rgba(80,68,54,0.66)');
  inkPuff(ctx, W - 104, gy + 74, 56, 32, 'rgba(84,72,58,0.52)');
  ovalFill(ctx, W - 30, gy + 12, 52, 20, 'rgba(58,48,38,0.55)');
  // 底部左侧深墨团（大墨石/树丛）
  inkPuff(ctx, 26, H + 6, 150, 86, 'rgba(44,38,31,0.88)');
  inkPuff(ctx, 118, H + 34, 92, 52, 'rgba(48,42,34,0.78)');
  ovalFill(ctx, 64, H - 58, 32, 14, 'rgba(44,38,31,0.6)');
  // 底部右侧深墨团（更大，往右上翘起）
  inkPuff(ctx, W - 18, H - 4, 172, 100, 'rgba(42,36,29,0.9)');
  inkPuff(ctx, W - 118, H - 36, 106, 56, 'rgba(46,40,32,0.76)');
  inkPuff(ctx, W - 18, H - 128, 74, 46, 'rgba(46,40,32,0.62)');
  // 底部中段墨色坡线
  ctx.strokeStyle = 'rgba(70,58,44,0.55)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(W * 0.2, H - 52); ctx.quadraticCurveTo(W * 0.34, H - 86, W * 0.5, H - 58);
  ctx.quadraticCurveTo(W * 0.62, H - 36, W * 0.72, H - 62);
  ctx.stroke();
  // 坡上的草石小笔触（固定位置，不随机）
  ctx.strokeStyle = 'rgba(74,62,46,0.5)';
  ctx.lineWidth = 5;
  var dabs = [[70, gy + 96], [128, gy + 112], [176, gy + 98], [560, gy + 102], [610, gy + 114], [664, gy + 90], [250, H - 32], [520, H - 40]];
  for (var di = 0; di < dabs.length; di++) {
    var dxp = dabs[di][0], dyp = dabs[di][1];
    ctx.beginPath();
    ctx.moveTo(dxp - 12, dyp); ctx.quadraticCurveTo(dxp, dyp - 8, dxp + 12, dyp - 2);
    ctx.stroke();
  }

  // 8. 宣纸纹理：极淡的横向纸纹线
  ctx.strokeStyle = 'rgba(120,100,72,0.05)';
  ctx.lineWidth = 1;
  var y;
  for (y = 36; y < H; y += 40) seg(ctx, 0, y, W, y);
}
Draw.prototype.background = function (ctx, L, tone, t) {
  if (tone === 'home') { homeInkBackground(ctx, L, L.homeGeom, t); return; }
  var grad = ctx.createLinearGradient(0, 0, 0, L.H);
  if (tone === 'green') { grad.addColorStop(0, '#dfe3cd'); grad.addColorStop(1, '#c9d2b4'); }
  else if (tone === 'blue') { grad.addColorStop(0, '#cfd3e6'); grad.addColorStop(0.48, '#dcd7e2'); grad.addColorStop(0.52, '#efd6d6'); grad.addColorStop(1, '#e7c2c2'); }
  else { grad.addColorStop(0, '#f4ecd9'); grad.addColorStop(0.55, '#efe4cd'); grad.addColorStop(1, '#e5d6bb'); }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, L.H);
  // 纸纹：稀疏的横线，固定图案，不用随机
  ctx.strokeStyle = 'rgba(120,100,70,0.06)';
  ctx.lineWidth = 1;
  var y;
  for (y = 40; y < L.H; y += 38) seg(ctx, 0, y, W, y);
  // 顶部云
  cloud(ctx, 110, L.safeTop + 150, 46, 'rgba(90,80,66,0.10)');
  cloud(ctx, W - 130, L.safeTop + 210, 58, 'rgba(90,80,66,0.08)');
  // 底部远山
  mountain(ctx, -40, L.H + 10, 430, 220, 'rgba(94,80,62,0.18)');
  mountain(ctx, 210, L.H + 10, 380, 160, 'rgba(94,80,62,0.12)');
  mountain(ctx, 470, L.H + 10, 360, 200, 'rgba(94,80,62,0.16)');
};

Draw.prototype.woodPanel = function (ctx, r, title) {
  rr(ctx, r.x, r.y, r.w, r.h, 14);
  ctx.fillStyle = '#f6eeda';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = WOOD2;
  ctx.stroke();
  rr(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 10);
  ctx.strokeStyle = 'rgba(120,92,62,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (title) {
    var tw = Math.max(150, title.length * 40 + 50);
    rr(ctx, r.x + r.w / 2 - tw / 2, r.y - 26, tw, 52, 8);
    ctx.fillStyle = '#a98a62';
    ctx.fill();
    ctx.strokeStyle = WOOD2;
    ctx.lineWidth = 3;
    ctx.stroke();
    this.line(ctx, title, r.x + r.w / 2, r.y, 32, '#fff7e6');
  }
  nail(ctx, r.x + 18, r.y + 18, 5);
  nail(ctx, r.x + r.w - 18, r.y + 18, 5);
  nail(ctx, r.x + 18, r.y + r.h - 18, 5);
  nail(ctx, r.x + r.w - 18, r.y + r.h - 18, 5);
};

// 砖红漆木牌匾（原版「开始游戏」按钮，v0.8 按原图重画）：
// 最外深褐粗边 → 砖红木框（上浅下深）→ 内凹深红面板 + 细边高光 → 四角回纹 → 两道斜向高光带。
// 只画牌匾本身；文字与闪电由 home() 叠加，方便按 G.start 的偏移精确定位。
Draw.prototype.plaque = function (ctx, x, y, w, h) {
  var rad = h * 0.085, i, bw = Math.max(4, h * 0.045), ins = Math.max(11, h * 0.115);
  var x1 = x + w, y1 = y + h;
  ctx.save();
  ctx.lineJoin = 'round';
  // 底部厚度投影
  rr(ctx, x + bw, y + h * 0.075, w, h, rad);
  ctx.fillStyle = 'rgba(34,20,12,0.55)';
  ctx.fill();
  // 最外深色粗边
  rr(ctx, x, y, w, h, rad);
  ctx.fillStyle = '#2a1810';
  ctx.fill();
  // 砖红木框：上浅下深
  var fg = ctx.createLinearGradient(0, y, 0, y1);
  fg.addColorStop(0, '#b8543a');
  fg.addColorStop(0.5, '#a6482e');
  fg.addColorStop(1, '#8e3a24');
  rr(ctx, x + bw, y + bw, w - bw * 2, h - bw * 2, rad * 0.7);
  ctx.fillStyle = fg;
  ctx.fill();
  // 内凹面板
  var ig = ctx.createLinearGradient(0, y + ins, 0, y1 - ins);
  ig.addColorStop(0, '#9a422a');
  ig.addColorStop(0.6, '#8a3a24');
  ig.addColorStop(1, '#7a301d');
  rr(ctx, x + ins, y + ins, w - ins * 2, h - ins * 2, rad * 0.5);
  ctx.fillStyle = ig;
  ctx.fill();
  ctx.strokeStyle = '#44200f';
  ctx.lineWidth = Math.max(2, h * 0.022);
  ctx.stroke();
  // 内框细高光线
  rr(ctx, x + ins + 5, y + ins + 5, w - ins * 2 - 10, h - ins * 2 - 10, rad * 0.4);
  ctx.strokeStyle = 'rgba(236,186,140,0.34)';
  ctx.lineWidth = Math.max(1.2, h * 0.012);
  ctx.stroke();
  // 四角回纹装饰（左右对称的 L 形双线 + 小卷头）
  var orn = h * 0.11, off = ins + orn * 0.55, ox, oy, k;
  ctx.strokeStyle = 'rgba(86,34,18,0.85)';
  ctx.lineWidth = Math.max(2, h * 0.03);
  ctx.lineCap = 'round';
  for (k = 0; k < 4; k++) {
    ox = k % 2 === 0 ? x + off : x1 - off;
    oy = k < 2 ? y + off : y1 - off;
    i = k % 2 === 0 ? 1 : -1;
    var j = k < 2 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(ox + i * orn, oy);
    ctx.lineTo(ox, oy);
    ctx.lineTo(ox, oy + j * orn);
    ctx.moveTo(ox + i * orn * 0.55, oy + j * orn * 0.28);
    ctx.lineTo(ox + i * orn * 0.28, oy + j * orn * 0.28);
    ctx.lineTo(ox + i * orn * 0.28, oy + j * orn * 0.55);
    ctx.stroke();
  }
  // 斜向高光带（原图牌面上有两道从顶部中间斜向左下的柔光）
  ctx.save();
  rr(ctx, x + ins + 2, y + ins + 2, w - ins * 2 - 4, h - ins * 2 - 4, rad * 0.5);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,236,214,0.11)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.40, y); ctx.lineTo(x + w * 0.62, y);
  ctx.lineTo(x + w * 0.24, y1); ctx.lineTo(x + w * 0.02, y1);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,236,214,0.07)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.68, y); ctx.lineTo(x + w * 0.78, y);
  ctx.lineTo(x + w * 0.40, y1); ctx.lineTo(x + w * 0.30, y1);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
};

Draw.prototype.btn = function (ctx, r, label, kind, list, id, small) {
  var fill = kind === 'dark' ? '#3a332c' : kind === 'gold' ? '#e8c063' : kind === 'plain' ? '#f3ead7' : '#a98a62';
  var color = kind === 'dark' ? '#f5ecd8' : kind === 'gold' ? '#4a3210' : INK;
  rr(ctx, r.x, r.y, r.w, r.h, kind === 'dark' ? r.h / 2 : 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = kind === 'plain' ? WOOD2 : kind === 'gold' ? '#a87a20' : '#2f2a25';
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, small || Math.round(Math.min(30, r.h * 0.45)), color);
  if (list) list.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};

// ---------- 首页（v0.8 按 TapTap 原图 + 新版客户端裁决重做） ----------
// 只保留新版客户端真实存在的东西：齿轮设置、体力条（含加号）、题字/段位/星槽、
// 3×3 透视棋盘场景、开始游戏牌匾（只有文字+闪电）、排行榜小屋、武器背包。
Draw.prototype.home = function (ctx, L, game) {
  var d = game.data, G = L.homeGeom, SC = G.scale, buttons = [];
  // 打开玩法说明时，底下的入口只画不响应
  var ui = game.overlay === 'help' ? [] : buttons;
  // t：进入首页后的秒数，驱动入场动画与常驻动效
  var t = ((game.time || 0) - (game.homeAt || 0)) / 1000;
  if (t < 0) t = 0;

  // ---- 顶栏：齿轮（设置）+ 体力条（大闪电 / 当前/上限 / 绿色加号） ----
  var hd = G.header;
  var gearIn = easeOutBack(seg01(t, 0.02, 0.42));
  withAlpha(ctx, fadeIn(seg01(t, 0.02, 0.3)), function () {
    withScale(ctx, hd.gear.cx, hd.gear.cy, 0.72 + 0.28 * gearIn, function () {
      this.gear(ctx, hd.gear);
    }.bind(this));
  }.bind(this));
  ui.push({ x: hd.gear.hit.x, y: hd.gear.hit.y, w: hd.gear.hit.w, h: hd.gear.hit.h, id: 'settings' });

  var barIn = easeOutCubic(seg01(t, 0.06, 0.5));
  var barOff = (1 - barIn) * -26 * SC;
  withAlpha(ctx, fadeIn(seg01(t, 0.06, 0.34)), function () {
    var B = hd.bar;
    // 条身：深褐渐变胶囊 + 粗深描边 + 顶部暖色高光带
    rr(ctx, B.x + barOff, B.y, B.w, B.h, B.h * 0.46);
    var bg = ctx.createLinearGradient(0, B.y, 0, B.y + B.h);
    bg.addColorStop(0, '#6b5539');
    bg.addColorStop(0.45, '#4a3723');
    bg.addColorStop(1, '#322416');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = '#1c140d';
    ctx.lineWidth = Math.max(3, 5.5 * SC);
    ctx.lineJoin = 'round';
    ctx.stroke();
    rr(ctx, B.x + barOff + B.h * 0.22, B.y + B.h * 0.11, B.w - B.h * 0.5, B.h * 0.24, B.h * 0.12);
    ctx.fillStyle = 'rgba(255,222,170,0.10)';
    ctx.fill();
    // 大闪电（压在条左端，上下略探出条身）
    bolt(ctx, hd.bolt.cx + barOff, hd.bolt.cy, hd.bolt.w, hd.bolt.h);
    // 数字：当前体力（亮黄）+ 上限（白），粗黑描边
    var sta = game.staminaInfo();
    var ns = B.h * 0.48, split = B.x + barOff + B.w * 0.56, cy = B.y + B.h * 0.52;
    this.line(ctx, String(sta.cur), split, cy, ns, '#ffe166', 'right', '#1e150d', 'ui', 0.20);
    this.line(ctx, '/' + sta.max, split + 3 * SC, cy, ns, '#fdf9ef', 'left', '#1e150d', 'ui', 0.20);
    // 绿色圆形加号（点它花刀币买体力，沿用原有无广告本地经济）
    var P = hd.plus, pcx = P.cx + barOff;
    circle(ctx, pcx, P.cy, P.r);
    var pg = ctx.createLinearGradient(0, P.cy - P.r, 0, P.cy + P.r);
    pg.addColorStop(0, '#a6e26c');
    pg.addColorStop(0.55, '#77c84a');
    pg.addColorStop(1, '#4f9e2c');
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = '#16250c';
    ctx.lineWidth = Math.max(3, 5 * SC);
    ctx.stroke();
    ctx.strokeStyle = '#1c300f';
    ctx.lineWidth = Math.max(2.5, P.r * 0.34);
    ctx.lineCap = 'round';
    seg(ctx, pcx - P.r * 0.46, P.cy, pcx + P.r * 0.46, P.cy);
    seg(ctx, pcx, P.cy - P.r * 0.46, pcx, P.cy + P.r * 0.46);
    ovalFill(ctx, pcx - P.r * 0.26, P.cy - P.r * 0.5, P.r * 0.3, P.r * 0.11, 'rgba(255,255,255,0.4)');
  }.bind(this));
  ui.push({ x: hd.plus.hit.x, y: hd.plus.hit.y, w: hd.plus.hit.w, h: hd.plus.hit.h, id: 'buyStamina' });

  // ---- 标题区：题字（红）→ 段位（金）→ 五格星槽 ----
  var T = G.title, floatY = Math.sin(t * 1.5) * 2.5 * SC;
  var titleP = easeOutCubic(seg01(t, 0, 0.45));
  withAlpha(ctx, fadeIn(seg01(t, 0, 0.45)), function () {
    this.brushTitle(ctx, '赵云与阿斗', W / 2, T.y + floatY + (1 - titleP) * 18 * SC, T.brushSize, '#bc3429');
  }.bind(this));
  var rank = game.rank();
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.5)), function () {
    this.line(ctx, rank.name, W / 2, T.rankY + floatY * 0.4, T.rankSize, '#f6c640', 'center', '#3a2a12', 'kai', 0.2);
  }.bind(this));
  starSlots(ctx, W / 2, T.starY, T.starCount, d.stars, T.starSize, T.starGap, t);

  // ---- 中部棋盘场景：3×3 木牌 + 草席 + 斗 + 金冠 + 赵云 + 长枪 + 骑驴武将 + 灌木 ----
  var boardP = easeOutCubic(seg01(t, 0.12, 0.62));
  withAlpha(ctx, fadeIn(seg01(t, 0.12, 0.6)), function () {
    this.isoBoard(ctx, G, game, t, (1 - boardP) * 22 * SC);
  }.bind(this));

  // ---- 开始游戏：砖红漆木牌匾（新版无上方双剑、无右侧印章） ----
  var S = G.start;
  var startP = easeOutBack(seg01(t, 0.42, 0.86));
  var startA = fadeIn(seg01(t, 0.42, 0.66));
  var breathe = 1 + 0.012 * Math.sin(t * 2.4);
  var startOffY = (1 - startP) * 34 * SC;
  var sx = S.x + S.w / 2, sy = S.y + S.h / 2;
  withAlpha(ctx, startA, function () {
    withScale(ctx, sx, sy + startOffY, breathe, function () {
      this.plaque(ctx, S.x, S.y + startOffY, S.w, S.h);
      this.line(ctx, '开始游戏', sx + S.textDX, sy + startOffY - 2 * SC, S.textSize, '#fffaf0', 'center', '#231811', 'ui', 0.18);
      bolt(ctx, sx + S.boltDX, sy + startOffY, S.boltW, S.boltH);
    }.bind(this));
  }.bind(this));
  // 判定区不跟呼吸缩放、不受入场动画影响——动画只是视觉，不能阻塞交互
  ui.push({ x: S.x, y: S.y, w: S.w, h: S.h, id: 'start' });

  // ---- 底部入口：左下排行榜小屋（匾即文字，屋下无标签）/ 右下武器背包 + 金色标签 ----
  var RK = G.rank, BG = G.bag;
  var bob1 = Math.sin(t * 1.9) * 2.2 * SC, bob2 = Math.sin(t * 1.9 + 1.7) * 2.2 * SC;
  withAlpha(ctx, fadeIn(seg01(t, 0.62, 1.0)), function () {
    this.shrineIcon(ctx, RK.cx, RK.cy + bob1, RK.size);
    this.bagIcon(ctx, BG.cx, BG.cy + bob2, BG.size);
    this.line(ctx, '武器背包', BG.cx, BG.textY, BG.textSize, '#ffd24a', 'center', '#33230f', 'ui', 0.22);
  }.bind(this));
  ui.push({ x: RK.hit.x, y: RK.hit.y, w: RK.hit.w, h: RK.hit.h, id: 'rank' });
  ui.push({ x: BG.hit.x, y: BG.hit.y, w: BG.hit.w, h: BG.hit.h, id: 'weapons' });

  // 底部版式声明（非原版内容，压在底部墨色里）
  this.dyn(ctx, '本地复刻原型 · 无广告无内购', W / 2, G.version.y, G.version.size, 'rgba(52,42,30,0.5)');
  if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  return buttons;
};

Draw.prototype.pill = function (ctx, x, y, w, h) {
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(58,50,40,0.82)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
};
// 齿轮（设置）：灰蓝实心八齿 + 粗深描边 + 中心圆孔透出纸色（原图左上角样式）。
// v0.8 起参数是 { cx, cy, r }，判定区由 home() 自己按 hit 矩形推入。
Draw.prototype.gear = function (ctx, g) {
  var cx = g.cx, cy = g.cy, R = g.r, i, tw = R * 0.52, th = R * 0.44, lw = Math.max(3, R * 0.15);
  ctx.save();
  ctx.translate(cx, cy);
  // 八个圆角齿：先画全部齿（带描边），再用齿轮圆盘盖住齿根
  for (i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI / 4 + Math.PI / 8);
    rr(ctx, -tw / 2, -R, tw, th + R * 0.35, tw * 0.34);
    ctx.fillStyle = '#7f9299';
    ctx.fill();
    ctx.strokeStyle = '#1f1a16';
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
  // 齿轮盘：上浅下深的灰蓝
  circle(ctx, 0, 0, R * 0.83);
  var gr = ctx.createLinearGradient(0, -R * 0.83, 0, R * 0.83);
  gr.addColorStop(0, '#a9bcc0');
  gr.addColorStop(0.5, '#8ea2a8');
  gr.addColorStop(1, '#73878e');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = '#1f1a16';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 内圈压线
  circle(ctx, 0, 0, R * 0.56);
  ctx.strokeStyle = 'rgba(31,26,22,0.35)';
  ctx.lineWidth = Math.max(1.5, R * 0.055);
  ctx.stroke();
  // 中心孔：透出纸色 + 深色孔沿
  circle(ctx, 0, 0, R * 0.30);
  ctx.fillStyle = '#e6d8bd';
  ctx.fill();
  ctx.strokeStyle = '#1f1a16';
  ctx.lineWidth = Math.max(2.5, R * 0.12);
  ctx.stroke();
  ctx.restore();
};
Draw.prototype.woodTag = function (ctx, r, label, buttons, id) {
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = '#c9a878';
  ctx.fill();
  ctx.strokeStyle = WOOD2;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  rr(ctx, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 4);
  ctx.strokeStyle = 'rgba(90,64,40,0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, 24, '#3a2a18');
  if (buttons) buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.verticalText = function (ctx, text, x, y, size, color) {
  var i;
  for (i = 0; i < text.length; i++) this.line(ctx, text.charAt(i), x, y + i * (size + 6), size, color);
};
Draw.prototype.avatar = function (ctx, x, y, s, id, buttons) {
  rr(ctx, x, y, s, s, 10);
  ctx.fillStyle = '#d8c9ac';
  ctx.fill();
  ctx.strokeStyle = '#4a3c2c';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  rr(ctx, x + 3, y + 3, s - 6, s - 6, 8);
  ctx.clip();
  // 简单的士兵剪影：戴盔、披甲
  ctx.fillStyle = '#8a7a62';
  ctx.fillRect(x + 3, y + 3, s - 6, s - 6);
  ctx.fillStyle = '#66a3c4';
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s * 0.42, s * 0.2, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#e8dcc2';
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s * 0.44, s * 0.14, Math.PI, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#3f6f8f';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.22, y + s);
  ctx.lineTo(x + s * 0.32, y + s * 0.66);
  ctx.lineTo(x + s * 0.68, y + s * 0.66);
  ctx.lineTo(x + s * 0.78, y + s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (buttons) buttons.push({ x: x, y: y, w: s, h: s, id: 'avatar' });
};
// 排行榜入口（左下）：灰蓝小屋 + 阶梯瓦屋顶 + 门楣白底「排行榜」匾 + 三根彩色柱状图。
// 原图小屋下方没有文字标签，匾本身就是文字（2026-12-17 对照原图确认）。s = 小屋宽度，高约 1.12s。
Draw.prototype.shrineIcon = function (ctx, cx, cy, s) {
  var x = cx - s * 0.5, y = cy - s * 0.56, lw = Math.max(2.5, s * 0.058), i;
  ctx.save();
  ctx.lineJoin = 'round';
  // 屋身（灰蓝，上浅下深）
  rr(ctx, x + s * 0.06, y + s * 0.34, s * 0.88, s * 0.64, s * 0.05);
  var bg = ctx.createLinearGradient(0, y + s * 0.34, 0, y + s * 0.98);
  bg.addColorStop(0, '#b3c5cb');
  bg.addColorStop(1, '#8ba1ab');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 屋顶：梯形瓦面 + 顶端横脊
  ctx.beginPath();
  ctx.moveTo(x + s * 0.02, y + s * 0.36);
  ctx.lineTo(x + s * 0.14, y + s * 0.10);
  ctx.lineTo(x + s * 0.86, y + s * 0.10);
  ctx.lineTo(x + s * 0.98, y + s * 0.36);
  ctx.closePath();
  ctx.fillStyle = '#9fadb1';
  ctx.fill();
  ctx.stroke();
  // 瓦垄竖线
  ctx.strokeStyle = 'rgba(28,23,19,0.55)';
  ctx.lineWidth = Math.max(1.2, s * 0.028);
  for (i = 1; i <= 4; i++) seg(ctx, x + s * (0.14 + i * 0.144), y + s * 0.12, x + s * (0.10 + i * 0.16), y + s * 0.33);
  // 屋脊小柱
  rr(ctx, x + s * 0.12, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#8d9ba0'; ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.78, y + s * 0.02, s * 0.10, s * 0.10, s * 0.03);
  ctx.fillStyle = '#8d9ba0'; ctx.fill(); ctx.stroke();
  // 白底匾额「排行榜」
  rr(ctx, x + s * 0.15, y + s * 0.38, s * 0.70, s * 0.25, s * 0.035);
  ctx.fillStyle = '#f6efdf';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = Math.max(2, s * 0.042);
  ctx.stroke();
  this.line(ctx, '排行榜', cx, y + s * 0.505, Math.round(s * 0.185), '#241d18', 'center', null, 'ui');
  // 三根柱子：左黄（中） / 中橙（最高） / 右淡黄（最矮），圆角粗描边
  rr(ctx, x + s * 0.20, y + s * 0.70, s * 0.19, s * 0.24, s * 0.035);
  ctx.fillStyle = '#f3c243';
  ctx.fill(); ctx.strokeStyle = '#1c1713'; ctx.lineWidth = Math.max(2, s * 0.040); ctx.stroke();
  rr(ctx, x + s * 0.405, y + s * 0.66, s * 0.19, s * 0.28, s * 0.035);
  ctx.fillStyle = '#ef9a5c';
  ctx.fill(); ctx.stroke();
  rr(ctx, x + s * 0.61, y + s * 0.73, s * 0.19, s * 0.21, s * 0.035);
  ctx.fillStyle = '#f8de78';
  ctx.fill(); ctx.stroke();
  ctx.restore();
};
// 武器背包入口（右下）：橙黄皮革双肩包，顶左插白色卷轴、顶右露蓝柄短刀，
// 翻盖带扣 + 前袋系绳，全部粗深描边。s = 背包宽度。标签「武器背包」由 home() 另画。
Draw.prototype.bagIcon = function (ctx, cx, cy, s) {
  var lw = Math.max(2.5, s * 0.052), x = cx - s * 0.5, y = cy - s * 0.5;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 左上：斜插的白色卷轴
  ctx.save();
  ctx.translate(cx - s * 0.34, cy - s * 0.30);
  ctx.rotate(-0.55);
  rr(ctx, -s * 0.06, -s * 0.17, s * 0.13, s * 0.34, s * 0.05);
  ctx.fillStyle = '#f4eede';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  seg(ctx, -s * 0.06, -s * 0.04, s * 0.07, -s * 0.04);
  ctx.strokeStyle = '#b8ac94'; ctx.lineWidth = Math.max(1.2, s * 0.022); ctx.stroke();
  ctx.restore();
  // 右上：斜插的蓝灰短刀（刀柄露在外面）
  ctx.save();
  ctx.translate(cx + s * 0.36, cy - s * 0.30);
  ctx.rotate(0.62);
  rr(ctx, -s * 0.065, -s * 0.22, s * 0.13, s * 0.30, s * 0.045);
  ctx.fillStyle = '#a9c1cf';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 护手
  rr(ctx, -s * 0.11, s * 0.04, s * 0.22, s * 0.055, s * 0.02);
  ctx.fillStyle = '#c99a48';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // 右侧肩带环
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.30, cy + s * 0.10);
  ctx.quadraticCurveTo(cx + s * 0.52, cy + s * 0.14, cx + s * 0.46, cy + s * 0.38);
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#c27a24';
  ctx.lineWidth = s * 0.055;
  ctx.stroke();
  // 包体：上浅下深的橙黄皮革
  rr(ctx, x + s * 0.06, y + s * 0.20, s * 0.88, s * 0.72, s * 0.24);
  var bg = ctx.createLinearGradient(0, y + s * 0.20, 0, y + s * 0.92);
  bg.addColorStop(0, '#f2ac42');
  bg.addColorStop(0.55, '#df8f2c');
  bg.addColorStop(1, '#bf7120');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 顶提手
  ctx.beginPath();
  ctx.arc(cx, y + s * 0.20, s * 0.15, Math.PI, TWO_PI);
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = s * 0.10;
  ctx.stroke();
  ctx.strokeStyle = '#d98a2a';
  ctx.lineWidth = s * 0.05;
  ctx.stroke();
  // 翻盖：更亮的黄，半圆形，带扣
  rr(ctx, x + s * 0.13, y + s * 0.24, s * 0.74, s * 0.34, s * 0.14);
  var fg = ctx.createLinearGradient(0, y + s * 0.24, 0, y + s * 0.58);
  fg.addColorStop(0, '#f8c264');
  fg.addColorStop(1, '#eda23c');
  ctx.fillStyle = fg;
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw;
  ctx.stroke();
  // 翻盖下沿浅色镶边
  ctx.beginPath();
  ctx.moveTo(x + s * 0.18, y + s * 0.54);
  ctx.quadraticCurveTo(cx, y + s * 0.66, x + s * 0.82, y + s * 0.54);
  ctx.strokeStyle = 'rgba(255,244,220,0.75)';
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.stroke();
  // 前袋
  rr(ctx, x + s * 0.22, y + s * 0.58, s * 0.56, s * 0.26, s * 0.09);
  ctx.fillStyle = '#e8983a';
  ctx.fill();
  ctx.strokeStyle = '#1c1713';
  ctx.lineWidth = lw * 0.85;
  ctx.stroke();
  // 前袋系绳结
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.055, y + s * 0.64);
  ctx.lineTo(cx - s * 0.085, y + s * 0.82);
  ctx.moveTo(cx + s * 0.055, y + s * 0.64);
  ctx.lineTo(cx + s * 0.085, y + s * 0.82);
  ctx.strokeStyle = '#5c3a14';
  ctx.lineWidth = Math.max(2, s * 0.036);
  ctx.stroke();
  circle(ctx, cx, y + s * 0.63, s * 0.045);
  ctx.fillStyle = '#5c3a14';
  ctx.fill();
  // 左上高光
  ovalFill(ctx, x + s * 0.30, y + s * 0.34, s * 0.10, s * 0.045, 'rgba(255,255,255,0.35)');
  ctx.restore();
};
// 题字：逐字轻微歪斜 + 上下跳动，模拟手写书法的俏皮感（原版「赵云与阿斗」不是死板的横排）。
// 其他页面（匹配完成 / 胜负大字）也调用它，所以保持默认完全居中。
Draw.prototype.brushTitle = function (ctx, text, cx, y, size, color) {
  var i, step = size * 0.90, start = cx - (text.length - 1) * step / 2;
  var rots = [-0.055, 0.045, -0.03, 0.05, -0.045, 0.035];
  var dys = [0.02, -0.02, 0.025, -0.015, 0.02];
  var sw = size >= 80 ? 0.035 : 0.10;
  ctx.save();
  for (i = 0; i < text.length; i++) {
    ctx.save();
    ctx.translate(start + i * step, y + dys[i % dys.length] * size);
    ctx.rotate(rots[i % rots.length]);
    this.t(ctx, text.charAt(i), 0, 0, size, color, '#6e1a13', 'kai', sw);
    ctx.restore();
  }
  ctx.restore();
};
// 灌木丛：一团团灰绿色圆叶球，叠出云朵般的轮廓；只描外缘弧线 + 内部几笔叶脉墨线。
// blobs = [cx, cy, rx, ry]（相对棋盘质心），按传入顺序画（后面的盖前面的）。
function bushCluster(ctx, blobs, fill, line, dark, s) {
  var i, b, j, r;
  // 先铺色
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ovalFill(ctx, b[0], b[1], b[2], b[3], fill);
  }
  // 再描轮廓：每个球只描上半圈弧线，避免内部出现一整圈硬边
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(2, 3.6 * s);
  ctx.lineCap = 'round';
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    ctx.beginPath();
    ctx.ellipse ? ctx.ellipse(b[0], b[1], b[2], b[3], 0, Math.PI * 1.05, Math.PI * 1.95) : ctx.arc(b[0], b[1], b[2], Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }
  // 叶簇墨点（短弧线，固定相对位置）
  ctx.strokeStyle = dark;
  ctx.lineWidth = Math.max(1.5, 2.4 * s);
  for (i = 0; i < blobs.length; i++) {
    b = blobs[i];
    for (j = 0; j < 3; j++) {
      r = b[2] * 0.34;
      ctx.beginPath();
      ctx.arc(b[0] - b[2] * 0.25 + j * b[2] * 0.30, b[1] + b[3] * 0.08 * j, Math.max(2, r), Math.PI * 1.1, Math.PI * 1.75);
      ctx.stroke();
    }
  }
}
// 骑驴斗笠武将（原图右下角那只：灰蓝小驴 + 斗笠灰脸骑手 + 黄包袱）。
// 纯基本形状重画，s ≈ 整体宽度（约 168 单位），t 驱动起伏、驴耳与尾巴轻摆。
function donkeyRider(ctx, x, y, s, t) {
  var bob = Math.sin(t * 2.2) * s * 0.014;
  var ear = Math.sin(t * 3.0) * s * 0.018;
  var tail = Math.sin(t * 2.5 + 0.8) * s * 0.02;
  var lw = Math.max(2.5, s * 0.030);
  var DARK = '#1c1713';
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 地面投影
  ovalFill(ctx, 0, s * 0.44, s * 0.42, s * 0.055, 'rgba(60,48,34,0.22)');
  // ---- 驴：四条细腿 ----
  ctx.strokeStyle = DARK;
  ctx.lineWidth = s * 0.045;
  seg(ctx, -s * 0.22, s * 0.20, -s * 0.30, s * 0.43);
  seg(ctx, -s * 0.06, s * 0.22, -s * 0.06, s * 0.44);
  seg(ctx, s * 0.10, s * 0.22, s * 0.14, s * 0.44);
  seg(ctx, s * 0.22, s * 0.20, s * 0.28, s * 0.43);
  // 尾巴
  ctx.beginPath();
  ctx.moveTo(-s * 0.36, s * 0.06);
  ctx.quadraticCurveTo(-s * 0.48 - tail, s * 0.16, -s * 0.46 - tail, s * 0.34);
  ctx.stroke();
  // ---- 驴身（灰蓝）----
  ovalFill(ctx, -s * 0.06, s * 0.12, s * 0.34, s * 0.20, '#7ea3bd');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.06, s * 0.12, s * 0.34, s * 0.20, 0, 0, TWO_PI) : ctx.arc(-s * 0.06, s * 0.12, s * 0.30, 0, TWO_PI);
  ctx.stroke();
  // 鞍垫（浅蓝灰布）
  ovalFill(ctx, -s * 0.08, s * 0.03, s * 0.25, s * 0.10, '#a9c0cf');
  // ---- 驴头（大、圆、面向右）----
  ovalFill(ctx, s * 0.36, s * 0.02, s * 0.22, s * 0.20, '#7ea3bd');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.36, s * 0.02, s * 0.22, s * 0.20, 0, 0, TWO_PI) : ctx.arc(s * 0.36, s * 0.02, s * 0.20, 0, TWO_PI);
  ctx.stroke();
  // 驴嘴（浅色）
  ovalFill(ctx, s * 0.42, s * 0.15, s * 0.155, s * 0.105, '#c2d5e1');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.42, s * 0.15, s * 0.155, s * 0.105, 0, 0, TWO_PI) : ctx.arc(s * 0.42, s * 0.15, s * 0.13, 0, TWO_PI);
  ctx.stroke();
  // 鼻孔
  ovalFill(ctx, s * 0.38, s * 0.17, s * 0.018, s * 0.026, DARK);
  ovalFill(ctx, s * 0.47, s * 0.17, s * 0.018, s * 0.026, DARK);
  // 驴眼：大白眼眶 + 黑瞳 + 上眼皮
  ovalFill(ctx, s * 0.30, s * 0.00, s * 0.075, s * 0.070, '#f6f2e8');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.8;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.30, s * 0.00, s * 0.075, s * 0.070, 0, 0, TWO_PI) : ctx.arc(s * 0.30, s * 0.00, s * 0.070, 0, TWO_PI);
  ctx.stroke();
  ovalFill(ctx, s * 0.315, s * 0.012, s * 0.032, s * 0.036, DARK);
  // 眉线
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.7;
  ctx.beginPath();
  ctx.moveTo(s * 0.22, -s * 0.085);
  ctx.quadraticCurveTo(s * 0.30, -s * 0.105, s * 0.375, -s * 0.075);
  ctx.stroke();
  // ---- 驴耳（两只长叶形，耳尖随 t 轻摆）----
  ctx.fillStyle = '#7ea3bd';
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(s * 0.20, -s * 0.10);
  ctx.quadraticCurveTo(s * 0.14 + ear, -s * 0.42, s * 0.20 + ear * 1.6, -s * 0.50);
  ctx.quadraticCurveTo(s * 0.30, -s * 0.36, s * 0.30, -s * 0.14);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s * 0.34, -s * 0.14);
  ctx.quadraticCurveTo(s * 0.36, -s * 0.44, s * 0.44 + ear * 1.4, -s * 0.54);
  ctx.quadraticCurveTo(s * 0.50, -s * 0.36, s * 0.46, -s * 0.10);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // 耳内浅色
  ovalFill(ctx, s * 0.205 + ear * 0.6, -s * 0.30, s * 0.022, s * 0.085, '#b6cddb');
  ovalFill(ctx, s * 0.415 + ear * 0.6, -s * 0.33, s * 0.022, s * 0.085, '#b6cddb');
  // ---- 骑手：棕褐大衣 ----
  ovalFill(ctx, -s * 0.02, -s * 0.06, s * 0.24, s * 0.22, '#9a7b52');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.02, -s * 0.06, s * 0.24, s * 0.22, 0, 0, TWO_PI) : ctx.arc(-s * 0.02, -s * 0.06, s * 0.21, 0, TWO_PI);
  ctx.stroke();
  // 骑手靴子
  ovalFill(ctx, s * 0.10, s * 0.20, s * 0.10, s * 0.055, '#4a4f55');
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(s * 0.10, s * 0.20, s * 0.10, s * 0.055, 0, 0, TWO_PI) : ctx.arc(s * 0.10, s * 0.20, s * 0.08, 0, TWO_PI);
  ctx.lineWidth = lw * 0.8; ctx.stroke();
  // 黄包袱（背在左后，大而圆）
  ovalFill(ctx, -s * 0.26, 0, s * 0.16, s * 0.17, '#e9b63e');
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.ellipse ? ctx.ellipse(-s * 0.26, 0, s * 0.16, s * 0.17, 0, 0, TWO_PI) : ctx.arc(-s * 0.26, 0, s * 0.14, 0, TWO_PI);
  ctx.stroke();
  ovalFill(ctx, -s * 0.30, -s * 0.05, s * 0.045, s * 0.07, 'rgba(255,240,180,0.5)');
  // 包袱系带
  ctx.strokeStyle = '#7a5a20';
  ctx.lineWidth = lw * 0.7;
  seg(ctx, -s * 0.18, -s * 0.17, -s * 0.08, -s * 0.24);
  // ---- 骑手头：白巾灰脸 + 大眼 + 斗笠 ----
  // 白巾两侧垂带
  ctx.fillStyle = '#f3ecdc';
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.8;
  rr(ctx, s * 0.06, -s * 0.33, s * 0.08, s * 0.30, s * 0.03);
  ctx.fill(); ctx.stroke();
  // 灰蓝方脸
  rr(ctx, -s * 0.11, -s * 0.37, s * 0.28, s * 0.20, s * 0.06);
  ctx.fillStyle = '#8aa2ad';
  ctx.fill();
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 白巾上沿（额带）
  ctx.fillStyle = '#f3ecdc';
  rr(ctx, -s * 0.11, -s * 0.385, s * 0.29, s * 0.06, s * 0.03);
  ctx.fill();
  ctx.stroke();
  // 两只大眼（白 + 黑瞳）
  ovalFill(ctx, s * 0.00, -s * 0.275, s * 0.042, s * 0.046, '#fbf8ef');
  ovalFill(ctx, s * 0.10, -s * 0.275, s * 0.042, s * 0.046, '#fbf8ef');
  circle(ctx, s * 0.008, -s * 0.27, s * 0.020); ctx.fillStyle = DARK; ctx.fill();
  circle(ctx, s * 0.108, -s * 0.27, s * 0.020); ctx.fill();
  // 连心眉
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.9;
  seg(ctx, -s * 0.04, -s * 0.315, s * 0.13, -s * 0.315);
  // 嘴
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(s * 0.00, -s * 0.20);
  ctx.quadraticCurveTo(s * 0.045, -s * 0.175, s * 0.09, -s * 0.20);
  ctx.stroke();
  // 斗笠（原图约 1.5 倍脸宽的矮三角，浅棕，尖在头顶偏左）
  ctx.beginPath();
  ctx.moveTo(-s * 0.20, -s * 0.36);
  ctx.lineTo(s * 0.30, -s * 0.36);
  ctx.lineTo(s * 0.04, -s * 0.58);
  ctx.closePath();
  var hg = ctx.createLinearGradient(0, -s * 0.58, 0, -s * 0.36);
  hg.addColorStop(0, '#e3c088');
  hg.addColorStop(1, '#c79c5e');
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw;
  ctx.stroke();
  // 斗笠竹骨线
  ctx.lineWidth = lw * 0.55;
  ctx.strokeStyle = 'rgba(60,40,20,0.55)';
  seg(ctx, s * 0.04, -s * 0.56, -s * 0.12, -s * 0.37);
  seg(ctx, s * 0.04, -s * 0.56, s * 0.05, -s * 0.37);
  seg(ctx, s * 0.04, -s * 0.56, s * 0.21, -s * 0.37);
  // 缰绳
  ctx.strokeStyle = DARK;
  ctx.lineWidth = lw * 0.6;
  ctx.beginPath();
  ctx.moveTo(s * 0.08, -s * 0.12);
  ctx.quadraticCurveTo(s * 0.24, -s * 0.04, s * 0.24, s * 0.04);
  ctx.stroke();
  ctx.restore();
}
// 首页中部棋盘场景（v0.8 按 TapTap 原图重画）：
// 3×3 透视木牌（四角/行分界取自原图实测，双线性插值出每格）+ 中心草席 +
// 黑「斗」+ 金色华盖流苏 + 赭色「赵云」+ 斜插长枪（红缨）+ 骑驴斗笠武将 + 两侧灌木。
// 全部相对棋盘「质心」的坐标在 config/home-layout.js 的 board 里；s 是整页缩放。
Draw.prototype.isoBoard = function (ctx, G, game, t, dropY) {
  var BC = HOME.board, B = G.board, S = B.s;
  var i, j, u, v, p0, p1;
  // 双线性取棋盘内一点：u 横向 0..1（左→右），v 纵向 0..1（顶→底）
  function pt(uu, vv) {
    var ax = BC.tl[0] + (BC.tr[0] - BC.tl[0]) * uu, ay = BC.tl[1] + (BC.tr[1] - BC.tl[1]) * uu;
    var bx = BC.bl[0] + (BC.br[0] - BC.bl[0]) * uu, by = BC.bl[1] + (BC.br[1] - BC.bl[1]) * uu;
    return [ax + (bx - ax) * vv, ay + (by - ay) * vv];
  }
  var sway = Math.sin(t * 1.7) * 0.05;
  ctx.save();
  ctx.translate(B.cx, B.cy + (dropY || 0));
  ctx.scale(S, S);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. 棋盘脚下的大地暖色晕染 + 投影
  ovalFill(ctx, 6, 66, 300, 132, 'rgba(226,211,182,0.50)');
  ovalFill(ctx, -38, 116, 214, 26, 'rgba(92,78,60,0.30)');

  // 2. 两侧与背后的灌木（垫在棋盘后面，被棋盘压住内缘）
  bushCluster(ctx, BC.bushL, BC.bushFill, BC.bushLine, BC.bushDark, S);
  bushCluster(ctx, BC.bushR, BC.bushFill, BC.bushLine, BC.bushDark, S);

  // 3. 木牌格子：先铺全部格面，再统一压网格线（线是压在格缝上的粗褐线）
  //    列分界用 BC.colU（原图中列更宽，不是三等分），行分界用 BC.rowV（底行更矮）。
  var cols = BC.cols, rows = BC.rows, c0, c1, c2, c3, CU = BC.colU;
  for (j = 0; j < rows; j++) {
    for (i = 0; i < cols; i++) {
      if (i === 1 && j === 1) continue;    // 中心格留给草席
      u = CU[i]; v = BC.rowV[j];
      c0 = pt(u, BC.rowV[j]);
      c1 = pt(CU[i + 1], BC.rowV[j]);
      c2 = pt(CU[i + 1], BC.rowV[j + 1]);
      c3 = pt(u, BC.rowV[j + 1]);
      ctx.beginPath();
      ctx.moveTo(c0[0], c0[1]); ctx.lineTo(c1[0], c1[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(c3[0], c3[1]);
      ctx.closePath();
      // 格面：上亮下暗的一点渐变（每格单独取中点做竖向渐变）
      var mx = (c0[0] + c2[0]) / 2, my = (c0[1] + c2[1]) / 2;
      var tg = ctx.createLinearGradient(mx, my - 12, mx, my + 12);
      tg.addColorStop(0, '#fdfaf0');
      tg.addColorStop(0.55, BC.tile);
      tg.addColorStop(1, '#f1e8d3');
      ctx.fillStyle = tg;
      ctx.fill();
      // 格内下沿一点暗影，显得有厚度
      ctx.beginPath();
      ctx.moveTo(c3[0], c3[1]); ctx.lineTo(c2[0], c2[1]);
      ctx.strokeStyle = 'rgba(150,128,96,0.35)';
      ctx.lineWidth = 5;
      ctx.stroke();
    }
  }
  // 4. 中心草席（深橄榄，带草编斜纹与横纬线）
  var MT = BC.mat;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(MT.tl[0], MT.tl[1]); ctx.lineTo(MT.tr[0], MT.tr[1]); ctx.lineTo(MT.br[0], MT.br[1]); ctx.lineTo(MT.bl[0], MT.bl[1]);
  ctx.closePath();
  var mg = ctx.createLinearGradient(0, MT.tl[1], 0, MT.bl[1]);
  mg.addColorStop(0, '#94854f');
  mg.addColorStop(0.5, '#847848');
  mg.addColorStop(1, '#726742');
  ctx.fillStyle = mg;
  ctx.fill();
  ctx.clip();
  // 草编纹：斜线 + 横线（按新草席的包围盒铺，被 clip 裁掉多余部分）
  var mX0 = MT.bl[0] - 6, mX1 = MT.tr[0] + 6, mY0 = Math.min(MT.tl[1], MT.tr[1]) - 4, mY1 = Math.max(MT.bl[1], MT.br[1]) + 4;
  ctx.strokeStyle = 'rgba(70,62,32,0.42)';
  ctx.lineWidth = 2.4;
  for (i = 0; i < 30; i++) seg(ctx, mX0 + i * 11, mY0 - 10, mX0 + i * 11 - 34, mY1 + 10);
  ctx.strokeStyle = 'rgba(190,172,110,0.30)';
  ctx.lineWidth = 2;
  for (j = 0; j < 9; j++) seg(ctx, mX0, mY0 + j * 10.5, mX1, mY0 + j * 10.5 - 6);
  // 席面中央一点受光
  ovalFill(ctx, 20, 8, 44, 12, 'rgba(220,200,130,0.18)');
  ctx.restore();
  ctx.strokeStyle = '#211a12';
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(MT.tl[0], MT.tl[1]); ctx.lineTo(MT.tr[0], MT.tr[1]); ctx.lineTo(MT.br[0], MT.br[1]); ctx.lineTo(MT.bl[0], MT.bl[1]);
  ctx.closePath();
  ctx.stroke();

  // 5. 网格线：外框 + 三条纵缝（u=1/3、2/3 贯穿全高）+ 两条横缝（v=rowV[1]、rowV[2]）
  ctx.strokeStyle = BC.lineColor;
  ctx.lineWidth = BC.line;
  ctx.beginPath();
  ctx.moveTo(BC.tl[0], BC.tl[1]); ctx.lineTo(BC.tr[0], BC.tr[1]); ctx.lineTo(BC.br[0], BC.br[1]); ctx.lineTo(BC.bl[0], BC.bl[1]);
  ctx.closePath();
  ctx.stroke();
  ctx.lineWidth = BC.line * 0.82;
  for (i = 1; i < cols; i++) {
    p0 = pt(CU[i], 0); p1 = pt(CU[i], 1);
    seg(ctx, p0[0], p0[1], p1[0], p1[1]);
  }
  for (j = 1; j < rows; j++) {
    p0 = pt(0, BC.rowV[j]); p1 = pt(1, BC.rowV[j]);
    seg(ctx, p0[0], p0[1], p1[0], p1[1]);
  }
  // 外框再压一道浅色细线，增加木牌倒角感
  ctx.strokeStyle = 'rgba(255,250,236,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(BC.tl[0] + 5, BC.tl[1] + 5); ctx.lineTo(BC.tr[0] - 5, BC.tr[1] + 5);
  ctx.stroke();

  // 6. 赭色「赵云」（压在棋盘前缘，略送到前格上）
  var ZY = BC.zhaoyun;
  this.line(ctx, '赵', ZY.dx - ZY.gap / 2, ZY.dy, ZY.size, '#b17f2c', 'center', '#8a5f20', 'kai', 0.05);
  this.line(ctx, '云', ZY.dx + ZY.gap / 2, ZY.dy, ZY.size, '#b17f2c', 'center', '#8a5f20', 'kai', 0.05);

  // 7. 「斗」头顶的金色华盖：梯形伞面 + 顶珠 + 垂下的小流苏（随 t 摆动）。
  //    先画华盖再画「斗」，让墨色竖画压在流苏前面（和原图层次一致）。
  var CN = BC.canopy;
  var cx0 = CN.dx, cy0 = CN.dy, cw = CN.w, ch = CN.h;
  ctx.save();
  ctx.translate(cx0, cy0);
  ctx.rotate(sway * 0.5);
  // 流苏（先画，伞面压住根部）
  ctx.strokeStyle = '#d9a52e';
  ctx.lineWidth = 4;
  for (i = -3; i <= 3; i++) {
    var tx = i * cw * 0.105, tl = CN.tassel * (0.82 + 0.18 * (i & 1 ? 1 : -1)) + Math.sin(t * 2.6 + i * 0.7) * 3;
    ctx.beginPath();
    ctx.moveTo(tx, ch * 0.28);
    ctx.quadraticCurveTo(tx + 2, ch * 0.28 + tl * 0.6, tx + Math.sin(t * 2.2 + i) * 3, ch * 0.28 + tl);
    ctx.stroke();
  }
  ctx.fillStyle = '#f0c245';
  for (i = -3; i <= 3; i++) ovalFill(ctx, i * cw * 0.105 + Math.sin(t * 2.2 + i) * 3, ch * 0.28 + CN.tassel * 0.92, 3.4, 3.4, '#f0c245');
  // 伞面
  ctx.beginPath();
  ctx.moveTo(-cw * 0.50, ch * 0.26);
  ctx.lineTo(-cw * 0.30, -ch * 0.40);
  ctx.quadraticCurveTo(0, -ch * 0.62, cw * 0.30, -ch * 0.40);
  ctx.lineTo(cw * 0.50, ch * 0.26);
  ctx.quadraticCurveTo(0, ch * 0.40, -cw * 0.50, ch * 0.26);
  ctx.closePath();
  var cg = ctx.createLinearGradient(0, -ch * 0.5, 0, ch * 0.4);
  cg.addColorStop(0, '#f6d266');
  cg.addColorStop(0.6, '#e8b23a');
  cg.addColorStop(1, '#c88d26');
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.strokeStyle = '#2a1c10';
  ctx.lineWidth = 5;
  ctx.stroke();
  // 伞骨
  ctx.strokeStyle = 'rgba(90,58,16,0.55)';
  ctx.lineWidth = 2.4;
  seg(ctx, -cw * 0.26, -ch * 0.02, cw * 0.26, -ch * 0.02);
  seg(ctx, 0, -ch * 0.36, 0, ch * 0.26);
  // 顶珠
  circle(ctx, 0, -ch * 0.46, ch * 0.15);
  ctx.fillStyle = '#f7d868';
  ctx.fill();
  ctx.strokeStyle = '#2a1c10';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // 8. 大黑「斗」：手绘四笔（两点 + 横 + 竖），按原图墨迹落笔（x256..341 / y354..482 px）。
  //    字体渲染的「斗」横画太宽、字形太矮，和原图又高又窄的毛笔字对不上，所以直接画笔画。
  var DO = BC.dou;
  ctx.save();
  ctx.translate(DO.dx, DO.dy);
  ctx.rotate(-0.025 + sway * 0.25);
  ctx.strokeStyle = '#1b1613';
  ctx.lineCap = 'round';
  // 上点（斜下重按）
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.moveTo(-31, -53); ctx.quadraticCurveTo(-24, -46, -14, -35);
  ctx.stroke();
  // 下点（贴近横画左端，略平）
  ctx.lineWidth = 13;
  ctx.beginPath();
  ctx.moveTo(-45, -28); ctx.quadraticCurveTo(-38, -26, -30, -30);
  ctx.stroke();
  // 横：左低右高，左端重、右端收
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(-50, -10);
  ctx.quadraticCurveTo(-6, -22, 45, -34);
  ctx.stroke();
  ovalFill(ctx, -48, -10, 10, 9, '#1b1613');
  // 竖：从华盖下一直贯到草席前（略弯）
  ctx.lineWidth = 17;
  ctx.beginPath();
  ctx.moveTo(-7, -79);
  ctx.quadraticCurveTo(-3, 2, 0, 76);
  ctx.stroke();
  // 竖画收笔的圆头重按
  ovalFill(ctx, 0, 76, 10, 10, '#1b1613');
  ctx.restore();

  // 9. 斜插长枪：白杆 + 菱形银枪头 + 红缨（从草席前一直插到棋盘下方）
  var SP = BC.spear;
  var dxs = SP.tx - SP.bx, dys = SP.ty - SP.by, len = Math.sqrt(dxs * dxs + dys * dys);
  var ux = dxs / len, uy = dys / len, nx = -uy, ny = ux;
  // 枪杆：深描边 + 白芯
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 13;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  ctx.strokeStyle = '#f4f0e4';
  ctx.lineWidth = 6.5;
  seg(ctx, SP.bx, SP.by, SP.tx - ux * SP.blade * 0.4, SP.ty - uy * SP.blade * 0.4);
  // 枪尾小帽
  ovalFill(ctx, SP.bx, SP.by, 6, 6, '#1c1611');
  ovalFill(ctx, SP.bx - ux * 3, SP.by - uy * 3, 2.4, 2.4, '#cfc9b8');
  // 红缨：从枪头根部往下飘的两片红
  var tx0 = SP.tx - ux * SP.blade * 0.85, ty0 = SP.ty - uy * SP.blade * 0.85;
  var fl = Math.sin(t * 3.1) * 4;
  ctx.fillStyle = '#c8432f';
  ctx.strokeStyle = '#3a140e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(tx0 + nx * 2, ty0 + ny * 2);
  ctx.quadraticCurveTo(tx0 - nx * 16 + fl, ty0 - ny * 16 + 12, tx0 - nx * 14 + fl * 1.6, ty0 - ny * 14 + 34);
  ctx.quadraticCurveTo(tx0 - nx * 2, ty0 - ny * 2 + 18, tx0 - nx * 2, ty0 - ny * 2 + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tx0 - nx * 2, ty0 - ny * 2);
  ctx.quadraticCurveTo(tx0 - nx * 22 + fl, ty0 - ny * 22 + 8, tx0 - nx * 22 + fl * 1.8, ty0 - ny * 22 + 26);
  ctx.quadraticCurveTo(tx0 - nx * 8, ty0 - ny * 8 + 14, tx0 - nx * 6, ty0 - ny * 6 + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 菱形银枪头
  ctx.beginPath();
  ctx.moveTo(SP.tx, SP.ty);
  ctx.lineTo(SP.tx - ux * SP.blade * 0.5 + nx * SP.bladeW * 0.5, SP.ty - uy * SP.blade * 0.5 + ny * SP.bladeW * 0.5);
  ctx.lineTo(SP.tx - ux * SP.blade, SP.ty - uy * SP.blade);
  ctx.lineTo(SP.tx - ux * SP.blade * 0.5 - nx * SP.bladeW * 0.5, SP.ty - uy * SP.blade * 0.5 - ny * SP.bladeW * 0.5);
  ctx.closePath();
  ctx.fillStyle = '#fbf8ef';
  ctx.fill();
  ctx.strokeStyle = '#1c1611';
  ctx.lineWidth = 4.5;
  ctx.stroke();
  // 枪头中脊线
  ctx.strokeStyle = 'rgba(120,110,96,0.7)';
  ctx.lineWidth = 2;
  seg(ctx, SP.tx - ux * 5, SP.ty - uy * 5, SP.tx - ux * SP.blade * 0.9, SP.ty - uy * SP.blade * 0.9);

  // 10. 前缘两小丛灌木/草，压住棋盘前角，让棋盘"长"在草丛里（画在骑手之前，别挡住骑手的脸）
  bushCluster(ctx, [[-202, 96, 34, 24], [-170, 108, 30, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);
  bushCluster(ctx, [[256, 76, 34, 24], [282, 90, 28, 20]], BC.bushFill, BC.bushLine, BC.bushDark, S);

  // 11. 骑驴斗笠武将（右下，压在棋盘右前角外）
  var RD = BC.rider;
  donkeyRider(ctx, RD.dx, RD.dy, RD.s, t);
  ctx.restore();
};

// ---------- 匹配完成页 ----------
Draw.prototype.match = function (ctx, L, game) {
  var buttons = [], m = game.match, i;
  this.brushTitle(ctx, '匹配完成', W / 2, L.safeTop + 110, 64, RED);
  var oppName = '对手', oppStars = m.oppStars, meStars = game.data.stars;
  // 对手（上半蓝幡）
  this.hangBanner(ctx, 108, 210, 534, 150, '#3f6f96', '#2a4a6a');
  this.avatar(ctx, 500, 244, 84, 'guanyu', null);
  this.line(ctx, game.oppRankName(), 350, 270, 34, '#f2ead8');
  this.dyn(ctx, '胜率 ' + m.oppRate + '%', 350, 318, 24, '#f2ead8');
  // 我（下半红幡）
  this.hangBanner(ctx, 108, 500, 534, 150, '#a8483a', '#6f2018');
  this.avatar(ctx, 160, 534, 84, game.data.avatar, null);
  this.line(ctx, game.rank().name, 360, 560, 34, '#fff2e2');
  this.dyn(ctx, '胜率 ' + game.myRate() + '%', 360, 608, 24, '#fff2e2');
  sword(ctx, W / 2 - 34, 440, 64, 0.7);
  sword(ctx, W / 2 + 34, 440, 64, -0.7);
  this.dyn(ctx, '正在进入战场…', W / 2, L.H - 120, 24, 'rgba(70,58,44,0.7)');
  buttons.push({ x: 0, y: 0, w: W, h: L.H, id: 'skipMatch' });
  return buttons;
};
Draw.prototype.hangBanner = function (ctx, x, y, w, h, fill, edge) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - 22);
  ctx.quadraticCurveTo(x + w * 0.72, y + h + 4, x + w * 0.5, y + h - 14);
  ctx.quadraticCurveTo(x + w * 0.28, y + h + 4, x, y + h - 22);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,220,0.25)';
  ctx.lineWidth = 1.5;
  seg(ctx, x + 10, y + 12, x + w - 10, y + 12);
};

// ---------- 战斗页 ----------
Draw.prototype.battle = function (ctx, L, game, alpha) {
  var bt = game.battle, B0 = bt.boards[0], B1 = bt.boards[1], buttons = [], i;
  // 有覆盖层（暂停/战报/说明/营帐）时，底下的棋盘和按钮只画不响应，避免挡住弹窗按钮
  var ui = game.overlay && game.overlay !== 'intro' ? [] : buttons;
  // 顶部
  this.pauseIcon(ctx, L.pause, ui);
  this.pill(ctx, L.bread.x, L.bread.y, L.bread.w, L.bread.h);
  bread(ctx, L.bread.x + 34, L.bread.y + L.bread.h / 2, 15);
  this.dyn(ctx, String(B0.gold), L.bread.x + 62, L.bread.y + L.bread.h / 2, 26, '#f6ead2', 'left');
  this.line(ctx, bt.map.name, W / 2, L.mapNameY, 40, RED, 'center');
  this.line(ctx, '第' + Math.max(1, B0.wave) + '波', W / 2, L.waveY, 27, INK, 'center');
  this.cheep(ctx, W - 92, L.mapNameY - 8, 30);
  this.staff(ctx, W - 44, L.mapNameY + 30, 30);

  // 棋盘
  this.board(ctx, L, game, ui, alpha);

  // 底部：营 + 5 张征兵卡 + 居中的征兵按钮（和原版视频一致，农/练兵/撤兵收进营帐）
  this.campBtn(ctx, L.camp, ui);
  this.bench(ctx, L, game, ui);
  this.summonBtn(ctx, L.summon, game, ui);

  // 拖拽影子 / 选中提示
  this.hints(ctx, L, game);
  this.ghost(ctx, L, game);
  this.fx(ctx, L, game);
  this.toastAndBanner(ctx, L, game);

  // 覆盖层
  if (game.overlay === 'pause') this.pausePanel(ctx, L, game, buttons);
  else if (game.overlay === 'result') this.resultPanel(ctx, L, game, buttons);
  else if (game.overlay === 'camp') this.campPanel(ctx, L, game, buttons);
  else if (game.overlay === 'help') this.help(ctx, L, game, buttons);
  else if (game.overlay === 'intro') this.intro(ctx, L, game);
  return buttons;
};

Draw.prototype.pauseIcon = function (ctx, p, buttons) {
  circle(ctx, p.x, p.y, p.r);
  ctx.fillStyle = 'rgba(58,50,40,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,226,196,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(p.x - 8, p.y - 10, 6, 20);
  ctx.fillRect(p.x + 2, p.y - 10, 6, 20);
  buttons.push({ x: p.x - p.r - 8, y: p.y - p.r - 8, w: p.r * 2 + 16, h: p.r * 2 + 16, id: 'pause' });
};
Draw.prototype.cheep = function (ctx, x, y, s) {
  ovalFill(ctx, x, y, s * 0.7, s * 0.42, 'rgba(90,78,60,0.5)');
  circle(ctx, x - s * 0.5, y - s * 0.25, s * 0.24);
  ctx.fillStyle = 'rgba(90,78,60,0.5)';
  ctx.fill();
  circle(ctx, x - s * 0.5, y - s * 0.25, s * 0.1);
  ctx.fillStyle = 'rgba(245,236,216,0.85)';
  ctx.fill();
};
Draw.prototype.staff = function (ctx, x, y, s) {
  ctx.strokeStyle = 'rgba(90,78,60,0.5)';
  ctx.lineWidth = 3;
  seg(ctx, x - s * 0.5, y + s * 0.5, x + s * 0.4, y - s * 0.55);
  ctx.beginPath();
  ctx.arc(x + s * 0.42, y - s * 0.52, s * 0.2, 0, TWO_PI);
  ctx.fillStyle = 'rgba(150,110,80,0.5)';
  ctx.fill();
};
Draw.prototype.campBtn = function (ctx, r, buttons) {
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = '#3a332c';
  ctx.fill();
  ctx.strokeStyle = '#1f1b16';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // 木屋顶
  ctx.beginPath();
  ctx.moveTo(r.x + 5, r.y + r.h * 0.26);
  ctx.lineTo(r.x + r.w / 2, r.y + 6);
  ctx.lineTo(r.x + r.w - 5, r.y + r.h * 0.26);
  ctx.closePath();
  ctx.fillStyle = '#7a4a3a';
  ctx.fill();
  ctx.strokeStyle = '#2f2018';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '营', r.x + r.w / 2, r.y + r.h * 0.70, Math.round(r.w * 0.46), '#f2e6cc');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'camp' });
};
Draw.prototype.roundBtn = function (ctx, p, label, buttons, id, enabled, corner) {
  circle(ctx, p.x, p.y, p.r);
  ctx.fillStyle = enabled ? '#3a332c' : '#6b6458';
  ctx.fill();
  ctx.strokeStyle = enabled ? '#1f1b16' : '#4a443a';
  ctx.lineWidth = 3;
  ctx.stroke();
  var size = label.length > 1 ? p.r * 0.62 : p.r * 0.95;
  this.line(ctx, label, p.x, p.y + (label.length > 1 ? 0 : 1), size, enabled ? '#f2e6cc' : '#b8b0a0');
  if (corner) this.dyn(ctx, corner, p.x + p.r * 0.7, p.y - p.r * 0.7, 18, GOLD);
  buttons.push({ x: p.x - p.r - 8, y: p.y - p.r - 8, w: p.r * 2 + 16, h: p.r * 2 + 16, id: id });
};
Draw.prototype.summonBtn = function (ctx, r, game, buttons) {
  var B = game.battle.boards[0], cost = B.summonCost(), can = B.gold >= cost && !game.battle.ended;
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fillStyle = can ? '#9a6a44' : '#7a6a58';
  ctx.fill();
  ctx.strokeStyle = '#2f2318';
  ctx.lineWidth = 3;
  ctx.stroke();
  rr(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 9);
  ctx.strokeStyle = 'rgba(255,235,210,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  this.line(ctx, '征兵', r.x + r.w * 0.36, r.y + r.h * 0.52, 32, '#fff2dc');
  bread(ctx, r.x + r.w * 0.66, r.y + r.h * 0.46, 12);
  this.dyn(ctx, String(cost), r.x + r.w * 0.66 + 22, r.y + r.h * 0.50, 24, '#fff2dc', 'left');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'summon' });
};

Draw.prototype.board = function (ctx, L, game, buttons, alpha) {
  var R = L.board, bt = game.battle, map = bt.map, cols = map.cols, rows = map.rows;
  var i, c, r, cr, z, cell = R.cell, x0 = R.x, y0 = R.y, half = Math.floor(rows / 2);
  var tone = TONES[map.tone] || TONES.green;
  // 外框
  ctx.fillStyle = 'rgba(70,56,40,0.20)';
  ctx.fillRect(x0 - 6, y0 - 6, cell * cols + 12, cell * rows + 12);
  // 左右两条完整的行军道（在棋盘框外，从上贯穿到下）
  ctx.fillStyle = '#cdb99c';
  ctx.fillRect(x0 - R.lane - 4, y0, R.lane + 4, cell * rows);
  ctx.fillRect(x0 + cell * cols, y0, R.lane + 4, cell * rows);
  ctx.strokeStyle = 'rgba(80,64,46,0.35)';
  ctx.lineWidth = 1.5;
  seg(ctx, x0 - R.lane - 4, y0, x0 - R.lane - 4, y0 + cell * rows);
  seg(ctx, x0 + cell * cols + R.lane + 4, y0, x0 + cell * cols + R.lane + 4, y0 + cell * rows);
  // 行军道上的方向箭头（每隔两格一个，铺满整条道）
  this.arrows(ctx, R, 0);
  this.arrows(ctx, R, 1);

  // 格子。上半场（对手）整体更暗；放下单位后格子变白并一直保持。
  var cells0 = bt.boards[0].cells, cells1 = bt.boards[1].cells;
  for (i = 0; i < cols * rows; i++) {
    c = i % cols; r = Math.floor(i / cols);
    cr = { x: x0 + c * cell, y: y0 + r * cell, w: cell, h: cell };
    z = r < half ? cells1[i] : cells0[i];
    if (z === 0) {
      ctx.fillStyle = '#8f7a60';
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(50,40,30,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
      ctx.strokeStyle = 'rgba(60,48,36,0.25)';
      seg(ctx, cr.x + 6, cr.y + cr.h * 0.58, cr.x + cr.w - 6, cr.y + cr.h * 0.58);
    } else if (z === 1) {
      ctx.fillStyle = WASTE;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(70,56,40,0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
      tuft(ctx, cr.x + cr.w * 0.28, cr.y + cr.h * 0.68, cr.h * 0.16, 'rgba(90,72,52,0.35)');
    } else if (z === 3) {
      ctx.fillStyle = '#f6efdd';
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = 'rgba(70,56,40,0.4)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    } else {
      ctx.fillStyle = r < half ? tone.enemy : tone.my;
      ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
      ctx.strokeStyle = tone.edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    }
  }
  // 对手半场再压一层暗色，拉开上下两边的明暗
  ctx.fillStyle = 'rgba(40,26,22,0.13)';
  ctx.fillRect(x0, y0, cell * cols, cell * half);
  // 云梦泽这种没有荒地的地图，用一条直草带做分界
  if (map.straight) this.divider(ctx, R);
  // 外框粗线
  ctx.strokeStyle = '#33281c';
  ctx.lineWidth = 5;
  ctx.strokeRect(x0 - 2, y0 - 2, cell * cols + 4, cell * rows + 4);

  // 点击整块棋盘
  buttons.push({ x: x0, y: y0, w: cell * cols, h: cell * rows, id: 'board', cell: true });

  // 单位（先下后上，避免遮挡）
  this.units(ctx, L, game, 0);
  this.units(ctx, L, game, 1);
  // 敌人
  this.enemies(ctx, L, game, 0, alpha);
  this.enemies(ctx, L, game, 1, alpha);
  // 角落的斗
  this.dou(ctx, R, game, 0);
  this.dou(ctx, R, game, 1);
};

Draw.prototype.arrows = function (ctx, R, side) {
  var x = side === 0 ? R.x - R.lane * 0.5 : R.x + R.w + R.lane * 0.5;
  var s = Math.max(6, R.cell * 0.22), color = 'rgba(170,60,50,0.75)', i, yy;
  var ks = [0.18, 0.42, 0.66, 0.90];
  for (i = 0; i < ks.length; i++) {
    yy = side === 0 ? R.y + R.h * (1 - ks[i]) : R.y + R.h * ks[i];
    ctx.beginPath();
    if (side === 0) {
      ctx.moveTo(x, yy - s);
      ctx.lineTo(x + s * 0.9, yy);
      ctx.lineTo(x - s * 0.9, yy);
    } else {
      ctx.moveTo(x, yy + s);
      ctx.lineTo(x + s * 0.9, yy);
      ctx.lineTo(x - s * 0.9, yy);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
};

Draw.prototype.divider = function (ctx, R) {
  var y = R.y + R.cell * 5, x0 = R.x, x1 = R.x + R.w, i;
  ctx.fillStyle = 'rgba(90,74,54,0.22)';
  ctx.fillRect(x0, y - 7, x1 - x0, 14);
  ctx.strokeStyle = '#5a4a36';
  ctx.lineWidth = 2;
  seg(ctx, x0, y, x1, y);
  // 草和石头
  for (i = 0; i < 11; i++) {
    var gx = x0 + (i + 0.5) * (x1 - x0) / 11;
    if (i % 3 === 0) tuft(ctx, gx, y + 5, R.cell * 0.16, '#6a7a4a');
    else if (i % 3 === 1) {
      circle(ctx, gx, y + 2, R.cell * 0.045);
      ctx.fillStyle = '#8a7a62';
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(90,74,54,0.5)';
      ctx.lineWidth = 1.5;
      seg(ctx, gx - 4, y + 4, gx + 4, y - 2);
    }
  }
};

Draw.prototype.units = function (ctx, L, game, bi) {
  var B = game.battle.boards[bi], R = L.board, cell = R.cell, i, u, cr, cols = B.map.cols;
  for (i = 0; i < B.cellUnit.length; i++) {
    u = B.cellUnit[i];
    if (!u || u.cell !== i) continue;
    cr = this.unitRect(R, u, cols);
    this.unitTile(ctx, cr, u, game, bi);
  }
  if (bi === 0 && game.selected && game.selected.from === 'board') {
    var su = B.cellUnit[game.selected.idx];
    if (su) {
      cr = this.unitRect(R, su, cols);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.strokeRect(cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4);
    }
  }
};

// 单位占的整块矩形：普通单位 1 格；武将宽牌横着 w×ext，竖着 h×ext。
Draw.prototype.unitRect = function (R, u, cols) {
  var base = layout.cellRect(R, u.cell, cols), ext = u.ext || 1;
  if (u.dir === 1) return { x: base.x, y: base.y, w: base.w, h: base.h * ext };
  return { x: base.x, y: base.y, w: base.w * ext, h: base.h };
};

Draw.prototype.unitTile = function (ctx, cr, u, game, bi) {
  var pad = cr.w * 0.05, x = cr.x + pad, y = cr.y + pad, w = cr.w - pad * 2, h = cr.h - pad * 2;
  var pose = game.poseOf ? game.poseOf(bi, u.cell) : null, ox = 0, oy = 0;
  if (pose) { ox = pose.ux * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); oy = pose.uy * Math.min(6, cr.w * 0.07) * Math.sin(pose.t / pose.dur * Math.PI); }
  rr(ctx, x + ox, y + oy, w, h, w * 0.12);
  ctx.fillStyle = '#faf6ea';
  ctx.fill();
  ctx.strokeStyle = u.kind === 'hero' ? GOLD : 'rgba(50,40,28,0.5)';
  ctx.lineWidth = u.kind === 'hero' ? 3 : 1.5;
  ctx.stroke();
  if (u.kind === 'hero') {
    // 武将是一张宽牌：名字横着写在牌上（竖着合成时竖着写）
    var hero = cfg.units.HEROES[u.hero], n = hero.name.length, k, fs;
    ctx.strokeStyle = 'rgba(217,166,60,0.5)';
    ctx.lineWidth = 1.2;
    rr(ctx, x + 4 + ox, y + 4 + oy, w - 8, h - 8, w * 0.08);
    ctx.stroke();
    if (u.dir === 1) {
      fs = Math.round(Math.min(w * 0.66, h / n * 0.72));
      for (k = 0; k < n; k++) {
        this.line(ctx, hero.name.charAt(k), x + w / 2 + ox, y + h * 0.5 - (n - 1) * fs * 0.55 + k * fs * 1.1 + oy, fs, '#2a3f8a');
      }
    } else {
      fs = Math.round(Math.min(h * 0.5, w / n * 0.66));
      for (k = 0; k < n; k++) {
        this.line(ctx, hero.name.charAt(k), x + w * (k + 0.5) / n + ox, y + h * 0.5 + oy, fs, '#2a3f8a');
      }
    }
  } else if (u.kind === 'char') {
    this.line(ctx, u.ch, x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.62), INK);
  } else if (u.kind === 'troop') {
    this.line(ctx, cfg.units.TROOPS[u.type].char, x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.62), INK);
  } else if (u.kind === 'farmer') {
    this.line(ctx, '农', x + w / 2 + ox, y + h * 0.46 + oy, Math.round(h * 0.55), '#6a5a3a');
  }
  // 等级小标
  if (u.kind !== 'farmer') this.dyn(ctx, String(u.level), x + w - 9 + ox, y + 11 + oy, Math.round(cr.w * 0.2), INK2, 'center');
};

Draw.prototype.enemies = function (ctx, L, game, bi, alpha) {
  var B = game.battle.boards[bi], R = L.board, map = game.battle.map, list = B.enemies, i, e, prev;
  for (i = 0; i < list.length; i++) {
    e = list[i];
    if (e.hp <= 0 || e.gone) continue;
    prev = game.prevOf ? game.prevOf(bi, e.id) : null;
    var x = layout.px(R, e.x), y = layout.py(R, e.y);
    if (prev) { x = layout.px(R, prev.x) + (x - layout.px(R, prev.x)) * alpha; y = layout.py(R, prev.y) + (y - layout.py(R, prev.y)) * alpha; }
    var s = R.cell * (e.boss ? 0.5 : 0.34);
    // 墨团
    ovalFill(ctx, x, y + s * 0.15, s * 0.8, s * 0.55, e.boss ? 'rgba(120,40,30,0.9)' : 'rgba(60,50,40,0.9)');
    this.line(ctx, e.boss ? '将' : (map.enemyChar || '贼'), x, y + s * 0.08, Math.round(s * 1.25), '#f6ead2');
    if (e.name) this.dyn(ctx, e.name, bi === 1 ? x - s * 0.9 : x, y - s * 0.9, Math.round(s * 0.5), '#7a2a20', bi === 1 ? 'right' : 'center');
    // 血条
    var hpw = s * 1.8, hh = Math.max(3, s * 0.14);
    rr(ctx, x - hpw / 2, y - s * 0.62, hpw, hh, hh / 2);
    ctx.fillStyle = 'rgba(40,30,25,0.6)';
    ctx.fill();
    rr(ctx, x - hpw / 2, y - s * 0.62, Math.max(1, hpw * e.hp / e.maxHp), hh, hh / 2);
    ctx.fillStyle = '#c0392b';
    ctx.fill();
    if (e.stun > 0) this.dyn(ctx, '晕', x + s * 0.9, y - s * 0.3, Math.round(s * 0.6), '#3a6ea8');
    if (e.burn > 0) this.dyn(ctx, '火', x - s * 0.9, y - s * 0.3, Math.round(s * 0.6), '#d06a20');
  }
};

Draw.prototype.dou = function (ctx, R, game, bi) {
  var B = game.battle.boards[bi], map = game.battle.map, p = map.dou[bi];
  var x = layout.px(R, p[0]), y = layout.py(R, p[1]);
  var s = R.cell * 0.44;
  // 底座
  ovalFill(ctx, x, y + s * 0.45, s * 0.7, s * 0.26, 'rgba(60,48,36,0.3)');
  this.line(ctx, '斗', x, y, Math.round(s * 1.15), '#2f241a');
  // 心（红果）：两排，每排 5 颗，一共 10 颗；掉心时从下排最右边开始变暗
  var full = cfg.eco.maxHearts || 10, per = 5, i, row, col, hx, hy;
  var r = Math.max(2.4, R.cell * 0.056), gapX = R.cell * 0.115, gapY = R.cell * 0.12;
  var cx0 = x + (bi === 1 ? -0.06 : 0.07) * R.cell;
  for (i = 0; i < full; i++) {
    row = Math.floor(i / per); col = i % per;
    hx = cx0 - (per - 1) * gapX / 2 + col * gapX;
    hy = y - s * 1.02 - (1 - row) * gapY;
    if (i < B.hearts) berry(ctx, hx, hy, r);
    else {
      circle(ctx, hx, hy, r * 0.8);
      ctx.fillStyle = 'rgba(80,70,60,0.22)';
      ctx.fill();
    }
  }
};

Draw.prototype.bench = function (ctx, L, game, buttons) {
  var B = game.battle.boards[0], i, r, it, card;
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    rr(ctx, r.x, r.y, r.w, r.h, 8);
    ctx.fillStyle = '#f6efdd';
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,56,40,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    it = B.bench[i];
    if (it) {
      this.cardFace(ctx, r, it, game);
      if (game.selected && game.selected.from === 'bench' && game.selected.idx === i) {
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 3;
        rr(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
        ctx.stroke();
      }
    }
    buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'bench:' + i });
  }
};

Draw.prototype.cardFace = function (ctx, r, it, game) {
  var cx = r.x + r.w / 2, cy = r.y + r.h / 2, hero;
  if (it.kind === 'shovel') {
    this.shovelIcon(ctx, cx, cy - 2, r.w * 0.5);
    this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
    return;
  }
  if (it.kind === 'hero') {
    hero = cfg.units.HEROES[it.hero];
    this.line(ctx, hero.name, cx, cy - 2, Math.round(r.h * (hero.name.length > 2 ? 0.32 : 0.42)), '#2a3f8a');
    this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
    return;
  }
  var ch = it.kind === 'char' ? it.ch : cfg.units.TROOPS[it.type].char;
  this.line(ctx, ch, cx, cy - 2, Math.round(r.h * 0.6), it.kind === 'char' ? '#8a2a20' : INK);
  this.dyn(ctx, String(it.level), r.x + r.w - 9, r.y + 12, Math.round(r.h * 0.2), INK2);
  if (it.kind === 'char' && game) {
    var mates = game.partners(it.ch), i;
    for (i = 0; i < Math.min(3, mates.length); i++) {
      circle(ctx, r.x + 10 + i * 10, r.y + r.h - 10, 3);
      ctx.fillStyle = 'rgba(180,60,50,0.5)';
      ctx.fill();
    }
  }
};
Draw.prototype.shovelIcon = function (ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.5);
  ctx.strokeStyle = '#7a5a2a';
  ctx.lineWidth = s * 0.12;
  seg(ctx, 0, -s * 0.55, 0, s * 0.12);
  ctx.beginPath();
  ctx.moveTo(-s * 0.28, s * 0.05);
  ctx.lineTo(s * 0.28, s * 0.05);
  ctx.lineTo(s * 0.16, s * 0.55);
  ctx.lineTo(-s * 0.16, s * 0.55);
  ctx.closePath();
  ctx.fillStyle = '#b8b0a0';
  ctx.fill();
  ctx.strokeStyle = '#5a5248';
  ctx.lineWidth = s * 0.08;
  ctx.stroke();
  ctx.restore();
};

Draw.prototype.hints = function (ctx, L, game) {
  var pick = game.pickCur, t, c, cr, B = game.battle.boards[0], cols = B.map.cols;
  if (!pick || game.battle.ended) return;
  t = game.hintsFor(pick);
  if (!t) return;
  for (c in t.soft) {
    cr = layout.cellRect(L.board, +c, cols);
    ctx.strokeStyle = 'rgba(90,150,110,0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6);
  }
  for (c in t.gold) {
    cr = layout.cellRect(L.board, +c, cols);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 4;
    ctx.strokeRect(cr.x + 3, cr.y + 3, cr.w - 6, cr.h - 6);
  }
  for (c in t.back) {
    var r = L.hand[+c];
    ctx.strokeStyle = 'rgba(90,150,110,0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6);
  }
};

Draw.prototype.ghost = function (ctx, L, game) {
  var d = game.drag;
  if (!d || !d.moved) return;
  var it = d.from === 'board' ? game.battle.boards[0].cellUnit[d.idx] : game.battle.boards[0].bench[d.idx];
  if (!it) return;
  var ext = it.ext || 1, cw = 84, ch = 104, w = it.dir === 1 ? cw : cw * ext, h = it.dir === 1 ? ch * ext : ch;
  var r = { x: d.x - w / 2, y: d.y - h / 2, w: w, h: h };
  ctx.save();
  ctx.globalAlpha = 0.88;
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = '#faf6ea';
  ctx.fill();
  ctx.strokeStyle = it.kind === 'hero' ? GOLD : WOOD2;
  ctx.lineWidth = 3;
  ctx.stroke();
  this.cardFace(ctx, r, it, game);
  ctx.restore();
};

// 战斗特效
Draw.prototype.fx = function (ctx, L, game) {
  var fx = game.fx, i, f, b, alpha, R = L.board, x1, y1, x2, y2;
  for (i = 0; i < fx.length; i++) {
    f = fx[i];
    alpha = 1 - f.t / f.dur;
    if (alpha <= 0) continue;
    x1 = f.x1 !== undefined ? layout.px(R, f.x1) : 0;
    y1 = f.y1 !== undefined ? layout.py(R, f.y1) : 0;
    x2 = f.x2 !== undefined ? layout.px(R, f.x2) : 0;
    y2 = f.y2 !== undefined ? layout.py(R, f.y2) : 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (f.k === 'thrust') {
      ctx.strokeStyle = '#3a3a42';
      ctx.lineWidth = 4;
      var t = 1 - alpha, ex = x1 + (x2 - x1) * Math.min(1, t * 1.8), ey = y1 + (y2 - y1) * Math.min(1, t * 1.8);
      seg(ctx, x1, y1, ex, ey);
      ctx.fillStyle = 'rgba(240,230,200,0.8)';
      circle(ctx, ex, ey, 4);
      ctx.fill();
    } else if (f.k === 'proj') {
      var px2 = x1 + (x2 - x1) * (1 - alpha), py2 = y1 + (y2 - y1) * (1 - alpha);
      ctx.strokeStyle = '#4a3a2a';
      ctx.lineWidth = 3;
      seg(ctx, px2 - (x2 - x1) * 0.06, py2 - (y2 - y1) * 0.06, px2, py2);
      ctx.fillStyle = '#2f2a25';
      circle(ctx, px2, py2, 3.2);
      ctx.fill();
    } else if (f.k === 'slash') {
      ctx.strokeStyle = 'rgba(200,60,40,0.8)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x2, y2, R.cell * 0.32 * (1 - alpha * 0.4), -0.8, 1.4);
      ctx.stroke();
    } else if (f.k === 'spark') {
      var k, a2, rr2;
      ctx.strokeStyle = f.color || 'rgba(240,220,160,0.9)';
      ctx.lineWidth = 2.5;
      for (k = 0; k < 4; k++) {
        a2 = k * Math.PI / 2 + 0.4;
        rr2 = R.cell * 0.2 * (1 - alpha);
        seg(ctx, x2, y2, x2 + Math.cos(a2) * rr2, y2 + Math.sin(a2) * rr2);
      }
    } else if (f.k === 'ring') {
      var cr = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS) : null;
      var cx = cr ? cr.x + cr.w / 2 : x2, cy = cr ? cr.y + cr.h / 2 : y2;
      ctx.strokeStyle = f.color || GOLD;
      ctx.lineWidth = 3;
      circle(ctx, cx, cy, (cr ? cr.w : R.cell) * 0.55 * (0.5 + (1 - alpha)));
      ctx.stroke();
    } else if (f.k === 'text') {
      var tx = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).x + R.cell / 2 : x2, ty = f.c !== undefined ? layout.cellRect(R, f.c, layout.COLS).y : y2;
      this.dyn(ctx, f.text, tx, ty - 24 * (1 - alpha), f.size || 22, f.color || GOLD);
    } else if (f.k === 'dmg') {
      this.dyn(ctx, String(f.n), x2 + (f.seed || 0) * 12, y2 - 18 * (1 - alpha), f.size || 18, f.boss ? '#8a2a20' : '#4a3a2a');
    } else if (f.k === 'area') {
      ctx.fillStyle = f.color || 'rgba(200,150,50,0.2)';
      circle(ctx, x2, y2, R.cell * 1.4 * (0.6 + (1 - alpha) * 0.6));
      ctx.fill();
    } else if (f.k === 'adou') {
      ctx.fillStyle = 'rgba(180,50,40,' + (alpha * 0.35) + ')';
      ctx.fillRect(0, 0, W, L.H);
    }
    ctx.restore();
  }
};

Draw.prototype.toastAndBanner = function (ctx, L, game) {
  if (game.toastMsg && game.time < game.toastAt) {
    var tw = Math.min(W - 80, game.toastMsg.length * 24 + 48);
    rr(ctx, W / 2 - tw / 2, L.board.y + L.board.h * 0.42, tw, 58, 29);
    ctx.fillStyle = 'rgba(40,34,28,0.82)';
    ctx.fill();
    this.line(ctx, game.toastMsg, W / 2, L.board.y + L.board.h * 0.42 + 29, 24, '#f6ead2');
  }
  if (game.banner && game.time < game.bannerAt) {
    this.brushTitle(ctx, game.banner, W / 2, L.board.y + L.board.h * 0.3, 52, '#f0d48a');
  }
};

// 覆盖层
Draw.prototype.dim = function (ctx, L) {
  ctx.fillStyle = 'rgba(30,26,22,0.55)';
  ctx.fillRect(0, 0, W, L.H);
};
Draw.prototype.pausePanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 110, y: L.H * 0.24, w: 530, h: 500 };
  this.woodPanel(ctx, r, '暂停');
  var bw = 380, bh = 70, x = W / 2 - bw / 2, y = r.y + 70;
  this.btn(ctx, { x: x, y: y, w: bw, h: bh }, '继续游戏', 'wood', buttons, 'resume');
  this.btn(ctx, { x: x, y: y + 92, w: bw, h: bh }, '玩法说明', 'plain', buttons, 'help');
  this.btn(ctx, { x: x, y: y + 184, w: bw, h: bh }, '重新开始', 'plain', buttons, 'restart');
  this.btn(ctx, { x: x, y: y + 276, w: bw, h: bh }, '回到主页', 'plain', buttons, 'home');
  if (game.toastMsg && game.time < game.toastAt) this.line(ctx, game.toastMsg, W / 2, r.y + r.h - 34, 20, INK2);
};
Draw.prototype.resultPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 96, y: L.H * 0.18, w: 558, h: 720 }, res = game.result, reward = res.metaReward || {};
  this.woodPanel(ctx, r, '战报');
  this.brushTitle(ctx, res.winner === 0 ? '胜利' : res.winner === -1 ? '平局' : '败北', W / 2, r.y + 110, 92, res.winner === 0 ? '#b8862a' : '#8a3a30');
  this.line(ctx, '打到第 ' + (game.battle.boards[0].wave) + ' 波', W / 2, r.y + 190, 30, INK);
  this.line(ctx, '击杀 ' + game.battle.boards[0].kills + ' · 征兵 ' + game.battle.boards[0].summons + ' 次', W / 2, r.y + 236, 24, INK2);
  coin(ctx, W / 2 - 92, r.y + 300, 18);
  this.dyn(ctx, '+' + (reward.coins || 0), W / 2 - 60, r.y + 300, 30, '#8a6a20', 'left');
  star(ctx, W / 2 + 52, r.y + 300, 18, GOLD);
  this.dyn(ctx, '+' + (reward.stars || 0), W / 2 + 80, r.y + 300, 30, '#8a6a20', 'left');
  var drops = reward.drops || [];
  if (drops.length) {
    var d = cfg.units.WEAPONS[drops[0].d];
    this.line(ctx, '获得武器：' + (d ? d.name : '') + '（' + metaCfg.QUALITIES[drops[0].q].name + '）', W / 2, r.y + 360, 24, INK);
  }
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 430, w: 380, h: 76 }, '再来一局', 'wood', buttons, 'restart');
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 524, w: 380, h: 76 }, '回到主页', 'plain', buttons, 'home');
};
Draw.prototype.campPanel = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 70, y: L.H * 0.16, w: 610, h: 620 }, B = game.battle.boards[0];
  var sel = game.selected && game.selected.from === 'board' ? game.battle.boards[0].cellUnit[game.selected.idx] : null;
  this.woodPanel(ctx, r, '营帐');
  this.line(ctx, '当前第 ' + B.wave + ' 波', W / 2, r.y + 66, 32, INK);
  this.line(ctx, '馒头 ' + B.gold + ' · 征兵价 ' + B.summonCost(), W / 2, r.y + 112, 24, INK2);
  this.line(ctx, '阿斗的心 ' + B.hearts + '/' + cfg.eco.maxHearts, W / 2, r.y + 152, 24, INK2);
  this.line(ctx, '练兵次数 ' + B.trainLeft, W / 2, r.y + 192, 24, INK2);
  this.btn(ctx, { x: W / 2 - 250, y: r.y + 232, w: 230, h: 72 }, '农 · ' + cfg.eco.farmerCost, 'plain', buttons, 'campFarm', 22);
  this.btn(ctx, { x: W / 2 + 20, y: r.y + 232, w: 230, h: 72 }, '练兵 ×' + B.trainLeft, 'plain', buttons, 'campTrain', 22);
  this.btn(ctx, { x: W / 2 - 250, y: r.y + 318, w: 230, h: 72 }, sel ? '撤兵' : '撤兵（先选单位）', 'plain', buttons, 'campSell', 18);
  this.btn(ctx, { x: W / 2 + 20, y: r.y + 318, w: 230, h: 72 }, '继续', 'wood', buttons, 'closeCamp', 22);
  this.line(ctx, '技巧：漏怪也能赢，只要比对手晚倒', W / 2, r.y + 424, 20, INK3);
  this.btn(ctx, { x: W / 2 - 160, y: r.y + 464, w: 320, h: 62 }, '认输回主页', 'plain', buttons, 'home', 20);
};
Draw.prototype.help = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 60, y: L.safeTop + 60, w: 630, h: Math.min(L.H - 160, 980) };
  this.woodPanel(ctx, r, '玩法说明');
  var lines = [
    '1. 点【征兵】花馒头抽卡：刀、弓、枪、骑、名字字、铲子。',
    '2. 把卡拖到自己的下半场。两个相同的兵、同级，叠在一起升一级。',
    '3. 名字字按顺序横着或竖着挨在一起，会合成武将（例如 马+超 = 马超）。',
    '4. 武将是一张宽牌：两字名占 2 格，三字名占 3 格，自动按专属武器出手。',
    '5. 敌人沿左右两条框外行军道走向阿斗，走到就扣一颗心；10 颗心掉光就输。',
    '6. 你只要比对手晚倒就行；阿斗挨打会补馒头（卖血经济）。',
    '7. 铲子挖荒地；农、练兵、撤兵都在左边的【营】里。'
  ];
  var y = r.y + 70, i;
  for (i = 0; i < lines.length; i++) {
    this.t(ctx, lines[i], r.x + 34, y + i * 56, 23, INK);
  }
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, game.screen === 'battle' ? '回到游戏' : '知道了', 'wood', buttons, game.screen === 'battle' ? 'closeHelpBattle' : 'closeHelp');
};

Draw.prototype.intro = function (ctx, L, game) {
  // 开局两个"斗"从中间走向各自角落（纯表现）
  var p = Math.min(1, game.introT / 1400);
  var cx = W / 2, cy = L.board.y + L.board.h / 2;
  var x0 = cx, y0 = cy;
  var x1 = L.board.x - L.board.lane * 0.5, y1 = L.board.y + L.board.cell * 0.4;
  var x2 = L.board.x + L.board.w + L.board.lane * 0.5, y2 = L.board.y + L.board.h - L.board.cell * 0.4;
  this.line(ctx, '斗', x0 + (x1 - x0) * p, y0 + (y1 - y0) * p, 40, '#2f241a');
  this.line(ctx, '斗', x0 + (x2 - x0) * p, y0 + (y2 - y0) * p, 40, '#2f241a');
  if (p > 0.5 && p < 0.9) this.line(ctx, '护驾！护驾！', x0 + (x1 - x0) * p + 70, y0 + (y1 - y0) * p - 24, 20, INK2);
};

// ---------- 武器装备页 ----------
Draw.prototype.weapons = function (ctx, L, game) {
  var buttons = [], d = game.data, i, list = game.weaponList(), page = game.metaPage || 0;
  this.background(ctx, L, 'green');
  // 头部
  this.backArrow(ctx, L.page.back, buttons);
  this.line(ctx, '武器装备', W / 2, L.page.titleY, 40, '#3a2e20');
  coin(ctx, L.page.coins.x + 26, L.page.coins.y + 21, 15);
  this.dyn(ctx, String(d.coins), L.page.coins.x + 50, L.page.coins.y + 21, 24, '#3a2e20', 'left');
  // 武器格
  var per = 30, pageCount = Math.max(1, Math.ceil(list.length / per));
  if (page >= pageCount) page = pageCount - 1;
  var start = page * per, slotW = 132, slotH = 92, gapX = 8, gapY = 8;
  var gx = (W - (slotW * 5 + gapX * 4)) / 2, gy = L.safeTop + 104;
  var shown = Math.min(per, list.length - start), rows = Math.max(1, Math.ceil(shown / 5));
  for (i = 0; i < shown; i++) {
    var idx = start + i;
    var wx = gx + (i % 5) * (slotW + gapX), wy = gy + Math.floor(i / 5) * (slotH + gapY);
    this.weaponCard(ctx, { x: wx, y: wy, w: slotW, h: slotH }, list[idx], buttons, idx);
  }
  // 分页 + 一键回收（紧跟在最后一排武器下面，不按固定 6 排留空）
  var pgY = gy + rows * (slotH + gapY) + 10;
  this.btn(ctx, { x: W / 2 - 212, y: pgY, w: 56, h: 48 }, '‹', 'dark', buttons, 'pagePrev', 30);
  this.dyn(ctx, (page + 1) + '/' + pageCount, W / 2 - 52, pgY + 24, 24, '#3a2e20');
  this.btn(ctx, { x: W / 2 + 40, y: pgY, w: 56, h: 48 }, '›', 'dark', buttons, 'pageNext', 30);
  this.btn(ctx, { x: W - 196, y: pgY, w: 164, h: 48 }, '一键回收', 'gold', buttons, 'recycle', 22);
  // 我的武将
  var hy = pgY + 76;
  this.line(ctx, '我的武将', W / 2, hy + 10, 34, '#3a2e20');
  var hw = 172, hh = 72, hgx = (W - (hw * 4 + 8 * 3)) / 2, hgy = hy + 38;
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) {
    var hid = cfg.units.HERO_ORDER[i];
    var hxx = hgx + (i % 4) * (hw + 8), hyy = hgy + Math.floor(i / 4) * (hh + 8);
    this.heroCard(ctx, { x: hxx, y: hyy, w: hw, h: hh }, hid, game, buttons);
  }
  var footY = hgy + 4 * (hh + 8) + 24;
  if (footY < L.H - 40) this.dyn(ctx, '打对局会掉落更多武器，重复的可以一键回收', W / 2, footY, 17, 'rgba(80,68,52,0.6)');
  if (game.overlay === 'newWeapons') this.newWeapons(ctx, L, game, buttons);
  else if (game.overlay === 'detail') this.weaponDetail(ctx, L, game, buttons);
  else if (game.overlay === 'heroDetail') this.heroDetail(ctx, L, game, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
};
Draw.prototype.backArrow = function (ctx, r, buttons) {
  ctx.strokeStyle = '#3a2e20';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(r.x + r.w * 0.7, r.y + 12);
  ctx.lineTo(r.x + r.w * 0.25, r.y + r.h / 2);
  ctx.lineTo(r.x + r.w * 0.7, r.y + r.h - 12);
  ctx.stroke();
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'back' });
};
Draw.prototype.weaponCard = function (ctx, r, inst, buttons, idx) {
  var q = metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white, def = cfg.units.WEAPONS[inst.d];
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = '#f4ecd9';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = q.color;
  ctx.stroke();
  rr(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 4);
  ctx.strokeStyle = 'rgba(60,48,34,0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  var name = def ? def.name : '';
  var fs = name.length >= 5 ? 17 : name.length === 4 ? 19 : 22;
  this.line(ctx, name, r.x + r.w / 2, r.y + r.h / 2, fs, '#2f2a25');
  // 品质角标
  circle(ctx, r.x + r.w - 16, r.y + 14, 11);
  ctx.fillStyle = q.color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,32,24,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  this.dyn(ctx, q.name, r.x + r.w - 16, r.y + 14, 14, '#2f2a25');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'w:' + idx });
};
Draw.prototype.heroCard = function (ctx, r, hid, game, buttons) {
  var h = cfg.units.HEROES[hid], unlocked = !!game.data.heroUnlocked[hid];
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = unlocked ? '#f4ecd9' : '#b8b2a4';
  ctx.fill();
  ctx.strokeStyle = unlocked ? '#6a5a44' : '#7a7466';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, h.name, r.x + r.w / 2, r.y + 20, 22, unlocked ? '#2f2a25' : '#6a6458');
  var wname = unlocked ? cfg.units.WEAPONS[h.weapon].name :
    hid === 'diaochan' ? '碎片 6/9' :
    hid === 'mazhong' ? '头像解锁' : '随机武器';
  this.line(ctx, wname, r.x + r.w / 2, r.y + 46, 14, unlocked ? INK2 : '#6a6458');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: 'hero:' + hid });
};
Draw.prototype.newWeapons = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var r = { x: 66, y: L.H * 0.18, w: 618, h: 700 }, ids = game.data.newWeapons.slice(0, 12), i;
  this.woodPanel(ctx, r, '新武器');
  for (i = 0; i < ids.length; i++) {
    var inst = game.data.weapons[ids[i]], def = inst ? cfg.units.WEAPONS[inst.d] : null;
    if (!def) continue;
    var q = metaCfg.QUALITIES[inst.q] || metaCfg.QUALITIES.white;
    var x = r.x + 40 + (i % 4) * 138, y = r.y + 80 + Math.floor(i / 4) * 128;
    rr(ctx, x, y, 126, 112, 6);
    ctx.fillStyle = '#f4ecd9';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = q.color;
    ctx.stroke();
    this.line(ctx, def.name, x + 63, y + 40, def.name.length >= 5 ? 17 : 21, '#2f2a25');
    this.line(ctx, '攻击 ' + (def.atk + Math.max(0, metaCfg.QUALITY_ORDER.indexOf(inst.q))), x + 63, y + 76, 15, INK2);
    circle(ctx, x + 108, y + 18, 11);
    ctx.fillStyle = q.color;
    ctx.fill();
    this.dyn(ctx, q.name, x + 108, y + 18, 14, '#2f2a25');
  }
  if (!ids.length) this.line(ctx, '没有新武器', W / 2, r.y + 120, 24, INK2);
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, '收下', 'gold', buttons, 'acceptNewWeapons');
};

Draw.prototype.weaponDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var idx = game.metaSel || 0, list = game.weaponList(), inst = list[idx], def = inst ? cfg.units.WEAPONS[inst.d] : null;
  if (!def) { game.overlay = null; return; }
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 }, q = metaCfg.QUALITIES[inst.q];
  this.woodPanel(ctx, r, null);
  this.line(ctx, def.name, W / 2, r.y + 60, 40, '#8a3a28');
  this.para(ctx, def.desc, r.x + 40, r.y + 100, r.w - 80, 22, INK, 32);
  this.line(ctx, '品质：', r.x + 46, r.y + 300, 22, INK2);
  var i, segW = 54, sx = r.x + 130;
  for (i = 0; i < 5; i++) {
    ctx.fillStyle = metaCfg.QUALITY_ORDER[i] ? metaCfg.QUALITIES[metaCfg.QUALITY_ORDER[i]].color : '#ccc';
    ctx.fillRect(sx + i * segW, r.y + 288, segW, 22);
    ctx.strokeStyle = 'rgba(60,48,34,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx + i * segW, r.y + 288, segW, 22);
  }
  ctx.fillStyle = '#2f2a25';
  ctx.beginPath();
  var qx = sx + metaCfg.QUALITY_ORDER.indexOf(inst.q) * segW + segW;
  ctx.moveTo(qx, r.y + 286);
  ctx.lineTo(qx - 8, r.y + 318);
  ctx.lineTo(qx + 8, r.y + 318);
  ctx.closePath();
  ctx.fill();
  this.line(ctx, '攻击力：' + (def.atk + Math.max(0, metaCfg.QUALITY_ORDER.indexOf(inst.q))), W / 2, r.y + 360, 26, INK);
  var owner = '';
  for (i = 0; i < cfg.units.HERO_ORDER.length; i++) if (cfg.units.HEROES[cfg.units.HERO_ORDER[i]].weapon === inst.d) { owner = cfg.units.HEROES[cfg.units.HERO_ORDER[i]].name; break; }
  this.line(ctx, '专属：' + owner, W / 2, r.y + 404, 22, INK2);
  if (game.weaponEquippedTo(inst.id)) this.line(ctx, '已装备', W / 2, r.y + 444, 20, GREEN);
  this.btn(ctx, { x: W / 2 - 190, y: r.y + 480, w: 380, h: 72 }, '装备', 'wood', buttons, 'equip');
  this.btn(ctx, { x: W / 2 - 90, y: r.y + 560, w: 180, h: 44 }, '关闭', 'plain', buttons, 'closeDetail', 20);
};

// ---------- 排行榜 ----------
Draw.prototype.heroDetail = function (ctx, L, game, buttons) {
  this.dim(ctx, L);
  var hid = game.metaHero || cfg.units.HERO_ORDER[0], h = cfg.units.HEROES[hid];
  var w = cfg.units.WEAPONS[h.weapon], unlocked = !!game.data.heroUnlocked[hid];
  var r = { x: 80, y: L.H * 0.2, w: 590, h: 620 };
  this.woodPanel(ctx, r, null);
  this.line(ctx, h.name, W / 2, r.y + 60, 42, '#8a3a28');
  this.line(ctx, unlocked ? '专属武器：' + w.name : (hid === 'mazhong' ? '头像解锁' : '尚未解锁'), W / 2, r.y + 112, 22, INK2);
  if (unlocked) {
    this.para(ctx, w.desc, r.x + 40, r.y + 150, r.w - 80, 22, INK, 32);
    this.line(ctx, '攻击力：' + w.atk + '（品质每高一档 +1）', W / 2, r.y + 290, 24, INK);
    this.line(ctx, '攻击方式：' + (h.attack === 'line' ? '直线穿透' : '单体') + ' · 射程 ' + (h.range / 1000) + ' 格', W / 2, r.y + 336, 22, INK2);
    this.line(ctx, '技能：每攻击 ' + w.skill.every + ' 次触发一次', W / 2, r.y + 382, 22, INK2);
    this.btn(ctx, { x: W / 2 - 190, y: r.y + 440, w: 380, h: 72 }, '装备最好的武器', 'wood', buttons, 'equipHeroWeapon');
  } else {
    this.para(ctx, hid === 'mazhong' ? '按原版，马忠需要通过头像解锁。' : '隐藏武将：星级达到“大帝”后解锁。', r.x + 40, r.y + 180, r.w - 80, 24, INK, 36);
  }
  this.btn(ctx, { x: W / 2 - 90, y: r.y + 540, w: 180, h: 44 }, '关闭', 'plain', buttons, 'closeHeroDetail', 20);
};

Draw.prototype.rank = function (ctx, L, game) {
  var buttons = [], d = game.data, tab = game.rankTab || 'total', rows, i;
  this.background(ctx, L, 'paper');
  // 木质牌坊
  var r = { x: 56, y: L.safeTop + 40, w: 638, h: L.H - L.safeTop - 120 };
  this.woodPanel(ctx, r, null);
  this.line(ctx, '排行榜', W / 2, r.y + 52, 40, '#3a2a18');
  // 标签
  this.tab(ctx, { x: r.x + 40, y: r.y + 86, w: 160, h: 50 }, '省榜', tab === 'province', buttons, 'tab:province');
  this.tab(ctx, { x: W / 2 - 80, y: r.y + 86, w: 160, h: 50 }, '总榜', tab === 'total', buttons, 'tab:total');
  this.tab(ctx, { x: r.x + r.w - 200, y: r.y + 86, w: 160, h: 50 }, '俸禄', tab === 'salary', buttons, 'tab:salary');
  if (tab === 'salary') {
    this.salaryView(ctx, L, game, r, buttons);
  } else {
    rows = game.leaderRows(tab);
    var ry = r.y + 160, rh = 62;
    for (i = 0; i < rows.length && i < 6; i++) {
      this.rankRow(ctx, { x: r.x + 28, y: ry + i * (rh + 8), w: r.w - 56, h: rh }, rows[i], i + 1, buttons);
    }
    // 我的名次
    var me = game.myRankRow(tab);
    if (me) this.rankRow(ctx, { x: r.x + 28, y: r.y + r.h - 92, w: r.w - 56, h: 62 }, me, me.place, buttons, true);
    this.dyn(ctx, '离线模拟榜单 · 仅作展示', W / 2, r.y + r.h - 26, 16, 'rgba(80,68,52,0.55)');
  }
  this.backArrow(ctx, L.page.back, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
};
Draw.prototype.tab = function (ctx, r, label, active, buttons, id) {
  rr(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fillStyle = active ? '#3a332c' : '#b8a888';
  ctx.fill();
  ctx.strokeStyle = '#4a3a26';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, label, r.x + r.w / 2, r.y + r.h / 2, 24, active ? '#f6ead2' : '#2f2a25');
  buttons.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: id });
};
Draw.prototype.rankRow = function (ctx, r, row, place, buttons, me) {
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = me ? '#e8c99a' : place <= 3 ? '#f0d6ae' : '#cfc6b2';
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,48,34,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (place <= 3) {
    circle(ctx, r.x + 30, r.y + r.h / 2, 16);
    ctx.fillStyle = place === 1 ? '#e8b53e' : place === 2 ? '#c8c8c8' : '#c88a50';
    ctx.fill();
  }
  this.dyn(ctx, String(place), r.x + 30, r.y + r.h / 2, 20, '#3a2a18');
  this.avatar(ctx, r.x + 52, r.y + 8, r.h - 16, 'zhaoyun', null);
  this.line(ctx, row.name, r.x + 118, r.y + r.h / 2 - 10, 22, '#2f2a25', 'left');
  this.line(ctx, row.province, r.x + 118, r.y + r.h / 2 + 16, 16, '#6b5f52', 'left');
  this.line(ctx, row.rankName, r.x + r.w - 92, r.y + r.h / 2 - 10, 18, '#2f2a25', 'right');
  star(ctx, r.x + r.w - 126, r.y + r.h / 2 + 16, 9, GOLD);
  this.dyn(ctx, String(row.stars), r.x + r.w - 112, r.y + r.h / 2 + 16, 17, '#8a6a20', 'left');
};
Draw.prototype.salaryView = function (ctx, L, game, r, buttons) {
  var info = game.salaryInfo(), rank = game.rank();
  rr(ctx, r.x + 40, r.y + 160, r.w - 80, 330, 8);
  ctx.fillStyle = '#faf4e4';
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,48,34,0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, '昨日级别：' + rank.name, r.x + 80, r.y + 210, 26, INK, 'left');
  star(ctx, W / 2 - 56, r.y + 270, 18, GOLD);
  this.dyn(ctx, String(game.data.stars), W / 2 - 28, r.y + 270, 28, '#b8862a', 'left');
  this.line(ctx, '赏', W / 2, r.y + 322, 40, '#b8862a');
  coin(ctx, W / 2 - 40, r.y + 380, 20);
  this.dyn(ctx, String(info.coins), W / 2 - 8, r.y + 380, 32, '#3a2a18', 'left');
  this.btn(ctx, { x: W / 2 + 80, y: r.y + 350, w: 160, h: 60 }, info.available ? '领取' : '已领', info.available ? 'gold' : 'plain', buttons, 'claimSalary');
  this.line(ctx, '每天一次，按当前段位发放', W / 2, r.y + 520, 18, INK3);
};

// ---------- 设置 ----------
Draw.prototype.settings = function (ctx, L, game) {
  var buttons = [], d = game.data, s = d.settings;
  this.background(ctx, L, 'paper');
  var r = { x: 70, y: L.safeTop + 90, w: 610, h: 760 };
  this.woodPanel(ctx, r, '设置');
  this.checkRow(ctx, r.x + 60, r.y + 80, '显示伤害数字', s.damage, buttons, 'toggleDamage');
  this.checkRow(ctx, r.x + 60, r.y + 150, '流畅模式', s.smooth, buttons, 'toggleSmooth');
  this.sliderRow(ctx, r.x + 60, r.y + 240, '音乐', s.music, buttons, 'musicMinus', 'musicPlus');
  this.sliderRow(ctx, r.x + 60, r.y + 330, '音效', s.sound, buttons, 'soundMinus', 'soundPlus');
  this.line(ctx, 'uid: ' + d.uid, r.x + 60, r.y + 430, 22, INK2, 'left');
  this.btn(ctx, { x: r.x + r.w - 180, y: r.y + 404, w: 120, h: 52 }, '复制', 'plain', buttons, 'copyUid', 20);
  this.btn(ctx, { x: W / 2 - 170, y: r.y + 500, w: 340, h: 66 }, '清除本地存档', 'plain', buttons, 'resetAsk');
  if (game.resetAsk) {
    this.dim(ctx, L);
    var rr2 = { x: 110, y: L.H * 0.36, w: 530, h: 300 };
    this.woodPanel(ctx, rr2, '确认清除');
    this.line(ctx, '所有刀币、武将、武器都会消失', W / 2, rr2.y + 90, 22, INK);
    this.btn(ctx, { x: W / 2 - 220, y: rr2.y + 170, w: 200, h: 66 }, '取消', 'plain', buttons, 'resetNo');
    this.btn(ctx, { x: W / 2 + 20, y: rr2.y + 170, w: 200, h: 66 }, '确认清除', 'wood', buttons, 'resetYes');
  }
  this.backArrow(ctx, L.page.back, buttons);
  this.toastAndBanner(ctx, L, game);
  return buttons;
};
Draw.prototype.checkRow = function (ctx, x, y, label, on, buttons, id) {
  this.line(ctx, label, x, y + 22, 26, INK, 'left');
  rr(ctx, x + 330, y, 54, 44, 8);
  ctx.fillStyle = on ? GREEN : '#b8b2a4';
  ctx.fill();
  ctx.strokeStyle = '#4a443a';
  ctx.lineWidth = 2;
  ctx.stroke();
  this.line(ctx, on ? '✓' : '', x + 357, y + 22, 26, '#fff');
  buttons.push({ x: x + 320, y: y - 8, w: 84, h: 60, id: id });
};
Draw.prototype.sliderRow = function (ctx, x, y, label, value, buttons, minusId, plusId) {
  this.line(ctx, label + '：', x, y + 18, 24, INK, 'left');
  var sw = 300, sx = x + 110;
  rr(ctx, sx, y + 8, sw, 18, 9);
  ctx.fillStyle = '#cfc3aa';
  ctx.fill();
  rr(ctx, sx, y + 8, sw * value / 100, 18, 9);
  ctx.fillStyle = GREEN;
  ctx.fill();
  this.dyn(ctx, String(value), sx + sw + 30, y + 18, 22, INK2);
  this.btn(ctx, { x: sx - 50, y: y - 2, w: 40, h: 40 }, '−', 'plain', buttons, minusId, 22);
  this.btn(ctx, { x: sx + sw + 58, y: y - 2, w: 40, h: 40 }, '+', 'plain', buttons, plusId, 22);
};

// ---------- 公告 ----------
Draw.prototype.notice = function (ctx, L, game) {
  var buttons = [];
  this.background(ctx, L, 'paper');
  var r = { x: 56, y: L.safeTop + 70, w: 638, h: L.H - L.safeTop - 190 };
  this.woodPanel(ctx, r, '公告');
  var text = '1. 桃园结义全面升级，分享到群更容易拉到好友。\n' +
    '2. 隐藏武将孙尚香、甄宓、貂蝉已上线，玩家大帝段后通过击杀对应 boss 解锁。\n' +
    '3. 请勿频繁切换账号或设备，以免出现存档异常或丢失。\n' +
    '4. 打击外挂作弊力度加强，作弊账号将定期清空游戏数据并永久进入黑名单。\n\n' +
    '—— 本地复刻说明 ——\n' +
    '本版本是单机复刻原型：排行榜是固定的模拟榜单，只用来还原界面；没有服务器，也不会收集任何信息。所有数值都是工作默认，不是原版真实数值。';
  this.para(ctx, text, r.x + 40, r.y + 70, r.w - 80, 24, INK, 40);
  this.btn(ctx, { x: W / 2 - 150, y: r.y + r.h - 100, w: 300, h: 66 }, '已阅', 'gold', buttons, 'noticeRead');
  this.backArrow(ctx, L.page.back, buttons);
  return buttons;
};

// ---------- 桃园结义 ----------
Draw.prototype.taoyuan = function (ctx, L, game) {
  var buttons = [];
  this.background(ctx, L, 'paper');
  var r = { x: 80, y: L.safeTop + 140, w: 590, h: 640 };
  this.woodPanel(ctx, r, null);
  sealTag(ctx, W / 2 - 130, r.y + 30, 260, 86, null);
  this.line(ctx, '桃园结义', W / 2, r.y + 73, 40, '#8a3b4c');
  this.para(ctx, '分享给好友，一起守阿斗。\n\n本原型没有联机服务器，分享不会发奖励，也不会组队；点下面的按钮会让微信/浏览器打开转发。', r.x + 50, r.y + 170, r.w - 100, 22, INK, 34);
  this.btn(ctx, { x: W / 2 - 180, y: r.y + 400, w: 360, h: 76 }, '分享给好友', 'wood', buttons, 'share');
  this.btn(ctx, { x: W / 2 - 120, y: r.y + 500, w: 240, h: 62 }, '返回', 'plain', buttons, 'back', 24);
  this.backArrow(ctx, L.page.back, buttons);
  return buttons;
};

// ---------- 工具：伙伴、武器列表、装备查询给 game 用 ----------
Draw.prototype.partners = function (ch) {
  var out = [], names = cfg.units.NAMES, name, i;
  for (name in names) {
    i = name.indexOf(ch);
    if (i < 0) continue;
    if (i > 0) out.push(name.charAt(i - 1));
    if (i < name.length - 1) out.push(name.charAt(i + 1));
  }
  return out;
};

module.exports = { Draw: Draw };

};
__m["src/render/glyph.js"] = function (module, exports, require) {
'use strict';
// 文字缓存：每个字每种样式只画一次，存成小图，之后直接贴图。
// 这个游戏的单位、敌人都是汉字，同屏几十上百个，每帧重新写一遍文字在中低端手机上会掉帧。
//
// 字体两套（2026-12-17 首页复刻新增 ui）：
//   kai（默认）：楷体/宋体，用于题字、段位、棋盘「斗」「赵云」等水墨味文字；
//   ui：黑体，用于首页按钮「开始游戏」、体力数字、底部标签等原版粗圆黑体位置。
// 手机上没有对应字体时按字体栈依次回退，最后退回 sans-serif，不会报错。

var FONTS = {
  kai: '"KaiTi","STKaiti","Kaiti SC","SimSun",serif',
  ui: '"Microsoft YaHei","PingFang SC","Heiti SC","SimHei",sans-serif'
};

function Glyphs(platform) {
  this.p = platform;
  this.cache = {};
  this.k = 2;                                  // 放大倍数：按屏幕实际像素渲染，保证清晰
  this.mctx = platform.createCanvas().getContext('2d');
}

Glyphs.prototype.setK = function (k) {
  k = Math.max(1, Math.min(3, Math.round(k * 2) / 2));
  if (k !== this.k) { this.k = k; this.cache = {}; }
};

// 取（或生成）一张文字小图。text 会按 size 号粗体字、居中画在图上。
// color 是字色；stroke 是描边色（可空）；font 是 'kai'（默认）或 'ui'；sw 是描边粗细系数（默认 0.16）。
Glyphs.prototype.get = function (text, size, color, stroke, font, sw) {
  var k = this.k, fam = FONTS[font] || FONTS.kai;
  size = Math.round(size);
  var key = text + '|' + size + '|' + color + '|' + (stroke || '') + '|' + (font || 'kai') + '|' + (sw || '');
  var g = this.cache[key];
  if (g) return g;
  var m = this.mctx, fstr = 'bold ' + Math.round(size * k) + 'px ' + fam;
  m.font = fstr;
  var w = Math.ceil(m.measureText(text).width) + Math.ceil(10 * k);
  var h = Math.ceil(size * 1.4 * k);
  var c = this.p.createCanvas();
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  var x = c.getContext('2d');
  x.font = fstr;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (stroke) {
    x.lineJoin = 'round';
    x.lineWidth = Math.max(2, Math.round(size * (sw || 0.16) * k));
    x.strokeStyle = stroke;
    x.strokeText(text, w / 2, h / 2);
  }
  x.fillStyle = color;
  x.fillText(text, w / 2, h / 2);
  g = { canvas: c, w: w / k, h: h / k, textW: Math.max(0, w / k - 10) };
  this.cache[key] = g;
  return g;
};

// 以 (x, y) 为中心写一段文字
Glyphs.prototype.text = function (ctx, text, x, y, size, color, stroke, font, sw) {
  var g = this.get(text, size, color, stroke, font, sw);
  ctx.drawImage(g.canvas, x - g.w / 2, y - g.h / 2, g.w, g.h);
};

module.exports = { Glyphs: Glyphs, FONTS: FONTS };

};
__m["src/render/layout.js"] = function (module, exports, require) {
'use strict';
// 画面布局。横向固定 750 个设计单位，纵向随屏幕高矮伸缩。
// 棋盘 7 列 × 10 行：上面 5 行是对手的，下面 5 行是我方的。
// 左右两侧各留出约 0.6 格，给框外的行军道、"斗"和路过的敌人。
// 底栏按原版视频重排：左边"营"，中间 5 张征兵卡，下面居中一个"征兵"按钮。
var COLS = 7, ROWS = 10;
var HOME = require('../config/home-layout.js');

// 首页几何（v2.0，2026-12-17）：流式分配 + 整页等比缩放。
// 五块按序堆叠：顶栏（齿轮+体力条）→ 标题 → 棋盘 → 开始按钮 → 底部入口。
// 参考屏（16:9）下所有位置与 TapTap 原图逐项对齐；屏幕更矮就按 avail/need 等比缩小，
// 更高就把多出来的高度按 slack 权重分给块间间隙——所以任何比例都不重叠、不出屏。
function homeGeom(W, H, safeTop, safeBottom) {
  var C = HOME, sb = safeBottom || 0;
  var top = (safeTop || 0) + C.topPad;
  var compact = H < C.header.compactBelow;
  var hh = compact ? C.header.compactH : C.header.h;
  var availAll = H - top - sb;
  var blocks = C.title.h + C.board.h + C.start.h + C.footer.h;
  var gapsBase = C.gap.title + C.gap.board + C.gap.start + C.gap.footer;
  // 顶栏也随 scale 等比缩放；底部 margin 固定不缩放，也算进固定需求：
  // 16:9 参考屏刚好 scale=1、零余量，位置逐项对上原图。
  var scaledNeed = hh + blocks + gapsBase;
  var scale = (availAll - C.margin) / scaledNeed;
  if (scale > C.maxScale) scale = C.maxScale;
  if (scale < C.minScale) scale = C.minScale;
  var slack = Math.max(0, availAll - C.margin - scaledNeed * scale);
  var g0 = C.gap.title * scale + slack * C.slack[0];
  var g1 = C.gap.board * scale + slack * C.slack[1];
  var g2 = C.gap.start * scale + slack * C.slack[2];
  var g3 = C.gap.footer * scale + slack * C.slack[3];
  var y = top + hh * scale + g0;
  var yTitle = y; y += C.title.h * scale + g1;
  var yBoard = y; y += C.board.h * scale + g2;
  var yStart = y; y += C.start.h * scale + g3;
  var yFooter = y;

  // 顶栏：齿轮在最左，体力条在其右，条内大闪电 + 数字，右端绿色加号（可点：买体力）
  var HD = C.header, pad = HD.hitPad * scale;
  var gear = { cx: HD.gear.cx * scale, cy: top + HD.gear.cy * scale, r: HD.gear.r * scale };
  gear.hit = { x: gear.cx - gear.r - pad, y: gear.cy - gear.r - pad, w: (gear.r + pad) * 2, h: (gear.r + pad) * 2 };
  var bar = { x: HD.bar.x * scale, y: top + HD.bar.y * scale, w: HD.bar.w * scale, h: HD.bar.h * scale };
  var boltC = { cx: HD.bolt.cx * scale, cy: top + HD.bolt.cy * scale, w: HD.bolt.w * scale, h: HD.bolt.h * scale };
  var plus = { cx: HD.plus.cx * scale, cy: top + HD.plus.cy * scale, r: HD.plus.r * scale };
  plus.hit = { x: plus.cx - plus.r - pad, y: plus.cy - plus.r - pad, w: (plus.r + pad) * 2, h: (plus.r + pad) * 2 };

  // 标题块
  var TT = C.title;
  var title = {
    y: yTitle + TT.brushDY * scale, brushSize: TT.brushSize * scale,
    cloudY: yTitle + TT.cloudDY * scale, cloudS: TT.cloudS * scale,
    rankY: yTitle + TT.rankDY * scale, rankSize: TT.rankSize * scale,
    starY: yTitle + TT.starDY * scale, starSize: TT.starSize * scale,
    starGap: TT.starGap * scale, starCount: TT.starCount,
    top: yTitle, bottom: yTitle + TT.h * scale
  };

  // 棋盘块：只给锚点（质心）和尺度，块内细节坐标在 config/home-layout.js 的 board 里，
  // 绘制时以质心为原点、按 s 缩放后直接取用。
  var BC = C.board;
  var board = {
    cx: W / 2, cy: yBoard + BC.cyInBlock * scale, s: scale,
    top: yBoard, bottom: yBoard + BC.h * scale,
    // 棋盘四角（绝对坐标，测试与注释用）
    quadTop: yBoard + BC.cyInBlock * scale + Math.min(BC.tl[1], BC.tr[1]) * scale,
    quadBottom: yBoard + BC.cyInBlock * scale + Math.max(BC.br[1], BC.bl[1]) * scale
  };

  // 开始按钮
  var ST = C.start;
  var btnW = ST.w * scale, btnH = ST.btnH * scale;
  var start = {
    x: Math.round(W / 2 - btnW / 2), y: yStart + ST.btnDY * scale, w: btnW, h: btnH,
    textDX: ST.textDX * scale, textSize: ST.textSize * scale,
    boltDX: ST.boltDX * scale, boltW: ST.boltW * scale, boltH: ST.boltH * scale
  };

  // 底部入口：排行榜（左下，图标即按钮，屋下无标签）+ 武器背包（右下 + 金色标签）
  var FT = C.footer;
  var rankSize = FT.rankSize * scale, bagSize = FT.bagSize * scale;
  var rankCx = FT.rankCx * scale, bagCx = W - FT.bagCxFromRight * scale;
  var rankCy = yFooter + FT.iconDY * scale + rankSize * FT.rankRatio * 0.5;
  var bagCy = yFooter + FT.iconDY * scale + bagSize * 0.5;
  var rank = {
    cx: rankCx, cy: rankCy, size: rankSize,
    hit: { x: rankCx - rankSize * 0.62, y: yFooter - pad, w: rankSize * 1.24, h: rankSize * FT.rankRatio + pad * 2 }
  };
  var bag = {
    cx: bagCx, cy: bagCy, size: bagSize,
    textY: yFooter + FT.bagTextDY * scale, textSize: FT.bagTextSize * scale,
    hit: { x: bagCx - bagSize * 0.62, y: yFooter - pad, w: bagSize * 1.24, h: (FT.bagTextDY + FT.bagTextSize * 0.5) * scale + pad }
  };
  var version = { y: yFooter + C.version.dy * scale, size: C.version.size * scale };

  return {
    scale: scale, compact: compact,
    header: { gear: gear, bar: bar, bolt: boltC, plus: plus },
    title: title, board: board, start: start, rank: rank, bag: bag,
    footer: { top: yFooter, bottom: yFooter + FT.h * scale },
    version: version
  };
}

function compute(H, safeTop, safeBottom) {
  var W = 750, top = safeTop + 6, bottom = H - safeBottom - 6;
  var topH = 92, boardGap = 12, benchH = 96, actGap = 10, actH = 64, footH = 10;
  var lanePad = 0.62;              // 左右各留出 0.62 格给"斗"和路过的敌人
  var cell = Math.floor((W - 24) / (COLS + lanePad * 2));
  var avail = bottom - top - topH - boardGap - benchH - actGap - actH - footH;
  var cellH = Math.floor(avail / ROWS);
  if (cellH < cell) cell = cellH;
  cell = Math.max(40, Math.min(108, cell));
  var boardW = cell * COLS, boardH = cell * ROWS;
  var x = Math.floor((W - boardW) / 2);
  var spare = Math.max(0, avail - boardH);
  var y = top + topH + boardGap + Math.floor(Math.min(24, spare * 0.2));
  var board = { x: x, y: y, cell: cell, w: boardW, h: boardH,
    lane: Math.round(cell * lanePad) };

  var benchY = y + boardH + 16;
  var campW = Math.round(cell * 0.78);
  var camp = { x: x + 2, y: benchY, w: campW, h: benchH };
  var handX = camp.x + campW + 8;
  var handW = Math.floor((x + boardW - handX - 4 * 8) / 5);
  var hand = [], i;
  for (i = 0; i < 5; i++) hand.push({ x: handX + i * (handW + 8), y: benchY, w: handW, h: benchH });

  var actionY = benchY + benchH + actGap;
  var summon = { x: W / 2 - 130, y: actionY, w: 260, h: actH };

  var L = {
    W: W, H: H, safeTop: safeTop, safeBottom: safeBottom, cell: cell,
    topBar: { x: 0, y: top, w: W, h: topH },
    board: board,
    benchY: benchY, benchH: benchH,
    hand: hand, camp: camp,
    actionY: actionY, summon: summon,
    pause: { x: 44, y: top + 40, r: 26 },
    bread: { x: 82, y: top + 20, w: 176, h: 42 },
    mapNameY: top + 36,
    waveY: top + 78
  };
  if (L.pause.x + L.pause.r > x - 8) L.pause.x = Math.max(30, x - L.pause.r - 8);
  // 首页：顶栏只有齿轮 + 体力条（用户 2026-12-17 裁决删掉头像/刀币/公告/假胶囊）
  L.homeCompact = H < HOME.header.compactBelow;
  L.headerH = L.homeCompact ? HOME.header.compactH : HOME.header.h;
  L.homeGeom = homeGeom(W, H, safeTop, safeBottom);
  L.page = {
    back: { x: 24, y: top + 10, w: 64, h: 56 },
    titleY: top + 40,
    coins: { x: 500, y: top + 10, w: 220, h: 42 }
  };
  return L;
}

function cellRect(rect, c, cols) {
  var col = c % cols, row = Math.floor(c / cols);
  return { x: rect.x + col * rect.cell, y: rect.y + row * rect.cell, w: rect.cell, h: rect.cell };
}
function px(rect, v) { return rect.x + v / 1000 * rect.cell; }
function py(rect, v) { return rect.y + v / 1000 * rect.cell; }
function hitRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
function hitCircle(c, x, y) { var dx = x - c.x, dy = y - c.y; return dx * dx + dy * dy <= (c.r + 10) * (c.r + 10); }
function hitCell(rect, x, y) {
  var col = Math.floor((x - rect.x) / rect.cell), row = Math.floor((y - rect.y) / rect.cell);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return -1;
  return row * COLS + col;
}

module.exports = {
  compute: compute, homeGeom: homeGeom, cellRect: cellRect, px: px, py: py, hitRect: hitRect,
  hitCircle: hitCircle, hitCell: hitCell, COLS: COLS, ROWS: ROWS, W: 750
};

};
__m["src/save.js"] = function (module, exports, require) {
'use strict';
// 本地存档读取。字段迁移由 meta.normalize 统一负责；这里只做 JSON 解析和版本保护。
var KEY = 'zyad_save';
var VERSION = 3;

function defaults() {
  return { v: VERSION, coins: 600, stars: 0, plays: 0, wins: 0, bestWave: 0 };
}

function load(platform) {
  var raw = platform.storageGet(KEY), data;
  if (!raw) return defaults();
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return defaults(); }
  if (!data || typeof data !== 'object') return defaults();
  if (typeof data.v === 'number' && data.v > VERSION) return defaults();
  return data;
}

function save(platform, data) {
  return platform.storageSet(KEY, JSON.stringify(data));
}

module.exports = { load: load, save: save, KEY: KEY, VERSION: VERSION };

};
var __c = {};
function __resolve(from, req) {
  if (req.charAt(0) !== ".") return __m[req] ? req : null;
  var parts = (from.slice(0, from.lastIndexOf("/") + 1) + req).split("/"), stack = [], i, p;
  for (i = 0; i < parts.length; i++) {
    p = parts[i];
    if (!p || p === ".") continue;
    if (p === "..") stack.pop(); else stack.push(p);
  }
  var id = stack.join("/");
  if (__m[id]) return id;
  if (__m[id + ".js"]) return id + ".js";
  if (__m[id + "/index.js"]) return id + "/index.js";
  return null;
}
function __load(id) {
  if (__c[id]) return __c[id].exports;
  var m = { exports: {} };
  __c[id] = m;
  __m[id](m, m.exports, function (req) {
    var r = __resolve(id, req);
    if (!r) throw new Error("找不到模块：" + req + "（来自 " + id + "）");
    return __load(r);
  });
  return m.exports;
}
__load("src/main.js").bootWeb();
})();
