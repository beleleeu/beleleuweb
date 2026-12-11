const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ud-'));
const child = spawn(require(path.join(root, 'node_modules/electron')), ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9334'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await (await fetch('http://127.0.0.1:9334/json')).json()).find(t => t.url.includes('index.html')); } catch {} }
  await sleep(2500);
  const ws = new WebSocket(ui.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); };
  const call = (method, params) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const info = await call('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({top:document.getElementById('toolbar').getBoundingClientRect().top,sy:document.scrollingElement.scrollTop,bodyH:document.body.getBoundingClientRect().height,dpr:devicePixelRatio,h:document.getElementById('toolbar').getBoundingClientRect().height, w:innerWidth, ih:innerHeight, fonts:getComputedStyle(document.body).fontFamily, tabs:document.getElementById('tabs').children.length})` });
  console.log(info.result.result.value);
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(process.argv[2] || 'scripts/shot.png', Buffer.from(shot.result.data, 'base64'));
  ws.close(); child.kill(); process.exit(0);
})();
