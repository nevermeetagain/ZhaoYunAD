'use strict';
// 把小游戏的源码打包成一个文件，供 web/index.html 在浏览器里直接打开。
// 只用于预览和自测；微信小游戏运行时不走这里（它直接加载 minigame/ 目录）。
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', 'minigame');
var OUT = path.join(__dirname, '..', 'web', 'bundle.js');

function walk(dir, base, out) {
  fs.readdirSync(dir).forEach(function (name) {
    var full = path.join(dir, name), rel = base + name;
    if (fs.statSync(full).isDirectory()) walk(full, rel + '/', out);
    else if (/\.js$/.test(name)) out.push(rel);
  });
  return out;
}

var files = {};
walk(path.join(ROOT, 'src'), 'src/', []).forEach(function (id) {
  if (id === 'src/platform/wechat.js') return;          // 网页里用不到微信适配层
  files[id] = fs.readFileSync(path.join(ROOT, id), 'utf8');
});

var out = ['(function () {', "'use strict';", 'var __m = {};'];
Object.keys(files).sort().forEach(function (id) {
  out.push('__m[' + JSON.stringify(id) + '] = function (module, exports, require) {');
  out.push(files[id]);
  out.push('};');
});
out.push([
  'var __c = {};',
  'function __resolve(from, req) {',
  '  if (req.charAt(0) !== ".") return __m[req] ? req : null;',
  '  var parts = (from.slice(0, from.lastIndexOf("/") + 1) + req).split("/"), stack = [], i, p;',
  '  for (i = 0; i < parts.length; i++) {',
  '    p = parts[i];',
  '    if (!p || p === ".") continue;',
  '    if (p === "..") stack.pop(); else stack.push(p);',
  '  }',
  '  var id = stack.join("/");',
  '  if (__m[id]) return id;',
  '  if (__m[id + ".js"]) return id + ".js";',
  '  if (__m[id + "/index.js"]) return id + "/index.js";',
  '  return null;',
  '}',
  'function __load(id) {',
  '  if (__c[id]) return __c[id].exports;',
  '  var m = { exports: {} };',
  '  __c[id] = m;',
  '  __m[id](m, m.exports, function (req) {',
  '    var r = __resolve(id, req);',
  '    if (!r) throw new Error("找不到模块：" + req + "（来自 " + id + "）");',
  '    return __load(r);',
  '  });',
  '  return m.exports;',
  '}',
  '__load("src/main.js").bootWeb();',
  '})();',
  ''
].join('\n'));

fs.writeFileSync(OUT, out.join('\n'));
console.log('已生成 web/bundle.js：' + Object.keys(files).length + ' 个文件，' + Math.round(fs.statSync(OUT).size / 1024) + ' KB');
