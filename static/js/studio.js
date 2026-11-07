// Студия без сервера: хуки и видео хранятся в браузере, монтаж — на устройстве клиента.
import { DEFAULT_STYLE, FONTS, STYLES, drawOverlay, ensureFonts } from './overlay.js';
import { generateCaption, generateHooks } from './hooklib.js';
import { copyablePrompt } from './prompts.js';
import { SITE } from './config.js';
import { checkSupport, inspectVideo, renderReel, runQueue } from './engine.js';
import { crc32, makeZip } from './zipper.js';

window.__studioReady = true;

// ---------- утилиты ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nReels = (n) => (n === 1 ? 'סרטון אחד' : `${n} סרטונים`);
const nHooks = (n) => (n === 1 ? 'הוק אחד' : `${n} הוקים`);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MAX_PER_RUN = 150;

let toastTimer;
function toast(msg, error = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast show${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 3800);
}
function modal(html) {
  $('modalCard').innerHTML = html;
  $('modal').hidden = false;
  return $('modalCard');
}
const closeModal = () => ($('modal').hidden = true);
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('הועתק'); }
  catch {
    const c = modal(`<h2>העתיקו ידנית</h2><textarea rows="12" readonly>${esc(text)}</textarea><div class="modal-actions"><button class="btn" data-close>סיום</button></div>`);
    c.querySelector('textarea').select();
  }
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const slug = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40) || 'reel';

// ---------- IndexedDB для видео ----------
const idb = (() => {
  let dbp;
  const open = () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('reels-mehonit', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('videos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('videos', mode);
      const out = fn(t.objectStore('videos'));
      t.oncomplete = () => res(out?.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    all: () => tx('readonly', (s) => s.getAll()).catch(() => []),
    put: (v) => tx('readwrite', (s) => s.put(v)),
    del: (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {}),
  };
})();

// ---------- состояние ----------
const S = {
  hooks: store.get('hooks', []),
  videos: [],
  selHooks: new Set(store.get('selHooks', [])),
  selClips: new Set(store.get('selClips', [])),
  style: { ...DEFAULT_STYLE, ...store.get('style', {}) },
  mode: store.get('mode', 'all'),
  clipSeconds: store.get('clipSeconds', 7),
  audio: store.get('audio', true),
  prevIdx: 0,
  gen: [],
  results: [],
  running: null,
  supported: true,
};
const saveHooks = () => store.set('hooks', S.hooks);
const saveSel = () => { store.set('selHooks', [...S.selHooks]); store.set('selClips', [...S.selClips]); };

// ---------- вкладки ----------
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
  if (name === 'machine') drawPreview();
  history.replaceState(null, '', `#${name}`);
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.goto)));

// ---------- хуки на машине ----------
const selectedHooks = () => S.hooks.filter((h) => S.selHooks.has(h.id));
function renderHookPick() {
  const ids = new Set(S.hooks.map((h) => h.id));
  for (const id of [...S.selHooks]) if (!ids.has(id)) S.selHooks.delete(id);
  $('hooksTotal').textContent = S.hooks.length;
  $('hooksSel').textContent = S.selHooks.size;
  $('hookPick').innerHTML = S.hooks.length
    ? S.hooks.map((h) => `<label class="pick${S.selHooks.has(h.id) ? ' on' : ''}"><input type="checkbox" data-id="${h.id}" ${S.selHooks.has(h.id) ? 'checked' : ''}><span>${esc(h.text)}${h.caption ? '<small>+ כיתוב</small>' : ''}</span></label>`).join('')
    : `<div class="empty">עוד אין הוקים. הוסיפו משלכם או צרו אותם בלשונית "הוקים".</div>`;
  updateFormula();
}
$('hookPick').addEventListener('change', (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  e.target.checked ? S.selHooks.add(id) : S.selHooks.delete(id);
  e.target.closest('.pick').classList.toggle('on', e.target.checked);
  $('hooksSel').textContent = S.selHooks.size;
  saveSel();
  updateFormula();
  S.prevIdx = Math.max(0, selectedHooks().findIndex((h) => h.id === id));
  drawPreview();
});
$('hooksAll').onclick = () => { S.hooks.forEach((h) => S.selHooks.add(h.id)); saveSel(); renderHookPick(); drawPreview(); };
$('hooksNone').onclick = () => { S.selHooks.clear(); saveSel(); renderHookPick(); drawPreview(); };

