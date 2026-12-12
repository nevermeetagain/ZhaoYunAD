'use strict';
// 画面绘制："纸上写字"的风格。只读游戏状态，不改任何东西。
var cfg = require('../config/index.js');
var layout = require('./layout.js');
var hints = require('../hints.js');
var Glyphs = require('./glyph.js').Glyphs;

var C = {
  paper: '#f4ecd8', board: '#eee2c6', ink: '#201d1a', inkSoft: '#5a4f42', inkDim: '#8f8270',
  cell: '#fbf6e8', cellLine: '#9a8a6c', locked: '#d6c7a4', lockedInk: '#a89a78',
  path: '#dccba2', pathLine: 'rgba(90,79,66,0.4)',
  gold: '#c8922a', goldDeep: '#a8741c', red: '#b83227', redDeep: '#8c221a',
  enemy: '#33475b', white: '#fffdf6', dim: 'rgba(32,29,26,0.74)'
};
var LEVEL_COLOR = ['', '#8d8d8d', '#3f9a52', '#2f6fd0', '#8e44ad', '#d4a017'];
var DIFF_NAME = { easy: '简单', normal: '普通' };
var TWO_PI = 6.2832;

var HELP_LINES = [
  '敌人沿路往下走，碰到阿斗就扣命（敌将一次扣 2 条）。命扣完就输；撑过全部 12 波后比谁剩的命多；一样多就加时，每一波谁先把怪清完谁赢。',
  '点【征兵】花馒头抽字，一次把备选栏抽满。没放上阵的备选，下次征兵时会被换掉。',
  '把字拖到亮着的格子上阵。刀、弓打单个敌人；枪能穿透一串；骑是范围伤害。',
  '两个一样的字拖到一起就合成更高级，最高 5 级。把一个字拖到另一个不一样的字上，是交换位置。',
  '金色的字是武将的名字。按顺序摆：后一个字放在前一个字的右边或下边，就能召唤武将。拖动金色字时，发金光的格子就是能召唤的位置。',
  '金色的字不会作废：抽到就存进下面的【字库】，随时再拿出来用。',
  '【铲】拖到锁着的格子上可以打开新格子。阿斗每被碰一下会补偿 10 个馒头，打死敌人也有馒头。'
];
var HOME_LINES = [
  '敌人沿路去抢阿斗，命扣完就输',
  '点【征兵】抽字，拖到格子上阵',
  '相同的字叠在一起 → 升级',
  '金色的字按顺序摆 → 召唤武将',
  '和电脑各守一城，看谁守得久'
];

function rr(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r), 0, TWO_PI); }

