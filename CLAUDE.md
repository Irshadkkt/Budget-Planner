# Budget Planner

Irshad's personal budget planner. One-user app; the public multi-user version is a separate project (Irenify), so don't add multi-user features here.

## Stack and deploy
- Single file: `index.html` holds all HTML, CSS and JS. Keep it that way; there is no build step.
- Firebase Auth (email/password) + Firestore, loaded from the gstatic CDN as ES modules. No chart library: charts are CSS bars.
- Hosted on Vercel, connected to this GitHub repo. Pushing to `main` deploys production. Any other branch gets a preview URL.
- Login only works on domains listed in Firebase → Authentication → Authorized domains (localhost and the Vercel domain). It fails in other previews; that is not a bug.

## Data model
One Firestore document per user: `users/{uid}` with
- `data`: `{ "Nov 2026": { income: [], fixed: [], daily: [] }, ... }` — month labels are `MONTH_NAMES[m] + ' ' + year`
- `budgets`: `{ category: monthlyLimit }`
- `customCats`: user-added categories
- `accounts`: `[{ name, icon, color }]` — bank accounts are user-editable, never hardcode bank names
- `settings`: `name` (greeting on Home), `lastRate`, `lastAccount`, `lastDailyCat`

Entries: `{ id, date: 'YYYY-MM-DD', category, desc, amount }`, plus `bank` (fixed/daily), `paid` (fixed), `hours`/`rate` (income).
`migrate()` backfills ids, `paid`, and default accounts on load. Any new field needs a default there so older data keeps working.
The whole document is rewritten on every save (`saveToFirestore`). Fine for one user; the Firestore document limit is 1 MB.

## UI structure
Three views rendered into `#view` by `render()`: `homeHTML()`, `activityHTML()` (income, bills and daily in one list, filtered by `actFilter`) and `insightsHTML()` (period `insPeriod`: M, 3M, 6M, Y).
Sheets: `#sheet-entry` (add and edit any entry type, `openAdd` / `openEdit` / `saveEntry`), `#sheet-cat` (category history and budget), `#sheet-settings` (name, accounts, budgets, export, sign out).
In the data, bills are `fixed` and expenses are `daily`; only the UI says "Bill" and "Expense". Category values stay as stored (e.g. `Food & Dining`); `catLabel()` gives the display name.
An entry is filed under the month of its date, so editing the date can move it to another month.
Mobile: floating dock at the bottom. Desktop (≥900px): fixed sidebar and two-column grids.

## Visual style
Black background, one lime accent (`--lime: #D7FF3A`) for the hero card, primary buttons and income. Amber `--warn` and red `--bad` only for budgets and late bills. Space Grotesk for headings and amounts, Inter for text. Line icons from the `I` map via `svg()`; no emoji in the UI.

## Rules that fix real bugs
- Parse amounts with `parseAmount()`, never `parseFloat` directly. German iPhone keyboards type commas. Amount inputs are `type="text" inputmode="decimal"`.
- Build dates with `todayStr()` / `parseLocalDate()`, not `toISOString()` (UTC shifts the day).
- The current month comes from `realCurrentMonth()`. Never hardcode a month.
- Mobile inputs must stay at `font-size:16px` or larger, or iOS Safari zooms the page on focus.
- Keep `env(safe-area-inset-*)` padding on the topbar, bottom nav, FAB and sheets, and use `100dvh` with a `100vh` fallback.
- Escape user text with `esc()` before inserting it into HTML.
- Income is variable (hourly work), so don't add recurring income.

## Checking changes
There are no tests. After editing:
1. Extract the `<script type="module">` block and run `node --check` on it.
2. Check every `getElementById` id exists and every inline `onclick`/`oninput` handler is defined on `window`.
3. Look at it at 393×852 (iPhone 15 Pro) and 1440×900. To get past login without Firebase, route the three firebase-*.js imports to stubs in Playwright that return sample data.
