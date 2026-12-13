#!/usr/bin/env python3
"""Генерирует SEO-страницы игр (/<slug>/index.html), sitemap.xml. Цены берутся из index.html.
Запуск после изменения цен:  python3 tools/gen_seo_pages.py"""
import re, json, os, html, datetime
TODAY = datetime.date.today().isoformat()
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
games_data = json.loads(re.search(r'const gamesData = (\{.*?\});\n', src, re.S).group(1))
# MLBB Global: из packagesData.global
gl = re.search(r'global: \[(.*?)\n  \],', src, re.S).group(1)
mlbb = []
for m in re.finditer(r"\{type:'(diamond|pass)'(?:, name:'([^']+)')?(?:, diam:(\d+), bonus:(\d+))?, price:(\d+)", gl):
    t, name, d, b, price = m.groups()
    mlbb.append(dict(name=name, amt=int(d) if d else None, bonus=int(b) if b else 0, price=int(price)))
BASE = 'https://diamond.kg'
SLUG = {'mlbb': 'mobile-legends-almazy', 'pubg': 'pubg-mobile-uc', 'freefire': 'free-fire-almazy',
        'hok': 'honor-of-kings-tokeny', 'genshin': 'genshin-impact-kristally', 'wuwa': 'wuthering-waves-lunite',
        'hsr': 'honkai-star-rail-oneiric-shard', 'zzz': 'zenless-zone-zero-monochrome', 'bloodstrike': 'blood-strike-bc',
        'tgstars': 'telegram-stars-kyrgyzstan', 'tgpremium': 'telegram-premium-kyrgyzstan', 'roblox': 'roblox-robux-kyrgyzstan',
        'mchess': 'magic-chess-go-go-almazy',
        'deltaforce': 'delta-force-delta-coins',
        'marvel': 'marvel-rivals-lattices',
        'arena': 'arena-breakout-bonds',
        'standoff2': 'standoff-2-gold-kyrgyzstan',
        'whiteout': 'whiteout-survival-frost-stars',
        'lords': 'lords-mobile-almazy',
        'identityv': 'identity-v-echoes',
        'steam': 'steam-gift-card-kyrgyzstan',
        'discord': 'discord-nitro-kyrgyzstan',
        'netflix': 'netflix-gift-card-kyrgyzstan',
        'psn': 'playstation-gift-card-kyrgyzstan',
        'gplay': 'google-play-gift-card-kyrgyzstan',
        'nintendo': 'nintendo-eshop-kyrgyzstan',
        'valorant': 'valorant-vp-kyrgyzstan',
        'fortnite': 'fortnite-gift-card-kyrgyzstan',
        'apple_us': 'app-store-itunes-us-kyrgyzstan',
        'apple_tr': 'app-store-itunes-turkey-kyrgyzstan',
        'apple_ru': 'app-store-itunes-russia-kyrgyzstan'}
