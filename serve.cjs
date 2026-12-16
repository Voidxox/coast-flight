const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, 'dist');
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.json':'application/json', '.glb':'model/gltf-binary', '.wasm':'application/wasm', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.svg':'image/svg+xml', '.webp':'image/webp' };
const server = http.createServer((req,res) => {
  let filename;
  try { const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);filename=path.resolve(root,'.'+(name==='/'?'/index.html':name)); } catch {res.writeHead(400);res.end();return;}
  if(!filename.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
  fs.stat(filename,(error,stat)=>{
    if(error||!stat.isFile()){res.writeHead(404);res.end('Not found');return;}
    res.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-cache'});
    if(req.method==='HEAD')res.end();else fs.createReadStream(filename).pipe(res);
  });
});
server.listen(4311,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:4311/'));
