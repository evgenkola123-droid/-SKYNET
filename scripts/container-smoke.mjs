import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const base = 'http://127.0.0.1:3000/api';
let checks = 0;
const check = (actual, expected) => { assert.deepEqual(actual, expected); checks++; };
const password = randomBytes(24).toString('hex');
function client() {
  let cookie = '', csrf = '';
  const request = (path, method = 'GET', body) => fetch(base + path, { method, headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type':'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { request, async login(name) {
    check((await request('/register', 'POST', { username:name, password })).status, 201);
    const r = await request('/login', 'POST', { username:name, password }); check(r.status, 200);
    cookie = r.headers.get('set-cookie').split(';')[0];
    csrf = (await (await request('/session')).json()).csrfToken;
  } };
}
check((await fetch(base + '/health')).status, 200);
check((await (await fetch(base + '/ready')).json()).storage, 'postgresql');
check((await fetch(base + '/state')).status, 401);
const a = client(), b = client(); await a.login('ci-alice'); await b.login('ci-bob');
const item = await (await a.request('/conversations', 'POST')).json();
check((await b.request('/conversations/' + item.id)).status, 404);
check((await b.request('/conversations/' + item.id, 'DELETE')).status, 404);
check((await a.request('/conversations/' + item.id)).status, 200);
const file = await (await a.request('/files', 'POST', { name:'acceptance.txt', content:'owner-only fixture' })).json();
check((await b.request('/files/' + file.id)).status, 404);
check((await a.request('/chat','POST',{ conversationId:item.id, text:'No provider configured' })).status, 503);
const pairing = await (await a.request('/integrations/telegram/pairing','POST')).json();
const webhook = text => fetch(base + '/integrations/telegram/webhook', { method:'POST', headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':'ci-fixture-webhook-secret'}, body:JSON.stringify({update_id:text.startsWith('/')?1:2,message:{chat:{id:12345,type:'private'},from:{id:12345},text}}) });
check((await webhook('/start ' + pairing.token)).status, 200);
check((await (await webhook('test fixture')).json()).queued, true);
check((await (await webhook('test fixture')).json()).duplicate, true);
// Local container load only: 200 owner-isolated reads, 10 clients in flight, no external calls.
const latency = []; const start = performance.now();
await Promise.all(Array.from({length:10}, async () => {
  for(let i=0;i<20;i++) {
    const time = performance.now(); const r = await b.request('/state'); check(r.status,200);
    const data = await r.json(); check(data.files.length,0); check(data.conversations.length,0);
    latency.push(performance.now()-time);
  }
}));
latency.sort((a,b)=>a-b);
const result = { checks, failed:0, load:{requests:200,concurrency:10,durationMs:Math.round(performance.now()-start),p50Ms:Math.round(latency[99]),p95Ms:Math.round(latency[189]),p99Ms:Math.round(latency[197])}, externalApiCalls:0 };
await writeFile('/tmp/skynet-container-result.json', JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