// ---------- видео ----------
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
function renderClips() {
  const ids = new Set(S.videos.map((v) => v.id));
  for (const id of [...S.selClips]) if (!ids.has(id)) S.selClips.delete(id);
  $('clipsTotal').textContent = S.videos.length;
  $('clipsSel').textContent = S.selClips.size;
  $('clipPick').innerHTML = S.videos.length
    ? S.videos.map((v) => `
      <div class="clip${S.selClips.has(v.id) ? ' on' : ''}" data-id="${v.id}" style="background-image:url('${v.thumb || ''}')" title="${esc(v.name)}" tabindex="0">
        <span class="check">✓</span>
        <button class="del" data-del="${v.id}" aria-label="מחיקה">✕</button>
        <span class="dur">${fmtDur(v.duration)}${v.hasAudio ? '' : ' 🔇'}</span>
      </div>`).join('')
    : `<div class="empty" style="grid-column:1/-1">העלו סרטונים מהגלריה — טיולים, נסיעות, רגעים מהעבודה. הם לא נשלחים לשום שרת.</div>`;
  updateFormula();
}
$('clipPick').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const v = S.videos.find((x) => x.id === del.dataset.del);
    S.videos = S.videos.filter((x) => x !== v);
    await idb.del(v.id);
    renderClips();
    drawPreview();
    return;
  }
  const el = e.target.closest('.clip');
  if (!el) return;
  const id = el.dataset.id;
  S.selClips.has(id) ? S.selClips.delete(id) : S.selClips.add(id);
  el.classList.toggle('on', S.selClips.has(id));
  $('clipsSel').textContent = S.selClips.size;
  saveSel();
  updateFormula();
  drawPreview();
});
$('clipsAll').onclick = () => { S.videos.forEach((v) => S.selClips.add(v.id)); saveSel(); renderClips(); drawPreview(); };
$('clipsNone').onclick = () => { S.selClips.clear(); saveSel(); renderClips(); drawPreview(); };

