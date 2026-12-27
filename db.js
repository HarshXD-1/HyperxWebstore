const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

const DB_PATH = path.join(__dirname, 'store.db');
let _db = null;

function save() {
  if (!_db) return;
  if (global.hxTx) return;
  const data = _db.export();
  const sealed = require('./vault').seal(Buffer.from(data));
  fs.writeFileSync(DB_PATH, sealed);
  require('./persist').backup(sealed);
}

const handler = {
  get(target, prop) {
    if (prop === 'save') return save;
    return target[prop];
  }
};

const dbProxy = new Proxy({}, handler);

function prepare(sql) {
  return {
    run(...params) {
      _db.run(sql, params);
      const changes = _db.getRowsModified();
      const lastRowId = _db.exec('SELECT last_insert_rowid() as id');
      save();
      return {
        lastInsertRowid: lastRowId.length ? lastRowId[0].values[0][0] : 0,
        changes
      };
    },
    get(...params) {
      const stmt = _db.prepare(sql);
      try {
        if (params.length) stmt.bind(params);
        if (stmt.step()) {
          return stmt.getAsObject();
        }
        return undefined;
      } finally {
        stmt.free();
      }
    },
    all(...params) {
      const stmt = _db.prepare(sql);
      try {
        if (params.length) stmt.bind(params);
        const rows = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject());
        }
        return rows;
      } finally {
        stmt.free();
      }
    }
  };
}

function exec(sql) {
  _db.run(sql);
  save();
}

const wrappedDb = {
  prepare,
  exec,
  transaction(fn) {
    return function (...args) {
        global.hxTx = true;
      _db.run('BEGIN TRANSACTION');
      try {
        const result = fn(...args);
        _db.run('COMMIT');
        global.hxTx = false;
        save();
        save();
        return result;
      } catch (e) {
        global.hxTx = false;
        _db.run('ROLLBACK');
        throw e;
      }
    };
  },
  pragma() {},
  save
};

async function initDB() {
  await require('./persist').restore(DB_PATH);
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const buf = require('./vault').open(fs.readFileSync(DB_PATH));
    _db = new SQL.Database(buf);
  } else {
    _db = new SQL.Database();
  }
  return wrappedDb;
}

function getDb() { return wrappedDb; }

function init() {
  wrappedDb.exec(`
    CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      server_id INTEGER,
      name TEXT NOT NULL,
      icon TEXT DEFAULT '',
      description TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS perks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price TEXT DEFAULT '0',
      image_url TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      is_out_of_stock INTEGER DEFAULT 0,
      sale_enabled INTEGER DEFAULT 0,
      sale_price TEXT,
      sale_end TEXT,
      expiry_days INTEGER DEFAULT 0,
      expiry_commands TEXT,
      commands TEXT DEFAULT '[]',
      has_quantity INTEGER DEFAULT 0,
      quantities TEXT DEFAULT '[]',
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      type TEXT DEFAULT 'percentage',
      value REAL DEFAULT 0,
      discount_percent REAL DEFAULT 0,
      max_uses INTEGER DEFAULT 0,
      used_count INTEGER DEFAULT 0,
      expiry TEXT,
      is_active INTEGER DEFAULT 1,
      allowed_perk_ids TEXT DEFAULT '[]',
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS staff_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT DEFAULT '#ffffff',
      icon TEXT DEFAULT 'fa-solid fa-user',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS staff_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      image_url TEXT DEFAULT '',
      role_id INTEGER,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS servers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      store_url TEXT
    );
    CREATE TABLE IF NOT EXISTS top_buyers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mc_username TEXT NOT NULL,
      mc_uuid TEXT DEFAULT '',
      total_spent REAL DEFAULT 0,
      slot_order INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id TEXT UNIQUE,
      mc_username TEXT,
      mc_uuid TEXT,
      items TEXT DEFAULT '[]',
      amount REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'razorpay',
      status TEXT DEFAULT 'completed',
      coupon TEXT,
      checkout_info TEXT,
      notes TEXT DEFAULT '',
      razorpay_order_id TEXT,
      razorpay_payment_id TEXT,
      created_at TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS whitelisted_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL
    );
  `);
}

