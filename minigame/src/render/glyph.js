'use strict';
// 文字缓存：每个字每种样式只画一次，存成小图，之后直接贴图。
// 这个游戏的单位、敌人都是汉字，同屏几十上百个，每帧重新写一遍文字在中低端手机上会掉帧。
//
// 字体四套（2026-12-17 首页复刻新增 ui / brush，v3.1 新增 wei 新魏碑用于「斗」）：
//   kai（默认）：楷体/宋体，用于段位、棋盘「斗」「赵云」等水墨味文字；
//   brush：行楷优先（华文行楷），用于首页大标题等需要毛笔书法感的文字；
//   ui：黑体，用于首页按钮「开始游戏」、体力数字、底部标签等原版粗圆黑体位置。
// 手机上没有对应字体时按字体栈依次回退，最后退回 serif / sans-serif，不会报错。

var FONTS = {
  kai: '"KaiTi","STKaiti","Kaiti SC","SimSun",serif',
  brush: '"STXingkai","FZShuTi","KaiTi","STKaiti","Kaiti SC","SimSun",serif',
  wei: '"STXinwei","FZShuTi","STKaiti","KaiTi","Kaiti SC","SimSun",serif',
  ui: '"Microsoft YaHei","PingFang SC","Heiti SC","SimHei",sans-serif',
  // v0.6.15：棋子字专用。行楷优先（华文行楷 STXingkai），退回楷体；下面 get() 对 troop 不做 bold 合成加粗。
  // 原因：书法字靠笔画粗细出味，bold 会把笔锋糊成墨团（用户 2026-12-21 反馈"这是什么字体，太丑了"）。
  troop: '"STXingkai","Kaiti SC","STKaiti","KaiTi","SimSun",serif'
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
  // v0.6.15：troop 行楷不加粗，保留笔锋；其余字体维持原 bold 写法不变。
  var m = this.mctx, fstr = (font === 'troop' ? '' : 'bold ') + Math.round(size * k) + 'px ' + fam;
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