async function addFiles(files) {
  // на телефонах тип файла иногда пустой — пробуем прочитать всё, что выбрано, а не-видео отсеется при чтении
  files = [...files].filter((f) => !f.type || f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|mkv|3gp)$/i.test(f.name));
  if (!files.length) return toast('בחרו קובצי וידאו', true);
  toast(`קורא ${files.length} סרטונים…`);
  const bar = $('upbar');
  bar.hidden = false;
  const errors = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    bar.querySelector('em').textContent = `קורא ${i + 1} מתוך ${files.length}: ${f.name}`;
    bar.querySelector('i').style.width = `${(i / files.length) * 100}%`;
    try {
      const info = await inspectVideo(f);
      const v = { id: uid(), name: f.name, blob: f, duration: info.duration, hasAudio: info.hasAudio, thumb: info.thumb };
      S.videos.unshift(v);
      S.selClips.add(v.id);
      renderClips();
      // сохраняем в браузере, чтобы библиотека осталась после перезагрузки
      idb.put({ id: v.id, name: v.name, blob: f, duration: v.duration, hasAudio: v.hasAudio, created: Date.now() }).catch(() => {});
    } catch (err) {
      errors.push(`${f.name}: ${err.message}`);
    }
  }
  saveSel();
  bar.hidden = true;
  bar.querySelector('em').textContent = '';
  if (errors.length) modal(`<h2>לא הכול נטען</h2><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn" data-close>אישור</button></div>`);
  else toast('הסרטונים נוספו');
  drawPreview();
}
$('fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

async function loadLibrary() {
  const rows = await idb.all();
  rows.sort((a, b) => b.created - a.created);
  S.videos = rows.map((r) => ({ id: r.id, name: r.name, blob: r.blob, duration: r.duration, hasAudio: r.hasAudio, thumb: null }));
  renderClips();
  // превью перестраиваем в фоне
  for (const v of S.videos) {
    inspectVideo(v.blob).then((i) => { v.thumb = i.thumb; renderClips(); if (S.selClips.has(v.id)) drawPreview(); }).catch(() => {});
  }
}

// ---------- формула, настройки, превью ----------
function pairsCount() {
  const h = S.selHooks.size;
  const v = S.selClips.size;
  return Math.min(S.mode === 'random' ? (v ? h : 0) : h * v, MAX_PER_RUN);
}
function updateFormula() {
  $('fHooks').textContent = S.selHooks.size;
  $('fClips').textContent = S.selClips.size;
  $('fOp').textContent = S.mode === 'random' ? '→' : '×';
  const n = pairsCount();
  $('fTotal').textContent = n;
  const raw = S.mode === 'random' ? S.selHooks.size : S.selHooks.size * S.selClips.size;
  let hint = '';
  if (!S.selHooks.size || !S.selClips.size) hint = 'בחרו הוקים וסרטוני רקע.';
  else if (raw > n) hint = `בהפעלה אחת — עד ${MAX_PER_RUN} סרטונים.`;
  $('launchHint').textContent = S.supported ? hint : 'הדפדפן הזה לא תומך בעריכה — פתחו ב-Chrome או Edge.';
  $('launch').disabled = n === 0 || Boolean(S.running) || !S.supported;
}

function initSettings() {
  $('stStyle').innerHTML = Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('stFont').innerHTML = Object.entries(FONTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('stStyle').value = S.style.style;
  $('stFont').value = S.style.font in FONTS ? S.style.font : 'heebo';
  $('stSize').value = S.style.size;
  $('stPos').value = S.style.position;
  $('clipSec').max = 30;
  $('clipSec').value = S.clipSeconds;
  $('clipVal').textContent = S.clipSeconds;
  $('audio').checked = S.audio;
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  const onStyle = () => {
    S.style = { ...S.style, style: $('stStyle').value, font: $('stFont').value, size: $('stSize').value, position: $('stPos').value };
    store.set('style', S.style);
    drawPreview();
  };
  ['stStyle', 'stFont', 'stSize', 'stPos'].forEach((id) => $(id).addEventListener('change', onStyle));
  $('clipSec').addEventListener('input', (e) => { S.clipSeconds = Number(e.target.value); $('clipVal').textContent = S.clipSeconds; store.set('clipSeconds', S.clipSeconds); });
  $('audio').addEventListener('change', (e) => { S.audio = e.target.checked; store.set('audio', S.audio); });
  document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    store.set('mode', S.mode);
    document.querySelectorAll('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b));
    updateFormula();
  }));
}

function drawPreview() {
  const hooks = selectedHooks().length ? selectedHooks() : S.hooks;
  if (S.prevIdx >= hooks.length) S.prevIdx = 0;
  drawOverlay($('prevCanvas'), hooks[S.prevIdx]?.text || 'כאן יופיע ההוק שלכם — טקסט שתופס מהשנייה הראשונה 👇', S.style);
  const clips = S.videos.filter((v) => S.selClips.has(v.id));
  const v = clips[S.prevIdx % (clips.length || 1)] || S.videos[0];
  if (v?.thumb) $('prevImg').src = v.thumb;
  else $('prevImg').removeAttribute('src');
}
const cyc = (d) => { const n = (selectedHooks().length || S.hooks.length) || 1; S.prevIdx = (S.prevIdx + d + n) % n; drawPreview(); };
$('prevHook').onclick = () => cyc(-1);
$('nextHook').onclick = () => cyc(1);

// ---------- запуск машины ----------
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

