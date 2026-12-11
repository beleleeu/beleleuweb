const { spawn } = require('node:child_process');
const path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..');
const adblock = process.argv[2] !== 'off';
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-yt-'));
const electron = require(path.join(root, 'node_modules/electron'));
const child = spawn(electron, ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9337'], { cwd: root, stdio: ['ignore','pipe','pipe'] });
let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const J = async () => { try { return await (await fetch('http://127.0.0.1:9337/json')).json(); } catch (e) { console.log('APP MORTO', child.exitCode, log.slice(-1500)); process.exit(1); } };
function ev(url, expr) { return new Promise(async res => { const ws = new WebSocket(url); await new Promise(r => ws.onopen = r); ws.onmessage = m => { const j = JSON.parse(m.data); if (j.id === 1) { ws.close(); res(j.result.result ? j.result.result.value : j); } }; ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); }); }
(async () => {
  let ui; for (let i = 0; i < 40 && !ui; i++) { await sleep(500); try { ui = (await J()).find(t => t.url.includes('index.html')); } catch {} }
  await ev(ui.webSocketDebuggerUrl, `window.beleleuweb.setSettings({privacy:{adblock:${adblock}}})`);
  if (adblock) await sleep(25000); console.log('vivo antes de navegar', child.exitCode);
  await ev(ui.webSocketDebuggerUrl, `window.beleleuweb.go('https://www.youtube.com/watch?v=jNQXAC9IVRw')`);
  for (let i=0;i<15;i++){ await sleep(1000); if (child.exitCode!==null){ console.log('morreu aos', i,'s'); break; } }
  const t = (await J()).find(x => x.url.includes('youtube.com'));
  console.log('url', t && t.url); console.log(log.slice(-800));
  if (t) console.log(await ev(t.webSocketDebuggerUrl, `(()=>{const v=document.querySelector('video');return JSON.stringify({video:!!v,ready:v&&v.readyState,err:v&&v.error&&v.error.message,t:v&&v.currentTime,paused:v&&v.paused,title:document.title,h1:(document.querySelector('h1')||{}).innerText,body:document.body.innerText.slice(0,200)})})()`));
  child.kill(); process.exit(0);
})();
