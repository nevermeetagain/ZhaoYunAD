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

WechatPlatform.prototype.vibrate = function () {
  try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* 不支持就算了 */ }
};

// 分享：只提供中性的转发入口，不带任何奖励（微信禁止用奖励诱导分享）。
WechatPlatform.prototype.setupShare = function (title) {
  this.shareTitle = title;
  try {
    wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage'] });
    wx.onShareAppMessage(function () { return { title: title }; });
  } catch (e) { /* 低版本基础库不支持 */ }
};

// 只提供中性转发，不承诺体力、刀币或道具奖励。
WechatPlatform.prototype.share = function (title) {
  try {
    wx.shareAppMessage({ title: title || this.shareTitle || '守阿斗：文字合成守城' });
    return true;
  } catch (e) { return false; }
};

WechatPlatform.prototype.copyText = function (text) {
  try { wx.setClipboardData({ data: String(text) }); return true; } catch (e) { return false; }
};

module.exports = { WechatPlatform: WechatPlatform };
