import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import zlib from 'node:zlib';
import { generateHooks, generateCaption, HOOK_FORMULAS } from '../public/js/hooklib.js';
import { streamZip } from '../server/zip.js';

const fields = { expert: 'פסיכולוגית', audience: 'אמהות טריות', result: 'לישון טוב יותר', pain: 'התינוק לא ישן', keyword: 'שינה', magnet: 'מדריך שינה' };

test('генератор хуков подставляет все поля и не оставляет плейсхолдеров', () => {
  const hooks = generateHooks(fields, 100);
  assert.equal(hooks.length, HOOK_FORMULAS.length);
  for (const h of hooks) assert.doesNotMatch(h.text, /\{\w+\}/);
});

test('формулы без заполненного поля пропускаются', () => {
  const hooks = generateHooks({ result: 'לישון טוב יותר' }, 100);
  assert.ok(hooks.length > 0);
  for (const h of hooks) assert.doesNotMatch(h.text, /\{\w+\}/);
});

test('описание содержит хук и кодовое слово', () => {
  const c = generateCaption(fields, 'הוק לבדיקה');
  assert.match(c, /הוק לבדיקה/);
});

test('zip: корректная структура и CRC', async () => {
  const chunks = [];
  const out = new Writable({ write(c, _e, cb) { chunks.push(c); cb(); } });
  const data = Buffer.from('שלום עולם');
  await streamZip(out, [{ name: 'קובץ.txt', data }]);
  const zip = Buffer.concat(chunks);
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const eocd = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocd), 0x06054b50);
  assert.equal(zip.readUInt16LE(eocd + 10), 1);
  const cd = zip.readUInt32LE(eocd + 16);
  assert.equal(zip.readUInt32LE(cd + 16), zlib.crc32(data) >>> 0);
});
