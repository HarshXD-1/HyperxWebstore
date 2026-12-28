const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { initDB, init, seed } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
if (!process.env.ADMIN_PASSWORD) throw new Error('Set env ADMIN_PASSWORD');
if (process.env.RENDER) process.env.NODE_ENV = process.env.NODE_ENV || 'production';
// unique per deployment and stable across restarts
for (const k of ['SESSION_SECRET', 'PAIRING_CODE']) if (!process.env[k]) process.env[k] = require('crypto').scryptSync(process.env.ADMIN_PASSWORD, k + (process.env.RENDER_SERVICE_ID || require('os').hostname()), 24).toString('hex');

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.set('trust proxy', 1);
app.use(session({
  secret: process.env.SESSION_SECRET ,
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
  }
}));

async function start() {
  await initDB();
  init();
  const d = require('./db').getDb(); if (!d.prepare('SELECT id FROM servers').get()) d.prepare('INSERT INTO servers (name, store_url) VALUES (?, ?)').run('Lifesteal', '');
  const hx = require('./routes/hx'); hx.start(); app.use(hx.router);

  const uploadsDir = path.join(__dirname, 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

  const assetsImgDir = path.join(__dirname, 'assets', 'img');

  // /stuff/* aliases to assets/img/* (for checkout, terms, privacy, refund pages)
  app.use('/stuff', express.static(assetsImgDir));

  // /uploads/* serves from uploads/ first, falls back to assets/img/ for seed data images
  app.use('/uploads', express.static(uploadsDir));
  app.use('/uploads', express.static(assetsImgDir));

  const storeRoutes = require('./routes/store');
  const paymentRoutes = require('./routes/payment');
  const adminRoutes = require('./routes/admin');

  app.use((req, res, next) => {
    const cfg = k => require('./db').getDb().prepare('SELECT value FROM config WHERE key = ?').get(k)?.value;
    const A = '/' + (process.env.ADMIN_PATH || 'admin').replace(/[^\w-]/g, '');
    const open = req.session.admin || req.path === A || req.path.startsWith(A + '/') || /^\/(api\/(admin|plugin)|assets|uploads|stuff)\//.test(req.path);
    if (cfg('maintenance_mode') === 'true' && req.session.admin && req.path === '/') {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
      return res.send(html.replace('</body>', '<div style="position:fixed;bottom:0;left:0;right:0;background:#b91c1c;color:#fff;text-align:center;padding:8px;z-index:100001">Maintenance ON: only you (the admin) can see the store</div></body>'));
    }
    if (open || cfg('maintenance_mode') !== 'true') return next();
    const msg = String(cfg('maintenance_message') || 'Store is under maintenance.').replace(/[&<>]/g, c => '&#' + c.charCodeAt(0) + ';');
    res.status(503).send('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#0b0d18;color:#fff;font-family:sans-serif;text-align:center;padding:20vh 16px"><h2>' + msg + '</h2>');
  });

  app.use((req, res, next) => req.method === 'GET' && /\/index\.html$/.test(req.path) && !req.path.startsWith('/assets/')
    ? res.redirect(301, req.originalUrl.replace(/^\/+/, '/').replace(/index\.html/, '').replace(/(.)\/(?=$|\?)/, '$1')) : next());
  app.use('/api/store', storeRoutes);
  app.use('/api/payment', paymentRoutes);
  app.use('/api/admin', adminRoutes);

  app.post('/api/player/lookup', async (req, res) => {
    const { username, edition } = req.body;
    if (!username || username.trim().length < 2) return res.json({ success: false, message: 'Username is required' });
    const cleanName = username.trim();
    try {
      const mcRes = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`);
      if (mcRes.ok) {
        const data = await mcRes.json();
        const uuid = data.id.replace(/-/g, '');
        const formattedUuid = `${uuid.slice(0,8)}-${uuid.slice(8,12)}-${uuid.slice(12,16)}-${uuid.slice(16,20)}-${uuid.slice(20)}`;
        return res.json({ success: true, username: data.name, uuid: formattedUuid, avatarUrl: `https://mc-heads.net/avatar/${uuid}/64`, bodyUrl: `https://mc-heads.net/body/${uuid}/100`, edition: edition || 'java', cracked: false, verified: true });
      }
      return res.json({ success: true, username: cleanName, uuid: '00000000-0000-0000-0000-000000000000', avatarUrl: `https://mc-heads.net/avatar/steve/64`, bodyUrl: `https://mc-heads.net/body/steve/100`, edition: edition || 'java', cracked: true, verified: false });
    } catch { return res.json({ success: false, message: 'Failed to look up player' }); }
  });

  app.get('/api/admin/heartbeat', (req, res) => {
    res.json({ success: true, online: false });
  });

  // Clean URL fallback routing (must be BEFORE static middleware)
  const A = '/' + (process.env.ADMIN_PATH || 'admin').replace(/[^\w-]/g, '');
  const page = f => (req, res) => res.type('html').send(fs.readFileSync(path.join(__dirname, 'admin', f), 'utf8').replace(/(['"`])\/admin(?=['"`\/?])/g, '$1' + A)
    .replace(/<div class="nav-item" data-page="checkout">/, m => ['payments|<i class="fa-solid fa-wallet"></i>Payments', 'pages|<i class="fa-solid fa-file-lines"></i>Pages', 'theme|<i class="fa-solid fa-palette"></i>Theme', 'policies|<i class="fa-solid fa-scale-balanced"></i>Policies'].map(x => x.split('|')).map(([id, t]) => `<div class="nav-item" data-page="${id}">${t}</div>`).join('') + m)
    .replace(/<div[^>]*id="page-servers"[^>]*>/, m => m + `<iframe id="hxConnect" src="${A}/connect" style="width:100%;height:60vh;border:0"></iframe>`)
    .replace(/<div[^>]*id="page-checkout"/, m => ['payments', 'pages', 'theme', 'policies'].map(id => m.replace('page-checkout', 'page-' + id).replace(' active', '') + `><iframe src="${A}/${id}" style="width:100%;height:80vh;border:0"></iframe></div>`).join('') + m));
  app.get(A + '/login', page('login.html'));
  app.get(A, (req, res, next) => req.session.admin ? next() : res.redirect(A + '/login'), page('index.html'));
  // never serve source, database or the admin folder as static files
  app.use((req, res, next) => /^\/+(admin|routes|node_modules)(\/|$)|\.(js|db|json|yaml|md)$|\/\./i.test(decodeURIComponent(req.path)) && !req.path.startsWith('/assets/') ? res.status(404).send(require('./routes/hx').notFound()) : next());

  // Static files with index fallback
  app.use(express.static(__dirname, { index: 'index.html', extensions: ['html'] }));

  // SPA fallback — if no file matched, serve the closest index.html
  app.get('*', (req, res) => {
    const urlPath = req.path.replace(/\/+$/, '') || '/';
    const candidate = path.join(__dirname, urlPath, 'index.html');
    if (fs.existsSync(candidate)) return res.sendFile(candidate);
    res.status(404).send(require('./routes/hx').notFound());
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  HyperxWebstore Store running at http://localhost:${PORT}\n`);
    console.log(`  Store:       http://localhost:${PORT}`);
    console.log(`  Admin Login: http://localhost:${PORT}/admin/login`);
    console.log(`  Staff:       http://localhost:${PORT}/staff`);
    console.log(`  Vote:        http://localhost:${PORT}/vote`);
    console.log(`  Checkout:    http://localhost:${PORT}/checkout\n`);
  });
}

start().catch(err => { console.error('Failed to start:', err); process.exit(1); });
