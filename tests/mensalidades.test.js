import test from 'node:test';
import assert from 'node:assert/strict';
import { createMensalidades, money, dateBR, monthLabel } from '../js/mensalidades.js';
import { createDataTable } from '../js/data-table.js';
import { createApp } from '../js/app.js';
import { createDom, flush } from './helpers/dom-env.js';

const PARTS = ['mens-loading', 'mens-error', 'mens-empty', 'mens-ready'];
const flat = (t) => String(t).replace(/\s/g, ' ');
const ok = (data) => ({ ok: true, data, error: null, correlationId: 'c1' });
const fail = (code, message, fields) => ({ ok: false, data: null, error: fields ? { code, message, fields } : { code, message }, correlationId: 'c2' });

const ACOES_TODAS = { registrar: true, editarVencimento: true, cancelar: true, estornar: false };
const item = (over = {}) => ({
  charge_id: 'COB-1', student_id: 'ALU-1', nome: 'Ana Ficticia', competencia: '2026-09', vencimento: '2026-09-10', vencida: true, valor: 250,
  status: 'Pendente', versao: 'v1', pagamento: null, acoes: ACOES_TODAS, ...over,
});
const LIST = (itens = [item()], over = {}) => ({
  competencia: '2026-09', competenciaAnterior: '2026-08', itens, total: itens.length, totais: { cobrancas: itens.length, previsto: 550, pago: 200, pendente: 250, vencido: 250 },
  totaisAnterior: { cobrancas: 3, previsto: 500, pago: 400, pendente: 200, vencido: 0 },
  porStatus: { Pendente: 1 }, permissoes: { registrar: true, cancelar: true, gerar: true },
  opcoes: { formas: ['PIX', 'Débito', 'Crédito', 'Dinheiro', 'Misto'], contas: ['PF', 'PJ'], status: ['Paga', 'Pendente', 'Coberta por pacote', 'Isenta', 'Suspensa', 'Cancelada'], competencias: ['2026-07', '2026-08', '2026-09', '2026-10'] },
  hoje: '2026-09-30', ...over,
});

function setup(respond = () => ok(LIST())) {
  const dom = createDom();
  const calls = [];
  const auth = [];
  const api = { call: async (acao, args) => { calls.push({ acao, args }); return respond(acao, args, calls.length); } };
  const mens = createMensalidades({ doc: dom.doc, api, onAuthFailure: (c) => auth.push(c) });
  const rows = () => dom.$('mens-list').children;
  const actionsBox = (i = 0) => rows()[i].children[0].children[3];
  // botões na ordem de exibição: o principal e, depois, os de dentro do menu "Mais"
  const buttons = (i = 0) => actionsBox(i).children.flatMap((c) => (c.className === 'mens-more-box' ? c.children : c.className === 'secondary mens-more' ? [] : [c]));
  const press = (key) => (dom.docListeners.keydown || []).forEach((fn) => fn({ key }));
  return { dom, calls, auth, mens, rows, buttons, actionsBox, press };
}
const texts = (node) => [node._t, ...(node.children || []).flatMap(texts)].filter(Boolean);
const allText = (node) => texts(node).join(' | ');
/** Escolhe meses no seletor de competência: abre, marca só os pedidos e aplica. */
function pickMonths(dom, isos) {
  dom.click('mens-comp-btn');
  dom.$('mens-comp-list').children.forEach((label) => {
    const box = label.children[0];
    box.checked = isos.includes(box.value);
    box.listeners.change();
  });
  dom.click('mens-comp-apply');
}
const labels = (nodes) => nodes.map((b) => b.textContent);

test('formatadores: moeda pt-BR e data dd/mm/aaaa', () => {
  assert.equal(flat(money(1234.5)), 'R$ 1.234,50');
  assert.equal(money(null), '—');
  assert.equal(dateBR('2026-09-10'), '10/09/2026');
  assert.equal(dateBR(''), '');
});

test('activate carrega a lista uma única vez, com a competência e os filtros', async () => {
  const { dom, calls, mens } = setup();
  mens.activate();
  mens.activate();
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { acao: 'mensalidades.listar', args: [{ competencia: '', busca: '', status: '' }] });
  assert.deepEqual(dom.visible(PARTS), ['mens-ready']);
  assert.equal(dom.$('mens-comp-btn').textContent, 'Setembro/2026');
  assert.equal(dom.$('mens-count').textContent, '1 cobranças');
});

test('linha: nome, vencimento, valor, status, "Vencida" e só os botões que o servidor permite', async () => {
  const { dom, rows, buttons, mens } = setup();
  mens.activate();
  await flush();
  const row = rows()[0].children[0];
  assert.equal(row.children[0].children[0].textContent, 'Ana Ficticia');
  assert.equal(row.children[0].children[1].textContent, 'vence 10/09/2026');
  assert.equal(flat(row.children[1].textContent), 'R$ 250,00');
  assert.deepEqual(labels(row.children[2].children), ['Pendente', 'Vencida']);
  assert.deepEqual(labels(buttons()), ['Registrar pagamento', 'Vencimento', 'Cancelar']);
  assert.equal(dom.$('mens-generate').hidden, false);
});

test('somente leitura (Gestor): nenhum botão de ação e sem "Gerar cobranças"', async () => {
  const none = { registrar: false, editarVencimento: false, cancelar: false, estornar: false };
  const { dom, buttons, mens } = setup(() => ok(LIST([item({ acoes: none })], { permissoes: { registrar: false, cancelar: false, gerar: false } })));
  mens.activate();
  await flush();
  assert.equal(buttons().length, 0);
  assert.equal(dom.$('mens-generate').hidden, true);
});

test('linha paga mostra data e forma; estornada avisa; pendente sem vencimento diz "sem vencimento"', async () => {
  const itens = [
    item({ status: 'Paga', vencida: false, pagamento: { payment_id: 'PAG-1', data: '2026-09-12', forma: 'PIX', valor: 250, status: 'Confirmado' }, acoes: { registrar: false, editarVencimento: false, cancelar: false, estornar: true } }),
    item({ charge_id: 'COB-2', status: 'Pendente', vencimento: '', vencida: false, pagamento: { payment_id: 'PAG-2', data: '2026-09-01', forma: 'PIX', valor: 250, status: 'Estornado' } }),
  ];
  const { rows, buttons, mens } = setup(() => ok(LIST(itens)));
  mens.activate();
  await flush();
  assert.equal(rows()[0].children[0].children[0].children[1].textContent, 'vence 10/09/2026 · pago em 12/09/2026 (PIX)');
  assert.deepEqual(labels(buttons(0)), ['Estornar']);
  assert.equal(rows()[1].children[0].children[0].children[1].textContent, 'sem vencimento · pagamento estornado');
});

test('totais da competência e estado vazio', async () => {
  const a = setup();
  a.mens.activate();
  await flush();
  assert.deepEqual(a.dom.$('mens-totals').children.map((c) => c.children[0].textContent), ['Previsto', 'Pago', 'Pendente', 'Vencido']);
  assert.equal(flat(a.dom.$('mens-totals').children[2].children[1].children[0].textContent), 'R$ 250,00');
  const b = setup(() => ok(LIST([])));
  b.mens.activate();
  await flush();
  assert.deepEqual(b.dom.visible(PARTS), ['mens-empty']);
});

