'use strict';
// 2026-12-29 WD-184：后台配置服务端（零依赖，可直接部署到自己的服务器）。
// 网页后台 POST 配置到此服务（需管理员令牌），微信小游戏 GET 同一份配置写入本地 storage，
// 再由 game.js 现有的 syncAdmin 每秒同步链路生效；规则层与 config 数值完全不变。
//
// 用法：
//   node tools/admin-server.js --port 8081 --host 0.0.0.0 --token 你的管理员口令
// 也可用环境变量：ZYAD_ADMIN_PORT / ZYAD_ADMIN_HOST / ZYAD_ADMIN_TOKEN / ZYAD_ADMIN_DATA
// GET  /api/health        健康检查（公开）
// GET  /api/admin-config  读取当前配置（公开，玩家端只读；未配置时 config=null）
// POST /api/admin-config  写入配置（必须带 X-Admin-Token 或 Authorization: Bearer <token>）

var http = require('http');
var fs = require('fs');
var path = require('path');
var adminMod = require('../minigame/src/admin.js');
var cfg = require('../minigame/src/config/index.js');

var MAX_BODY = 256 * 1024; // 配置体上限 256KB，防止恶意大包

function parseArgs(argv) {
  var out = {}, i, k, v;
  for (i = 0; i < argv.length; i++) {
    if (argv[i].charAt(0) === '-' && argv[i].charAt(1) === '-') {
      k = argv[i].slice(2);
      v = argv[i + 1];
      if (v && v.charAt(0) !== '-') { out[k] = v; i++; }
      else out[k] = true;
    }
  }
  return out;
}

function cors(res) {
  // 后台页面可能和游戏、服务端不同源，开放跨域；写入靠管理员令牌而不是靠同源策略
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token, Authorization');
  res.setHeader('Cache-Control', 'no-store');
}

function send(res, code, obj) {
  cors(res);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readStored(dataFile) {
  try {
    var raw = fs.readFileSync(dataFile, 'utf8');
    var obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return null;
    return {
      config: adminMod.normalize(obj.config !== undefined ? obj.config : obj),
      updatedAt: Number(obj.updatedAt) || 0
    };
  } catch (e) {
    return null;
  }
}

function checkToken(req, token) {
  if (!token) return true; // 仅本地预览服务器允许无令牌（它只监听 127.0.0.1）
  var got = req.headers['x-admin-token'] || '';
  var auth = req.headers['authorization'] || '';
  if (typeof got === 'string' && got === token) return true;
  if (typeof auth === 'string' && auth.indexOf('Bearer ') === 0 && auth.slice(7) === token) return true;
  return false;
}

function readBody(req, cb) {
  var chunks = [], size = 0, done = false;
  function fail() { if (!done) { done = true; cb(null); } }
  req.on('data', function (chunk) {
    if (done) return;
    size += chunk.length;
    if (size > MAX_BODY) { fail(); return; }
    chunks.push(chunk);
  });
  req.on('end', function () { if (!done) { done = true; cb(Buffer.concat(chunks).toString('utf8')); } });
  req.on('error', fail);
}

// 返回 true 表示已处理该请求；false 表示不是本服务的接口（交给静态文件服务器）
function handleApi(req, res, opts) {
  var p = (req.url || '').split('?')[0];
  if (p !== '/api/admin-config' && p !== '/api/health') return false;
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); res.end(); return true; }

  var dataFile = opts.dataFile;
  var token = opts.token || '';
  var stored = readStored(dataFile);

  if (p === '/api/health') {
    send(res, 200, { ok: true, version: cfg.version, updatedAt: stored ? stored.updatedAt : 0 });
    return true;
  }

  if (req.method === 'GET') {
    send(res, 200, {
      ok: true,
      version: cfg.version,
      updatedAt: stored ? stored.updatedAt : 0,
      config: stored ? stored.config : null
    });
    return true;
  }

  if (req.method !== 'POST') { send(res, 405, { ok: false, error: '只支持 GET / POST' }); return true; }
  if (!checkToken(req, token)) { send(res, 401, { ok: false, error: '管理员口令错误或缺失' }); return true; }

  readBody(req, function (body) {
    if (body === null) { send(res, 413, { ok: false, error: '配置体超过 256KB' }); return; }
    var raw, normalized;
    try {
      raw = JSON.parse(body);
    } catch (e) {
      send(res, 400, { ok: false, error: 'JSON 格式不正确' });
      return;
    }
    normalized = adminMod.normalize(raw && raw.config !== undefined ? raw.config : raw);
    var now = Date.now();
    try {
      fs.writeFileSync(dataFile, JSON.stringify({ updatedAt: now, config: normalized }), 'utf8');
    } catch (e2) {
      send(res, 500, { ok: false, error: '写入配置文件失败：' + (e2 && e2.message || e2) });
      return;
    }
    send(res, 200, { ok: true, updatedAt: now, config: normalized });
  });
  return true;
}

function start(opts) {
  var server = http.createServer(function (req, res) { handleApi(req, res, opts); });
  server.listen(opts.port, opts.host, function () {
    if (!opts.silent) {
      console.log('后台配置服务已启动：http://' + opts.host + ':' + opts.port + '/api/admin-config');
      console.log('数据文件：' + opts.dataFile);
      console.log('微信小游戏端填同一个地址即可拉取；POST 需带管理员口令。');
    }
  });
  return server;
}

if (require.main === module) {
  var a = parseArgs(process.argv.slice(2));
  var token = a.token !== true && a.token ? a.token : (process.env.ZYAD_ADMIN_TOKEN || '');
  if (!token) {
    console.error('必须提供管理员口令：node tools/admin-server.js --token <口令> [--port 8081] [--host 0.0.0.0] [--data 路径]');
    process.exit(1);
  }
  start({
    port: parseInt(a.port || process.env.ZYAD_ADMIN_PORT || '8081', 10) || 8081,
    host: a.host || process.env.ZYAD_ADMIN_HOST || '0.0.0.0',
    token: token,
    dataFile: path.resolve(a.data || process.env.ZYAD_ADMIN_DATA || path.join(__dirname, '..', 'zyad-admin-config.json'))
  });
}

module.exports = {
  handleApi: handleApi,
  start: start,
  readStored: readStored,
  checkToken: checkToken
};
