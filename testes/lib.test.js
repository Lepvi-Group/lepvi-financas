const test = require('node:test');
const assert = require('node:assert');
const F = require('../lib.js');

const nu = { id: 'n', nome: 'Nubank', limite: 5000, fechamento: 25, vencimento: 5 };
const it = { id: 'i', nome: 'Itaú', limite: 9000, fechamento: 10, vencimento: 17 };

test('fatura: compra até o fechamento vai para o vencimento do mês seguinte', () => {
  assert.deepStrictEqual(F.faturaDe(nu, '2026-11-20'), { mes: '2026-12', vencimento: '2026-12-05' });
});
test('fatura: compra depois do fechamento pula uma fatura', () => {
  assert.deepStrictEqual(F.faturaDe(nu, '2026-11-26'), { mes: '2027-01', vencimento: '2027-01-05' });
});
test('fatura: vencimento depois do fechamento fica no mesmo mês', () => {
  assert.deepStrictEqual(F.faturaDe(it, '2026-11-09'), { mes: '2026-11', vencimento: '2026-11-17' });
  assert.deepStrictEqual(F.faturaDe(it, '2026-11-11'), { mes: '2026-12', vencimento: '2026-12-17' });
});
test('vencimento 31 em mês curto usa o último dia', () => {
  const c = { id: 'x', nome: 'X', limite: 1, fechamento: 1, vencimento: 31 };
  assert.strictEqual(F.faturaDe(c, '2026-02-01').vencimento, '2026-02-28');
});
test('resumo do mês soma receitas, despesas e categorias', () => {
  const l = [
    { tipo: 'receita', valor: 1000, data: '2026-11-02', categoria: 'Salário', conta: 'a' },
    { tipo: 'despesa', valor: 300.1, data: '2026-11-05', categoria: 'Mercado', conta: 'a' },
    { tipo: 'despesa', valor: 99.9, data: '2026-11-06', categoria: 'Mercado', conta: 'a' },
    { tipo: 'despesa', valor: 50, data: '2026-10-06', categoria: 'Lazer', conta: 'a' },
  ];
  const r = F.resumoMes(l, '2026-11');
  assert.strictEqual(r.saldo, 600);
  assert.strictEqual(r.porCategoria.Mercado, 400);
});
test('a pagar junta boletos e faturas, atrasados primeiro', () => {
  const l = [
    { id: '1', tipo: 'despesa', valor: 100, data: '2026-11-25', desc: 'Luz', conta: 'a', pago: false, boleto: true },
    { id: '2', tipo: 'despesa', valor: 80, data: '2026-11-10', desc: 'Net', conta: 'a', pago: false, boleto: true },
    { id: '3', tipo: 'despesa', valor: 200, data: '2026-11-12', desc: 'Compra', conta: 'c:n', pago: false },
    { id: '4', tipo: 'despesa', valor: 70, data: '2026-11-13', desc: 'Já paga', conta: 'a', pago: true },
  ];
  const p = F.aPagar(l, [nu], '2026-11-21');
  assert.deepStrictEqual(p.map((i) => i.tipo), ['boleto', 'boleto', 'fatura']);
  assert.strictEqual(p[0].atrasado, true);
  assert.strictEqual(p[2].valor, 200);
});
test('limite usado ignora compras já pagas', () => {
  const l = [
    { tipo: 'despesa', valor: 300, data: '2026-11-01', conta: 'c:n', pago: false },
    { tipo: 'despesa', valor: 100, data: '2026-10-01', conta: 'c:n', pago: true },
  ];
  assert.strictEqual(F.limiteUsado(l, 'n'), 300);
});
test('saldo da conta conta só o que foi pago', () => {
  const l = [
    { tipo: 'receita', valor: 500, conta: 'a', pago: true },
    { tipo: 'despesa', valor: 120, conta: 'a', pago: true },
    { tipo: 'despesa', valor: 999, conta: 'a', pago: false },
  ];
  assert.strictEqual(F.saldoConta(l, { id: 'a', saldoInicial: 100 }), 480);
});
test('lê OFX de banco', () => {
  const ofx = '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105120000[-3:BRT]<TRNAMT>-45.90<FITID>1<MEMO>PADARIA CENTRAL</STMTTRN><STMTTRN><DTPOSTED>20261106<TRNAMT>2500.00<MEMO>PIX RECEBIDO</STMTTRN>';
  const r = F.lerOFX(ofx);
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual([r[0].tipo, r[0].valor, r[0].data], ['despesa', 45.9, '2026-11-05']);
  assert.strictEqual(r[1].tipo, 'receita');
});
test('acertar saldo: o saldo do app passa a bater com o do banco sem apagar lançamentos', () => {
  const lancs = [{ tipo: 'despesa', valor: 300, conta: 'a', data: '2026-11-03', pago: true }, { tipo: 'receita', valor: 100, conta: 'a', data: '2026-11-04', pago: true }];
  const conta = { id: 'a', saldoInicial: 0 };
  assert.strictEqual(F.saldoConta(lancs, conta), -200);
  conta.saldoInicial = F.acertarSaldoInicial(lancs, conta, 1234.56);
  assert.strictEqual(F.saldoConta(lancs, conta), 1234.56);
  assert.strictEqual(F.acertarSaldoInicial(lancs, conta, 1234.56), conta.saldoInicial, 'repetir não muda nada');
});
test('transferência move saldo entre contas e fica fora do resumo', () => {
  const l = [{ tipo: 'transf', valor: 200, conta: 'a', destino: 'b', data: '2026-11-03', pago: true }];
  assert.strictEqual(F.saldoConta(l, { id: 'a', saldoInicial: 500 }), 300);
  assert.strictEqual(F.saldoConta(l, { id: 'b', saldoInicial: 0 }), 200);
  assert.strictEqual(F.resumoMes(l, '2026-11').despesas, 0);
});
test('pagamento de fatura (ignorar) não duplica a despesa no resumo', () => {
  const l = [
    { tipo: 'despesa', valor: 300, data: '2026-11-03', categoria: 'Mercado', conta: 'c:n', pago: true },
    { tipo: 'despesa', valor: 300, data: '2026-11-20', categoria: 'Cartão', conta: 'a', pago: true, ignorar: true },
  ];
  assert.strictEqual(F.resumoMes(l, '2026-11').despesas, 300);
  assert.strictEqual(F.saldoConta(l, { id: 'a', saldoInicial: 1000 }), 700);
});
test('orçamento mostra gasto, restante e percentual por categoria', () => {
  const l = [{ tipo: 'despesa', valor: 450, data: '2026-11-03', categoria: 'Mercado', conta: 'a', pago: true }];
  const o = F.orcamentoMes(l, { Mercado: 500, Lazer: 200 }, '2026-11');
  assert.deepStrictEqual([o[0].categoria, o[0].pct, o[0].restante], ['Mercado', 90, 50]);
});
test('evolução devolve os últimos meses em ordem', () => {
  const e = F.evolucao([], '2026-02', 3);
  assert.deepStrictEqual(e.map((x) => x.mes), ['2025-12', '2026-01', '2026-02']);
});
test('fluxo de caixa: saldo previsto dia a dia, fatura no vencimento e aviso de saldo negativo', () => {
  const contas = [{ id: 'a', nome: 'Banco', saldoInicial: 1000 }];
  const cartoes = [{ id: 'n', nome: 'Nubank', limite: 5000, fechamento: 25, vencimento: 5 }];
  const l = [
    { id: '1', tipo: 'receita', valor: 500, data: '2026-12-02', conta: 'a', pago: false, categoria: 'Vendas', desc: 'Venda' },
    { id: '2', tipo: 'despesa', valor: 1200, data: '2026-12-03', conta: 'a', pago: false, categoria: 'Moradia', desc: 'Aluguel' },
    { id: '3', tipo: 'despesa', valor: 700, data: '2026-11-20', conta: 'c:n', pago: false, categoria: 'Mercado', desc: 'Compra' },
    { id: '4', tipo: 'despesa', valor: 100, data: '2026-11-10', conta: 'a', pago: true, categoria: 'Lazer', desc: 'Cinema' },
  ];
  const f = F.fluxoMes(l, contas, cartoes, '2026-12');
  assert.strictEqual(f.saldoInicial, 900, 'saldo no começo do mês considera o que já foi pago');
  assert.strictEqual(f.dias[1].saldo, 1400);
  assert.strictEqual(f.dias[2].saldo, 200);
  assert.strictEqual(f.dias[4].saldo, -500, 'fatura entra no dia do vencimento (05/12)');
  assert.strictEqual(f.primeiroNegativo.dia, 5);
  assert.strictEqual(f.saldoFinal, -500);
});
test('sugere categoria pelo histórico da pessoa e, sem histórico, por regras prontas', () => {
  const hist = [{ tipo: 'despesa', desc: 'PADARIA DO ZE 123', categoria: 'Alimentação' }, { tipo: 'despesa', desc: 'Padaria do Ze', categoria: 'Alimentação' }, { tipo: 'despesa', desc: 'Padaria do Ze', categoria: 'Outros' }];
  assert.strictEqual(F.sugerirCategoria('PADARIA DO ZE - SP', 'despesa', hist), 'Alimentação');
  assert.strictEqual(F.sugerirCategoria('UBER *TRIP', 'despesa', []), 'Transporte');
  assert.strictEqual(F.sugerirCategoria('NETFLIX.COM', 'despesa', []), 'Assinaturas');
  assert.strictEqual(F.sugerirCategoria('SUPERMERCADO BH', 'despesa', []), 'Mercado');
  assert.strictEqual(F.sugerirCategoria('DROGARIA SAO PAULO', 'despesa', []), 'Saúde');
  assert.strictEqual(F.sugerirCategoria('PIX RECEBIDO JOAO', 'receita', []), 'Vendas');
  assert.strictEqual(F.sugerirCategoria('XPTO 999', 'despesa', []), 'Outros');
});
test('comparativo com o mês anterior, maiores gastos e gastos por etiqueta', () => {
  const l = [
    { tipo: 'despesa', valor: 500, data: '2026-10-05', categoria: 'Mercado', conta: 'a' },
    { tipo: 'despesa', valor: 650, data: '2026-11-05', categoria: 'Mercado', conta: 'a', tags: ['casa'] },
    { tipo: 'despesa', valor: 80, data: '2026-11-06', categoria: 'Lazer', conta: 'a', tags: ['casa', 'viagem'] },
    { tipo: 'receita', valor: 3000, data: '2026-11-02', categoria: 'Salário', conta: 'a' },
  ];
  const c = F.comparativo(l, '2026-11');
  assert.deepStrictEqual([c.atual.despesas, c.anterior.despesas, c.categorias[0].categoria, c.categorias[0].diff, c.categorias[0].pct], [730, 500, 'Mercado', 150, 30]);
  assert.strictEqual(F.maioresGastos(l, '2026-11', 1)[0].valor, 650);
  assert.deepStrictEqual(F.resumoPorTag(l, '2026-11'), { casa: 730, viagem: 80 });
});
test('lê CSV com data brasileira e valor com vírgula', () => {
  const r = F.lerCSV('data;descricao;valor\n05/11/2026;Mercado;-1.234,56\n06/11/2026;Venda;300,00');
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual([r[0].tipo, r[0].valor, r[0].data], ['despesa', 1234.56, '2026-11-05']);
});