test('openWith abre a lista já na competência e com a busca pedida e não recarrega de novo ao ativar', async () => {
  const { dom, calls, mens } = setup((a, args) => ok(LIST([item()], { competencia: args[0].competencias ? args[0].competencias[0] : '2026-09' })));
  mens.openWith({ competencia: '2026-08', busca: 'Ana Ficticia' });
  mens.activate();
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args[0], { competencias: ['2026-08'], busca: 'Ana Ficticia', status: '' });
  assert.equal(dom.$('mens-q').value, 'Ana Ficticia');
  mens.openWith({ competencia: 'lixo', busca: 'x'.repeat(100) });
  await flush();
  assert.deepEqual(calls[1].args[0].competencias, ['2026-08'], 'competência inválida é ignorada');
  assert.equal(calls[1].args[0].busca.length, 60);
});

test('totais: mês atual em destaque, mês anterior menor no mesmo cartão e chip conforme o sentido (pago subir é bom, pendente subir é ruim)', async () => {
  const { dom, mens } = setup();
  mens.activate();
  await flush();
  const cards = dom.$('mens-totals').children;
  const read = (c) => ({ label: c.children[0].textContent, value: flat(c.children[1].children[0].textContent), chip: c.children[1].children[1] ? c.children[1].children[1].textContent : null, tone: c.children[1].children[1] ? c.children[1].children[1].className : null, prev: flat(c.children[2].textContent), cls: c.className });
  assert.deepEqual(read(cards[0]), { label: 'Previsto', value: 'R$ 550,00', chip: '+10,0%', tone: 'delta delta-good', prev: 'ago/26: R$ 500,00', cls: 'total-card total-good' });
  assert.deepEqual(read(cards[1]), { label: 'Pago', value: 'R$ 200,00', chip: '−50,0%', tone: 'delta delta-bad', prev: 'ago/26: R$ 400,00', cls: 'total-card total-bad' });
  assert.deepEqual(read(cards[2]), { label: 'Pendente', value: 'R$ 250,00', chip: '+25,0%', tone: 'delta delta-bad', prev: 'ago/26: R$ 200,00', cls: 'total-card total-bad' });
  const vencido = read(cards[3]);
  assert.equal(vencido.chip, null, 'mês anterior sem vencido: sem base para variação');
  assert.equal(vencido.prev, 'ago/26: R$ 0,00');
  assert.equal(vencido.cls, 'total-card');
});

test('filtros: buscar, status e meses recarregam; a seleção de vários meses vai na lista', async () => {
  const { dom, calls, mens } = setup((a, args) => ok(LIST([item()], { competencia: args[0].competencias ? args[0].competencias.slice(-1)[0] : '2026-09', competencias: args[0].competencias || ['2026-09'] })));
  mens.activate();
  await flush();
  dom.$('mens-q').value = 'ana';
  dom.submit('mens-filter');
  await flush();
  assert.deepEqual(calls[1].args[0], { competencias: ['2026-09'], busca: 'ana', status: '' });
  dom.$('mens-status').value = 'Paga';
  dom.$('mens-status').listeners.change();
  await flush();
  assert.equal(calls[2].args[0].status, 'Paga');
  pickMonths(dom, ['2026-07', '2026-08']);
  await flush();
  assert.deepEqual(calls[3].args[0].competencias, ['2026-07', '2026-08']);
  assert.equal(calls[3].args[0].status, 'Paga', 'os outros filtros continuam');
  assert.equal(dom.$('mens-comp-btn').textContent, 'jul/26–ago/26 (2 meses)');
});

test('totais com vários meses usam o rótulo do período anterior; seleção salteada não mostra comparação', async () => {
  const multi = LIST([item()], { competencia: '2026-09', competencias: ['2026-08', '2026-09'], competenciaAnterior: '2026-07', periodoAnteriorRotulo: 'jun/26–jul/26' });
  const a = setup(() => ok(multi));
  a.mens.activate();
  await flush();
  assert.equal(flat(a.dom.$('mens-totals').children[0].children[2].textContent), 'jun/26–jul/26: R$ 500,00');
  const salteada = LIST([item()], { competencia: '2026-09', competencias: ['2026-07', '2026-09'], competenciaAnterior: null, periodoAnteriorRotulo: null, totaisAnterior: null });
  const b = setup(() => ok(salteada));
  b.mens.activate();
  await flush();
  const card = b.dom.$('mens-totals').children[0];
  assert.equal(card.children.length, 2, 'só rótulo e valor: sem linha do período anterior');
});

test('registrar pagamento: abre a janela com data de hoje, envia versão e campos, fecha, recarrega e avisa', async () => {
  const { dom, calls, buttons, mens, rows } = setup((acao) => (acao === 'mensalidades.registrarPagamento' ? ok(item({ status: 'Paga' })) : ok(LIST())));
  mens.activate();
  await flush();
  const opener = buttons()[0];
  opener.listeners.click();
  assert.equal(dom.$('mens-dialog').hidden, false);
  assert.equal(dom.$('mens-dialog-title').textContent, 'Registrar pagamento');
  assert.match(flat(dom.$('mens-dialog-info').textContent), /Ana Ficticia · mês 09\/2026 · R\$ 250,00\. O pagamento é sempre integral\./);
  assert.equal(dom.$('mens-f-data').value, '2026-09-30');
  assert.equal(dom.$('mens-f-data').max, '2026-09-30');
  assert.deepEqual(['mens-f-data-box', 'mens-f-forma-box', 'mens-f-conta-box', 'mens-f-obs-box'].map((id) => dom.$(id).hidden), [false, false, false, false]);
  assert.deepEqual(['mens-f-motivo-box', 'mens-f-venc-box', 'mens-f-gcomp-box'].map((id) => dom.$(id).hidden), [true, true, true]);
  assert.equal(dom.$('mens-view-inner'), null);
  assert.equal(dom.$('view-mensalidades-inner').inert, true);
  dom.$('mens-f-forma').value = 'PIX';
  dom.$('mens-f-conta').value = 'PF';
  dom.$('mens-f-obs').value = 'balcão';
  dom.submit('mens-form');
  await flush();
  const sent = calls.find((c) => c.acao === 'mensalidades.registrarPagamento');
  assert.deepEqual(sent.args, ['COB-1', { versao: 'v1', data: '2026-09-30', forma: 'PIX', conta: 'PF', observacao: 'balcão' }]);
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(dom.$('view-mensalidades-inner').inert, false);
  assert.equal(dom.$('mens-notice').textContent, 'Pagamento registrado.');
  assert.equal(dom.$('mens-notice').hidden, false);
  assert.equal(calls.filter((c) => c.acao === 'mensalidades.listar').length, 2);
  assert.ok(rows().length === 1);
  assert.ok(opener);
});

