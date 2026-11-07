// Оплата.
//  grow   — Grow (Meshulam) Light API: сервер создаёт платёжную страницу, клиент платит,
//           Grow присылает уведомление на notifyUrl → доступ открывается автоматически.
//  link   — кнопка ведёт на готовую ссылку оплаты (PAYMENT_LINK), доступ — в админке или через вебхук.
//  manual — заявка без онлайн-оплаты, доступ выдаёт администратор.
//  demo   — доступ сразу (только для тестов).
import crypto from 'node:crypto';
import { config, currentPrice } from './config.js';
import { one, run } from './db.js';

const G = config.payments.grow;
const growBase = () => `https://${G.sandbox ? 'sandbox' : 'secure'}.meshulam.co.il/api/light/server/1.0`;

export function paymentMode() {
  const m = config.payments.mode;
  if (m === 'grow') return G.userId && G.pageCode ? 'grow' : 'manual';
  if (m === 'link') return config.payments.link ? 'link' : 'manual';
  return ['manual', 'demo'].includes(m) ? m : 'manual';
}

export function grantAccess(userId) {
  run(`UPDATE users SET has_access = 1, access_at = COALESCE(access_at, datetime('now')) WHERE id = ?`, userId);
}

function markPaid(orderId, providerPaymentId) {
  const o = one('SELECT * FROM orders WHERE id = ?', orderId);
  if (!o) return null;
  if (o.status !== 'paid') {
    run(`UPDATE orders SET status = 'paid', paid_at = datetime('now'), provider_payment_id = COALESCE(?, provider_payment_id) WHERE id = ?`, providerPaymentId || null, orderId);
  }
  grantAccess(o.user_id);
  return o;
}

const sign = (s) => crypto.createHmac('sha256', config.payments.appSecret).update(String(s)).digest('hex').slice(0, 32);
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Израильский мобильный: 05XXXXXXXX
export function normalizePhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3);
  return /^05\d{8}$/.test(d) ? d : null;
}

async function growCreate(user, orderId, amount) {
  const notifyUrl = `${config.baseUrl}/api/pay/grow/notify?order=${orderId}&sig=${sign(`order:${orderId}`)}`;
  const fd = new FormData();
  fd.append('pageCode', G.pageCode);
  fd.append('userId', G.userId);
  if (G.apiKey) fd.append('apiKey', G.apiKey);
  fd.append('sum', String(amount));
  fd.append('chargeType', '1'); // обычный платёж
  fd.append('description', config.price.productTitle);
  fd.append('successUrl', `${config.baseUrl}/app?paid=${orderId}`);
  fd.append('cancelUrl', `${config.baseUrl}/app?canceled=1`);
  fd.append('notifyUrl', notifyUrl);
  fd.append('cField1', String(orderId));
  fd.append('pageField[fullName]', user.name || user.email.split('@')[0]);
  fd.append('pageField[phone]', user.phone);
  fd.append('pageField[email]', user.email);
  let res;
  let j = {};
  try {
    res = await fetch(`${growBase()}/createPaymentProcess`, { method: 'POST', body: fd, signal: AbortSignal.timeout(20000) });
    j = await res.json().catch(() => ({}));
  } catch (e) {
    console.error('[grow] network error', e.message);
  }
  if (!res?.ok || Number(j.status) !== 1 || !j.data?.url) {
    console.error('[grow] createPaymentProcess failed', res?.status, JSON.stringify(j).slice(0, 500));
    throw Object.assign(new Error('מערכת התשלום לא זמינה כרגע, נסו שוב בעוד כמה דקות'), { status: 502 });
  }
  run('UPDATE orders SET provider_payment_id = ? WHERE id = ?', String(j.data.processId || ''), orderId);
  return j.data.url;
}

