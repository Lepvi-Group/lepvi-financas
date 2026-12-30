/* Lepvi Finanças: telas e ações. As regras de cálculo ficam em lib.js (window.Fin). */
(function () {
  const F = window.Fin;
  const CHAVE = 'lepvi-financas-v1';
  const CORES = ['#2D4BFF', '#8A3DFF', '#C04DFF', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#0D0D0F'];
  const vazio = () => ({ cats: { despesa: [], receita: [] }, contas: [{ id: 'carteira', nome: 'Carteira', saldoInicial: 0, cor: '#10B981' }], cartoes: [], lancs: [], orcamentos: {}, objetivos: [], ativos: [], patrimonioHist: [] });
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r = document) => r.querySelector(s);

  /* Antes havia dois espaços (Pessoal e Empresa). Agora é um só: o que já existia em "Empresa" passa para o principal. */
  function mesclarEmpresa(s) {
    const e = s.dados.empresa; const p = s.dados.pessoal; if (!e || !p) return;
    const usaCarteira = e.lancs.some((l) => l.conta === 'carteira' || l.destino === 'carteira');
    const temAlgo = e.lancs.length || e.cartoes.length || (e.objetivos || []).length || Object.keys(e.orcamentos || {}).length || e.contas.some((c) => c.id !== 'carteira' || c.saldoInicial !== 0);
    if (!temAlgo) return;
    e.contas.forEach((c) => {
      if (c.id === 'carteira' && c.saldoInicial === 0 && !usaCarteira) return;
      if (p.contas.some((x) => x.id === c.id)) { const novo = uid(); e.lancs.forEach((l) => { if (l.conta === c.id) l.conta = novo; if (l.destino === c.id) l.destino = novo; }); c.id = novo; c.nome = c.nome + ' (empresa)'; }
      p.contas.push(c);
    });
    p.cartoes.push(...e.cartoes); p.lancs.push(...e.lancs); p.objetivos.push(...(e.objetivos || []));
    Object.entries(e.orcamentos || {}).forEach(([k, v]) => { p.orcamentos[k] = F.arred((p.orcamentos[k] || 0) + v); });
    ['despesa', 'receita'].forEach((t) => { ((e.cats && e.cats[t]) || []).forEach((c) => { if (!p.cats[t].some((x) => x.nome === c.nome)) p.cats[t].push(c); }); });
    s.dados.empresa = vazio();
  }
  function norm(s) {
    s.dados = s.dados || {};
    ['pessoal', 'empresa'].forEach((p) => {
      const d = (s.dados[p] = Object.assign(vazio(), s.dados[p] || {}));
      /* cor e ícone vão para atributos/HTML: só aceita cor hexadecimal e ícone sem marcação (cópia de segurança de terceiros não injeta nada) */
      d.contas.forEach((c, i) => { const b = F.bancoVisual(c.nome); c.cor = F.corSegura(b && b.id === 'mercadopago' ? b.cor : c.cor, CORES[i % CORES.length]); }); /* Mercado Pago é amarelo, mesmo em conta salva antes azul */
      d.cartoes.forEach((c, i) => { const b = F.bancoVisual(c.nome); c.cor = F.corSegura(b ? b.cor : c.cor, CORES[(i + 1) % CORES.length]); }); /* banco reconhecido usa a cor dele */
      (d.lancs || []).forEach(F.restaurarParcela);
      ['despesa', 'receita'].forEach((t) => { ((d.cats && d.cats[t]) || []).forEach((c) => { c.cor = F.corSegura(c.cor, '#94A3B8'); c.icone = F.iconeSeguro(c.icone); }); });
    });
    mesclarEmpresa(s);
    s.perfil = 'pessoal';
    return s;
  }
  const PREFS = 'lepvi-financas-prefs';
  const CONVITE = 'lepvi-financas-convite';
  const S = norm({ perfil: 'pessoal', dados: {} }); // dados financeiros: só em memória e no servidor (nunca no aparelho)
  const USER = { logado: false, info: null };
  try { const p = JSON.parse(localStorage.getItem(PREFS)); if (p) { S.texto = p.texto; S.escala = p.escala; S.tema = p.tema; S.semMovimento = p.semMovimento; S.destacar = p.destacar; S.contraste = p.contraste; S.oculto = p.oculto; S.ordem = p.ordem; S.saldoDiario = p.saldoDiario; S.sugestoes = p.sugestoes; S.dispensados = Array.isArray(p.dispensados) ? p.dispensados : []; } } catch (e) { /* sem preferências guardadas */ }
  const V = { sel: null, tela: 'inicio', mes: F.mesDe(F.hojeISO()), filtro: 'todos', sub: 'todos', q: '', plano: 'orc', reltipo: 'despesa', recfiltro: 'todas', recq: '', record: 'data', cartao: null, fmes: null, auth: 'entrar', token: '', msg: '' };
  const D = () => S.dados[S.perfil];

  /* ---------- servidor: conta, sessão e dados ---------- */
  async function api(acao, corpo) {
    const post = corpo !== undefined; let r;
    try { r = await fetch('api/?a=' + acao, { method: post ? 'POST' : 'GET', headers: post ? { 'Content-Type': 'application/json', 'X-Lepvi': 'financas' } : { 'X-Lepvi': 'financas' }, body: post ? JSON.stringify(corpo) : undefined }); }
    catch (e) { const x = new Error('Sem conexão com o servidor. Confira a internet e tente de novo.'); x.rede = true; throw x; }
    let j = {}; try { j = await r.json(); } catch (e) { /* sem corpo */ }
    if (!r.ok) { const x = new Error(j.erro || 'Algo deu errado. Tente de novo.'); x.status = r.status; x.conflito = !!j.conflito; if (r.status === 401 && USER.logado) sessaoExpirou(); throw x; }
    return j;
  }
  /* Topo só mostra problema (não salvou, conflito). Confirmação de salvo vira aviso rápido embaixo, 2s */
  function status(estado) {
    const el = document.getElementById('status-salvo'); if (!el) return;
    clearTimeout(status.t);
    const t = { erro: 'Não salvou', conflito: 'Atualizado de outro aparelho' }[estado] || '';
    el.dataset.estado = estado; el.querySelector('b').textContent = t; el.hidden = !t; el.title = t;
  }
  let versaoServidor = 0; let enviando = false; let precisaEnviar = false; let tmr = null;
  function limparMemoria() { status(''); const n = norm({ perfil: 'pessoal', dados: {} }); S.dados = n.dados; S.perfil = 'pessoal'; S.guia = false; versaoServidor = 0; V.cartao = null; V.fmes = null; V.tela = 'inicio'; V.esp = null; baseDados = null; }
  async function sessaoExpirou() { aba.limpar(); USER.logado = false; limparMemoria(); V.auth = 'entrar'; V.msg = 'Sua sessão terminou. Entre de novo.'; await carregarTurnstile(); render(); }
  function salvar() {
    try { localStorage.setItem(PREFS, JSON.stringify({ texto: S.texto, escala: S.escala, tema: S.tema, semMovimento: S.semMovimento, destacar: S.destacar, contraste: S.contraste, oculto: S.oculto, ordem: S.ordem, saldoDiario: S.saldoDiario, sugestoes: S.sugestoes, dispensados: (S.dispensados || []).slice(-200) })); } catch (e) { /* sem armazenamento */ }
    if (!USER.logado) return;
    if (leitura()) { desfazerSemAssinatura(); return; }
    precisaEnviar = true; status('salvando'); clearTimeout(tmr); tmr = setTimeout(enviarDados, 600);
  }
  /* Assinatura vencida: o que mudou na tela volta a ser o que está no servidor e abre a tela de assinar. */
  async function desfazerSemAssinatura() { precisaEnviar = false; try { await carregarDados(); } catch (e) { /* mostra o que tinha */ } if (dlg.open) dlg.close(); render(); formAssinar(); }
  const clonar = (x) => JSON.parse(JSON.stringify(x));
  let baseDados = null; // o último estado que o servidor confirmou (base para juntar edições)
  async function enviarDados() {
    if (enviando || !USER.logado) return;
    enviando = true;
    while (precisaEnviar && USER.logado) {
      precisaEnviar = false;
      const enviado = clonar(S.dados);
      try { versaoServidor = (await api('dados', { versao: versaoServidor, conteudo: { perfil: S.perfil, guia: !!S.guia, inicio: S.inicio || {}, dados: S.dados } })).versao; baseDados = enviado; if (!precisaEnviar) { status('ok'); if (!document.getElementById('aviso').classList.contains('on')) aviso('Salvo ✓', 2000); } }
      catch (e) {
        if (e.conflito && baseDados) { // duas pessoas (ou duas janelas) salvaram ao mesmo tempo: junta as duas alterações
          try { const antes = clonar(S.dados); const r = await api('dados'); if (r.conteudo && r.conteudo.dados) { versaoServidor = r.versao; S.dados = norm({ perfil: S.perfil, dados: F.juntarDados(baseDados, antes, r.conteudo.dados) }).dados; baseDados = clonar(r.conteudo.dados); precisaEnviar = true; if (!dlg.open) render(); aviso('Outra pessoa também mexeu ao mesmo tempo. Juntamos as duas alterações.'); continue; } } catch (e2) { /* cai na recarga abaixo */ }
        }
        if (e.conflito) { await carregarDados(); render(); status('conflito'); aviso('Seus dados foram alterados em outra janela ou aparelho. Mostramos a versão mais recente: confira se o seu último lançamento está aí.'); break; }
        if (e.status === 402) { await carregarAssinatura(); enviando = false; desfazerSemAssinatura(); return; }
        if (e.rede) { precisaEnviar = true; status('erro'); aviso('Sem conexão. Vamos tentar salvar de novo.'); await new Promise((ok) => setTimeout(ok, 5000)); continue; }
        status('erro'); aviso('Não consegui salvar: ' + e.message); break;
      }
    }
    enviando = false;
  }
  window.addEventListener('online', () => { if (precisaEnviar) enviarDados(); });
  window.addEventListener('beforeunload', (ev) => { if (USER.logado && (precisaEnviar || enviando)) { ev.preventDefault(); ev.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && precisaEnviar && USER.logado) { clearTimeout(tmr); enviarDados(); } });
  async function carregarDados() {
    const r = await api('dados');
    versaoServidor = r.versao;
    if (r.conteudo && r.conteudo.dados) { const n = norm({ perfil: r.conteudo.perfil, dados: r.conteudo.dados }); S.perfil = n.perfil; S.dados = n.dados; baseDados = clonar(n.dados); S.guia = !!r.conteudo.guia; S.inicio = r.conteudo.inicio || S.inicio || {}; status('ok'); return; }
    limparMemoria(); baseDados = clonar(S.dados);
    try { // dados da versão antiga do app, que ficavam só neste aparelho: sobem para a conta
      const antigo = JSON.parse(localStorage.getItem(CHAVE));
      if (antigo && antigo.dados) { const n = norm(antigo); S.perfil = n.perfil; S.dados = n.dados; S.guia = !!antigo.guia; localStorage.removeItem(CHAVE); salvar(); aviso('Trouxemos para a sua conta os dados que estavam neste aparelho.'); }
    } catch (e) { /* nada para importar */ }
  }

  /* ---------- entrar, criar conta, esqueci a senha ---------- */
  /* Regra: abrir o app (aba nova, endereço digitado, app instalado) sempre pede login. Só esta aba, depois de entrar, continua logada ao recarregar. */
  const ABA = 'lf-aba'; const IDA_OAUTH = 'lf-oauth';
  const aba = {
    marcar() { try { sessionStorage.setItem(ABA, '1'); } catch (e) { /* sem armazenamento */ } },
    tem() { try { return sessionStorage.getItem(ABA) === '1'; } catch (e) { return false; } },
    limpar() { try { sessionStorage.removeItem(ABA); } catch (e) { /* sem armazenamento */ } },
  };
  function voltouDoOauth() { try { const v = sessionStorage.getItem(IDA_OAUTH); sessionStorage.removeItem(IDA_OAUTH); return v === '1'; } catch (e) { return false; } }
  let tsId = null;
  async function carregarTurnstile() {
    try { const cf = await api('config'); V.ts = cf.turnstile || null; V.cadastro = cf.cadastro !== false; V.provs = Array.isArray(cf.entrar_com) ? cf.entrar_com : ['google', 'microsoft']; } catch (e) { V.ts = null; }
    if (V.ts && !window.turnstile && !document.getElementById('ts-script')) {
      const sc = document.createElement('script'); sc.id = 'ts-script'; sc.async = true; sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; sc.onload = montarTurnstile; document.head.appendChild(sc);
    }
  }
  function montarTurnstile() {
    const box = document.getElementById('ts-box'); if (!box || !V.ts || !window.turnstile) return;
    box.innerHTML = ''; V.tsTok = '';
    tsId = window.turnstile.render(box, { sitekey: V.ts, language: 'pt-br', theme: document.documentElement.dataset.esquema === 'escuro' ? 'dark' : 'light', callback: (t) => { V.tsTok = t; }, 'expired-callback': () => { V.tsTok = ''; }, 'error-callback': () => { V.tsTok = ''; } });
  }
  function telaAuth() {
    const modo = V.auth; const msg = V.msg ? `<p class="${V.msgErro ? 'erro' : 'ok-msg'}" role="${V.msgErro ? 'alert' : 'status'}">${esc(V.msg)}</p>` : '';
    const erro = `${V.ts ? '<div id="ts-box" class="ts-box"></div>' : ''}<p class="erro" role="alert" id="auth-erro" tabindex="-1" hidden></p>`;
    const mostrar = '';
    const link = (a, t) => `<button class="link" type="button" data-acao="${a}">${t}</button>`;
    const gIc = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.4-4.7 3.4-7.9z"/><path fill="#34A853" d="M12 23c2.9 0 5.4-1 7.2-2.6l-3.5-2.7c-1 .6-2.2 1-3.7 1-2.8 0-5.2-1.9-6-4.5H2.4v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M6 14.2a6.6 6.6 0 0 1 0-4.4V7H2.4a11 11 0 0 0 0 10z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3 .5 4.1 1.6l3.1-3.1A11 11 0 0 0 2.4 7L6 9.8c.8-2.6 3.2-4.4 6-4.4z"/></svg>';
    const mIc = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#F25022" d="M2 2h9.5v9.5H2z"/><path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z"/><path fill="#00A4EF" d="M2 12.5h9.5V22H2z"/><path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z"/></svg>';
    /* Só mostra os botões dos provedores com chaves no servidor (Google aparece sozinho quando for configurado). */
    const provs = V.provs || ['google', 'microsoft'];
    const social = (rotulo) => { const bt = [['google', gIc, 'Google'], ['microsoft', mIc, 'Microsoft']].filter(([p]) => provs.includes(p)).map(([p, ic, n]) => `<button class="btn-social" type="button" data-acao="oauth" data-p="${p}">${ic}<span>${rotulo} com ${n}</span></button>`).join(''); return bt ? `<div class="sociais">${bt}</div><p class="ou"><span>ou use seu e-mail</span></p>` : ''; };
    let titulo; let corpo;
    if (modo === 'enviado') { titulo = 'Confira seu e-mail'; corpo = `${msg}<button class="btn" type="button" data-acao="auth-entrar">Voltar para entrar</button>`; }
    else if (modo === 'oauth-aceite') {
      const pd = V.pend || {};
      titulo = 'Quase lá';
      corpo = `<p>Você entrou com <b>${esc(pd.provedor || '')}</b> como <b>${esc(pd.email || '')}</b>. Falta só confirmar a criação da sua conta.</p><form id="auth" class="auth-f" novalidate>
        <p class="mut aceite-txt">Ao clicar em <b>Criar minha conta</b>, você aceita a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a> e os <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a>.</p>${erro}
        <button class="btn bloco" type="submit">Criar minha conta</button></form><p class="mut">${link('auth-entrar', 'Cancelar')}</p>`;
    } else if (modo === 'cadastro') {
      titulo = 'Criar sua conta';
      corpo = `${social('Cadastrar')}<form id="auth" class="auth-f" novalidate>${campo('Seu nome', '<input name="nome" required maxlength="120" autocomplete="name">')}${campo('E-mail', '<input name="email" type="email" required autocomplete="username" inputmode="email">')}${campoSenha('Senha (mínimo 10 caracteres)', 'name="senha" type="password" required minlength="10" autocomplete="new-password"')}${mostrar}
        <p class="mut aceite-txt">Ao clicar em <b>Criar conta</b>, você aceita a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a> e os <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a>.</p>${erro}
        <button class="btn bloco" type="submit">Criar conta</button></form><p class="mut">Já tem conta? ${link('auth-entrar', 'Entrar')}</p>`;
    } else if (modo === 'dois-passos') {
      titulo = 'Código de verificação';
      corpo = `<form id="auth" class="auth-f" novalidate><p class="mut">Abra o app autenticador no celular e digite o código de 6 dígitos do Lepvi Finanças. Perdeu o celular? Use um código de reserva.</p>${campo('Código', '<input name="codigo" required autocomplete="one-time-code" inputmode="text" maxlength="12" autofocus>')}<p class="erro" role="alert" id="auth-erro" tabindex="-1" hidden></p><button class="btn bloco" type="submit">Confirmar</button></form><p class="mut">${link('auth-entrar', 'Voltar')}</p>`;
    } else if (modo === 'esqueci') {
      titulo = 'Esqueci minha senha';
      corpo = `<form id="auth" class="auth-f" novalidate><p class="mut">Informe o e-mail da sua conta. Se ele existir, enviamos um link para criar uma nova senha.</p>${campo('E-mail', '<input name="email" type="email" required autocomplete="username" inputmode="email">')}${erro}<button class="btn bloco" type="submit">Enviar link</button></form><p class="mut">${link('auth-entrar', 'Voltar para entrar')}</p>`;
    } else if (modo === 'redefinir') {
      titulo = 'Criar nova senha';
      corpo = `<form id="auth" class="auth-f" novalidate>${campoSenha('Nova senha (mínimo 10 caracteres)', 'name="senha" type="password" required minlength="10" autocomplete="new-password"')}${mostrar}${erro}<button class="btn bloco" type="submit">Salvar nova senha</button></form>`;
    } else {
      titulo = 'Entrar';
      corpo = `${msg}${social('Entrar')}<form id="auth" class="auth-f" novalidate>${campo('E-mail', '<input name="email" type="email" required autocomplete="username" inputmode="email">')}${campoSenha('Senha', 'name="senha" type="password" required autocomplete="current-password"')}${mostrar}${erro}<button class="btn bloco" type="submit">Entrar</button></form>
        <button class="btn sec bloco esqueci-bt" type="button" data-acao="auth-esqueci">Esqueceu a senha?</button>${V.cadastro === false ? '' : `<p class="mut">Ainda não tem conta? ${link('auth-cadastro', 'Criar conta grátis')}</p>`}`;
    }
    const ic = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const selos = [
      [ic('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'), 'Dados protegidos', 'Cifrados e só seus.'],
      [ic('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'), 'LGPD', 'Baixe ou apague tudo quando quiser.'],
    ];
    return `<section class="entrada">
      <aside class="vitrine">
        <span class="vit-luz l1" aria-hidden="true"></span><span class="vit-luz l2" aria-hidden="true"></span>
        <div class="vit-marca" role="img" aria-label="Lepvi Finanças"><svg viewBox="0 0 100 100" aria-hidden="true" fill="currentColor"><path d="M10 24L34 0V64L46 76H90L66 100H10Z"/><path d="M60 26H84V50H60Z"/></svg><span>Lepvi <b>Finanças</b></span></div>
        <h2>Suas finanças,<br><em>sem susto.</em></h2>
        <ul class="vit-lista"><li><i aria-hidden="true">✓</i>Contas e cartões num só lugar</li><li><i aria-hidden="true">✓</i>Aviso antes de vencer</li><li><i aria-hidden="true">✓</i>Metas e investimentos, sem complicação</li></ul>
        <div class="vit-cards" aria-hidden="true">
          <div class="mini c1"><small>Saldo livre</small><b>R$ 3.420,00</b><div class="mini-barra"><i></i></div></div>
          <div class="mini c2"><span class="ponto"></span><span class="mini-t"><b>Fatura do cartão</b><small>vence em 3 dias</small></span><b>R$ 1.250,00</b></div>
          <div class="mini c3"><span class="mini-rosca"></span><span class="mini-t"><small>Patrimônio investido</small><b>R$ 18.900,00</b></span></div>
          <div class="mini c4"><span class="mini-t"><small>Reserva de emergência</small><b>4 de 6 meses</b></span><div class="mini-barra"><i style="width:66%"></i></div></div>
        </div>
      </aside>
      <div class="auth">
        <div class="card auth-c"><h1>${titulo}</h1>${modo === 'entrar' ? '<p class="mut">Que bom ter você aqui. Entre para ver suas contas.</p>' : ''}${corpo}</div>
        <ul class="selos">${selos.map(([i, t, d]) => `<li>${i}<span><b>${t}</b><small>${d}</small></span></li>`).join('')}</ul>
        ${simulador()}
        ${instalado() ? '' : '<button class="btn sec bloco" type="button" data-acao="instalar">📲 Instalar o aplicativo no celular</button>'}
        <p class="mut auth-seg"><a href="controle-financeiro.html">Conheça o Lepvi Finanças</a> · <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a> · <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a></p>
      </div></section>`;
  }
  /* Ferramentas abertas na tela de entrada: servem sem conta e nada do que se digita sai do aparelho. */
  function resultadoSim(ap, n, tx, gasto, guardado) {
    const j = F.jurosCompostos(0, F.numeroBR(ap) || 0, F.numeroBR(tx) || 0, n); const t = F.termometroReserva(F.numeroBR(gasto) || 0, F.numeroBR(guardado) || 0);
    return {
      cresce: F.numeroBR(ap) > 0 ? `Em ${n} meses você teria cerca de ${F.brl(j.total)}: ${F.brl(j.aportado)} guardados por você e ${F.brl(j.juros)} de rendimento.` : 'Digite quanto você consegue guardar por mês.',
      reserva: t.meses === null ? 'Digite quanto você gasta por mês.' : `Seu dinheiro guardado cobre ${String(t.meses).replace('.', ',')} ${t.meses === 1 ? 'mês' : 'meses'} de gastos. A meta mais comum é 6 meses (${F.brl(t.meta)})${t.falta > 0 ? `: faltam ${F.brl(t.falta)}.` : ', e você já chegou lá.'}`, pct: t.pct,
    };
  }
  function simulador() {
    const r = resultadoSim('300', 24, '0,8', '2500', '4000');
    return `<details class="sim-pub"><summary>Teste sem criar conta: quanto rende guardar todo mês?</summary>
      <form class="sim-f" id="sim-cresce" novalidate>${campo('Quanto você guarda por mês (R$)', '<input name="ap" inputmode="decimal" value="300">')}
        ${campo('Por quanto tempo', '<select name="n"><option value="12">1 ano</option><option value="24" selected>2 anos</option><option value="60">5 anos</option><option value="120">10 anos</option></select>')}
        ${campo('Rendimento esperado por mês (%)', '<input name="tx" inputmode="decimal" value="0,8"><small class="mut">É só um exemplo, não é promessa. Use o que o seu investimento paga.</small>')}
        <p class="sim-res" id="sim-r1" aria-live="polite">${esc(r.cresce)}</p></form>
      <form class="sim-f" id="sim-reserva" novalidate><h3>Termômetro da reserva de emergência</h3>${campo('Quanto você gasta por mês (R$)', '<input name="gasto" inputmode="decimal" value="2500">')}${campo('Quanto você já tem guardado (R$)', '<input name="guardado" inputmode="decimal" value="4000">')}
        <div class="barra"><i id="sim-barra" style="width:${r.pct}%"></i></div><p class="sim-res" id="sim-r2" aria-live="polite">${esc(r.reserva)}</p></form>
      <p class="mut sim-aviso">Simulação para aprender e se organizar. Não é recomendação de investimento.</p></details>`;
  }
  document.addEventListener('input', (ev) => {
    const f = ev.target.closest && ev.target.closest('.sim-pub'); if (!f) return;
    const a = $('#sim-cresce'); const b = $('#sim-reserva'); if (!a || !b) return;
    const r = resultadoSim(a.ap.value, a.n.value, a.tx.value, b.gasto.value, b.guardado.value);
    $('#sim-r1').textContent = r.cresce; $('#sim-r2').textContent = r.reserva; $('#sim-barra').style.width = r.pct + '%';
  });
  async function enviarAuth(f) {
    const btn = f.querySelector('button[type=submit]'); const er = $('#auth-erro'); er.hidden = true;
    if (!f.checkValidity()) { er.textContent = 'Preencha todos os campos corretamente.'; er.hidden = false; er.focus(); return; }
    if (V.ts && ['entrar', 'cadastro', 'esqueci'].includes(V.auth) && !V.tsTok) { er.textContent = 'Confirme que você não é um robô (marque a caixa acima do botão).'; er.hidden = false; er.focus(); return; }
    const v = Object.fromEntries(new FormData(f)); const rotulo = btn.textContent; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = V.auth === 'entrar' ? 'Entrando…' : 'Enviando…';
    try {
      if (V.auth === 'entrar') { const r = await api('entrar', { email: v.email, senha: v.senha, turnstile: V.tsTok }); if (r.passo2) { V.auth = 'dois-passos'; V.ticket = r.ticket; V.msg = ''; render(); return; } USER.logado = true; USER.info = r.usuario; aba.marcar(); await carregarDados(); aoEntrar(); V.msg = ''; V.tela = 'inicio'; render(); window.scrollTo(0, 0); }
      else if (V.auth === 'dois-passos') { const r = await api('entrar_2fa', { ticket: V.ticket, codigo: v.codigo }); V.ticket = ''; USER.logado = true; USER.info = r.usuario; aba.marcar(); await carregarDados(); aoEntrar(); V.msg = ''; V.auth = 'entrar'; V.tela = 'inicio'; render(); window.scrollTo(0, 0); }
      else if (V.auth === 'cadastro') { const r = await api('cadastro', { nome: v.nome, email: v.email, senha: v.senha, aceite: true, turnstile: V.tsTok }); window.lepviFuncao?.('conta:criada'); V.auth = 'enviado'; V.msg = r.mensagem; render(); }
      else if (V.auth === 'oauth-aceite') { const r = await api('oauth_concluir', { aceite: true }); if (r.usuario) { USER.logado = true; USER.info = r.usuario; aba.marcar(); await carregarDados(); aoEntrar(); V.msg = ''; V.tela = 'inicio'; render(); window.scrollTo(0, 0); } else { V.auth = 'enviado'; V.msg = r.mensagem; render(); } }
      else if (V.auth === 'esqueci') { const r = await api('esqueci', { email: v.email, turnstile: V.tsTok }); V.auth = 'enviado'; V.msg = r.mensagem; render(); }
      else if (V.auth === 'redefinir') { await api('redefinir', { token: V.token, senha: v.senha }); V.auth = 'entrar'; V.token = ''; V.msg = 'Senha alterada. Entre com a nova senha.'; render(); }
    } catch (e) { er.textContent = e.message + (V.auth === 'entrar' && /incorretos/.test(e.message) ? ' O navegador pode ter preenchido uma senha antiga: apague o campo, marque "Mostrar senha" e digite de novo.' : ''); er.hidden = false; er.focus(); btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = rotulo; if (window.turnstile && tsId !== null) { window.turnstile.reset(tsId); V.tsTok = ''; } }
  }
  document.addEventListener('submit', (ev) => {
    if (ev.target.id === 'auth') { ev.preventDefault(); enviarAuth(ev.target); }
    if (ev.target.id === 'perfil-f') { ev.preventDefault(); const nome = ev.target.nome.value.trim(); api('preferencias', { nome }).then((r) => { USER.info = r.usuario; render(); aviso('Perfil salvo.'); }).catch((e) => aviso(e.message)); }
  });
  const semMov = () => !!S.semMovimento || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  function abertura() { // animação de abertura (uma vez por sessão do navegador); quem reduz animações não vê
    const sp = $('#splash'); if (!sp) return;
    let visto = false; try { visto = !!sessionStorage.getItem('lf-splash'); sessionStorage.setItem('lf-splash', '1'); } catch (e) { /* sem armazenamento */ }
    if (semMov() || visto) { sp.remove(); return; }
    sp.addEventListener('animationend', (ev) => { if (ev.animationName === 'spFora') sp.remove(); });
    setTimeout(() => { if (sp.isConnected) sp.remove(); }, 2600);
  }
  function entradaDaTela() { // anima a chegada de uma tela (não a cada atualização dos dados)
    const chave = USER.logado ? 'app-' + V.tela : 'auth-' + V.auth;
    if (V.vista === chave) return; V.vista = chave;
    if (semMov()) return;
    const t = $('#tela'); t.classList.remove('anima'); void t.offsetWidth; t.classList.add('anima');
    setTimeout(() => t.classList.remove('anima'), 1400);
    const g = USER.logado && !S.oculto ? $('#tela .hero .grande[data-v]') : null;
    if (g) { const alvo = Number(g.dataset.v); const t0 = performance.now(); const passo = (agora) => { const k = Math.min(1, (agora - t0) / 900); const e = 1 - Math.pow(1 - k, 4); g.textContent = F.brl(alvo * e); if (k < 1 && g.isConnected) requestAnimationFrame(passo); else g.textContent = F.brl(alvo); }; requestAnimationFrame(passo); }
  }
  async function iniciar() {
    let jaUsou = true; try { jaUsou = !!(localStorage.getItem('lf-ja-entrou') || localStorage.getItem('lepvi-financas-prefs') || sessionStorage.getItem('lf-aba')); } catch (e) { /* sem armazenamento: vai para Entrar */ }
    if (F.mostrarHome({ busca: location.search, ancora: location.hash, instalado: instalado(), jaUsou })) { location.replace('controle-financeiro.html'); return; }
    abertura();
    $('#tela').innerHTML = '<div class="carrega" role="status"><svg class="car-logo" viewBox="0 0 100 100" aria-hidden="true" fill="currentColor"><path d="M10 24L34 0V64L46 76H90L66 100H10Z"/><path d="M60 26H84V50H60Z"/></svg><p class="car-nome">Lepvi <b>Finanças</b></p><span class="car-barra" aria-hidden="true"></span><p class="mut">Carregando suas contas…</p></div>';
    const q = new URLSearchParams(location.search); const tv = q.get('verificar'); const tr = q.get('redefinir');
    if (tv || tr) history.replaceState(null, '', location.pathname);
    const oa = q.get('oauth'); const op = q.get('p');
    if (oa) history.replaceState(null, '', location.pathname);
    const NOME_P = op === 'google' ? 'Google' : 'Microsoft';
    const MENS = { 'nao-configurado': `Entrar com ${NOME_P} ainda não está ativo. Use seu e-mail e senha por enquanto.`, erro: 'Não foi possível entrar. Tente de novo.', cancelado: 'Você cancelou a entrada.', muitas: 'Muitas tentativas. Espere alguns minutos.', 'erro-2fa': 'Sua conta tem verificação em dois passos. Entre com e-mail, senha e o código do app autenticador.', 'erro-cadastro-fechado': 'Novas contas estão fechadas no momento. Quem já tem conta entra normalmente.', 'erro-conta-existente': 'Já existe uma conta com este e-mail. Entre com a senha e tente de novo.', 'erro-confirme-email': 'Confirme seu e-mail pelo link que enviamos antes de entrar.', 'erro-sem-email': 'O provedor não informou seu e-mail. Use e-mail e senha.', 'erro-dados': 'Não foi possível entrar. Tente de novo.' };
    if (oa === 'aceite') { try { V.pend = await api('oauth_pendente'); V.auth = 'oauth-aceite'; } catch (e) { V.msg = e.message; V.msgErro = true; } }
    else if (oa === '2fa') { V.auth = 'dois-passos'; V.ticket = ''; } /* Google/Microsoft confirmaram a pessoa; o ticket vem em cookie e o código do app é obrigatório */
    else if (oa && oa !== 'ok') { V.msg = MENS[oa] || MENS.erro; V.msgErro = true; }
    if (!oa && q.get('cadastro')) { V.auth = 'cadastro'; history.replaceState(null, '', location.pathname); } /* vindo da página de apresentação: abre direto o cadastro */
    if (tv) { try { await api('verificar', { token: tv }); V.msg = 'E-mail confirmado! Agora é só entrar.'; } catch (e) { V.msg = e.message; } }
    if (tr) { V.auth = 'redefinir'; V.token = tr; }
    const cv = q.get('convite');
    if (cv) { history.replaceState(null, '', location.pathname); try { localStorage.setItem(CONVITE, cv); } catch (e) { /* sem armazenamento */ } }
    if (cv && !V.msg) V.msg = 'Você recebeu um convite para compartilhar um espaço. Entre ou crie a sua conta para aceitar.';
    /* Link de "criar nova senha" do e-mail: mostra o formulário mesmo que este navegador ainda tenha uma sessão aberta (senão o app abria direto e o link se perdia). */
    const doOauth = voltouDoOauth();
    if (!tr && (aba.tem() || (oa === 'ok' && doOauth))) { try { const r = await api('eu'); USER.logado = true; USER.info = r.usuario; aba.marcar(); await carregarDados(); } catch (e) { /* sem sessão: mostra a entrada */ } }
    else { try { await api('sair', {}); } catch (e) { /* já estava fora */ } } // abriu o app de novo: encerra a sessão guardada e pede login
    if (!USER.logado) await carregarTurnstile();
    if (USER.logado) { aoEntrar(!!new URLSearchParams(location.search).get('assinar')); travar(); }
    render();
  }

  /* Tudo que precisa rodar quando a pessoa passa a estar logada: ao abrir com sessão ou logo depois de entrar. Sem isso, quem entrava pela tela de login não buscava o saldo do banco. */
  function aoEntrar(pediuAssinar = false) {
    try { localStorage.setItem('lf-ja-entrou', '1'); } catch (e) { /* sem armazenamento */ }
    renovarFixas();
    carregarConexoes().then(async () => { await carregarCapturas(); await atualizarBancoSeAntigo(); });
    carregarEspaco(); aceitarConvite(); verAssinatura(pediuAssinar);
  }

  /* ---------- assinatura (R$ 9,99/mês pelo Asaas) ---------- */
  async function carregarAssinatura() { try { V.ass = await api('assinatura'); } catch (e) { V.ass = V.ass || null; } return V.ass; }
  /* Depois de entrar: carrega a assinatura e, se a conta nunca pagou (ou ?assinar=1), já abre a tela de pagamento. */
  /* Termos ou Política mudaram: pede o novo aceite antes de seguir (volta a aparecer a cada abertura até aceitar). */
  function pedirNovoAceite() {
    return new Promise((ok) => {
      abrir('Atualizamos os nossos termos', `<p class="rep-resumo">Para continuar, leia e aceite a nova versão dos <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a> e da <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a>.</p>
        <p class="mut">O que mudou: a base legal da conexão com o banco e do espaço compartilhado (o seu consentimento), a leitura de prints e fotos de fatura no seu aparelho e onde achar "Baixar meus dados" e "Excluir meu cadastro".</p>
        <div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Agora não</button><button class="btn" type="submit">Li e concordo</button></div>`,
      async () => { try { const r = await api('aceitar_termos', { aceite: true }); USER.info = r.usuario; aviso('Obrigado! Aceite registrado.'); } catch (e) { aviso(e.message); } });
      dlg.addEventListener('close', () => ok(), { once: true });
    });
  }
  async function verAssinatura(pediu = false) {
    if (USER.info && USER.info.aceite_pendente) await pedirNovoAceite();
    const a = await carregarAssinatura();
    if (pediu) history.replaceState(null, '', location.pathname);
    if (!dlg.open) render(); // o aviso da assinatura aparece na tela inicial
    if (pediu || (a && a.cobranca && !a.ativa && !a.acesso_ate && a.dono)) formAssinar();
  }
  /* Só leitura: a cobrança está ligada e o acesso pago acabou. Dá para ver e exportar; gravar abre a tela de assinar. */
  const leitura = () => !!(V.ass && V.ass.cobranca && !V.ass.ativa);
  const diasAcesso = () => (V.ass && V.ass.acesso_ate ? Math.ceil((V.ass.acesso_ate * 1000 - Date.now()) / 86400000) : null);
  const svgA = (d, t = 20) => `<svg viewBox="0 0 24 24" aria-hidden="true" width="${t}" height="${t}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const IC_CADEADO = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>';
  const IC_CHECK = '<path d="M5 12.5l4.5 4.5L19 7.5"/>';
  function avisoAssinatura() {
    const a = V.ass; if (!a || !a.cobranca || a.isento) return '';
    const card = (cls, icone, tit, txt, cta) => `<button type="button" class="card assin-aviso ${cls}" data-acao="assinar"><span class="assin-ic">${svgA(icone)}</span><span class="assin-tx"><b>${tit}</b><span>${txt}</span></span><span class="assin-cta">${cta}</span></button>`;
    if (!a.ativa && !a.acesso_ate) return card('nova', IC_CADEADO, 'Ative sua assinatura', 'Por enquanto a plataforma está só para consulta. R$ 9,99/mês com Pix, boleto ou cartão; o primeiro pagamento libera 37 dias.', 'Assinar');
    if (!a.ativa) return card('vencida', IC_CADEADO, 'Assinatura vencida', 'Seus dados estão guardados, mas a plataforma está só para consulta. Renove por R$ 9,99/mês para voltar a lançar.', 'Renovar');
    const d = diasAcesso();
    if (d !== null && d <= 3) return card('', LI.bell, `Sua assinatura vence ${d <= 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`}`, a.assinou && !a.cancelada ? 'A cobrança do mês já está aberta.' : 'Renove por R$ 9,99/mês para não perder o acesso.', 'Pagar');
    return '';
  }
  async function formAssinar() {
    const a = V.ass || await carregarAssinatura();
    if (!a || !a.cobranca || a.isento) { aviso('Sua conta está liberada: não precisa assinar.'); return; }
    if (!a.dono) { abrir('Assinatura', '<p class="rep-resumo">Você usa o espaço compartilhado de outra pessoa. Quem paga a assinatura é quem criou o espaço.</p>'); return; }
    const ate = a.acesso_ate ? new Date(a.acesso_ate * 1000).toLocaleDateString('pt-BR') : '';
    const pagou = !!a.acesso_ate; // já pagou ao menos uma vez
    const emDia = a.ativa && pagou;
    const podeCancelar = a.assinou && !a.cancelada && pagou;
    const selo = emDia ? `<span class="pl-selo ok">Em dia até ${ate}${a.cancelada ? ' · cancelada' : ''}</span>` : pagou ? '<span class="pl-selo venc">Vencida</span>' : '<span class="pl-selo">1º pagamento: 37 dias</span>';
    const itens = ['Lançamentos, contas e cartões sem limite', 'Importar extrato OFX e CSV do seu banco', 'Aviso por e-mail antes de cada vencimento', 'Orçamento por categoria e objetivos', 'Pessoal e empresa no mesmo app'];
    const passos = pagou ? '' : `<ol class="pl-passos">
        <li><b>Hoje</b><span>Você paga R$ 9,99</span></li>
        <li><b>37 dias</b><span>de acesso completo (o mês + 7 de bônus)</span></li>
        <li><b>Depois</b><span>R$ 9,99 por mês. Cancele quando quiser</span></li></ol>`;
    abrir('Minha assinatura', `<div class="plano">
      <div class="pl-topo">${selo}<p class="pl-nome">Lepvi Finanças Completo</p>
        <p class="pl-preco"><span class="pl-rs">R$</span><span class="pl-valor num">9,99</span><span class="pl-mes">/mês</span></p>
        <p class="pl-sub">Pix, boleto ou cartão</p></div>
      <ul class="pl-lista">${itens.map((t, i) => `<li style="--i:${i}"><span class="pl-ok">${svgA(IC_CHECK, 16)}</span>${t}</li>`).join('')}</ul>
      ${passos}
      ${(a.pagamentos || []).length ? `<details class="pl-hist"><summary>Pagamentos (${a.pagamentos.length})</summary><ul>${a.pagamentos.map((p) => `<li><span>${new Date(p.pago_em * 1000).toLocaleDateString('pt-BR')}</span><span class="num">${F.brl(p.valor)}</span>${p.estornado ? '<span class="selo">Estornado</span>' : ''}</li>`).join('')}</ul></details>` : ''}
      ${emDia ? '' : '<p class="pl-nota">Sem a assinatura em dia, a plataforma fica só para consulta: você vê e exporta tudo, mas não lança nem importa. Nada é apagado.</p>'}
    </div>
    ${campo('CPF ou CNPJ de quem paga', '<input name="cpf" inputmode="numeric" autocomplete="off" required maxlength="18" placeholder="000.000.000-00">')}
    <p class="pl-seg">${svgA(LI.escudo, 18)}<span>Pagamento no ambiente seguro do Asaas. O app não vê os dados do seu cartão; o CPF ou CNPJ é exigido para emitir a cobrança.</span></p>
    <div class="botoes rodape-form">${podeCancelar ? '<button class="btn sec" type="button" id="assin-cancelar">Cancelar assinatura</button>' : '<button class="btn sec" type="button" data-fechar>Agora não</button>'}<button class="btn pl-btn" type="submit">${emDia ? (a.cancelada ? 'Reativar assinatura' : 'Pagar o próximo mês') : pagou ? 'Renovar por R$ 9,99' : 'Assinar por R$ 9,99'}</button></div>`,
    async (fd) => {
      const janela = window.open('', '_blank');
      try { const r = await api('assinar', { cpf: String(fd.get('cpf') || '') }); if (janela) janela.location = r.url; else location.href = r.url; aviso('Abrimos a página de pagamento. Depois de pagar, a liberação é automática em alguns minutos.', 6000); await carregarAssinatura(); }
      catch (e) { if (janela) janela.close(); aviso(e.message); }
    }, (f) => {
      dlg.classList.add('dlg-plano'); dlg.addEventListener('close', () => dlg.classList.remove('dlg-plano'), { once: true });
      const cpf = f.querySelector('input[name=cpf]');
      if (cpf) cpf.addEventListener('input', () => { const d = cpf.value.replace(/\D/g, '').slice(0, 14); cpf.value = d.length <= 11 ? d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2') : d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2'); });
      const c = f.querySelector('#assin-cancelar');
      if (c) c.onclick = async () => { if (!(await confirmar('Cancelar a assinatura?', `Não haverá novas cobranças. Você continua usando normalmente${ate ? ' até ' + ate : ''}; depois, a plataforma fica só para consulta.`, 'Cancelar assinatura'))) return; try { V.ass = await api('assinatura_cancelar', {}); dlg.close(); render(); aviso('Assinatura cancelada.'); } catch (e) { aviso(e.message); } };
    });
  }

  /* ---------- compras automáticas (avisos do banco) ---------- */
  /* Banco conectado (Open Finance): compras e entradas viram lançamento SOZINHAS, sem "Para revisar".
     Compra no crédito vai para o cartão daquela conexão (criado sozinho, com limite e dias da fatura vindos do banco). */
  let autoLancando = false;
  async function autoLancarBanco() {
    if (autoLancando || !USER.logado || !V.rev || !V.rev.length) return;
    const doBanco = V.rev.filter((l) => l.origem === 'openfinance');
    /* decisão da Larissa: o que sai da conta (Pix enviado, pagamento de conta) ela lança sozinha; só entradas e compras no crédito vêm do banco */
    const saidas = doBanco.filter((l) => l.tipo === 'despesa' && !l.cartao);
    if (saidas.length) { const ids = saidas.map((x) => x.id); V.rev = V.rev.filter((x) => !ids.includes(x.id)); api('capturas_resolver', { ids }).catch(() => {}); }
    const lista = doBanco.filter((l) => !saidas.includes(l)); if (!lista.length) return;
    autoLancando = true;
    try {
      const d = D(); const ids = []; const novos = []; let cartoesNovos = 0; let conciliados = 0;
      const instit = (cxId) => { const c = ((V.of && V.of.conexoes) || []).find((x) => x.id === cxId); return c && c.instituicao ? String(c.instituicao) : ''; };
      lista.forEach((l) => {
        let conta;
        if (l.cartao) {
          let c = d.cartoes.find((x) => x.ofConexao === l.conexao && (!l.final || !x.final || x.final === l.final)) || (l.final && d.cartoes.find((x) => x.final === l.final));
          if (!c) {
            const info = l.cartao_info || {};
            c = { id: uid(), nome: (info.nome || (instit(l.conexao) ? instit(l.conexao) + ' Cartão' : 'Cartão do banco')).slice(0, 40), limite: info.limite || 0, fechamento: info.fechamento || 1, vencimento: info.vencimento || 10, cor: CORES[(d.cartoes.length + 1) % CORES.length], final: l.final || '', ofConexao: l.conexao };
            d.cartoes.push(c); cartoesNovos += 1;
          } else if (!c.ofConexao) c.ofConexao = l.conexao;
          conta = 'c:' + c.id;
        } else { conta = (contaDoBanco(l.conexao) || d.contas[0]).id; }
        const cartao = F.ehCartao({ conta });
        /* inteligência da entrada e da saída: se já estava lançado/previsto à mão, só dá baixa; se for parcela, lança as que faltam */
        const ja = F.conciliar(d.lancs.concat(novos), { tipo: l.tipo, conta, valor: l.valor, data: l.data });
        if (ja && !cartao) { ja.pago = true; ja.conciliado = true; ja.nota = ((ja.nota || '') + ' · Confirmado pelo banco').replace(/^ · /, ''); ids.push(l.id); conciliados += 1; return; }
        const pc = l.tipo === 'despesa' ? F.parcelaDaDescricao(l.desc) : null; const cat = F.sugerirCategoria(pc ? pc.base : l.desc, l.tipo, d.lancs);
        const base = { id: uid(), tipo: l.tipo, desc: l.desc, valor: l.valor, data: l.data, categoria: cat, conta, boleto: false, pago: !cartao, nota: 'Veio do banco conectado', tags: [], ignorar: false };
        if (pc) {
          const serie = uid(); Object.assign(base, { desc: `${pc.base} (${pc.n}/${pc.de})`, serie, n: pc.n, de: pc.de, modoSerie: 'parcelado', freq: 'mes' }); novos.push(base);
          for (let k = 1; k <= pc.de - pc.n; k++) novos.push({ ...base, id: uid(), data: dataSerie(base.data, 'mes', k), pago: false, n: pc.n + k, desc: `${pc.base} (${pc.n + k}/${pc.de})`, nota: 'Parcela futura (lançada pela plataforma)' });
        } else novos.push(base);
        ids.push(l.id);
      });
      d.lancs.push(...novos); V.rev = V.rev.filter((x) => !ids.includes(x.id)); salvar();
      api('capturas_resolver', { ids }).catch(() => {});
      aviso(`${novos.length} lançamento(s) do banco entraram sozinhos${conciliados ? `, ${conciliados} já previstos foram dados como pagos/recebidos` : ''}${cartoesNovos ? ` e ${cartoesNovos} cartão(ões) foram criados` : ''}.`);
    } finally { autoLancando = false; }
  }
  /* uma vez por conta: oferece tirar as saídas que o banco já tinha lançado sozinho (Pix enviado etc.) */
  async function limparSaidasDoBanco() {
    const d = D(); if (!USER.logado || d.limpezaSaidas) return;
    const sobra = d.lancs.filter((l) => l.tipo === 'despesa' && /banco conectado/i.test(l.nota || '') && !F.ehCartao(l));
    if (!sobra.length) { d.limpezaSaidas = true; salvar(); return; }
    const tot = F.arred(sobra.reduce((s, l) => s + l.valor, 0));
    const ok = await confirmar('Tirar os gastos que vieram do banco?', `Encontrei ${sobra.length} gastos (Pix enviados e pagamentos de conta, ${m(tot)} no total) que o banco lançou sozinho. Como você prefere lançar tudo à mão, posso apagar esses. Não dá para desfazer.`, 'Apagar esses gastos', true);
    d.limpezaSaidas = true;
    if (ok) { const ids = new Set(sobra.map((l) => l.id)); d.lancs = d.lancs.filter((l) => !ids.has(l.id)); aviso(`${sobra.length} gastos do banco foram apagados.`); }
    salvar(); render();
  }
  async function carregarCapturas() {
    try { const r = await api('capturas'); V.rev = r.capturas || []; V.chave = r.chave || null; } catch (e) { V.rev = V.rev || []; }
    await autoLancarBanco();
    await limparSaidasDoBanco();
    if (USER.logado && !dlg.open && (V.tela === 'inicio' || V.tela === 'mais')) render();
  }
  const catOpts = (tipo, sel) => catsDe(tipo).filter((c) => c.nome !== 'Cartão').map((c) => `<option value="${esc(c.nome)}" ${c.nome === sel ? 'selected' : ''}>${esc(c.icone)} ${esc(c.nome)}</option>`).join('');
  function formRevisar() {
    const d = D(); const lista = V.rev || [];
    if (!lista.length) {
      abrir('Para revisar', '<p class="mut">Nada para revisar agora. Quando o banco avisar uma compra, ela aparece aqui para você conferir e lançar com um toque.</p><div class="botoes rodape-form"><button class="btn sec" type="button" data-acao="captura-config">Configurar avisos automáticos</button></div>');
      return;
    }
    const ehCredito = (l) => !!(l.cartao || l.final);
    if (lista.some(ehCredito) && !d.cartoes.length) { // compra no crédito precisa de um cartão: cria um para não cair no saldo da conta
      const fin = (lista.find((l) => l.final) || {}).final || '';
      d.cartoes.push({ id: uid(), nome: 'Cartão do banco', limite: 0, fechamento: 1, vencimento: 10, cor: '#8A3DFF', final: fin }); salvar();
      aviso('Criamos o "Cartão do banco" para as compras no crédito. Confira o fechamento e o vencimento em Cartões.');
    }
    const opcConta = (tipo, sel, credito) => (tipo === 'receita' && !credito ? d.contas.map((c) => [c.id, c.nome]) : d.contas.map((c) => [c.id, c.nome]).concat(d.cartoes.map((c) => ['c:' + c.id, '💳 ' + c.nome])))
      .map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');
    const contaPadrao = (l) => { if (!ehCredito(l) || !d.cartoes.length) { const cb = contaDoBanco(l.conexao); return (cb || d.contas[0]).id; } const c = d.cartoes.find((x) => x.final && x.final === l.final); return 'c:' + (c || d.cartoes[0]).id; };
    const linhas = lista.map((l, i) => `<div class="imp-lin rev-lin"><label class="imp-sel"><input type="checkbox" name="sel-${i}" checked aria-label="Lançar ${esc(l.desc)}"><span class="imp-d"><b>${esc(l.desc)}</b><small>${new Date(l.data + 'T12:00:00').toLocaleDateString('pt-BR')} · <span class="num ${l.tipo === 'receita' ? 'pos' : 'neg'}">${l.tipo === 'receita' ? '+' : '−'} ${F.brl(l.valor)}</span></small></span></label><span class="rev-sel"><select name="cat-${i}" aria-label="Categoria de ${esc(l.desc)}">${catOpts(l.tipo, F.sugerirCategoria(l.desc, l.tipo, d.lancs))}</select><select name="conta-${i}" aria-label="Conta de ${esc(l.desc)}">${opcConta(l.tipo, contaPadrao(l), ehCredito(l))}</select></span></div>`).join('');
    abrir('Para revisar', `<p class="mut">Estes avisos vieram do seu banco. Confira a categoria e a conta e lance as que estão certas.</p><div class="card imp-lista">${linhas}</div>
      <div class="botoes rodape-form"><button class="btn sec" type="button" id="rev-descartar">Descartar marcadas</button><button class="btn" type="submit">Lançar marcadas</button></div>`,
    (fd) => {
      const ids = []; const novos = [];
      lista.forEach((l, i) => {
        if (!fd.get('sel-' + i)) return;
        const conta = fd.get('conta-' + i); const cartao = F.ehCartao({ conta });
        novos.push({ id: uid(), tipo: l.tipo, desc: l.desc, valor: l.valor, data: l.data, categoria: fd.get('cat-' + i), conta, boleto: false, pago: !cartao, nota: 'Veio de um aviso do banco', tags: [], ignorar: false });
        ids.push(l.id);
      });
      if (!ids.length) { aviso('Marque ao menos um item.'); return false; }
      d.lancs.push(...novos); V.rev = V.rev.filter((x) => !ids.includes(x.id)); salvar();
      api('capturas_resolver', { ids }).catch(() => {}); render(); aviso(`${novos.length} lançamento(s) criado(s).`);
    }, (f) => {
      $('#rev-descartar', f).onclick = async () => {
        const ids = lista.filter((l, i) => f['sel-' + i] && f['sel-' + i].checked).map((l) => l.id);
        if (!ids.length) { aviso('Marque ao menos um item.'); return; }
        if (!(await confirmar('Descartar avisos?', `${ids.length} aviso(s) do banco serão descartados e não viram lançamento.`, 'Descartar'))) return;
        V.rev = V.rev.filter((x) => !ids.includes(x.id)); api('capturas_resolver', { ids }).catch(() => {}); dlg.close(); render(); aviso('Descartado.');
      };
    });
  }
  function formCaptura() {
    const url = location.origin + location.pathname.replace(/[^/]*$/, '') + 'api/captura.php';
    abrir('Compras automáticas', `<p class="mut">Seu celular manda o aviso de compra do banco para cá e a plataforma cria um item em <b>Para revisar</b>. Você não precisa dar a senha do banco a ninguém e não paga nada.</p>
      <section class="card cap-passo"><h3>1. Gere sua chave</h3><p class="mut">É como uma senha só para este recurso. Ela aparece uma vez só; gerar outra desliga a anterior.</p>
        <button class="btn sec" type="button" id="cap-gerar">Gerar chave</button>
        <div id="cap-chave" hidden><label class="campo"><span>Sua chave (guarde agora)</span><input id="cap-token" readonly></label><button class="btn sec mini" type="button" data-copiar="#cap-token">Copiar chave</button></div></section>
      <section class="card cap-passo"><h3>2. Endereço para onde enviar</h3><label class="campo"><span>Endereço</span><input id="cap-url" readonly value="${esc(url)}"></label><button class="btn sec mini" type="button" data-copiar="#cap-url">Copiar endereço</button></section>
      <section class="card cap-passo"><h3>3. Configure no celular</h3>
        <details><summary>iPhone (app Atalhos)</summary><ol class="cap-ol"><li>Abra Atalhos → Automação → Nova automação → <b>Mensagem</b> (ou <b>E-mail</b>) e escolha o remetente do banco.</li><li>Ação <b>Obter conteúdo de URL</b>: coloque o endereço acima, método <b>POST</b>.</li><li>Cabeçalho <b>Authorization</b> com o valor <b>Bearer</b>, um espaço e a sua chave.</li><li>Corpo da solicitação em <b>JSON</b>: campo <b>texto</b> = Conteúdo da mensagem.</li><li>Marque <b>Executar imediatamente</b>.</li></ol></details>
        <details><summary>Android (app MacroDroid, grátis)</summary><ol class="cap-ol"><li>Novo macro → gatilho <b>Notificação recebida</b> e escolha o app do seu banco.</li><li>Ação <b>Requisição HTTP</b>, método <b>POST</b>, o endereço acima.</li><li>Cabeçalho <b>Authorization: Bearer</b> e a sua chave.</li><li>Corpo em JSON com o campo <b>texto</b> recebendo o texto da notificação (use a variável de texto da notificação do app).</li></ol></details>
        <details><summary>Banco que avisa por e-mail</summary><p class="mut">Se o seu e-mail permite regra de encaminhamento automático para um serviço de webhook, aponte para o endereço acima. Se precisar de ajuda, escreva para lepvi@lepvi.com.br.</p></details></section>
      <section class="card cap-passo"><h3>4. Confira se o celular está enviando</h3><p id="cap-status" class="mut" role="status" aria-live="polite"></p><button class="btn sec" type="button" id="cap-verificar">Verificar agora</button><p class="mut">Faça uma compra pequena ou peça ao banco um aviso de teste: quando o celular enviar, aqui aparece "recebido".</p></section>
      <section class="card cap-passo"><h3>5. Teste o texto do aviso</h3><p class="mut">Cole um aviso real do banco (ou use o exemplo) e veja se a plataforma entende.</p>
        <label class="campo"><span>Texto do aviso</span><textarea id="cap-texto" maxlength="600">Compra aprovada R$ 89,90 no estabelecimento MERCADO SOL com cartão final 1234.</textarea></label>
        <button class="btn sec" type="button" id="cap-testar">Testar</button><p id="cap-res" class="mut" role="status"></p></section>`, null, (f) => {
      const quando = (t) => { const min = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return min < 1 ? 'agora há pouco' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} dia(s)`; };
      const pintarStatus = () => { const c = V.chave; $('#cap-status', f).textContent = !c ? 'Nenhuma chave criada ainda. Faça o passo 1.' : c.ultimo_uso ? `✅ O celular enviou um aviso ${quando(c.ultimo_uso)}. Está funcionando.` : '⏳ Chave criada, mas nenhum aviso chegou ainda do celular.'; };
      pintarStatus();
      $('#cap-verificar', f).onclick = async () => { await carregarCapturas(); pintarStatus(); };
      $('#cap-gerar', f).onclick = async () => {
        if (!(await confirmar('Gerar uma chave nova?', 'A chave anterior, se existir, deixa de funcionar e você precisará atualizar o celular.', 'Gerar chave', false))) return;
        try { const r = await api('captura_token', {}); $('#cap-token', f).value = r.token; $('#cap-chave', f).hidden = false; V.chave = { criada_em: Math.floor(Date.now() / 1000), ultimo_uso: null }; pintarStatus(); aviso('Chave gerada. Copie e guarde agora: ela não aparece de novo.'); } catch (e) { aviso(e.message); }
      };
      f.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => { const el = $(b.dataset.copiar, f); try { await navigator.clipboard.writeText(el.value); aviso('Copiado.'); } catch (e) { el.select(); aviso('Selecione e copie manualmente.'); } }));
      $('#cap-testar', f).onclick = async () => {
        const res = $('#cap-res', f); res.textContent = 'Testando…';
        try { const r = await api('captura_teste', { texto: $('#cap-texto', f).value }); V.rev = [r.captura].concat(V.rev || []); const c = r.captura; res.textContent = `Entendi: ${c.tipo === 'receita' ? 'receita' : 'compra'} de ${F.brl(c.valor)} em "${c.desc}". Ela já está em Para revisar.`; } catch (e) { res.textContent = e.message; }
      };
    });
  }
  /* ---------- Open Finance pelo Meu Pluggy (grátis, uso pessoal) ---------- */
  async function carregarConexoes() {
    try { V.of = await api('conexoes'); } catch (e) { V.of = V.of || { ativo: false, tem_credencial: false, conexoes: [] }; }
    if (USER.logado && aplicarSaldoBanco() && !dlg.open) render();
    return V.of;
  }
  /* O saldo da conta ligada ao banco é o saldo real informado pelo banco (Open Finance). Fatura de cartão nunca entra no saldo. */
  const quandoFoi = (t) => { const min = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return min < 1 ? 'atualizado agora' : min < 60 ? `atualizado há ${min} min` : min < 1440 ? `atualizado há ${Math.round(min / 60)} h` : `atualizado há ${Math.round(min / 1440)} dia(s)`; };
  function aplicarSaldoBanco() {
    if (!USER.logado || !V.of || !Array.isArray(V.of.conexoes)) return 0;
    const n = F.vincularSaldoBanco(D(), V.of.conexoes); if (n) salvar(); return n;
  }
  /* Ao abrir o app ou voltar para ele: se o banco não foi lido na última hora, busca saldo e movimentações em segundo plano (sem aviso; o horário aparece no Início). */
  async function atualizarBancoSeAntigo() {
    const cxs = (V.of && V.of.conexoes) || []; const umaHora = Date.now() / 1000 - 3600;
    if (!USER.logado || !cxs.length || !cxs.some((c) => !c.ultima_sync || c.ultima_sync < umaHora)) return;
    try { await api('conexao_sincronizar', {}); await carregarConexoes(); await carregarCapturas(); if (!dlg.open) render(); } catch (e) { /* tenta de novo na próxima abertura */ }
  }
  /* o aplicativo instalado fica aberto em segundo plano: ao voltar para ele, busca o banco de novo sem precisar fechar */
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && USER.logado) carregarConexoes().then(atualizarBancoSeAntigo); });
  const contaDoBanco = (cxId) => D().contas.find((c) => cxId && c.ofConexao === cxId);
  /* Open Finance (Meu Pluggy) só aparece quando o servidor libera: no app vendido o caminho é importar o extrato OFX/CSV. */
  const ofLiberado = () => !!(V.of && V.of.ativo);
  async function formOpenFinance() {
    const of = V.of || await carregarConexoes();
    if (!of.ativo) return formComoExportar();
    const quando = (t) => { if (!t) return 'ainda não sincronizou'; const min = Math.max(0, Math.round((Date.now() / 1000 - t) / 60)); return min < 1 ? 'atualizado agora há pouco' : min < 60 ? `atualizado há ${min} min` : min < 1440 ? `atualizado há ${Math.round(min / 60)} h` : `atualizado há ${Math.round(min / 1440)} dia(s)`; };
    const renova = of.conexoes.length ? new Date(Math.min(...of.conexoes.map((c) => c.criado_em)) * 1000 + 365 * 86400000).toLocaleDateString('pt-BR') : '';
    const lista = of.conexoes.map((c) => `<div class="of-cx"><span class="of-ic" aria-hidden="true">🏦</span><span class="of-t"><b>${esc(c.instituicao)}</b><small>${c.status === 'erro' ? '⚠️ precisa de atenção, toque em Atualizar agora' : esc(quando(c.ultima_sync))}</small>${c.saldo != null ? `<small>Saldo no banco: <b class="num">${F.brl(c.saldo)}</b></small><small>${contaDoBanco(c.id) ? `Vai sozinho para <b>${esc(contaDoBanco(c.id).nome)}</b>` : 'Ainda não ligado a uma conta da plataforma'}</small><button class="link" type="button" data-of-saldo="${esc(c.id)}">${contaDoBanco(c.id) ? 'Trocar conta' : 'Escolher conta'}</button>` : ''}</span><button class="btn sec mini" type="button" data-of-sair="${esc(c.id)}" aria-label="Desconectar ${esc(c.instituicao)}">Desconectar</button></div>`).join('');
    const campoCred = of.tem_credencial ? '' : `<label class="campo"><span>Client ID</span><input name="client_id" autocomplete="off" autocapitalize="off" spellcheck="false" required></label><label class="campo"><span>Client Secret</span><input name="client_secret" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>`;
    const formulario = of.conexoes.length < 5 ? `<section class="card cap-passo"><h3>${of.conexoes.length ? 'Adicionar outro banco' : '3. Cole os códigos aqui'}</h3>
        <label class="campo"><span>Nome do banco (como você quer ver)</span><input name="instituicao" maxlength="60" placeholder="Ex.: Nubank" required></label>
        <label class="campo"><span>Código do item (itemId)</span><input name="item_id" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
        ${campoCred}
        <button class="btn" type="submit">Conectar e trazer os últimos 30 dias</button></section>` : '<p class="mut">Você chegou ao limite de 5 bancos do Meu Pluggy gratuito.</p>';
    abrir('Bancos conectados', `<p class="mut">Conexão pelo <b>Meu Pluggy</b>, o caminho gratuito do Open Finance para uso pessoal. As compras do banco chegam sozinhas em <b>Para revisar</b>, todo dia.</p>
      ${lista ? `<section class="card">${lista}</section><div class="botoes"><button class="btn sec" type="button" id="of-atualizar">Atualizar agora</button></div>` : ''}
      ${renova ? `<p class="mut">A autorização do Meu Pluggy vale 1 ano. Renove por volta de <b>${esc(renova)}</b>.</p>` : ''}
      ${of.conexoes.length ? '' : `<section class="card cap-passo"><h3>1. Conecte seu banco no Meu Pluggy</h3><p class="mut">Crie sua conta em <a href="https://meu.pluggy.ai" target="_blank" rel="noopener">meu.pluggy.ai</a> e autorize seu banco lá. A senha do banco fica só com eles.</p></section>
      <section class="card cap-passo"><h3>2. Pegue seus códigos no painel do Pluggy</h3><ol class="cap-ol"><li>Entre em <a href="https://dashboard.pluggy.ai" target="_blank" rel="noopener">dashboard.pluggy.ai</a> com a mesma conta.</li><li>Abra <b>Aplicações → sua aplicação → Demo → Conectar Conta</b> e escolha <b>MeuPluggy</b> (não o seu banco).</li><li>Copie o <b>itemId</b> do banco em <i>Itens conectados</i>.</li><li>Em Aplicações, copie o <b>Client ID</b> e gere o <b>Client Secret</b> (ele só aparece uma vez).</li></ol><p class="mut"><a href="https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use" target="_blank" rel="noopener">Guia oficial com as telas</a></p></section>`}
      ${formulario}
      <section class="card cap-passo"><h3>Sua segurança</h3><ul class="cap-ol"><li>Os códigos ficam <b>criptografados</b> e só servem para <b>ler</b>: não movem dinheiro.</li><li>Cada movimentação entra uma vez só. O pagamento da fatura do cartão é ignorado para não duplicar.</li><li>Você desconecta a qualquer momento, aqui ou no Meu Pluggy.</li></ul>${of.tem_credencial ? '<button class="link" type="button" id="of-esquecer">Apagar meus códigos do Pluggy daqui</button>' : ''}</section>`,
    (fd) => {
      const corpo = { instituicao: fd.get('instituicao'), item_id: fd.get('item_id'), client_id: fd.get('client_id') || '', client_secret: fd.get('client_secret') || '' };
      const bt = dlg.querySelector('button[type="submit"]'); bt.disabled = true; bt.textContent = 'Conectando…';
      api('pluggy_conectar', corpo).then(async (r) => { await carregarConexoes(); await carregarCapturas(); dlg.close(); render(); aviso(r.aviso ? r.aviso : `Banco conectado. ${r.novas} movimentação(ões) em Para revisar.`); })
        .catch((e) => { aviso(e.message); bt.disabled = false; bt.textContent = 'Conectar e trazer os últimos 30 dias'; });
      return false;
    }, (f) => {
      const at = $('#of-atualizar', f);
      if (at) at.onclick = async () => { at.disabled = true; at.textContent = 'Atualizando…'; try { const r = await api('conexao_sincronizar', {}); await carregarConexoes(); await carregarCapturas(); dlg.close(); render(); aviso(r.aviso ? r.aviso : `${r.novas} movimentação(ões) nova(s) em Para revisar.`); } catch (e) { aviso(e.message); at.disabled = false; at.textContent = 'Atualizar agora'; } };
      f.querySelectorAll('[data-of-saldo]').forEach((b) => b.addEventListener('click', () => formAcertarSaldo(of.conexoes.find((c) => c.id === b.dataset.ofSaldo))));
      f.querySelectorAll('[data-of-sair]').forEach((b) => b.addEventListener('click', async () => {
        if (!(await confirmar('Desconectar este banco?', 'Os lançamentos já feitos continuam. Novas movimentações deixam de chegar.', 'Desconectar'))) return;
        try { await api('conexao_remover', { id: b.dataset.ofSair }); await carregarConexoes(); dlg.close(); render(); aviso('Banco desconectado.'); } catch (e) { aviso(e.message); }
      }));
      const es = $('#of-esquecer', f);
      if (es) es.onclick = async () => { if (!(await confirmar('Apagar os códigos do Pluggy?', 'Os bancos conectados por eles também saem daqui. Os lançamentos já feitos continuam.', 'Apagar'))) return; try { await api('pluggy_esquecer', {}); await carregarConexoes(); dlg.close(); render(); aviso('Códigos apagados.'); } catch (e) { aviso(e.message); } };
    });
  }
  /* Faz o saldo do app bater com o saldo real do banco (guardado pelo Pluggy na última atualização). */
  function formAcertarSaldo(c) {
    if (!c) return;
    const d = D();
    const atual = contaDoBanco(c.id);
    abrir('Saldo do banco', `<p class="mut">Saldo de <b>${esc(c.instituicao)}</b> no banco: <b class="num">${F.brl(c.saldo)}</b>. Escolha a conta da plataforma que mostra esse saldo. Ela passa a acompanhar o banco sozinha a cada atualização.</p>
      <label class="campo"><span>Conta na plataforma</span><select name="conta">${d.contas.filter((x) => x.tipo !== 'investimento').map((x) => `<option value="${esc(x.id)}" ${atual && atual.id === x.id ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
      <p class="mut">Compras no cartão de crédito ficam na fatura do cartão e não mexem nesse saldo. Os lançamentos continuam; só o ponto de partida da conta é ajustado.</p>
      <div class="botoes"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn" type="submit">Ligar conta</button></div>`, (fd) => {
      const conta = d.contas.find((x) => x.id === fd.get('conta')); if (!conta) return false;
      d.contas.forEach((x) => { if (x.ofConexao === c.id) delete x.ofConexao; });
      conta.ofConexao = c.id; conta.saldoInicial = F.acertarSaldoInicial(d.lancs, conta, c.saldo);
      salvar(); render(); aviso(`${conta.nome} agora acompanha o saldo do banco.`);
    });
  }
  /* Saldo diferente do banco: a pessoa digita o saldo real de hoje de cada conta (ou usa o que o banco conectado informou). Os lançamentos ficam; só o saldo inicial muda. */
  function formCorrigirSaldo() {
    const d = D();
    const banco = ((V.of && V.of.conexoes) || []).filter((c) => c.saldo != null);
    const dica = banco.length ? `<p class="mut">Seu banco conectado informou: ${banco.map((c) => `<b>${esc(c.instituicao)}</b> <b class="num">${F.brl(c.saldo)}</b>`).join(', ')}.</p>` : '';
    abrir('Corrigir saldo', `<p class="mut">Abra o app do banco e digite quanto tem <b>hoje</b> em cada conta. Os lançamentos continuam iguais; a plataforma só acerta o ponto de partida para o saldo bater.</p>${dica}
      ${d.contas.filter((x) => !(x.ofConexao && contaDoBanco(x.ofConexao) && ((V.of && V.of.conexoes) || []).some((c) => c.id === x.ofConexao && c.saldo != null))).map((x) => { const sug = d.contas.length === 1 && banco.length === 1 ? banco[0].saldo : F.saldoConta(d.lancs, x); return `<label class="campo"><span>${esc(x.nome)} (hoje na plataforma ${F.brl(F.saldoConta(d.lancs, x))})</span><input name="s-${esc(x.id)}" inputmode="decimal" value="${esc(String(sug).replace('.', ','))}" required></label>`; }).join('')}
      <p class="mut">Tem compra em <b>Para revisar</b>? Aprove ou descarte antes, porque o saldo do banco já inclui essas compras.</p>
      <div class="botoes"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn" type="submit">Corrigir saldo</button></div>`, (fd) => {
      let mudou = 0;
      d.contas.forEach((x) => { if (fd.get('s-' + x.id) === null) return; const v = F.numeroBR(String(fd.get('s-' + x.id) || '')); if (!Number.isFinite(v)) return; if (F.arred(v - F.saldoConta(d.lancs, x)) !== 0) { x.saldoInicial = F.acertarSaldoInicial(d.lancs, x, v); mudou++; } });
      salvar(); render(); aviso(mudou ? 'Saldo corrigido.' : 'Nada mudou: o saldo já batia.');
    });
  }
  /* ---------- divisão de despesas e meta mensal ---------- */
  function formDivisoes() {
    const d = D(); const s = F.saldosDivisao(d.lancs);
    abrir('Divisão de despesas', s.length ? `<p class="mut">Quando você paga uma despesa e divide com alguém (em Mais opções do lançamento), a parte dela aparece aqui até ser acertada.</p>${s.map((x, i) => `<section class="card cap-passo"><div class="sec-h"><h3>${esc(x.nome)}</h3><b class="num">${F.brl(x.total)}</b></div><ul class="lista">${x.itens.map((it) => `<li><div class="item"><div class="txt"><strong>${esc(it.desc)}</strong><span>${new Date(it.data + 'T12:00:00').toLocaleDateString('pt-BR')}</span></div><div class="val num">${F.brl(it.valor)}</div></div></li>`).join('')}</ul><button class="btn sec" type="button" data-acerto="${i}">${esc(x.nome)} me pagou tudo</button></section>`).join('')}`
      : '<p class="mut">Ninguém deve nada agora. Para dividir uma despesa, abra ou crie o lançamento, toque em <b>Mais opções</b> e preencha <b>Dividir com</b>.</p>', null, (f) => {
      f.querySelectorAll('[data-acerto]').forEach((b) => b.addEventListener('click', async () => {
        const x = s[+b.dataset.acerto]; if (!(await confirmar('Marcar como acertado?', `${x.nome} pagou tudo o que devia (${F.brl(x.total)}).`, 'Sim, acertado', false))) return;
        d.lancs.forEach((l) => (l.divisao || []).forEach((p) => { if (p.nome === x.nome) p.pago = true; }));
        salvar(); render(); formDivisoes(); aviso('Acertado.');
      }));
    });
  }
  function metaMes(o) {
    const r = F.metaObjetivo(o, F.mesDe(F.hojeISO())); if (!r.falta) return '';
    if (!r.planejado) return '<p class="mut" style="margin:10px 0 0">Defina um prazo ou um valor por mês para acompanhar mês a mês.</p>';
    return `<div style="margin-top:12px"><p class="mut num" style="margin:0 0 6px">Este mês: ${m(r.noMes)} de ${m(r.planejado)} ${o.mensal > 0 ? 'planejados' : 'sugeridos'}${r.restam ? ` · faltam ${r.restam} ${r.restam === 1 ? 'mês' : 'meses'}` : ''}</p><div class="barra ${r.noAlvo ? 'ok' : ''}" role="img" aria-label="${r.pctMes}% da meta do mês"><i style="width:${r.pctMes}%"></i></div><p class="mut" style="margin:6px 0 0">${r.noAlvo ? 'Meta do mês batida. 🎉' : `Faltam ${m(F.arred(r.planejado - r.noMes))} para a meta deste mês.`}</p></div>`;
  }
  /* ---------- fotos de comprovante ---------- */
  async function reduzirFoto(arq) {
    const bmp = await createImageBitmap(arq, { imageOrientation: 'from-image' });
    const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }
  function montarAnexos(f, lancId) {
    const lista = $('#anexos-lista', f);
    const pintar = async () => {
      try {
        const r = await api('anexos&lanc=' + encodeURIComponent(lancId));
        lista.innerHTML = r.anexos.length ? r.anexos.map((a) => `<figure class="anexo" data-an="${a.id}"><img alt="Foto do comprovante (toque para ampliar)" tabindex="0"><button class="link" type="button" data-del-an="${a.id}">Remover</button></figure>`).join('') : '<small class="mut">Nenhuma foto ainda.</small>';
        r.anexos.forEach(async (a) => { try { const x = await api('anexo&id=' + a.id); const im = $(`[data-an="${a.id}"] img`, lista); if (im) im.src = x.dataUrl; } catch (e) { /* miniatura indisponível */ } });
      } catch (e) { lista.innerHTML = `<small class="mut">${esc(e.message)}</small>`; }
    };
    lista.addEventListener('click', async (ev) => {
      const im = ev.target.closest('img'); if (im) { im.classList.toggle('grande'); return; }
      const del = ev.target.closest('[data-del-an]'); if (!del) return;
      if (!(await confirmar('Remover esta foto?', 'A foto do comprovante será apagada.', 'Remover'))) return;
      try { await api('anexo_excluir', { id: del.dataset.delAn }); await pintar(); } catch (e) { aviso(e.message); }
    });
    $('#anexo-arq', f).addEventListener('change', async (ev) => {
      const arq = ev.target.files && ev.target.files[0]; ev.target.value = '';
      if (!arq || !/^image\//.test(arq.type)) { aviso('Escolha uma foto (JPG, PNG ou WebP).'); return; }
      try { aviso('Enviando a foto…'); await api('anexo_enviar', { lanc: lancId, dataUrl: await reduzirFoto(arq) }); aviso('Foto guardada.'); await pintar(); }
      catch (e) { aviso(e.message && !/bitmap|decode|source/i.test(e.message) ? e.message : 'Não consegui usar essa foto. Tente um JPG ou PNG.'); }
    });
    pintar();
  }
  const soltarAnexos = (lancs) => { lancs.forEach((l) => api('anexo_excluir', { lanc: l.id }).catch(() => {})); };

  const m = (v) => (S.oculto ? 'R$ •••' : F.brl(v));
  function aviso(t, ms) {
    /* janela aberta (dialog) fica acima do aviso da página: mostra a mensagem dentro dela, senão o erro some */
    const dl = document.getElementById('dlg');
    if (dl && dl.open && (ms === undefined || ms === 'ok')) { /* avisos com tempo (ex.: "Salvo ✓" do salvamento automático) seguem na página */
      let b = dl.querySelector('.erro-dlg');
      if (!b) { b = document.createElement('p'); b.className = 'erro-dlg'; b.setAttribute('role', 'alert'); const f = dl.querySelector('form'); (f || dl).appendChild(b); }
      b.classList.toggle('ok', ms === 'ok'); b.setAttribute('role', ms === 'ok' ? 'status' : 'alert'); b.textContent = t; b.scrollIntoView({ block: 'nearest' }); return;
    }
    const el = $('#aviso'); el.textContent = t; el.classList.add('on'); clearTimeout(aviso.t); aviso.t = setTimeout(() => el.classList.remove('on'), typeof ms === 'number' ? ms : 6000); }

  const NOME_MES = (x) => new Date(x + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long' }) + ' ' + x.slice(0, 4);
  const MES_CURTO = (x) => new Date(x + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  const DIA_LONGO = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' }).replace('.', '');
  const DATA_CURTA = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
  /* cor clara (Mercado Pago amarelo): em vez de escurecer até ficar barro, vai para um amarelo mais forte e a letra fica azul-marinho */
  const claro = (cor) => { const h = String(cor || '').replace('#', ''); if (!/^[0-9a-f]{6}$/i.test(h)) return false; const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); return (r * .299 + g * .587 + b * .114) > 180; };
  const fundo = (cor) => (claro(cor) ? `background:linear-gradient(135deg,${cor},#FFC800);color:#2D3277` : `background:linear-gradient(135deg,${cor},#0D0D0F 150%)`);
  const EYE = '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  const EYE_OFF = '<path d="M9.9 4.2A10.6 10.6 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-3.2 4.3M6.6 6.6A17 17 0 0 0 2 12s3.5 8 10 8a10.4 10.4 0 0 0 5.4-1.5"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="M2 2l20 20"/>';
  const ICONES = {
    inicio: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
    lancs: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    cartoes: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18"/>',
    planejar: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  };

  const catInfo = (n, t) => { const d = D(); const c = [...((d.cats && d.cats.despesa) || []), ...((d.cats && d.cats.receita) || [])].find((x) => x.nome === n); return c ? { nome: c.nome, icone: c.icone, cor: c.cor } : F.catInfo(n, t); };
  const catsDe = (tipo) => F.CATEGORIAS[tipo].concat((D().cats && D().cats[tipo]) || []);
  const nomeConta = (id) => {
    if (!id) return '';
    if (F.ehCartao({ conta: id })) { const c = D().cartoes.find((x) => x.id === id.slice(2)); return c ? c.nome : 'Cartão'; }
    const c = D().contas.find((x) => x.id === id); return c ? c.nome : 'Conta';
  };

  /* ---------- peças ---------- */
  const SV = (c, corpo) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corpo}</svg>`;
  const ICO = {
    despesa: SV('#C0392B', '<path d="M12 4v14M6 12l6 6 6-6"/>'),
    receita: SV('#12877B', '<path d="M12 20V6M6 12l6-6 6 6"/>'),
    cartao: SV('#3F4DFF', '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>'),
    fatura: SV('#3F4DFF', '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>'),
  };
  function seletorMes() {
    const viz = (d) => { const x = F.somaMes(V.mes, d); return `<button type="button" class="viz" data-acao="mes" data-d="${d}" aria-label="Ir para ${esc(NOME_MES(x))}">${esc(new Date(x + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''))}</button>`; };
    return `<div class="mes"><button type="button" data-acao="mes" data-d="-1" aria-label="Mês anterior">‹</button>${viz(-1)}<strong>${esc(NOME_MES(V.mes))}</strong>${viz(1)}<button type="button" data-acao="mes" data-d="1" aria-label="Próximo mês">›</button></div>`;
  }
  function rosca(entradas, centro) {
    const total = entradas.reduce((s, e) => s + e[1], 0) || 1;
    let acc = 0; const stops = [];
    entradas.forEach(([n, v, cor]) => { const a = (acc / total) * 100; acc += v; stops.push(`${cor} ${a}% ${(acc / total) * 100}%`); });
    return `<div class="rosca-bloco"><div class="rosca" role="img" aria-label="Gráfico de ${esc(centro)}" style="background:conic-gradient(${stops.join(',') || '#ECEBE6 0 100%'})"><span>${esc(centro)}<br>${m(total === 1 && !entradas.length ? 0 : total)}</span></div>
      <div class="legenda">${entradas.slice(0, 6).map(([n, v, cor]) => `<div><i style="background:${cor}"></i><span>${esc(n)}</span><b class="num">${Math.round((v / total) * 100)}% · ${m(v)}</b></div>`).join('')}</div></div>`;
  }
  const entradasCat = (porCat, tipo) => {
    const lista = Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([n, v]) => [n, v, catInfo(n, tipo).cor]);
    if (lista.length > 6) { const resto = lista.slice(5).reduce((s, e) => s + e[1], 0); return lista.slice(0, 5).concat([['Demais categorias', resto, '#94A3B8']]); }
    return lista;
  };
  const iconePix = (tipo) => `<span class="pix-ic" role="img" aria-label="${tipo === 'receita' ? 'PIX recebido' : 'PIX enviado'}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#12877B" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.2l3.3 3.3L12 9.8 8.7 6.5zM12 20.8l-3.3-3.3 3.3-3.3 3.3 3.3zM3.2 12l3.3-3.3L9.8 12l-3.3 3.3zM20.8 12l-3.3 3.3-3.3-3.3 3.3-3.3z"/></svg><i class="pix-seta ${tipo === 'receita' ? 'in' : 'out'}" aria-hidden="true">${tipo === 'receita' ? '↙' : '↗'}</i></span>`;
  /* devolve ao formulário o que a pessoa já tinha preenchido (e escolhe a categoria recém-criada) */
  function repor(antes, categoria) {
    const els = [...dlg.querySelectorAll('input,select,textarea')];
    antes.forEach(([nome, valor, tipo, marcado]) => els.filter((e) => e.name === nome).forEach((e) => {
      if (tipo === 'radio') { if (e.value === valor && marcado) e.checked = true; } else if (tipo === 'checkbox') e.checked = marcado; else e.value = valor;
    }));
    const c = categoria && els.find((e) => e.name === 'categoria' && e.value === categoria); if (c) c.checked = true;
    const v = els.find((e) => e.name === 'valor'); if (v) v.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function itemLanc(l) {
    const transf = l.tipo === 'transf';
    let info = transf ? { icone: '🔁', cor: '#2D4BFF' } : catInfo(l.categoria, l.tipo);
    if (!transf && /\bpix\b/i.test(l.desc || '')) info = { icone: iconePix(l.tipo), cor: '#32BCAD' }; /* PIX enviado / PIX recebido ganham ícone próprio */
    const cartao = F.ehCartao(l);
    const sub = transf ? `${esc(nomeConta(l.conta))} → ${esc(nomeConta(l.destino))}` : `${esc(l.categoria)} · ${cartao ? '💳 ' : ''}${esc(nomeConta(l.conta))}${(l.tags || []).map((t) => ` <span class="tag">#${esc(t)}</span>`).join('')}${l.por && V.esp && V.esp.papel !== 'sozinho' ? ` · ${esc(l.por)}` : ''}${(l.coment || []).length ? ` · 💬 ${l.coment.length}` : ''}`;
    const sinal = l.tipo === 'receita' || l.valor < 0 ? '+ ' : transf ? '' : '− ';
    const cor = l.tipo === 'receita' || l.valor < 0 ? 'pos' : transf ? '' : 'neg';
    /* data de cada lançamento (na parcela, o dia da compra) e etiqueta das parceladas; o banco não informa a hora */
    const compra = /Compra de (\d{2}\/\d{2})/.exec(l.nota || '');
    const dia = compra ? (DATA_CURTA(l.data) !== compra[1] ? `${DATA_CURTA(l.data)} · compra em ${compra[1]}` : `compra em ${compra[1]}`) : new Date(l.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).replace('.', '');
    const parc = l.modoSerie === 'parcelado' && l.n && l.de; const faltam = parc ? l.de - l.n : 0;
    const etiqueta = parc ? ` <span class="selo parc">Parcela ${l.n} de ${l.de} · ${faltam ? `${faltam === 1 ? 'falta 1' : `faltam ${faltam}`}` : 'última'}</span>` : '';
    const titulo = l.desc ? (parc ? l.desc.replace(/ \(\d+\/\d+\)$/, '') : l.desc) : (transf ? 'Transferência' : l.categoria);
    const visto = cartao ? '' : `<button class="visto ${l.pago ? 'on' : ''}" type="button" data-acao="alternar" data-id="${l.id}" aria-label="Pago ou recebido: ${esc(l.desc || l.categoria)}" aria-pressed="${!!l.pago}">${l.pago ? '✓' : ''}</button>`;
    if (V.sel && !transf) { const on = V.sel.has(l.id); return `<li><button class="item marcar" type="button" data-acao="marcar" data-id="${l.id}" aria-pressed="${on}"><span class="caixa" aria-hidden="true">✓</span><span class="ic" style="background:${info.cor}22">${info.icone}</span><span class="txt"><strong>${esc(titulo)}</strong><span class="item-data">📅 ${dia}${etiqueta}</span><span>${sub}</span></span><span class="val num ${cor}">${sinal}${m(Math.abs(l.valor))}</span></button></li>`; }
    return `<li><div class="item lanc"><button class="item" style="border:0;padding:0;flex:1;min-width:0" type="button" data-acao="editar" data-id="${l.id}"><span class="ic" style="background:${info.cor}22">${info.icone}</span><span class="txt"><strong>${esc(titulo)}</strong><span class="item-data">📅 ${dia}${etiqueta}</span><span>${sub}${!l.pago && !cartao ? (l.auto ? ' · <span class="selo auto">Desconta sozinho</span>' : ' · <span class="selo hoje">Pendente</span>') : ''}${l.auto && l.pago ? ' · <span class="selo auto">Descontado sozinho</span>' : ''}</span></span><span class="val num ${cor}">${sinal}${m(Math.abs(l.valor))}</span></button>${visto}<button class="mais-lanc" type="button" data-acao="menu-lanc" data-id="${l.id}" aria-label="Editar ou excluir: ${esc(l.desc || l.categoria)}" title="Editar ou excluir">⋯</button></div></li>`;
  }
  const txtSel = () => `${V.sel.size} ${V.sel.size === 1 ? 'selecionado' : 'selecionados'}`;
  const barraSel = () => (V.sel
    ? `<div class="barra-sel" role="toolbar" aria-label="Selecionar vários"><b id="sel-n" aria-live="polite">${txtSel()}</b><button class="btn mini sec" type="button" data-acao="sel-todos">Marcar todos</button><button class="btn mini" type="button" data-acao="sel-cat">Mudar categoria</button><button class="btn mini perigo" type="button" data-acao="sel-excluir">Excluir</button><button class="link" type="button" data-acao="sel-sair">Cancelar</button></div>`
    : '<div class="sel-abrir"><button class="btn mini sec" type="button" data-acao="sel-abrir">Selecionar vários</button></div>');
  function marcar(botao, on) { if (on) V.sel.add(botao.dataset.id); else V.sel.delete(botao.dataset.id); botao.setAttribute('aria-pressed', String(on)); $('#sel-n').textContent = txtSel(); }
  function formCategoriaMassa() {
    const d = D(); const escolhidos = d.lancs.filter((l) => V.sel.has(l.id));
    if (!escolhidos.length) { aviso('Marque pelo menos um lançamento.'); return; }
    const tipo = escolhidos[0].tipo;
    if (escolhidos.some((l) => l.tipo !== tipo)) { aviso('Marque só despesas ou só receitas: as categorias são diferentes.'); return; }
    const cats = catsDe(tipo).filter((c) => c.nome !== 'Cartão'); const series = new Set(escolhidos.map((l) => l.serie).filter(Boolean));
    abrir(`Categoria de ${escolhidos.length} ${escolhidos.length === 1 ? 'lançamento' : 'lançamentos'}`, `${campo('Nova categoria', radios('categoria', cats.map((c) => [c.nome, c.nome, c.icone]), cats[0].nome, 'cats').replace(/<\/div>$/, '<button type="button" class="nova-cat" data-nova-cat><em>＋</em>Nova categoria</button></div>'))}
      ${series.size ? troca('series', 'Mudar também as outras parcelas e repetições', true) : ''}
      <div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn" type="submit">Mudar categoria</button></div>`,
    (fd) => {
      const cat = fd.get('categoria'); const juntas = fd.get('series');
      d.lancs.forEach((l) => { if (l.tipo === tipo && (V.sel.has(l.id) || (juntas && series.has(l.serie)))) l.categoria = cat; });
      V.sel = null; salvar(); render(); aviso('Categoria atualizada.', 'ok');
    }, (f) => { $('[data-nova-cat]', f).onclick = () => formCategoria(tipo, (nome) => { formCategoriaMassa(); repor([], nome); }); });
  }
  function excluirLanc(base) {
    const d = D(); soltarAnexos([base]); d.lancs = d.lancs.filter((x) => x.id !== base.id); salvar(); render(); aviso('Lançamento excluído.');
  }
  function menuLanc(l) {
    if (!l) return;
    abrir('Editar ou excluir', `<p class="mut"><b>${esc(l.desc || l.categoria)}</b> · ${F.brl(l.valor)}</p><div class="acoes-col"><button class="btn" type="button" data-a="e">✏️ Editar este lançamento</button><button class="btn perigo" type="button" data-a="x">🗑️ Excluir este lançamento</button></div>`, null, (f) => {
      $('[data-a=e]', f).onclick = () => { dlg.close(); formLanc(l); };
      $('[data-a=x]', f).onclick = async () => {
        dlg.close();
        if (l.serie) { excluirSerie(l); return; }
        if (await confirmar('Excluir este lançamento?', `${l.desc || l.categoria} (${F.brl(l.valor)}) será apagado. Não dá para desfazer.`, 'Excluir')) excluirLanc(l);
      };
    });
  }
  /* ícone do item: o da categoria da conta (internet, água, assinatura...); fatura usa o cartão */
  function icItem(i) {
    if (i.tipo === 'fatura') return '<span class="ic" style="background:#EEF0FF">💳</span>';
    const info = catInfo(i.categoria, 'despesa');
    const d = String(i.titulo || '').toLowerCase();
    const ic = /internet|wi-?fi|banda larga|fibra/.test(d) ? '🌐' : /luz|energia/.test(d) ? '💡' : /[aá]gua/.test(d) ? '💧' : /telefone|celular|plano/.test(d) ? '📱' : info.icone;
    return `<span class="ic" style="background:${info.cor}22">${ic}</span>`;
  }
  function itemPagar(i) {
    const selo = i.atrasado ? `<span class="selo atraso">Atrasado ${Math.abs(i.dias)}d</span>` : i.dias === 0 ? '<span class="selo hoje">Vence hoje</span>' : `<span class="selo">Em ${i.dias}d</span>`;
    return `<li><div class="item">${icItem(i)}<div class="txt"><strong>${esc(i.titulo)}</strong><span>Vence ${DATA_CURTA(i.vencimento)} · ${selo}</span></div><div class="val num">${m(i.valor)}<br><button class="btn mini" type="button" data-acao="pagar" data-tipo="${i.tipo}" data-id="${esc(i.id)}">Paguei</button></div></div></li>`;
  }

  function itemPago(i) {
    return `<li><div class="item pago-item">${icItem(i)}<div class="txt"><strong>${esc(i.titulo)}</strong><span>Venceu ${DATA_CURTA(i.vencimento)} · <span class="selo ok">Pago</span></span></div><div class="val num">${m(i.valor)}</div></div></li>`;
  }

  /* ---------- telas ---------- */
  function telaInicio() {
    const d = D();
    aplicarSaldoBanco();
    const somaContas = (f) => F.arred(d.contas.filter((c) => !c.fora && f(c)).reduce((t, c) => t + F.saldoConta(d.lancs, c), 0));
    const saldo = somaContas((c) => c.tipo !== 'investimento'); const investido = somaContas((c) => c.tipo === 'investimento');
    const r0 = F.resumoMes(d.lancs, V.mes);
    /* Visão do mês: a fatura conta uma vez só. Despesas = gastos fora do cartão + faturas que vencem no mês; as compras do cartão aparecem à parte, por categoria, só para detalhar (não somam). */
    const fatsVm = fatsCheias(V.mes);
    const soltos = d.lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && !F.doExtrato(l) && !F.ehCartao(l) && F.mesDe(l.data) === V.mes);
    const dentro = d.lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && F.ehCartao(l) && F.mesDe(F.dataVista(l, d.cartoes)) === V.mes);
    const porCat = (arr) => { const o = {}; arr.forEach((l) => { const g = grupoCat(l.categoria); o[g] = F.arred((o[g] || 0) + l.valor); }); return o; };
    const somaV = (arr, f = () => true) => F.arred(arr.filter(f).reduce((t, x) => t + x.valor, 0));
    const despVm = F.arred(somaV(soltos) + somaV(fatsVm));
    const r = { ...r0, despesas: despVm, pago: F.arred(somaV(soltos, (l) => l.pago) + somaV(fatsVm, (f) => f.pago) + F.arred(fatsVm.reduce((t, f) => t + (f.pago ? 0 : f.jaPago), 0))), saldo: F.arred(r0.receitas - despVm), porCategoria: porCat(soltos) };
    const feito = [d.contas.some((c) => c.saldoInicial !== 0), d.cartoes.length > 0, d.lancs.length > 0];
    const guia = !S.guia && !feito.every(Boolean) ? `<section class="card"><h2 class="secao">Vamos organizar suas finanças 🚀</h2><p class="mut">Três passos e o painel já funciona para você.</p><div class="passos">
      ${[['Cadastre onde está seu dinheiro e o saldo de hoje', 'editar-conta-1'], ['Cadastre seus cartões de crédito', 'novo-cartao'], ['Lance sua primeira despesa ou receita', 'novo']].map((p, i) => `<button class="passo ${feito[i] ? 'feito' : ''}" type="button" data-acao="${p[1]}" data-id="${d.contas[0].id}"><span class="n">${feito[i] ? '✓' : i + 1}</span><strong>${p[0]}</strong></button>`).join('')}</div>
      <p style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sec mini" type="button" data-acao="exemplo">Ver com dados de exemplo</button><button class="link" type="button" data-acao="fechar-guia">Dispensar</button></p></section>` : '';
    const pagar = F.aPagar(d.lancs, d.cartoes);
    const cats = entradasCat(r.porCategoria, 'despesa');
    const orc = F.orcamentoMes(d.lancs, d.orcamentos, V.mes).filter((o) => o.pct >= 80).slice(0, 2);
    const fats = F.faturas(d.lancs, d.cartoes).filter((f) => !f.paga);
    const hora = new Date().getHours(); const saud = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
    const vazio = (ic, tit, txt, acao, bt, bloco) => `<section class="card vazio"${bloco ? ` data-bloco="${bloco}"` : ''}><span class="vazio-ic" aria-hidden="true">${ic}</span><h2 class="secao">${tit}</h2><p class="mut">${txt}</p><button class="btn sec" type="button" data-acao="${acao}">${bt}</button></section>`;
    const contasVazio = d.contas.length === 1 && d.contas[0].saldoInicial === 0 && !d.lancs.length;
    const patCard = (() => { fotoPatrimonio(); const p = F.patrimonio(d); const rs = F.reservaPlano(d.lancs, d.contas, d.ativos); if (!d.ativos.length && !(d.patrimonioHist || []).length) return `<section class="card pat-mini"><span aria-hidden="true">🌱</span><div><b>Quanto você tem de verdade?</b><small class="mut">Some contas, investimentos e dívidas e acompanhe metas e reserva.</small></div><button class="btn mini sec" type="button" data-acao="ver-patrimonio">Ver patrimônio</button></section>`; return `<section class="card pat-mini cheio"><div class="sec-h"><h2 class="secao">Patrimônio</h2><button class="link" type="button" data-acao="ver-patrimonio">Ver tudo ›</button></div><b class="grande num">${m(p.liquido)}</b><p class="mut">Investido ${m(p.investido)}${rs.semHistorico ? '' : ` · Reserva ${rs.pct}% da meta`}</p>${rs.semHistorico ? '' : `<div class="barra ${rs.pct >= 100 ? 'ok' : ''}"><i style="width:${rs.pct}%"></i></div>`}</section>`; })();
    return `${avisoAssinatura()}<p class="saudacao"><b>${saud}, ${esc(String((USER.info && USER.info.nome) || '').split(' ')[0])}!</b></p><div class="hero"><small>Saldo geral</small><span class="grande num" data-v="${saldo}">${m(saldo)}</span>${(() => { const cxs = (V.of && V.of.conexoes) || []; const lig = cxs.filter((c) => c.saldo != null && contaDoBanco(c.id)); if (lig.length) { const t = Math.max(...lig.map((c) => c.saldo_em || 0)); return `<button class="link hero-corrigir" type="button" data-acao="ver-extrato" data-id="todos">🏦 Saldo real do banco${t ? ', ' + quandoFoi(t) : ''}</button>`; } if (cxs.length) return '<button class="link hero-corrigir" type="button" data-acao="openfinance">O banco ainda não informou o saldo: toque para atualizar</button>'; return ''; })()}${investido ? `<small class="hero-inv">Investido <b class="num">${m(investido)}</b> · Patrimônio total <b class="num">${m(F.arred(saldo + investido))}</b></small>` : ''}
      <div class="duo"><button type="button" class="duo-b" data-acao="ver-tipo" data-v="receita" aria-label="Ver as receitas do mês, uma a uma"><small>Receitas do mês ›</small><b class="verde num">${m(r.receitas)}</b>${r.receitas > r.recebido ? `<small class="duo-sub">já recebido ${m(r.recebido)} · a receber ${m(F.arred(r.receitas - r.recebido))}</small>` : ''}</button><button type="button" class="duo-b" data-acao="ver-tipo" data-v="despesa" aria-label="Ver as despesas do mês, uma a uma"><small>Despesas do mês ›</small><b class="verm num">${m(r.despesas)}</b>${r.despesas > r.pago ? `<small class="duo-sub">já pago ${m(r.pago)} · a pagar ${m(F.arred(r.despesas - r.pago))}</small>` : ''}</button></div></div>
    ${patCard}
    <button type="button" class="pergunte" data-acao="assistente"><span aria-hidden="true">💬</span><span><b>Pergunte ao assistente</b><small>“Quanto gastei este mês?” “Quanto entrou de PIX?”</small></span><span aria-hidden="true">›</span></button>
    <div class="contas" aria-label="Seus bancos e carteiras">${d.contas.map((c) => `<button class="conta" type="button" data-acao="editar-conta" data-id="${c.id}">${seloBanco(c.nome, c.cor, 'med')}<span class="mut">${esc(c.nome)}</span><b class="num">${m(F.saldoConta(d.lancs, c))}</b></button>`).join('')}<button class="conta nova" type="button" data-acao="nova-conta">+ Banco ou carteira</button></div>
    <div class="rapidas" role="group" aria-label="Ações rápidas">${[['rap-despesa', ICO.despesa, 'Despesa'], ['rap-receita', ICO.receita, 'Receita']].map(([a, i, t]) => `<button type="button" class="rap" data-acao="${a}"><span aria-hidden="true">${i}</span><b>${t}</b></button>`).join('')}<label class="rap"><span aria-hidden="true">${ICO.fatura}</span><b>Enviar fatura</b><input id="arq" type="file" accept=".pdf,.ofx,.csv" hidden></label></div>
    ${(() => { const dv = F.dividas(d.lancs, d.cartoes); return dv.grupos.length ? `<section class="card" data-bloco="dividas"><div class="sec-h"><h2 class="secao">Quanto devo em parcelas</h2><button class="link" type="button" data-acao="ir-devo">Ver tudo</button></div><b class="num devo-total">${m(dv.total)}</b><ul class="lista devo-tipos">${dv.grupos.map((g) => `<li class="vm-par"><span>${IC_DIVIDA[g.tipo]} ${g.titulo}</span><b class="num">${m(g.total)}</b></li>`).join('')}</ul></section>` : ''; })()}
    ${(() => { const bs = bancosConectados(); if (!bs.length) return ''; return `<section data-bloco="bancos"><div class="sec-h"><h2 class="grupo">Meus bancos</h2></div><div class="bancos-linha">${bs.map((b) => `<button type="button" class="banco-card" data-acao="ver-extrato" data-id="${esc(b.id)}">${seloBanco(b.nome, '', 'med')}<span><b>${esc(b.nome)}</b><small>Saldo</small><strong class="num">${b.cx.saldo != null ? m(b.cx.saldo) : b.conta ? m(F.saldoConta(d.lancs, b.conta)) : '—'}</strong></span></button>`).join('')}</div><button class="btn sec extrato-bt" type="button" data-acao="ver-extrato" data-id="todos">📄 Ver extrato dos bancos</button></section>`; })()}

    ${guia}
    ${seletorMes()}
    ${(() => {
      const falta = F.arred(Math.max(0, r.despesas - r.pago)); const aRec = F.arred(Math.max(0, r.receitas - r.recebido));
      const pc = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
      const fatsMes = fatsVm; const top = Object.entries(r.porCategoria).sort((x, y) => y[1] - x[1]); const maior = F.maioresGastos(d.lancs, V.mes, 1)[0];
      const tile = (tit, total, feito, rotFeito, falt, rotFalta, cls) => `<div class="vm-tile"><small>${tit}</small><b class="num">${m(total)}</b><div class="barra ${cls}" role="img" aria-label="${pc(feito, total)}% ${rotFeito}"><i style="width:${pc(feito, total)}%"></i></div><div class="vm-sub"><span>${rotFeito}<b class="num">${m(feito)}</b></span><span>${rotFalta}<b class="num">${m(falt)}</b></span></div></div>`;
      return `<section class="card" data-bloco="visao"><h2 class="secao" style="margin-top:0">Visão de ${esc(nomeMes(V.mes))}</h2>
        <div class="vm-tiles">${tile('Despesas', r.despesas, r.pago, 'Já pago ', falta, 'Falta pagar ', 'neg-b')}${tile('Receitas', r.receitas, r.recebido, 'Já recebido ', aRec, 'Falta receber ', 'ok')}</div>
        ${top.length ? `<h3 class="vm-tit">Para onde está indo o dinheiro <small class="mut">· toque para ver os gastos</small></h3><ul class="vm-cats">${top.map(([nome, v], i) => { const ci = catInfo(nome, 'despesa'); const p = pc(v, r.despesas); return `<li><button type="button" class="vm-linha" data-acao="ver-cat" data-cat="${esc(nome)}" aria-label="Ver os gastos de ${esc(nome)}"><span class="vm-ic" style="background:${ci.cor}22" aria-hidden="true">${ci.icone}</span><span class="vm-nome"><span class="vm-l"><b>${esc(nome)}</b><span class="num">${m(v)} <small>${p}%</small></span></span><span class="barra ${i === 0 ? 'alerta' : 'ok'}"><i style="width:${p}%"></i></span></span><span class="vm-seta" aria-hidden="true">›</span></button></li>`; }).join('')}</ul>${maior ? `<p class="mut vm-maior">Maior gasto do mês: <b>${esc(maior.desc)}</b>, ${m(maior.valor)} em ${DATA_CURTA(maior.data)}.</p>` : ''}` : '<p class="mut">Sem despesas neste mês ainda.</p>'}${dentro.length ? `<h3 class="vm-tit">Dentro das faturas, por categoria <small class="mut">· só detalhe, já está nas faturas abaixo</small></h3><ul class="vm-cats vm-dentro">${Object.entries(porCat(dentro)).sort((x, y) => y[1] - x[1]).map(([nome, v]) => { const ci = catInfo(nome, 'despesa'); const tD = somaV(dentro); const p = pc(v, tD); return `<li><button type="button" class="vm-linha" data-acao="ver-cat" data-grp="cartao" data-cat="${esc(nome)}" aria-label="Ver as compras de ${esc(nome)} nas faturas"><span class="vm-ic" style="background:${ci.cor}22" aria-hidden="true">${ci.icone}</span><span class="vm-nome"><span class="vm-l"><b>${esc(nome)}</b><span class="num">${m(v)} <small>${p}%</small></span></span><span class="barra ok"><i style="width:${p}%"></i></span></span><span class="vm-seta" aria-hidden="true">›</span></button></li>`; }).join('')}</ul>` : ''}${fatsMes.length ? `<h3 class="vm-tit">Faturas de cartão <small class="mut">· vencem em ${esc(nomeMes(V.mes))}</small></h3><ul class="vm-cats">${fatsMes.map((f) => `<li><button type="button" class="vm-linha${f.pago ? ' paga' : ''}" data-acao="ver-fatura" data-id="${esc(f.id)}" aria-label="Abrir ${esc(f.titulo)}"><span class="vm-ic" style="background:#E8EAFF" aria-hidden="true">💳</span><span class="vm-nome"><span class="vm-l"><b>${esc(f.titulo)}</b><span class="num">${m(f.valor)}</span></span>${f.pago ? '<small><span class="selo ok">✓ Paga</span></small>' : `<small class="mut">Vence ${DATA_CURTA(f.vencimento)}</small>`}</span><span class="vm-seta" aria-hidden="true">›</span></button></li>`).join('')}</ul>` : ''}</section>`;
    })()}
    ${(() => { const T = [['Projeção de saldo', LI.brilho, 'projecao'], ['Reserva de emergência', LI.escudo, 'reserva'], ['Simulador de dívidas', LI.lixo, 'dividas'], ['Contas a receber', LI.user, 'receber'], ['Assinaturas', LI.bell, 'assinaturas'], ['Juros e metas', LI.brilho, 'simulador']]; return `<section data-bloco="ferramentas"><div class="sec-h"><h2 class="grupo">Ferramentas</h2><button class="link" type="button" data-tela="mais">Ver todas</button></div><div class="ferr-linha">${T.map(([t, ic, a]) => `<button type="button" class="ferr" data-acao="${a}"><span class="ferr-ic" aria-hidden="true">${svg(ic)}</span><b>${t}</b></button>`).join('')}</div></section>`; })()}
    <div class="card" style="display:flex;justify-content:space-between;align-items:center"><span class="mut">Balanço previsto do mês</span><b class="num ${r.saldo >= 0 ? 'pos' : 'neg'}" style="font-size:20px">${m(r.saldo)}</b></div>
    ${(() => { const sd = F.sobraPorDia(r, V.mes); return sd ? `<section class="card" data-bloco="diario"><span class="mut">Pode gastar por dia até o fim do mês</span><b class="num ${sd.negativo ? 'neg' : 'pos'}" style="font-size:22px;display:block;margin-top:4px">${sd.negativo ? 'Nada: o mês está no vermelho' : m(sd.porDia)}</b><small class="mut">${sd.negativo ? `Faltam ${m(Math.abs(r.saldo))} para fechar o mês.` : `Sobram ${m(r.saldo)} para ${sd.restam} ${sd.restam === 1 ? 'dia' : 'dias'}, já descontando o que ainda vence.`}</small></section>` : ''; })()}
    ${(() => {
      const al = []; const hojeI = F.hojeISO();
      F.gastosAnormais(d.lancs, V.mes).slice(0, 2).forEach((x) => al.push(`📈 <b>${esc(x.categoria)}</b> está em ${m(x.gasto)}, ${String(x.vezes).replace('.', ',')}x a sua média de ${m(x.media)}.`));
      const neg = F.mesDe(hojeI) === V.mes ? F.projecaoSaldo(d.lancs, d.contas, d.cartoes, hojeI, 3).find((x) => x.saldoFim < 0) : null;
      if (neg) al.push(`⚠️ Pela sua agenda, o saldo fica negativo em <b>${esc(nomeMes(neg.mes))}</b>. Veja em Mais opções → Projeção de saldo.`);
      if (d.mei && d.mei.ativo) { const r = F.limiteMei(d.lancs, new Date().getFullYear(), d.mei.limite || 81000); if (r.pct >= 80) al.push(`🧾 MEI: você já faturou <b>${r.pct}%</b> do limite do ano.${r.estourou ? ' Passou do limite.' : ''}`); }
      const rc = F.aReceber(d.lancs); if (rc.atrasado > 0) al.push(`💰 Você tem <b>${m(rc.atrasado)}</b> a receber em atraso. Veja em Mais opções → Contas a receber.`);
      return al.length ? `<section class="card" data-bloco="alertas"><h2 class="secao">Fique de olho</h2><ul class="lista">${al.map((t) => `<li style="padding:8px 0">${t}</li>`).join('')}</ul></section>` : '';
    })()}
    <section class="card" data-bloco="pagar"><div class="sec-h"><h2 class="secao">Vencimentos</h2><button class="link" type="button" data-acao="ir-pagar">Ver todas</button></div>
      ${pagar.length ? `<ul class="lista">${pagar.slice(0, 3).map(itemPagar).join('')}</ul>` : '<p class="mut" style="padding:8px 0">Tudo em dia. Nenhum boleto ou fatura pendente. 🎉</p>'}</section>
    ${orc.length ? `<section class="card" data-bloco="orcamento"><h2 class="secao">Atenção no orçamento</h2><ul class="lista">${orc.map(rowOrc).join('')}</ul></section>` : ''}
    <section class="card" data-bloco="categorias"><div class="sec-h"><h2 class="secao">Despesas por categoria</h2><button class="link" type="button" data-acao="ir-rel">Relatórios</button></div>
      ${cats.length ? rosca(cats, 'Despesas') : '<p class="mut" style="padding:8px 0">Sem despesas neste mês.</p>'}</section>
    ${d.cartoes.length ? `<section class="card" data-bloco="cartoes"><div class="sec-h"><h2 class="secao">Cartões</h2><button class="link" type="button" data-acao="ir-cartoes">Abrir</button></div><ul class="lista">${d.cartoes.map((c) => { const f = fats.find((x) => x.cartaoId === c.id); return `<li><div class="item"><span class="ic" style="${fundo(c.cor)}${claro(c.cor) ? '' : ';color:#fff'}">💳</span><div class="txt"><strong>${esc(c.nome)}</strong><span>${f ? `Fatura vence ${DATA_CURTA(f.vencimento)}` : 'Sem fatura aberta'} · limite livre ${m(F.disponivel(d.lancs, c))}</span></div><div class="val num">${f ? m(f.aberto) : m(0)}</div></div></li>`; }).join('')}</ul></section>` : vazio('💳', 'Acompanhe suas faturas', 'Cadastre seus cartões e veja o limite livre, a fatura aberta e o vencimento de cada um.', 'novo-cartao', 'Adicionar cartão', 'cartoes')}

    ${contasVazio ? vazio('🏦', 'Acompanhe suas contas', 'Cadastre o seu banco e o saldo de hoje para a plataforma mostrar o quanto você tem de verdade.', 'nova-conta', 'Adicionar conta') : ''}
    <p class="centro"><button class="link" type="button" data-acao="personalizar">Personalizar a tela inicial (esconder o que não usa)</button></p>`;
  }

  function listaLancs() {
    const d = D();
    const dv = (x) => F.dataVista(x, d.cartoes); let l = d.lancs.filter((x) => F.mesDe(dv(x)) === V.mes && !F.doExtrato(x) && !F.ehCartao(x) && !(x.ignorar && x.categoria === 'Cartão')); /* o registro "Fatura X 12/2026" criado ao pagar a fatura duplicava a linha da própria fatura */ /* compra no cartão não aparece solta: entra na fatura (uma linha só) */
    if (V.filtro !== 'todos') l = l.filter((x) => x.tipo === V.filtro);
    const sem = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = V.q.trim().toLowerCase();
    if (q) { const pal = sem(q).split(/\s+/).filter(Boolean); l = l.filter((x) => { const t = sem(`${x.desc} ${x.categoria} ${nomeConta(x.conta)} ${(x.tags || []).join(' ')} ${x.nota || ''}`); return pal.every((w) => t.includes(w)); }); }
    const sem0 = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const palq = sem0(q).split(/\s+/).filter(Boolean);
    const fatsMes = (V.filtro === 'todos' || V.filtro === 'despesa') ? F.contasDoMes(d.lancs, d.cartoes, V.mes).itens.filter((i) => i.tipo === 'fatura' && (i.valor > 0 || i.jaPago > 0) && palq.every((w) => sem0(i.titulo).includes(w))) : [];
    const fats = fatsMes.filter((i) => !i.pago); const fatsPagas = fatsMes.filter((i) => i.pago);
    if (!l.length && !fatsMes.length) return q ? `<div class="card vazio"><span class="emoji">🔍</span><p>Nada encontrado para "${esc(V.q.trim())}" em ${esc(NOME_MES(V.mes))}. Troque o mês acima ou apague a busca.</p><button class="btn sec" type="button" data-acao="limpar-busca">Limpar a busca</button></div>` : '<div class="card vazio"><span class="emoji">🗒️</span><p>Nenhum lançamento aqui.</p><button class="btn" type="button" data-acao="novo">Novo lançamento</button></div>';
    const ord = S.ordem === 'asc';
    const blocoDiasArr = (arr, crescente) => {
      const dias = {}; arr.sort((a, b) => (crescente ? dv(a).localeCompare(dv(b)) : dv(b).localeCompare(dv(a))) || b.data.localeCompare(a.data)).forEach((x) => { (dias[dv(x)] = dias[dv(x)] || []).push(x); });
      return Object.entries(dias).map(([dia, itens]) => {
        const t = F.arred(itens.filter((x) => x.tipo !== 'transf' && !x.ignorar).reduce((s, x) => s + (x.tipo === 'receita' ? x.valor : -x.valor), 0));
        const saldoDia = S.saldoDiario ? ` <small class="mut">· saldo ${m(F.saldoAteDia(d.lancs, d.contas, dia))}</small>` : '';
        return [dia, `<div class="dia"><span class="dia-nome">${esc(DIA_LONGO(dia))}${saldoDia}</span><span class="num">${m(t)}</span></div><div class="card" style="padding:4px 14px"><ul class="lista">${itens.map(itemLanc).join('')}</ul></div>`];
      });
    };
    const blocoDias = (arr, crescente) => blocoDiasArr(arr, crescente).map((e) => e[1]).join('');
    /* o que ainda falta pagar ou receber vem primeiro, do vencimento mais próximo para o mais distante; o que já foi vem depois, do mais recente para o mais antigo */
    const pend = l.filter((x) => !x.pago && x.tipo !== 'transf' && !F.ehCartao(x)); const feitos = l.filter((x) => !pend.includes(x));
    const blocoFat = (arr, item) => arr.map((i) => [i.vencimento, `<div class="dia"><span class="dia-nome">${esc(DIA_LONGO(i.vencimento))}</span><span class="num">${m(-i.valor)}</span></div><div class="card" style="padding:4px 14px"><ul class="lista">${item(i)}</ul></div>`]);
    const feitosHtml = () => blocoDiasArr(feitos, ord).concat(blocoFat(fatsPagas, itemPago)).sort((x, y) => (ord ? x[0].localeCompare(y[0]) : y[0].localeCompare(x[0]))).map((e) => e[1]).join('');
    const topo = q ? `<p class="mut busca-res" role="status">${l.length + fatsMes.length} ${l.length + fatsMes.length === 1 ? 'resultado' : 'resultados'} para "${esc(V.q.trim())}" em ${esc(NOME_MES(V.mes))}</p>` : '';
    const soma = (arr) => F.arred(arr.reduce((t, x) => t + (x.ignorar ? 0 : x.valor), 0));
    const gasto = (arr) => soma(arr.filter((x) => x.tipo === 'despesa'));
    const pago = F.arred(gasto(feitos) + soma(fatsPagas) + fats.reduce((t, i) => t + i.jaPago, 0)); const falta = F.arred(gasto(pend) + soma(fats)); const tudo = F.arred(pago + falta);
    const resumo = q || !tudo ? '' : `<section class="card mes-resumo"><span class="kpi-t">Despesas de ${esc(NOME_MES(V.mes))}</span><b class="num">${m(tudo)}</b><div class="barra ok" role="img" aria-label="${Math.round((pago / tudo) * 100)}% pago"><i style="width:${Math.round((pago / tudo) * 100)}%"></i></div><div class="mes-duas"><span>✅ Já paguei<b class="num pos">${m(pago)}</b></span><span>⏳ Falta pagar<b class="num ${falta > 0 ? 'neg' : 'pos'}">${m(falta)}</b></span></div></section>`;
    if (!pend.length && !fats.length) return topo + resumo + feitosHtml();
    const total = (arr, extra = 0) => F.arred(arr.filter((x) => x.tipo !== 'transf').reduce((t, x) => t + (x.tipo === 'receita' ? x.valor : -x.valor), 0) - extra);
    const faixa = (cls, ic, tit, sub, arr, extra = [], soma = 0) => `<div class="faixa ${cls}"><span class="faixa-ic" aria-hidden="true">${ic}</span><div><h2>${tit}</h2><small>${arr.length + extra.length} ${arr.length + extra.length === 1 ? 'lançamento' : 'lançamentos'}${sub}</small></div><b class="num">${m(total(arr, soma))}</b></div>`;
    const blocosFat = blocoFat(fats, itemPagar);
    const pendHtml = blocoDiasArr(pend, true).concat(blocosFat).sort((x, y) => x[0].localeCompare(y[0])).map((e) => e[1]).join('');
    return `${topo}${resumo}<section class="bloco-pend">${faixa('pend', '⏳', (pend.some((x) => x.tipo === 'receita') ? 'Falta pagar ou receber' : 'Falta pagar'), ' · o que vence primeiro vem primeiro', pend, fats, fats.reduce((s, i) => s + i.valor, 0))}${pendHtml}</section>${feitos.length || fatsPagas.length ? `<section class="bloco-feito">${faixa('feito', '✅', (feitos.some((x) => x.tipo === 'receita') ? 'Já pagos e recebidos' : 'Já paguei'), '', feitos, fatsPagas, fatsPagas.reduce((x, i) => x + i.valor, 0))}${feitosHtml()}</section>` : ''}`;
  }
  let corpoSeriesAtual = null;
  const semAc = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function listaSeries() {
    const d = D(); const hoje = F.hojeISO(); const mapa = {};
    d.lancs.filter((l) => l.serie).forEach((l) => { (mapa[l.serie] = mapa[l.serie] || []).push(l); });
    const series = Object.values(mapa).map((itens) => {
      itens.sort((a, b) => a.data.localeCompare(b.data));
      const futuros = itens.filter((l) => l.data >= hoje && !l.pago); const prox = futuros[0] || itens[itens.length - 1];
      return { itens, futuros, prox, base: String(prox.desc).replace(/ \(\d+\/\d+\)$/, '') };
    }).sort((a, b) => a.prox.data.localeCompare(b.prox.data));
    if (!series.length) return '<div class="card vazio"><span class="emoji">🔁</span><p>Aqui aparecem as contas que se repetem, como aluguel, internet e assinaturas. Ao lançar, abra "Mais opções" e escolha "Fixo todo mês" ou "Parcelado".</p><button class="btn" type="button" data-acao="novo">Novo lançamento</button></div>';
    const linha = (x) => {
      const info = catInfo(x.prox.categoria, x.prox.tipo); const parc = x.prox.modoSerie === 'parcelado'; const fim = !x.futuros.length;
      const quando = fim ? 'Terminou' : parc ? `Faltam <b>${x.futuros.length}</b> ${x.futuros.length === 1 ? 'parcela' : 'parcelas'} · próxima em <b>${DATA_CURTA(x.prox.data)}</b> · termina em ${esc(MES_ANO(x.itens[x.itens.length - 1].data))}` : `Próxima em <b>${DATA_CURTA(x.prox.data)}</b> · lançada até <b>${esc(MES_ANO(x.itens[x.itens.length - 1].data))}</b> (${x.futuros.length} ${x.futuros.length === 1 ? 'mês' : 'meses'})`;
      return `<div class="linha serie-lin${fim ? ' acabou' : ''}"><span class="l-ic" style="background:${info.cor}22">${F.iconeDoNome(x.base, info.icone)}</span><span class="l-t"><span class="serie-topo"><b>${esc(x.base)}</b><span class="num serie-val">${m(x.prox.valor)}</span></span><small class="serie-tipo">${parc ? 'Compra parcelada' : 'Conta fixa · ' + ROT_FREQ[x.prox.freq || 'mes']}${x.prox.auto ? ' · <span class="selo auto">Desconta sozinho</span>' : ''}</small><small class="serie-fim">${quando}</small>${parc ? progressoSerie(x.itens, hoje) : ''}</span><span class="serie-bt"><button class="btn mini sec" type="button" data-acao="editar" data-id="${x.prox.id}">Editar</button>${parc && x.itens.some((l) => !l.pago) ? `<button class="btn mini" type="button" data-acao="quitar-serie" data-id="${x.prox.serie}">Quitar tudo</button>` : ''}${fim ? '' : `<button class="link" type="button" data-acao="encerrar-serie" data-id="${x.prox.serie}">Encerrar</button>`}<button class="link perigo" type="button" data-acao="excluir-serie" data-id="${x.prox.serie}">Excluir</button></span></div>`;
    };
    const grupo = (t, ajuda, arr) => (arr.length ? `<h2 class="secao">${t} <small class="mut">· ${arr.length}</small></h2>${ajuda ? `<p class="mut">${ajuda}</p>` : ''}<div class="card linhas">${arr.map(linha).join('')}</div>` : '');
    const corpoSeries = () => {
      const q = semAc(V.recq || '');
      const ord = { data: (a, b) => a.prox.data.localeCompare(b.prox.data), valor: (a, b) => b.prox.valor - a.prox.valor, nome: (a, b) => a.base.localeCompare(b.base, 'pt-BR') }[V.record || 'data'];
      const lista = series.filter((x) => !q || semAc(x.base).includes(q)).sort(ord);
      const ativas = lista.filter((x) => x.futuros.length); const acabadas = lista.filter((x) => !x.futuros.length);
      const fixas = ativas.filter((x) => x.prox.modoSerie !== 'parcelado'); const parcs = ativas.filter((x) => x.prox.modoSerie === 'parcelado');
      const nada = !fixas.length && !parcs.length && !acabadas.length ? '<div class="card vazio"><p>Nenhuma conta encontrada.</p></div>' : '';
      return `${V.recfiltro === 'acabam' ? '' : grupo('Contas fixas', 'Todo mês. Em Editar, "Quantas faltam" muda até quando vai. Se for compra parcelada, troque para "Compra parcelada".', fixas)}${V.recfiltro === 'fixas' ? '' : grupo('Compras parceladas', 'Acabam sozinhas na última parcela.', parcs)}${acabadas.length && V.recfiltro !== 'fixas' ? `<details class="acabadas"><summary>Já terminaram (${acabadas.length})</summary><div class="card linhas">${acabadas.map(linha).join('')}</div></details>` : ''}${nada}`;
    };
    corpoSeriesAtual = corpoSeries;
    const chipsRec = `<div class="chips" role="group" aria-label="Filtrar">${[['todas', 'Todas'], ['fixas', 'Fixas'], ['acabam', 'Parceladas']].map(([v, t]) => `<button type="button" data-acao="recfiltro" data-v="${v}" aria-pressed="${V.recfiltro === v}">${t}</button>`).join('')}</div>`;
    const temFixas = series.some((x) => x.futuros.length && x.prox.modoSerie !== 'parcelado');
    const chipsOrd = `<div class="chips" role="group" aria-label="Ordenar">${[['data', 'Por data'], ['valor', 'Maior valor'], ['nome', 'A–Z']].map(([v, t]) => `<button type="button" data-acao="recordem" data-v="${v}" aria-pressed="${(V.record || 'data') === v}">${t}</button>`).join('')}</div>`;
    return `<p class="mut">Contas que se repetem. O que vence em cada mês está na aba <b>A pagar</b>.</p>${temFixas ? '<p><button class="btn sec mini" type="button" data-acao="mover-acabar">Mover contas para "Vão acabar"</button></p>' : ''}<input class="busca" id="busca-rec" type="search" placeholder="Buscar conta" value="${esc(V.recq || '')}" aria-label="Buscar conta que se repete">${chipsRec}${chipsOrd}<div id="lista-series">${corpoSeries()}</div>`;
  }
  const IC_DIVIDA = { cartao: '💳', emprestimo: '🏦', financiamento: '🏠', acordo: '🧾', outros: '🛍️' };
  function telaDevo() {
    const d = D(); const r = F.dividas(d.lancs, d.cartoes);
    if (!r.grupos.length) return '<div class="card vazio"><span class="emoji">🎉</span><p>Você não tem nada parcelado em aberto. Contas fixas e assinaturas não entram aqui.</p></div>';
    const linha = (x) => `<li class="devo-item"><div class="vm-par"><b>${esc(x.nome)}</b><b class="num">${m(x.total)}</b></div><small class="mut">${x.cartao ? esc(x.cartao) + ' · ' : ''}${x.faltam === 1 ? 'falta 1 parcela' : `faltam ${x.faltam} parcelas`} de ${m(x.parcela)} · termina em ${esc(MES_ANO(x.fim))}</small>${x.atrasadas ? `<span class="selo atraso">${x.atrasadas === 1 ? '1 parcela atrasada' : `${x.atrasadas} parcelas atrasadas`}</span>` : ''}<span class="devo-bt"><button class="link" type="button" data-acao="editar" data-id="${x.id}">Editar</button><button class="link" type="button" data-acao="quitar-serie" data-id="${esc(x.serie)}">Quitar tudo</button></span></li>`;
    return `<section class="card mes-resumo"><span class="mut">Quanto você ainda deve em parcelas</span><b class="num">${m(r.total)}</b><span class="mut">Cerca de <b class="num">${m(r.porMes)}</b> por mês · a última termina em ${esc(MES_ANO(r.fim))}</span><ul class="lista devo-tipos">${r.grupos.map((g) => `<li class="vm-par"><span>${IC_DIVIDA[g.tipo]} ${g.titulo}</span><b class="num">${m(g.total)}</b></li>`).join('')}</ul></section>
      <p class="mut">Só o que tem fim: contas fixas e assinaturas não entram.</p>
      ${r.grupos.map((g) => `<section class="card"><h2 class="secao" style="margin-top:0">${IC_DIVIDA[g.tipo]} ${g.titulo}</h2><p class="mut">Faltam <b class="num">${m(g.total)}</b> · ${m(g.porMes)} por mês</p><ul class="lista">${g.itens.map(linha).join('')}</ul></section>`).join('')}`;
  }
  function telaLancs() {
    const d = D();
    const abas = `<div class="abas" role="group"><button type="button" data-acao="sub" data-v="todos" aria-pressed="${V.sub === 'todos'}">Lançamentos</button><button type="button" data-acao="sub" data-v="apagar" aria-pressed="${V.sub === 'apagar'}">A pagar</button><button type="button" data-acao="sub" data-v="series" aria-pressed="${V.sub === 'series'}">Recorrentes</button><button type="button" data-acao="sub" data-v="devo" aria-pressed="${V.sub === 'devo'}">Dívidas</button></div>`;
    if (V.sub === 'devo') return `<div class="tit"><h1>Lançamentos</h1></div>${abas}${telaDevo()}`;
    if (V.sub === 'series') return `<div class="tit"><h1>Lançamentos</h1></div>${abas}${listaSeries()}`;
    if (V.sub === 'apagar') {
      const c = F.contasDoMes(d.lancs, d.cartoes, V.mes); const hojeMes = F.mesDe(F.hojeISO());
      const antes = V.mes === hojeMes ? F.aPagar(d.lancs, d.cartoes).filter((i) => i.atrasado && F.mesDe(i.vencimento) < V.mes) : [];
      const pend = c.itens.filter((i) => !i.pago); const pagas = c.itens.filter((i) => i.pago);
      const pct = c.total ? Math.round((c.pago / c.total) * 100) : 0;
      const grupo = (t, arr, fn) => (arr.length ? `<h2 class="secao">${t}</h2><div class="card" style="padding:4px 14px"><ul class="lista">${arr.map(fn).join('')}</ul></div>` : '');
      return `<div class="tit"><h1>Lançamentos</h1><button class="btn mini" type="button" data-acao="novo-boleto">+ Boleto</button></div>${abas}${seletorMes()}
      <section class="card mes-resumo"><span class="kpi-t">Contas de ${esc(NOME_MES(V.mes))}</span><b class="num">${m(c.total)}</b><div class="barra ok" role="img" aria-label="${pct}% pago"><i style="width:${pct}%"></i></div><div class="mes-duas"><span>Já pago<b class="num pos">${m(c.pago)}</b></span><span>Falta pagar<b class="num ${c.falta > 0 ? 'neg' : 'pos'}">${m(c.falta)}</b></span></div></section>
      ${grupo('Atrasadas de meses anteriores', antes, itemPagar)}${grupo('Falta pagar', pend, itemPagar)}${grupo('Já pagas', pagas, itemPago)}
      ${c.itens.length || antes.length ? '' : '<div class="card vazio"><span class="emoji">🎉</span><p>Nenhuma conta ou fatura neste mês. Cadastre as contas fixas (internet, água, luz) em Novo lançamento → Mais opções → Fixo todo mês.</p><button class="btn" type="button" data-acao="novo-boleto">Cadastrar boleto</button></div>'}`;
    }
    const chip = (v, t) => `<button type="button" data-acao="filtro" data-v="${v}" aria-pressed="${V.filtro === v}">${t}</button>`;
    return `<div class="tit"><h1>Lançamentos</h1></div>${abas}${seletorMes()}
      <input class="busca" id="busca" type="search" placeholder="Buscar por descrição, categoria ou conta" value="${esc(V.q)}" aria-label="Buscar lançamentos">
      <div class="chips">${chip('todos', 'Todos')}${chip('receita', 'Receitas')}${chip('despesa', 'Despesas')}${D().lancs.some((l) => l.tipo === 'transf') ? chip('transf', 'Transferências') : ''}</div>
      ${barraSel()}
      <div id="lista-lancs">${listaLancs()}</div>`;
  }

  const enviarFatura = () => `<section class="card envio-pdf"><span class="envio-ic" aria-hidden="true">📄</span><div class="envio-txt"><h2 class="secao">Enviar a fatura</h2><p class="mut">Pode ser PDF, print ou foto da fatura, OFX ou CSV. A plataforma reconhece sozinha, soma as compras e lança as parcelas que faltam. Você revisa antes.</p></div><label class="btn">Escolher arquivo<input id="arq" type="file" accept=".pdf,.ofx,.qfx,.csv,.txt,image/*" hidden></label></section>`;
  function telaCartoes() {
    const d = D();
    if (!d.cartoes.length) return `<div class="tit"><h1>Cartões</h1></div>${enviarFatura()}<div class="card vazio"><span class="emoji">💳</span><p>Cadastre todos os seus cartões e veja a fatura, o limite e o vencimento de cada um em um só lugar.</p><button class="btn" type="button" data-acao="novo-cartao">Cadastrar cartão</button></div>`;
    if (!d.cartoes.some((c) => c.id === V.cartao)) V.cartao = d.cartoes[0].id;
    const c = d.cartoes.find((x) => x.id === V.cartao);
    if (!V.fmes) V.fmes = F.mesDe(F.hojeISO()); /* o mês é um só para todos os cartões */
    const mesTxt = NOME_MES(V.fmes); const mesAtual = F.mesDe(F.hojeISO());
    requestAnimationFrame(() => { const t = $('.topo'); if (t) document.documentElement.style.setProperty('--topo-h', `${t.offsetHeight}px`); });
    const hoje = F.hojeISO(); const todas = F.faturas(d.lancs, d.cartoes);
    const f = todas.find((x) => x.cartaoId === c.id && x.mes === V.fmes);
    const total = f ? f.total : 0; const venc = f ? f.vencimento : `${V.fmes}-${String(c.vencimento).padStart(2, '0')}`;
    const status = f && f.paga ? '<span class="selo ok">Paga</span>' : !f ? '<span class="selo">Sem compras</span>' : venc < hoje ? '<span class="selo atraso">Vencida</span>' : '<span class="selo hoje">Aberta</span>';
    const itens = f ? f.itens.slice().sort((a, b) => b.data.localeCompare(a.data)) : [];
    const ate = (iso) => Math.round((new Date(iso + 'T12:00:00') - new Date(hoje + 'T12:00:00')) / 864e5);
    const em = (n) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);
    const fechaMes = Number(c.fechamento) < Number(c.vencimento) ? V.fmes : F.somaMes(V.fmes, -1);
    const fecha = `${fechaMes}-${String(Math.min(Number(c.fechamento), new Date(Number(fechaMes.slice(0, 4)), Number(fechaMes.slice(5, 7)), 0).getDate())).padStart(2, '0')}`;
    const dv = ate(venc);
    const avisoVenc = f && f.paga ? 'Fatura paga. ✅' : dv >= 0 ? `Vence ${em(dv)} (${DATA_CURTA(venc)})` : f ? `Venceu há ${-dv} ${-dv === 1 ? 'dia' : 'dias'} (${DATA_CURTA(venc)})` : `Vence dia ${DATA_CURTA(venc)}`;
    const df = ate(fecha); const melhor = F.hojeISO(new Date(new Date(fecha + 'T12:00:00').getTime() + 864e5));
    const avisoFecha = df >= 0 ? `Fecha ${em(df)}. Compras a partir de ${DATA_CURTA(melhor)} só entram na próxima fatura.` : 'Fatura já fechada: compras novas vão para a próxima.';
    const porCat = {}; itens.forEach((l) => { porCat[l.categoria || 'Outros'] = F.arred((porCat[l.categoria || 'Outros'] || 0) + Number(l.valor || 0)); });
    const cats = Object.entries(porCat).sort((x, y) => y[1] - x[1]); /* todas, para a soma bater com a fatura */
    /* resumo do mês somando todos os cartões (pelo mês do vencimento da fatura) */
    const doMes = d.cartoes.map((x) => ({ id: x.id, nome: x.nome, cor: x.cor, f: todas.find((y) => y.cartaoId === x.id && y.mes === V.fmes) }));
    const somaMesCartoes = F.arred(doMes.reduce((t, x) => t + (x.f ? x.f.total : 0), 0));
    const pagoMes = F.arred(doMes.reduce((t, x) => t + (x.f ? x.f.itens.filter((l) => l.pago).reduce((u, l) => u + l.valor, 0) : 0), 0));
    const limiteTotal = d.cartoes.reduce((t, x) => t + (Number(x.limite) || 0), 0); const livreTotal = d.cartoes.reduce((t, x) => t + (x.limite ? F.disponivel(d.lancs, x) : 0), 0);
    return `<div class="tit"><h1>Cartões</h1><button class="btn mini" type="button" data-acao="novo-cartao">+ Cartão</button></div>
    <div class="cmes"><button type="button" data-acao="fmes" data-d="-1" aria-label="Mês anterior">‹</button>
      <div aria-live="polite"><small>Você está vendo</small><strong>${esc(mesTxt)}</strong>${V.fmes === mesAtual ? '<span class="selo ok">Mês atual</span>' : '<button class="link" type="button" data-acao="fmes-hoje">Voltar ao mês atual</button>'}</div>
      <button type="button" data-acao="fmes" data-d="1" aria-label="Próximo mês">›</button></div>
    <section class="card cresumo" data-resumo-cartoes aria-label="Todos os cartões em ${esc(mesTxt)}">
      <div><small class="mut">Todos os cartões</small><b class="num">${m(somaMesCartoes)}</b></div>
      <div><small class="mut">Já pago</small><b class="num pos">${m(pagoMes)}</b></div>
      <div><small class="mut">Falta pagar</small><b class="num ${somaMesCartoes - pagoMes > 0 ? 'neg' : 'pos'}">${m(F.arred(somaMesCartoes - pagoMes))}</b></div></section>
    <div class="cabas" role="group" aria-label="Escolha o cartão">${doMes.map((x) => `<button type="button" data-acao="sel-cartao" data-id="${x.id}" aria-pressed="${x.id === c.id}" style="--cor:${x.cor}"><span class="cabas-nome"><i></i>${esc(x.nome)}</span><b class="num">${m(x.f ? x.f.total : 0)}</b><small>${x.f ? (x.f.paga ? 'Paga ✅' : `Vence ${DATA_CURTA(x.f.vencimento)}`) : 'Sem compras'}</small></button>`).join('')}</div>
    ${limiteTotal && d.cartoes.length > 1 ? `<p class="mut" style="margin:6px 2px 0">Limite disponível somado: <b class="num">${m(livreTotal)}</b> de ${m(limiteTotal)}.</p>` : ''}
    <h2 class="cdet" style="--cor:${c.cor}">${esc(c.nome)} <span>· ${esc(mesTxt)}</span></h2>
    <div class="cc-topo">
      <div class="cc-col"><div class="cartoes">${[c].map((x) => { const u = F.limiteUsado(d.lancs, x.id); const p = x.limite ? Math.min(100, (u / x.limite) * 100) : 0; return `<button class="cc ${x.id === c.id ? 'sel' : ''}${claro(x.cor) ? ' clara' : ''}" type="button" style="${fundo(x.cor)}" data-acao="sel-cartao" data-id="${x.id}" aria-pressed="${x.id === c.id}"><h3>${esc(x.nome)}</h3><span class="cc-meio"><small>${x.limite ? 'Disponível' : 'Usado'}</small><b class="num">${m(x.limite ? F.disponivel(d.lancs, x) : u)}</b></span>${x.limite ? `<span class="barra" role="img" aria-label="${Math.round(p)}% do limite usado"><i style="width:${p}%"></i></span>` : ''}<span class="cc-l"><span>Usado <b class="num">${m(u)}</b></span><span>${x.limite ? `Limite <b class="num">${m(x.limite)}</b>` : 'Sem limite informado'}</span></span><span class="cc-l"><span>Fecha dia ${x.fechamento}</span><span>Vence dia ${x.vencimento}</span></span></button>`; }).join('')}</div>${enviarFatura()}</div>
      <div class="cc-col">
      <section class="card"><div class="sec-h"><div><small>Fatura de ${esc(mesTxt)}</small><b class="num" style="font-size:28px;font-weight:600;display:block">${m(total)}</b></div>${status}</div>
      <p style="margin:6px 0 2px"><b>${avisoVenc}</b></p>${f && !f.paga && f.aberto < f.total ? `<p class="mut" style="margin:0 0 6px">Já pago <b class="num pos">${m(F.arred(f.total - f.aberto))}</b> · falta <b class="num neg">${m(f.aberto)}</b></p>` : ''}<p class="mut" style="margin:0 0 12px">${avisoFecha}</p>
      <div class="botoes">${f && !f.paga ? `<button class="btn" type="button" data-acao="pagar-fatura" data-id="${c.id}|${V.fmes}">Pagar fatura</button><button class="btn sec" type="button" data-acao="marcar-paga" data-id="${c.id}|${V.fmes}">Marcar como paga</button>` : ''}${f && f.paga ? `<button class="btn sec" type="button" data-acao="desmarcar-paga" data-id="${c.id}|${V.fmes}">Marcar como não paga</button>` : ''}<button class="btn sec" type="button" data-acao="novo-no-cartao" data-id="${c.id}">Nova compra</button><button class="btn sec" type="button" data-acao="editar-cartao" data-id="${c.id}">Editar</button>${itens.length ? `<button class="link" type="button" data-acao="apagar-fatura" data-id="${c.id}|${V.fmes}">Apagar as compras desta fatura</button>` : ''}</div></section></div>
    </div>
    ${(() => {
      /* parcelas que ainda vão cair: uma linha por compra, como no app do banco */
      const depois = todas.filter((x) => x.cartaoId === c.id && x.mes > V.fmes && !x.paga);
      const compras = {}; depois.forEach((f2) => f2.itens.filter((l) => l.modoSerie === 'parcelado' && !l.pago).forEach((l) => { const k = l.serie; (compras[k] = compras[k] || { nome: l.desc.replace(/ \(\d+\/\d+\)$/, ''), de: l.de, itens: [] }).itens.push({ ...l, mes: f2.mes }); }));
      const lista = Object.values(compras); if (!lista.length) return '';
      const total = F.arred(lista.reduce((t, x) => t + x.itens.reduce((u, l) => u + l.valor, 0), 0));
      return `<section class="card"><h2 class="secao" style="margin-top:0">Parcelas que ainda vão cair</h2><p class="mut">Compras parceladas deste cartão que entram nas próximas faturas. Ao todo, ainda faltam <b class="num">${m(total)}</b>.</p><ul class="lista">${lista.map((x) => { const n = x.itens.length; const fim = x.itens[n - 1].mes; return `<li style="padding:10px 0"><div class="vm-par"><b>${esc(x.nome)}</b><b class="num">${m(x.itens[0].valor)} <small class="mut">por mês</small></b></div><small class="mut">${n === 1 ? `Falta 1 parcela (a ${x.itens[0].n} de ${x.de})` : `Faltam ${n} parcelas (da ${x.itens[0].n} à ${x.itens[n - 1].n}, de ${x.de})`} · última em ${esc(nomeMes(fim))}</small>${x.itens[0].n > 1 ? `<button class="link" type="button" data-acao="parcela-anterior" data-id="${esc(x.itens[0].serie)}">Faltou uma? Lançar a parcela ${x.itens[0].n - 1} de ${x.de} (já paga)</button>` : ''}<span class="devo-bt"><button class="btn mini sec" type="button" data-acao="quitar-serie" data-id="${esc(x.itens[0].serie)}">Quitar tudo</button></span></li>`; }).join('')}</ul></section>`;
    })()}
    ${cats.length ? `<section class="card"><h2 class="secao" style="margin-top:0">Onde esta fatura foi gasta</h2>${cats.map(([nome, v]) => { const i = catInfo(nome, 'despesa'); const pc = total ? Math.round((v / total) * 100) : 0; return `<div style="margin:8px 0"><div class="vm-par"><span>${i.icone} ${esc(nome)}</span><span class="num">${m(v)} · ${pc}%</span></div><div class="barra ok" style="margin-top:4px"><i style="width:${pc}%"></i></div></div>`; }).join('')}</section>` : ''}
    ${itens.length ? `<h2 class="secao">Compras do ${esc(c.nome)} em ${esc(mesTxt)}</h2>${barraSel()}<div class="card" style="padding:4px 14px"><ul class="lista">${itens.map(itemLanc).join('')}</ul></div>` : `<div class="card vazio"><span class="emoji">🧾</span><p>Nenhuma compra nesta fatura. Lance uma compra no cartão ou importe o extrato do banco em Mais opções.</p><button class="btn" type="button" data-acao="novo-no-cartao" data-id="${c.id}">Lançar compra no ${esc(c.nome)}</button></div>`}`;
  }

  function ritmoTxt(o) {
    const r = F.ritmoOrcamento(o, V.mes, F.hojeISO()); if (!r || o.pct >= 100) return '';
    return r.adiantado ? `<small class="neg">Neste ritmo você chega a ${m(r.projecao)} no fim do mês (limite ${m(o.limite)}).</small>` : `<small class="mut">Até hoje o esperado era ${m(r.esperado)}. Você está dentro do ritmo.</small>`;
  }
  function rowOrc(o) {
    const info = catInfo(o.categoria, 'despesa'); const cls = o.pct >= 100 ? 'estourou' : o.pct >= 80 ? 'alerta' : 'ok';
    return `<li><button class="item orc" type="button" data-acao="editar-orc" data-id="${esc(o.categoria)}"><span class="ic" style="background:${info.cor}22">${info.icone}</span><span class="txt"><strong>${esc(o.categoria)}</strong><span class="num">${m(o.gasto)} de ${m(o.limite)}</span><div class="barra ${cls}" style="margin-top:6px"><i style="width:${Math.min(100, o.pct)}%"></i></div>${ritmoTxt(o)}</span><span class="val num ${o.restante < 0 ? 'neg' : ''}">${o.pct}%<small>${o.restante >= 0 ? 'faltam ' + m(o.restante) : 'acima ' + m(-o.restante)}</small><small class="edit-dica">✏️ Editar</small></span></button></li>`;
  }
  function telaPlanejar() {
    const d = D();
    const abas = `<div class="abas" role="group">${[['orc', 'Orçamento'], ['fluxo', 'Fluxo'], ['obj', 'Metas'], ['pat', 'Patrimônio'], ['rel', 'Relatórios']].map(([v, t]) => `<button type="button" data-acao="plano" data-v="${v}" aria-pressed="${V.plano === v}">${t}</button>`).join('')}</div>`;
    let corpo = '';
    if (V.plano === 'orc') {
      const o = F.orcamentoMes(d.lancs, d.orcamentos, V.mes);
      const tl = o.reduce((s, x) => s + x.limite, 0); const tg = o.reduce((s, x) => s + x.gasto, 0);
      corpo = `${seletorMes()}${o.length ? `<div class="card"><small>Orçamento total do mês</small><b class="num" style="font-size:22px;display:block">${m(tg)} <span class="mut" style="font-weight:400">de ${m(tl)}</span></b><div class="barra ${tg > tl ? 'estourou' : 'ok'}" style="margin-top:8px"><i style="width:${tl ? Math.min(100, (tg / tl) * 100) : 0}%"></i></div><p class="mut" style="margin-top:10px">${tg > tl ? `Você passou ${m(tg - tl)} do limite total.` : `Ainda dá para gastar ${m(tl - tg)} nas categorias com limite.`}${F.resumoMes(d.lancs, V.mes).despesas - tg > 0.009 ? ` Gastos em outras categorias: ${m(F.resumoMes(d.lancs, V.mes).despesas - tg)}.` : ''}</p></div><div class="card" style="padding:4px 14px"><ul class="lista">${o.map(rowOrc).join('')}</ul></div>` : '<div class="card vazio"><span class="emoji">🎯</span><p>Defina quanto você quer gastar por categoria e acompanhe se está dentro do limite.</p></div>'}<button class="btn bloco${o.length ? ' sec' : ''}" type="button" data-acao="novo-orc">${o.length ? '+ ' : ''}Definir limite de categoria</button>`;
    } else if (V.plano === 'obj') {
      corpo = `${d.objetivos.length ? d.objetivos.map((o) => { const p = o.meta ? Math.min(100, (o.guardado / o.meta) * 100) : 0; return `<section class="card"><div class="sec-h"><h2 class="secao">🎯 ${esc(o.nome)}</h2><b class="num">${Math.round(p)}%</b></div><p class="mut num" style="margin:4px 0 10px">${m(o.guardado)} de ${m(o.meta)}${o.prazo ? ' · até ' + esc(NOME_MES(o.prazo)) : ''}</p><div class="barra"><i style="width:${p}%"></i></div>${metaMes(o)}<div class="botoes" style="margin-top:12px"><button class="btn mini" type="button" data-acao="aporte" data-id="${o.id}">Guardar dinheiro</button><button class="btn mini sec" type="button" data-acao="editar-obj" data-id="${o.id}">✏️ Editar</button></div></section>`; }).join('') : '<div class="card vazio"><span class="emoji">✈️</span><p>Crie um objetivo (viagem, reserva de emergência, caixa da empresa) e acompanhe quanto já guardou.</p></div>'}<button class="btn bloco${d.objetivos.length ? ' sec' : ''}" type="button" data-acao="novo-obj">${d.objetivos.length ? '+ ' : ''}Novo objetivo</button>`;
    } else if (V.plano === 'pat') {
      corpo = telaPatrimonio();
    } else if (V.plano === 'fluxo') {
      corpo = telaFluxo();
    } else {
      const r = resumoLeigo(V.mes); const ev = Array.from({ length: 6 }, (_, i) => { const mes = F.somaMes(V.mes, i - 5); return { mes, ...resumoLeigo(mes) }; });
      const max = Math.max(1, ...ev.flatMap((e) => [e.receitas, e.despesas]));
      const ent = entradasCat(V.reltipo === 'despesa' ? r.porCategoria : receitaCat(d.lancs, V.mes), V.reltipo);
      const sobra = F.arred(r.receitas - r.despesas); const topo = Object.entries(r.porCategoria).sort((x, y) => y[1] - x[1])[0];
      const frase = !r.receitas && !r.despesas ? 'Ainda não há lançamentos neste mês.' : (sobra < 0 ? `Você gastou ${m(-sobra)} a mais do que recebeu neste mês.` : `Sobraram ${m(sobra)} neste mês. Que tal guardar uma parte em um objetivo?`) + (topo ? ` O que mais pesou: ${esc(topo[0])} (${m(topo[1])}).` : '');
      const lead = `<section class="card rep-lead"><h2 class="secao">Resumo de ${esc(NOME_MES(V.mes))}</h2><p class="mut">Quanto entrou, quanto saiu e o que sobrou, sem complicação.</p><div class="rep-3"><div><small>Entrou</small><b class="num pos">${m(r.receitas)}</b></div><div><small>Saiu</small><b class="num neg">${m(r.despesas)}</b></div><div><small>${sobra < 0 ? 'Faltou' : 'Sobrou'}</small><b class="num ${sobra < 0 ? 'neg' : 'pos'}">${m(Math.abs(sobra))}</b></div></div><p class="rep-frase">${frase}</p></section>`;
      corpo = `${seletorMes()}${lead}<div class="chips"><button type="button" data-acao="reltipo" data-v="despesa" aria-pressed="${V.reltipo === 'despesa'}">Despesas (o que saiu)</button><button type="button" data-acao="reltipo" data-v="receita" aria-pressed="${V.reltipo === 'receita'}">Receitas (o que entrou)</button></div>
      <section class="card"><h2 class="secao" style="margin-bottom:4px">${V.reltipo === 'despesa' ? 'Em que você gastou' : 'De onde veio o seu dinheiro'}</h2><p class="mut" style="margin-bottom:10px">Cada cor é uma categoria. A porcentagem mostra quanto ela pesa no total do mês.</p>${ent.length ? rosca(ent, V.reltipo === 'despesa' ? 'Despesas' : 'Receitas') : '<p class="mut">Sem lançamentos neste mês.</p>'}</section>
      <section class="card"><h2 class="secao">Entrou x saiu nos últimos 6 meses</h2><p class="mut">Cada mês tem duas barras: <span class="leg-v"><i></i>verde é o que entrou</span> e <span class="leg-r"><i></i>vermelha é o que saiu</span>. Se a vermelha passa da verde, você gastou mais do que recebeu naquele mês.</p><div class="evol">${ev.map((e) => `<div class="col"><div class="par"><i style="height:${(e.receitas / max) * 100}%;background:var(--verde)" title="Receitas ${F.brl(e.receitas)}"></i><i style="height:${(e.despesas / max) * 100}%;background:var(--vermelho)" title="Despesas ${F.brl(e.despesas)}"></i></div><small>${esc(MES_CURTO(e.mes))}</small></div>`).join('')}</div><table class="tab"><caption class="so-leitor">Receitas e despesas dos últimos 6 meses</caption><thead><tr><th scope="col">Mês</th><th scope="col">Receitas</th><th scope="col">Despesas</th></tr></thead><tbody>${ev.map((e) => `<tr><th scope="row">${esc(MES_CURTO(e.mes))}</th><td class="num pos">${m(e.receitas)}</td><td class="num neg">${m(e.despesas)}</td></tr>`).join('')}</tbody></table></section>
      ${blocoComparativo(d, r)}
      <p class="mut" style="text-align:center">ℹ️ A fatura do cartão conta <b>uma vez só</b>, no mês em que vence. As compras de dentro dela não são somadas de novo.</p>
      <div class="botoes sem-imprimir"><button class="btn sec" type="button" data-acao="exportar">Exportar em CSV</button><button class="btn sec" type="button" data-acao="imprimir">Salvar em PDF / imprimir</button></div>`;
    }
    return `<div class="tit"><h1>Planejar</h1></div>${abas}${corpo}`;
  }
  function telaFluxo() {
    const d = D(); const f = F.fluxoMes(d.lancs, d.contas, d.cartoes, V.mes); const hoje = F.hojeISO();
    const [ano, mm] = V.mes.split('-').map(Number); const primeiro = new Date(ano, mm - 1, 1).getDay();
    const sel = V.dia && F.mesDe(V.dia) === V.mes ? V.dia : (F.mesDe(hoje) === V.mes ? hoje : `${V.mes}-01`);
    const dsel = f.dias.find((x) => x.data === sel);
    const est = (n, t, cls = '') => `<div class="card est"><b class="num ${cls}">${n}</b><small>${t}</small></div>`;
    const saldos = f.dias.map((x) => x.saldo); const mn = Math.min(0, ...saldos); const mx = Math.max(1, ...saldos); const faixa = mx - mn || 1;
    const pts = f.dias.map((x, i) => `${(i / Math.max(1, f.dias.length - 1)) * 300},${110 - ((x.saldo - mn) / faixa) * 100}`).join(' ');
    const zeroY = 110 - ((0 - mn) / faixa) * 100;
    const alerta = f.primeiroNegativo ? `<div class="alerta-fluxo" role="alert"><b>Atenção:</b> pelo que está lançado, seu saldo fica negativo no dia ${f.primeiroNegativo.dia}/${String(mm).padStart(2, '0')} (${m(f.primeiroNegativo.saldo)}). Dá tempo de se organizar.</div>` : '';
    const celulas = Array.from({ length: primeiro }, () => '<span></span>').concat(f.dias.map((x) => `<button type="button" class="dia-cal${x.data === sel ? ' sel' : ''}${x.data === hoje ? ' hoje' : ''}${x.saldo < 0 ? ' neg' : ''}" data-acao="dia" data-d="${x.data}" aria-pressed="${x.data === sel}" aria-label="Dia ${x.dia}: ${x.itens.length ? x.itens.length + (x.itens.length === 1 ? ' lançamento' : ' lançamentos') + ', saldo previsto ' + F.brl(x.saldo) : 'sem lançamentos'}"><b>${x.dia}</b><span class="pontos">${x.entradas ? '<i class="p-ent"></i>' : ''}${x.saidas ? '<i class="p-sai"></i>' : ''}</span></button>`));
    return `${seletorMes()}${alerta}
    <div class="estatisticas">${est(m(f.saldoInicial), 'Saldo no começo do mês')}${est(m(f.entradas), 'Entradas previstas', 'pos')}${est(m(f.saidas), 'Saídas previstas', 'neg')}${est(m(f.saldoFinal), 'Saldo previsto no fim', f.saldoFinal < 0 ? 'neg' : '')}</div>
    <section class="card"><h2 class="secao">Saldo previsto dia a dia</h2><svg class="linha-saldo" viewBox="0 0 300 120" role="img" aria-label="Gráfico do saldo previsto: começa em ${F.brl(f.saldoInicial)} e termina em ${F.brl(f.saldoFinal)}"><line x1="0" x2="300" y1="${zeroY}" y2="${zeroY}" stroke="#8C8B85" stroke-dasharray="4 4"/><polyline points="${pts}" fill="none" stroke="url(#gs)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><defs><linearGradient id="gs" x1="0" x2="1"><stop offset="0" stop-color="#3A7BFF"/><stop offset="1" stop-color="#C04DFF"/></linearGradient></defs></svg>
      <p class="mut">A linha tracejada é o zero. Considera tudo que está lançado, pago ou não. Fatura de cartão entra no dia do vencimento.</p></section>
    <section class="card"><h2 class="secao">Calendário do mês</h2><p class="mut">Veja em quais dias entra e sai dinheiro. <b>Toque num dia</b> para ver o que está lançado nele.</p><div class="cal" role="group" aria-label="Calendário de ${esc(NOME_MES(V.mes))}">${['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((x) => `<span class="cal-s">${x}</span>`).join('')}${celulas.join('')}</div>
      <ul class="cal-leg" aria-label="Como ler o calendário"><li><i class="p-ent"></i><span><b>Bolinha verde:</b> neste dia entra dinheiro (salário, venda, PIX recebido).</span></li><li><i class="p-sai"></i><span><b>Bolinha vermelha:</b> neste dia sai dinheiro (conta, compra, fatura).</span></li><li><i class="leg-hoje"></i><span><b>Contorno azul:</b> é hoje. <b>Quadrado preto:</b> o dia que você abriu.</span></li><li><i class="leg-neg">9</i><span><b>Número vermelho:</b> pelo que está lançado, o saldo fica negativo neste dia.</span></li></ul></section>
    <section class="card"><h2 class="secao">${dsel ? `Dia ${dsel.dia}` : 'Dia'}</h2>${dsel && dsel.itens.length ? `<ul class="lista">${dsel.itens.map((i) => `<li><div class="item"><span class="ic" style="background:${i.tipo === 'receita' ? '#D9F2EA' : '#FDE7E4'}">${i.tipo === 'receita' ? '↗' : '↘'}</span><div class="txt"><strong>${esc(i.titulo)}</strong><span>${i.pago ? 'Pago' : 'Pendente'}</span></div><div class="val num ${i.tipo === 'receita' ? 'pos' : 'neg'}">${i.tipo === 'receita' ? '+ ' : '− '}${m(i.valor)}</div></div></li>`).join('')}</ul><p class="mut" style="margin-top:8px">Saldo previsto ao fim do dia: <b class="num">${m(dsel.saldo)}</b></p>` : '<p class="mut" style="padding:8px 0">Nada lançado neste dia.</p>'}</section>`;
  }
  /* faturas do mês pelo valor inteiro (o que ainda está aberto + o que já foi quitado antes) */
  const fatsCheias = (mes) => F.contasDoMes(D().lancs, D().cartoes, mes).itens.filter((i) => i.tipo === 'fatura').map((i) => ({ ...i, valor: F.arred(i.valor + i.jaPago) })).filter((i) => i.valor > 0);
  /* Relatórios no mesmo critério da Visão do mês: a fatura conta uma vez só; compras dentro do cartão não somam de novo */
  function resumoLeigo(mes) {
    const d = D(); const r0 = F.resumoMes(d.lancs, mes);
    const fats = fatsCheias(mes);
    const soltos = d.lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && !F.doExtrato(l) && !F.ehCartao(l) && F.mesDe(l.data) === mes && !(l.categoria === 'Cartão' && l.ignorar));
    const soma = (arr) => F.arred(arr.reduce((t, x) => t + x.valor, 0));
    const porCategoria = {}; soltos.forEach((l) => { const g = grupoCat(l.categoria); porCategoria[g] = F.arred((porCategoria[g] || 0) + l.valor); });
    const totalFat = soma(fats); if (totalFat) porCategoria['Faturas do cartão'] = totalFat;
    const despesas = F.arred(soma(soltos) + totalFat);
    return { receitas: r0.receitas, despesas, saldo: F.arred(r0.receitas - despesas), porCategoria, soltos, fats };
  }
  function blocoDre(d) {
    const r = F.dreMes(d.lancs, V.mes); if (!r.receitas && !r.despesas) return '';
    const lin = (a) => a.map((x) => `<tr><td>${esc(x.categoria)}</td><td class="num">${m(x.valor)}</td></tr>`).join('');
    return `<section class="card"><h2 class="secao">Resultado do mês (DRE)</h2><p class="mut">É o resumo que o contador pede: receitas menos despesas é o resultado. A margem mostra quanto sobra de cada R$ 100 que entram.</p><div class="tabela-rolagem"><table class="tab"><tbody><tr><th scope="row">Receitas</th><td class="num pos"><b>${m(r.receitas)}</b></td></tr>${lin(r.linhasReceita)}<tr><th scope="row">Despesas</th><td class="num neg"><b>${m(r.despesas)}</b></td></tr>${lin(r.linhasDespesa)}<tr><th scope="row">Resultado</th><td class="num ${r.resultado >= 0 ? 'pos' : 'neg'}"><b>${m(r.resultado)}</b></td></tr>${r.margem !== null ? `<tr><th scope="row">Margem</th><td class="num">${String(r.margem).replace('.', ',')}%</td></tr>` : ''}</tbody></table></div><p class="mut sem-imprimir">Use "Salvar em PDF / imprimir" abaixo para mandar ao contador.</p></section>`;
  }
  function blocoComparativo(d, atual) {
    const mesAnt = F.somaMes(V.mes, -1); const ant = resumoLeigo(mesAnt); const nomeAnt = NOME_MES(mesAnt);
    const seta = (diff, bomSeSobe) => (diff === 0 ? '<span class="mut">igual</span>' : `<span class="${(diff > 0) === bomSeSobe ? 'pos' : 'neg'}">${diff > 0 ? '▲ subiu' : '▼ caiu'} ${m(Math.abs(diff))}</span>`);
    const linha3 = (t, at, an, bom) => `<tr><th scope="row">${t}</th><td class="num">${m(at)}</td><td class="num mut">${m(an)}</td><td class="num">${seta(F.arred(at - an), bom)}</td></tr>`;
    const cats = Array.from(new Set(Object.keys(atual.porCategoria).concat(Object.keys(ant.porCategoria)))).map((c) => ({ c, a: atual.porCategoria[c] || 0, b: ant.porCategoria[c] || 0 })).map((x) => ({ ...x, diff: F.arred(x.a - x.b) })).filter((x) => x.diff !== 0).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)).slice(0, 5);
    const maiores = atual.soltos.map((l) => ({ nome: l.desc, data: l.data, cat: grupoCat(l.categoria), valor: l.valor })).concat(atual.fats.map((f) => ({ nome: 'Fatura ' + f.titulo.replace(/^Fatura\s*/i, ''), data: f.vencimento, cat: 'Cartão de crédito', valor: f.valor }))).sort((x, y) => y.valor - x.valor).slice(0, 8);
    const tags = Object.entries(F.resumoPorTag(d.lancs, V.mes)).sort((a, b) => b[1] - a[1]);
    return `<section class="card"><h2 class="secao">Este mês comparado com ${esc(nomeAnt)}</h2><p class="mut">Mostra se você gastou mais ou menos do que no mês passado. <b class="pos">Verde</b> é bom sinal, <b class="neg">vermelho</b> pede atenção.</p><table class="tab comp"><caption class="so-leitor">Comparação com o mês anterior</caption><thead><tr><th scope="col"></th><th scope="col">Este mês</th><th scope="col">Mês passado</th><th scope="col">Mudou</th></tr></thead><tbody>${linha3('Entrou', atual.receitas, ant.receitas, true)}${linha3('Saiu', atual.despesas, ant.despesas, false)}${linha3(atual.saldo < 0 ? 'Faltou' : 'Sobrou', atual.saldo, ant.saldo, true)}</tbody></table>
      ${cats.length ? `<h3 class="a11y-t" style="margin-top:18px">O que mais mudou nos gastos</h3><ul class="lista">${cats.map((x) => { const i = catInfo(x.c, 'despesa'); return `<li><div class="item"><span class="ic" style="background:${i.cor}22">${i.icone}</span><div class="txt"><strong>${esc(x.c)}</strong><span class="num">${m(x.b)} → ${m(x.a)}</span></div><div class="val num">${seta(x.diff, false)}</div></div></li>`; }).join('')}</ul>` : ''}</section>
    <section class="card"><h2 class="secao">Os maiores gastos do mês</h2><p class="mut">Do maior para o menor.</p>${maiores.length ? `<ul class="lista">${maiores.map((l) => `<li><div class="item"><span class="ic" style="background:${catInfo(l.cat, 'despesa').cor}22">${catInfo(l.cat, 'despesa').icone}</span><div class="txt"><strong>${esc(l.nome)}</strong><span>${DATA_CURTA(l.data)} · ${esc(l.cat)}</span></div><div class="val num neg">${m(l.valor)}</div></div></li>`).join('')}</ul>` : '<p class="mut">Sem despesas neste mês.</p>'}</section>
    ${tags.length ? `<section class="card"><h2 class="secao">Gastos por etiqueta</h2><ul class="lista">${tags.map(([t, v]) => `<li><div class="item"><span class="ic" style="background:rgba(138,61,255,.12)">🏷️</span><div class="txt"><strong>#${esc(t)}</strong></div><div class="val num">${m(v)}</div></div></li>`).join('')}</ul></section>` : ''}`;
  }
  function receitaCat(lancs, mes) {
    const o = {}; lancs.filter((l) => l.tipo === 'receita' && !l.ignorar && F.mesDe(l.data) === mes).forEach((l) => { o[l.categoria] = F.arred((o[l.categoria] || 0) + l.valor); }); return o;
  }

  const svg = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  /* aplicativo sem loja: o próprio site vira ícone na tela inicial (Android pede sozinho; iPhone é pelo menu Compartilhar) */
  let pedidoInstalar = null;
  function instalado() { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
  async function instalar() {
    if (pedidoInstalar) { const p = pedidoInstalar; pedidoInstalar = null; p.prompt(); return; }
    const iphone = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const passos = iphone
      ? ['Abra <b>financas.lepvi.com.br</b> no <b>Safari</b>.', 'Toque no botão <b>Compartilhar</b> (quadrado com a seta para cima).', 'Escolha <b>Adicionar à Tela de Início</b>.', 'Toque em <b>Adicionar</b>.']
      : ['Abra <b>financas.lepvi.com.br</b> no <b>Chrome</b>.', 'Toque no menu <b>⋮</b>, no canto de cima.', 'Escolha <b>Instalar aplicativo</b> (ou <b>Adicionar à tela inicial</b>).', 'Confirme em <b>Instalar</b>.'];
    abrir('Instalar o aplicativo', `<p class="mut">${iphone ? 'No iPhone' : 'No celular Android'}, sem App Store nem Play Store:</p><ol>${passos.map((x) => `<li style="margin:8px 0">${x}</li>`).join('')}</ol><p class="mut">O ícone <b>Lepvi Finanças</b> aparece na tela inicial e abre em tela cheia.</p><div class="botoes rodape-form"><button class="btn" type="button" data-fechar>Entendi</button></div>`);
  }
  const LI = {
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    texto: '<path d="M3 19l5-14 5 14M5 14h6M15 19l3.5-9 3.5 9M16.5 16h4"/>',
    chave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    baixar: '<path d="M12 4v11m-4-4l4 4 4-4M5 20h14"/>',
    subir: '<path d="M12 16V5m-4 4l4-4 4 4M5 20h14"/>',
    arquivo: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    escudo: '<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
    lixo: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    sair: '<path d="M10 4H5v16h5M15 8l5 4-5 4M20 12H9"/>',
    brilho: '<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
    mais: '<path d="M12 5v14M5 12h14"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
    copia: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  };
  const linha = ({ tag = 'button', icone, cor = '', titulo, desc = '', attrs = '', perigo = false, fim = '›', dentro = '' }) =>
    `<${tag} class="linha${perigo ? ' perigo' : ''}" ${tag === 'button' ? 'type="button"' : ''} ${attrs}><span class="l-ic"${cor ? ` style="background:${cor}22;color:${cor}"` : ''}>${icone.startsWith('<') && icone.startsWith('<span') ? icone : svg(icone)}</span><span class="l-t"><b>${titulo}</b>${desc ? `<small>${desc}</small>` : ''}</span><span class="l-fim"${fim === '›' ? ' aria-hidden="true"' : ''}>${fim}</span>${dentro}</${tag}>`;

  const iniciais = (n) => (n || '').split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
  const avatarHtml = (cls = '') => (USER.info && USER.info.foto ? `<img class="avatar-img ${cls}" src="${esc(USER.info.foto)}" alt="">` : `<span class="avatar-ini ${cls}" aria-hidden="true">${esc(iniciais(USER.info && USER.info.nome))}</span>`);
  const grupoHtml = (t, corpo) => `<section><h2 class="grupo">${t}</h2><div class="card linhas">${corpo}</div></section>`;

  function versaoApp() {
    try { const v = new URL(document.querySelector('script[src*="app.js"]').src).searchParams.get('v'); return v ? `Versão ${esc(v)}` : ''; } catch (e) { return ''; }
  }
  /* selo do banco: se o nome é de um banco conhecido, usa a cor e a sigla dele; senão, as iniciais na cor da conta */
  function seloBanco(nome, cor, tam = '') {
    const b = F.bancoVisual(nome); const ini = iniciais(nome).slice(0, 2) || '?';
    const bg = b ? b.cor : (cor || '#2D4BFF'); const fg = b ? b.fg : '#FFFFFF'; const t = b ? b.sigla : ini;
    if (b && b.id === 'mercadopago') return `<span class="selo-banco ${tam}" style="background:${bg}" aria-hidden="true"><img src="bancos/mercadopago.png" alt="" width="192" height="192"></span>`; /* logo oficial (aperto de mãos), sem emoji */
    return `<span class="selo-banco ${tam}${t.length > 2 ? ' longo' : ''}" style="background:${bg};color:${fg}" aria-hidden="true">${esc(t)}</span>`;
  }
  function telaMais() {
    const d = D(); const u = USER.info; const grupo = grupoHtml;
    return `<div class="tit"><h1>Mais opções</h1></div>
    <section><div class="card linhas">${linha({ icone: `<span class="mini-av">${avatarHtml('peq')}</span>`, titulo: esc(u.nome), desc: 'Meu perfil, foto e dados da conta', attrs: 'data-acao="perfil"' })}</div></section>
    <section><div class="sec-h"><h2 class="grupo">Bancos e carteiras</h2><button class="link" type="button" data-acao="nova-conta">+ Adicionar</button></div><div class="card linhas">${d.contas.map((c) => linha({ icone: seloBanco(c.nome, c.cor), cor: c.cor, titulo: esc(c.nome), desc: c.fora ? 'Fora do saldo geral' : 'Soma no saldo geral', fim: `<span class="num">${m(F.saldoConta(d.lancs, c))}</span>`, attrs: `data-acao="editar-conta" data-id="${c.id}"` })).join('')}</div></section>
    ${grupo('Importar do banco',
      linha({ tag: 'label', icone: LI.subir, titulo: 'Importar extrato ou fatura', desc: 'PDF, print ou foto da fatura, OFX ou CSV (Nubank, Itaú, Inter…)', dentro: '<input id="arq" type="file" accept=".ofx,.qfx,.csv,.txt,.pdf,image/*" hidden>' })
      + linha({ icone: LI.texto, titulo: 'Como baixar o extrato do meu banco', desc: 'Passo a passo do Nubank, Itaú, Inter e outros', attrs: 'data-acao="como-exportar"' })
      + linha({ icone: LI.baixar, titulo: 'Extrato do banco', desc: 'Entradas, saídas e Pix que vêm do banco, separados dos seus lançamentos', attrs: 'data-acao="ver-extrato" data-id="todos"' })
      + (V.rev && V.rev.length ? linha({ icone: LI.bell, titulo: 'Para revisar', desc: `${V.rev.length} aviso(s) do banco esperando você`, attrs: 'data-acao="revisar"' }) : '')
      + (ofLiberado() ? linha({ icone: LI.escudo, titulo: 'Bancos conectados', desc: V.of && V.of.conexoes.length ? `${V.of.conexoes.length} banco(s) conectado(s): entradas e compras no cartão` : 'Conecte o banco grátis pelo Meu Pluggy', attrs: 'data-acao="openfinance"' }) : ''))}
    ${grupo('Acompanhar',
      linha({ icone: LI.user, titulo: 'Contas a receber', desc: (() => { const r = F.aReceber(d.lancs); return r.itens.length ? `${r.itens.length} a receber · ${m(r.total)}` : 'Clientes que ainda vão pagar'; })(), attrs: 'data-acao="receber"' })
      + linha({ icone: LI.copia, titulo: 'Quem deve a sua parte', desc: (() => { const sd = F.saldosDivisao(d.lancs); return sd.length ? `${sd.length} pessoa(s) a acertar · ${m(sd.reduce((t, x) => t + x.total, 0))}` : 'Despesas divididas com casal ou sócios'; })(), attrs: 'data-acao="divisoes"' })
      + linha({ icone: LI.bell, titulo: 'Assinaturas', desc: 'Cobranças que se repetem todo mês', attrs: 'data-acao="assinaturas"' })
      + linha({ icone: LI.brilho, titulo: 'Projeção de saldo', desc: 'Como ficam os próximos 6 meses', attrs: 'data-acao="projecao"' })
      + linha({ icone: LI.brilho, titulo: 'Meu desempenho', desc: 'Quanto da renda sobrou e dias seguidos lançando', attrs: 'data-acao="desempenho"' })
      + linha({ icone: LI.escudo, titulo: 'Reserva de emergência', desc: 'Quantos meses você aguenta sem renda', attrs: 'data-acao="reserva"' }))}
    ${grupo('Calculadoras',
      linha({ icone: LI.lixo, titulo: 'Simulador de dívidas', desc: 'Qual dívida pagar primeiro', attrs: 'data-acao="dividas"' })
      + linha({ icone: LI.brilho, titulo: 'Quanto rende guardar', desc: 'Quanto vira se guardar todo mês', attrs: 'data-acao="simulador"' })
      + linha({ icone: LI.copia, titulo: 'Desafio das 52 semanas', desc: 'Guarde um pouco mais a cada semana', attrs: 'data-acao="desafio"' })
      + linha({ icone: LI.arquivo, titulo: '13º e férias', desc: 'Quanto você recebe, antes dos descontos', attrs: 'data-acao="calc-trabalho"' })
      + linha({ icone: LI.arquivo, titulo: 'MEI: limite e DAS', desc: 'Faturamento do ano e lembrete do imposto', attrs: 'data-acao="mei"' }))}
    ${grupo('Segurança e dados',
      linha({ icone: LI.chave, titulo: 'Bloqueio com PIN', desc: PIN.ativo() ? 'Ligado neste aparelho' : 'Peça um PIN ao abrir a plataforma', attrs: 'data-acao="pin"' })
      + linha({ icone: LI.copia, titulo: 'Cópia de segurança', desc: 'Baixar um PDF da Lepvi Finanças com todos os seus dados', attrs: 'data-acao="backup"' })
      + linha({ tag: 'label', icone: LI.arquivo, titulo: 'Restaurar uma cópia', desc: 'Voltar os dados de um PDF da cópia de segurança', dentro: '<input id="rest" type="file" accept=".pdf,.json" hidden>' })
      + linha({ icone: LI.user, titulo: 'Compartilhar com outra pessoa', desc: !V.esp || V.esp.papel === 'sozinho' ? 'Cônjuge ou sócio vê e edita com você' : V.esp.papel === 'membro' ? `Você está no espaço de ${esc(V.esp.dono.nome)}` : `Compartilhando com ${esc(V.esp.membros[0].nome)}`, attrs: 'data-acao="compartilhar"' }))}
    ${grupo('Deixar do seu jeito',
      linha({ icone: LI.texto, titulo: 'Personalizar tela inicial', desc: 'Escolha o que aparece no Início', attrs: 'data-acao="personalizar"' })
      + linha({ icone: LI.mais, titulo: 'Categorias personalizadas', desc: 'Crie as suas, com ícone e cor', attrs: 'data-acao="categorias"' })
      + linha({ icone: LI.copia, titulo: 'Modelos de lançamento', desc: `${(d.modelos || []).length} salvo(s) para lançar com um toque`, attrs: 'data-acao="modelos"' })
      + linha({ icone: LI.texto, titulo: 'Tamanho do texto e contraste', desc: 'Facilita a leitura', attrs: 'data-acao="acess"' })
      + linha({ icone: LI.texto, titulo: 'Configurações da plataforma', desc: 'Ordem dos lançamentos, saldo diário, sugestões', attrs: 'data-acao="config"' })
      + (instalado() ? '' : linha({ icone: LI.copia, titulo: 'Instalar o aplicativo', desc: 'Ícone na tela inicial do celular, sem loja', attrs: 'data-acao="instalar"' })))}
    ${grupo('Ajuda e sobre',
      linha({ icone: LI.brilho, titulo: 'Carregar dados de exemplo', desc: 'Para conhecer a plataforma preenchida', attrs: 'data-acao="exemplo"' })
      + linha({ tag: 'a', icone: LI.escudo, titulo: 'Política de Privacidade', attrs: 'href="privacidade.html" target="_blank" rel="noopener"' })
      + linha({ tag: 'a', icone: LI.arquivo, titulo: 'Termos de Uso', attrs: 'href="termos.html" target="_blank" rel="noopener"' }))}
    ${grupo('Zona de risco', linha({ icone: LI.lixo, titulo: 'Apagar todos os meus lançamentos', desc: 'Remove contas, cartões e lançamentos', perigo: true, attrs: 'data-acao="apagar"' }))}
    <button class="btn sec bloco" type="button" data-acao="sair">${svg(LI.sair)}&nbsp; Sair</button>
    <p class="mut centro versao-app">${versaoApp()}</p>`;
  }

  /* ---------- Extrato do banco: saldo, entradas, saídas e PIX de cada banco conectado ---------- */
  function bancosConectados() {
    /* Extrato por banco: parte das contas cadastradas (Mercado Pago, Bradesco…), com ou sem Open Finance; o cartão do mesmo banco entra junto. */
    const d = D(); const cxs = (V.of && V.of.conexoes) || [];
    const idBanco = (nome) => { const b = F.bancoVisual(nome); return b ? b.id : String(nome || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    const feitos = d.contas.filter((c) => !c.fora || c.ofConexao).map((conta) => ({
      id: conta.id, nome: conta.nome, cx: cxs.find((x) => x.id === conta.ofConexao) || {}, conta,
      cartoes: d.cartoes.filter((k) => (conta.ofConexao && k.ofConexao === conta.ofConexao) || (idBanco(k.nome) && idBanco(k.nome) === idBanco(conta.nome))),
    }));
    const usados = new Set(feitos.map((b) => b.cx.id).filter(Boolean));
    const soCx = cxs.filter((cx) => !usados.has(cx.id)).map((cx) => {
      const inst = cx.instituicao && !/pluggy/i.test(cx.instituicao) ? cx.instituicao : '';
      return { id: cx.id, nome: inst || cx.instituicao || 'Banco', cx, conta: null, cartoes: d.cartoes.filter((c) => c.ofConexao === cx.id) };
    });
    return feitos.concat(soCx);
  }
  function telaBanco() {
    const d = D(); const bancos = bancosConectados(); const sel = V.bsel && bancos.some((b) => b.id === V.bsel) ? V.bsel : 'todos'; const filtro = V.bf || 'tudo';
    const voltar = `<button class="link" type="button" data-tela="inicio">‹ Início</button>`;
    if (!bancos.length) return ofLiberado()
      ? `<div class="tit"><h1>Extrato do banco</h1></div><div class="card vazio"><span class="emoji">🏦</span><p>Conecte o seu banco pelo Open Finance e o saldo, as entradas, as saídas e os PIX aparecem aqui sozinhos.</p><button class="btn" type="button" data-acao="openfinance">Conectar um banco</button></div>${voltar}`
      : `<div class="tit"><h1>Extrato do banco</h1></div><div class="card vazio"><span class="emoji">🏦</span><p>Baixe o extrato OFX ou CSV no app do seu banco (é grátis) e importe aqui. Você revisa e a plataforma separa por categoria.</p><button class="btn" type="button" data-acao="como-exportar">Como importar o extrato</button></div>${voltar}`;
    const alvo = sel === 'todos' ? bancos : bancos.filter((b) => b.id === sel);
    const idsConta = new Set(alvo.map((b) => b.conta && b.conta.id).filter(Boolean)); const idsCartao = new Set(alvo.flatMap((b) => b.cartoes.map((c) => 'c:' + c.id)));
    const doMes = d.lancs.filter((l) => F.mesDe(l.data) === V.mes && !l.ignorar && l.tipo !== 'transf');
    const naConta = doMes.filter((l) => idsConta.has(l.conta)); const noCartao = doMes.filter((l) => idsCartao.has(l.conta));
    const soma = (arr, f) => F.arred(arr.filter(f).reduce((t, l) => t + l.valor, 0)); const ehPix = (l) => /\bpix\b/i.test(l.desc || '');
    const entrou = soma(naConta, (l) => l.tipo === 'receita'); const saiu = soma(naConta, (l) => l.tipo === 'despesa');
    const pixIn = soma(naConta, (l) => l.tipo === 'receita' && ehPix(l)); const pixOut = soma(naConta, (l) => l.tipo === 'despesa' && ehPix(l)); const cartaoTotal = soma(noCartao, (l) => l.tipo === 'despesa');
    const saldos = alvo.map((b) => (b.cx.saldo != null ? b.cx.saldo : (b.conta ? F.saldoConta(d.lancs, b.conta) : null))).filter((x) => x != null); const saldoReal = saldos.length ? F.arred(saldos.reduce((t, x) => t + x, 0)) : null; const quando = Math.max(0, ...alvo.map((b) => b.cx.saldo_em || 0));
    const chip = (v, t, ic) => `<button type="button" data-acao="banco-sel" data-id="${esc(v)}" aria-pressed="${sel === v}">${ic}${esc(t)}</button>`;
    const fchip = (v, t) => `<button type="button" data-acao="banco-f" data-v="${v}" aria-pressed="${filtro === v}">${t}</button>`;
    let lista = naConta.concat(noCartao.filter(() => filtro === 'tudo' || filtro === 'cartao'));
    if (filtro === 'entradas') lista = naConta.filter((l) => l.tipo === 'receita'); else if (filtro === 'saidas') lista = naConta.filter((l) => l.tipo === 'despesa'); else if (filtro === 'pix') lista = naConta.filter(ehPix); else if (filtro === 'cartao') lista = noCartao;
    lista = lista.slice().sort((x, y) => y.data.localeCompare(x.data));
    const dias = {}; lista.forEach((l) => { (dias[l.data] = dias[l.data] || []).push(l); });
    const corpo = Object.entries(dias).map(([dia, itens]) => `<div class="dia"><span class="dia-nome">${esc(DIA_LONGO(dia))}</span><span class="num">${m(F.arred(itens.reduce((t, x) => t + (x.tipo === 'receita' ? x.valor : -x.valor), 0)))}</span></div><div class="card" style="padding:4px 14px"><ul class="lista">${itens.map(itemLanc).join('')}</ul></div>`).join('') || '<div class="card vazio"><span class="emoji">🗒️</span><p>Nada por aqui neste mês.</p></div>';
    const cab = alvo.length === 1 ? `<div class="banco-cab">${seloBanco(alvo[0].nome, '', 'grande')}<div><b>${esc(alvo[0].nome)}</b><small>${alvo[0].cx.id ? 'Conectado pelo Open Finance' : 'Movimentações lançadas por você e importadas'}</small></div>${alvo[0].conta ? `<button class="banco-edit" type="button" data-acao="editar-conta" data-id="${esc(alvo[0].conta.id)}">✏️ Editar</button>` : ''}</div>` : `<div class="banco-cab"><div class="selos">${alvo.slice(0, 4).map((b) => seloBanco(b.nome, '', 'med')).join('')}</div><div><b>Todos os bancos</b><small>${alvo.length} bancos e carteiras</small></div></div>`;
    return `<div class="tit"><h1>Extrato do banco</h1><button class="btn sec mini" type="button" data-acao="banco-atualizar">Atualizar</button></div>
    <div class="banco-chips" role="group" aria-label="Escolha o banco">${chip('todos', 'Todos', '')}${bancos.map((b) => chip(b.id, b.nome, seloBanco(b.nome, '', 'peq'))).join('')}</div>
    <section class="hero banco-hero">${cab}<small>Saldo no banco</small><span class="grande num">${saldoReal != null ? m(saldoReal) : '—'}</span><small class="hero-inv">${saldoReal != null ? (quando ? quandoFoi(quando) : 'Saldo da plataforma') : 'Sem saldo ainda.'}</small></section>
    ${seletorMes()}
    <div class="duas"><div class="card kpi"><span class="kpi-t">Entrou</span><b class="pos num">${m(entrou)}</b><span class="kpi-s">PIX recebido: <b class="num">${m(pixIn)}</b></span></div><div class="card kpi"><span class="kpi-t">Saiu</span><b class="neg num">${m(saiu)}</b><span class="kpi-s">PIX enviado: <b class="num">${m(pixOut)}</b></span></div></div>
    ${noCartao.length || idsCartao.size ? `<div class="card" style="display:flex;justify-content:space-between;align-items:center"><span class="mut">💳 Compras no cartão do banco (vão para a fatura)</span><b class="num neg">${m(cartaoTotal)}</b></div>` : ''}
    <div class="chips" role="group" aria-label="Filtrar o extrato">${fchip('tudo', 'Tudo')}${fchip('entradas', 'Entradas')}${fchip('saidas', 'Saídas')}${fchip('pix', 'PIX')}${idsCartao.size ? fchip('cartao', 'Cartão') : ''}</div>
    ${barraSel()}${corpo}${voltar}`;
  }

  /* ---------- Assistente: pergunte sobre a sua conta (tudo calculado no aparelho, nada sai do app) ---------- */
  function formAssistente() {
    V.chat = V.chat || [];
    const sug = ['Qual é o meu saldo?', 'Quanto gastei este mês?', 'Quanto entrou de PIX?', 'Quando vence a fatura?', 'Quanto posso gastar por dia?', 'Onde conecto meu banco?'];
    abrir('Assistente Lepvi', `<p class="mut">Pergunte sobre o seu saldo, gastos, PIX, faturas e onde fica cada função. Respondo com os dados da sua conta.</p>
      <div class="chat" id="chat" role="log" aria-live="polite"></div>
      <div class="chat-sug" id="chat-sug">${sug.map((s) => `<button type="button" class="chip-s" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>
      <div class="chat-f" id="chat-f"><input name="q" maxlength="200" autocomplete="off" placeholder="Escreva sua pergunta…" aria-label="Sua pergunta" required><button class="btn" type="submit">Enviar</button></div>`, null, (f) => {
      const log = $('#chat', f);
      const pinta = () => { log.innerHTML = V.chat.map((c) => `<div class="msg ${c.de}"><p>${esc(c.texto).replace(/\n/g, '<br>')}</p>${(c.acoes || []).length ? `<div class="msg-ac">${c.acoes.map((x, i) => `<button type="button" class="btn sec mini" data-ac="${V.chat.indexOf(c)}:${i}">${esc(x.rotulo)}</button>`).join('')}</div>` : ''}</div>`).join('') || '<div class="msg bot"><p>Olá! O que você quer saber sobre as suas finanças?</p></div>'; log.scrollTop = log.scrollHeight; };
      const perguntar = (q) => {
        q = String(q || '').trim(); if (!q) return; const d = D();
        V.chat.push({ de: 'eu', texto: q });
        const r = F.responder(q, { lancs: d.lancs, contas: d.contas, cartoes: d.cartoes, mes: V.mes, hoje: F.hojeISO(), conexoes: (V.of && V.of.conexoes) || [], atalhos: ATALHOS });
        V.chat.push({ de: 'bot', texto: r.texto, acoes: r.acoes }); V.chat = V.chat.slice(-30); pinta(); $('#chat-sug', f).hidden = true;
      };
      f.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => perguntar(b.dataset.q)));
      f.addEventListener('submit', (ev) => { ev.preventDefault(); perguntar(f.elements.q.value); f.elements.q.value = ''; f.elements.q.focus(); });
      log.addEventListener('click', (ev) => { const b = ev.target.closest('[data-ac]'); if (!b) return; const [i, j] = b.dataset.ac.split(':').map(Number); const x = V.chat[i] && V.chat[i].acoes[j]; if (!x) return; dlg.close(); const el = document.createElement('div'); el.innerHTML = `<button ${x.attrs}></button>`; document.body.appendChild(el); el.firstChild.click(); el.remove(); });
      pinta(); if (V.chat.length) $('#chat-sug', f).hidden = true; $('#chat-f input', f).focus();
    });
  }
  /* toque numa categoria da Visão do mês: mostra cada gasto dela (os mesmos que somam o valor do mês), com ⋯ para editar ou excluir */
  /* Mercado e Alimentação são a mesma coisa para a Larissa: somam e aparecem juntos na Visão do mês */
  const grupoCat = (nome) => (nome === 'Mercado' ? 'Alimentação' : nome);
  function formGastosCat(cat, grupo) {
    const d = D(); const itens = d.lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && grupoCat(l.categoria) === cat && (grupo === 'cartao' ? F.ehCartao(l) && F.mesDe(F.dataVista(l, d.cartoes)) === V.mes : !F.ehCartao(l) && F.mesDe(l.data) === V.mes)).sort((a, b) => b.data.localeCompare(a.data) || b.valor - a.valor);
    const tot = F.arred(itens.reduce((s, l) => s + l.valor, 0)); const ci = catInfo(cat, 'despesa');
    abrir(`${ci.icone} ${cat} · ${nomeMes(V.mes)}`, `<p class="mut">${itens.length} ${itens.length === 1 ? 'gasto' : 'gastos'} no mês, somando <b class="num">${m(tot)}</b>. Toque no gasto para editar.</p>
      ${itens.length ? `<div class="card" style="padding:4px 14px"><ul class="lista">${itens.map(itemLanc).join('')}</ul></div>` : '<p class="mut">Nenhum gasto aqui.</p>'}
      <div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Fechar</button></div>`);
  }
  function telaPerfil() {
    const u = USER.info; const grupo = grupoHtml;
    const desde = u.criado_em ? new Date(u.criado_em * 1000).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '';
    const soma = (k) => ['pessoal', 'empresa'].reduce((t, x) => t + S.dados[x][k].length, 0);
    const est = (n, t) => `<div class="card est"><b class="num">${n}</b><small>${t}</small></div>`;
    return `<div class="tit"><h1>Meu perfil</h1></div>
    <section class="perfil-topo"><div class="foto-grande">${avatarHtml('grande')}<button class="foto-edit" type="button" data-acao="trocar-foto" aria-label="Alterar foto do perfil">${svg(LI.camera)}</button><input id="foto-arq" type="file" accept="image/*" hidden></div>
      <div class="perfil-nome"><h2>${esc(u.nome)}</h2><p>${esc(u.email)}</p><span class="selo ok">E-mail confirmado</span>${u.foto ? '<br><button class="link" type="button" data-acao="remover-foto">Remover foto</button>' : ''}</div></section>
    <div class="estatisticas">${est(soma('lancs'), 'Lançamentos')}${est(soma('cartoes'), 'Cartões')}${est(soma('contas'), 'Contas')}${est(desde ? esc(desde) : '—', 'Membro desde')}</div>
    <section class="card"><h2 class="secao">Dados pessoais</h2><form id="perfil-f" class="auth-f" style="margin-top:16px">${campo('Nome completo', `<input name="nome" required maxlength="120" autocomplete="name" value="${esc(u.nome)}">`)}
      ${campo('E-mail', `<input value="${esc(u.email)}" disabled aria-describedby="email-dica"><small id="email-dica" class="mut">Para trocar o e-mail, escreva para lepvi@lepvi.com.br.</small>`)}<button class="btn" type="submit">Salvar alterações</button></form></section>
    ${grupo('Configure',
      linha({ icone: LI.escudo, titulo: 'Contas e bancos', desc: 'Em Mais opções', attrs: 'data-acao="ir-contas"' })
      + linha({ icone: LI.copia, titulo: 'Cartões de crédito', attrs: 'data-acao="ir-cartoes"' })
      + linha({ icone: LI.mais, titulo: 'Categorias', attrs: 'data-acao="categorias"' })
      + linha({ icone: LI.texto, titulo: 'Etiquetas (tags)', desc: 'Renomear ou apagar', attrs: 'data-acao="tags"' })
      + linha({ icone: LI.brilho, titulo: 'Ver guia de passos iniciais', attrs: 'data-acao="ver-guia"' })
      + linha({ icone: LI.user, titulo: 'Indicar o Lepvi Finanças a um amigo', attrs: 'data-acao="indicar"' })
      + linha({ icone: LI.bell, titulo: 'Central de ajuda e contato', desc: 'Perguntas e respostas, e-mail e WhatsApp', attrs: 'data-acao="ajuda"' }))}
    ${grupo('Preferências',
      linha({ tag: 'label', icone: LI.bell, titulo: 'Avisos de vencimento por e-mail', desc: 'Vence em breve, vence hoje e já venceu', fim: '', dentro: `<input id="avisos-sw" type="checkbox" role="switch" ${u.avisos ? 'checked' : ''}>` })
      + linha({ tag: 'label', icone: LI.bell, titulo: 'Lembrete se esquecer de lançar', desc: 'E-mail de manhã se ontem ficou sem nenhum lançamento', fim: '', dentro: `<input id="lembrete-sw" type="checkbox" role="switch" ${u.lembrete ? 'checked' : ''}>` })
      + linha({ tag: 'label', icone: LI.bell, titulo: 'Resumo semanal por e-mail', desc: 'Toda segunda: quanto gastou, o que mudou e o que vence', fim: '', dentro: `<input id="resumo-sw" type="checkbox" role="switch" ${u.resumo ? 'checked' : ''}>` })
      + linha({ icone: LI.texto, titulo: 'Tamanho do texto e contraste', desc: 'Facilita a leitura', attrs: 'data-acao="acess"' }))}
    ${grupo('Segurança e privacidade',
      linha({ icone: LI.chave, titulo: 'Alterar senha', attrs: 'data-acao="senha"' })
      + (V.ass && V.ass.cobranca && !V.ass.isento ? linha({ icone: LI.chave, titulo: 'Minha assinatura', desc: !V.ass.ativa ? 'Vencida: a plataforma está só para consulta' : V.ass.acesso_ate ? `Em dia até ${new Date(V.ass.acesso_ate * 1000).toLocaleDateString('pt-BR')}` : 'R$ 9,99 por mês', attrs: 'data-acao="assinar"' }) : '')
      + linha({ icone: LI.escudo, titulo: 'Verificação em dois passos', desc: u.dois_passos ? 'Ativada: pede um código do celular ao entrar' : 'Recomendado: pede um código do celular ao entrar', fim: u.dois_passos ? '<span class="selo ok">Ativa</span>' : '›', attrs: 'data-acao="dois-passos"' })
      + linha({ icone: LI.sair, titulo: 'Sair dos outros aparelhos', desc: 'Encerra o acesso em todo celular ou computador, menos neste', attrs: 'data-acao="sair-outros"' })
      + linha({ tag: 'a', icone: LI.baixar, titulo: 'Baixar meus dados', desc: 'Arquivo completo da sua conta (LGPD)', attrs: 'href="api/?a=exportar" download' })
      + linha({ tag: 'a', icone: LI.escudo, titulo: 'Política de Privacidade', attrs: 'href="privacidade.html" target="_blank" rel="noopener"' }))}
    ${grupo('Zona de risco', linha({ icone: LI.lixo, titulo: 'Excluir meu cadastro', desc: 'Apaga o cadastro e todos os dados, para sempre', perigo: true, attrs: 'data-acao="excluir-conta"' }))}
    <button class="btn sec bloco" type="button" data-acao="sair">${svg(LI.sair)}&nbsp; Sair</button>`;
  }

  /* menu da conta (avatar no topo) */
  function menuConta() {
    const u = USER.info;
    abrir('Meu perfil', `<div class="conta-card" style="margin:0">${avatarHtml('grande')}<div class="conta-info"><h2>${esc(u.nome)}</h2><p>${esc(u.email)}</p></div></div>
      <div class="card linhas">${linha({ icone: LI.user, titulo: 'Meu perfil', desc: 'Foto, nome e dados da conta', attrs: 'data-sheet="perfil"' })}${linha({ icone: LI.texto, titulo: 'Tamanho do texto e contraste', attrs: 'data-sheet="acess"' })}${linha({ icone: LI.brilho, titulo: 'Assistente', desc: 'Pergunte sobre as suas finanças', attrs: 'data-sheet="assistente"' })}${linha({ icone: LI.brilho, titulo: 'Atalhos e inteligências', desc: 'Ache qualquer função da plataforma', attrs: 'data-sheet="busca"' })}${linha({ icone: LI.chave, titulo: 'Alterar senha', attrs: 'data-sheet="senha"' })}${linha({ icone: LI.escudo, titulo: 'Verificação em dois passos', desc: u.dois_passos ? 'Ativada' : 'Recomendado: proteja sua conta', attrs: 'data-sheet="dois"' })}${linha({ icone: LI.mais, titulo: 'Mais opções', desc: 'Contas, importar, cópia de segurança', attrs: 'data-sheet="mais"' })}</div>
      <button class="btn bloco" type="button" data-sheet="sair">${svg(LI.sair)}&nbsp; Sair</button>`, null, (f) => {
      f.querySelectorAll('[data-sheet]').forEach((b) => b.addEventListener('click', () => { const a = b.dataset.sheet; dlg.close(); if (a === 'perfil' || a === 'mais') ir(a); else if (a === 'acess') formAcess(); else if (a === 'assistente') formAssistente(); else if (a === 'busca') formBusca(); else if (a === 'senha') formSenha(); else if (a === 'dois') formDoisPassos(); else sair(); }));
    });
  }
  async function sair() { try { await api('sair', {}); } catch (e) { /* já saiu */ } aba.limpar(); PIN.remover(); USER.logado = false; limparMemoria(); V.auth = 'entrar'; V.msg = 'Você saiu. Até logo!'; await carregarTurnstile(); render(); window.scrollTo(0, 0); }
  async function processarFoto(arq) {
    if (!arq || !/^image\//.test(arq.type)) { aviso('Escolha um arquivo de imagem (JPG, PNG ou WebP).'); return; }
    try {
      const bmp = await createImageBitmap(arq, { imageOrientation: 'from-image' });
      const lado = Math.min(bmp.width, bmp.height); const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      c.getContext('2d').drawImage(bmp, (bmp.width - lado) / 2, (bmp.height - lado) / 2, lado, lado, 0, 0, 256, 256);
      const r = await api('preferencias', { foto: c.toDataURL('image/jpeg', 0.85) }); USER.info = r.usuario; render(); aviso('Foto atualizada.');
    } catch (e) { aviso(e.message && !/bitmap|decode|source/i.test(e.message) ? e.message : 'Não consegui usar essa foto. Tente um JPG ou PNG.'); }
  }

  const VISTAS = { inicio: telaInicio, lancs: telaLancs, cartoes: telaCartoes, planejar: telaPlanejar, mais: telaMais, perfil: telaPerfil, banco: telaBanco };
  function render() {
    document.body.classList.remove('carregando');
    document.body.classList.toggle('deslogado', !USER.logado);
    if (!USER.logado) { $('#menu').innerHTML = ''; $('#tela').innerHTML = telaAuth(); montarTurnstile(); entradaDaTela(); return; }
    document.querySelectorAll('[data-perfil]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.perfil === S.perfil)));
    const olho = $('[data-acao=olho]'); olho.innerHTML = svg(S.oculto ? EYE_OFF : EYE); olho.setAttribute('aria-pressed', String(!!S.oculto)); olho.setAttribute('aria-label', S.oculto ? 'Mostrar valores' : 'Ocultar valores');
    const nav = (id, t) => `<button type="button" data-tela="${id}" ${V.tela === id ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[id]}</svg>${t}</button>`;
    const ab = $('[data-acao=conta-menu]'); ab.innerHTML = avatarHtml(); ab.setAttribute('aria-label', 'Meu perfil: ' + USER.info.nome);
    $('#menu').innerHTML = nav('inicio', 'Início') + nav('lancs', 'Lançamentos') + '<button class="mais-novo" type="button" data-acao="menu-novo" aria-label="Novo lançamento">+</button>' + nav('cartoes', 'Cartões') + nav('planejar', 'Planejar')
      + `<div class="menu-fim"><button type="button" class="mf-mais" data-acao="mais"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>Mais opções</button><div class="menu-user"><button type="button" class="mu-perfil" data-acao="perfil">${avatarHtml('peq')}<span><b>${esc(USER.info.nome)}</b><small>Meu perfil</small></span></button><button type="button" class="mu-sair" data-acao="sair">Sair</button></div></div>`;
    $('#tela').innerHTML = VISTAS[V.tela]();
    if (V.tela === 'inicio' && V.rev && V.rev.length) $('#tela').insertAdjacentHTML('afterbegin', `<section class="card rev-card" role="status"><h2 class="secao">🔔 ${V.rev.length} ${V.rev.length === 1 ? 'aviso para revisar' : 'avisos para revisar'}</h2><p class="mut">O app leu estes avisos do seu banco. Confira e lance com um toque.</p><button class="btn" type="button" data-acao="revisar">Revisar agora</button></section>`);
    if (V.tela === 'inicio' && S.inicio) document.querySelectorAll('#tela [data-bloco]').forEach((el) => { if (S.inicio[el.dataset.bloco] === false) el.remove(); });
    entradaDaTela(); atualizarSino();
  }
  const ir = (t) => { V.sel = null; V.tela = t; render(); window.scrollTo(0, 0); };

  /* ---------- sheets e formulários ---------- */
  const dlg = $('#dlg');
  function abrir(titulo, html, ok, extra) {
    dlg.setAttribute('aria-labelledby', 'dlg-t');
    dlg.innerHTML = `<form id="f"><div class="sheet-h"><h2 id="dlg-t">${esc(titulo)}</h2><button class="icbtn" type="button" data-fechar aria-label="Fechar">✕</button></div>${html}</form>`;
    const f = $('#f', dlg);
    if (ok) f.addEventListener('submit', (ev) => { ev.preventDefault(); try { if (ok(new FormData(f)) !== false) dlg.close(); } catch (e) { aviso('Não deu para salvar: ' + (e && e.message ? e.message : 'erro')); } });
    dlg.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => dlg.close()));
    if (extra) extra(f);
    if (!dlg.open) dlg.showModal();
  }
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  /* confirmação própria do app (no lugar da caixa feia do navegador) */
  function confirmar(titulo, texto, ok = 'Confirmar', perigo = true) {
    return new Promise((resolve) => {
      const c = document.createElement('dialog'); c.className = 'confirma'; c.setAttribute('role', 'alertdialog'); c.setAttribute('aria-labelledby', 'cf-t'); c.setAttribute('aria-describedby', 'cf-d');
      c.innerHTML = `<div class="cf-corpo"><span class="cf-ic ${perigo ? 'perigo' : ''}" aria-hidden="true">${perigo ? '!' : '?'}</span><h2 id="cf-t">${esc(titulo)}</h2><p id="cf-d">${esc(texto)}</p><div class="cf-bt"><button class="btn sec" type="button" data-r="0">Cancelar</button><button class="btn ${perigo ? 'perigo' : ''}" type="button" data-r="1">${esc(ok)}</button></div></div>`;
      const fim = (v) => { c.close(); c.remove(); resolve(v); };
      c.addEventListener('click', (ev) => { const b = ev.target.closest('[data-r]'); if (b) fim(b.dataset.r === '1'); else if (ev.target === c) fim(false); });
      c.addEventListener('cancel', (ev) => { ev.preventDefault(); fim(false); });
      document.body.appendChild(c); c.showModal(); $('[data-r="0"]', c).focus();
    });
  }
  const radios = (nome, arr, sel, cls = '') => `<div class="opcoes ${cls}" role="radiogroup">${arr.map(([v, t, ic]) => `<label><input type="radio" name="${nome}" value="${esc(v)}" ${v === sel ? 'checked' : ''}><span>${ic ? `<em>${ic}</em>` : ''}${esc(t)}</span></label>`).join('')}</div>`;
  const campoSenha = (rot, attrs) => `<label class="campo"><span>${rot}</span><span class="senha-wrap"><input ${attrs}><button type="button" class="olho-senha" data-olho aria-label="Mostrar a senha" aria-pressed="false">${svg(EYE)}</button></span></label>`;
  const troca = (nome, rot, on) => `<label class="troca"><span>${rot}</span><input type="checkbox" role="switch" name="${nome}" ${on ? 'checked' : ''}></label>`;
  const campo = (rot, html) => `<label class="campo"><span>${rot}</span>${html}</label>`;
  const sele = (nome, arr, sel) => `<select name="${nome}">${arr.map(([v, t]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const val2 = (v) => (v != null ? String(v).replace('.', ',') : '');

  function menuNovo() {
    const d = D(); const mods = d.modelos || [];
    const temVoz = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    abrir('O que você quer lançar?', `<div class="campo"><span>Escreva ou fale</span><div class="valor-lin" style="gap:8px"><input id="txt-rap" maxlength="160" autocomplete="off" placeholder="Ex.: gastei 45 no mercado ontem" aria-label="Escreva o lançamento em uma frase" style="flex:1;min-width:0">${temVoz ? '<button class="btn sec mini" type="button" data-voz aria-label="Falar o lançamento">🎤 Falar</button>' : ''}</div><button class="btn" type="button" data-txt-ok>Preencher o lançamento</button><small class="mut">O app lê o valor, o dia e a categoria e deixa você conferir antes de salvar.</small></div>
      <div class="opcs-novo">${[['despesa', ICO.despesa, 'Gasto', 'Pix, débito, dinheiro ou boleto: sai direto da sua conta'], ['receita', ICO.receita, 'Receita', 'Dinheiro que entrou: salário, venda, Pix recebido'], ['cartao', ICO.cartao, 'Compra no cartão', 'Entra na fatura do cartão e você paga depois']].map(([k, i, t, e]) => `<button class="opc-novo ${k}" type="button" data-novo="${k}"><span class="opc-ic" aria-hidden="true">${i}</span><span class="opc-tx"><b>${t}</b><small>${e}</small></span></button>`).join('')}</div>
      ${mods.length ? `<h3 class="grupo">Modelos</h3><div class="chips grade" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">${mods.map((x) => `<button type="button" class="chip" data-modelo="${esc(x.id)}">${esc(catInfo(x.categoria, x.tipo).icone)} ${esc(x.desc)}<br><b class="num">${m(x.valor)}</b></button>`).join('')}</div>` : ''}`, null, (f) => {
      f.querySelectorAll('[data-novo]').forEach((b) => b.addEventListener('click', () => formLanc({}, b.dataset.novo)));
      f.querySelectorAll('[data-modelo]').forEach((b) => b.addEventListener('click', () => { const x = mods.find((y) => y.id === b.dataset.modelo); if (x) formLanc({ tipo: x.tipo, desc: x.desc, valor: x.valor, categoria: x.categoria, conta: x.conta, boleto: x.boleto, data: F.hojeISO(), pago: false }, x.tipo); }));
      const campoTxt = f.querySelector('#txt-rap');
      const usar = () => {
        const r = F.interpretarTexto(campoTxt.value, F.hojeISO(), D().lancs);
        if (!r) { aviso('Não achei o valor. Escreva assim: gastei 45 no mercado.'); campoTxt.focus(); return; }
        formLanc({ tipo: r.tipo, desc: r.desc, valor: r.valor, data: r.data, categoria: r.categoria, pago: r.pago, boleto: r.boleto }, r.tipo);
      };
      f.querySelector('[data-txt-ok]').addEventListener('click', usar);
      campoTxt.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); usar(); } });
      const v = f.querySelector('[data-voz]');
      if (v) v.addEventListener('click', () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition; const rec = new SR(); rec.lang = 'pt-BR'; rec.interimResults = false;
        v.textContent = '🎤 Ouvindo…'; v.disabled = true;
        const fim = () => { v.textContent = '🎤 Falar'; v.disabled = false; };
        rec.onresult = (ev) => { campoTxt.value = ev.results[0][0].transcript; fim(); usar(); };
        rec.onerror = (ev) => { fim(); const e = ev && ev.error; aviso(e === 'not-allowed' || e === 'service-not-allowed' ? 'O microfone está bloqueado. Libere o microfone para este site nas permissões do navegador (cadeado ao lado do endereço).' : e === 'no-speech' ? 'Não ouvi nada. Fale perto do microfone e tente de novo.' : e === 'audio-capture' ? 'Não encontrei um microfone neste aparelho.' : e === 'network' ? 'A voz precisa de internet. Tente de novo ou escreva a frase.' : 'Não consegui ouvir. Tente de novo ou escreva a frase.'); };
        rec.onend = fim;
        try { rec.start(); } catch (e) { fim(); }
      });
    });
  }

  /* data do i-ésimo lançamento de uma série: semana, 15 dias, mês ou ano (dia 31 em mês curto vira o último dia) */
  /* Conta fixa (água, luz, internet) não acaba: mantém sempre 12 vencimentos à frente, criando os próximos sozinha. Parcelado não entra. */
  function renovarFixas() {
    const hoje = F.hojeISO(); let mudou = false;
    Object.values(S.dados).forEach((d) => { (d.lancs || []).forEach((l) => { if (l.auto && !l.pago && l.data <= hoje) { l.pago = true; mudou = true; } }); });
    Object.values(S.dados).forEach((d) => {
      const mapa = {}; (d.lancs || []).forEach((l) => { if (l.serie && l.modoSerie !== 'parcelado') (mapa[l.serie] = mapa[l.serie] || []).push(l); });
      Object.values(mapa).forEach((itens) => {
        itens.sort((a, b) => a.data.localeCompare(b.data));
        const fut = itens.filter((l) => l.data >= hoje).length; const ult = itens[itens.length - 1]; if (!fut || fut >= 12) return;
        const freq = ult.freq || 'mes'; const primeira = itens[0];
        for (let i = itens.length; i < itens.length + (12 - fut); i++) d.lancs.push({ ...ult, id: uid(), data: dataSerie(primeira.data, freq, i), pago: false, divisao: undefined });
        mudou = true;
      });
    });
    if (mudou) salvar();
  }
  function dataSerie(iso, freq, i) {
    if (freq === 'semana' || freq === 'quinzena') { const x = new Date(iso + 'T12:00:00'); x.setDate(x.getDate() + i * (freq === 'semana' ? 7 : 14)); return F.hojeISO(x); }
    const mes = F.somaMes(F.mesDe(iso), freq === 'ano' ? 12 * i : i); const ult = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
    return `${mes}-${String(Math.min(Number(iso.slice(8, 10)), ult)).padStart(2, '0')}`;
  }
  const MES_ANO = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  /* linha do tempo de uma conta que se repete: bolinhas cheias = já passou, anel azul = esta, vazias = faltam */
  /* em vez de uma bolinha por mês (confundia): uma barra só com "3 de 12 pagas" */
  function progressoSerie(itens, hoje, atualId) {
    const total = itens.length; const feitos = itens.filter((x) => x.data < hoje || x.pago).length; if (!total) return '';
    const n = atualId ? itens.findIndex((x) => x.id === atualId) + 1 : 0;
    const txt = atualId ? `Esta é a parcela ${n} de ${total}` : `${feitos} de ${total} já pagas`;
    return `<span class="serie-prog" role="img" aria-label="${txt}. Faltam ${total - feitos}."><span class="barra ok"><i style="width:${Math.round((feitos / total) * 100)}%"></i></span><small>${txt}</small></span>`;
  }
  function linhaTempo(itens, atualId, hoje) { return progressoSerie(itens, hoje, atualId); }
  function ajustarSerie(alvo, restam, semSufixo) {
    const d = D(); const lista = d.lancs.filter((x) => x.serie === alvo.serie).sort((a, b) => a.data.localeCompare(b.data));
    const aPartir = lista.slice(lista.findIndex((x) => x.id === alvo.id));
    if (restam < aPartir.length) { const fora = aPartir.slice(restam); soltarAnexos(fora); d.lancs = d.lancs.filter((x) => !fora.includes(x)); }
    else if (restam > aPartir.length) { const modelo = aPartir[aPartir.length - 1]; for (let i = aPartir.length; i < restam; i++) d.lancs.push({ ...modelo, id: uid(), data: dataSerie(alvo.data, modelo.freq || 'mes', i), pago: false, divisao: undefined }); }
    const final = d.lancs.filter((x) => x.serie === alvo.serie).sort((a, b) => a.data.localeCompare(b.data));
    /* fatura importada começa no meio (ex.: 4/12): a numeração continua de onde estava */
    const ini = Math.min(...lista.map((x) => x.n || 1)); const de = ini + final.length - 1;
    final.forEach((x, i) => { x.n = ini + i; x.de = de; if (x.modoSerie === 'parcelado') x.desc = semSufixo(x.desc) + ` (${x.n}/${de})`; });
  }
  const ROT_FREQ = { semana: 'toda semana', quinzena: 'a cada 15 dias', mes: 'todo mês', ano: 'todo ano' };
  function formLanc(base = {}, modo) {
    const d = D(); const novo = !base.id;
    const tipo = base.tipo === 'transf' || modo === 'transf' ? 'transf' : base.tipo || (modo === 'receita' ? 'receita' : 'despesa');
    const contas = d.contas.map((c) => [c.id, c.nome]); const cartoes = d.cartoes.map((c) => ['c:' + c.id, '💳 ' + c.nome]);
    if (tipo === 'despesa' && modo === 'cartao' && !cartoes.length) { aviso('Cadastre um cartão primeiro.'); dlg.close(); return formCartao(); }
    const opcContas = tipo === 'despesa' ? (modo === 'cartao' ? cartoes : contas.concat(cartoes)) : contas;
    const contaSel = base.conta || (modo === 'cartao' ? cartoes[0][0] : contas[0][0]);
    const titulo = { despesa: 'Despesa', receita: 'Receita', transf: 'Transferência' }[tipo];
    const catsHtml = tipo === 'transf' ? '' : campo('Categoria', radios('categoria', catsDe(tipo).filter((c) => c.nome !== 'Cartão' || base.categoria === 'Cartão').map((c) => [c.nome, c.nome, c.icone]), base.categoria || F.CATEGORIAS[tipo][0].nome, 'cats').replace(/<\/div>$/, '<button type="button" class="nova-cat" data-nova-cat><em>＋</em>Nova categoria</button></div>'));
    const contaHtml = tipo === 'transf'
      ? `<p class="rep-resumo"><b>O que é transferência?</b> É mover dinheiro entre os seus bancos ou carteiras (por exemplo, do banco para a carteira). Não é gasto nem ganho: não entra nos relatórios, só muda o saldo de cada um.${contas.length < 2 ? ' <b>Você ainda tem só um banco ou carteira.</b> Cadastre outro em Mais opções → Bancos e carteiras para poder transferir.' : ''}</p><div class="dupla">${campo('Sai de', sele('conta', contas, base.conta))}${campo('Entra em', sele('destino', contas, base.destino || (contas[1] || contas[0])[0]))}</div>`
      : campo(tipo === 'receita' ? 'Receber em' : 'Pagar com', radios('conta', opcContas, contaSel));
    const rotPago = tipo === 'receita' ? 'Já recebi' : tipo === 'transf' ? 'Já foi feita' : 'Já paguei';
    const abas = novo ? `<div class="abas3" role="group" aria-label="Tipo de lançamento">${[['despesa', 'Despesa'], ['receita', 'Receita']].map(([k, t]) => `<button type="button" data-aba="${k}" aria-pressed="${tipo === k}" class="${k}">${t}</button>`).join('')}</div>` : '';
    const extras = tipo === 'transf' ? '' : `<details class="mais-campos"${base.tags && base.tags.length || base.nota || base.ignorar || base.divisao || (base.coment && base.coment.length) ? ' open' : ''}><summary>Mais opções</summary><div class="mais-corpo">
        ${novo ? `${campo('Repetir', radios('rep', [['nao', 'Não repete'], ['parcelado', 'Parcelado'], ['fixo', 'Fixo todo mês']], 'nao'))}<div id="repn" class="rep-bloco" hidden><div id="freq-box">${campo('De quanto em quanto tempo', radios('freq', [['semana', 'Toda semana'], ['quinzena', 'A cada 15 dias'], ['mes', 'Todo mês'], ['ano', 'Todo ano']], 'mes'))}</div>${campo('<span id="n-rot">Quantas vezes no total (contando este)</span>', '<input name="n" type="number" min="2" max="120" value="12" inputmode="numeric">')}<p class="rep-resumo" id="rep-resumo" aria-live="polite"></p></div>` : ''}
        ${tipo === 'despesa' ? troca('boleto', 'É um boleto', !!base.boleto) : ''}
        ${tipo === 'despesa' ? campo('Dividir com (casal, sócios)', `<input name="dividir" maxlength="80" placeholder="Ex.: Ana, Beto ou Ana:40" value="${esc((base.divisao || []).map((x) => (x.pct !== undefined ? `${x.nome}:${x.pct}` : x.nome)).join(', '))}"><small class="mut">Você pagou tudo e eles devolvem a parte deles. Só o nome divide em partes iguais; <b>Ana:40</b> faz a Ana pagar 40%. Veja quem deve em Mais opções → Divisão de despesas.</small>`) : ''}
        ${campo('Etiquetas', `<input name="tags" maxlength="80" placeholder="Ex.: viagem, casal, projeto" value="${esc((base.tags || []).join(', '))}">`)}${troca('ignorar', 'Não contar nos relatórios', !!base.ignorar)}
        ${campo('Nota', `<textarea name="nota" maxlength="300">${esc(base.nota || '')}</textarea>`)}
        ${novo ? troca('modelo', 'Salvar como modelo (lançar de novo com um toque)', false) : `<div class="conversa"><b>Conversa</b>${(base.coment || []).map((c) => `<p class="coment"><b>${esc(c.por || '')}</b> <small class="mut">${esc(c.em || '')}</small><br>${esc(c.texto)}</p>`).join('') || '<p class="mut">Nenhum comentário ainda.</p>'}${campo('Novo comentário', '<input name="coment" maxlength="200" placeholder="Ex.: esse foi o presente da mamãe" autocomplete="off">')}</div>`}</div></details>`;
    abrir((novo ? 'Novo lançamento' : 'Editar ' + titulo.toLowerCase()), `
      ${abas}
      <div class="valor-box ${tipo}"><label for="v">Valor</label><div class="valor-lin"><span aria-hidden="true">R$</span><input id="v" name="valor" inputmode="decimal" required autocomplete="off" placeholder="0,00" value="${val2(base.valor)}"></div></div>
      ${base.serie ? (() => {
        const todos = d.lancs.filter((x) => x.serie === base.serie).sort((a, b) => a.data.localeCompare(b.data)); const aPartir = todos.filter((x) => x.data >= base.data);
        return `<div class="serie-aviso"><b>Este lançamento se repete.</b><p class="serie-res" id="serie-res" aria-live="polite"></p>${linhaTempo(todos, base.id, F.hojeISO())}
          ${campo('Esta conta é', radios('modoSerie', [['fixo', 'Conta fixa (todo mês)'], ['parcelado', 'Compra parcelada (acaba na última parcela)']], base.modoSerie === 'parcelado' ? 'parcelado' : 'fixo'))}
          ${campo('Quantas faltam, contando este', `<input name="restam" type="number" min="1" max="120" inputmode="numeric" value="${aPartir.length}" data-orig="${aPartir.length}"><small class="mut">Mude aqui se a conta termina antes (ou depois) do previsto. As que sobrarem além do número são apagadas.</small>`)}
          ${campo('Aplicar as outras mudanças a', radios('aplicar', [['este', 'Só este'], ['proximos', 'Este e os próximos'], ['todos', 'Todos da série']], 'este'))}</div>`;
      })() : ''}
      ${tipo === 'transf' ? '' : campo('Descrição', `<input name="desc" required maxlength="80" value="${esc(base.desc || '')}" placeholder="Ex.: Mercado, Aluguel, Venda de peças"${S.sugestoes !== false ? ' list="sug-desc" autocomplete="off"' : ''}>${S.sugestoes !== false ? `<datalist id="sug-desc">${[...new Set(d.lancs.filter((x) => x.tipo === tipo && x.desc).sort((a, b) => b.data.localeCompare(a.data)).map((x) => x.desc.replace(/ \(\d+\/\d+\)$/, '')))].slice(0, 40).map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`)}
      <div class="campo"><span>Data</span><div class="data-lin"><input name="data" type="date" required value="${base.data || F.hojeISO()}"></div></div>
      ${F.ehCartao({ conta: contaSel }) && tipo === 'despesa' ? '' : troca('pago', rotPago, novo ? true : !!base.pago)}
      ${tipo === 'despesa' && !F.ehCartao({ conta: contaSel }) ? `${troca('auto', 'Descontado sozinho (folha, débito automático)', !!base.auto)}<small class="mut">Para empréstimo consignado e contas que saem sem você pagar. Fica só para acompanhar: ao chegar o dia, vira pago sozinho.</small>` : ''}
      ${catsHtml}${contaHtml}
      ${extras}
      ${novo ? '<p class="mut">Depois de salvar, abra o lançamento para anexar a foto da nota ou do recibo.</p>' : '<div class="campo anexos-box"><span>Foto da nota ou do recibo</span><div id="anexos-lista" class="anexos" aria-live="polite"><small class="mut">Carregando…</small></div><label class="btn sec mini">Adicionar foto<input id="anexo-arq" type="file" accept="image/*" hidden></label></div>'}
      <div class="botoes rodape-form">${novo ? '' : '<button class="btn perigo" type="button" id="exc">Excluir</button>'}<button class="btn" type="submit">Salvar lançamento</button></div>`,
    (fd) => {
      const valor = F.arred(F.numeroBR(fd.get('valor')));
      if (!(valor > 0)) { aviso('Informe um valor maior que zero.'); $('#v').focus(); return false; }
      const conta = fd.get('conta'); const cartao = F.ehCartao({ conta });
      if (tipo === 'transf' && conta === fd.get('destino')) { aviso('Escolha contas diferentes.'); return false; }
      const reg = tipo === 'transf'
        ? { tipo, desc: 'Transferência', data: fd.get('data'), categoria: 'Transferência', conta, destino: fd.get('destino'), pago: !!fd.get('pago'), boleto: false }
        : { tipo, desc: fd.get('desc').trim(), data: fd.get('data'), categoria: fd.get('categoria'), conta, boleto: !!fd.get('boleto') && !cartao, pago: !cartao && !!fd.get('pago'), nota: (fd.get('nota') || '').trim(), tags: [...new Set(String(fd.get('tags') || '').split(',').map((x) => x.trim().toLowerCase().replace(/^#/, '')).filter(Boolean))].slice(0, 5), ignorar: !!fd.get('ignorar'), auto: tipo === 'despesa' && !!fd.get('auto') };
      const nomes = tipo === 'despesa' ? String(fd.get('dividir') || '').split(',') : [];
      if (novo && fd.get('modelo') && tipo !== 'transf') (d.modelos = d.modelos || []).push({ id: uid(), tipo, desc: reg.desc, valor, categoria: reg.categoria, conta: reg.conta, boleto: reg.boleto });
      if (novo) {
        const rep = fd.get('rep') || 'nao'; const n = rep === 'nao' ? 1 : Math.max(2, Math.min(120, parseInt(fd.get('n'), 10) || 2)); const freq = rep === 'parcelado' ? 'mes' : (fd.get('freq') || 'mes');
        const parte = rep === 'parcelado' ? F.arred(valor / n) : valor; const serie = n > 1 ? uid() : undefined;
        for (let i = 0; i < n; i++) {
          const v = rep === 'parcelado' && i === n - 1 ? F.arred(valor - parte * (n - 1)) : parte;
          d.lancs.push({ ...reg, ...(serie ? { serie, n: i + 1, de: n, modoSerie: rep, freq } : {}), id: uid(), por: String((USER.info && USER.info.nome) || '').split(' ')[0] || undefined, valor: v, divisao: F.dividir(nomes, v), desc: rep === 'parcelado' ? `${reg.desc} (${i + 1}/${n})` : reg.desc, data: dataSerie(reg.data, freq, i), pago: i === 0 ? reg.pago : false });
        }
      } else {
        const alvo = d.lancs.find((x) => x.id === base.id); const cmt = String(fd.get('coment') || '').trim();
        if (cmt && alvo) (alvo.coment = alvo.coment || []).push({ por: String((USER.info && USER.info.nome) || '').split(' ')[0], texto: cmt.slice(0, 200), em: F.hojeISO() });
        const aplicar = base.serie ? (fd.get('aplicar') || 'este') : 'este';
        const afetados = aplicar === 'este' ? [alvo] : d.lancs.filter((x) => x.serie === base.serie && (aplicar === 'todos' || x.data >= base.data));
        const semSufixo = (t) => String(t).replace(/ \(\d+\/\d+\)$/, '');
        const restamOrig = (dlg.querySelector('[name=restam]') || { dataset: {} }).dataset.orig; const restamNovo = base.serie && fd.get('restam') && fd.get('restam') !== restamOrig ? Math.max(1, Math.min(120, parseInt(fd.get('restam'), 10) || 1)) : 0;
        afetados.forEach((x) => { const sufixo = (String(x.desc).match(/ \(\d+\/\d+\)$/) || [''])[0]; const eu = x === alvo; Object.assign(x, { ...reg, valor, desc: semSufixo(reg.desc) + sufixo, data: eu ? reg.data : x.data, pago: eu ? reg.pago : x.pago }); x.divisao = F.dividir(nomes, x.valor, x.divisao); });
        if (restamNovo) ajustarSerie(alvo, restamNovo, semSufixo);
        /* definir até quando vai é dizer que a conta acaba: sem isto a renovação automática das fixas voltava para 12 meses */
        const modoNovo = base.serie ? (restamNovo && fd.get('modoSerie') === (base.modoSerie || 'fixo') ? 'parcelado' : fd.get('modoSerie')) : null;
        if (modoNovo && modoNovo !== (base.modoSerie || 'fixo')) {
          const todos = d.lancs.filter((x) => x.serie === base.serie); todos.forEach((x) => { x.modoSerie = modoNovo; });
          if (modoNovo === 'parcelado') ajustarSerie(alvo, d.lancs.filter((x) => x.serie === base.serie && x.data >= alvo.data).length, semSufixo);
          else todos.forEach((x) => { x.desc = semSufixo(x.desc); });
        }
      }
      V.mes = F.mesDe(reg.data); salvar(); render(); aviso('Lançamento salvo.');
    }, (f) => {
      const lerForm = () => ({ valor: f.valor.value, desc: f.desc ? f.desc.value : '', data: f.data.value, conta: base.conta && base.conta.startsWith('c:') ? base.conta : undefined });
      f.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.aba !== tipo) formLanc(lerForm(), b.dataset.aba); }));
      const nc = $('[data-nova-cat]', f); if (nc) nc.addEventListener('click', () => { const antes = [...f.elements].filter((e) => e.name && e.type !== 'file').map((e) => [e.name, e.value, e.type, e.checked]); formCategoria(tipo, (nome) => { formLanc(base, modo); repor(antes, nome); }); });
      if (!novo) montarAnexos(f, base.id);
      if (f.restam) {
        const res = () => { const n = Math.max(1, Math.min(120, parseInt(f.restam.value, 10) || 1)); const fr = base.freq || 'mes'; const fim = dataSerie(f.data.value || base.data, fr, n - 1); $('#serie-res', f).innerHTML = `Faltam <b>${n}</b> ${n === 1 ? 'vez' : 'vezes'}, contando esta. A última será em <b>${esc(MES_ANO(fim))}</b> (${new Date(fim + 'T12:00:00').toLocaleDateString('pt-BR')}).`; };
        ['restam', 'data'].forEach((k) => f[k].addEventListener('input', res)); res();
      }
      const exc = $('#exc', f); if (exc) exc.onclick = () => { if (base.serie) { excluirSerie(base); return; } excluirLanc(base); dlg.close(); };
      const resumo = () => {
        if (!f.rep) return; const v = f.rep.value; $('#repn', f).hidden = v === 'nao'; if (v === 'nao') return;
        const n = Math.max(2, Math.min(120, parseInt(f.n.value, 10) || 2)); const val = F.numeroBR(f.valor.value) || 0; const fr = v === 'parcelado' ? 'mes' : (f.freq ? f.freq.value : 'mes');
        const fmt = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR'); const ini = f.data.value || F.hojeISO(); const fim = dataSerie(ini, fr, n - 1);
        $('#freq-box', f).hidden = v === 'parcelado'; $('#n-rot', f).textContent = v === 'parcelado' ? 'Número de parcelas' : 'Quantas vezes no total (contando este)';
        $('#rep-resumo', f).textContent = v === 'parcelado' ? `Vai criar ${n} parcelas de ${F.brl(F.arred(val / n))} (total ${F.brl(val)}), ${ROT_FREQ[fr]}, de ${fmt(ini)} até ${fmt(fim)}.` : `Vai criar ${n} lançamentos de ${F.brl(val)}, ${ROT_FREQ[fr]}, de ${fmt(ini)} até ${fmt(fim)}.`;
      };
      f.querySelectorAll('input[name=rep]').forEach((r) => r.addEventListener('change', () => { const v = f.rep.value; if (v === 'fixo' && f.n.value === '2') f.n.value = '12'; if (v === 'parcelado' && f.n.value === '12') f.n.value = '2'; resumo(); }));
      f.querySelectorAll('input[name=freq]').forEach((r) => r.addEventListener('change', resumo));
      ['n', 'valor', 'data'].forEach((k) => f[k] && f[k].addEventListener('input', resumo));
      if (f.boleto && f.pago) f.boleto.addEventListener('change', () => { if (f.boleto.checked) f.pago.checked = false; });
      setTimeout(() => { if (novo) f.valor.focus(); }, 60);
    });
  }

  const EMOJIS = ['🏠', '💡', '💧', '🚰', '🚿', '🌊', '🔥', '🌐', '📶', '📱', '💻', '📺', '🔌', '🧾', '🏦', '🍔', '🍕', '🍽️', '☕', '🍺', '🛒', '🥖', '🍎', '🚗', '🚌', '⛽', '🚲', '✈️', '🚕', '🚇', '🛵', '💊', '🏥', '🦷', '🧴', '💇', '💅', '🏋️', '🧘', '👶', '🐶', '🐱', '🎁', '🧸', '🎓', '📚', '✏️', '🎮', '🎬', '🎵', '🎟️', '🏖️', '🎉', '⚽', '🎨', '💼', '💰', '💳', '📈', '🛠️', '📦', '📣', '🧹', '🧼', '🧺', '🪴', '🌱', '🐷', '🪙', '✂️', '🐟', '🐠', '🦐', '🪸'];
  function formCategoria(tipo, depois) {
    const d = D(); d.cats = d.cats || { despesa: [], receita: [] };
    abrir(`Nova categoria de ${tipo === 'receita' ? 'receita' : 'despesa'}`, `${campo('Nome', '<input name="nome" required maxlength="24" placeholder="Ex.: Pet, Academia, Presentes">')}
      ${campo('Ícone', radios('icone', EMOJIS.map((e) => [e, '', e]), EMOJIS[0], 'emojis'))}
      ${campo('Não achou? Digite ou cole qualquer emoji', '<input name="icone_outro" maxlength="8" placeholder="Ex.: 🌐" autocomplete="off">')}
      ${campo('Cor', radios('cor', CORES.map((x) => [x, '']), CORES[0], 'cores'))}
      <div class="botoes rodape-form"><button class="btn sec" type="button" id="cat-voltar">Voltar</button><button class="btn" type="submit">Salvar categoria</button></div>`,
    (fd) => {
      const nome = fd.get('nome').trim();
      if (!nome) { aviso('Dê um nome para a categoria.'); return false; }
      if (catsDe(tipo).some((c) => c.nome.toLowerCase() === nome.toLowerCase())) { aviso('Você já tem uma categoria com esse nome.'); return false; }
      const outro = String(fd.get('icone_outro') || '').trim(); const icone = outro ? ([...new Intl.Segmenter('pt', { granularity: 'grapheme' }).segment(outro)][0] || { segment: fd.get('icone') }).segment : fd.get('icone');
      d.cats[tipo].push({ nome, icone, cor: fd.get('cor') });
      salvar(); aviso('Categoria criada.');
      if (depois) { depois(nome); return false; }
      render();
    }, (f) => {
      f.querySelectorAll('.cores span').forEach((x) => { x.style.background = x.previousElementSibling.value; });
      $('#cat-voltar', f).onclick = () => { if (depois) depois(null); else dlg.close(); };
    });
  }
  function formCategorias() {
    const d = D(); d.cats = d.cats || { despesa: [], receita: [] };
    const lista = (tipo, t) => `<h3 class="grupo" style="margin-top:6px">${t}</h3>${d.cats[tipo].length ? `<div class="card linhas">${d.cats[tipo].map((c, i) => `<div class="linha"><span class="l-ic" style="background:${c.cor}22">${esc(c.icone)}</span><span class="l-t"><b>${esc(c.nome)}</b></span><button class="link" type="button" data-del-cat="${tipo}|${i}">Excluir</button></div>`).join('')}</div>` : '<p class="mut">Nenhuma criada ainda.</p>'}<button class="btn sec" type="button" data-add-cat="${tipo}">+ Nova categoria de ${t.toLowerCase()}</button>`;
    abrir('Categorias personalizadas', `<p class="mut">As categorias padrão ficam sempre disponíveis. Excluir uma sua não apaga os lançamentos que já usam o nome dela.</p>${lista('despesa', 'Despesas')}${lista('receita', 'Receitas')}`, null, (f) => {
      f.querySelectorAll('[data-del-cat]').forEach((b) => b.addEventListener('click', () => { const [t, i] = b.dataset.delCat.split('|'); d.cats[t].splice(+i, 1); salvar(); formCategorias(); }));
      f.querySelectorAll('[data-add-cat]').forEach((b) => b.addEventListener('click', () => formCategoria(b.dataset.addCat, () => formCategorias())));
    });
  }
  function excluirSerie(base) {
    const d = D();
    abrir('Excluir lançamento que se repete', `<p class="mut">Este lançamento faz parte de uma série (${base.n || '?'} de ${base.de || '?'}). O que você quer excluir?</p><div class="card linhas">${linha({ icone: LI.lixo, titulo: 'Só este', attrs: 'data-ex="este"' })}${linha({ icone: LI.lixo, titulo: 'Este e os próximos', attrs: 'data-ex="proximos"' })}${linha({ icone: LI.lixo, titulo: 'Todos da série', perigo: true, attrs: 'data-ex="todos"' })}</div>`, null, (f) => {
      f.querySelectorAll('[data-ex]').forEach((b) => b.addEventListener('click', () => { const m = b.dataset.ex; soltarAnexos(d.lancs.filter((x) => x.id === base.id || (x.serie === base.serie && (m === 'todos' || (m === 'proximos' && x.data >= base.data))))); d.lancs = d.lancs.filter((x) => !(x.id === base.id || (x.serie === base.serie && (m === 'todos' || (m === 'proximos' && x.data >= base.data))))); salvar(); dlg.close(); render(); aviso('Excluído.'); }));
    });
  }
  /* ao digitar o nome do banco: mostra o ícone reconhecido e já escolhe a cor dele */
  function reconhecerBanco(f, novo) {
      const nomeI = f.elements.nome; const prev = $('#banco-prev', f); let corMexida = !novo; if (!prev) return;
      f.querySelectorAll('input[name=cor]').forEach((r) => r.addEventListener('change', () => { corMexida = true; }));
      const detecta = () => {
        const b = F.bancoVisual(nomeI.value);
        prev.innerHTML = b ? `${seloBanco(nomeI.value, '', 'med')}<span>Reconhecemos o <b>${esc(b.nome)}</b>. O ícone e a cor ficam na plataforma.</span>` : (nomeI.value.trim().length > 1 ? `${seloBanco(nomeI.value, f.querySelector('input[name=cor]:checked') ? f.querySelector('input[name=cor]:checked').value : '', 'med')}<span>Banco não reconhecido: usamos as iniciais.</span>` : '');
        if (b && !corMexida) { const r = [...f.querySelectorAll('input[name=cor]')].find((x) => x.value.toLowerCase() === b.cor.toLowerCase()); if (r) r.checked = true; }
      };
      nomeI.addEventListener('input', detecta); detecta();
  }
  function formCartao(c = {}) {
    const novo = !c.id;
    abrir(novo ? 'Novo cartão' : 'Editar cartão', `${campo('Nome do cartão', `<input name="nome" required maxlength="30" value="${esc(c.nome || '')}" placeholder="Ex.: Nubank, Itaú Empresa">`)}
      <div class="banco-prev" id="banco-prev"></div>
      ${campo('Limite (R$)', `<input name="limite" required inputmode="decimal" value="${val2(c.limite)}" placeholder="0,00">`)}
      ${campo('Limite disponível no banco (opcional)', `<input name="disponivel" inputmode="decimal" value="${!novo && c.limite ? val2(F.disponivel(D().lancs, c)) : ''}" placeholder="Como aparece no app do banco"><small class="mut">Se o número da plataforma não bater com o do banco, copie o do banco aqui.</small>`)}
      <p class="rep-resumo"><b>Para que serve:</b> a plataforma monta a fatura sozinho, avisa quando ela vence e mostra quanto do limite você já usou. A compra no crédito não tira dinheiro da sua conta antes da hora: só sai quando você paga a fatura. <b>Não usa cartão de crédito? Não precisa cadastrar.</b><br><b>Segurança:</b> não pedimos número do cartão, validade nem código de segurança. Só o nome, o limite e os dias da fatura, e tudo fica cifrado.<br>Compras até o <b>dia do fechamento</b> entram na fatura que vence neste mês; as feitas depois vão para a do mês seguinte. Os dois dias estão no app do seu banco, na tela do cartão.</p>
      <div class="dupla">${campo('Dia do fechamento', `<input name="fechamento" type="number" min="1" max="31" required value="${c.fechamento || ''}" placeholder="Ex.: 5"><small class="mut">Dia em que a fatura fecha.</small>`)}${campo('Dia do vencimento', `<input name="vencimento" type="number" min="1" max="31" required value="${c.vencimento || ''}" placeholder="Ex.: 12"><small class="mut">Dia de pagar a fatura.</small>`)}</div>
      ${campo('Final do cartão (opcional)', `<input name="final" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${esc(c.final || '')}" placeholder="4 últimos números"><small class="mut">Ajuda a plataforma a achar o cartão certo nos avisos do banco.</small>`)}
      ${campo('Cor', radios('cor', CORES.map((x) => [x, '']), c.cor || CORES[d_cartoes() % CORES.length], 'cores').replace(/<span>/g, '<span>'))}
      <div class="botoes">${novo ? '' : '<button class="btn perigo" type="button" id="exc">Excluir</button>'}<button class="btn" type="submit">Salvar</button></div>`,
    (fd) => {
      const reg = { nome: fd.get('nome').trim(), limite: F.arred(F.numeroBR(fd.get('limite'))), fechamento: +fd.get('fechamento'), vencimento: +fd.get('vencimento'), cor: fd.get('cor') || c.cor, final: String(fd.get('final') || '').replace(/\D/g, '').slice(0, 4) };
      if (!(reg.limite >= 0)) { aviso('Limite inválido.'); return false; }
      const banco = F.bancoVisual(reg.nome); if (banco) reg.cor = banco.cor;
      /* só recalcula o ajuste se a pessoa mexeu no disponível (mudar o limite não pode ser anulado pelo valor antigo do campo) */
      const campoDisp = dlg.querySelector('[name=disponivel]'); const disp = String(fd.get('disponivel') || '').trim();
      if (disp !== campoDisp.defaultValue.trim()) reg.ajuste = disp ? F.arred(F.numeroBR(disp) - (reg.limite - (novo ? 0 : F.limiteUsado(D().lancs, c.id)))) : 0;
      if (novo) { const n = { id: uid(), ...reg }; D().cartoes.push(n); V.cartao = n.id; V.fmes = null; } else Object.assign(D().cartoes.find((x) => x.id === c.id), reg);
      salvar(); render(); aviso('Cartão salvo.');
    }, (f) => {
      f.querySelectorAll('.cores span').forEach((s) => { s.style.background = s.previousElementSibling.value; });
      reconhecerBanco(f, novo);
      const exc = $('#exc', f); if (exc) exc.onclick = async () => { if (!(await confirmar('Excluir este cartão?', 'O cartão e todas as compras dele serão apagados. Não dá para desfazer.', 'Excluir'))) return; const d = D(); soltarAnexos(d.lancs.filter((l) => l.conta === 'c:' + c.id)); d.cartoes = d.cartoes.filter((x) => x.id !== c.id); d.lancs = d.lancs.filter((l) => l.conta !== 'c:' + c.id); V.cartao = null; salvar(); dlg.close(); render(); aviso('Cartão excluído.'); };
    });
  }
  const d_cartoes = () => D().cartoes.length;

  function formConta(c = {}) {
    const novo = !c.id;
    abrir(novo ? 'Novo banco ou carteira' : 'Editar banco ou carteira', `${campo('Nome', `<input name="nome" required maxlength="30" value="${esc(c.nome || '')}" placeholder="Ex.: Mercado Pago, Nubank, Itaú, Caixa da loja"><div class="banco-prev" id="banco-prev" aria-live="polite"></div>`)}
      ${campo('Tipo', radios('tipoConta', [['corrente', 'Conta corrente', '🏦'], ['poupanca', 'Poupança', '🐷'], ['carteira', 'Carteira', '👛'], ['vale', 'Vale-refeição', '🍽️'], ['investimento', 'Investimentos', '📈']], c.tipo || 'corrente'))}
      ${novo ? campo('Saldo inicial (R$)', '<input name="saldo" inputmode="decimal" value="0">') : campo('Saldo atual (R$)', `<input name="saldo" inputmode="decimal" value="${val2(F.saldoConta(D().lancs, c))}"><small class="mut">Se não bater com o do banco, corrija aqui. Criamos um ajuste que não entra nos relatórios.</small>`)}
      ${campo('Cor', radios('cor', CORES.map((x) => [x, '']), c.cor || CORES[D().contas.length % CORES.length], 'cores'))}
      ${troca('soma', 'Somar no saldo geral', !c.fora)}
      <div class="botoes">${novo || D().contas.length < 2 ? '' : '<button class="btn perigo" type="button" id="exc">Excluir</button>'}<button class="btn" type="submit">Salvar</button></div>`,
    (fd) => {
      const reg = { nome: fd.get('nome').trim(), cor: F.corSegura(fd.get('cor') || c.cor, CORES[0]), fora: !fd.get('soma'), tipo: fd.get('tipoConta') || 'corrente' }; /* banco com cor da marca (ex.: amarelo do Mercado Pago) não tem bolinha na lista: sem isto salvava cor vazia e a tela quebrava */
      const valorSaldo = F.arred(F.numeroBR(fd.get('saldo') || '0'));
      if (novo) D().contas.push({ id: uid(), saldoInicial: valorSaldo, ...reg });
      else {
        const alvo = D().contas.find((x) => x.id === c.id); const diff = F.arred(valorSaldo - F.saldoConta(D().lancs, alvo));
        Object.assign(alvo, reg);
        if (diff !== 0) D().lancs.push({ id: uid(), tipo: diff > 0 ? 'receita' : 'despesa', desc: 'Ajuste de saldo', valor: Math.abs(diff), data: F.hojeISO(), categoria: 'Ajuste de saldo', conta: alvo.id, pago: true, ignorar: true, boleto: false });
      }
      salvar(); render(); aviso('Conta salva.');
    }, (f) => {
      f.querySelectorAll('.cores span').forEach((s) => { s.style.background = s.previousElementSibling.value; });
      reconhecerBanco(f, novo);
      const exc = $('#exc', f); if (exc) exc.onclick = async () => { if (!(await confirmar('Excluir este banco ou carteira?', 'Os lançamentos dele também serão apagados. Não dá para desfazer.', 'Excluir'))) return; const d = D(); soltarAnexos(d.lancs.filter((l) => l.conta === c.id || l.destino === c.id)); d.contas = d.contas.filter((x) => x.id !== c.id); d.lancs = d.lancs.filter((l) => l.conta !== c.id && l.destino !== c.id); salvar(); dlg.close(); render(); aviso('Conta excluída.'); };
    });
  }

  function pagarFaturaRapido() {
    const d = D(); const abertas = F.faturas(d.lancs, d.cartoes).filter((f) => !f.paga && f.aberto > 0);
    if (!abertas.length) { aviso('Nenhuma fatura em aberto. 🎉'); return; }
    if (abertas.length === 1) { formPagarFatura(`${abertas[0].cartaoId}|${abertas[0].mes}`); return; }
    abrir('Qual fatura você quer pagar?', `<div class="card linhas">${abertas.map((f) => linha({ icone: '<span class="bolinha" style="background:#2D4BFF"></span>', titulo: esc(f.cartao), desc: `Vence ${DATA_CURTA(f.vencimento)}`, fim: `<span class="num">${m(f.aberto)}</span>`, attrs: `data-fat="${f.cartaoId}|${f.mes}"` })).join('')}</div>`, null, (fm) => {
      fm.querySelectorAll('[data-fat]').forEach((b) => b.addEventListener('click', () => formPagarFatura(b.dataset.fat)));
    });
  }
  function formPagarFatura(id) {
    const d = D(); const [cid, mes] = id.split('|'); const c = d.cartoes.find((x) => x.id === cid);
    const f = F.faturas(d.lancs, d.cartoes).find((x) => x.cartaoId === cid && x.mes === mes); if (!f) return;
    abrir('Pagar fatura', `<div class="card"><small>${esc(c.nome)} · ${esc(MES_CURTO(mes))}/${mes.slice(0, 4)}</small><b class="num" style="font-size:28px;display:block">${F.brl(f.aberto)}</b></div>
      ${campo('Pagar com a conta', radios('conta', d.contas.map((x) => [x.id, x.nome]), d.contas[0].id))}
      <button class="btn" type="submit">Confirmar pagamento</button>`,
    (fd) => {
      f.itens.forEach((l) => { l.pago = true; });
      d.lancs.push({ id: uid(), tipo: 'despesa', desc: `Fatura ${c.nome} ${mes.slice(5)}/${mes.slice(0, 4)}`, valor: f.aberto, data: F.hojeISO(), categoria: 'Cartão', conta: fd.get('conta'), pago: true, ignorar: true, boleto: false });
      salvar(); render(); aviso('Fatura paga. O valor saiu da conta escolhida.');
    });
  }

  /* "já paguei por fora": dá baixa (ou desfaz) sem tirar dinheiro de nenhuma conta; ao desfazer, sai também o pagamento registrado */
  function marcarFatura(id, paga) {
    const d = D(); const [cid, mes] = id.split('|'); const c = d.cartoes.find((x) => x.id === cid);
    const f = F.faturas(d.lancs, d.cartoes).find((x) => x.cartaoId === cid && x.mes === mes); if (!f || !c) return;
    f.itens.forEach((l) => { l.pago = paga; });
    if (!paga) { const nome = `Fatura ${c.nome} ${mes.slice(5)}/${mes.slice(0, 4)}`; d.lancs = d.lancs.filter((x) => !(x.desc === nome && x.categoria === 'Cartão')); }
    salvar(); render(); aviso(paga ? 'Fatura marcada como paga. Nenhum saldo foi alterado.' : 'Fatura voltou a ficar em aberto.', 'ok');
  }

  /* para refazer uma importação que saiu errada: tira as compras desta fatura e o pagamento dela (as parcelas dos outros meses ficam) */
  function apagarFatura(id) {
    const d = D(); const [cid, mes] = id.split('|'); const c = d.cartoes.find((x) => x.id === cid);
    const f = F.faturas(d.lancs, d.cartoes).find((x) => x.cartaoId === cid && x.mes === mes); if (!f || !c) return;
    const series = new Set(f.itens.map((x) => x.serie).filter(Boolean));
    abrir('Apagar as compras desta fatura?', `<p>${f.itens.length} ${f.itens.length === 1 ? 'compra' : 'compras'} de ${esc(c.nome)} (${F.brl(f.total)}) e o pagamento desta fatura serão apagados${series.size ? ', junto com as parcelas futuras dessas compras' : ''}. Não dá para desfazer.</p><div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn" type="submit">Apagar</button></div>`,
    () => {
      const ids = new Set(f.itens.map((x) => x.id)); const desde = f.itens.map((x) => x.data).sort()[0]; const nome = `Fatura ${c.nome} ${mes.slice(5)}/${mes.slice(0, 4)}`;
      const fora = d.lancs.filter((x) => ids.has(x.id) || (series.has(x.serie) && x.data >= desde) || (x.desc === nome && x.categoria === 'Cartão'));
      soltarAnexos(fora); d.lancs = d.lancs.filter((x) => !fora.includes(x)); salvar(); render(); aviso('Compras apagadas. Pode importar a fatura de novo.');
    });
  }
  function formOrc(cat) {
    const d = D(); const lista = catsDe('despesa').filter((c) => c.nome !== 'Cartão');
    abrir('Limite por categoria', `${campo('Categoria', radios('categoria', lista.map((c) => [c.nome, c.nome, c.icone]), cat || lista[0].nome, 'cats'))}
      ${campo('Limite mensal (R$)', `<input name="limite" required inputmode="decimal" value="${val2(cat ? d.orcamentos[cat] : '')}" placeholder="0,00">`)}
      <div class="botoes">${cat ? '<button class="btn perigo" type="button" id="exc">Remover</button>' : ''}<button class="btn" type="submit">Salvar</button></div>`,
    (fd) => { const v = F.arred(F.numeroBR(fd.get('limite'))); if (!(v > 0)) { aviso('Informe um limite maior que zero.'); return false; } d.orcamentos[fd.get('categoria')] = v; salvar(); render(); aviso('Limite salvo.'); },
    (f) => { const exc = $('#exc', f); if (exc) exc.onclick = () => { delete d.orcamentos[cat]; salvar(); dlg.close(); render(); }; });
  }

  function formObj(o = {}) {
    const d = D(); const novo = !o.id;
    abrir(novo ? 'Novo objetivo' : 'Editar objetivo', `${campo('Nome', `<input name="nome" required maxlength="40" value="${esc(o.nome || '')}" placeholder="Ex.: Viagem, Reserva de emergência">`)}
      <div class="dupla">${campo('Quanto precisa (R$)', `<input name="meta" required inputmode="decimal" value="${val2(o.meta)}">`)}${campo('Já guardado (R$)', `<input name="guardado" inputmode="decimal" value="${val2(o.guardado || 0)}">`)}</div>
      ${campo('Prazo (opcional)', `<input name="prazo" type="month" value="${esc(o.prazo || '')}">`)}
      ${campo('Quanto guardar por mês (opcional)', `<input name="mensal" inputmode="decimal" value="${val2(o.mensal)}" placeholder="Em branco: a plataforma sugere pelo prazo"><small class="mut">Você acompanha, mês a mês, se está no caminho.</small>`)}
      <div class="botoes">${novo ? '' : '<button class="btn perigo" type="button" id="exc">Excluir</button>'}<button class="btn" type="submit">Salvar</button></div>`,
    (fd) => {
      const reg = { nome: fd.get('nome').trim(), meta: F.arred(F.numeroBR(fd.get('meta'))), guardado: F.arred(F.numeroBR(fd.get('guardado') || '0')), prazo: fd.get('prazo') || '', mensal: F.arred(F.numeroBR(fd.get('mensal') || '0')) || 0 };
      if (!(reg.meta > 0)) { aviso('Informe quanto precisa guardar.'); return false; }
      if (novo) d.objetivos.push({ id: uid(), ...reg }); else Object.assign(d.objetivos.find((x) => x.id === o.id), reg);
      salvar(); render(); aviso('Objetivo salvo.');
    }, (f) => { const exc = $('#exc', f); if (exc) exc.onclick = () => { d.objetivos = d.objetivos.filter((x) => x.id !== o.id); salvar(); dlg.close(); render(); }; });
  }
  /* ---------- patrimônio e investimentos (você informa os valores; o app não busca cotação) ---------- */
  const COR_CLASSE = { rf: '#2D4BFF', tesouro: '#8A3DFF', acoes: '#0A7656', fiis: '#C04DFF', cripto: '#F59E0B', outros: '#94A3B8' };
  const AVISO_INVEST = 'O Lepvi Finanças organiza e acompanha o que você informa. Não é corretora, não vende investimentos e não recomenda onde investir. Os valores são os que você digita; rentabilidade passada não garante resultado futuro.';
  const sinal = (v) => `${v >= 0 ? '+' : '−'}${m(Math.abs(v))}`;
  function fotoPatrimonio() { // uma foto por mês para a linha de evolução; só grava quando o valor muda
    if (!USER.logado || leitura()) return;
    const d = D(); const mes = F.mesDe(F.hojeISO()); const liquido = F.patrimonio(d).liquido; const h = d.patrimonioHist || [];
    const atual = h.find((x) => x.mes === mes);
    if ((atual && Math.abs(atual.valor - liquido) < 0.005) || (!atual && !d.ativos.length && !liquido)) return;
    d.patrimonioHist = F.registrarPatrimonio(h, mes, liquido); salvar();
  }
  function linhaEvolucao(h) {
    if (h.length < 2) return '<p class="mut pat-dica">A linha de evolução aparece quando houver dois meses de uso.</p>';
    const vs = h.map((x) => x.valor); const mn = Math.min(...vs); const mx = Math.max(...vs); const W = 300; const H = 60;
    const pts = h.map((x, i) => `${(i / (h.length - 1) * W).toFixed(1)},${(H - 6 - (mx === mn ? 0.5 : (x.valor - mn) / (mx - mn)) * (H - 12)).toFixed(1)}`).join(' ');
    return `<svg class="pat-linha" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do patrimônio mês a mês" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg><p class="mut pat-dica">${esc(NOME_MES(h[0].mes))} a ${esc(NOME_MES(h[h.length - 1].mes))}</p>`;
  }
  function telaPatrimonio() {
    const d = D(); fotoPatrimonio();
    const p = F.patrimonio(d); const c = p.carteira; const rs = F.reservaPlano(d.lancs, d.contas, d.ativos); const r0 = F.resumoMes(d.lancs, V.mes);
    const topo = `<section class="card pat-topo"><small>Patrimônio líquido</small><b class="grande num">${m(p.liquido)}</b>
      <div class="pat-trio"><span><small>Em conta</small><b class="num">${m(p.emConta)}</b></span><span><small>Investido</small><b class="num">${m(p.investido)}</b></span><span><small>Devo em parcelas</small><b class="num">${m(p.deve)}</b></span></div>
      ${linhaEvolucao(d.patrimonioHist || [])}
      ${r0.saldo > 0 ? `<p class="pat-sobra">Neste mês sobraram <b class="num">${m(r0.saldo)}</b>. Se quiser, vire isso em aporte.</p>` : ''}</section>`;
    const reserva = `<section class="card"><div class="sec-h"><h2 class="secao">🛟 Reserva de emergência</h2><b class="num">${rs.pct}%</b></div>${rs.semHistorico
      ? '<p class="mut">Para calcular a reserva ideal, a plataforma usa a média dos seus gastos. Lance as despesas de um mês e ela aparece aqui.</p>'
      : `<p class="mut">A meta é cobrir 6 meses dos seus gastos: <b class="num">${m(rs.meta)}</b> (média de ${m(rs.media)} por mês). Você tem <b class="num">${m(rs.guardado)}</b>, o que dá <b>${String(rs.meses).replace('.', ',')} ${rs.meses === 1 ? 'mês' : 'meses'}</b>.</p><div class="barra ${rs.pct >= 100 ? 'ok' : ''}" style="margin-top:8px"><i style="width:${rs.pct}%"></i></div>${rs.falta > 0 ? `<p class="mut" style="margin-top:8px">Faltam <b class="num">${m(rs.falta)}</b>.</p>` : '<p class="mut" style="margin-top:8px">Reserva completa. 🎉</p>'}`}
      <p class="mut pat-dica">Conta o dinheiro em conta e os investimentos marcados como "para a reserva".</p></section>`;
    const lista = c.itens.length ? `<section class="card"><div class="sec-h"><h2 class="secao">Seus investimentos</h2><b class="num">${m(c.atual)}</b></div>
      <p class="mut">Aplicado ${m(c.aplicado)} · ${c.ganho >= 0 ? 'ganho' : 'perda'} de <b class="${c.ganho >= 0 ? 'verde' : 'verm'} num">${sinal(c.ganho)}</b>${c.pct !== null ? ` (${String(c.pct).replace('.', ',')}%)` : ''}</p>
      <div class="aloc" role="img" aria-label="Distribuição: ${esc(c.grupos.map((g) => `${g.nome} ${g.pct}%`).join(', '))}">${c.grupos.map((g) => `<i style="width:${g.pct}%;background:${COR_CLASSE[g.classe]}"></i>`).join('')}</div>
      <ul class="aloc-leg">${c.grupos.map((g) => `<li><span class="bola" style="background:${COR_CLASSE[g.classe]}"></span>${g.icone} ${esc(g.nome)} <b>${g.pct}%</b></li>`).join('')}</ul>
      <ul class="lista pat-ativos">${c.itens.map((x) => `<li class="pat-ativo"><div class="pat-ativo-t"><b>${esc(x.nome)}</b>${x.reserva ? ' <small class="selinho">reserva</small>' : ''}<small class="mut">${esc((F.CLASSES.find((k) => k[0] === x.classe) || F.CLASSES[5])[1])}${x.precoMedio ? ` · preço médio ${m(x.precoMedio)}` : ''}</small></div>
        <div class="pat-ativo-v"><b class="num">${m(x.atual)}</b><small class="${x.ganho >= 0 ? 'verde' : 'verm'} num">${sinal(x.ganho)}${x.pct !== null ? ` (${String(x.pct).replace('.', ',')}%)` : ''}</small></div>
        <div class="botoes"><button class="btn mini" type="button" data-acao="aporte-ativo" data-id="${esc(x.id)}">Aportar ou resgatar</button><button class="btn mini sec" type="button" data-acao="valor-ativo" data-id="${esc(x.id)}">Atualizar valor</button><button class="btn mini sec" type="button" data-acao="editar-ativo" data-id="${esc(x.id)}" aria-label="Editar ${esc(x.nome)}">✏️</button></div></li>`).join('')}</ul></section>`
      : `<section class="card vazio"><span class="emoji" aria-hidden="true">🌱</span><h2 class="secao">Comece pelo que você já tem</h2><p class="mut">${p.emConta || d.lancs.length ? 'Você já controla as contas do mês. Agora cadastre onde o dinheiro guardado está (caixinha, Tesouro, ações...) e veja o patrimônio completo.' : 'Cadastre onde o seu dinheiro guardado está (caixinha, Tesouro, ações...) para ver o patrimônio completo.'}</p><button class="btn" type="button" data-acao="novo-ativo">Cadastrar o primeiro investimento</button></section>`;
    const ap = F.aportesPorMes(d.ativos); const apMax = Math.max(1, ...ap.map((x) => Math.abs(x.valor)));
    const aportes = c.itens.length ? `<section class="card"><h2 class="secao">Aportes por mês</h2><ul class="lista pat-aportes">${ap.map((x) => `<li><span>${esc(NOME_MES(x.mes).split(' ')[0])}</span><div class="barra ${x.valor < 0 ? 'alerta' : ''}"><i style="width:${Math.round(Math.abs(x.valor) / apMax * 100)}%"></i></div><b class="num">${x.valor < 0 ? '−' : ''}${m(Math.abs(x.valor))}</b></li>`).join('')}</ul></section>` : '';
    const metas = `<section class="card"><div class="sec-h"><h2 class="secao">🎯 Metas</h2><button class="link" type="button" data-acao="plano" data-v="obj">Ver todas ›</button></div>${d.objetivos.length ? `<ul class="lista">${d.objetivos.slice(0, 4).map((o) => { const pc = o.meta ? Math.min(100, Math.floor((o.guardado / o.meta) * 100)) : 0; return `<li class="pat-meta"><span>${esc(o.nome)}<small class="mut num"> ${m(o.guardado)} de ${m(o.meta)}</small></span><b class="num">${pc}%</b><div class="barra"><i style="width:${pc}%"></i></div></li>`; }).join('')}</ul>` : '<p class="mut">Crie uma meta (viagem, entrada de um imóvel, reserva) e acompanhe quanto já guardou.</p>'}<div class="botoes" style="margin-top:10px"><button class="btn mini sec" type="button" data-acao="novo-obj">+ Nova meta</button></div></section>`;
    const acoes = `<section class="card"><div class="botoes"><button class="btn mini" type="button" data-acao="novo-ativo">+ Novo investimento</button><button class="btn mini sec" type="button" data-acao="ativos-csv"${c.itens.length ? '' : ' disabled'}>Exportar CSV</button><label class="btn mini sec" style="cursor:pointer">Importar CSV<input id="arq-ativos" type="file" accept=".csv,text/csv" hidden></label></div><p class="mut pat-dica">No CSV: nome, classe, valor aplicado, valor atual, quantidade e se conta para a reserva. Uma planilha sua serve, é só seguir essas colunas.</p></section>`;
    return `${topo}${reserva}${lista}${aportes}${metas}${acoes}<p class="mut pat-aviso">${esc(AVISO_INVEST)}</p>`;
  }
  const opcoesClasse = (sel) => F.CLASSES.map(([id, nome, ic]) => `<option value="${id}" ${id === sel ? 'selected' : ''}>${ic} ${esc(nome)}</option>`).join('');
  function formAtivo(a) {
    const d = D(); const novo = !a;
    if (novo && d.ativos.length >= 300) { aviso('Limite de 300 investimentos.'); return; }
    const x = a || {};
    abrir(novo ? 'Novo investimento' : 'Editar investimento', `${campo('Nome', `<input name="nome" required maxlength="60" value="${esc(x.nome || '')}" placeholder="Ex.: Caixinha do banco, Tesouro Selic, ITSA4">`)}
      ${campo('Tipo', `<select name="classe">${opcoesClasse(x.classe || 'rf')}</select>`)}
      ${novo ? `<div class="dupla">${campo('Quanto você já aplicou (R$)', '<input name="aplicado" required inputmode="decimal" placeholder="0,00">')}${campo('Quanto vale hoje (R$)', '<input name="atual" inputmode="decimal" placeholder="Em branco: igual ao aplicado">')}</div>` : ''}
      ${campo('Quantidade (opcional)', `<input name="qtd" inputmode="decimal" value="${val2(x.qtd || '')}" placeholder="Cotas ou ações, para calcular o preço médio">`)}
      ${troca('reserva', 'Conta como reserva de emergência', x.reserva)}<p class="mut">Marque se dá para resgatar rápido, sem perder valor.</p>
      <div class="botoes">${novo ? '' : '<button class="btn perigo" type="button" id="exc">Excluir</button>'}<button class="btn" type="submit">Salvar</button></div>`,
    (fd) => {
      const nome = fd.get('nome').trim(); const classe = F.CLASSES.some((k) => k[0] === fd.get('classe')) ? fd.get('classe') : 'outros';
      const q = fd.get('qtd') ? F.numeroBR(fd.get('qtd')) : 0; if (fd.get('qtd') && !(q >= 0)) { aviso('Quantidade inválida.'); return false; }
      if (!nome) { aviso('Dê um nome ao investimento.'); return false; }
      if (novo) {
        const ap = F.arred(F.numeroBR(fd.get('aplicado'))); const at = fd.get('atual') ? F.arred(F.numeroBR(fd.get('atual'))) : ap;
        if (!(ap >= 0) || !(at >= 0)) { aviso('Informe valores válidos.'); return false; }
        d.ativos.push({ id: uid(), nome, classe, atual: at, qtd: q || 0, reserva: !!fd.get('reserva'), aportes: ap > 0 ? [{ data: F.hojeISO(), valor: ap }] : [], atualizadoEm: F.hojeISO() });
      } else Object.assign(d.ativos.find((k) => k.id === a.id), { nome, classe, qtd: q || 0, reserva: !!fd.get('reserva') });
      salvar(); render(); aviso('Investimento salvo.');
    }, (f) => { const exc = $('#exc', f); if (exc) exc.onclick = () => { if (!window.confirm('Excluir este investimento? Os aportes dele também saem da lista.')) return; d.ativos = d.ativos.filter((k) => k.id !== a.id); salvar(); dlg.close(); render(); }; });
  }
  function formAporteAtivo(a) {
    abrir('Aportar ou resgatar', `<p class="mut">${esc(a.nome)}: hoje vale ${F.brl(a.atual)}.</p>${radios('mov', [['aporte', 'Aporte (coloquei dinheiro)', '➕'], ['resgate', 'Resgate (tirei dinheiro)', '➖']], 'aporte')}
      ${campo('Valor (R$)', '<input name="v" inputmode="decimal" required placeholder="0,00">')}${campo('Data', `<input name="data" type="date" value="${F.hojeISO()}" max="${F.hojeISO()}">`)}
      <p class="mut">O valor de hoje sobe ou desce junto. Se o investimento rendeu, use depois "Atualizar valor".</p><button class="btn" type="submit">Salvar</button>`,
    (fd) => {
      const v = F.arred(F.numeroBR(fd.get('v'))); if (!(v > 0)) { aviso('Informe um valor.'); return false; }
      const sai = fd.get('mov') === 'resgate'; if (sai && v > F.arred(a.atual) + 0.004) { aviso('O resgate é maior do que o valor de hoje.'); return false; }
      (a.aportes = a.aportes || []).push({ data: fd.get('data') || F.hojeISO(), valor: sai ? -v : v }); a.atual = F.arred(Math.max(0, a.atual + (sai ? -v : v))); a.atualizadoEm = F.hojeISO();
      salvar(); render(); aviso(sai ? 'Resgate anotado.' : 'Aporte anotado. 🌱');
    });
  }
  function formValorAtivo(a) {
    abrir('Atualizar valor', `<p class="mut">${esc(a.nome)}: veja o valor no app ou no extrato de onde o dinheiro está e digite aqui.${a.atualizadoEm ? ` Última atualização: ${esc(new Date(a.atualizadoEm + 'T12:00:00').toLocaleDateString('pt-BR'))}.` : ''}</p>${campo('Quanto vale hoje (R$)', `<input name="v" inputmode="decimal" required value="${val2(a.atual)}">`)}<button class="btn" type="submit">Salvar</button>`,
    (fd) => { const v = F.arred(F.numeroBR(fd.get('v'))); if (!(v >= 0)) { aviso('Informe um valor.'); return false; } a.atual = v; a.atualizadoEm = F.hojeISO(); salvar(); render(); aviso('Valor atualizado.'); });
  }
  function importarAtivos(texto) {
    const d = D(); const l = F.lerCSVAtivos(texto);
    if (l.formatoInvalido) { aviso('Não reconheci as colunas. Use: nome, classe, valor aplicado, valor atual.'); return; }
    if (!l.ativos.length) { aviso(l.ignoradas ? 'Nenhuma linha válida no arquivo.' : 'O arquivo está vazio.'); return; }
    if (d.ativos.length + l.ativos.length > 300) { aviso('O limite é de 300 investimentos.'); return; }
    let novos = 0; let atualizados = 0;
    l.ativos.slice(0, 300).forEach((x) => {
      const ex = d.ativos.find((k) => k.nome.toLowerCase() === x.nome.toLowerCase() && k.classe === x.classe);
      if (ex) { const dif = F.arred(x.aplicado - F.resumoAtivo(ex).aplicado); if (dif) (ex.aportes = ex.aportes || []).push({ data: F.hojeISO(), valor: dif }); ex.atual = x.atual; ex.atualizadoEm = F.hojeISO(); if (x.qtd) ex.qtd = x.qtd; ex.reserva = x.reserva; atualizados += 1; }
      else { d.ativos.push({ id: uid(), nome: x.nome, classe: x.classe, atual: x.atual, qtd: x.qtd, reserva: x.reserva, aportes: x.aplicado > 0 ? [{ data: F.hojeISO(), valor: x.aplicado }] : [], atualizadoEm: F.hojeISO() }); novos += 1; }
    });
    salvar(); render(); aviso(`${novos} novo(s), ${atualizados} atualizado(s)${l.ignoradas ? `, ${l.ignoradas} linha(s) ignorada(s)` : ''}.`);
  }

  function formAporte(o) {
    abrir('Guardar dinheiro', `<p class="mut">${esc(o.nome)}: ${F.brl(o.guardado)} de ${F.brl(o.meta)}</p>${campo('Quanto guardar agora (R$)', '<input name="v" inputmode="decimal" required placeholder="0,00">')}<button class="btn" type="submit">Guardar</button>`,
      (fd) => { const v = F.arred(F.numeroBR(fd.get('v'))); if (!(v > 0)) { aviso('Informe um valor.'); return false; } o.guardado = F.arred(o.guardado + v); (o.aportes = o.aportes || []).push({ data: F.hojeISO(), valor: v }); salvar(); render(); aviso(o.guardado >= o.meta ? 'Objetivo alcançado! 🎉' : 'Valor guardado.'); });
  }

  /* ---------- notificações dentro do app e configurações ---------- */
  function alertasApp() {
    const d = D(); const hoje = F.hojeISO(); const lista = [];
    F.aPagar(d.lancs, d.cartoes).filter((i) => i.atrasado || i.dias <= 3).slice(0, 8).forEach((i) => lista.push({ ic: i.atrasado ? '⚠️' : i.dias === 0 ? '⏰' : '🔔', t: `${esc(i.titulo)}: ${m(i.valor)} ${i.atrasado ? `venceu há ${-i.dias} ${i.dias === -1 ? 'dia' : 'dias'}` : i.dias === 0 ? 'vence hoje' : `vence em ${i.dias} ${i.dias === 1 ? 'dia' : 'dias'}`}`, a: 'ir-pagar' }));
    F.orcamentoMes(d.lancs, d.orcamentos, F.mesDe(hoje)).filter((o) => o.pct >= 80).forEach((o) => lista.push({ ic: '🎯', t: `Orçamento de ${esc(o.categoria)}: ${Math.round(o.pct)}% do limite do mês`, a: 'plano-orc' }));
    F.gastosAnormais(d.lancs, F.mesDe(hoje)).slice(0, 2).forEach((x) => lista.push({ ic: '📈', t: `${esc(x.categoria)} está ${String(x.vezes).replace('.', ',')}x acima da sua média`, a: 'ir-rel' }));
    const neg = F.projecaoSaldo(d.lancs, d.contas, d.cartoes, hoje, 3).find((x) => x.saldoFim < 0); if (neg) lista.push({ ic: '⚠️', t: `O saldo previsto fica negativo em ${esc(nomeMes(neg.mes))}`, a: 'projecao' });
    const rc = F.aReceber(d.lancs, hoje); if (rc.atrasado > 0) lista.push({ ic: '💰', t: `${m(rc.atrasado)} a receber em atraso`, a: 'receber' });
    if (V.rev && V.rev.length) lista.push({ ic: '🧾', t: `${V.rev.length} compra(s) do banco para revisar`, a: 'revisar' });
    return lista.filter((x) => !(S.dispensados || []).includes(x.t));
  }
  function formNotif() {
    const l = alertasApp(); const u = USER.info;
    abrir('Notificações', `${u.avisos ? '' : '<div class="card"><b>Os avisos por e-mail estão desligados.</b><p class="mut">Ligue para receber de manhã o que vence hoje, em breve ou já venceu.</p><button class="btn" type="button" data-liga>Ligar avisos por e-mail</button></div>'}
      ${l.length ? `<div class="botoes"><button class="btn sec" type="button" data-limpar>Limpar notificações</button></div><ul class="lista">${l.map((x, i) => `<li><button class="item" type="button" data-n="${i}"><span class="ic" aria-hidden="true">${x.ic}</span><span class="txt"><strong>${x.t}</strong></span><span aria-hidden="true">›</span></button></li>`).join('')}</ul>` : '<div class="card vazio"><span class="vazio-ic" aria-hidden="true">🔔</span><h2 class="secao">Nenhum aviso por enquanto :)</h2><p class="mut">Quando uma conta estiver perto de vencer ou um limite estourar, ele aparece aqui.</p></div>'}`, null, (f) => {
      f.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => { const a = l[+b.dataset.n].a; dlg.close(); ({ 'ir-pagar': () => { V.sub = 'apagar'; ir('lancs'); }, 'plano-orc': () => { V.plano = 'orc'; ir('planejar'); }, 'ir-rel': () => { V.plano = 'rel'; ir('planejar'); }, projecao: () => formProjecao(), receber: () => formReceber(), revisar: () => formRevisar() })[a](); }));
      const lp = f.querySelector('[data-limpar]'); if (lp) lp.addEventListener('click', () => { S.dispensados = [...(S.dispensados || []), ...l.map((x) => x.t)]; salvar(); atualizarSino(); formNotif(); aviso('Notificações limpas.', 'ok'); });
      const lg = f.querySelector('[data-liga]'); if (lg) lg.addEventListener('click', async () => { try { const r = await api('preferencias', { avisos: true }); USER.info = r.usuario; dlg.close(); render(); aviso('Avisos por e-mail ligados.'); } catch (e) { aviso(e.message); } });
    });
  }
  function atualizarSino() { const b = $('.sino-n'); if (!b) return; const n = USER.logado ? alertasApp().length : 0; b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }
  function formConfig() {
    abrir('Configurações', `<section><h3 class="grupo">Ordem dos lançamentos</h3>${radios('ordem', [['desc', 'Do mais recente para o mais antigo'], ['asc', 'Do mais antigo para o mais recente']], S.ordem === 'asc' ? 'asc' : 'desc')}</section>
      ${troca('saldoDiario', 'Mostrar o saldo de cada dia na lista de lançamentos', !!S.saldoDiario)}${troca('sugestoes', 'Sugestões ao digitar a descrição', S.sugestoes !== false)}
      <div class="card linhas">${linha({ icone: LI.texto, titulo: 'Cores, tamanho do texto e contraste', attrs: 'data-cf="acess"' })}${linha({ icone: LI.chave, titulo: 'Bloqueio com PIN', desc: PIN.ativo() ? 'Ligado neste aparelho' : 'Desligado', attrs: 'data-cf="pin"' })}${linha({ icone: LI.bell, titulo: 'Avisos por e-mail', desc: 'Em Meu perfil → Preferências', attrs: 'data-cf="perfil"' })}</div>`, null, (f) => {
      f.addEventListener('change', () => { S.ordem = f.ordem.value; S.saldoDiario = f.saldoDiario.checked; S.sugestoes = f.sugestoes.checked; salvar(); render(); });
      f.querySelectorAll('[data-cf]').forEach((b) => b.addEventListener('click', () => { const a = b.dataset.cf; dlg.close(); if (a === 'acess') formAcess(); else if (a === 'pin') formPin(); else ir('perfil'); }));
    });
  }

  /* ---------- etiquetas (tags), indicar, ajuda ---------- */
  function formTags() {
    const desenha = (f) => {
      const d = D(); const o = {};
      d.lancs.forEach((l) => (l.tags || []).forEach((t) => { const x = (o[t] = o[t] || { n: 0, total: 0 }); x.n += 1; if (l.tipo === 'despesa' && !l.ignorar) x.total = F.arred(x.total + l.valor); }));
      const nomes = Object.keys(o).sort((a, b) => o[b].n - o[a].n);
      f.querySelector('#tag-c').innerHTML = nomes.length ? `<ul class="lista">${nomes.map((t) => `<li><div class="item"><span class="txt"><strong>#${esc(t)}</strong><span>${o[t].n} ${o[t].n === 1 ? 'lançamento' : 'lançamentos'} · ${m(o[t].total)} em despesas</span></span><button class="btn sec mini" type="button" data-ren="${esc(t)}">Renomear</button><button class="btn sec mini" type="button" data-del="${esc(t)}" aria-label="Apagar a etiqueta ${esc(t)}">Apagar</button></div></li>`).join('')}</ul>` : '<p class="mut">Nenhuma etiqueta ainda. Ao lançar, abra <b>Mais opções</b> e escreva etiquetas como <i>viagem</i> ou <i>casal</i>. Depois veja quanto cada uma custou em Planejar → Relatórios.</p>';
      f.querySelectorAll('[data-ren]').forEach((b) => b.addEventListener('click', () => {
        const velho = b.dataset.ren; const novoNome = (window.prompt ? '' : '');
        const li = b.closest('.item'); const campoNovo = document.createElement('div');
        campoNovo.className = 'campo'; campoNovo.innerHTML = `<span>Novo nome de #${esc(velho)}</span><input maxlength="30" value="${esc(velho)}" aria-label="Novo nome da etiqueta"><button class="btn mini" type="button">Salvar</button>`;
        li.replaceWith(campoNovo); const inp = campoNovo.querySelector('input'); inp.focus(); inp.select();
        const ok = () => { const n = inp.value.trim().toLowerCase().replace(/^#/, ''); if (!n) { aviso('Digite um nome.'); return; } d_aplicar(velho, n); salvar(); desenha(f); aviso('Etiqueta renomeada.'); };
        campoNovo.querySelector('button').addEventListener('click', ok); inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ok(); } });
      }));
      f.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => { if (!(await confirmar('Apagar a etiqueta?', `A etiqueta #${b.dataset.del} sai de todos os lançamentos. Os lançamentos continuam.`, 'Apagar'))) return; d_aplicar(b.dataset.del, null); salvar(); desenha(f); }));
    };
    const d_aplicar = (velho, novo) => D().lancs.forEach((l) => { if (!(l.tags || []).includes(velho)) return; l.tags = [...new Set(l.tags.map((t) => (t === velho ? novo : t)).filter(Boolean))]; });
    abrir('Etiquetas (tags)', '<div id="tag-c"></div>', null, desenha);
  }
  function formAjuda() {
    const nomeU = String((USER.info && USER.info.nome) || '').split(' ')[0];
    const msgAjuda = `Olá! Aqui é ${nomeU ? nomeU : 'um usuário'}, do Lepvi Finanças${USER.info && USER.info.email ? ` (${USER.info.email})` : ''}.\nPreciso de ajuda com: `;
    const fq = [
      ['Como lanço uma despesa rápido?', 'Toque em + e escreva uma frase, como "gastei 45 no mercado ontem". Você também pode tocar em Falar. O app preenche e você confere antes de salvar.'],
      ['Como funciona o cartão de crédito?', 'Cadastre o cartão com o dia de fechamento e de vencimento. Cada compra entra na fatura certa sozinha, e você paga a fatura quando ela vencer.'],
      ['Como a plataforma avisa dos vencimentos?', 'Por e-mail, de manhã: vence hoje, vence em breve e atrasado. Você liga e desliga em Meu perfil.'],
      ['Posso usar com outra pessoa?', 'Sim. Em Mais opções → Compartilhar, convide uma pessoa por link. Vocês dois veem e editam os mesmos dados, cada um com a própria senha.'],
      ['Como a plataforma lê os avisos do banco?', 'Em Mais opções → Conectar avisos do banco você pega uma chave e segue o passo a passo no celular. As compras viram lançamentos "para revisar", sem você dar a senha do banco.'],
      ['Meus dados estão seguros?', 'Os dados ficam cifrados no servidor, a senha é guardada de forma irreversível e você pode baixar ou apagar tudo quando quiser, em Meu perfil. Dá para ligar um PIN neste aparelho.'],
      ['Como importo o extrato do banco?', 'No app ou no site do seu banco, baixe o extrato (ou a fatura do cartão) em OFX ou CSV: é grátis em todos os grandes bancos. Depois, em Mais opções → Importar extrato ou fatura, escolha o arquivo. Você revisa, a plataforma sugere a categoria e não repete o que já entrou.'],
    ];
    abrir('Central de ajuda', `${fq.map(([q, r]) => `<details class="mais-campos"><summary>${esc(q)}</summary><div class="mais-corpo"><p>${esc(r)}</p></div></details>`).join('')}
      <p class="mut">Não achou? Fale com a gente:</p><div class="botoes"><a class="btn sec" href="mailto:lepvi@lepvi.com.br?subject=${encodeURIComponent('Ajuda com o Lepvi Finanças')}&body=${encodeURIComponent(msgAjuda)}">Enviar e-mail</a><a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/5535910024730?text=${encodeURIComponent(msgAjuda)}">Falar no WhatsApp</a></div>`, null);
  }
  function indicarAmigo() {
    const url = location.origin + location.pathname;
    const texto = 'Estou usando o Lepvi Finanças para controlar contas, cartões e vencimentos num só lugar. Dá uma olhada:';
    const q = encodeURIComponent; const completo = `${texto} ${url}`;
    const redes = [
      ['WhatsApp', '💬', `https://wa.me/?text=${q(completo)}`],
      ['Mensagem (SMS)', '📱', `sms:?&body=${q(completo)}`],
      ['E-mail', '✉️', `mailto:?subject=${q('Conheça o Lepvi Finanças')}&body=${q(completo)}`],
      ['Telegram', '✈️', `https://t.me/share/url?url=${q(url)}&text=${q(texto)}`],
      ['Facebook', '👍', `https://www.facebook.com/sharer/sharer.php?u=${q(url)}`],
      ['X (Twitter)', '🐦', `https://twitter.com/intent/tweet?text=${q(texto)}&url=${q(url)}`],
      ['LinkedIn', '💼', `https://www.linkedin.com/sharing/share-offsite/?url=${q(url)}`],
    ];
    const grade = redes.map(([n, ic, h]) => `<a class="ind-b" href="${h}" ${h.startsWith('http') ? 'target="_blank" rel="noopener noreferrer"' : ''}><span aria-hidden="true">${ic}</span><b>${n}</b></a>`).join('');
    abrir('Indicar o Lepvi Finanças', `<p class="mut">Escolha por onde enviar. A mensagem já vai pronta:</p><div class="ind-msg">${esc(completo)}</div>
      <div class="ind-grade">${navigator.share ? '<button class="ind-b" type="button" data-ind="share"><span aria-hidden="true">📤</span><b>Outros apps…</b></button>' : ''}${grade}<button class="ind-b" type="button" data-ind="copiar"><span aria-hidden="true">🔗</span><b>Copiar mensagem</b></button></div>
      <p class="mut">Instagram e TikTok não deixam enviar por link: copie a mensagem e cole na conversa ou na bio.</p>`, null, (f) => {
      f.querySelectorAll('[data-ind]').forEach((bt) => bt.addEventListener('click', async () => {
        if (bt.dataset.ind === 'copiar') { try { await navigator.clipboard.writeText(completo); aviso('Mensagem copiada.'); } catch (e) { aviso('Selecione e copie a mensagem acima.'); } return; }
        try { await navigator.share({ title: 'Lepvi Finanças', text: texto, url }); } catch (e) { /* cancelou */ }
      }));
    });
  }

  /* ---------- espaço compartilhado (duas pessoas, mesmos dados) ---------- */
  async function carregarEspaco() {
    try { V.esp = await api('espaco'); } catch (e) { V.esp = V.esp || { papel: 'sozinho', membros: [], dono: null, max: 1 }; }
    if (USER.logado && !dlg.open && ['inicio', 'lancs', 'mais'].includes(V.tela)) render();
  }
  async function aceitarConvite() {
    let t = null; try { t = localStorage.getItem(CONVITE); } catch (e) { /* sem armazenamento */ }
    if (!t || !USER.logado) return;
    try { localStorage.removeItem(CONVITE); } catch (e) { /* sem armazenamento */ }
    if (!(await confirmar('Entrar num espaço compartilhado?', 'Você vai ver e editar os mesmos lançamentos, contas e cartões da pessoa que convidou, e ela vai ver os seus lançamentos novos. O que você já tinha fica guardado e volta se você sair do espaço.', 'Entrar no espaço', false))) return;
    try { const r = await api('convite_aceitar', { token: t }); await carregarDados(); await carregarEspaco(); render(); aviso(`Pronto! Você entrou no espaço de ${r.dono}.`); } catch (e) { aviso(e.message); }
  }
  async function atualizarDoServidor() { // vê o que a outra pessoa lançou, sem precisar recarregar a página
    if (!USER.logado || enviando || precisaEnviar || dlg.open || !V.esp || V.esp.papel === 'sozinho' || document.hidden) return;
    try { const r = await api('dados'); if (r.versao !== versaoServidor && r.conteudo && r.conteudo.dados && !precisaEnviar && !enviando) { versaoServidor = r.versao; const n = norm({ perfil: S.perfil, dados: r.conteudo.dados }); S.dados = n.dados; baseDados = clonar(n.dados); if (!dlg.open) render(); } } catch (e) { /* tenta de novo no próximo ciclo */ }
  }
  setInterval(atualizarDoServidor, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizarDoServidor(); });
  function formCompartilhar() {
    const e = V.esp || { papel: 'sozinho', membros: [] }; let link = '';
    const corpo = () => {
      if (e.papel === 'membro') return `<p>Você está no espaço de <b>${esc(e.dono.nome)}</b>. Vocês veem e editam os mesmos lançamentos, contas e cartões.</p><p class="mut">Ao sair, você volta aos seus dados de antes e deixa de ver os dela.</p><button class="btn sec" type="button" data-sair>Sair do espaço</button>`;
      const membros = e.membros.map((x) => `<div class="troca"><span><b>${esc(x.nome)}</b><br><small class="mut">${esc(x.email)}</small></span><button class="btn sec mini" type="button" data-rem="${esc(x.id)}">Remover</button></div>`).join('');
      const convite = !e.membros.length ? (link ? `<label class="campo"><span>Link do convite (vale 7 dias, uma pessoa só)</span><input readonly value="${esc(link)}" id="conv-link"></label><div class="botoes"><button class="btn" type="button" data-copiar>Copiar link</button><a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Entra no nosso espaço do Lepvi Finanças: ' + link)}">Enviar pelo WhatsApp</a></div>` : '<button class="btn" type="button" data-convidar>Convidar uma pessoa</button>') : '';
      return `<p>Compartilhe com outra pessoa (cônjuge, sócio): vocês dois entram com o próprio e-mail e senha e veem os <b>mesmos</b> lançamentos, contas, cartões e metas, quase em tempo real.</p>${membros}${convite}<p class="mut">Cabem duas pessoas. Quem entra vê tudo, inclusive o que já foi lançado. Você pode remover a pessoa quando quiser. Se você excluir a sua conta, os dados compartilhados são apagados.</p>`;
    };
    const desenha = (f) => {
      f.querySelector('#comp-c').innerHTML = corpo();
      const q = (x) => f.querySelector(x);
      if (q('[data-convidar]')) q('[data-convidar]').addEventListener('click', async () => { try { const r = await api('convite_criar', {}); link = `${location.origin}${location.pathname}?convite=${r.token}`; desenha(f); } catch (er) { aviso(er.message); } });
      if (q('[data-copiar]')) q('[data-copiar]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); aviso('Link copiado.'); } catch (er) { q('#conv-link').select(); aviso('Selecione e copie o link.'); } });
      f.querySelectorAll('[data-rem]').forEach((b) => b.addEventListener('click', async () => { if (!(await confirmar('Remover essa pessoa?', 'Ela deixa de ver e editar os seus dados. Os lançamentos continuam com você.', 'Remover'))) return; try { await api('espaco_remover', { id: b.dataset.rem }); await carregarEspaco(); Object.assign(e, V.esp); link = ''; desenha(f); } catch (er) { aviso(er.message); } }));
      if (q('[data-sair]')) q('[data-sair]').addEventListener('click', async () => { if (!(await confirmar('Sair do espaço?', 'Você volta aos seus dados de antes e deixa de ver os da outra pessoa.', 'Sair'))) return; try { await api('espaco_sair', {}); dlg.close(); await carregarDados(); await carregarEspaco(); render(); aviso('Você saiu do espaço.'); } catch (er) { aviso(er.message); } });
    };
    abrir('Compartilhar com outra pessoa', '<div id="comp-c"></div>', null, desenha);
  }

  /* ---------- mais ferramentas: a receber, projeção, reserva, dívidas, MEI, modelos ---------- */
  const nomeMes = (mes) => new Date(+mes.slice(0, 4), +mes.slice(5, 7) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  function formReceber() {
    const desenha = (f) => {
      const r = F.aReceber(D().lancs);
      f.querySelector('#rec-c').innerHTML = r.itens.length ? `<p>Falta receber <b class="num">${m(r.total)}</b>${r.atrasado ? `, sendo <b class="num neg">${m(r.atrasado)}</b> em atraso` : ''}.</p><ul class="lista">${r.itens.map((i) => `<li><div class="item"><span class="txt"><strong>${esc(i.titulo)}</strong><span>${i.atrasado ? `<span class="selo atraso">Atrasado ${-i.dias} ${i.dias === -1 ? 'dia' : 'dias'}</span> · ` : ''}${DIA_LONGO(i.vencimento)}</span></span><b class="val num">${m(i.valor)}</b><button class="btn sec mini" type="button" data-rec="${esc(i.id)}">Recebi</button></div></li>`).join('')}</ul>` : '<p class="mut">Nada a receber. Para controlar o que clientes ainda vão pagar, lance uma <b>receita</b> sem marcar "Já recebi".</p>';
      f.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', () => { const l = D().lancs.find((x) => x.id === b.dataset.rec); if (l) { l.pago = true; salvar(); render(); desenha(f); aviso('Marcado como recebido.'); } }));
    };
    abrir('Contas a receber', '<div id="rec-c"></div>', null, desenha);
  }
  function formProjecao() {
    const d = D(); const p = F.projecaoSaldo(d.lancs, d.contas, d.cartoes, F.hojeISO(), 6); const neg = p.find((x) => x.saldoFim < 0);
    abrir('Projeção de saldo', `<p class="mut">Com o que já está cadastrado (contas a pagar e receber, parcelas e faturas). Lançamentos que você ainda não fez não entram.</p>
      ${neg ? `<p class="rep-resumo" role="alert"><b>Atenção:</b> o saldo fica negativo em <b>${esc(nomeMes(neg.mes))}</b>. Dá tempo de ajustar.</p>` : '<p class="rep-resumo"><b>Tudo certo:</b> o saldo não fica negativo nos próximos 6 meses.</p>'}
      <div class="tabela-rolagem"><table class="tab"><thead><tr><th scope="col">Mês</th><th scope="col">Entra</th><th scope="col">Sai</th><th scope="col">Saldo no fim</th></tr></thead><tbody>${p.map((x) => `<tr><th scope="row">${esc(nomeMes(x.mes))}</th><td class="num pos">${m(x.entradas)}</td><td class="num neg">${m(x.saidas)}</td><td class="num ${x.saldoFim < 0 ? 'neg' : ''}"><b>${m(x.saldoFim)}</b></td></tr>`).join('')}</tbody></table></div>`, null);
  }
  function formCalcTrabalho() {
    abrir('13º e férias', `<p class="mut">Valores brutos, antes de INSS e Imposto de Renda.</p>
      ${campo('Salário mensal (R$)', '<input name="sal" inputmode="decimal" placeholder="3000,00">')}
      ${campo('Meses trabalhados no ano (para o 13º)', '<input name="mes" inputmode="numeric" value="12">')}
      ${campo('Dias de férias', '<input name="dias" inputmode="numeric" value="30">')}
      ${troca('vender', 'Vender 10 dias (abono)', false)}
      <div class="card" id="ct-res" role="status" aria-live="polite"></div>`, null, (f) => {
      const calc = () => {
        const sal = F.numeroBR(f.sal.value || '0') || 0; const alvo = $('#ct-res', f);
        if (sal <= 0) { alvo.innerHTML = '<small class="mut">Informe o salário para calcular.</small>'; return; }
        const dt = F.decimoTerceiro(sal, +f.mes.value || 0); const fe = F.ferias(sal, +f.dias.value || 0, f.vender.checked);
        alvo.innerHTML = `<b>13º salário: <span class="num">${F.brl(dt.total)}</span></b><br><small class="mut">1ª parcela (até 30/11): ${F.brl(dt.primeira)} · 2ª parcela (até 20/12): ${F.brl(dt.segunda)}</small>
          <hr><b>Férias: <span class="num">${F.brl(fe.total)}</span></b><br><small class="mut">${fe.gozo} dias: ${F.brl(fe.base)} + 1/3: ${F.brl(fe.terco)}${fe.abono ? ` + abono: ${F.brl(fe.abono)}` : ''}</small>`;
      };
      f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
    });
  }
  function formDesempenho() {
    const d = D(); const r = F.desempenho(d.lancs, V.mes, F.hojeISO());
    const msg = { ótimo: 'Você guardou 20% ou mais da renda. 🎉', bom: 'Você guardou de 10% a 20% da renda.', atenção: 'Sobrou pouco. Veja onde dá para cortar.', 'no vermelho': 'Você gastou mais do que ganhou neste mês.' };
    abrir('Meu desempenho', r.taxa === null ? '<p class="mut">Ainda não há receitas neste mês para calcular. Lance suas entradas e volte aqui.</p>'
      : `<p class="mut">${esc(NOME_MES(V.mes))}</p><div class="card"><small>Quanto da renda sobrou</small><b class="num ${r.taxa < 0 ? 'neg' : 'pos'}" style="font-size:28px;display:block">${r.taxa}%</b><small>${msg[r.nota]}</small></div>
        <p>Entrou <b class="num">${F.brl(r.receitas)}</b>, saiu <b class="num">${F.brl(r.despesas)}</b>, ficou <b class="num">${F.brl(r.saldo)}</b>.</p>
        <p class="mut">Dias seguidos lançando: <b>${r.sequencia}</b>${r.sequencia >= 3 ? ' 🔥' : ''}</p>`, null);
  }
  function formReserva() {
    const d = D(); const r = F.reservaEmergencia(d.lancs, d.contas);
    abrir('Reserva de emergência', r.meses === null ? '<p class="mut">Ainda não há três meses de despesas para calcular a sua média. Continue lançando e volte aqui.</p>'
      : `<p>Você gasta em média <b class="num">${m(r.media)}</b> por mês. O que você tem hoje nos bancos e carteiras (${m(r.disponivel)}) cobre <b>${String(r.meses).replace('.', ',')} ${r.meses === 1 ? 'mês' : 'meses'}</b> sem nenhuma renda.</p>
        <div class="barra ${r.meses >= 6 ? 'ok' : r.meses >= 3 ? 'alerta' : 'estourou'}" role="img" aria-label="${r.meses} de 6 meses"><i style="width:${Math.min(100, (r.meses / 6) * 100)}%"></i></div>
        <p class="mut">${r.meses >= 6 ? 'Você já tem uma reserva de 6 meses, a meta mais comum. 🎉' : `A meta mais comum é 6 meses: ${m(r.meta)}. Faltam <b class="num">${m(r.falta)}</b>. Crie um objetivo em Planejar para guardar aos poucos.`}</p>`, null);
  }
  function formDividas() {
    abrir('Simulador de dívidas', `<p class="mut">Um por linha: <b>nome; quanto deve; juros ao mês (%); pagamento mínimo</b>. Mostra em quanto tempo você quita e quanto paga de juros em cada jeito de pagar.</p>
      ${campo('Suas dívidas', '<textarea name="lista" rows="5" placeholder="Cartão; 2000; 12; 100&#10;Loja; 500; 4; 50"></textarea>')}${campo('Quanto pode pagar a mais por mês (R$)', '<input name="extra" inputmode="decimal" placeholder="0,00" value="200">')}<div id="div-res" role="status" aria-live="polite"></div>`, null, (f) => {
      const calc = () => {
        const ds = f.lista.value.split('\n').map((l) => l.split(';').map((x) => x.trim())).filter((x) => x.length >= 3 && x[0]).map((x) => ({ nome: x[0], saldo: F.numeroBR(x[1]), juros: F.numeroBR(x[2]), minimo: x[3] ? F.numeroBR(x[3]) : 0 })).filter((x) => x.saldo > 0);
        const extra = F.numeroBR(f.extra.value || '0') || 0; const alvo = $('#div-res', f);
        if (!ds.length) { alvo.innerHTML = ''; return; }
        const cartao = (tit, r) => r.semSolucao ? `<div class="card"><b>${tit}</b><p class="neg">Com esse pagamento a dívida não diminui: os juros são maiores que o que você paga. Aumente o valor.</p></div>` : `<div class="card"><b>${tit}</b><p>Quita tudo em <b>${r.meses} ${r.meses === 1 ? 'mês' : 'meses'}</b>, pagando <b class="num">${m(r.jurosTotal)}</b> de juros.</p><small class="mut">Ordem: ${r.ordem.map((o) => `${esc(o.nome)} (mês ${o.mes})`).join(' → ')}</small></div>`;
        const av = F.simularDividas(ds, extra, 'avalanche'); const bo = F.simularDividas(ds, extra, 'bola');
        alvo.innerHTML = cartao('Maior juro primeiro (paga menos juros)', av) + cartao('Menor dívida primeiro (vitórias rápidas)', bo);
      };
      f.addEventListener('input', calc); calc();
    });
  }
  function formMei() {
    const d = D(); const cfg = d.mei = d.mei || { ativo: false, limite: 81000, das: 0 }; const ano = new Date().getFullYear();
    const desenha = (f) => {
      const r = F.limiteMei(d.lancs, ano, cfg.limite || 81000);
      f.querySelector('#mei-c').innerHTML = `<div class="card"><small class="mut">Faturamento de ${ano} (categorias Vendas e Serviços)</small><b class="num" style="font-size:22px;display:block">${m(r.faturamento)}</b><div class="barra ${r.pct >= 100 ? 'estourou' : r.pct >= 80 ? 'alerta' : 'ok'}" role="img" aria-label="${r.pct}% do limite"><i style="width:${Math.min(100, r.pct)}%"></i></div><small class="mut">${r.pct}% do limite de ${m(cfg.limite || 81000)}. ${r.estourou ? '<b class="neg">Você passou do limite.</b>' : `Restam ${m(r.restante)}.`}${r.vaiEstourar && !r.estourou ? ` <b class="neg">No ritmo de hoje você chega a ${m(r.projecao)} no ano.</b>` : ''}</small></div>`;
    };
    abrir('MEI: limite e imposto (DAS)', `<p class="mut">Para quem é Microempreendedor Individual. O app soma o que você recebeu em <b>Vendas</b> e <b>Serviços</b> no ano e avisa quando chega perto do limite. Confira o limite e o valor do DAS no portal do governo (Portal do Empreendedor).</p>
      ${troca('mei-ativo', 'Sou MEI: mostrar avisos no Início', !!cfg.ativo)}${campo('Limite anual de faturamento (R$)', `<input name="limite" inputmode="decimal" value="${val2(cfg.limite || 81000)}">`)}<div id="mei-c"></div>
      ${campo('Valor do DAS do mês (R$)', `<input name="das" inputmode="decimal" placeholder="0,00" value="${cfg.das ? val2(cfg.das) : ''}">`)}<button class="btn" type="button" data-das>Lembrar do DAS todo dia 20 (12 meses)</button><small class="mut">Cria 12 boletos de "DAS MEI" na categoria Impostos, que aparecem nos vencimentos e nos avisos por e-mail.</small>`, null, (f) => {
      desenha(f);
      f.addEventListener('input', () => { cfg.ativo = f['mei-ativo'].checked; const l = F.numeroBR(f.limite.value || '0'); if (l > 0) cfg.limite = l; cfg.das = F.numeroBR(f.das.value || '0') || 0; salvar(); desenha(f); });
      f.querySelector('[data-das]').addEventListener('click', () => {
        const v = F.numeroBR(f.das.value || '0'); if (!(v > 0)) { aviso('Digite o valor do DAS.'); return; }
        if (d.lancs.some((x) => x.desc === 'DAS MEI' && !x.pago && x.data >= F.hojeISO())) { aviso('Você já tem DAS futuros cadastrados.'); return; }
        const hoje = new Date(); const ini = hoje.getDate() <= 20 ? F.hojeISO(new Date(hoje.getFullYear(), hoje.getMonth(), 20)) : F.hojeISO(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 20)); const serie = uid();
        for (let i = 0; i < 12; i++) d.lancs.push({ id: uid(), tipo: 'despesa', desc: 'DAS MEI', valor: v, data: dataSerie(ini, 'mes', i), categoria: 'Impostos', conta: d.contas[0].id, pago: false, boleto: true, serie, n: i + 1, de: 12, modoSerie: 'fixo', freq: 'mes', por: String((USER.info && USER.info.nome) || '').split(' ')[0] || undefined });
        cfg.ativo = true; cfg.das = v; salvar(); render(); aviso('Pronto! 12 lembretes do DAS criados.');
      });
    });
  }
  function formModelos() {
    const desenha = (f) => {
      const mods = D().modelos || [];
      f.querySelector('#mod-c').innerHTML = mods.length ? `<ul class="lista">${mods.map((x) => `<li><div class="item"><span class="ic" style="background:${catInfo(x.categoria, x.tipo).cor}22" aria-hidden="true">${catInfo(x.categoria, x.tipo).icone}</span><span class="txt"><strong>${esc(x.desc)}</strong><span>${esc(x.categoria)}</span></span><b class="val num">${m(x.valor)}</b><button class="btn sec mini" type="button" data-del="${esc(x.id)}" aria-label="Apagar o modelo ${esc(x.desc)}">Apagar</button></div></li>`).join('')}</ul>` : '<p class="mut">Nenhum modelo ainda. Ao criar um lançamento, abra <b>Mais opções</b> e ligue <b>Salvar como modelo</b>. Depois é só tocar no modelo em <b>+</b> para lançar de novo.</p>';
      f.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { D().modelos = (D().modelos || []).filter((x) => x.id !== b.dataset.del); salvar(); desenha(f); }));
    };
    abrir('Modelos de lançamento', '<div id="mod-c"></div>', null, desenha);
  }

  /* ---------- ferramentas (como Mobills e Organizze) ---------- */
  function formAssinaturas() {
    const a = F.assinaturas(D().lancs); const mes = a.reduce((t, x) => t + x.valor, 0);
    abrir('Assinaturas', a.length ? `<p class="mut">A plataforma achou ${a.length} ${a.length === 1 ? 'cobrança' : 'cobranças'} que se repetem todo mês. Somam <b class="num">${m(F.arred(mes))}</b> por mês, ou <b class="num">${m(F.arred(mes * 12))}</b> por ano. Vale rever se você ainda usa todas.</p>
      <ul class="lista">${a.map((x) => { const c = F.catInfo(x.categoria, 'despesa'); return `<li><div class="item"><span class="ic" style="background:${c.cor}22" aria-hidden="true">${F.iconeDoNome(x.desc, c.icone)}</span><span class="txt"><strong>${esc(x.desc)}</strong><span>${x.meses} meses · ${m(x.porAno)} por ano</span></span><b class="val num">${m(x.valor)}</b></div></li>`; }).join('')}</ul>`
      : '<p class="mut">Ainda não achei cobranças mensais repetidas. Elas aparecem aqui depois de três meses com o mesmo nome e valor parecido.</p>', null);
  }
  function formSimulador() {
    abrir('Simulador de juros e metas', `<p class="mut">Veja quanto o seu dinheiro vira guardando um valor todo mês. É uma conta de exemplo: o rendimento real muda.</p>
      ${campo('Já tenho (R$)', '<input name="ini" inputmode="decimal" placeholder="0,00">')}${campo('Guardo por mês (R$)', '<input name="apo" inputmode="decimal" placeholder="0,00">')}
      ${campo('Rendimento ao mês (%)', '<input name="tx" inputmode="decimal" value="0,8">')}${campo('Por quantos meses', '<input name="n" inputmode="numeric" value="24">')}
      <div class="card" id="sim-res" role="status" aria-live="polite"></div>`, null, (f) => {
      const calc = () => {
        const r = F.jurosCompostos(F.numeroBR(f.ini.value), F.numeroBR(f.apo.value), F.numeroBR(f.tx.value), f.n.value);
        $('#sim-res', f).innerHTML = `<small class="mut">Você teria</small><b class="num pos" style="font-size:24px;display:block">${F.brl(r.total)}</b><small class="mut">Guardado por você: ${F.brl(r.aportado)} · Rendimento: ${F.brl(r.juros)}</small>`;
      };
      f.addEventListener('input', calc); calc();
    });
  }
  function formDesafio() {
    const salvo = D().desafio || { base: 5, feitas: [] }; const feitas = new Set(salvo.feitas);
    const desenha = (f) => {
      const d = F.desafio52(salvo.base); const guardado = F.arred(d.semanas.filter((s) => feitas.has(s.n)).reduce((t, s) => t + s.valor, 0));
      $('#des-res', f).innerHTML = `<small class="mut">Meta do ano: ${F.brl(d.total)}</small><b class="num pos" style="font-size:22px;display:block">${F.brl(guardado)} guardados</b><small class="mut">${feitas.size} de 52 semanas feitas</small>`;
      $('#des-sem', f).innerHTML = d.semanas.map((s) => `<button type="button" class="chip${feitas.has(s.n) ? ' on' : ''}" data-sem="${s.n}" aria-pressed="${feitas.has(s.n)}" aria-label="Semana ${s.n}, ${F.brl(s.valor)}">Semana ${s.n}<br><b class="num">${F.brl(s.valor)}</b></button>`).join('');
    };
    abrir('Desafio das 52 semanas', `<p class="mut">Na semana 1 você guarda o valor base, na semana 2 guarda o dobro, e assim até a 52. Toque na semana para marcar como feita.</p>
      ${campo('Valor base (R$)', `<input name="base" inputmode="decimal" value="${String(salvo.base).replace('.', ',')}">`)}<div class="card" id="des-res" role="status" aria-live="polite"></div><div id="des-sem" class="chips"></div>`, null, (f) => {
      desenha(f);
      f.base.addEventListener('input', () => { const v = F.numeroBR(f.base.value); if (v > 0) { salvo.base = v; D().desafio = salvo; salvar(); desenha(f); } });
      $('#des-sem', f).addEventListener('click', (ev) => { const b = ev.target.closest('[data-sem]'); if (!b) return; const n = +b.dataset.sem; if (feitas.has(n)) feitas.delete(n); else feitas.add(n); salvo.feitas = [...feitas]; D().desafio = salvo; salvar(); desenha(f); });
    });
  }

  /* ---------- bloqueio com PIN (só neste aparelho; o PIN nunca vai para o servidor) ---------- */
  const PIN = (() => {
    const K = 'lepvi-financas-pin'; let falhas = 0; let saiu = 0;
    const ler = () => { try { return JSON.parse(localStorage.getItem(K)); } catch (e) { return null; } };
    const hash = async (pin, sal) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sal + ':' + pin)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    return {
      ativo: () => !!ler(),
      async definir(pin) { const sal = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem(K, JSON.stringify({ sal, h: await hash(pin, sal) })); return true; } catch (e) { return false; } },
      remover: () => { try { localStorage.removeItem(K); } catch (e) { /* sem armazenamento */ } },
      async conferir(pin) { const p = ler(); if (!p) return true; if (await hash(pin, p.sal) === p.h) { falhas = 0; return true; } falhas += 1; return false; },
      falhas: () => falhas,
      marcarSaida: () => { saiu = Date.now(); }, ausenteHa: () => (saiu ? Date.now() - saiu : 0),
    };
  })();
  function travar() {
    if (!PIN.ativo() || !USER.logado || document.getElementById('trava')) return;
    const nome = String((USER.info && USER.info.nome) || '').split(' ')[0];
    const t = document.createElement('div'); t.id = 'trava'; t.setAttribute('role', 'dialog'); t.setAttribute('aria-modal', 'true'); t.setAttribute('aria-labelledby', 'trava-t');
    const tecla = (n) => `<button type="button" class="tk" data-k="${n}" aria-label="${n}">${n}</button>`;
    t.innerHTML = `<div class="trava-c">
      <svg class="trava-logo" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="tvg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3A7BFF"/><stop offset=".5" stop-color="#8A3DFF"/><stop offset="1" stop-color="#C04DFF"/></linearGradient></defs><path fill="url(#tvg)" d="M10 24L34 0V64L46 76H90L66 100H10Z"/><path fill="url(#tvg)" d="M60 26H84V50H60Z"/></svg>
      <h2 id="trava-t">${nome ? 'Olá, ' + esc(nome) : 'Plataforma bloqueada'}</h2><p class="trava-sub">Digite o seu PIN para continuar</p>
      <div class="trava-pontos" id="trava-pontos" role="img" aria-label="Nenhum número digitado"></div>
      <p id="trava-e" class="trava-erro" role="alert"></p>
      <div class="trava-teclas">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(tecla).join('')}<button type="button" class="tk tk-sec" data-esqueci aria-label="Esqueci o PIN">Esqueci</button>${tecla(0)}<button type="button" class="tk tk-sec" data-ap aria-label="Apagar o último número">⌫</button></div>
      <button class="btn trava-ok" type="button" data-ok disabled>Desbloquear</button>
      <p class="trava-rodape">Seus dados ficam protegidos neste aparelho.</p></div>`;
    document.body.appendChild(t);
    let pin = ''; const MAX = 8;
    const pontos = $('#trava-pontos', t); const ok = $('[data-ok]', t); const er = $('#trava-e', t);
    const desenha = () => { pontos.innerHTML = Array.from({ length: Math.max(6, pin.length) }, (_, i) => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join(''); pontos.setAttribute('aria-label', `${pin.length} números digitados`); ok.disabled = pin.length < 4; };
    const digitar = (d) => { if (pin.length >= MAX) return; pin += d; er.textContent = ''; desenha(); };
    const apagar = () => { pin = pin.slice(0, -1); er.textContent = ''; desenha(); };
    const tenta = async () => {
      if (pin.length < 4) return;
      if (await PIN.conferir(pin)) { document.removeEventListener('keydown', teclado); t.remove(); return; }
      pin = ''; desenha(); t.classList.remove('erro'); void t.offsetWidth; t.classList.add('erro');
      er.textContent = PIN.falhas() >= 5 ? 'PIN errado várias vezes. Toque em "Esqueci" para entrar de novo com a senha.' : 'PIN incorreto. Tente de novo.';
    };
    const teclado = (ev) => { if (!document.getElementById('trava')) { document.removeEventListener('keydown', teclado); return; } if (/^\d$/.test(ev.key)) { digitar(ev.key); ev.preventDefault(); } else if (ev.key === 'Backspace') { apagar(); ev.preventDefault(); } else if (ev.key === 'Enter') { tenta(); ev.preventDefault(); } };
    document.addEventListener('keydown', teclado);
    t.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => digitar(b.dataset.k)));
    $('[data-ap]', t).addEventListener('click', apagar); ok.addEventListener('click', tenta);
    $('[data-esqueci]', t).addEventListener('click', async () => { if (!(await confirmar('Esqueceu o PIN?', 'Você sai da conta e entra de novo com e-mail e senha. O bloqueio com PIN é desligado neste aparelho.', 'Sair da conta'))) return; document.removeEventListener('keydown', teclado); PIN.remover(); t.remove(); sair(); });
    desenha();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) PIN.marcarSaida(); else if (PIN.ausenteHa() > 60000) travar(); });
  function formPin() {
    const on = PIN.ativo();
    abrir('Bloqueio com PIN', on ? `<p class="mut">O bloqueio está ligado neste aparelho. O app pede o PIN quando você volta depois de 1 minuto fora.</p><button class="btn sec" type="button" data-troca>Trocar o PIN</button><button class="btn sec" type="button" data-tirar>Desligar o bloqueio</button>`
      : `<p class="mut">Crie um PIN de 4 a 8 números. O app pede o PIN ao abrir e quando você volta depois de 1 minuto fora. O PIN fica só neste aparelho.</p>${campo('Novo PIN', '<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" required autocomplete="off">')}<button class="btn" type="submit">Ligar o bloqueio</button>`,
    on ? null : async (fd) => { const v = String(fd.get('pin') || ''); if (!/^\d{4,8}$/.test(v)) { aviso('Use de 4 a 8 números.'); return false; } if (await PIN.definir(v)) { aviso('Bloqueio ligado.'); render(); } else aviso('Este aparelho não deixou guardar o PIN.'); },
    (f) => { const t = f.querySelector('[data-tirar]'); if (t) t.addEventListener('click', () => { PIN.remover(); dlg.close(); aviso('Bloqueio desligado.'); render(); }); const c = f.querySelector('[data-troca]'); if (c) c.addEventListener('click', () => { PIN.remover(); dlg.close(); formPin(); }); });
  }

  function formPersonalizar() {
    const blocos = [['alertas', 'Fique de olho (avisos)'], ['diario', 'Quanto posso gastar por dia'], ['dividas', 'Quanto devo em parcelas'], ['pagar', 'Vencimentos'], ['orcamento', 'Atenção no orçamento'], ['categorias', 'Despesas por categoria'], ['cartoes', 'Cartões'],  ['ferramentas', 'Ferramentas (atalhos)'], ['bancos', 'Meus bancos (Open Finance)']];
    S.inicio = S.inicio || {};
    abrir('Personalizar tela inicial', `<p class="mut">Escolha o que você quer ver no Início. O saldo e o resumo do mês sempre aparecem.</p>${blocos.map(([k, t]) => troca('b-' + k, t, S.inicio[k] !== false)).join('')}`, null, (f) => {
      f.addEventListener('change', () => { blocos.forEach(([k]) => { S.inicio[k] = f['b-' + k].checked; }); salvar(); render(); });
    });
  }
  /* ---------- verificação em dois passos (app autenticador) ---------- */
  function copiarTexto(txt) { return navigator.clipboard.writeText(txt).then(() => aviso('Copiado.')).catch(() => aviso('Selecione e copie manualmente.')); }
  function d2Reservas(lista) {
    abrir('Guarde seus códigos de reserva', `<p class="mut">Se perder o celular, cada código abaixo entra <b>uma vez</b> no lugar do código do app. Eles <b>não aparecem de novo</b>: guarde num lugar seguro (gerenciador de senhas ou papel).</p>
      <div class="card"><div class="d2-reservas" id="d2-lista">${lista.map((c) => `<code>${esc(c)}</code>`).join('')}</div></div>
      <div class="botoes rodape-form"><button class="btn sec" type="button" id="d2-copiar">Copiar todos</button><button class="btn" type="submit">Guardei os códigos</button></div>`, () => { render(); aviso('Verificação em dois passos ativada.'); }, (f) => {
      $('#d2-copiar', f).onclick = () => copiarTexto(lista.join('\n'));
    });
  }
  function d2Chave(r) {
    abrir('Adicionar no app autenticador', `<ol class="cap-ol"><li>No celular, abra o app autenticador e toque em <b>+</b> (Adicionar conta) → <b>Ler QR code</b>.</li><li>Aponte a câmera para o QR code abaixo. Sem câmera à mão? Use a chave escrita (tipo: baseada em tempo).</li><li>Digite aqui o código de 6 dígitos que o app mostrar.</li></ol>
      <div class="d2-qr" id="d2-qr" role="img" aria-label="QR code para adicionar no app autenticador"></div>
      <section class="card cap-passo"><h3>Sua chave</h3><p class="d2-chave" id="d2-seg">${esc(r.segredo.match(/.{1,4}/g).join(' '))}</p><div class="botoes"><button class="btn sec mini" type="button" id="d2-cp">Copiar chave</button><a class="btn sec mini" href="${esc(r.uri)}">Abrir no app autenticador (celular)</a></div></section>
      <label class="campo"><span>Código de 6 dígitos</span><input name="codigo" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>
      <div class="botoes rodape-form"><button class="btn" type="submit">Ativar</button></div>`, (fd) => {
      const bt = dlg.querySelector('button[type="submit"]'); bt.disabled = true;
      api('totp_ativar', { codigo: fd.get('codigo') }).then((r2) => { USER.info = r2.usuario; d2Reservas(r2.reservas); }).catch((e) => { aviso(e.message); bt.disabled = false; });
      return false;
    }, (f) => {
      $('#d2-cp', f).onclick = () => copiarTexto(r.segredo);
      try { const qr = qrcode(0, 'M'); qr.addData(r.uri); qr.make(); $('#d2-qr', f).innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) { $('#d2-qr', f).remove(); }
    });
  }
  function formDoisPassos() {
    const u = USER.info;
    if (!u.dois_passos) {
      abrir('Verificação em dois passos', `<p class="mut">Mesmo que alguém descubra sua senha, não consegue entrar sem o código do seu celular. Leva uns 2 minutos.</p>
        <ol class="cap-ol"><li>Instale um app autenticador (Google Authenticator, Microsoft Authenticator, Authy ou 1Password).</li><li>Toque em <b>Começar</b> e adicione a chave no app.</li><li>Digite o código de 6 dígitos que o app mostrar e guarde os códigos de reserva.</li></ol>
        <div class="botoes rodape-form"><button class="btn" type="button" id="d2-comecar">Começar</button></div>`, null, (f) => {
        $('#d2-comecar', f).onclick = async () => { try { d2Chave(await api('totp_iniciar', {})); } catch (e) { aviso(e.message); } };
      });
      return;
    }
    abrir('Verificação em dois passos', `<p class="of-selo on">● Ativada</p><p class="mut">Ao entrar, a plataforma pede a senha e depois o código do app autenticador. Para mudar algo, confirme a senha e um código atual (do app ou de reserva).</p>
      <section class="card cap-passo"><label class="campo"><span>Senha</span><input name="senha" type="password" autocomplete="current-password" required></label>
      <label class="campo"><span>Código</span><input name="codigo" autocomplete="one-time-code" maxlength="12" required></label>
      <div class="botoes rodape-form"><button class="btn sec" type="button" id="d2-novos">Gerar novos códigos de reserva</button><button class="btn perigo" type="button" id="d2-off">Desativar</button></div></section>`, null, (f) => {
      const dados = () => ({ senha: f.senha.value, codigo: f.codigo.value });
      const ok = () => { const d = dados(); if (!d.senha || !d.codigo) { aviso('Informe a senha e o código.'); return null; } return d; };
      $('#d2-novos', f).onclick = async () => { const d = ok(); if (!d) return; try { const r = await api('totp_gerenciar', { ...d, acao: 'novos' }); d2Reservas(r.reservas); } catch (e) { aviso(e.message); } };
      $('#d2-off', f).onclick = async () => {
        const d = ok(); if (!d) return;
        if (!(await confirmar('Desativar os dois passos?', 'Sua conta volta a entrar só com e-mail e senha, o que é menos seguro.', 'Desativar'))) return;
        try { const r = await api('totp_gerenciar', { ...d, acao: 'desativar' }); USER.info = r.usuario; dlg.close(); render(); aviso('Dois passos desativados.'); } catch (e) { aviso(e.message); }
      };
    });
  }
  /* ---------- atalhos e inteligências: busca de funções (botão da lupa ou Ctrl/Cmd + K) ---------- */
  const ATALHOS = [
    ['Inteligências', 'Assistente', 'Pergunte sobre saldo, gastos, PIX e faturas da sua conta', 'data-acao="assistente"', 'assistente perguntar pergunta ia responder numeros resultado chat ajuda'],
    ['Inteligências', 'Extrato do banco', 'Saldo, entradas, saídas e PIX de cada banco conectado', 'data-acao="ver-extrato" data-id="todos"', 'extrato banco saldo entrou saiu pix open finance movimentacao'],
    ['Inteligências', 'Para revisar', 'Compras do banco viram lançamento depois do seu OK', 'data-acao="revisar"', 'compras automaticas aviso banco pix cartao revisar'],
    ['Inteligências', 'Bancos conectados (Open Finance)', 'Importa as movimentações do banco sozinho', 'data-acao="openfinance"', 'open finance pluggy banco conectar extrato automatico'],
    ['Inteligências', 'Importar extrato do banco', 'Arquivo OFX ou CSV do Nubank, Itaú, Inter e outros', 'data-acao="como-exportar"', 'importar extrato ofx csv fatura banco nubank itau inter bradesco caixa santander'],
    ['Inteligências', 'Projeção de saldo', 'Como ficam os próximos 6 meses', 'data-acao="projecao"', 'previsao futuro saldo negativo meses'],
    ['Inteligências', 'Assinaturas', 'Cobranças que se repetem todo mês', 'data-acao="assinaturas"', 'recorrente mensal streaming'],
    ['Inteligências', 'Reserva de emergência', 'Quantos meses você aguenta sem renda', 'data-acao="reserva"', 'poupanca emergencia'],
    ['Inteligências', 'Meu desempenho', 'Quanto da renda sobrou e dias seguidos lançando', 'data-acao="desempenho"', 'desempenho taxa poupanca sobrou sequencia'],
    ['Inteligências', '13º e férias', 'Quanto você recebe, antes dos descontos', 'data-acao="calc-trabalho"', 'decimo terceiro 13 ferias abono calculadora salario'],
    ['Inteligências', 'Simulador de dívidas', 'Qual dívida pagar primeiro', 'data-acao="dividas"', 'divida juros quitar'],
    ['Inteligências', 'Patrimônio e investimentos', 'Quanto você tem e como está distribuído', 'data-acao="ver-patrimonio"', 'patrimonio investimento carteira acoes tesouro fii cripto reserva aporte meta'],
    ['Inteligências', 'Simulador de juros e metas', 'Quanto vira se guardar todo mês', 'data-acao="simulador"', 'investir guardar juros compostos meta'],
    ['Inteligências', 'MEI: limite e DAS', 'Faturamento do ano e lembrete do imposto', 'data-acao="mei"', 'mei das imposto faturamento limite'],
    ['Inteligências', 'Contas a receber', 'Clientes que ainda vão pagar', 'data-acao="receber"', 'cliente receber cobranca'],
    ['Atalhos', 'Novo gasto', 'Lançar uma despesa', 'data-acao="rap-despesa"', 'despesa gasto lancar adicionar'],
    ['Atalhos', 'Nova entrada', 'Lançar uma receita', 'data-acao="rap-receita"', 'receita entrada salario ganho'],
    ['Atalhos', 'Pagar fatura do cartão', '', 'data-acao="rap-fatura"', 'fatura cartao pagar'],
    ['Atalhos', 'Novo boleto', '', 'data-acao="novo-boleto"', 'boleto conta a pagar'],
    ['Atalhos', 'Início', '', 'data-tela="inicio"', 'resumo painel home'],
    ['Atalhos', 'Lançamentos', '', 'data-tela="lancs"', 'extrato lista movimentos'],
    ['Atalhos', 'Cartões', 'Faturas mês a mês', 'data-tela="cartoes"', 'cartao credito fatura'],
    ['Atalhos', 'Planejar: orçamento, objetivos e relatórios', '', 'data-tela="planejar"', 'orcamento objetivo meta relatorio'],
    ['Atalhos', 'Categorias', 'Crie as suas, com ícone e cor', 'data-acao="categorias"', 'categoria etiqueta cor'],
    ['Atalhos', 'Modelos de lançamento', '', 'data-acao="modelos"', 'modelo repetir salvo'],
    ['Atalhos', 'Compartilhar com outra pessoa', 'Cônjuge ou sócio', 'data-acao="compartilhar"', 'conjuge socio convite espaco'],
    ['Atalhos', 'Cópia de segurança', 'Baixar seus lançamentos', 'data-acao="backup"', 'backup exportar baixar'],
    ['Atalhos', 'Bloqueio com PIN', '', 'data-acao="pin"', 'pin senha bloqueio travar'],
    ['Atalhos', 'Tamanho do texto e contraste', '', 'data-acao="acess"', 'acessibilidade fonte letra escuro'],
    ['Conta e segurança', 'Alterar senha', '', 'data-acao="senha"', 'trocar senha seguranca'],
    ['Conta e segurança', 'Verificação em dois passos', 'Código do celular ao entrar', 'data-acao="dois-passos"', '2fa autenticador qr codigo seguranca'],
    ['Conta e segurança', 'Meu perfil', 'Foto, nome e dados', 'data-acao="perfil"', 'foto nome conta'],
    ['Conta e segurança', 'Central de ajuda e contato', '', 'data-acao="ajuda"', 'ajuda suporte whatsapp duvida'],
    ['Conta e segurança', 'Indicar a um amigo', '', 'data-acao="indicar"', 'indicar convidar amigo'],
    ['Conta e segurança', 'Sair', '', 'data-acao="sair"', 'logout encerrar']
  ];
  const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function formBusca() {
    abrir('Atalhos e inteligências', `<label class="campo"><span>O que você procura?</span><input id="bq" type="search" autocomplete="off" placeholder="Ex.: senha, fatura, projeção, MEI"></label><div id="bl"></div>`, null, (f) => {
      const caixa = $('#bq', f); const lista = $('#bl', f);
      const desenhar = () => {
        const q = semAcento(caixa.value).split(/\s+/).filter(Boolean);
        const ach = ATALHOS.filter((x) => ofLiberado() || !/openfinance/.test(x[3])).filter((x) => q.every((p) => semAcento(x[1] + ' ' + x[2] + ' ' + x[4]).includes(p)));
        const grupos = ['Inteligências', 'Atalhos', 'Conta e segurança'].map((g) => [g, ach.filter((x) => x[0] === g)]).filter((x) => x[1].length);
        lista.innerHTML = grupos.length ? grupos.map(([g, it]) => grupoHtml(g, it.map((x) => linha({ icone: g === 'Inteligências' ? LI.brilho : g === 'Atalhos' ? LI.mais : LI.escudo, titulo: esc(x[1]), desc: esc(x[2]), attrs: x[3] })).join(''))).join('') : '<p class="mut" role="status">Nada encontrado. Tente outra palavra.</p>';
      };
      caixa.addEventListener('input', desenhar);
      lista.addEventListener('click', (ev) => { if (ev.target.closest('[data-acao],[data-tela]')) dlg.close(); });
      desenhar(); caixa.focus();
    });
  }
  document.addEventListener('keydown', (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && USER.logado) { ev.preventDefault(); if (!dlg.open) formBusca(); } });
  function formSenha() {
    abrir('Alterar senha', `${campoSenha('Senha atual', 'name="atual" type="password" required autocomplete="current-password"')}${campoSenha('Nova senha (mínimo 10 caracteres)', 'name="nova" type="password" required minlength="10" autocomplete="new-password"')}<div class="botoes"><button class="btn" type="submit">Salvar nova senha</button></div>
      <p class="mut" style="margin-top:14px">Entrou com Google ou Microsoft, ou não lembra a senha atual?<br><button class="link" type="button" data-senha-link>Enviar um link para o meu e-mail</button></p>`, null, (f) => {
      f.querySelector('[data-senha-link]').addEventListener('click', async (ev) => { ev.target.disabled = true; try { const r = await api('senha_link', {}); ev.target.closest('p').innerHTML = `✅ Enviamos o link para <b>${esc(r.email)}</b>. Abra o e-mail e crie a nova senha (vale por 1 hora).`; } catch (e) { aviso(e.message); ev.target.disabled = false; } });
      f.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api('mudar_senha', { atual: f.atual.value, nova: f.nova.value }); dlg.close(); aviso('Senha alterada. Enviamos um e-mail de confirmação.'); } catch (e) { aviso(e.message); } });
    });
  }
  async function sairOutros() {
    let n = 0; try { n = Math.max(0, ((await api('sessoes')) || {}).ativas - 1); } catch (e) { /* segue com a pergunta */ }
    if (!(await confirmar('Sair dos outros aparelhos?', n > 0 ? `Sua conta está aberta em mais ${n} ${n === 1 ? 'aparelho' : 'aparelhos'}. Eles vão pedir para entrar de novo; este continua aberto.` : 'Qualquer outro celular ou computador com a conta aberta vai pedir para entrar de novo; este continua aberto.', 'Sair dos outros', false))) return;
    try { const r = await api('sessoes_encerrar', {}); aviso(r.encerradas ? `Pronto: ${r.encerradas} ${r.encerradas === 1 ? 'acesso encerrado' : 'acessos encerrados'}.` : 'Pronto: não havia outro aparelho conectado.'); } catch (e) { aviso(e.message); }
  }
  function formExcluirConta() {
    abrir('Excluir meu cadastro', `<p>Isso apaga o seu cadastro e <b>todos</b> os seus dados financeiros do servidor, de forma definitiva. Não dá para desfazer. Antes, se quiser, baixe uma cópia em "Baixar meus dados".</p><p class="mut">Entrou com Google ou Microsoft e não tem senha? Crie uma em Alterar senha → "Enviar um link para o meu e-mail".</p>${campoSenha('Digite sua senha para confirmar', 'name="senha" type="password" required autocomplete="current-password"')}<div class="botoes"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn perigo" type="submit">Excluir para sempre</button></div>`, null, (f) => {
      f.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api('excluir', { senha: f.senha.value }); dlg.close(); USER.logado = false; limparMemoria(); V.auth = 'entrar'; V.msg = 'Seu cadastro e todos os seus dados foram apagados.'; await carregarTurnstile(); render(); } catch (e) { aviso(e.message); } });
    });
  }

  /* Passo a passo para baixar o extrato grátis em cada banco (caminho padrão de quem assina, sem Open Finance pago). */
  function formComoExportar() {
    const bancos = [
      ['Nubank', 'Conta: no app, toque no saldo da conta → ícone de exportar extrato, escolha o período e o formato (OFX ou CSV). O arquivo chega no seu e-mail. Cartão: em Faturas, abra a fatura e use exportar.'],
      ['Itaú', 'No internet banking pelo computador: Conta corrente → Extrato → escolha o período → Salvar em OFX (Money). Cartão: Fatura → Salvar em OFX.'],
      ['Inter', 'No app: Extrato → ícone de exportar (canto de cima) → escolha o período e o formato OFX ou CSV.'],
      ['Bradesco', 'No internet banking: Saldos e extratos → Extrato → Exportar (OFX ou CSV).'],
      ['Banco do Brasil', 'No internet banking: Conta corrente → Extrato → Salvar → formato OFX.'],
      ['Caixa', 'No internet banking: Extrato → escolha o mês → Salvar em OFX.'],
      ['Santander, C6 e outros', 'Procure Extrato → Exportar, Baixar ou Salvar e escolha OFX (às vezes aparece como "Money") ou CSV/Excel.'],
    ];
    abrir('Importar extrato ou fatura', `<p class="rep-resumo"><b>Grátis em todos os grandes bancos.</b> Baixe o extrato da conta ou a fatura do cartão em <b>PDF</b>, <b>OFX</b> ou <b>CSV</b> e envie aqui. No PDF da fatura a plataforma soma as compras e já lança as parcelas que faltam. Você revisa antes, a plataforma sugere a categoria e <b>não repete</b> o que já entrou, mesmo importando o mesmo mês de novo.</p>
      ${bancos.map(([b, p]) => `<details class="mais-campos"><summary>${esc(b)}</summary><div class="mais-corpo"><p>${esc(p)}</p></div></details>`).join('')}
      <p class="mut">Dica: importe uma vez por semana ou por mês. O app nunca pede a senha do seu banco.</p>
      <div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Fechar</button><label class="btn">Escolher arquivo<input id="arq" type="file" accept=".ofx,.qfx,.csv,.txt,.pdf,image/*" hidden></label></div>`);
  }

  /* PDF da fatura: lê o texto no próprio aparelho (pdf.js, carregado só quando preciso). Nada do arquivo sai do navegador. */
  async function carregarPdfJs() {
    if (!window.pdfjsLib) { window.pdfjsLib = await import('./vendor/pdfjs/pdf.min.js?v=109'); window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js?v=109'; }
    return window.pdfjsLib;
  }
  /* Print ou foto da fatura: o texto é lido no próprio aparelho (OCR, nada sai do app). Baixa os arquivos de leitura só na primeira vez. */
  let ocrTrab = null;
  async function carregarOcr() {
    if (!window.Tesseract) await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'vendor/ocr/tesseract.min.js?v=111'; sc.onload = ok; sc.onerror = () => no(new Error('ocr')); document.head.appendChild(sc); });
    if (!ocrTrab) ocrTrab = await window.Tesseract.createWorker('por', 1, { workerPath: 'vendor/ocr/worker.min.js', corePath: 'vendor/ocr/tesseract-core-lstm.wasm.js', langPath: 'vendor/ocr', workerBlobURL: false, gzip: true });
    return ocrTrab;
  }
  async function lerImagem(bytes) {
    const img = await createImageBitmap(new Blob([bytes])); const esc2 = Math.min(2.5, Math.max(1, 1800 / img.width));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * esc2); cv.height = Math.round(img.height * esc2);
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0, cv.width, cv.height);
    const px = cx.getImageData(0, 0, cv.width, cv.height); let soma = 0;
    for (let i = 0; i < px.data.length; i += 4) { const g = px.data[i] * .3 + px.data[i + 1] * .59 + px.data[i + 2] * .11; px.data[i] = px.data[i + 1] = px.data[i + 2] = g; soma += g; }
    if (soma / (px.data.length / 4) < 120) for (let i = 0; i < px.data.length; i += 4) { px.data[i] = px.data[i + 1] = px.data[i + 2] = 255 - px.data[i]; } /* tela escura (modo noturno do banco): inverte para letra escura em fundo claro */
    cx.putImageData(px, 0, 0);
    const t = await carregarOcr(); const r = await t.recognize(cv);
    return F.lerFaturaPDF(String(r.data.text || '').split('\n'));
  }
  /* Qualquer arquivo: reconhece pelo conteúdo (PDF, print/foto, OFX, CSV/texto) e lê do jeito certo. */
  async function lerQualquer(arq, bytes) {
    const tipo = F.tipoDoArquivo(bytes, arq.name);
    if (tipo === 'copia') { aviso('Esse arquivo é uma cópia de segurança. Para voltar os dados, use "Restaurar uma cópia" em Mais opções.'); return null; }
    if (tipo === 'pdf') { aviso('Lendo o PDF…'); return lerPDF(bytes); }
    if (tipo === 'imagem') { aviso('Lendo a imagem… na primeira vez demora um pouco mais.', 'ok'); return lerImagem(bytes); }
    const texto = F.textoArquivo(bytes);
    if (tipo === 'ofx') return F.lerOFX(texto);
    const csv = F.lerCSV(texto); if (csv.length) return csv;
    const fat = F.lerFaturaPDF(texto.split('\n')); return fat.length ? fat : csv; /* texto copiado de uma fatura */
  }
  async function lerPDF(bytes) {
    const lib = await carregarPdfJs(); const pdf = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise; const linhas = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 30); p++) {
      const conteudo = await (await pdf.getPage(p)).getTextContent(); const grupos = [];
      conteudo.items.forEach((it) => { if (!it.str || !it.str.trim()) return; const y = Math.round(it.transform[5]); const g = grupos.find((x) => Math.abs(x.y - y) <= 3); if (g) g.itens.push(it); else grupos.push({ y, itens: [it] }); });
      grupos.sort((a, b) => b.y - a.y).forEach((g) => linhas.push(g.itens.sort((a, b) => a.transform[4] - b.transform[4]).map((it) => it.str.trim()).join(' ')));
    }
    return F.lerFaturaPDF(linhas);
  }

  /* uma data que caia na fatura do mês pedido (vm = mês do vencimento) */
  function dataNaFatura(cartao, vm) {
    const t = new Date(vm + '-28T12:00:00');
    for (let i = 0; i < 75; i++) { const iso = F.hojeISO(t); if (F.faturaDe(cartao, iso).mes === vm) return iso; t.setDate(t.getDate() - 1); }
    return null;
  }
  function importar(texto, nome, pronto) {
    if (leitura()) { formAssinar(); return; }
    const lido = pronto || (/\.csv$|\.txt$/i.test(nome) || !/<STMTTRN>/i.test(texto) ? F.lerCSV(texto) : F.lerOFX(texto));
    const lista = lido.slice(0, 400);
    if (!lista.length) { aviso('Não encontrei lançamentos nesse arquivo. Confira se é o extrato ou a fatura (PDF, print, OFX ou CSV).'); return; }
    const d = D(); const contas = d.contas.map((c) => [c.id, c.nome]).concat(d.cartoes.map((c) => ['c:' + c.id, '💳 ' + c.nome]));
    const bancoLido = lido.banco ? F.BANCOS.find((b) => b[0] === lido.banco) : null;
    const doBanco = bancoLido && d.cartoes.find((c) => { const v = F.bancoVisual(c.nome); return v && v.id === bancoLido[0]; });
    const inicial = !lido.cartao ? contas[0][0] : doBanco ? 'c:' + doBanco.id : bancoLido || !d.cartoes.length ? 'novo' : 'c:' + (d.cartoes.some((c) => c.id === V.cartao) ? V.cartao : d.cartoes[0].id);
    const diaVenc = lido.vencimento ? Number(lido.vencimento.slice(8, 10)) : 10; const diaFecha = lido.fechamento || ((diaVenc - 8 + 29) % 30) + 1;
    /* a pessoa diz de que mês é a fatura; começa no vencimento lido do arquivo ou no mês que está na tela */
    const mesIni = lido.vencimento ? lido.vencimento.slice(0, 7) : V.fmes || F.mesDe(F.hojeISO());
    const meses = [...new Set(Array.from({ length: 16 }, (_, i) => F.somaMes(F.mesDe(F.hojeISO()), 3 - i)).concat(mesIni))].sort().reverse();
    const opcCat = (tipo, sel) => catsDe(tipo).filter((c) => c.nome !== 'Cartão').map((c) => `<option value="${esc(c.nome)}" ${c.nome === sel ? 'selected' : ''}>${esc(c.icone)} ${esc(c.nome)}</option>`).join('');
    const linhas = lista.map((l, i) => { const sug = F.sugerirCategoria(l.desc, l.tipo, d.lancs); return `<div class="imp-lin"><label class="imp-sel"><input type="checkbox" name="sel-${i}" checked aria-label="Importar ${esc(l.desc)}"><span class="imp-d"><b>${esc(l.desc)}${l.parcela ? ` <span class="selo">${l.parcela.n}/${l.parcela.de}</span>` : ''}</b><small>${DATA_CURTA(l.data)} · <span class="num ${l.tipo === 'receita' ? 'pos' : 'neg'}">${l.tipo === 'receita' ? '+' : '−'} ${F.brl(l.valor)}</span></small></span></label><select name="cat-${i}" aria-label="Categoria de ${esc(l.desc)}">${opcCat(l.tipo, sug)}</select></div>`; }).join('');
    const fatura = !!lido.cartao;
    const soma = F.arred(lista.filter((x) => x.tipo === 'despesa').reduce((t, x) => t + x.valor, 0));
    const pa = lista.filter((x) => x.tipo === 'despesa' && x.parcela); const falta = F.arred(pa.reduce((t, x) => t + x.valor * (x.parcela.de - x.parcela.n), 0));
    const creditos = F.arred(lista.filter((x) => x.tipo === 'receita').reduce((t, x) => t + x.valor, 0));
    const dif = lido.total ? F.arred(lido.total - (soma - creditos)) : 0;
    const dadosCartao = lido.limite ? `<br>Do arquivo: limite ${F.brl(lido.limite)}${lido.disponivel !== undefined ? `, disponível ${F.brl(lido.disponivel)}` : ''}${lido.fechamento ? `, fecha dia ${lido.fechamento}` : ''}. O cartão será atualizado.` : '';
    const resumo = `<div class="rep-resumo"><b>${lista.length} ${lista.length === 1 ? 'item lido' : 'itens lidos'}, somando ${F.brl(soma)}</b>${pa.length ? `<br>${pa.length} parceladas. Ainda faltam ${F.brl(falta)} nas próximas faturas.` : ''}${dadosCartao}</div>${dif ? `<p class="erro-dlg" role="alert">Atenção: o PDF diz que o total é ${F.brl(lido.total)}, mas li ${F.brl(soma - creditos)}${creditos ? ` (compras menos ${F.brl(creditos)} de créditos)` : ''} (diferença de ${F.brl(Math.abs(dif))}). Confira os itens abaixo antes de importar.</p>` : lido.total ? '<p class="erro-dlg ok" role="status">A soma bate com o total da fatura.</p>' : ''}`;
    const destino = fatura
      ? campo('1. De qual banco é esta fatura?', radios('conta', d.cartoes.map((c) => ['c:' + c.id, '💳 ' + c.nome]).concat([['novo', '➕ Outro banco']]), inicial))
        + `<div data-novo ${inicial === 'novo' ? '' : 'hidden'}>${campo('Qual banco?', `<select name="banco">${F.BANCOS.map((b) => `<option value="${b[0]}" ${bancoLido && b[0] === bancoLido[0] ? 'selected' : ''}>${esc(b[1])}</option>`).join('')}</select>`)}<div class="duas">${campo('Dia que fecha', `<input name="fecha" type="number" min="1" max="31" inputmode="numeric" value="${diaFecha}">`)}${campo('Dia que vence', `<input name="vence" type="number" min="1" max="31" inputmode="numeric" value="${diaVenc}">`)}</div></div>`
        + campo('2. De que mês ela é? (mês do vencimento)', `<select name="mesfat">${meses.map((x) => `<option value="${x}" ${x === mesIni ? 'selected' : ''}>${esc(nomeMes(x))}</option>`).join('')}</select>`)
        + campo('3. Você já pagou?', radios('paga', [['nao', 'Ainda não'], ['sim', 'Paguei agora'], ['fora', 'Já paguei, não mexer no saldo']], lido.paga ? 'fora' : 'nao'))
        + `<div data-pagou hidden>${campo('De qual conta saiu o dinheiro?', radios('pagou', d.contas.map((x) => [x.id, x.nome]), d.contas[0].id))}</div>`
      : campo('De qual conta é este extrato?', radios('conta', contas, inicial));
    abrir(fatura ? 'Conferir a fatura' : `Importar ${lista.length} lançamentos`, `${resumo}${destino}
      ${lista.some((x) => x.parcela) ? troca('futuras', 'Já lançar as parcelas que faltam nos próximos meses', true) : ''}
      ${pronto ? '' : troca('inverter', 'Neste arquivo as compras do cartão aparecem como valores positivos', false)}
      <h3 class="vm-tit">Confira os itens</h3><p class="mut">Desmarque o que não for compra. Repetidos são ignorados.</p>
      <div class="card linhas imp-lista">${linhas}</div>
      <div class="botoes rodape-form"><button class="btn sec" type="button" data-fechar>Cancelar</button><button class="btn" type="submit">Importar</button></div>`,
    (fd) => {
      let conta = fd.get('conta');
      if (conta === 'novo') { /* fatura de um banco que ainda não tinha cartão cadastrado: cria o cartão */
        const b = F.BANCOS.find((x) => x[0] === fd.get('banco')) || F.BANCOS[0]; const dia = (v, p) => Math.min(31, Math.max(1, parseInt(v, 10) || p));
        let c = d.cartoes.find((x) => { const v = F.bancoVisual(x.nome); return v && v.id === b[0]; });
        if (!c) { c = { id: uid(), nome: b[1], limite: 0, fechamento: dia(fd.get('fecha'), diaFecha), vencimento: dia(fd.get('vence'), diaVenc), cor: b[3] }; d.cartoes.push(c); }
        conta = 'c:' + c.id;
      }
      const cartao = F.ehCartao({ conta }); const inverter = !!fd.get('inverter');
      /* Repetido: mesmo código do banco (ref/FITID) na mesma conta; sem código, mesma data, valor, descrição e conta.
         Com código, duas compras iguais no mesmo dia entram as duas. */
      const chave = (l) => `${l.data}|${l.valor}|${l.desc}|${l.conta}`; const chRef = (l) => `${l.conta}|${l.ref}`;
      const ja = new Set(d.lancs.filter((l) => !l.ref).map(chave)); const jaRef = new Set(d.lancs.filter((l) => l.ref).map(chRef)); let n = 0; let ignorados = 0;
      const repetido = (x) => (x.ref ? jaRef.has(chRef(x)) || ja.has(chave(x)) : ja.has(chave(x)) || d.lancs.some((l) => l.ref && chave(l) === chave(x)));
      const marcar = (x) => { if (x.ref) jaRef.add(chRef(x)); else ja.add(chave(x)); };
      lista.forEach((l, i) => {
        if (!fd.get('sel-' + i)) return;
        const tipo = inverter ? (l.tipo === 'receita' ? 'despesa' : 'receita') : l.tipo;
        const credito = cartao && tipo === 'receita';
        if (credito && !pronto) return; /* no OFX/CSV a entrada no cartão é o pagamento; no PDF os pagamentos já ficaram de fora, então é estorno */
        const x = { ...l, tipo, id: uid(), conta, boleto: false, pago: !cartao, categoria: fd.get('cat-' + i) || 'Outros' };
        if (credito) Object.assign(x, { tipo: 'despesa', valor: -x.valor, categoria: 'Outros', desc: `Crédito: ${x.desc}` }); /* abate do total da fatura */
        /* tudo desta fatura cai no mês escolhido: quem já estava nele mantém a data da compra */
        const cc = cartao ? d.cartoes.find((y) => y.id === F.idCartao({ conta })) : null; const vm = fd.get('mesfat') || (lido.vencimento || '').slice(0, 7);
        if (cc && vm && F.faturaDe(cc, x.data).mes !== vm) { const nova = dataNaFatura(cc, vm); if (nova) { x.nota = `Compra de ${DATA_CURTA(x.data)}`; x.data = nova; } }
        if (l.parcela) {
          delete x.parcela;
          const base = x.desc; const serie = uid(); Object.assign(x, { desc: `${base} (${l.parcela.n}/${l.parcela.de})`, serie, n: l.parcela.n, de: l.parcela.de, modoSerie: 'parcelado', freq: 'mes' });
          if (repetido(x)) { ignorados++; return; }
          marcar(x); d.lancs.push(x); n++;
          if (fd.get('futuras')) for (let k = 1; k <= l.parcela.de - l.parcela.n; k++) {
            const y = { ...x, ref: x.ref ? x.ref.replace(`|${l.parcela.n}/${l.parcela.de}|`, `|${l.parcela.n + k}/${l.parcela.de}|`) : undefined, id: uid(), data: dataSerie(x.data, 'mes', k), pago: false, n: l.parcela.n + k, desc: `${base} (${l.parcela.n + k}/${l.parcela.de})` };
            if (repetido(y)) continue; marcar(y); d.lancs.push(y); n++;
          }
          return;
        }
        if (repetido(x)) { ignorados++; return; }
        marcar(x); d.lancs.push(x); n++;
      });
      if (cartao && fd.get('mesfat')) {
        const cid = F.idCartao({ conta }); const vm = fd.get('mesfat'); V.cartao = cid; V.fmes = vm; V.tela = 'cartoes';
        if (fd.get('paga') === 'sim') { /* dá baixa na fatura inteira e registra o pagamento uma vez só (igual ao botão Pagar fatura) */
          const f = F.faturas(d.lancs, d.cartoes).find((x) => x.cartaoId === cid && x.mes === vm);
          if (f) {
            f.itens.forEach((x) => { x.pago = true; });
            const nome = `Fatura ${d.cartoes.find((x) => x.id === cid).nome} ${vm.slice(5)}/${vm.slice(0, 4)}`;
            if (!d.lancs.some((x) => x.desc === nome && x.categoria === 'Cartão')) d.lancs.push({ id: uid(), tipo: 'despesa', desc: nome, valor: f.aberto || f.total, data: F.hojeISO(), categoria: 'Cartão', conta: fd.get('pagou'), pago: true, ignorar: true, boleto: false });
          }
        }
      }
      if (cartao) {
        const c = d.cartoes.find((x) => x.id === F.idCartao({ conta }));
        if (fd.get('paga') === 'fora') { const f = F.faturas(d.lancs, d.cartoes).find((x) => x.cartaoId === c.id && x.mes === fd.get('mesfat')); if (f) f.itens.forEach((x) => { x.pago = true; }); }
        if (lido.limite) { c.limite = lido.limite; if (lido.fechamento) c.fechamento = lido.fechamento; if (lido.vencimento) c.vencimento = diaVenc; if (lido.disponivel !== undefined) c.ajuste = F.arred(lido.disponivel - (c.limite - F.limiteUsado(d.lancs, c.id))); }
      }
      salvar(); render(); aviso(`${n} lançamentos importados${ignorados ? ` (${ignorados} repetidos ignorados)` : ''}.`);
    }, (f) => { const nv = f.querySelector('[data-novo]'); if (nv) f.querySelectorAll('input[name=conta]').forEach((r) => r.addEventListener('change', () => { nv.hidden = (f.querySelector('input[name=conta]:checked') || {}).value !== 'novo'; }));
      const p = f.querySelector('[data-pagou]'); if (p) f.querySelectorAll('input[name=paga]').forEach((r) => r.addEventListener('change', () => { p.hidden = f.paga.value !== 'sim'; })); });
  }

  /* ---------- exemplo ---------- */
  function exemplo() {
    const hoje = new Date(); const mes = F.mesDe(F.hojeISO()); const ant = F.somaMes(mes, -1); const prox = F.somaMes(mes, 1);
    const dia = (x, n) => `${x}-${String(n).padStart(2, '0')}`; const hd = hoje.getDate();
    const mk = (o) => ({ id: uid(), boleto: false, pago: true, nota: '', ...o });
    const cNu = uid(); const cIt = uid(); const cEm = uid();
    S.dados.pessoal = { ...vazio(), contas: [{ id: 'banco', nome: 'Conta corrente', saldoInicial: 1200, cor: '#2D4BFF' }, { id: 'carteira', nome: 'Carteira', saldoInicial: 150, cor: '#10B981' }, { id: 'poup', nome: 'Poupança', saldoInicial: 3000, cor: '#8A3DFF' }],
      cartoes: [{ id: cNu, nome: 'Nubank', limite: 6000, fechamento: 25, vencimento: 5, cor: '#8A3DFF' }, { id: cIt, nome: 'Itaú Platinum', limite: 9000, fechamento: 10, vencimento: 17, cor: '#F59E0B' }],
      orcamentos: { Mercado: 800, Lazer: 300, Transporte: 400 }, ativos: [{ id: uid(), nome: 'Caixinha do banco', classe: 'rf', atual: 3200, reserva: true, aportes: [{ data: dia(mes, 1), valor: 3000 }] }, { id: uid(), nome: 'Tesouro Selic', classe: 'tesouro', atual: 5150, aportes: [{ data: dia(mes, 1), valor: 5000 }] }, { id: uid(), nome: 'Fundo imobiliário', classe: 'fiis', atual: 1180, qtd: 12, aportes: [{ data: dia(mes, 1), valor: 1200 }] }], objetivos: [{ id: uid(), nome: 'Viagem de férias', meta: 6000, guardado: 2400, prazo: F.somaMes(mes, 8) }, { id: uid(), nome: 'Reserva de emergência', meta: 15000, guardado: 3000, prazo: '' }],
      lancs: [
        mk({ tipo: 'receita', desc: 'Salário', valor: 5800, data: dia(mes, 5), categoria: 'Salário', conta: 'banco' }),
        mk({ tipo: 'despesa', desc: 'Aluguel', valor: 1650, data: dia(mes, 8), categoria: 'Moradia', conta: 'banco' }),
        mk({ tipo: 'despesa', desc: 'Conta de luz', valor: 189.4, data: dia(mes, Math.min(28, hd + 3)), categoria: 'Moradia', conta: 'banco', boleto: true, pago: false }),
        mk({ tipo: 'despesa', desc: 'Internet', valor: 119.9, data: dia(mes, Math.max(1, hd - 2)), categoria: 'Moradia', conta: 'banco', boleto: true, pago: false }),
        mk({ tipo: 'despesa', desc: 'Supermercado', valor: 412.35, data: dia(mes, 12), categoria: 'Mercado', conta: 'c:' + cNu, pago: false }),
        mk({ tipo: 'despesa', desc: 'Restaurante', valor: 96.5, data: dia(mes, 14), categoria: 'Alimentação', conta: 'c:' + cNu, pago: false }),
        mk({ tipo: 'despesa', desc: 'Netflix', valor: 55.9, data: dia(mes, 3), categoria: 'Assinaturas', conta: 'c:' + cIt, pago: false }),
        mk({ tipo: 'despesa', desc: 'Combustível', valor: 210, data: dia(mes, 9), categoria: 'Transporte', conta: 'c:' + cIt, pago: false }),
        mk({ tipo: 'despesa', desc: 'Cinema', valor: 78, data: dia(mes, 15), categoria: 'Lazer', conta: 'carteira' }),
        mk({ tipo: 'despesa', desc: 'Farmácia', valor: 134.2, data: dia(ant, 20), categoria: 'Saúde', conta: 'c:' + cIt }),
        mk({ tipo: 'receita', desc: 'Salário', valor: 5800, data: dia(ant, 5), categoria: 'Salário', conta: 'banco' }),
        mk({ tipo: 'despesa', desc: 'Aluguel', valor: 1650, data: dia(ant, 8), categoria: 'Moradia', conta: 'banco' }),
        mk({ tipo: 'despesa', desc: 'Notebook (1/3)', valor: 1100, data: dia(mes, 9), categoria: 'Outros', conta: 'c:' + cIt, pago: false }),
        mk({ tipo: 'despesa', desc: 'Notebook (2/3)', valor: 1100, data: dia(prox, 9), categoria: 'Outros', conta: 'c:' + cIt, pago: false }),
        mk({ tipo: 'transf', desc: 'Transferência', valor: 500, data: dia(mes, 6), categoria: 'Transferência', conta: 'banco', destino: 'poup' }),
      ] };
    S.dados.empresa = { ...vazio(), contas: [{ id: 'pj', nome: 'Conta PJ', saldoInicial: 8000, cor: '#2D4BFF' }, { id: 'caixa', nome: 'Caixa da loja', saldoInicial: 600, cor: '#10B981' }],
      cartoes: [{ id: cEm, nome: 'Cartão Empresa', limite: 15000, fechamento: 20, vencimento: 28, cor: '#0D0D0F' }],
      orcamentos: { Marketing: 1000, Fornecedores: 5000 }, objetivos: [{ id: uid(), nome: 'Caixa para expansão', meta: 30000, guardado: 8000, prazo: '' }],
      lancs: [
        mk({ tipo: 'receita', desc: 'Vendas da semana', valor: 12400, data: dia(mes, 6), categoria: 'Vendas', conta: 'pj' }),
        mk({ tipo: 'receita', desc: 'Serviço de manutenção', valor: 3200, data: dia(mes, 11), categoria: 'Serviços', conta: 'pj' }),
        mk({ tipo: 'despesa', desc: 'Fornecedor de peças', valor: 4300, data: dia(mes, Math.min(28, hd + 5)), categoria: 'Fornecedores', conta: 'pj', boleto: true, pago: false }),
        mk({ tipo: 'despesa', desc: 'Pró-labore', valor: 3500, data: dia(mes, 5), categoria: 'Folha e pró-labore', conta: 'pj' }),
        mk({ tipo: 'despesa', desc: 'Anúncios online', valor: 780, data: dia(mes, 10), categoria: 'Marketing', conta: 'c:' + cEm, pago: false }),
        mk({ tipo: 'despesa', desc: 'Imposto do Simples', valor: 1250, data: dia(mes, Math.min(28, hd + 1)), categoria: 'Impostos', conta: 'pj', boleto: true, pago: false }),
        mk({ tipo: 'receita', desc: 'Vendas do mês anterior', valor: 14800, data: dia(ant, 10), categoria: 'Vendas', conta: 'pj' }),
        mk({ tipo: 'despesa', desc: 'Fornecedor de peças', valor: 3900, data: dia(ant, 12), categoria: 'Fornecedores', conta: 'pj' }),
      ] };
    mesclarEmpresa(S); S.guia = true; V.cartao = null; V.fmes = null; salvar(); render(); aviso('Dados de exemplo carregados.');
  }

  /* ---------- ações ---------- */
  /* Adiantar: ao pagar uma parcela de dívida parcelada (empréstimo, boleto parcelado) que ainda tem outras pela frente, oferece quitar tudo de uma vez. */
  function quitarTudo(itens) { itens.forEach((x) => { x.pago = true; x.nota = ((x.nota || '') + ' · Quitado antecipadamente em ' + DATA_CURTA(F.hojeISO())).replace(/^ · /, ''); }); }
  function baixarComQuitacao(l, depois) {
    const d = D(); const restam = l && l.serie && l.tipo === 'despesa' && l.modoSerie === 'parcelado' ? d.lancs.filter((x) => x.serie === l.serie && !x.pago && x.id !== l.id && x.data >= l.data) : [];
    if (!restam.length) { l.pago = true; depois(false); return; }
    const todas = [l].concat(restam); const tot = F.arred(todas.reduce((t, x) => t + x.valor, 0)); const nome = String(l.desc).replace(/ \(\d+\/\d+\)$/, '');
    abrir('Pagar parcela ou quitar tudo?', `<p class="rep-resumo"><b>${esc(nome)}</b> ainda tem <b>${restam.length}</b> ${restam.length === 1 ? 'parcela' : 'parcelas'} depois desta.</p>
      <div class="acoes-col"><button class="btn" type="button" data-q="uma">Pagar só esta parcela · ${m(l.valor)}</button><button class="btn sec" type="button" data-q="tudo">Quitar tudo agora · ${todas.length} parcelas, ${m(tot)}</button></div>
      <small class="mut">Quitar marca todas as parcelas como pagas e a dívida deixa de aparecer nas próximas contas. Se o banco deu desconto por adiantar, ajuste o valor depois em Editar.</small>`, null, (f) => {
      f.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.q === 'tudo') quitarTudo(todas); else l.pago = true;
        dlg.close(); depois(b.dataset.q === 'tudo' ? todas.length : 0);
      }));
    });
  }
  function pagarItem(tipo, id) {
    const d = D();
    if (tipo === 'fatura') { formPagarFatura(id); return; }
    const l = d.lancs.find((x) => x.id === id); if (!l) return;
    baixarComQuitacao(l, (n) => { salvar(); render(); aviso(n ? `Dívida quitada: ${n} parcelas pagas.` : 'Marcado como pago.'); });
  }
  function exportar() {
    const d = D(); const linhas = ['data;descricao;categoria;conta;tipo;valor;pago'];
    d.lancs.filter((l) => F.mesDe(l.data) === V.mes).sort((a, b) => a.data.localeCompare(b.data)).forEach((l) => linhas.push([l.data, `"${(l.desc || '').replace(/"/g, '""')}"`, l.categoria, nomeConta(l.conta), l.tipo, String(l.valor).replace('.', ','), l.pago ? 'sim' : 'não'].join(';')));
    baixar(new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv;charset=utf-8' }), `lepvi-financas-${V.mes}.csv`);
  }
  function baixar(blob, nome) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

  document.addEventListener('click', (ev) => {
    const ol = ev.target.closest('[data-olho]');
    if (ol) { const i = ol.parentElement.querySelector('input'); const ver = i.type === 'password'; i.type = ver ? 'text' : 'password'; ol.setAttribute('aria-pressed', String(ver)); ol.setAttribute('aria-label', ver ? 'Ocultar a senha' : 'Mostrar a senha'); ol.innerHTML = svg(ver ? EYE_OFF : EYE); return; }
    const t = ev.target.closest('[data-acao],[data-tela],[data-perfil]'); if (!t) return;
    if (t.dataset.tela) { if (t.tagName === 'A') ev.preventDefault(); ir(t.dataset.tela); return; } /* o logo só volta ao Início; sem recarregar a página (recarregar pedia o PIN de novo) */
    if (t.dataset.perfil) { S.perfil = t.dataset.perfil; V.cartao = null; V.fmes = null; salvar(); render(); return; }
    const d = D(); const id = t.dataset.id; const a = t.dataset.acao;
    const acoes = {
      acess: () => formAcess(),
      instalar: () => instalar(),
      busca: () => formBusca(),
      compartilhar: () => formCompartilhar(),
      notif: () => formNotif(),
      config: () => formConfig(),
      tags: () => formTags(),
      ajuda: () => formAjuda(),
      indicar: () => indicarAmigo(),
      'ver-guia': () => { S.guia = false; salvar(); ir('inicio'); },
      'ir-contas': () => ir('mais'),
      receber: () => formReceber(),
      projecao: () => formProjecao(),
      reserva: () => formReserva(),
      'calc-trabalho': () => formCalcTrabalho(),
      desempenho: () => formDesempenho(),
      dividas: () => formDividas(),
      mei: () => formMei(),
      modelos: () => formModelos(),
      assinaturas: () => formAssinaturas(),
      simulador: () => formSimulador(),
      desafio: () => formDesafio(),
      pin: () => formPin(),
      revisar: () => formRevisar(),
      divisoes: () => formDivisoes(),
      'captura-config': () => formCaptura(),
      openfinance: () => formOpenFinance(),
      'como-exportar': () => formComoExportar(),
      assinar: () => formAssinar(),
      sair: () => sair(),
      'conta-menu': () => menuConta(),
      perfil: () => ir('perfil'),
      'trocar-foto': () => $('#foto-arq').click(),
      'remover-foto': async () => { try { const r = await api('preferencias', { foto: null }); USER.info = r.usuario; render(); aviso('Foto removida.'); } catch (e) { aviso(e.message); } },
      senha: () => formSenha(),
      'dois-passos': () => formDoisPassos(),
      'corrigir-saldo': () => formCorrigirSaldo(),
      personalizar: () => formPersonalizar(),
      categorias: () => formCategorias(),
      oauth: () => { try { sessionStorage.setItem(IDA_OAUTH, '1'); } catch (e) { /* sem armazenamento */ } window.location.href = 'api/oauth.php?a=iniciar&p=' + encodeURIComponent(t.dataset.p); },
      'excluir-conta': () => formExcluirConta(),
      'sair-outros': () => sairOutros(),
      'auth-entrar': () => { V.auth = 'entrar'; V.msg = ''; render(); },
      'auth-esqueci': () => { V.auth = 'esqueci'; V.msg = ''; render(); },
      'auth-cadastro': () => { V.auth = 'cadastro'; V.msg = ''; render(); },
      olho: () => { S.oculto = !S.oculto; salvar(); render(); },
      mais: () => ir('mais'),
      mes: () => { V.mes = F.somaMes(V.mes, +t.dataset.d); render(); },
      fmes: () => { V.fmes = F.somaMes(V.fmes, +t.dataset.d); V.sel = null; render(); },
      'fmes-hoje': () => { V.fmes = null; V.sel = null; render(); },
      dia: () => { V.dia = t.dataset.d; render(); },
      'quitar-serie': async () => { const abertas = d.lancs.filter((l) => l.serie === id && !l.pago); if (!abertas.length) return; const tot = F.arred(abertas.reduce((t, l) => t + l.valor, 0)); if (!(await confirmar('Quitar tudo?', `${abertas.length} ${abertas.length === 1 ? 'parcela será marcada como paga' : 'parcelas serão marcadas como pagas'}, no total de ${F.brl(tot)}. ${F.ehCartao(abertas[0]) ? 'Elas saem das próximas faturas e o limite do cartão é liberado. Nenhum saldo de conta muda aqui.' : 'O valor sai do saldo da conta agora.'} Se o banco deu desconto, ajuste depois em Editar.`, 'Quitar tudo'))) return; quitarTudo(abertas); salvar(); render(); aviso(`Dívida quitada: ${abertas.length} ${abertas.length === 1 ? 'parcela paga' : 'parcelas pagas'}.`); },
      'encerrar-serie': async () => { if (!(await confirmar('Encerrar esta conta?', 'Os meses que ainda não foram pagos serão removidos. Os já pagos continuam.', 'Encerrar'))) return; const hoje = F.hojeISO(); d.lancs = d.lancs.filter((l) => !(l.serie === id && l.data >= hoje && !l.pago)); salvar(); render(); aviso('Série encerrada.'); },
      'excluir-serie': async () => { const todos = d.lancs.filter((l) => l.serie === id); if (!(await confirmar('Excluir esta conta que se repete?', `Serão apagados todos os ${todos.length} lançamentos dela, inclusive os já pagos. Não dá para desfazer.`, 'Excluir'))) return; soltarAnexos(todos); d.lancs = d.lancs.filter((l) => l.serie !== id); salvar(); render(); aviso('Conta excluída.'); },
      'rap-despesa': () => formLanc({}, 'despesa'),
      'rap-receita': () => formLanc({}, 'receita'),
      'rap-transf': () => formLanc({}, 'transf'),
      'rap-fatura': () => pagarFaturaRapido(),
      filtro: () => { V.filtro = t.dataset.v; render(); },
      assistente: () => formAssistente(),
      'ver-cat': () => formGastosCat(t.dataset.cat, t.dataset.grp),
      'ver-extrato': () => { V.bsel = t.dataset.id || 'todos'; V.bf = 'tudo'; ir('banco'); },
      'banco-sel': () => { V.bsel = t.dataset.id; render(); },
      'banco-f': () => { V.bf = t.dataset.v; render(); },
      'banco-atualizar': async () => { t.disabled = true; t.textContent = 'Atualizando…'; try { await api('conexao_sincronizar', {}); await carregarConexoes(); await carregarCapturas(); aviso('Banco atualizado.'); } catch (e) { aviso(e.message || 'Não deu para atualizar agora.'); } render(); },
      'limpar-busca': () => { V.q = ''; render(); },
      'ver-tipo': () => { V.filtro = t.dataset.v; V.sub = 'todos'; V.q = ''; ir('lancs'); },
      sub: () => { V.sub = t.dataset.v; render(); },
      plano: () => { V.plano = t.dataset.v; render(); },
      reltipo: () => { V.reltipo = t.dataset.v; render(); },
      'parcela-anterior': () => {
        const todos = d.lancs.filter((l) => l.serie === id).sort((x, y) => (x.n || 0) - (y.n || 0)); const p = todos[0]; if (!p || !(p.n > 1)) return;
        const n = p.n - 1; const base = String(p.desc).replace(/ \(\d+\/\d+\)$/, '');
        d.lancs.push({ ...p, id: uid(), n, data: dataSerie(p.data, 'mes', -1), pago: true, desc: `${base} (${n}/${p.de})`, divisao: undefined });
        salvar(); render(); aviso(`Parcela ${n} de ${p.de} lançada como paga.`);
      },
      recfiltro: () => { V.recfiltro = t.dataset.v; render(); },
      recordem: () => { V.record = t.dataset.v; render(); },
      'mover-acabar': () => {
        const dd = D(); const mapa = {}; dd.lancs.filter((l) => l.serie && l.modoSerie !== 'parcelado').forEach((l) => { (mapa[l.serie] = mapa[l.serie] || []).push(l); });
        const hoje = F.hojeISO(); const sug = /casa decor|vidrominas|iphone|empr[eé]stimo|renner|claude/i;
        const series = Object.values(mapa).map((it) => { it.sort((x, y) => x.data.localeCompare(y.data)); const nome = String(it[0].desc).replace(/ \(\d+\/\d+\)$/, ''); return { id: it[0].serie, nome, it, falta: it.filter((x) => x.data >= hoje).length }; }).sort((x, y) => x.nome.localeCompare(y.nome));
        abrir('Quais contas vão acabar?', `<p class="mut">Marque as contas que têm fim (compras parceladas, empréstimos). Elas saem de "Fixas" e passam a mostrar "parcela 3 de 12". Depois, em Editar, ajuste "Quantas faltam".</p><div class="card linhas">${series.map((x) => `<label class="linha escolha-serie"><input type="checkbox" name="s" value="${esc(x.id)}" ${sug.test(x.nome) ? 'checked' : ''}><span class="l-t"><b>${esc(x.nome)}</b><small>${x.it.length} lançamentos · faltam ${x.falta}</small></span></label>`).join('')}</div><div class="botoes"><button class="btn" type="submit">Mover as marcadas</button></div>`,
        (fd) => {
          const ids = fd.getAll('s'); if (!ids.length) { aviso('Marque ao menos uma conta.'); return false; }
          const sem = (t) => String(t).replace(/ \(\d+\/\d+\)$/, '');
          ids.forEach((sid) => { const todos = dd.lancs.filter((l) => l.serie === sid); todos.forEach((l) => { l.modoSerie = 'parcelado'; }); const primeiro = todos.slice().sort((x, y) => x.data.localeCompare(y.data))[0]; ajustarSerie(primeiro, todos.length, sem); });
          salvar(); render(); aviso(`${ids.length} ${ids.length === 1 ? 'conta movida' : 'contas movidas'} para "Vão acabar".`);
        });
      },
      'menu-novo': () => menuNovo(),
      novo: () => formLanc({}, 'despesa'),
      'novo-boleto': () => formLanc({ boleto: true, pago: false, tipo: 'despesa' }, 'despesa'),
      'novo-no-cartao': () => formLanc({ conta: 'c:' + id }, 'cartao'),
      editar: () => formLanc(d.lancs.find((l) => l.id === id)),
      'sel-abrir': () => { V.sel = new Set(); render(); },
      'sel-sair': () => { V.sel = null; render(); },
      'sel-todos': () => { const bs = [...document.querySelectorAll('[data-acao=marcar]')]; const on = bs.some((b) => b.getAttribute('aria-pressed') !== 'true'); bs.forEach((b) => marcar(b, on)); },
      marcar: () => marcar(t, !V.sel.has(id)),
      'sel-cat': () => formCategoriaMassa(),
      'sel-excluir': async () => {
        const d = D(); const escolhidos = d.lancs.filter((l) => V.sel && V.sel.has(l.id));
        if (!escolhidos.length) { aviso('Marque pelo menos um lançamento.'); return; }
        const tot = F.arred(escolhidos.reduce((x, l) => x + l.valor, 0));
        if (!(await confirmar(`Excluir ${escolhidos.length} ${escolhidos.length === 1 ? 'lançamento' : 'lançamentos'}?`, `Serão apagados ${escolhidos.length} lançamentos, somando ${m(tot)}. Não dá para desfazer.`, 'Excluir'))) return;
        const ids = new Set(escolhidos.map((l) => l.id)); soltarAnexos(escolhidos); d.lancs = d.lancs.filter((l) => !ids.has(l.id)); V.sel = null; salvar(); render(); aviso(`${escolhidos.length} lançamentos excluídos.`);
      },
      'menu-lanc': () => menuLanc(d.lancs.find((l) => l.id === id)),
      alternar: () => {
        const l = d.lancs.find((x) => x.id === id);
        if (l.pago) { l.pago = false; salvar(); render(); aviso('Voltou para pendente.'); return; }
        baixarComQuitacao(l, (n) => { salvar(); render(); aviso(n ? `Dívida quitada: ${n} parcelas pagas.` : 'Marcado como pago/recebido.'); });
      },
      'novo-cartao': () => formCartao(),
      'editar-cartao': () => formCartao(d.cartoes.find((c) => c.id === id)),
      'sel-cartao': () => { V.cartao = id; V.sel = null; render(); },
      'nova-conta': () => formConta(),
      'editar-conta': () => formConta(d.contas.find((c) => c.id === id)),
      'editar-conta-1': () => formConta(d.contas[0]),
      pagar: () => pagarItem(t.dataset.tipo, id),
      'pagar-fatura': () => formPagarFatura(id),
      'apagar-fatura': () => apagarFatura(id),
      'marcar-paga': () => marcarFatura(id, true),
      'desmarcar-paga': () => marcarFatura(id, false),
      'novo-orc': () => formOrc(),
      'editar-orc': () => formOrc(id),
      'novo-obj': () => formObj(),
      'editar-obj': () => formObj(d.objetivos.find((o) => o.id === id)),
      'ver-patrimonio': () => { V.plano = 'pat'; ir('planejar'); },
      'novo-ativo': () => formAtivo(),
      'editar-ativo': () => formAtivo(d.ativos.find((k) => k.id === id)),
      'aporte-ativo': () => formAporteAtivo(d.ativos.find((k) => k.id === id)),
      'valor-ativo': () => formValorAtivo(d.ativos.find((k) => k.id === id)),
      'ativos-csv': () => baixar(new Blob(['\uFEFF' + F.ativosParaCSV(d.ativos)], { type: 'text/csv;charset=utf-8' }), 'lepvi-investimentos.csv'),
      aporte: () => formAporte(d.objetivos.find((o) => o.id === id)),
      'ir-pagar': () => { V.sub = 'apagar'; ir('lancs'); },
      'ir-devo': () => { V.sub = 'devo'; ir('lancs'); },
      'ir-lancs': () => { V.sub = 'todos'; ir('lancs'); },
      'ir-cartoes': () => ir('cartoes'),
      'ver-fatura': () => { const [cid, fm] = id.split('|'); V.cartao = cid; V.fmes = fm; ir('cartoes'); },
      'ir-rel': () => { V.plano = 'rel'; ir('planejar'); },
      'fechar-guia': () => { S.guia = true; salvar(); render(); },
      exportar,
      imprimir: () => { window.print(); },
      exemplo: async () => { if (!d.lancs.length || await confirmar('Carregar dados de exemplo?', 'Isso substitui os seus dados atuais pelos de exemplo.', 'Substituir')) exemplo(); },
      apagar: async () => { if (await confirmar('Apagar tudo?', 'Todos os seus lançamentos, contas e cartões serão apagados. Não dá para desfazer.', 'Apagar tudo')) { S.dados[S.perfil] = vazio(); V.cartao = null; salvar(); render(); aviso('Dados apagados.'); } },
      backup: () => { try { baixar(LFPdf.gerar(S, USER.info, F), `lepvi-financas-copia-${F.hojeISO()}.pdf`); aviso('Cópia de segurança baixada em PDF.'); } catch (e) { aviso('Não deu para gerar o PDF. Tente de novo.'); } },
    };
    if (acoes[a]) acoes[a]();
  });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'busca-rec') { V.recq = ev.target.value; if (corpoSeriesAtual) $('#lista-series').innerHTML = corpoSeriesAtual(); } if (ev.target.id === 'busca') { V.q = ev.target.value; $('#lista-lancs').innerHTML = listaLancs(); } });
  document.addEventListener('change', (ev) => {
    const alvo = ev.target;
    if (alvo.id === 'foto-arq') { processarFoto(alvo.files && alvo.files[0]); alvo.value = ''; return; }
    if (alvo.id === 'avisos-sw') { api('preferencias', { avisos: alvo.checked }).then((r) => { USER.info = r.usuario; aviso(r.usuario.avisos ? 'Avisos por e-mail ligados.' : 'Avisos por e-mail desligados.'); }).catch((e) => { alvo.checked = !alvo.checked; aviso(e.message); }); return; }
    if (alvo.id === 'lembrete-sw') { api('preferencias', { lembrete: alvo.checked }).then((r) => { USER.info = r.usuario; aviso(r.usuario.lembrete ? 'Lembrete ligado.' : 'Lembrete desligado.'); }).catch((e) => { alvo.checked = !alvo.checked; aviso(e.message); }); return; }
    if (alvo.id === 'resumo-sw') { api('preferencias', { resumo: alvo.checked }).then((r) => { USER.info = r.usuario; aviso(r.usuario.resumo ? 'Resumo semanal ligado.' : 'Resumo semanal desligado.'); }).catch((e) => { alvo.checked = !alvo.checked; aviso(e.message); }); return; }
    if (alvo.matches && alvo.matches('[data-mostrar]')) { alvo.closest('form').querySelectorAll('input[name=senha],input[name=nova],input[name=atual]').forEach((i) => { i.type = alvo.checked ? 'text' : 'password'; }); return; }
    const el = ev.target; if (!el.files || !el.files[0]) return;
    const arq = el.files[0]; const r = new FileReader();
    r.onload = () => {
      if (el.id === 'arq-ativos') { if (arq.size > 1048576) aviso('Arquivo grande demais (máximo 1 MB).'); else importarAtivos(String(r.result)); }
      if (el.id === 'arq') {
        lerQualquer(arq, r.result).then((lido) => { if (lido) importar(null, arq.name, lido); }).catch(() => aviso('Não consegui ler esse arquivo. Tente outro formato (PDF, OFX, CSV) ou um print mais nítido da fatura.'));
      }
      if (el.id === 'rest') { try { const n = String(arq.name).toLowerCase().endsWith('.pdf') ? LFPdf.lerDados(r.result) : JSON.parse(new TextDecoder().decode(r.result)); if (!n || typeof n !== 'object' || !n.dados || typeof n.dados !== 'object') throw 0; const ok = norm({ dados: n.dados, perfil: n.perfil }); S.dados = ok.dados; if (ok.perfil) S.perfil = ok.perfil; salvar(); render(); aviso('Cópia restaurada.'); } catch (e) { aviso('Arquivo de cópia inválido. Use o PDF (ou o arquivo antigo) da cópia de segurança.'); } }
    };
    if (el.id === 'rest' || el.id === 'arq') r.readAsArrayBuffer(arq); else r.readAsText(arq);
    el.value = '';
  });

  /* ---------- acessibilidade (baixa visão) ---------- */
  const ESCALAS = [100, 115, 130, 150, 175];
  const idxEscala = () => (S.escala != null ? S.escala : ({ normal: 0, grande: 2, enorme: 4 }[S.texto] ?? 0));
  function aplicarAcess() {
    const h = document.documentElement;
    const base = window.matchMedia && matchMedia('(min-width: 900px)').matches ? 1.2 : 1; // no computador o padrão já vem maior
    h.style.setProperty('--z', String(Math.round(base * ESCALAS[idxEscala()]) / 100));
    const tema = S.tema || 'claro';
    const escuro = tema === 'escuro' || (tema === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    h.dataset.esquema = escuro ? 'escuro' : 'claro';
    const forte = S.contraste != null ? S.contraste : window.matchMedia && matchMedia('(prefers-contrast: more)').matches;
    h.dataset.contraste = forte ? 'alto' : 'normal';
    h.dataset.movimento = S.semMovimento ? 'reduzido' : 'normal';
    h.dataset.destacar = S.destacar ? '1' : '0';
    const mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.content = escuro ? '#111216' : '#F2F1EE';
  }
  if (window.matchMedia) { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if ((S.tema || 'claro') === 'auto') aplicarAcess(); }); matchMedia('(min-width: 900px)').addEventListener('change', aplicarAcess); }
  function formAcess(foco) {
    const sol = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>';
    const lua = '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
    const tela = '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>';
    const volta = '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>';
    const tema = S.tema || 'claro'; const i = idxEscala();
    abrir('Acessibilidade', `
      <section><h3 class="a11y-t" id="a11y-tam">Tamanho do texto</h3><div class="a11y-passo" role="group" aria-labelledby="a11y-tam"><button type="button" data-z="-1" aria-label="Diminuir o texto" ${i === 0 ? 'disabled' : ''}>− A</button><output aria-live="polite">${ESCALAS[i]}%</output><button type="button" data-z="1" aria-label="Aumentar o texto" ${i === ESCALAS.length - 1 ? 'disabled' : ''}>A +</button></div></section>
      <section><h3 class="a11y-t" id="a11y-cor">Cores da plataforma</h3><div class="a11y-temas" role="radiogroup" aria-labelledby="a11y-cor">${[['claro', 'Claro', sol], ['escuro', 'Escuro', lua], ['auto', 'Automático', tela]].map(([k, t, d]) => `<button type="button" role="radio" aria-checked="${tema === k}" data-t="${k}">${svg(d)}${t}</button>`).join('')}</div></section>
      ${troca('semMovimento', 'Reduzir animações', !!S.semMovimento)}${troca('destacar', 'Destacar links e foco do teclado', !!S.destacar)}${troca('contraste', 'Alto contraste (preto, branco e bordas fortes)', document.documentElement.dataset.contraste === 'alto')}
      <button type="button" class="a11y-rest" data-a="padrao">${svg(volta)} Restaurar padrão</button>
      <p class="mut">As mudanças valem na hora e ficam salvas neste aparelho. Você também pode ampliar a página com o zoom do navegador.</p>`, null, (f) => {
      const aplica = (alvo) => { salvar(); aplicarAcess(); render(); formAcess(alvo); };
      f.querySelectorAll('[data-z]').forEach((b) => b.addEventListener('click', () => { S.escala = Math.max(0, Math.min(ESCALAS.length - 1, idxEscala() + Number(b.dataset.z))); S.texto = undefined; aplica(`[data-z="${b.dataset.z}"]`); }));
      f.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { S.tema = b.dataset.t; aplica(`[data-t="${b.dataset.t}"]`); }));
      f.addEventListener('change', () => { S.semMovimento = f.semMovimento.checked; S.destacar = f.destacar.checked; S.contraste = f.contraste.checked; salvar(); aplicarAcess(); render(); });
      $('[data-a=padrao]', f).addEventListener('click', () => { S.escala = undefined; S.texto = undefined; S.tema = undefined; S.semMovimento = undefined; S.destacar = undefined; S.contraste = undefined; aplica('[data-a=padrao]'); });
      if (foco) { const el = $(foco, f); if (el && !el.disabled) el.focus(); }
    });
  }
  aplicarAcess();
  iniciar();
  window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); pedidoInstalar = ev; });
  window.addEventListener('appinstalled', () => { pedidoInstalar = null; aviso('Aplicativo instalado. Procure o ícone na tela inicial.', 'ok'); });
  /* aplicativo instalado fica aberto por dias: procura versão nova ao voltar para ele e recarrega sozinho,
     nunca no meio de um formulário nem com algo ainda por salvar */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const tinha = !!navigator.serviceWorker.controller; let nova = false;
    const aplicar = () => { if (nova && !dlg.open && !enviando && !precisaEnviar) { nova = false; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (tinha) { nova = true; if (document.hidden) aplicar(); } });
    navigator.serviceWorker.register('sw.js').then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) { r.update().catch(() => {}); aplicar(); } })).catch(() => {});
  }
})();