test('erros de validação aparecem na janela (mensagens do servidor) e a janela continua aberta', async () => {
  const { dom, mens, buttons } = setup((acao) => (acao === 'mensalidades.registrarPagamento'
    ? fail('VALIDACAO', 'Dados inválidos', [{ campo: 'forma', mensagem: 'Escolha a forma de pagamento.' }, { campo: 'data', mensagem: 'Informe uma data válida.' }])
    : ok(LIST())));
  mens.activate();
  await flush();
  buttons()[0].listeners.click();
  dom.submit('mens-form');
  await flush();
  assert.equal(dom.$('mens-dialog').hidden, false);
  assert.equal(dom.$('mens-dialog-error').hidden, false);
  assert.deepEqual(dom.$('mens-dialog-error').children.map((p) => p.textContent), ['Escolha a forma de pagamento.', 'Informe uma data válida.']);
  assert.equal(dom.$('mens-submit').disabled, false);
  assert.ok(dom.$('mens-dialog-error').focused > 0);
});

test('envio duplo é ignorado enquanto a resposta não chega (sem pagamento em dobro)', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.registrarPagamento' ? gate.then(() => ok(item({ status: 'Paga' }))) : ok(LIST())));
  mens.activate();
  await flush();
  buttons()[0].listeners.click();
  dom.submit('mens-form');
  dom.submit('mens-form');
  await flush();
  assert.equal(calls.filter((c) => c.acao === 'mensalidades.registrarPagamento').length, 1);
  assert.equal(dom.$('mens-submit').disabled, true);
  release();
  await flush();
  assert.equal(calls.filter((c) => c.acao === 'mensalidades.registrarPagamento').length, 1);
});

test('conflito (versão desatualizada ou estado inválido): mostra a mensagem e recarrega a lista', async () => {
  for (const code of ['VERSAO_DESATUALIZADA', 'ESTADO_INVALIDO']) {
    const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.registrarPagamento' ? fail(code, 'Recarregue a lista.') : ok(LIST())));
    mens.activate();
    await flush();
    buttons()[0].listeners.click();
    dom.submit('mens-form');
    await flush();
    assert.equal(dom.$('mens-dialog-error').children[0].textContent, 'Recarregue a lista.', code);
    assert.equal(calls.filter((c) => c.acao === 'mensalidades.listar').length, 2, code);
  }
});

test('cancelar e estornar exigem motivo na janela e enviam o motivo', async () => {
  const itens = [item(), item({ charge_id: 'COB-2', status: 'Paga', vencida: false, pagamento: { payment_id: 'PAG-9', data: '2026-09-12', forma: 'PIX', valor: 250, status: 'Confirmado' }, acoes: { registrar: false, editarVencimento: false, cancelar: false, estornar: true } })];
  const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.listar' ? ok(LIST(itens)) : ok(item())));
  mens.activate();
  await flush();
  buttons(0)[2].listeners.click();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Cancelar cobrança');
  assert.equal(dom.$('mens-f-motivo-box').hidden, false);
  assert.equal(dom.$('mens-f-data-box').hidden, true);
  assert.match(dom.$('mens-dialog-info').textContent, /Nada é apagado/);
  dom.$('mens-f-motivo').value = 'aluno trancou';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.cancelar').args, ['COB-1', { versao: 'v1', motivo: 'aluno trancou' }]);
  buttons(1)[0].listeners.click();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Estornar pagamento');
  dom.$('mens-f-motivo').value = 'PIX devolvido';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.estornar').args, ['PAG-9', { motivo: 'PIX devolvido' }]);
});

test('parcela prevista de pacote: mostra a data prevista e cancela com motivo pelo servidor de pacotes', async () => {
  const prevista = item({ status: 'Coberta por pacote', vencida: false, pagamento: { payment_id: 'PAG-7', data: '2026-10-10', forma: 'Crédito', valor: 33.33, status: 'Previsto' }, acoes: { registrar: false, editarVencimento: false, cancelar: true, estornar: false, cancelarPrevisto: true } });
  const { dom, calls, mens, rows, buttons } = setup((acao) => (acao === 'mensalidades.listar' ? ok(LIST([prevista])) : ok({ payment_id: 'PAG-7', status: 'Cancelado' })));
  mens.activate();
  await flush();
  assert.match(flat(allText(rows()[0])), /parcela prevista para 10\/10\/2026/);
  const names = labels(buttons(0));
  assert.ok(names.includes('Cancelar parcela'), names.join(','));
  buttons(0)[names.indexOf('Cancelar parcela')].listeners.click();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Cancelar parcela prevista');
  assert.equal(dom.$('mens-f-motivo-box').hidden, false);
  assert.match(dom.$('mens-dialog-info').textContent, /Nada é apagado/);
  dom.$('mens-f-motivo').value = 'cartão recusado';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'pacotes.cancelarPrevisto').args, ['PAG-7', { motivo: 'cartão recusado' }]);
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(calls.filter((c) => c.acao === 'mensalidades.listar').length, 2, 'recarrega a lista');
});

test('"Voltar a pendente" pede o motivo e chama mensalidades.reabrir com a versão da cobrança', async () => {
  const coberta = item({ status: 'Coberta por pacote', vencida: false, acoes: { registrar: false, editarVencimento: false, cancelar: true, estornar: false, reabrir: true } });
  const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.listar' ? ok(LIST([coberta])) : ok(item())));
  mens.activate();
  await flush();
  const names = labels(buttons(0));
  assert.ok(names.includes('Voltar a pendente'), names.join(','));
  buttons(0)[names.indexOf('Voltar a pendente')].listeners.click();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Voltar a pendente');
  assert.equal(dom.$('mens-f-motivo-box').hidden, false);
  assert.match(dom.$('mens-dialog-info').textContent, /Nada é apagado/);
  dom.$('mens-f-motivo').value = 'pagamento do teste apagado';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.reabrir').args, ['COB-1', { versao: 'v1', motivo: 'pagamento do teste apagado' }]);
  assert.equal(dom.$('mens-dialog').hidden, true);
});

test('"Desfazer pacote" avisa que vale para o pacote inteiro e chama pacotes.desfazer com o pagamento', async () => {
  const comPacote = item({ status: 'Coberta por pacote', vencida: false, pagamento: { payment_id: 'PAG-9', data: '2026-09-28', forma: 'Crédito', valor: 600, status: 'Confirmado', pacote: true }, acoes: { registrar: false, editarVencimento: false, cancelar: true, estornar: true, desfazerPacote: true } });
  const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.listar' ? ok(LIST([comPacote])) : ok({ resumo: { pagamentos: 1, cobrancas: 3 } })));
  mens.activate();
  await flush();
  const names = labels(buttons(0));
  assert.ok(names.includes('Desfazer pacote'), names.join(','));
  buttons(0)[names.indexOf('Desfazer pacote')].listeners.click();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Desfazer pacote');
  assert.match(dom.$('mens-dialog-info').textContent, /pacote inteiro/);
  dom.$('mens-f-motivo').value = 'lançado por engano';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'pacotes.desfazer').args, ['PAG-9', { motivo: 'lançado por engano' }]);
  assert.equal(calls.filter((c) => c.acao === 'mensalidades.listar').length, 2, 'recarrega a lista');
});