function seed() {
  const configCount = wrappedDb.prepare('SELECT COUNT(*) as c FROM config').get();
  if (configCount && configCount.c > 0) return;
  console.log('Seeding database with live site data...');

  const now = new Date().toISOString();
  const defaultConfig = {
    page_title: 'HyperxWebstore | Store', store_name: 'HyperxWebstore Store', store_desc: '', store_logo: '',
    server_ip: 'hyperxstore.net', server_port: '19132', admin_url_prefix: '1982',
    banner_enabled: 'true', banner_pill: '\ud83d\udd25 SUMMER SALE', banner_highlight: '30% OFF',
    banner_text: '30% off on every products!', banner_end_date: '',
    hero_visible: 'true', hero_title: '', hero_sub: '', header_visible: 'true',
    footer_visible: 'true', footer_brand: 'HyperxWebstore', footer_desc: 'Best Indian Minecraft Network',
    footer_copyright: '(c) 2026 HyperxWebstore Network. All Rights Reserved.',
    maintenance_mode: 'false', maintenance_message: 'We are currently performing scheduled maintenance. We will be back online shortly!',
    custom_html: '', about_html: '', tos: '', privacy_content: '', refund_content: '',
    discord_url: 'https://discord.gg/ThS4XSJ9bC', discord_webhook_url: '',
    discord_ping_uids: '801032212052967456,1175080410938613801,1519278223874195509',
    discord_purchase_webhook_enabled: 'false', discord_purchase_webhook_url: '',
    discord_purchase_webhook_title: '', discord_purchase_webhook_footer: '',
    discord_purchase_webhook_avatar: '', discord_purchase_webhook_color: '#10b981',
    discord_field_player: 'false', discord_field_products: 'false', discord_field_price: 'false',
    discord_field_amount: 'false', discord_field_time: 'false', discord_field_txid: 'false',
    discord_field_method: 'false', discord_field_coupon: 'false',
    instagram_url: 'https://www.instagram.com/donvisionyt', youtube_url: 'https://www.youtube.com/@DonVisionn',
    checkout_info_enabled: 'false', checkout_info_name_req: 'false', checkout_info_phone_req: 'false',
    checkout_info_pincode_req: 'false', checkout_info_address_req: 'false', checkout_info_discord_req: 'false',
    payment_enabled: 'false',
    nav_links: JSON.stringify([{ label: 'VOTE', url: '/vote', color: '#be123c', icon: 'fa-check-to-slot' }, { label: 'STAFF', url: '/staff', color: '#8b5cf6', icon: 'fa-users' }])
  };
  for (const [k, v] of Object.entries(defaultConfig)) {
    try {
      wrappedDb.prepare('INSERT INTO config (key, value) VALUES (?, ?)').run(k, v);
    } catch (e) { /* key already exists, skip */ }
  }

  const cats = [
    [1, 1, 'Ranks', '/uploads/img_1785092716551e0kmwc.png', 'Purchase Ranks and Shine in Server.', 0, 1],
    [2, 2, 'Coins', '/uploads/img_17850927304267k61ja.png', 'Purchase Coins and use in coinshop', 0, 1],
    [3, 3, 'Crate Keys', '/uploads/img_1785092745364b5tszd.png', 'Purchase Crate Keys and get Exclusive rewards from crates.', 0, 1],
    [4, 4, 'Kits', '/uploads/img_17850927697802fy21c.png', 'Purchase Kits for Quick Gear up.', 0, 1],
    [5, 5, 'Others', '/uploads/img_1785092788320lq29x1.png', 'Purchase Extra Perks to shine in game.', 0, 1],
    [6, 6, 'Merch', '/uploads/img_1785092840358bcar6y.png', 'Custom Perks Related to DonVision.', 0, 1]
  ];
  for (const c of cats) {
    wrappedDb.prepare('INSERT INTO categories (id, server_id, name, icon, description, sort_order, is_active, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?)').run(c[1], c[2], c[3], c[4], c[5], c[6], now);
  }

  const perks = [
    { id: 1, category_id: 1, name: 'PRO Rank [Monthly]', description: '<p><strong>Perks:</strong><br/>Create Up to <strong>5</strong> Auction Listings<br/>Create Up to <strong>5</strong> Homes<br/><strong>2</strong> Personal Vaults<br/><strong>Lime</strong> Chat Color<br/><strong>Pro Kit</strong> Access</p><p><strong>Commands:</strong><br/>/enderchest<br/>/anvil<br/>/nick<br/>/craft<br/>/crawl</p>', price: '99.00', image_url: '/uploads/img_1785093152534p82mm9.png', commands: '[{"command":"lp user {username} parent addtemp pro 1month"}]' },
    { id: 2, category_id: 1, name: 'MASTER Rank [Monthly]', description: '<p><strong>Perks:</strong><br/>Create Up to <strong>8</strong> Auction Listings<br/>Create Up to <strong>8</strong> Homes<br/><strong>3</strong> Personal Vaults<br/><strong>Blue</strong> Chat Color<br/><strong>Master Kit</strong> Access</p><p><strong>Commands:</strong><br/>/enderchest<br/>/anvil<br/>/nick<br/>/craft<br/>/crawl<br/>/ptime</p>', price: '249.00', image_url: '/uploads/img_1785093249090vyamez.png', commands: '[{"command":"lp user {username} parent addtemp master 1month"}]' },
    { id: 3, category_id: 1, name: 'DEADLIEST Rank [Monthly]', description: '<p><strong>Perks:</strong><br/>Create Up to <strong>10</strong> Auction Listings<br/>Create Up to <strong>10</strong> Homes<br/><strong>5</strong> Personal Vaults<br/><strong>Red</strong> Chat Color<br/><strong>Deadliest Kit</strong> Access</p><p><strong>Commands:</strong><br/>/enderchest<br/>/anvil<br/>/nick<br/>/craft<br/>/crawl<br/>/pweather<br/>/ptime</p>', price: '499.00', image_url: '/uploads/img_1785093475831qdj56q.png', commands: '[{"command":"lp user {username} parent addtemp deadliest 1month"}]' },
    { id: 4, category_id: 1, name: 'GOD Rank [Seasonal]', description: '<p><strong>Perks:</strong><br/>Create Up to <strong>12</strong> Auction Listings<br/>Create Up to <strong>12</strong> Homes<br/><strong>7</strong> Personal Vaults<br/><strong>Pink</strong> Chat Color<br/><strong>GOD Kit</strong> Access</p><p><strong>Commands:</strong><br/>/enderchest<br/>/anvil<br/>/lay<br/>/craft<br/>/crawl<br/>/pweather<br/>/ptime</p>', price: '799.00', image_url: '/uploads/img_17850935951715v4xgl.png', commands: '[{"command":"lp user {username} parent set god"}]' },
    { id: 5, category_id: 1, name: 'DON Rank [Seasonal]', description: '<p><strong>Perks:</strong><br/>Create Up to <strong>15</strong> Auction Listings<br/>Create Up to <strong>15</strong> Homes<br/><strong>10</strong> Personal Vaults<br/><strong>Orange</strong> Chat Color<br/><strong>DON Kit</strong> Access</p><p><strong>Commands:</strong><br/>/enderchest<br/>/anvil<br/>/nick<br/>/craft<br/>/crawl<br/>/lay<br/>/pweather<br/>/ptime</p>', price: '999.00', image_url: '/uploads/img_1785093684295qdd2z2.png', commands: '[{"command":"lp user {username} parent set don"}]' },
    { id: 6, category_id: 1, name: 'CUSTOM Rank [Seasonal]', description: '<p>Custom Ranks Have Custom Perks!</p>', price: '1499.00', image_url: '/uploads/img_1785093843027e03f1y.png', commands: '[{"command":"lp user {username} parent set custom"}]' },
    { id: 7, category_id: 2, name: '500 Coins', description: '<p><strong>500</strong> In Game Coins.</p>', price: '79.00', image_url: '/uploads/img_1785093939577ivm533.png', commands: '[{"command":"coins give {username} 500"}]' },
    { id: 8, category_id: 2, name: '1000 Coins', description: '<p><strong>1000</strong> In Game Coins.</p>', price: '149.00', image_url: '/uploads/img_17850940164280pqbzk.png', commands: '[{"command":"coins give {username} 1000"}]' },
    { id: 9, category_id: 2, name: '5000 Coins', description: '<p><strong>5000</strong> In Game Coins.</p>', price: '549.00', image_url: '/uploads/img_1785094042670wlqc5l.png', commands: '[{"command":"coins give {username} 5000"}]' },
    { id: 10, category_id: 2, name: '10,000 Coins', description: '<p><strong>10,000</strong> In Game Coins.</p>', price: '899.00', image_url: '/uploads/img_1785094087951quk4bg.png', commands: '[{"command":"coins give {username} 10000"}]' },
    { id: 11, category_id: 3, name: 'Spawner Key', description: '<p>Ability to open <strong>Spawner Crate</strong>.</p>', price: '39.00', image_url: '/uploads/img_1785094256599euyt0i.png', commands: '[{"command":"crate key give {username} spawner {amount}"}]', has_quantity: 1 },
    { id: 12, category_id: 3, name: 'Epic Key', description: '<p>Ability to open <strong>Epic Crate</strong>.</p>', price: '49.00', image_url: '/uploads/img_1785094348681b85h2v.png', commands: '[{"command":"crate key give {username} epic {amount}"}]', has_quantity: 1 },
    { id: 13, category_id: 3, name: 'Rare Key', description: '<p>Ability to open <strong>Rare Crate</strong>.</p>', price: '59.00', image_url: '/uploads/img_1785094389472hqdy7u.png', commands: '[{"command":"crate key give {username} rare {amount}"}]', has_quantity: 1 },
    { id: 14, category_id: 4, name: 'STROM Kit [PROT 3]', description: '<p>Strom Kit with Protection 3</p>', price: '229.00', image_url: '/uploads/img_1785094536472nqr965.png', expiry_days: 8, commands: '[{"command":"essentials:kit strom {username}"}]' },
    { id: 15, category_id: 5, name: 'Elytra', description: '<p><strong>Elytra.</strong></p>', price: '349.00', image_url: '/uploads/img_17850945789880pmi0f.png', commands: '[{"command":"give {username} elytra {amount}"}]', has_quantity: 1 },
    { id: 16, category_id: 5, name: 'Mace', description: '<p><strong>Mace.</strong></p>', price: '349.00', image_url: '/uploads/img_17850947198696ew97g.png', commands: '[{"command":"give {username} mace {amount}"}]', has_quantity: 1 },
    { id: 17, category_id: 6, name: 'DonVision Customized T- Shirt', description: '', price: '3999.00', image_url: '/uploads/img_1785094809596ct4vjm.png', is_out_of_stock: 1 },
    { id: 18, category_id: 6, name: 'DonVision Customized Mug', description: '', price: '3999.00', image_url: '/uploads/img_178509483325456icov.png', is_out_of_stock: 1 }
  ];
  const insertPerk = wrappedDb.prepare('INSERT INTO perks (id, category_id, name, description, price, image_url, is_active, is_out_of_stock, sale_enabled, expiry_days, commands, has_quantity, quantities, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const p of perks) {
    insertPerk.run(
      p.id, p.category_id, p.name, p.description, p.price, p.image_url,
      1, p.is_out_of_stock || 0, 0, p.expiry_days || 0,
      p.commands || '[]', p.has_quantity || 0, '[]', now
    );
  }

  const staffRoles = [[1, 'Owner', '#ff0000', 'fa-solid fa-crown', 0], [2, 'Admin', '#e1ff00', 'fa-solid fa-user-shield', 0], [3, 'DEVELOPERS', '#8000ff', 'fa-solid fa-laptop-code', 0], [4, 'Discord Staff', '#006eff', 'fa-solid fa-headset', 0], [5, 'In Game Staff', '#00ff40', 'fa-solid fa-gamepad', 0], [6, 'YouTubers', '#ff3838', 'fa-solid fa-video', 0]];
  for (const r of staffRoles) wrappedDb.prepare('INSERT INTO staff_roles (id, name, color, icon, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(r[0], r[1], r[2], r[3], r[4], now);

  const staffMembers = [[1, 'DonVision', '/uploads/img_1785092152181x9p69o.png', 1], [2, 'EchoPlayzOP', '/uploads/img_17850923006963v1gxr.png', 2], [3, 'NotFrostFiree', '/uploads/img_1785092311776a7nxkp.png', 2], [4, 'DeathPlayz211', '/uploads/img_1785092324254jbfxbg.png', 2], [5, 'GodXPro', '/uploads/img_1785092333059wof1mw.png', 3], [6, 'ItsUniquePlayz', '/uploads/img_1785092358663q3t5wz.png', 3], [7, 'MrSharon', '/uploads/img_1785092406996roogzp.png', 5], [8, 'TalhaPlaysOG', '/uploads/img_17850924212763emgbl.png', 5], [9, 'ItzFleeky', '/uploads/img_17850924464341gngqa.png', 6], [10, 'SalluBhay', '/uploads/img_1785092456720u81zzt.png', 6]];
  for (const m of staffMembers) wrappedDb.prepare('INSERT INTO staff_members (id, username, image_url, role_id, created_at) VALUES (?, ?, ?, ?, ?)').run(m[0], m[1], m[2], m[3], now);

  wrappedDb.prepare('INSERT INTO servers (id, name, store_url) VALUES (?, ?, ?)').run(1, 'Lifesteal', null);

  const topBuyers = [['auralessminor', 'c06f89064c8a49119c29ea1dbd1aab82', 4235.00, 1], ['ewwfrost_', 'c06f89064c8a49119c29ea1dbd1aab82', 2998.00, 2], ['Living_Rock', 'c06f89064c8a49119c29ea1dbd1aab82', 2645.00, 3], ['isaagi_', 'c06f89064c8a49119c29ea1dbd1aab82', 1248.00, 4], ['mahi___king', 'c06f89064c8a49119c29ea1dbd1aab82', 999.00, 5]];
  for (const b of topBuyers) wrappedDb.prepare('INSERT INTO top_buyers (mc_username, mc_uuid, total_spent, slot_order) VALUES (?, ?, ?, ?)').run(b[0], b[1], b[2], b[3]);

  console.log('Database seeded successfully!');
}

module.exports = { initDB, getDb, init, seed };
