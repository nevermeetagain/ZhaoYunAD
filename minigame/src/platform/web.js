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

// 后台地图轮换配置（启停 + 顺序）：原型没有服务端，约定读取本地存储键 zyad_map_rotation 的 JSON；
// 以后接真实后台时，只需要在这个函数里请求服务端并把返回的 JSON 交给上层（其余代码不用改）。
WebPlatform.prototype.getMapRotationConfig = function () {
  try { return window.localStorage.getItem('zyad_map_rotation'); } catch (e) { return null; }
};

WebPlatform.prototype.vibrate = function () { /* 网页没有震动 */ };
WebPlatform.prototype.setupShare = function () { /* 网页没有分享 */ };
// 网页版把"分享"做成复制带约战参数的链接，方便本地自测好友约战流程。
WebPlatform.prototype.share = function (title, query) {
  var url = window.location.href.split('#')[0].split('?')[0], key = '';
  this.shareQuery = query || '';
  if (query) {
    url += '?' + query + '#' + query;
  }
  try {
    if (navigator.clipboard) navigator.clipboard.writeText(url);
  } catch (e) { /* 忽略 */ }
  return true;
};
WebPlatform.prototype.getLaunchQuery = function () {
  var out = {}, q = {}, parts, i, kv, search;
  try { search = window.location.search.replace(/^\?/, ''); } catch (e) { search = ''; }
  if (search) {
    parts = search.split('&');
    for (i = 0; i < parts.length; i++) {
      kv = parts[i].split('=');
      if (kv[0]) q[kv[0]] = decodeURIComponent(kv[1] || '');
    }
  }
  if (!q.duel && !q.duelres && window.location.hash.indexOf('duel=') >= 0) {
    parts = window.location.hash.replace(/^#/, '').split('&');
    for (i = 0; i < parts.length; i++) {
      kv = parts[i].split('=');
      if (kv[0] === 'duel' || kv[0] === 'duelres') q[kv[0]] = decodeURIComponent(kv[1] || '');
    }
  }
  for (i in q) if (Object.prototype.hasOwnProperty.call(q, i)) out[i] = q[i];
  return out;
};
WebPlatform.prototype.findRealMatch = function (opts, cb) {
  var ms = opts && opts.timeoutMs > 0 ? opts.timeoutMs : 0;
  setTimeout(function () { cb(null); }, ms);
};
// 激励视频占位：当前原型未接广告位，直接回调成功；adReady=false 时界面不显示任何广告入口。
// 2026-12-28 审查 E3：以后真正接广告 SDK 后，再把这个开关置 true 并替换 showAd 实现。
WebPlatform.prototype.adReady = false;
WebPlatform.prototype.showAd = function (cb) { if (cb) cb(true); };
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