// ---------- ações abertas de fora (quadro mensal do Aluno Full) ----------
const EXT_OPTS = { formas: ['PIX', 'Crédito'], contas: ['PF', 'PJ'] };
function external(respond = () => ok(item({ status: 'Paga' }))) {
  const s = setup(respond);
  const done = [];
  const opener = { focused: 0, focus() { this.focused += 1; } };
  const ext = { inertId: 'af-inner', hoje: '2026-09-30', opcoes: EXT_OPTS, onDone: (m) => done.push(m) };
  const open = (kind, it) => s.mens.openAction(kind, it, opener, ext);
  return { ...s, done, opener, ext, open };
}

test('openAction: abre a janela sem a lista carregada, usa as opções do chamador e isola a tela de quem chamou', () => {
  const { dom, calls, open } = external();
  open('pagar', item());
  assert.equal(dom.$('mens-dialog').hidden, false);
  assert.equal(dom.$('mens-dialog-title').textContent, 'Registrar pagamento');
  assert.equal(dom.$('af-inner').inert, true);
  assert.notEqual(dom.$('view-mensalidades-inner').inert, true, 'a aba de Mensalidades não é a isolada');
  assert.equal(dom.$('mens-f-data').value, '2026-09-30');
  assert.deepEqual(dom.$('mens-f-forma').options.map((o) => o.value), ['', 'PIX', 'Crédito']);
  assert.equal(calls.length, 0, 'não carrega a lista de Mensalidades');
});

test('openAction: registrar pagamento envia a versão e avisa quem chamou, sem recarregar Mensalidades', async () => {
  const { dom, calls, done, opener, open } = external();
  open('pagar', item());
  dom.$('mens-f-data').value = '2026-09-28';
  dom.$('mens-f-forma').value = 'PIX';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.map((c) => c.acao), ['mensalidades.registrarPagamento']);
  assert.deepEqual(calls[0].args, ['COB-1', { versao: 'v1', data: '2026-09-28', forma: 'PIX', conta: '', observacao: '' }]);
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(dom.$('af-inner').inert, false);
  assert.deepEqual(done, ['Pagamento registrado.']);
  assert.ok(opener.focused >= 0);
});

test('openAction: versão desatualizada mostra o erro e pede ao chamador para recarregar', async () => {
  const { dom, done, open } = external(() => fail('VERSAO_DESATUALIZADA', 'x'));
  open('cancelar', item());
  dom.$('mens-f-motivo').value = 'motivo teste';
  dom.submit('mens-form');
  await flush();
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(done.length, 1);
  assert.match(done[0], /atualizad|alterad/i);
});

test('lançar cobrança: pede valor e vencimento, envia número e data e avisa o chamador', async () => {
  const { dom, calls, done, open } = external(() => ok(item()));
  open('lancar', { student_id: 'ALU-1', nome: 'Ana Ficticia', competencia: '2026-10', valor: 150, vencimento: '2026-10-10' });
  assert.equal(dom.$('mens-dialog-title').textContent, 'Lançar cobrança do mês');
  assert.equal(dom.$('mens-f-valor-box').hidden, false);
  assert.equal(dom.$('mens-f-venc-box').hidden, false);
  assert.equal(dom.$('mens-f-data-box').hidden, true);
  assert.match(dom.$('mens-dialog-info').textContent, /10\/2026/);
  assert.equal(dom.$('mens-f-valor').value, '150');
  assert.equal(dom.$('mens-f-venc').value, '2026-10-10');
  dom.$('mens-f-valor').value = '172,50';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls[0], { acao: 'mensalidades.lancar', args: ['ALU-1', { competencia: '2026-10', valor: 172.5, vencimento: '2026-10-10' }] });
  assert.deepEqual(done, ['Cobrança lançada.']);
});

test('lançar cobrança: valor inválido não chama o servidor; erro do servidor aparece na janela', async () => {
  const a = external(() => ok(item()));
  a.open('lancar', { student_id: 'ALU-1', nome: 'Ana', competencia: '2026-10', valor: 150, vencimento: '2026-10-10' });
  a.dom.$('mens-f-valor').value = 'abc';
  a.dom.submit('mens-form');
  await flush();
  assert.equal(a.calls.length, 0);
  assert.match(a.dom.$('mens-dialog-error').children.map((c) => c.textContent).join(' '), /valor/i);
  const b = external(() => fail('CONFLITO', 'x', [{ campo: 'competencia', mensagem: 'Este mês já tem cobrança. Use a que existe.' }]));
  b.open('lancar', { student_id: 'ALU-1', nome: 'Ana', competencia: '2026-10', valor: 150, vencimento: '2026-10-10' });
  b.dom.submit('mens-form');
  await flush();
  assert.match(b.dom.$('mens-dialog-error').children.map((c) => c.textContent).join(' '), /já tem cobrança/);
  assert.equal(b.dom.$('mens-dialog').hidden, false);
});

test('sem a ação cancelarPrevisto o botão não aparece', async () => {
  const { mens, buttons } = setup();
  mens.activate();
  await flush();
  assert.ok(!labels(buttons(0)).includes('Cancelar parcela'));
});

test('editar vencimento: campo preenchido com o vencimento atual e envio da nova data', async () => {
  const { dom, calls, mens, buttons } = setup((acao) => (acao === 'mensalidades.listar' ? ok(LIST()) : ok(item())));
  mens.activate();
  await flush();
  buttons()[1].listeners.click();
  assert.equal(dom.$('mens-f-venc').value, '2026-09-10');
  assert.equal(dom.$('mens-f-venc-box').hidden, false);
  dom.$('mens-f-venc').value = '2026-10-05';
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.editarVencimento').args, ['COB-1', { versao: 'v1', vencimento: '2026-10-05' }]);
});

test('Esc, Fechar e fundo fecham a janela sem enviar nada e devolvem a tela ao normal', async () => {
  const { dom, calls, mens, buttons, press } = setup();
  mens.activate();
  await flush();
  const before = calls.length;
  buttons()[0].listeners.click();
  press('Enter');
  assert.equal(dom.$('mens-dialog').hidden, false);
  press('Escape');
  assert.equal(dom.$('mens-dialog').hidden, true);
  buttons()[0].listeners.click();
  dom.click('mens-cancel');
  assert.equal(dom.$('mens-dialog').hidden, true);
  buttons()[0].listeners.click();
  dom.click('mens-dialog-backdrop');
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(dom.$('view-mensalidades-inner').inert, false);
  assert.equal(calls.length, before);
});

test('gerar cobranças: mostra a prévia (sem enviar nada a ninguém), confirma e recarrega', async () => {
  const preview = { competencia: '2026-09', diaPadrao: 10, resumo: { elegiveis: 3, jaExistentes: 1, comPacote: 1, comDiaPadrao: 2, valorTotal: 700, ignoradosIsentos: 4 } };
  const { dom, calls, mens } = setup((acao) => {
    if (acao === 'mensalidades.previaGerar') return ok(preview);
    if (acao === 'mensalidades.gerar') return ok({ competencia: '2026-09', criadas: 3, resumo: preview.resumo });
    return ok(LIST());
  });
  mens.activate();
  await flush();
  dom.click('mens-generate');
  await flush();
  assert.equal(dom.$('mens-dialog-title').textContent, 'Gerar cobranças do mês');
  assert.deepEqual(dom.$('mens-f-gcomp').options.map((o) => o.value), ['2026-09', '2026-10']);
  assert.equal(dom.$('mens-f-gcomp-box').hidden, false);
  assert.equal(flat(dom.$('mens-dialog-info').textContent), '3 cobranças serão criadas (R$ 700,00) · 1 já existiam e serão puladas · 1 coberta(s) por pacote · 2 sem dia de vencimento (usarão o dia 10) · 4 isento(s) ignorado(s). Isto só cria o registro no sistema: nenhuma mensagem é enviada a ninguém.');
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.previaGerar').args, [{ competencia: '2026-09' }]);
  assert.equal(dom.$('mens-submit').disabled, false);
  dom.submit('mens-form');
  await flush();
  assert.deepEqual(calls.find((c) => c.acao === 'mensalidades.gerar').args, [{ competencia: '2026-09' }]);
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.equal(dom.$('mens-notice').textContent, '3 cobranças criadas para 09/2026.');
});

