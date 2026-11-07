const PH = ['sunset', 'sea', 'city', 'forest', 'beach', 'cafe', 'yacht', 'mountain', 'studio', 'night'];
const HOOKS = [
  'עדיין מצלמים רילס כל יום?',
  'פריים אחד — עשרה רילסים שונים',
  'הסוד נמצא בשתי השניות הראשונות',
  'תוכן בזמן שאתם שותים קפה',
  'די לחכות לפריים המושלם',
  'הארכיון שלכם הוא תוכנית תוכן',
  'כמה רילסים אפשר לעשות מ-5 סרטונים?',
  'אל תסבכו. פשוט תנסו',
  'תיקייה אחת — חודש של רעיונות',
  'גם סרטונים בלי פנים מקבלים צפיות',
  'למה לא צופים ברילסים שלכם',
  'כבר יש לכם הכול בשביל רילסים',
];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
let CUR = '₪';
const fmt = (n) => `${Number(n).toLocaleString('he-IL')} ${CUR}`;
const $ = (id) => document.getElementById(id);

// ---------- הגדרות מהשרת ----------
fetch('/api/config')
  .then((r) => r.json())
  .then((c) => {
    const brand = c.brand.name;
    document.querySelectorAll('[data-brand]').forEach((el) => (el.textContent = brand));
    document.title = document.title.replace('Reels Mehonit', brand);
    CUR = c.price.currency || '₪';
    $('priceNow').textContent = fmt(c.price.current);
    if (c.price.old > c.price.current) {
      $('priceOld').textContent = fmt(c.price.old);
      $('priceSave').textContent = `חיסכון של ${fmt(c.price.old - c.price.current)}`;
    } else {
      $('priceOld').remove();
      $('priceSave').textContent = 'תשלום חד-פעמי, בלי מנוי';
    }
    if (c.brand.author) $('footerAuthor').textContent = c.brand.author;
    if (c.brand.supportContact) {
      $('supportLink').href = c.brand.supportContact;
      $('supportLink').hidden = false;
    }
    $('faqRetention').textContent = `הסדרות המוכנות נשמרות ${c.limits.renderRetentionDays} ימים — הורידו את הקובץ ופרסמו בקצב שלכם. הסרטונים שהעליתם נשארים באזור האישי עד שתמחקו אותם.`;
    if (c.limits.trialReels > 0) {
      $('faqTrial').textContent = `כן, אחרי ההרשמה אפשר ליצור ${c.limits.trialReels} סרטונים בחינם ולראות את התוצאה.`;
    } else {
      $('faqTrial').closest('details').remove();
      $('tryLink').remove();
    }
    // честный таймер: только если в настройках указана реальная дата окончания акции
    const end = c.price.promoEndsAt ? new Date(c.price.promoEndsAt).getTime() : 0;
    if (end && end > Date.now()) {
      $('promo').hidden = false;
      const tick = () => {
        const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
        const d = Math.floor(s / 86400);
        const hms = [Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
        $('timer').textContent = d ? `${d}d ${hms}` : hms;
        if (s === 0) $('promo').hidden = true;
      };
      tick();
      setInterval(tick, 1000);
    }
  })
  .catch(() => {});

fetch('/api/me')
  .then((r) => r.json())
  .then(({ user }) => {
    if (user) {
      $('topLogin').textContent = 'לאזור האישי';
      $('topLogin').href = '/app';
    }
  })
  .catch(() => {});

// ---------- мозаика ----------
const mosaic = $('mosaicBg');
for (let i = 0; i < 48; i++) {
  const d = document.createElement('div');
  d.className = `ph ${PH[(i * 7) % PH.length]}`;
  mosaic.appendChild(d);
}

// ---------- демо-анимация ----------
const chips = $('demoChips');
const stack = $('demoStack');
const grid = $('demoGrid');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

function fillInputs() {
  chips.innerHTML = '';
  stack.innerHTML = '';
  HOOKS.slice(0, 8).forEach((t, i) => {
    const c = document.createElement('div');
    c.className = 'chip';
    c.style.animationDelay = `${i * 60}ms`;
    c.textContent = t;
    chips.appendChild(c);
  });
  for (let i = 0; i < 15; i++) {
    const p = document.createElement('div');
    p.className = `ph ${PH[i % PH.length]}`;
    p.style.animationDelay = `${i * 40}ms`;
    stack.appendChild(p);
  }
}

let count = 0;
const TOTAL = 900;
const MAX_TILES = 24;

function step() {
  // «забираем» хук и подложку в машину
  const chip = chips.children[Math.floor(Math.random() * chips.children.length)];
  const clip = stack.children[Math.floor(Math.random() * stack.children.length)];
  chip?.classList.add('fly');
  clip?.classList.add('fly');
  setTimeout(() => {
    chip?.classList.remove('fly');
    clip?.classList.remove('fly');
  }, 1100);

  // готовый ролик падает в сетку
  const tile = document.createElement('div');
  tile.className = `ph ${pick(PH)}`;
  const s = document.createElement('span');
  s.textContent = pick(HOOKS);
  tile.appendChild(s);
  grid.prepend(tile);
  while (grid.children.length > MAX_TILES) grid.lastChild.remove();

  count = Math.min(TOTAL, count + 1 + Math.floor(Math.random() * 6));
  $('demoCount').textContent = count;
  $('demoBar').style.width = `${(count / TOTAL) * 100}%`;
  if (count >= TOTAL) {
    $('demoStatus').textContent = 'הסדרה מוכנה ✓';
    setTimeout(() => {
      count = 0;
      grid.innerHTML = '';
      $('demoStatus').textContent = 'עורכת רילסים…';
      fillInputs();
    }, 2500);
    return setTimeout(step, 2800);
  }
  setTimeout(step, 260);
}

fillInputs();
if (reduce) {
  for (let i = 0; i < MAX_TILES; i++) {
    const t = document.createElement('div');
    t.className = `ph ${PH[i % PH.length]}`;
    grid.appendChild(t);
  }
  $('demoCount').textContent = TOTAL;
  $('demoBar').style.width = '100%';
} else {
  // запускаем, когда демо попадает в экран
  const io = new IntersectionObserver((e) => {
    if (e[0].isIntersecting) {
      io.disconnect();
      step();
    }
  });
  io.observe($('demoGrid'));
}
