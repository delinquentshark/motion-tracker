// Serves this folder at http://localhost:8123, to this computer only. Needs Node.js, nothing to install.
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = 8123, ROOT = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.mp4': 'video/mp4', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.json': 'application/json', '.onnx': 'application/octet-stream' };
http.createServer((req, res) => {
  let name;
  try { name = decodeURIComponent(req.url.split('?')[0]); } catch { name = '/404'; }
  const file = path.join(ROOT, name === '/' ? 'index.html' : name), type = TYPES[path.extname(file).toLowerCase()];
  if (!file.startsWith(ROOT + path.sep) || !type) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }); res.end(data);
  });
}).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Motion Tracker may already be running: http://localhost:${PORT}` : e.message); process.exit(1); })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`Motion Tracker is running at http://localhost:${PORT}\nClose this window to stop it.`);
    if (process.argv[2] === 'open' && process.platform === 'win32') require('child_process').exec(`start http://localhost:${PORT}`);
  });
