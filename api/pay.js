// Apple Pay auto-add.
//
// An iOS Shortcuts "Transaction" automation POSTs here after every Apple Pay payment:
//   POST /api/pay?u=<your Firebase user id>
//   Authorization: Bearer <key created in the app's Settings>
//   { "amount": "12,50 €", "merchant": "Rewe", "card": "Revolut" }
//
// What it can do: add ONE expense to your budget. It never returns your data,
// and it cannot change or delete anything.
// The key itself is never stored: the app saves only its SHA-256 hash in
// settings.payKeyHash, and this function compares hashes.
//
// Needs one Vercel environment variable:
//   FIREBASE_SERVICE_ACCOUNT  the JSON key from Firebase → Project settings → Service accounts
// Optional: PAY_TZ (default Europe/Berlin) for which day a payment belongs to.

const crypto = require('crypto');

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Same rules as parseAmount() in index.html: "12,50", "1.234,56", "€12.50", "12,50 €".
function parseAmount(raw) {
  let s = String(raw ?? '').replace(/[^\d.,-]/g, '');
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  if (!s.includes('.') && (s.match(/,/g) || []).length > 1) s = s.replace(/,/g, '');   // 1,00,000 (Indian grouping)
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc > -1) s = s.replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function cleanText(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function sha256hex(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }

function sameHash(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8'), y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

// ── Google access token from the service account (no npm packages needed)
async function getAccessToken(sa) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig })
  });
  if (!r.ok) throw new Error('token ' + r.status);
  return (await r.json()).access_token;
}

// ── Firestore REST values → plain JS
function fromValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
function fromFields(f) { const o = {}; for (const k in f) o[k] = fromValue(f[k]); return o; }
function toValue(x) {
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return { doubleValue: x };
  if (x && typeof x === 'object') { const fields = {}; for (const k in x) if (x[k] !== undefined) fields[k] = toValue(x[k]); return { mapValue: { fields } }; }
  return { nullValue: null };
}

function localDate(tz) {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const fail = (code, msg) => res.status(code).json({ ok: false, error: msg });
  try {
    if (req.method !== 'POST') return fail(405, 'Use POST');

    const uid = String((req.query && req.query.u) || '');
    if (!/^[A-Za-z0-9]{10,64}$/.test(uid)) return fail(400, 'Missing user');

    const auth = String(req.headers.authorization || '');
    const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (key.length < 32 || key.length > 200) return fail(401, 'Missing key');

    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
    if (!sa.client_email || !sa.private_key || !sa.project_id) return fail(500, 'Server not set up');
    const token = await getAccessToken(sa);
    const docPath = `projects/${sa.project_id}/databases/(default)/documents/users/${uid}`;
    const api = 'https://firestore.googleapis.com/v1/';

    // Read the budget to check the key and to pick account + category. Nothing is sent back.
    const r = await fetch(api + docPath, { headers: { Authorization: 'Bearer ' + token } });
    if (r.status === 404) return fail(401, 'Wrong key');
    if (!r.ok) throw new Error('read ' + r.status);
    const doc = fromFields((await r.json()).fields || {});
    const settings = doc.settings || {};
    if (!sameHash(sha256hex(key), settings.payKeyHash)) return fail(401, 'Wrong key');

    // Checked after the key on purpose: a manual run in Shortcuts (no payment, so no amount)
    // answers "Bad amount" only when the key is right, and "Wrong key" when it isn't.
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    body = body || {};
    const amount = parseAmount(body.amount);
    if (!(amount > 0 && amount < 10000)) return fail(400, 'Bad amount');
    const merchant = cleanText(body.merchant, 80) || 'Apple Pay';
    const card = cleanText(body.card, 80).toLowerCase();

    const date = localDate(process.env.PAY_TZ || 'Europe/Berlin');
    const [y, m] = date.split('-').map(Number);
    const month = MONTHS[m - 1] + ' ' + y;
    const data = doc.data || {};
    const accounts = Array.isArray(doc.accounts) ? doc.accounts : [];

    // Same shop + amount within 2 minutes → the automation fired twice; ignore.
    const nowMs = Date.now();
    const recent = ((data[month] || {}).daily || []).some(e =>
      e && e.src === 'applepay' && e.desc === merchant && e.amount === amount && e.at && nowMs - Date.parse(e.at) < 120000);
    if (recent) return res.status(200).json({ ok: true, duplicate: true });

    // Category and account from your last entry with the same shop name.
    let last = null;
    for (const mk in data) for (const e of ((data[mk] || {}).daily || [])) {
      if (e && String(e.desc || '').trim().toLowerCase() === merchant.toLowerCase() && (!last || e.date > last.date)) last = e;
    }
    const names = accounts.map(a => a && a.name).filter(Boolean);
    const byCard = card && names.find(n => card.includes(n.toLowerCase()) || n.toLowerCase().includes(card.split(' ')[0]));
    const bank = byCard || (last && last.bank) || settings.lastAccount || names[0] || 'Card';
    const category = (last && last.category) || 'Other Daily';

    const entry = {
      id: Date.now().toString(36) + crypto.randomBytes(4).toString('hex'),
      date, category, bank, desc: merchant, amount, src: 'applepay', at: new Date().toISOString()
    };

    // Append to data.<month>.daily without touching anything else in the document.
    const w = await fetch(api + `projects/${sa.project_id}/databases/(default)/documents:commit`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [{
        transform: { document: docPath, fieldTransforms: [{
          fieldPath: 'data.`' + month + '`.daily',
          appendMissingElements: { values: [toValue(entry)] }
        }] },
        currentDocument: { exists: true }
      }] })
    });
    if (!w.ok) throw new Error('write ' + w.status);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('pay failed:', e.message);
    return fail(500, 'Could not save');
  }
};
