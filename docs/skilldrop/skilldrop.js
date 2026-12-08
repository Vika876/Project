import { DROP, SKILLS } from './config.js';
import { TILES } from './tiles.js';

const $ = (s) => document.querySelector(s);
const KEY = 'skilldrop_access';

document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = DROP.brand));
document.querySelectorAll('[data-author]').forEach((el) => (el.textContent = DROP.author));
const igUrl = `https://www.instagram.com/${DROP.instagram}/`;
document.querySelectorAll('[data-ig]').forEach((el) => (el.textContent = DROP.instagram));
document.querySelectorAll('[data-kw]').forEach((el) => (el.textContent = DROP.keyword));
document.querySelectorAll('[data-ig-link]').forEach((el) => (el.href = igUrl));
$('#dmBtn').href = `https://ig.me/m/${DROP.instagram}`;

// Плитки-анимации в hero и миниатюра в окне
$('#heroTiles').innerHTML = SKILLS.map((s) => `<figure>${TILES[s.id] || ''}<figcaption dir="ltr">/${s.id}</figcaption></figure>`).join('');
$('#gateThumb').innerHTML = TILES['map-route'];

// Бегущая строка
const run = ['SKILLDROP', ...SKILLS.map((s) => s.id)].map((t) => `<span>${t}</span><i>✦</i>`).join('');
$('#marquee').innerHTML = run + run;

// Кнопки скачивания
$('#zips').innerHTML = SKILLS.map((s) => `<a class="zip" href="skills/${s.id}.zip" download dir="ltr">⤓ ${s.id}</a>`).join('');

// Промты
$('#promptList').innerHTML = SKILLS.map((s, i) => `
  <article class="prompt">
    <div class="p-head"><span class="num">${String(i + 1).padStart(2, '0')}</span>
      <div><h3 dir="ltr">/${s.id}</h3><p class="muted">${s.title}</p></div>
      <div class="p-tile">${TILES[s.id] || ''}</div></div>
    <div class="p-code"><code dir="ltr">${fmt(s.prompt)}</code><button class="copy" data-i="${i}" type="button">העתקה</button></div>
  </article>`).join('');

function fmt(t) {
  const i = t.indexOf(':');
  return i < 0 ? t : `${t.slice(0, i + 1)} <bdi dir="rtl">${t.slice(i + 1).trim()}</bdi>`;
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('.copy');
  if (!b) return;
  const text = SKILLS[+b.dataset.i].prompt;
  try { await navigator.clipboard.writeText(text); } catch {
    const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  b.textContent = 'הועתק ✓';
  setTimeout(() => (b.textContent = 'העתקה'), 1600);
  toast('הפרומפט הועתק. הדביקו בצ׳אט חדש ב-Claude');
});

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2200);
}

// Счётчики
function countUp() {
  document.querySelectorAll('[data-count]').forEach((el) => {
    const end = +el.dataset.count, suf = el.dataset.suffix || '';
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 900);
      el.textContent = Math.round(end * (1 - (1 - k) ** 3)) + suf;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// ===== Шлюз: доступ по ссылке ?k=КОД из директа =====
function unlock() {
  document.body.classList.remove('locked');
  $('#gate').hidden = true;
  countUp();
}

async function sha256(t) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

(async () => {
  const code = new URLSearchParams(location.search).get('k');
  if (code && (await sha256(code.trim())) === DROP.accessHash) {
    localStorage.setItem(KEY, DROP.accessHash);
    history.replaceState(null, '', location.pathname + location.hash); // убрать код из адреса
  }
  if (localStorage.getItem(KEY) === DROP.accessHash) unlock();
})();
