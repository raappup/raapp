const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(process.env.PAGES_OUTPUT || '_site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
if (!fs.existsSync(path.join(root, 'beta', 'build-info.json'))) {
  throw Error('Build the paired Pages artifact before running browser tests');
}
http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  if (!pathname.startsWith('/raapp/')) return res.writeHead(404).end();
  const name = pathname.slice('/raapp/'.length);
  const target = path.resolve(root, name.endsWith('/') || !name ? name + 'index.html' : name);
  if (!target.startsWith(root + path.sep)) return res.writeHead(404).end();
  fs.readFile(target, (err, body) => {
    if (err) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream',
      'Cache-Control': 'no-store' });
    res.end(body);
  });
}).listen(4318, '127.0.0.1');