test('gerar sem nada novo desabilita a confirmação e explica; trocar a competência refaz a prévia', async () => {
  const none = { competencia: '2026-09', diaPadrao: 10, resumo: { elegiveis: 0, jaExistentes: 5, comPacote: 0, comDiaPadrao: 0, valorTotal: 0, ignoradosIsentos: 0 } };
  const { dom, calls, mens } = setup((acao) => (acao === 'mensalidades.previaGerar' ? ok(none) : ok(LIST())));
  mens.activate();
  await flush();
  dom.click('mens-generate');
  await flush();
  assert.equal(dom.$('mens-submit').disabled, true);
  assert.equal(dom.$('mens-dialog-error').children[0].textContent, 'Não há cobranças novas para este mês.');
  dom.$('mens-f-gcomp').value = '2026-10';
  dom.$('mens-f-gcomp').listeners.change();
  await flush();
  assert.deepEqual(calls.filter((c) => c.acao === 'mensalidades.previaGerar').map((c) => c.args[0].competencia), ['2026-09', '2026-10']);
});

test('erros da lista: mensagem e referência; falha de transporte; erro de formato inesperado', async () => {
  const a = setup(() => fail('ERRO_INTERNO', 'Ocorreu um erro inesperado.'));
  a.mens.activate();
  await flush();
  assert.deepEqual(a.dom.visible(PARTS), ['mens-error']);
  assert.equal(a.dom.$('mens-error-ref').textContent, 'Código de referência: c2');
  const b = setup(() => { throw Object.assign(new Error('O servidor demorou para responder.'), { name: 'TransportError' }); });
  b.mens.activate();
  await flush();
  assert.equal(b.dom.$('mens-error-msg').textContent, 'O servidor demorou para responder.');
  const c = setup(() => ok({ itens: 'x' }));
  c.mens.activate();
  await flush();
  assert.equal(c.dom.$('mens-error-msg').textContent, 'Não foi possível concluir. Tente novamente.');
});

test('sessão recusada pelo servidor: avisa o aplicativo (NAO_AUTENTICADO e ACESSO_NEGADO)', async () => {
  for (const code of ['NAO_AUTENTICADO', 'ACESSO_NEGADO']) {
    const { auth, mens } = setup(() => fail(code, 'x'));
    mens.activate();
    await flush();
    assert.deepEqual(auth, [code]);
  }
});

test('reset apaga a lista, os totais e a janela do usuário anterior e descarta respostas atrasadas', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { dom, mens } = setup((acao, args, n) => (n === 1 ? ok(LIST()) : gate.then(() => ok(LIST()))));
  mens.activate();
  await flush();
  dom.$('mens-q').value = 'x';
  const pending = mens.load();
  mens.reset();
  release();
  await pending;
  assert.equal(dom.$('mens-list').children.length, 0);
  assert.equal(dom.$('mens-totals').children.length, 0);
  assert.equal(dom.$('mens-q').value, '');
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.deepEqual(dom.visible(PARTS), ['mens-loading']);
});

test('texto do servidor com HTML aparece literalmente (nome, status, forma)', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { rows, mens } = setup(() => ok(LIST([item({ nome: evil, status: evil, pagamento: { payment_id: 'P', data: '2026-09-01', forma: evil, valor: 1, status: 'Confirmado' } })])));
  mens.activate();
  await flush();
  const row = rows()[0].children[0];
  assert.equal(row.children[0].children[0].textContent, evil);
  assert.equal(row.children[2].children[0].textContent, evil);
  assert.match(row.children[0].children[1].textContent, /<img src=x onerror=alert\(1\)>/);
});

// ---------- aba na navegação ----------
function appSetup(perfil) {
  const dom = createDom();
  const events = [];
  let onUser = null;
  const auth = { start: (cb) => { onUser = cb; }, login: async () => {}, logout: async () => { onUser(null); return true; }, touch() {}, checkIdle: async () => false };
  const api = { call: async () => ok({ usuario: { nome: 'Ana', perfil } }) };
  const dash = { load: async () => ({ ok: true }), reset() {} };
  const students = { activate() {}, reset() {} };
  const mensalidades = { activate: () => events.push('activate'), reset: () => events.push('reset'), openWith: (f) => events.push(['openWith', f]) };
  const app = createApp({ doc: dom.doc, auth, api, dashboard: dash, students, mensalidades });
  app.start();
  return { dom, events, emit: (u) => onUser(u) };
}

test('aba Mensalidades só aparece para Administrador, Gestor e Financeiro e ativa a tela ao abrir', async () => {
  for (const [perfil, visible] of [['Administrador', true], ['Gestor', true], ['Financeiro', true], ['Recepcao', false], ['Professor', false], ['Consulta', false]]) {
    const { dom, events, emit } = appSetup(perfil);
    emit({ uid: 'u' });
    await flush();
    assert.equal(dom.$('tab-mensalidades').hidden, !visible, perfil);
    if (visible) {
      dom.click('tab-mensalidades');
      assert.equal(dom.$('view-mensalidades').hidden, false);
      assert.equal(dom.$('view-dashboard').hidden, true);
      assert.equal(dom.$('tab-mensalidades').getAttribute('aria-current'), 'page');
      assert.deepEqual(events, ['activate']);
    }
  }
});

test('abrir Mensalidades filtrada (vindo da área de trabalho): aplica o filtro e mostra a aba', async () => {
  const dom = createDom();
  const events = [];
  let onUser = null;
  const auth = { start: (cb) => { onUser = cb; }, login: async () => {}, logout: async () => true, touch() {}, checkIdle: async () => false };
  const api = { call: async () => ok({ usuario: { nome: 'Ana', perfil: 'Administrador' } }) };
  const mensalidades = { activate: () => events.push('activate'), reset() {}, openWith: (f) => events.push(['openWith', f]) };
  const app = createApp({ doc: dom.doc, auth, api, dashboard: { load: async () => ({ ok: true }), reset() {} }, students: { activate() {}, reset() {} }, mensalidades });
  app.start();
  onUser({ uid: 'u' });
  await flush();
  app.openMensalidade({ competencia: '2026-09', busca: 'Ana' });
  assert.deepEqual(events[0], ['openWith', { competencia: '2026-09', busca: 'Ana' }]);
  assert.equal(dom.$('view-mensalidades').hidden, false);
  assert.equal(dom.$('view-dashboard').hidden, true);
});

