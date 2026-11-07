import { DEFAULT_STYLE, FONTS, STYLES, drawOverlay, ensureFonts, overlayBlob } from './overlay.js';
import { generateCaption, generateHooks } from './hooklib.js';

// ---------- утилиты ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n).toLocaleString('he-IL')} ${S.cfg?.price.currency || '₪'}`;
const nReels = (n) => (n === 1 ? 'סרטון אחד' : `${n} סרטונים`);
const nHooks = (n) => (n === 1 ? 'הוק אחד' : `${n} הוקים`);
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

let toastTimer;
function toast(msg, error = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast show${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), 3800);
}

async function api(url, opts = {}) {
  const o = { ...opts, headers: { ...(opts.headers || {}) } };
  if (o.json !== undefined) {
    o.body = JSON.stringify(o.json);
    o.headers['Content-Type'] = 'application/json';
    delete o.json;
  }
  const r = await fetch(url, o);
  if (r.status === 401) { location.href = '/login'; throw new Error('יש להתחבר'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `שגיאה ${r.status}`), { status: r.status });
  return j;
}

function modal(html) {
  $('modalCard').innerHTML = html;
  $('modal').hidden = false;
  return $('modalCard');
}
const closeModal = () => ($('modal').hidden = true);
$('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('הועתק');
  } catch {
    const c = modal(`<h2>העתיקו ידנית</h2><textarea rows="12" readonly>${esc(text)}</textarea><div class="modal-actions"><button class="btn" data-close>סיום</button></div>`);
    c.querySelector('textarea').select();
  }
}

// ---------- состояние ----------
const S = {
  cfg: null,
  user: null,
  hooks: [],
  videos: [],
  selHooks: new Set(store.get('selHooks', [])),
  selClips: new Set(store.get('selClips', [])),
  style: { ...DEFAULT_STYLE, ...store.get('style', {}) },
  mode: store.get('mode', 'all'),
  clipSeconds: store.get('clipSeconds', 7),
  audio: store.get('audio', true),
  prevIdx: 0,
  gen: [],
  openBatch: null,
};
const saveSel = () => { store.set('selHooks', [...S.selHooks]); store.set('selClips', [...S.selClips]); };

// ---------- вкладки ----------
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== name));
  if (name === 'batches') renderBatches();
  if (name === 'machine') drawPreview();
  history.replaceState(null, '', `#${name}`);
}
document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.goto)));

// ---------- доступ / оплата ----------
function renderAccess() {
  const u = S.user;
  const c = S.cfg;
  const banner = $('banner');
  const left = Math.max(0, c.limits.trialReels - u.trialUsed);
  if (u.hasAccess) {
    banner.hidden = true;
  } else {
    banner.hidden = false;
    banner.innerHTML = `<span>${left > 0 ? `מצב ניסיון: אפשר ליצור עוד ${nReels(left)}.` : 'סרטוני הניסיון נגמרו.'} גישה מלאה — תשלום חד-פעמי של ${money(c.price.current)}.</span><button class="btn small" id="payBtn">לקבלת גישה</button>`;
    $('payBtn').onclick = openPay;
  }
  $('accessBox').innerHTML = u.hasAccess
    ? `<p><b>✓ גישה מלאה פעילה.</b></p><p class="hint">עריכה בלי הגבלה על מספר הסדרות (בשימוש הוגן: עד ${c.limits.maxReelsPerBatch} סרטונים בסדרה).</p>`
    : `<p>כרגע במצב ניסיון: נשארו <b>${nReels(left)}</b>.</p><button class="btn" id="payBtn2">לתשלום ${money(c.price.current)}</button>`;
  if ($('payBtn2')) $('payBtn2').onclick = openPay;
  $('adminLink').hidden = !u.isAdmin;
  document.querySelectorAll('[data-ai]').forEach((el) => (el.hidden = !c.aiEnabled));
}

