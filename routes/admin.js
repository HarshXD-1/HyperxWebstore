const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
function db() { return getDb(); }
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const storage = multer.diskStorage({
  destination: (req, file, cb) => { cb(null, path.join(__dirname, '..', 'uploads')); },
  filename: (req, file, cb) => { const ext = path.extname(file.originalname); cb(null, 'img_' + Date.now() + uuidv4().slice(0, 8) + ext); }
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const loginAttempts = new Map(); // ip -> { count, resetAt }
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

function requireAuth(req, res, next) {
  if (req.session && req.session.admin) return next();
  res.status(401).json({ success: false, message: 'Unauthorized' });
}

router.post('/login', (req, res) => {
  const ip = req.ip || req.connection.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
    return res.status(429).json({ success: false, message: 'Too many login attempts. Try again later.' });
  }
  const { password } = req.body;
  if (typeof password === 'string' && password === ADMIN_PASSWORD) {
    loginAttempts.delete(ip);
    req.session.admin = true;
    res.json({ success: true, message: 'Logged in' });
  } else {
    const next = (!entry || entry.resetAt <= now) ? { count: 1, resetAt: now + WINDOW_MS } : { count: entry.count + 1, resetAt: entry.resetAt };
    loginAttempts.set(ip, next);
    res.json({ success: false, message: 'Invalid password' });
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ success: true, admin: true });
});

