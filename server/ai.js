// ИИ-агенты на Claude. Работают, только если задан ANTHROPIC_API_KEY.
// Без ключа кабинет использует встроенные формулы (public/js/hooklib.js)
// и даёт скопировать готовый промпт для своей подписки Claude / ChatGPT.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { config } from './config.js';
import { one, run } from './db.js';

export const HOOKS_SYSTEM_PROMPT = `את/ה תסריטאי/ת של רילסים ויראליים לאינסטגרם בעברית.
המשימה: לכתוב הוקים קצרים — טקסט שמונח על גבי סרטון רקע (קטעים מהחיים, בלי "ראש מדבר").

כללים להוק:
- 4–12 מילים, נקרא תוך 2–3 שניות, עד 2 שורות במסך הטלפון.
- רעיון אחד. בלי האשטגים. אימוג'י אחד לכל היותר, ורק אם הוא מחזק את המסר.
- להישען על מנגנונים מוכחים: סקרנות ופער מידע, זיהוי הכאב, פנייה ישירה לקהל, טעות/איסור, תועלת קונקרטית ושמירה, פרובוקציה קלה, מילת קוד בתגובות.
- לכתוב בשפה של הקהל, עברית מדוברת וטבעית, בלי שפה מליצית ובלי הבטחות ריקות ("תרוויחו מיליון").
- ההוק חייב להיות נכון למומחה ולא להבטיח משהו שהוא לא נותן.
- לפנות לקהל בלשון רבים (אתם) אלא אם נאמר אחרת.
- כל ההוקים בתשובה שונים זה מזה במנגנון ובניסוח.
- לכתוב בעברית בלבד.`;

export const CAPTIONS_SYSTEM_PROMPT = `את/ה קופירייטר/ית שכותב/ת כיתובים (קפשנים) שיווקיים לרילסים באינסטגרם בעברית.
הכיתוב ממשיך את המחשבה של ההוק, נותן תובנה אחת מועילה ונגמר בקריאה לפעולה.

כללים לכיתוב:
- 300–600 תווים, פסקאות קצרות, 1–3 אימוג'ים.
- השורה הראשונה מושכת ומפתחת את ההוק, ולא חוזרת עליו מילה במילה.
- אם יש מילת קוד — קריאה לפעולה: לכתוב אותה בתגובות כדי לקבל את החומר שהובטח.
- בלי האשטגים, בלי מילים מיותרות ובלי הבטחות שהמומחה לא יכול לקיים.
- לכתוב בעברית בלבד, בלשון רבים (אתם) אלא אם נאמר אחרת.`;

function brief(f) {
  const lines = [
    f.expert && `מי הכותב/ת: ${f.expert}`,
    f.audience && `קהל היעד: ${f.audience}`,
    f.result && `מה הקהל רוצה להשיג: ${f.result}`,
    f.pain && `הכאב של הקהל: ${f.pain}`,
    f.keyword && `מילת קוד לתגובות: ${f.keyword}`,
    f.magnet && `מה נשלח למי שכותב את מילת הקוד: ${f.magnet}`,
    f.notes && `מידע נוסף: ${f.notes}`,
    f.examples && `הוקים שראיתי ואהבתי — כתבו במבנה ובסגנון דומים, מותאמים לנישה שלי, בלי להעתיק אותם:\n${f.examples}`,
  ].filter(Boolean);
  return lines.join('\n');
}

// טקסט שהמשתמש יכול להעתיק ל-Claude / ChatGPT שלו
export function copyablePrompt(kind, fields, count = 30) {
  if (kind === 'captions') {
    return `${CAPTIONS_SYSTEM_PROMPT}\n\n${brief(fields)}\n\nכתבו כיתוב אחד לכל הוק ברשימה, באותו סדר. לפני כל כיתוב כתבו בשורה נפרדת את המספר שלו בפורמט #1, #2 וכן הלאה. בלי הקדמה ובלי סיכום.\n\n${(fields.hooks || []).map((h, i) => `${i + 1}. ${h}`).join('\n')}`;
  }
  return `${HOOKS_SYSTEM_PROMPT}\n\n${brief(fields)}\n\nכתבו ${count} הוקים. הציגו כרשימה, כל הוק בשורה חדשה, בלי מספור, בלי כותרות ובלי הסברים — רק את ההוקים.`;
}

let client = null;
function getClient() {
  if (!client) client = new Anthropic();
  return client;
}

function takeQuota(userId) {
  const day = new Date().toISOString().slice(0, 10);
  const row = one('SELECT count FROM ai_usage WHERE user_id = ? AND day = ?', userId, day);
  if (row && row.count >= config.ai.dailyLimitPerUser) {
    const err = new Error(`נגמרה מכסת יצירות ה-AI להיום (${config.ai.dailyLimitPerUser}). אפשר להשתמש בנוסחאות המובנות או בפרומפט למנוי שלכם.`);
    err.status = 429;
    throw err;
  }
  run(
    `INSERT INTO ai_usage (user_id, day, count) VALUES (?, ?, 1)
     ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1`,
    userId, day
  );
}

async function ask(system, user, schema) {
  // fallbacks: "default" — если модель откажет по классификатору безопасности,
  // API сам повторит запрос на рекомендованной резервной модели.
  const response = await getClient().beta.messages.create({
    model: config.ai.model,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: zodOutputFormat(schema) },
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') {
    const err = new Error('ה-AI סירב לבקשה. נסו לנסח את הנושא אחרת.');
    err.status = 422;
    throw err;
  }
  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return schema.parse(JSON.parse(text));
}

const HooksSchema = z.object({ hooks: z.array(z.string()) });
const CaptionsSchema = z.object({ captions: z.array(z.string()) });

export async function aiHooks(userId, fields, count) {
  takeQuota(userId);
  const n = Math.min(Math.max(Number(count) || 20, 1), 50);
  const out = await ask(HOOKS_SYSTEM_PROMPT, `${brief(fields)}\n\nכתבו ${n} הוקים.`, HooksSchema);
  return out.hooks.map((s) => s.trim()).filter(Boolean).slice(0, n);
}

export async function aiCaptions(userId, fields, hooks) {
  takeQuota(userId);
  const list = hooks.slice(0, 30);
  const out = await ask(
    CAPTIONS_SYSTEM_PROMPT,
    `${brief(fields)}\n\nכתבו כיתוב אחד לכל הוק, באותו סדר (${list.length}):\n${list.map((h, i) => `${i + 1}. ${h}`).join('\n')}`,
    CaptionsSchema
  );
  return out.captions.slice(0, list.length);
}
