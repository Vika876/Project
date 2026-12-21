// Студия без сервера: хуки и видео хранятся в браузере, монтаж — на устройстве клиента.
import { DEFAULT_STYLE, FONTS, STYLES, drawOverlay, ensureFonts } from './overlay.js';
import { generateCaption, generateHooks } from './hooklib.js';
import { copyablePrompt } from './prompts.js';
import { SITE } from './config.js';
import { checkSupport, inspectVideo, renderReel, runQueue } from './engine.js';
import { crc32, makeZip } from './zipper.js';
import * as pub from './publish.js';
import { analyzeRegion } from './stylepick.js';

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
// Внутри Claude (превью-артефакт) обычное скачивание заблокировано — там файл отдаётся
// через возможность `downloads`. На обычном сайте этого объекта нет, и работает ссылка.
const claudeDownloads = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function download(blob, name) {
  const dl = await claudeDownloads;
  if (dl) {
    try {
      await dl.save({ filename: name, data: blob });
      toast('הקובץ נשמר');
    } catch (err) {
      if (err?.code === 'declined') return;
      toast(err?.code === 'rate_limited' ? 'רגע, חלון שמירה אחר עוד פתוח' : 'לא הצלחנו לשמור את הקובץ כאן', true);
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const slug = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 40) || 'reel';

// ---------- IndexedDB: видео и скриншоты-примеры ----------
const dbOpen = (() => {
  let dbp;
  return () => (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('reels-mehonit', 2);
    r.onupgradeneeded = () => {
      for (const name of ['videos', 'refs']) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
})();
function makeStore(name) {
  const tx = async (mode, fn) => {
    const db = await dbOpen();
    return new Promise((res, rej) => {
      const t = db.transaction(name, mode);
      const out = fn(t.objectStore(name));
      t.oncomplete = () => res(out?.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    all: () => tx('readonly', (st) => st.getAll()).catch(() => []),
    put: (v) => tx('readwrite', (st) => st.put(v)),
    del: (id) => tx('readwrite', (st) => st.delete(id)).catch(() => {}),
  };
}
const idb = makeStore('videos');
const refDb = makeStore('refs');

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
// Все разделы на одной странице: «вкладки» — быстрые ссылки, которые прокручивают к разделу.
function markTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
}
function showTab(name, scroll = true) {
  markTab(name);
  const sec = document.querySelector(`[data-panel="${name}"]`);
  const det = sec && sec.closest('details');
  if (det && name !== 'machine') det.open = true;
  if (scroll && sec) sec.scrollIntoView({ behavior: reduceMotionPref() ? 'auto' : 'smooth', block: 'start' });
  if (name === 'machine') drawPreview();
  if (name === 'inspo' && typeof drawInspo === 'function') drawInspo();
  history.replaceState(null, '', `#${name}`);
}
function reduceMotionPref() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
if ('IntersectionObserver' in window) {
  const secIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) markTab(e.target.dataset.panel); });
  }, { rootMargin: '-45% 0px -50% 0px' });
  document.querySelectorAll('[data-panel]').forEach((p) => secIO.observe(p));
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.goto)));

// ---------- шаги 1-2-3-4: подсказывают, что делать дальше, и сами ведут к нужному месту ----------
function pulse(el) {
  if (!el) return;
  el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  setTimeout(() => el.classList.remove('pulse'), 2400);
}
function goTo(el, { focus, block = 'center' } = {}) {
  if (!el) return;
  el.scrollIntoView({ behavior: reduceMotionPref() ? 'auto' : 'smooth', block });
  pulse(el);
  if (focus) setTimeout(() => focus.focus({ preventScroll: true }), 450);
}
const doneCount = () => S.results.filter((r) => r.status === 'done').length;
function stepState() {
  return [S.hooks.length > 0, S.selHooks.size > 0, S.selClips.size > 0, doneCount() > 0];
}
// шаги вверху — только подсказка «где я сейчас», без переходов
function updateSteps() {
  const st = stepState();
  let cur = st.findIndex((x) => !x);
  if (cur < 0) cur = 3;
  document.querySelectorAll('#steps [data-step]').forEach((b, i) => {
    b.classList.toggle('done', st[i] && i !== cur);
    b.classList.toggle('cur', i === cur);
    b.querySelector('i').textContent = st[i] && i !== cur ? '✓' : String(i + 1);
  });
}

// ---------- шаг 1: 3 вопроса → хуки сразу в список ----------
function fillQuick() {
  const f = store.get('fields', {});
  $('quickBox').querySelectorAll('[data-q]').forEach((el) => { if (!el.value) el.value = f[el.dataset.q] || ''; });
}
function quickFields() {
  const q = {};
  $('quickBox').querySelectorAll('[data-q]').forEach((el) => (q[el.dataset.q] = el.value.trim()));
  const f = { ...store.get('fields', {}), ...q };
  store.set('fields', f);
  document.querySelectorAll('[data-f]').forEach((el) => { if (q[el.dataset.f] !== undefined) el.value = q[el.dataset.f]; });
  return f;
}
function makePick(f) {
  const skip = new Set(S.hooks.map((h) => h.text));
  return generateHooks(f, 60).filter((g) => !skip.has(g.text)).slice(0, 20).map((g) => ({ text: g.text }));
}
$('quickBox').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = quickFields();
  if (!f.audience && !f.result && !f.pain) { $('quickBox').querySelector('[data-q]').focus(); return toast('ענו לפחות על שאלה אחת', true); }
  const items = makePick(f);
  if (!items.length) return toast(S.hooks.length ? 'אין עוד וריאציות — שנו קצת את התשובות' : 'נסו לנסח אחרת — לא יצאו הוקים', true);
  addHooks(items);
});
$('pasteToggle').onclick = () => {
  $('pasteBox').hidden = !$('pasteBox').hidden;
  if (!$('pasteBox').hidden) $('quickPaste').focus();
};
$('quickPasteAdd').onclick = () => {
  const lines = $('quickPaste').value.split('\n').map((x) => x.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean);
  if (!lines.length) return toast('הדביקו הוקים — כל הוק בשורה חדשה', true);
  $('quickPaste').value = '';
  $('pasteBox').hidden = true;
  addHooks(lines.map((text) => ({ text })));
};

