import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { config, currentPrice } from './config.js';
import { all, one, run, tx } from './db.js';
import {
  COOKIE, createSession, destroySession, hashPassword, loadUser, publicUser,
  requireAdmin, requireUser, sameOrigin, verifyPassword,
} from './auth.js';
import { batchDir, dropVideoCache, kick, makeThumb, probe, queueStats, rmrf, startRenderer } from './render.js';
import { confirmByWebhook, createPayment, findEmail, grantAccess, growNotify, paymentMode } from './payments.js';
import { aiCaptions, aiHooks, copyablePrompt } from './ai.js';
import { streamZip } from './zip.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PUB = path.join(config.root, 'public');

const fail = (status, message) => Object.assign(new Error(message), { status });

app.use(express.json({ limit: '1mb' }));
app.use(loadUser);
app.use('/api', sameOrigin);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// ---------- простейший лимитер для входа/регистрации ----------
const hits = new Map();
function limit(max, windowMs) {
  return (req, res, next) => {
    const key = `${req.path}|${req.ip}`;
    const now = Date.now();
    const h = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (h.length >= max) return res.status(429).json({ error: 'יותר מדי ניסיונות, נסו שוב בעוד כמה דקות' });
    h.push(now);
    hits.set(key, h);
    next();
  };
}
setInterval(() => hits.clear(), 3600_000).unref();

// ---------- публичная конфигурация для лендинга и кабинета ----------
app.get('/api/config', (_req, res) => {
  res.json({
    brand: config.brand,
    price: currentPrice(),
    paymentMode: paymentMode(),
    aiEnabled: config.ai.enabled,
    limits: {
      trialReels: config.limits.trialReels,
      maxReelsPerBatch: config.limits.maxReelsPerBatch,
      maxClipSeconds: config.limits.maxClipSeconds,
      maxVideoMb: config.limits.maxVideoMb,
      maxVideosPerUser: config.limits.maxVideosPerUser,
      renderRetentionDays: config.limits.renderRetentionDays,
    },
  });
});

// ---------- аккаунт ----------
const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/api/auth/register', limit(10, 600_000), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const password = String(req.body.password || '');
  if (!emailRe.test(email)) throw fail(400, 'בדקו את כתובת המייל');
  if (password.length < 8) throw fail(400, 'סיסמה – לפחות 8 תווים');
  if (!req.body.consent) throw fail(400, 'יש לאשר את התקנון ומדיניות הפרטיות');
  if (one('SELECT id FROM users WHERE email = ?', email)) throw fail(409, 'המייל הזה כבר רשום – היכנסו לחשבון');
  const isAdmin = config.adminEmails.includes(email) ? 1 : 0;
  const r = run(
    'INSERT INTO users (email, name, password_hash, is_admin, has_access) VALUES (?, ?, ?, ?, ?)',
    email, name, await hashPassword(password), isAdmin, isAdmin
  );
  createSession(res, Number(r.lastInsertRowid));
  res.json({ user: publicUser(one('SELECT * FROM users WHERE id = ?', r.lastInsertRowid)) });
});

app.post('/api/auth/login', limit(15, 600_000), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = one('SELECT * FROM users WHERE email = ?', email);
  if (!user || !(await verifyPassword(String(req.body.password || ''), user.password_hash))) {
    throw fail(401, 'מייל או סיסמה שגויים');
  }
  if (config.adminEmails.includes(email) && !user.is_admin) run('UPDATE users SET is_admin = 1, has_access = 1 WHERE id = ?', user.id);
  createSession(res, user.id);
  res.json({ user: publicUser(one('SELECT * FROM users WHERE id = ?', user.id)) });
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.patch('/api/me', requireUser, (req, res) => {
  const name = String(req.body.name ?? req.user.name).trim().slice(0, 80);
  const niche = typeof req.body.niche === 'string' ? req.body.niche.slice(0, 4000) : req.user.niche;
  run('UPDATE users SET name = ?, niche = ? WHERE id = ?', name, niche, req.user.id);
  res.json({ user: publicUser(one('SELECT * FROM users WHERE id = ?', req.user.id)) });
});

app.post('/api/me/password', requireUser, limit(10, 600_000), async (req, res) => {
  if (!(await verifyPassword(String(req.body.current || ''), req.user.password_hash))) throw fail(400, 'הסיסמה הנוכחית שגויה');
  const next = String(req.body.next || '');
  if (next.length < 8) throw fail(400, 'סיסמה חדשה – לפחות 8 תווים');
  run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(next), req.user.id);
  res.json({ ok: true });
});