G = {
 'mlbb': dict(name='Mobile Legends: Bang Bang', short='MLBB', unit='алмазов', cur='алмазы', icon='💎',
   h1='Пополнение алмазов Mobile Legends (Мобайл Легендс, MLBB) в Кыргызстане',
   title='Донат МЛББ (Mobile Legends) в Кыргызстане: алмазы от {min} сом по ID | Diamond.kg',
   desc='Донат Mobile Legends: Bang Bang (МЛББ) в Кыргызстане: алмазы по ID. Оплата по QR через банки КР, зачисление за 1–5 минут, без пароля от аккаунта. Цены от {min} сом.',
   kw='алмазы mlbb, пополнение mlbb кыргызстан, купить алмазы mobile legends бишкек, алмазы mlbb mbank, алмазы mlbb обанк, weekly diamond pass',
   idinfo='ID игрока и Zone ID (сервер) — в профиле игры: ваш ID и число в скобках рядом с ним.',
   needs='ID игрока и Zone ID', extra='Доступны регионы Global и Россия, Weekly Diamond Pass, Twilight Pass и Elite Pack.',
   dev='Moonton', fresh='Дополнительно: Weekly Diamond Pass, Weekly и Monthly Elite Pack, Twilight Pass.'),
 'pubg': dict(name='PUBG Mobile', short='PUBG Mobile', unit='UC', cur='UC', icon='🔫',
   h1='Пополнение UC PUBG Mobile (ПУБГ Мобайл) в Кыргызстане',
   title='Донат ПАБГ (PUBG Mobile) в Кыргызстане: UC от {min} сом по ID | Diamond.kg',
   desc='Донат PUBG Mobile в Кыргызстане: UC по ID, оплата по QR через банки КР, пополнение по ID за 1–5 минут, без пароля. Prime, Elite Pass и UC от {min} сом.',
   kw='uc pubg mobile кыргызстан, пополнение uc pubg mbank, купить uc pubg бишкек, uc pubg обанк, pubg mobile uc по id, elite pass pubg',
   idinfo='Откройте PUBG Mobile, нажмите на аватар — там указан ID персонажа (только цифры).',
   needs='ID персонажа', extra='Есть Prime и Elite Pass.', dev='Krafton / Tencent', fresh=''),
 'freefire': dict(name='Free Fire', short='Free Fire', unit='алмазов', cur='алмазы', icon='🔥',
   h1='Пополнение алмазов Free Fire (Фри Фаер) в Кыргызстане',
   title='Донат ФФ (Free Fire) в Кыргызстане: алмазы от {min} сом по ID | Diamond.kg',
   desc='Донат Free Fire (ФФ, Фри Фаер) в Кыргызстане: алмазы по ID игрока, оплата по QR через банки КР, зачисление за 1–5 минут. Недельная и месячная подписки, пакеты от {min} сом.',
   kw='алмазы free fire кыргызстан, пополнение free fire mbank, купить алмазы фри фаер бишкек, free fire обанк, подписка free fire',
   idinfo='В Free Fire нажмите на аватар в левом верхнем углу — ID игрока указан под ником.',
   needs='ID игрока', extra='Есть недельная и месячная подписки (Membership).', dev='Garena', fresh=''),
 'hok': dict(name='Honor of Kings', short='Honor of Kings', unit='токенов', cur='токены', icon='👑',
   h1='Пополнение токенов Honor of Kings в Кыргызстане',
   title='Купить токены Honor of Kings в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение токенов Honor of Kings в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут, без пароля от аккаунта.',
   kw='honor of kings токены кыргызстан, пополнение honor of kings mbank, honor of kings tokens, купить токены hok бишкек, weekly card honor of kings',
   idinfo='Откройте профиль в Honor of Kings — ID игрока указан рядом с ником.',
   needs='ID игрока', extra='Есть Weekly Card.', dev='Tencent (TiMi Studio)', fresh=''),
 'genshin': dict(name='Genshin Impact', short='Genshin Impact', unit='кристаллов', cur='кристаллы', icon='✨',
   h1='Пополнение Genesis Crystals Genshin Impact (Геншин Импакт) в Кыргызстане',
   title='Купить кристаллы Genshin Impact в Кыргызстане от {min} сом | Банки КР',
   desc='Genesis Crystals и Благословение полой луны (Welkin Moon) для Genshin Impact в Кыргызстане. Оплата по QR через банки КР, пополнение по UID без пароля.',
   kw='genshin impact кристаллы кыргызстан, пополнение genshin impact mbank, genesis crystals купить, welkin moon купить бишкек, геншин донат кыргызстан',
   idinfo='UID (9 цифр) указан внизу справа в главном меню и в меню Паймон. Выберите свой сервер: America, Asia, Europe или TW, HK, MO.',
   needs='UID и сервер', extra='Есть Благословение полой луны (Welkin Moon).', dev='HoYoverse', fresh=''),
 'wuwa': dict(name='Wuthering Waves', short='Wuthering Waves', unit='Lunite', cur='Lunite', icon='🌊',
   h1='Пополнение Lunite Wuthering Waves (WuWa) в Кыргызстане',
   title='Купить Lunite Wuthering Waves (WuWa) в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Lunite и Lunite Subscription для Wuthering Waves (WuWa) в Кыргызстане. Оплата по QR через банки КР, пополнение по UID без пароля.',
   kw='wuthering waves lunite кыргызстан, wuwa донат кыргызстан, пополнение wuthering waves mbank, lunite купить бишкек, lunite subscription',
   idinfo='UID (9 цифр) указан в меню в разделе профиля. Выберите свой сервер: Asia, America, Europe, SEA или TW, HK, MO.',
   needs='UID и сервер', extra='Есть Lunite Subscription (месячная подписка).', dev='Kuro Games', fresh=''),
 'hsr': dict(name='Honkai: Star Rail', short='Star Rail', unit='Oneiric Shard', cur='Oneiric Shard', icon='🚂',
   h1='Пополнение Oneiric Shard Honkai: Star Rail (Хонкай Стар Рейл) в Кыргызстане',
   title='Купить Oneiric Shard Honkai: Star Rail в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Oneiric Shard и Express Supply Pass для Honkai: Star Rail в Кыргызстане. Оплата по QR через банки КР, пополнение по UID без пароля.',
   kw='honkai star rail кыргызстан, хонкай стар рейл донат, oneiric shard купить, express supply pass купить, пополнение star rail mbank, star rail донат бишкек',
   idinfo='UID (9 цифр) указан в меню игры (Настройки) внизу справа. Выберите свой сервер: America, Asia, Europe или TW, HK, MO.',
   needs='UID и сервер', extra='Есть Express Supply Pass.', dev='HoYoverse', fresh=''),
 'zzz': dict(name='Zenless Zone Zero', short='Zenless Zone Zero', unit='Monochrome', cur='Monochrome', icon='📺',
   h1='Пополнение Monochrome Zenless Zone Zero (ZZZ) в Кыргызстане',
   title='Купить Monochrome Zenless Zone Zero (ZZZ) в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Monochrome и Inter-Knot Membership для Zenless Zone Zero (ZZZ) в Кыргызстане. Оплата по QR через банки КР, пополнение по UID без пароля.',
   kw='zenless zone zero кыргызстан, zzz донат, monochrome купить, inter-knot membership купить, пополнение zzz mbank, зензлесс зон зиро донат',
   idinfo='UID указан в меню игры (Настройки). Выберите свой сервер: America, Asia, Europe или TW, HK, MO.',
   needs='UID и сервер', extra='Есть Inter-Knot Membership.', dev='HoYoverse', fresh=''),
 'bloodstrike': dict(name='Blood Strike', short='Blood Strike', unit='BC', cur='BC', icon='🎯',
   h1='Пополнение BC Blood Strike (Блад Страйк) в Кыргызстане',
   title='Купить BC Blood Strike в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение BC и пассов Blood Strike в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут, без пароля от аккаунта.',
   kw='blood strike кыргызстан, блад страйк донат, blood strike bc купить, пополнение blood strike mbank, strike pass blood strike, блад страйк бишкек',
   idinfo='Откройте профиль в Blood Strike: ID игрока указан рядом с ником (только цифры).',
   needs='ID игрока', extra='Есть Level Up Pass и Strike Pass.', dev='NetEase', fresh=''),
 'tgstars': dict(name='Telegram Stars', short='Telegram Stars', unit='звёзд', cur='звёзды', icon='⭐', cta='Купить', 
   h1='Купить Telegram Stars (звёзды Телеграм) в Кыргызстане',
   title='Купить Telegram Stars (звёзды Телеграм) в Кыргызстане от {min} сом | Diamond.kg',
   desc='Купить Telegram Stars (звёзды Телеграм, Телеграм Старс) в Кыргызстане за сомы: от {min} сом, любое количество от 50 до 10 000. Оплата по QR через банки КР, звёзды приходят на ваш @username.',
   kw='telegram stars кыргызстан, купить звезды телеграм, telegram stars mbank, звёзды телеграм бишкек, телеграм старс купить за сомы',
   idinfo='Ваш @username — в Telegram: Настройки → Имя пользователя.',
   needs='Telegram @username', extra='Звёзды отправляются на ваш @username автоматически.', dev='Telegram', fresh='',
   howto='Введите свой @username, выберите количество звёзд и оплатите. После проверки оплаты звёзды придут на ваш аккаунт Telegram.',
   h2price='Цены на Telegram Stars в сомах'),
 'tgpremium': dict(name='Telegram Premium', short='Telegram Premium', unit='мес.', cur='подписки', icon='✈️', cta='Купить',
   h1='Купить Telegram Premium в Кыргызстане за сомы',
   title='Купить Telegram Premium в Кыргызстане от {min} сом | Банки КР',
   desc='Telegram Premium на 3, 6 и 12 месяцев в Кыргызстане: оплата по QR через банки КР, подписка подключается прямо на ваш @username, без кодов и паролей.',
   kw='telegram premium кыргызстан, купить телеграм премиум, telegram premium mbank, телеграм премиум бишкек, подписка telegram premium за сомы',
   idinfo='Ваш @username — в Telegram: Настройки → Имя пользователя.',
   needs='Telegram @username', extra='Подписка на 3, 6 или 12 месяцев подключается на ваш @username автоматически.', dev='Telegram', fresh='',
   howto='Введите свой @username, выберите срок и оплатите. После проверки оплаты Premium подключится к вашему аккаунту Telegram.',
   h2price='Цены на Telegram Premium в сомах'),
 'roblox': dict(name='Roblox Gift Card', short='Roblox Gift Card', unit='Robux', cur='Robux', icon='🧱', code=True, cta='Купить', noid=True,
   h1='Купить Robux Roblox (Роблокс) в Кыргызстане за сомы',
   title='Купить Robux Roblox в Кыргызстане от {min} сом | Банки КР',
   desc='Robux для Roblox в Кыргызстане: оплата по QR через банки КР, вы получаете код и активируете его на roblox.com/redeem. Без пароля от аккаунта.',
   kw='robux кыргызстан, купить робуксы бишкек, roblox robux mbank, роблокс донат кыргызстан, roblox gift card за сомы, робуксы за сомы',
   idinfo='Вводить ничего не нужно: вы получите код и активируете его на roblox.com/redeem.',
   needs='ничего, кроме оплаты', extra='Покупка идёт кодом: после оплаты вы получаете код и активируете его на своём аккаунте Roblox.', dev='Roblox Corporation', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его на roblox.com/redeem — Robux придут на ваш аккаунт.',
   h2price='Цены на Robux в сомах'),
 'mchess': dict(name='Magic Chess Go Go', short='Magic Chess Go Go', unit='алмазов', cur='алмазы', icon='♟️',
   h1='Пополнение алмазов Magic Chess Go Go в Кыргызстане',
   title='Купить алмазы Magic Chess Go Go в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение алмазов Magic Chess: Go Go в Кыргызстане по ID игрока и Server ID. Оплата по QR через банки КР, зачисление за 1–5 минут, без пароля.',
   kw='алмазы magic chess go go, magic chess кыргызстан, пополнение magic chess, мэджик чесс алмазы бишкек',
   idinfo='ID игрока и Server ID указаны в профиле игры: число в скобках рядом с ID — это Server ID.',
   needs='ID игрока и Server ID', extra='Вводятся в два отдельных поля.', dev='Moonton', fresh=''),
 'deltaforce': dict(name='Delta Force', short='Delta Force', unit='Delta Coins', cur='Delta Coins', icon='🎖️',
   h1='Пополнение Delta Coins Delta Force в Кыргызстане',
   title='Купить Delta Coins Delta Force в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Delta Coins в Delta Force в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут, без пароля от аккаунта.',
   kw='delta force кыргызстан, delta coins купить, пополнение delta force, дельта форс донат бишкек',
   idinfo='Откройте профиль (аватар) в Delta Force — ID игрока указан рядом с ником.',
   needs='ID игрока', extra='Есть боевые пропуска и наборы.', dev='Team Jade (Tencent)', fresh=''),
 'marvel': dict(name='Marvel Rivals', short='Marvel Rivals', unit='Lattices', cur='Lattices', icon='🦸',
   h1='Пополнение Lattices Marvel Rivals в Кыргызстане',
   title='Купить Lattices Marvel Rivals в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Lattices в Marvel Rivals в Кыргызстане по UID: оплата по QR через банки КР, зачисление за 1–5 минут, без пароля от аккаунта.',
   kw='marvel rivals кыргызстан, lattices купить, пополнение marvel rivals, марвел райвалс донат',
   idinfo='Откройте профиль в Marvel Rivals — ID игрока (UID) указан рядом с ником. Только цифры.',
   needs='UID игрока', extra='Lattices — внутриигровая валюта для скинов и пропусков.', dev='NetEase Games', fresh=''),
 'arena': dict(name='Arena Breakout', short='Arena Breakout', unit='Bonds', cur='Bonds', icon='🎒',
   h1='Пополнение Bonds Arena Breakout в Кыргызстане',
   title='Купить Bonds Arena Breakout в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Bonds в Arena Breakout (мобильная версия) в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут.',
   kw='arena breakout кыргызстан, bonds arena breakout, пополнение arena breakout, арена брейкаут донат',
   idinfo='Откройте профиль в Arena Breakout — ID игрока указан рядом с ником. Версия для мобильных.',
   needs='ID игрока', extra='Есть наборы и пропуска.', dev='Morefun Studios (Tencent)', fresh=''),
 'standoff2': dict(name='Standoff 2', short='Standoff 2', unit='Gold', cur='Gold', icon='🔫',
   h1='Пополнение Gold Standoff 2 в Кыргызстане',
   title='Купить Gold Standoff 2 в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Gold в Standoff 2 в Кыргызстане по UID: оплата по QR через банки КР, доставка 15–30 минут, без пароля.',
   kw='standoff 2 кыргызстан, стендофф 2 gold купить, голда стендофф 2, пополнение standoff 2',
   idinfo='Нажмите на свой ник в Standoff 2 — UID указан в профиле. Только цифры.',
   needs='UID игрока', extra='Пакеты от 100 до 3000 Gold. Доставка 15–30 минут.', dev='Axlebolt', fresh=''),
 'whiteout': dict(name='Whiteout Survival', short='Whiteout Survival', unit='Frost Stars', cur='Frost Stars', icon='❄️',
   h1='Пополнение Frost Stars Whiteout Survival в Кыргызстане',
   title='Купить Frost Stars Whiteout Survival в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Frost Stars в Whiteout Survival в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут, без пароля.',
   kw='whiteout survival кыргызстан, frost stars купить, пополнение whiteout survival, вайтаут сурвайвал донат',
   idinfo='Нажмите на аватар в Whiteout Survival — ID игрока указан в профиле. Только цифры.',
   needs='ID игрока', extra='Пакеты от 99 до 9999 Frost Stars.', dev='Century Games', fresh=''),
 'lords': dict(name='Lords Mobile', short='Lords Mobile', unit='алмазов', cur='алмазы', icon='🏰',
   h1='Пополнение алмазов Lords Mobile в Кыргызстане',
   title='Купить алмазы Lords Mobile в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение алмазов Lords Mobile в Кыргызстане по ID игрока: оплата по QR через банки КР, зачисление за 1–5 минут. Weekly и Monthly Diamond Pass.',
   kw='lords mobile кыргызстан, алмазы lords mobile, пополнение lords mobile, лордс мобайл донат, diamond pass',
   idinfo='Откройте профиль в Lords Mobile (аватар) — ID игрока указан там. Только цифры.',
   needs='ID игрока', extra='Есть Weekly и Monthly Diamond Pass.', dev='IGG', fresh=''),
 'identityv': dict(name='Identity V', short='Identity V', unit='Echoes', cur='Echoes', icon='🎭',
   h1='Пополнение Echoes Identity V в Кыргызстане',
   title='Купить Echoes Identity V в Кыргызстане от {min} сом | Банки КР',
   desc='Пополнение Echoes в Identity V в Кыргызстане по ID игрока и серверу (Asia или NA and EU): оплата по QR через банки КР, без пароля.',
   kw='identity v кыргызстан, echoes identity v, пополнение identity v, идентити ви донат',
   idinfo='Откройте профиль в Identity V — ID игрока указан там. Выберите свой сервер: Asia или NA and EU.',
   needs='ID игрока и сервер', extra='Есть наборы Inspirations, Clues и Memory Sphere.', dev='NetEase Games', fresh=''),
 'steam': dict(name='Steam Gift Card', short='Steam Gift Card', unit='', cur='Steam Gift Card', icon='🎮', code=True, cta='Купить', noid=True,
   h1='Купить Steam Gift Card (пополнение кошелька Steam) в Кыргызстане за сомы',
   title='Купить Steam Gift Card в Кыргызстане от {min} сом | Банки КР',
   desc='Steam Gift Card (регион СНГ) в Кыргызстане: оплата по QR через банки КР, вы получаете код FazerCards и активируете его на странице FazerCards. Номиналы $5–$100.',
   kw='steam gift card кыргызстан, пополнить steam бишкек, купить карту steam, стим кошелек за сомы, steam карта пополнения',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта региона СНГ: код зачисляет сумму на кошелёк Steam, на неё покупают игры, дополнения и предметы. Это не стандартный 15-значный ключ Steam Wallet, а код FazerCards: для перепродажи на платформах, где принимают только стандартные коды Steam, он не подходит.', dev='Valve', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Это код FazerCards, а не стандартный ключ Steam Wallet. Активируйте его на reseller.fazercards.com/ru/redeem: введите логин Steam и код, сумма зачислится на кошелёк Steam.',
   h2price='Цены на Steam Gift Card в сомах'),
 'discord': dict(name='Discord Nitro', short='Discord Nitro', unit='', cur='Nitro', icon='💬', code=True, cta='Купить', noid=True,
   h1='Купить Discord Nitro в Кыргызстане за сомы',
   title='Купить Discord Nitro в Кыргызстане от {min} сом | Банки КР',
   desc='Discord Nitro и Nitro Basic в Кыргызстане: оплата по QR через банки КР, вы получаете ссылку и активируете подписку на своём аккаунте. Без пароля.',
   kw='discord nitro кыргызстан, купить нитро дискорд, discord nitro за сомы, nitro basic бишкек',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Подписка Nitro Basic или Nitro на 1 месяц, Nitro на 12 месяцев: после оплаты вы получаете ссылку для активации.', dev='Discord Inc.', fresh='',
   howto='После проверки оплаты на странице заказа появится ссылка. Откройте её, войдите в свой Discord и подтвердите активацию подписки.',
   h2price='Цены на Discord Nitro в сомах'),
 'netflix': dict(name='Netflix Gift Card (США)', short='Netflix Gift Card', unit='', cur='Netflix Gift Card', icon='🎬', code=True, cta='Купить', noid=True,
   h1='Купить Netflix Gift Card (США) в Кыргызстане за сомы',
   title='Купить Netflix Gift Card в Кыргызстане от {min} сом | Банки КР',
   desc='Netflix Gift Card региона США в Кыргызстане: оплата по QR через банки КР, вы получаете код и активируете его на netflix.com/redeem.',
   kw='netflix gift card кыргызстан, купить netflix бишкек, подписка netflix за сомы, нетфликс карта пополнения',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта региона США пополняет баланс аккаунта Netflix и оплачивает подписку.', dev='Netflix, Inc.', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его на netflix.com/redeem.',
   h2price='Цены на Netflix Gift Card в сомах'),
 'psn': dict(name='PlayStation Gift Card (США)', short='PlayStation Gift Card', unit='', cur='PlayStation Gift Card', icon='🕹️', code=True, cta='Купить', noid=True,
   h1='Купить PlayStation Gift Card (США) в Кыргызстане за сомы',
   title='Купить PlayStation Gift Card в Кыргызстане от {min} сом | Банки КР',
   desc='PlayStation Store Gift Card региона США в Кыргызстане: оплата по QR через банки КР, вы получаете код для PS4 и PS5. Без пароля от аккаунта.',
   kw='playstation gift card кыргызстан, psn карта бишкек, пополнить ps store, купить карту playstation за сомы, пс5 пополнение',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит только для аккаунта PlayStation Store региона США и пополняет его кошелёк.', dev='Sony Interactive Entertainment', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Активируйте его в PlayStation Store: Погасить код.',
   h2price='Цены на PlayStation Gift Card в сомах'),
 'gplay': dict(name='Google Play Gift Card (США)', short='Google Play Gift Card', unit='', cur='Google Play Gift Card', icon='▶️', code=True, cta='Купить', noid=True,
   h1='Купить Google Play Gift Card (США) в Кыргызстане за сомы',
   title='Купить Google Play Gift Card в Кыргызстане от {min} сом | Банки КР',
   desc='Google Play Gift Card региона США в Кыргызстане: оплата по QR через банки КР, вы получаете код и пополняете баланс Google Play.',
   kw='google play gift card кыргызстан, пополнить google play бишкек, гугл плей карта за сомы, купить карту google play',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит для аккаунта Google Play региона США и пополняет баланс для покупок в магазине.', dev='Google LLC', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его в Google Play: Платежи и подписки → Активировать код.',
   h2price='Цены на Google Play Gift Card в сомах'),
 'nintendo': dict(name='Nintendo eShop Card (США)', short='Nintendo eShop Card', unit='', cur='Nintendo eShop Card', icon='🍄', code=True, cta='Купить', noid=True,
   h1='Купить Nintendo eShop Card (США) в Кыргызстане за сомы',
   title='Купить Nintendo eShop Card в Кыргызстане от {min} сом | Банки КР',
   desc='Nintendo eShop Card региона США в Кыргызстане: оплата по QR через банки КР, вы получаете код для Nintendo Switch. Без пароля от аккаунта.',
   kw='nintendo eshop кыргызстан, карта nintendo switch бишкек, пополнить nintendo eshop, купить карту нинтендо за сомы',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит для аккаунта Nintendo eShop региона США и пополняет баланс для покупки игр на Switch.', dev='Nintendo Co., Ltd.', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его в Nintendo eShop: Ввести код.',
   h2price='Цены на Nintendo eShop Card в сомах'),
 'valorant': dict(name='Valorant VP (регион RU)', short='Valorant VP', unit='', cur='Valorant VP', icon='🎯', code=True, cta='Купить', noid=True,
   h1='Купить Valorant Points (VP, регион RU) в Кыргызстане за сомы',
   title='Купить Valorant VP в Кыргызстане от {min} сом | Банки КР',
   desc='Valorant Points (VP) региона RU в Кыргызстане: оплата по QR через банки КР, вы получаете код и активируете его на странице Riot Games.',
   kw='valorant vp кыргызстан, купить vp valorant, valorant points за сомы, валорант донат бишкек',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Код подходит только для аккаунта Riot региона RU: Valorant Points — внутриигровая валюта для скинов и пропусков.', dev='Riot Games', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Активируйте его на redeem.riotgames.com.',
   h2price='Цены на Valorant VP в сомах'),
 'fortnite': dict(name='Fortnite Gift Card (ЕС)', short='Fortnite Gift Card', unit='', cur='Fortnite Gift Card', icon='🪂', code=True, cta='Купить', noid=True,
   h1='Купить Fortnite Gift Card (регион ЕС) в Кыргызстане за сомы',
   title='Купить Fortnite Gift Card в Кыргызстане от {min} сом | Банки КР',
   desc='Fortnite Gift Card региона ЕС (EUR) в Кыргызстане: оплата по QR через банки КР, вы получаете код и активируете его в Epic Games.',
   kw='fortnite gift card кыргызстан, купить fortnite бишкек, fortnite v-bucks за сомы, фортнайт карта пополнения',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта региона ЕС в евро (10, 25, 50 и 100 EUR). Подходит для аккаунта Epic Games, регион карты менять нельзя.', dev='Epic Games', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Активируйте его на fortnite.com/vbuckscard.',
   h2price='Цены на Fortnite Gift Card в сомах'),
 'apple_us': dict(name='App Store & iTunes (США)', short='App Store & iTunes', unit='', cur='App Store & iTunes', icon='🍎', code=True, cta='Купить', noid=True,
   h1='Купить подарочную карту App Store & iTunes (США) в Кыргызстане за сомы',
   title='Купить App Store & iTunes США в Кыргызстане от {min} сом | Банки КР',
   desc='Подарочная карта App Store & iTunes региона США в Кыргызстане: оплата по QR через банки КР, код приходит сразу после оплаты. Пополните баланс Apple ID.',
   kw='app store кыргызстан, itunes gift card бишкек, пополнить apple id, подарочная карта apple США, купить карту app store за сомы',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит только для Apple ID региона США. Подходит для покупок в играх вроде Standoff 2 и Brawl Stars: пополните баланс Apple ID и купите внутриигровую валюту на iPhone или iPad. Карта пополняет баланс Apple ID, регион карты менять нельзя.', dev='Apple Inc.', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его: App Store → профиль → Погасить подарочную карту или код.',
   h2price='Цены на App Store & iTunes США в сомах'),
 'apple_tr': dict(name='App Store & iTunes (Турция)', short='App Store & iTunes', unit='', cur='App Store & iTunes', icon='🍎', code=True, cta='Купить', noid=True,
   h1='Купить подарочную карту App Store & iTunes (Турция) в Кыргызстане за сомы',
   title='Купить App Store & iTunes Турция в Кыргызстане от {min} сом | Банки КР',
   desc='Подарочная карта App Store & iTunes региона Турция в Кыргызстане: оплата по QR через банки КР, код приходит сразу после оплаты. Пополните баланс Apple ID.',
   kw='app store кыргызстан, itunes gift card бишкек, пополнить apple id, подарочная карта apple Турция, купить карту app store за сомы',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит только для Apple ID региона Турция. Карты в лирах, в играх на турецком аккаунте часто выгоднее. Карта пополняет баланс Apple ID, регион карты менять нельзя.', dev='Apple Inc.', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его: App Store → профиль → Погасить подарочную карту или код.',
   h2price='Цены на App Store & iTunes Турция в сомах'),
 'apple_ru': dict(name='App Store & iTunes (Россия)', short='App Store & iTunes', unit='', cur='App Store & iTunes', icon='🍎', code=True, cta='Купить', noid=True,
   h1='Купить подарочную карту App Store & iTunes (Россия) в Кыргызстане за сомы',
   title='Купить App Store & iTunes Россия в Кыргызстане от {min} сом | Банки КР',
   desc='Подарочная карта App Store & iTunes региона Россия в Кыргызстане: оплата по QR через банки КР, код приходит сразу после оплаты. Пополните баланс Apple ID.',
   kw='app store кыргызстан, itunes gift card бишкек, пополнить apple id, подарочная карта apple Россия, купить карту app store за сомы',
   idinfo='Вводить ничего не нужно: вы получите код после оплаты.',
   needs='ничего, кроме оплаты', extra='Карта подходит только для Apple ID региона Россия. Карты в рублях. Карта пополняет баланс Apple ID, регион карты менять нельзя.', dev='Apple Inc.', fresh='',
   howto='После проверки оплаты на странице заказа появится код. Введите его: App Store → профиль → Погасить подарочную карту или код.',
   h2price='Цены на App Store & iTunes Россия в сомах'),
}
# Дополнительные блоки текста и вопросы для главных запросов (только топ-3 игры): живые формулировки, которыми ищут люди
MORE = {
 'pubg': dict(
  blocks=[
   ("Донат ПАБГ в Кыргызстане: как это работает", "Многие ищут «донат ПАБГ», «пополнение ПУБГ Мобайл» или «купить UC в Бишкеке». Это одно и то же: UC (Unknown Cash) — внутриигровая валюта PUBG Mobile, на неё покупают Elite Pass, скины, одежду и оружие. У нас UC покупаются за сомы по ID персонажа: вы платите по QR в банковском приложении, а UC автоматически приходят на аккаунт. Входить в аккаунт и сообщать пароль не нужно."),
   ("Какой пакет UC выбрать", "Если нужно докупить немного, берите малые пакеты UC. Для Elite Pass и крупных наборов выгоднее брать UC большим пакетом: в таблице выше видно, что цена за один UC, как правило, снижается с ростом пакета. Подписки Prime и Prime Plus покупаются отдельно и не заменяют UC. Elite Pass можно взять сразу с LV1-50 или LV1-100."),
   ("Где найти ID персонажа PUBG Mobile", "Откройте PUBG Mobile и нажмите на аватар: там указан ID персонажа (только цифры). Вводите его без пробелов. Если ID введён неверно, UC попадут не на тот аккаунт или заказ не пройдёт, поэтому сверьте цифры перед оплатой."),
  ],
  faq=[
   ("Что такое донат ПАБГ и чем он отличается от обычной покупки UC?", "Это то же самое: слово «донат» используют для покупки UC и подписок PUBG Mobile за реальные деньги. Покупать можно по ID персонажа, пароль не нужен."),
   ("Где купить UC PUBG Mobile в Бишкеке и по Кыргызстану?", "На Diamond.kg: оплата в сомах по QR через приложение любого банка Кыргызстана. Подходит для Бишкека, Оша, Каракола и других городов, потому что всё онлайн."),
   ("Можно ли купить Elite Pass и Prime за сомы?", "Да. В таблице цен есть Elite Pass (LV1-50, LV1-100, Plus) и подписки Prime и Prime Plus на разные сроки."),
  ]),
 'tgstars': dict(
  blocks=[
   ("Что такое Telegram Stars и для чего они нужны", "Telegram Stars (звёзды Телеграм, «Телеграм Старс») — внутренняя валюта Telegram. Ими оплачивают цифровые товары и услуги в ботах и мини-приложениях, платный контент, а также поддерживают авторов. Звёзды хранятся на вашем аккаунте Telegram и тратятся внутри приложения."),
   ("Как купить звёзды Телеграм в Кыргызстане", "Если у вас нет зарубежной банковской карты, звёзды можно купить у нас за сомы: выберите количество, введите свой @username и оплатите по QR в приложении любого банка Кыргызстана. Звёзды отправляются на указанный @username автоматически. Пароль и код из Telegram сообщать не нужно."),
   ("Любое количество звёзд", "Кроме готовых пакетов в таблице, можно выбрать своё количество звёзд: от 50 до 10 000. Цена считается по количеству и показывается на странице оформления до оплаты."),
  ],
  faq=[
   ("Как купить Telegram Stars в Кыргызстане без зарубежной карты?", "Нажмите «Купить», введите свой @username, выберите количество звёзд и оплатите по QR в приложении банка КР. Звёзды приходят на аккаунт обычно за 1–5 минут."),
   ("Можно ли купить любое количество звёзд Телеграм?", "Да, от 50 до 10 000 звёзд. Цена зависит от количества и показывается до оплаты."),
   ("Нужен ли @username, чтобы купить звёзды?", "Да, звёзды отправляются по @username. Найти или создать его можно в Telegram: Настройки → Имя пользователя."),
   ("Можно ли купить звёзды Телеграм для другого человека?", "Звёзды приходят на тот @username, который вы укажете в заказе. Проверьте его перед оплатой, чтобы звёзды не ушли на чужой аккаунт."),
  ]),
 'freefire': dict(
  blocks=[
   ("Донат ФФ в Кыргызстане: как это работает", "Запросы «донат ФФ», «алмазы Фри Фаер» и «пополнение Free Fire» означают одно: покупку алмазов — внутриигровой валюты Free Fire. У нас алмазы покупаются за сомы по ID игрока: оплата по QR в банковском приложении, алмазы приходят на аккаунт автоматически, пароль от аккаунта не нужен."),
   ("Что можно купить кроме алмазов", "Кроме обычных пакетов алмазов есть недельная и месячная подписки (Membership) и наборы уровня (Level Up). Наборы уровня привязаны к аккаунту: если набор уже куплен или не открыт на вашем уровне, игра его не примет, и заказ вернётся на баланс сайта. Проверьте в игре, что нужный набор доступен, перед покупкой."),
   ("Где найти ID игрока Free Fire", "В Free Fire нажмите на аватар в левом верхнем углу: ID игрока указан под ником. Вводите только цифры без пробелов и проверьте их перед оплатой."),
  ],
  faq=[
   ("Что такое донат ФФ?", "Так называют покупку алмазов и подписок Free Fire за реальные деньги. У нас это делается по ID игрока, пароль не нужен."),
   ("Как купить алмазы Free Fire в Кыргызстане без зарубежной карты?", "Оплатите по QR в приложении любого банка КР: цены в сомах, без дополнительной комиссии. Алмазы приходят на аккаунт обычно за 1–5 минут."),
   ("Что делать, если набор уровня Free Fire не зачислился?", "Скорее всего, набор уже куплен на этом аккаунте или не открыт на вашем уровне. Заказ в таком случае отменяется, деньги возвращаются на баланс сайта, их можно потратить на другой пакет. Если сомневаетесь, напишите нам в WhatsApp."),
  ]),
 'mlbb': dict(
  blocks=[
   ("Донат МЛББ в Кыргызстане: как это работает", "Запросы «донат МЛББ», «алмазы Мобайл Легендс» и «пополнение Mobile Legends» означают покупку алмазов MLBB. У нас алмазы покупаются за сомы по ID игрока и Zone ID: оплата по QR в банковском приложении, алмазы приходят автоматически, пароль не нужен. Кроме алмазов доступны Weekly Diamond Pass, Twilight Pass и Elite Pack."),
   ("Какой регион выбрать: Global или Россия", "Выбор региона зависит от вашего аккаунта, а не от того, где вы находитесь. Если вам показывает сервер 6xxx, это российский аккаунт, выбирайте регион «Россия». Остальные аккаунты выбирайте в регионе Global. Если у вас другой регион (например, Индонезия), напишите нам в WhatsApp до оплаты. Неверный регион приводит к тому, что заказ не пройдёт."),
   ("Где найти ID игрока и Zone ID Mobile Legends", "ID и Zone ID находятся в профиле игры: первое число — ID игрока, число в скобках рядом с ним — Zone ID. Вводите их в два отдельных поля без пробелов. После ввода сайт показывает ник игрока: сверьте его с вашим."),
  ],
  faq=[
   ("Что такое донат МЛББ?", "Это покупка алмазов и пропусков Mobile Legends за реальные деньги. Покупка идёт по ID игрока и Zone ID, пароль не нужен."),
   ("Как купить алмазы Mobile Legends в Кыргызстане без зарубежной карты?", "Выберите пакет, введите ID и Zone ID и оплатите по QR в приложении любого банка КР. Цены в сомах, алмазы приходят обычно за 1–5 минут."),
   ("Можно ли купить Weekly Diamond Pass и Twilight Pass за сомы?", "Да, оба пропуска есть в списке пакетов на этой странице. Weekly Diamond Pass доступен для аккаунтов Global."),
   ("Что делать, если сайт не находит ник по моему ID?", "Проверьте ID и Zone ID и выбранный регион. Если уверены, что всё верно, напишите нам в WhatsApp, разберёмся."),
  ]),
}

