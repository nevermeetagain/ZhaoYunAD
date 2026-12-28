'use strict';
// 地图表（2026-12-27 v0.6.47 按 79 号地图收集与设计总览落地）。
// 依据：docs/02-需求/79-地图收集与10张新地图设计/00-地图收集与选择总览.html
//   - 原版 4 图里本作已确认落地的 2 张：巨鹿、云梦泽（逐格核对，不变）。
//   - 原版 虎牢关 / 赤壁 是「侧边斗 + 中间横墙」结构，且路线没有逐格一手证据；
//     当前核心与渲染只支持角落斗，这两张暂不落地（等路线证据与核心改造，不用推断版冒充原版）。
//   - 10 张新设计：官渡、襄阳、合肥、定军山、汉水、夷陵、街亭、五丈原、逍遥津、剑阁（全部 8×10、角落斗、上下 180° 对称、路径逐格给出）。
//   - 用户已否决的 长坂坡（原作没有）、博望坡、华容道 不收录；旧版按 WD-55 推断的赤壁 / 长坂坡一并移除，避免把推断版当成原版。
// 棋盘 8 列 × 10 行，上面 5 行是对手的，下面 5 行是我方的。
// 敌人的路在棋盘里面：一串 1 格宽的「路径格」从入口角折到角落的斗。
// 原版里路径格和普通空地同为浅粉底（界面上看就是空白格），但规则上不能放兵、不能挖、不能挪上去。
// 符号：'D' 斗（不能放）、'-' 路径格（不能放/不能挖）、'.' 荒地（铲子挖开）、
//       'S' 开局白格（能放）、'o' 普通空地（能放）、'#' 石墙（不能放）。
var COLS = 8, ROWS = 10;
var MILLI = 1000;
var CODE = { '#': 0, '.': 1, 'o': 2, 'S': 3, '-': 4, 'D': 5 };

function parseRows(rows) {
  var out = [], r, c, ch;
  for (r = 0; r < ROWS; r++) {
    for (c = 0; c < COLS; c++) {
      ch = rows[r].charAt(c);
      out.push(CODE[ch] !== undefined ? CODE[ch] : 1);
    }
  }
  return out;
}

// 默认轮换顺序：先原版已落地 2 张，再按 79 号设计顺序排 10 张新图。
// 每日按本地日历日序号取模轮换：相邻两天一定不同，0 点（本地日期变化）后自动换下一张。
var MAP_ORDER = [
  'julu', 'yunmeng',
  'guandu', 'xiangyang', 'hefei', 'dingjunshan',
  'hanshui', 'yiling', 'jieting', 'wuzhangyuan', 'xiaoyaojin', 'jiange'
];

// 2026-12-27 后台地图轮换配置（启停 + 顺序）：
//   order   要参与每日轮换的地图顺序（只列启用的；重复项会被去重）
//   enabled 单独控制某张图启停（false=停用，其余视为启用）
// 原型没有服务端：这里是默认配置；后台下发的同结构 JSON 由 platform.getMapRotationConfig() 读取，
// 在 meta.resolveMapRotation 里合并（后台传 order/enabled 时覆盖这里的默认值）。
var MAP_ROTATION = {
  order: MAP_ORDER.slice(),
  enabled: {
    julu: true, yunmeng: true,
    guandu: true, xiangyang: true, hefei: true, dingjunshan: true,
    hanshui: true, yiling: true, jieting: true, wuzhangyuan: true, xiaoyaojin: true, jiange: true
  }
};

