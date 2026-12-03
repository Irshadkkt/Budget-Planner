# Budget Planner

Personal budget planner for tracking income, fixed costs and daily spending in euros, with per-account breakdowns, budgets and monthly analytics.

- **Live:** deployed on Vercel from `main`
- **Stack:** one `index.html` file, Firebase Auth + Firestore, Chart.js

## Features
- Income with an hours × rate helper for hourly work
- Fixed expenses with paid/unpaid status and "copy from last month"
- Daily expenses with custom categories and a quick-add button on mobile
- Accounts you manage yourself (Deutsche Bank, Revolut, Expatrio, Cash, …)
- Overview with safe-to-spend per day, spending pace, and comparison with last month
- Analytics: category and account charts, budget limits, weekly and monthly views, CSV and PDF export

## Run locally
Serve the folder (for example with VS Code Live Server) and open it on `localhost`. Opening the file directly (`file://`) won't log in.

## Accounts and currency
- New accounts get a short first-time setup: name, currency (€, ₹, $, £), accounts from a list for that currency, and hourly vs fixed salary. Existing accounts skip it.
- Settings → Currency changes only the symbol and number format (₹ uses Indian grouping, 1,00,000). Amounts are never converted.
- Sign-up sends a verification email, and the login screen has "Forgot password?".

## Backups and data safety
- **Settings → Backup → Download backup** saves everything as one `.json` file (without the Apple Pay key). **Restore from backup** checks the file, asks first and saves a safety copy before replacing anything.
- **Automatic monthly backup:** the first time the app opens each month, it saves a copy to `users/{uid}/backups/auto-YYYY-MM-<time>`. Settings → Backup → Automatic backups lists them, and each can be restored.
- **Versioned upgrades:** `settings.schemaVersion` records which upgrades the data has. Steps in `MIGRATIONS` may only add missing fields. An untouched copy is saved before each upgrade; if that fails, the upgrade waits.
- **Security rules** live in `firestore.rules`: owner-only access, a document shape check, no deletes, write-once backups. When a feature adds a new top-level field, add it to `validBudget()`.

## Apple Pay auto-add
`api/pay.js` (a Vercel function in Frankfurt, `fra1`) adds each Apple Pay payment sent by an iOS Shortcuts automation. It can only add expenses. The key is created in Settings, and only its SHA-256 hash is stored. It needs the Vercel environment variable `FIREBASE_SERVICE_ACCOUNT` (never commit that file).

**Weak signal:** iOS can stop the automation before the request goes out. So the automation first appends the payment to `budget-queue.txt` (in iCloud Drive → Shortcuts) as a line `time|amount|shop|card`, then sends it. A second automation sends the whole file once a day and empties it. Each payment gets an id from its time, amount and shop, so a payment that arrives twice is saved once, and the entry keeps the time of the payment, not of the upload.