// ---------- хуки на машине ----------
const selectedHooks = () => S.hooks.filter((h) => S.selHooks.has(h.id));
function renderHookPick() {
  const ids = new Set(S.hooks.map((h) => h.id));
  for (const id of [...S.selHooks]) if (!ids.has(id)) S.selHooks.delete(id);
  $('hooksTotal').textContent = S.hooks.length;
  $('hooksSel').textContent = S.selHooks.size;
  $('quickGo').textContent = S.hooks.length ? '✦ עוד הוקים' : '✦ צרו הוקים';
  $('hookPick').innerHTML = S.hooks.length
    ? S.hooks.map((h) => `<div class="hk${S.selHooks.has(h.id) ? ' on' : ''}" data-hook="${h.id}"><input type="checkbox" data-id="${h.id}" ${S.selHooks.has(h.id) ? 'checked' : ''} aria-label="בחירה"><div class="hk-t" contenteditable="true" spellcheck="false" data-edit-hook="${h.id}" role="textbox" aria-label="עריכת ההוק">${esc(h.text)}</div>${h.caption ? '<small class="hk-cap" title="יש כיתוב לפוסט">+כיתוב</small>' : ''}<button type="button" class="hk-x" data-del-hook="${h.id}" title="מחיקה" aria-label="מחיקת ההוק">✕</button></div>`).join('')
    : '<div class="empty">עוד אין הוקים — ענו על 3 שאלות למעלה ולחצו "צרו הוקים"</div>';
  updateFormula();
}
$('hookPick').addEventListener('click', (e) => {
  const b = e.target.closest('[data-del-hook]');
  if (!b) return;
  const id = b.dataset.delHook;
  S.hooks = S.hooks.filter((x) => x.id !== id);
  S.selHooks.delete(id);
  saveHooks();
  saveSel();
  renderHooksAll();
});
$('hookPick').addEventListener('keydown', (e) => {
  if (!e.target.matches('[data-edit-hook]')) return;
  if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') { const h = S.hooks.find((x) => x.id === e.target.dataset.editHook); if (h) e.target.textContent = h.text; e.target.blur(); }
});
$('hookPick').addEventListener('paste', (e) => {
  if (!e.target.matches('[data-edit-hook]')) return;
  e.preventDefault();
  document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' '));
});
$('hookPick').addEventListener('focusout', (e) => {
  if (!e.target.matches('[data-edit-hook]')) return;
  const h = S.hooks.find((x) => x.id === e.target.dataset.editHook);
  if (!h) return;
  const t = e.target.innerText.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!t) { e.target.textContent = h.text; return toast('ההוק לא יכול להיות ריק — אפשר למחוק ב-✕', true); }
  if (t === h.text) return;
  h.text = t;
  saveHooks();
  renderMyHooks();
  drawPreview();
  toast('נשמר ✓');
});
$('hookPick').addEventListener('change', (e) => {
  const id = e.target.dataset.id;
  if (!id) return;
  e.target.checked ? S.selHooks.add(id) : S.selHooks.delete(id);
  e.target.closest('.hk').classList.toggle('on', e.target.checked);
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
  else toast(S.selHooks.size ? 'הסרטונים נוספו ✓ עכשיו — "התחלת יצירה"' : 'הסרטונים נוספו ✓ עכשיו בחרו הוקים');
  drawPreview();
  updateFormula();
  setTimeout(() => pulse(S.selHooks.size ? $('launch') : $('hooksPanel')), 600);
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

// ---------- формула и счётчики ----------
function pairsCount() {
  const h = S.selHooks.size;
  const v = S.selClips.size;
  return Math.min(S.mode === 'random' ? (v ? h : 0) : h * v, MAX_PER_RUN);
}
function updateFormula() {
  const n = pairsCount();
  $('fHooks').textContent = $('stHooks').textContent = S.selHooks.size;
  $('fClips').textContent = $('stClips').textContent = S.selClips.size;
  $('fOp').textContent = S.mode === 'random' ? '→' : '×';
  $('fTotal').textContent = $('stReels').textContent = n;
  const raw = S.mode === 'random' ? S.selHooks.size : S.selHooks.size * S.selClips.size;
  let hint = '';
  if (!S.hooks.length) hint = 'התחילו משלוש השאלות — ותקבלו הוקים מוכנים.';
  else if (!S.selHooks.size) hint = 'סמנו ✓ לפחות הוק אחד.';
  else if (!S.videos.length) hint = 'הוסיפו סרטונים מהגלריה.';
  else if (!S.selClips.size) hint = 'סמנו לפחות סרטון אחד.';
  else if (S.running) hint = 'עורכת… אפשר לחכות כאן, הרילסים מופיעים בצד.';
  else if (doneCount() && !S.downloaded) hint = 'הרילסים מוכנים ✓ הורידו אותם מהכרטיס "רילסים מוכנים".';
  else hint = raw > n ? `הכול מוכן ✓ לחצו "התחלת יצירה" (בהפעלה אחת — עד ${MAX_PER_RUN} רילסים).` : 'הכול מוכן ✓ לחצו "התחלת יצירה".';
  $('launchHint').textContent = S.supported ? hint : 'הדפדפן הזה לא תומך בעריכה — פתחו ב-Chrome או Edge.';
  const off = n === 0 || Boolean(S.running) || !S.supported;
  $('launch').disabled = off;
  pvIdle();
  $('tbRun').disabled = off;
  $('tbRun').hidden = Boolean(S.running);
  $('tbStop').hidden = !S.running;
  $('tbSound').textContent = S.audio ? '🔊 סאונד: פועל' : '🔇 סאונד: כבוי';
  $('launchHint').classList.toggle('ready', !off);
  updateSteps();
}

// ---------- окно «Оформление» ----------
function drawPreview() {
  const canvas = $('prevCanvas');
  if (!canvas) return;
  const hooks = selectedHooks().length ? selectedHooks() : S.hooks;
  if (S.prevIdx >= hooks.length) S.prevIdx = 0;
  drawOverlay(canvas, hooks[S.prevIdx]?.text || 'כאן יופיע ההוק שלכם — טקסט שתופס מהשנייה הראשונה 👇', S.style);
  const clips = S.videos.filter((v) => S.selClips.has(v.id));
  const v = clips[S.prevIdx % (clips.length || 1)] || S.videos[0];
  if (v?.thumb) $('prevImg').src = v.thumb;
  else $('prevImg').removeAttribute('src');
}

function openStyle() {
  modal($('styleTpl').innerHTML);
  $('stStyle').innerHTML = Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')
    + (S.style.style === 'custom' ? '<option value="custom">✧ הסגנון שלי (מהשראה)</option>' : '');
  $('stFont').innerHTML = Object.entries(FONTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('stStyle').value = S.style.style;
  $('stFont').value = S.style.font in FONTS ? S.style.font : 'heebo';
  $('stSize').value = S.style.size;
  $('stPos').value = S.style.position;
  $('clipSec').value = S.clipSeconds;
  $('clipVal').textContent = S.clipSeconds;
  $('audio').checked = S.audio;
  document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  const onStyle = (e) => {
    const next = { ...S.style, style: $('stStyle').value, font: $('stFont').value, size: $('stSize').value, position: $('stPos').value };
    // ручной выбор отменяет соответствующие параметры своего стиля
    if (next.style !== 'custom') ['box', 'color', 'stroke', 'strokeColor', 'posY', 'sizePx'].forEach((k) => delete next[k]);
    if (e?.target.id === 'stPos') delete next.posY;
    if (e?.target.id === 'stSize') delete next.sizePx;
    S.style = next;
    store.set('style', S.style);
    drawPreview();
  };
  ['stStyle', 'stFont', 'stSize', 'stPos'].forEach((id) => $(id).addEventListener('change', onStyle));
  $('clipSec').addEventListener('input', (e) => { S.clipSeconds = Number(e.target.value); $('clipVal').textContent = S.clipSeconds; store.set('clipSeconds', S.clipSeconds); });
  $('audio').addEventListener('change', (e) => { S.audio = e.target.checked; store.set('audio', S.audio); updateFormula(); });
  document.querySelectorAll('#modeSeg button').forEach((b) => b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    store.set('mode', S.mode);
    document.querySelectorAll('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b));
    updateFormula();
  }));
  const cyc = (d) => { const n = (selectedHooks().length || S.hooks.length) || 1; S.prevIdx = (S.prevIdx + d + n) % n; drawPreview(); };
  $('prevHook').onclick = () => cyc(-1);
  $('nextHook').onclick = () => cyc(1);
  ensureFonts().then(() => { drawPreview(); drawInspo(); });
  drawPreview();
}
$('tbStyle').onclick = openStyle;
$('tbSound').onclick = () => { S.audio = !S.audio; store.set('audio', S.audio); updateFormula(); toast(S.audio ? 'הרילסים יהיו עם הסאונד של הסרטון' : 'הרילסים יהיו בלי סאונד'); };
$('tbFull').onclick = () => {
  const d = document;
  (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen?.())?.catch?.(() => toast('מסך מלא לא זמין כאן', true));
};

// ---------- анимация: хук и видео влетают в машину, готовый рилс вылетает ----------
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function centerOf(el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; }
function visible(el) { const r = el?.getBoundingClientRect(); return r && r.width > 0 && r.bottom > 0 && r.top < innerHeight; }
function fly(el, from, to, { duration = 900, scaleTo = 0.2, fade = true, from: scaleFrom = 1 } = {}) {
  if (reduceMotion) { el.remove(); return Promise.resolve(); }
  Object.assign(el.style, { left: `${from.x - from.w / 2}px`, top: `${from.y - from.h / 2}px`, width: `${from.w}px`, height: `${from.h}px` });
  document.body.appendChild(el);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const arc = -Math.min(90, Math.abs(dx) * 0.15 + 20);
  const anim = el.animate([
    { transform: `translate(0,0) scale(${scaleFrom})`, opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + arc}px) scale(${(scaleFrom + scaleTo) / 2})`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(${scaleTo})`, opacity: fade ? 0 : 1 },
  ], { duration, easing: 'cubic-bezier(.45,.05,.3,1)' });
  return anim.finished.then(() => el.remove(), () => el.remove());
}
// ---- путь по ленте: справа лента ведёт в машину, слева — из машины ----
function rectPt(el, fx = 0.5, fy = 0.5) { const r = el.getBoundingClientRect(); return { x: r.left + r.width * fx, y: r.top + r.height * fy, w: r.width, h: r.height }; }
function beltIn() { const b = $('machine').querySelector('.m-belt.in'); return { start: rectPt(b, 1, 0.1), end: rectPt(b, 0, 0.1) }; }
function beltOut() { const b = $('machine').querySelector('.m-belt.out'); return { start: rectPt(b, 1, 0.1), end: rectPt(b, 0, 0.1) }; }
function machineIn() { return beltIn().end; }
function machineOut() { return beltOut().start; }
function gulp() {
  const m = $('machine');
  m.classList.remove('gulp');
  void m.offsetWidth;
  m.classList.add('gulp');
}
// карточка «видео + хук»
function inputCard(hookText, thumb) {
  const f = document.createElement('div');
  f.className = 'fly reel-card';
  if (thumb) f.style.backgroundImage = `url('${thumb}')`;
  const t = document.createElement('span');
  t.textContent = hookText;
  f.appendChild(t);
  return f;
}
/** Полёт по точкам: pts — [{x,y}], размер элемента — size; scales — масштаб в каждой точке. */
function flyPath(el, pts, { size, scales, duration = 1600, fadeEnd = true, offsets } = {}) {
  if (reduceMotion) { el.remove(); return Promise.resolve(); }
  const p0 = pts[0];
  Object.assign(el.style, { left: `${p0.x - size.w / 2}px`, top: `${p0.y - size.h / 2}px`, width: `${size.w}px`, height: `${size.h}px` });
  document.body.appendChild(el);
  const frames = pts.map((p, i) => ({
    transform: `translate(${p.x - p0.x}px, ${p.y - p0.y}px) scale(${scales ? scales[i] : 1})`,
    opacity: fadeEnd && i === pts.length - 1 ? 0 : 1,
    ...(offsets ? { offset: offsets[i] } : {}),
  }));
  return el.animate(frames, { duration, easing: 'ease-in-out' }).finished.then(() => el.remove(), () => el.remove());
}
const CARD = { w: 54, h: 96 };

