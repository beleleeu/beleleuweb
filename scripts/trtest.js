const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-t-'));
const child = spawn(require(path.join(root, 'node_modules/electron')), ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9340'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await (await fetch('http://127.0.0.1:9340/json')).json()).find(t => t.url.includes('index.html')); } catch {} }
  const ws = new WebSocket(ui.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const send = (m, p) => new Promise(res => { const i = ++id; const h = x => { const j = JSON.parse(x.data); if (j.id === i) { ws.removeEventListener('message', h); res(j.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = e => send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }).then(r => r.result.value);
  await sleep(1500);
  console.log(JSON.stringify(await ev(`window.beleleuweb.translate.text('Hello, how are you today?','pt','auto')`)));
  console.log(JSON.stringify(await ev(`window.beleleuweb.translate.text('x','xx','auto')`)));
  await ev(`document.getElementById('btnTranslate').click()`); await sleep(600);
  fs.writeFileSync(path.join(__dirname, 't.png'), Buffer.from((await send('Page.captureScreenshot', {})).data, 'base64'));
  child.kill(); process.exit(0);
})();
