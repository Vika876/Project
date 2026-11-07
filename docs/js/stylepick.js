// Определение стиля текста по скриншоту: пользователь обводит текст рамкой,
// мы находим цвет плашки, цвет текста, обводку, положение и примерный размер шрифта.

const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const toHex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

/**
 * @param {CanvasImageSource} img исходная картинка
 * @param {{x:number,y:number,w:number,h:number}} rect рамка в пикселях картинки
 * @param {{width:number,height:number}} size размеры картинки
 */
export function analyzeRegion(img, rect, size) {
  const scale = Math.min(1, 240 / Math.max(rect.w, 1));
  const cw = Math.max(1, Math.round(rect.w * scale));
  const ch = Math.max(1, Math.round(rect.h * scale));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, cw, ch);
  const data = ctx.getImageData(0, 0, cw, ch).data;

  // грубое квантование цветов и подсчёт частот
  const buckets = new Map();
  const total = cw * ch;
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++;
    b.r += data[i];
    b.g += data[i + 1];
    b.b += data[i + 2];
    buckets.set(key, b);
  }
  const clusters = [];
  for (const b of [...buckets.values()].sort((x, y) => y.n - x.n)) {
    const col = [b.r / b.n, b.g / b.n, b.b / b.n];
    const near = clusters.find((c2) => dist(c2.col, col) < 60);
    if (near) {
      const n = near.n + b.n;
      near.col = near.col.map((v, i) => (v * near.n + col[i] * b.n) / n);
      near.n = n;
    } else clusters.push({ col, n: b.n });
    if (clusters.length > 12) break;
  }
  clusters.sort((a, b) => b.n - a.n);
  const main = clusters[0];
  const second = clusters.find((c2) => dist(c2.col, main.col) > 90) || { col: lum(main.col) > 128 ? [17, 17, 17] : [255, 255, 255], n: 0 };

  const style = { style: 'custom' };
  if (main.n / total >= 0.42) {
    // ровная плашка за текстом
    style.box = toHex(main.col);
    style.color = toHex(second.col);
    style.stroke = false;
  } else {
    // текст прямо поверх видео: берём самый светлый (или самый тёмный) заметный цвет
    const light = clusters.filter((c2) => lum(c2.col) > 200 && c2.n / total > 0.04).sort((a, b) => b.n - a.n)[0];
    const dark = clusters.filter((c2) => lum(c2.col) < 50 && c2.n / total > 0.04)[0];
    style.box = null;
    style.color = toHex(light ? light.col : second.col);
    style.stroke = Boolean(light && dark);
    style.strokeColor = dark ? toHex(dark.col) : '#000000';
  }

  // число строк: полосы строк, где есть пиксели цвета текста
  const textCol = hexToRgb(style.color);
  let lines = 0;
  let inLine = false;
  for (let y = 0; y < ch; y++) {
    let hits = 0;
    for (let x = 0; x < cw; x++) {
      const i = (y * cw + x) * 4;
      if (dist([data[i], data[i + 1], data[i + 2]], textCol) < 70) hits++;
    }
    const on = hits / cw > 0.02;
    if (on && !inLine) lines++;
    inLine = on;
  }
  lines = Math.min(Math.max(lines, 1), 6);

  const k = 1920 / size.height; // переводим в масштаб ролика 1080×1920
  const lineH = (rect.h * k) / lines;
  style.sizePx = Math.round(Math.min(Math.max(lineH / 1.32, 36), 110));
  style.posY = Math.min(Math.max((rect.y + rect.h / 2) / size.height, 0.1), 0.9);
  style.lines = lines;
  return style;
}

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [255, 255, 255];
}