function animateIn(hook, video) {
  const hookEl = $('hookPick').querySelector(`[data-hook="${hook.id}"]`);
  const clipEl = $('clipPick').querySelector(`[data-id="${video.id}"]`);
  [hookEl, clipEl].forEach((e) => e?.classList.add('busy'));
  setTimeout(() => [hookEl, clipEl].forEach((e) => e?.classList.remove('busy')), 1600);
  const belt = beltIn();
  const lift = (p) => ({ x: p.x, y: p.y - CARD.h * 0.42 });
  // хук прыгает в воронку сверху
  if (visible(hookEl)) {
    const f = document.createElement('div');
    f.className = 'fly hook';
    f.textContent = hook.text;
    const hop = rectPt($('mPhone'), 0.5, 0.06);
    const from = centerOf(hookEl);
    flyPath(f, [from, { x: (from.x + hop.x) / 2, y: Math.min(from.y, hop.y) - 60 }, hop], { size: { w: from.w, h: from.h }, scales: [1, 0.6, 0.25], duration: 1100 });
  }
  // видео едет к началу ленты, потом по ленте в машину
  if (visible(clipEl)) {
    const f = inputCard(hook.text, video.thumb);
    const from = centerOf(clipEl);
    flyPath(f, [from, lift(belt.start), lift(belt.end)], { size: CARD, scales: [1, 1, 0.7], offsets: [0, 0.4, 1], duration: 1700 }).then(gulp);
  }
}
function animateOut(item, tile) {
  if (reduceMotion) return;
  const belt = beltOut();
  const lift = (p) => ({ x: p.x, y: p.y - CARD.h * 0.42 });
  const f = inputCard(item.hook, item.thumb);
  if (!tile || !visible(tile)) {
    const to = centerOf($('reels').closest('.s-card'));
    flyPath(f, [lift(belt.start), lift(belt.end), to], { size: CARD, scales: [0.7, 1, 1.2], offsets: [0, 0.55, 1], duration: 1500 });
    return;
  }
  const to = centerOf(tile);
  tile.style.visibility = 'hidden';
  flyPath(f, [lift(belt.start), lift(belt.end), to], { size: CARD, scales: [0.7, 1, to.w / CARD.w], offsets: [0, 0.55, 1], duration: 1500, fadeEnd: false })
    .then(() => { tile.style.visibility = ''; tile.classList.add('fresh'); });
}

