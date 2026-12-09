const crypto = require('crypto');
// Run with: npm test   (no packages needed; Firestore and Google are mocked)
const path = require('path').join(__dirname, '..', 'api', 'pay.js');
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id:'p', client_email:'x@y', private_key: privateKey.export({type:'pkcs8',format:'pem'}) });
const KEY = 'k'.repeat(40), hash = crypto.createHash('sha256').update(KEY).digest('hex');
const sv = s => ({ stringValue:s });
const store = {}; // month -> [mapValue entries]
let commits = 0;
global.fetch = async (url, opts={}) => {
  const ok = j => ({ ok:true, status:200, json: async () => j });
  if (url.includes('oauth2')) return ok({ access_token:'t' });
  if (url.endsWith(':commit')) { commits++;
    for (const ft of JSON.parse(opts.body).writes[0].transform.fieldTransforms) {
      const m = ft.fieldPath.match(/`(.+)`/)[1]; (store[m] = store[m] || []).push(...ft.appendMissingElements.values); }
    return ok({}); }
  const dataFields = {}; for (const m in store) dataFields[m] = { mapValue:{ fields:{ daily:{ arrayValue:{ values: store[m] } } } } };
  return ok({ fields: { settings:{ mapValue:{ fields:{ payKeyHash: sv(hash) } } },
    accounts:{ arrayValue:{ values:[{mapValue:{fields:{name:sv('Deutsche Bank')}}},{mapValue:{fields:{name:sv('Expatrio')}}}] } },
    data:{ mapValue:{ fields: dataFields } } } });
};
const handler = require(path);
const call = (body, auth = KEY) => new Promise(r => {
  const res = { _s:200, setHeader(){}, status(c){this._s=c;return this}, json(j){r({status:this._s,body:j})} };
  handler({ method:'POST', query:{u:'AaLkJX9j76hY7jz2sELKomztvnz2'}, headers:{ authorization:'Bearer '+auth }, body }, res);
});
const all = () => Object.values(store).flat().map(v => v.mapValue.fields);
const iso = (minAgo) => { const d = new Date(Date.now() - minAgo*60000); return d.toISOString(); };
(async () => {
  const t = [];
  const t1 = iso(60), t2 = iso(30);
  // at the shop: line sent immediately
  let r = await call(`${t1}|2,07 €|Bistro 2|Expatrio Card\n`);
  t.push(['single queue line saves → {ok:true}', r.body.ok === true && r.body.saved === undefined && all().length === 1]);
  // later sync sends the whole queue (old line again + one that never got through)
  r = await call(`${t1}|2,07 €|Bistro 2|Expatrio Card\n${t2}|7,46|Oase | market|Deutsche Bank\n\n`);
  t.push(['sync: old one skipped, new one saved', r.body.saved === 1 && r.body.duplicates === 1 && all().length === 2]);
  const oase = all().find(e => e.amount.doubleValue === 7.46);
  t.push(['shop name with | kept', oase.desc.stringValue === 'Oase | market']);
  t.push(['account from card', oase.bank.stringValue === 'Deutsche Bank' && all()[0].bank.stringValue === 'Expatrio']);
  t.push(['payment time kept (not sync time)', oase.at.stringValue.slice(0,16) === t2.slice(0,16)]);
  // sync again: nothing new
  r = await call(`${t1}|2,07 €|Bistro 2|Expatrio\n${t2}|7,46|Oase | market|Deutsche Bank\n`);
  t.push(['resync saves nothing', r.body.saved === 0 && r.body.duplicates === 2 && commits === 2]);
  // JSON at the shop, then same payment from queue → once
  const t3 = iso(5);
  r = await call({ amount:'18,27', merchant:'Kaufland', card:'Deutsche Bank', at:t3 });
  r = await call(`${t3}|18,27|Kaufland|Deutsche Bank`);
  t.push(['JSON + queue copy saved once', all().filter(e => e.desc.stringValue === 'Kaufland').length === 1 && r.body.duplicate === true]);
  // empty queue
  r = await call('');            t.push(['empty queue ok, saved 0', r.status === 200 && r.body.saved === 0]);
  r = await call('\n\n');        t.push(['blank lines ok', r.status === 200 && r.body.saved === 0]);
  // manual run with no amount → Bad amount (key test still works)
  r = await call(`${iso(0)}||Merchant|Card`); t.push(['manual run line → ok, skipped 1, note Bad amount', r.status === 200 && r.body.ok === true && r.body.saved === 0 && r.body.skipped === 1 && r.body.note === 'Bad amount']);
  r = await call(`${iso(0)}||Merchant|Card\n${iso(7)}|2,50|Bakery|Expatrio`); t.push(['test line + real line: real saved, test skipped', r.body.saved === 1 && r.body.skipped === 1 && all().some(e => e.desc.stringValue === 'Bakery')]);
  r = await call({ amount:'', merchant:'X' }); t.push(['JSON manual run still Bad amount (400)', r.status === 400 && r.body.error === 'Bad amount']);
  r = await call(`${iso(0)}||X|Y`, 'z'.repeat(40)); t.push(['wrong key still Wrong key', r.status === 401]);
  // bad / old / future times → now
  r = await call(`not a date|3,00|Edeka|Deutsche Bank`);
  const ed = all().find(e => e.desc.stringValue === 'Edeka');
  t.push(['bad time → now', ed && Math.abs(Date.parse(ed.at.stringValue) - Date.now()) < 60000]);
  r = await call(`2020-01-01T10:00:00Z|4,00|Rewe|x\n${new Date(Date.now()+86400000).toISOString()}|5,00|Netto|x`);
  t.push(['very old and future → now', r.body.saved === 2 && all().filter(e => ['Rewe','Netto'].includes(e.desc.stringValue)).every(e => Math.abs(Date.parse(e.at.stringValue) - Date.now()) < 60000)]);
  // payment late at night lands in its own month/day (Berlin)
  r = await call(`2026-11-30T23:30:00+01:00|1,00|Late|x`);
  // (only checked when within 30 days of now)
  const late = all().find(e => e.desc.stringValue === 'Late');
  if (Date.now() - Date.parse('2026-11-30T23:30:00+01:00') < 30*86400000) t.push(['Berlin date for late payment', late.date.stringValue === '2026-11-30' && store['Nov 2026'].some(v => v.mapValue.fields.desc.stringValue === 'Late')]);
  // garbage lines among good ones
  r = await call(`hello\n${iso(2)}|abc|X|y\n${iso(3)}|1,50|DM|Expatrio`);
  t.push(['bad lines skipped, good saved', r.status === 200 && r.body.ok === true && all().some(e => e.desc.stringValue === 'DM')]);
  let bad = 0; for (const [n, ok] of t) { console.log((ok ? 'ok   ' : 'FAIL ') + n); if (!ok) bad++; }
  console.log(bad ? bad + ' FAILED' : 'all queue tests pass'); if (bad) process.exitCode = 1;
})();