$('launch').addEventListener('click', async () => {
  const hooks = selectedHooks();
  const videos = S.videos.filter((v) => S.selClips.has(v.id));
  if (!hooks.length || !videos.length || S.running) return;
  let pairs = [];
  if (S.mode === 'random') {
    const vs = shuffle(videos.slice());
    pairs = shuffle(hooks.slice()).map((h, i) => [vs[i % vs.length], h]);
  } else for (const h of hooks) for (const v of videos) pairs.push([v, h]);
  pairs = pairs.slice(0, MAX_PER_RUN);

  await ensureFonts();
  const overlays = new Map();
  for (const h of hooks) {
    const c = drawOverlay(document.createElement('canvas'), h.text, S.style);
    overlays.set(h.id, typeof createImageBitmap === 'function' ? await createImageBitmap(c) : c);
  }

  const run = { controller: new AbortController(), total: pairs.length, done: 0, failed: 0, started: Date.now(), items: [] };
  S.running = run;
  for (const [v, h] of pairs) {
    const item = { id: uid(), hook: h.text, caption: h.caption || '', video: v.name, status: 'queued', progress: 0 };
    run.items.push(item);
    S.results.push(item);
  }
  updateFormula();
  showTab('results');
  renderResults();
  const concurrency = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
  const timer = setInterval(renderRunBox, 500);
  try {
    await runQueue(pairs.map((p, i) => [p, run.items[i]]), concurrency, async ([[v, h], item]) => {
      if (run.controller.signal.aborted) { item.status = 'failed'; item.error = 'בוטל'; run.failed++; return; }
      item.status = 'running';
      renderItem(item);
      try {
        const out = await renderReel(v.blob, overlays.get(h.id), {
          clipSeconds: S.clipSeconds,
          audio: S.audio,
          signal: run.controller.signal,
          onProgress: (p) => { item.progress = p; },
        });
        Object.assign(item, out, { status: 'done', url: URL.createObjectURL(out.blob), crc: crc32(out.bytes) });
        run.done++;
      } catch (err) {
        console.error(err);
        item.status = 'failed';
        item.error = run.controller.signal.aborted ? 'בוטל' : 'לא הצלחנו לערוך את הסרטון';
        run.failed++;
      }
      renderItem(item);
    });
  } finally {
    clearInterval(timer);
    const secs = Math.round((Date.now() - run.started) / 1000);
    S.running = null;
    renderRunBox();
    updateFormula();
    renderResultsHead();
    toast(run.done ? `מוכן! ${nReels(run.done)} תוך ${secs} שניות` : 'העריכה לא הצליחה', !run.done);
  }
});

// ---------- результаты ----------
function renderRunBox() {
  const run = S.running;
  const box = $('runBox');
  if (!run) { box.hidden = true; return; }
  const finished = run.done + run.failed;
  const partial = run.items.filter((i) => i.status === 'running').reduce((s, i) => s + (i.progress || 0), 0);
  const pct = ((finished + partial) / run.total) * 100;
  box.hidden = false;
  box.innerHTML = `<div class="gear">⚙</div><div class="big-n">${finished} / ${run.total}</div>
    <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div>עורך רילסים במחשב שלכם… אל תסגרו את הלשונית</div>
    <button class="btn small ghost" id="stopRun" style="margin-top:12px;color:#fff">עצירה</button>`;
  $('stopRun').onclick = () => run.controller.abort();
}