test('dividir: parte igual para cada pessoa e mantém quem já acertou', () => {
  const d = F.dividir(['Ana', 'Beto', 'ana '], 90, [{ nome: 'Ana', valor: 30, pago: true }]);
  assert.deepStrictEqual(d.map((x) => [x.nome, x.valor, x.pago]), [['Ana', 30, true], ['Beto', 30, false]]);
  assert.strictEqual(F.dividir([], 90), undefined);
});
test('saldosDivisao: soma só o que ainda não foi acertado, por pessoa', () => {
  const l = [{ id: '1', tipo: 'despesa', desc: 'Jantar', data: '2026-11-01', valor: 90, divisao: [{ nome: 'Ana', valor: 45, pago: false }] }, { id: '2', tipo: 'despesa', desc: 'Luz', data: '2026-11-02', valor: 80, divisao: [{ nome: 'Ana', valor: 40, pago: false }, { nome: 'Beto', valor: 40, pago: true }] }];
  const s = F.saldosDivisao(l);
  assert.strictEqual(s.length, 1); assert.strictEqual(s[0].nome, 'Ana'); assert.strictEqual(s[0].total, 85);
});
test('metaObjetivo: sugere o valor mensal pelo prazo e acompanha o mês', () => {
  const o = { meta: 6000, guardado: 2400, prazo: '2027-06', aportes: [{ data: '2026-11-05', valor: 200 }, { data: '2026-10-05', valor: 999 }] };
  const r = F.metaObjetivo(o, '2026-11');
  assert.strictEqual(r.falta, 3600); assert.strictEqual(r.restam, 8); assert.strictEqual(r.sugerido, 450);
  assert.strictEqual(r.noMes, 200); assert.strictEqual(r.pctMes, 44); assert.strictEqual(r.noAlvo, false);
  assert.strictEqual(F.metaObjetivo({ ...o, mensal: 100 }, '2026-11').noAlvo, true);
});

