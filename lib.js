/* Lepvi Finanças: regras puras (sem tela), testadas em testes/lib.test.js */
(function (raiz) {
  /* Categorias com ícone e cor (como o Mobills). */
  const C = (nome, icone, cor) => ({ nome, icone, cor });
  const CATEGORIAS = {
    despesa: [C('Moradia', '🏠', '#5B6CFF'), C('Mercado', '🛒', '#F59E0B'), C('Alimentação', '🍽️', '#EF6C3C'), C('Transporte', '🚗', '#0EA5E9'), C('Saúde', '💊', '#10B981'), C('Educação', '🎓', '#8A3DFF'), C('Lazer', '🎬', '#EC4899'), C('Assinaturas', '📺', '#6366F1'), C('Impostos', '🏛️', '#64748B'), C('Fornecedores', '📦', '#0D9488'), C('Folha e pró-labore', '👥', '#7C3AED'), C('Marketing', '📣', '#C04DFF'), C('Cartão', '💳', '#334155'), C('Outros', '🧩', '#94A3B8')],
    receita: [C('Salário', '💼', '#10B981'), C('Vendas', '🛍️', '#2D4BFF'), C('Serviços', '🧰', '#0EA5E9'), C('Rendimentos', '📈', '#8A3DFF'), C('Reembolso', '↩️', '#F59E0B'), C('Outros', '🧩', '#94A3B8')],
  };
  const catInfo = (nome, tipo) => (CATEGORIAS[tipo] || CATEGORIAS.despesa).concat(CATEGORIAS.despesa, CATEGORIAS.receita).find((c) => c.nome === nome) || C(nome || 'Outros', '🧩', '#94A3B8');

  const arred = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const brl = (n) => arred(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pad = (n) => String(n).padStart(2, '0');
  const mesDe = (iso) => String(iso).slice(0, 7);
  const hojeISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function somaMes(mes, delta) {
    const [a, m] = mes.split('-').map(Number);
    const t = a * 12 + (m - 1) + delta;
    return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
  }

  function diaValido(mes, dia) {
    const [a, m] = mes.split('-').map(Number);
    return Math.min(dia, new Date(a, m, 0).getDate());
  }

  /* Compra no cartão: depois do fechamento cai na fatura do mês seguinte. Devolve mês e data de vencimento. */
  function faturaDe(cartao, dataISO) {
    const dia = Number(dataISO.slice(8, 10));
    const mesCompra = mesDe(dataISO);
    const mesFecha = dia > cartao.fechamento ? somaMes(mesCompra, 1) : mesCompra;
    // vencimento depois do fechamento fica no mesmo mês; senão, no mês seguinte
    const mesVenc = cartao.vencimento > cartao.fechamento ? mesFecha : somaMes(mesFecha, 1);
    return { mes: mesVenc, vencimento: `${mesVenc}-${pad(diaValido(mesVenc, cartao.vencimento))}` };
  }

  const ehCartao = (l) => typeof l.conta === 'string' && l.conta.startsWith('c:');
  const idCartao = (l) => l.conta.slice(2);

  /* Resumo do mês pela data da compra (competência). */
  /* movimento de conta que veio do banco (Open Finance ou aviso): fica só na tela "Extrato do banco"; a Larissa quer em Lançamentos e nos resumos só o que ela lança. Compra no cartão continua valendo. */
  const doExtrato = (l) => !ehCartao(l) && /veio d[oe] (banco|um aviso do banco)/i.test(l.nota || '');
  const conta_ = (l) => (l.tipo === 'receita' || l.tipo === 'despesa') && !l.ignorar && !doExtrato(l);
  function resumoMes(lancs, mes) {
    const doMes = lancs.filter((l) => mesDe(l.data) === mes && conta_(l));
    const soma = (f) => arred(doMes.filter(f).reduce((s, l) => s + l.valor, 0));
    const receitas = soma((l) => l.tipo === 'receita');
    const despesas = soma((l) => l.tipo === 'despesa');
    const porCategoria = {};
    doMes.filter((l) => l.tipo === 'despesa').forEach((l) => {
      porCategoria[l.categoria] = arred((porCategoria[l.categoria] || 0) + l.valor);
    });
    return {
      receitas, despesas, saldo: arred(receitas - despesas), porCategoria,
      recebido: soma((l) => l.tipo === 'receita' && l.pago), pago: soma((l) => l.tipo === 'despesa' && (l.pago || ehCartao(l))),
    };
  }

  /* Últimos n meses terminando em mesFim: para o gráfico de evolução. */
  function evolucao(lancs, mesFim, n = 6) {
    const meses = Array.from({ length: n }, (_, i) => somaMes(mesFim, i - (n - 1)));
    return meses.map((mes) => ({ mes, ...resumoMes(lancs, mes) }));
  }

  /* Orçamento por categoria: gasto do mês x limite. */
  function orcamentoMes(lancs, orcamentos, mes) {
    const gasto = resumoMes(lancs, mes).porCategoria;
    return Object.entries(orcamentos || {}).filter(([, v]) => v > 0).map(([cat, limite]) => {
      const g = gasto[cat] || 0;
      return { categoria: cat, limite, gasto: g, restante: arred(limite - g), pct: Math.round((g / limite) * 100) };
    }).sort((a, b) => b.pct - a.pct);
  }


  /* Ritmo do orçamento (só no mês corrente): quanto já devia ter gasto e para onde caminha. */
  function ritmoOrcamento(o, mes, hoje) {
    if (mesDe(hoje) !== mes) return null;
    const [a, m] = mes.split('-').map(Number); const dias = new Date(a, m, 0).getDate(); const dia = Math.min(dias, Number(hoje.slice(8, 10)));
    const esperado = arred(o.limite * dia / dias); const projecao = arred(o.gasto / dia * dias);
    return { esperado, projecao, adiantado: o.pct < 100 && projecao > o.limite };
  }
  /* 13º salário e férias, valores brutos (antes de INSS e IR). */
  function decimoTerceiro(salario, meses) {
    const m = Math.max(0, Math.min(12, Math.floor(meses))); const total = arred(salario * m / 12);
    const primeira = arred(total / 2); return { total, primeira, segunda: arred(total - primeira) };
  }
  function ferias(salario, dias, vender) {
    const gozo = vender ? Math.min(dias, 30) - 10 : Math.min(dias, 30);
    const base = arred(salario / 30 * Math.max(0, gozo)); const terco = arred(base / 3);
    const abono = vender ? arred(salario / 30 * 10 * 4 / 3) : 0;
    return { gozo: Math.max(0, gozo), base, terco, abono, total: arred(base + terco + abono) };
  }
  /* Meu desempenho do mês: quanto sobrou da renda e há quantos dias seguidos você lança. */
  function desempenho(lancs, mes, hoje) {
    const r = resumoMes(lancs, mes);
    const taxa = r.receitas > 0 ? Math.round((r.saldo / r.receitas) * 100) : null;
    const dias = new Set(lancs.map((l) => l.data)); let seq = 0; const d = new Date(hoje + 'T12:00:00');
    if (!dias.has(hoje)) d.setDate(d.getDate() - 1);
    while (dias.has(d.toISOString().slice(0, 10))) { seq++; d.setDate(d.getDate() - 1); }
    const nota = taxa === null ? null : taxa >= 20 ? 'ótimo' : taxa >= 10 ? 'bom' : taxa >= 0 ? 'atenção' : 'no vermelho';
    return { receitas: r.receitas, despesas: r.despesas, saldo: r.saldo, taxa, sequencia: seq, nota };
  }

  /* Faturas de cartão, agrupadas por cartão e mês de vencimento. */
  function faturas(lancs, cartoes) {
    const mapa = {};
    lancs.filter((l) => ehCartao(l) && l.tipo === 'despesa').forEach((l) => {
      const c = cartoes.find((x) => x.id === idCartao(l));
      if (!c) return;
      const f = faturaDe(c, l.data);
      const chave = `${c.id}|${f.mes}`;
      mapa[chave] = mapa[chave] || { cartaoId: c.id, cartao: c.nome, mes: f.mes, vencimento: f.vencimento, total: 0, aberto: 0, itens: [], paga: true };
      mapa[chave].total = arred(mapa[chave].total + l.valor);
      mapa[chave].itens.push(l);
      if (!l.pago) { mapa[chave].paga = false; mapa[chave].aberto = arred(mapa[chave].aberto + l.valor); }
    });
    return Object.values(mapa).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  }

  /* Tudo que ainda precisa ser pago: boletos/contas pendentes e faturas abertas. Ordenado por vencimento. */
  function aPagar(lancs, cartoes, hoje = hojeISO()) {
    const itens = [];
    lancs.filter((l) => l.tipo === 'despesa' && !ehCartao(l) && !l.pago).forEach((l) => {
      itens.push({ tipo: l.boleto ? 'boleto' : 'conta', id: l.id, titulo: l.desc, valor: l.valor, vencimento: l.data, categoria: l.categoria });
    });
    faturas(lancs, cartoes).filter((f) => !f.paga).forEach((f) => {
      itens.push({ tipo: 'fatura', id: `${f.cartaoId}|${f.mes}`, titulo: `Fatura ${f.cartao}`, valor: f.aberto, vencimento: f.vencimento });
    });
    return itens
      .map((i) => ({ ...i, atrasado: i.vencimento < hoje, dias: Math.round((new Date(i.vencimento) - new Date(hoje)) / 86400000) }))
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  }

  /* Limite usado = soma das compras ainda não pagas do cartão. */
  function limiteUsado(lancs, cartaoId) {
    return arred(lancs.filter((l) => ehCartao(l) && idCartao(l) === cartaoId && l.tipo === 'despesa' && !l.pago).reduce((s, l) => s + l.valor, 0));
  }

  /* Limite livre. O banco libera limite por regras dele; se a pessoa informar o número do banco, a diferença fica em "ajuste". */
  const disponivel = (lancs, c) => arred((Number(c.limite) || 0) - limiteUsado(lancs, c.id) + (Number(c.ajuste) || 0));

  /* Saldo de uma conta: saldo inicial + receitas pagas - despesas pagas (fora de cartão). */
  /* Saldo inicial que faz a conta do app bater com o saldo real do banco (o que já foi lançado continua valendo). */
  function acertarSaldoInicial(lancs, conta, saldoBanco) {
    return arred((Number(saldoBanco) || 0) - (saldoConta(lancs, conta) - conta.saldoInicial));
  }
  /* Saldo de verdade vem do banco (Open Finance): a conta ligada a cada banco conectado passa a mostrar o saldo informado pelo banco.
     Sem ligação ainda, um único banco com saldo liga sozinho à primeira conta comum (não investimento, não oculta).
     Só o saldo inicial muda; os lançamentos ficam. Devolve quantas contas mudaram. Cartão de crédito nunca entra aqui (fatura não é saldo). */
  function vincularSaldoBanco(dados, conexoes) {
    const comSaldo = (conexoes || []).filter((c) => c && c.id && typeof c.saldo === 'number' && Number.isFinite(c.saldo));
    const contas = (dados && dados.contas) || []; let mudou = 0;
    if (comSaldo.length === 1 && !contas.some((c) => c.ofConexao)) {
      const alvo = contas.find((c) => c.tipo !== 'investimento' && !c.fora);
      if (alvo) { alvo.ofConexao = comSaldo[0].id; mudou++; }
    }
    comSaldo.forEach((cx) => {
      const conta = contas.find((c) => c.ofConexao === cx.id); if (!conta) return;
      if (arred(saldoConta(dados.lancs || [], conta) - cx.saldo) !== 0) { conta.saldoInicial = acertarSaldoInicial(dados.lancs || [], conta, cx.saldo); mudou++; }
    });
    return mudou;
  }
  function saldoConta(lancs, conta) {
    let mov = 0;
    lancs.forEach((l) => {
      if (!l.pago) return;
      if (l.tipo === 'transf') { if (l.conta === conta.id) mov -= l.valor; if (l.destino === conta.id) mov += l.valor; return; }
      if (l.conta !== conta.id) return;
      mov += l.tipo === 'receita' ? l.valor : -l.valor;
    });
    return arred(conta.saldoInicial + mov);
  }

  function numeroBR(txt) {
    let s = String(txt).trim().replace(/[R$\s]/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // "1.200" é mil e duzentos, não 1,2
    return Number(s);
  }

  /* Arquivo do banco em bytes → texto. Itaú, BB e outros mandam OFX/CSV em Windows-1252 (acentos quebrariam em UTF-8). */
  /* Descobre o tipo do arquivo pelo CONTEÚDO (não pelo nome): PDF, imagem (print/foto), OFX, cópia de segurança (JSON) ou texto/CSV. */
  function tipoDoArquivo(bytes, nome = '') {
    const u = new Uint8Array(bytes.slice ? bytes.slice(0, 16) : bytes); const ascii = (n) => String.fromCharCode(...u.slice(0, n));
    if (ascii(5) === '%PDF-') return 'pdf';
    if (u[0] === 0x89 && ascii(4).slice(1) === 'PNG') return 'imagem';
    if (u[0] === 0xFF && u[1] === 0xD8) return 'imagem';
    if (ascii(4) === 'RIFF' && String.fromCharCode(...u.slice(8, 12)) === 'WEBP') return 'imagem';
    if (ascii(3) === 'GIF' || ascii(2) === 'BM') return 'imagem';
    if (String.fromCharCode(...u.slice(4, 8)) === 'ftyp') return 'imagem'; /* HEIC/HEIF */
    if (/\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i.test(nome)) return 'imagem';
    const t = textoArquivo(bytes).slice(0, 4000);
    if (/<OFX|OFXHEADER|<STMTTRN>/i.test(t)) return 'ofx';
    if (/^\s*\{[\s\S]*"dados"/.test(t)) return 'copia';
    return 'texto';
  }
  function textoArquivo(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const w1252 = () => new TextDecoder('windows-1252').decode(b);
    const inicio = new TextDecoder('windows-1252').decode(b.subarray(0, 600));
    if (/CHARSET:\s*(1252|ISO-?8859-1|WINDOWS-1252)|encoding="(windows-1252|iso-8859-1)"/i.test(inicio)) return w1252();
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, ''); } catch (e) { return w1252(); }
  }

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const semEntidades = (s) => s.replace(/&(amp|lt|gt|quot|apos);/gi, (_, e) => ENT[e.toLowerCase()]).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  /* Linha de extrato que é só saldo (Inter, Itaú, BB mostram "SALDO DO DIA", "SALDO ANTERIOR"): não é lançamento. */
  const linhaDeSaldo = (desc) => /^\s*saldo\b/i.test(desc);

  /* Extrato OFX (Nubank, Itaú, Inter, Bradesco, BB, Caixa, Santander, C6…): conta corrente ou fatura de cartão. ref = FITID do banco (não repete ao importar de novo). */
  function lerOFX(texto) {
    const cartao = /<CCSTMTRS>|<CREDITCARDMSGSRSV1>/i.test(texto);
    const lista = texto.split(/<STMTTRN>/i).slice(1).map((b) => {
      const pega = (tag) => { const m = b.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i')); return m ? semEntidades(m[1].trim()) : ''; };
      const v = numeroBR(pega('TRNAMT'));
      const d = pega('DTPOSTED').slice(0, 8);
      if (!/^\d{8}$/.test(d) || Number.isNaN(v) || v === 0) return null;
      const memo = pega('MEMO'); const nome = pega('NAME');
      const juntar = memo && nome && !memo.toLowerCase().includes(nome.toLowerCase()) && !nome.toLowerCase().includes(memo.toLowerCase());
      const desc = (juntar ? `${nome} - ${memo}` : memo || nome) || 'Lançamento importado';
      if (linhaDeSaldo(desc)) return null;
      const ref = pega('FITID');
      return { tipo: v < 0 ? 'despesa' : 'receita', valor: arred(Math.abs(v)), data: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, desc: desc.slice(0, 140), categoria: 'Outros', pago: true, ...(ref ? { ref: ref.slice(0, 80) } : {}) };
    }).filter(Boolean);
    lista.cartao = cartao;
    return lista;
  }

  /* Separa uma linha de CSV respeitando aspas ("Pix, Fulano" fica numa coluna só). */
  function colunasCSV(linha, sep) {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < linha.length; i++) {
      const ch = linha[i];
      if (q) { if (ch === '"') { if (linha[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function dataCSV(s) {
    const t = String(s || '').trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
    if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return null;
  }
  const semAc = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  /* CSV de banco. Reconhece o cabeçalho (Nubank conta "Data,Valor,Identificador,Descrição"; Nubank fatura "date,title,amount";
     Inter "Data Lançamento;Histórico;Descrição;Valor;Saldo"; colunas Crédito/Débito do Bradesco) e pula linhas de saldo e de resumo.
     Sem cabeçalho conhecido: data;descrição;valor. Valor negativo = despesa (na fatura do Nubank, positivo é compra). */
  function lerCSV(texto) {
    const linhas = String(texto).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const amostra = linhas.slice(0, 15);
    const sep = amostra.filter((l) => l.includes(';')).length >= Math.ceil(amostra.length / 2) ? ';' : amostra.some((l) => l.includes('\t')) && !amostra.some((l) => l.includes(',')) ? '\t' : ',';
    let ini = -1; let idx = null; let inverter = false;
    for (let i = 0; i < Math.min(linhas.length, 25) && ini < 0; i++) {
      const cab = colunasCSV(linhas[i], sep).map(semAc);
      const achar = (re, fora) => cab.findIndex((c) => re.test(c) && !(fora && fora.test(c)));
      const data = achar(/^(data|date|dt)\b/);
      const valor = achar(/^(valor|amount|value|quantia)\b/);
      const cred = achar(/^(credito|entrada)/); const deb = achar(/^(debito|saida)/);
      if (data < 0 || (valor < 0 && (cred < 0 || deb < 0))) continue;
      const descs = cab.map((c, k) => (/descri|hist|^title$|^titulo|estabelec|^lancamento$|^memo|^nome|favorecido|^detalhe/.test(c) ? k : -1)).filter((k) => k >= 0 && k !== data && k !== valor);
      const ref = achar(/^(identificador|id|fitid|documento)$/);
      idx = { data, valor, cred, deb, descs, ref };
      inverter = cab.includes('title') && cab.includes('amount'); /* fatura do Nubank: compra vem positiva */
      ini = i + 1;
    }
    const lista = [];
    (ini >= 0 ? linhas.slice(ini) : linhas).forEach((linha) => {
      const col = colunasCSV(linha, sep);
      let data; let v; let desc; let ref = '';
      if (idx) {
        data = dataCSV(col[idx.data]);
        if (idx.valor >= 0) v = numeroBR(col[idx.valor] || '');
        else { const c = numeroBR(col[idx.cred] || '0') || 0; const d = numeroBR(col[idx.deb] || '0') || 0; v = arred(Math.abs(c) - Math.abs(d)); }
        desc = [...new Set(idx.descs.map((k) => col[k]).filter(Boolean))].join(' - ');
        if (idx.ref >= 0) ref = col[idx.ref] || '';
      } else {
        if (col.length < 3) return;
        data = dataCSV(col[0]); v = numeroBR(col[2]); desc = col[1];
      }
      if (!data || Number.isNaN(v) || !v || linhaDeSaldo(desc || '')) return;
      if (inverter) v = -v;
      lista.push({ tipo: v < 0 ? 'despesa' : 'receita', valor: arred(Math.abs(v)), data, desc: (desc || 'Lançamento importado').slice(0, 140), categoria: 'Outros', pago: true, ...(ref ? { ref: ref.slice(0, 80) } : {}) });
    });
    lista.cartao = inverter;
    return lista;
  }

  /* Fluxo de caixa do mês (ideia do Organizze, refeita): saldo no começo do mês e saldo previsto dia a dia.
     Cartão entra pelo vencimento da fatura, não pela data da compra. */
  function fluxoMes(lancs, contas, cartoes, mes) {
    const [a, mm] = mes.split('-').map(Number);
    const totalDias = new Date(a, mm, 0).getDate();
    const contaDe = (id) => contas.find((c) => c.id === id);
    let saldo = contas.filter((c) => !c.fora).reduce((s, c) => s + c.saldoInicial, 0);
    lancs.forEach((l) => {
      if (!l.pago || l.data >= `${mes}-01` || l.tipo === 'transf' || ehCartao(l)) return;
      const c = contaDe(l.conta);
      if (c && !c.fora) saldo += l.tipo === 'receita' ? l.valor : -l.valor;
    });
    saldo = arred(saldo);
    const porDia = {};
    const add = (data, tipo, valor, titulo, pago) => { if (mesDe(data) === mes) (porDia[data] = porDia[data] || []).push({ tipo, valor, titulo, pago }); };
    lancs.forEach((l) => {
      if (l.tipo === 'transf' || ehCartao(l)) return;
      const c = contaDe(l.conta);
      if (c && !c.fora) add(l.data, l.tipo, l.valor, l.desc || l.categoria, !!l.pago);
    });
    faturas(lancs, cartoes).filter((f) => !f.paga).forEach((f) => add(f.vencimento, 'despesa', f.aberto, 'Fatura ' + f.cartao, false));
    let acum = saldo; let ent = 0; let sai = 0; const dias = [];
    for (let d = 1; d <= totalDias; d++) {
      const data = `${mes}-${pad(d)}`; const itens = porDia[data] || [];
      const e = arred(itens.filter((x) => x.tipo === 'receita').reduce((s, x) => s + x.valor, 0));
      const s = arred(itens.filter((x) => x.tipo === 'despesa').reduce((t, x) => t + x.valor, 0));
      acum = arred(acum + e - s); ent += e; sai += s;
      dias.push({ dia: d, data, entradas: e, saidas: s, saldo: acum, itens });
    }
    const negativo = dias.find((x) => x.saldo < 0) || null;
    return { saldoInicial: saldo, entradas: arred(ent), saidas: arred(sai), saldoFinal: acum, dias, primeiroNegativo: negativo };
  }

  /* ---------- sugestão de categoria ao importar (histórico da própria pessoa + regras prontas) ---------- */
  const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const REGRAS_DESPESA = [
    [/super|mercad|atacad|hortifruti|sacolao|assai|carrefour|acougue|feira/, 'Mercado'],
    [/ifood|restaur|lanchon|padaria|pizza|burger|cafe |cafeteria|sorvet|bar /, 'Alimentacao'],
    [/uber|99 ?pop|99app|posto|shell|ipiranga|combust|estacion|pedagio|sem parar|metro|onibus|passagem|gasolina/, 'Transporte'],
    [/netflix|spotify|prime|disney|hbo|youtube|apple com|google one|google play|deezer|globoplay|assinatura/, 'Assinaturas'],
    [/farmacia|drogaria|drogasil|raia|pacheco|hospital|clinica|laborat|dentista|consulta|unimed|plano de saude/, 'Saude'],
    [/escola|faculdade|curso|udemy|livraria|mensalidade/, 'Educacao'],
    [/cinema|teatro|show|ingresso|steam|playstation|xbox|hotel|airbnb|booking|viagem/, 'Lazer'],
    [/aluguel|condominio|energia|enel|cemig|luz |agua|sabesp|copasa|internet|vivo|claro|tim |oi |gas /, 'Moradia'],
    [/imposto|iptu|ipva|darf|simples|taxa/, 'Impostos'],
  ];
  const REGRAS_RECEITA = [[/salario|pro labore|folha/, 'Salário'], [/venda|pix recebido|recebimento/, 'Vendas'], [/rendimento|juros|dividendo/, 'Rendimentos'], [/reembolso|estorno/, 'Reembolso']];
  const SEM_ACENTO = { Alimentacao: 'Alimentação', Saude: 'Saúde', Educacao: 'Educação' };
  function sugerirCategoria(desc, tipo, lancs) {
    const n = normalizar(desc); if (!n) return 'Outros';
    const chave = n.split(' ').slice(0, 2).join(' '); const cont = {};
    (lancs || []).forEach((l) => { if (l.tipo === tipo && l.categoria && l.categoria !== 'Outros' && normalizar(l.desc).split(' ').slice(0, 2).join(' ') === chave) cont[l.categoria] = (cont[l.categoria] || 0) + 1; });
    const top = Object.entries(cont).sort((a, b) => b[1] - a[1])[0];
    if (top) return top[0];
    for (const [re, cat] of (tipo === 'receita' ? REGRAS_RECEITA : REGRAS_DESPESA)) if (re.test(n + ' ')) return SEM_ACENTO[cat] || cat;
    return 'Outros';
  }

  /* ---------- lançar por texto ou voz: "gastei 45 no mercado ontem" ---------- */
  function interpretarTexto(texto, hoje = hojeISO(), lancs = []) {
    const t = String(texto || '').trim(); if (!t) return null;
    const m = t.match(/(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/); if (!m) return null;
    const bruto = m[1]; const valor = /^\d+\.\d{1,2}$/.test(bruto) ? Number(bruto) : /^\d{1,3}(\.\d{3})+$/.test(bruto) ? Number(bruto.replace(/\./g, '')) : numeroBR(bruto);
    if (!(valor > 0)) return null;
    const n = normalizar(t);
    const tipo = /\b(recebi|ganhei|entrou|vendi|venda|salario|recebimento|deposito|reembolso|me pagaram|me pagou)\b/.test(n) ? 'receita' : 'despesa';
    let data = hoje;
    const dd = (k) => { const d = new Date(hoje + 'T12:00:00'); d.setDate(d.getDate() - k); return hojeISO(d); };
    const bar = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    const dia = n.match(/\bdia (\d{1,2})\b/);
    if (/\banteontem\b/.test(n)) data = dd(2); else if (/\bontem\b/.test(n)) data = dd(1);
    else if (bar && +bar[2] >= 1 && +bar[2] <= 12 && +bar[1] >= 1 && +bar[1] <= 31) { const a = bar[3] ? (bar[3].length === 2 ? '20' + bar[3] : bar[3]) : hoje.slice(0, 4); data = `${a}-${pad(+bar[2])}-${pad(diaValido(`${a}-${pad(+bar[2])}`, +bar[1]))}`; }
    else if (dia && +dia[1] >= 1 && +dia[1] <= 31) data = `${mesDe(hoje)}-${pad(diaValido(mesDe(hoje), +dia[1]))}`;
    const boleto = /\b(boleto|vence|vencimento|vai vencer)\b/.test(n);
    const futuro = boleto || /\b(vou pagar|vou receber|a receber|a pagar|receber dia|pagar dia)\b/.test(n);
    let desc = t.replace(m[0], ' ').replace(/R\$|reais|real\b/gi, ' ')
      .replace(/\b(gastei|paguei|comprei|recebi|ganhei|vendi|entrou|me pagaram|me pagou|vou pagar|vou receber|boleto|hoje|ontem|anteontem|vence|vencimento|dia|de|do|da|no|na|em|com|pra|para|um|uma)\b/gi, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, ' ').replace(/\s+/g, ' ').trim();
    desc = desc ? desc.charAt(0).toUpperCase() + desc.slice(1) : (tipo === 'receita' ? 'Receita' : 'Despesa');
    return { tipo, valor: arred(valor), desc: desc.slice(0, 60), data, categoria: sugerirCategoria(desc, tipo, lancs), pago: !futuro, boleto: tipo === 'despesa' && boleto };
  }

  /* ---------- projeção de saldo: com o que já está cadastrado (contas, parcelas, faturas) ---------- */
  function projecaoSaldo(lancs, contas, cartoes, hoje = hojeISO(), n = 4) {
    let saldo = arred(contas.filter((c) => !c.fora && c.tipo !== 'investimento').reduce((t, c) => t + saldoConta(lancs, c), 0));
    const mesAtual = mesDe(hoje); const meses = [];
    const faturasAbertas = faturas(lancs, cartoes).filter((f) => !f.paga);
    for (let i = 0; i < n; i++) {
      const mes = somaMes(mesAtual, i);
      const noMes = (data) => (i === 0 ? mesDe(data) <= mes : mesDe(data) === mes);
      const abertos = lancs.filter((l) => !l.pago && !l.ignorar && (l.tipo === 'receita' || l.tipo === 'despesa') && !ehCartao(l) && noMes(l.data));
      const entradas = arred(abertos.filter((l) => l.tipo === 'receita').reduce((t, l) => t + l.valor, 0));
      const saidas = arred(abertos.filter((l) => l.tipo === 'despesa').reduce((t, l) => t + l.valor, 0) + faturasAbertas.filter((f) => noMes(f.vencimento)).reduce((t, f) => t + f.aberto, 0));
      saldo = arred(saldo + entradas - saidas);
      meses.push({ mes, entradas, saidas, saldoFim: saldo });
    }
    return meses;
  }

  /* ---------- gasto fora do normal: categoria que já passou de 1,5x a média dos 3 meses anteriores ---------- */
  function gastosAnormais(lancs, mes) {
    const porMes = (mm) => resumoMes(lancs, mm).porCategoria;
    const atual = porMes(mes); const ant = [1, 2, 3].map((k) => porMes(somaMes(mes, -k)));
    return Object.keys(atual).map((cat) => {
      const media = arred(ant.reduce((t, x) => t + (x[cat] || 0), 0) / 3);
      return { categoria: cat, gasto: atual[cat], media, vezes: media ? Math.round((atual[cat] / media) * 10) / 10 : 0 };
    }).filter((x) => x.media >= 30 && x.gasto > x.media * 1.5 && x.gasto - x.media >= 50).sort((a, b) => (b.gasto - b.media) - (a.gasto - a.media));
  }

  /* ---------- reserva de emergência: quantos meses o dinheiro guardado cobre ---------- */
  function reservaEmergencia(lancs, contas, hoje = hojeISO()) {
    const mesAtual = mesDe(hoje);
    const totais = [1, 2, 3].map((k) => resumoMes(lancs, somaMes(mesAtual, -k)).despesas).filter((v) => v > 0);
    const media = totais.length ? arred(totais.reduce((t, v) => t + v, 0) / totais.length) : 0;
    const disponivel = arred(contas.filter((c) => !c.fora).reduce((t, c) => t + saldoConta(lancs, c), 0));
    const meses = media ? Math.max(0, Math.round((disponivel / media) * 10) / 10) : null;
    return { media, disponivel, meses, meta: arred(media * 6), falta: arred(Math.max(0, media * 6 - disponivel)) };
  }

  /* ---------- dívidas: bola de neve (menor saldo primeiro) ou avalanche (maior juro primeiro) ---------- */
  function simularDividas(dividas, extra, metodo) {
    let ds = dividas.map((d) => ({ nome: d.nome, saldo: Number(d.saldo) || 0, juros: (Number(d.juros) || 0) / 100, minimo: Number(d.minimo) || 0 })).filter((d) => d.saldo > 0);
    if (!ds.length) return { meses: 0, jurosTotal: 0, total: 0, ordem: [] };
    const ordenar = (a, b) => (metodo === 'bola' ? a.saldo - b.saldo : b.juros - a.juros);
    let meses = 0; let jurosTotal = 0; let pagoTotal = 0; const ordem = [];
    const orcamento = ds.reduce((t, d) => t + d.minimo, 0) + (Number(extra) || 0);
    if (ds.some((d) => d.saldo * d.juros >= orcamento) || orcamento <= 0) return { meses: null, jurosTotal: null, total: null, ordem: [], semSolucao: true };
    while (ds.some((d) => d.saldo > 0.005) && meses < 600) {
      meses += 1;
      ds.forEach((d) => { if (d.saldo > 0) { const j = arred(d.saldo * d.juros); d.saldo = arred(d.saldo + j); jurosTotal += j; } });
      let sobra = orcamento;
      ds.filter((d) => d.saldo > 0).forEach((d) => { const p = Math.min(d.minimo, d.saldo); d.saldo = arred(d.saldo - p); sobra -= p; pagoTotal += p; });
      ds.filter((d) => d.saldo > 0).sort(ordenar).forEach((d) => { const p = Math.min(sobra, d.saldo); if (p > 0) { d.saldo = arred(d.saldo - p); sobra -= p; pagoTotal += p; } });
      ds.forEach((d) => { if (d.saldo <= 0.005 && !ordem.some((o) => o.nome === d.nome)) ordem.push({ nome: d.nome, mes: meses }); });
    }
    return { meses: meses >= 600 ? null : meses, jurosTotal: arred(jurosTotal), total: arred(pagoTotal), ordem, semSolucao: meses >= 600 };
  }

  /* ---------- contas a receber: receitas ainda não recebidas ---------- */
  function aReceber(lancs, hoje = hojeISO()) {
    const itens = lancs.filter((l) => l.tipo === 'receita' && !l.pago && !l.ignorar && !ehCartao(l))
      .map((l) => ({ id: l.id, titulo: l.desc || l.categoria, valor: l.valor, vencimento: l.data, atrasado: l.data < hoje, dias: Math.round((new Date(l.data) - new Date(hoje)) / 86400000) }))
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    return { itens, total: arred(itens.reduce((t, i) => t + i.valor, 0)), atrasado: arred(itens.filter((i) => i.atrasado).reduce((t, i) => t + i.valor, 0)) };
  }

  /* ---------- resultado do mês (DRE simples) ---------- */
  function dreMes(lancs, mes) {
    const doMes = lancs.filter((l) => mesDe(l.data) === mes && conta_(l));
    const porCat = (tipo) => { const o = {}; doMes.filter((l) => l.tipo === tipo).forEach((l) => { o[l.categoria] = arred((o[l.categoria] || 0) + l.valor); }); return Object.entries(o).map(([categoria, valor]) => ({ categoria, valor })).sort((a, b) => b.valor - a.valor); };
    const receitas = arred(doMes.filter((l) => l.tipo === 'receita').reduce((t, l) => t + l.valor, 0));
    const despesas = arred(doMes.filter((l) => l.tipo === 'despesa').reduce((t, l) => t + l.valor, 0));
    return { receitas, despesas, resultado: arred(receitas - despesas), margem: receitas ? Math.round(((receitas - despesas) / receitas) * 1000) / 10 : null, linhasReceita: porCat('receita'), linhasDespesa: porCat('despesa') };
  }

  /* ---------- MEI: faturamento do ano contra o limite (R$ 81 mil por padrão) ---------- */
  function limiteMei(lancs, ano, limite = 81000, hoje = hojeISO()) {
    const fat = arred(lancs.filter((l) => l.tipo === 'receita' && !l.ignorar && l.data.slice(0, 4) === String(ano) && ['Vendas', 'Serviços'].includes(l.categoria)).reduce((t, l) => t + l.valor, 0));
    const mesesPassados = String(ano) === hoje.slice(0, 4) ? Number(hoje.slice(5, 7)) : 12;
    const projecao = arred((fat / Math.max(1, mesesPassados)) * 12);
    return { faturamento: fat, limite, restante: arred(limite - fat), pct: limite ? Math.round((fat / limite) * 1000) / 10 : 0, projecao, vaiEstourar: projecao > limite, estourou: fat > limite };
  }

  /* saldo (bancos e carteiras que somam) ao fim de um dia, só com o que já foi pago ou recebido */
  function saldoAteDia(lancs, contas, dia) {
    const ate = lancs.filter((l) => l.data <= dia);
    return arred(contas.filter((c) => !c.fora && c.tipo !== 'investimento').reduce((t, c) => t + saldoConta(ate, c), 0));
  }

  /* ---------- relatórios ---------- */
  function comparativo(lancs, mes) {
    const at = resumoMes(lancs, mes); const an = resumoMes(lancs, somaMes(mes, -1));
    const cats = [...new Set([...Object.keys(at.porCategoria), ...Object.keys(an.porCategoria)])].map((c) => {
      const a = at.porCategoria[c] || 0; const b = an.porCategoria[c] || 0;
      return { categoria: c, atual: a, anterior: b, diff: arred(a - b), pct: b ? Math.round(((a - b) / b) * 100) : null };
    }).filter((x) => x.diff !== 0).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
    return { atual: at, anterior: an, categorias: cats };
  }
  const maioresGastos = (lancs, mes, n = 10) => lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && mesDe(l.data) === mes).sort((a, b) => b.valor - a.valor).slice(0, n);
  function resumoPorTag(lancs, mes) {
    const o = {};
    lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && mesDe(l.data) === mes).forEach((l) => (l.tags || []).forEach((t) => { o[t] = arred((o[t] || 0) + l.valor); }));
    return o;
  }

  /* divisão de despesa: quem ainda deve a sua parte (a despesa fica inteira no lançamento, a parte dos outros é um valor a receber) */
  /* "Ana" divide em partes iguais (com você); "Ana:30" é a porcentagem da Ana (o resto é seu). Vale o mesmo para os outros nomes. */
  function dividir(nomes, valor, antiga) {
    const vistos = new Set();
    const lista = (nomes || []).map((n) => String(n).trim()).filter(Boolean).map((t) => { const m = t.match(/^(.*?)[:=]\s*(\d{1,3}(?:[.,]\d+)?)\s*%?$/); return m && m[1].trim() ? { nome: m[1].trim(), pct: Math.min(100, Number(m[2].replace(',', '.'))) } : { nome: t }; })
      .filter((x) => !vistos.has(x.nome.toLowerCase()) && vistos.add(x.nome.toLowerCase())).slice(0, 6);
    if (!lista.length) return undefined;
    const comPct = lista.filter((x) => x.pct !== undefined); const somaPct = comPct.reduce((t, x) => t + x.pct, 0);
    const iguais = lista.filter((x) => x.pct === undefined);
    const restoPct = Math.max(0, 100 - somaPct);
    const parteIgual = iguais.length ? arred(((valor * restoPct) / 100) / (iguais.length + 1)) : 0;
    return lista.map((x) => ({ nome: x.nome, valor: x.pct !== undefined ? arred((valor * Math.min(x.pct, 100)) / 100) : (comPct.length ? parteIgual : arred(valor / (lista.length + 1))), ...(x.pct !== undefined ? { pct: x.pct } : {}), pago: !!((antiga || []).find((o) => o.nome === x.nome) || {}).pago }));
  }
  function saldosDivisao(lancs) {
    const m = {};
    lancs.filter((l) => l.tipo === 'despesa' && l.divisao).forEach((l) => l.divisao.filter((x) => !x.pago).forEach((x) => {
      const o = (m[x.nome] = m[x.nome] || { nome: x.nome, total: 0, itens: [] });
      o.total = arred(o.total + x.valor); o.itens.push({ id: l.id, desc: l.desc, data: l.data, valor: x.valor });
    }));
    return Object.values(m).sort((a, b) => b.total - a.total);
  }
  /* meta de economia: quanto falta, quanto guardar por mês e como está o mês atual (aportes têm data) */
  function metaObjetivo(o, mes) {
    const falta = Math.max(0, arred(o.meta - o.guardado));
    const restam = o.prazo ? Math.max(1, (Number(o.prazo.slice(0, 4)) - Number(mes.slice(0, 4))) * 12 + Number(o.prazo.slice(5, 7)) - Number(mes.slice(5, 7)) + 1) : 0;
    const sugerido = restam ? arred(falta / restam) : 0;
    const planejado = o.mensal > 0 ? o.mensal : sugerido;
    const noMes = arred((o.aportes || []).filter((a) => mesDe(a.data) === mes).reduce((t, a) => t + a.valor, 0));
    return { falta, restam, sugerido, planejado, noMes, pctMes: planejado ? Math.min(100, Math.round((noMes / planejado) * 100)) : 0, noAlvo: !planejado || noMes >= planejado };
  }

  /* visão de um mês: boletos, contas fixas/parceladas, pendências e faturas que vencem nele (pagas e não pagas) */
  function contasDoMes(lancs, cartoes, mes, hoje = hojeISO()) {
    const itens = [];
    lancs.filter((l) => l.tipo === 'despesa' && !ehCartao(l) && mesDe(l.data) === mes && (l.boleto || l.serie || !l.pago))
      .forEach((l) => itens.push({ tipo: l.boleto ? 'boleto' : 'conta', id: l.id, titulo: l.desc, valor: l.valor, vencimento: l.data, pago: !!l.pago, categoria: l.categoria }));
    faturas(lancs, cartoes).filter((f) => mesDe(f.vencimento) === mes)
      .forEach((f) => itens.push({ tipo: 'fatura', id: `${f.cartaoId}|${f.mes}`, titulo: `Fatura ${f.cartao}`, valor: f.paga ? f.total : f.aberto, jaPago: f.paga ? 0 : arred(f.total - f.aberto), vencimento: f.vencimento, pago: !!f.paga }));
    const lista = itens.map((i) => ({ ...i, atrasado: !i.pago && i.vencimento < hoje, dias: Math.round((new Date(i.vencimento) - new Date(hoje)) / 86400000) })).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const total = arred(lista.reduce((t, i) => t + i.valor + (i.jaPago || 0), 0)); const pago = arred(lista.reduce((t, i) => t + (i.pago ? i.valor : i.jaPago || 0), 0));
    return { itens: lista, total, pago, falta: arred(total - pago) };
  }

  /* Quanto sobra por dia até o fim do mês: balanço previsto ÷ dias que faltam (contando hoje). Só vale para o mês atual. */
  function sobraPorDia(resumo, mes, hoje = hojeISO()) {
    if (mesDe(hoje) !== mes) return null;
    const [a, m] = mes.split('-').map(Number);
    const restam = new Date(a, m, 0).getDate() - Number(hoje.slice(8, 10)) + 1;
    return { restam, porDia: arred(Math.max(0, resumo.saldo) / restam), negativo: resumo.saldo < 0 };
  }

  /* Assinaturas: despesas que se repetem em 3 meses ou mais com valor parecido e ainda ativas (última cobrança há até 2 meses). */
  function assinaturas(lancs, hoje = hojeISO()) {
    const semAcento = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '');
    const chave = (t) => semAcento(t).toLowerCase().replace(/\d+/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    const grupos = {};
    lancs.filter((l) => l.tipo === 'despesa' && !l.ignorar && !/\d+\s*\/\s*\d+|parcela/i.test(l.desc || '')).forEach((l) => {
      const k = chave(l.desc); if (k.length < 3) return;
      (grupos[k] = grupos[k] || []).push(l);
    });
    const limite = somaMes(mesDe(hoje), -2);
    return Object.values(grupos).map((g) => {
      const porMes = {}; g.forEach((l) => { const x = porMes[mesDe(l.data)]; if (!x || l.data > x.data) porMes[mesDe(l.data)] = l; });
      const meses = Object.keys(porMes).sort(); const ult = porMes[meses[meses.length - 1]];
      const vals = meses.map((k) => porMes[k].valor).sort((a, b) => a - b); const mediana = vals[Math.floor(vals.length / 2)];
      if (meses.length < 3 || meses[meses.length - 1] < limite || Math.abs(ult.valor - mediana) > mediana * 0.15) return null;
      return { desc: ult.desc, valor: ult.valor, categoria: ult.categoria, meses: meses.length, ultima: ult.data, porAno: arred(ult.valor * 12) };
    }).filter(Boolean).sort((a, b) => b.valor - a.valor);
  }

  /* Juros compostos com aporte mensal (simulador de meta). Taxa em % ao mês. */
  function jurosCompostos(inicial, aporte, taxaMes, meses) {
    const i = (Number(taxaMes) || 0) / 100; const n = Math.max(0, Math.round(Number(meses) || 0));
    const f = Math.pow(1 + i, n);
    const total = arred((Number(inicial) || 0) * f + (Number(aporte) || 0) * (i ? (f - 1) / i : n));
    const aportado = arred((Number(inicial) || 0) + (Number(aporte) || 0) * n);
    return { total, aportado, juros: arred(total - aportado) };
  }

  /* Desafio das 52 semanas: na semana k guarda k vezes o valor base. */
  function desafio52(base) {
    const b = Number(base) || 0; let acum = 0;
    const semanas = Array.from({ length: 52 }, (_, i) => { acum = arred(acum + b * (i + 1)); return { n: i + 1, valor: arred(b * (i + 1)), acum }; });
    return { semanas, total: acum };
  }

  /* Junta duas edições feitas ao mesmo tempo (duas pessoas no mesmo espaço): base = o último que o app sincronizou, local = o que esta pessoa fez,
     remoto = o que está no servidor. Lista com id (ou nome): cada item é decidido sozinho; o que só um lado mexeu vale; no mesmo campo vale o local. */
  function juntarDados(base, local, remoto) {
    const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
    const chave = (x) => (obj(x) ? (x.id !== undefined ? x.id : x.nome) : undefined);
    const mapa = (l) => { const m = new Map(); (l || []).forEach((x) => m.set(chave(x), x)); return m; };
    const juntar = (b, l, r) => {
      if (igual(l, b)) return r;
      if (igual(r, b)) return l;
      if (Array.isArray(l) && Array.isArray(r) && (b === undefined || Array.isArray(b)) && [...(b || []), ...l, ...r].every((x) => chave(x) !== undefined)) {
        const mb = mapa(b); const ml = mapa(l); const mr = mapa(r);
        const ordem = [...mr.keys(), ...[...ml.keys()].filter((k) => !mr.has(k))];
        return ordem.filter((k) => !(mb.has(k) && (!ml.has(k) || !mr.has(k)))).map((k) => (ml.has(k) && mr.has(k) ? juntar(mb.get(k), ml.get(k), mr.get(k)) : (ml.get(k) || mr.get(k))));
      }
      if (obj(l) && obj(r) && (b === undefined || obj(b))) {
        const out = {};
        [...new Set([...Object.keys(l), ...Object.keys(r)])].forEach((k) => { const v = juntar(b ? b[k] : undefined, l[k], r[k]); if (v !== undefined) out[k] = v; });
        return out;
      }
      return l;
    };
    return juntar(base, local, remoto);
  }


  /* Bancos e carteiras: reconhece pelo nome (mesmo com erro de acento ou nome abreviado) e devolve cor e sigla para o selo. */
  const BANCOS = [
    ['mercadopago', 'Mercado Pago', /mercado ?pago|mercadopago|\bmeli\b/, '#FFE600', '#2D3277', 'MP'],
    ['nubank', 'Nubank', /nubank|nu pagamentos|\bnu\b/, '#820AD1', '#FFFFFF', 'Nu'],
    ['itau', 'Itaú', /\bita[uú]\b|itau|personnalite|uniclass/, '#EC7000', '#FFFFFF', 'itaú'],
    ['bradesco', 'Bradesco', /bradesco|\bbrad\b|next/, '#CC092F', '#FFFFFF', 'Bd'],
    ['santander', 'Santander', /santander/, '#EC0000', '#FFFFFF', 'S'],
    ['bb', 'Banco do Brasil', /banco do brasil|\bbb\b|bco do brasil/, '#FCE300', '#0B3C8C', 'BB'],
    ['caixa', 'Caixa', /caixa economica|\bcaixa\b|\bcef\b/, '#0070AF', '#FFFFFF', 'CX'],
    ['inter', 'Inter', /banco inter|\binter\b/, '#FF7A00', '#FFFFFF', 'in'],
    ['c6', 'C6 Bank', /\bc6\b/, '#242424', '#FFFFFF', 'C6'],
    ['picpay', 'PicPay', /picpay|pic pay/, '#21C25E', '#FFFFFF', 'PP'],
    ['pagbank', 'PagBank', /pagbank|pagseguro|pag seguro/, '#1FB35A', '#FFFFFF', 'PB'],
    ['btg', 'BTG Pactual', /\bbtg\b/, '#001E62', '#FFFFFF', 'BTG'],
    ['sicredi', 'Sicredi', /sicredi/, '#3FA110', '#FFFFFF', 'Si'],
    ['sicoob', 'Sicoob', /sicoob/, '#003641', '#9BC53D', 'Sc'],
    ['neon', 'Neon', /\bneon\b/, '#00DCDC', '#0D0D0F', 'Ne'],
    ['original', 'Banco Original', /original/, '#1FA84F', '#FFFFFF', 'Or'],
    ['safra', 'Safra', /safra/, '#00205B', '#FFFFFF', 'Sa'],
    ['xp', 'XP', /\bxp\b|xp invest/, '#0D0D0F', '#FFD500', 'XP'],
    ['will', 'Will Bank', /will ?bank|\bwill\b/, '#FFD000', '#0D0D0F', 'W'],
    ['banrisul', 'Banrisul', /banrisul/, '#004B9B', '#FFFFFF', 'Ba'],
    ['99pay', '99Pay', /99 ?pay|99pay/, '#FFC700', '#0D0D0F', '99'],
    ['stone', 'Stone', /\bstone\b/, '#00A868', '#FFFFFF', 'St'],
    ['infinitepay', 'InfinitePay', /infinite ?pay|infinitepay/, '#5CDB95', '#0D0D0F', 'IP'],
    ['asaas', 'Asaas', /asaas/, '#0030B9', '#FFFFFF', 'As'],
    ['cora', 'Cora', /\bcora\b/, '#FE3E6D', '#FFFFFF', 'Co'],
    ['wise', 'Wise', /\bwise\b|transferwise/, '#9FE870', '#163300', 'W'],
    ['ame', 'Ame Digital', /\bame\b|ame digital/, '#FF006E', '#FFFFFF', 'Ame'],
    ['mercantil', 'Mercantil', /mercantil/, '#0F4C81', '#FFFFFF', 'Me'],
    ['bnb', 'Banco do Nordeste', /nordeste|\bbnb\b/, '#C8102E', '#FFFFFF', 'BN'],
    ['ifood', 'iFood Benefícios', /ifood/, '#EA1D2C', '#FFFFFF', 'iF'],
    ['alelo', 'Alelo', /alelo/, '#00A859', '#FFFFFF', 'Al'],
    ['sodexo', 'Sodexo / Pluxee', /sodexo|pluxee/, '#E8112D', '#FFFFFF', 'Sx'],
    ['vr', 'VR Benefícios', /\bvr\b|vr beneficios/, '#00A650', '#FFFFFF', 'VR'],
    ['ticket', 'Ticket', /ticket|edenred/, '#E2231A', '#FFFFFF', 'Tk'],
  ];
  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function bancoVisual(nome) {
    const n = semAcento(nome); if (n.length < 2) return null;
    const b = BANCOS.find((x) => x[2].test(n)); return b ? { id: b[0], nome: b[1], cor: b[3], fg: b[4], sigla: b[5] } : null;
  }


  /* Assistente: responde perguntas sobre a conta da própria pessoa, só com os dados que já estão no aparelho (nada sai do app).
     ctx = { lancs, contas, cartoes, mes, hoje, conexoes, atalhos: [[grupo, titulo, desc, attrs, palavras]] } -> { texto, acoes: [{ rotulo, attrs }] } */
  const MESES_TXT = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function periodoDe(t, ctx) {
    const hoje = ctx.hoje || hojeISO(); const mes = ctx.mes || mesDe(hoje);
    const mi = MESES_TXT.findIndex((n) => new RegExp('\\b' + n + '\\b').test(t));
    if (/hoje/.test(t)) return { de: hoje, ate: hoje, rotulo: 'hoje' };
    if (/ontem/.test(t)) { const d = new Date(hoje + 'T12:00:00'); d.setDate(d.getDate() - 1); const i = d.toISOString().slice(0, 10); return { de: i, ate: i, rotulo: 'ontem' }; }
    if (/semana/.test(t)) { const d = new Date(hoje + 'T12:00:00'); d.setDate(d.getDate() - 6); return { de: d.toISOString().slice(0, 10), ate: hoje, rotulo: 'nos últimos 7 dias' }; }
    if (/mes passado|ultimo mes/.test(t)) { const x = somaMes(mesDe(hoje), -1); return { de: x + '-01', ate: x + '-31', rotulo: 'no mês passado' }; }
    if (/\bano\b/.test(t)) { const a = hoje.slice(0, 4); return { de: a + '-01-01', ate: a + '-12-31', rotulo: `em ${a}` }; }
    if (mi >= 0) { const x = `${mes.slice(0, 4)}-${String(mi + 1).padStart(2, '0')}`; return { de: x + '-01', ate: x + '-31', rotulo: `em ${MESES_TXT[mi] === 'marco' ? 'março' : MESES_TXT[mi]}` }; }
    return { de: mes + '-01', ate: mes + '-31', rotulo: mes === mesDe(hoje) ? 'neste mês' : 'em ' + mes.split('-').reverse().join('/') };
  }
  function responder(pergunta, ctx) {
    const t = semAcento(pergunta).replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim(); const hoje = ctx.hoje || hojeISO();
    const lancs = (ctx.lancs || []).filter((l) => !l.ignorar && l.tipo !== 'transf'); const per = periodoDe(t, ctx);
    const doPer = lancs.filter((l) => l.data >= per.de && l.data <= per.ate); const soma = (arr) => arred(arr.reduce((x, l) => x + l.valor, 0));
    const desp = doPer.filter((l) => l.tipo === 'despesa'); const rec = doPer.filter((l) => l.tipo === 'receita');
    const top = (arr, n = 3) => arr.slice().sort((x, y) => y.valor - x.valor).slice(0, n).map((l) => `• ${l.desc || l.categoria}: ${brl(l.valor)}`).join('\n');
    const porCat = (arr) => Object.entries(arr.reduce((o, l) => ((o[l.categoria] = arred((o[l.categoria] || 0) + l.valor)), o), {})).sort((x, y) => y[1] - x[1]);
    const R = (texto, acoes = []) => ({ texto, acoes });
    const atalhos = ctx.atalhos || [];
    const acharAtalhos = () => {
      const pal = t.split(' ').filter((w) => w.length > 3 && !/^(como|onde|posso|quero|fazer|para|isso|essa|esse|minha|meu|tenho|pode|ajuda|aplicativo|preciso)$/.test(w)); if (!pal.length) return [];
      return atalhos.map((a) => [a, pal.filter((w) => semAcento(a.slice(1, 5).join(' ')).includes(w.replace(/s$/, ''))).length]).filter((x) => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => ({ rotulo: x[0][1], attrs: x[0][3], desc: x[0][2] }));
    };
    if (/^(oi|ola|e ai|bom dia|boa tarde|boa noite)\b/.test(t)) return R('Olá! Posso responder sobre o seu saldo, quanto entrou e saiu, PIX, faturas, vencimentos e onde fica cada função da plataforma. O que você quer saber?');
    if (/ajuda|o que (voce|vc) (faz|sabe)|o que posso perguntar/.test(t)) return R('Pergunte coisas como:\n• Qual é o meu saldo?\n• Quanto gastei este mês?\n• Quanto entrou de PIX?\n• Quanto gastei com mercado?\n• Quando vence a fatura?\n• Quanto posso gastar por dia?\n• Onde conecto meu banco?');
    if (/\bpix\b/.test(t)) { const px = doPer.filter((l) => /\bpix\b/i.test(l.desc || '')); const i = px.filter((l) => l.tipo === 'receita'); const o = px.filter((l) => l.tipo === 'despesa'); return R(`PIX ${per.rotulo}:\n↙ Recebido: ${brl(soma(i))} (${i.length})\n↗ Enviado: ${brl(soma(o))} (${o.length})${px.length ? '\n\nMaiores:\n' + top(px, 3) : ''}`, [{ rotulo: 'Ver extrato do banco', attrs: 'data-acao="ver-extrato" data-id="todos"' }]); }
    if (/por dia|posso gastar|gastar por dia/.test(t)) { const r = resumoMes(ctx.lancs || [], mesDe(hoje)); const sd = sobraPorDia(r, mesDe(hoje), hoje); return R(sd ? (sd.negativo ? 'O mês está no vermelho: despesas maiores que as receitas. Hoje o ideal é não gastar mais.' : `Você pode gastar cerca de ${brl(sd.porDia)} por dia até o fim do mês (${sd.restam} dias).`) : 'Só consigo calcular isso para o mês atual.'); }
    if (/fatura|cartao|limite/.test(t) && !/conectar|cadastr|adicion/.test(t)) {
      const fs = faturas(ctx.lancs || [], ctx.cartoes || []).filter((f) => !f.paga); if (!(ctx.cartoes || []).length) return R('Você ainda não tem cartão cadastrado. Se o seu banco está conectado, o cartão aparece sozinho.', [{ rotulo: 'Ver bancos conectados', attrs: 'data-acao="openfinance"' }]);
      return R(fs.length ? 'Faturas em aberto:\n' + fs.map((f) => `• ${f.cartao}: ${brl(f.aberto)}, vence ${f.vencimento.split('-').reverse().join('/')}`).join('\n') + '\n\n' + (ctx.cartoes || []).map((c) => `${c.nome}: limite usado ${brl(limiteUsado(ctx.lancs || [], c.id))}${c.limite ? ' de ' + brl(c.limite) : ''}`).join('\n') : 'Nenhuma fatura em aberto. 🎉', [{ rotulo: 'Abrir cartões', attrs: 'data-tela="cartoes"' }]);
    }
    if (/vence|vencimento|a pagar|pendente|boleto|atrasad/.test(t)) { const ap = aPagar(ctx.lancs || [], ctx.cartoes || [], hoje).slice(0, 5); return R(ap.length ? 'Próximos pagamentos:\n' + ap.map((i) => `• ${i.titulo}: ${brl(i.valor)}, ${i.atrasado ? 'ATRASADO desde ' : 'vence '}${i.vencimento.split('-').reverse().join('/')}`).join('\n') : 'Nada pendente. Tudo em dia! 🎉', [{ rotulo: 'Ver vencimentos', attrs: 'data-acao="ir-pagar"' }]); }
    if (/maior(es)? (gasto|despesa)|gastei mais|onde gastei/.test(t)) return R(desp.length ? `Maiores gastos ${per.rotulo}:\n${top(desp, 5)}` : `Nenhuma despesa ${per.rotulo}.`);
    if (/\bsaldo\b|quanto (eu )?tenho|dinheiro (na|em) (conta|banco)/.test(t) && !/projec|previs/.test(t)) {
      const cs = (ctx.contas || []).filter((c) => !c.fora && c.tipo !== 'investimento'); const tot = arred(cs.reduce((x, c) => x + saldoConta(ctx.lancs || [], c), 0)); const bs = (ctx.conexoes || []).filter((c) => c.saldo != null);
      return R(`Seu saldo geral é ${brl(tot)}.\n${cs.map((c) => `• ${c.nome}: ${brl(saldoConta(ctx.lancs || [], c))}`).join('\n')}${bs.length ? `\n\nSaldo real informado pelos bancos: ${brl(arred(bs.reduce((x, c) => x + c.saldo, 0)))}` : ''}`, [{ rotulo: 'Ver extrato do banco', attrs: 'data-acao="ver-extrato" data-id="todos"' }]);
    }
    if (/sobrou|sobra|economi|resultado|balanco|poupei|lucro/.test(t)) { const r = soma(rec); const d = soma(desp); return R(`${per.rotulo[0].toUpperCase() + per.rotulo.slice(1)}: entrou ${brl(r)}, saiu ${brl(d)}. Resultado: ${brl(arred(r - d))}${r - d < 0 ? ' (no vermelho)' : ''}.`); }
    const cats = [...new Set(lancs.map((l) => l.categoria).filter(Boolean))]; const catAchada = cats.find((c) => t.includes(semAcento(c)));
    const m1 = /(?:com|no|na|em|de|do|da)\s+([a-z0-9 ]{3,30})$/.exec(t); const termo = catAchada ? '' : (m1 ? m1[1].trim() : '');
    if (/gast|paguei|despes|quanto/.test(t) && (catAchada || (termo && !/mes|ano|semana|hoje|ontem/.test(termo)))) {
      const arr = desp.filter((l) => (catAchada ? l.categoria === catAchada : semAcento(l.desc).includes(termo)));
      return R(arr.length ? `${catAchada ? 'Em ' + catAchada : 'Com "' + termo + '"'} você gastou ${brl(soma(arr))} ${per.rotulo} (${arr.length} lançamento${arr.length === 1 ? '' : 's'}).\n${top(arr, 3)}` : `Não achei despesas ${catAchada ? 'em ' + catAchada : 'com "' + termo + '"'} ${per.rotulo}.`);
    }
    if (/receit|entrou|entrada|recebi|ganhei|renda/.test(t)) return R(rec.length ? `Entraram ${brl(soma(rec))} ${per.rotulo} (${rec.length} lançamento${rec.length === 1 ? '' : 's'}).\n${top(rec, 3)}` : `Nenhuma receita ${per.rotulo}.`);
    if (/despes|gast|saiu|saida|paguei/.test(t)) { const cs = porCat(desp).slice(0, 3); return R(desp.length ? `Você gastou ${brl(soma(desp))} ${per.rotulo} (${desp.length} lançamento${desp.length === 1 ? '' : 's'}).\n\nPor categoria:\n${cs.map(([n, v]) => `• ${n}: ${brl(v)}`).join('\n')}` : `Nenhuma despesa ${per.rotulo}.`); }
    const ac = acharAtalhos();
    if (ac.length) return R('Achei isto na plataforma:\n' + ac.map((a) => `• ${a.rotulo}: ${a.desc}`).join('\n'), ac.map((a) => ({ rotulo: a.rotulo, attrs: a.attrs })));
    return R('Não entendi essa. Tente perguntar sobre saldo, gastos, receitas, PIX, fatura ou vencimentos. Diga "ajuda" para ver exemplos.');
  }

  /* Segurança de dados que viram HTML/estilo (vêm de cópia de segurança, que pode ser de terceiros) */
  function corSegura(cor, padrao) { return /^#[0-9a-fA-F]{6}$/.test(String(cor || '')) ? String(cor) : padrao; }
  function iconeSeguro(icone) { return String(icone == null ? '' : icone).replace(/[<>&"'`\\]/g, '').slice(0, 8); }

  /* Fatura de cartão em PDF (Nubank, Itaú, Mercado Pago, Inter, C6, Bradesco…): recebe as LINHAS de texto já lidas do PDF e devolve as compras.
     Linha de compra = data (05/11, 05/11/2026 ou "05 NOV") + descrição + valor no fim. "03/10", "Parcela 3 de 10" viram parcela. Pagamentos e totais ficam de fora. */

  /* "LOJA X PARC 03/10", "Loja X 3/10", "Loja X Parcela 3 de 10" → { base: 'LOJA X', n: 3, de: 10 }. Sem parcela: null. */
  function parcelaDaDescricao(desc) {
    const t = String(desc || ''); const pm = t.match(/(?:\bparc(?:ela)?\.?\s*)?(?<![\d\/])(\d{1,2})\s*(?:\/|\bde\b)\s*(\d{1,2})(?![\d\/])/i); /* o Mercado Pago cola no nome: "LOJA03/05" */
    if (!pm) return null; const n = Number(pm[1]); const de = Number(pm[2]);
    if (de < 2 || de > 60 || n < 1 || n > de) return null;
    return { base: t.replace(pm[0], ' ').replace(/\s+/g, ' ').replace(/^[-–·\s]+|[-–·\s]+$/g, ''), n, de };
  }
  /* Lançamento que o usuário já tinha feito (ou deixado a pagar/receber) e que o banco acabou de confirmar: mesmo tipo, mesmo valor, mesma conta,
     data até 3 dias de diferença e ainda não confirmado pelo banco. Evita lançar duas vezes e dá baixa sozinho ("Salário" previsto → recebido). */
  function conciliar(lancs, novo) {
    const t = new Date(novo.data + 'T12:00:00').getTime();
    return (lancs || []).find((l) => l.tipo === novo.tipo && l.conta === novo.conta && Math.abs(Number(l.valor) - Number(novo.valor)) < 0.005
      && !/Veio do banco/.test(l.nota || '') && !l.conciliado && Math.abs(new Date(l.data + 'T12:00:00').getTime() - t) <= 3 * 864e5) || null;
  }


  /* Ícone pelo nome da conta (Luz, Água, Netflix…), para cada uma ter o seu; sem palavra conhecida, usa o da categoria. */
  const ICONES_NOME = [[/\b(luz|energia|enel|cemig|cpfl|light)\b/, '💡'], [/\b(agua|saneamento|sabesp|copasa|sanepar)\b/, '💧'], [/\b(internet|fibra|wi-?fi|vivo|claro|tim|oi)\b/, '📶'], [/\b(gas|comgas)\b/, '🔥'], [/\b(claude|chatgpt|openai|gemini|copilot|midjourney)\b/, '🤖'], [/\b(netflix|prime video|disney|max|hbo|globoplay|youtube)\b/, '🎬'], [/\b(spotify|deezer|apple music)\b/, '🎧'], [/\b(iphone|celular|samsung|motorola|xiaomi|smartphone)\b/, '📱'], [/\b(sofa|movel|moveis|casa decor|decor|colchao|geladeira|fogao)\b/, '🛋️'], [/\b(vidro|vidrominas|vidracaria)\b/, '🪟'], [/\b(aluguel|condominio|iptu)\b/, '🏠'], [/\b(academia|smartfit|gym)\b/, '🏋️'], [/\b(escola|faculdade|curso|mensalidade)\b/, '🎓'], [/\b(plano de saude|unimed|amil|hapvida|seguro)\b/, '🩺'], [/\b(telefone|celular plano)\b/, '📞'], [/\b(carro|veiculo|financiamento|ipva)\b/, '🚗'], [/\b(cartao|luiza|magalu|magazine)\b/, '💳']];
  function iconeDoNome(desc, padrao) { const n = normalizar(desc); const x = ICONES_NOME.find(([re]) => re.test(n)); return x ? x[1] : padrao; }

  const MESES_ABREV = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
  const MESES_EXT = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
  /* Print ou foto da fatura no app do banco: a parcela vem na linha de baixo ("Parcela 6/12") e o valor na de cima. Junta as duas. */
  function juntarLinhasApp(linhas) {
    const out = [];
    for (let i = 0; i < linhas.length; i++) {
      const l = String(linhas[i]).replace(/\s+/g, ' ').trim(); const prox = String(linhas[i + 1] || '').replace(/\s+/g, ' ').trim();
      /* leitura de imagem às vezes devolve o nome numa linha e "17 NOV R$ 238,66" na seguinte (a parcela vem depois): refaz a linha da compra */
      const so = l.match(/^(\d{1,2}\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?|\d{2}\/\d{2})\s+([-−]?R\$\s*\d{1,3}(?:\.\d{3})*,\d{2})\s*\S?$/i);
      const ant = out[out.length - 1];
      if (so && ant && /[a-zà-ú]{2}/i.test(ant) && !/R\$|^\d{1,2}\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b|^\d{2}\/\d{2}\b/i.test(ant)) {
        let desc = ant; let parc = '';
        const p1 = prox.match(/^parcela \d+\/\d+/i); const p2 = prox.match(/^\d{1,2}\/\d{1,2}\b/);
        if (p1) { parc = p1[0]; i++; } else if (p2) { parc = `Parcela ${p2[0]}`; desc = desc.replace(/\s*-?\s*parcela$/i, ''); i++; }
        out[out.length - 1] = `${so[1]} ${desc.replace(/\s*-\s*$/, '')} ${parc} ${so[2]}`.replace(/\s+/g, ' ');
        continue;
      }
      const v = l.match(/^(.*?)\s+([-−]?R\$\s*\d{1,3}(?:\.\d{3})*,\d{2})$/);
      if (v && /^(parcela|\d{1,2}\/\d{1,2}$)/i.test(prox) && /^\d{1,2}(\s|\/)/.test(l) && !/^\d{1,2}\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s*$/i.test(prox)) { out.push(`${v[1].replace(/\s*parcela$/i, '')} ${prox.replace(/^(\d+\/\d+)$/, 'Parcela $1')} ${v[2]}`); i++; }
      else if (/^\d{1,2}\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s+.*[^\d.,]$/i.test(l) && /^(parcela \d+\/\d+)?\s*[-−]?R\$\s*\d{1,3}(?:\.\d{3})*,\d{2}$/i.test(prox)) { out.push(`${l} ${prox.replace(/^parcela (\d+\/\d+)\s*/i, 'Parcela $1 ')}`); i++; }
      else if (l) out.push(l);
    }
    return out;
  }
  function lerFaturaPDF(linhas, hoje = hojeISO()) {
    linhas = juntarLinhasApp(linhas);
    const txt = linhas.join('\n');
    const semAc = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const mv = txt.match(/vencimento[^\d\n]{0,30}(\d{2})\/(\d{2})\/(\d{4})/i) || txt.match(/vence[^\d\n]{0,20}(\d{2})\/(\d{2})\/(\d{4})/i);
    let vencimento = mv ? `${mv[3]}-${mv[2]}-${mv[1]}` : undefined;
    if (!vencimento) { /* "Vencimento • 28 de Dezembro" (app do banco): o ano vem de "Dezembro de 2026" ou, sem ele, de hoje */
      const x = /vencimento\D{0,6}(\d{1,2}) de ([a-zç]+)/.exec(semAc(txt)); const mes = x && MESES_EXT[x[2]];
      if (mes) { const ya = new RegExp(`${x[2]} de (\\d{4})`).exec(semAc(txt)); let ano = ya ? Number(ya[1]) : Number(hoje.slice(0, 4)); if (!ya && mes < Number(hoje.slice(5, 7)) - 6) ano += 1; vencimento = `${ano}-${String(mes).padStart(2, '0')}-${String(x[1]).padStart(2, '0')}`; }
    }
    const ref = vencimento || hoje; const refAno = Number(ref.slice(0, 4)); const refMes = Number(ref.slice(5, 7));
    const lista = [];
    linhas.forEach((bruta) => {
      let l = bruta.replace(/\s+/g, ' ').trim(); if (!l) return;
      let dia; let mes; let ano;
      let m = l.match(/^(\d{2})\/(\d{2})(?:\/(\d{2,4}))?\s+/);
      if (m) { dia = Number(m[1]); mes = Number(m[2]); ano = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : 0; }
      else { m = l.match(/^(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s+/i); if (m) { dia = Number(m[1]); mes = MESES_ABREV[m[2].toLowerCase()]; ano = 0; } }
      if (!m || dia < 1 || dia > 31 || mes < 1 || mes > 12) return;
      l = l.slice(m[0].length);
      /* O valor da compra é o PRIMEIRO depois do nome: o que vier depois na mesma altura é de outra coluna do PDF (limites, taxas).
         Exceção: compra no exterior (dólar, cotação com 4 casas, valor em reais), em que vale o número depois da cotação. */
      const cot = l.match(/\d+,\d{4}(?!\d)\s+(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}(?:\s*(?:-|CR)(?![\w]))?/);
      const p1 = cot || (/US\$/i.test(l) ? null : l.match(/(?<![\d.,])-?\d{1,3}(?:\.\d{3})*,\d{2}(?![\d%])(?:\s*(?:-|CR)(?![\w]))?/));
      if (p1) l = l.slice(0, p1.index + p1[0].length);
      const v = l.match(/(-|−)?\s*(?:R\$\s*)?(-|−)?\s*(\d{1,3}(?:\.\d{3})*,\d{2})\s*(-|CR|C)?\s*$/);
      if (!v) return;
      const valor = numeroBR(v[3]); if (!valor) return;
      let desc = l.slice(0, v.index).replace(/\b(R\$|US\$)\s*$/i, '').trim();
      const pd = parcelaDaDescricao(desc); const parcela = pd ? { n: pd.n, de: pd.de } : undefined; if (pd) desc = pd.base;
      desc = desc.replace(/\s+/g, ' ').replace(/^[-–·\s]+|[-–·\s]+$/g, '');
      if (!/[a-zà-ú]{2}/i.test(desc)) return;
      if (/pagamento|pgto|pag\.? fatura|saldo (anterior|restante)|total d[ae]|^total\b|fatura anterior|limite (total|dispon)/i.test(desc)) return;
      const credito = !!(v[1] || v[2] || /^(-|CR)$/i.test(v[4] || '')) || /estorno|cr[eé]dito de|devolu[cç][aã]o/i.test(desc);
      /* pagamento da fatura anterior ("PAG BOLETO BANCARIO 2.023,44 -") não é compra nem estorno: fica de fora. "PAG*Loja" sem sinal de crédito continua. */
      if (/\bpag\.? ?(boleto|fatura|debito|d[eé]bito|em conta|pix)\b/i.test(desc) || (credito && /^pag|boleto|d[eé]bito autom|cr[eé]dito em conta/i.test(desc))) return;
      if (!ano) ano = mes > refMes + 1 ? refAno - 1 : refAno;
      const data = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      lista.push({ data, desc: desc.slice(0, 80), valor: Math.abs(valor), tipo: credito ? 'receita' : 'despesa', ...(parcela ? { parcela } : {}) });
    });
    const mt = txt.match(/(?:total a pagar|total da (?:sua )?fatura|total desta fatura|valor da fatura|fatura atual)[^\d\n]{0,30}(?:\n[^\d\n]{0,30})?(\d{1,3}(?:\.\d{3})*,\d{2})/i);
    /* identidade de cada linha: duas compras iguais no mesmo dia entram as duas; importar o mesmo PDF de novo não repete */
    const vistos = {};
    lista.forEach((x) => { const k = `pdf|${x.data}|${x.valor}|${x.desc}|${x.parcela ? `${x.parcela.n}/${x.parcela.de}` : ''}`; vistos[k] = (vistos[k] || 0) + 1; x.ref = `${k}|${vistos[k]}`; });
    /* dados do cartão, só quando vêm em linha própria e com dois-pontos (colunas soltas do banco não contam) */
    const dado = (re) => { const x = linhas.map((l) => re.exec(l.replace(/\s+/g, ' ').trim())).find(Boolean); return x ? x[1] : undefined; };
    const fech = dado(/^dia de fechamento: (\d{1,2})$/i); const lim = dado(/^limite total do cart[aã]o: R\$ ?([\d.]+,\d{2})$/i); const livre = dado(/^limite dispon[ií]vel: R\$ ?([\d.]+,\d{2})$/i);
    if (fech) lista.fechamento = Number(fech);
    if (lim) lista.limite = numeroBR(lim);
    if (livre) lista.disponivel = numeroBR(livre);
    lista.paga = !!dado(/^situa[cç][aã]o: (fatura paga)$/i);
    lista.cartao = true; lista.vencimento = vencimento; lista.total = mt ? numeroBR(mt[1]) : undefined;
    /* de qual banco é: o nome que mais aparece no PDF */
    const baixo = txt.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const achados = [['bradesco', /bradesco/g], ['nubank', /nubank|nu pagamentos/g], ['itau', /\bitau\b/g], ['santander', /santander/g], ['mercadopago', /mercado ?pago/g], ['inter', /banco inter\b/g], ['c6', /\bc6 ?bank\b/g], ['caixa', /caixa economica|cartoes caixa/g], ['bb', /banco do brasil|ourocard/g]]
      .map(([id, re]) => [id, (baixo.match(re) || []).length]).sort((a, b) => b[1] - a[1]);
    lista.banco = achados[0][1] ? achados[0][0] : undefined;
    return lista;
  }

  /* Conserta parcela importada que a edição renumerou (5/5 virava 1/1): a identidade da linha do PDF guarda o número certo. */
  function restaurarParcela(l) {
    const m = l && l.modoSerie === 'parcelado' && /^pdf\|.*\|(\d+)\/(\d+)\|\d+$/.exec(l.ref || '');
    if (!m || !(l.n < Number(m[1]))) return l;
    l.n = Number(m[1]); l.de = Number(m[2]); l.desc = `${String(l.desc).replace(/ \(\d+\/\d+\)$/, '')} (${l.n}/${l.de})`;
    return l;
  }

  /* Quanto ainda falta pagar de tudo que é parcelado (acaba um dia), separado por tipo. Conta fixa e assinatura ficam fora. */
  const TIPOS_DIVIDA = [
    ['emprestimo', 'Empréstimos', /emprest|consignad|credito pessoal|cheque especial/],
    ['financiamento', 'Financiamentos e consórcios', /financ|consorcio/],
    ['acordo', 'Acordos, impostos e dívidas', /acordo|renegoci|divida|parcelamento|iptu|ipva|imposto|multa/],
    ['outros', 'Outras compras parceladas', /./],
  ];
  function dividas(lancs, cartoes, hoje = hojeISO()) {
    const series = {};
    lancs.filter((l) => l.modoSerie === 'parcelado' && l.serie && l.tipo === 'despesa' && !l.pago && !l.ignorar).forEach((l) => { (series[l.serie] = series[l.serie] || []).push(l); });
    const itens = Object.entries(series).map(([serie, ls]) => {
      ls.sort((a, b) => a.data.localeCompare(b.data));
      const prox = ls[0]; const nome = String(prox.desc).replace(/ \(\d+\/\d+\)$/, '');
      const cartao = ehCartao(prox) && (cartoes || []).find((c) => c.id === idCartao(prox));
      const texto = normalizar(`${nome} ${prox.categoria || ''}`);
      return { serie, nome, id: prox.id, categoria: prox.categoria,
        tipo: ehCartao(prox) ? 'cartao' : TIPOS_DIVIDA.find((t) => t[2].test(texto))[0],
        cartao: cartao ? cartao.nome : '', parcela: prox.valor, faltam: ls.length,
        total: arred(ls.reduce((t, l) => t + l.valor, 0)),
        fim: dataVista(ls[ls.length - 1], cartoes), atrasadas: ls.filter((l) => dataVista(l, cartoes) < hoje).length };
    });
    const soma = (arr, k) => arred(arr.reduce((t, x) => t + x[k], 0));
    const grupos = [['cartao', 'Cartão de crédito'], ...TIPOS_DIVIDA].map(([tipo, titulo]) => {
      const doTipo = itens.filter((x) => x.tipo === tipo).sort((a, b) => b.total - a.total);
      return { tipo, titulo, itens: doTipo, total: soma(doTipo, 'total'), porMes: soma(doTipo, 'parcela') };
    }).filter((g) => g.itens.length);
    return { grupos, total: soma(grupos, 'total'), porMes: soma(grupos, 'porMes'), fim: itens.reduce((f, x) => (x.fim > f ? x.fim : f), '') };
  }

  /* mês em que o lançamento pesa no bolso: compra no cartão conta no vencimento da fatura */
  function dataVista(l, cartoes) {
    const c = ehCartao(l) && l.tipo === 'despesa' && (cartoes || []).find((x) => x.id === idCartao(l));
    return c ? faturaDe(c, l.data).vencimento : l.data;
  }

  /* quem abre o endereço pela primeira vez vê a home; link de e-mail, app instalado e quem já usou vão direto para Entrar */
  function mostrarHome({ busca, ancora, instalado, jaUsou }) { return !busca && !ancora && !instalado && !jaUsou; }

  /* ---------- investimentos e patrimônio (valores digitados por você: sem cotação em tempo real) ---------- */
  const CLASSES = [['rf', 'Renda fixa e caixinhas', '🏦'], ['tesouro', 'Tesouro Direto', '🏛️'], ['acoes', 'Ações', '📈'], ['fiis', 'Fundos imobiliários', '🏢'], ['cripto', 'Cripto', '🪙'], ['outros', 'Outros', '📦']];
  const cent = (v) => Math.round((Number(v) || 0) * 100);
  const reais = (c) => c / 100;
  const classeDe = (t) => { const k = semAcento(t); const x = CLASSES.find(([id, nome]) => id === k || semAcento(nome) === k); if (x) return x[0]; if (/tesouro/.test(k)) return 'tesouro'; if (/fii|imobili/.test(k)) return 'fiis'; if (/acao|acoes/.test(k)) return 'acoes'; if (/cripto|bitcoin/.test(k)) return 'cripto'; if (/renda fixa|cdb|lci|lca|caixinha|poupanca/.test(k)) return 'rf'; return 'outros'; };

  /* Cada ativo guarda os aportes (negativo = resgate) e o valor atual que você informa. Contas em centavos para não acumular erro. */
  function resumoAtivo(a) {
    const aplicadoC = (a.aportes || []).reduce((t, x) => t + cent(x.valor), 0); const atualC = cent(a.atual);
    const qtd = Number(a.qtd) || 0;
    return { id: a.id, nome: a.nome, classe: a.classe || 'outros', reserva: !!a.reserva, aplicado: reais(aplicadoC), atual: reais(atualC), ganho: reais(atualC - aplicadoC), pct: aplicadoC > 0 ? Math.round(((atualC - aplicadoC) / aplicadoC) * 1000) / 10 : null, qtd, precoMedio: qtd > 0 && aplicadoC > 0 ? reais(Math.round(aplicadoC / qtd)) : null, atualizadoEm: a.atualizadoEm || '' };
  }
  function carteira(ativos) {
    const itens = (ativos || []).map(resumoAtivo);
    const aplicadoC = itens.reduce((t, x) => t + cent(x.aplicado), 0); const atualC = itens.reduce((t, x) => t + cent(x.atual), 0);
    const por = {}; itens.forEach((x) => { por[x.classe] = (por[x.classe] || 0) + cent(x.atual); });
    const grupos = CLASSES.filter(([id]) => por[id] > 0).map(([id, nome, icone]) => ({ classe: id, nome, icone, valor: reais(por[id]), pct: 0 }));
    if (atualC > 0) { // maior resto: os percentuais sempre somam 100
      const brutos = grupos.map((g) => (cent(g.valor) / atualC) * 100); grupos.forEach((g, i) => { g.pct = Math.floor(brutos[i]); });
      let falta = 100 - grupos.reduce((t, g) => t + g.pct, 0);
      brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (falta > 0) { grupos[i].pct += 1; falta -= 1; } });
    }
    return { itens, aplicado: reais(aplicadoC), atual: reais(atualC), ganho: reais(atualC - aplicadoC), pct: aplicadoC > 0 ? Math.round(((atualC - aplicadoC) / aplicadoC) * 1000) / 10 : null, grupos };
  }
  /* Patrimônio = dinheiro em conta + investido − o que ainda deve em parcelas. */
  function patrimonio(d, hoje = hojeISO()) {
    const cs = (d.contas || []).filter((c) => !c.fora);
    const somaC = (f) => cs.filter(f).reduce((t, c) => t + cent(saldoConta(d.lancs, c)), 0);
    const emConta = somaC((c) => c.tipo !== 'investimento'); const emContaInv = somaC((c) => c.tipo === 'investimento');
    const cart = carteira(d.ativos); const deve = cent(dividas(d.lancs, d.cartoes, hoje).total);
    const investidoC = emContaInv + cent(cart.atual);
    return { emConta: reais(emConta), investido: reais(investidoC), deve: reais(deve), liquido: reais(emConta + investidoC - deve), carteira: cart };
  }
  /* Reserva: média dos gastos dos últimos 3 meses × 6. Conta o dinheiro em conta e os ativos marcados "para a reserva". */
  function reservaPlano(lancs, contas, ativos, hoje = hojeISO()) {
    const r = reservaEmergencia(lancs, contas, hoje);
    const extraC = (ativos || []).filter((a) => a.reserva).reduce((t, a) => t + cent(a.atual), 0);
    const guardadoC = cent(r.disponivel) + extraC; const metaC = cent(r.meta);
    return { media: r.media, meta: r.meta, guardado: reais(guardadoC), falta: reais(Math.max(0, metaC - guardadoC)), meses: r.media ? Math.round((guardadoC / cent(r.media)) * 10) / 10 : null, pct: metaC > 0 ? Math.min(100, Math.floor((guardadoC / metaC) * 100)) : 0, semHistorico: !r.media };
  }
  /* Termômetro sem login: quantos meses o valor guardado cobre. */
  function termometroReserva(gastoMensal, guardado) {
    const g = cent(gastoMensal); const v = cent(guardado);
    if (!(g > 0)) return { meses: null, meta: 0, falta: 0, pct: 0 };
    return { meses: Math.round((v / g) * 10) / 10, meta: reais(g * 6), falta: reais(Math.max(0, g * 6 - v)), pct: Math.min(100, Math.floor((v / (g * 6)) * 100)) };
  }
  /* Aportes líquidos (aportes menos resgates) dos últimos meses, do mais antigo ao mais novo; meses sem movimento aparecem com 0. */
  function aportesPorMes(ativos, hoje = hojeISO(), n = 6) {
    const fim = mesDe(hoje); const meses = []; for (let i = n - 1; i >= 0; i--) meses.push(somaMes(fim, -i));
    const tot = Object.fromEntries(meses.map((m) => [m, 0]));
    (ativos || []).forEach((a) => (a.aportes || []).forEach((x) => { const m = String(x.data || '').slice(0, 7); if (m in tot) tot[m] += cent(x.valor); }));
    return meses.map((m) => ({ mes: m, valor: reais(tot[m]) }));
  }
  /* Uma foto do patrimônio por mês (a mais recente do mês vale); guarda 24. */
  function registrarPatrimonio(hist, mes, valor) {
    const l = (hist || []).filter((x) => x.mes !== mes).concat([{ mes, valor: arred(valor) }]).sort((a, b) => a.mes.localeCompare(b.mes));
    return l.slice(-24);
  }
  const protegeCelula = (v) => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) ? "'" + t : t; };
  const celulaCSV = (v) => { const t = protegeCelula(v); return /[;"\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const numBR = (v) => String(v).replace('.', ',');
  function ativosParaCSV(ativos) {
    const cab = ['nome', 'classe', 'valor aplicado', 'valor atual', 'quantidade', 'para a reserva'];
    const nomeClasse = (id) => (CLASSES.find((c) => c[0] === id) || CLASSES[5])[1];
    const linhas = (ativos || []).map(resumoAtivo).map((x) => [x.nome, nomeClasse(x.classe), numBR(x.aplicado.toFixed(2)), numBR(x.atual.toFixed(2)), x.qtd ? numBR(String(x.qtd)) : '', x.reserva ? 'sim' : 'não'].map(celulaCSV).join(';'));
    return [cab.join(';'), ...linhas].join('\r\n') + '\r\n';
  }
  function dividirCSV(linha, sep) {
    const out = []; let cur = ''; let asp = false;
    for (let i = 0; i < linha.length; i++) { const ch = linha[i]; if (asp) { if (ch === '"' && linha[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') asp = false; else cur += ch; } else if (ch === '"') asp = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur); return out.map((c) => c.replace(/^'(?=[=+\-@])/, '').trim());
  }
  /* Lê o CSV de ativos (o mesmo formato que a exportação gera). Linhas sem nome ou com valor inválido são contadas em "ignoradas". */
  function lerCSVAtivos(texto) {
    const linhas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    if (linhas.length < 2) return { ativos: [], ignoradas: 0 };
    const sep = (linhas[0].match(/;/g) || []).length >= (linhas[0].match(/,/g) || []).length ? ';' : ',';
    const cab = dividirCSV(linhas[0], sep).map(semAcento);
    const col = (re) => cab.findIndex((c) => re.test(c));
    const iN = col(/^nome|ativo/); const iC = col(/classe|tipo/); const iA = col(/aplicado|investido/); const iV = col(/atual/); const iQ = col(/quant/); const iR = col(/reserva/);
    if (iN < 0 || (iA < 0 && iV < 0)) return { ativos: [], ignoradas: linhas.length - 1, formatoInvalido: true };
    const out = []; let ignoradas = 0;
    linhas.slice(1).forEach((l) => {
      const c = dividirCSV(l, sep); const nome = (c[iN] || '').slice(0, 60);
      const ap = iA >= 0 && c[iA] !== '' ? numeroBR(c[iA]) : null; const at = iV >= 0 && c[iV] !== '' ? numeroBR(c[iV]) : null;
      if (!nome || [ap, at].some((v) => v !== null && !Number.isFinite(v)) || (ap === null && at === null) || (ap !== null && ap < 0) || (at !== null && at < 0)) { ignoradas += 1; return; }
      const aplicado = ap === null ? at : ap; const atual = at === null ? aplicado : at;
      const q = iQ >= 0 && c[iQ] !== '' ? numeroBR(c[iQ]) : 0;
      out.push({ nome, classe: iC >= 0 ? classeDe(c[iC]) : 'outros', aplicado: arred(aplicado), atual: arred(atual), qtd: Number.isFinite(q) && q > 0 ? q : 0, reserva: iR >= 0 && /^(sim|s|1|true)$/i.test(c[iR]) });
    });
    return { ativos: out, ignoradas };
  }

  const api = { aportesPorMes, CLASSES, classeDe, resumoAtivo, carteira, patrimonio, reservaPlano, termometroReserva, registrarPatrimonio, ativosParaCSV, lerCSVAtivos, mostrarHome, dividas, doExtrato, dataVista, disponivel, restaurarParcela, iconeDoNome, parcelaDaDescricao, conciliar, lerFaturaPDF, juntarLinhasApp, tipoDoArquivo, corSegura, iconeSeguro, responder, bancoVisual, BANCOS, vincularSaldoBanco, ritmoOrcamento, decimoTerceiro, ferias, desempenho, acertarSaldoInicial, saldoAteDia, interpretarTexto, projecaoSaldo, gastosAnormais, reservaEmergencia, simularDividas, aReceber, dreMes, limiteMei, juntarDados, sobraPorDia, assinaturas, jurosCompostos, desafio52, contasDoMes, dividir, saldosDivisao, metaObjetivo, CATEGORIAS, catInfo, fluxoMes, sugerirCategoria, comparativo, maioresGastos, resumoPorTag, evolucao, orcamentoMes, arred, brl, mesDe, somaMes, hojeISO, faturaDe, resumoMes, faturas, aPagar, limiteUsado, saldoConta, lerOFX, lerCSV, textoArquivo, numeroBR, ehCartao, idCartao };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Fin = api;
})(typeof window !== 'undefined' ? window : globalThis);
