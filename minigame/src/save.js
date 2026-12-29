'use strict';
// 本地存档读取。字段迁移由 meta.normalize 统一负责；这里只做 JSON 解析和版本保护。
var KEY = 'zyad_save';
var VERSION = 6;// 2026-12-29 WD-193：v6 新增技能背包/双候选仓/签到/碎片/体力广告计数；必须与 meta.SAVE_VERSION 同步，回滚也不得降回 5

function defaults() {
  return { v: VERSION, coins: 0, stars: 0, plays: 0, wins: 0, bestWave: 0 };
}

function load(platform) {
  var raw = platform.storageGet(KEY), data;
  if (!raw) return defaults();
  try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return defaults(); }
  if (!data || typeof data !== 'object') return defaults();
  if (typeof data.v === 'number' && data.v > VERSION) return defaults();
  return data;
}

function save(platform, data) {
  return platform.storageSet(KEY, JSON.stringify(data));
}

module.exports = { load: load, save: save, KEY: KEY, VERSION: VERSION };
