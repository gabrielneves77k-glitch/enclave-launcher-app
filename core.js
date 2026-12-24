'use strict';
const fs = require('fs'), fsp = fs.promises, path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const dgram = require('dgram'), dns = require('dns'), net = require('net');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

let fetchFn = (u, o) => fetch(u, o);
let allowHttp = false;
exports.setFetch = f => { fetchFn = f; };
exports.setAllowHttp = v => { allowHttp = v; };

function needHttps(u) { if (!allowHttp && !/^https:\/\//i.test(u)) throw new Error('somente https'); }
async function getJson(url) {
  needHttps(url);
  const r = await fetchFn(url, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ao baixar versao.json');
  return JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
}
async function download(url, dest, onProg) {
  needHttps(url);
  const r = await fetchFn(url);
  if (!r.ok || !r.body) throw new Error('HTTP ' + r.status + ' ao baixar');
  const len = Number(r.headers.get('content-length')) || 0; let done = 0;
  const cnt = new Transform({ transform(c, e, cb) { done += c.length; if (onProg) onProg(done, len); cb(null, c); } });
  await pipeline(Readable.fromWeb(r.body), cnt, fs.createWriteStream(dest));
}
function sha256File(p) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha256'), s = fs.createReadStream(p);
    s.on('data', d => h.update(d)); s.on('error', rej); s.on('end', () => res(h.digest('hex').toUpperCase()));
  });
}
exports.getJson = getJson;
const exists = p => fs.existsSync(p);
function safe(root, base, rel) {
  const p = path.resolve(base, rel), r = path.resolve(root);
  if (!p.toLowerCase().startsWith(r.toLowerCase() + path.sep)) throw new Error('caminho nao permitido: ' + rel);
  return p;
}

