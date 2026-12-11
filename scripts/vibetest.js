const http = require('node:http'), { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const VIBE = `<!doctype html><html><head><meta charset=utf-8><title>Acme AI</title><style>
body{font-family:Inter,sans-serif;background:#0b0b1a;color:#fff;margin:0}
.glow{position:absolute;top:-100px;left:0;width:600px;height:600px;background:#6366f1;filter:blur(120px);opacity:.4}
.hero{background:linear-gradient(135deg,rgb(99,102,241),rgb(168,85,247));padding:80px;position:relative;width:1200px}
h1{font-size:56px;background:linear-gradient(90deg,#6366f1,#a855f7);-webkit-background-clip:text;background-clip:text;color:transparent}
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:2px;font-family:monospace}
.card{display:inline-block;width:280px;height:160px;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.2);margin:10px;background:#1a1a2e}
.glass{backdrop-filter:blur(12px);width:300px;height:100px;display:inline-block}
</style></head><body><div class=glow></div><div class=hero>
<span class=eyebrow>Introducing</span> <span class=eyebrow>New release</span>
<div>✨ New: AI everywhere</div><h1>Supercharge your workflow</h1>
<p>Unlock the power of seamless, all-in-one tools. Join thousands of happy teams. No credit card required. Transform your business.</p>
<button>🚀 Get started</button><h3>⚡ Fast</h3><h3>🔒 Secure</h3><h3>🎯 Precise</h3>
<div><div class=card></div><div class=card></div><div class=card></div><div class=card></div><div class=card></div><div class=card></div></div>
<div class=glass></div><div class=glass></div><p>10K+ users · 99.9% uptime</p><p>Free · Pro · Enterprise — Most popular</p></div></body></html>`;
const CLEAN = '<!doctype html><title>Receita de bolo</title><body style="font-family:Georgia"><h1>Bolo de cenoura</h1><p>Misture tudo e asse por 40 minutos.</p>';
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(q.headers.host.startsWith('vibe') ? VIBE : CLEAN); }).listen(8099);
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-vb-'));
const child = spawn(require(path.join(root, 'node_modules/electron')), ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9342', '--host-resolver-rules=MAP *.test 127.0.0.1:8099'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await (await fetch('http://127.0.0.1:9342/json')).json()).find(t => t.url.includes('index.html')); } catch {} }
  const ws = new WebSocket(ui.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const ev = e => new Promise(res => { const i = ++id; const h = m => { const j = JSON.parse(m.data); if (j.id === i) { ws.removeEventListener('message', h); res(j.result.result.value); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })); });
  const pages = async () => (await (await fetch('http://127.0.0.1:9342/json')).json()).filter(t => t.type === 'page' && !t.url.includes('index.html')).map(t => t.url);
  await sleep(1500);
  // filtro desligado: não alerta
  await ev(`window.beleleuweb.setSettings({privacy:{httpsOnly:false,doNotTrack:true,adblock:true,blockThirdPartyCookies:true,trimReferrer:true,clearOnExit:false}})`);
  await ev(`window.beleleuweb.go('http://vibe.test/')`); await sleep(4500);
  ok((await pages()).some(u => u.startsWith('http://vibe.test')), 'filtro desligado: página abre normalmente');
  await ev(`window.beleleuweb.setSettings({filters:{aiSites:true}})`);
  await ev(`window.beleleuweb.go('http://clean.test/')`); await sleep(4500);
  ok((await pages()).some(u => u.startsWith('http://clean.test')), 'site normal não recebe alerta');
  await ev(`window.beleleuweb.go('http://vibe.test/')`); await sleep(5000);
  const p = await pages(); ok(p.some(u => u.includes('vibe.html')), 'site vibecodado recebe alerta'); console.log(p.join('\n'));
  const t = (await (await fetch('http://127.0.0.1:9342/json')).json()).find(t => t.url.includes('vibe.html'));
  if (t) {
    const w2 = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => w2.onopen = r);
    const n = await new Promise(res => { w2.onmessage = m => res(JSON.parse(m.data).result.result.value); w2.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.querySelectorAll("li").length', returnByValue: true } })); });
    ok(n >= 5, `alerta lista ${n} sinais (>=5)`);
    await new Promise(res => { w2.onmessage = res; w2.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: 'document.getElementById("open").click()' } })); });
    await sleep(4500);
    ok((await pages()).some(u => u.startsWith('http://vibe.test')), '"Abrir mesmo assim" abre o site e não alerta de novo');
  }
  console.log(`${pass} ok, ${fail} falhas`); child.kill(); srv.close(); process.exit(fail ? 1 : 0);
})();
