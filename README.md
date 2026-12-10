# Obuna Plus

O‘zbek tilidagi Telegram bot va Mini App. Bitta katalog Stars miqdorlari, Premium muddatlari va paket narxlarini boshqaradi. Bot SQLite bazasida buyurtmalarni saqlaydi. Stars va Premium paketlarini sotuvchi yetkazadi. Promokodlarni bot to‘lovdan keyin avtomatik beradi.

## Botni ishga tushirish

Python 3.10 yoki yangirog‘i kerak. Loyiha papkasida terminalni oching.

1. Telegram’dagi [@BotFather](https://t.me/BotFather) orqali `/newbot` yuboring va bot yarating. Tokenni faqat mahalliy `.env` fayliga kiriting.
2. Mavjud `.env` faylini oching. Yangi kompyuterda bu fayl bo‘lmasa, `cp .env.example .env` buyrug‘ini bajaring. `.env` ichidagi `BOT_TOKEN` qiymatini to‘ldiring. Birinchi ishga tushirishda `ADMIN_ID` bo‘sh va `LIVE_PAYMENTS=0` bo‘lishi mumkin.
3. Quyidagi buyruqlar bilan botni ishga tushiring. Telegram’da o‘z botingizga `/start` va `/id` yuboring. Bot qaytargan shaxsiy ID raqamingizni `ADMIN_ID` maydoniga kiriting. Botni Ctrl+C bilan to‘xtatib, sozlamalarni qayta yuklang.

```sh
set -a
. ./.env
set +a
python3 bot.py
```

Bot ishlashi uchun jarayon internetga ulangan holda ishlab turishi kerak. Bitta token bilan bir vaqtning o‘zida bitta jarayonni ishga tushiring. Buyurtmalar va Telegram yangilanishlarining oxirgi raqami `orders.sqlite3` faylida saqlanadi. Boshqa joyga saqlash uchun `ORDERS_DB` muhit o‘zgaruvchisiga doimiy diskdagi yo‘lni kiriting.

## Mini App


Mini App uchun `SHOP_URL` ga mijozga ochiq do‘konning HTTPS manzilini yozing. Botni qayta ishga tushiring va `/start` yuboring. Klaviaturadagi **Do‘konni ochish** tugmasi katalogni Telegram ichida ochadi. `SHOP_URL` bo‘sh bo‘lganda ham xaridor chatdagi katalog orqali buyurtma beradi. Serverli versiyani joylash bo‘yicha ma’lumot pastda.

Mahalliy ko‘rish uchun quyidagi buyruqni bajaring va [localhost sahifasini](http://127.0.0.1:8761/) oching.

```sh
python3 -m http.server 8761 --bind 127.0.0.1 --directory orbit-store/dist
```

## Narx, to‘lov va yetkazish

`orbit-store/dist/catalog.json` faylidagi narxlar namuna. `quantity` Stars soni yoki Premium oylarini, `price` esa xaridordan olinadigan Stars miqdorini bildiradi. Narx o‘zgarganda sayt fayllarini yangilang va botni qayta ishga tushiring. Avval yaratilgan buyurtmalar tasdiqlashda ko‘rsatilgan narxni saqlaydi.

Sinov rejimida xaridor buyurtma yo‘lini to‘lovsiz tekshirishi mumkin. Hisoblarni qabul qilishdan oldin paket narxlari, qo‘lda yetkazish imkoniyati va xaridorlarga ko‘rsatiladigan shartlarni tekshiring. Savdoni yoqish uchun `ADMIN_ID` ni belgilang, `LIVE_PAYMENTS=1` ni o‘rnating va botni qayta ishga tushiring. Bot Telegram Stars (XTR) hisobini yuboradi. To‘lov kelgach sotuvchi buyurtma raqami, paket va oluvchining username’ini oladi. [Telegram to‘lov hujjatlari](https://core.telegram.org/bots/payments-stars)

| Buyruq | Vazifasi |
| --- | --- |
| `/shop` | Chat ichida paket tanlash |
| `/orders` | Xaridorning oxirgi 15 buyurtmasini ko‘rish |
| `/terms` | Buyurtma shartlarini ko‘rish |
| `/support matn`, `/paysupport matn` | Sotuvchiga murojaat yuborish |
| `/queue` | Sotuvchiga navbatdagi 25 ta to‘langan buyurtmani ko‘rsatish |
| `/done RAQAM` | Sotuvchi paketni yetkazgach, buyurtmani bajarilgan deb belgilash |
| `/reply ID matn` | Sotuvchidan xaridorga javob yuborish |

## Hisob, Stars va promokodlar

Hozirgi sayt server va D1 bazasidan foydalanadi. Oldingi statik ko‘rish buyrug‘i faqat katalogni ko‘rsatadi. Email orqali ro‘yxatdan o‘tish, login va ombor amallari nashr qilingan serverda ishlaydi. Telegram botini birinchi marta ulashda tayyor mahalliy `.env` faylini tahrirlang. Uni namuna bilan almashtirsangiz, serverga ulanish sozlamalarini qayta kiritish kerak bo‘ladi.

- **Stars.** Stars filtrida yoki botdagi “Stars miqdorini kiritish” tugmasida 50 dan 35 000 tagacha butun son kiriting. Narx 50 Stars paketining birlik narxi bo‘yicha hisoblanib, yuqoriga yaxlitlanadi.
- **Telegram orqali kirish.** Bot ishga tushganda o‘z username’ini do‘kon serveriga yuboradi. Kirish tugmasi botga bir martalik havola ochadi. Xaridor Telegram’da Start tugmasini bosadi va so‘rovni tasdiqlaydi. Bot yuborgan olti xonali kodni xaridor besh daqiqa ichida dastlabki brauzerga kiritadi.
- **Email orqali kirish.** Hisob yarating yoki email va parol bilan qayta kiring. Telegram va email alohida hisoblar sifatida ishlaydi. Email orqali kirib saytdan boshlangan promokod xaridi o‘sha hisobning “Buyurtmalarim” bo‘limida ham ko‘rinadi.
- **Admin paneli.** Sayt pastidagi “Admin paneli”ni oching. Sites hisobidan kirgan sayt egasi yoki botdagi `ADMIN_ID` egasi Telegram orqali kirganda panelni boshqara oladi. Bir qatorga bitta promokod yozing. Avval sotilgan yoki takroriy kod qayta zaxiraga qo‘shilmaydi.
- **Promokod savdosi.** Namuna mahsulot “Obuna Plus promokodi” deb ataladi. Standart turi `promo1`. **Admin paneli → Promokodlar → Promokod turini yaratish yoki tahrirlash** orqali nom va Stars narxini belgilang. Zaxiraga kod yuklashdan oldin kerakli turni tanlang. Har bir tur o‘z navbatidan kod beradi. Haqiqiy zaxirani sotuvchi kiritadi. Bot hisobni tasdiqlashda zaxirani band qiladi. To‘lovdan so‘ng eng oldin kiritilgan kod bir tranzaksiyada `stock` jadvalidan o‘chirilib, `sold` arxiviga ko‘chiriladi. Telegram to‘lov xabarini qayta yuborsa, xaridor o‘sha kodni oladi. Bot kodni chatda ko‘rsatadi va mahalliy `private/sold-promocodes.json` faylini yangilaydi. `SOLD_CODES_FILE` orqali boshqa faylni tanlash mumkin. Admin paneli arxivni JSON fayl sifatida ham yuklaydi.
- **Balans.** Hisobga kirgan xaridor summani kiritadi, qabul kartasini ko‘radi, “Tashladim” tugmasini bosadi va chek skrinshotini yuklaydi. Admin chekni bank tushumi bilan solishtirib, tasdiqlagach summa so‘m balansida ko‘rinadi. Rad etilgan chek tarixda saqlanadi. Bot ichidagi raqamli mahsulotlarning to‘lovi Stars orqali amalga oshiriladi.

### Qo‘lda to‘lovlarni qabul qilish

**Admin paneli → To‘lovlar** bo‘limida qabul kartasining 16 xonali raqamini saqlang. Har bir ariza o‘sha vaqtdagi karta va summa bilan saqlanadi. Cheklar faqat adminning himoyalangan oynasida ochiladi. Xaridor o‘z balansida arizaning holatini ko‘radi.

`BOT_TOKEN` va `ADMIN_ID` sozlangan bot ishlayotganida u yangi cheklar navbatini tekshiradi va adminga xabar yuboradi. Xabardagi tugma tekshirish panelini ochadi. Qarorni panelda yoki Telegram xabaridagi tugmalar bilan saqlash mumkin. Bot vaqtincha o‘chsa, hali ko‘rib chiqilmagan xabarlar navbatda qoladi. Bitta arizani takroran tasdiqlash balansni yana oshirmaydi.

### Bot va sayt ulanishi

`ORBIT_API_URL` — nashr qilingan do‘konning HTTPS manzili. `ORBIT_BRIDGE_KEY` saytdagi maxfiy `BRIDGE_KEY` bilan mos bo‘ladi. Yopiq Sites nashri uchun `ORBIT_SITE_ACCESS` xizmat tokeni kerak. Bu qiymatlar server uchun. Ularni brauzer fayllariga joylamang. `BOT_TOKEN` va `ADMIN_ID` kiritilgandan keyin botni qayta ishga tushiring. Telegram login tugmasi ishlashi uchun bot jarayoni ishlab turishi kerak.

Saytni mijozlarga ochishda Sites kirish ruxsatini moslang yoki Worker va D1’ni o‘z hostingingizga joylang. Serverli versiya uchun faqat statik fayllarni ko‘chirish yetarli emas. Server yig‘ish buyrug‘i `cd orbit-store && node backend/build.mjs`. D1 sxemasi `drizzle/` papkasida. `OWNER_EMAIL` imtiyozi Sites tasdiqlagan identifikatsiya sarlavhalariga tayanadi. O‘z hostingingizda uni bo‘sh qoldiring yoki ushbu sarlavhalarni ishonchli autentifikatsiya proksisi boshqarsin.
