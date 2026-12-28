'use strict';
// 平台适配层：微信小游戏。游戏的其他部分不直接调用 wx.*，只用这里提供的接口，
// 换一个平台（比如网页预览）只需要换掉这一个文件。

function WechatPlatform() {
  this._screen = null;
  this._info = null;
  this._resize = null;
}

WechatPlatform.prototype.createCanvas = function () {
  if (!this._screen) {
    this._screen = wx.createCanvas();        // 第一次调用得到的是屏幕画布
    var self = this;
    if (wx.onWindowResize) {
      wx.onWindowResize(function () {
        self._info = null;
        if (self._resize) self._resize();
      });
    }
  } else return wx.createCanvas();           // 之后调用得到离屏画布
  return this._screen;
};

// 屏幕信息。宽高是逻辑像素；safeTop / safeBottom 是刘海和底部指示条要避开的距离。
WechatPlatform.prototype.stage = function () {
  if (!this._info) {
    var win = null, dev = null, sys = null;
    try { sys = wx.getSystemInfoSync(); } catch (e) { sys = {}; }
    try { win = wx.getWindowInfo ? wx.getWindowInfo() : null; } catch (e) { win = null; }
    if (!win) win = sys;
    try { dev = wx.getDeviceInfo ? wx.getDeviceInfo() : null; } catch (e) { dev = null; }
    if (!dev) dev = sys;
    var safe = win.safeArea || null;
    this._info = {
      width: win.windowWidth || 375,
      height: win.windowHeight || 667,
      pixelRatio: win.pixelRatio || 2,
      platform: dev.platform || 'unknown',
      benchmarkLevel: dev.benchmarkLevel || 0,
      safeTop: safe ? safe.top : 0,
      safeBottom: safe ? Math.max(0, (win.windowHeight || 0) - safe.bottom) : 0
    };
  }
  return this._info;
};

WechatPlatform.prototype.now = function () { return Date.now(); };
WechatPlatform.prototype.requestFrame = function (cb) { requestAnimationFrame(cb); };

function points(e) {
  var r = [], i, t;
  for (i = 0; i < e.changedTouches.length; i++) {
    t = e.changedTouches[i];
    r.push({ x: t.clientX, y: t.clientY, id: t.identifier });
  }
  return r;
}
WechatPlatform.prototype.onTouchStart = function (cb) { wx.onTouchStart(function (e) { cb(points(e)); }); };
WechatPlatform.prototype.onTouchMove = function (cb) { wx.onTouchMove(function (e) { cb(points(e)); }); };
WechatPlatform.prototype.onTouchEnd = function (cb) { wx.onTouchEnd(function (e) { cb(points(e)); }); };
WechatPlatform.prototype.onTouchCancel = function (cb) { wx.onTouchCancel(function (e) { cb(points(e)); }); };
WechatPlatform.prototype.onShow = function (cb) { wx.onShow(cb); };
WechatPlatform.prototype.onHide = function (cb) { wx.onHide(cb); };
WechatPlatform.prototype.onResize = function (cb) { this._resize = cb; };

WechatPlatform.prototype.storageGet = function (key) {
  try { return wx.getStorageSync(key); } catch (e) { return null; }
};
WechatPlatform.prototype.storageSet = function (key, value) {
  try { wx.setStorageSync(key, value); return true; } catch (e) { return false; }
};

// 后台地图轮换配置（启停 + 顺序）：原型没有服务端，约定读取本地存储键 zyad_map_rotation 的 JSON；
// 以后接真实后台时，只需要在这个函数里 wx.request 拉取并把返回 JSON 交给上层（其余代码不用改）。
WechatPlatform.prototype.getMapRotationConfig = function () {
  try { return wx.getStorageSync('zyad_map_rotation') || null; } catch (e) { return null; }
};

WechatPlatform.prototype.vibrate = function () {
  try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* 不支持就算了 */ }
};

// 分享：只提供中性的转发入口，不带任何奖励（微信禁止用奖励诱导分享）。
WechatPlatform.prototype.setupShare = function (title) {
  var self = this;
  this.shareTitle = title;
  this.shareQuery = '';
  try {
    wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage'] });
    wx.onShareAppMessage(function () { return { title: self.shareTitle || title, query: self.shareQuery || '' }; });
  } catch (e) { /* 低版本基础库不支持 */ }
};

// 分享可带 query（好友约战码 / 应战结果码）；query 全是 ASCII，直接放在启动参数里。
WechatPlatform.prototype.share = function (title, query) {
  try {
    this.shareQuery = query || '';
    wx.shareAppMessage({ title: title || this.shareTitle || '守阿斗：文字合成守城', query: this.shareQuery });
    return true;
  } catch (e) { return false; }
};

// 启动参数（好友从分享卡片点进来时带 duel=约战码 / duelres=应战结果码）
WechatPlatform.prototype.getLaunchQuery = function () {
  var q = null, i, out = {};
  try { q = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync().query : null; } catch (e) { q = null; }
  if (q && typeof q === 'object') {
    for (i in q) if (Object.prototype.hasOwnProperty.call(q, i)) out[i] = q[i];
  }
  return out;
};

// 真人匹配钩子：当前原型没有服务端匹配池，按约定等满 timeoutMs 后回调 null，
// 由 game.js 落到"相同地图、同段位镜像"。以后接上服务端只要在这里回调真实对手即可。
WechatPlatform.prototype.findRealMatch = function (opts, cb) {
  var ms = opts && opts.timeoutMs > 0 ? opts.timeoutMs : 0;
  setTimeout(function () { cb(null); }, ms);
};

// 激励视频占位：当前原型未接广告位，直接回调成功；adReady=false 时界面不显示任何广告入口。
// 2026-12-28 审查 E3：真正接入微信激励视频后，再把 adReady 置 true 并替换 showAd。
WechatPlatform.prototype.adReady = false;
WechatPlatform.prototype.showAd = function (cb) {
  if (cb) cb(true);
};

WechatPlatform.prototype.copyText = function (text) {
  try { wx.setClipboardData({ data: String(text) }); return true; } catch (e) { return false; }
};

// 只在开发者工具的模拟器里把游戏对象挂到 GameGlobal 上，方便自动化测试；真机不暴露。
WechatPlatform.prototype.expose = function (game) {
  try { if (typeof GameGlobal !== 'undefined') GameGlobal.__zyad = game; } catch (e) { /* 忽略 */ }
};

// ---------- 声音：用微信的 WebAudioContext 现场合成，不打包音频文件 ----------
WechatPlatform.prototype._audio = function () {
  if (this._ac !== undefined) return this._ac;
  try { this._ac = wx.createWebAudioContext ? wx.createWebAudioContext() : null; } catch (e) { this._ac = null; }
  return this._ac;
};
WechatPlatform.prototype.audioInit = function () {
  var ac = this._audio();
  try { if (ac && ac.resume) ac.resume(); } catch (e) { /* 忽略 */ }
};
WechatPlatform.prototype.sound = function (name, volume) {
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
  } catch (e) { /* 低版本基础库不支持就算了 */ }
};
WechatPlatform.prototype.music = function (volume) {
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

module.exports = { WechatPlatform: WechatPlatform };
