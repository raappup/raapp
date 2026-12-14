const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const types = { '.png': 'image/png', '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  // Serve only the static app and its assets, not the rest of the checkout.
  const file = pathname === '/' ? '/index.html' : pathname;
  if (!/^\/(?:index\.html|(?:css|js|img)\/[\w.-]+|manifest\.json|[\w-]+\.(?:ico|png))$/.test(file)) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(path.join(root, file), (error, body) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
}).listen(4317, '127.0.0.1');
