'use strict';
// 本地存档：设置和战绩。带版本号，版本对不上时不读旧数据，避免用错结构把游戏弄崩。
var KEY = 'zyad_save';
var VERSION = 1;

function defaults() {
  return { v: VERSION, difficulty: 'easy', seenHelp: false, plays: 0, wins: 0, bestWave: 0 };
}

function load(platform) {
  var raw = platform.storageGet(KEY), data;
  if (!raw) return defaults();
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return defaults(); }
  if (!data || data.v !== VERSION) return defaults();
  var out = defaults(), k;
  for (k in out) if (data[k] !== undefined && typeof data[k] === typeof out[k]) out[k] = data[k];
  if (out.difficulty !== 'easy' && out.difficulty !== 'normal') out.difficulty = 'easy';
  return out;
}

function save(platform, data) {
  return platform.storageSet(KEY, JSON.stringify(data));
}

module.exports = { load: load, save: save, KEY: KEY, VERSION: VERSION };
