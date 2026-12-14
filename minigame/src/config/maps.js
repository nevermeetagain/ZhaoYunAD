'use strict';
// 地图表。棋盘 5 列 × 10 行，上面 5 行是对手的地盘，下面 5 行是我方的。
// 每张图只写上半边（5 行 × 5 列），下半边由上半边旋转 180° 得到，保证两边完全对称。
// 格子符号：o = 空地（青色，能直接放单位）；. = 荒地（褐色，用铲子挖开后能放）；
//           # = 石墙（不能放、也不能挖）；s = 开局就开好的白格。
// 两条敌人路线（上下各一条）沿着棋盘的左右边缘走：
//   我方这一条在左边（从下往上），终点是左上角的"斗"；
//   对手那一条在右边（从上往下），终点是右下角的"斗"。
// 依据：原版视频里的 5×10 棋盘、左右边缘的红色箭头和角落的"斗"、以及两张截图里的格子分布；
// 具体每一格和原版不是逐格一致，属于工作默认（见 docs/02-需求/20）。

var COLS = 5, ROWS = 10;

// 上半边 5 行；下半边自动旋转 180°。
function parseHalf(half) {
  var grid = [], out = [], r, c, ch;
  for (r = 0; r < 5; r++) {
    grid.push([]);
    for (c = 0; c < 5; c++) {
      ch = half[r].charAt(c);
      grid[r].push(ch === '#' ? 0 : ch === '.' ? 1 : ch === 's' ? 3 : 2);
    }
  }
  for (r = 0; r < 5; r++) {
    out.push([]);
    for (c = 0; c < 5; c++) out[r].push(grid[r][c]);
  }
  for (r = 4; r >= 0; r--) {
    out.push([]);
    for (c = 4; c >= 0; c--) out[out.length - 1].push(grid[r][c]);
  }
  return out;
}

var MAP_ORDER = ['julu', 'yunmeng', 'chibi', 'changban'];
var MAPS = {
  julu: {
    id: 'julu', name: '巨鹿', cols: COLS, rows: ROWS,
    half: [
      'o#o#o',
      'ossso',
      'ossso',
      'o.o.o',
      '..o..'
    ],
    bosses: ['张角', '张宝', '张梁']
  },
  yunmeng: {
    id: 'yunmeng', name: '云梦泽', cols: COLS, rows: ROWS,
    half: [
      'ooooo',
      'ossso',
      'ossso',
      '..ooo',
      '....o'
    ],
    bosses: ['孙尚香', '甄宓', '貂蝉']
  },
  chibi: {
    id: 'chibi', name: '赤壁', cols: COLS, rows: ROWS,
    half: [
      'o.o.o',
      'ossso',
      'ossso',
      '.o.o.',
      '..o..'
    ],
    bosses: ['曹操', '夏侯惇', '张辽']
  },
  changban: {
    id: 'changban', name: '长坂坡', cols: COLS, rows: ROWS,
    half: [
      '#ooo#',
      'ossso',
      'ossso',
      'o...o',
      '.....'
    ],
    bosses: ['曹纯', '张郃', '许褚']
  }
};

// 敌人走的路线：我方（下半）的敌人在左边缘往上走；对手（上半）的在右边缘往下走。
// 坐标单位是毫格（1000 = 1 格），取值范围 0..5000 宽、0..10000 高。
var LANE = [
  [[240, 9700], [240, 650]],
  [[4760, 300], [4760, 9350]]
];
var DOU = [[240, 620], [4760, 9380]];

// 把半边展开成整块棋盘，并把开局白格统计好。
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
