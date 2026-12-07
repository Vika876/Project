// ===== Настройки сайта (меняются здесь, без сервера) =====
export const SITE = {
  brand: 'רילס חכם',
  // Цены в шекелях. До promoEndsAt действует promoPrice (и идёт таймер), потом — price.
  price: 247,
  promoPrice: 147,
  promoEndsAt: '2026-12-08T23:59:59+02:00', // дата окончания акции (время Израиля); '' — без акции
  currency: '₪',
  // Ссылки на оплату Grow: по акции и по обычной цене (включится сама после акции)
  paymentLink: 'https://vikadub.gumroad.com/l/reels-hacham',
  paymentLinkAfterPromo: '',
  // Куда писать клиентам (WhatsApp / Telegram / e-mail), необязательно
  supportContact: 'mailto:vikijob8@gmail.com',
  // Защита студии: вход только по ключу лицензии Gumroad (в товаре включить «Generate a unique license key per sale»)
  licenseGate: false, // ВРЕМЕННО выключено: включить после галочки «Generate a unique license key per sale» в Gumroad
  gumroadProductId: 'YpLaCBsYLO82lShmn7w2dw==',
  maxDevices: 3, // на скольких устройствах/браузерах можно активировать один ключ
  author: 'ויקטוריה פרידמן · vikijob8@gmail.com',
  // Сколько дней «хранить» — в версии без сервера ролики живут в браузере до перезагрузки страницы
};

export function currentPrice() {
  const end = SITE.promoEndsAt ? new Date(SITE.promoEndsAt).getTime() : 0;
  const promo = Boolean(end && Date.now() < end && SITE.promoPrice && SITE.promoPrice < SITE.price);
  return {
    current: promo ? SITE.promoPrice : SITE.price,
    old: promo ? SITE.price : 0,
    promoEndsAt: promo ? SITE.promoEndsAt : '',
    link: !promo && SITE.paymentLinkAfterPromo ? SITE.paymentLinkAfterPromo : SITE.paymentLink,
  };
}
