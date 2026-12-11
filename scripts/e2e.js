// E2E: lança o app com userData temporário e controla via CDP (porta 9333).
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ud-'));
const electron = require(path.join(root, 'node_modules/electron'));
const child = spawn(electron, ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9333'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

async function targets() { return (await fetch('http://127.0.0.1:9333/json')).json(); }
function conn(wsUrl) {
  const ws = new WebSocket(wsUrl); let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const opened = new Promise(r => (ws.onopen = r));
  return { opened, close: () => ws.close(), eval: async expr => { await opened; return new Promise(res => { const i = ++id; pend.set(i, res);
    ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); }).then(m => m.result && m.result.result && m.result.result.value); } };
}
(async () => {
  let ui;
  for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await targets()).find(t => t.url.includes('index.html')); } catch {} }
  if (!ui) { console.log('FAIL app não abriu'); child.kill(); process.exit(1); }
  const c = conn(ui.webSocketDebuggerUrl);
  const st = () => c.eval('new Promise(r=>{const off=window.beleleuweb.onState(s=>{off();r(s)});window.beleleuweb.reload&&0;})');
  await sleep(1500);
  // abre aba e vai para host inexistente
  await c.eval(`window.beleleuweb.go('https://dominio-que-nao-existe-xyz123.invalid')`);
  await sleep(4000);
  let t = (await targets()).filter(x => x.type === 'page');
  const err = t.find(x => x.url.includes('error.html'));
  ok(!!err, 'página de erro exibida para host inexistente');
  await c.eval(`window.beleleuweb.newTab()`); await sleep(1000);
  // busca na home usa engine configurada
  await c.eval(`window.beleleuweb.setSettings({searchEngine:'bing'})`); await sleep(300);
  await c.eval(`window.beleleuweb.newTab()`); await sleep(1500);
  t = (await targets()).filter(x => x.type === 'page');
  const home = t.find(x => x.url.includes('home.html') && x.url.includes('engine='));
  ok(!!home && decodeURIComponent(home.url).includes('bing.com'), 'home recebe engine do settings');
  if (home) {
    const h = conn(home.webSocketDebuggerUrl);
    const n = await h.eval(`document.querySelectorAll('.shortcut').length`);
    ok(n === 4, 'atalhos renderizados (' + n + ')');
    await h.eval(`document.getElementById('q').value='gatos fofos'; document.getElementById('searchForm').requestSubmit()`);
    await sleep(3500);
    t = (await targets()).filter(x => x.type === 'page');
    ok(t.some(x => x.url.includes('bing.com/search?q=gatos')), 'busca da home usa Bing');
    h.close();
  }
  // downloads: pause não deve exigir canResume
  const dl = await c.eval(`window.beleleuweb.downloadsApi.list()`);
  ok(Array.isArray(dl), 'downloads:list responde');
  c.close(); child.kill();
  console.log(`\n${pass} ok, ${fail} falhas`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERRO', e); child.kill(); process.exit(1); });
