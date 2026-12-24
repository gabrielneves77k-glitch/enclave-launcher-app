'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, net: enet, nativeImage, Menu } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');
const core = require('./core');
const CFG = Object.assign({}, require('./config'), { versaoLauncher: app.getVersion() });

app.setAppUserModelId('com.enclave.launcher');
if (!app.requestSingleInstanceLock()) { app.quit(); }
Menu.setApplicationMenu(null);
core.setFetch((u, o) => enet.fetch(u, o));

let win = null, rpc = null;
const ICON = path.join(__dirname, 'enclave.ico');
const LOGDIR = path.join(app.getPath('documents'), 'Enclave Roleplay Launcher', 'logs'), LOGF = path.join(LOGDIR, 'launcher.log');

// ---------- logs
function log(tag, t, lvl) {
  try {
    const d = new Date(), p = (n, l = 2) => String(n).padStart(l, '0');
    const ts = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
    fs.appendFileSync(LOGF, `[${ts}] [${lvl || 'INFO'}] [${tag}] ${t}\r\n`);
  } catch (e) {}
}
try {
  fs.mkdirSync(LOGDIR, { recursive: true });
  if (fs.existsSync(LOGF) && fs.statSync(LOGF).size > 1500000) fs.renameSync(LOGF, path.join(LOGDIR, 'launcher.old.log'));
} catch (e) {}
process.on('uncaughtException', e => log('ERRO', 'excecao: ' + (e && e.stack || e), 'ERRO'));
process.on('unhandledRejection', e => log('ERRO', 'promessa rejeitada: ' + (e && e.stack || e), 'ERRO'));

// ---------- configurações salvas (substitui o registro do launcher antigo)
const STORE = path.join(app.getPath('userData'), 'config.json');
let store = {};
try { store = JSON.parse(fs.readFileSync(STORE, 'utf8')); }
catch (e) {
  // primeira vez: traz as configurações do launcher antigo (.hta), se existirem
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\EnclaveLauncher'], { encoding: 'utf8', windowsHide: true });
      out.split(/\r?\n/).forEach(l => { const m = l.match(/^\s+(\w+)\s+REG_SZ\s+(.*)$/); if (m && ['gta', 'instdir', 'ver', 'nick', 'rpc'].includes(m[1])) store[m[1]] = m[2].trim(); });
    } catch (e2) {}
  }
}
function applyServer(s) {
  const ip = String(s.ip || '').trim(), porta = Number(s.porta) || CFG.porta;
  if (!/^[A-Za-z0-9.\-]{3,100}$/.test(ip) || !(porta >= 1 && porta <= 65535)) { log('SERVIDOR', 'ip/porta invalidos no versao.json, ignorado', 'ERRO'); return; }
  const nome = s.nome ? String(s.nome).slice(0, 40) : CFG.servidor;
  if (ip !== CFG.ip || porta !== CFG.porta || nome !== CFG.servidor) log('SERVIDOR', `servidor atualizado: ${CFG.ip}:${CFG.porta} -> ${ip}:${porta}`);
  CFG.ip = ip; CFG.porta = porta; CFG.servidor = nome;
  store.srv = JSON.stringify({ ip, porta, nome }); saveStore();
}
try { if (store.srv) applyServer(JSON.parse(store.srv)); } catch (e) {}
function saveStore() { try { fs.mkdirSync(path.dirname(STORE), { recursive: true }); fs.writeFileSync(STORE, JSON.stringify(store, null, 1)); } catch (e) { log('CFG', 'nao salvou config: ' + e.message, 'ERRO'); } }

