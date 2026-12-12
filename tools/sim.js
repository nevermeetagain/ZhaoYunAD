'use strict';
// 无画面批量模拟：让两个 AI 对打，统计对局长度和双方表现。用来调数值，不用真机。
// 用法：
//   node tools/sim.js [局数] [--seed 起始种子] [--maps a,b,c] [--diff normal,normal] [--verbose]
//   node tools/sim.js 1 --record replay.json      保存一局的回放
//   node tools/sim.js --verify replay.json        重演回放并核对每 100 帧的校验和
var fs = require('fs');
var path = require('path');
var cfg = require('../minigame/src/config/index.js');
var Battle = require('../minigame/src/core/battle.js').Battle;

var TRACE_GAP = 100;

function run(battle, trace, maxTicks) {
  while (!battle.ended && battle.tick < maxTicks) {
    battle.step();
    if (trace && battle.tick % TRACE_GAP === 0) trace.push(battle.checksum());
  }
  return battle;
}

var runReplay = require('../minigame/src/core/replay.js').runReplay;

function boardSummary(B) {
  var heroes = 0, maxLv = 0, troops = 0;
  for (var i = 0; i < B.cellUnit.length; i++) {
    var u = B.cellUnit[i];
    if (!u) continue;
    if (u.kind === 'hero') heroes++;
    else if (u.kind === 'troop') { troops++; if (u.level > maxLv) maxLv = u.level; }
  }
  var cells = 0;
  for (i = 0; i < B.cells.length; i++) if (B.cells[i] === 1) cells++;
  return { wave: B.wave, hp: B.adouHp, kills: B.kills, summons: B.summons, cells: cells, troops: troops, maxLv: maxLv, heroes: heroes, gold: B.gold };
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
  var total = { ticks: 0, win: [0, 0, 0], reason: { adou: 0, clear: 0, race: 0 }, wave: 0, a: null, b: null, unfinished: 0, overtime: 0 };
  // byReason[结束方式] = [上方胜, 平, 下方胜]，用来单独看每种结束方式有没有偏袒某一方
  var byReason = {};
  for (var m = 0; m < matches; m++) {
    var seed = seed0 + m, mapId = maps[m % maps.length];
    var trace = [], battle = run(new Battle(cfg, { seed: seed, mapId: mapId, controllers: ctrl }), trace, 30000);
    var r = battle.result, a = boardSummary(battle.boards[0]), b = boardSummary(battle.boards[1]);
    if (verbose || matches === 1) {
      console.log('#' + seed + ' ' + mapId + '  ' + (r ? (r.winner < 0 ? '平' : (r.winner === 0 ? '上胜' : '下胜')) + '(' + r.reason + ')' : '未结束') +
        '  ' + (battle.tick / 20).toFixed(0) + 's  波 ' + a.wave + '/' + b.wave + '  命 ' + a.hp + '/' + b.hp +
        '  征兵 ' + a.summons + '/' + b.summons + '  格 ' + a.cells + '/' + b.cells + '  兵 ' + a.troops + '/' + b.troops +
        '  最高级 ' + a.maxLv + '/' + b.maxLv + '  武将 ' + a.heroes + '/' + b.heroes + '  击杀 ' + a.kills + '/' + b.kills);
    }
    if (record && m === 0) {
      fs.writeFileSync(record, JSON.stringify({ v: replayOf(battle).v, seed: seed, mapId: mapId, controllers: ctrl, cmds: battle.log, trace: trace, final: battle.checksum(), result: r }), 'utf8');
      console.log('已保存回放：' + record + '（' + battle.log.length + ' 条命令）');
    }
    if (!r) { total.unfinished++; continue; }
    total.ticks += battle.tick;
    total.win[r.winner + 1]++;
    total.reason[r.reason]++;
    if (!byReason[r.reason]) byReason[r.reason] = [0, 0, 0];
    // winner：1 = 下方（棋盘 1），0 = 上方（棋盘 0），-1 = 平局
    byReason[r.reason][r.winner + 1]++;
    if (battle.phase === 2) total.overtime++;
    total.wave += Math.max(a.wave, b.wave);
    if (!total.a) { total.a = a; total.b = b; } else { addSum(total.a, a); addSum(total.b, b); }
  }
  var done = matches - total.unfinished, n = done || 1;
  console.log('对局 ' + matches + ' 局（上=' + diff[0] + '，下=' + diff[1] + '）');
  // win 的下标 = winner + 1：0 = 平局，1 = 上方（棋盘 0）胜，2 = 下方（棋盘 1）胜
  console.log('  上方胜 ' + total.win[1] + ' / 平 ' + total.win[0] + ' / 下方胜 ' + total.win[2] +
    '   阿斗先倒 ' + total.reason.adou + ' / 常规波后比命分胜负 ' + total.reason.clear + ' / 加时赛分胜负 ' + total.reason.race +
    '   进入加时 ' + total.overtime + ' 局' + (total.unfinished ? ' / 未结束 ' + total.unfinished : ''));
  var NAME = { adou: '一方阿斗先倒      ', clear: '常规波后比剩的命  ', race: '加时赛比清怪快慢  ' }, rk;
  for (rk in NAME) if (byReason[rk]) console.log('    ' + NAME[rk] + ' 上方胜 ' + byReason[rk][1] + ' / 平 ' + byReason[rk][0] + ' / 下方胜 ' + byReason[rk][2]);
  console.log('  平均时长 ' + (total.ticks / n / 20).toFixed(0) + ' 秒，平均打到第 ' + (total.wave / n).toFixed(1) + ' 波');
  if (total.a) {
    console.log('  上方平均：征兵 ' + (total.a.summons / n).toFixed(1) + '  格 ' + (total.a.cells / n).toFixed(1) + '  兵 ' + (total.a.troops / n).toFixed(1) + '  最高级 ' + (total.a.maxLv / n).toFixed(1) + '  武将 ' + (total.a.heroes / n).toFixed(1) + '  击杀 ' + (total.a.kills / n).toFixed(0));
    console.log('  下方平均：征兵 ' + (total.b.summons / n).toFixed(1) + '  格 ' + (total.b.cells / n).toFixed(1) + '  兵 ' + (total.b.troops / n).toFixed(1) + '  最高级 ' + (total.b.maxLv / n).toFixed(1) + '  武将 ' + (total.b.heroes / n).toFixed(1) + '  击杀 ' + (total.b.kills / n).toFixed(0));
  }
}

function replayOf(battle) { return battle.getReplay(); }
function addSum(t, s) { for (var k in s) t[k] += s[k]; }

main();
