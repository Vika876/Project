// ===== Вход в студию по ключу лицензии Gumroad =====
// Проверяет ключ через Gumroad API: ключ существует, покупка не возвращена/не оспорена,
// ключ активирован не больше чем на SITE.maxDevices устройствах.
// Раз в сутки ключ перепроверяется — после возврата денег доступ закрывается.
// Если Gumroad недоступен (сеть/блокировка запроса), клиента не запираем: ключ помечается
// pending и проверяется при следующих входах; неверный или возвращённый ключ тогда закроет доступ.
import { SITE } from './config.js';

const STORE = 'rh_license';
const DAY = 864e5;
const GRACE = 7 * DAY; // нет интернета — пускаем, если последняя успешная проверка была не раньше 7 дней назад
const API = 'https://api.gumroad.com/v2/licenses/verify';

const read = () => { try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch { return null; } };
const write = (v) => { try { v ? localStorage.setItem(STORE, JSON.stringify(v)) : localStorage.removeItem(STORE); } catch { /* приватный режим */ } };
const supportMail = (SITE.supportContact || '').replace(/^mailto:/, '');

const MSG = {
  invalid: 'המפתח לא נמצא. העתיקו אותו במלואו מהמייל של Gumroad ונסו שוב.',
  refunded: 'הרכישה הזו בוטלה או הוחזרה, ולכן הגישה לסטודיו סגורה.',
  devices: `המפתח הזה כבר הופעל ב-${SITE.maxDevices} מכשירים. צריכים עוד מכשיר? כתבו ל-${supportMail}`,
  network: 'לא הצלחנו לבדוק את המפתח. בדקו את החיבור לאינטרנט ונסו שוב.',
};

async function verify(key, increment) {
  const body = new URLSearchParams({ product_id: SITE.gumroadProductId, license_key: key, increment_uses_count: increment ? 'true' : 'false' });
  const res = await fetch(API, { method: 'POST', body });
  const d = await res.json().catch(() => ({}));
  if (!d.success) return { ok: false, why: res.status >= 500 ? 'network' : 'invalid' };
  const p = d.purchase || {};
  if (p.refunded || p.chargebacked || p.disputed) return { ok: false, why: 'refunded' };
  return { ok: true, uses: Number(d.uses) || 0, email: p.email || '' };
}

function unlock(lic) {
  document.getElementById('rhGate')?.remove();
  document.documentElement.classList.remove('rh-gate');
  const sub = document.querySelector('.s-sub');
  if (sub && lic?.email && !sub.dataset.lic) { sub.dataset.lic = '1'; sub.textContent += ` · רישיון: ${lic.email}`; }
}

function lock(message = '') {
  document.documentElement.classList.add('rh-gate');
  let g = document.getElementById('rhGate');
  if (!g) {
    g = document.createElement('div');
    g.id = 'rhGate';
    g.innerHTML = `<form class="rh-card" novalidate>
      <div class="rh-logo">▶</div>
      <h1>כניסה לסטודיו</h1>
      <p>הדביקו את מפתח הרישיון שקיבלתם במייל מ-Gumroad אחרי הרכישה.</p>
      <input id="rhKey" dir="ltr" autocomplete="off" spellcheck="false" placeholder="הדביקו כאן את המפתח">
      <button type="submit" id="rhGo">כניסה ▶</button>
      <div class="rh-err" id="rhErr" role="alert"></div>
      <small>איפה המפתח? במייל הקבלה מ-Gumroad, או ב-<a href="https://gumroad.com/library" target="_blank" rel="noopener">gumroad.com/library</a>.</small>
      <small>עוד לא רכשתם? <a href="index.html#price">לרכישה</a> · עזרה: <a href="mailto:${supportMail}">${supportMail}</a></small>
    </form>`;
    document.body.prepend(g);
    const key = new URLSearchParams(location.search).get('key');
    if (key) g.querySelector('#rhKey').value = key;
    g.querySelector('form').addEventListener('submit', activate);
  }
  g.querySelector('#rhErr').textContent = message;
}

async function activate(e) {
  e.preventDefault();
  const input = document.getElementById('rhKey');
  const btn = document.getElementById('rhGo');
  const key = input.value.trim();
  if (!key) { lock('הדביקו את המפתח מהמייל'); return; }
  btn.disabled = true;
  btn.textContent = 'בודקים…';
  try {
    const r = await verify(key, true);
    if (!r.ok) return lock(MSG[r.why]);
    if (r.uses > SITE.maxDevices) return lock(MSG.devices);
    const lic = { key, email: r.email, checkedAt: Date.now() };
    write(lic);
    unlock(lic);
  } catch {
    // Gumroad не ответил — пускаем, но проверим ключ при следующем входе
    const lic = { key, email: '', checkedAt: 0, pending: true };
    write(lic);
    unlock(lic);
  } finally {
    btn.disabled = false;
    btn.textContent = 'כניסה ▶';
  }
}

async function boot() {
  if (!SITE.licenseGate || !SITE.gumroadProductId) return unlock();
  const lic = read();
  if (!lic?.key) return lock();
  if (!lic.pending && Date.now() - (lic.checkedAt || 0) < DAY) return unlock(lic);
  try {
    const r = await verify(lic.key, Boolean(lic.pending));
    if (!r.ok && r.why !== 'network') { write(null); return lock(MSG[r.why]); }
    if (r.ok && lic.pending && r.uses > SITE.maxDevices) { write(null); return lock(MSG.devices); }
    if (r.ok) { const next = { key: lic.key, email: r.email || lic.email, checkedAt: Date.now() }; write(next); return unlock(next); }
    unlock(lic);
  } catch {
    if (lic.pending || Date.now() - (lic.checkedAt || 0) < GRACE) unlock(lic);
    else lock(MSG.network);
  }
}

boot();