test('ao sair, a aba some e a tela é limpa', async () => {
  const { dom, events, emit } = appSetup('Administrador');
  emit({ uid: 'u' });
  await flush();
  dom.click('logout');
  await flush();
  assert.equal(dom.$('tab-mensalidades').hidden, true);
  assert.ok(events.includes('reset'));
});

// ---------- pendências do aluno, visão em tabela ----------
const P = (comp, valor = 250, vencida = true) => ({ competencia: comp, vencimento: comp + '-10', valor, vencida });
const withPend = (over = {}) => item({ pendencias: [P('2026-07'), P('2026-08'), P('2026-09')], pendenciasValor: 750, pendenciasAnteriores: 2, pendenciasAnterioresValor: 500, ...over });
const pendBlock = (rows) => rows()[0].children[0].children[0].children[2];

test('monthLabel abrevia a competência', () => {
  assert.equal(monthLabel('2026-07'), 'jul/26');
  assert.equal(monthLabel('2027-01'), 'jan/27');
});

test('aluno com pendência mostra TODOS os meses pendentes (também os anteriores) e quanto está atrasado antes do mês filtrado', async () => {
  const { rows, mens } = setup(() => ok(LIST([withPend()])));
  mens.activate();
  await flush();
  const block = pendBlock(rows);
  assert.equal(block.className, 'mens-pend');
  assert.equal(block.children[0].textContent, 'Pendências:');
  assert.deepEqual(block.children.slice(1, 4).map((c) => c.textContent), ['jul/26', 'ago/26', 'set/26']);
  assert.ok(block.children.slice(1, 4).every((c) => /chip-vencida/.test(c.className)));
  assert.equal(block.children[3].getAttribute('aria-current'), 'true', 'o mês que está na tela fica marcado');
  assert.equal(block.children[1].getAttribute('aria-current'), null);
  assert.equal(flat(block.children[4].textContent), '2 meses anteriores em aberto · R$ 500,00');
});

test('clicar num mês pendente abre aquele mês já filtrado pelo aluno', async () => {
  const { dom, calls, rows, mens } = setup((a, args) => ok(LIST([withPend()], { competencia: args[0].competencias ? args[0].competencias[0] : '2026-09' })));
  mens.activate();
  await flush();
  pendBlock(rows).children[1].listeners.click();
  await flush();
  assert.deepEqual(calls[1].args[0], { competencias: ['2026-07'], busca: 'Ana Ficticia', status: '' });
  assert.equal(dom.$('mens-q').value, 'Ana Ficticia');
});

test('aluno com a cobrança paga mas com outros meses pendentes: "Outros meses pendentes"; sem pendência: nenhum bloco; um mês só no singular', async () => {
  const paid = withPend({ status: 'Paga', vencida: false, acoes: { registrar: false, editarVencimento: false, cancelar: false, estornar: false }, pendencias: [P('2026-08')], pendenciasAnteriores: 1, pendenciasAnterioresValor: 250 });
  const a = setup(() => ok(LIST([paid])));
  a.mens.activate();
  await flush();
  assert.equal(pendBlock(a.rows).children[0].textContent, 'Outros meses pendentes:');
  assert.equal(flat(pendBlock(a.rows).children[2].textContent), '1 mês anterior em aberto · R$ 250,00');
  const none = setup(() => ok(LIST([item({ pendencias: [], pendenciasAnteriores: 0 })])));
  none.mens.activate();
  await flush();
  assert.equal(none.rows()[0].children[0].children[0].children.length, 2, 'só nome e vencimento');
});

function tableSetup(respond = () => ok(LIST([withPend(), item({ charge_id: 'COB-2', student_id: 'ALU-2', nome: 'Bruno Ficticio', status: 'Paga', vencida: false, valor: 200, pendencias: [], pendenciasAnteriores: 0, pagamento: { payment_id: 'P2', data: '2026-09-12', forma: 'PIX', valor: 200, status: 'Confirmado' }, acoes: { registrar: false, editarVencimento: false, cancelar: false, estornar: true } })]))) {
  const dom = createDom();
  const calls = [];
  const files = [];
  const api = { call: async (acao, args) => { calls.push({ acao, args }); return respond(acao, args, calls.length); } };
  const createTable = (opts) => createDataTable({ doc: dom.doc, storage: null, download: (n, t) => files.push({ n, t }), ...opts });
  const mens = createMensalidades({ doc: dom.doc, api, createTable });
  const root = dom.$('mens-table-root');
  const tbl = () => root.children[2].children[0];
  const names = () => tbl().children[1].children.map((tr) => tr.children[0].textContent);
  return { dom, calls, files, mens, root, tbl, names };
}

test('alternar Cartões ⇄ Tabela: a tabela usa os mesmos dados, com colunas de pendência e ações por linha', async () => {
  const s = tableSetup();
  s.mens.activate();
  await flush();
  assert.equal(s.dom.$('mens-views').hidden, false);
  assert.equal(s.dom.$('mens-list').hidden, false);
  assert.equal(s.dom.$('mens-table-root').hidden, true);
  s.dom.click('mens-view-table');
  assert.equal(s.dom.$('mens-list').hidden, true);
  assert.equal(s.dom.$('mens-table-root').hidden, false);
  assert.equal(s.dom.$('mens-view-table').getAttribute('aria-pressed'), 'true');
  const heads = s.tbl().children[0].children[0].children.map((th) => (th.children[0] ? th.children[0].textContent : th.textContent).replace(/ [▲▼]$/, ''));
  assert.deepEqual(heads, ['Aluno', 'Vencimento', 'Valor', 'Status', 'Meses pendentes', 'Meses anteriores em aberto', 'Em aberto do aluno', 'Ações']);
  assert.deepEqual(s.names(), ['Ana Ficticia', 'Bruno Ficticio']);
  const ana = s.tbl().children[1].children[0].children;
  assert.equal(ana[4].textContent, 'jul/26, ago/26, set/26');
  assert.equal(ana[5].textContent, '2');
  assert.equal(flat(ana[6].textContent), 'R$ 750,00');
  s.dom.click('mens-view-cards');
  assert.equal(s.dom.$('mens-list').hidden, false);
});

test('tabela: botão de ação da linha abre a mesma janela de operação; filtro por status funciona', async () => {
  const s = tableSetup();
  s.mens.activate();
  await flush();
  s.dom.click('mens-view-table');
  const actions = s.tbl().children[1].children[0].children[7].children;
  assert.deepEqual(actions.map((b) => b.textContent), ['Pagar', 'Vencimento', 'Cancelar']);
  actions[0].listeners.click();
  assert.equal(s.dom.$('mens-dialog').hidden, false);
  assert.equal(s.dom.$('mens-dialog-title').textContent, 'Registrar pagamento');
  s.dom.click('mens-cancel');
  const statusFilter = s.tbl().children[0].children[1].children[3].children[0];
  statusFilter.value = 'Paga';
  statusFilter.listeners.change();
  assert.deepEqual(s.names(), ['Bruno Ficticio']);
});