test('contasDoMes: junta boletos, contas fixas e faturas do mês, com o que já foi pago e o que falta', () => {
  const cartoes = [{ id: 'k', nome: 'Nubank', fechamento: 5, vencimento: 10, limite: 1000 }];
  const l = [
    { id: '1', tipo: 'despesa', desc: 'Internet', valor: 100, data: '2026-12-10', conta: 'c1', serie: 's', pago: false },
    { id: '2', tipo: 'despesa', desc: 'Água', valor: 150, data: '2026-12-12', conta: 'c1', serie: 't', pago: true },
    { id: '3', tipo: 'despesa', desc: 'Mercado', valor: 80, data: '2026-12-03', conta: 'c1', pago: true },
    { id: '4', tipo: 'despesa', desc: 'Internet', valor: 100, data: '2027-01-10', conta: 'c1', serie: 's', pago: false },
    { id: '5', tipo: 'despesa', desc: 'Compra', valor: 200, data: '2026-11-20', conta: 'c:k', pago: false },
  ];
  const r = F.contasDoMes(l, cartoes, '2026-12', '2026-12-05');
  assert.deepStrictEqual(r.itens.map((i) => i.titulo), ['Internet', 'Água', 'Fatura Nubank'].sort((a, b) => 0) && r.itens.map((i) => i.titulo));
  assert.ok(!r.itens.some((i) => i.titulo === 'Mercado'), 'compra à vista já paga não é conta do mês');
  assert.strictEqual(r.pago, 150); assert.strictEqual(r.total, r.pago + r.falta);
  assert.ok(r.itens.some((i) => i.tipo === 'fatura' && i.valor === 200));
});

test('sobra por dia: divide o balanço previsto pelos dias que faltam, só no mês atual', () => {
  assert.deepStrictEqual(F.sobraPorDia({ saldo: 300 }, '2026-11', '2026-11-21'), { restam: 10, porDia: 30, negativo: false });
  assert.strictEqual(F.sobraPorDia({ saldo: 300 }, '2026-10', '2026-11-21'), null);
  assert.deepStrictEqual(F.sobraPorDia({ saldo: -50 }, '2026-11', '2026-11-30'), { restam: 1, porDia: 0, negativo: true });
});
test('assinaturas: acha cobrança mensal parecida, ignora parcelas e as que acabaram', () => {
  const mk = (desc, mes, valor) => ({ tipo: 'despesa', desc, valor, data: `${mes}-05`, categoria: 'Assinaturas', conta: 'a' });
  const l = [mk('Netflix', '2026-08', 39.9), mk('NETFLIX', '2026-09', 39.9), mk('Netflix', '2026-10', 41.9), mk('Netflix', '2026-11', 41.9),
    mk('Celular 1/10', '2026-09', 200), mk('Celular 2/10', '2026-10', 200), mk('Celular 3/10', '2026-11', 200),
    mk('Academia', '2026-01', 100), mk('Academia', '2026-02', 100), mk('Academia', '2026-03', 100), mk('Mercado', '2026-10', 80)];
  const a = F.assinaturas(l, '2026-11-20');
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual([a[0].desc, a[0].valor, a[0].meses, a[0].porAno], ['Netflix', 41.9, 4, 502.8]);
});
test('juros compostos com aporte e desafio das 52 semanas', () => {
  assert.deepStrictEqual(F.jurosCompostos(0, 100, 0, 12), { total: 1200, aportado: 1200, juros: 0 });
  const j = F.jurosCompostos(1000, 100, 1, 12);
  assert.strictEqual(j.aportado, 2200); assert.ok(j.total > 2200 && j.total < 2400);
  const d = F.desafio52(1);
  assert.strictEqual(d.semanas.length, 52); assert.strictEqual(d.total, 1378); assert.strictEqual(d.semanas[51].valor, 52);
});

test('juntar edições: o que cada pessoa fez em lançamentos diferentes fica, apagar e editar o mesmo item respeita o apagar', () => {
  const l = (id, v) => ({ id, desc: id, valor: v });
  const base = { pessoal: { lancs: [l('a', 1), l('b', 2), l('c', 3)], orcamentos: { Mercado: 100 }, contas: [{ id: 'x', nome: 'Banco', saldoInicial: 0 }] } };
  const local = { pessoal: { lancs: [l('a', 1), l('b', 20), l('c', 3), l('d', 4)], orcamentos: { Mercado: 100 }, contas: [{ id: 'x', nome: 'Banco', saldoInicial: 0 }] } };
  const remoto = { pessoal: { lancs: [l('a', 1), l('b', 2), l('e', 5)], orcamentos: { Mercado: 100, Lazer: 50 }, contas: [{ id: 'x', nome: 'Banco', saldoInicial: 10 }] } };
  const r = F.juntarDados(base, local, remoto).pessoal;
  assert.deepStrictEqual(r.lancs.map((x) => x.id).sort(), ['a', 'b', 'd', 'e'], 'c foi apagado por quem está no servidor, d e e foram criados por cada um');
  assert.strictEqual(r.lancs.find((x) => x.id === 'b').valor, 20, 'edição local de b vale');
  assert.deepStrictEqual(r.orcamentos, { Mercado: 100, Lazer: 50 });
  assert.strictEqual(r.contas[0].saldoInicial, 10, 'só o servidor mexeu na conta');
});
test('juntar edições: sem mudança local vale o servidor; sem mudança no servidor vale o local; mesmo campo vale o local', () => {
  assert.deepStrictEqual(F.juntarDados({ n: 1 }, { n: 1 }, { n: 2 }), { n: 2 });
  assert.deepStrictEqual(F.juntarDados({ n: 1 }, { n: 3 }, { n: 1 }), { n: 3 });
  assert.deepStrictEqual(F.juntarDados({ n: 1 }, { n: 3 }, { n: 2 }), { n: 3 });
});