// ---------- подложки (видео) ----------
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp']);
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _f, cb) => {
      const d = path.join(config.paths.uploads, String(req.user.id));
      fs.mkdirSync(d, { recursive: true });
      cb(null, d);
    },
    filename: (_req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: config.limits.maxVideoMb * 1024 * 1024, files: 30 },
  fileFilter: (_req, f, cb) => cb(null, VIDEO_EXT.has(path.extname(f.originalname).toLowerCase()) || f.mimetype.startsWith('video/')),
});

const videoJson = (v) => ({
  id: v.id, name: v.original_name, size: v.size, duration: v.duration,
  width: v.width, height: v.height, hasAudio: Boolean(v.has_audio), createdAt: v.created_at,
  thumb: v.thumb ? `/media/thumb/${v.id}` : null,
});

app.get('/api/videos', requireUser, (req, res) => {
  res.json({ videos: all('SELECT * FROM videos WHERE user_id = ? ORDER BY id DESC', req.user.id).map(videoJson) });
});

app.post('/api/videos', requireUser, upload.array('files', 30), async (req, res) => {
  const files = req.files || [];
  const added = [];
  const errors = [];
  const usage = () => one('SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS bytes FROM videos WHERE user_id = ?', req.user.id);
  for (const f of files) {
    const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
    const u = usage();
    if (u.n >= config.limits.maxVideosPerUser) {
      errors.push(`${name}: הגעתם למגבלה של ${config.limits.maxVideosPerUser} סרטונים – מחקו סרטונים מיותרים`);
      fs.rmSync(f.path, { force: true });
      continue;
    }
    if (u.bytes + f.size > config.limits.maxStorageMbPerUser * 1024 * 1024) {
      errors.push(`${name}: אין מספיק מקום (מגבלה ${config.limits.maxStorageMbPerUser} MB)`);
      fs.rmSync(f.path, { force: true });
      continue;
    }
    try {
      const info = await probe(f.path);
      if (info.duration < 1) throw new Error('הסרטון קצר משנייה');
      const rel = path.relative(config.paths.uploads, f.path);
      const thumb = f.path.replace(/\.[^.]+$/, '') + '.jpg';
      await makeThumb(f.path, thumb, info.duration).catch(() => {});
      const r = run(
        `INSERT INTO videos (user_id, original_name, file, thumb, size, duration, width, height, has_audio)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        req.user.id, name.slice(0, 200), rel, fs.existsSync(thumb) ? path.relative(config.paths.uploads, thumb) : null,
        f.size, info.duration, info.width, info.height, info.hasAudio ? 1 : 0
      );
      added.push(videoJson(one('SELECT * FROM videos WHERE id = ?', r.lastInsertRowid)));
    } catch (e) {
      errors.push(`${name}: לא הצלחנו לקרוא את הסרטון (${e.message.slice(0, 120)})`);
      fs.rmSync(f.path, { force: true });
    }
  }
  res.json({ added, errors });
});

app.delete('/api/videos/:id', requireUser, (req, res) => {
  const v = one('SELECT * FROM videos WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!v) throw fail(404, 'הסרטון לא נמצא');
  if (one(`SELECT 1 FROM reels WHERE video_id = ? AND status IN ('queued','running')`, v.id)) {
    throw fail(409, 'הסרטון הזה בעריכה עכשיו – חכו לסיום הסדרה');
  }
  rmrf(path.join(config.paths.uploads, v.file));
  if (v.thumb) rmrf(path.join(config.paths.uploads, v.thumb));
  dropVideoCache(v.id);
  run('DELETE FROM videos WHERE id = ?', v.id);
  res.json({ ok: true });
});

app.get('/media/thumb/:id', requireUser, (req, res) => {
  const v = one('SELECT thumb FROM videos WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!v?.thumb) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(config.paths.uploads, v.thumb));
});

// ---------- хуки ----------
const hookJson = (h) => ({ id: h.id, text: h.text, caption: h.caption, createdAt: h.created_at });

app.get('/api/hooks', requireUser, (req, res) => {
  res.json({ hooks: all('SELECT * FROM hooks WHERE user_id = ? ORDER BY id', req.user.id).map(hookJson) });
});

app.post('/api/hooks', requireUser, (req, res) => {
  const items = (Array.isArray(req.body.hooks) ? req.body.hooks : [])
    .map((h) => (typeof h === 'string' ? { text: h } : h))
    .map((h) => ({ text: String(h.text || '').trim().slice(0, 300), caption: String(h.caption || '').slice(0, 2200) }))
    .filter((h) => h.text);
  const have = one('SELECT COUNT(*) AS n FROM hooks WHERE user_id = ?', req.user.id).n;
  if (have + items.length > config.limits.maxHooksPerUser) throw fail(400, `עד ${config.limits.maxHooksPerUser} הוקים בספרייה`);
  const ids = tx(() => items.map((h) => Number(run('INSERT INTO hooks (user_id, text, caption) VALUES (?, ?, ?)', req.user.id, h.text, h.caption).lastInsertRowid)));
  res.json({ hooks: ids.map((id) => hookJson(one('SELECT * FROM hooks WHERE id = ?', id))) });
});

app.patch('/api/hooks/:id', requireUser, (req, res) => {
  const h = one('SELECT * FROM hooks WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!h) throw fail(404, 'ההוק לא נמצא');
  const text = req.body.text !== undefined ? String(req.body.text).trim().slice(0, 300) : h.text;
  const caption = req.body.caption !== undefined ? String(req.body.caption).slice(0, 2200) : h.caption;
  if (!text) throw fail(400, 'הוק לא יכול להיות ריק');
  run('UPDATE hooks SET text = ?, caption = ? WHERE id = ?', text, caption, h.id);
  res.json({ hook: hookJson(one('SELECT * FROM hooks WHERE id = ?', h.id)) });
});

app.delete('/api/hooks/:id', requireUser, (req, res) => {
  if (req.params.id === 'all') run('DELETE FROM hooks WHERE user_id = ?', req.user.id);
  else run('DELETE FROM hooks WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------- ИИ-агенты ----------
const cleanFields = (b) => {
  const f = {};
  for (const k of ['expert', 'audience', 'result', 'pain', 'keyword', 'magnet', 'notes', 'examples']) f[k] = String(b?.[k] || '').trim().slice(0, k === 'examples' ? 1500 : 300);
  return f;
};

app.post('/api/ai/prompt', requireUser, (req, res) => {
  const fields = cleanFields(req.body.fields);
  fields.hooks = (req.body.hooks || []).map(String).slice(0, 50);
  res.json({ prompt: copyablePrompt(req.body.kind === 'captions' ? 'captions' : 'hooks', fields, Number(req.body.count) || 30) });
});

app.post('/api/ai/hooks', requireUser, async (req, res) => {
  if (!config.ai.enabled) throw fail(400, 'יצירה עם AI לא מחוברת בשרת');
  if (!req.user.has_access) throw fail(402, 'סוכן ה-AI זמין אחרי רכישה. בינתיים אפשר להשתמש בנוסחאות המובנות.');
  res.json({ hooks: await aiHooks(req.user.id, cleanFields(req.body.fields), req.body.count) });
});

app.post('/api/ai/captions', requireUser, async (req, res) => {
  if (!config.ai.enabled) throw fail(400, 'יצירה עם AI לא מחוברת בשרת');
  if (!req.user.has_access) throw fail(402, 'סוכן ה-AI זמין אחרי רכישה');
  const hooks = (req.body.hooks || []).map((h) => String(h).slice(0, 300)).filter(Boolean);
  if (!hooks.length) throw fail(400, 'בחרו הוקים שצריכים תיאור');
  res.json({ captions: await aiCaptions(req.user.id, cleanFields(req.body.fields), hooks) });
});

// ---------- партии (монтаж) ----------
const overlayUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 200, fieldSize: 1024 * 1024 },
});
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

app.post('/api/batches', requireUser, overlayUpload.any(), (req, res) => {
  let s;
  try {
    s = JSON.parse(req.body.settings || '{}');
  } catch {
    throw fail(400, 'הגדרות סדרה לא תקינות');
  }
  const videoIds = [...new Set((s.videoIds || []).map(Number))];
  const hookIds = [...new Set((s.hookIds || []).map(Number))];
  if (!videoIds.length) throw fail(400, 'בחרו לפחות סרטון רקע אחד');
  if (!hookIds.length) throw fail(400, 'בחרו לפחות הוק אחד');
  const videos = all(`SELECT * FROM videos WHERE user_id = ? AND id IN (${videoIds.map(() => '?').join(',')})`, req.user.id, ...videoIds);
  const hooks = all(`SELECT * FROM hooks WHERE user_id = ? AND id IN (${hookIds.map(() => '?').join(',')})`, req.user.id, ...hookIds);
  if (videos.length !== videoIds.length || hooks.length !== hookIds.length) throw fail(400, 'חלק מהסרטונים או ההוקים לא נמצאו');

  const overlays = new Map();
  for (const f of req.files || []) {
    const m = f.fieldname.match(/^overlay_(\d+)$/);
    if (m && f.buffer.subarray(0, 4).equals(PNG_MAGIC)) overlays.set(Number(m[1]), f.buffer);
  }
  for (const h of hooks) if (!overlays.has(h.id)) throw fail(400, 'חסרה תמונת טקסט לאחד ההוקים – רעננו את הדף');

  const today = one(`SELECT COUNT(*) AS n FROM batches WHERE user_id = ? AND created_at > datetime('now','-1 day')`, req.user.id).n;
  if (today >= config.limits.maxBatchesPerDay) throw fail(429, 'הגעתם למגבלת הסדרות היומית, נסו שוב מחר');
  if (one(`SELECT 1 FROM batches WHERE user_id = ? AND status IN ('queued','running')`, req.user.id)) {
    throw fail(409, 'חכו שהסדרה הקודמת תסתיים');
  }

  // пары «подложка × хук»
  let pairs = [];
  for (const h of hooks) for (const v of videos) pairs.push([v, h]);
  if (s.mode === 'random') {
    // каждый хук ровно на одной подложке, подложки распределяются по кругу
    const vs = shuffle(videos.slice());
    pairs = shuffle(hooks.slice()).map((h, i) => [vs[i % vs.length], h]);
  }
  pairs = pairs.slice(0, config.limits.maxReelsPerBatch);

  let isTrial = 0;
  if (!req.user.has_access) {
    const left = config.limits.trialReels - req.user.trial_used;
    if (left <= 0) throw fail(402, 'סרטוני הניסיון נגמרו. רכשו גישה כדי לערוך בלי הגבלה.');
    pairs = pairs.slice(0, left);
    isTrial = 1;
  }

  const settings = {
    clipSeconds: Math.min(Math.max(Number(s.clipSeconds) || 7, 2), config.limits.maxClipSeconds),
    audio: s.audio !== false,
    mode: s.mode === 'random' ? 'random' : 'all',
  };

  const batchId = tx(() => {
    const b = run('INSERT INTO batches (user_id, total, settings, is_trial) VALUES (?, ?, ?, ?)', req.user.id, pairs.length, JSON.stringify(settings), isTrial);
    const id = Number(b.lastInsertRowid);
    const dir = batchDir(req.user.id, id);
    for (const h of hooks) fs.writeFileSync(path.join(dir, `hook_${h.id}.png`), overlays.get(h.id));
    for (const [v, h] of pairs) {
      run(
        'INSERT INTO reels (batch_id, user_id, video_id, hook_id, hook_text, caption, overlay) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, req.user.id, v.id, h.id, h.text, h.caption, `hook_${h.id}.png`
      );
    }
    if (isTrial) run('UPDATE users SET trial_used = trial_used + ? WHERE id = ?', pairs.length, req.user.id);
    return id;
  });
  kick();
  res.json({ batchId, total: pairs.length, trimmedByTrial: isTrial });
});

const batchJson = (b) => ({
  id: b.id, status: b.status, total: b.total, done: b.done, failed: b.failed,
  isTrial: Boolean(b.is_trial), settings: JSON.parse(b.settings), createdAt: b.created_at,
  startedAt: b.started_at, finishedAt: b.finished_at,
});

app.get('/api/batches', requireUser, (req, res) => {
  const list = all('SELECT * FROM batches WHERE user_id = ? ORDER BY id DESC LIMIT 50', req.user.id).map(batchJson);
  res.json({ batches: list, queue: queueStats() });
});

app.get('/api/batches/:id', requireUser, (req, res) => {
  const b = one('SELECT * FROM batches WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!b) throw fail(404, 'הסדרה לא נמצאה');
  const reels = all('SELECT id, video_id, hook_id, hook_text, caption, status, error FROM reels WHERE batch_id = ? ORDER BY id', b.id);
  let position = 0;
  if (b.status === 'queued') position = one(`SELECT COUNT(*) AS n FROM reels WHERE status = 'queued' AND batch_id < ?`, b.id).n;
  res.json({
    batch: batchJson(b),
    queueAhead: position,
    reels: reels.map((r) => ({
      id: r.id, videoId: r.video_id, hookId: r.hook_id, hook: r.hook_text, caption: r.caption,
      status: r.status, error: r.error, url: r.status === 'done' ? `/media/reel/${r.id}` : null,
    })),
  });
});

app.delete('/api/batches/:id', requireUser, (req, res) => {
  const b = one('SELECT * FROM batches WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!b) throw fail(404, 'הסדרה לא נמצאה');
  if (b.status === 'running') run(`UPDATE reels SET status = 'failed', error = 'בוטל' WHERE batch_id = ? AND status = 'queued'`, b.id);
  run('DELETE FROM batches WHERE id = ?', b.id);
  setTimeout(() => rmrf(path.join(config.paths.renders, String(req.user.id), String(b.id))), 15_000).unref();
  res.json({ ok: true });
});

const slug = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40) || 'reel';

app.get('/media/reel/:id', requireUser, (req, res) => {
  const r = one(`SELECT * FROM reels WHERE id = ? AND user_id = ? AND status = 'done'`, req.params.id, req.user.id);
  if (!r) return res.status(404).end();
  const file = path.join(config.paths.renders, r.file);
  if (req.query.dl) return res.download(file, `${slug(r.hook_text)}_${r.id}.mp4`);
  res.sendFile(file);
});

app.get('/api/batches/:id/zip', requireUser, async (req, res) => {
  const b = one('SELECT * FROM batches WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!b) throw fail(404, 'הסדרה לא נמצאה');
  const reels = all(`SELECT * FROM reels WHERE batch_id = ? AND status = 'done' ORDER BY id`, b.id);
  if (!reels.length) throw fail(400, 'אין עדיין סרטונים מוכנים בסדרה');
  const entries = [];
  const captions = [];
  reels.forEach((r, i) => {
    const name = `${String(i + 1).padStart(3, '0')}_${slug(r.hook_text)}.mp4`;
    entries.push({ name, path: path.join(config.paths.renders, r.file) });
    captions.push(`${name}\nהוק: ${r.hook_text}\n${r.caption ? `תיאור:\n${r.caption}\n` : ''}`);
  });
  entries.push({ name: 'captions.txt', data: Buffer.from(captions.join('\n-----\n\n'), 'utf8') });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="reels_${b.id}.zip"`);
  await streamZip(res, entries);
});

// ---------- оплата ----------
app.post('/api/pay', requireUser, async (req, res) => {
  if (req.user.has_access) return res.json({ status: 'paid' });
  res.json(await createPayment(req.user, { phone: req.body?.phone }));
});

// Подтверждение оплаты от платёжного провайдера / Make / Zapier:
// POST /api/pay/webhook?secret=<PAYMENT_WEBHOOK_SECRET>  с полями email и/или order (JSON или form)
// Уведомление Grow об оплате (адрес с подписью передаётся в Grow при создании платежа)
app.post('/api/pay/grow/notify', express.urlencoded({ extended: true }), async (req, res) => {
  console.log('[grow] notify', req.query.order);
  const ok = await growNotify(req.query, req.body);
  res.json({ ok });
});

app.post('/api/pay/webhook', express.urlencoded({ extended: true }), (req, res) => {
  const p = { ...(req.body || {}), ...req.query };
  console.log('[webhook] оплата', findEmail(p) || '(без e-mail)');
  const ok = confirmByWebhook({ secret: req.query.secret, email: findEmail(p), order: req.query.order });
  res.json({ ok });
});

// ---------- админка ----------
app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  res.json({
    users: one('SELECT COUNT(*) AS n FROM users').n,
    paid: one('SELECT COUNT(*) AS n FROM users WHERE has_access = 1').n,
    revenue: one(`SELECT COALESCE(SUM(amount),0) AS s FROM orders WHERE status = 'paid' AND provider != 'demo'`).s,
    currency: config.price.currency,
    reels: one(`SELECT COUNT(*) AS n FROM reels WHERE status = 'done'`).n,
    queue: queueStats(),
    paymentMode: paymentMode(),
  });
});