test('sem createTable não há a visão Tabela (só Cartões e Quadro); reset volta aos cartões', async () => {
  const plain = setup();
  plain.mens.activate();
  await flush();
  assert.equal(plain.dom.$('mens-view-table').hidden, true, 'sem createTable não há a visão Tabela');
  assert.equal(plain.dom.$('mens-view-grid').hidden, false);
  const s = tableSetup();
  s.mens.activate();
  await flush();
  s.dom.click('mens-view-table');
  s.mens.reset();
  assert.equal(s.dom.$('mens-table-root').hidden, true);
  assert.equal(s.dom.$('mens-view-cards').getAttribute('aria-pressed'), 'true');
});

test('API antiga (sem pendências por mês, sem mês anterior): cartões e tabela funcionam, sem erro', async () => {
  const legacy = LIST([item(), item({ charge_id: 'COB-2', nome: 'Bruno Ficticio', status: 'Paga', vencida: false })]);
  legacy.itens.forEach((i) => { delete i.pendencias; delete i.pendenciasValor; delete i.pendenciasAnteriores; delete i.pendenciasAnterioresValor; });
  delete legacy.totaisAnterior;
  delete legacy.competenciaAnterior;
  const s = tableSetup(() => ok(legacy));
  s.mens.activate();
  await flush();
  assert.deepEqual(s.dom.visible(PARTS), ['mens-ready'], 'a lista aparece, sem a mensagem de erro');
  assert.equal(s.dom.$('mens-totals').children.length, 4);
  assert.equal(s.dom.$('mens-totals').children[0].children.length, 2, 'totais sem mês anterior: só rótulo e valor');
  assert.equal(s.dom.$('mens-list').children.length, 2);
  assert.equal(s.dom.$('mens-list').children[0].children[0].children[0].children.length, 2, 'sem bloco de pendências');
  s.dom.click('mens-view-table');
  assert.equal(s.names().length, 2);
  const ana = s.tbl().children[1].children[0].children;
  assert.equal(ana[4].textContent, '—', 'meses pendentes sem dado vira traço');
  assert.equal(ana[5].textContent, '—');
  assert.equal(ana[6].textContent, '—');
});

test('qualquer falha ao desenhar a lista mostra a mensagem genérica e o botão de tentar novamente', async () => {
  const s = tableSetup(() => ok({ ...LIST(), itens: [{ nome: 'sem os campos esperados' }] }));
  s.mens.activate();
  await flush();
  assert.deepEqual(s.dom.visible(PARTS), ['mens-error']);
  assert.equal(s.dom.$('mens-error-msg').textContent, 'Não foi possível concluir. Tente novamente.');
});

// ---------- Quadro (alunos × meses) ----------
const GRID_ITENS = [
  item({ charge_id: 'C1', student_id: 'ALU-1', nome: 'Ana Ficticia', competencia: '2026-08', status: 'Paga', vencida: false, valor: 250, pagamento: { status: 'Confirmado', data: '2026-08-10', forma: 'PIX', valor: 250 } }),
  item({ charge_id: 'C2', student_id: 'ALU-1', nome: 'Ana Ficticia', competencia: '2026-09', status: 'Pendente', vencida: true, valor: 250 }),
  item({ charge_id: 'C3', student_id: 'ALU-2', nome: 'Bruno Ficticio', competencia: '2026-09', status: 'Coberta por pacote', vencida: false, valor: 200, acoes: { desfazerPacote: true } }),
];
const GRID_LIST = () => LIST(GRID_ITENS, { competencia: '2026-09', competencias: ['2026-08', '2026-09'] });
const gridRows = (dom) => dom.$('mens-grid-table').children[1].children;
const gridHead = (dom) => dom.$('mens-grid-table').children[0].children[0].children.map((th) => th.textContent);
const gridCells = (tr) => tr.children.slice(1, -1).map((td) => td.children[0]);

test('quadro: com 2+ meses abre sozinho, uma linha por aluno e uma coluna por mês, e o mês sem cobrança fica vazio', async () => {
  const { dom, calls, mens } = setup(() => ok(GRID_LIST()));
  mens.activate();
  await flush();
  assert.equal(calls.length, 1, 'usa a mesma chamada: nenhuma chamada nova ao servidor');
  assert.equal(dom.$('mens-grid-root').hidden, false);
  assert.equal(dom.$('mens-list').hidden, true);
  assert.equal(dom.$('mens-view-grid').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(gridHead(dom), ['Aluno', 'ago/26', 'set/26', 'Pendentes']);
  const rows = gridRows(dom);
  assert.equal(rows.length, 2, 'Ana e Bruno aparecem uma vez cada');
  assert.equal(rows[0].children[0].children[0].textContent, 'Ana Ficticia');
  const [ana8, ana9] = gridCells(rows[0]);
  assert.equal(ana8.className, 'qd-cell qd-pago');
  assert.equal(ana9.className, 'qd-cell qd-pend qd-venc');
  assert.equal(rows[0].children[3].textContent, '1', 'Ana tem 1 pendente');
  const [bruno8, bruno9] = gridCells(rows[1]);
  assert.equal(bruno8.className, 'qd-cell qd-vazio qd-off');
  assert.equal(bruno8.textContent, '—');
  assert.equal(bruno9.className, 'qd-cell qd-pacote');
});

test('quadro: com 1 mês abre em cartões; o botão Quadro alterna e a escolha da pessoa vale nas próximas cargas', async () => {
  const { dom, mens } = setup(() => ok(LIST(GRID_ITENS.slice(1, 2))));
  mens.activate();
  await flush();
  assert.equal(dom.$('mens-grid-root').hidden, true);
  assert.equal(dom.$('mens-list').hidden, false);
  dom.click('mens-view-grid');
  assert.equal(dom.$('mens-grid-root').hidden, false);
  assert.deepEqual(gridHead(dom), ['Aluno', 'set/26', 'Pendentes']);
  dom.click('mens-refresh');
  await flush();
  assert.equal(dom.$('mens-grid-root').hidden, false, 'a escolha manual é mantida após atualizar');
  dom.click('mens-view-cards');
  assert.equal(dom.$('mens-grid-root').hidden, true);
  assert.equal(dom.$('mens-list').hidden, false);
});

test('quadro: clicar na célula abre o cartão com detalhes e só as ações permitidas; a ação abre a janela da operação', async () => {
  const { dom, mens } = setup(() => ok(GRID_LIST()));
  mens.activate();
  await flush();
  const [, ana9] = gridCells(gridRows(dom)[0]);
  ana9.listeners.click();
  assert.equal(dom.$('mens-cell').hidden, false);
  assert.equal(dom.$('view-mensalidades-inner').inert, true);
  assert.match(allText(dom.$('mens-cell-title')), /Ana Ficticia · 09\/2026/);
  const details = allText(dom.$('mens-cell-details'));
  assert.match(details, /Pendente \(vencida\)/);
  assert.deepEqual(labels(dom.$('mens-cell-actions').children), ['Registrar pagamento', 'Alterar vencimento', 'Cancelar cobrança']);
  dom.$('mens-cell-actions').children[0].listeners.click();
  assert.equal(dom.$('mens-cell').hidden, true);
  assert.equal(dom.$('mens-dialog').hidden, false, 'abre a janela de registrar pagamento');
});

test('quadro: Esc e Fechar fecham o cartão da célula e devolvem o foco; célula sem ação explica', async () => {
  const { dom, mens, press } = setup(() => ok(GRID_LIST()));
  mens.activate();
  await flush();
  const [, ana9] = gridCells(gridRows(dom)[0]);
  ana9.listeners.click();
  press('Escape');
  assert.equal(dom.$('mens-cell').hidden, true);
  assert.equal(dom.$('view-mensalidades-inner').inert, false);
  assert.ok(ana9.focused >= 1);
  const noAction = LIST([item({ acoes: {} })], { competencias: ['2026-08', '2026-09'] });
  const t = setup(() => ok(noAction));
  t.mens.activate();
  await flush();
  gridCells(gridRows(t.dom)[0])[1].listeners.click();
  assert.equal(t.dom.$('mens-cell-info').textContent, 'Nenhuma ação disponível para esta cobrança.');
  t.dom.click('mens-cell-close');
  assert.equal(t.dom.$('mens-cell').hidden, true);
});

test('quadro: exporta CSV com os meses do filtro e o status por mês; reset limpa o quadro', async () => {
  const files = [];
  const dom = createDom();
  const api = { call: async () => ok(GRID_LIST()) };
  const mens = createMensalidades({ doc: dom.doc, api, download: (name, text) => files.push({ name, text }) });
  mens.activate();
  await flush();
  dom.click('mens-grid-csv');
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'mensalidades-quadro-2026-08-a-2026-09.csv');
  const lines = files[0].text.replace('﻿', '').trim().split('\r\n');
  assert.equal(lines[0], 'Aluno;ago/26;set/26;Pendentes');
  assert.match(lines[1], /^Ana Ficticia;Paga .*250,00;Pendente \(vencida\) .*250,00;1$/);
  assert.match(lines[2], /^Bruno Ficticio;;Coberta por pacote .*200,00;0$/);
  mens.reset();
  assert.equal(dom.$('mens-grid-table').children.length, 0);
  assert.equal(dom.$('mens-grid-root').hidden, true);
});

