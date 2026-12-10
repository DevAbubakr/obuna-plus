CREATE TABLE promo_types (id TEXT PRIMARY KEY, title TEXT NOT NULL UNIQUE, price INTEGER NOT NULL CHECK(price > 0));
--> statement-breakpoint
ALTER TABLE stock ADD COLUMN sku TEXT NOT NULL DEFAULT 'promo1';
--> statement-breakpoint
ALTER TABLE sold ADD COLUMN sku TEXT NOT NULL DEFAULT 'promo1';
--> statement-breakpoint
ALTER TABLE reservations ADD COLUMN sku TEXT NOT NULL DEFAULT 'promo1';
--> statement-breakpoint
CREATE INDEX stock_by_type ON stock(sku,seq);
--> statement-breakpoint
CREATE TABLE topups (id TEXT PRIMARY KEY, account TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount BETWEEN 1000 AND 10000000), card TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending','approved','rejected')), created INTEGER NOT NULL, submitted INTEGER, reviewed INTEGER, reviewer TEXT, notified INTEGER, receipt BLOB, mime TEXT, digest TEXT UNIQUE);
--> statement-breakpoint
CREATE INDEX topups_by_account ON topups(account,created);
--> statement-breakpoint
CREATE INDEX topups_queue ON topups(status,notified,submitted);
