'use strict';
// 回放：按记录的生效帧把命令原样注入，重现和原对局完全一样的过程。
// 用途：核对两台设备有没有算出不一样的结果（校验和）、复盘、排查问题。
var cfg = require('../config/index.js');
var Battle = require('./battle.js').Battle;

// replay 的结构见 Battle.prototype.getReplay。onTick 每推进一帧被调用一次。
function runReplay(replay, onTick) {
  // admin/roster 快照随回放记录，缺省时等价于默认全启用、全量池（旧回放文件仍可重演）
  var battle = new Battle(cfg, { seed: replay.seed, mapId: replay.mapId, minLevel: replay.minLevel, controllers: replay.controllers, loadouts: replay.loadouts, skills: replay.skills, replayMeta: replay.replayMeta, admin: replay.admin, roster: replay.roster });
  var next = 0, cmds = replay.cmds;
  while (!battle.ended && battle.tick < 40000) {
    while (next < cmds.length && cmds[next][0] <= battle.tick + 1) {
      battle.addCommand(cmds[next][1], cmds[next][2], cmds[next][0]);
      next++;
    }
    battle.step();
    if (onTick) onTick(battle);
  }
  return battle;
}

module.exports = { runReplay: runReplay };
