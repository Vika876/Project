# ManyChat: проверка подписки → ссылка на SKILLDROP

Сайт сам подписку не проверяет (Instagram не даёт такой доступ сайтам).
Проверяет ManyChat, и только подписчикам отправляет секретную ссылку `…/skilldrop/?k=КОД`.
Без кода сайт показывает окно «подпишись и напиши SKILLDROP».

## Настройка (один раз)

1. manychat.com → войти через Instagram (аккаунт Business или Creator).
2. Automation → New Automation → Start from scratch.
3. Триггеры (можно оба):
   - **User comments on your Post or Reel** → выбрать рил → keyword `SKILLDROP`.
     Включить публичный ответ: «שלחתי לך בדיירקט 💌».
   - **User sends a message** → keyword `SKILLDROP` (для кнопки на сайте).
4. Первый шаг после триггера: **Condition → Is following your account** (Instagram: «Follows your account»).
   - **Да** → сообщение: «הנה המדריך והסקילים 👇» + кнопка «לפתוח» со ссылкой
     `https://АДРЕС-САЙТА/skilldrop/?k=КОД`.
   - **Нет** → сообщение: «כדי לקבל את המדריך צריך לעקוב אחריי 🙏 עקבו ולחצו על הכפתור»
     + кнопка «עקבתי ✓», которая ведёт обратно на шаг Condition (повторная проверка).
5. Set Live.

## Сменить код (если ссылка утекла)

```
node -e "console.log(require('crypto').createHash('sha256').update('НОВЫЙ_КОД').digest('hex'))"
```
Результат вставить в `config.js` → `accessHash`, новую ссылку — в ManyChat.
У тех, кто уже открыл сайт, доступ после смены кода закроется.