// ---------- janela
function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 660, useContentSize: true, minWidth: 590, minHeight: 330,
    frame: false, show: false, backgroundColor: '#02061c', title: 'Enclave Roleplay Launcher',
    icon: nativeImage.createFromPath(ICON), fullscreenable: true, resizable: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false }
  });
  win.once('ready-to-show', () => { win.show(); log('JANELA', 'janela criada (frameless, icone proprio)'); });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { openUrl(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F11') { e.preventDefault(); toggleFull(); }
    if (i.key === 'Escape' && win.isFullScreen()) { e.preventDefault(); win.setFullScreen(false); }
  });
  win.on('closed', () => { win = null; });
}
function toggleFull() { if (!win) return; const v = !win.isFullScreen(); win.setFullScreen(v); log('JANELA', 'tela cheia: ' + v); }
function openUrl(u) { if (/^https:\/\//i.test(u)) shell.openExternal(u); }
function send(ch, d) { if (win && !win.isDestroyed()) win.webContents.send(ch, d); }

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  createWindow();
  log('LAUNCHER', `===== Launcher v${CFG.versaoLauncher} iniciado | ${os.release()} | data ${store.ver || 'nenhuma'} | servidor ${CFG.ip}:${CFG.porta}`);
  rpc = new core.Rpc(CFG.discordClientId, CFG.discord.convite, t => log('RPC', t));
});
app.on('window-all-closed', () => { if (rpc) rpc.stop(); app.quit(); });

// ---------- ponte com a interface
ipcMain.on('sync:cfg', e => { e.returnValue = Object.assign({}, CFG, { instPadrao: path.join(app.getPath('documents'), 'Enclave Roleplay') }); });
ipcMain.on('sync:get', (e, k) => { e.returnValue = store[k] == null ? '' : String(store[k]); });
ipcMain.on('sync:set', (e, k, v) => { store[k] = v; saveStore(); e.returnValue = true; });
ipcMain.on('sync:exists', (e, p) => { e.returnValue = !!p && fs.existsSync(p); });
ipcMain.on('sync:log', (e, tag, t, lvl) => { log(tag, t, lvl); e.returnValue = true; });

