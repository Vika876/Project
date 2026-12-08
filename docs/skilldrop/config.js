// ===== SKILLDROP: настройки мини-сайта (меняются здесь) =====
export const DROP = {
  brand: 'רילס חכם',
  author: 'ויקטוריה פרידמן',
  // Ник в Instagram без @. На него подписываются, ему пишут SKILLDROP.
  instagram: 'YOUR_INSTAGRAM',
  keyword: 'SKILLDROP',

  // Доступ: сайт открывается по ссылке ...?k=КОД, которую ManyChat шлёт в директ
  // только подписчикам. Здесь хранится не сам код, а его SHA-256 (код в исходнике не виден).
  // Новый код: node -e "console.log(require('crypto').createHash('sha256').update('НОВЫЙ_КОД').digest('hex'))"
  accessHash: 'aa3123076e09696f1a7ab19b6600eb110f83f1e943fa3d5bbc6564c428f394a7',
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