app.get('/api/admin/users', requireAdmin, (req, res) => {
  const q = `%${String(req.query.q || '').toLowerCase()}%`;
  const users = all(
    `SELECT u.*, (SELECT COUNT(*) FROM reels r WHERE r.user_id = u.id AND r.status = 'done') AS reels,
            (SELECT status FROM orders o WHERE o.user_id = u.id ORDER BY o.id DESC LIMIT 1) AS last_order
     FROM users u WHERE lower(u.email) LIKE ? OR lower(u.name) LIKE ? ORDER BY u.id DESC LIMIT 200`,
    q, q
  );
  res.json({ users: users.map((u) => ({ ...publicUser(u), reels: u.reels, lastOrder: u.last_order, accessAt: u.access_at })) });
});

app.post('/api/admin/users/:id/access', requireAdmin, (req, res) => {
  if (req.body.grant) {
    grantAccess(Number(req.params.id));
    run(`UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE user_id = ? AND status = 'pending'`, req.params.id);
  } else run('UPDATE users SET has_access = 0 WHERE id = ? AND is_admin = 0', req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/orders', requireAdmin, (_req, res) => {
  res.json({
    orders: all(`SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 200`),
  });
});

// ---------- страницы ----------
const page = (f) => (_req, res) => res.sendFile(path.join(PUB, f));
app.get('/', page('index.html'));
app.get(['/login', '/register'], (req, res) => (req.user ? res.redirect('/app') : res.sendFile(path.join(PUB, 'auth.html'))));
app.get('/app', (req, res) => (req.user ? res.sendFile(path.join(PUB, 'app.html')) : res.redirect('/login')));
app.get('/admin', (req, res) => (req.user?.is_admin ? res.sendFile(path.join(PUB, 'admin.html')) : res.redirect('/login')));
app.get('/terms', page('legal/terms.html'));
app.get('/privacy', page('legal/privacy.html'));
app.use(express.static(PUB, { index: false, maxAge: config.isProd ? '1h' : 0 }));

app.use('/api', (_req, res) => res.status(404).json({ error: 'לא נמצא' }));

app.use((err, _req, res, _next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err instanceof multer.MulterError) {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? `הקובץ גדול מ-${config.limits.maxVideoMb} MB` : `שגיאת העלאה: ${err.code}`;
  } else if (status >= 500) {
    console.error(err);
    message = 'משהו השתבש. נסו שוב.';
  }
  if (res.headersSent) return res.end();
  res.status(status).json({ error: message });
});

startRenderer();
app.listen(config.port, () => {
  console.log(`${config.brand.name}: ${config.baseUrl} (port ${config.port}, payments: ${paymentMode()}, AI: ${config.ai.enabled ? 'on' : 'formulas'})`);
});

export { COOKIE };
