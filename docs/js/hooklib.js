// «Агент» без токенов: формулы הוקים и כיתובים на иврите.
// Поля:
//   expert   — מי את/ה: «פסיכולוגית», «מאמן כושר»
//   audience — פנייה לקהל (רבים): «אמהות טריות», «בעלי עסקים»
//   result   — מה הקהל רוצה, בשם פועל: «לשפר את השינה של התינוק»
//   pain     — הכאב, המשך למשפט «אם…»: «התינוק לא ישן בלילה»
//   keyword  — מילת קוד לתגובות: «שינה»
//   magnet   — מה תשלחו: «מדריך שינה», «רשימת תרגילים»

export const HOOK_FORMULAS = [
  // סקרנות
  { m: 'סקרנות', t: 'איך {result} בלי להשתגע 👇' },
  { m: 'סקרנות', t: 'אף אחד לא אומר את זה בקול, אבל כדי {result} צריך משהו אחר לגמרי' },
  { m: 'סקרנות', t: 'הדרך הכי מהירה {result}, שאף אחד לא מדבר עליה' },
  { m: 'סקרנות', t: 'רק 2% יודעים איך {result}. עכשיו גם אתם' },
  { m: 'סקרנות', t: '5 שניות ותבינו איך {result}' },
  { m: 'סקרנות', t: 'דרך לא צפויה {result} שבאמת עובדת' },
  { m: 'סקרנות', t: 'הרגל אחד שיעזור לכם {result}' },
  // כאב
  { m: 'כאב', t: 'אם {pain} — תצפו עד הסוף' },
  { m: 'כאב', t: 'אם {pain}, הבעיה לא בכם' },
  { m: 'כאב', t: 'עצרו! אם {pain}, הסרטון הזה בשבילכם 🛑' },
  { m: 'כאב', t: 'זו הסיבה ש{pain}, ומה עושים עם זה' },
  { m: 'כאב', t: 'בדקו את עצמכם: אם {pain}, אתם עושים את הטעות הזאת' },
  { m: 'כאב', t: 'נסו את זה אם {pain}. עובד 🔥' },
  { m: 'כאב', t: '{audience}, תודו: {pain}?' },
  // פנייה ישירה
  { m: 'פנייה', t: '{audience}, הסרטון הזה בשבילכם 👇' },
  { m: 'פנייה', t: '{audience}, אתם עושים את זה לא נכון' },
  { m: 'פנייה', t: '{audience}, תשמרו את זה — עוד תצטרכו' },
  { m: 'פנייה', t: '{audience}, אם {pain} — הרילס הזה בשבילכם' },
  // מומחיות
  { m: 'מומחיות', t: 'אומר/ת לכם כ{expert}: תפסיקו עם זה אם אתם רוצים {result}' },
  { m: 'מומחיות', t: 'בתור {expert}, אני רואה את הטעות הזאת כל יום' },
  { m: 'מומחיות', t: 'אני {expert}, וזה מה שמעצבן אותי בעצות על איך {result}' },
  { m: 'מומחיות', t: 'לקח לי שנים {result}. לכם זה ייקח 30 שניות' },
  // טעות / איסור
  { m: 'טעות', t: 'טעות מספר 1 שבגללה לא מצליחים {result}' },
  { m: 'טעות', t: 'אל תעשו את זה אם אתם רוצים {result} ❌' },
  { m: 'טעות', t: 'למה לא מצליח לכם {result}? התשובה פשוטה ממה שנדמה' },
  { m: 'טעות', t: 'מיתוס: כדי {result} צריך המון זמן. האמת — בסרטון' },
  // תועלת
  { m: 'תועלת', t: '3 צעדים כדי {result}. את השני כולם מפספסים' },
  { m: 'תועלת', t: "צ'קליסט: איך {result}. שמרו 📌" },
  { m: 'תועלת', t: 'רוצים {result}? שמרו לפני שזה נעלם' },
  { m: 'תועלת', t: 'תעשו את זה היום אם אתם רוצים {result}' },
  { m: 'תועלת', t: 'דרך פשוטה {result} — גם כשאין זמן בכלל' },
  { m: 'תועלת', t: 'שמרו כדי לא לשכוח: איך {result}' },
  // פרובוקציה
  { m: 'פרובוקציה', t: 'דעה לא פופולרית: {result} זה הרבה יותר פשוט ממה שמספרים לכם' },
  { m: 'פרובוקציה', t: 'די לחכות לרגע המושלם כדי {result}' },
  { m: 'פרובוקציה', t: 'אתם לא צריכים להתאמץ יותר כדי {result}. צריך משהו אחר' },
  { m: 'פרובוקציה', t: 'בזמן שאתם גוללים בפיד, הייתם יכולים {result}. ככה 👇' },
  // מילת קוד
  { m: 'מילת קוד', t: 'כתבו "{keyword}" בתגובות — ואשלח לכם איך {result}' },
  { m: 'מילת קוד', t: 'רוצים {magnet}? כתבו "{keyword}" 👇' },
  { m: 'מילת קוד', t: '{magnet} בחינם — המילה "{keyword}" בתגובות' },
];

export const CAPTION_FORMULAS = [
  `{hook}

שמרו כדי לא לאבד, ושלחו למי שצריך את זה.

👈 כתבו בתגובות "{keyword}" — ואשלח לכם {magnet} בהודעה פרטית.`,
  `{hook}

אני {expert}, וזו אחת השאלות שאני שומע/ת הכי הרבה. הכי חשוב — להתחיל בקטן ולא לנסות לעשות הכול בבת אחת.

💬 תגובה "{keyword}" — ו{magnet} אצלכם בפרטי.`,
  `מכירים את זה? {hook}

אם {pain} — אתם לא לבד. זה פתיר, ויותר מהר ממה שנדמה.

כתבו "{keyword}" — ואשלח לכם {magnet} 🎁`,
  `{hook}

בקצרה: כדי {result} צריך שיטה, לא מוטיבציה.
ריכזתי לכם הכול במקום אחד.

המילה "{keyword}" בתגובות — והכול יגיע אליכם לפרטי 📩`,
  `{audience}, זה בשבילכם 👇

{hook}

רוצים {magnet}? כתבו "{keyword}" — ואשלח בחינם.`,
];

export function fillTemplate(tpl, f) {
  const v = {
    expert: f.expert || 'מומחה/ית',
    audience: f.audience || 'חברים',
    result: f.result || 'להגיע לתוצאה',
    pain: f.pain || 'שום דבר לא עובד',
    keyword: f.keyword || 'רוצה',
    magnet: f.magnet || 'מדריך',
    hook: f.hook || '',
  };
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (v[k] !== undefined ? v[k] : `{${k}}`));
}

// אילו נוסחאות אפשר להשתמש בהן כשחלק מהשדות ריקים
function usable(t, f) {
  for (const k of ['keyword', 'magnet', 'audience', 'expert', 'pain', 'result']) {
    if (t.includes(`{${k}}`) && !f[k]) return false;
  }
  return true;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function generateHooks(fields, count = 20) {
  const list = shuffle(HOOK_FORMULAS.filter((h) => usable(h.t, fields)));
  return list.slice(0, count).map((h) => ({ mechanic: h.m, text: fillTemplate(h.t, fields) }));
}

export function generateCaption(fields, hook) {
  const ok = CAPTION_FORMULAS.filter((c) => usable(c, { ...fields, keyword: fields.keyword || 'x', magnet: fields.magnet || 'x' }));
  const tpl = ok[Math.floor(Math.random() * ok.length)] || CAPTION_FORMULAS[0];
  return fillTemplate(tpl, { ...fields, hook });
}
