/**
 * SKILLDROP — сбор почты в Google Таблицу + письмо с гайдом.
 *
 * Установка (5 минут):
 * 1. Создайте Google Таблицу. Меню «Расширения» → «Apps Script».
 * 2. Вставьте этот файл целиком, поменяйте PAGE_URL и FROM_NAME ниже. Сохраните.
 * 3. «Развернуть» → «Новое развертывание» → тип «Веб-приложение».
 *    Выполнять от имени: «Я». Доступ: «Все». Разрешите доступ.
 * 4. Скопируйте URL веб-приложения в docs/skilldrop/config.js → emailEndpoint.
 * Письма уходят с вашего Gmail (лимит Google: ~100 писем в день на обычном аккаунте).
 */
const PAGE_URL = 'https://YOUR-SITE/skilldrop/'; // адрес страницы
const FROM_NAME = 'רילס חכם';

const PROMPTS = [
  ['zack-d-films', 'Use my zack-d-films skill: [מה קורה אם קרצייה נשארת עליך יומיים?]'],
  ['minimal-graphics', 'Use my minimal-graphics skill: [כמה מהחיים שלך אתה ישן]'],
  ['stick-figure', 'Use my stick-figure skill: [למה האצבעות מתקמטות במים?]'],
  ['breakdown', 'Use my breakdown skill: [מה יש בתוך סוללה ניידת?]'],
  ['map-route', 'Use my map-route skill: [מהכותל המערבי למגדל דוד]'],
  ['graph', 'Use my graph skill: [הלייקים שלי השבוע]'],
];

function doPost(e) {
  const p = (e && e.parameter) || {};
  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return out('bad email');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sh.getLastRow() === 0) sh.appendRow(['date', 'email', 'consent', 'page', 'referrer']);
    const known = sh.getLastRow() > 1 && sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues().some((r) => r[0] === email);
    sh.appendRow([new Date(), email, p.consent || '', p.page || '', p.ref || '']);
    if (!known) sendGuide(email);
  } finally {
    lock.releaseLock();
  }
  return out('ok');
}

function sendGuide(email) {
  const link = PAGE_URL + '?access=1';
  const steps = [
    'מורידים את 6 קבצי ה-ZIP מהעמוד (לא לפתוח אותם).',
    'ב-Claude: Settings ← Capabilities ← מפעילים Code execution and file creation.',
    'Customize ← Skills ← לוחצים + ← Create skill.',
    'Upload a skill ← מעלים ZIP אחד, וחוזרים על זה לכל השישה.',
    'פותחים צ׳אט חדש ומדביקים פרומפט.',
  ];
  const html =
    '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#0a0a0a">' +
    '<h2>כותבים שורה אחת ו-Claude מכין אנימציה</h2>' +
    '<p><a href="' + link + '" style="background:#0a0a0a;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none;display:inline-block">לפתוח את המדריך והסקילים</a></p>' +
    '<h3>5 שלבים</h3><ol>' + steps.map((s) => '<li>' + s + '</li>').join('') + '</ol>' +
    '<h3>6 פרומפטים</h3>' +
    PROMPTS.map((x) => '<p><b dir="ltr">/' + x[0] + '</b><br><code dir="auto" style="background:#f4f4f5;padding:6px 8px;border-radius:6px;display:inline-block">' + x[1] + '</code></p>').join('') +
    '<p style="color:#6b6b70;font-size:13px">קיבלתם את המייל כי השארתם כתובת בעמוד SKILLDROP. רוצים להסיר? פשוט עונים למייל הזה.</p></div>';
  MailApp.sendEmail({ to: email, subject: 'המדריך שלך: 6 סקילים ל-Claude', htmlBody: html, name: FROM_NAME });
}

function out(s) {
  return ContentService.createTextOutput(s);
}