const H = {
  minimize: () => win && win.minimize(),
  close: () => win && win.close(),
  toggleFull: () => toggleFull(),
  openUrl: u => openUrl(u),
  confirm: async text => (await dialog.showMessageBox(win, { type: 'question', buttons: ['Continuar', 'Cancelar'], defaultId: 0, cancelId: 1, title: 'Enclave Launcher', message: text, noLink: true })).response === 0,
  pickFolder: async o => { const r = await dialog.showOpenDialog(win, { title: o.title, defaultPath: (o.def && fs.existsSync(o.def)) ? o.def : 'C:\\', properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? '' : r.filePaths[0]; },
  findGame: d => {
    // se escolheu a pasta de cima (ex.: C:\Games), procura o samp.exe até 3 níveis abaixo
    const walk = (p, n) => {
      if (fs.existsSync(path.join(p, 'samp.exe'))) return p;
      if (n === 0) return '';
      try { for (const f of fs.readdirSync(p, { withFileTypes: true })) { if (f.isDirectory()) { const r = walk(path.join(p, f.name), n - 1); if (r) return r; } } } catch (e) {}
      return '';
    };
    return walk(d, 3);
  },
  getAutostart: () => app.getLoginItemSettings().openAtLogin,
  setAutostart: on => { app.setLoginItemSettings({ openAtLogin: !!on }); return app.getLoginItemSettings().openAtLogin; },
  rpcStart: () => rpc && rpc.begin(),
  rpcStop: () => rpc && rpc.stop(),
  rpcSet: a => rpc && rpc.set(a[0], a[1]),
  post: o => { if (CFG.relatorioUrl) enet.fetch(CFG.relatorioUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) }).catch(() => {}); },
  manifest: async () => {
    try {
      const j = await Promise.race([core.getJson(CFG.updateUrl + 'versao.json?' + Date.now()), new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), 5000))]);
      if (j.servidor) applyServer(j.servidor);
      return { ok: true, servidor: { ip: CFG.ip, porta: CFG.porta, nome: CFG.servidor }, anuncio: j.anuncio || null, launcher: j.launcher || null };
    } catch (e) { log('SERVIDOR', 'nao leu o versao.json: ' + e.message, 'ERRO'); return { ok: false }; }
  },
  poll: () => core.queryServer(CFG.ip, CFG.porta),
  openLogs: () => { try { fs.mkdirSync(LOGDIR, { recursive: true }); } catch (e) {} log('LOGS', 'pasta de logs aberta pelo jogador'); if (fs.existsSync(LOGF)) shell.showItemInFolder(LOGF); else shell.openPath(LOGDIR); return true; },
  shortcut: () => {
    const lnk = path.join(app.getPath('desktop'), 'Enclave Roleplay.lnk');
    const ok = shell.writeShortcutLink(lnk, 'create', { target: process.execPath, cwd: path.dirname(process.execPath), icon: process.execPath, iconIndex: 0, appUserModelId: 'com.enclave.launcher', description: 'Enclave Roleplay' });
    log('ATALHO', ok ? 'atalho criado' : 'falhou', ok ? 'INFO' : 'ERRO'); return ok;
  },
  sync: async o => {
    try { return await core.sync({ base: CFG.updateUrl, gta: o.gta, force: o.force, quick: o.quick, have: o.have }, f => send('status', f)); }
    catch (e) { log('UPDATE', 'erro: ' + e.message, 'ERRO'); return { ok: false, err: e.message }; }
  },
  install: async o => {
    try { log('INSTALL', 'instalacao iniciada em ' + o.dir); const r = await core.install({ base: CFG.updateUrl, dir: o.dir }, p => send('install', p)); log('INSTALL', 'concluida'); return r; }
    catch (e) { log('INSTALL', 'falhou: ' + e.message, 'ERRO'); return { ok: false, err: e.message }; }
  },
  play: o => new Promise(res => {
    if (process.platform === 'win32') execFile('reg', ['add', 'HKCU\\Software\\SAMP', '/v', 'PlayerName', '/t', 'REG_SZ', '/d', o.nick, '/f'], { windowsHide: true }, () => {});
    log('GAME', `abrindo samp.exe em ${CFG.ip}:${CFG.porta}`);
    try {
      // "start" usa o mesmo mecanismo do Windows de abrir um programa (pede administrador se o samp.exe precisar)
      const c = spawn('cmd.exe', ['/c', `start "" /D "${o.gta}" samp.exe ${CFG.ip}:${CFG.porta}`], { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: 'ignore' });
      c.on('error', e => { log('GAME', 'erro ao abrir: ' + e.message, 'ERRO'); res({ ok: false, err: e.message }); });
      c.unref(); setTimeout(() => res({ ok: true }), 300);
    } catch (e) { log('GAME', 'erro ao abrir: ' + e.message, 'ERRO'); res({ ok: false, err: e.message }); }
  }),
  sysinfo: async g => {
    const o = { windows: `${os.type()} ${os.release()}`, ram: (os.totalmem() / 1073741824).toFixed(1) + ' GB', gpu: '?' };
    try { const gi = await app.getGPUInfo('basic'); const d = gi.gpuDevice && gi.gpuDevice[0]; if (d) o.gpu = (d.deviceString || ('vendor ' + d.vendorId)); } catch (e) {}
    if (g) {
      o.samp = fs.existsSync(path.join(g, 'samp.exe')) ? 'ok' : 'faltando';
      const ge = path.join(g, 'gta_sa.exe'); o.gtaexe = fs.existsSync(ge) ? `ok (${fs.statSync(ge).size} bytes)` : 'faltando';
      const cnt = d => { let n = 0; try { for (const f of fs.readdirSync(d, { withFileTypes: true })) n += f.isDirectory() ? cnt(path.join(d, f.name)) : 1; } catch (e) {} return n; };
      o.arquivos = cnt(path.join(g, 'modloader'));
    }
    return o;
  }
};
ipcMain.handle('call', async (e, name, arg) => { if (!H[name]) throw new Error('chamada desconhecida: ' + name); return await H[name](arg); });