router.post('/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

router.get('/dashboard', requireAuth, (req, res) => {
  const totalProducts = db().prepare('SELECT COUNT(*) as c FROM perks WHERE is_active = 1').get().c;
  const totalCategories = db().prepare('SELECT COUNT(*) as c FROM categories').get().c;
  const totalOrders = db().prepare('SELECT COUNT(*) as c FROM purchases').get().c;
  const totalRevenue = db().prepare('SELECT COALESCE(SUM(amount), 0) as s FROM purchases WHERE status = \'completed\'').get().s;
  const totalCoupons = db().prepare('SELECT COUNT(*) as c FROM coupons').get().c;
  const totalStaff = db().prepare('SELECT COUNT(*) as c FROM staff_members').get().c;
  const recentPurchases = db().prepare('SELECT * FROM purchases ORDER BY created_at DESC LIMIT 10').all();
  res.json({ success: true, dashboard: { totalProducts, totalCategories, totalOrders, totalRevenue, totalCoupons, totalStaff, recentPurchases } });
});

router.get('/products', requireAuth, (req, res) => {
  const perks = db().prepare('SELECT p.*, c.name as category_name FROM perks p LEFT JOIN categories c ON p.category_id = c.id ORDER BY p.id').all();
  perks.forEach(p => {
    try { p.commands = JSON.parse(p.commands || '[]'); } catch { p.commands = []; }
    try { p.quantities = JSON.parse(p.quantities || '[]'); } catch { p.quantities = []; }
  });
  res.json({ success: true, products: perks });
});

router.post('/products', requireAuth, (req, res) => {
  const { name, description, price, category_id, image_url, commands, sale_enabled, sale_price, sale_end, is_active, is_out_of_stock, expiry_days, has_quantity, quantities } = req.body;
  if (!name) return res.json({ success: false, message: 'Name required' });
  const result = db().prepare('INSERT INTO perks (category_id, name, description, price, image_url, is_active, is_out_of_stock, sale_enabled, sale_price, sale_end, expiry_days, commands, has_quantity, quantities, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))')
    .run(category_id || null, name, description || '', price || '0', image_url || '', is_active !== false ? 1 : 0, is_out_of_stock ? 1 : 0, sale_enabled ? 1 : 0, sale_price || null, sale_end || null, expiry_days || 0, JSON.stringify(commands || []), has_quantity ? 1 : 0, JSON.stringify(quantities || []));
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/products/:id', requireAuth, (req, res) => {
  const { name, description, price, category_id, image_url, commands, sale_enabled, sale_price, sale_end, is_active, is_out_of_stock, expiry_days, has_quantity, quantities } = req.body;
  db().prepare('UPDATE perks SET name=?, description=?, price=?, category_id=?, image_url=?, is_active=?, is_out_of_stock=?, sale_enabled=?, sale_price=?, sale_end=?, expiry_days=?, commands=?, has_quantity=?, quantities=? WHERE id=?')
    .run(name, description || '', price || '0', category_id || null, image_url || '', is_active !== false ? 1 : 0, is_out_of_stock ? 1 : 0, sale_enabled ? 1 : 0, sale_price || null, sale_end || null, expiry_days || 0, JSON.stringify(commands || []), has_quantity ? 1 : 0, JSON.stringify(quantities || []), req.params.id);
  res.json({ success: true });
});

router.delete('/products/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM perks WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/categories', requireAuth, (req, res) => {
  const cats = db().prepare('SELECT * FROM categories ORDER BY sort_order, id').all();
  res.json({ success: true, categories: cats });
});

router.post('/categories', requireAuth, (req, res) => {
  const { name, icon, description, sort_order, is_active, server_id } = req.body;
  if (!name) return res.json({ success: false, message: 'Name required' });
  const result = db().prepare('INSERT INTO categories (server_id, name, icon, description, sort_order, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime(\'now\'))')
    .run(server_id || null, name, icon || '', description || '', sort_order || 0, is_active !== false ? 1 : 0);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/categories/:id', requireAuth, (req, res) => {
  const { name, icon, description, sort_order, is_active, server_id } = req.body;
  db().prepare('UPDATE categories SET server_id=?, name=?, icon=?, description=?, sort_order=?, is_active=? WHERE id=?')
    .run(server_id || null, name, icon || '', description || '', sort_order || 0, is_active ? 1 : 0, req.params.id);
  res.json({ success: true });
});

router.delete('/categories/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/coupons', requireAuth, (req, res) => {
  const coupons = db().prepare('SELECT * FROM coupons ORDER BY id').all();
  coupons.forEach(c => { try { c.allowed_perk_ids = JSON.parse(c.allowed_perk_ids || '[]'); } catch { c.allowed_perk_ids = []; } });
  res.json({ success: true, coupons });
});

router.post('/coupons', requireAuth, (req, res) => {
  const { code, type, value, discount_percent, max_uses, expiry, is_active, allowed_perk_ids } = req.body;
  if (!code) return res.json({ success: false, message: 'Code required' });
  try {
    const result = db().prepare('INSERT INTO coupons (code, type, value, discount_percent, max_uses, expiry, is_active, allowed_perk_ids, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))')
      .run(code.toUpperCase(), type || 'percentage', value || 0, discount_percent || value || 0, max_uses || 0, expiry || null, is_active !== false ? 1 : 0, JSON.stringify(allowed_perk_ids || []));
    res.json({ success: true, id: result.lastInsertRowid });
  } catch (e) {
    res.json({ success: false, message: 'Coupon code already exists' });
  }
});

router.put('/coupons/:id', requireAuth, (req, res) => {
  const { code, type, value, discount_percent, max_uses, expiry, is_active, allowed_perk_ids } = req.body;
  db().prepare('UPDATE coupons SET code=?, type=?, value=?, discount_percent=?, max_uses=?, expiry=?, is_active=?, allowed_perk_ids=? WHERE id=?')
    .run(code.toUpperCase(), type || 'percentage', value || 0, discount_percent || value || 0, max_uses || 0, expiry || null, is_active ? 1 : 0, JSON.stringify(allowed_perk_ids || []), req.params.id);
  res.json({ success: true });
});

router.delete('/coupons/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM coupons WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/staff', requireAuth, (req, res) => {
  const roles = db().prepare('SELECT * FROM staff_roles ORDER BY sort_order, id').all();
  roles.forEach(role => { role.members = db().prepare('SELECT * FROM staff_members WHERE role_id = ?').all(role.id); });
  res.json({ success: true, staff: roles });
});

router.post('/staff/roles', requireAuth, (req, res) => {
  const { name, color, icon, sort_order } = req.body;
  if (!name) return res.json({ success: false, message: 'Name required' });
  const result = db().prepare('INSERT INTO staff_roles (name, color, icon, sort_order, created_at) VALUES (?, ?, ?, ?, datetime(\'now\'))')
    .run(name, color || '#ffffff', icon || 'fa-solid fa-user', sort_order || 0);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/staff/roles/:id', requireAuth, (req, res) => {
  const { name, color, icon, sort_order } = req.body;
  db().prepare('UPDATE staff_roles SET name=?, color=?, icon=?, sort_order=? WHERE id=?')
    .run(name, color || '#ffffff', icon || 'fa-solid fa-user', sort_order || 0, req.params.id);
  res.json({ success: true });
});

router.delete('/staff/roles/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM staff_members WHERE role_id = ?').run(req.params.id);
  db().prepare('DELETE FROM staff_roles WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.post('/staff/members', requireAuth, (req, res) => {
  const { username, image_url, role_id } = req.body;
  if (!username) return res.json({ success: false, message: 'Username required' });
  const result = db().prepare('INSERT INTO staff_members (username, image_url, role_id, created_at) VALUES (?, ?, ?, datetime(\'now\'))')
    .run(username, image_url || '', role_id || null);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/staff/members/:id', requireAuth, (req, res) => {
  const { username, image_url, role_id } = req.body;
  db().prepare('UPDATE staff_members SET username=?, image_url=?, role_id=? WHERE id=?')
    .run(username, image_url || '', role_id || null, req.params.id);
  res.json({ success: true });
});