def packs(g):
    if g == 'mlbb':
        out = []
        for p in mlbb:
            if p['name']: out.append((p['name'], p['price'], True))
            else: out.append((f"{p['amt']+p['bonus']} {G[g]['unit']}" + (f" ({p['amt']}+{p['bonus']})" if p['bonus'] else ''), p['price'], False))
        out.sort(key=lambda x: (x[2], x[1]))
        return out
    out = []
    for p in games_data[g]['packs']:
        if p.get('name'): out.append((p['name'], p['price'], True))
        else: out.append((f"{p['amt']+p.get('bonus',0)} {G[g]['unit']}" + (f" ({p['amt']}+{p['bonus']})" if p.get('bonus') else ''), p['price'], False))
    out.sort(key=lambda x: (x[2], x[1])); return out
e = html.escape
def faq(g):
    d = G[g]; n = d['name']
    if d.get('code'):
        return [
         (f"Как купить {n} в Кыргызстане?", f"Нажмите «Купить», выберите пакет и оплатите по QR в приложении любого банка. {d['howto']}"),
         (f"Какие способы оплаты {n} доступны?", "Оплата по QR в приложении любого банка Кыргызстана, а также из России. Цены указаны в сомах, комиссий сверх цены пакета нет."),
         (f"Нужен ли пароль от аккаунта {n}?", "Нет. Пароль не нужен и мы его никогда не просим. " + d['idinfo']),
         ("Сколько ждать код?", "Обычно 1–5 минут после проверки оплаты."),
         ("Что делать, если код не пришёл или не подошёл?", "Напишите нам в WhatsApp с кодом заказа. Если выдать код не получится, мы вернём деньги."),
        ]
    return [
     (f"Как пополнить {d['cur']} {n} в Кыргызстане?", f"Нажмите «Купить», введите {d['needs']}, выберите пакет и оплатите по QR в приложении банка — {d['cur']} придут на аккаунт обычно за 1–5 минут."),
     (f"Какие способы оплаты {n} доступны?", "Оплата по QR в приложении любого банка Кыргызстана, а также из России. Цены указаны в сомах, комиссий сверх цены пакета нет."),
     (f"Нужен ли пароль от аккаунта {n}?", f"Нет. Пароль не нужен и мы его никогда не просим: пополнение идёт по {d['needs']}. {d['idinfo']}"),
     ("Сколько ждать пополнения?", "Обычно 1–5 минут после проверки оплаты."),
     ("Что делать, если пополнение не пришло?", "Напишите нам в WhatsApp с кодом заказа. Если пополнение невозможно (например, указан неверный ID), мы вернём деньги."),
    ]
