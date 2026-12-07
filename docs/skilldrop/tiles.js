// Мини-анимации (SVG + CSS) для каждого скила. Используются на сайте и в промо-видео.
export const TILES = {
  'zack-d-films': `
<svg viewBox="0 0 200 200" class="t t-zack" aria-hidden="true">
  <defs><radialGradient id="zg" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#f3d9c4"/><stop offset="1" stop-color="#b0705a"/></radialGradient></defs>
  <ellipse cx="100" cy="150" rx="70" ry="16" fill="#000" opacity=".12"/>
  <path d="M30 140 Q100 95 170 140 L170 160 Q100 120 30 160Z" fill="url(#zg)"/>
  <g class="z-tick"><ellipse cx="100" cy="112" rx="18" ry="14" fill="#5b3a29"/><circle cx="100" cy="98" r="6" fill="#3a2418"/>
  <g stroke="#3a2418" stroke-width="3" stroke-linecap="round"><path d="M84 106l-12-6M84 114l-14 0M84 120l-12 6M116 106l12-6M116 114l14 0M116 120l12 6"/></g></g>
  <text x="100" y="40" text-anchor="middle" class="z-clock">48h</text>
</svg>`,
  'minimal-graphics': `
<svg viewBox="0 0 200 200" class="t t-min" aria-hidden="true">
  ${Array.from({ length: 49 }, (_, i) => `<circle cx="${34 + (i % 7) * 22}" cy="${34 + Math.floor(i / 7) * 22}" r="7" style="--i:${i}" class="${i < 16 ? 'on' : ''}"/>`).join('')}
</svg>`,
  'stick-figure': `
<svg viewBox="0 0 200 200" class="t t-stick" aria-hidden="true" fill="none" stroke="#0a0a0a" stroke-width="5" stroke-linecap="round">
  <rect x="20" y="140" width="160" height="34" rx="10" fill="#cfe8ff" stroke="none"/>
  <circle cx="100" cy="52" r="16"/><path d="M100 68v46M100 114l-18 30M100 114l18 30"/>
  <path class="s-arm" d="M100 80l-26 26"/><path d="M100 80l26 26"/>
  <g class="s-wave" stroke="#4aa3ff" stroke-width="3"><path d="M40 156q10-8 20 0t20 0t20 0t20 0t20 0t20 0"/></g>
</svg>`,
  breakdown: `
<svg viewBox="0 0 200 200" class="t t-break" aria-hidden="true">
  <g class="b-a"><rect x="62" y="40" width="76" height="26" rx="8" fill="#0a0a0a"/></g>
  <g class="b-b"><rect x="62" y="74" width="76" height="22" rx="4" fill="#d8f54a" stroke="#0a0a0a" stroke-width="3"/></g>
  <g class="b-c"><rect x="62" y="104" width="76" height="22" rx="4" fill="#9be7ff" stroke="#0a0a0a" stroke-width="3"/></g>
  <g class="b-d"><rect x="62" y="134" width="76" height="26" rx="8" fill="#0a0a0a"/></g>
</svg>`,
  'map-route': `
<svg viewBox="0 0 200 200" class="t t-map" aria-hidden="true">
  <rect x="16" y="16" width="168" height="168" rx="18" fill="#eef3e6"/>
  <path d="M16 120h168M70 16v168M130 16v168M16 60h168" stroke="#fff" stroke-width="9"/>
  <path class="m-route" d="M40 160 L70 120 L130 120 L130 60 L160 40" fill="none" stroke="#ff4d4d" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="40" cy="160" r="9" fill="#0a0a0a"/><circle cx="160" cy="40" r="9" fill="#ff4d4d"/>
</svg>`,
  graph: `
<svg viewBox="0 0 200 200" class="t t-graph" aria-hidden="true">
  <path d="M28 170h150" stroke="#0a0a0a" stroke-width="4"/>
  ${[40, 70, 55, 95, 80, 120, 140].map((h, i) => `<rect x="${34 + i * 20}" y="${170 - h}" width="14" height="${h}" rx="3" style="--i:${i}"/>`).join('')}
</svg>`,
};
