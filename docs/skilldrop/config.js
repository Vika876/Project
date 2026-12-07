// ===== SKILLDROP: настройки мини-сайта (меняются здесь) =====
export const DROP = {
  brand: 'רילס חכם',
  author: 'ויקטוריה פרידמן',
  instagram: '', // например 'https://www.instagram.com/your_account/'

  // Куда отправлять почту. URL веб-приложения Google Apps Script (см. google-apps-script.gs).
  // Пусто — почта не отправляется, доступ открывается сразу (удобно для проверки).
  emailEndpoint: '',

  // Ссылка на политику конфиденциальности
  privacyUrl: '../privacy.html',
};

// Шесть скилов. ZIP кладём в docs/skilldrop/skills/<id>.zip
export const SKILLS = [
  {
    id: 'zack-d-films',
    title: 'הסבר תלת־ממדי “מה קורה אם…”',
    prompt: 'Use my zack-d-films skill: [מה קורה אם קרצייה נשארת עליך יומיים?]',
  },
  {
    id: 'minimal-graphics',
    title: 'צורות פשוטות, נקודות שזזות',
    prompt: 'Use my minimal-graphics skill: [כמה מהחיים שלך אתה ישן]',
  },
  {
    id: 'stick-figure',
    title: 'איש מקלות משחק את זה',
    prompt: 'Use my stick-figure skill: [למה האצבעות מתקמטות במים?]',
  },
  {
    id: 'breakdown',
    title: 'מוצר או תמונה — מפורק לחלקים',
    prompt: 'Use my breakdown skill: [מה יש בתוך סוללה ניידת? או צרפו תמונה: מה יש בתוך זה?]',
  },
  {
    id: 'map-route',
    title: 'שני מקומות, מפה תלת־ממדית אחת',
    prompt: 'Use my map-route skill: [מהכותל המערבי למגדל דוד]',
  },
  {
    id: 'graph',
    title: 'הוסיפו את המספרים שלכם אחרי השורה',
    prompt: 'Use my graph skill: [הלייקים שלי השבוע]',
  },
];
