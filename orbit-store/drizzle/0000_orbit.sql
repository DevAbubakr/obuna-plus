CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, salt TEXT, telegram TEXT UNIQUE);
--> statement-breakpoint
CREATE TABLE sessions (token TEXT PRIMARY KEY, account TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE challenges (id TEXT PRIMARY KEY, browser TEXT NOT NULL UNIQUE, pin TEXT NOT NULL, expires INTEGER NOT NULL, telegram TEXT, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE shop_config (name TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE stock (seq INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE TABLE sold (order_id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, buyer TEXT NOT NULL, account TEXT, charge TEXT UNIQUE NOT NULL, sold_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE reservations (order_id TEXT PRIMARY KEY, buyer TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE intents (token TEXT PRIMARY KEY, account TEXT, sku TEXT NOT NULL, recipient TEXT NOT NULL, expires INTEGER NOT NULL, buyer TEXT);
