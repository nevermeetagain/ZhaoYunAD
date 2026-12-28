'use strict';
// 六兵种字的「可拆笔画骨架」（纯数据，0–100 归一化坐标，x 向右、y 向下）。
// 2026-12-22 v0.6.16 按一手 24fps 抽帧重做：静态字与攻击期字身都只用系统行楷（v0.6.15/v0.6.17）；
// 骨架只用于计算发射锚点、飞出的兵器/月牙/附着线几何与命中特效，不再画字身外观。
// 注意：只描述字形与动画数据，不碰 canvas、时间、随机数；规则层（core/）不引用本文件。
//
// stroke 字段：
//   id     笔画编号
//   role   'weapon' 兵器笔（可多笔成组） | 'body' 字身笔
//   pts    中心线点列 [[x,y],...]（0–100）
//   w      各点处的半宽（占字框边长的百分比；最小 0.4）
// tip: 静态字里兵器笔末端的箭头（枪的木旁顶箭头；hideWeapon 时一并隐藏）

var RIGS = {
  // 刀（一手 83.88–84.25s）：整字弯折成「フ/竖弯刀」→ 源格朝目标一侧淡金~亮黄月牙扫出 → 回正。
  // 兵器笔保留为「撇」的数据供字形变形参照，但 morphSlash 不再把它作为飞行物甩出去。
  dao: {
    char: '刀',
    kind: 'morphSlash',
    anchor: [48, 50],
    tip: null,
    strokes: [
      { id: 'hengzhegou', role: 'body', pts: [[18, 20], [80, 17], [81, 50], [79, 84], [68, 89], [58, 80]], w: [4.6, 4.6, 4.4, 4.4, 4.0, 2.2] },
      { id: 'pie', role: 'weapon', pts: [[49, 19], [47, 42], [39, 66], [17, 90]], w: [5.0, 4.8, 3.8, 1.0] }
    ]
  },

  // 弓（一手 74.25–74.92s）：整字拉弯成 W/双弧弓 + 下拉细线 → 回弹射小号细线墨箭 → 回正。
  gong: {
    char: '弓',
    kind: 'bowWarp',
    anchor: [50, 52],
    tip: null,
    strokes: [
      { id: 'top', role: 'body', pts: [[20, 22], [78, 20], [79, 28], [77, 38], [68, 42]], w: [4.4, 4.4, 4.2, 4.0, 2.2] },
      { id: 'mid', role: 'weapon', pts: [[16, 50], [72, 47]], w: [4.4, 4.6] },
      { id: 'hook', role: 'body', pts: [[27, 50], [24, 78], [25, 86], [76, 84], [76, 62], [68, 57], [60, 65]], w: [4.2, 4.2, 4.0, 4.2, 4.2, 3.6, 2.0] }
    ]
  },

  // 枪（一手 80.5–81.2s）：木字旁整组（横+撇+点+竖+顶箭头）一起化作黑毛笔箭离格，原格只剩「仓」，
  // 穿行命中后木旁从左侧长回。v0.6.16 取消蓝杆金枪模板，金枪只属于马超神兵。
  qiang: {
    char: '枪',
    kind: 'muArrow',
    anchor: [25, 56],
    tip: { x: 25, y: 12, w: 9.5, h: 12 },
    strokes: [
      { id: 'wood_heng', role: 'weapon', pts: [[5, 42], [42, 40]], w: [3.8, 4.0] },
      { id: 'wood_pie', role: 'weapon', pts: [[24, 44], [18, 62], [7, 78]], w: [3.8, 3.4, 1.2] },
      { id: 'wood_dian', role: 'weapon', pts: [[26, 44], [33, 54], [39, 64]], w: [2.8, 3.2, 1.2] },
      { id: 'shu', role: 'weapon', pts: [[25, 88], [25, 24]], w: [4.4, 4.0] },
      { id: 'ren_pie', role: 'body', pts: [[66, 22], [56, 48], [42, 62]], w: [4.2, 3.8, 2.0] },
      { id: 'ren_dian', role: 'body', pts: [[66, 24], [78, 38], [86, 52]], w: [2.0, 3.4, 1.2] },
      { id: 'cang_heng', role: 'body', pts: [[46, 62], [84, 60]], w: [4.0, 4.2] },
      { id: 'cang_shu', role: 'body', pts: [[52, 62], [51, 80], [56, 90], [78, 88], [86, 82]], w: [4.0, 3.8, 4.0, 4.0, 2.0] }
    ]
  },

  // 锤（2026-12-21 用户设计，非原版抽帧）：钅旁竖钩长出铁锤，举起摇锤蓄力后抛出砸地。
  // v0.6.16 只收敛尺寸（总长 ≤0.60 格、锤头高 ≤0.32 格、摇锤不越源格上缘），动作语义不变。
  chui: {
    char: '锤',
    kind: 'hammer',
    anchor: [16, 50],
    tip: null,
    strokes: [
      { id: 'jin_pie', role: 'body', pts: [[11, 14], [8, 26], [4, 36]], w: [3.8, 3.0, 1.4] },
      { id: 'jin_h1', role: 'body', pts: [[6, 36], [28, 34]], w: [3.8, 3.8] },
      { id: 'jin_h2', role: 'body', pts: [[4, 50], [26, 48]], w: [3.8, 3.8] },
      { id: 'jin_h3', role: 'body', pts: [[2, 64], [28, 62]], w: [4.0, 4.0] },
      { id: 'jin_shu', role: 'weapon', pts: [[16, 30], [16, 78], [26, 72]], w: [4.2, 4.2, 2.0] },
      { id: 'chui_pie', role: 'body', pts: [[54, 10], [50, 16], [48, 20]], w: [3.2, 2.6, 1.4] },
      { id: 'chui_h1', role: 'body', pts: [[36, 24], [84, 22]], w: [4.4, 4.4] },
      { id: 'shu', role: 'body', pts: [[60, 22], [60, 86]], w: [4.2, 4.0] },
      { id: 'chui_h2', role: 'body', pts: [[32, 40], [86, 38]], w: [4.0, 4.2] },
      { id: 'chui_h3', role: 'body', pts: [[38, 54], [80, 52]], w: [4.0, 4.0] },
      { id: 'chui_base', role: 'body', pts: [[34, 84], [86, 82]], w: [4.0, 4.0] }
    ]
  },

  // 矛（2026-12-21 用户设计，非原版抽帧）：只能攻击直线；字身整体后弯蓄力，撇笔直线刺出。
  // v0.6.16 只收敛刺出长度 0.55→0.90 格、笔宽 ≤0.05 格；后弯/直线/距离伤害语义不变。
  mao: {
    char: '矛',
    kind: 'thrust',
    anchor: [30, 70],
    tip: null,
    strokes: [
      { id: 'top', role: 'body', pts: [[18, 16], [76, 13], [62, 30]], w: [4.2, 4.2, 2.4] },
      { id: 'dian', role: 'body', pts: [[40, 28], [46, 40]], w: [1.8, 3.4] },
      { id: 'mid', role: 'body', pts: [[14, 44], [78, 41], [64, 56]], w: [4.2, 4.2, 2.2] },
      { id: 'shu', role: 'body', pts: [[48, 44], [48, 90], [36, 84]], w: [4.0, 4.2, 2.0] },
      { id: 'pie', role: 'weapon', pts: [[44, 56], [30, 72], [12, 86]], w: [4.6, 3.4, 1.0] }
    ]
  },

  // 骑（一手 75.55–76.07s）：整字不动；从右上「一」横画末端附着伸出极细墨线（小箭头+短羽），
  // 尾端始终连在字上，命中后收回消失；不是独立飞出的箭。
  qi: {
    char: '骑',
    kind: 'attachedLine',
    anchor: [92, 21],
    tip: null,
    strokes: [
      { id: 'ma_zhe', role: 'body', pts: [[8, 20], [34, 18], [34, 30]], w: [3.8, 3.8, 2.8] },
      { id: 'ma_shu', role: 'body', pts: [[12, 34], [10, 50], [34, 48], [34, 74], [30, 86], [20, 82]], w: [3.6, 3.6, 3.6, 3.6, 3.2, 1.8] },
      { id: 'ma_heng', role: 'body', pts: [[2, 62], [32, 60]], w: [3.6, 3.6] },
      { id: 'qi_h1', role: 'weapon', pts: [[44, 22], [94, 20]], w: [4.0, 4.0] },
      { id: 'qi_pie', role: 'body', pts: [[68, 23], [58, 38], [42, 48]], w: [4.0, 3.4, 1.2] },
      { id: 'qi_dian', role: 'body', pts: [[68, 23], [80, 36], [90, 46]], w: [2.0, 3.6, 1.2] },
      { id: 'ke_heng', role: 'body', pts: [[40, 56], [94, 54]], w: [4.0, 4.2] },
      { id: 'kou_zhe', role: 'body', pts: [[52, 66], [76, 64], [74, 80], [52, 82], [52, 66]], w: [3.4, 3.4, 3.4, 3.4, 3.2] },
      { id: 'ke_shu', role: 'body', pts: [[88, 56], [88, 86], [78, 82]], w: [3.8, 3.8, 1.8] }
    ]
  },

  // 2026-12-27 用户裁决新兵种「弩」（80 号设计 HTML）：上半「奴」留守字格，下半「弓」离字化作轻弩/弩车。
  // 静态/攻击期字身仍画系统行楷「弩」整字图（缺笔用同一张图按 nuGong 裁上下两片），
  // 这里只登记字义骨架与发射锚点（锚点在字心 = 源格中心，轻弩/弩车与箭/木桩都从格心沿同行/同列方向出）。
  nu: {
    char: '弩',
    kind: 'nuLight',
    anchor: [50, 50],
    tip: null,
    strokes: [
      { id: 'nu_nv', role: 'body', pts: [[26, 14], [24, 30], [12, 46]], w: [4.2, 4.0, 2.0] },
      { id: 'nu_you', role: 'body', pts: [[64, 12], [54, 34], [42, 46]], w: [4.0, 3.6, 2.0] },
      { id: 'nu_gong_heng', role: 'weapon', pts: [[18, 60], [78, 58], [76, 74]], w: [4.2, 4.2, 2.6] },
      { id: 'nu_gong_shu', role: 'weapon', pts: [[34, 74], [32, 88], [66, 86], [74, 80]], w: [4.0, 4.0, 4.0, 2.2] }
    ]
  }
};

