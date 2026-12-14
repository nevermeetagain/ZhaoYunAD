'use strict';
// 无画面批量模拟：让两个电脑对打，统计对局长度和双方表现。用来调数值，不用真机。
// 用法：
//   node tools/sim.js [局数] [--seed 起始种子] [--maps a,b,c] [--diff normal,normal] [--verbose]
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

function main() {
  var args = process.argv.slice(2), matches = parseInt(args[0], 10) || 20;
  var seed0 = 1, maps = cfg.MAP_ORDER.slice(), diff = ['normal', 'normal'], verbose = false;
  var record = null, verify = null, i;
  for (i = 0; i < args.length; i++) {
    if (args[i] === '--seed') seed0 = parseInt(args[++i], 10) || 1;
    else if (args[i] === '--maps') maps = args[++i].split(',');
    else if (args[i] === '--diff') diff = args[++i].split(',');
    else if (args[i] === '--verbose') verbose = true;
    else if (args[i] === '--record') record = args[++i];
    else if (args[i] === '--verify') verify = args[++i];
  }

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

  var ctrl = [{ difficulty: diff[0] }, { difficulty: diff[1] }];
  var total = { ticks: 0, win: [0, 0, 0], wave: 0, mine: null, foe: null, unfinished: 0, hist: {} };
  for (var m = 0; m < matches; m++) {
    var seed = seed0 + m, mapId = maps[m % maps.length];
    var tr = [], battle = run(new Battle(cfg, { seed: seed, mapId: mapId, controllers: ctrl }), tr, 60000);
    var r = battle.result, a = sideSummary(battle.boards[0]), b = sideSummary(battle.boards[1]);
    if (verbose || matches === 1) {
      console.log('#' + seed + ' ' + mapId + '  ' + (r ? ['平', '我方胜', '对手胜'][r.winner + 1] : '未结束') +
        '  ' + (battle.tick / 20).toFixed(0) + 's  波 ' + a.wave + '/' + b.wave + '  心 ' + a.hearts + '/' + b.hearts +
        '  征兵 ' + a.summons + '/' + b.summons + '  格 ' + a.cells + '/' + b.cells + '  兵 ' + a.troops + '/' + b.troops +
        '  农 ' + a.farmers + '/' + b.farmers + '  最高级 ' + a.maxLv + '/' + b.maxLv + '  武将 ' + a.heroes + '/' + b.heroes + '  击杀 ' + a.kills + '/' + b.kills);
    }
    if (record && m === 0) {
      fs.writeFileSync(record, JSON.stringify({ v: battle.getReplay().v, seed: seed, mapId: mapId, controllers: ctrl, loadouts: battle.loadout, cmds: battle.log, trace: tr, final: battle.checksum(), result: r }), 'utf8');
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