// демо-режим: пока машина простаивает, она показывает, как работает
let demoTimer = null;
// ---------- превью в центре: телефон показывает, как будет выглядеть рилс ----------
const PV = { urls: new Map(), lastSwap: 0, hold: 0 };
function clipUrl(v) { if (!PV.urls.has(v.id)) PV.urls.set(v.id, URL.createObjectURL(v.blob)); return PV.urls.get(v.id); }
function pvSet(src, poster, text, label) {
  const vid = $('pvVideo');
  if (src) {
    if (vid.dataset.src !== src) { vid.dataset.src = src; vid.poster = poster || ''; vid.src = src; vid.play().catch(() => {}); }
    vid.hidden = false;
  } else { vid.pause(); vid.removeAttribute('src'); vid.dataset.src = ''; vid.hidden = true; }
  const c = $('pvText');
  if (text) { drawOverlay(c, text, S.style); c.hidden = false; } else c.hidden = true;
  $('pvEmpty').hidden = Boolean(src || text);
  $('pvLabel').textContent = label;
}
function pvShowPair(h, v) {
  if (S.running || Date.now() < PV.hold) return;
  pvSet(v ? clipUrl(v) : null, v?.thumb, h?.text || null, 'תצוגה מקדימה');
}
function pvIdle() {
  if (S.running || Date.now() < PV.hold) return;
  const hooks = selectedHooks();
  const clips = S.videos.filter((x) => S.selClips.has(x.id));
  if (!hooks.length && !clips.length) return pvSet(null, null, null, 'תצוגה מקדימה');
  pvShowPair(hooks[0], clips[0]);
}
function pvDone(item, run) {
  if (Date.now() - PV.lastSwap < 1200 && run.done < run.total) return;
  PV.lastSwap = Date.now();
  pvSet(item.url, item.thumb, null, `✓ מוכן · ${run.done}/${run.total}`);
}

function demoTick() {
  if (S.running || reduceMotion || document.hidden || $('machine').closest('[data-panel]').hidden) return;
  const hooks = selectedHooks().length ? selectedHooks() : S.hooks;
  const clips = S.videos.filter((v) => S.selClips.has(v.id)).length ? S.videos.filter((v) => S.selClips.has(v.id)) : S.videos;
  const h = hooks[Math.floor(Math.random() * hooks.length)];
  const v = clips[Math.floor(Math.random() * clips.length)];
  const m = $('machine');
  m.classList.add('working');
  if (h && v) { animateIn(h, v); setTimeout(() => pvShowPair(h, v), 1700); }
  else {
    // ещё нет своих материалов — летят «призрачные» карточки
    const f = inputCard(h?.text || 'ההוק שלכם', v?.thumb);
    f.classList.add('ghost');
    const src = centerOf($('clipsPanel'));
    const belt = beltIn();
    flyPath(f, [src, { x: belt.start.x, y: belt.start.y - CARD.h * 0.42 }, { x: belt.end.x, y: belt.end.y - CARD.h * 0.42 }], { size: CARD, scales: [1, 1, 0.7], offsets: [0, 0.4, 1], duration: 1700 }).then(gulp);
  }
  setTimeout(() => {
    animateOut({ hook: h?.text || 'רילס מוכן', thumb: v?.thumb }, null);
    if (!S.running) setTimeout(() => !S.running && m.classList.remove('working'), 700);
  }, 1900);
}
function startDemo() { if (!demoTimer) demoTimer = setInterval(demoTick, 3400); }