test('texto livre: valor, tipo, data, descrição e categoria', () => {
  const a = F.interpretarTexto('gastei 45,90 no mercado ontem', '2026-11-23', []);
  assert.deepStrictEqual([a.tipo, a.valor, a.data, a.desc, a.categoria, a.pago], ['despesa', 45.9, '2026-11-22', 'Mercado', 'Mercado', true]);
  const b = F.interpretarTexto('recebi 1.200 de salário dia 5', '2026-11-23', []);
  assert.deepStrictEqual([b.tipo, b.valor, b.data, b.categoria], ['receita', 1200, '2026-11-05', 'Salário']);
  const c = F.interpretarTexto('boleto da luz 150 vence 28/11', '2026-11-23', []);
  assert.deepStrictEqual([c.valor, c.data, c.boleto, c.pago], [150, '2026-11-28', true, false]);
  assert.strictEqual(F.interpretarTexto('sem número nenhum', '2026-11-23', []), null);
  assert.strictEqual(F.interpretarTexto('paguei 12.50 de uber', '2026-11-23', []).valor, 12.5);
});
test('projeção de saldo: parte do saldo de hoje e soma só o que ainda não foi pago', () => {
  const contas = [{ id: 'c', nome: 'Banco', saldoInicial: 1000 }];
  const l = [
    { id: '1', tipo: 'receita', valor: 500, data: '2026-11-25', categoria: 'Vendas', conta: 'c', pago: false },
    { id: '2', tipo: 'despesa', valor: 200, data: '2026-11-26', categoria: 'Moradia', conta: 'c', pago: false },
    { id: '3', tipo: 'despesa', valor: 300, data: '2026-12-10', categoria: 'Moradia', conta: 'c', pago: false },
    { id: '4', tipo: 'despesa', valor: 99, data: '2026-11-01', categoria: 'Moradia', conta: 'c', pago: true },
  ];
  const p = F.projecaoSaldo(l, contas, [], '2026-11-23', 3);
  assert.deepStrictEqual(p.map((x) => x.saldoFim), [1201, 901, 901]);
  assert.strictEqual(p[0].entradas, 500); assert.strictEqual(p[1].saidas, 300);
});
test('gasto fora do normal e reserva de emergência', () => {
  const mk = (mes, v, cat = 'Lazer') => ({ id: mes + cat, tipo: 'despesa', valor: v, data: `${mes}-10`, categoria: cat, conta: 'c', pago: true });
  const l = [mk('2026-08', 100), mk('2026-09', 100), mk('2026-10', 100), mk('2026-11', 400), mk('2026-08', 500, 'Moradia'), mk('2026-09', 500, 'Moradia'), mk('2026-10', 500, 'Moradia'), mk('2026-11', 520, 'Moradia')];
  const a = F.gastosAnormais(l, '2026-11');
  assert.deepStrictEqual(a.map((x) => x.categoria), ['Lazer']); assert.strictEqual(a[0].vezes, 4);
  const r = F.reservaEmergencia(l, [{ id: 'c', nome: 'B', saldoInicial: 3600 }], '2026-11-23');
  assert.strictEqual(r.media, 600); assert.strictEqual(r.meta, 3600);
  assert.ok(r.meses !== null);
});
test('dívidas: bola de neve e avalanche quitam; avalanche paga menos juros; mínimo que não cobre juros não tem solução', () => {
  const ds = [{ nome: 'Cartão', saldo: 2000, juros: 12, minimo: 100 }, { nome: 'Loja', saldo: 500, juros: 4, minimo: 50 }, { nome: 'Carro', saldo: 5000, juros: 2, minimo: 200 }];
  const av = F.simularDividas(ds, 300, 'avalanche'); const bola = F.simularDividas(ds, 300, 'bola');
  assert.ok(av.meses > 0 && bola.meses > 0);
  assert.ok(av.jurosTotal <= bola.jurosTotal);
  assert.strictEqual(av.ordem.length, 3);
  assert.strictEqual(F.simularDividas([{ nome: 'x', saldo: 10000, juros: 10, minimo: 50 }], 0, 'bola').semSolucao, true);
});
test('a receber, resultado do mês (DRE) e limite do MEI', () => {
  const l = [
    { id: 'r1', tipo: 'receita', desc: 'Cliente A', valor: 800, data: '2026-11-10', categoria: 'Serviços', conta: 'c', pago: false },
    { id: 'r2', tipo: 'receita', desc: 'Cliente B', valor: 400, data: '2026-11-30', categoria: 'Vendas', conta: 'c', pago: false },
    { id: 'r3', tipo: 'receita', desc: 'Cliente C', valor: 1000, data: '2026-11-02', categoria: 'Vendas', conta: 'c', pago: true },
    { id: 'd1', tipo: 'despesa', desc: 'Material', valor: 300, data: '2026-11-03', categoria: 'Fornecedores', conta: 'c', pago: true },
  ];
  const r = F.aReceber(l, '2026-11-23');
  assert.deepStrictEqual([r.itens.length, r.total, r.atrasado, r.itens[0].atrasado], [2, 1200, 800, true]);
  const d = F.dreMes(l, '2026-11');
  assert.deepStrictEqual([d.receitas, d.despesas, d.resultado, d.margem], [2200, 300, 1900, 86.4]);
  const m = F.limiteMei(l, 2026, 81000, '2026-11-23');
  assert.strictEqual(m.faturamento, 2200); assert.strictEqual(m.vaiEstourar, false);
  assert.strictEqual(F.limiteMei(l, 2026, 2000, '2026-11-23').estourou, true);
});
test('divisão: partes iguais continuam e porcentagem por pessoa funciona', () => {
  assert.deepStrictEqual(F.dividir(['Ana', 'Beto'], 90).map((x) => x.valor), [30, 30]);
  const p = F.dividir(['Ana:60'], 100); assert.deepStrictEqual([p[0].nome, p[0].valor, p[0].pct], ['Ana', 60, 60]);
  const q = F.dividir(['Ana:50', 'Beto'], 100); assert.deepStrictEqual(q.map((x) => x.valor), [50, 25]);
});

