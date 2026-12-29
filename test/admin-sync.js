'use strict';
// 2026-12-29 WD-184：后台配置服务端通道测试：node test/admin-sync.js
// 覆盖服务端鉴权读写、平台层拉取落盘、失败回退、Game 节流同步。
var assert = require('assert');
var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var adminApi = require('../tools/admin-server.js');
var WechatPlatform = require('../minigame/src/platform/wechat.js').WechatPlatform;
var WebPlatform = require('../minigame/src/platform/web.js').WebPlatform;
var Game = require('../minigame/src/game.js').Game;
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var runReplay = require('../minigame/src/core/replay.js').runReplay;
var meta = require('../minigame/src/meta.js');

var TOKEN = 'test-admin-token-123';
var DATA_FILE = path.join(os.tmpdir(), 'zyad-admin-sync-test-' + process.pid + '.json');
var server = null, BASE = '';

var cases = [];
function test(name, fn) { cases.push({ name: name, fn: fn }); }

function req(method, urlPath, body, headers) {
  return new Promise(function (resolve, reject) {
    var data = body === undefined ? null : JSON.stringify(body);
    var h = Object.assign({}, headers || {});
    if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(data); }
    var r = http.request({
      host: '127.0.0.1', port: server.address().port, path: urlPath, method: method, headers: h
    }, function (res) {
      var txt = '';
      res.on('data', function (c) { txt += c; });
      res.on('end', function () {
        var obj = null;
        try { obj = JSON.parse(txt); } catch (e) {}
        resolve({ status: res.statusCode, body: obj, raw: txt });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test('服务端：无口令 POST 返回 401，正确口令才能写入', async function () {
  var r1 = await req('POST', '/api/admin-config', { config: { heroes: { zhaoyun: false } } });
  assert.strictEqual(r1.status, 401);
  assert.strictEqual(r1.body.ok, false);
  var r2 = await req('POST', '/api/admin-config', { config: { heroes: { zhaoyun: false } } }, { 'X-Admin-Token': TOKEN });
  assert.strictEqual(r2.status, 200);
  assert.strictEqual(r2.body.ok, true);
  assert.strictEqual(r2.body.config.heroes.zhaoyun, false);
  assert.ok(fs.existsSync(DATA_FILE), '配置文件已落盘');
});

test('服务端：GET 返回归一化配置，未知字段被丢弃，健康检查正常', async function () {
  var r = await req('GET', '/api/admin-config');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.ok, true);
  assert.strictEqual(r.body.config.heroes.zhaoyun, false);
  assert.strictEqual(r.body.config.unknownField, undefined);
  assert.ok(r.body.updatedAt > 0);
  var h = await req('GET', '/api/health');
  assert.strictEqual(h.status, 200);
  assert.strictEqual(h.body.ok, true);
});

test('服务端：Bearer 鉴权同样有效，并支持首项兜底归一化', async function () {
  var allOff = {};
  Object.keys(r2cfg()).forEach(function (k) { allOff[k] = false; });
  var r = await req('POST', '/api/admin-config', { config: { heroes: allOff } }, { Authorization: 'Bearer ' + TOKEN });
  assert.strictEqual(r.status, 200);
  // normalize 保留 false 标记，真正兜底在 admin.filterOrder 里做（避免把第一个误写回 true）
  assert.strictEqual(r.body.config.heroes.zhaoyun, false);
  var g = await req('GET', '/api/admin-config');
  assert.strictEqual(g.body.config.heroes.zhaoyun, false);
});
function r2cfg() { return require('../minigame/src/config/index.js').units.HERO_ORDER.reduce(function (o, k) { o[k] = true; return o; }, {}); }

test('微信端：pullAdminConfig 拉取服务端配置并写入 zyad_admin_config', async function () {
  var store = { zyad_server_url: BASE };
  var captured = null;
  global.wx = {
    getStorageSync: function (k) { return store[k] || ''; },
    setStorageSync: function (k, v) { store[k] = v; },
    request: function (o) { captured = o; require('http').get(o.url, function (res) {
      var txt = ''; res.on('data', function (c) { txt += c; });
      res.on('end', function () { o.success({ statusCode: res.statusCode, data: JSON.parse(txt) }); });
    }).on('error', function () { o.fail && o.fail({}); }); }
  };
  var p = new WechatPlatform();
  var ok = await new Promise(function (resolve) { p.pullAdminConfig(resolve); });
  assert.strictEqual(ok, true);
  assert.strictEqual(captured.url, BASE + '/api/admin-config');
  assert.strictEqual(JSON.parse(store.zyad_admin_config).heroes.zhaoyun, false);
  assert.strictEqual(p.getAdminConfig(), store.zyad_admin_config);
  delete global.wx;
});

test('微信端：拉取失败时保留本地缓存，不抛异常', async function () {
  var store = { zyad_server_url: BASE, zyad_admin_config: '{"v":1,"heroes":{"zhaoyun":true}}' };
  global.wx = {
    getStorageSync: function (k) { return store[k] || ''; },
    setStorageSync: function (k, v) { store[k] = v; },
    request: function (o) { o.fail && o.fail({ errMsg: 'request:fail' }); }
  };
  var p = new WechatPlatform();
  var ok = await new Promise(function (resolve) { p.pullAdminConfig(resolve); });
  assert.strictEqual(ok, false);
  assert.strictEqual(store.zyad_admin_config, '{"v":1,"heroes":{"zhaoyun":true}}');
  delete global.wx;
});

test('网页端：pullAdminConfig 拉取服务端配置并写入 localStorage', async function () {
  var store = { zyad_server_url: BASE };
  global.window = {
    localStorage: {
      getItem: function (k) { return store[k] || null; },
      setItem: function (k, v) { store[k] = v; }
    }
  };
  global.fetch = function (url) {
    return Promise.resolve({ ok: true, status: 200, json: function () {
      return req('GET', '/api/admin-config').then(function (r) { return r.body; });
    } });
  };
  var p = new WebPlatform();
  var ok = await new Promise(function (resolve) { p.pullAdminConfig(resolve); });
  assert.strictEqual(ok, true);
  assert.strictEqual(JSON.parse(store.zyad_admin_config).heroes.zhaoyun, false);
  delete global.window;
  delete global.fetch;
});

test('Game：pullAdminConfig 成功后触发 syncAdmin，60 秒内不重复请求', function () {
  var calls = 0, synced = 0;
  var g = Object.create(Game.prototype);
  g.p = {
    now: function () { return 1000000; },
    getAdminConfig: function () { return '{"heroes":{"zhaoyun":false}}'; },
    pullAdminConfig: function (cb) { calls++; cb(true); }
  };
  var origSync = Game.prototype.syncAdmin;
  g.syncAdmin = function () { synced++; return origSync.call(this); };
  g.pullAdminConfig(true);
  assert.strictEqual(calls, 1);
  assert.strictEqual(synced, 1);
  assert.strictEqual(g.admin.heroes.zhaoyun, false);
  g.pullAdminConfig(false);
  assert.strictEqual(calls, 1, '60 秒内不重复拉取');
  g.pullAdminConfig(true);
  assert.strictEqual(calls, 2, '强制拉取（onShow/启动）不受节流限制');
});

test('回放：带后台配置快照时对局与回放校验和一致（旧回放无 admin 仍可重演但配置不同会分歧）', function () {
  var admin = { heroes: { zhaoyun: false }, troops: { dao: false }, activeSkills: {}, passiveSkills: {},
    weapons: {}, maps: {}, enemyHeroes: {}, enemyTroops: {}, activities: [], adFreeUsers: [], adFreeGlobal: false };
  var b = new Battle(cfg, { seed: 7, mapId: 'julu', controllers: [{ difficulty: 'normal' }, { difficulty: 'normal' }], admin: admin });
  for (var i = 0; i < 60; i++) b.step();
  var snap = b.checksum(), replay = b.getReplay();
  assert.strictEqual(replay.admin.heroes.zhaoyun, false, '回放记录了后台配置快照');
  var againSnap = null;
  runReplay(replay, function (x) { if (x.tick === 60) againSnap = x.checksum(); });
  assert.strictEqual(againSnap, snap, '非默认后台配置下回放仍确定性重演');
  var legacy = JSON.parse(JSON.stringify(replay));
  delete legacy.admin;
  var oldSnap = null;
  runReplay(legacy, function (x) { if (x.tick === 60) oldSnap = x.checksum(); });
  assert.notStrictEqual(oldSnap, snap, '缺省 admin 的旧回放按默认全启用重演，与改过配置的对局不同');
});

test('技能池：主动/被动全禁时明示 pool_empty，不做首项兜底', function () {
  var p = meta.resetProfile(1000000);
  p.skillReward.open = true;
  p.skillReward.mode = 'draw';
  var allOff = { activeSkills: {}, passiveSkills: {} };
  Object.keys(cfg.skills.ACTIVE_ORDER).forEach(function (k) { allOff.activeSkills[cfg.skills.ACTIVE_ORDER[k]] = false; });
  Object.keys(cfg.skills.PASSIVE_ORDER).forEach(function (k) { allOff.passiveSkills[cfg.skills.PASSIVE_ORDER[k]] = false; });
  var r = meta.startDrawSkill(p, 1000000, allOff);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'pool_empty');
  p.skillReward.mode = 'shop';
  var r2 = meta.openSkillShop(p, 1000000, allOff);
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.error, 'pool_empty');
});

(async function () {
  try {
    fs.writeFileSync(DATA_FILE, '', 'utf8');
    server = adminApi.start({ port: 0, host: '127.0.0.1', token: TOKEN, dataFile: DATA_FILE, silent: true });
    await new Promise(function (resolve) { server.once('listening', resolve); });
    BASE = 'http://127.0.0.1:' + server.address().port;
    var failed = 0;
    for (var i = 0; i < cases.length; i++) {
      try { await cases[i].fn(); console.log('ok - ' + cases[i].name); }
      catch (e) { failed++; console.log('FAIL - ' + cases[i].name + '\n  ' + (e && e.stack || e)); }
    }
    server.close();
    try { fs.unlinkSync(DATA_FILE); } catch (e2) {}
    console.log(failed ? '\n后台通道测试：' + (cases.length - failed) + '/' + cases.length + ' 通过，' + failed + ' 失败'
      : '\n后台通道测试：' + cases.length + '/' + cases.length + ' 通过');
    process.exit(failed ? 1 : 0);
  } catch (e3) {
    console.error('测试启动失败：', e3);
    process.exit(1);
  }
})();
