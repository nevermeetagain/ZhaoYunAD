'use strict';
// 配置入口。游戏里一切可调的数值都在这几张表里，改数值不需要改代码。
var units = require('./units.js');
var enemies = require('./enemies.js');
var maps = require('./maps.js');
var eco = require('./economy.js');

var CONFIG_VERSION = '0.1.0';

// 标出路线经过的格子（这些格子不能放单位）。路线由水平或垂直的线段首尾相连。
function markPathCells(map) {
  var cells = new Array(map.cols * map.rows), p, s, a, b, i;
  for (i = 0; i < cells.length; i++) cells[i] = false;
  for (p = 0; p < map.paths.length; p++) {
    var pts = map.paths[p];
    for (s = 0; s < pts.length - 1; s++) {
      a = pts[s]; b = pts[s + 1];
      // 线段经过的格子全部标为路径：起点向下取整，终点向上取整，被擦到一角的格子也算。
      if (a[0] === b[0]) {
        var col = Math.floor(a[0] / 1000);
        for (i = Math.max(0, Math.floor(Math.min(a[1], b[1]) / 1000)); i < Math.min(map.rows, Math.ceil(Math.max(a[1], b[1]) / 1000)); i++) cells[i * map.cols + col] = true;
      } else {
        var row = Math.floor(a[1] / 1000);
        for (i = Math.max(0, Math.floor(Math.min(a[0], b[0]) / 1000)); i < Math.min(map.cols, Math.ceil(Math.max(a[0], b[0]) / 1000)); i++) cells[row * map.cols + i] = true;
      }
    }
  }
  map.pathCells = cells;
}

var mapById = {};
maps.MAP_ORDER.forEach(function (id) {
  var map = maps.MAPS[id];
  markPathCells(map);
  var placeable = 0;
  for (var i = 0; i < map.pathCells.length; i++) if (!map.pathCells[i]) placeable++;
  map.placeable = placeable;
  mapById[id] = map;
});

module.exports = {
  version: CONFIG_VERSION,
  units: units,
  enemies: enemies,
  eco: eco,
  MAP_ORDER: maps.MAP_ORDER,
  MAPS: mapById
};
