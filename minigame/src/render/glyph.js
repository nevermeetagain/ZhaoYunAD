'use strict';
// 文字缓存：每个字每种样式只画一次，存成小图，之后直接贴图。
// 这个游戏的单位、敌人都是汉字，同屏几十上百个，每帧重新写一遍文字在中低端手机上会掉帧。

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
// 字体优先用楷体/宋体，贴近原版的水墨书法；系统没有时退回 serif，最后才是 sans-serif。
Glyphs.prototype.get = function (text, size, color, stroke) {
  var k = this.k;
  size = Math.round(size);
  var key = text + '|' + size + '|' + color + '|' + (stroke || '');
  var g = this.cache[key];
  if (g) return g;
  var m = this.mctx, font = 'bold ' + Math.round(size * k) + 'px "KaiTi","STKaiti","Kaiti SC","SimSun",serif';
  m.font = font;
  var w = Math.ceil(m.measureText(text).width) + Math.ceil(8 * k);
  var h = Math.ceil(size * 1.4 * k);
  var c = this.p.createCanvas();
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  var x = c.getContext('2d');
  x.font = font;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  if (stroke) {
    x.lineJoin = 'round';
    x.lineWidth = Math.max(2, Math.round(size * 0.16 * k));
    x.strokeStyle = stroke;
    x.strokeText(text, w / 2, h / 2);
  }
  x.fillStyle = color;
  x.fillText(text, w / 2, h / 2);
  g = { canvas: c, w: w / k, h: h / k };
  this.cache[key] = g;
  return g;
};

// 以 (x, y) 为中心写一段文字
Glyphs.prototype.text = function (ctx, text, x, y, size, color, stroke) {
  var g = this.get(text, size, color, stroke);
  ctx.drawImage(g.canvas, x - g.w / 2, y - g.h / 2, g.w, g.h);
};

module.exports = { Glyphs: Glyphs };