// ---------- atualização de arquivos (skins etc.)
exports.sync = async function ({ base, gta, force, quick, have }, onStatus) {
  const m = await getJson(base + 'versao.json?' + Date.now());
  const ver = String(m.versao);
  if (quick && have && ver === have) return { ok: true, n: 0, ver, aviso: '' };
  const root = path.resolve(gta, 'modloader'); let n = 0;
  for (const f of (m.arquivos || [])) {
    const dest = safe(root, gta, f.caminho); let need = true;
    if (!force && exists(dest)) { if (!f.hash || (await sha256File(dest)) === String(f.hash).toUpperCase()) need = false; }
    if (!need) continue;
    if (onStatus) onStatus(f.caminho);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const tmp = dest + '.tmp'; let url = String(f.url);
    if (!/^https?:\/\//i.test(url)) url = base + url;
    await download(url, tmp);
    if (f.hash && (await sha256File(tmp)) !== String(f.hash).toUpperCase()) { await fsp.rm(tmp, { force: true }); throw new Error('arquivo corrompido: ' + f.caminho); }
    await fsp.rename(tmp, dest); n++;
  }
  for (const r of (m.remover || [])) await fsp.rm(safe(root, gta, r), { recursive: true, force: true });
  return { ok: true, n, ver, aviso: m.aviso || '' };
};

// ---------- leitor de zip (sem dependências, aceita zip64)
async function zipEntries(fh, size) {
  const tl = Math.min(size, 65557 + 22 + 20), buf = Buffer.alloc(tl);
  await fh.read(buf, 0, tl, size - tl);
  const i = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (i < 0) throw new Error('zip invalido');
  let total = buf.readUInt16LE(i + 10), cdSize = buf.readUInt32LE(i + 12), cdOff = buf.readUInt32LE(i + 16);
  if (total === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) {
    const j = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x06, 0x07]), i);
    if (j < 0) throw new Error('zip64 invalido');
    const h = Buffer.alloc(56); await fh.read(h, 0, 56, Number(buf.readBigUInt64LE(j + 8)));
    if (h.readUInt32LE(0) !== 0x06064b50) throw new Error('zip64 invalido');
    total = Number(h.readBigUInt64LE(32)); cdSize = Number(h.readBigUInt64LE(40)); cdOff = Number(h.readBigUInt64LE(48));
  }
  const cd = Buffer.alloc(cdSize); await fh.read(cd, 0, cdSize, cdOff);
  const out = []; let p = 0;
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
    const flags = cd.readUInt16LE(p + 8), method = cd.readUInt16LE(p + 10);
    let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), off = cd.readUInt32LE(p + 42);
    const nl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
    const name = cd.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nl);
    if (usize === 0xFFFFFFFF || csize === 0xFFFFFFFF || off === 0xFFFFFFFF) {
      let q = p + 46 + nl; const end = q + el;
      while (q + 4 <= end) {
        const id = cd.readUInt16LE(q), sz = cd.readUInt16LE(q + 2); let d = q + 4;
        if (id === 1) {
          if (usize === 0xFFFFFFFF) { usize = Number(cd.readBigUInt64LE(d)); d += 8; }
          if (csize === 0xFFFFFFFF) { csize = Number(cd.readBigUInt64LE(d)); d += 8; }
          if (off === 0xFFFFFFFF) { off = Number(cd.readBigUInt64LE(d)); d += 8; }
        }
        q += 4 + sz;
      }
    }
    out.push({ name, flags, method, csize, usize, off });
    p += 46 + nl + el + cl;
  }
  return out;
}
async function extractZip(zip, dir, onP) {
  const fh = await fsp.open(zip, 'r');
  let entries;
  try { entries = await zipEntries(fh, (await fh.stat()).size); } finally { await fh.close(); }
  let pre = null;
  for (const e of entries) {
    const fn = e.name.replace(/\\/g, '/');
    if (/(^|\/)samp\.exe$/i.test(fn)) { const d = fn.split('/').length; if (!pre || d < pre.d) pre = { d, strip: fn.slice(0, fn.length - 8) }; }
  }
  if (!pre) throw new Error('samp.exe nao encontrado dentro do pacote');
  const root = path.resolve(dir); let i = 0, lastP = -1;
  for (const e of entries) {
    i++;
    const fn = e.name.replace(/\\/g, '/');
    if (!fn.startsWith(pre.strip)) continue;
    const rel = fn.slice(pre.strip.length);
    if (!rel || rel.endsWith('/')) continue;
    if (e.flags & 1) throw new Error('zip protegido por senha');
    const dest = safe(root, root, rel);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    if (e.csize === 0) { await fsp.writeFile(dest, ''); }
    else {
      const lh = Buffer.alloc(30), f2 = await fsp.open(zip, 'r');
      try { await f2.read(lh, 0, 30, e.off); } finally { await f2.close(); }
      if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error('zip corrompido (' + rel + ')');
      const start = e.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const src = fs.createReadStream(zip, { start, end: start + e.csize - 1 });
      if (e.method === 8) await pipeline(src, zlib.createInflateRaw(), fs.createWriteStream(dest));
      else if (e.method === 0) await pipeline(src, fs.createWriteStream(dest));
      else throw new Error('compressao nao suportada no zip (' + e.method + ')');
    }
    const pc = Math.floor(100 * i / entries.length);
    if (pc !== lastP && onP) { lastP = pc; onP(pc); }
  }
}
exports.extractZip = extractZip;

