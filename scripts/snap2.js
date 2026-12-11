// Capturas de UI/home/configurações em vários temas e modos (CDP).
const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-ud-'));
const child = spawn(require(path.join(root, 'node_modules/electron')), ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9335'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const targets = async () => (await (await fetch('http://127.0.0.1:9335/json')).json()).filter(t => t.type === 'page');
function conn(u) {
  const ws = new WebSocket(u); let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); };
  const open = new Promise(r => (ws.onopen = r));
  const call = async (method, params) => { await open; return new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }); };
  return { call, close: () => ws.close(), ev: async x => (await call('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value,
    shot: async f => fs.writeFileSync(f, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) };
}
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await targets()).find(t => t.url.includes('index.html')); } catch {} }
  await sleep(2000);
  const c = conn(ui.webSocketDebuggerUrl);
  const out = process.argv[2] || path.join(root, 'scripts');
  const combos = [['dark', 'normal'], ['light', 'glass']];
  for (const [theme, mode] of combos) {
    await c.ev(`window.beleleuweb.setSettings({theme:'${theme}',mode:'${mode}'})`);
    await sleep(1800);
    const home = (await targets()).find(t => t.url.includes('home.html'));
    if (home) { const h = conn(home.webSocketDebuggerUrl); await h.shot(path.join(out, `home-${theme}-${mode}.png`)); h.close(); }
    console.log(theme,mode,await c.ev(`document.getElementById('btnSettings').click(); document.getElementById('settingsModal').hidden+'|'+document.getElementById('settingsBody').children.length+'|'+document.body.className`));
    await sleep(700);
    await c.shot(path.join(out, `ui-${theme}-${mode}.png`));
    await c.ev(`document.getElementById('settingsClose').click()`);
    await sleep(200);
  }
  c.close(); child.kill(); process.exit(0);
})();