function itemHtml(r) {
  const media = r.status === 'done'
    ? `<video src="${r.url}#t=0.4" preload="metadata" controls playsinline></video>`
    : `<div class="ph-wait">${r.status === 'failed' ? `⚠ ${esc(r.error)}` : r.status === 'running' ? '⚙ בעריכה…' : 'בתור'}</div>`;
  const actions = r.status === 'done'
    ? `<div class="ra"><button class="btn small" data-dl="${r.id}">⬇ mp4</button><button class="btn small ghost" data-copy="${r.id}">${r.caption ? '⧉ כיתוב' : '⧉ הוק'}</button></div>${r.hasAudio === false && S.audio ? '<div class="badge">🔇 בלי סאונד</div>' : ''}`
    : '';
  return `<div class="reel" data-reel="${r.id}">${media}<div class="rt">${esc(r.hook)}</div>${actions}</div>`;
}
function renderItem(r) {
  const el = $('reels').querySelector(`[data-reel="${r.id}"]`);
  if (el) el.outerHTML = itemHtml(r);
  else $('reels').insertAdjacentHTML('beforeend', itemHtml(r));
  renderResultsHead();
}
function renderResults() {
  $('reels').innerHTML = S.results.map(itemHtml).join('');
  renderResultsHead();
  renderRunBox();
}
function renderResultsHead() {
  const done = S.results.filter((r) => r.status === 'done').length;
  $('resCount').textContent = done || '';
  $('zipBtn').hidden = !done || Boolean(S.running);
  $('clearRes').hidden = !S.results.length || Boolean(S.running);
  $('resEmpty').hidden = S.results.length > 0;
}
$('reels').addEventListener('click', (e) => {
  const dl = e.target.closest('[data-dl]');
  if (dl) {
    const r = S.results.find((x) => x.id === dl.dataset.dl);
    return download(r.blob, `${slug(r.hook)}.mp4`);
  }
  const c = e.target.closest('[data-copy]');
  if (c) {
    const r = S.results.find((x) => x.id === c.dataset.copy);
    copy(r.caption || r.hook);
  }
});
$('zipBtn').onclick = () => {
  const done = S.results.filter((r) => r.status === 'done');
  const entries = done.map((r, i) => ({ name: `${String(i + 1).padStart(3, '0')}_${slug(r.hook)}.mp4`, bytes: r.bytes, blob: r.blob, crc: r.crc }));
  const captions = entries.map((e, i) => `${e.name}\nהוק: ${done[i].hook}\n${done[i].caption ? `תיאור:\n${done[i].caption}\n` : ''}`).join('\n-----\n\n');
  entries.push({ name: 'captions.txt', bytes: new TextEncoder().encode(captions) });
  download(makeZip(entries), `reels_${new Date().toISOString().slice(0, 10)}.zip`);
};
$('clearRes').onclick = () => {
  S.results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
  S.results = [];
  renderResults();
};
window.addEventListener('beforeunload', (e) => {
  if (S.running || S.results.some((r) => r.status === 'done')) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- вкладка «Хуки» ----------
function getFields() {
  const f = {};
  document.querySelectorAll('#genForm [data-f]').forEach((el) => (f[el.dataset.f] = el.value.trim()));
  return f;
}
function loadFields() {
  const f = store.get('fields', {});
  document.querySelectorAll('#genForm [data-f]').forEach((el) => (el.value = f[el.dataset.f] || ''));
}
$('genForm').addEventListener('input', () => store.set('fields', getFields()));

function renderGen() {
  $('genOut').hidden = !S.gen.length;
  $('genList').innerHTML = S.gen.map((g, i) => `<label class="pick${g.on ? ' on' : ''}"><input type="checkbox" data-i="${i}" ${g.on ? 'checked' : ''}><span>${esc(g.text)}${g.mechanic ? `<small>${esc(g.mechanic)}</small>` : ''}</span></label>`).join('');
}
$('genList').addEventListener('change', (e) => {
  const g = S.gen[Number(e.target.dataset.i)];
  if (!g) return;
  g.on = e.target.checked;
  e.target.closest('.pick').classList.toggle('on', g.on);
});
$('genAllBtn').onclick = () => { S.gen.forEach((g) => (g.on = true)); renderGen(); };
$('genFormula').onclick = () => {
  const f = getFields();
  if (!f.result && !f.pain && !f.audience) return toast('מלאו לפחות "מה הקהל רוצה" או "הכאב"', true);
  S.gen = generateHooks(f, 25).map((g) => ({ ...g, on: true }));
  if (!S.gen.length) return toast('מלאו עוד שדות — לנוסחאות חסר מידע', true);
  renderGen();
};
function addHooks(items) {
  const added = items.map((h) => ({ id: uid(), text: h.text.slice(0, 300), caption: h.caption || '' }));
  S.hooks.push(...added);
  added.forEach((h) => S.selHooks.add(h.id));
  saveHooks();
  saveSel();
  renderHooksAll();
  toast(`נוספו: ${added.length}`);
}
$('genAdd').onclick = () => {
  const texts = S.gen.filter((g) => g.on).map((g) => g.text);
  if (!texts.length) return toast('סמנו את ההוקים שאהבתם', true);
  addHooks(texts.map((text) => ({ text })));
  S.gen = [];
  renderGen();
};
$('bulkAdd').onclick = () => {
  const lines = $('bulkHooks').value.split('\n').map((s) => s.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean);
  if (!lines.length) return toast('הדביקו הוקים — כל הוק בשורה חדשה', true);
  addHooks(lines.map((text) => ({ text })));
  $('bulkHooks').value = '';
};
$('hooksClear').onclick = () => {
  if (!S.hooks.length) return;
  const m = modal(`<h2>למחוק את כל ההוקים?</h2><div class="modal-actions"><button class="btn ghost" data-close>ביטול</button><button class="btn danger" id="yes">מחיקה</button></div>`);
  m.querySelector('#yes').onclick = () => { S.hooks = []; saveHooks(); renderHooksAll(); closeModal(); };
};

function renderMyHooks() {
  $('myHooksCount').textContent = `${nHooks(S.hooks.length)}, עם כיתוב: ${S.hooks.filter((h) => h.caption).length}`;
  $('myHooks').innerHTML = S.hooks.length
    ? S.hooks.map((h) => `
      <div class="hook-item" data-id="${h.id}">
        <div class="ht"><div contenteditable="true" spellcheck="true" data-edit="text">${esc(h.text)}</div>
          <div class="icons"><button class="icon-btn" data-act="cap" title="כיתוב">✎</button><button class="icon-btn" data-act="del" title="מחיקה">✕</button></div></div>
        ${h.caption ? '<div class="cap-badge">✓ יש כיתוב</div>' : ''}
        <textarea rows="5" data-edit="caption" placeholder="כיתוב (קפשן) לרילס עם ההוק הזה" hidden>${esc(h.caption)}</textarea>
      </div>`).join('')
    : '<div class="empty">עוד אין הוקים</div>';
}
function renderHooksAll() { renderMyHooks(); renderHookPick(); drawPreview(); }
$('myHooks').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const item = btn.closest('.hook-item');
  if (btn.dataset.act === 'del') {
    S.hooks = S.hooks.filter((h) => h.id !== item.dataset.id);
    saveHooks();
    renderHooksAll();
  } else {
    const ta = item.querySelector('textarea');
    ta.hidden = !ta.hidden;
    if (!ta.hidden) ta.focus();
  }
});
$('myHooks').addEventListener('focusout', (e) => {
  const field = e.target.dataset?.edit;
  if (!field) return;
  const h = S.hooks.find((x) => x.id === e.target.closest('.hook-item').dataset.id);
  const value = field === 'text' ? e.target.innerText.trim() : e.target.value;
  if (!h || h[field] === value) return;
  if (field === 'text' && !value) { e.target.innerText = h.text; return; }
  h[field] = value;
  saveHooks();
  renderHookPick();
  if (field === 'caption') renderMyHooks();
  toast('נשמר');
});

