'use strict';
// 无画面批量模拟：让两个电脑对打，统计对局长度和双方表现。用来调数值，不用真机。
// 用法：
//   node tools/sim.js [局数] [--seed 起始种子] [--maps a,b,c] [--diff normal,normal] [--verbose]
//   node tools/sim.js 60 --seed 1001 --real 0 --skills shenbingfu,maobi,luoyangchan,jinchanchan,shengzhiling
//         2026-12-30 T4：--real <星数> 按真实匹配装配（我方=该星数存档的阵容/武器，对手=该星数默认阵容+白武，
//         对手技能镜像我方），--skills 给双方挂这批 Lv.1 技能
//   node tools/sim.js 1 --record replay.json      保存一局的回放
//   node tools/sim.js --verify replay.json        重演回放并核对每 100 帧的校验和
// 输出里"我方"是棋盘下半（boards[0]），"对手"是棋盘上半（boards[1]）；两个都是电脑时只是位置不同。
var fs = require('fs');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;
var runReplay = require('../minigame/src/core/replay.js').runReplay;

var TRACE_GAP = 100;

function run(battle, trace, maxTicks) {
  while (!battle.ended && battle.tick < maxTicks) {
    battle.step();
    if (trace && battle.tick % TRACE_GAP === 0) trace.push(battle.checksum());
  }
  return battle;
}

function sideSummary(B) {
  var s = { wave: B.wave, hearts: B.hearts, kills: B.kills, summons: B.summons, cells: B.openedCount(), troops: 0, farmers: 0, heroes: 0, maxLv: 0, gold: B.gold }, i;
  for (i = 0; i < B.units.length; i++) {
    var u = B.units[i];
    if (u.kind === 'troop') { s.troops++; if (u.level > s.maxLv) s.maxLv = u.level; }
    else if (u.kind === 'farmer') s.farmers++;
    else if (u.kind === 'hero') s.heroes++;
  }
  return s;
}

// 2026-12-30 T4：按真实匹配（game.js 的 beginBattle）装配对局：
//   我方 = 真实存档的阵容/武器；对手 = 该星数的默认阵容 + 白武（对手武器固定白品质）；
//   双方技能都挂同一批 Lv.1 技能（游戏里对手技能就是镜像我方技能）。
// 只用于模拟，不改存档。
function realSetup(stars, skillIds) {
  var meta = require('../minigame/src/meta.js');
  var p = stars ? meta.normalize({ stars: stars }, 1800000000000) : meta.resetProfile(1800000000000);
  var myRoster = meta.rosterCfg(p), oppRoster = meta.defaultRosterFor(p.stars, undefined);
  var myWeapons = {}, oppWeapons = {}, hid, inst, i, heroId;
  for (hid in p.equipped) {
    inst = p.weapons[p.equipped[hid]];
    if (inst) myWeapons[hid] = { d: inst.d, q: inst.q };
  }
  for (i = 0; i < oppRoster.heroes.length; i++) {
    heroId = oppRoster.heroes[i];
    if (cfg.units.HEROES[heroId]) oppWeapons[heroId] = { d: cfg.units.HEROES[heroId].weapon, q: 'white' };
  }
  var skills = { active: [], passive: [] }, id, t;
  for (i = 0; i < (skillIds || []).length; i++) {
    id = skillIds[i];
    t = cfg.skills.typeOf(id);
    if (t === 'active' && skills.active.length < cfg.skills.SLOTS.active) skills.active.push({ id: id, level: 1 });
    else if (t === 'passive' && skills.passive.length < cfg.skills.SLOTS.passive) skills.passive.push({ id: id, level: 1 });
    else console.log('跳过技能 ' + id + '（不存在，或对应槽位已满）');
  }
  return {
    roster: [myRoster, oppRoster],
    loadouts: [{ weapons: myWeapons, unlocked: myRoster.heroes.slice() }, { weapons: oppWeapons, unlocked: oppRoster.heroes.slice() }],
    skills: [skills, skills],
    minLevel: p.minLevel,
    desc: '星数 ' + p.stars + '，我方将 ' + myRoster.heroes.length + ' 名 + 兵 [' + myRoster.troops.join(',') + ']；对手将 ' +
      oppRoster.heroes.length + ' 名（默认阵容/白武）；技能 主动[' + skills.active.map(function (s) { return s.id; }).join(',') +
      '] 被动[' + skills.passive.map(function (s) { return s.id; }).join(',') + ']（均 Lv.1）'
  };
}

