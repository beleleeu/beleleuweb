'use strict';

/*
 * Cofre de senhas.
 * - Chave: scrypt (N=2^17, r=8, p=1) a partir da senha mestra + sal aleatório de 32 bytes.
 * - Cifra: AES-256-GCM, IV novo a cada gravação, versão/parâmetros autenticados (AAD).
 * - A senha mestra nunca é gravada. Sem ela, o arquivo não pode ser aberto (nem pelo app).
 * - Os dados só existem em memória enquanto o cofre estiver destrancado.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const KDF = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const AAD = Buffer.from('beleleuweb-vault-v1');
const MAX_ENTRIES = 5000;
const MAX_FIELD = 4096;

function derive(master, salt) {
  return crypto.scryptSync(master, salt, 32, KDF);
}

function str(value, max = MAX_FIELD) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

class Vault {
  constructor() {
    this.filePath = '';
    this.key = null;
    this.salt = null;
    this.entries = null;
    this.failures = 0;
    this.lockedUntil = 0;
    this.onLock = null;
    this.timer = null;
    this.idleMs = 5 * 60 * 1000;
  }

  exists() {
    return Boolean(this.filePath) && fs.existsSync(this.filePath);
  }

  status() {
    return { exists: this.exists(), unlocked: Boolean(this.key), waitMs: Math.max(0, this.lockedUntil - Date.now()) };
  }

  touch() {
    clearTimeout(this.timer);
    if (!this.key) return;
    this.timer = setTimeout(() => this.lock(), this.idleMs);
    if (this.timer.unref) this.timer.unref();
  }

  lock() {
    clearTimeout(this.timer);
    if (this.key) this.key.fill(0);
    this.key = null;
    this.entries = null;
    if (this.onLock) this.onLock();
  }

  strongEnough(master) {
    if (typeof master !== 'string' || master.length < 12) return false;
    const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(re => re.test(master)).length;
    return classes >= 3 || master.length >= 20;
  }

  create(master) {
    if (this.exists()) throw new Error('O cofre já existe.');
    if (!this.strongEnough(master)) {
      throw new Error('Senha mestra fraca: use 12+ caracteres com 3 tipos (maiúscula, minúscula, número, símbolo) ou uma frase de 20+ caracteres.');
    }
    this.salt = crypto.randomBytes(32);
    this.key = derive(master, this.salt);
    this.entries = [];
    this.save();
    this.touch();
  }

  unlock(master) {
    if (!this.exists()) throw new Error('Cofre inexistente.');
    const now = Date.now();
    if (now < this.lockedUntil) throw new Error(`Muitas tentativas. Aguarde ${Math.ceil((this.lockedUntil - now) / 1000)}s.`);
    let file;
    try {
      file = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      throw new Error('Arquivo do cofre corrompido.');
    }
    const salt = Buffer.from(file.salt, 'base64');
    const key = derive(typeof master === 'string' ? master : '', salt);
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'));
      decipher.setAAD(AAD);
      decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
      const plain = Buffer.concat([decipher.update(Buffer.from(file.ct, 'base64')), decipher.final()]);
      const data = JSON.parse(plain.toString('utf8'));
      plain.fill(0);
      this.entries = Array.isArray(data.entries) ? data.entries : [];
    } catch {
      key.fill(0);
      this.failures += 1;
      const delay = Math.min(60000, 1000 * 2 ** Math.min(this.failures, 6));
      this.lockedUntil = Date.now() + delay;
      throw new Error('Senha mestra incorreta.');
    }
    this.failures = 0;
    this.lockedUntil = 0;
    this.salt = salt;
    this.key = key;
    this.touch();
  }

  save() {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(AAD);
    const ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify({ entries: this.entries }), 'utf8')), cipher.final()]);
    const out = {
      v: 1,
      kdf: 'scrypt',
      salt: this.salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ct: ct.toString('base64')
    };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  need() {
    if (!this.key || !this.entries) throw new Error('Cofre trancado.');
    this.touch();
  }

  list() {
    this.need();
    return this.entries.map(e => ({
      id: e.id,
      site: e.site,
      username: e.username,
      note: e.note || '',
      updatedAt: e.updatedAt,
      weak: e.password.length < 10
    }));
  }

  find(id) {
    this.need();
    const entry = this.entries.find(e => e.id === id);
    if (!entry) throw new Error('Entrada não encontrada.');
    return entry;
  }

  secret(id) {
    return this.find(id).password;
  }

  upsert(input) {
    this.need();
    const data = input || {};
    const clean = {
      site: str(data.site, 300).trim(),
      username: str(data.username, 300),
      password: str(data.password),
      note: str(data.note, 1000)
    };
    if (!clean.site || !clean.password) throw new Error('Informe o site e a senha.');
    if (data.id) {
      const entry = this.find(data.id);
      Object.assign(entry, clean, { updatedAt: Date.now() });
    } else {
      if (this.entries.length >= MAX_ENTRIES) throw new Error('Limite de entradas atingido.');
      this.entries.push({ id: crypto.randomUUID(), ...clean, updatedAt: Date.now() });
    }
    this.save();
    return this.list();
  }

  remove(id) {
    this.need();
    this.entries = this.entries.filter(e => e.id !== id);
    this.save();
    return this.list();
  }

  changeMaster(oldMaster, newMaster) {
    this.need();
    const file = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    const check = derive(typeof oldMaster === 'string' ? oldMaster : '', Buffer.from(file.salt, 'base64'));
    const same = crypto.timingSafeEqual(check, this.key);
    check.fill(0);
    if (!same) throw new Error('Senha mestra atual incorreta.');
    if (!this.strongEnough(newMaster)) throw new Error('A nova senha mestra é fraca.');
    this.key.fill(0);
    this.salt = crypto.randomBytes(32);
    this.key = derive(newMaster, this.salt);
    this.save();
  }
}

function generate(options) {
  const o = options || {};
  const length = Math.min(128, Math.max(8, Number(o.length) || 20));
  const sets = [];
  if (o.lower !== false) sets.push('abcdefghijkmnopqrstuvwxyz');
  if (o.upper !== false) sets.push('ABCDEFGHJKLMNPQRSTUVWXYZ');
  if (o.digits !== false) sets.push('23456789');
  if (o.symbols !== false) sets.push('!@#$%^&*()-_=+[]{};:,.?');
  if (!sets.length) sets.push('abcdefghijkmnopqrstuvwxyz');
  const all = sets.join('');
  const chars = sets.map(set => set[crypto.randomInt(set.length)]);
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

module.exports = { Vault, generate };