CSS = """*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Nunito',system-ui,sans-serif;background:#F4F7FB;color:#101828;line-height:1.6}a{color:#0E7490}
.wrap{max-width:900px;margin:0 auto;padding:0 16px;overflow-wrap:anywhere}nav{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:1px solid rgba(16,24,40,.12);flex-wrap:wrap;gap:8px}
.logo{font-family:'Rajdhani',sans-serif;font-weight:700;font-size:1.4rem;color:#101828;text-decoration:none}.logo b{color:#0E7490}
nav .links a{margin-left:14px;text-decoration:none;font-size:.9rem;color:#566377}h1 .gic{width:48px;height:48px;border-radius:12px;flex:none;box-shadow:0 2px 8px rgba(20,30,60,.18)}h1{display:flex;align-items:center;gap:12px;font-family:'Rajdhani',sans-serif;font-size:clamp(1.7rem,5vw,2.5rem);line-height:1.15;margin:28px 0 10px}
h2{font-family:'Rajdhani',sans-serif;font-size:1.5rem;margin:30px 0 10px;color:#0E7490}p{margin:8px 0;color:#344054}.lead{font-size:1.05rem}
.oi{width:22px;height:22px;border-radius:6px;vertical-align:-5px;margin-right:4px}.btn{display:inline-block;background:#0E7490;color:#fff;font-weight:800;padding:13px 24px;border-radius:12px;text-decoration:none;margin:14px 10px 6px 0}.btn.s{background:transparent;color:#101828;border:1px solid #5B63F0}
table{width:100%;border-collapse:collapse;margin:10px 0;background:#fff;border-radius:12px;overflow:hidden}td,th{padding:10px 14px;text-align:left;border-bottom:1px solid rgba(16,24,40,.12)}th{color:#566377;font-size:.8rem;text-transform:uppercase}td.p{color:#0E7490;font-weight:800;white-space:nowrap}
ol{margin:8px 0 8px 22px;color:#344054}li{margin:6px 0}details{background:#fff;border-radius:12px;padding:12px 16px;margin:8px 0}summary{cursor:pointer;font-weight:700}details p{margin-top:8px}
.games{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:10px 0}.games a{background:#fff;border:1px solid rgba(16,24,40,.12);border-radius:12px;padding:12px;text-decoration:none;color:#101828;font-weight:700}
#rv{margin:6px 0}.lr-sum{color:#566377;margin:6px 0 12px}.lr-sum strong{font-size:1.5rem;color:#101828}.lr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.lr-card{margin:0;padding:14px;border:1px solid rgba(16,24,40,.12);border-radius:14px;background:#fff}.lr-stars{color:#F59E0B;letter-spacing:2px}.lr-card blockquote{margin:8px 0;word-break:break-word}.lr-card figcaption{font-size:.82rem;color:#566377}.lr-card figcaption span{color:#067647}
footer{margin:40px 0 0;padding:24px 16px;border-top:1px solid rgba(16,24,40,.12);text-align:center;color:#566377;font-size:.85rem}.note{font-size:.85rem;color:#566377}"""
def page(g):
    d = dict(G[g]); slug = SLUG[g]; url = f"{BASE}/{slug}/"; ps = packs(g); fq = faq(g)
    lo = min(ps, key=lambda x: x[1]); hi = max(ps, key=lambda x: x[1]); fmt = lambda n: f"{n:,}".replace(',', ' ')
    d['title'] = d['title'].replace('{min}', fmt(lo[1])); d['desc'] = d['desc'].replace('{min}', fmt(lo[1]))
    mo = MORE.get(g, {}); fq += mo.get('faq', [])
    fq.insert(1, (f"Сколько стоят {d['cur']} {d['name']} в Кыргызстане?",
        f"Цены в сомах: от {fmt(lo[1])} сом ({lo[0]}) до {fmt(hi[1])} сом ({hi[0]}). Оплата по QR через банки КР, без дополнительных комиссий. Полный список цен — в таблице на этой странице."))
    rows = ''.join(f"<tr><td>{e(n)}</td><td class='p'>{pr:,} сом</td></tr>".replace(',', ' ') for n, pr, _ in ps)
    ld = [
     {"@context": "https://schema.org", "@type": "Service", "name": d['h1'], "serviceType": f"Пополнение {d['name']}", "description": d['desc'],
      "areaServed": {"@type": "Country", "name": "Kyrgyzstan"}, "provider": {"@type": "Organization", "name": "Diamond.kg", "url": BASE + "/"},
      "offers": {"@type": "AggregateOffer", "priceCurrency": "KGS", "lowPrice": min(p for _, p, _ in ps), "highPrice": max(p for _, p, _ in ps), "offerCount": len(ps)}},
     {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in fq]},
     {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Diamond.kg", "item": BASE + "/"},
        {"@type": "ListItem", "position": 2, "name": d['name'], "item": url}]},
    ]
    others = ''.join(f"<a href='/{SLUG[k]}/'><img class='oi' src='/img/games/{k}.webp' width='22' height='22' alt=''> {e(G[k]['name'])}</a>" for k in G if k != g)
    intro = (f"Нужно пополнить {d['name']} в Кыргызстане и не хочется возиться с зарубежными картами? Здесь можно купить {d['cur']} за сомы: "
             f"по QR через приложение банка (любой банк КР, а также из России). Пополнение идёт по {d['needs']}, пароль от аккаунта не нужен. {d['extra']}")
    if d.get('code'):
        intro = (f"Нужны {d['name']}, а зарубежной карты нет? Здесь можно купить их за сомы: по QR через приложение банка (любой банк КР, а также из России). "
                 f"{d['extra']} Пароль от аккаунта не нужен.")
    cta = d.get('cta', 'Пополнить')
    h2price = d.get('h2price') or f"Цены на {d['cur']} {d['name']} в сомах"
    if d.get('code'):
        needs_step = '' if d.get('noid') else f"<li>Введите {e(d['needs'])}. {e(d['idinfo'])}</li>"
        steps = (f"<ol><li>Нажмите «{cta}» и выберите нужный пакет.</li>{needs_step}<li>Нажмите «Оплатить по QR» и оплатите в приложении любого банка.</li>"
                 f"<li>Код сразу появится на странице заказа. {e(d['howto'])}</li></ol>")
        night = ""
        why = "Оплата в сомах по QR через банки КР, без зарубежной карты. Никаких паролей от аккаунта. Код показывается на странице заказа и в истории после входа через Google. Если выдать код не получится, возвращаем деньги."
        h2steps = f"Как купить {d['name']}: шаги"
    else:
        steps = (f"<ol><li>Нажмите «Пополнить» и выберите нужный пакет.</li><li>Введите {e(d['needs'])}. {e(d['idinfo'])}</li><li>Нажмите «Оплатить по QR» и оплатите в приложении любого банка. Чек не нужен.</li><li>После оплаты {e(d['cur'])} поступят на аккаунт автоматически, обычно за несколько минут.</li></ol>")
        night = "Заказы выдаются автоматически после оплаты. Оплатить можно в любое время."
        why = f"Оплата в сомах по QR через банки КР, без зарубежной карты. Никаких паролей от аккаунта: нужен только {d['needs']}. Заказ получает код, статус можно уточнить в WhatsApp. Если пополнение невозможно, возвращаем деньги."
        h2steps = f"Как пополнить {d['name']}: 4 шага"
    more_html = ''.join(f"<h2>{e(h)}</h2><p>{e(t)}</p>" for h, t in mo.get('blocks', []))
    body = f"""<h1><img class="gic" src="/img/games/{g}.webp" width="48" height="48" alt="{e(d['short'])}"> {e(d['h1'])}</h1>
<p class="lead">{e(intro)}</p>
<a class="btn" href="/?game={g}"><img class="oi" src="/img/games/{g}.webp" width="22" height="22" alt=""> {cta} {e(d['short'])}</a><a class="btn s" href="https://wa.me/996555920204" rel="noopener">💬 Вопрос в WhatsApp</a>
<h2>{e(h2price)}</h2>
<table><tr><th>Пакет</th><th>Цена</th></tr>{rows}</table>
<p class="note">Цены в сомах, без дополнительных комиссий. Актуальные цены всегда на странице оформления заказа.</p>
<h2>{e(h2steps)}</h2>
{steps}
<p>{e(night)}</p>
{more_html}<h2>Почему выбирают Diamond.kg</h2>
<p>{e(why)}</p>
<h2>Частые вопросы</h2>
{''.join(f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in fq)}
<section id="rv" hidden><h2>Отзывы покупателей</h2><div id="rvBox"></div></section>
<h2>Другие игры</h2><div class="games">{others}</div>
<p class="note" style="margin-top:20px">Diamond.kg не связан с {e(d['dev'])}. Все названия и товарные знаки принадлежат их владельцам.</p>"""
    return f"""<!DOCTYPE html>
<html lang="ru"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{e(d['title'])}</title>
<meta name="description" content="{e(d['desc'])}">
<meta name="keywords" content="{e(d['kw'])}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="{url}">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png?v=4"><link rel="shortcut icon" href="/favicon.ico?v=4">
<meta property="og:type" content="website"><meta property="og:site_name" content="Diamond.kg"><meta property="og:locale" content="ru_RU">
<meta property="og:url" content="{url}"><meta property="og:title" content="{e(d['title'])}"><meta property="og:description" content="{e(d['desc'])}">
<meta property="og:image" content="https://diamond.kg/img/home/hero-bg.webp"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="https://diamond.kg/img/home/hero-bg.webp"><meta name="twitter:title" content="{e(d['title'])}"><meta name="twitter:description" content="{e(d['desc'])}">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
<link href="https://fonts.googleapis.com/css2?family=Rajdhani:wght@600;700&family=Nunito:wght@400;700;800&display=swap" rel="stylesheet">
<style>{CSS}</style></head><body>
<nav><a class="logo" href="/">💎 <b>Diamond</b>.kg</a><div class="links"><a href="/">Все игры</a><a href="/?game={g}">Пополнить</a></div></nav>
<main class="wrap">{body}</main>
<footer>© 2026 Diamond.kg · Пополнение игр в Кыргызстане · <a href="/">Главная</a></footer>
<script src="/api-config.js"></script>
<script>(function(){{var G={json.dumps(g)};if(!window.DK_API)return;var e=function(s){{return String(s==null?'':s).replace(/[&<>"']/g,function(c){{return{{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}}[c]}})}};
fetch(String(window.DK_API).replace(/[/]+$/,'')+'/api/reviews?limit=6&game='+encodeURIComponent(G)).then(function(r){{return r.ok?r.json():null}}).then(function(d){{
if(!d||!d.count||!(d.reviews||[]).length)return;var dt=function(t){{return new Date(t).toLocaleDateString('ru-RU',{{month:'long',year:'numeric'}})}};
document.getElementById('rvBox').innerHTML='<div class="lr-sum"><strong>'+Number(d.avg).toFixed(1)+'</strong> из 5 · отзывов: '+d.count+'</div><div class="lr-grid">'+d.reviews.map(function(v){{return '<figure class="lr-card"><div class="lr-stars" aria-label="Оценка '+v.rating+' из 5">'+'★'.repeat(v.rating)+'☆'.repeat(5-v.rating)+'</div><blockquote>'+e(v.text)+'</blockquote><figcaption><b>'+e(v.name)+'</b><br><span>✔ Проверенная покупка · '+e(dt(v.created_at))+'</span></figcaption></figure>'}}).join('')+'</div>';
document.getElementById('rv').hidden=false}}).catch(function(){{}})}})();</script>
</body></html>"""
for g in G:
    if g == 'standoff2': continue  # страница-инструкция (карты Google Play / App Store): tools/gen_card_guides.py
    os.makedirs(os.path.join(ROOT, SLUG[g]), exist_ok=True)
    open(os.path.join(ROOT, SLUG[g], 'index.html'), 'w', encoding='utf-8').write(page(g))
urls = [(BASE + '/', '1.0')] + [(f"{BASE}/{SLUG[g]}/", '0.9') for g in G] + [(BASE + '/brawl-stars-kyrgyzstan/', '0.8'), (BASE + '/clash-of-clans-kyrgyzstan/', '0.8')] + [(BASE + '/delivery/', '0.5'), (BASE + '/refund/', '0.5'), (BASE + '/guides/', '0.5'), (BASE + '/privacy/', '0.3'), (BASE + '/terms/', '0.3')]
sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(
    f"  <url>\n    <loc>{u}</loc>\n    <lastmod>{TODAY}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>{p}</priority>\n  </url>\n" for u, p in urls) + '</urlset>\n'
open(os.path.join(ROOT, 'sitemap.xml'), 'w', encoding='utf-8').write(sm)
print('ok', list(SLUG.values()))