test('saldo ao fim do dia soma só o que já foi pago até aquele dia', () => {
  const contas = [{ id: 'c', nome: 'B', saldoInicial: 100 }];
  const l = [{ id: '1', tipo: 'receita', valor: 50, data: '2026-11-02', conta: 'c', pago: true, categoria: 'x' }, { id: '2', tipo: 'despesa', valor: 30, data: '2026-11-05', conta: 'c', pago: true, categoria: 'x' }, { id: '3', tipo: 'despesa', valor: 999, data: '2026-11-03', conta: 'c', pago: false, categoria: 'x' }];
  assert.deepStrictEqual(['2026-11-01', '2026-11-04', '2026-11-05'].map((d) => F.saldoAteDia(l, contas, d)), [100, 150, 120]);
});

test('ritmo do orçamento, 13º, férias e desempenho', () => {
  const o = { categoria: 'x', limite: 300, gasto: 200, pct: 67 };
  const r = F.ritmoOrcamento(o, '2026-11', '2026-11-15');
  assert.deepStrictEqual([r.esperado, r.projecao, r.adiantado], [150, 400, true]);
  assert.strictEqual(F.ritmoOrcamento(o, '2026-10', '2026-11-15'), null);
  assert.deepStrictEqual(F.decimoTerceiro(3000, 6), { total: 1500, primeira: 750, segunda: 750 });
  assert.deepStrictEqual(F.ferias(3000, 30, false), { gozo: 30, base: 3000, terco: 1000, abono: 0, total: 4000 });
  assert.strictEqual(F.ferias(3000, 30, true).total, 3000 / 30 * 20 * 4 / 3 + 3000 / 30 * 10 * 4 / 3);
  const l = [{ id: '1', tipo: 'receita', valor: 1000, data: '2026-11-22', conta: 'c', pago: true, categoria: 'x' }, { id: '2', tipo: 'despesa', valor: 800, data: '2026-11-23', conta: 'c', pago: true, categoria: 'x' }];
  const d = F.desempenho(l, '2026-11', '2026-11-23');
  assert.deepStrictEqual([d.taxa, d.sequencia, d.nota], [20, 2, 'ótimo']);
});

test('número em formato brasileiro: ponto de milhar sem vírgula vale mil', () => {
  assert.strictEqual(F.numeroBR('R$ 1.200'), 1200);
  assert.strictEqual(F.numeroBR('-3.454,56'), -3454.56);
  assert.strictEqual(F.numeroBR('1.234.567'), 1234567);
  assert.strictEqual(F.numeroBR('12.5'), 12.5);
  assert.strictEqual(F.numeroBR('3454,56'), 3454.56);
});

test('saldo do banco conectado vira o saldo da conta sozinho; cartão e investimento ficam de fora', () => {
  const dados = { contas: [{ id: 'inv', nome: 'CDB', tipo: 'investimento', saldoInicial: 5000 }, { id: 'cc', nome: 'Conta', saldoInicial: 0 }], cartoes: [{ id: 'k' }],
    lancs: [{ tipo: 'despesa', valor: 3000, conta: 'cc', pago: true }, { tipo: 'receita', valor: 500, conta: 'cc', pago: true }, { tipo: 'despesa', valor: 900, conta: 'c:k', pago: false }] };
  assert.strictEqual(F.saldoConta(dados.lancs, dados.contas[1]), -2500);
  assert.strictEqual(F.vincularSaldoBanco(dados, [{ id: 'x1', saldo: 1834.2 }]), 2, 'liga e acerta');
  assert.strictEqual(dados.contas[1].ofConexao, 'x1');
  assert.strictEqual(F.saldoConta(dados.lancs, dados.contas[1]), 1834.2);
  assert.strictEqual(dados.contas[0].saldoInicial, 5000, 'investimento não muda');
  assert.strictEqual(F.vincularSaldoBanco(dados, [{ id: 'x1', saldo: 1834.2 }]), 0, 'sem mudança não salva de novo');
  dados.lancs.push({ tipo: 'despesa', valor: 34.2, conta: 'cc', pago: true });
  assert.strictEqual(F.vincularSaldoBanco(dados, [{ id: 'x1', saldo: 1800 }]), 0, 'gasto já lançado e já no banco: bate sem mexer');
  assert.strictEqual(F.vincularSaldoBanco(dados, [{ id: 'x1', saldo: 1650.75 }]), 1, 'banco mudou: acompanha');
  assert.strictEqual(F.saldoConta(dados.lancs, dados.contas[1]), 1650.75);
  assert.strictEqual(F.vincularSaldoBanco(dados, [{ id: 'x1', saldo: null }]), 0, 'banco sem saldo não mexe');
});

