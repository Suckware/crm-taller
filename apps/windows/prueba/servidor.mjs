// Servidor de la prueba automática: sirve la página (dist/), dice el escenario y
// guarda lo que la página manda en resultado-<escenario>.json.
// Uso: node servidor.mjs <escenario>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const escenario = process.argv[2] || 'aldia';
const dist = path.join(import.meta.dirname, 'dist');
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json' };
// PNG de 1x1.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/escenario.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ escenario })); return; }
  if (url.pathname === '/lento.png') { setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(png); }, 5000); return; }
  if (url.pathname === '/resultado' && req.method === 'POST') {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => { fs.writeFileSync(path.join(import.meta.dirname, `resultado-${escenario}.json`), b); res.writeHead(204); res.end(); console.log('resultado', b); });
    return;
  }
  const f = path.join(dist, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, ''));
  if (!f.startsWith(dist) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': tipos[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(4321, '127.0.0.1', () => console.log(`Prueba en http://127.0.0.1:4321/ (${escenario})`));
