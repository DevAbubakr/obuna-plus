"""Obuna Plus Telegram bot. Python 3.10+, standard library only."""
import json
import logging
import os
import re
import sqlite3
import tempfile
import time
from bridge import Bridge, BridgeError
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
USERNAME = re.compile(r"@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]")
STATUS = {
    "draft": "Tasdiqlash kutilmoqda", "demo": "Sinov buyurtmasi",
    "invoice": "To‘lov kutilmoqda", "paid": "Yetkazish kutilmoqda",
    "done": "Yetkazildi", "refunded": "To‘lov qaytarildi", "cancelled": "Bekor qilindi",
}
TERMS = ("Oluvchining @username manzilini tekshiring. Sotuvchi to‘langan paketni shu hisobga "
         "qo‘lda yetkazadi. Buyurtma bajarilmasa yoki yordam kerak bo‘lsa, /paysupport va "
         "murojaat matnini yuboring. Tasdiqlash orqali shu shartlarga rozilik bildirasiz.")
SCHEMA = """
CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY, buyer INTEGER NOT NULL, title TEXT NOT NULL,
 recipient TEXT NOT NULL, price INTEGER NOT NULL, status TEXT NOT NULL,
 charge TEXT UNIQUE, checkout TEXT, reserved_at INTEGER
);
CREATE TABLE IF NOT EXISTS order_items (
 id INTEGER PRIMARY KEY, sku TEXT NOT NULL, account TEXT, intent TEXT UNIQUE, code TEXT
);
CREATE TABLE IF NOT EXISTS session (buyer INTEGER PRIMARY KEY, sku TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cursor (id INTEGER PRIMARY KEY CHECK(id=1), offset INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS exceptions (
 charge TEXT PRIMARY KEY, buyer INTEGER NOT NULL, payload TEXT NOT NULL, amount INTEGER NOT NULL
);
"""
def format_product(p):
    if p["kind"] == "promo":
        return p.get("title", "Obuna Plus promokodi")
    return f"{p['quantity']} Stars" if p["kind"] == "stars" else f"{p['quantity']} oylik Premium"


class TelegramError(Exception):
    def __init__(self, code, method, retry_after=0):
        super().__init__(f"{method} xatosi ({code})")
        self.code, self.retry_after = code, retry_after


