// «Машина»: очередь монтажа на ffmpeg.
// Схема: каждое видео один раз нормализуется (9:16, 1080×1920, 30 fps, нужная длина),
// затем на него накладывается PNG с хуком — получается готовый ролик.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { all, one, run } from './db.js';

const W = 1080;
const H = 1920;

export function exec(cmd, args, { timeoutMs = 10 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => {
      err += d;
      if (err.length > 20000) err = err.slice(-10000);
    });
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(t);
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(cmd)} завершился с кодом ${code}: ${err.trim().split('\n').slice(-3).join(' | ')}`));
    });
  });
}

export async function probe(file) {
  const out = await exec(config.render.ffprobe, [
    '-v', 'error',
    '-show_entries', 'format=duration:stream=codec_type,width,height:stream_side_data=rotation:stream_tags=rotate',
    '-of', 'json',
    file,
  ]);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  if (!v) throw new Error('אין ערוץ וידאו בקובץ');
  const hasAudio = (j.streams || []).some((s) => s.codec_type === 'audio');
  let width = v.width || 0;
  let height = v.height || 0;
  const rot = Number(v.tags?.rotate ?? v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0);
  if (Math.abs(rot) === 90 || Math.abs(rot) === 270) [width, height] = [height, width];
  return { duration: Number(j.format?.duration) || 0, width, height, hasAudio };
}

export async function makeThumb(file, out, duration) {
  const at = Math.min(1, Math.max(0, (duration || 0) / 3));
  await exec(config.render.ffmpeg, [
    '-v', 'error', '-y', '-ss', String(at), '-i', file, '-frames:v', '1',
    '-vf', 'scale=360:640:force_original_aspect_ratio=increase,crop=360:640',
    '-q:v', '5', out,
  ]);
}

// ---------- нормализация подложек (с кэшем) ----------
const normalizing = new Map();

function normPath(videoId, clip, audio) {
  return path.join(config.paths.cache, `v${videoId}_${clip}s_${audio ? 'a' : 'm'}.mp4`);
}

async function normalize(video, clip, audio) {
  const out = normPath(video.id, clip, audio);
  if (fs.existsSync(out)) {
    fs.utimesSync(out, new Date(), new Date());
    return out;
  }
  if (normalizing.has(out)) return normalizing.get(out);
  const src = path.join(config.paths.uploads, video.file);
  const tmp = `${out}.tmp.mp4`;
  const args = [
    '-v', 'error', '-y', '-i', src, '-t', String(clip),
    '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30`,
    '-c:v', 'libx264', '-preset', config.render.preset, '-crf', '17', '-pix_fmt', 'yuv420p',
    '-threads', String(config.render.threadsPerJob * 2),
  ];
  if (audio && video.has_audio) args.push('-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '44100');
  else args.push('-an');
  args.push('-movflags', '+faststart', tmp);
  const p = exec(config.render.ffmpeg, args)
    .then(() => {
      fs.renameSync(tmp, out);
      return out;
    })
    .finally(() => normalizing.delete(out));
  normalizing.set(out, p);
  return p;
}

async function renderReel(reel, settings) {
  const video = one('SELECT * FROM videos WHERE id = ?', reel.video_id);
  if (!video) throw new Error('סרטון הרקע נמחק');
  const base = await normalize(video, settings.clipSeconds, settings.audio);
  const dir = batchDir(reel.user_id, reel.batch_id);
  const file = path.join(dir, `reel_${String(reel.id).padStart(5, '0')}.mp4`);
  const args = [
    '-v', 'error', '-y', '-i', base, '-i', path.join(dir, reel.overlay),
    '-filter_complex', '[0:v][1:v]overlay=0:0:format=auto,format=yuv420p[v]',
    '-map', '[v]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', config.render.preset, '-crf', String(config.render.crf),
    '-profile:v', 'high', '-threads', String(config.render.threadsPerJob),
    '-c:a', 'copy', '-movflags', '+faststart', file,
  ];
  await exec(config.render.ffmpeg, args);
  return path.relative(config.paths.renders, file);
}

