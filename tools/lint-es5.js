'use strict';
// 检查 minigame/ 下有没有用到"新式 JavaScript 写法"。
// 微信小游戏在部分手机和低版本基础库上只认老式写法（ES5）：不能用 let / const、箭头函数、反引号字符串、类、异步等。
// 语法检查（node --check）发现不了这些——它们在电脑上是合法的，到了手机上才出错。
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', 'minigame');
// [说明, 正则]。匹配前先去掉注释和字符串里的内容，避免把文字说明里的词当成代码。
var RULES = [
  ['箭头函数（=>）', /=>/],
  ['反引号字符串（`）', /`/],
  ['let 声明', /\blet\b/],
  ['const 声明', /\bconst\b/],
  ['class 类', /\bclass\b/],
  ['async / await', /\basync\b|\bawait\b/],
  ['可选链 / 空值合并（?. ??）', /\?\.|\?\?/],
  ['展开运算符或剩余参数（...）', /\.\.\./],
  ['生成器（function*）', /function\s*\*/],
  ['for...of / for...in 以外的新循环写法', /\bfor\s*\([^)]*\bof\b/]
];

function walk(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    var full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (/\.js$/.test(name)) out.push(full);
  });
  return out;
}

// 把注释和字符串内容抹成空格（保留换行，行号不变），只留真正的代码
function strip(src) {
  var out = '', i = 0, n = src.length, c, q, prev;
  while (i < n) {
    c = src[i];
    if (c === '/' && src[i + 1] === '/') {            // 行注释
      while (i < n && src[i] !== '\n') { out += ' '; i++; }
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {            // 块注释
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += '  '; i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {        // 字符串
      q = c; out += ' '; i++; prev = '';
      while (i < n && src[i] !== q) {
        if (src[i] === '\\' && i + 1 < n) { out += '  '; i += 2; continue; }   // 转义：连同下一个字符一起抹掉
        out += src[i] === '\n' ? '\n' : ' '; i++;
      }
      out += ' '; i++;
      continue;
    }
    // 正则字面量：这里只处理"前面是括号、逗号、等号、冒号"的情况，避免和除号混淆
    if (c === '/' && /[=(,:[\{!&|?;]\s*$/.test(out)) {
      out += ' '; i++;
      while (i < n && src[i] !== '/') { if (src[i] === '\\') i++; out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += ' '; i++;
      continue;
    }
    out += c; i++;
  }
  return out;
}

var files = walk(ROOT, []), bad = 0;
files.forEach(function (file) {
  var lines = strip(fs.readFileSync(file, 'utf8')).split('\n'), hits = [];
  lines.forEach(function (line, no) {
    RULES.forEach(function (rule) {
      if (rule[1].test(line)) hits.push('  第 ' + (no + 1) + ' 行  ' + rule[0] + '  →  ' + line.trim().slice(0, 90));
    });
  });
  if (hits.length) {
    bad += hits.length;
    console.log(path.relative(path.join(__dirname, '..'), file));
    console.log(hits.join('\n'));
  }
});

if (bad) {
  console.log('\n发现 ' + bad + ' 处新式写法，共 ' + files.length + ' 个文件。请改成 ES5 写法。');
  process.exit(1);
}
console.log('写法检查通过：' + files.length + ' 个文件都只用了 ES5 写法');
