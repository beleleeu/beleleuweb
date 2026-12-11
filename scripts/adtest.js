const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ad-'));
const electron = require(path.join(root, 'node_modules/electron'));
const child = spawn(electron, ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9336'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; child.stdout.on('data', d => log += d); child.stderr.on('data', d => log += d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let ui;
  for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await (await fetch('http://127.0.0.1:9336/json')).json()).find(t => t.url.includes('index.html')); } catch {} }
  for (let i = 0; i < 60 && !fs.existsSync(path.join(ud, 'adblock-engine.bin')); i++) await sleep(1000);
  console.log('engine cache:', fs.existsSync(path.join(ud, 'adblock-engine.bin')));
  await sleep(1500);
  const ws = new WebSocket(ui.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  const ev = e => new Promise(res => { ws.onmessage = m => { const j = JSON.parse(m.data); if (j.id === 1) res(j.result.result.value); }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })); });
  await ev(`window.beleleuweb.go('https://example.com')`);
  await sleep(3000);
  const t = (await (await fetch('http://127.0.0.1:9336/json')).json()).find(x => x.url.includes('example.com'));
  const w2 = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => w2.onopen = r);
  const r = await new Promise(res => { w2.onmessage = m => { const j = JSON.parse(m.data); if (j.id === 2) res(j.result.result.value); }; w2.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: `Promise.all(['https://googleads.g.doubleclick.net/pagead/id','https://example.com/'].map(u=>fetch(u,{mode:'no-cors'}).then(()=>'ok').catch(()=>'blocked'))).then(a=>a.join(','))`, awaitPromise: true, returnByValue: true } })); });
  console.log('doubleclick,example =>', r);
  console.log('log:', log.split('\n').filter(l => /adblock/i.test(l)).join('|') || '(sem erro)');
  child.kill(); process.exit(0);
})();
