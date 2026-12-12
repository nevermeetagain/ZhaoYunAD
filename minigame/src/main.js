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
  bootWechat: function () { return boot(new (require('./platform/wechat.js').WechatPlatform)()); },
  bootWeb: function () { return boot(new (require('./platform/web.js').WebPlatform)()); }
};
