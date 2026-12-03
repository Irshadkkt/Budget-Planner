# Budget Planner

A personal finance app I built for my own life as a student in Germany: income from an hourly job, rent and other fixed costs, daily spending across several bank accounts, and Apple Pay payments that add themselves.

I use it every day. It's built so anyone can sign up, and every account is fully separate.

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="Home screen on desktop" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="Home on mobile" width="30%">
  <img src="docs/screenshots/activity.png" alt="Activity on mobile" width="30%">
  <img src="docs/screenshots/insights.png" alt="Insights on mobile" width="30%">
</p>

<sub>Screenshots use made-up demo data.</sub>

## Features
- **Income for hourly work:** enter hours × rate, and the app works out your pay.
- **Fixed costs** with paid/unpaid status, due dates and "copy bills from last month".
- **Daily spending** with categories, budgets per category, and "safe to spend per day" for the rest of the month.
- **Accounts you choose** (bank, card, cash), with a breakdown per account.
- **Insights:** spending vs income over 1–12 months, where the money went, monthly averages.
- **Apple Pay auto-add:** each Apple Pay payment lands in the budget within seconds, with the shop name, and the category learned from earlier entries.
- **Works offline:** payments made with weak signal are queued on the phone and synced later, without duplicates.
- **Backups:** automatic monthly backups in the cloud, plus download and restore as a file.
- **Currencies:** €, ₹, $ and £, with Indian number grouping for rupees.
- Mobile-first design that also works on desktop, CSV and PDF export.

## How it works

```mermaid
flowchart LR
  subgraph iPhone
    W[Apple Pay payment] --> S[Shortcuts automation]
    S --> Q[(queue file)]
  end
  S -- "POST /api/pay<br/>user id + key" --> API
  Q -. "nightly sync" .-> API
  subgraph Vercel [Vercel, Frankfurt]
    API[api/pay.js]
  end
  API -- "append expense<br/>(service account)" --> FS[(Firestore, EU)]
  APP[Web app<br/>index.html] <-- "live sync<br/>(signed-in user)" --> FS
```

- **Web app** (`index.html`): one file with HTML, CSS and JavaScript, and no build step. Firebase Auth for login; Firestore for data, kept in sync live across devices.
- **Database rules** (`firestore.rules`): each person can only read and write their own budget, every save is checked for the right shape, and nothing can be deleted from the app.
- **Apple Pay API** (`api/pay.js`), a Vercel serverless function:
  - iOS doesn't let apps read Apple Pay payments, so an iOS Shortcuts automation sends each payment here.
  - Each user creates a secret key in the app. Only its SHA-256 hash is stored, and the server compares hashes in constant time.
  - It can only **append** expenses. It never returns data and can't change or delete anything.
  - Every payment gets a fingerprint (time, amount, shop), so a payment that arrives twice — at the shop and again from the offline queue — is saved once.
- **Data safety:** versioned, add-only data migrations, with an untouched copy saved before any upgrade.

## Tests
```bash
npm test
```
Runs the server tests for `api/pay.js` (key check, amount parsing, duplicate detection, the offline queue, time zones). Google and Firestore are mocked, so no packages or accounts are needed.

## Run locally
Serve the folder (for example with VS Code Live Server) and open it on `localhost`. Opening the file directly (`file://`) won't log in.

The Apple Pay API needs one Vercel environment variable, `FIREBASE_SERVICE_ACCOUNT`, with the JSON key of a Firebase service account. Never commit that file.

## What I'd change at scale
- All of a user's data lives in one Firestore document. Firestore caps a document at 1 MB, which is years of personal use, but with many heavy users I'd move entries into a sub-collection per month.
- Apple Pay auto-add depends on iOS Shortcuts. For everyone (Android, all cards, UPI in India) the better route is importing bank statements, or open banking through a licensed provider.
