const crypto = require('crypto');
// Run with: npm test   (no packages needed; Firestore and Google are mocked)
const path = require('path').join(__dirname, '..', 'api', 'pay.js');
const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ project_id:'budget-planner-57852', client_email:'x@y.iam.gserviceaccount.com', private_key: privateKey.export({type:'pkcs8',format:'pem'}) });
const KEY = 'k'.repeat(10) + crypto.randomBytes(24).toString('base64url');
const hash = crypto.createHash('sha256').update(KEY).digest('hex');
const sv = s => ({ stringValue:s }), dv = n => ({ doubleValue:n });
const entry = (d,c,b,desc,a,extra={}) => ({ mapValue:{ fields:{ date:sv(d), category:sv(c), bank:sv(b), desc:sv(desc), amount:dv(a), ...extra } } });
const month = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit'}).format(new Date()).split('-');
const mk = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+month[1]-1] + ' ' + month[0];
let daily = [ entry('2026-10-03','Groceries','Deutsche Bank','Rewe',23.47) ];
let commits = [];
global.fetch = async (url, opts={}) => {
  const ok = (j) => ({ ok:true, status:200, json: async () => j });
  if (url.includes('oauth2')) { 
    const a = new URLSearchParams(opts.body).get('assertion').split('.');
    const v = crypto.createVerify('RSA-SHA256').update(a[0]+'.'+a[1]).verify(crypto.createPublicKey(privateKey), Buffer.from(a[2],'base64url'));
    if (!v) throw new Error('bad jwt sig'); return ok({ access_token:'tok' }); }
  if (url.endsWith(':commit')) { commits.push(JSON.parse(opts.body)); return ok({}); }
  return ok({ fields: {
    settings: { mapValue:{ fields:{ payKeyHash: sv(hash), lastAccount: sv('Deutsche Bank') } } },
    accounts: { arrayValue:{ values:[ {mapValue:{fields:{name:sv('Deutsche Bank')}}}, {mapValue:{fields:{name:sv('Revolut')}}} ] } },
    data: { mapValue:{ fields:{ 'Oct 2026': { mapValue:{ fields:{ daily:{ arrayValue:{ values: daily } } } } },
                               [mk]: { mapValue:{ fields:{ daily:{ arrayValue:{ values: [entry('2026-11-20','Groceries','Revolut','Lidl',9.99,{src:sv('applepay'),at:sv(new Date().toISOString())})] } } } } } } } } } });
};
const handler = require(path);
const call = (method, q, auth, body) => new Promise(r => {
  const res = { _s:200, headers:{}, setHeader(k,v){this.headers[k]=v}, status(c){this._s=c;return this}, json(j){r({status:this._s,body:j})} };
  handler({ method, query:q, headers: auth ? { authorization:'Bearer '+auth } : {}, body }, res);
});
(async () => {
  const U = 'AbCdEfGhIjKlMnOp1234';
  const t = [];
  t.push(['GET rejected', (await call('GET',{u:U},KEY,{})).status === 405]);
  t.push(['no key rejected', (await call('POST',{u:U},'',{amount:'5'})).status === 401]);
  t.push(['wrong key rejected', (await call('POST',{u:U},'z'.repeat(43),{amount:'5',merchant:'X'})).status === 401 && commits.length === 0]);
  t.push(['bad amount rejected', (await call('POST',{u:U},KEY,{amount:'abc'})).status === 400]);
  t.push(['bad user id rejected', (await call('POST',{u:'../x'},KEY,{amount:'5'})).status === 400]);
  const r = await call('POST',{u:U},KEY,{ amount:'12,50 €', merchant:'Rewe', card:'Revolut Visa' });
  t.push(['correct key saves', r.status === 200 && r.body.ok === true && commits.length === 1]);
  const w = commits[0] && commits[0].writes[0];
  const f = w && w.transform.fieldTransforms[0].appendMissingElements.values[0].mapValue.fields;
  t.push(['writes only data.<month>.daily', w.transform.fieldTransforms[0].fieldPath === 'data.`' + mk + '`.daily' && w.currentDocument.exists === true && !w.update]);
  t.push(['amount 12.50', f.amount.doubleValue === 12.5]);
  t.push(['account from card = Revolut', f.bank.stringValue === 'Revolut']);
  t.push(['category learned from past Rewe = Groceries', f.category.stringValue === 'Groceries']);
  t.push(['id is letters/numbers only', /^[a-z0-9]+$/i.test(f.id.stringValue)]);
  const d = await call('POST',{u:U},KEY,{ amount:'9,99', merchant:'Lidl', card:'Revolut' });
  t.push(['double-fire ignored', d.body.duplicate === true && commits.length === 1]);
  const n = await call('POST',{u:U},KEY,{ amount:'4', merchant:'New Shop', card:'Apple Card' });
  const f2 = commits[1].writes[0].transform.fieldTransforms[0].appendMissingElements.values[0].mapValue.fields;
  t.push(['unknown shop → Other, falls back to last account', f2.category.stringValue === 'Other Daily' && f2.bank.stringValue === 'Deutsche Bank']);
  const bad = t.filter(x => !x[1]);
  t.forEach(x => console.log(x[1] ? 'ok  ' : 'FAIL', x[0]));
  console.log(bad.length ? bad.length + ' FAILED' : 'all server tests pass'); if (bad.length) process.exitCode = 1;
})();
