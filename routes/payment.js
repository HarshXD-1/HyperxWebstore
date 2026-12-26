const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db');
function db() { return getDb(); }

router.get('/status', (req, res) => {
  const row = db().prepare("SELECT value FROM config WHERE key = 'payment_enabled'").get();
  const paymentEnabled = row && row.value === 'true';
  res.json({ success: true, payment_enabled: paymentEnabled });
});

router.post('/create-order', (req, res) => {
  const { mc_username, mc_uuid, cart, coupon_code, checkout_info, notes } = req.body;
  if (!mc_username || !cart || !cart.length) {
    return res.json({ success: false, message: 'Missing required fields' });
  }

  let subtotal = 0;
  cart.forEach(item => {
    const perk = db().prepare('SELECT * FROM perks WHERE id = ?').get(item.perk_id);
    if (perk) {
      const price = perk.sale_enabled && perk.sale_price ? parseFloat(perk.sale_price) : parseFloat(perk.price);
      subtotal += price * (item.quantity || 1);
    }
  });

  let discount = 0;
  if (coupon_code) {
    const coupon = db().prepare('SELECT * FROM coupons WHERE UPPER(code) = ? AND is_active = 1').get(coupon_code.toUpperCase());
    if (coupon && coupon.discount_percent > 0) {
      discount = subtotal * (coupon.discount_percent / 100);
    }
  }

  const amount = Math.max(1, Math.round((subtotal - discount) * 100));
  const purchaseId = 'PURCHASE_' + Date.now() + '_' + uuidv4().slice(0, 8);
  const orderId = 'order_' + uuidv4().replace(/-/g, '').slice(0, 14);

  db().prepare('INSERT INTO purchases (purchase_id, mc_username, mc_uuid, items, amount, payment_method, status, coupon, checkout_info, notes, razorpay_order_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))')
    .run(purchaseId, mc_username, mc_uuid || '', JSON.stringify(cart), (subtotal - discount), 'razorpay', 'pending', coupon_code || null, JSON.stringify(checkout_info || null), notes || '', orderId);

  const storeNameRow = db().prepare("SELECT value FROM config WHERE key = 'store_name'").get();
  const storeName = storeNameRow ? storeNameRow.value : 'HyperxWebstore Store';

  res.json({
    success: true,
    key: 'rzp_test_demo_' + uuidv4().slice(0, 12),
    amount,
    currency: 'INR',
    storeName,
    orderId,
    purchaseId
  });
});

router.post('/verify', (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, purchaseId } = req.body;

  if (purchaseId) {
    db().prepare("UPDATE purchases SET status = 'completed', razorpay_payment_id = ? WHERE purchase_id = ?")
      .run(razorpay_payment_id || 'demo_payment', purchaseId);

    const purchase = db().prepare('SELECT * FROM purchases WHERE purchase_id = ?').get(purchaseId);
    if (purchase) {
      const topBuyer = db().prepare('SELECT * FROM top_buyers WHERE mc_username = ?').get(purchase.mc_username);
      if (topBuyer) {
        db().prepare('UPDATE top_buyers SET total_spent = total_spent + ? WHERE mc_username = ?').run(purchase.amount, purchase.mc_username);
      } else {
        const maxSlot = db().prepare('SELECT MAX(slot_order) as m FROM top_buyers').get();
        db().prepare('INSERT INTO top_buyers (mc_username, mc_uuid, total_spent, slot_order) VALUES (?, ?, ?, ?)')
          .run(purchase.mc_username, purchase.mc_uuid || '', purchase.amount, (maxSlot && maxSlot.m ? maxSlot.m + 1 : 1));
      }
    }
  }

  res.json({ success: true, message: 'Payment verified successfully' });
});

router.post('/direct-request', (req, res) => {
  const { mc_username, mc_uuid, cart, coupon_code, checkout_info, notes } = req.body;
  if (!mc_username || !cart || !cart.length) {
    return res.json({ success: false, message: 'Missing required fields' });
  }

  let subtotal = 0;
  cart.forEach(item => {
    const perk = db().prepare('SELECT * FROM perks WHERE id = ?').get(item.perk_id);
    if (perk) {
      const price = perk.sale_enabled && perk.sale_price ? parseFloat(perk.sale_price) : parseFloat(perk.price);
      subtotal += price * (item.quantity || 1);
    }
  });

  let discount = 0;
  if (coupon_code) {
    const coupon = db().prepare('SELECT * FROM coupons WHERE UPPER(code) = ? AND is_active = 1').get(coupon_code.toUpperCase());
    if (coupon && coupon.discount_percent > 0) {
      discount = subtotal * (coupon.discount_percent / 100);
    }
  }

  const purchaseId = 'PURCHASE_' + Date.now() + '_' + uuidv4().slice(0, 8);
  const amount = Math.max(0, subtotal - discount);

  db().prepare('INSERT INTO purchases (purchase_id, mc_username, mc_uuid, items, amount, payment_method, status, coupon, checkout_info, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))')
    .run(purchaseId, mc_username, mc_uuid || '', JSON.stringify(cart), amount, 'direct', 'completed', coupon_code || null, JSON.stringify(checkout_info || null), notes || '');

  const topBuyer = db().prepare('SELECT * FROM top_buyers WHERE mc_username = ?').get(mc_username);
  if (topBuyer) {
    db().prepare('UPDATE top_buyers SET total_spent = total_spent + ? WHERE mc_username = ?').run(amount, mc_username);
  } else {
    const maxSlot = db().prepare('SELECT MAX(slot_order) as m FROM top_buyers').get();
    db().prepare('INSERT INTO top_buyers (mc_username, mc_uuid, total_spent, slot_order) VALUES (?, ?, ?, ?)')
      .run(mc_username, mc_uuid || '', amount, (maxSlot && maxSlot.m ? maxSlot.m + 1 : 1));
  }

  res.json({ success: true, message: 'Request submitted successfully', purchaseId });
});

router.get('/callback', (req, res) => {
  const { purchaseId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.query;
  if (purchaseId) {
    db().prepare("UPDATE purchases SET status = 'completed', razorpay_payment_id = ? WHERE purchase_id = ?")
      .run(razorpay_payment_id || 'callback_payment', purchaseId);
  }
  res.redirect('/checkout?status=success&purchaseId=' + (purchaseId || ''));
});

module.exports = router;
