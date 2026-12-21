import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGames } from './lib/nfl.js';
import { initStore, listBets, createBet, deleteBet, purgeAll, getBankroll, setBankroll, bankrollSummary } from './lib/bets.js';
import { buildXlsx } from './lib/export.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
// Serve fresh data on the 45s client cadence; short cache avoids hammering ESPN.
const CACHE_TTL_MS = 40_000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
};

const cache = { data: null, fetchedAt: 0, inflight: null };

function getCachedGames() {
  const now = Date.now();
  if (cache.data && now - cache.fetchedAt <= CACHE_TTL_MS) {
    return cache.data;
  }
  if (cache.inflight) {
    return cache.inflight; // dedupe concurrent refreshes
  }
  cache.inflight = getGames()
    .then((data) => {
      cache.data = data;
      cache.fetchedAt = Date.now();
      return data;
    })
    .finally(() => {
      cache.inflight = null;
    });
  return cache.inflight;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        req.destroy();
        reject(new Error('Request body too large.'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

async function serveStatic(urlPath, res) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  // Anchor to PUBLIC_DIR so ".." can never escape it.
  const filePath = path.resolve(PUBLIC_DIR, '.' + path.normalize('/' + rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/games') {
      sendJson(res, 200, await getCachedGames());
      return;
    }

    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      return;
    }

    if (url.pathname === '/api/bets' && req.method === 'GET') {
      const gamesData = await getCachedGames();
      const bets = await listBets(gamesData.games);
      sendJson(res, 200, { bets });
      return;
    }

    if (url.pathname === '/api/bankroll' && req.method === 'GET') {
      const gamesData = await getCachedGames();
      const bets = await listBets(gamesData.games);
      const { opening } = await getBankroll();
      sendJson(res, 200, bankrollSummary(bets, opening));
      return;
    }

    if (url.pathname === '/api/bankroll' && req.method === 'POST') {
      const body = await readBody(req);
      const rec = await setBankroll(body.opening);
      sendJson(res, 200, rec);
      return;
    }

    if (url.pathname === '/api/export' && req.method === 'GET') {
      const gamesData = await getCachedGames();
      const bets = await listBets(gamesData.games);
      const { opening } = await getBankroll();
      const buf = buildXlsx(bets, opening);
      const date = new Date().toISOString().slice(0, 10);
      res.writeHead(200, {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="nfl-bets-${date}.xlsx"`,
        'content-length': buf.length,
      });
      res.end(buf);
      return;
    }

    if (url.pathname === '/api/bets' && req.method === 'POST') {
      const body = await readBody(req);
      const gamesData = await getCachedGames();
      const bet = await createBet(body, gamesData.games);
      sendJson(res, 201, { bet });
      return;
    }

    if (url.pathname === '/api/bets' && req.method === 'DELETE') {
      const result = await purgeAll();
      sendJson(res, 200, result);
      return;
    }

    const delMatch = url.pathname.match(/^\/api\/bets\/([0-9a-f-]+)$/);
    if (delMatch && req.method === 'DELETE') {
      const ok = await deleteBet(delMatch[1]);
      sendJson(res, ok ? 200 : 404, { ok });
      return;
    }

    await serveStatic(url.pathname, res);
  } catch (err) {
    const status = /^Game not found|Betting is closed|Invalid |Amount |Odds |No (spread|total)|Pick must|Request body|Bankroll/.test(err.message)
      ? 400
      : 500;
    sendJson(res, status, { error: err.message });
  }
});

async function start() {
  const loaded = await initStore();
  console.log(
    `Persistent store loaded: ${loaded.bets} bet(s), opening bankroll $${Number(loaded.opening).toFixed(2)} (data/)`
  );
  server.listen(PORT, () => {
    console.log(`NFL Sportsbook running at http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
});
