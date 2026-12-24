(function () {
'use strict';
var api = window.api, CFG = api.cfg, call = api.call;
function $(i) { return document.getElementById(i); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
function log(tag, t, lvl) { api.log(tag, String(t), lvl || 'INFO'); }
function rd(k) { return api.get(k); }
function wr(k, v) { api.set(k, String(v)); }
function z(n) { return (n < 10 ? '0' : '') + n; }
function nowStr() { var d = new Date(); return z(d.getDate()) + '/' + z(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()); }
var lastErr = '', busy = false;
function st(t, e) { $('st').innerHTML = esc(t); $('st').className = e ? 'err' : ''; $('ist').innerHTML = esc(t); $('ist').className = e ? 'err' : ''; }
function msg(t, e) { st(t, e); $('mst').innerHTML = esc(t); $('mst').className = 'mut sm' + (e ? ' err' : ''); }
function post(o) { call('post', o); }
function openUrl(u) { call('openUrl', u); }

// ---- estado da tela
function refreshFooter() { var v = rd('ver'), t = 'Data ' + (v ? 'v' + v : '—') + ' | Launcher v' + CFG.versaoLauncher; $('ftv').innerHTML = t; $('cver').innerHTML = 'Launcher v' + CFG.versaoLauncher + ' · Data ' + (v ? 'v' + v : '—'); }
function refreshPath() { $('gp').innerText = rd('gta') || 'Nenhuma pasta selecionada'; }
function sampOk(dir) { return !!dir && api.exists(dir + '\\samp.exe'); }
function gameOk() { return sampOk(rd('gta')); }
function instDir() { return rd('instdir') || CFG.instPadrao; }
function refreshState() {
  var ok = gameOk(); $('pInst').style.display = ok ? 'none' : 'block'; $('pPlay').style.display = ok ? 'block' : 'none';
  $('ipath').innerText = instDir(); $('ftt').innerHTML = ok ? 'JOGO ATUALIZADO' : 'JOGO NÃO INSTALADO'; $('ftd').className = ok ? 'dot' : 'dot off';
}

// ---- janela
var full = false;
function fit() {
  var w = document.documentElement.clientWidth || 1180, h = document.documentElement.clientHeight || 660, sc = Math.min(w / 1180, h / 660), t = $('stage').style;
  if (!(sc > 0)) sc = 1;
  t.transform = 'scale(' + sc + ')'; t.left = Math.round((w - 1180 * sc) / 2) + 'px'; t.top = Math.round((h - 660 * sc) / 2) + 'px';
}
$('fillbg').style.backgroundImage = 'url(' + $('bg').getAttribute('src') + ')';
window.addEventListener('resize', fit); fit();
$('mx').onclick = function () { call('toggleFull'); };
$('mn').onclick = function () { call('minimize'); };
$('cl').onclick = function () { call('close'); };

// ---- painel de configurações
function modal(on) { document.body.className = on ? 'modal' : ''; }
function openCfg() { refreshPath(); modal(true); $('ov').className = 'show'; $('cfg').className = 'open'; }
function closeCfg() { modal(false); $('ov').className = ''; $('cfg').className = ''; }
$('gear').onclick = openCfg; $('cx').onclick = closeCfg; $('ov').onclick = closeCfg;
function pickFolder() {
  call('pickFolder', { title: 'Selecione a pasta do GTA San Andreas (a que tem o samp.exe)', def: rd('gta') || 'C:\\' }).then(function (p) {
    if (!p) return;
    function bad() { $('cfgst').innerHTML = 'samp.exe não encontrado nessa pasta.'; $('cfgst').className = 'mut err'; st('samp.exe não encontrado nessa pasta.', true); }
    function ok(d) { wr('gta', d); log('GAME', 'pasta do jogo escolhida: ' + d); refreshPath(); refreshState(); $('cfgst').innerHTML = 'Pronto para jogar.'; $('cfgst').className = 'mut'; st('Pasta do GTA salva'); }
    if (sampOk(p)) { ok(p); return; }
    call('findGame', p).then(function (f) { if (f) ok(f); else bad(); });
  });
}
$('pick').onclick = pickFolder;
function swSet(id, on) { $(id).className = 'sw' + (on ? ' on' : ''); }
call('getAutostart').then(function (v) { swSet('sw1', v); });
$('sw1').onclick = function () { var on = $('sw1').className.indexOf('on') >= 0; call('setAutostart', !on).then(function (v) { swSet('sw1', v); }); };

// ---- Discord Rich Presence
function rpcOn() { return rd('rpc') != '0'; }
function rpcSet(a) { if (CFG.discordClientId && rpcOn()) call('rpcSet', a); }
function rpcStart() { if (CFG.discordClientId && rpcOn()) { call('rpcStart'); rpcSet(CFG.discord.idle); } }
swSet('sw2', rpcOn());
$('sw2').onclick = function () {
  if (!CFG.discordClientId) { msg('Rich Presence ainda não configurado (discordClientId).', true); return; }
  if (rpcOn()) { wr('rpc', '0'); swSet('sw2', false); call('rpcStop'); }
  else { wr('rpc', '1'); swSet('sw2', true); setTimeout(rpcStart, 500); }
};

// ---- atualização
api.on('status', function (f) { msg('Baixando: ' + f); });
function sync(g, force, done, quick) {
  if (busy) return; busy = true;
  log('UPDATE', (quick ? 'verificacao rapida' : force ? 'reparo completo' : 'verificacao completa') + ' (data atual: ' + (rd('ver') || 'nenhuma') + ')');
  call('sync', { gta: g, force: force, quick: quick, have: rd('ver') }).then(function (r) { busy = false; if (!r.ok) lastErr = r.err; done(r); })
    .catch(function (e) { busy = false; lastErr = String(e.message || e); done({ ok: false, err: lastErr }); });
}
function showBox(title, aviso, next) {
  var items = String(aviso || '').split('|'), h = '';
  for (var i = 0; i < items.length; i++) { var t = items[i].replace(/^\s+|\s+$/g, ''); if (t) h += '<li>' + esc(t) + '</li>'; }
  if (!h) h = '<li>Arquivos do jogo atualizados.</li>';
  $('mv').innerHTML = esc(title); $('ml').innerHTML = h; $('mo').style.display = 'block'; modal(true);
  $('mok').onclick = function () { $('mo').style.display = 'none'; modal(false); if (next) next(); };
}
function showNotes(r, next) { showBox('DATA V' + r.ver, r.aviso, next); }
function vcmp(a, b) { var x = String(a).split('.'), y = String(b).split('.'); for (var i = 0; i < 3; i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d; } return 0; }
function showAnnouncements(m) {
  var steps = [], L = m.launcher, A = m.anuncio;
  if (L && L.versao && vcmp(L.versao, CFG.versaoLauncher) > 0 && rd('lnc') != String(L.versao)) steps.push(function (next) {
    showBox('NOVA VERSÃO DO LAUNCHER V' + L.versao, L.aviso || 'Existe uma versão nova do launcher.|Clique em OK para abrir a página de download.', function () { wr('lnc', L.versao); if (L.url) openUrl(L.url); next(); });
  });
  if (A && A.id && rd('anuncio') != String(A.id)) steps.push(function (next) {
    showBox(String(A.titulo || 'AVISO').toUpperCase(), A.texto || '', function () { wr('anuncio', A.id); next(); });
  });
  (function run() { var s = steps.shift(); if (s) s(run); })();
}
function applyResult(r, next, quick) {
  var prev = rd('ver'), changed = (r.ver && r.ver != prev);
  log('UPDATE', 'resultado: data ' + (r.ver || '?') + ', ' + r.n + ' arquivo(s) baixado(s)' + (changed ? ' (nova versao)' : ' (sem mudanca)'));
  if (r.ver) wr('ver', r.ver); refreshFooter();
  if (changed) {
    post({ tipo: 'relatorio', nick: rd('nick'), de: prev || 'nenhuma', para: r.ver, arquivos: r.n, aviso: r.aviso, quando: nowStr(), iso: new Date().toISOString(), launcher: CFG.versaoLauncher });
    showNotes(r, next);
  } else { msg(r.n > 0 ? 'Atualizado (' + r.n + ' arquivo(s))' : 'Tudo atualizado'); if (quick) next(); else setTimeout(next, 600); }
}
function needGta() { var g = rd('gta'); if (!sampOk(g)) { msg('Instale o jogo primeiro.', true); return ''; } return g; }
function needSite() { if (!CFG.updateUrl) { msg('Atualização automática ainda não configurada (updateUrl).', true); return false; } return true; }
$('r_upd').onclick = function () {
  var g = needGta(); if (!g || !needSite() || busy) return; msg('Verificando atualizações...');
  sync(g, false, function (r) { if (!r.ok) { log('UPDATE', 'falha: ' + r.err, 'ERRO'); msg('Falha ao atualizar: ' + r.err.substring(0, 70), true); return; } applyResult(r, function () { msg('Tudo atualizado'); }); });
};
$('r_fix').onclick = function () {
  var g = needGta(); if (!g || !needSite() || busy) return;
  call('confirm', 'Reinstalar todos os arquivos da data do jogo? Isso baixa tudo de novo.').then(function (ok) {
    if (!ok) return; msg('Reparando arquivos...');
    sync(g, true, function (r) { if (!r.ok) { log('UPDATE', 'falha no reparo: ' + r.err, 'ERRO'); msg('Falha no reparo: ' + r.err.substring(0, 70), true); return; } if (r.ver) wr('ver', r.ver); refreshFooter(); msg('Reparo concluído (' + r.n + ' arquivo(s))'); });
  });
};

// ---- diagnóstico
$('r_dia').onclick = function () {
  if (!CFG.relatorioUrl) { msg('Envio ainda não configurado (relatorioUrl).', true); return; }
  call('confirm', 'Enviar diagnóstico para a administração?\n\nSerá enviado: seu nick, versões do launcher e da data, Windows, memória RAM, placa de vídeo, se o GTA/SAMP foram encontrados, quantidade de arquivos da data e o último erro.\nNenhuma senha ou arquivo pessoal é enviado.').then(function (ok) {
    if (!ok) return; var g = rd('gta');
    call('sysinfo', g).then(function (s) {
      var o = { tipo: 'diagnostico', nick: rd('nick'), launcher: CFG.versaoLauncher, data: rd('ver') || 'nenhuma', quando: nowStr(), iso: new Date().toISOString(), servidor: $('sc').innerText, erro: lastErr || 'nenhum', gta: g ? 'pasta definida' : 'sem pasta' };
      for (var k in s) o[k] = s[k];
      post(o); msg('Diagnóstico enviado. Obrigado!');
    });
  });
};

// ---- jogar
function startGame(g) {
  call('play', { gta: g, nick: rd('nick') }).then(function (r) {
    $('go').disabled = false;
    if (!r.ok) { st('Não foi possível abrir o jogo: ' + String(r.err).substring(0, 50), true); return; }
    rpcSet(CFG.discord.playing); st('Abrindo o jogo...');
  });
}
function update(g) {
  $('go').disabled = true; st('Abrindo...');
  sync(g, false, function (r) {
    if (!r.ok) { log('UPDATE', 'nao foi possivel verificar: ' + r.err, 'ERRO'); st('Abrindo o jogo...'); setTimeout(function () { startGame(g); }, 400); return; }
    applyResult(r, function () { startGame(g); }, true);
  }, true);
}
$('go').onclick = function () {
  var n = $('nick').value.replace(/^\s+|\s+$/g, ''), g = rd('gta');
  if (!/^[A-Za-z0-9_\[\]\.\$=@\(\)]{3,20}$/.test(n)) { st('Nick inválido (3 a 20 caracteres, sem espaços).', true); return; }
  if (!sampOk(g)) { st('Instale o jogo primeiro.', true); refreshState(); return; }
  wr('nick', n);
  call('manifest').then(function (m) {
    if (m.ok) $('sn').innerHTML = esc(m.servidor.nome);
    if (CFG.updateUrl) update(g); else startGame(g);
  });
};
$('nick').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('go').click(); });

// ---- instalar a data original
function pickInstDir() {
  call('pickFolder', { title: 'Escolha onde instalar o Enclave Roleplay', def: 'C:\\' }).then(function (p) {
    p = String(p || '').replace(/[\\\/]$/, ''); if (!p) return;
    if (!/enclave roleplay$/i.test(p)) p += '\\Enclave Roleplay';
    wr('instdir', p); refreshState();
  });
}
api.on('install', function (p) {
  if (p.kind === 'download') { $('ipb').style.width = p.p + '%'; st('Baixando o jogo... ' + p.p + '% (' + p.mb + (p.tot ? ' de ' + p.tot : '') + ' MB)'); }
  else if (p.kind === 'verify') st('Verificando o download...');
  else if (p.kind === 'extract') { $('ipb').style.width = p.p + '%'; st('Extraindo arquivos... ' + p.p + '%'); }
});
function installGame() {
  if (busy || !needSite()) return;
  var dir = instDir();
  call('confirm', 'Instalar o Enclave Roleplay em:\n' + dir + '\n\nO download pode ser grande e demorar um pouco. Continuar?').then(function (ok) {
    if (!ok) return;
    busy = true; $('inst').disabled = true; $('ipb').style.width = '0'; st('Preparando download...');
    call('install', { dir: dir }).then(function (r) {
      busy = false; $('inst').disabled = false;
      if (!r.ok) { lastErr = r.err; st('Falha na instalação: ' + String(r.err).substring(0, 60), true); return; }
      wr('gta', dir); wr('instdir', dir); if (r.ver) wr('ver', r.ver); $('ipb').style.width = '100%';
      post({ tipo: 'relatorio', nick: rd('nick'), de: 'nenhuma', para: r.ver, arquivos: 0, aviso: 'Instalacao inicial da data', quando: nowStr(), iso: new Date().toISOString(), launcher: CFG.versaoLauncher });
      refreshState(); refreshFooter(); refreshPath(); st('Instalação concluída! Digite seu nick e clique em JOGAR.');
      sync(dir, false, function (r2) { if (r2.ok && r2.ver) wr('ver', r2.ver); refreshFooter(); }, false);
    });
  });
}
$('inst').onclick = installGame; $('ichg').onclick = pickInstDir; $('iown').onclick = pickFolder;

// ---- logs e atalho
$('r_log').onclick = function () { call('openLogs'); };
$('r_lnk').onclick = function () { call('shortcut').then(function (ok) { if (ok) msg('Atalho criado na área de trabalho.'); else msg('Não foi possível criar o atalho.', true); }); };

// ---- jogadores online
function poll() {
  call('poll').then(function (m) {
    if (m) { $('pc').innerHTML = m.players; $('sc').innerHTML = m.players + '/' + m.max; $('pb').style.width = Math.min(100, m.players / m.max * 100) + '%'; }
    else { $('pc').innerHTML = '0'; $('sc').innerHTML = 'offline'; $('pb').style.width = '0'; }
  });
}

// ---- início
$('sn').innerHTML = esc(CFG.servidor); $('nick').value = rd('nick'); refreshFooter(); refreshPath(); refreshState();
if (!gameOk()) st('Clique em instalar para baixar o jogo.');
log('GAME', gameOk() ? 'pasta do jogo: ' + rd('gta') : 'jogo ainda nao instalado (pasta de instalacao: ' + instDir() + ')');
$('rg').onclick = function () { openUrl(CFG.links.regras); };
Object.keys(CFG.links).forEach(function (k) { var e = $('s_' + k); if (e) e.onclick = function () { openUrl(CFG.links[k]); }; });
poll(); setInterval(poll, 20000); rpcStart();
call('manifest').then(function (m) { if (!m.ok) return; $('sn').innerHTML = esc(m.servidor.nome); poll(); showAnnouncements(m); });
})();