function hasHero(B, H) {
  for (var i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero' && B.units[i].hero === H) return true;
  return false;
}
function hasChar(B, H, idx) {
  var i;
  for (i = 0; i < B.units.length; i++) if (B.units[i].kind === 'char' && B.units[i].hero === H && B.units[i].charIdx === idx) return true;
  for (i = 0; i < B.tray.length; i++) if (B.tray[i] && B.tray[i].hero === H && B.tray[i].charIdx === idx) return true;
  return false;
}
// 场上有几个武将（武将召唤出来就不会离场，所以场上数就是一共召唤了几个）
function heroCount(B) {
  var n = 0;
  for (var i = 0; i < B.units.length; i++) if (B.units[i].kind === 'hero') n++;
  return n;
}

// 射程：兵种按等级，武将用自己的射程，名字字没有射程
function rangeOf(u) {
  if (u.kind === 'hero') return cfg.units.HEROES[u.hero].range;
  if (u.kind === 'troop') return cfg.units.TROOPS[u.type].levels[u.level - 1].range;
  return 0;
}

function Draw(platform) {
  this.g = new Glyphs(platform);
  this.paras = {};
}
Draw.prototype.setK = function (k) { this.g.setK(k); };

// ---------- 文字 ----------
Draw.prototype.t = function (ctx, text, x, y, size, color, stroke) { this.g.text(ctx, text, x, y, size, color, stroke); };
// 一整行文字（整行缓存成一张图），align 为 'left' 时 x 是左端
Draw.prototype.line = function (ctx, text, x, y, size, color, align) {
  var g = this.g.get(text, size, color);
  ctx.drawImage(g.canvas, align === 'left' ? x : x - g.w / 2, y - g.h / 2, g.w, g.h);
};
// 会频繁变化的数字直接写，不进缓存（否则每来一个新数字就多存一张图）
Draw.prototype.dyn = function (ctx, text, x, y, size, color, align) {
  ctx.font = 'bold ' + Math.round(size) + 'px sans-serif';
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
};
// 一段按宽度自动折行的文字，返回行数
Draw.prototype.para = function (ctx, text, x, y, maxW, size, color, lineH) {
  var key = text + '|' + maxW + '|' + size, lines = this.paras[key], i, ch, cur = '';
  if (!lines) {
    lines = [];
    ctx.font = 'bold ' + Math.round(size) + 'px sans-serif';
    for (i = 0; i < text.length; i++) {
      ch = text.charAt(i);
      if (cur && ctx.measureText(cur + ch).width > maxW) { lines.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) lines.push(cur);
    this.paras[key] = lines;
  }
  for (i = 0; i < lines.length; i++) this.line(ctx, lines[i], x, y + i * lineH, size, color, 'left');
  return lines.length;
};

Draw.prototype.background = function (ctx, L) {
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, L.W, L.H);
  ctx.fillStyle = 'rgba(200,146,42,0.07)';
  ctx.fillRect(0, 0, L.W, 6);
  ctx.fillRect(0, L.H - 6, L.W, 6);
};

Draw.prototype.shade = function (ctx, L) {
  ctx.fillStyle = C.dim;
  ctx.fillRect(0, 0, L.W, L.H);
};

// kind：primary 红底 / select 金底 / plain 白底 / ghost 透明白边
Draw.prototype.btn = function (ctx, r, label, kind, list, id) {
  var fill = kind === 'primary' ? C.red : kind === 'select' ? C.gold : kind === 'ghost' ? 'rgba(255,253,246,0.1)' : C.white;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = kind === 'ghost' ? C.white : C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  this.t(ctx, label, r.x + r.w / 2, r.y + r.h / 2 + 1, Math.min(32, r.h * 0.4), kind === 'plain' ? C.ink : C.white);
  if (list && id) list.push({ id: id, x: r.x, y: r.y, w: r.w, h: r.h });
  return r;
};

Draw.prototype.panel = function (ctx, L, h) {
  var x = 55, y = Math.max(L.safeTop + 20, (L.H - L.safeBottom - h) / 2);
  this.shade(ctx, L);
  rr(ctx, x, y, L.W - 110, h, 24);
  ctx.fillStyle = C.paper;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  return { x: x, y: y, w: L.W - 110, h: h };
};

// ---------- 棋盘 ----------
Draw.prototype.path = function (ctx, rect, map, cell) {
  var p, i, pts, x, y;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = C.path;
  ctx.lineWidth = cell * 0.62;
  for (p = 0; p < map.paths.length; p++) {
    pts = map.paths[p];
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      x = layout.px(rect, pts[i][0]);
      y = layout.py(rect, pts[i][1]);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([cell * 0.2, cell * 0.26]);
  ctx.strokeStyle = C.pathLine;
  ctx.lineWidth = 2;
  for (p = 0; p < map.paths.length; p++) {
    pts = map.paths[p];
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      x = layout.px(rect, pts[i][0]);
      y = layout.py(rect, pts[i][1]);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
};

Draw.prototype.glow = function (ctx, cr, color, stroke) {
  rr(ctx, cr.x + 2, cr.y + 2, cr.w - 4, cr.h - 4, cr.w * 0.12);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke(); }
};

// 攻击范围预览：圆心是格子中心，半径是射程
Draw.prototype.range = function (ctx, rect, cell, r) {
  var cx = layout.px(rect, (cell % 5) * 1000 + 500), cy = layout.py(rect, Math.floor(cell / 5) * 1000 + 500);
  circle(ctx, cx, cy, r / 1000 * rect.cell);
  ctx.fillStyle = 'rgba(47,111,208,0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(47,111,208,0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
};

Draw.prototype.adou = function (ctx, rect, battle, B) {
  var map = battle.map, cell = rect.cell, hp = cfg.eco.adouHp, i;
  // 阿斗画在路线终点上方一点，整个圆都落在棋盘里
  var x = layout.px(rect, map.adou[0]), y = layout.py(rect, Math.min(map.adou[1], 7000 - 440)), gap = cell * 0.2;
  circle(ctx, x, y, cell * 0.4);
  ctx.fillStyle = '#ffe9a8';
  ctx.fill();
  ctx.strokeStyle = C.goldDeep;
  ctx.lineWidth = Math.max(2, cell * 0.04);
  ctx.stroke();
  this.t(ctx, '阿斗', x, y + cell * 0.02, cell * 0.25, C.redDeep);
  for (i = 0; i < hp; i++) {
    circle(ctx, x - (hp - 1) * gap / 2 + i * gap, y - cell * 0.56, Math.max(3, cell * 0.065));
    ctx.fillStyle = i < B.adouHp ? C.red : 'rgba(32,29,26,0.15)';
    ctx.fill();
  }
};

Draw.prototype.unit = function (ctx, cr, u, game) {
  var s = cr.w, cx = cr.x + s / 2, cy = cr.y + s / 2, rules = cfg.units, lw = Math.max(2, s * 0.045), def, sk, bw;
  var picked = !!(game.pickCur && game.pickCur.from === 2 && game.pickCur.idx === u.cell);
  if (u.kind === 'hero') {
    def = rules.HEROES[u.hero];
    sk = def.skill;
    rr(ctx, cr.x + s * 0.06, cr.y + s * 0.06, s * 0.88, s * 0.88, s * 0.16);
    ctx.fillStyle = '#fff3cf';
    ctx.fill();
    ctx.strokeStyle = C.goldDeep;
    ctx.lineWidth = lw;
    ctx.stroke();
    this.t(ctx, def.name, cx, cy - s * 0.05, s * 0.31, C.redDeep);
    if (sk.kind !== 'passive') {                         // 技能冷却条
      bw = s * 0.6;
      ctx.fillStyle = 'rgba(32,29,26,0.15)';
      ctx.fillRect(cx - bw / 2, cr.y + s * 0.8, bw, Math.max(2, s * 0.05));
      ctx.fillStyle = C.gold;
      ctx.fillRect(cx - bw / 2, cr.y + s * 0.8, bw * (1 - u.skillCd / sk.every), Math.max(2, s * 0.05));
    }
  } else if (u.kind === 'char') {
    ctx.setLineDash([s * 0.1, s * 0.07]);
    rr(ctx, cr.x + s * 0.1, cr.y + s * 0.1, s * 0.8, s * 0.8, s * 0.14);
    ctx.fillStyle = 'rgba(200,146,42,0.14)';
    ctx.fill();
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.setLineDash([]);
    this.t(ctx, rules.HEROES[u.hero].name.charAt(u.charIdx), cx, cy, s * 0.46, C.goldDeep);
  } else {
    circle(ctx, cx, cy, s * 0.36);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.strokeStyle = LEVEL_COLOR[u.level] || C.ink;
    ctx.lineWidth = lw;
    ctx.stroke();
    this.t(ctx, rules.TROOPS[u.type].char, cx, cy + s * 0.01, s * 0.48, C.ink);
    circle(ctx, cx + s * 0.27, cy - s * 0.27, Math.max(6, s * 0.13));
    ctx.fillStyle = LEVEL_COLOR[u.level] || C.ink;
    ctx.fill();
    this.t(ctx, String(u.level), cx + s * 0.27, cy - s * 0.265, s * 0.18, C.white);
  }
  if (picked) this.glow(ctx, cr, 'rgba(200,146,42,0.25)', C.goldDeep);
};

Draw.prototype.enemy = function (ctx, rect, e, alpha, cell) {
  var def = cfg.enemies.ENEMIES[e.type], still = e.stun > 0;
  var ex = still ? e.x : e.px + (e.x - e.px) * alpha, ey = still ? e.y : e.py + (e.y - e.py) * alpha;
  var x = layout.px(rect, ex), y = layout.py(rect, ey), big = !!def.elite, size = cell * (big ? 0.58 : 0.42);
  if (y < rect.y - size) return;
  this.t(ctx, def.char, x, y, size, still ? C.goldDeep : (big ? C.redDeep : C.enemy), C.white);
  var bw = cell * (big ? 0.8 : 0.6), bh = Math.max(2, cell * 0.06), by = y - size * 0.64;
  ctx.fillStyle = 'rgba(32,29,26,0.35)';
  ctx.fillRect(x - bw / 2, by, bw, bh);
  ctx.fillStyle = big ? C.red : '#5aa84a';
  ctx.fillRect(x - bw / 2, by, bw * (e.hp / e.maxHp), bh);
};

// 一块棋盘：外框、路线、格子、阿斗、单位、敌人、特效
Draw.prototype.board = function (ctx, rect, battle, B, alpha, game) {
  var map = battle.map, cell = rect.cell, pad = Math.max(6, cell * 0.16), c, i, cr, u, k;
  var shake = game.shake[B.idx] > 0.02 ? game.shake[B.idx] * cell * 0.09 : 0;
  ctx.save();
  if (shake) ctx.translate(Math.round(Math.sin(game.time * 0.09) * shake), Math.round(Math.cos(game.time * 0.11) * shake));
  rr(ctx, rect.x - pad, rect.y - pad, rect.w + pad * 2, rect.h + pad * 2, cell * 0.22);
  ctx.fillStyle = B.dead ? '#e4d0c1' : C.board;
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  rr(ctx, rect.x, rect.y, rect.w, rect.h, cell * 0.08);
  ctx.clip();
  this.path(ctx, rect, map, cell);
  this.entries(ctx, rect, map, cell);
  for (c = 0; c < B.cells.length; c++) {
    if (map.pathCells[c]) continue;
    cr = layout.cellRect(rect, c, map);
    ctx.fillStyle = B.cells[c] === 0 ? C.locked : C.cell;
    ctx.fillRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
    ctx.strokeStyle = B.cells[c] === 0 ? 'rgba(154,138,108,0.35)' : 'rgba(154,138,108,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
    if (B.cells[c] === 0) this.t(ctx, '锁', cr.x + cr.w / 2, cr.y + cr.h / 2, cell * 0.27, C.lockedInk);
  }
  // 放置提示：绿色 = 可以放，金色 = 放了有额外好处（合成、开格、凑成武将）
  var pick = game.pickCur, tg = B.idx === 1 && pick ? hints.targets(battle, pick) : null, rng = 0;
  if (tg) {
    for (k in tg.soft) { cr = layout.cellRect(rect, +k, map); this.glow(ctx, cr, 'rgba(63,154,82,0.20)'); }
    for (k in tg.gold) { cr = layout.cellRect(rect, +k, map); this.glow(ctx, cr, 'rgba(200,146,42,' + (0.42 + Math.sin(game.time * 0.008) * 0.14).toFixed(3) + ')'); }
    var pu = pick.from === 2 ? B.cellUnit[pick.idx] : null, it = null;
    if (pu) rng = rangeOf(pu);
    else if (pick.cell >= 0) {
      it = pick.from === 1 ? B.tray[pick.idx] : B.hand[pick.idx];
      if (it && it.kind === 'troop') rng = rangeOf({ kind: 'troop', type: it.type, level: 1 });
    }
    if (rng) this.range(ctx, rect, pu ? pu.cell : pick.cell, rng);
  }
  this.adou(ctx, rect, battle, B);
  for (c = 0; c < B.cellUnit.length; c++) {
    u = B.cellUnit[c];
    if (u) { cr = layout.cellRect(rect, c, map); this.unit(ctx, cr, u, game); }
  }
  for (i = 0; i < B.enemies.length; i++) this.enemy(ctx, rect, B.enemies[i], alpha, cell);
  this.fxBoard(ctx, rect, game, B.idx);
  ctx.restore();
  ctx.restore();
};

// 这块棋盘上的特效。坐标存的是棋盘内的毫格，画的时候换算成屏幕位置
Draw.prototype.fxBoard = function (ctx, rect, game, bi) {
  var fx = game.fx, cell = rect.cell, i, f, p, r, cr, x1, y1, x2, y2, dx, dy;
  var X = function (v) { return layout.px(rect, v); };
  var Y = function (v) { return layout.py(rect, v); };
  for (i = 0; i < fx.length; i++) {
    f = fx[i];
    if (f.b !== bi) continue;
    p = f.t / f.dur;
    if (f.k === 'shot') {
      x1 = X(f.x1); y1 = Y(f.y1); x2 = X(f.x2); y2 = Y(f.y2);
      var a = p, b = Math.min(1, p + 0.35);
      ctx.strokeStyle = f.hero ? C.gold : 'rgba(32,29,26,0.75)';
      ctx.lineWidth = f.mode === 'single' ? 2 : 3;
      ctx.beginPath();
      ctx.moveTo(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a);
      ctx.lineTo(x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
      ctx.stroke();
    } else if (f.k === 'die') {
      r = cell * (0.2 + p * 0.35) * (f.big ? 1.8 : 1);
      circle(ctx, X(f.x), Y(f.y), r);
      ctx.strokeStyle = 'rgba(32,29,26,' + (0.6 * (1 - p)).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (f.k === 'ring') {
      cr = layout.cellRect(rect, f.c, game.battle.map);
      r = cell * (0.3 + p * 0.45) * (f.big ? 1.6 : 1);
      circle(ctx, cr.x + cr.w / 2, cr.y + cr.h / 2, r);
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (f.k === 'area') {
      r = f.r / 1000 * cell * (0.3 + p * 0.7);
      circle(ctx, X(f.x), Y(f.y), r);
      ctx.fillStyle = f.color;
      ctx.fill();
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (f.k === 'beam') {
      dx = X(f.x2) - X(f.x);
      dy = Y(f.y2) - Y(f.y);
      ctx.save();
      ctx.translate(X(f.x), Y(f.y));
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = 'rgba(200,146,42,' + (0.55 * (1 - p)).toFixed(3) + ')';
      ctx.fillRect(0, -f.w / 2000 * cell, Math.sqrt(dx * dx + dy * dy) * Math.min(1, p * 3 + 0.3), f.w / 1000 * cell);
      ctx.restore();
    } else if (f.k === 'text') {
      this.t(ctx, f.text, X(f.x), Y(f.y) - p * cell * 0.8, cell * 0.3, C.goldDeep);
    } else if (f.k === 'adou') {
      ctx.fillStyle = 'rgba(184,50,39,' + (0.28 * (1 - p)).toFixed(3) + ')';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  }
};

// ---------- 两侧信息与底部操作区 ----------
// 屏幕高的时候：武将榜横着排在两块棋盘之间
Draw.prototype.heroListH = function (ctx, r, B) {
  var order = cfg.units.HERO_ORDER, cy = r.y + r.h / 2, x = r.x + 86, slot = (r.w - 86) / order.length, i, k, def, got, own, sx;
  this.t(ctx, '武将榜', r.x + 30, cy, 19, C.inkSoft);
  for (i = 0; i < order.length; i++) {
    def = cfg.units.HEROES[order[i]];
    got = hasHero(B, order[i]);
    sx = x + i * slot;
    if (got) { rr(ctx, sx + 2, cy - 23, slot - 6, 46, 8); ctx.fillStyle = 'rgba(200,146,42,0.2)'; ctx.fill(); }
    this.t(ctx, def.name, sx + 24, cy, 20, got ? C.goldDeep : C.ink);
    for (k = 0; k < def.name.length; k++) {
      own = !got && hasChar(B, order[i], k);
      circle(ctx, sx + 52 + k * 24, cy, 9);
      ctx.fillStyle = own ? C.gold : 'rgba(255,253,246,0.7)';
      ctx.fill();
      ctx.strokeStyle = own ? C.goldDeep : C.cellLine;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      this.t(ctx, def.name.charAt(k), sx + 52 + k * 24, cy + 1, 12, own ? C.white : C.inkDim);
    }
  }
};

// 屏幕不高的时候：武将榜竖着排在自己棋盘左边
Draw.prototype.heroListV = function (ctx, r, B) {
  var order = cfg.units.HERO_ORDER, rowH = Math.min(44, (r.h - 40) / order.length), y = r.y, i, k, def, cy, own, got;
  this.t(ctx, '武将榜', r.x + 34, y + 12, 20, C.inkSoft);
  y += 34;
  if (rowH < 26) return;                                  // 屏幕太矮就只留标题
  for (i = 0; i < order.length; i++) {
    def = cfg.units.HEROES[order[i]];
    got = hasHero(B, order[i]);
    cy = y + i * rowH + rowH / 2;
    if (got) { rr(ctx, r.x, cy - rowH / 2 + 3, r.w - 4, rowH - 6, 8); ctx.fillStyle = 'rgba(200,146,42,0.2)'; ctx.fill(); }
    this.t(ctx, def.name, r.x + 36, cy, 21, got ? C.goldDeep : C.ink);
    for (k = 0; k < def.name.length; k++) {
      own = !got && hasChar(B, order[i], k);
      circle(ctx, r.x + 86 + k * 28, cy, 10);
      ctx.fillStyle = own ? C.gold : 'rgba(255,253,246,0.7)';
      ctx.fill();
      ctx.strokeStyle = own ? C.goldDeep : C.cellLine;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      this.t(ctx, def.name.charAt(k), r.x + 86 + k * 28, cy + 1, 13, own ? C.white : C.inkDim);
    }
  }
};

// 自己这边的状态（棋盘左侧）：阿斗还剩几条命、召唤了几个武将
Draw.prototype.myStatus = function (ctx, r, B, game) {
  var x = r.x + r.w / 2, y = r.y + 4, hp = cfg.eco.adouHp, i;
  this.t(ctx, '命', x, y + 12, 20, C.inkSoft);
  for (i = 0; i < hp; i++) {
    circle(ctx, x, y + 44 + i * 26, 9);
    ctx.fillStyle = i < B.adouHp ? C.red : 'rgba(32,29,26,0.12)';
    ctx.fill();
  }
  this.t(ctx, '武将', x, y + 204, 20, C.inkSoft);
  this.dyn(ctx, String(heroCount(B)), x, y + 236, 24, C.ink);
};

Draw.prototype.stats = function (ctx, r, B, game) {
  var x = r.x + r.w / 2, y = r.y + 4;
  this.t(ctx, '馒头', x, y + 12, 20, C.inkSoft);
  this.dyn(ctx, String(B.gold), x, y + 50, 40, C.goldDeep);
  this.t(ctx, '波次', x, y + 100, 20, C.inkSoft);
  this.dyn(ctx, game.waveText(B), x, y + 132, 24, C.ink);
  this.t(ctx, '击杀', x, y + 180, 20, C.inkSoft);
  this.dyn(ctx, String(B.kills), x, y + 212, 24, C.ink);
};

Draw.prototype.slot = function (ctx, r, empty, selected) {
  rr(ctx, r.x, r.y, r.w, r.h, 12);
  ctx.fillStyle = empty ? 'rgba(255,253,246,0.35)' : C.white;
  ctx.fill();
  if (empty) {
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = C.cellLine;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.strokeStyle = C.inkSoft;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (selected) { ctx.strokeStyle = C.goldDeep; ctx.lineWidth = 4; ctx.stroke(); }
};

// 备选栏 / 字库里的一个物品。small：字库里的小格子
Draw.prototype.item = function (ctx, r, it, small) {
  var s = r.w, cx = r.x + s / 2, cy = r.y + s * 0.4;
  if (it.kind === 'troop') this.t(ctx, cfg.units.TROOPS[it.type].char, cx, cy, s * 0.5, C.ink);
  else if (it.kind === 'shovel') this.t(ctx, '铲', cx, cy, s * 0.48, '#7a5a3a');
  else {
    this.t(ctx, cfg.units.HEROES[it.hero].name.charAt(it.charIdx), cx, cy, s * 0.46, C.goldDeep);
    this.t(ctx, cfg.units.HEROES[it.hero].name, cx, r.y + s - (small ? 9 : 11), small ? 14 : 16, C.inkSoft);
  }
};

// 字库右边的操作提示，随当前选中的东西变化
Draw.prototype.hintText = function (ctx, r, game) {
  var lines, pick = game.pickCur, B = game.battle.boards[1], it, i;
  if (!pick) lines = ['拖到亮格子上阵', '一样的字叠在一起升级', '金色字按顺序摆放', '（右或下）召唤武将'];
  else {
    it = pick.from === 2 ? B.cellUnit[pick.idx] : pick.from === 1 ? B.tray[pick.idx] : B.hand[pick.idx];
    if (it && it.kind === 'shovel') lines = ['铲子：拖到锁着的格子', '可以打开新格子'];
    else if (it && it.kind === 'char') lines = ['「' + cfg.units.HEROES[it.hero].name + '」的名字字', '拖到金光格子里', '就能召唤武将'];
    else if (it) lines = [cfg.units.TROOPS[it.type].char + '：拖到绿格子上阵', '拖到同一样的字上升级'];
  }
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.inkSoft;
  for (i = 0; i < lines.length; i++) ctx.fillText(lines[i], r.x, r.y + 10 + i * 21);
};

Draw.prototype.hud = function (ctx, L, game) {
  var B = game.battle.boards[1], i, r, it;
  var cost = B.summonCost(), ok = B.gold >= cost && !game.battle.ended;
  r = L.summon;
  rr(ctx, r.x, r.y, r.w, r.h, 16);
  ctx.fillStyle = ok ? C.red : '#b3a68c';
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  this.t(ctx, '征兵', r.x + r.w / 2, r.y + 33, 38, C.white);
  this.t(ctx, cost + ' 馒头', r.x + r.w / 2, r.y + 73, 19, C.white);
  for (i = 0; i < L.hand.length; i++) {
    r = L.hand[i];
    it = B.hand[i];
    this.slot(ctx, r, !it, game.isPicked(0, i));
    if (it) this.item(ctx, r, it, 0);
  }
  this.t(ctx, '字库', 54, L.tray[0].y + L.tray[0].h / 2, 20, C.inkSoft);
  for (i = 0; i < L.tray.length; i++) {
    r = L.tray[i];
    it = B.tray[i];
    this.slot(ctx, r, !it, game.isPicked(1, i));
    if (it) this.item(ctx, r, it, 1);
  }
  this.hintText(ctx, L.hint, game);
};

// 手指底下跟着走的那个字，画在手指上方，免得被手指挡住
Draw.prototype.dragGhost = function (ctx, L, game) {
  var d = game.drag;
  if (!d || !d.moved) return;
  var B = game.battle.boards[1], it = d.from === 2 ? B.cellUnit[d.idx] : d.from === 1 ? B.tray[d.idx] : B.hand[d.idx];
  if (!it) return;
  var s = L.hand[0].w * 1.1, r = { x: d.x - s / 2, y: d.y - s - 16, w: s, h: s };
  ctx.save();
  ctx.globalAlpha = 0.92;
  this.slot(ctx, r, 0, 1);
  this.item(ctx, r, it, 0);
  ctx.restore();
};

Draw.prototype.pauseBtn = function (ctx, L) {
  var P = L.pause;
  circle(ctx, P.x, P.y, P.r);
  ctx.fillStyle = 'rgba(255,253,246,0.9)';
  ctx.fill();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.fillRect(P.x - 9, P.y - 11, 6, 22);
  ctx.fillRect(P.x + 3, P.y - 11, 6, 22);
};

// 中间的横幅（波次、胜负）和下面一行小字（操作提示、出错原因）
Draw.prototype.banner = function (ctx, L, game) {
  var m = L.mid, now = game.time, left, by = m.h > 80 ? 22 : 18;
  if (game.banner && now < game.bannerAt) {
    left = game.bannerAt - now;
    ctx.globalAlpha = left < 300 ? left / 300 : 1;
    this.t(ctx, game.banner, L.W / 2, m.y + by, 30, C.ink, C.paper);
    ctx.globalAlpha = 1;
  }
  if (game.toastMsg && now < game.toastAt) {
    left = game.toastAt - now;
    ctx.globalAlpha = left < 300 ? left / 300 : 1;
    this.t(ctx, game.toastMsg, L.W / 2, m.y + by + 24, 18, C.redDeep, C.paper);
    ctx.globalAlpha = 1;
  }
  // 加时赛：两边各自清完没有（加时赛开始前的空档里还没开打，不显示）
  var bt = game.battle;
  if (bt && bt.phase === 2 && bt.boards[1].wave > bt.waveCount && !(game.banner && now < game.bannerAt)) {
    var w = bt.boards[1].wave, done0 = bt.boards[0].clearTick[w] !== undefined, done1 = bt.boards[1].clearTick[w] !== undefined;
    this.dyn(ctx, done0 ? '对手：已清完' : '对手：清怪中…', 118, m.y + by, 19, C.inkSoft);
    this.dyn(ctx, done1 ? '我：已清完' : '我：清怪中…', L.W - 118, m.y + by, 19, done1 ? C.red : C.inkSoft);
  }
};

// 敌人从哪里进来：每条路线的入口画一个红色小箭头
Draw.prototype.entries = function (ctx, rect, map, cell) {
  var p, x;
  ctx.fillStyle = C.red;
  for (p = 0; p < map.paths.length; p++) {
    x = layout.px(rect, map.paths[p][0][0]);
    ctx.beginPath();
    ctx.moveTo(x - cell * 0.13, rect.y + 2);
    ctx.lineTo(x + cell * 0.13, rect.y + 2);
    ctx.lineTo(x, rect.y + cell * 0.22);
    ctx.closePath();
    ctx.fill();
  }
};

// ---------- 整屏 ----------
Draw.prototype.battle = function (ctx, L, game, alpha) {
  var battle = game.battle, map = battle.map, o = L.opp, opp = battle.boards[0];
  this.line(ctx, map.name, 24, L.safeTop + 44, 26, C.ink, 'left');
  this.line(ctx, '电脑 · ' + DIFF_NAME[game.match.difficulty], 24, L.safeTop + 76, 18, C.inkSoft, 'left');
  this.t(ctx, '对手', o.x - 74, o.y + o.h / 2 - 15, 20, C.inkSoft);
  this.line(ctx, '命 ' + opp.adouHp, o.x - 74, o.y + o.h / 2 + 15, 22, C.ink, 'center');
  this.t(ctx, '波次', o.x + o.w + 62, o.y + o.h / 2 - 15, 18, C.inkSoft);
  this.dyn(ctx, game.waveText(opp), o.x + o.w + 62, o.y + o.h / 2 + 15, 22, C.ink);
  this.board(ctx, o, battle, opp, alpha, game);
  this.board(ctx, L.mine, battle, battle.boards[1], alpha, game);
  if (L.strip) {
    this.heroListH(ctx, L.strip, battle.boards[1]);
    this.myStatus(ctx, L.left, battle.boards[1], game);
  } else this.heroListV(ctx, L.left, battle.boards[1]);
  this.stats(ctx, L.right, battle.boards[1], game);
  this.hud(ctx, L, game);
  this.pauseBtn(ctx, L);
  this.dragGhost(ctx, L, game);
  this.banner(ctx, L, game);
  return this.overlay(ctx, L, game);
};

Draw.prototype.home = function (ctx, L, game) {
  var d = game.data, W = L.W, cx = W / 2, buttons = [], r, i, h = L.H - L.safeBottom;
  // 内容整体上下居中：屏幕越高，越要往下挪，不然下面空一大片
  var y = L.safeTop + 34 + Math.max(0, Math.floor((h - L.safeTop - 960) / 2));
  this.t(ctx, '守阿斗', cx, y + 66, 104, C.ink);
  this.t(ctx, '文字合成 · 守城对战', cx, y + 146, 28, C.inkSoft);
  r = { x: 55, y: y + 190, w: W - 110, h: 236 };
  rr(ctx, r.x, r.y, r.w, r.h, 18);
  ctx.fillStyle = 'rgba(255,253,246,0.72)';
  ctx.fill();
  ctx.strokeStyle = C.inkSoft;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  for (i = 0; i < HOME_LINES.length; i++) this.line(ctx, HOME_LINES[i], cx, r.y + 30 + i * 42, 23, C.ink, 'center');
  y = r.y + r.h + 30;
  this.t(ctx, '电脑对手', cx, y + 4, 20, C.inkSoft);
  this.btn(ctx, { x: cx - 216, y: y + 24, w: 206, h: 62 }, '简单', d.difficulty === 'easy' ? 'select' : 'plain', buttons, 'diff:easy');
  this.btn(ctx, { x: cx + 10, y: y + 24, w: 206, h: 62 }, '普通', d.difficulty === 'normal' ? 'select' : 'plain', buttons, 'diff:normal');
  y += 112;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 104 }, '开始', 'primary', buttons, 'start');
  y += 134;
  this.btn(ctx, { x: cx - 150, y: y, w: 300, h: 64 }, '玩法说明', 'plain', buttons, 'help');
  y += 110;
  if (d.plays > 0) {
    this.dyn(ctx, '已玩 ' + d.plays + ' 局 · 赢了 ' + d.wins + ' 局 · 最远坚持到第 ' + d.bestWave + ' 波', cx, y, 19, C.inkSoft);
    y += 34;
  }
  this.t(ctx, '原型版本 · 暂定名 · 无广告无内购', cx, h - 26, 17, C.inkDim);
  return buttons;
};

Draw.prototype.help = function (ctx, L, game) {
  var buttons = [], p = this.panel(ctx, L, Math.min(L.H - L.safeTop - L.safeBottom - 60, 760));
  var y = p.y + 44, i, n;
  this.t(ctx, '怎么玩', L.W / 2, y, 40, C.ink);
  y += 44;
  for (i = 0; i < HELP_LINES.length; i++) {
    this.t(ctx, String(i + 1), p.x + 36, y + 13, 22, C.goldDeep);
    n = this.para(ctx, HELP_LINES[i], p.x + 62, y + 13, p.w - 62 - 34, 21, C.ink, 30);
    y += n * 30 + 12;
  }
  this.btn(ctx, { x: L.W / 2 - 210, y: p.y + p.h - 118, w: 420, h: 84 }, '知道了', 'primary', buttons, 'closeHelp');
  return buttons;
};

Draw.prototype.pause = function (ctx, L, game) {
  var buttons = [], p = this.panel(ctx, L, 470), cx = L.W / 2, y = p.y + 70;
  this.t(ctx, '暂停', cx, y, 44, C.ink);
  y += 56;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 76 }, '继续', 'primary', buttons, 'resume');
  y += 96;
  this.btn(ctx, { x: cx - 210, y: y, w: 420, h: 62 }, '玩法说明', 'plain', buttons, 'help');
  y += 78;
  this.btn(ctx, { x: cx - 210, y: y, w: 200, h: 62 }, '重新开始', 'plain', buttons, 'restart');
  this.btn(ctx, { x: cx + 10, y: y, w: 200, h: 62 }, '回主页', 'plain', buttons, 'home');
  return buttons;
};

Draw.prototype.result = function (ctx, L, game) {
  var r = game.result, me = game.battle.boards[1], buttons = [], p = this.panel(ctx, L, 520), cx = L.W / 2, i;
  var win = r.winner === 1, tie = r.winner === -1, y = p.y + 78, count = cfg.enemies.WAVES.count;
  var endWave = r.wave || 0, wave = Math.min(endWave, count), secs = Math.floor(r.tick * cfg.eco.tickMs / 1000);
  var sub;
  if (r.reason === 'race') sub = tie ? '加时赛里每一波都和对手同时清完，不分胜负' : win ? '加时赛：你比对手先把怪清完了' : '加时赛：对手比你先把怪清完了';
  else if (r.reason === 'clear') sub = tie ? '双方都守住了全部波次，剩下的命一样多' : win ? '双方都守住了全部波次，你剩下的命更多' : '双方都守住了全部波次，但对手剩下的命更多';
  else if (game.battle.phase === 2) sub = tie ? '加时赛里两个阿斗同时被抢走了' : win ? '加时赛里对手的阿斗先被抢走了' : '加时赛里你的阿斗先被抢走了';
  else sub = tie ? '两个阿斗同时被抢走了' : win ? '对手的阿斗先被抢走了' : '阿斗被抢走了';
  this.t(ctx, win ? '胜利' : tie ? '平局' : '惜败', cx, y, 72, win ? C.red : C.ink);
  y += 62;
  this.t(ctx, sub, cx, y, 22, C.inkSoft);
  y += 44;
  var rows = [
    '用时  ' + Math.floor(secs / 60) + ' 分 ' + (secs % 60) + ' 秒',
    '打到  ' + (endWave > count ? '加时赛第 ' + (endWave - count) + ' 波' : '第 ' + wave + ' / ' + count + ' 波'),
    '召唤武将  ' + heroCount(me) + ' 个',
    '击杀敌人  ' + me.kills + ' 个'
  ];
  for (i = 0; i < rows.length; i++) { this.dyn(ctx, rows[i], cx, y + i * 40, 24, C.ink); }
  this.btn(ctx, { x: cx - 215, y: p.y + p.h - 124, w: 205, h: 84 }, '再来一局', 'primary', buttons, 'restart');
  this.btn(ctx, { x: cx + 10, y: p.y + p.h - 124, w: 205, h: 84 }, '回主页', 'plain', buttons, 'home');
  return buttons;
};

Draw.prototype.overlay = function (ctx, L, game) {
  if (game.overlay === 'home') return this.home(ctx, L, game);
  if (game.overlay === 'help') return this.help(ctx, L, game);
  if (game.overlay === 'pause') return this.pause(ctx, L, game);
  if (game.overlay === 'result') return this.result(ctx, L, game);
  return [];
};

module.exports = { Draw: Draw, C: C };
