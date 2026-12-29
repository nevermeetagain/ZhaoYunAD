'use strict';
// 2026-12-29 WD-184：后台配置服务端地址（部署时填一次，所有玩家共用）。
// 例如 'https://your-domain.com'；留空则只读本机存储，不发任何网络请求。
// 微信小游戏上线前，还需把这个域名加入 MP 后台「开发管理 → 开发设置 → 服务器域名 → request 合法域名」。
// 调试期可在微信开发者工具「详情 → 本地设置」勾选「不校验合法域名」。
var ADMIN_SERVER_URL = '';

module.exports = { ADMIN_SERVER_URL: ADMIN_SERVER_URL };
