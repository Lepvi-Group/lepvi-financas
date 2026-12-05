const test = require('node:test'); const assert = require('node:assert');
const F = require('../lib.js');
const bytes = (t) => new TextEncoder().encode(t).buffer;

test('reconhece o tipo do arquivo pelo conteúdo, não pelo nome', () => {
  assert.equal(F.tipoDoArquivo(bytes('%PDF-1.7 ...'), 'qualquer.txt'), 'pdf');
  assert.equal(F.tipoDoArquivo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]).buffer, 'x.bin'), 'imagem');
  assert.equal(F.tipoDoArquivo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]).buffer, 'foto'), 'imagem');
  assert.equal(F.tipoDoArquivo(bytes('OFXHEADER:100\n<OFX><STMTTRN>'), 'extrato.csv'), 'ofx');
  assert.equal(F.tipoDoArquivo(bytes('{"dados":{"pessoal":{}}}'), 'copia.txt'), 'copia');
  assert.equal(F.tipoDoArquivo(bytes('data;descricao;valor\n01/12/2026;Mercado;10,00'), 'x.dat'), 'texto');
});

test('print da fatura do app: junta a parcela da linha de baixo e lê vencimento e total', () => {
  const l = ['Dezembro de 2026', 'Fatura atual', 'R$ 368,26', 'Vencimento • 28 de Dezembro', '21 NOV Pagamento recebido R$ 368,26',
    '17 NOV Jim.Com* D Stak - R$ 238,66', 'Parcela 6/12', '17 NOV Otica Zafra - Parcela R$ 129,60', '10/10'];
  const r = F.lerFaturaPDF(l, '2026-12-05');
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((x) => [x.desc, x.valor, x.tipo]), [['Jim.Com* D Stak', 238.66, 'despesa'], ['Otica Zafra', 129.6, 'despesa']]);
  assert.deepEqual([r[0].parcela, r[1].parcela], [{ n: 6, de: 12 }, { n: 10, de: 10 }]);
  assert.equal(r.vencimento, '2026-12-28'); assert.equal(r.total, 368.26);
});