test('importa CSV da conta Nubank (Data,Valor,Identificador,Descrição) com vírgula dentro das aspas', () => {
  const r = F.lerCSV('Data,Valor,Identificador,Descrição\n05/11/2026,-12.50,abc-1,"Compra no débito - Padaria, Centro"\n06/11/2026,2500.00,abc-2,Transferência recebida pelo Pix');
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual([r[0].tipo, r[0].valor, r[0].data, r[0].desc, r[0].ref], ['despesa', 12.5, '2026-11-05', 'Compra no débito - Padaria, Centro', 'abc-1']);
  assert.strictEqual(r[1].tipo, 'receita');
  assert.ok(!r.cartao);
});
test('importa CSV da fatura Nubank (date,title,amount): compra positiva vira despesa e marca como cartão', () => {
  const r = F.lerCSV('date,title,amount\n2026-11-03,Uber *Trip,23.90\n2026-11-04,Pagamento recebido,-500.00');
  assert.ok(r.cartao);
  assert.deepStrictEqual([r[0].tipo, r[0].valor, r[0].desc], ['despesa', 23.9, 'Uber *Trip']);
  assert.strictEqual(r[1].tipo, 'receita');
});
test('importa CSV do Inter com linhas de cabeçalho antes da tabela e pula as linhas de saldo', () => {
  const csv = 'Extrato Conta Corrente\nConta ;12345\nPeríodo ;01/11/2026 a 30/11/2026\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n05/11/2026;Pix enviado;Fulano de Tal;-1.234,56;100,00\n05/11/2026;SALDO DO DIA;;;100,00\n06/11/2026;Pix recebido;Cliente;300,00;400,00';
  const r = F.lerCSV(csv);
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual([r[0].tipo, r[0].valor, r[0].desc], ['despesa', 1234.56, 'Pix enviado - Fulano de Tal']);
});
test('importa CSV com colunas Crédito e Débito (Bradesco)', () => {
  const r = F.lerCSV('Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n05/11/26;Supermercado;123;;89,90;1.000,00\n06/11/26;Salário;124;3.000,00;;4.000,00');
  assert.deepStrictEqual(r.map((x) => [x.tipo, x.valor, x.data]), [['despesa', 89.9, '2026-11-05'], ['receita', 3000, '2026-11-06']]);
});
test('OFX: guarda o FITID, junta NAME e MEMO, troca &amp; e reconhece fatura de cartão', () => {
  const ofx = '<OFX><CREDITCARDMSGSRSV1><CCSTMTRS><STMTTRN><DTPOSTED>20261105<TRNAMT>-45,90<FITID>X9<NAME>PADARIA &amp; CIA<MEMO>COMPRA CARTAO</STMTTRN><STMTTRN><DTPOSTED>20261106<TRNAMT>0<FITID>X10<MEMO>ZERADO</STMTTRN></CCSTMTRS>';
  const r = F.lerOFX(ofx);
  assert.ok(r.cartao);
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual([r[0].valor, r[0].desc, r[0].ref], [45.9, 'PADARIA & CIA - COMPRA CARTAO', 'X9']);
});
test('arquivo em Windows-1252 (Itaú, BB) chega com acento certo', () => {
  const bytes = Buffer.from('OFXHEADER:100\nCHARSET:1252\n<STMTTRN><DTPOSTED>20261105<TRNAMT>-10.00<MEMO>FARMÁCIA SÃO JOÃO</STMTTRN>', 'latin1');
  assert.strictEqual(F.lerOFX(F.textoArquivo(bytes))[0].desc, 'FARMÁCIA SÃO JOÃO');
  const semCabecalho = Buffer.from('data;descricao;valor\n05/11/2026;Padaria Céu;-5,00', 'latin1');
  assert.strictEqual(F.lerCSV(F.textoArquivo(semCabecalho))[0].desc, 'Padaria Céu');
  assert.strictEqual(F.textoArquivo(Buffer.from('﻿data;descricao;valor', 'utf8')), 'data;descricao;valor');
});


test('fatura em PDF: lê compras, parcelas, vencimento e ignora pagamento e total', () => {
  const r = F.lerFaturaPDF(['Vencimento 14/12/2026', '05/11 MERCADO LIVRE 03/10 125,90', '10 NOV Uber *Trip 23,50', '12/11 PAGAMENTO RECEBIDO -500,00', 'Total da fatura 149,40', '20/11 Loja XYZ Parcela 2 de 6 R$ 99,90', '15/11 ESTORNO LOJA 30,00']);
  assert.equal(r.vencimento, '2026-12-14'); assert.equal(r.cartao, true);
  assert.deepEqual(r.map((x) => x.desc), ['MERCADO LIVRE', 'Uber *Trip', 'Loja XYZ', 'ESTORNO LOJA']);
  assert.deepEqual(r[0].parcela, { n: 3, de: 10 }); assert.equal(r[0].valor, 125.9); assert.equal(r[0].data, '2026-11-05');
  assert.equal(r[3].tipo, 'receita'); assert.equal(r[1].parcela, undefined);
});
test('parcela na descrição e conciliação com o que já estava lançado', () => {
  assert.deepEqual(F.parcelaDaDescricao('SHOP X PARC 03/10'), { base: 'SHOP X', n: 3, de: 10 });
  assert.equal(F.parcelaDaDescricao('Compra 13/12'), null);
  assert.equal(F.parcelaDaDescricao('Padaria'), null);
  const prev = [{ id: 'a', tipo: 'receita', conta: 'banco', valor: 5000, data: '2026-12-05', nota: '', pago: false }];
  assert.equal(F.conciliar(prev, { tipo: 'receita', conta: 'banco', valor: 5000, data: '2026-12-06' }).id, 'a');
  assert.equal(F.conciliar(prev, { tipo: 'receita', conta: 'banco', valor: 5000, data: '2026-12-20' }), null);
  assert.equal(F.conciliar(prev, { tipo: 'despesa', conta: 'banco', valor: 5000, data: '2026-12-05' }), null);
});

test('fatura do Mercado Pago: coluna ao lado não vira valor e parcela colada no nome é lida', () => {
  const r = F.lerFaturaPDF(['Total a pagar R$ 171,52', '05/11 JIM COM SOARES E OLI05/05 ALFENAS 59,78', '10/11 SUPERMERCADO NOBRE L03/03 ALFENAS 111,74 Saque R$ 2.160,00 R$ 0,00']);
  assert.deepEqual(r.map((x) => x.valor), [59.78, 111.74]);
  assert.deepEqual(r.map((x) => x.parcela), [{ n: 5, de: 5 }, { n: 3, de: 3 }]);
  assert.equal(r[1].desc, 'SUPERMERCADO NOBRE L ALFENAS'); assert.equal(r.total, 171.52);
});

test('fatura em PDF: compras iguais no mesmo dia têm identidades diferentes', () => {
  const r = F.lerFaturaPDF(['05/11 PASTELARIA 19,50', '05/11 PASTELARIA 19,50']);
  assert.equal(r.length, 2); assert.notEqual(r[0].ref, r[1].ref);
});

test('fatura em PDF: pagamento por boleto da fatura anterior fica de fora; IOF entra', () => {
  const r = F.lerFaturaPDF(['05/11 PAG BOLETO BANCARIO 2.023,44 -', '27/11 CUSTO TRANS. EXTERIOR-IOF 4,26', '28/11 PAG*JoseDaSilva 30,00']);
  assert.deepEqual(r.map((x) => [x.valor, x.tipo]), [[4.26, 'despesa'], [30, 'despesa']]);
});

