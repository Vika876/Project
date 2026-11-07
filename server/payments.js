// Оплата.
//  link   — пользователь уходит на страницу оплаты провайдера (Grow, Cardcom, PayPlus, Tranzila…).
//           Доступ открывается: (а) вручную в админке, или (б) автоматически — провайдер/Make/Zapier
//           дёргает POST /api/pay/webhook?secret=PAYMENT_WEBHOOK_SECRET с e-mail покупателя.
//  manual — заявка без онлайн-оплаты, доступ выдаёт администратор.
//  demo   — доступ сразу (только для тестов).
import crypto from 'node:crypto';
import { config } from './config.js';
import { one, run } from './db.js';

export function paymentMode() {
  const m = config.payments.mode;
  if (m === 'link' && !config.payments.link) return 'manual';
  return ['link', 'manual', 'demo'].includes(m) ? m : 'manual';
}

export function grantAccess(userId) {
  run(`UPDATE users SET has_access = 1, access_at = COALESCE(access_at, datetime('now')) WHERE id = ?`, userId);
}

export async function createPayment(user) {
  const amount = config.price.current;
  const mode = paymentMode();
  const order = run('INSERT INTO orders (user_id, amount, provider) VALUES (?, ?, ?)', user.id, amount, mode);
  const orderId = Number(order.lastInsertRowid);

  if (mode === 'demo') {
    run(`UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE id = ?`, orderId);
    grantAccess(user.id);
    return { status: 'paid' };
  }
  if (mode === 'link') {
    // Подставляем e-mail и номер заказа — большинство платёжных страниц умеют их принимать
    const url = config.payments.link
      .replaceAll('{email}', encodeURIComponent(user.email))
      .replaceAll('{name}', encodeURIComponent(user.name || ''))
      .replaceAll('{order}', String(orderId));
    return { status: 'redirect', url, orderId };
  }
  return { status: 'pending', manual: true, orderId };
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** Подтверждение оплаты внешним сервисом. Возвращает true, если доступ выдан. */
export function confirmByWebhook({ secret, email, order }) {
  if (!config.payments.webhookSecret || !safeEqual(secret || '', config.payments.webhookSecret)) {
    const err = new Error('forbidden');
    err.status = 403;
    throw err;
  }
  let user = null;
  if (order) {
    const o = one('SELECT * FROM orders WHERE id = ?', Number(order));
    if (o) user = one('SELECT * FROM users WHERE id = ?', o.user_id);
  }
  if (!user && email) user = one('SELECT * FROM users WHERE email = ?', String(email).trim().toLowerCase());
  if (!user) return false;
  grantAccess(user.id);
  const pending = one(`SELECT id FROM orders WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`, user.id);
  if (pending) run(`UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE id = ?`, pending.id);
  else run(`INSERT INTO orders (user_id, amount, provider, status, paid_at) VALUES (?, ?, 'webhook', 'paid', datetime('now'))`, user.id, config.price.current);
  return true;
}
