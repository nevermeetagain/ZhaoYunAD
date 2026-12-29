'use strict';
// 极简静态服务器（不需要安装任何东西）：node tools/serve.js [端口]
// 启动后在浏览器打开 http://127.0.0.1:8080/web/ 就能预览；后台管理系统在 http://127.0.0.1:8080/admin/。
// 只监听本机 127.0.0.1，外面访问不到。
var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
// 2026-12-29 WD-184：本地预览服务器也提供同一套 /api/admin-config，方便不部署服务器时端到端联调。
// 只监听 127.0.0.1，所以本地写入不需要管理员口令；正式部署必须用 tools/admin-server.js 并带 --token。
var adminApi = require('./admin-server.js');
var ADMIN_DATA_FILE = path.join(ROOT, 'zyad-admin-config.json');
var TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png',
  '.css': 'text/css; charset=utf-8'
};
var port = parseInt(process.argv[2], 10) || 8080;

// 2026-12-29 WD-183：后台页面用的资料库目录（直接从游戏配置生成，避免后台和游戏两处名单不同步）
function buildCatalog() {
  var cfg = require('../minigame/src/config/index.js');
  var U = cfg.units, S = cfg.skills, E = cfg.enemies;
  var cat = {
    version: cfg.version,
    heroes: [], troops: [], activeSkills: [], passiveSkills: [], weapons: [],
    maps: [], enemyHeroes: [], enemyTroops: [], bossSkills: {},
    // WD-195（P2）：四组解锁门槛默认值，供后台「解锁门槛」页显示默认星数对照
    unlockDefaults: {
      heroes: cfg.unlocks.heroes, troops: cfg.unlocks.troops,
      skills: cfg.unlocks.skills, maps: cfg.unlocks.maps
    }
  };
  var i, id, h, w, m, bi, name, seen = {}, row;
  for (i = 0; i < U.HERO_ORDER.length; i++) {
    id = U.HERO_ORDER[i]; h = U.HEROES[id];
    cat.heroes.push({
      id: id, name: h.name, chars: (h.chars || []).join(''),
      quality: h.quality || '', skillName: U.HERO_SKILL_NAMES[id] || '',
      skillDesc: U.HERO_SKILL_DESC[id] || '',
      weapon: h.weapon || '', weaponName: (U.WEAPONS[h.weapon] && U.WEAPONS[h.weapon].name) || ''
    });
  }
  for (i = 0; i < U.TROOP_ORDER.length; i++) {
    id = U.TROOP_ORDER[i]; h = U.TROOPS[id];
    cat.troops.push({
      id: id, name: h.name || id, char: h.char || '', dmg: h.dmg, cd: h.cd, range: h.range
    });
  }
  for (i = 0; i < S.ACTIVE_ORDER.length; i++) {
    id = S.ACTIVE_ORDER[i]; h = S.ACTIVE[id];
    cat.activeSkills.push({ id: id, name: h.name, desc: h.desc || (h.kind || ''), off: !!h.off });
  }
  for (i = 0; i < S.PASSIVE_ORDER.length; i++) {
    id = S.PASSIVE_ORDER[i]; h = S.PASSIVE[id];
    cat.passiveSkills.push({ id: id, name: h.name, desc: h.desc || (h.stat || ''), off: !!h.off });
  }
  for (i = 0; i < U.WEAPON_ORDER.length; i++) {
    id = U.WEAPON_ORDER[i]; w = U.WEAPONS[id] || {};
    cat.weapons.push({
      id: id, name: w.name || id, cls: w.cls || '', atk: w.atk,
      owner: w.owner || '', ownerName: (w.owner && U.HEROES[w.owner] && U.HEROES[w.owner].name) || '',
      desc: w.desc || w.short || ''
    });
  }
  for (id in E.BOSS_SKILLS) if (Object.prototype.hasOwnProperty.call(E.BOSS_SKILLS, id)) {
    cat.bossSkills[id] = { name: E.BOSS_SKILLS[id].name || id, hint: E.BOSS_SKILLS[id].hint || '' };
  }
  for (i = 0; i < cfg.MAP_ORDER.length; i++) {
    id = cfg.MAP_ORDER[i]; m = cfg.MAPS[id] || {};
    row = { id: id, name: m.name || id, tier: m.tier || '', hpPct: m.hpPct || 100, otherChar: m.otherChar || '', bosses: [] };
    for (bi = 0; bi < (m.bosses || []).length; bi++) {
      name = m.bosses[bi];
      var sk = (m.bossSkills && m.bossSkills[bi]) || '';
      row.bosses.push({
        name: name, skill: sk, skillName: (E.BOSS_SKILLS[sk] && E.BOSS_SKILLS[sk].name) || sk,
        tier: (m.bossTiers && m.bossTiers[bi]) || ''
      });
      if (!seen[name]) {
        seen[name] = { name: name, maps: [], skillName: (E.BOSS_SKILLS[sk] && E.BOSS_SKILLS[sk].name) || sk };
        cat.enemyHeroes.push(seen[name]);
      }
      if (seen[name].maps.indexOf(row.name) < 0) seen[name].maps.push(row.name);
    }
    cat.maps.push(row);
  }
  for (i = 0; i < E.ENEMY_TYPE_ORDER.length; i++) {
    id = E.ENEMY_TYPE_ORDER[i]; h = E.ENEMY_TYPES[id] || {};
    cat.enemyTroops.push({ id: id, name: h.name || id, char: h.char || '', hpPct: h.hpPct, speed: h.speed, fromWave: h.fromWave });
  }
  return cat;
}

http.createServer(function (req, res) {
  var p = decodeURIComponent(req.url.split('?')[0]);
  if (adminApi.handleApi(req, res, { token: '', dataFile: ADMIN_DATA_FILE })) return;
  if (p === '/') p = '/web/index.html';
  if (p === '/admin/catalog.js') {
    try {
      var body = 'window.ZYAD_CATALOG = ' + JSON.stringify(buildCatalog()).replace(/</g, '\\u003c') + ';';
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': TYPES['.js'] });
      res.end('window.ZYAD_CATALOG_ERROR = ' + JSON.stringify(String(e && e.message || e)) + ';');
    }
    return;
  }
  if (p.charAt(p.length - 1) === '/') p += 'index.html';
  var file = path.normalize(path.join(ROOT, p));
  if (file.indexOf(ROOT + path.sep) !== 0) { res.writeHead(403); res.end('禁止访问'); return; }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404); res.end('没有这个文件'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', function () {
  console.log('预览地址：http://127.0.0.1:' + port + '/web/  （按 Ctrl+C 停止）');
  console.log('后台管理：http://127.0.0.1:' + port + '/admin/');
});
