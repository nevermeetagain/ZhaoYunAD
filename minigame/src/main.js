'use strict';
// 启动入口：选一个平台适配层，交给游戏外壳。微信和网页用同一份游戏代码。
var Game = require('./game.js').Game;

function boot(platform) {
  var game = new Game(platform);
  game.start();
  return game;
}

module.exports = {
  boot: boot,
  bootWechat: function () {
    var p = new (require('./platform/wechat.js').WechatPlatform)(), game = boot(p);
    if (p.expose) p.expose(game);
    return game;
  },
  // 网页版把游戏对象挂在 window 上（名字是 __zyad），方便在浏览器控制台和自动化测试里查看局面
  bootWeb: function () {
    var p = new (require('./platform/web.js').WebPlatform)(), game = boot(p);
    if (p.expose) p.expose(game);
    return game;
  }
};
