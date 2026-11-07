// Рендер текстового хука (иврит, RTL) в прозрачный PNG 1080×1920.
// Одна и та же функция рисует превью в кабинете и картинку, которую сервер накладывает на видео.

export const W = 1080;
export const H = 1920;

export const FONTS = {
  heebo: { family: 'Heebo', weight: 800, label: 'Heebo' },
  rubik: { family: 'Rubik', weight: 700, label: 'Rubik' },
  secular: { family: 'Secular One', weight: 400, label: 'Secular One' },
  varela: { family: 'Varela Round', weight: 400, label: 'Varela Round (מעוגל)' },
};

export const STYLES = {
  white: { label: 'רקע לבן', box: '#ffffff', color: '#111111' },
  black: { label: 'רקע שחור', box: 'rgba(12,18,22,0.92)', color: '#ffffff' },
  mint: { label: 'רקע מנטה', box: '#c9ead9', color: '#10262c' },
  yellow: { label: 'רקע צהוב', box: '#ffe45c', color: '#111111' },
  outline: { label: 'בלי רקע, עם קו מתאר', box: null, color: '#ffffff', stroke: '#000000' },
};

export const DEFAULT_STYLE = { style: 'white', font: 'heebo', size: 'm', position: 'top' };

const SIZES = { s: 56, m: 68, l: 82, xl: 98 };
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji"';

export async function ensureFonts() {
  if (!document.fonts) return;
  await Promise.all(
    Object.values(FONTS).map((f) => document.fonts.load(`${f.weight} 60px "${f.family}"`, 'שלום').catch(() => {}))
  );
}

function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth || !line) line = test;
      else {
        lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Рисует хук на canvas (по умолчанию 1080×1920, прозрачный фон). */
export function drawOverlay(canvas, text, opts = {}) {
  const o = { ...DEFAULT_STYLE, ...opts };
  // style: 'custom' — свой стиль из раздела «השראה»: цвета, обводка, позиция и размер
  const st = o.style === 'custom'
    ? { box: o.box || null, color: o.color || '#ffffff', stroke: o.stroke ? (o.strokeColor || '#000000') : null }
    : STYLES[o.style] || STYLES.white;
  const font = FONTS[o.font] || FONTS.heebo;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);

  let size = Number(o.sizePx) || SIZES[o.size] || SIZES.m;
  const maxWidth = W * 0.8;
  let lines;
  // если текст слишком длинный — уменьшаем шрифт, чтобы влезло максимум 7 строк
  for (;;) {
    ctx.font = `${font.weight} ${size}px "${font.family}", "Heebo", ${EMOJI}, sans-serif`;
    lines = wrap(ctx, text, maxWidth);
    if (lines.length <= 7 || size <= 34) break;
    size -= 4;
  }

  const lineH = Math.round(size * 1.32);
  const padX = Math.round(size * 0.42);
  const blockH = lines.length * lineH;
  // безопасные зоны Reels: сверху ~ 250px, снизу ~ 420px под интерфейс Instagram
  let top;
  if (typeof o.posY === 'number') top = Math.min(Math.max(o.posY * H - blockH / 2, 220), H - 420 - blockH);
  else if (o.position === 'center') top = (H - blockH) / 2;
  else if (o.position === 'bottom') top = H - 470 - blockH;
  else top = 300;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  // עברית: כיוון מימין לשמאל, כדי שסימני פיסוק ואימוג'י יעמדו במקום הנכון
  ctx.direction = /[\u0590-\u05FF]/.test(text) ? 'rtl' : 'ltr';
  const cx = W / 2;

  const widths = lines.map((l) => ctx.measureText(l).width);

  if (st.box) {
    ctx.fillStyle = st.box;
    lines.forEach((l, i) => {
      const w = widths[i] + padX * 2;
      const x = cx - w / 2;
      const y = top + i * lineH - 2;
      roundRect(ctx, x, y, w, lineH + 4, Math.round(size * (typeof o.radius === 'number' ? o.radius : 0.28)));
      ctx.fill();
    });
  }

  lines.forEach((l, i) => {
    const y = top + i * lineH + lineH / 2 + 2;
    if (st.stroke) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.round(size * 0.16);
      ctx.strokeStyle = st.stroke;
      ctx.strokeText(l, cx, y);
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 12;
    }
    ctx.fillStyle = st.color;
    ctx.fillText(l, cx, y);
    ctx.shadowBlur = 0;
  });
  return canvas;
}

export function overlayBlob(text, opts) {
  const c = drawOverlay(document.createElement('canvas'), text, opts);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}
