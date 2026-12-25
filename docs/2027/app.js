(() => {
  // ===== הגדרות =====
  const YEAR_START = Date.parse('2027-01-01T00:00:00+02:00'); // הטיימר סופר לתאריך אמיתי
  const WAITLIST_URL = ''; // כתובת ה-webhook ‏waitlist-2027 ב-Make
  const JOINED_KEY = 'waitlist-2027:joined';

  const $ = (id) => document.getElementById(id);
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* מצב פרטי */ } },
  };

  // ===== פתיח =====
  (() => {
    const root = document.documentElement, el = $('loader');
    if (root.classList.contains('seen')) return el.remove();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { sessionStorage.setItem('seen-loader', '1'); } catch { /* מצב פרטי */ }
      el.classList.add('leaving');
      root.classList.remove('loading');
      setTimeout(() => el.remove(), 700);
    };
    $('loader-skip').addEventListener('click', finish);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(); });
    setTimeout(finish, 9000); // לא נתקעים בחיבור איטי
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setTimeout(finish, 900);
    Promise.all([$('girl-walk').decode(), $('girl-sheet').decode()]).then(() => {
      el.querySelector('.cloth').addEventListener('animationend', () => setTimeout(finish, 150));
      el.classList.add('play');
    }, finish);
  })();

  // ===== ספירה לאחור עד 2027 =====
  const tick = () => {
    const s = Math.ceil((YEAR_START - Date.now()) / 1000);
    if (s <= 0) {
      $('timer-label').textContent = '2027 כבר כאן';
      $('timer-clock').textContent = '01.01.2027';
      return clearInterval(timer);
    }
    const pad = (n) => String(n).padStart(2, '0');
    const days = Math.floor(s / 86400);
    $('timer-label').textContent = days > 1 ? `2027 מתחילה בעוד ${days} ימים ועוד` : days ? '2027 מתחילה בעוד יום ועוד' : '2027 מתחילה בעוד';
    $('timer-clock').textContent = [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(pad).join(':');
  };
  const timer = setInterval(tick, 1000);
  tick();

  // ===== בחירת מדינה =====
  const CODES = 'AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
  const namesIn = (lang) => { try { const d = new Intl.DisplayNames([lang], { type: 'region' }); return (c) => d.of(c); } catch { return (c) => c; } };
  const he = namesIn('he'), en = namesIn('en');
  const COUNTRIES = CODES.map((code) => ({ code, name: he(code), en: en(code).toLowerCase() })).sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const input = $('country'), list = $('countries');
  let shown = [], active = -1;

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const region = zone === 'Asia/Jerusalem' ? 'IL'
    : (navigator.languages || []).map((l) => (l.split('-')[1] || '').toUpperCase()).find((r) => CODES.includes(r)) || 'IL';
  input.value = he(region);

  const typed = () => input.value.trim().toLowerCase();
  const exact = (q) => COUNTRIES.find((c) => c.name.toLowerCase() === q || c.en === q);
  const starts = (c, q) => c.name.startsWith(q) || c.en.startsWith(q);
  const open = (on) => {
    list.hidden = !on;
    input.setAttribute('aria-expanded', on);
    if (!on) input.removeAttribute('aria-activedescendant');
  };
  const highlight = () => {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === active));
    const li = list.children[active];
    li.scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', li.id);
  };
  const render = (all) => {
    const q = all ? '' : typed();
    shown = COUNTRIES.filter((c) => c.name.includes(q) || c.en.includes(q) || c.code.toLowerCase() === q)
      .sort((a, b) => starts(b, q) - starts(a, q));
    list.replaceChildren(...(shown.length ? shown : [null]).map((c, i) => {
      const li = document.createElement('li');
      li.textContent = c ? c.name : 'לא מצאנו מדינה כזאת';
      if (c) { li.id = `c-${c.code}`; li.dataset.i = i; li.setAttribute('role', 'option'); } else li.className = 'none';
      return li;
    }));
    open(true);
    active = shown.length ? Math.max(0, all ? shown.indexOf(exact(typed())) : 0) : -1;
    if (active >= 0) highlight();
  };
  const move = (d) => { if (shown.length) { active = (active + d + shown.length) % shown.length; highlight(); } };
  const pick = (i) => { if (shown[i]) input.value = shown[i].name; open(false); $('f-country').classList.remove('bad'); };

  input.addEventListener('focus', () => { input.select(); render(true); });
  input.addEventListener('click', () => { if (list.hidden) render(true); });
  input.addEventListener('input', () => render(false));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); list.hidden ? render(true) : move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!list.hidden) move(-1); }
    else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') open(false);
  });
  input.addEventListener('blur', () => {
    open(false);
    const q = typed();
    if (!q) return;
    const near = COUNTRIES.filter((c) => starts(c, q));
    const hit = exact(q) || (near.length === 1 && near[0]);
    if (hit) input.value = hit.name;
  });
  list.addEventListener('mousedown', (e) => {
    e.preventDefault(); // השדה נשאר בפוקוס
    const li = e.target.closest('[data-i]');
    if (li) pick(+li.dataset.i);
    else if (e.target.className === 'none') open(false);
  });

  // ===== הרשמה =====
  const form = $('waitlist'), note = $('note'), go = $('go'), email = $('email');
  const NOTE = note.textContent, GO = go.textContent;
  if (store.get(JOINED_KEY)) document.body.classList.add('is-done');
  const fail = (msg, field) => {
    note.textContent = msg;
    note.classList.add('err');
    if (field) { field.closest('.fld').classList.add('bad'); field.focus(); }
  };
  [email, input].forEach((el) => el.addEventListener('input', () => {
    el.closest('.fld').classList.remove('bad');
    if (note.classList.contains('err')) { note.classList.remove('err'); note.textContent = NOTE; }
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    email.value = email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value)) return fail('האימייל לא נראה תקין. נסו משהו כמו name@example.com', email);
    if (form.website.value) return; // בוט
    const country = exact(typed());
    if (!country) return fail('בחרו מדינה מהרשימה.', input);
    input.value = country.name;
    go.disabled = true;
    go.textContent = 'רגע…';
    try {
      if (!WAITLIST_URL) throw new Error('no webhook');
      const r = await fetch(WAITLIST_URL, {
        method: 'POST',
        body: new URLSearchParams({ email: email.value, country: country.name }),
      });
      // Make מחזיר ok רק אחרי שהשורה נשמרה בגיליון
      if (!r.ok || !(await r.json()).ok) throw new Error('not saved');
      store.set(JOINED_KEY, '1');
      note.textContent = 'נתראה ב-2027.';
      document.body.classList.add('is-done');
    } catch {
      fail('ההרשמה לא נשלחה. נסו שוב בעוד רגע.');
    } finally {
      go.disabled = false;
      go.textContent = GO;
    }
  });

  $('privacy-open').addEventListener('click', () => $('privacy').showModal());
})();
