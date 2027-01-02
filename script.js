/* MLBBDiamond.kg — язык RU/KY/EN + чат Tawk.to */
(function () {
  "use strict";

  /* ========== 1. TAWK.TO ==========
     ru — ваш текущий виджет.
     ky — вставьте сюда "PropertyID/WidgetID" второго виджета (кыргызского).
     Как создать: tawk.to → Administration → Chat Widget → добавить виджет,
     затем Widget Content → Language / Edit Content и впишите тексты на кыргызском.
     Пока ky пустой, на KY-версии загружается обычный (русский) виджет. */
  /* Чат Tawk.to: true — включён, false — выключен. */
  var TAWK_ENABLED = false;
  var TAWK = {
    ru: "6ab8154687c1a3344351dece/1k3fh67ko",
    ky: ""
  };

  /* ========== 2. ЯЗЫК ========== */
  /* не переводим: тексты людей (сообщения в чатах, отзывы) и помеченное data-notr */
  var NOTR = "[data-notr], .dkc-m.me, .oc-m, .lr-card blockquote, .lr-reply p";
  var lang = "ru", autoEn = false;
  try {
    var saved = localStorage.getItem("lang");
    if (saved === "ky" || saved === "en" || saved === "ru") lang = saved;
    else if (!/bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent)) {
      /* выбора ещё не было: браузер не на русском/кыргызском (и не на языках СНГ) — открываем на английском */
      var ls = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "ru"];
      if (!Array.prototype.some.call(ls, function (x) { return /^(ru|ky|kk|uz|tg|be|uk)/i.test(String(x)); })) { lang = "en"; autoEn = true; }
    }
  } catch (e) {}

  function tawkId(l) { return TAWK[l] || TAWK.ru; }
  var loadedTawkId = tawkId(lang);

  /* Позиция виджета: не перекрывает кнопки внизу экрана */
  window.Tawk_API = window.Tawk_API || {};
  window.Tawk_LoadStart = new Date();
  window.Tawk_API.customStyle = {
    visibility: {
      desktop: { position: "br", xOffset: 20, yOffset: 20 },
      mobile: { position: "br", xOffset: 10, yOffset: 80 }
    }
  };

  function loadTawk() {
    var s1 = document.createElement("script");
    var s0 = document.getElementsByTagName("script")[0];
    s1.async = true;
    s1.src = "https://embed.tawk.to/" + loadedTawkId;
    s1.charset = "UTF-8";
    s1.setAttribute("crossorigin", "*");
    s0.parentNode.insertBefore(s1, s0);
  }

  /* ========== 3. СЛОВАРЬ RU → KY ========== */
  var KY = {
    "🌙 Сейчас ночь (00:00–08:00 по Бишкеку). Алмазы придут утром.": "🌙 Азыр түн (Бишкек убактысы менен 00:00–08:00). Алмаздар эртең менен түшөт.",
    "✅ Доставлено": "✅ Жеткирилди",
    "⏳ Проверяем оплату — немного дольше обычного": "⏳ Төлөмдү текшерип жатабыз — адаттагыдан бир аз узагыраак",
    "🚫 Сервер 6xxx — российский. Для него выберите регион «🇷🇺 Россия» выше. В глобальном регионе такой сервер не принимается.": "🚫 6xxx сервери — орусиялык. Ал үчүн жогорудан «🇷🇺 Россия» регионун тандаңыз. Глобалдык регионго мындай сервер кабыл алынбайт.",
    "По QR в приложении банка": "QR аркылуу банк тиркемесинде төлөңүз",
    "Выберите банк, переведите сумму и приложите чек": "Банкты тандап, сумманы которуп, чекти тиркеңиз",
    ". После отправки чека алмазы придут через 1–5 минут.": ". Чек жөнөтүлгөндөн кийин алмаздар 1–5 мүнөттө түшөт.",
    "📎 Чек об оплате": "📎 Төлөм чеки",
    "💬 В комментарии к переводу укажите ID игрока:": "💬 Которуунун комментарийине оюнчунун ID'син жазыңыз:",
    "Чек (скриншот или фото)": "Чек (скриншот же сүрөт)",
    "Выберите банк, затем приложите чек": "Банкты тандаңыз, анан чекти тиркеңиз",
    "✅ Я оплатил — отправить заказ": "✅ Төлөдүм — буйрутманы жөнөтүү",
    "Отправить через WhatsApp": "WhatsApp аркылуу жөнөтүү",
    "Не получается приложить чек?": "Чекти тиркей албай жатасызбы?",
    "Приложите чек ниже и нажмите «Я оплатил»": "Чекти төмөндөн тиркеп, «Төлөдүм» баскычын басыңыз",
    "Главная": "Башкы бет",
    "Аккаунты": "Аккаунттар",
    "Нет в наличии": "Азыр жок",
    "⏳ Нет в наличии": "⏳ Азыр жок",
    "Свяжитесь с нами": "Биз менен байланышыңыз",
    "Пишите в любой мессенджер — ответим как можно скорее": "Каалаган мессенджерге жазыңыз — мүмкүн болушунча тез жооп беребиз",
    "🎮 Аккаунты": "🎮 Аккаунттар",
    "🎮 Аккаунты MLBB": "🎮 MLBB аккаунттары",
    "Готовые аккаунты Mobile Legends · реальные скриншоты": "Даяр Mobile Legends аккаунттары · чыныгы скриншоттор",
    "Пополнить": "Толуктоо",
    "Поддержка": "Колдоо",
    "История": "Тарых",
    "Онлайн": "Онлайн",
    "👤 Войти": "👤 Кирүү",
    "👤 Гость": "👤 Конок",
    "💎 Купить →": "💎 Сатып алуу →",
    "🏠 Главная": "🏠 Башкы бет",
    "💎 Пополнить": "💎 Толуктоо",
    "💬 Поддержка": "💬 Колдоо",
    "📜 История": "📜 Тарых",
    "Вход / Гость": "Кирүү / Конок",
    "Войти": "Кирүү",
    "Гость": "Конок",
    "Закрыть": "Жабуу",
    "Алмазы, UC и кристаллы за сомы · Оплата по QR через банки КР": "Алмаз, UC жана кристаллдар сом менен · КР банктары аркылуу QR менен төлөм",
    "💎 Пополнить игру": "💎 Оюнду толуктоо",
    "MLBB, PUBG, Free Fire и другие": "MLBB, PUBG, Free Fire жана башкалар",
    "⚠️ Неофициальный сервис. Не связан с разработчиками игр, все названия принадлежат их владельцам.": "⚠️ Расмий эмес сервис. Оюн иштеп чыгуучулары менен байланышы жок, бардык аталыштар ээлерине таандык.",
    "Неофициальный сервис пополнения игр в Кыргызстане: Mobile Legends, PUBG Mobile, Free Fire, Honor of Kings, Genshin Impact, Wuthering Waves": "Кыргызстандагы оюндарды толуктоо боюнча расмий эмес сервис: Mobile Legends, PUBG Mobile, Free Fire, Honor of Kings, Genshin Impact, Wuthering Waves",
    "© 2026 Diamond.kg · Не связан с разработчиками игр": "© 2026 Diamond.kg · Оюн иштеп чыгуучулары менен байланышы жок",
    "Что можно": "Эмнени толуктоого болот",
    "пополнить": "толуктоо",
    "Игры": "Оюндар",
    "⚡ Пополнение за 1–5 минут": "⚡ 1–5 минутта толуктоо",
    "🔒 Безопасно": "🔒 Коопсуз",
    "Пополнение": "Оюндарды",
    "игр": "толуктоо",
    "алмазов": "алмаздарын",
    "в Кыргызстане": "Кыргызстанда",
    "Пополнение игр в Кыргызстане.": "Кыргызстанда оюндарды толуктоо.",
    "Все игры": "Бардык оюндар",
  "Повторить заказ": "Буйрутманы кайталоо",
  "↻ Повторить заказ": "↻ Буйрутманы кайталоо",
    "Без пароля, только ID": "Сырсөзсүз, ID гана",
    "Оплата по QR": "QR аркылуу төлөм",
    "Выдача за 1–5 минут": "1–5 мүнөттө берилет",
    "Популярное": "Популярдуу",
    "Алмазы и Weekly Pass": "Алмаздар жана Weekly Pass",
    "Алмазы и подписки": "Алмаздар жана жазылуулар",
    "показать все": "баарын көрсөтүү",
    "Звёзды за сомы": "Сомго жылдыздар",
    "Подписка 3, 6, 12 месяцев": "3, 6, 12 айлык жазылуу",
    "Коды на Robux": "Robux коддору",
    "Алмазы": "Алмаздар",
    "Картой Google Play / App Store": "Google Play / App Store картасы менен",
    "Коды пополнения": "Толуктоо коддору",
    "Подписка Nitro": "Nitro жазылуусу",
    "Карты США": "АКШ карталары",
    "Коды VP, регион RU": "VP коддору, RU аймагы",
    "Все пакеты": "Бардык пакеттер",
    "Купить": "Сатып алуу",
    "Участвовать →": "Катышуу →",
    "Пополнить у нас": "Бизде толуктаңыз",
    "Пополнить →": "Толуктоо →",
    "Купить Stars →": "Stars сатып алуу →",
    "Оплата": "Төлөм",
    "Оплата по QR за 1–5 минут": "QR менен төлөм: 1–5 мүнөттө",
    "Как это работает →": "Бул кантип иштейт →",
    "Гифт-карты": "Белек карталары",
    "Подарочные карты и подписки": "Белек карталары жана жазылуулар",
    "Смотреть →": "Көрүү →",
    "Почему выбирают": "Эмне үчүн тандашат",
    "Только ID игрока": "Оюнчунун ID гана",
    "Банки Кыргызстана": "Кыргызстандын банктары",
    "Как это": "Бул кантип",
    "работает?": "иштейт?",
    "Выбираете игру": "Оюнду тандайсыз",
    "Указываете ID": "ID көрсөтөсүз",
    "Оплачиваете через QR": "QR аркылуу төлөйсүз",
    "Получаете валюту": "Валютаны аласыз",
    "Платите в сомах по QR из приложения своего банка.": "Банк тиркемеңиздеги QR аркылуу сом менен төлөйсүз.",
    "Как проходит оплата": "Төлөм кантип өтөт",
    "и любой банк КР": "жана КРдин ар кандай банкы",
    "Заказы принимаем и выдаём в любое время.": "Буйрутмаларды каалаган убакта кабыл алабыз жана беребиз.",
    "Частые": "Көп берилүүчү",
    "вопросы": "суроолор",
    "Как оформить заказ?": "Буйрутманы кантип расмийлештирүү керек?",
    "Нужен ли пароль от игрового аккаунта?": "Оюн аккаунтунун паролу керекпи?",
    "Сколько ждать зачисления?": "Эсепке түшкүчө канча күтүү керек?",
    "Какие способы оплаты доступны?": "Кандай төлөм ыкмалары бар?",
    "Можно ли пополнить аккаунт друга?": "Досумдун аккаунтун толуктасам болобу?",
    "Можно ли исправить неправильный ID после оплаты?": "Төлөмдөн кийин ката ID'ни оңдосо болобу?",
    "Оплата прошла, а статус не обновился. Что делать?": "Төлөм өттү, бирок статус жаңыланган жок. Эмне кылуу керек?",
    "Как получить Robux, Telegram Stars и Premium?": "Robux, Telegram Stars жана Premium кантип алса болот?",
    "Где посмотреть историю заказов?": "Буйрутмалар тарыхын кайдан көрсө болот?",
    "Вернёте ли вы деньги?": "Акчаны кайтарасыздарбы?",
    "Как запросить добавление новой игры?": "Жаңы оюн кошууну кантип суроо керек?",
    "Написать в WhatsApp": "WhatsApp'ка жазуу",
    "Написать в Telegram": "Telegram'га жазуу",
    "Помощь": "Жардам",
    "Гайды": "Колдонмолор",
    "Отзывы покупателей": "Сатып алуучулардын пикирлери",
    "История заказов": "Буйрутмалар тарыхы",
    "Telegram-поддержка": "Telegram колдоо",
    "Документы": "Документтер",
    "Публичная оферта": "Ачык оферта",
    "Политика конфиденциальности": "Купуялуулук саясаты",
    "Возврат": "Кайтарып берүү",
    "Выберите игру или сервис": "Оюнду же кызматты тандаңыз",
    "Все": "Баары",
    "Кристаллы": "Кристаллдар",
    "Токены": "Токендер",
    "Как пополнить": "Кантип толуктоо",
    "Звёзды": "Жылдыздар",
    "Подписка": "Жазылуу",
    "Не нашли свою игру?": "Оюнуңузду таппадыңызбы?",
    "Напишите в поддержку: подскажем и добавим в каталог.": "Колдоого жазыңыз: актап, каталогго кошобуз.",
    "Написать в поддержку": "Колдоого жазуу",
    "Данные и оплата": "Маалымат жана төлөм",
    "РЕГИОН": "АЙМАК",
    "Пассы": "Пасстар",
    "Выбрать": "Тандоо",
    "Только на 1-е пополнение": "Биринчи толуктоого гана",
    "Выберите пакет: окно данных откроется сразу.": "Пакетти тандаңыз: маалымат терезеси дароо ачылат.",
    "поддержку": "колдоого",
    "🔎 Проверить заказ по коду": "🔎 Буйрутманы код боюнча текшерүү",
    "Проверить": "Текшерүү",
    "Войдите через Google, чтобы видеть историю заказов.": "Буйрутмалар тарыхын көрүү үчүн Google аркылуу кириңиз.",
    "Войти через Google": "Google аркылуу кирүү",
    "Алмазы MLBB": "MLBB алмаздары",
    "Алмазы Free Fire": "Free Fire алмаздары",

    "Пополняй любимые игры": "Сүйүктүү оюндарыңызды",
    "за сомы": "сом менен толуктаңыз",
    "Быстро. Безопасно. 24/7": "Тез. Коопсуз. 24/7",
    "Пополнить сейчас": "Азыр толуктоо",
    "Как это работает": "Кантип иштейт",
    "Пополнение игр в Кыргызстане": "Кыргызстанда оюндарды толуктоо",
    "Популярные": "Популярдуу",
    "игры": "оюндар",
    "Только что": "Жаңы эле",
    "Выберите игру": "Оюнду тандаңыз",
    "Оплата в сомах по QR. Пополнение за 1–5 минут. Пароль от аккаунта не нужен.": "QR аркылуу сом менен төлөм. 1–5 мүнөттө толуктоо. Аккаунттун паролу керек эмес.",
    "Ещё игры и сервисы": "Дагы оюндар жана кызматтар",
    "UC и Prime": "UC жана Prime",
    "Ничего не нашли. Напишите в поддержку: подскажем и добавим игру в каталог.": "Эч нерсе табылган жок. Колдоого жазыңыз: оюнду каталогго кошуп беребиз.",
    "Найти игру или сервис": "Оюнду же кызматты издөө",

    "Остальные игры": "Башка оюндар",
    "Все игры →": "Бардык оюндар →",
    "Быстрое пополнение": "Тез толуктоо",
    "Безопасная покупка": "Коопсуз сатып алуу",
    "Приём заказов 24/7": "Буйрутма кабыл алуу 24/7",
    "Оплата в сомах": "Сом менен төлөө",
    "Не нашли нужную игру или пакет?": "Керектүү оюн же пакет табылган жокпу?",
    "Мы поможем!": "Биз жардам беребиз!",
    "MLBB Diamond Top Up · Оплата по QR через банки КР": "MLBB Diamond Top Up · КР банктары аркылуу QR менен төлөө",
    "💎 Купить алмазы": "💎 Алмаз сатып алуу",
    "⏱ Среднее время зачисления:": "⏱ Эсепке түшүүнүн орточо убактысы:",
    "1–5 минут": "1–5 мүнөт",
    "1-5 мин": "1-5 мүн",
    "Доставка": "Жеткирүү",
    "⚠️ Неофициальный сервис. Не связан с Moonton.": "⚠️ Расмий эмес сервис. Moonton менен байланышы жок.",
    "Доверие": "Ишеним",
    "Почему нам": "Эмне үчүн бизге",
    "доверяют": "ишенишет",
    "Успешные пополнения": "Ийгиликтүү толуктоолор",
    "Игроки из Бишкека, Оша, Чолпон-Аты.": "Бишкек, Ош, Чолпон-Атадан оюнчулар.",
    "24/7 без выходных": "Дем алышсыз 24/7",
    "Пополняйте в любое время.": "Каалаган убакта толуктаңыз.",
    "24/7 без выходных": "Дем алышсыз 24/7",
    "Заказы принимаем всегда, ночью зачисляем утром.": "Буйрутмаларды дайыма кабыл алабыз, түндө эртең менен толуктайбыз.",
    "Приём заказов": "Буйрутма кабыл алуу",
    "Заказы 24/7 · с 00:00 до 08:00 ответим утром": "Буйрутмалар 24/7 · 00:00дөн 08:00гө чейин эртең менен жооп беребиз",
    "🌙 С 00:00 до 08:00 (время Бишкека) заказы зачисляются утром. Оплатить можно в любое время.": "🌙 00:00дөн 08:00гө чейин (Бишкек убактысы) буйрутмалар эртең менен толукталат. Төлөөнү каалаган убакта жасасаңыз болот.",
    "Без пароля": "Сырсөзсүз",
    "Только ID игрока.": "Оюнчунун ID гана керек.",
    "Гарантия возврата": "Кайтарып берүү кепилдиги",
    "Вернём деньги при ошибке.": "Ката кетсе, акчаңызды кайтарабыз.",
    "Преимущества": "Артыкчылыктар",
    "Почему": "Эмне үчүн",
    "мы": "биз",
    "Быстрое зачисление": "Тез чегерүү",
    "Локальные платежи": "Жергиликтүү төлөмдөр",
    "Безопасно": "Коопсуз",
    "Не запрашиваем пароль": "Сырсөз сурабайбыз",
    "Процесс": "Процесс",
    "Как": "Кантип",
    "работает": "иштейт",
    "Введите ID": "ID киргизиңиз",
    "ID и сервер из профиля": "Профилден ID жана сервер",
    "Выберите пакет": "Пакет тандаңыз",
    "Любое количество алмазов": "Каалаган көлөмдөгү алмаз",
    "Оплатите": "Төлөңүз",
    "Mbank или O!Банк, отправьте чек в WhatsApp": "Mbank же O!Банк аркылуу төлөп, чекти WhatsApp'ка жөнөтүңүз",
    "Получите алмазы": "Алмаздарды алыңыз",
    "Через 1–5 минут": "1–5 мүнөттөн кийин",
    "Готов пополнить": "Алмаз толуктоого",
    "алмазы": "даярсызбы",
    "💎 Пополнить сейчас": "💎 Азыр толуктоо",
    "💎 Пополнить алмазы": "💎 Алмаз толуктоо",
    "Введите ID, выберите пакет. Зачисление за 1–5 минут.": "ID киргизип, пакет тандаңыз. 1–5 мүнөттө эсепке түшөт.",
    "Данные игрока": "Оюнчунун маалыматы",
    "ID ИГРОКА": "ОЮНЧУНУН ID",
    "🌍 Глобальный": "🌍 Глобал",
    "🇵🇭 Филиппины": "🇵🇭 Филиппин",
    "📖 Как найти ID?": "📖 ID'ди кайдан табам?",
    "Профиль → ваш ID (123456789) и сервер в скобках (1234)": "Профиль → сиздин ID (123456789) жана кашаадагы сервер (1234)",
    "ВЫБРАННЫЙ ПАКЕТ": "ТАНДАЛГАН ПАКЕТ",
    "Перейти к оплате →": "Төлөмгө өтүү →",
    "💳 Оплата заказа": "💳 Буйрутмага төлөө",
    "Выберите банк, переведите сумму и отправьте чек в WhatsApp": "Банкты тандап, сумманы которуп, чекти WhatsApp'ка жөнөтүңүз",
    "📋 Ваш заказ": "📋 Сиздин буйрутма",
    "Mobile Legends — Алмазы": "Mobile Legends — Алмаздар",
    "ID игрока": "Оюнчунун ID",
    "Итого": "Жыйынтык",
    "📋 Инструкция": "📋 Нускама",
    "Выберите способ оплаты (Mbank или O!Банк)": "Төлөм ыкмасын тандаңыз (Mbank же O!Банк)",
    "Переведите": "Которуңуз",
    "сумму": "сумма",
    "на номер": "→ номер:",
    "Сделайте скриншот чека": "Чектин скриншотун тартыңыз",
    "Нажмите кнопку ниже — откроется WhatsApp с готовым сообщением": "Төмөнкү баскычты басыңыз — WhatsApp даяр билдирүү менен ачылат",
    "Прикрепите чек и отправьте": "Чекти тиркеп, жөнөтүңүз",
    "🏦 Выберите банк для перевода": "🏦 Которуу үчүн банкты тандаңыз",
    "📱 Ваш телефон для связи": "📱 Байланыш үчүн телефонуңуз",
    "Номер телефона (WhatsApp)": "Телефон номери (WhatsApp)",
    "Выберите банк": "Банкты тандаңыз",
    "Выберите банк, затем нажмите отправить": "Банкты тандаңыз, анан жөнөтүү баскычын басыңыз",
    "📲 Отправить заказ в WhatsApp": "📲 Буйрутманы WhatsApp'ка жөнөтүү",
    "Заказ отправлен!": "Буйрутма жөнөтүлдү!",
    "Заказ отправлен! Откройте WhatsApp и прикрепите чек.": "Буйрутма жөнөтүлдү! WhatsApp'ты ачып, чекти тиркеңиз.",
    "Алмазы придут через 1–5 минут после получения чека": "Чек алынгандан кийин алмаздар 1–5 мүнөттө түшөт",
    ". После отправки чека в WhatsApp алмазы придут через 1–5 минут.": ". Чек WhatsApp'ка жөнөтүлгөндөн кийин алмаздар 1–5 мүнөттө түшөт.",
    "📲 Написать в WhatsApp": "📲 WhatsApp'ка жазуу",
    "Новый заказ": "Жаңы буйрутма",
    "Отвечаем за 1–5 минут 24/7": "1–5 мүнөттө жооп беребиз, 24/7",
    "Написать": "Жазуу",
    "Как найти ID?": "ID'ди кайдан табам?",
    "Профиль → ваш ID (123456789) и сервер в скобках (1234).": "Профиль → сиздин ID (123456789) жана кашаадагы сервер (1234).",
    "Что после оплаты?": "Төлөмдөн кийин эмне болот?",
    "Отправьте скриншот чека и ID в WhatsApp / Telegram.": "Чектин скриншотун жана ID'ди WhatsApp / Telegram'га жөнөтүңүз.",
    "Сколько ждать?": "Канча күтөм?",
    "1–5 минут после получения чека.": "Чек алынгандан кийин 1–5 мүнөт.",
    "📋 История заказов": "📋 Буйрутмалар тарыхы",
    "Нет заказов. Пополните алмазы!": "Буйрутма жок. Алмаз толуктаңыз!",
    "Войдите, чтобы видеть историю": "Тарыхты көрүү үчүн кириңиз",
    "Ожидает чека": "Чек күтүлүүдө",
    "Только первое пополнение": "Биринчи толуктоого гана",
    "Объявления аккаунтов MLBB": "MLBB аккаунттарынын жарнамалары",
    "Продажа, обмен, покупка — канал WhatsApp": "Сатуу, алмашуу, сатып алуу — WhatsApp каналы",
    "Перейти →": "Өтүү →",
    "Неофициальный сервис пополнения алмазов Mobile Legends в Кыргызстане": "Кыргызстандагы Mobile Legends алмаздарын толуктоонун расмий эмес сервиси",
    "© 2026 MLBBDiamond.kg · Не связан с Moonton": "© 2026 MLBBDiamond.kg · Moonton менен байланышы жок",
    /* атрибуты */
    "Ваше имя": "Атыңыз",
    "Закрыть рекламу": "Жарнаманы жабуу",
    /* alert() */
    "Ошибка: нет данных заказа": "Ката: буйрутма маалыматы жок",
    "Введите ваш номер телефона для связи": "Байланыш үчүн телефон номериңизди киргизиңиз",
    "Введите имя": "Атыңызды киргизиңиз"
  };

  /* Фразы с подстановкой (числа, название банка) */
  var RULES = [
    [/(\d+)\s+алмазов/g, "$1 алмаз"],
    [/^от (\d+) сом$/, "$1 сомдон"],
    [/(\d+) мин назад/g, "$1 мүн. мурун"],
    [/(\d+) ч назад/g, "$1 саат мурун"],
    [/✅ Выбран (.+?)\. Переведите сумму/, "✅ $1 тандалды. Сумманы"]
  ];

  /* Английский: словарь в /i18n-en.js (грузится только для EN) */
  var EN = null, enFrag = null, enCache = new Map(), CYR = /[А-Яа-яЁё]/;
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function prepEn() {
    EN = window.DK_I18N_EN || null;
    if (!EN) return;
    /* запасной вариант для склеенных строк: заменяем известные куски (от 6 символов, длинные первыми) */
    var keys = Object.keys(EN.d).filter(function (k) { return k.length >= 6 && CYR.test(k); }).sort(function (a, b) { return b.length - a.length; });
    enFrag = keys.length ? new RegExp(keys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|"), "g") : null;
  }
  function loadEn(cb) {
    if (EN) return cb();
    if (window.DK_I18N_EN) { prepEn(); return cb(); }
    var s = document.getElementById("dkEnDict");
    if (!s) { s = document.createElement("script"); s.id = "dkEnDict"; s.src = "/i18n-en.js?v=14"; document.head.appendChild(s); }
    s.addEventListener("load", function () { prepEn(); cb(); });
    s.addEventListener("error", function () { cb(); });
  }
  function trEn(core) {
    if (enCache.has(core)) return enCache.get(core);
    var out = hasOwn(EN.d, core) ? EN.d[core] : null;
    if (out === null) {
      out = core;
      for (var i = 0; i < EN.p.length; i++) {
        var pm = core.match(EN.p[i][0]);
        if (pm) { out = EN.p[i][1].replace("$1", trEn(pm[1])); break; }
      }
      for (var j = 0; j < EN.r.length; j++) out = out.replace(EN.r[j][0], EN.r[j][1]);
      if (CYR.test(out) && hasOwn(EN.d, out)) out = EN.d[out];
      if (CYR.test(out) && enFrag) out = out.replace(enFrag, function (f) { return EN.d[f]; });
    }
    if (enCache.size > 5000) enCache.clear();
    enCache.set(core, out);
    return out;
  }
  function tr(str) {
    var m = str.match(/^(\s*)([\s\S]*?)(\s*)$/);
    var core = m[2];
    if (!core || !CYR.test(core)) return str;
    if (lang === "en") return EN ? m[1] + trEn(core) + m[3] : str;
    var out = hasOwn(KY, core) ? KY[core] : core;
    if (out === core) {
      for (var i = 0; i < RULES.length; i++) out = out.replace(RULES[i][0], RULES[i][1]);
    }
    return m[1] + out + m[3];
  }

  /* ========== 4. ПЕРЕВОД СТРАНИЦЫ ========== */
  var store = new WeakMap();
  var observer = null;
  var scheduled = false;

  function eachTextNode(fn) {
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!p) return NodeFilter.FILTER_REJECT;
        var tag = p.nodeName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "CANVAS") return NodeFilter.FILTER_REJECT;
        if (p.closest && p.closest(NOTR)) return NodeFilter.FILTER_REJECT;
        return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var n;
    while ((n = w.nextNode())) fn(n);
  }

  function eachAttr(fn) {
    var els = document.querySelectorAll("[placeholder],[aria-label],[title]");
    for (var i = 0; i < els.length; i++) {
      ["placeholder", "aria-label", "title"].forEach(function (a) {
        if (els[i].hasAttribute(a)) fn(els[i], a);
      });
    }
  }

  /* документы: на английском ведём на /en/... */
  var DOCS = { "/terms/": "/en/terms/", "/refund/": "/en/refund/", "/privacy/": "/en/privacy/", "/delivery/": "/en/delivery/" };
  var origTitle = null, setTitle = null;
  function apply() {
    if (observer) observer.disconnect();
    var on = lang === "ky" || (lang === "en" && !!EN);
    document.documentElement.lang = on ? lang : "ru";
    eachTextNode(function (n) {
      var cur = n.nodeValue, rec = store.get(n);
      var orig = rec && cur === rec.t ? rec.o : cur;
      if (rec && cur === rec.t && rec.l === lang && on) return;
      var t = on ? tr(orig) : orig;
      if (t !== orig) { store.set(n, { o: orig, t: t, l: lang }); if (cur !== t) n.nodeValue = t; }
      else if (rec) { store.delete(n); if (cur !== orig) n.nodeValue = orig; }
    });
    eachAttr(function (el, a) {
      var key = "data-ru-" + a;
      var orig = el.hasAttribute(key) ? el.getAttribute(key) : el.getAttribute(a);
      var t = on ? tr(orig) : orig;
      if (t !== orig) { el.setAttribute(key, orig); el.setAttribute(a, t); }
      else if (el.hasAttribute(key)) { el.setAttribute(a, orig); el.removeAttribute(key); }
    });
    if (document.title !== setTitle) origTitle = document.title; /* сайт сам сменил заголовок */
    var tt = on ? tr(origTitle) : origTitle;
    if (tt !== document.title) document.title = tt;
    setTitle = document.title;
    var links = document.querySelectorAll("a[href]");
    for (var i = 0; i < links.length; i++) {
      var el = links[i], ru = el.getAttribute("data-ru-href"), h = ru || el.getAttribute("href");
      if (!hasOwn(DOCS, h)) continue;
      if (lang === "en") { if (!ru) el.setAttribute("data-ru-href", h); el.setAttribute("href", DOCS[h]); }
      else if (ru) { el.setAttribute("href", ru); el.removeAttribute("data-ru-href"); }
    }
    document.documentElement.classList.remove("i18n-wait");
    if (observer) observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* Переводим и то, что сайт рисует динамически (пакеты, заказы, подсказки) */
  function startObserver() {
    observer = new MutationObserver(function () {
      if (lang === "ru" || scheduled) return;
      scheduled = true;
      requestAnimationFrame(function () { scheduled = false; apply(); });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* alert() на выбранном языке */
  var nativeAlert = window.alert;
  window.alert = function (msg) {
    nativeAlert.call(window, lang !== "ru" ? tr(String(msg)) : msg);
  };
  var nativeConfirm = window.confirm;
  window.confirm = function (msg) { return nativeConfirm.call(window, lang !== "ru" ? tr(String(msg)) : msg); };

  /* ========== 5. ПЕРЕКЛЮЧАТЕЛЬ RU / KY ========== */
  function markButtons() {
    var btns = document.querySelectorAll(".lang-toggle button");
    for (var i = 0; i < btns.length; i++) {
      var code = btns[i].textContent.trim().toLowerCase();
      btns[i].classList.toggle("active", code === lang);
    }
  }

  function setLang(l) {
    if (l === lang) return;
    lang = l;
    try { localStorage.setItem("lang", l); } catch (e) {}
    autoEn = false; { var h = document.getElementById("dkRuHint"); if (h) h.remove(); }
    markButtons();
    if (l === "en") loadEn(apply); else apply();
    /* Если для языка задан отдельный виджет Tawk — перезагружаем страницу */
    if (tawkId(l) !== loadedTawkId) location.reload();
  }

  function initToggle() {
    /* на телефоне .nav-links скрыт, поэтому добавляем переключатель в мобильное меню */
    var mm = document.getElementById("mobileMenu");
    if (mm && !mm.querySelector(".lang-toggle")) {
      var box = document.createElement("div");
      box.className = "lang-toggle";
      box.style.margin = "12px 16px";
      box.innerHTML = "<button>RU</button><button>KY</button><button>EN</button>";
      mm.appendChild(box);
    }
    var btns = document.querySelectorAll(".lang-toggle button");
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener("click", function (e) {
        e.stopPropagation();
        var c = this.textContent.trim().toLowerCase();
        setLang(c === "ky" || c === "en" ? c : "ru");
      });
    }
    markButtons();
  }

  /* английский включился сам (браузер не на русском): один раз предлагаем русский */
  function ruHint() {
    if (!autoEn || lang !== "en" || document.getElementById("dkRuHint")) return;
    var b = document.createElement("div");
    b.id = "dkRuHint"; b.setAttribute("data-notr", ""); b.setAttribute("role", "region"); b.setAttribute("aria-label", "Русская версия");
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:84px;z-index:9999;max-width:420px;margin:0 auto;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:#101828;color:#fff;font:600 14px/1.3 Nunito,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)";
    b.innerHTML = '<span style="flex:1">Сайт есть на русском языке</span><button type="button" data-a="ru" style="border:0;border-radius:10px;padding:8px 12px;background:#2E6BFF;color:#fff;font:700 13px Nunito,system-ui,sans-serif;cursor:pointer">RU</button><button type="button" data-a="x" aria-label="Закрыть" style="border:0;background:none;color:#fff;font-size:18px;cursor:pointer;padding:4px 6px">✕</button>';
    b.addEventListener("click", function (e) {
      var a = e.target && e.target.getAttribute("data-a");
      if (!a) return;
      b.remove(); autoEn = false;
      if (a === "ru") setLang("ru"); else { try { localStorage.setItem("lang", "en"); } catch (er) {} }
    });
    document.body.appendChild(b);
  }

  function init() {
    initToggle();
    startObserver();
    if (lang === "ky") apply();
    else if (lang === "en") { loadEn(apply); ruHint(); setTimeout(function () { document.documentElement.classList.remove("i18n-wait"); }, 3000); }
    if (TAWK_ENABLED) loadTawk();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