class Telegram:
    def __init__(self, token):
        self.base = f"https://api.telegram.org/bot{token}/"

    def __call__(self, method, **fields):
        request = Request(self.base + method, json.dumps(fields).encode(),
                          {"Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=42) as response:
                data = json.load(response)
        except HTTPError as exc:
            try:
                data = json.load(exc)
            except ValueError:
                raise TelegramError(exc.code, method) from None
        if not data.get("ok"):
            raise TelegramError(data.get("error_code", 500), method,
                                data.get("parameters", {}).get("retry_after", 0))
        return data["result"]


class Store:
    def __init__(self, db, api, admin, web_url="", live=False, bridge=None, archive=None):
        self.archive = Path(archive) if archive else None
        self.bridge = bridge
        self.db, self.api, self.admin = db, api, admin
        self.live, self.web_url = live, web_url
        db.row_factory = sqlite3.Row
        db.executescript(SCHEMA)
        rows = json.loads((ROOT / "orbit-store/dist/catalog.json").read_text())
        self.catalog = {p["id"]: p for p in rows}
        if len(self.catalog) != len(rows) or any(
            p["kind"] not in ("stars", "premium", "promo") or type(p["price"]) is not int or
            p["price"] < 1 or type(p["quantity"]) is not int or p["quantity"] < 1
            for p in rows
        ):
            raise ValueError("Katalog paketi yoki narxi xato.")

    def export_sales(self):
        if not self.archive:
            return
        rows = self.db.execute("SELECT o.id AS order_id,o.buyer,i.sku,o.title,i.code FROM orders o JOIN order_items i ON i.id=o.id WHERE i.code IS NOT NULL ORDER BY o.id")
        self.archive.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", dir=self.archive.parent, encoding="utf-8", delete=False) as tmp:
            try:
                json.dump([dict(row) for row in rows], tmp, ensure_ascii=False, indent=2)
                tmp.flush()
                os.fsync(tmp.fileno())
            except BaseException:
                os.unlink(tmp.name)
                raise
        os.replace(tmp.name, self.archive)

    def product(self, sku):
        p = self.catalog.get(sku)
        if p:
            return p
        match = re.fullmatch(r"stars_([1-9][0-9]{1,4})", sku)
        if match and 50 <= int(match[1]) <= 35000:
            amount = int(match[1])
            base = self.catalog["stars50"]
            price = (amount * base["price"] + base["quantity"] - 1) // base["quantity"]
            return {"id": sku, "quantity": amount, "kind": "stars", "price": price}
        return None

    def send(self, chat, text, **extra):
        return self.api("sendMessage", chat_id=chat, text=text, **extra)

    def get(self, order_id):
        return self.db.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()

    def refresh_catalog(self):
        if self.bridge:
            products = self.bridge("catalog")
            self.catalog = {p["id"]: p for p in products}

    def notify_topups(self, site_url):
        if not self.admin or not self.bridge:
            return
        for item in self.bridge("topup-queue", uid=self.admin):
            amount = format(item["amount"], ",").replace(",", " ")
            ref = item["id"]
            buttons = [[{"text": "Chekni panelda ko‘rish", "url": site_url.rstrip("/") + "/#admin-payments"}],
                       [{"text": "Tasdiqlash", "callback_data": "credit:" + ref},
                        {"text": "Rad etish", "callback_data": "decline:" + ref}]]
            self.send(self.admin, f"Mijoz {amount} so‘m o‘tkazganini bildirdi. Chek va bank tushumini tekshirib, to‘lovni tasdiqlang.\nAriza: {ref}",
                      reply_markup={"inline_keyboard": buttons})
            self.bridge("topup-notified", uid=self.admin, id=ref)

    def catalog_menu(self, uid):
        self.refresh_catalog()
        buttons = [[{"text": f"{format_product(p)} · {p['price']} ★",
                     "callback_data": "pick:" + p["id"]}] for p in self.catalog.values()]
        buttons.insert(0, [{"text": "Stars miqdorini kiritish", "callback_data": "custom:stars"}])
        self.send(uid, "Paketni tanlang. Narxlar Telegram Stars (★) hisobida.",
                  reply_markup={"inline_keyboard": buttons})

    def history(self, uid, queue=False):
        if queue:
            rows = self.db.execute("SELECT * FROM orders WHERE status='paid' ORDER BY id LIMIT 25")
        else:
            rows = self.db.execute("SELECT * FROM orders WHERE buyer=? ORDER BY id DESC LIMIT 15", (uid,))
        lines = [f"#{r['id']} · {r['title']} · {r['recipient']}\n{r['price']} ★ · {STATUS[r['status']]}" for r in rows]
        if not queue:
            for item in self.db.execute("SELECT i.id,i.code FROM order_items i JOIN orders o ON o.id=i.id WHERE o.buyer=? AND i.code IS NOT NULL ORDER BY i.id DESC LIMIT 15", (uid,)):
                lines.append(f"#{item['id']} · Promokod: {item['code']}")
        content = "\n\n".join(lines) or "Hozircha buyurtma yo‘q."
        for start in range(0, len(content), 3900):
            self.send(uid, content[start:start+3900])

    def draft(self, uid, order_id, sku, recipient, account=None, intent=None):
        p = self.product(sku)
        if p and p["kind"] == "promo":
            recipient = str(uid)
        if intent:
            prior = self.db.execute("SELECT id FROM order_items WHERE intent=?", (intent,)).fetchone()
            if prior:
                return self.send(uid, f"Bu buyurtma raqami #{prior['id']}. Holati: /orders")
        if not p or (p["kind"] != "promo" and not USERNAME.fullmatch(recipient)):
            return self.send(uid, "To‘g‘ri @username kiriting. Masalan, @obuna_user.")
        recipient = "@" + recipient.lstrip("@") if p["kind"] != "promo" else recipient
        with self.db:
            self.db.execute("INSERT OR IGNORE INTO orders(id,buyer,title,recipient,price,status) VALUES(?,?,?,?,?,'draft')",
                            (order_id, uid, format_product(p), recipient, p["price"]))
            self.db.execute("INSERT OR IGNORE INTO order_items(id,sku,account,intent) VALUES(?,?,?,?)", (order_id,sku,account,intent))
            self.db.execute("DELETE FROM session WHERE buyer=?", (uid,))
        row = self.get(order_id)
        label = "Tasdiqlash va hisob olish" if self.live else "Sinov buyurtmasini tasdiqlash"
        buttons = [[{"text": label, "callback_data": f"ok:{order_id}"}],
                   [{"text": "Bekor qilish", "callback_data": f"cancel:{order_id}"}]]
        self.send(uid, f"#{order_id} · {row['title']}\nOluvchi: {row['recipient']}\nNarx: {row['price']} ★\n\n"
                  + ((("To‘lovdan so‘ng promokod shu Telegram hisobingizga yuboriladi. Yordam: /paysupport." if p["kind"]=="promo" else TERMS)) if self.live else "Sinov rejimi. To‘lov olinmaydi va paket yetkazilmaydi."),
                  reply_markup={"inline_keyboard": buttons})

    def callback(self, q, update_id=None):
        uid = q["from"]["id"]
        self.api("answerCallbackQuery", callback_query_id=q["id"])
        action, _, arg = q.get("data", "").partition(":")
        if action in ("credit", "decline"):
            if uid != self.admin or not self.bridge:
                return
            decision = "approved" if action == "credit" else "rejected"
            self.bridge("topup-review", uid=uid, id=arg, decision=decision)
            return self.send(uid, "To‘lov tasdiqlandi." if decision == "approved" else "To‘lov rad etildi.")
        if action in ("allow", "deny") and self.bridge:
            result = self.bridge("confirm", uid=uid, id=arg, approve=action=="allow")
            return self.send(uid, "Kirish rad etildi." if action=="deny" else "Kirish tasdiqlandi. Do‘konga qaytib ushbu kodni kiriting: " + result["pin"])
        if action == "custom":
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO session VALUES(?,?)", (uid, "custom"))
            return self.send(uid, "50 dan 35 000 gacha butun Stars miqdorini kiriting.")
        if action == "pick" and arg.startswith("promo"):
            self.refresh_catalog()
            if arg in self.catalog and self.catalog[arg]["kind"] == "promo":
                return self.draft(uid, update_id, arg, "")
        if action == "pick" and arg in self.catalog:
            with self.db:
                self.db.execute("INSERT OR REPLACE INTO session VALUES(?,?)", (uid, arg))
            return self.send(uid, format_product(self.catalog[arg]) + " kimga yetkazilsin? @username yuboring.")
        row = self.get(arg) if arg.isdecimal() else None
        if not row or row["buyer"] != uid or row["status"] != "draft":
            return self.send(uid, "Buyurtmaning joriy holatini /orders orqali ko‘ring.")
        if action == "cancel" or (action == "ok" and not self.live):
            status = "cancelled" if action == "cancel" else "demo"
            with self.db:
                self.db.execute("UPDATE orders SET status=? WHERE id=?", (status, row["id"]))
            return self.send(uid, f"#{arg} · {STATUS[status]}")
        if action == "ok":
            self.api("sendInvoice", chat_id=uid, title=row["title"], description="Oluvchi " + row["recipient"],
                     payload=arg, provider_token="", currency="XTR", start_parameter="orbit",
                     prices=[{"label": row["title"], "amount": row["price"]}])
            with self.db:
                self.db.execute("UPDATE orders SET status='invoice' WHERE id=?", (row["id"],))

    def checkout(self, q):
        row = self.get(q["invoice_payload"])
        now = int(time.time())
        ok = bool(self.live and row and row["buyer"] == q["from"]["id"] and row["status"] == "invoice"
                  and q["currency"] == "XTR" and q["total_amount"] == row["price"]
                  and (row["checkout"] == q["id"] or (row["reserved_at"] or 0) < now - 600))
        item = self.db.execute("SELECT sku FROM order_items WHERE id=?", (q["invoice_payload"],)).fetchone()
        if ok and item and item["sku"].startswith("promo"):
            try:
                ok = bool(self.bridge and self.bridge("reserve", uid=q["from"]["id"], id=str(row["id"]), sku=item["sku"])["ok"])
            except (BridgeError, URLError, TimeoutError, ConnectionError):
                ok = False
        if ok:
            with self.db:
                self.db.execute("UPDATE orders SET checkout=?,reserved_at=? WHERE id=?", (q["id"], now, row["id"]))
        self.api("answerPreCheckoutQuery", pre_checkout_query_id=q["id"], ok=ok,
                 **({} if ok else {"error_message": "Hisob yoki zaxira mavjud emas. Keyinroq qayta urinib ko‘ring."}))

    def payment(self, uid, pay):
        row = self.get(pay["invoice_payload"])
        charge = pay["telegram_payment_charge_id"]
        if row and row["charge"] == charge:
            delivered = self.db.execute("SELECT code FROM order_items WHERE id=?", (row["id"],)).fetchone()
            if delivered and delivered["code"]:
                self.export_sales()
                self.send(uid, f"#{row['id']} · Promokodingiz: {delivered['code']}")
            return
        if not row or row["buyer"] != uid or row["status"] != "invoice" or pay["currency"] != "XTR" or pay["total_amount"] != row["price"]:
            with self.db:
                self.db.execute("INSERT OR IGNORE INTO exceptions VALUES(?,?,?,?)", (charge,uid,pay["invoice_payload"],pay["total_amount"]))
            return self.send(self.admin, f"To‘lovni tekshiring: {charge}. Xaridor ID {uid}.")
        item = self.db.execute("SELECT * FROM order_items WHERE id=?", (row["id"],)).fetchone()
        if item and item["sku"].startswith("promo"):
            if not self.bridge:
                raise RuntimeError("Promokod ombori ulanishini tiklang.")
            try:
                code = self.bridge("deliver", uid=uid, id=str(row["id"]), account=item["account"], charge=charge, sku=item["sku"])["code"]
            except BridgeError as exc:
                if exc.status != 409:
                    raise
                self.api("refundStarPayment", user_id=uid, telegram_payment_charge_id=charge)
                with self.db:
                    self.db.execute("UPDATE orders SET status='refunded',charge=? WHERE id=?", (charge,row["id"]))
                return self.send(uid, "Zaxira tugagan. To‘lovingiz qaytarildi.")
            with self.db:
                self.db.execute("UPDATE orders SET status='done',charge=? WHERE id=?", (charge,row["id"]))
                self.db.execute("UPDATE order_items SET code=? WHERE id=?", (code,row["id"]))
            self.export_sales()
            return self.send(uid, f"#{row['id']} · Xaridingiz uchun rahmat! Promokodingiz: {code}\nKodni /orders orqali ham ko‘rishingiz mumkin.")
        with self.db:
            self.db.execute("UPDATE orders SET status='paid',charge=? WHERE id=?", (charge, row["id"]))
        self.send(self.admin, f"Yangi to‘lov #{row['id']} · {row['title']} → {row['recipient']}.\nYetkazgach /done {row['id']} yuboring.")
        self.send(uid, f"#{row['id']} uchun to‘lov olindi. Sotuvchi paketni yetkazadi. Holati: /orders")

    def message(self, msg, update_id):
        if msg["chat"]["type"] != "private":
            return
        uid = msg["from"]["id"]
        if "successful_payment" in msg:
            return self.payment(uid, msg["successful_payment"])
        if "web_app_data" in msg:
            try:
                data = json.loads(msg["web_app_data"]["data"])
            except (KeyError, ValueError):
                data = None
            if isinstance(data, dict):
                if data.get("action") == "orders":
                    return self.history(uid)
                sku, recipient = data.get("sku"), data.get("recipient")
                if isinstance(sku,str) and sku.startswith("promo"):
                    self.refresh_catalog()
                if isinstance(sku,str) and isinstance(recipient,str) and self.product(sku):
                    if data.get("price") != self.product(sku)["price"]:
                        return self.catalog_menu(uid)
                    return self.draft(uid, update_id, sku, recipient)
            return self.send(uid, "Paketni /shop orqali qayta tanlang.")
        content = msg.get("text", "").strip()
        command, _, args = content.partition(" ")
        command = command.split("@")[0].lower()
        if command == "/id":
            return self.send(uid, f"Sizning Telegram ID raqamingiz: {uid}")
        if command == "/start" and re.fullmatch(r"(login|buy)_[0-9a-f]{32}", args):
            if not self.bridge:
                return self.send(uid, "Do‘kon bilan ulanish hali sozlanmagan.")
            action, token = args.split("_", 1)
            if action == "login":
                self.bridge("claim", uid=uid, id=token)
                return self.send(uid, "Obuna Plus saytiga Telegram orqali kirishni tasdiqlaysizmi?",
                                 reply_markup={"inline_keyboard":[[{"text":"Tasdiqlayman","callback_data":"allow:"+token},
                                                                  {"text":"Rad etish","callback_data":"deny:"+token}]]})
            request = self.bridge("intent", uid=uid, id=token)
            if request["sku"].startswith("promo"):
                self.refresh_catalog()
            return self.draft(uid, update_id, request["sku"], request["recipient"], request["account"], token)
        if command == "/start":
            keys = [[{"text":"Katalog"}, {"text":"Buyurtmalar"}]]
            if self.web_url:
                keys.insert(0,[{"text":"Do‘konni ochish", "web_app":{"url":self.web_url}}])
            self.send(uid, "Obuna Plus’ga xush kelibsiz! Telegram Stars yoki Premium paketini tanlang."
                      + ("" if self.live else "\nHozir bot sinov rejimida."),
                      reply_markup={"keyboard":keys, "resize_keyboard":True})
            return self.catalog_menu(uid)
        if command in ("/shop","katalog"):
            return self.catalog_menu(uid)
        if command in ("/orders","buyurtmalar"):
            return self.history(uid)
        if command == "/terms":
            return self.send(uid, TERMS)
        if command in ("/support","/paysupport"):
            if not self.admin:
                return self.send(uid, "Sinov rejimi. Sotuvchi aloqa kanalini hali sozlamagan.")
            if not args.strip():
                return self.send(uid, "Murojaatingizni shu ko‘rinishda yuboring:\n/support Buyurtma raqami va savolingiz")
            self.send(self.admin, f"Murojaat · {uid}\n{args[:2500]}\n\nJavob: /reply {uid} matn")
            return self.send(uid, "Murojaatingiz sotuvchiga yuborildi.")
        if uid == self.admin:
            if command == "/queue":
                return self.history(uid, queue=True)
            if command == "/reply":
                recipient, _, body = args.partition(" ")
                if recipient.isdecimal() and body:
                    self.send(int(recipient), "Obuna Plus javobi\n"+body[:3500])
                    return self.send(uid, "Javob yuborildi.")
            if command == "/done" and args.isdecimal():
                row = self.get(args)
                if row and row["status"] == "paid":
                    with self.db:
                        self.db.execute("UPDATE orders SET status='done' WHERE id=?", (row["id"],))
                    self.send(row["buyer"], f"#{args} · {row['title']} paketi {row['recipient']} uchun yetkazildi.")
                    return self.send(uid, "Buyurtma bajarilgan deb belgilandi.")
                return self.send(uid, "Bu raqamda yetkazishni kutayotgan buyurtma yo‘q.")
        selection = self.db.execute("SELECT sku FROM session WHERE buyer=?", (uid,)).fetchone()
        if selection and not content.startswith("/"):
            if selection["sku"] == "custom":
                sku = "stars_" + content
                product = self.product(sku)
                if not product:
                    return self.send(uid, "50–35 000 oralig‘ida butun son kiriting.")
                with self.db:
                    self.db.execute("UPDATE session SET sku=? WHERE buyer=?", (sku,uid))
                return self.send(uid, f"{format_product(product)} · {product['price']} ★. Oluvchining @username manzilini kiriting.")
            return self.draft(uid, update_id, selection["sku"], content)
        self.send(uid, "Paket tanlash uchun /shop, buyurtmalar uchun /orders, yordam uchun /support yuboring.")

    def handle(self, update):
        if "pre_checkout_query" in update:
            self.checkout(update["pre_checkout_query"])
        elif "callback_query" in update:
            self.callback(update["callback_query"], update["update_id"])
        elif "message" in update:
            self.message(update["message"], update["update_id"])


def main():
    token, admin = os.getenv("BOT_TOKEN",""), os.getenv("ADMIN_ID","")
    live = os.getenv("LIVE_PAYMENTS") == "1"
    if not token:
        raise SystemExit("BOT_TOKEN ni mahalliy sozlamalarda kiriting. README.md ga qarang.")
    if (admin and not admin.isdecimal()) or (live and not int(admin or 0)):
        raise SystemExit("ADMIN_ID uchun sotuvchining Telegram raqamini kiriting.")
    web_url = os.getenv("SHOP_URL","")
    if web_url and not web_url.startswith("https://"):
        raise SystemExit("SHOP_URL uchun HTTPS manzil kiriting.")
    db = sqlite3.connect(os.getenv("ORDERS_DB", str(ROOT / "orders.sqlite3")))
    api = Telegram(token)
    api_url, bridge_key = os.getenv("ORBIT_API_URL",""), os.getenv("ORBIT_BRIDGE_KEY","")
    bridge = Bridge(api_url, bridge_key, os.getenv("ORBIT_SITE_ACCESS","")) if api_url and bridge_key else None
    if bridge:
        bridge("config", bot=api("getMe")["username"], admin=int(admin or 0))
    shop = Store(db, api, int(admin or 0), web_url, live, bridge, os.getenv("SOLD_CODES_FILE", str(ROOT / "private/sold-promocodes.json")))
    shop.export_sales()
    row = db.execute("SELECT offset FROM cursor WHERE id=1").fetchone()
    offset = row[0] if row else 0
    next_notifications = 0
    while True:
        try:
            if time.monotonic() >= next_notifications and bridge and shop.admin:
                try:
                    shop.notify_topups(api_url)
                except (BridgeError, TelegramError, URLError, TimeoutError, ConnectionError) as exc:
                    logging.warning("Cheklar xabarnomasi keyin qayta yuboriladi (%s).", type(exc).__name__)
                next_notifications = time.monotonic() + 20
            updates = api("getUpdates", offset=offset, timeout=25, allowed_updates=["message","callback_query","pre_checkout_query"])
            for update in updates:
                try:
                    shop.handle(update)
                except BridgeError as exc:
                    # Retry fulfillment and transient errors before acknowledging the Telegram update.
                    if exc.status >= 500 or exc.status in (401,403,429) or "successful_payment" in update.get("message",{}):
                        raise
                    sender = (update.get("message") or update.get("callback_query") or {}).get("from",{})
                    if sender.get("id"):
                        shop.send(sender["id"], str(exc))
                except TelegramError as exc:
                    if exc.code not in (400,403):
                        raise
                    logging.warning("Yangilanish %s: %s", update["update_id"], exc)
                offset = update["update_id"] + 1
                with db:
                    db.execute("INSERT OR REPLACE INTO cursor VALUES(1,?)", (offset,))
        except TelegramError as exc:
            if exc.code in (401,404,409):
                raise SystemExit(f"{exc}. Bot tokeni, webhook va boshqa ishlayotgan bot jarayonlarini tekshiring.")
            logging.warning("%s", exc)
            time.sleep(max(3, exc.retry_after))
        except (BridgeError, URLError, TimeoutError, ConnectionError):
            logging.warning("Telegram bilan aloqa uzildi. Qayta ulanmoqda.")
            time.sleep(3)


if __name__ == "__main__":
    main()
