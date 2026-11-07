import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-test-'));
process.env.DATA_DIR = dir;
process.env.APP_SECRET = 'test-secret';
process.env.PRICE = '247';
process.env.PROMO_PRICE = '147';
process.env.PROMO_ENDS_AT = new Date(Date.now() + 864e5).toISOString();

const { currentPrice } = await import('../server/config.js');
const { run, one } = await import('../server/db.js');
const { growNotify, normalizePhone } = await import('../server/payments.js');

const sig = (id) => crypto.createHmac('sha256', 'test-secret').update(`order:${id}`).digest('hex').slice(0, 32);

test('акционная цена до даты окончания', () => {
  const p = currentPrice();
  assert.equal(p.current, 147);
  assert.equal(p.old, 247);
});

test('телефон нормализуется', () => {
  assert.equal(normalizePhone('+972 52-123-4567'), '0521234567');
  assert.equal(normalizePhone('123'), null);
});

test('уведомление Grow: без подписи отклоняется, с подписью открывает доступ', async () => {
  const u = run(`INSERT INTO users (email, password_hash) VALUES ('a@b.c', 'x')`).lastInsertRowid;
  const o = Number(run(`INSERT INTO orders (user_id, amount, provider) VALUES (?, 147, 'grow')`, u).lastInsertRowid);
  await assert.rejects(growNotify({ order: o, sig: 'bad' }, { data: { sum: '147' } }), /forbidden/);
  assert.equal(await growNotify({ order: o, sig: sig(o) }, { data: { sum: '99' } }), false);
  assert.equal(one('SELECT has_access FROM users WHERE id = ?', u).has_access, 0);
  assert.equal(await growNotify({ order: o, sig: sig(o) }, { data: { sum: '147', statusCode: '2' } }), true);
  assert.equal(one('SELECT has_access FROM users WHERE id = ?', u).has_access, 1);
  assert.equal(one('SELECT status FROM orders WHERE id = ?', o).status, 'paid');
});

test('e-mail покупателя находится в разных форматах уведомлений', async () => {
  const { findEmail } = await import('../server/payments.js');
  assert.equal(findEmail({ email: 'a@b.co' }), 'a@b.co');
  assert.equal(findEmail({ data: { payerEmail: 'x@y.co.il' } }), 'x@y.co.il');
  assert.equal(findEmail({ data: { customer: { mail: 'deep@z.com' } } }), 'deep@z.com');
});