// ---------- запуск машины ----------
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

async function launch() {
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
    const item = { id: uid(), hook: h.text, caption: h.caption || '', video: v.name, thumb: v.thumb, status: 'queued', progress: 0 };
    run.items.push(item);
    S.results.push(item);
  }
  showTab('machine');
  $('machine').classList.add('working');
  updateFormula();
  renderResults();
  const concurrency = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
  const timer = setInterval(renderRunState, 400);
  try {
    await runQueue(pairs.map((p, i) => [p, run.items[i]]), concurrency, async ([[v, h], item]) => {
      if (run.controller.signal.aborted) { item.status = 'failed'; item.error = 'בוטל'; run.failed++; renderItem(item); return; }
      item.status = 'running';
      renderItem(item);
      animateIn(h, v);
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
      const tile = renderItem(item);
      if (item.status === 'done') { animateOut(item, tile); pvDone(item, run); }
    });
  } finally {
    clearInterval(timer);
    const secs = Math.round((Date.now() - run.started) / 1000);
    S.running = null;
    S.lastRun = { done: run.done, secs };
    PV.hold = Date.now() + 8000;
    const last = [...run.items].reverse().find((i) => i.status === 'done');
    if (last) pvSet(last.url, last.thumb, null, `✓ ${nReels(run.done)} מוכנים`);
    $('machine').classList.remove('working');
    renderRunState();
    updateFormula();
    renderResultsHead();
    toast(run.done ? `מוכן! ${nReels(run.done)} תוך ${secs} שניות` : 'העריכה לא הצליחה', !run.done);
    if (run.done && matchMedia('(max-width: 1100px)').matches) setTimeout(() => goTo($('dlAll')), 700);
  }
}
$('launch').addEventListener('click', launch);
$('tbRun').addEventListener('click', launch);
$('tbStop').addEventListener('click', () => S.running?.controller.abort());

function renderRunState() {
  const run = S.running;
  if (!run) {
    $('mBarWrap').hidden = true;
    $('mStatus').textContent = S.lastRun?.done ? `מוכן · ${nReels(S.lastRun.done)}` : 'מוכנה לעבודה';
    $('tbMeta').textContent = S.lastRun?.done ? `${S.lastRun.done} reels · ${S.lastRun.secs} sec` : '';
    $('mStats').hidden = !S.lastRun?.done;
    if (S.lastRun?.done) { $('msTime').textContent = mmss(S.lastRun.secs); $('msDone').textContent = S.lastRun.done; $('msLeft').textContent = 0; }
    return;
  }
  const finished = run.done + run.failed;
  const partial = run.items.filter((i) => i.status === 'running').reduce((s, i) => s + (i.progress || 0), 0);
  $('mBarWrap').hidden = false;
  $('mBar').style.width = `${(((finished + partial) / run.total) * 100).toFixed(1)}%`;
  $('mStatus').textContent = `עורכת רילסים… ${finished} / ${run.total}`;
  $('tbMeta').textContent = `${finished}/${run.total} reels · ${Math.round((Date.now() - run.started) / 1000)} sec`;
  $('mStats').hidden = false;
  $('msTime').textContent = mmss((Date.now() - run.started) / 1000);
  $('msDone').textContent = run.done;
  $('msLeft').textContent = run.total - finished;
}
function mmss(sec) { sec = Math.floor(sec); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }

// ---------- готовые рилсы ----------
function tileHtml(r) {
  if (r.status === 'done') {
    return `<button class="s-reel" data-reel="${r.id}" style="background-image:url('${r.thumb || ''}')" aria-label="${esc(r.hook)}"><span>${esc(r.hook)}</span>${r.pub ? `<i class="s-pubmark" title="${r.pub === 'ok' ? 'נשלח לאינסטגרם' : 'הפרסום נכשל'}">${r.pub === 'ok' ? '📸✓' : '⚠'}</i>` : ''}</button>`;
  }
  const cls = r.status === 'failed' ? 'fail' : r.status;
  const icon = r.status === 'failed' ? '⚠' : r.status === 'running' ? '⚙' : '·';
  return `<button class="s-reel wait ${cls}" data-reel="${r.id}" title="${esc(r.error || r.hook)}">${icon}</button>`;
}
function renderItem(r) {
  const grid = $('reels');
  const old = grid.querySelector(`[data-reel="${r.id}"]`);
  if (old) old.outerHTML = tileHtml(r);
  else grid.insertAdjacentHTML('beforeend', tileHtml(r));
  renderResultsHead();
  return grid.querySelector(`[data-reel="${r.id}"]`);
}
function renderResults() {
  $('reels').innerHTML = S.results.map(tileHtml).join('');
  renderResultsHead();
  renderRunState();
}
function renderResultsHead() {
  const done = S.results.filter((r) => r.status === 'done').length;
  $('resCount').textContent = done;
  $('zipBtn').hidden = !done || Boolean(S.running);
  $('dlAll').hidden = $('zipBtn').hidden;
  $('dlAll').textContent = `⬇ להוריד את כל ${done === 1 ? 'הרילס' : `${done} הרילסים`} (ZIP)`;
  updateSteps();
  $('clearRes').hidden = !S.results.length || Boolean(S.running);
  $('resEmpty').hidden = S.results.length > 0;
}
$('reels').addEventListener('click', (e) => {
  const t = e.target.closest('[data-reel]');
  const r = t && S.results.find((x) => x.id === t.dataset.reel);
  if (!r || r.status !== 'done') return;
  const m = modal(`<div class="player">
      <video src="${r.url}" controls playsinline autoplay></video>
      <p>${esc(r.hook)}</p>
      ${r.hasAudio === false && S.audio ? '<div class="hint">🔇 לסרטון המקורי אין סאונד</div>' : ''}
      <div class="modal-actions">
        <button class="btn ghost" data-close>סגירה</button>
        <button class="btn ghost" id="pCopy">${r.caption ? '⧉ להעתיק כיתוב' : '⧉ להעתיק הוק'}</button>
        <button class="btn" id="pDl">⬇ להוריד mp4</button>
        ${pub.getKey() ? '<button class="btn accent" id="pPub">📸 פרסום עכשיו</button>' : ''}
      </div></div>`);
  const pb = m.querySelector('#pPub');
  if (pb) pb.onclick = async () => {
    const acct = $('pubAcct').value;
    if (!acct) return toast('קודם בחרו חשבון Instagram בכרטיס "פרסום ישיר"', true);
    pb.disabled = true; pb.textContent = 'מעלה…';
    try { await publishOne(r, acct, null); toast(($('pubMode')?.value === 'regular') ? 'פורסם ✓ (ייתכן שייקח דקה להופיע)' : 'פורסם כ-Trial ✓ לאנשים שלא עוקבים'); closeModal(); }
    catch (err) { toast(err.message, true); pb.disabled = false; pb.textContent = '📸 פרסום עכשיו'; }
  };
  m.querySelector('#pDl').onclick = () => { S.downloaded = true; updateSteps(); download(r.blob, `${slug(r.hook)}.mp4`); };
  m.querySelector('#pCopy').onclick = () => copy(r.caption || r.hook);
});
$('modal').addEventListener('click', (e) => {
  if (e.target.id === 'modal' || e.target.closest('[data-close]')) $('modalCard').querySelector('video')?.pause();
}, true);
$('dlAll').onclick = () => $('zipBtn').click();
$('zipBtn').onclick = () => {
  S.downloaded = true;
  updateSteps();
  const done = S.results.filter((r) => r.status === 'done');
  const entries = done.map((r, i) => ({ name: `${String(i + 1).padStart(3, '0')}_${slug(r.hook)}.mp4`, bytes: r.bytes, blob: r.blob, crc: r.crc }));
  const captions = entries.map((e, i) => `${e.name}\nהוק: ${done[i].hook}\n${done[i].caption ? `תיאור:\n${done[i].caption}\n` : ''}`).join('\n-----\n\n');
  entries.push({ name: 'captions.txt', bytes: new TextEncoder().encode(captions) });
  download(makeZip(entries), `reels_${new Date().toISOString().slice(0, 10)}.zip`);
};
$('clearRes').onclick = () => {
  S.downloaded = false;
  S.results.forEach((r) => r.url && URL.revokeObjectURL(r.url));
  S.results = [];
  S.lastRun = null;
  renderResults();
};

// ---------- פרסום ישיר לאינסטגרם (Zernio) ----------
async function publishOne(r, accountId, when) {
  try {
    const trial = ($('pubMode')?.value || 'trial') === 'trial';
    await pub.publishReel({ accountId, blob: r.blob, filename: `${slug(r.hook)}.mp4`, caption: r.caption || r.hook, when, trial });
    r.pub = 'ok';
  } catch (err) { r.pub = 'fail'; throw err; } finally { renderItem(r); }
}
async function loadAccounts() {
  const sel = $('pubAcct');
  sel.innerHTML = '<option>טוען…</option>';
  try {
    const list = await pub.listInstagram();
    sel.innerHTML = list.length ? list.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('') : '<option value="">אין חשבון מחובר — לחצו "חיבור חשבון"</option>';
  } catch (err) {
    sel.innerHTML = '<option value="">—</option>';
    toast(err.message, true);
    if (/המפתח/.test(err.message)) { pub.setKey(''); renderPub(); }
  }
}
function renderPub() {
  const has = Boolean(pub.getKey());
  $('pubConnect').hidden = has;
  $('pubReady').hidden = !has;
  if (has && !$('pubStart').value) {
    const d = new Date(Date.now() + 3600e3);
    d.setMinutes(0, 0, 0);
    $('pubStart').value = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
}
$('zKeyGo').onclick = async () => {
  const k = $('zKey').value.trim();
  if (!k.startsWith('sk_')) return toast('המפתח מתחיל ב-sk_ — העתיקו אותו שוב מ-Zernio', true);
  pub.setKey(k);
  $('zKey').value = '';
  renderPub();
  await loadAccounts();
  toast('מחובר ✓');
};
$('pubRefresh').onclick = loadAccounts;
$('pubOut').onclick = () => { pub.setKey(''); renderPub(); toast('המפתח נמחק מהדפדפן'); };
$('pubConn').onclick = async () => {
  try {
    const url = await pub.connectUrl();
    window.open(url, '_blank', 'noopener');
    toast('אחרי החיבור חזרו לכאן ולחצו "רענון"');
  } catch (err) { toast(err.message, true); }
};
$('pubBox').addEventListener('toggle', () => { if ($('pubBox').open && pub.getKey() && !$('pubAcct').options.length) loadAccounts(); });
$('pubAll').onclick = async () => {
  const acct = $('pubAcct').value;
  if (!acct) return toast('בחרו חשבון Instagram', true);
  const list = S.results.filter((r) => r.status === 'done' && r.pub !== 'ok');
  if (!list.length) return toast('אין רילסים חדשים לפרסום');
  const start = new Date($('pubStart').value);
  if (isNaN(start) || start < new Date(Date.now() - 60000)) return toast('בחרו שעת התחלה עתידית', true);
  const gap = Number($('pubGap').value) * 3600e3;
  $('pubAll').disabled = true;
  let ok = 0;
  for (const [i, r] of list.entries()) {
    $('pubStatus').textContent = `מעלה ${i + 1} / ${list.length}… (אל תסגרו את הדף)`;
    try { await publishOne(r, acct, new Date(start.getTime() + i * gap)); ok++; }
    catch (err) { toast(`${err.message}`, true); break; }
  }
  $('pubStatus').textContent = ok === list.length ? `✓ ${nReels(ok)} מתוזמנים באינסטגרם${($('pubMode')?.value === 'regular') ? '' : ' כ-Trial'}` : `תוזמנו ${ok} מתוך ${list.length}`;
  $('pubAll').disabled = false;
};
renderPub();
if (pub.getKey()) loadAccounts();
window.addEventListener('beforeunload', (e) => {
  if (S.running || S.results.some((r) => r.status === 'done')) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- вкладка «Хуки» ----------
function getFields() {
  const f = {};
  document.querySelectorAll('[data-f]').forEach((el) => (f[el.dataset.f] = el.value.trim()));
  return f;
}
function loadFields() {
  const f = store.get('fields', {});
  document.querySelectorAll('[data-f]').forEach((el) => (el.value = f[el.dataset.f] || ''));
}
document.addEventListener('input', (e) => { if (e.target.dataset?.f) store.set('fields', getFields()); });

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
  toast(`נוספו ${nHooks(added.length)} ✓`);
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
// ---------- страховка: файл-копия хуков, подписей и стиля (браузер может стереть данные) ----------
$('bkSave').onclick = () => {
  const data = { app: 'reels-hacham', v: 1, savedAt: new Date().toISOString(), hooks: S.hooks, fields: store.get('fields', {}), style: S.style };
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `reels-hacham-backup-${new Date().toISOString().slice(0, 10)}.json`);
  toast('קובץ הגיבוי נשמר ✓');
};
$('bkLoad').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'reels-hacham' || !Array.isArray(d.hooks)) throw new Error('bad');
    const have = new Set(S.hooks.map((h) => h.text));
    const fresh = d.hooks.filter((h) => h && typeof h.text === 'string' && !have.has(h.text)).map((h) => ({ text: h.text, caption: typeof h.caption === 'string' ? h.caption : '' }));
    if (d.fields && typeof d.fields === 'object') { store.set('fields', { ...store.get('fields', {}), ...d.fields }); loadFields(); }
    if (d.style && typeof d.style === 'object') { S.style = { ...S.style, ...d.style }; store.set('style', S.style); }
    if (fresh.length) addHooks(fresh);
    else { renderHooksAll(); toast('השחזור הושלם ✓'); }
  } catch {
    toast('זה לא קובץ גיבוי של רילס חכם', true);
  }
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
  if (kind === 'hooks' && !f.result && !f.pain && !f.notes && !f.examples) return toast('ספרו קודם על הנישה: מה הקהל רוצה או הכאב', true);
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