function openPay() {
  const c = S.cfg;
  const m = modal(`
    <h2>גישה מלאה</h2>
    <div class="price-big">${c.price.old > c.price.current ? `<s>${money(c.price.old)}</s>` : ''}${money(c.price.current)}</div>
    <p class="hint">תשלום חד-פעמי, בלי מנוי. מכונת העריכה, מחולל ההוקים והכיתובים — באזור האישי שלכם.</p>
    ${c.paymentMode === 'grow' ? `<div class="pay-field"><label for="payPhone">טלפון נייד (נדרש לתשלום)</label><input id="payPhone" type="tel" dir="ltr" inputmode="tel" placeholder="05XXXXXXXX" value="${esc(S.user.phone || '')}"></div>` : ''}
    <p class="hint">בלחיצה על "לתשלום" אתם מאשרים את <a href="/terms" target="_blank">התקנון</a>.</p>
    <div class="modal-actions"><button class="btn ghost" data-close>אחר כך</button><button class="btn accent" id="doPay">לתשלום</button></div>`);
  m.querySelector('#doPay').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('/api/pay', { method: 'POST', json: { phone: m.querySelector('#payPhone')?.value || '' } });
      if (r.status === 'redirect' && r.url && r.sameTab) location.href = r.url;
      else if (r.status === 'redirect' && r.url) {
        modal(`<h2>מעבר לתשלום</h2><p>דף התשלום ייפתח בלשונית חדשה. השתמשו באותו אימייל: <b dir="ltr">${esc(S.user.email)}</b>.</p><p class="hint">אחרי אישור התשלום הגישה תיפתח באזור האישי — רעננו את הדף.</p><div class="modal-actions"><button class="btn ghost" onclick="location.reload()">כבר שילמתי</button><a class="btn accent" href="${esc(r.url)}" target="_blank" rel="noopener">לדף התשלום</a></div>`);
      }
      else if (r.status === 'paid') { toast('הגישה נפתחה! 🎉'); closeModal(); await loadMe(); }
      else if (r.manual) {
        const contact = c.brand.supportContact;
        modal(`<h2>בקשה מס' ${r.orderId} התקבלה</h2>
          <p>התשלום האונליין עדיין בהקמה. ${contact ? `כתבו לנו — <a href="${esc(contact)}" target="_blank" dir="ltr">${esc(contact)}</a> — וציינו את מספר הבקשה ואת האימייל <b dir="ltr">${esc(S.user.email)}</b>.` : 'ניצור איתכם קשר באימייל.'} הגישה תיפתח באזור האישי מיד אחרי אישור התשלום.</p>
          <div class="modal-actions"><button class="btn" data-close>הבנתי</button></div>`);
      }
    } catch (err) {
      toast(err.message, true);
      e.target.disabled = false;
    }
  };
}

async function loadMe() {
  S.user = (await api('/api/me')).user;
  if (!S.user) return (location.href = '/login');
  renderAccess();
  $('pEmail').value = S.user.email;
  $('pName').value = S.user.name;
}

