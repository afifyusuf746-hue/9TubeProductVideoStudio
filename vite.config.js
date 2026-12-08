import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function localVercelApiPlugin() {
  const routes = {
    '/api/status': () => import('./api/status.js'),
    '/api/script': () => import('./api/script.js'),
    '/api/tts': () => import('./api/tts.js'),
    '/api/image-proxy': () => import('./api/image-proxy.js')
  };

  const attachMiddleware = (middlewares) => {
    middlewares.use(async (req, res, next) => {
      const pathname = (req.url || '').split('?')[0];
      const loader = routes[pathname];
      if (!loader) return next();

      try {
        const mod = await loader();
        const method = (req.method || 'GET').toUpperCase();
        const handler = mod[method];
        if (typeof handler !== 'function') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: `Method ${method} not allowed` }));
          return;
        }

        const chunks = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const bodyBuf = Buffer.concat(chunks);
        const fullUrl = `http://${req.headers.host || 'localhost:5173'}${req.url}`;

        const webReq = new Request(fullUrl, {
          method,
          headers: req.headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : bodyBuf
        });

        const webRes = await handler(webReq);
        res.statusCode = webRes.status;
        webRes.headers.forEach((value, key) => {
          res.setHeader(key, value);
        });
        const arrayBuf = await webRes.arrayBuffer();
        res.end(Buffer.from(arrayBuf));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: err?.message || 'Internal local API error' }));
      }
    });
  };

  return {
    name: 'local-vercel-api',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localVercelApiPlugin()]
});
