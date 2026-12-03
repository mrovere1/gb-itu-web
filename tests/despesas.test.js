import test from 'node:test';
import assert from 'node:assert/strict';
import { createDespesas, parseMoney } from '../js/despesas.js';
import { createDom, flush } from './helpers/dom-env.js';
import { parseRoute, formatRoute } from '../js/router.js';

const ok = (data) => ({ ok: true, data, error: null, correlationId: 'c1' });
const flat = (t) => String(t).replace(/\s/g, ' ');
const texts = (n) => [n._t, ...(n.children || []).flatMap(texts)].filter(Boolean);
const all = (n) => flat(texts(n).join(' | '));
const item = (o = {}) => ({ expense_id: 'DES-1', competencia: '2026-12', categoria: 'Aluguel', descricao: 'Aluguel', fornecedor: '', vencimento: '2026-12-10', data_pagamento: '', valor: 3000, forma: '', status: 'Prevista', observacao: '', vencida: false, ...o });
const DATA = (o = {}) => ({
  competencia: '2026-12', competencias: ['2026-11', '2026-12'], hoje: '2026-12-03', aviso: '',
  aPagar: [item()], pagas: [item({ expense_id: 'DES-2', categoria: 'Limpeza', descricao: 'Produtos', status: 'Paga', data_pagamento: '2026-12-02', valor: 120, forma: 'Debito' })],
  porCategoria: [{ categoria: 'Limpeza', total: 120 }], totais: { pagas: 120, aPagar: 3000, receita: 1000, resultado: 880 },
  fixas: [{ fixed_id: 'FIX-1', categoria: 'Luz', descricao: 'Conta de luz', fornecedor: '', dia_vencimento: 15, valor: 0, status: 'Ativa' }],
  opcoes: { categorias: ['Aluguel', 'Limpeza', 'Luz'], formas: ['PIX', 'Debito'] }, permissoes: { registrar: true, cancelar: true }, ...o,
});
function setup(respond = () => ok(DATA())) {
  const dom = createDom();
  const calls = [];
  const months = [];
  const downloads = [];
  const api = { call: async (acao, args) => { calls.push({ acao, args }); return respond(acao); } };
  const view = createDespesas({ doc: dom.doc, api, onMonth: (m) => months.push(m), download: (n, t) => downloads.push([n, t]) });
  const submit = async () => { dom.submit('exp-form'); await flush(); };
  const set = (values) => Object.entries(values).forEach(([k, v]) => { dom.$('exp-f-' + k).value = v; });
  return { dom, calls, months, downloads, view, submit, set };
}
const open = async (s) => { s.view.activate(); await flush(); return s; };
const row = (s, list, i = 0) => s.dom.$(list).children[i];
const buttons = (n) => (n.tag === 'button' ? [n] : (n.children || []).flatMap(buttons));

test('valor em reais: vírgula, milhar e entradas inválidas', () => {
  assert.equal(parseMoney('1.234,56'), 1234.56);
  assert.equal(parseMoney('R$ 3.000'), 3000);
  assert.equal(parseMoney('120.5'), 120.5);
  assert.ok(Number.isNaN(parseMoney('abc')));
  assert.ok(Number.isNaN(parseMoney('')));
});

test('lista: totais, a pagar, pagas, categorias e contas fixas', async () => {
  const s = await open(setup());
  assert.deepEqual(s.calls[0], { acao: 'despesas.listar', args: [{ competencia: '' }] });
  assert.match(all(s.dom.$('exp-totals')), /Resultado do mês \| R\$ 880,00/);
  assert.match(all(row(s, 'exp-pending')), /Aluguel .*vence 10\/12\/2026/);
  assert.match(all(row(s, 'exp-paid')), /02\/12\/2026 · Débito/);
  assert.match(all(s.dom.$('exp-cats')), /Limpeza \| R\$ 120,00/);
  assert.match(all(s.dom.$('exp-fixed')), /dia 15 · valor variável/);
  assert.deepEqual(s.months, ['2026-12']);
});

test('nova despesa paga: envia o valor convertido e recarrega', async () => {
  const s = await open(setup());
  s.dom.click('exp-new');
  s.set({ situacao: 'paga', categoria: 'Limpeza', descricao: 'Sabão', valor: '1.020,50', data: '2026-12-03', forma: 'PIX' });
  await s.submit();
  const c = s.calls.find((x) => x.acao === 'despesas.lancar');
  assert.deepEqual(c.args[0], { situacao: 'paga', categoria: 'Limpeza', descricao: 'Sabão', fornecedor: '', valor: 1020.5, data: '2026-12-03', forma: 'PIX', observacao: '' });
  assert.equal(s.calls.at(-1).acao, 'despesas.listar');
  assert.equal(s.dom.$('exp-dialog').hidden, true);
});

test('pagar a conta: sugere valor e data de hoje; erro do servidor fica na janela', async () => {
  const s = await open(setup((acao) => (acao === 'despesas.pagar' ? { ok: false, data: null, error: { code: 'VALIDACAO', message: 'Dados inválidos', fields: [{ campo: 'forma', mensagem: 'Escolha a forma de pagamento.' }] }, correlationId: 'c' } : ok(DATA()))));
  buttons(row(s, 'exp-pending'))[0].listeners.click();
  assert.equal(s.dom.$('exp-f-valor').value, '3000');
  assert.equal(s.dom.$('exp-f-data').value, '2026-12-03');
  await s.submit();
  assert.match(s.dom.$('exp-dialog-error').textContent, /forma de pagamento/);
  assert.equal(s.dom.$('exp-dialog').hidden, false);
});

test('clicar duas vezes em salvar envia uma vez só', async () => {
  const s = await open(setup());
  buttons(row(s, 'exp-pending'))[0].listeners.click();
  s.dom.submit('exp-form');
  s.dom.submit('exp-form');
  await flush();
  assert.equal(s.calls.filter((c) => c.acao === 'despesas.pagar').length, 1);
});

test('sem permissão não há botões; Escape fecha a janela; CSV exporta', async () => {
  const s = await open(setup(() => ok(DATA({ permissoes: { registrar: false, cancelar: false } }))));
  assert.equal(s.dom.$('exp-new').hidden, true);
  assert.equal(buttons(row(s, 'exp-pending')).length, 0);
  s.dom.click('exp-csv');
  assert.match(s.downloads[0][0], /despesas-2026-12\.csv/);
  const t = await open(setup());
  t.dom.click('exp-new');
  (t.dom.docListeners.keydown || []).forEach((fn) => fn({ key: 'Escape' }));
  assert.equal(t.dom.$('exp-dialog').hidden, true);
});

test('API antiga (ação desconhecida) mostra erro sem quebrar; rota das despesas', async () => {
  const s = await open(setup(() => ({ ok: false, data: null, error: { code: 'VALIDACAO', message: 'Ação desconhecida' }, correlationId: 'c' })));
  assert.equal(s.dom.$('exp-error').hidden, false);
  assert.deepEqual(parseRoute('#/despesas?m=2026-12'), { tab: 'despesas', comp: '2026-12' });
  assert.equal(formatRoute({ tab: 'despesas' }), '#/despesas');
});
