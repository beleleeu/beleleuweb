'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const logFile = path.join(__dirname, 'shot.log');
const log = (...a) => fs.appendFileSync(logFile, a.join(' ') + '\n');

fs.writeFileSync(logFile, '');
process.on('uncaughtException', e => log('EXC', e.stack));

app.whenReady().then(async () => {
  log('ready');
  const win = new BrowserWindow({
    width: 1320, height: 860, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'fake-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false
    }
  });
  win.webContents.on('console-message', (e, level, message) => log('CONSOLE', level, message));
  win.webContents.on('preload-error', (e, p, err) => log('PRELOAD', err && err.message));
  win.webContents.on('did-fail-load', (e, code, desc) => log('FAILLOAD', code, desc));
  await win.loadFile(path.join(__dirname, '../src/renderer/index.html'));
  log('loaded');
  await new Promise(r => setTimeout(r, 900));
  const img = await win.webContents.capturePage();
  const out = path.join(__dirname, 'shot.png');
  fs.writeFileSync(out, img.toPNG());
  log('saved', out, img.getSize().width + 'x' + img.getSize().height);
  app.quit();
}).catch(e => { log('ERR', e.stack); app.quit(); });