var MAPS = {
  julu: {
    id: 'julu', name: '巨鹿', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'green',
    grid: [
      'D......-',
      '-..SSS.-',
      '-..SSS.-',
      '-..-----',
      '-..-----',
      '-----..-',
      '-----..-',
      '-.SSS..-',
      '-.SSS..-',
      '-......D'
    ],
    route: [[9, 0], [8, 0], [7, 0], [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [5, 4], [4, 4],
            [4, 5], [4, 6], [4, 7], [5, 7], [6, 7], [7, 7], [8, 7]]
  },
  yunmeng: {
    id: 'yunmeng', name: '云梦泽', cols: COLS, rows: ROWS,
    enemyChar: '娥', tone: 'pink', straight: true,
    grid: [
      'D......-',
      '-..SSS.-',
      '-..SSS.-',
      '-..-----',
      '----....',
      '....----',
      '-----..-',
      '-.SSS..-',
      '-.SSS..-',
      '-......D'
    ],
    route: [[9, 0], [8, 0], [7, 0], [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [5, 4],
            [5, 5], [5, 6], [5, 7], [6, 7], [7, 7], [8, 7]]
  },
  // ===== 2026-12-27 新落地 10 张（79 号设计，格子/路径逐格照抄总览页 MAPS 数据）=====
  guandu: {
    id: 'guandu', name: '官渡', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'tan', straight: true,
    grid: [
      'D...SSS-',
      '-...SSS-',
      '---.----',
      '..-.-...',
      '..---...',
      '...---..',
      '...-.-..',
      '----.---',
      '-SSS...-',
      '-SSS...D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [7, 1], [7, 2], [7, 3], [6, 3], [5, 3],
            [5, 4], [5, 5], [6, 5], [7, 5], [7, 6], [7, 7], [8, 7]]
  },
  xiangyang: {
    id: 'xiangyang', name: '襄阳', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'blue', straight: true,
    grid: [
      'D......-',
      '-SS..SS-',
      '-----..-',
      '.--S----',
      '.--S--..',
      '..--S--.',
      '----S--.',
      '-..-----',
      '-SS..SS-',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [6, 0], [6, 1], [6, 2], [5, 2], [5, 3],
            [6, 3], [7, 3], [7, 4], [7, 5], [6, 5], [5, 5], [5, 6], [6, 6],
            [7, 6], [7, 7], [8, 7]]
  },
  hefei: {
    id: 'hefei', name: '合肥', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'green', straight: true,
    grid: [
      'D.---..-',
      '---S-S.-',
      '.--.----',
      '.--S.SS.',
      '.S......',
      '......S.',
      '.SS.S--.',
      '----.--.',
      '-.S-S---',
      '-..---.D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [7, 1], [7, 2], [7, 3], [8, 3], [9, 3],
            [9, 4], [9, 5], [8, 5], [7, 5], [6, 5], [6, 6], [7, 6], [8, 6],
            [8, 7]],
  },
  dingjunshan: {
    id: 'dingjunshan', name: '定军山', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'pink', straight: true,
    grid: [
      'D......-',
      '--SSS---',
      '.-SSS-..',
      '.-----..',
      '..--....',
      '....--..',
      '..-----.',
      '..-SSS-.',
      '---SSS--',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [8, 1], [8, 2], [7, 2], [6, 2], [6, 3], [6, 4],
            [5, 4], [5, 5], [6, 5], [6, 6], [7, 6], [8, 6], [8, 7]],
  },
  hanshui: {
    id: 'hanshui', name: '汉水', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'blue', straight: true,
    grid: [
      'D......-',
      '-......-',
      '-SSS...-',
      '--------',
      '....SSS.',
      '.SSS....',
      '--------',
      '-...SSS-',
      '-......-',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [6, 0], [6, 1], [6, 2], [6, 3], [6, 4],
            [6, 5], [6, 6], [6, 7], [7, 7], [8, 7]],
  },
  yiling: {
    id: 'yiling', name: '夷陵', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'tan', straight: true,
    grid: [
      'D......-',
      '--.---S-',
      'S-.-.-S-',
      'S-.-.-S-',
      'S---.---',
      '---.---S',
      '-S-.-.-S',
      '-S-.-.-S',
      '-S---.--',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [6, 0], [5, 0], [5, 1], [5, 2], [6, 2],
            [7, 2], [8, 2], [8, 3], [8, 4], [7, 4], [6, 4], [5, 4], [5, 5],
            [5, 6], [6, 6], [7, 6], [8, 6], [8, 7]],
  },
  jieting: {
    id: 'jieting', name: '街亭', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'green', straight: true,
    grid: [
      'D......-',
      '----S---',
      '.SS-S-..',
      '..S---..',
      '..S--...',
      '...--S..',
      '..---S..',
      '..-S-SS.',
      '---S----',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [8, 1], [8, 2], [7, 2], [6, 2], [6, 3], [5, 3],
            [5, 4], [6, 4], [7, 4], [8, 4], [8, 5], [8, 6], [8, 7]],
  },
  wuzhangyuan: {
    id: 'wuzhangyuan', name: '五丈原', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'pink', straight: true,
    grid: [
      'D......-',
      '-SS....-',
      '---....-',
      '..-SSSS-',
      '..------',
      '------..',
      '-SSSS-..',
      '-....---',
      '-....SS-',
      '-......D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [6, 0], [5, 0], [5, 1], [5, 2], [5, 3],
            [5, 4], [5, 5], [6, 5], [7, 5], [7, 6], [7, 7], [8, 7]],
  },
  xiaoyaojin: {
    id: 'xiaoyaojin', name: '逍遥津', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'blue', straight: true,
    grid: [
      'D.SSS---',
      '-.----..',
      '-.-SSS..',
      '-.-.....',
      '---.....',
      '.....---',
      '.....-.-',
      '..SSS-.-',
      '..----.-',
      '---SSS.D'
    ],
    route: [
            [9, 0], [9, 1], [9, 2], [8, 2], [8, 3], [8, 4], [8, 5], [7, 5],
            [6, 5], [5, 5], [5, 6], [5, 7], [6, 7], [7, 7], [8, 7]],
  },
  jiange: {
    id: 'jiange', name: '剑阁', cols: COLS, rows: ROWS,
    enemyChar: '贼', tone: 'tan', straight: true,
    grid: [
      'D.....S-',
      '---S..S-',
      '..--S---',
      '...-S-S.',
      '...---..',
      '..---...',
      '.S-S-...',
      '---S--..',
      '-S..S---',
      '-S.....D'
    ],
    route: [
            [9, 0], [8, 0], [7, 0], [7, 1], [7, 2], [6, 2], [5, 2], [5, 3],
            [5, 4], [6, 4], [7, 4], [7, 5], [8, 5], [8, 6], [8, 7]],
  }
};

// 2026-12-27 按 81 号设计总览落地的守关将 / 技能 / 地图难度 / 特色精英字：
//   tier        地图难度档位 1..4（Ⅰ 入门 / Ⅱ 进阶 / Ⅲ 困难 / Ⅳ 修罗）
//   hpPct       普通怪与守关将血量系数（%）：100 / 108 / 116 / 124
//   enemiesChar 普通敌兵字基调固定为「贼」（卒/兵为后续波次新增兵种）
//   otherChar   该图「其他」精英的字
//   bosses      [第5波先锋, 第10波主将, 第15波魁首]；第20波起按同一顺序循环
//   bossSkills  与 bosses 一一对应的敌方技能 id（见 config/enemies.js 的 BOSS_SKILLS）
// 36 名守关将名字互不重复，也与我方 19 名现役武将 0 冲突（test/run.js 有断言）。
var MAP_ENEMY_META = {
  julu:        { tier: 1, hpPct: 100, otherChar: '巾', bosses: ['张梁', '张宝', '张角'],         bossSkills: ['hunluan', 'fuhuo', 'huangtian'], bossTiers: ['fast', 'slow', 'mid'] },
  yunmeng:     { tier: 1, hpPct: 100, otherChar: '娥', bosses: ['孙尚香', '甄宓', '貂蝉'],       bossSkills: ['suoge', 'jiangyu', 'meihuo'], bossTiers: ['fast', 'slow', 'mid'] },
  guandu:      { tier: 2, hpPct: 108, otherChar: '粮', bosses: ['颜良', '文丑', '袁绍'],         bossSkills: ['xuanyun', 'yaji', 'duanliang'], bossTiers: ['fast', 'mid', 'slow'] },
  xiangyang:   { tier: 2, hpPct: 108, otherChar: '水', bosses: ['蔡瑁', '张允', '文聘'],         bossSkills: ['suoge', 'hunluan', 'jushou'], bossTiers: ['slow', 'mid', 'slow'] },
  hefei:       { tier: 2, hpPct: 108, otherChar: '盾', bosses: ['朱光', '满宠', '薛悌'],         bossSkills: ['fuhuo', 'fengyin', 'jushou'], bossTiers: ['slow', 'mid', 'slow'] },
  dingjunshan: { tier: 3, hpPct: 116, otherChar: '蛮', bosses: ['赵颙', '杜袭', '夏侯渊'],       bossSkills: ['xuanyun', 'suoge', 'tieji'], bossTiers: ['slow', 'mid', 'fast'] },
  hanshui:     { tier: 3, hpPct: 116, otherChar: '舟', bosses: ['曹仁', '于禁', '曹操'],         bossSkills: ['jushou', 'duanliang', 'shibing'], bossTiers: ['slow', 'mid', 'mid'] },
  yiling:      { tier: 3, hpPct: 116, otherChar: '火', bosses: ['朱然', '韩当', '陆逊'],         bossSkills: ['xuanyun', 'yaji', 'huoqong'], bossTiers: ['mid', 'fast', 'slow'] },
  jieting:     { tier: 4, hpPct: 124, otherChar: '探', bosses: ['孙礼', '曹真', '郭淮'],         bossSkills: ['hunluan', 'jushou', 'duanliang'], bossTiers: ['mid', 'slow', 'slow'] },
  wuzhangyuan: { tier: 4, hpPct: 124, otherChar: '阵', bosses: ['辛毗', '夏侯霸', '司马懿'],     bossSkills: ['jiangyu', 'qixi', 'fengyin'], bossTiers: ['slow', 'fast', 'slow'] },
  xiaoyaojin:  { tier: 4, hpPct: 124, otherChar: '锐', bosses: ['张虎', '陈兰', '乐进'],         bossSkills: ['hunluan', 'suoge', 'xuanyun'], bossTiers: ['mid', 'slow', 'fast'] },
  jiange:      { tier: 4, hpPct: 124, otherChar: '守', bosses: ['诸葛绪', '邓艾', '钟会'],       bossSkills: ['yaji', 'qixi', 'fengyin'], bossTiers: ['mid', 'fast', 'slow'] }
};

// 两个「斗」的格心（毫格）：下标 0 是我方（右下角 r9c7），下标 1 是对手（左上角 r0c0）。
var DOU = [[7 * MILLI + 500, 9 * MILLI + 500], [500, 500]];

// 分界装饰线（单位：格；x 0..8、y 0..10）：
// 巨鹿是原版的台阶形——左段沿第 6 行、第 4 列处竖直上折两行、右段沿第 4 行（33 文档事实 3 的 8 列版）；
// 其余地图按正中横线处理（straight:true）。
var DIVIDERS = {
  julu: [[0, 6], [4, 6], [4, 4], [8, 4]]
};

function toPoints(route) {
  var out = [], i;
  for (i = 0; i < route.length; i++) out.push([route[i][1] * MILLI + 500, route[i][0] * MILLI + 500]);
  return out;
}

(function () {
  var i, id, m, r, c, idx, rows, em;
  for (i = 0; i < MAP_ORDER.length; i++) {
    id = MAP_ORDER[i];
    m = MAPS[id];
    em = MAP_ENEMY_META[id];
    if (em) {
      m.tier = em.tier;
      m.hpPct = em.hpPct;
      m.otherChar = em.otherChar;
      m.enemyChar = '贼';
      m.bosses = em.bosses.slice();
      m.bossSkills = em.bossSkills.slice();
      m.bossTiers = em.bossTiers ? em.bossTiers.slice() : ['slow', 'slow', 'slow'];
    }
    rows = parseRows(m.grid);
    m.cells = rows;
    m.zone = [[], []];
    m.start = [[], []];
    for (r = 0; r < ROWS; r++) {
      for (c = 0; c < COLS; c++) {
        idx = r * COLS + c;
        m.zone[r < 5 ? 1 : 0].push(1);
        if (rows[idx] === 3) m.start[r < 5 ? 1 : 0].push(idx);
      }
    }
    // 我方路径：入口角 → 各路径格心 → 我方斗心；对手路径：整条 180° 旋转（x' = 8000-x, y' = 10000-y）。
    var myPath = toPoints(m.route);
    myPath.push([DOU[0][0], DOU[0][1]]);
    var oppPath = [], p;
    for (r = 0; r < myPath.length; r++) {
      p = myPath[r];
      oppPath.push([COLS * MILLI - p[0], ROWS * MILLI - p[1]]);
    }
    m.paths = [myPath, oppPath];
    m.dou = DOU;
    m.divider = DIVIDERS[id] || [[0, 5], [8, 5]];
  }
})();

module.exports = { MAP_ORDER: MAP_ORDER, MAPS: MAPS, MAP_ROTATION: MAP_ROTATION, COLS: COLS, ROWS: ROWS };
