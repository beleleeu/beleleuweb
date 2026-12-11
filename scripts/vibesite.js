const { spawn } = require('node:child_process'), path = require('node:path'), os = require('node:os'), fs = require('node:fs');
const root = path.join(__dirname, '..'), vibe = require('../src/main/vibe');
const url = process.argv[2];
const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-vs-'));
const child = spawn(require(path.join(root, 'node_modules/electron')), ['.', `--user-data-dir=${ud}`, '--remote-debugging-port=9343'], { cwd: root, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cdp = async (t, expr) => { const w = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => w.onopen = r); const v = await new Promise(res => { w.onmessage = m => res(JSON.parse(m.data)); w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })); }); w.close(); return v.result && v.result.result ? v.result.result.value : v; };
(async () => {
  let list; for (let i = 0; i < 40; i++) { await sleep(500); try { list = await (await fetch('http://127.0.0.1:9343/json')).json(); if (list.some(t => t.url.includes('index.html'))) break; } catch {} }
  const ui = list.find(t => t.url.includes('index.html'));
  await cdp(ui, `window.beleleuweb.go(${JSON.stringify(url)})`); await sleep(7000);
  const pg = (await (await fetch('http://127.0.0.1:9343/json')).json()).find(t => t.type === 'page' && !t.url.includes('index.html'));
  console.log('page:', pg.url);
  console.log('hits:', JSON.stringify(await cdp(pg, vibe.detectCode(1200))));
  console.log(await cdp(pg, `(function(){var b=document.body,s=getComputedStyle(b);var h=document.querySelector('h1,h2');return JSON.stringify({font:s.fontFamily,hfont:h&&getComputedStyle(h).fontFamily,els:document.querySelectorAll('*').length,text:(b.innerText||'').slice(700,3800),css:Array.from(document.querySelectorAll('button,a,h1,h2,h3,section,div')).slice(0,400).map(function(e){var s=getComputedStyle(e);return (s.backgroundImage!=='none'?'BG:'+s.backgroundImage.slice(0,70):'')+(s.boxShadow!=='none'?' SH':'')+(parseFloat(s.borderTopLeftRadius)>=8?' R'+s.borderTopLeftRadius:'')}).filter(Boolean).slice(0,25)})})()`));
  child.kill(); process.exit(0);
})();