// ---------- השראה: стиль текста по скриншоту ----------
const I = { refs: [], current: null, style: null, myStyles: store.get('myStyles', []) };

function inspoStyle() {
  return I.style || { style: 'custom', box: '#ffffff', color: '#111111', stroke: false, font: 'heebo', sizePx: 68, posY: 0.22 };
}
const posLabel = (p) => (p < 0.36 ? 'למעלה' : p > 0.64 ? 'למטה' : 'באמצע');

function syncInspoControls() {
  const st = inspoStyle();
  $('isBox').value = st.box || '#ffffff';
  $('isNoBox').checked = !st.box;
  $('isColor').value = st.color || '#ffffff';
  $('isStroke').checked = Boolean(st.stroke);
  $('isFont').value = st.font in FONTS ? st.font : 'heebo';
  $('isSize').value = st.sizePx || 68;
  $('isSizeVal').textContent = st.sizePx || 68;
  $('isPos').value = Math.round((st.posY ?? 0.22) * 100);
  $('isPosVal').textContent = posLabel(st.posY ?? 0.22);
}
function readInspoControls() {
  I.style = {
    style: 'custom',
    box: $('isNoBox').checked ? null : $('isBox').value,
    color: $('isColor').value,
    stroke: $('isStroke').checked,
    strokeColor: inspoStyle().strokeColor || '#000000',
    font: $('isFont').value,
    sizePx: Number($('isSize').value),
    posY: Number($('isPos').value) / 100,
  };
  $('isSizeVal').textContent = I.style.sizePx;
  $('isPosVal').textContent = posLabel(I.style.posY);
  drawInspo();
}
function drawInspo() {
  const text = $('isText').value.trim() || selectedHooks()[0]?.text || 'ככה ייראה ההוק שלכם';
  drawOverlay($('inspoCanvas'), text, inspoStyle());
  // фон превью — ваш собственный кадр, а не скриншот-пример (чтобы не путались два текста)
  const bg = S.videos.find((v) => S.selClips.has(v.id))?.thumb || S.videos[0]?.thumb;
  if (bg) $('inspoBg').src = bg;
  else $('inspoBg').removeAttribute('src');
}
['isBox', 'isColor', 'isNoBox', 'isStroke', 'isFont', 'isSize', 'isPos'].forEach((id) => $(id).addEventListener('input', readInspoControls));
$('isText').addEventListener('input', drawInspo);

// список скриншотов
function renderRefs() {
  $('refList').innerHTML = I.refs.map((r) => `<button class="${I.current?.id === r.id ? 'on' : ''}" data-ref="${r.id}" style="background-image:url('${r.url}')" aria-label="דוגמה"><i data-delref="${r.id}">✕</i></button>`).join('');
}
async function loadRefs() {
  const rows = await refDb.all();
  rows.sort((a, b) => b.created - a.created);
  I.refs = rows.map((r) => ({ ...r, url: URL.createObjectURL(r.blob) }));
  renderRefs();
}
$('refInput').addEventListener('change', async (e) => {
  for (const f of e.target.files) {
    if (!f.type.startsWith('image/')) continue;
    const r = { id: uid(), blob: f, created: Date.now() };
    refDb.put(r).catch(() => {});
    I.refs.unshift({ ...r, url: URL.createObjectURL(f) });
  }
  e.target.value = '';
  renderRefs();
  if (I.refs[0]) openRef(I.refs[0].id);
});
$('refList').addEventListener('click', (e) => {
  const del = e.target.closest('[data-delref]');
  if (del) {
    e.stopPropagation();
    refDb.del(del.dataset.delref);
    I.refs = I.refs.filter((r) => r.id !== del.dataset.delref);
    if (I.current?.id === del.dataset.delref) { I.current = null; $('refEditor').hidden = true; }
    return renderRefs();
  }
  const b = e.target.closest('[data-ref]');
  if (b) openRef(b.dataset.ref);
});
function openRef(id) {
  I.current = I.refs.find((r) => r.id === id);
  if (!I.current) return;
  $('refEditor').hidden = false;
  $('refSel').hidden = true;
  $('refImg').src = I.current.url;
  $('refHint').textContent = 'גררו מסגרת סביב הטקסט בתמונה ✍';
  renderRefs();
  drawInspo();
}

