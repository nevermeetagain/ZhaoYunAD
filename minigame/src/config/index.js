'use strict';
// 配置入口。游戏里一切可调的数值都在这几张表里，改数值不需要改代码。
var units = require('./units.js');
var enemies = require('./enemies.js');
var maps = require('./maps.js');
var eco = require('./economy.js');
var meta = require('./meta.js');
var skills = require('./skills.js');
var homeLayout = require('./home-layout.js');
var talents = require('./talents.js');
var unlocks = require('./unlocks.js');   // 2026-12-29 WD-193~195：段位解锁与容量限制

var CONFIG_VERSION = '0.6.73';   // 2026-12-29 WD-193~195：D1~D8 裁决落地（字池自主/技能固定1级每日清空/补给机会共用/签到碎片/星数无硬顶）

// 每种攻击方式一个编号，从 0 开始不重复（电脑算格子覆盖率时用它做缓存下标）
var coverId = 0;
units.TROOP_ORDER.forEach(function (t) { units.TROOPS[t].coverId = coverId++; });
units.HERO_ORDER.forEach(function (h) { units.HEROES[h].coverId = coverId++; });

// 五种品质的顺序：白→绿→蓝→紫→金。武器实例上的 q 用这里的字符串。
units.qualityOrder = ['white', 'green', 'blue', 'purple', 'gold'];
units.QUALITY_COLORS = { white: '#e8e8e8', green: '#7acb6a', blue: '#5aa8e8', purple: '#b078e8', gold: '#f0b840' };
units.QUALITY_NAMES = { white: '白', green: '绿', blue: '蓝', purple: '紫', gold: '金' };

module.exports = {
  version: CONFIG_VERSION,
  units: units,
  enemies: enemies,
  eco: eco,
  meta: meta,
  skills: skills,
  talents: talents,
  unlocks: unlocks,
  homeLayout: homeLayout,
  MAP_ORDER: maps.MAP_ORDER,
  MAPS: maps.MAPS,
  MAP_ROTATION: maps.MAP_ROTATION
};