export async function createPayment(user, { phone } = {}) {
  const { current: amount } = currentPrice();
  const mode = paymentMode();

  if (mode === 'grow') {
    const ph = normalizePhone(phone || user.phone);
    if (!ph) throw Object.assign(new Error('צריך מספר נייד תקין לתשלום (05XXXXXXXX)'), { status: 400 });
    if (ph !== user.phone) run('UPDATE users SET phone = ? WHERE id = ?', ph, user.id);
    user = { ...user, phone: ph };
  }

  const order = run('INSERT INTO orders (user_id, amount, provider) VALUES (?, ?, ?)', user.id, amount, mode);
  const orderId = Number(order.lastInsertRowid);

  if (mode === 'demo') {
    markPaid(orderId);
    return { status: 'paid' };
  }
  if (mode === 'grow') {
    return { status: 'redirect', url: await growCreate(user, orderId, amount), orderId, sameTab: true };
  }
  if (mode === 'link') {
    const promoActive = Boolean(currentPrice().promoEndsAt);
    const base = !promoActive && config.payments.linkAfterPromo ? config.payments.linkAfterPromo : config.payments.link;
    const url = base
      .replaceAll('{email}', encodeURIComponent(user.email))
      .replaceAll('{name}', encodeURIComponent(user.name || ''))
      .replaceAll('{order}', String(orderId));
    return { status: 'redirect', url, orderId };
  }
  return { status: 'pending', manual: true, orderId };
}

/**
 * Уведомление Grow об успешной оплате (server-to-server на notifyUrl).
 * Подлинность: notifyUrl содержит HMAC-подпись номера заказа — её знает только наш сервер и Grow.
 * Дополнительно сверяем сумму. После этого подтверждаем получение через approveTransaction.
 */
export async function growNotify(query, body) {
  const orderId = Number(query.order);
  if (!orderId || !safeEqual(query.sig || '', sign(`order:${orderId}`))) {
    throw Object.assign(new Error('forbidden'), { status: 403 });
  }
  const d = body?.data && typeof body.data === 'object' ? body.data : body || {};
  const order = one('SELECT * FROM orders WHERE id = ?', orderId);
  if (!order) return false;
  const sum = Number(d.sum ?? d.paymentSum);
  if (Number.isFinite(sum) && sum > 0 && Math.abs(sum - order.amount) > 0.01) {
    console.error('[grow] сумма не совпадает', orderId, sum, order.amount);
    return false;
  }
  if (d.statusCode !== undefined && !['2', '1'].includes(String(d.statusCode))) {
    console.error('[grow] неуспешный статус', orderId, d.statusCode, d.status);
    return false;
  }
  markPaid(orderId, d.transactionId ? String(d.transactionId) : null);

  // Подтверждаем Grow, что уведомление получено (иначе Grow будет повторять и пометит транзакцию)
  if (d.transactionId) {
    try {
      const fd = new FormData();
      fd.append('pageCode', G.pageCode);
      for (const [k, v] of Object.entries(d)) if (v !== undefined && typeof v !== 'object') fd.append(k, String(v));
      const res = await fetch(`${growBase()}/approveTransaction`, { method: 'POST', body: fd });
      const j = await res.json().catch(() => ({}));
      if (Number(j.status) !== 1) console.error('[grow] approveTransaction', JSON.stringify(j).slice(0, 300));
    } catch (e) {
      console.error('[grow] approveTransaction failed', e.message);
    }
  }
  return true;
}

/** Универсальное подтверждение оплаты (Make / Zapier / любой провайдер) по общему секрету. */
/** Достаёт e-mail покупателя из уведомления (разные провайдеры называют поле по-разному). */
export function findEmail(p) {
  const flat = { ...p, ...(p?.data && typeof p.data === 'object' ? p.data : {}) };
  for (const k of ['email', 'payerEmail', 'payer_email', 'customer_email', 'customerEmail', 'Email']) {
    if (typeof flat[k] === 'string' && flat[k].includes('@')) return flat[k];
  }
  const any = JSON.stringify(p || {}).match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  return any ? any[0] : '';
}

export function confirmByWebhook({ secret, email, order }) {
  if (!config.payments.webhookSecret || !safeEqual(secret || '', config.payments.webhookSecret)) {
    throw Object.assign(new Error('forbidden'), { status: 403 });
  }
  if (order && one('SELECT id FROM orders WHERE id = ?', Number(order))) return Boolean(markPaid(Number(order)));
  const user = email ? one('SELECT * FROM users WHERE email = ?', String(email).trim().toLowerCase()) : null;
  if (!user) return false;
  const pending = one(`SELECT id FROM orders WHERE user_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`, user.id);
  if (pending) markPaid(pending.id);
  else {
    run(`INSERT INTO orders (user_id, amount, provider, status, paid_at) VALUES (?, ?, 'webhook', 'paid', datetime('now'))`, user.id, currentPrice().current);
    grantAccess(user.id);
  }
  return true;
}