const noCaption = () => S.hooks.filter((h) => !h.caption);
function saveCaptions(pairs) {
  for (const [h, c] of pairs) h.caption = c;
  saveHooks();
  renderHooksAll();
  toast(`נוספו כיתובים: ${pairs.length}`);
}
$('capFormula').onclick = () => {
  const list = noCaption();
  if (!list.length) return toast('לכל ההוקים כבר יש כיתוב');
  const f = getFields();
  if (!f.keyword || !f.magnet) toast('טיפ: מלאו מילת קוד ומה תשלחו — הכיתובים יכללו קריאה לפעולה');
  saveCaptions(list.map((h) => [h, generateCaption(f, h.text)]));
};

// ---- סוכן AI דרך המנוי של המשתמש ----
const AI_URL = { chatgpt: 'https://chatgpt.com/?q=', claude: 'https://claude.ai/new?q=' };
const AI_HOME = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new' };
let capOrder = [];
document.querySelectorAll('[data-open-ai]').forEach((b) => b.addEventListener('click', async () => {
  const kind = b.dataset.kind;
  const f = getFields();
  if (kind === 'hooks' && !f.result && !f.pain && !f.notes) return toast('ספרו קודם על הנישה: מה הקהל רוצה או הכאב', true);
  const fields = { ...f };
  if (kind === 'captions') {
    capOrder = (noCaption().length ? noCaption() : S.hooks).slice(0, 30);
    if (!capOrder.length) return toast('הוסיפו קודם הוקים', true);
    fields.hooks = capOrder.map((h) => h.text);
  }
  const prompt = copyablePrompt(kind, fields, 30);
  try { await navigator.clipboard.writeText(prompt); } catch {}
  const url = AI_URL[b.dataset.openAi] + encodeURIComponent(prompt);
  const short = url.length < 7500;
  const a = Object.assign(document.createElement('a'), { href: short ? url : AI_HOME[b.dataset.openAi], target: '_blank', rel: 'noopener' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (kind === 'captions') $('capPasteBox').hidden = false;
  toast(short ? 'הסוכן נפתח בלשונית חדשה. העתיקו את התשובה והדביקו כאן' : 'הפרומפט הועתק — הדביקו אותו (Ctrl+V) בצ\'אט שנפתח');
}));
const cleanLine = (l) => l.replace(/^\s*(\d+[.)\-]|[-•*–])\s*/, '').replace(/^["'«»״“”]+|["'«»״“”]+$/g, '').replace(/\*\*/g, '').trim();
$('aiPasteBtn').onclick = () => {
  const lines = $('aiPaste').value.split('\n').map(cleanLine).filter((l) => l.length > 3 && l.length < 200 && !/:$/.test(l));
  if (!lines.length) return toast('הדביקו את התשובה של ה-AI', true);
  S.gen = [...new Set(lines)].map((text) => ({ text, mechanic: 'סוכן AI', on: true }));
  renderGen();
  $('aiPaste').value = '';
  $('genOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('capPasteBtn').onclick = () => {
  const txt = $('capPaste').value.trim();
  if (!txt) return toast('הדביקו את הכיתובים', true);
  const re = /^\s*#\s*\d+/m.test(txt) ? /^\s*#\s*(\d+)()[.):]?\s*/m : /^\s*()(\d+)[.)]\s*/m;
  const parts = txt.split(re);
  const byNum = new Map();
  for (let i = 1; i < parts.length; i += 3) {
    const n = Number(parts[i] || parts[i + 1]);
    const body = (parts[i + 2] || '').trim();
    if (n && body) byNum.set(n, body);
  }
  if (!byNum.size && capOrder.length === 1) byNum.set(1, txt);
  const pairs = capOrder.map((h, i) => [h, byNum.get(i + 1)]).filter(([, c]) => c);
  if (!pairs.length) return toast('לא הצלחנו לזהות כיתובים. בקשו מה-AI לסמן כל כיתוב ב-#1, #2…', true);
  saveCaptions(pairs);
  $('capPaste').value = '';
  $('capPasteBox').hidden = true;
};

// ---------- старт ----------
(async function init() {
  document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = SITE.brand));
  document.title = `הסטודיו — ${SITE.brand}`;
  initSettings();
  loadFields();
  renderHooksAll();
  renderResults();
  S.supported = await checkSupport();
  $('unsupported').hidden = S.supported;
  await loadLibrary();
  ensureFonts().then(drawPreview);
  const tab = location.hash.slice(1);
  showTab(['machine', 'hooks', 'results'].includes(tab) ? tab : S.hooks.length || S.videos.length ? 'machine' : 'hooks');
})();