function main() {
  var args = process.argv.slice(2), matches = parseInt(args[0], 10) || 20;
  var seed0 = 1, maps = cfg.MAP_ORDER.slice(), diff = ['normal', 'normal'], verbose = false;
  var record = null, verify = null, i, realStars = null, skillIds = [], real = null;
  for (i = 0; i < args.length; i++) {
    if (args[i] === '--seed') seed0 = parseInt(args[++i], 10) || 1;
    else if (args[i] === '--maps') maps = args[++i].split(',');
    else if (args[i] === '--diff') diff = args[++i].split(',');
    else if (args[i] === '--verbose') verbose = true;
    else if (args[i] === '--record') record = args[++i];
    else if (args[i] === '--verify') verify = args[++i];
    else if (args[i] === '--real') realStars = parseInt(args[++i], 10) || 0;
    else if (args[i] === '--skills') skillIds = args[++i].split(',').filter(function (s) { return !!s; });
  }
  if (realStars !== null) real = realSetup(realStars, skillIds);

  if (verify) {
    var replay = JSON.parse(fs.readFileSync(verify, 'utf8'));
    var trace = [], again = runReplay(replay, function (x) { if (x.tick % TRACE_GAP === 0) trace.push(x.checksum()); });
    var mismatch = -1;
    for (i = 0; i < replay.trace.length && i < trace.length; i++) if (replay.trace[i] !== trace[i]) { mismatch = i * TRACE_GAP; break; }
    var same = mismatch < 0 && replay.trace.length === trace.length && replay.final === again.checksum();
    console.log(same ? '回放一致：' + trace.length + ' 个校验点全部相同，终局 ' + JSON.stringify(again.result)
                     : '回放不一致：首个分歧帧 ' + mismatch);
    process.exit(same ? 0 : 1);
  }

  var ctrl = [{ difficulty: diff[0] }, { difficulty: diff[1] }], bopts;
  var total = { ticks: 0, win: [0, 0, 0], wave: 0, mine: null, foe: null, unfinished: 0, hist: {} };
  for (var m = 0; m < matches; m++) {
    var seed = seed0 + m, mapId = maps[m % maps.length];
    bopts = { seed: seed, mapId: mapId, controllers: ctrl };
    if (real) {
      bopts.roster = real.roster;
      bopts.loadouts = real.loadouts;
      bopts.skills = real.skills;
      bopts.minLevel = real.minLevel;
    }
    var tr = [], battle = run(new Battle(cfg, bopts), tr, 60000);
    var r = battle.result, a = sideSummary(battle.boards[0]), b = sideSummary(battle.boards[1]);
    if (verbose || matches === 1) {
      console.log('#' + seed + ' ' + mapId + '  ' + (r ? ['平', '我方胜', '对手胜'][r.winner + 1] : '未结束') +
        '  ' + (battle.tick / 20).toFixed(0) + 's  波 ' + a.wave + '/' + b.wave + '  心 ' + a.hearts + '/' + b.hearts +
        '  征兵 ' + a.summons + '/' + b.summons + '  格 ' + a.cells + '/' + b.cells + '  兵 ' + a.troops + '/' + b.troops +
        '  农 ' + a.farmers + '/' + b.farmers + '  最高级 ' + a.maxLv + '/' + b.maxLv + '  武将 ' + a.heroes + '/' + b.heroes + '  击杀 ' + a.kills + '/' + b.kills);
    }
    if (record && m === 0) {
      // 2026-12-30 T4：回放快照补上 roster/skills/minLevel，否则带阵容/技能的对局重演不出来
      fs.writeFileSync(record, JSON.stringify({ v: battle.getReplay().v, seed: seed, mapId: mapId, minLevel: battle.minLevel, controllers: ctrl, loadouts: battle.loadout, roster: battle.roster, skills: battle.skills, cmds: battle.log, trace: tr, final: battle.checksum(), result: r }), 'utf8');
      console.log('已保存回放：' + record + '（' + battle.log.length + ' 条命令）');
    }
    if (!r) { total.unfinished++; continue; }
    total.ticks += battle.tick;
    total.win[r.winner + 1]++;
    total.wave += Math.max(a.wave, b.wave);
    total.hist[Math.min(a.wave, b.wave)] = (total.hist[Math.min(a.wave, b.wave)] || 0) + 1;
    if (!total.mine) { total.mine = a; total.foe = b; } else { addSum(total.mine, a); addSum(total.foe, b); }
  }
  var done = matches - total.unfinished, n = done || 1;
  console.log('对局 ' + matches + ' 局（我方=' + diff[0] + '，对手=' + diff[1] + '）');
  if (real) console.log('  真实匹配配置：' + real.desc);
  console.log('  我方胜 ' + total.win[1] + ' / 平 ' + total.win[0] + ' / 对手胜 ' + total.win[2] +
    (total.unfinished ? ' / 未结束 ' + total.unfinished : ''));
  console.log('  平均时长 ' + (total.ticks / n / 20).toFixed(0) + ' 秒，平均打到第 ' + (total.wave / n).toFixed(1) + ' 波，结束时的波次分布 ' + JSON.stringify(total.hist));
  if (total.mine) {
    console.log('  我方平均：征兵 ' + (total.mine.summons / n).toFixed(1) + '  格 ' + (total.mine.cells / n).toFixed(1) + '  兵 ' + (total.mine.troops / n).toFixed(1) + '  农 ' + (total.mine.farmers / n).toFixed(1) + '  最高级 ' + (total.mine.maxLv / n).toFixed(1) + '  武将 ' + (total.mine.heroes / n).toFixed(1) + '  击杀 ' + (total.mine.kills / n).toFixed(0));
    console.log('  对手平均：征兵 ' + (total.foe.summons / n).toFixed(1) + '  格 ' + (total.foe.cells / n).toFixed(1) + '  兵 ' + (total.foe.troops / n).toFixed(1) + '  农 ' + (total.foe.farmers / n).toFixed(1) + '  最高级 ' + (total.foe.maxLv / n).toFixed(1) + '  武将 ' + (total.foe.heroes / n).toFixed(1) + '  击杀 ' + (total.foe.kills / n).toFixed(0));
  }
}

function addSum(t, s) { for (var k in s) t[k] += s[k]; }

main();
