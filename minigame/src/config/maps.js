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

// 分界装饰线：一条折线（单位是格，x 0..7、y 0..10），渲染层沿它画"石脊锯齿线"。
// 巨鹿是 Z 字台阶形：左段低（沿第 6 行，荒地带的底边）→ 第 4 列处竖直上折两行 → 右段高（沿第 4 行，荒地带的顶边）。
// 依据：原版棋盘放大图 board85 与视频 85 秒帧 big0085 同向互证（33 文档事实 3；上一轮把左右高低画反了）。
// 其余图按分界在正中处理（云梦泽原版是直草带，赤壁/长坂坡分界行整行是荒地）。
var DIVIDERS = {
  julu: [[0, 6], [3.7, 6], [3.7, 4], [7, 4]],
  yunmeng: [[0, 5], [7, 5]],
  chibi: [[0, 5], [7, 5]],
  changban: [[0, 5], [7, 5]]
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
    m.divider = DIVIDERS[id] || [[0, 5], [7, 5]];
  }
})();

module.exports = { MAP_ORDER: MAP_ORDER, MAPS: MAPS, COLS: COLS, ROWS: ROWS };
