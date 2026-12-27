const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
function db() { return getDb(); }

router.get('/config', (req, res) => {
  const rows = db().prepare('SELECT key, value FROM config').all();
  const config = {};
  rows.forEach(r => { config[r.key] = r.value; });
  res.json({ success: true, config });
});

router.get('/categories', (req, res) => {
  const serverId = req.query.server;
  let categories;
  if (serverId) {
    categories = db().prepare('SELECT * FROM categories WHERE (server_id = ? OR server_id IS NULL) AND is_active = 1 ORDER BY sort_order, id').all(serverId);
  } else {
    categories = db().prepare('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order, id').all();
  }
  res.json({ success: true, categories });
});

router.get('/perks', (req, res) => {
  const categoryId = req.query.category;
  let perks;
  if (categoryId) {
    perks = db().prepare('SELECT p.*, c.name as category_name, c.icon as category_icon FROM perks p LEFT JOIN categories c ON p.category_id = c.id WHERE p.category_id = ? AND p.is_active = 1 ORDER BY p.sort_order, p.id').all(categoryId);
  } else {
    perks = db().prepare('SELECT p.*, c.name as category_name, c.icon as category_icon FROM perks p LEFT JOIN categories c ON p.category_id = c.id WHERE p.is_active = 1 ORDER BY p.sort_order, p.id').all();
  }
  perks.forEach(p => {
    try { p.commands = JSON.parse(p.commands || '[]'); } catch { p.commands = []; }
    try { p.quantities = JSON.parse(p.quantities || '[]'); } catch { p.quantities = []; }
    if (!Array.isArray(p.commands)) p.commands = String(p.commands || '').split('\n').filter(Boolean);
    if (!Array.isArray(p.quantities)) p.quantities = [];
  });
  res.json({ success: true, perks });
});

router.get('/servers', (req, res) => {
  const servers = db().prepare('SELECT * FROM servers ORDER BY id').all();
  res.json({ success: true, servers });
});

router.get('/top-buyers', (req, res) => {
  const buyers = db().prepare('SELECT * FROM top_buyers ORDER BY slot_order ASC LIMIT 10').all();
  res.json({ success: true, buyers });
});

router.get('/staff', (req, res) => {
  const roles = db().prepare('SELECT * FROM staff_roles ORDER BY sort_order, id').all();
  roles.forEach(role => {
    role.members = db().prepare('SELECT * FROM staff_members WHERE role_id = ? ORDER BY id').all(role.id);
  });
  res.json({ success: true, staff: roles });
});

router.get('/coupon/:code', (req, res) => {
  const code = req.params.code.toUpperCase();
  const coupon = db().prepare('SELECT * FROM coupons WHERE UPPER(code) = ? AND is_active = 1').get(code);
  if (!coupon) return res.json({ success: false, message: 'Invalid coupon code' });
  if (coupon.max_uses > 0 && coupon.used_count >= coupon.max_uses) return res.json({ success: false, message: 'Coupon has reached maximum uses' });
  if (coupon.expiry && new Date(coupon.expiry) < new Date()) return res.json({ success: false, message: 'Coupon has expired' });
  try { coupon.allowed_perk_ids = JSON.parse(coupon.allowed_perk_ids || '[]'); } catch { coupon.allowed_perk_ids = []; }
  res.json({ success: true, coupon: { code: coupon.code, discount_percent: coupon.discount_percent, allowed_perk_ids: coupon.allowed_perk_ids, type: coupon.type, value: coupon.value } });
});

router.post('/player/lookup', async (req, res) => {
  const { username, edition } = req.body;
  if (!username || username.trim().length < 2) return res.json({ success: false, message: 'Username is required (min 2 chars)' });
  const cleanName = username.trim();
  try {
    const mcRes = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(cleanName)}`);
    if (mcRes.ok) {
      const data = await mcRes.json();
      const uuid = data.id.replace(/-/g, '');
      const formattedUuid = `${uuid.slice(0,8)}-${uuid.slice(8,12)}-${uuid.slice(12,16)}-${uuid.slice(16,20)}-${uuid.slice(20)}`;
      return res.json({
        success: true,
        username: data.name,
        uuid: formattedUuid,
        avatarUrl: `https://mc-heads.net/avatar/${uuid}/64`,
        bodyUrl: `https://mc-heads.net/body/${uuid}/100`,
        edition: edition || 'java',
        cracked: false,
        verified: true
      });
    }
    const fallbackUuid = generateFakeUuid(cleanName);
    return res.json({
      success: true,
      username: cleanName,
      uuid: fallbackUuid,
      avatarUrl: `https://mc-heads.net/avatar/${fallbackUuid.replace(/-/g, '')}/64`,
      bodyUrl: `https://mc-heads.net/body/${fallbackUuid.replace(/-/g, '')}/100`,
      edition: edition || 'java',
      cracked: true,
      verified: false
    });
  } catch (err) {
    return res.json({ success: false, message: 'Failed to look up player' });
  }
});

function generateFakeUuid(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0');
  return `${hex}-0000-0000-0000-${hex}${hex}`.slice(0, 36);
}

module.exports = router;
