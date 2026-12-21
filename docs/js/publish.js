// Публикация в Instagram через Zernio. Ключ хранится только в браузере покупателя;
// видео уходит в Zernio только когда человек сам нажимает «פרסום».
const API = 'https://zernio.com/api/v1';
const KEY_NAME = 'rh_zernio_key';

export const getKey = () => { try { return localStorage.getItem(KEY_NAME) || ''; } catch { return ''; } };
export const setKey = (k) => { try { k ? localStorage.setItem(KEY_NAME, k) : localStorage.removeItem(KEY_NAME); } catch { /* ignore */ } };

class ZError extends Error {}
async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const key = getKey();
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ZError('אין חיבור ל-Zernio. בדקו אינטרנט ונסו שוב.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  if (res.status === 401 || res.status === 403) throw new ZError('המפתח לא מתאים או שאין לו הרשאה. צרו מפתח חדש ב-Zernio (הרשאה מלאה).');
  if (res.status === 409) throw new ZError('כבר נשלח פוסט זהה לחשבון הזה ב-24 השעות האחרונות. עדיף הוק שונה בכל רילס.');
  if (!res.ok) throw new ZError((data && (data.error?.message || data.error || data.message)) || `שגיאה ${res.status}`);
  return data;
}

// חשבונות Instagram שמחוברים אצל המשתמש
export async function listInstagram() {
  const d = await call('/accounts');
  return (d.accounts || []).filter((a) => a.platform === 'instagram' && a.isActive !== false)
    .map((a) => ({ id: a._id, name: a.username || a.displayName || 'Instagram' }));
}

// קישור לחיבור חשבון Instagram חדש (נפתח בלשונית נפרדת, כדי לא לאבד את הרילסים)
export async function connectUrl() {
  let d = await call('/profiles');
  let p = (d.profiles || [])[0];
  if (!p) {
    d = await call('/profiles', { method: 'POST', body: { name: 'רילס חכם' } });
    p = d.profile;
  }
  const r = await call(`/connect/instagram?profileId=${encodeURIComponent(p._id)}&redirect_url=${encodeURIComponent(location.href.split('#')[0])}`);
  if (!r.authUrl) throw new ZError('Zernio לא החזיר קישור חיבור.');
  return r.authUrl;
}

// העלאה ופרסום: when = null → עכשיו, או Date → תזמון
// trial = true → רילס ניסיון (Trial) לאנשים שלא עוקבים, MANUAL: רק אתם מחליטים אם להראות לעוקבים
export async function publishReel({ accountId, blob, filename, caption, when, trial = false }) {
  const pre = await call('/media/presign', { method: 'POST', body: { filename, contentType: 'video/mp4', size: blob.size } });
  let up;
  try {
    up = await fetch(pre.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob });
  } catch {
    throw new ZError('ההעלאה נחסמה בדפדפן. נסו Chrome במחשב, או הורידו את הרילס ופרסמו ידנית.');
  }
  if (!up.ok) throw new ZError(`ההעלאה נכשלה (${up.status})`);
  const body = {
    content: caption,
    mediaItems: [{ type: 'video', url: pre.publicUrl }],
    platforms: [{
      platform: 'instagram',
      accountId,
      ...(trial ? { platformSpecificData: { trialParams: { graduationStrategy: 'MANUAL' } } } : {}),
    }],
  };
  if (when) {
    const p = (n) => String(n).padStart(2, '0');
    body.scheduledFor = `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())}T${p(when.getHours())}:${p(when.getMinutes())}:00`;
    body.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jerusalem';
  } else body.publishNow = true;
  const d = await call('/posts', { method: 'POST', body, headers: { 'Idempotency-Key': crypto.randomUUID() } });
  return d.post || d;
}