// ---------- хуки: выбор на машине ----------
function renderHookPick() {
  const box = $('hookPick');
  const ids = new Set(S.hooks.map((h) => h.id));
  for (const id of [...S.selHooks]) if (!ids.has(id)) S.selHooks.delete(id);
  $('hooksTotal').textContent = S.hooks.length;
  $('hooksSel').textContent = S.selHooks.size;
  if (!S.hooks.length) {
    box.innerHTML = `<div class="empty">עוד אין הוקים. הוסיפו משלכם או צרו אותם בלשונית "הוקים".</div>`;
  } else {
    box.innerHTML = S.hooks
      .map((h) => `<label class="pick${S.selHooks.has(h.id) ? ' on' : ''}"><input type="checkbox" data-id="${h.id}" ${S.selHooks.has(h.id) ? 'checked' : ''}><span>${esc(h.text)}${h.caption ? '<small>+ כיתוב</small>' : ''}</span></label>`)
      .join('');
  }
  updateFormula();
}
$('hookPick').addEventListener('change', (e) => {
  const id = Number(e.target.dataset.id);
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

// ---------- подложки ----------
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
function renderClips() {
  const box = $('clipPick');
  const ids = new Set(S.videos.map((v) => v.id));
  for (const id of [...S.selClips]) if (!ids.has(id)) S.selClips.delete(id);
  $('clipsTotal').textContent = S.videos.length;
  $('clipsSel').textContent = S.selClips.size;
  box.innerHTML = S.videos.length
    ? S.videos.map((v) => `
      <div class="clip${S.selClips.has(v.id) ? ' on' : ''}" data-id="${v.id}" style="background-image:url('${v.thumb || ''}')" title="${esc(v.name)}" tabindex="0">
        <span class="check">✓</span>
        <button class="del" data-del="${v.id}" aria-label="מחיקה">✕</button>
        <span class="dur">${fmtDur(v.duration)}${v.hasAudio ? '' : ' 🔇'}</span>
      </div>`).join('')
    : `<div class="empty" style="grid-column:1/-1">העלו סרטונים מהגלריה — טיולים, נסיעות, רגעים מהעבודה.</div>`;
  updateFormula();
}
$('clipPick').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    if (!confirm('למחוק את הסרטון מהספרייה?')) return;
    try {
      await api(`/api/videos/${del.dataset.del}`, { method: 'DELETE' });
      S.videos = S.videos.filter((v) => v.id !== Number(del.dataset.del));
      renderClips();
      drawPreview();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const el = e.target.closest('.clip');
  if (!el) return;
  const id = Number(el.dataset.id);
  S.selClips.has(id) ? S.selClips.delete(id) : S.selClips.add(id);
  el.classList.toggle('on', S.selClips.has(id));
  $('clipsSel').textContent = S.selClips.size;
  saveSel();
  updateFormula();
  drawPreview();
});
$('clipsAll').onclick = () => { S.videos.forEach((v) => S.selClips.add(v.id)); saveSel(); renderClips(); drawPreview(); };
$('clipsNone').onclick = () => { S.selClips.clear(); saveSel(); renderClips(); drawPreview(); };

// загрузка (по одному файлу — видно прогресс, а большой файл не валит всю пачку)
function uploadOne(file, onProgress) {
  return new Promise((resolve, reject) => {
    const fd = new FormData();
    fd.append('files', file);
    const x = new XMLHttpRequest();
    x.open('POST', '/api/videos');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let j = {};
      try { j = JSON.parse(x.responseText); } catch {}
      x.status < 300 ? resolve(j) : reject(new Error(j.error || `שגיאה ${x.status}`));
    };
    x.onerror = () => reject(new Error('החיבור לאינטרנט נקטע'));
    x.send(fd);
  });
}