test('totais: período anterior sem cobranças não mostra comparação (nem rótulo de ano antigo com R$ 0,00)', async () => {
  const { dom, mens } = setup(() => ok(LIST([item()], { totaisAnterior: { cobrancas: 0, previsto: 0, pago: 0, pendente: 0, vencido: 0 }, periodoAnteriorRotulo: 'fev/25–dez/25' })));
  mens.activate();
  await flush();
  dom.$('mens-totals').children.forEach((card) => {
    assert.equal(allText(card).includes('fev/25'), false);
    assert.equal(card.children.length, 2, 'só o rótulo e o valor, sem variação nem período anterior');
  });
});

test('openWith com status: o filtro entra na primeira chamada, antes de as opções existirem', async () => {
  const { dom, calls, mens } = setup();
  mens.openWith({ status: 'Pendente' });
  await flush();
  assert.deepEqual(calls[0], { acao: 'mensalidades.listar', args: [{ competencia: '', busca: '', status: 'Pendente' }] });
  assert.equal(dom.$('mens-status').value, 'Pendente');
});

test('pagamento registrado: avisa o próximo mês pendente e mostra o toast', async () => {
  const dom = createDom();
  const notes = [];
  const pendente = LIST([item({ pendencias: [{ competencia: '2026-10', valor: 250, vencida: false }] })]);
  const api = { call: async (acao) => (acao === 'mensalidades.registrarPagamento' ? ok(item({ status: 'Paga' })) : ok(pendente)) };
  const mens = createMensalidades({ doc: dom.doc, api, notify: (t) => notes.push(t) });
  mens.activate();
  await flush();
  dom.$('mens-list').children[0].children[0].children[3].children[0].listeners.click();
  dom.submit('mens-form');
  await flush();
  const esperado = 'Pagamento registrado. Próximo mês pendente: out/26 (' + money(250) + ').';
  assert.equal(dom.$('mens-notice').textContent, esperado);
  assert.deepEqual(notes, [esperado]);
});

test('timeout em ação financeira: fecha a janela, avisa que pode ter sido concluída e recarrega', async () => {
  const dom = createDom();
  const calls = [];
  const notes = [];
  const api = {
    call: async (acao) => {
      calls.push(acao);
      if (acao === 'mensalidades.registrarPagamento') {
        throw Object.assign(new Error('O servidor demorou para responder.'), { name: 'TransportError', kind: 'timeout' });
      }
      return ok(LIST());
    },
  };
  const mens = createMensalidades({ doc: dom.doc, api, notify: (t, k) => notes.push([t, k]) });
  mens.activate();
  await flush();
  dom.$('mens-list').children[0].children[0].children[3].children[0].listeners.click();
  dom.submit('mens-form');
  await flush();
  await flush();
  assert.equal(dom.$('mens-dialog').hidden, true);
  assert.match(dom.$('mens-notice').textContent, /pode ter sido concluída/);
  assert.equal(dom.$('mens-notice').hidden, false);
  assert.deepEqual(notes.map((n) => n[1]), ['error']);
  assert.ok(calls.filter((a) => a === 'mensalidades.listar').length >= 2);
});

// ---------- celular: ação principal separada das demais ----------
test('cartão: "Registrar pagamento" é o botão principal; Vencimento e Cancelar ficam no menu "Mais", fechado', async () => {
  const s = setup();
  await s.mens.openWith({});
  const [pay, more, box] = s.actionsBox().children;
  assert.equal(pay.textContent, 'Registrar pagamento');
  assert.match(pay.className, /mens-pay/);
  assert.equal(more.textContent, 'Mais ▾');
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  assert.equal(box.hidden, true);
  assert.deepEqual(box.children.map((b) => b.textContent), ['Vencimento', 'Cancelar']);
  assert.match(box.children[1].className, /danger/);
  assert.doesNotMatch(box.children[0].className, /danger/);
});

test('menu "Mais": abre, fecha com Escape devolvendo o foco; sem ações secundárias não há menu', async () => {
  const s = setup();
  await s.mens.openWith({});
  const [, more, box] = s.actionsBox().children;
  more.listeners.click();
  assert.equal(box.hidden, false);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  box.listeners.keydown({ key: 'Escape' });
  assert.equal(box.hidden, true);
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  assert.equal(more.focused, 1);
  const so = setup(() => ok(LIST([item({ acoes: { registrar: true } })])));
  await so.mens.openWith({});
  assert.equal(so.actionsBox().children.length, 1);
});

test('avisa o mês mostrado (só quando é um mês) para a URL', async () => {
  const dom = createDom();
  const months = [];
  const mens = createMensalidades({ doc: dom.doc, api: { call: async () => ok(LIST()) }, onMonth: (m) => months.push(m) });
  await mens.openWith({ competencia: '2026-09' });
  assert.deepEqual(months, ['2026-09']);
});

test('voltar do navegador: showMonth só recarrega quando o mês muda', async () => {
  const s = setup();
  await s.mens.openWith({ competencia: '2026-09' });
  s.mens.showMonth('2026-09');
  assert.equal(s.calls.length, 1);
  s.mens.showMonth('2026-08');
  assert.deepEqual(s.calls[1].args[0].competencias, ['2026-08']);
});
