// Все настройки берутся из переменных окружения (.env), см. .env.example
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Простейший загрузчик .env без зависимостей
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => Number(env(k, d));

const dataDir = path.resolve(ROOT, env('DATA_DIR', 'data'));

export const config = {
  root: ROOT,
  port: num('PORT', 3000),
  baseUrl: env('BASE_URL', 'http://localhost:3000').replace(/\/$/, ''),
  isProd: env('NODE_ENV', 'development') === 'production',

  brand: {
    name: env('BRAND_NAME', 'רילומט'),
    author: env('BRAND_AUTHOR', ''),
    supportContact: env('SUPPORT_CONTACT', ''), // например https://wa.me/972500000000
  },

  price: {
    current: num('PRICE', 149),
    old: num('PRICE_OLD', 349),
    currency: env('CURRENCY_SYMBOL', '₪'),
    // ISO-дата окончания акции, например 2026-12-01T23:59:59+03:00. Пусто — без таймера.
    promoEndsAt: env('PROMO_ENDS_AT', ''),
    productTitle: env('PRODUCT_TITLE', 'גישה לרילומט'),
  },

  payments: {
    // link   — кнопка ведёт на страницу оплаты провайдера (Grow / Cardcom / PayPlus / Tranzila…),
    //          доступ открывается в админке или автоматически через вебхук с секретом;
    // manual — заявка, администратор выдаёт доступ вручную;
    // demo   — доступ открывается сразу (только для тестов!).
    mode: env('PAYMENT_MODE', 'manual'),
    link: env('PAYMENT_LINK', ''),
    // Секрет для вебхука /api/pay/webhook?secret=...&email=... (подтверждение оплаты от провайдера/Make/Zapier)
    webhookSecret: env('PAYMENT_WEBHOOK_SECRET', ''),
  },

  adminEmails: env('ADMIN_EMAILS', '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),

  paths: {
    data: dataDir,
    db: path.join(dataDir, 'app.db'),
    uploads: path.join(dataDir, 'uploads'),
    renders: path.join(dataDir, 'renders'),
    cache: path.join(dataDir, 'cache'),
    tmp: path.join(dataDir, 'tmp'),
  },

  limits: {
    maxVideoMb: num('MAX_VIDEO_MB', 300),
    maxVideosPerUser: num('MAX_VIDEOS_PER_USER', 60),
    maxStorageMbPerUser: num('MAX_STORAGE_MB_PER_USER', 3000),
    maxHooksPerUser: num('MAX_HOOKS_PER_USER', 300),
    maxReelsPerBatch: num('MAX_REELS_PER_BATCH', 150),
    maxBatchesPerDay: num('MAX_BATCHES_PER_DAY', 30),
    maxClipSeconds: num('MAX_CLIP_SECONDS', 30),
    // Бесплатная проба до оплаты: сколько роликов можно собрать (0 — выключено)
    trialReels: num('TRIAL_REELS', 4),
    // Сколько дней хранить готовые партии
    renderRetentionDays: num('RENDER_RETENTION_DAYS', 7),
  },

  render: {
    concurrency: num('RENDER_CONCURRENCY', Math.max(1, Math.floor(os.cpus().length / 2))),
    threadsPerJob: num('RENDER_THREADS', 2),
    preset: env('X264_PRESET', 'veryfast'),
    crf: num('X264_CRF', 21),
    ffmpeg: env('FFMPEG_PATH', 'ffmpeg'),
    ffprobe: env('FFPROBE_PATH', 'ffprobe'),
  },

  ai: {
    // Если ключа нет — работает встроенный генератор по формулам (без токенов)
    enabled: Boolean(env('ANTHROPIC_API_KEY', '')),
    model: env('AI_MODEL', 'claude-opus-5-5'),
    dailyLimitPerUser: num('AI_DAILY_LIMIT', 20),
  },
};

for (const p of Object.values(config.paths)) {
  if (!path.extname(p)) fs.mkdirSync(p, { recursive: true });
}