var RIG_TYPES = ['dao', 'gong', 'qiang', 'chui', 'mao', 'qi', 'nu'];
var CHAR_TO_RIG = {};
(function () {
  var i;
  for (i = 0; i < RIG_TYPES.length; i++) CHAR_TO_RIG[RIGS[RIG_TYPES[i]].char] = RIG_TYPES[i];
})();

function rigOf(type) { return RIGS[type] || null; }
function hasRig(type) { return !!RIGS[type]; }
// 兵器笔可以成组（枪=木字旁四笔）；weaponStroke 保留返回第一笔，兼容旧调用。
function weaponStrokes(rig) {
  var out = [], i;
  if (!rig) return out;
  for (i = 0; i < rig.strokes.length; i++) if (rig.strokes[i].role === 'weapon') out.push(rig.strokes[i]);
  return out;
}
function weaponStroke(rig) {
  var list = weaponStrokes(rig);
  return list.length ? list[0] : null;
}
// 发射锚点：归一化 0–100，画的时候按字框换算到棋盘坐标
function anchorOf(type) {
  var r = RIGS[type];
  return r ? r.anchor : [50, 50];
}

module.exports = {
  RIGS: RIGS, RIG_TYPES: RIG_TYPES, CHAR_TO_RIG: CHAR_TO_RIG,
  rigOf: rigOf, hasRig: hasRig, weaponStrokes: weaponStrokes, weaponStroke: weaponStroke, anchorOf: anchorOf
};