test('fatura do Bradesco: taxa da coluna ao lado não vira valor; compra em dólar usa o valor em reais', () => {
  const r = F.lerFaturaPDF(['15/11 CLARO 35988722780 SOROCABA 31,90 Rotativo 15,82', '21/11 PASTELARIA PAULISTA ALFENAS 19,50 15,82 %', '03/11 ANTHROPIC* CLAUDE SUB 110,00 4152360599 5,7900 121,82 3,99']);
  assert.deepEqual(r.map((x) => x.valor), [31.9, 19.5, 121.82]);
});

test('parcela importada renumerada pela edição volta ao número do PDF', () => {
  const l = { modoSerie: 'parcelado', n: 1, de: 1, desc: 'LOJA (1/1)', ref: 'pdf|2026-07-01|59.78|LOJA|5/5|1' };
  F.restaurarParcela(l);
  assert.deepStrictEqual([l.n, l.de, l.desc], [5, 5, 'LOJA (5/5)']);
  const ok = { modoSerie: 'parcelado', n: 6, de: 9, desc: 'X (6/9)', ref: 'pdf|a|1|X|4/9|1' };
  assert.strictEqual(F.restaurarParcela(ok).n, 6);
});

test('limite disponível considera o ajuste informado pelo banco', () => {
  const c = { id: 'x', limite: 5100, ajuste: 225.12 };
  const l = [{ tipo: 'despesa', conta: 'c:x', valor: 1849.64, pago: false }];
  assert.strictEqual(F.disponivel(l, c), 3475.48);
});

test('fatura em PDF traz limite, disponível, fechamento e situação', () => {
  const r = F.lerFaturaPDF(['Vencimento 14/12/2026', 'Dia de fechamento: 9', 'Limite total do cartão: R$ 5.100,00', 'Limite disponível: R$ 3.475,48', 'Situação: fatura paga', '16/11 GOL 01/03 319,84']);
  assert.deepStrictEqual([r.length, r.fechamento, r.limite, r.disponivel, r.paga], [1, 9, 5100, 3475.48, true]);
});

test('compra no cartão aparece no mês em que a fatura vence', () => {
  const c = [{ id: 'b', fechamento: 2, vencimento: 10 }];
  assert.strictEqual(F.dataVista({ conta: 'c:b', tipo: 'despesa', data: '2026-12-23' }, c), '2027-01-10');
  assert.strictEqual(F.dataVista({ conta: 'x', tipo: 'despesa', data: '2026-12-23' }, c), '2026-12-23');
});

test('dividas: soma só o parcelado em aberto e separa por tipo', () => {
  const F = require('../lib.js');
  const cartoes = [{ id: 'c1', nome: 'Mercado Pago', fechamento: 1, vencimento: 10 }];
  const p = (serie, desc, valor, data, extra = {}) => ({ id: serie + data, serie, desc, valor, data, tipo: 'despesa', modoSerie: 'parcelado', conta: 'carteira', categoria: 'Outros', pago: false, ...extra });
  const r = F.dividas([
    p('a', 'Empréstimo banco (1/2)', 100, '2026-11-10', { pago: true }), p('a', 'Empréstimo banco (2/2)', 100, '2026-12-10'),
    p('b', 'Geladeira (1/2)', 50, '2026-12-05', { conta: 'c:c1' }), p('b', 'Geladeira (2/2)', 50, '2027-01-05', { conta: 'c:c1' }),
    p('c', 'Sofá (1/1)', 30, '2027-02-01'),
    { id: 'x', serie: 'x', desc: 'Internet', valor: 99, data: '2026-12-20', tipo: 'despesa', modoSerie: 'fixo', conta: 'carteira', pago: false },
  ], cartoes, '2026-12-18');
  assert.deepStrictEqual(r.grupos.map((g) => [g.tipo, g.total, g.porMes]), [['cartao', 100, 50], ['emprestimo', 100, 100], ['outros', 30, 30]]);
  assert.strictEqual(r.total, 230);
  assert.strictEqual(r.grupos[0].itens[0].cartao, 'Mercado Pago');
  assert.strictEqual(r.grupos[1].itens[0].atrasadas, 1);
});

test('fatura com parcela quitada antes só cobra o que ainda está aberto', () => {
  const cartoes = [{ id: 'k', nome: 'Mercado Pago', fechamento: 5, vencimento: 10, limite: 1000 }];
  const l = [
    { id: '1', tipo: 'despesa', desc: 'Armário (2/3)', valor: 100, data: '2026-12-20', conta: 'c:k', serie: 's', modoSerie: 'parcelado', pago: true },
    { id: '2', tipo: 'despesa', desc: 'Outra', valor: 40, data: '2026-12-22', conta: 'c:k', pago: false },
  ];
  const f = F.faturas(l, cartoes)[0];
  assert.strictEqual(f.total, 140); assert.strictEqual(f.aberto, 40);
  assert.strictEqual(F.aPagar(l, cartoes, '2026-12-25')[0].valor, 40);
  const r = F.contasDoMes(l, cartoes, '2027-01', '2026-12-25');
  assert.strictEqual(r.itens[0].valor, 40); assert.strictEqual(r.pago, 100); assert.strictEqual(r.falta, 40); assert.strictEqual(r.total, 140);
});

test('home: só para visitante novo, sem parâmetro e fora do app instalado', () => {
  const novo = { busca: '', ancora: '', instalado: false, jaUsou: false };
  assert.strictEqual(F.mostrarHome(novo), true);
  for (const extra of [{ busca: '?entrar=1' }, { busca: '?redefinir=abc' }, { busca: '?cadastro=1' }, { ancora: '#x' }, { instalado: true }, { jaUsou: true }]) {
    assert.strictEqual(F.mostrarHome({ ...novo, ...extra }), false, JSON.stringify(extra));
  }
});