// ---------- instalação da data original
exports.install = async function ({ base, dir }, onProg) {
  const m = await getJson(base + 'versao.json?' + Date.now());
  if (!m.pacote || !m.pacote.url) throw new Error('o pacote da data ainda nao foi publicado');
  let url = String(m.pacote.url); if (!/^https?:\/\//i.test(url)) url = base + url;
  await fsp.mkdir(dir, { recursive: true });
  const zip = path.join(dir, 'enclave_data.tmp'); let lp = -1;
  try {
    await download(url, zip, (d, t) => {
      const p = t ? Math.floor(100 * d / t) : 0, mb = Math.floor(d / 1048576);
      if (p !== lp || !t) { lp = p; onProg({ kind: 'download', p, mb, tot: Math.floor(t / 1048576) }); }
    });
    if (m.pacote.hash) {
      onProg({ kind: 'verify' });
      if ((await sha256File(zip)) !== String(m.pacote.hash).toUpperCase()) throw new Error('download corrompido (hash diferente)');
    }
    await extractZip(zip, dir, p => onProg({ kind: 'extract', p }));
    if (!exists(path.join(dir, 'samp.exe'))) throw new Error('samp.exe nao encontrado apos extrair');
  } finally { await fsp.rm(zip, { force: true }).catch(() => {}); }
  return { ok: true, ver: String(m.versao), aviso: m.aviso || '' };
};

// ---------- jogadores online (query UDP do SA-MP)
exports.queryServer = async function (host, port) {
  try {
    const { address } = await dns.promises.lookup(host, { family: 4 });
    const pkt = Buffer.from([0x53, 0x41, 0x4d, 0x50, ...address.split('.').map(Number), port & 255, port >> 8, 0x69]);
    return await new Promise(res => {
      const s = dgram.createSocket('udp4');
      const fin = v => { clearTimeout(t); try { s.close(); } catch (e) {} res(v); };
      const t = setTimeout(() => fin(null), 2500);
      s.once('message', m => fin(m.length >= 16 ? { players: m.readUInt16LE(12), max: m.readUInt16LE(14) } : null));
      s.once('error', () => fin(null));
      s.send(pkt, port, address, e => { if (e) fin(null); });
    });
  } catch (e) { return null; }
};

// ---------- Discord Rich Presence (named pipe, sem dependências)
exports.Rpc = class {
  constructor(cid, invite, log) { this.cid = cid; this.invite = invite; this.log = log || (() => {}); this.sock = null; this.ready = false; this.busy = false; this.timer = null; this.act = null; this.last = null; this.start = Math.floor(Date.now() / 1000); this.buf = Buffer.alloc(0); this.nf = false; }
  begin() { if (this.timer || !this.cid) return; this.log('iniciando Rich Presence'); this.tick(); this.timer = setInterval(() => this.tick(), 3000); }
  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const s = this.sock; this.sock = null;
    if (s) { try { if (this.ready) s.write(this.frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: crypto.randomUUID() })); } catch (e) {} setTimeout(() => s.destroy(), 300); }
    this.ready = false; this.last = null;
  }
  set(d, s) { this.act = [d, s]; this.flush(); }
  frame(op, o) { const b = Buffer.from(JSON.stringify(o), 'utf8'), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(b.length, 4); return Buffer.concat([h, b]); }
  async tick() {
    if (this.sock || this.busy) return; this.busy = true;
    let s = null; const codes = [];
    for (let i = 0; i < 10 && !s; i++) {
      s = await new Promise(r => { const c = net.connect('\\\\.\\pipe\\discord-ipc-' + i); c.once('connect', () => r(c)); c.once('error', e => { codes.push(i + ':' + (e.code || e.message)); r(null); }); });
    }
    this.busy = false;
    if (!s) { const k = codes.join(' '); if (this.nf !== k) { this.nf = k; this.log('nao conseguiu conectar ao discord. erros: ' + k); } return; }
    this.nf = false; this.sock = s; this.ready = false; this.last = null; this.buf = Buffer.alloc(0);
    this.log('discord encontrado, conectando');
    s.on('data', d => this.onData(s, d));
    s.on('error', () => {}); s.on('close', () => { if (this.sock === s) { this.sock = null; this.ready = false; this.last = null; } });
    s.write(this.frame(0, { v: 1, client_id: this.cid }));
  }
  onData(s, d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4);
      if (len < 0 || len > 65536) { s.destroy(); return; }
      if (this.buf.length < 8 + len) return;
      let j = {}; try { j = JSON.parse(this.buf.slice(8, 8 + len).toString('utf8')); } catch (e) {}
      this.buf = this.buf.slice(8 + len);
      if (op === 3) { s.write(this.frame(4, j)); continue; }
      if (j.evt === 'READY') { this.ready = true; this.log('discord conectado'); this.flush(); }
      else if (j.evt === 'ERROR') this.log('erro do discord: ' + JSON.stringify(j.data || j));
    }
  }
  flush() {
    if (!this.sock || !this.ready || !this.act) return;
    const key = this.act.join('|'); if (key === this.last) return; this.last = key;
    const activity = { details: this.act[0], state: this.act[1], timestamps: { start: this.start }, assets: { large_image: 'logo', large_text: 'Enclave Roleplay' }, buttons: [{ label: 'Discord do servidor', url: this.invite }] };
    this.sock.write(this.frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: crypto.randomUUID() }));
    this.log('atividade enviada: ' + key);
  }
};