export function batchDir(userId, batchId) {
  const d = path.join(config.paths.renders, String(userId), String(batchId));
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// ---------- очередь ----------
let active = 0;
let rr = 0;
let wake = null;

function nextReel() {
  const batches = all(
    `SELECT DISTINCT batch_id FROM reels WHERE status = 'queued' ORDER BY batch_id LIMIT 50`
  ).map((r) => r.batch_id);
  if (!batches.length) return null;
  // round-robin между партиями, чтобы один пользователь не занимал всю очередь
  const batchId = batches[rr++ % batches.length];
  const reel = one(`SELECT * FROM reels WHERE batch_id = ? AND status = 'queued' ORDER BY id LIMIT 1`, batchId);
  if (!reel) return null;
  const claimed = run(`UPDATE reels SET status = 'running' WHERE id = ? AND status = 'queued'`, reel.id);
  if (!claimed.changes) return null;
  run(
    `UPDATE batches SET status = 'running', started_at = COALESCE(started_at, datetime('now')) WHERE id = ?`,
    batchId
  );
  return reel;
}

function finishIfComplete(batchId) {
  const b = one('SELECT * FROM batches WHERE id = ?', batchId);
  if (!b) return;
  const c = one(
    `SELECT SUM(status='done') AS done, SUM(status='failed') AS failed FROM reels WHERE batch_id = ?`,
    batchId
  );
  const done = c.done || 0;
  const failed = c.failed || 0;
  const status = done + failed >= b.total ? (done ? 'done' : 'failed') : 'running';
  run(
    `UPDATE batches SET done = ?, failed = ?, status = ?,
       finished_at = CASE WHEN ? IN ('done','failed') THEN datetime('now') ELSE finished_at END
     WHERE id = ?`,
    done, failed, status, status, batchId
  );
}

async function work(reel) {
  const batch = one('SELECT settings FROM batches WHERE id = ?', reel.batch_id);
  try {
    if (!batch) throw new Error('הסדרה נמחקה');
    const file = await renderReel(reel, JSON.parse(batch.settings));
    run(`UPDATE reels SET status = 'done', file = ?, error = NULL WHERE id = ?`, file, reel.id);
  } catch (e) {
    console.error(`[render] reel ${reel.id}:`, e.message);
    run(`UPDATE reels SET status = 'failed', error = ? WHERE id = ?`, /[\u0590-\u05FF]/.test(e.message) ? e.message : 'לא הצלחנו לערוך את הסרטון', reel.id);
  }
  finishIfComplete(reel.batch_id);
}

async function loop() {
  for (;;) {
    while (active < config.render.concurrency) {
      const reel = nextReel();
      if (!reel) break;
      active++;
      work(reel).finally(() => {
        active--;
        wake?.();
      });
    }
    await new Promise((r) => {
      wake = r;
      setTimeout(r, 2000);
    });
    wake = null;
  }
}

export function kick() {
  wake?.();
}

export function queueStats() {
  return {
    active,
    queued: one(`SELECT COUNT(*) AS n FROM reels WHERE status = 'queued'`).n,
    concurrency: config.render.concurrency,
  };
}

// ---------- уборка старых файлов ----------
export function rmrf(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {}
}

function cleanup() {
  const days = config.limits.renderRetentionDays;
  const old = all(
    `SELECT id, user_id FROM batches WHERE status IN ('done','failed') AND finished_at < datetime('now', ?)`,
    `-${days} days`
  );
  for (const b of old) {
    rmrf(path.join(config.paths.renders, String(b.user_id), String(b.id)));
    run('DELETE FROM batches WHERE id = ?', b.id);
  }
  // кэш нормализованных подложек живёт сутки с последнего использования
  for (const f of fs.readdirSync(config.paths.cache)) {
    const p = path.join(config.paths.cache, f);
    try {
      if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p);
    } catch {}
  }
  run(`DELETE FROM sessions WHERE expires_at < ?`, new Date().toISOString());
}

export function startRenderer() {
  // после перезапуска возвращаем прерванные задачи в очередь
  run(`UPDATE reels SET status = 'queued' WHERE status = 'running'`);
  for (const f of fs.readdirSync(config.paths.cache)) if (f.includes('.tmp.')) rmrf(path.join(config.paths.cache, f));
  cleanup();
  setInterval(cleanup, 3600_000).unref();
  loop();
}

export function dropVideoCache(videoId) {
  for (const f of fs.readdirSync(config.paths.cache)) {
    if (f.startsWith(`v${videoId}_`)) rmrf(path.join(config.paths.cache, f));
  }
}
