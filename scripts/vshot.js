const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-vs-'));
const electron = require(path.join(root, 'node_modules/electron'));
const child = spawn(electron, ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9339'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await (await fetch('http://127.0.0.1:9339/json')).json()).find(t => t.url.includes('index.html')); } catch {} }
  const ws = new WebSocket(ui.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const send = (method, params) => new Promise(res => { const i = ++id; const h = m => { const j = JSON.parse(m.data); if (j.id === i) { ws.removeEventListener('message', h); res(j.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = e => send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }).then(r => r.result.value);
  const shot = async n => fs.writeFileSync(path.join(__dirname, n), Buffer.from((await send('Page.captureScreenshot', {})).data, 'base64'));
  await sleep(1500);
  await ev(`window.__errs=[];window.addEventListener('error',e=>window.__errs.push(e.message));window.addEventListener('unhandledrejection',e=>window.__errs.push(String(e.reason)));0`); await ev(`document.getElementById('btnVault').click()`); await sleep(800); console.log(await ev(`JSON.stringify({hidden:document.getElementById('panel').hidden,title:document.getElementById('panelTitle').textContent,body:document.getElementById('panelBody').innerHTML.slice(0,150),errs:window.__errs})`)); await shot('v1-setup.png');
  await ev(`window.beleleuweb.vault.create('Mestra-Forte-2026!x')`);
  for (const [s, u, p] of [['github.com', 'ana', 'abc'], ['banco.com.br', 'ana@x.com', 'Zq9#vL2!mXr8@tPw4']]) await ev(`window.beleleuweb.vault.save({site:'${s}',username:'${u}',password:'${p}'})`);
  await ev(`document.getElementById('btnVault').click()`); await sleep(300); await ev(`document.getElementById('btnVault').click()`); await sleep(800);
  await sleep(500); await shot('v2-list.png');
  await ev(`window.beleleuweb.go('http://example.com')`); await sleep(4000);
  const t = (await (await fetch('http://127.0.0.1:9339/json')).json()).filter(x => x.type === 'page').map(x => x.url);
  console.log(t.join('\n'));
  child.kill(); process.exit(0);
})();