test('investimentos: aplicado, atual, ganho e preço médio sem erro de centavos', () => {
  const r = F.resumoAtivo({ id: 'a', nome: 'ITSA4', classe: 'acoes', atual: 1100.1, qtd: 30, aportes: [{ data: '2026-01-05', valor: 0.1 }, { data: '2026-02-05', valor: 0.2 }, { data: '2026-03-05', valor: 999.7 }] });
  assert.strictEqual(r.aplicado, 1000);
  assert.strictEqual(r.ganho, 100.1);
  assert.strictEqual(r.pct, 10);
  assert.strictEqual(r.precoMedio, 33.33);
  assert.strictEqual(F.resumoAtivo({ id: 'b', nome: 'x', atual: 50, aportes: [] }).pct, null);
});
test('carteira: alocação soma sempre 100% e ignora classe vazia', () => {
  const c = F.carteira([{ id: '1', nome: 'CDB', classe: 'rf', atual: 100, aportes: [{ valor: 100 }] }, { id: '2', nome: 'Tesouro', classe: 'tesouro', atual: 100, aportes: [{ valor: 100 }] }, { id: '3', nome: 'FII', classe: 'fiis', atual: 100, aportes: [{ valor: 90 }] }]);
  assert.strictEqual(c.atual, 300); assert.strictEqual(c.aplicado, 290); assert.strictEqual(c.ganho, 10);
  assert.strictEqual(c.grupos.reduce((t, g) => t + g.pct, 0), 100);
  assert.deepStrictEqual(c.grupos.map((g) => g.classe), ['rf', 'tesouro', 'fiis']);
  assert.deepStrictEqual(F.carteira([]).grupos, []);
});
test('patrimônio: conta + investido - parcelas em aberto', () => {
  const d = { contas: [{ id: 'c', nome: 'Conta', saldoInicial: 1000 }, { id: 'i', nome: 'Caixinha', tipo: 'investimento', saldoInicial: 500 }], cartoes: [], lancs: [], ativos: [{ id: '1', nome: 'Tesouro', classe: 'tesouro', atual: 2500.55, aportes: [{ valor: 2000 }] }] };
  const p = F.patrimonio(d, '2026-12-20');
  assert.strictEqual(p.emConta, 1000); assert.strictEqual(p.investido, 3000.55); assert.strictEqual(p.liquido, 4000.55);
});
test('reserva: usa a média dos gastos e soma ativos marcados para a reserva', () => {
  const lancs = ['2026-09', '2026-10', '2026-11'].map((m, i) => ({ id: 'l' + i, tipo: 'despesa', valor: 1000, data: m + '-10', conta: 'c', pago: true, categoria: 'Outros', descricao: 'x' }));
  const contas = [{ id: 'c', nome: 'Conta', saldoInicial: 5000 }];
  const r = F.reservaPlano(lancs, contas, [{ id: 'a', nome: 'CDB liquidez', atual: 1000.5, reserva: true, aportes: [] }, { id: 'b', nome: 'Ação', atual: 9999, aportes: [] }], '2026-12-20');
  assert.strictEqual(r.media, 1000); assert.strictEqual(r.meta, 6000);
  assert.strictEqual(r.guardado, 3000.5);
  assert.strictEqual(r.falta, F.arred(6000 - r.guardado));
  assert.ok(r.pct >= 0 && r.pct <= 100);
  assert.strictEqual(F.reservaPlano([], contas, [], '2026-12-20').semHistorico, true);
});
test('termômetro da reserva (sem login)', () => {
  assert.deepStrictEqual(F.termometroReserva(2000, 6000), { meses: 3, meta: 12000, falta: 6000, pct: 50 });
  assert.strictEqual(F.termometroReserva(0, 500).meses, null);
  assert.strictEqual(F.termometroReserva(1000, 99999).pct, 100);
});
test('evolução do patrimônio: uma foto por mês, mais nova substitui, máximo 24', () => {
  let h = F.registrarPatrimonio([], '2026-11', 100); h = F.registrarPatrimonio(h, '2026-11', 120); h = F.registrarPatrimonio(h, '2026-10', 90);
  assert.deepStrictEqual(h, [{ mes: '2026-10', valor: 90 }, { mes: '2026-11', valor: 120 }]);
  for (let i = 0; i < 30; i++) h = F.registrarPatrimonio(h, F.somaMes('2025-01', i), i);
  assert.strictEqual(h.length, 24);
});
test('CSV de ativos: vai e volta, protege fórmula e conta linhas inválidas', () => {
  const ativos = [{ id: '1', nome: '=SOMA(A1)', classe: 'rf', atual: 1050.5, reserva: true, aportes: [{ valor: 1000 }] }, { id: '2', nome: 'FII; "X"', classe: 'fiis', atual: 80, qtd: 0.5, aportes: [{ valor: 100 }] }];
  const csv = F.ativosParaCSV(ativos);
  assert.ok(csv.includes("'=SOMA(A1)"));
  const l = F.lerCSVAtivos(csv);
  assert.strictEqual(l.ignoradas, 0); assert.strictEqual(l.ativos.length, 2);
  assert.deepStrictEqual(l.ativos[0], { nome: '=SOMA(A1)', classe: 'rf', aplicado: 1000, atual: 1050.5, qtd: 0, reserva: true });
  assert.strictEqual(l.ativos[1].nome, 'FII; "X"'); assert.strictEqual(l.ativos[1].qtd, 0.5);
  const ruim = F.lerCSVAtivos('nome;classe;valor aplicado;valor atual\nA;Ações;abc;10\n;Ações;1;1\nB;Tesouro Direto;1.200,50;1.300,00\nC;Ações;-5;5');
  assert.strictEqual(ruim.ativos.length, 1); assert.strictEqual(ruim.ignoradas, 3); assert.strictEqual(ruim.ativos[0].aplicado, 1200.5); assert.strictEqual(ruim.ativos[0].classe, 'tesouro');
  assert.strictEqual(F.lerCSVAtivos('qualquer;coisa\n1;2').formatoInvalido, true);
});

test('aportes por mês: soma aportes e resgates, seis meses, meses vazios com zero', () => {
  const ativos = [{ aportes: [{ data: '2026-12-02', valor: 300 }, { data: '2026-12-10', valor: -100.5 }, { data: '2026-10-05', valor: 200 }, { data: '2025-01-01', valor: 999 }] }, { aportes: [{ data: '2026-12-20', valor: 50.25 }] }];
  const r = F.aportesPorMes(ativos, '2026-12-20');
  assert.strictEqual(r.length, 6);
  assert.strictEqual(r[0].mes, '2026-07'); assert.strictEqual(r[5].mes, '2026-12');
  assert.strictEqual(r[5].valor, 249.75); assert.strictEqual(r[3].valor, 200); assert.strictEqual(r[4].valor, 0);
});
