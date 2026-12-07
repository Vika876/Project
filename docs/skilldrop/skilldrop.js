import { DROP, SKILLS } from './config.js';
import { TILES } from './tiles.js';

const $ = (s) => document.querySelector(s);
const KEY = 'skilldrop_email';

document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = DROP.brand));
document.querySelectorAll('[data-author]').forEach((el) => (el.textContent = DROP.author));
$('#privacyLink').href = DROP.privacyUrl;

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

// ===== Шлюз: почта → доступ =====
function unlock() {
  document.body.classList.remove('locked');
  $('#gate').hidden = true;
  countUp();
}

const params = new URLSearchParams(location.search);
if (localStorage.getItem(KEY) || params.has('access')) {
  if (params.has('access')) localStorage.setItem(KEY, 'from-email');
  unlock();
} else {
  setTimeout(() => $('#email').focus(), 300);
}

$('#gateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const email = form.email.value.trim();
  const err = $('#gateErr');
  err.textContent = '';
  if (form.website.value) return; // бот
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'נראה שהמייל לא תקין. בדקו ונסו שוב.'; return; }

  const btn = $('#gateBtn');
  btn.disabled = true; btn.textContent = 'שולחים…';
  if (DROP.emailEndpoint) {
    const body = new URLSearchParams({
      email,
      consent: $('#consent').checked ? 'yes' : 'no',
      page: location.origin + location.pathname,
      ref: document.referrer || '',
    });
    try {
      // no-cors: Apps Script не отдаёт CORS-заголовки, ответ не читаем
      await fetch(DROP.emailEndpoint, { method: 'POST', mode: 'no-cors', body });
    } catch {
      btn.disabled = false; btn.textContent = 'לקבל את המדריך ↖';
      err.textContent = 'משהו השתבש בשליחה. בדקו את החיבור ונסו שוב.';
      return;
    }
  } else {
    console.warn('SKILLDROP: emailEndpoint пустой в config.js — почта никуда не отправлена');
  }
  localStorage.setItem(KEY, email);
  unlock();
  toast('המדריך פתוח! עותק בדרך למייל שלכם');
});