router.delete('/staff/members/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM staff_members WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/servers', requireAuth, (req, res) => {
  const servers = db().prepare('SELECT * FROM servers ORDER BY id').all();
  res.json({ success: true, servers });
});

router.post('/servers', requireAuth, (req, res) => {
  const { name, store_url } = req.body;
  if (!name) return res.json({ success: false, message: 'Name required' });
  const result = db().prepare('INSERT INTO servers (name, store_url) VALUES (?, ?)').run(name, store_url || null);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/servers/:id', requireAuth, (req, res) => {
  const { name, store_url } = req.body;
  db().prepare('UPDATE servers SET name=?, store_url=? WHERE id=?').run(name, store_url || null, req.params.id);
  res.json({ success: true });
});

router.delete('/servers/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM servers WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/top-buyers', requireAuth, (req, res) => {
  const buyers = db().prepare('SELECT * FROM top_buyers ORDER BY slot_order ASC').all();
  res.json({ success: true, buyers });
});

router.post('/top-buyers', requireAuth, (req, res) => {
  const { mc_username, mc_uuid, total_spent, slot_order } = req.body;
  if (!mc_username) return res.json({ success: false, message: 'Username required' });
  const result = db().prepare('INSERT INTO top_buyers (mc_username, mc_uuid, total_spent, slot_order) VALUES (?, ?, ?, ?)')
    .run(mc_username, mc_uuid || '', total_spent || 0, slot_order || 0);
  res.json({ success: true, id: result.lastInsertRowid });
});

router.put('/top-buyers/:id', requireAuth, (req, res) => {
  const { mc_username, mc_uuid, total_spent, slot_order } = req.body;
  db().prepare('UPDATE top_buyers SET mc_username=?, mc_uuid=?, total_spent=?, slot_order=? WHERE id=?')
    .run(mc_username, mc_uuid || '', total_spent || 0, slot_order || 0, req.params.id);
  res.json({ success: true });
});

router.delete('/top-buyers/:id', requireAuth, (req, res) => {
  db().prepare('DELETE FROM top_buyers WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

router.get('/config', requireAuth, (req, res) => {
  const rows = db().prepare('SELECT key, value FROM config').all();
  const config = {};
  rows.forEach(r => { config[r.key] = r.value; });
  res.json({ success: true, config });
});

router.put('/config', requireAuth, (req, res) => {
  const updates = req.body;
  const insertStmt = db().prepare('INSERT INTO config (key, value) VALUES (?, ?)');
  const updateStmt = db().prepare('UPDATE config SET value = ? WHERE key = ?');
  const tx = db().transaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      const val = typeof v === 'string' ? v : JSON.stringify(v);
      const existing = db().prepare('SELECT key FROM config WHERE key = ?').get(k);
      if (existing) {
        updateStmt.run(val, k);
      } else {
        insertStmt.run(k, val);
      }
    }
  });
  tx();
  res.json({ success: true });
});

router.get('/purchases', requireAuth, (req, res) => {
  const status = req.query.status;
  let purchases;
  if (status) {
    purchases = db().prepare('SELECT * FROM purchases WHERE status = ? ORDER BY created_at DESC').all(status);
  } else {
    purchases = db().prepare('SELECT * FROM purchases ORDER BY created_at DESC LIMIT 100').all();
  }
  res.json({ success: true, purchases });
});

router.get('/whitelisted-emails', requireAuth, (req, res) => {
  const emails = db().prepare('SELECT * FROM whitelisted_emails ORDER BY id').all();
  res.json({ success: true, emails: emails.map(e => e.email) });
});

router.post('/whitelisted-emails', requireAuth, (req, res) => {
  const { email } = req.body;
  if (!email) return res.json({ success: false, message: 'Email required' });
  try {
    db().prepare('INSERT INTO whitelisted_emails (email) VALUES (?)').run(email);
    res.json({ success: true });
  } catch {
    res.json({ success: false, message: 'Email already exists' });
  }
});

router.delete('/whitelisted-emails/:email', requireAuth, (req, res) => {
  db().prepare('DELETE FROM whitelisted_emails WHERE email = ?').run(decodeURIComponent(req.params.email));
  res.json({ success: true });
});

router.post('/upload', requireAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.json({ success: false, message: 'No file uploaded' });
  res.json({ success: true, url: '/uploads/' + req.file.filename, filename: req.file.filename });
});

module.exports = router;
