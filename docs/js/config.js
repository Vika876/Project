// ===== Настройки сайта (меняются здесь, без сервера) =====
export const SITE = {
  brand: 'רילס חכם',
  // Цена в шекелях. Акцию включают так: promoPrice < price и promoEndsAt с датой окончания.
  price: 147,
  promoPrice: 0,
  promoEndsAt: '', // без акции и таймера
  currency: '₪',
  // Ссылки на оплату Grow: по акции и по обычной цене (включится сама после акции)
  paymentLink: 'https://vikadub.gumroad.com/l/reels-hacham',
  paymentLinkAfterPromo: '',
  // Куда писать клиентам (WhatsApp / Telegram / e-mail), необязательно
  supportContact: 'mailto:vikijob8@gmail.com',
  // Оплата через Grow + Make: адрес вебхука «checkout» (создаёт ссылку на оплату Grow).
  // Пока пусто — кнопка «купить» ведёт на paymentLink выше.
  checkoutUrl: 'https://hook.eu2.make.com/zajuktt990mhctrt9vfc9alps0d49ocy',
  // Адрес вебхука «verify» в Make: проверяет ключ покупателя. Заполнить, затем включить licenseGate.
  verifyUrl: 'https://hook.eu2.make.com/woqxtydp5zqefxyd363uf1i1hoze8clp',
  // Защита студии: вход только по личному ключу. ВКЛЮЧАТЬ только когда заполнен verifyUrl
  // (или в Gumroad включена галочка «Generate a unique license key per sale»).
  licenseGate: true,
  gumroadProductId: 'YpLaCBsYLO82lShmn7w2dw==', // старый вариант проверки, если verifyUrl пуст
  recheckDays: 3, // как часто перепроверять ключ (после возврата денег доступ закроется)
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
    link: SITE.checkoutUrl ? 'checkout.html' : !promo && SITE.paymentLinkAfterPromo ? SITE.paymentLinkAfterPromo : SITE.paymentLink,
  };
}