// рамка вокруг текста (мышь и палец)
let dragStart = null;
const stage = $('refStage');
function stagePoint(e) {
  const r = stage.getBoundingClientRect();
  return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width), y: Math.min(Math.max(e.clientY - r.top, 0), r.height), r };
}
stage.addEventListener('pointerdown', (e) => {
  if (!I.current) return;
  stage.setPointerCapture(e.pointerId);
  dragStart = stagePoint(e);
  Object.assign($('refSel').style, { left: `${dragStart.x}px`, top: `${dragStart.y}px`, width: '0px', height: '0px' });
  $('refSel').hidden = false;
});
stage.addEventListener('pointermove', (e) => {
  if (!dragStart) return;
  const p = stagePoint(e);
  Object.assign($('refSel').style, {
    left: `${Math.min(p.x, dragStart.x)}px`, top: `${Math.min(p.y, dragStart.y)}px`,
    width: `${Math.abs(p.x - dragStart.x)}px`, height: `${Math.abs(p.y - dragStart.y)}px`,
  });
});
stage.addEventListener('pointerup', (e) => {
  if (!dragStart) return;
  const p = stagePoint(e);
  const a = dragStart;
  dragStart = null;
  const w = Math.abs(p.x - a.x);
  const h = Math.abs(p.y - a.y);
  if (w < 12 || h < 8) { $('refSel').hidden = true; return; }
  const img = $('refImg');
  const k = img.naturalWidth / a.r.width;
  const rect = { x: Math.min(p.x, a.x) * k, y: Math.min(p.y, a.y) * k, w: w * k, h: h * k };
  const st = analyzeRegion(img, rect, { width: img.naturalWidth, height: img.naturalHeight });
  I.style = { ...st, font: inspoStyle().font || 'heebo' };
  syncInspoControls();
  drawInspo();
  $('refHint').textContent = `זיהינו: ${st.box ? 'טקסט על רקע' : 'טקסט בלי רקע'}, ${st.lines} ${st.lines === 1 ? 'שורה' : 'שורות'}. אפשר לדייק בצד.`;
});

// применить / сохранить
function applyStyle(st) {
  S.style = { ...S.style, ...st, style: 'custom' };
  store.set('style', S.style);
  drawPreview();
}
$('isUse').onclick = () => { applyStyle(inspoStyle()); toast('הסגנון הוחל — כל הרילסים הבאים ייערכו כך'); };
$('isSave').onclick = () => {
  const st = inspoStyle();
  I.myStyles.unshift({ id: uid(), name: `סגנון ${I.myStyles.length + 1}`, style: st });
  I.myStyles = I.myStyles.slice(0, 12);
  store.set('myStyles', I.myStyles);
  renderMyStyles();
  toast('נשמר בסגנונות שלי');
};
function renderMyStyles() {
  $('myStyles').innerHTML = I.myStyles.map((m) => `<button class="style-chip" data-style="${m.id}"><canvas width="1080" height="1920"></canvas>${esc(m.name)}<span class="x" data-delstyle="${m.id}">✕</span></button>`).join('');
  $('myStyles').querySelectorAll('[data-style]').forEach((el) => {
    const m = I.myStyles.find((x) => x.id === el.dataset.style);
    drawOverlay(el.querySelector('canvas'), 'אבג דהו', { ...m.style, sizePx: Math.max(m.style.sizePx || 68, 90) });
  });
}
$('myStyles').addEventListener('click', (e) => {
  const del = e.target.closest('[data-delstyle]');
  if (del) {
    e.stopPropagation();
    I.myStyles = I.myStyles.filter((m) => m.id !== del.dataset.delstyle);
    store.set('myStyles', I.myStyles);
    return renderMyStyles();
  }
  const b = e.target.closest('[data-style]');
  if (!b) return;
  const m = I.myStyles.find((x) => x.id === b.dataset.style);
  I.style = { ...m.style };
  syncInspoControls();
  drawInspo();
  applyStyle(m.style);
  toast(`"${m.name}" הוחל על הרילסים`);
});
$('goPaste').onclick = () => { showTab('hooks'); setTimeout(() => $('aiPaste').focus(), 100); };

function initInspo() {
  $('isFont').innerHTML = Object.entries(FONTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  if (S.style.style === 'custom') I.style = { ...S.style };
  syncInspoControls();
  renderMyStyles();
  loadRefs();
  ensureFonts().then(drawInspo);
}

// ---------- старт ----------
(async function init() {
  document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = SITE.brand));
  document.title = `הסטודיו — ${SITE.brand}`;
  const [w1, ...rest] = SITE.brand.split(' ');
  const logo = document.querySelector('.s-logo');
  if (logo) logo.innerHTML = `${esc(w1)} <b>${esc(rest.join(' '))}</b>`;
  updateFormula();
  loadFields();
  // просим браузер не стирать сохранённые хуки и видео при нехватке места
  navigator.storage?.persist?.().catch(() => {});
  initInspo();
  renderHooksAll();
  renderResults();
  S.supported = await checkSupport();
  $('unsupported').hidden = S.supported;
  await loadLibrary();
  ensureFonts().then(drawPreview);
  startDemo();
  const tab = location.hash.slice(1);
  const first = ['hooks', 'inspo'].includes(tab) ? tab : 'machine';
  fillQuick();
  showTab(first, first !== 'machine' && S.hooks.length > 0);
})();
