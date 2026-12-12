'use strict';
// 极简静态服务器（不需要安装任何东西）：node tools/serve.js [端口]
// 启动后在浏览器打开 http://127.0.0.1:8080/web/ 就能预览。
// 只监听本机 127.0.0.1，外面访问不到。
var http = require('http');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png'
};
var port = parseInt(process.argv[2], 10) || 8080;

http.createServer(function (req, res) {
  var p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/web/index.html';
  if (p.charAt(p.length - 1) === '/') p += 'index.html';
  var file = path.normalize(path.join(ROOT, p));
  if (file.indexOf(ROOT + path.sep) !== 0) { res.writeHead(403); res.end('禁止访问'); return; }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404); res.end('没有这个文件'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', function () {
  console.log('预览地址：http://127.0.0.1:' + port + '/web/  （按 Ctrl+C 停止）');
});
