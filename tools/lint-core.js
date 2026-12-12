'use strict';
// 检查逻辑核心有没有用到会让两台设备算出不同结果的接口。运行：node tools/lint-core.js
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', 'minigame', 'src');
var DIRS = ['core', 'ai', 'config'];
var FORBIDDEN = [
  'Math.random', 'Date.now', 'new Date', 'performance', 'Math.sin', 'Math.cos', 'Math.tan', 'Math.asin', 'Math.acos',
  'Math.atan', 'Math.pow', 'Math.exp', 'Math.log', 'Math.sqrt', 'Math.hypot', 'setTimeout', 'setInterval', 'Promise', 'wx.'
];

var bad = 0, files = 0;
DIRS.forEach(function (dir) {
  var full = path.join(ROOT, dir);
  fs.readdirSync(full).forEach(function (name) {
    if (!/\.js$/.test(name)) return;
    files++;
    var text = fs.readFileSync(path.join(full, name), 'utf8');
    FORBIDDEN.forEach(function (token) {
      if (text.indexOf(token) >= 0) {
        bad++;
        console.log('不允许的写法 "' + token + '"：minigame/src/' + dir + '/' + name);
      }
    });
  });
});
console.log(bad ? '发现 ' + bad + ' 处问题（共检查 ' + files + ' 个文件）' : '逻辑核心检查通过：' + files + ' 个文件，没有使用不确定的接口');
process.exit(bad ? 1 : 0);