async function uploadFiles(files) {
  files = [...files].filter((f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|mkv|avi|3gp)$/i.test(f.name));
  if (!files.length) return toast('בחרו קובצי וידאו', true);
  const maxB = S.cfg.limits.maxVideoMb * 1024 * 1024;
  const big = files.filter((f) => f.size > maxB);
  files = files.filter((f) => f.size <= maxB);
  if (big.length) toast(`${big.length} קבצים גדולים מ-${S.cfg.limits.maxVideoMb} MB — מדלגים עליהם`, true);
  const bar = $('upbar');
  bar.hidden = false;
  const total = files.reduce((s, f) => s + f.size, 0) || 1;
  let doneBytes = 0;
  const errors = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    bar.querySelector('em').textContent = `מעלה ${i + 1} מתוך ${files.length}: ${f.name}`;
    try {
      const r = await uploadOne(f, (p) => (bar.querySelector('i').style.width = `${((doneBytes + p * f.size) / total) * 100}%`));
      r.added.forEach((v) => { S.videos.unshift(v); S.selClips.add(v.id); });
      errors.push(...r.errors);
      renderClips();
    } catch (err) {
      errors.push(`${f.name}: ${err.message}`);
    }
    doneBytes += f.size;
  }
  saveSel();
  bar.hidden = true;
  bar.querySelector('i').style.width = '0';
  bar.querySelector('em').textContent = '';
  if (errors.length) modal(`<h2>לא הכול הועלה</h2><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn" data-close>אישור</button></div>`);
  else toast('הסרטונים הועלו');
  drawPreview();
}
$('fileInput').addEventListener('change', (e) => { uploadFiles(e.target.files); e.target.value = ''; });
const drop = $('drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => uploadFiles(e.dataTransfer.files));

// ---------- формула и настройки ----------
function reelCount() {
  const h = S.selHooks.size;
  const v = S.selClips.size;
  let n = S.mode === 'random' ? (v ? h : 0) : h * v;
  n = Math.min(n, S.cfg?.limits.maxReelsPerBatch || n);
  if (S.user && !S.user.hasAccess) n = Math.min(n, Math.max(0, S.cfg.limits.trialReels - S.user.trialUsed));
  return n;
}
function updateFormula() {
  $('fHooks').textContent = S.selHooks.size;
  $('fClips').textContent = S.selClips.size;
  $('fOp').textContent = S.mode === 'random' ? '→' : '×';
  const n = reelCount();
  $('fTotal').textContent = n;
  const raw = S.mode === 'random' ? S.selHooks.size : S.selHooks.size * S.selClips.size;
  let hint = '';
  if (!S.selHooks.size || !S.selClips.size) hint = 'בחרו הוקים מימין וסרטונים משמאל.';
  else if (S.user && !S.user.hasAccess && n < raw) hint = `במצב ניסיון ייווצרו ${n} מתוך ${raw}.`;
  else if (raw > n) hint = `בהפעלה אחת — עד ${S.cfg.limits.maxReelsPerBatch} סרטונים, את השאר נדלג.`;
  $('launchHint').textContent = hint;
  $('launch').disabled = n === 0;
}

function initSettings() {
  $('stStyle').innerHTML = Object.entries(STYLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('stFont').innerHTML = Object.entries(FONTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('stStyle').value = S.style.style;
  $('stFont').value = S.style.font;
  $('stSize').value = S.style.size;
  $('stPos').value = S.style.position;
  const max = S.cfg.limits.maxClipSeconds;
  $('clipSec').max = max;
  S.clipSeconds = Math.min(S.clipSeconds, max);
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

// ---------- превью ----------
const selectedHooks = () => S.hooks.filter((h) => S.selHooks.has(h.id));
function drawPreview() {
  const hooks = selectedHooks().length ? selectedHooks() : S.hooks;
  if (S.prevIdx >= hooks.length) S.prevIdx = 0;
  const text = hooks[S.prevIdx]?.text || 'כאן יופיע ההוק שלכם — טקסט שתופס מהשנייה הראשונה 👇';
  drawOverlay($('prevCanvas'), text, S.style);
  const clips = S.videos.filter((v) => S.selClips.has(v.id));
  const v = clips[S.prevIdx % (clips.length || 1)] || S.videos[0];
  if (v?.thumb) $('prevImg').src = v.thumb;
  else $('prevImg').removeAttribute('src');
}
$('prevHook').onclick = () => { const n = (selectedHooks().length || S.hooks.length) || 1; S.prevIdx = (S.prevIdx - 1 + n) % n; drawPreview(); };
$('nextHook').onclick = () => { const n = (selectedHooks().length || S.hooks.length) || 1; S.prevIdx = (S.prevIdx + 1) % n; drawPreview(); };

// ---------- запуск машины ----------
$('launch').addEventListener('click', async () => {
  const hooks = selectedHooks();
  const videoIds = [...S.selClips];
  if (!hooks.length || !videoIds.length) return;
  const btn = $('launch');
  btn.disabled = true;
  btn.textContent = 'מכין את הטקסטים…';
  try {
    await ensureFonts();
    const fd = new FormData();
    fd.append('settings', JSON.stringify({ videoIds, hookIds: hooks.map((h) => h.id), mode: S.mode, clipSeconds: S.clipSeconds, audio: S.audio, style: S.style }));
    for (const h of hooks) fd.append(`overlay_${h.id}`, await overlayBlob(h.text, S.style), `hook_${h.id}.png`);
    btn.textContent = 'שולח למכונה…';
    const r = await api('/api/batches', { method: 'POST', body: fd });
    if (!S.user.hasAccess) await loadMe();
    toast(`המכונה הופעלה: ${nReels(r.total)}`);
    S.openBatch = r.batchId;
    showTab('batches');
  } catch (err) {
    if (err.status === 402) openPay();
    toast(err.message, true);
  } finally {
    btn.textContent = '⚡ הפעלת המכונה';
    updateFormula();
  }
});

// ---------- вкладка «Хуки» ----------
const FIELDS = ['expert', 'audience', 'result', 'pain', 'keyword', 'magnet', 'notes'];
function getFields() {
  const f = {};
  document.querySelectorAll('#genForm [data-f]').forEach((el) => (f[el.dataset.f] = el.value.trim()));
  return f;
}
function loadFields() {
  let f = {};
  try { f = JSON.parse(S.user.niche || '{}'); } catch {}
  document.querySelectorAll('#genForm [data-f]').forEach((el) => (el.value = f[el.dataset.f] || ''));
}
let fieldsTimer;
$('genForm').addEventListener('input', () => {
  clearTimeout(fieldsTimer);
  fieldsTimer = setTimeout(() => api('/api/me', { method: 'PATCH', json: { niche: JSON.stringify(getFields()) } }).catch(() => {}), 800);
});

function renderGen() {
  $('genOut').hidden = !S.gen.length;
  $('genList').innerHTML = S.gen
    .map((g, i) => `<label class="pick${g.on ? ' on' : ''}"><input type="checkbox" data-i="${i}" ${g.on ? 'checked' : ''}><span>${esc(g.text)}${g.mechanic ? `<small>${esc(g.mechanic)}</small>` : ''}</span></label>`)
    .join('');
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

$('genAi').onclick = async (e) => {
  const f = getFields();
  if (!f.result && !f.pain && !f.notes) return toast('ספרו על הנישה: תוצאה, כאב או מידע נוסף', true);
  e.target.disabled = true;
  const old = e.target.textContent;
  e.target.textContent = 'ה-AI חושב…';
  try {
    const r = await api('/api/ai/hooks', { method: 'POST', json: { fields: f, count: 20 } });
    S.gen = r.hooks.map((t) => ({ text: t, mechanic: 'סוכן AI', on: true }));
    renderGen();
  } catch (err) {
    if (err.status === 402) openPay();
    toast(err.message, true);
  } finally {
    e.target.disabled = false;
    e.target.textContent = old;
  }
};

// ---- סוכן AI דרך המנוי של המשתמש (ChatGPT / Claude): בלי טוקנים על חשבון האתר ----
const AI_URL = { chatgpt: 'https://chatgpt.com/?q=', claude: 'https://claude.ai/new?q=' };
const AI_HOME = { chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/new' };
let capOrder = [];

document.querySelectorAll('[data-open-ai]').forEach((b) => b.addEventListener('click', async () => {
  const kind = b.dataset.kind;
  const f = getFields();
  if (kind === 'hooks' && !f.result && !f.pain && !f.notes) return toast('ספרו קודם על הנישה: מה הקהל רוצה או הכאב', true);
  let hooks = [];
  if (kind === 'captions') {
    const list = noCaption().length ? noCaption() : S.hooks;
    capOrder = list.slice(0, 30);
    if (!capOrder.length) return toast('הוסיפו קודם הוקים', true);
    hooks = capOrder.map((h) => h.text);
  }
  // החלון נפתח מיד (בתוך הלחיצה), כדי שהדפדפן לא יחסום אותו
  const win = window.open('about:blank', '_blank');
  try {
    const { prompt } = await api('/api/ai/prompt', { method: 'POST', json: { kind, fields: f, hooks, count: 30 } });
    try { await navigator.clipboard.writeText(prompt); } catch {}
    const url = AI_URL[b.dataset.openAi] + encodeURIComponent(prompt);
    const target = url.length < 7500 ? url : AI_HOME[b.dataset.openAi];
    if (win) win.location.href = target; else window.open(target, '_blank');
    if (kind === 'captions') $('capPasteBox').hidden = false;
    toast(url.length < 7500 ? 'הסוכן נפתח בלשונית חדשה. העתיקו את התשובה והדביקו כאן' : 'הפרומפט הועתק — הדביקו אותו (Ctrl+V) בצ\'אט שנפתח', false);
  } catch (err) {
    win?.close();
    toast(err.message, true);
  }
}));

// ניקוי שורה: מספור, תבליטים, מרכאות
const cleanLine = (l) => l.replace(/^\s*(\d+[.)\-]|[-•*–])\s*/, '').replace(/^["'«»״“”]+|["'«»״“”]+$/g, '').replace(/\*\*/g, '').trim();

$('aiPasteBtn').onclick = () => {
  const lines = $('aiPaste').value.split('\n').map(cleanLine).filter((l) => l.length > 3 && l.length < 200 && !/:$/.test(l));
  if (!lines.length) return toast('הדביקו את התשובה של ה-AI', true);
  S.gen = [...new Set(lines)].map((text) => ({ text, mechanic: 'סוכן AI', on: true }));
  renderGen();
  $('aiPaste').value = '';
  $('genOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

$('capPasteBtn').onclick = async () => {
  const txt = $('capPaste').value.trim();
  if (!txt) return toast('הדביקו את הכיתובים', true);
  // מפרקים לפי סימונים #1 / 1. בתחילת שורה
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
  await saveCaptions(pairs).catch((e) => toast(e.message, true));
  $('capPaste').value = '';
  $('capPasteBox').hidden = true;
};

$('genAdd').onclick = async () => {
  const texts = S.gen.filter((g) => g.on).map((g) => g.text);
  if (!texts.length) return toast('סמנו את ההוקים שאהבתם', true);
  await addHooks(texts.map((text) => ({ text })));
  S.gen = [];
  renderGen();
};

async function addHooks(items) {
  try {
    const r = await api('/api/hooks', { method: 'POST', json: { hooks: items } });
    S.hooks.push(...r.hooks);
    r.hooks.forEach((h) => S.selHooks.add(h.id));
    saveSel();
    renderHooksAll();
    toast(`נוספו: ${r.hooks.length}`);
  } catch (err) { toast(err.message, true); }
}

$('bulkAdd').onclick = async () => {
  const lines = $('bulkHooks').value.split('\n').map((s) => s.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean);
  if (!lines.length) return toast('הדביקו הוקים — כל הוק בשורה חדשה', true);
  await addHooks(lines.map((text) => ({ text })));
  $('bulkHooks').value = '';
};

$('hooksClear').onclick = async () => {
  if (!S.hooks.length || !confirm('למחוק את כל ההוקים?')) return;
  await api('/api/hooks/all', { method: 'DELETE' });
  S.hooks = [];
  renderHooksAll();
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

$('myHooks').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const item = btn.closest('.hook-item');
  const id = Number(item.dataset.id);
  if (btn.dataset.act === 'del') {
    await api(`/api/hooks/${id}`, { method: 'DELETE' }).catch((err) => toast(err.message, true));
    S.hooks = S.hooks.filter((h) => h.id !== id);
    renderHooksAll();
  } else {
    const ta = item.querySelector('textarea');
    ta.hidden = !ta.hidden;
    if (!ta.hidden) ta.focus();
  }
});
$('myHooks').addEventListener('focusout', async (e) => {
  const field = e.target.dataset?.edit;
  if (!field) return;
  const id = Number(e.target.closest('.hook-item').dataset.id);
  const h = S.hooks.find((x) => x.id === id);
  const value = field === 'text' ? e.target.innerText.trim() : e.target.value;
  if (!h || h[field] === value) return;
  if (field === 'text' && !value) { e.target.innerText = h.text; return; }
  try {
    const r = await api(`/api/hooks/${id}`, { method: 'PATCH', json: { [field]: value } });
    Object.assign(h, r.hook);
    renderHookPick();
    if (field === 'caption') renderMyHooks();
    toast('נשמר');
  } catch (err) { toast(err.message, true); }
});

const noCaption = () => S.hooks.filter((h) => !h.caption);
async function saveCaptions(pairs) {
  for (const [h, caption] of pairs) {
    const r = await api(`/api/hooks/${h.id}`, { method: 'PATCH', json: { caption } });
    Object.assign(h, r.hook);
  }
  renderHooksAll();
  toast(`נוספו כיתובים: ${pairs.length}`);
}
$('capFormula').onclick = async () => {
  const list = noCaption();
  if (!list.length) return toast('לכל ההוקים כבר יש כיתוב');
  const f = getFields();
  if (!f.keyword || !f.magnet) toast('טיפ: מלאו מילת קוד ומה תשלחו — הכיתובים יכללו קריאה לפעולה', false);
  await saveCaptions(list.map((h) => [h, generateCaption(f, h.text)])).catch((e) => toast(e.message, true));
};
$('capAi').onclick = async (e) => {
  const list = noCaption().slice(0, 30);
  if (!list.length) return toast('לכל ההוקים כבר יש כיתוב');
  e.target.disabled = true;
  try {
    const r = await api('/api/ai/captions', { method: 'POST', json: { fields: getFields(), hooks: list.map((h) => h.text) } });
    await saveCaptions(list.map((h, i) => [h, r.captions[i]]).filter(([, c]) => c));
  } catch (err) {
    if (err.status === 402) openPay();
    toast(err.message, true);
  } finally { e.target.disabled = false; }
};

// ---------- партии ----------
let pollTimer;
const STATUS = { queued: 'בתור', running: 'בעריכה', done: 'מוכן', failed: 'שגיאה' };
const fmtDate = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('he-IL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function renderBatches() {
  clearTimeout(pollTimer);
  if (S.openBatch) return renderBatch(S.openBatch);
  const view = $('batchView');
  try {
    const { batches } = await api('/api/batches');
    view.innerHTML = `<div class="batch-head"><h2>הסדרות שלי</h2><span class="hint">הסרטונים המוכנים נשמרים ${S.cfg.limits.renderRetentionDays} ימים — אל תשכחו להוריד.</span></div>
      <div class="batches">${batches.length ? batches.map((b) => `
        <div class="batch-row" data-id="${b.id}">
          <div class="bt"><b>סדרה מס' ${b.id} · ${nReels(b.total)}${b.isTrial ? ' · ניסיון' : ''}</b>
            <span class="hint">${fmtDate(b.createdAt)} · ${b.settings.clipSeconds} שניות${b.settings.audio ? '' : ' · בלי סאונד'}</span>
            ${b.status === 'running' || b.status === 'queued' ? `<div class="bar"><i style="width:${((b.done + b.failed) / b.total) * 100}%"></i></div>` : ''}</div>
          <span class="status ${b.status}">${STATUS[b.status]}${b.status === 'done' && b.failed ? ` (${b.failed} עם שגיאה)` : ''}</span>
        </div>`).join('') : '<div class="empty">עוד אין סדרות. בחרו הוקים וסרטונים בלשונית "המכונה" והפעילו את העריכה.</div>'}</div>`;
    view.querySelectorAll('.batch-row').forEach((r) => (r.onclick = () => { S.openBatch = Number(r.dataset.id); renderBatch(S.openBatch); }));
    if (batches.some((b) => b.status === 'running' || b.status === 'queued')) pollTimer = setTimeout(renderBatches, 3000);
  } catch (err) { view.innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

async function renderBatch(id) {
  clearTimeout(pollTimer);
  const view = $('batchView');
  let data;
  try { data = await api(`/api/batches/${id}`); } catch (err) {
    S.openBatch = null;
    toast(err.message, true);
    return renderBatches();
  }
  if ($('batchView').closest('[data-panel]').hidden || S.openBatch !== id) return;
  const { batch: b, reels, queueAhead } = data;
  const finished = b.done + b.failed;
  const active = b.status === 'running' || b.status === 'queued';

  // перерисовываем только то, что изменилось, чтобы не сбивать воспроизведение
  if (!view.querySelector(`[data-batch="${id}"]`)) {
    view.innerHTML = `<div data-batch="${id}">
      <div class="batch-head">
        <div><button class="link" id="backBtn">→ כל הסדרות</button><h2>סדרה מס' ${b.id}</h2></div>
        <div class="batch-actions">
          <a class="btn small" id="zipBtn" href="/api/batches/${b.id}/zip">⬇ להוריד הכול (ZIP)</a>
          <button class="btn small danger" id="delBatch">מחיקה</button>
        </div>
      </div>
      <div class="running-box" id="runBox"></div>
      <div class="reels" id="reels"></div></div>`;
    $('backBtn').onclick = () => { S.openBatch = null; renderBatches(); };
    $('delBatch').onclick = async () => {
      if (!confirm('למחוק את הסדרה יחד עם הסרטונים?')) return;
      await api(`/api/batches/${b.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, true));
      S.openBatch = null;
      renderBatches();
    };
    $('reels').addEventListener('click', (e) => {
      const c = e.target.closest('[data-copy]');
      if (c) copy(reels.find((r) => r.id === Number(c.dataset.copy))?.caption || c.dataset.hook || '');
    });
  }
  $('zipBtn').hidden = b.done === 0;
  const runBox = $('runBox');
  runBox.hidden = !active && !b.failed;
  if (active) {
    runBox.innerHTML = `<div class="gear">⚙</div><div class="big-n">${finished} / ${b.total}</div>
      <div class="bar"><i style="width:${(finished / b.total) * 100}%"></i></div>
      <div>${b.status === 'queued' ? (queueAhead ? `בתור: לפניכם ${nReels(queueAhead)}` : 'מתחיל…') : 'עורך רילסים…'}</div>`;
  } else if (b.failed) {
    runBox.innerHTML = `<div>מוכנים: ${b.done}. נכשלו: ${b.failed} — בדרך כלל בגלל קובץ פגום. נסו להעלות את הסרטון מחדש.</div>`;
  }
  const grid = $('reels');
  for (const r of reels) {
    let card = grid.querySelector(`[data-reel="${r.id}"]`);
    const state = r.status;
    if (card && card.dataset.state === state) continue;
    const html = `<div class="reel" data-reel="${r.id}" data-state="${state}">
      ${state === 'done' ? `<video src="${r.url}#t=0.4" preload="metadata" controls playsinline></video>` : `<div class="ph-wait">${state === 'failed' ? `⚠ ${esc(r.error || 'שגיאה')}` : state === 'running' ? '⚙ בעריכה…' : 'בתור'}</div>`}
      <div class="rt">${esc(r.hook)}</div>
      ${state === 'done' ? `<div class="ra"><a class="btn small" href="${r.url}?dl=1">⬇ mp4</a><button class="btn small ghost" data-copy="${r.id}" data-hook="${esc(r.hook)}">${r.caption ? '⧉ כיתוב' : '⧉ הוק'}</button></div>` : ''}
    </div>`;
    if (card) card.outerHTML = html;
    else grid.insertAdjacentHTML('beforeend', html);
  }
  if (active) pollTimer = setTimeout(() => renderBatch(id), 1500);
  else if (S.user && !S.user.hasAccess && b.isTrial && !sessionStorage.getItem(`trialDone${id}`)) {
    sessionStorage.setItem(`trialDone${id}`, '1');
    setTimeout(() => toast('סרטוני הניסיון מוכנים! אהבתם? פתחו גישה מלאה בפרופיל.'), 600);
  }
}

// ---------- профиль ----------
$('pSave').onclick = async () => {
  try { S.user = (await api('/api/me', { method: 'PATCH', json: { name: $('pName').value } })).user; toast('נשמר'); } catch (e) { toast(e.message, true); }
};
$('pPass').onclick = async () => {
  try {
    await api('/api/me/password', { method: 'POST', json: { current: $('pCur').value, next: $('pNew').value } });
    $('pCur').value = $('pNew').value = '';
    toast('הסיסמה עודכנה');
  } catch (e) { toast(e.message, true); }
};
$('logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.href = '/'; };

// ---------- старт ----------
(async function init() {
  S.cfg = await api('/api/config');
  document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = S.cfg.brand.name));
  document.title = `אזור אישי — ${S.cfg.brand.name}`;
  await loadMe();
  const [h, v] = await Promise.all([api('/api/hooks'), api('/api/videos')]);
  S.hooks = h.hooks;
  S.videos = v.videos;
  initSettings();
  loadFields();
  renderHooksAll();
  renderClips();
  ensureFonts().then(drawPreview);

  const params = new URLSearchParams(location.search);
  if (params.get('paid')) {
    // вернулись со страницы оплаты — ждём подтверждения от платёжки
    for (let i = 0; i < 10 && !S.user.hasAccess; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      await loadMe();
    }
    toast(S.user.hasAccess ? 'התשלום עבר — הגישה נפתחה! 🎉' : 'התשלום עדיין בעיבוד. רעננו את הדף בעוד דקה.', !S.user.hasAccess);
  } else if (params.get('canceled')) toast('התשלום בוטל. אפשר לנסות שוב מתי שתרצו.', true);
  else if (params.get('buy') && !S.user.hasAccess) openPay();
  if (params.toString()) history.replaceState(null, '', location.pathname + location.hash);

  const tab = location.hash.slice(1);
  showTab(['machine', 'hooks', 'batches', 'profile'].includes(tab) ? tab : S.hooks.length || S.videos.length ? 'machine' : 'hooks');
})();
