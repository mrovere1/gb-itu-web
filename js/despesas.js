// Aba Despesas: a pagar, pagas, total por categoria e contas fixas. Recebe doc e api por injeção.
// Texto do servidor entra sempre por textContent. Os botões seguem `permissoes`, mas quem decide é o servidor.

import { csvCell } from './workspace.js?v=fcba4e0de1';

const PARTS = ['exp-loading', 'exp-error', 'exp-ready'];
const AUTH_CODES = Object.freeze({ NAO_AUTENTICADO: true, ACESSO_NEGADO: true });
const GENERIC_ERROR = 'Não foi possível concluir. Tente novamente.';
const TIMEOUT = 'O servidor demorou para responder. A operação pode ter sido concluída: confira a lista antes de repetir.';
const FORMA = { Debito: 'Débito', Credito: 'Crédito', Transferencia: 'Transferência' };
const MONEY = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const money = (n) => (typeof n === 'number' ? MONEY.format(n) : '—');
const dateBR = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '');
const monthName = (c) => (MONTHS[Number(c.slice(5)) - 1] || c) + '/' + c.slice(0, 4);
const formaLabel = (f) => FORMA[f] || f;

/** "R$ 1.234,56" -> 1234.56. Ponto sozinho em grupos de três é milhar. Inválido -> NaN. */
export function parseMoney(text) {
  let s = String(text == null ? '' : text).replace(/R\$|\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

const BOXES = ['situacao', 'categoria', 'descricao', 'fornecedor', 'valor', 'data', 'forma', 'observacao', 'dia', 'status', 'motivo'];
const FIELDS = {
  novo: ['situacao', 'categoria', 'descricao', 'fornecedor', 'valor', 'data', 'forma', 'observacao'],
  pagar: ['valor', 'data', 'forma'],
  cancelar: ['motivo'],
  fixa: ['categoria', 'descricao', 'fornecedor', 'valor', 'dia', 'status'],
};
const TITLES = { novo: 'Nova despesa', pagar: 'Pagar conta', cancelar: 'Cancelar despesa', fixa: 'Conta fixa' };

export function createDespesas({ doc, api, onAuthFailure = () => {}, notify = () => {}, onMonth = () => {}, download = () => {} }) {
  const $ = (id) => doc.getElementById(id);
  let loaded = false;
  let requestId = 0;
  let competencia = '';
  let data = null;
  let dialog = null; // { kind, item, opener }
  let submitting = false;

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const show = (name) => PARTS.forEach((p) => { $(p).hidden = p !== name; });
  const setNotice = (text) => { $('exp-notice').textContent = text || ''; $('exp-notice').hidden = !text; };

  function button(label, className, onClick) {
    const b = el('button', className, label);
    b.type = 'button';
    b.addEventListener('click', () => onClick(b));
    return b;
  }

  function options(select, pairs, selected) {
    select.textContent = '';
    pairs.forEach(([value, label]) => {
      const o = doc.createElement('option');
      o.value = value;
      o.textContent = label;
      select.appendChild(o);
    });
    select.value = selected;
  }

  function line(title, detail, value, actions) {
    const li = el('li', 'card exp-row');
    const main = el('div', 'exp-main');
    main.appendChild(el('strong', '', title));
    main.appendChild(el('span', 'muted', detail));
    li.appendChild(main);
    li.appendChild(el('strong', 'exp-value', value));
    if (actions.length) {
      const box = el('div', 'exp-actions');
      actions.forEach((a) => box.appendChild(a));
      li.appendChild(box);
    }
    return li;
  }

  function expenseLine(i) {
    const actions = [];
    const can = data.permissoes;
    if (i.status === 'Prevista' && can.registrar) actions.push(button('Pagar', '', (b) => openDialog('pagar', i, b)));
    if (can.cancelar) actions.push(button('Cancelar', 'secondary danger', (b) => openDialog('cancelar', i, b)));
    const when = i.status === 'Paga' ? dateBR(i.data_pagamento) + ' · ' + formaLabel(i.forma) : 'vence ' + dateBR(i.vencimento) + (i.vencida ? ' (atrasada)' : '');
    return line(i.descricao, [i.categoria, i.fornecedor, when].filter(Boolean).join(' · '), i.valor ? money(i.valor) : 'a informar', actions);
  }

  function fill(listId, items, build, emptyId) {
    const ul = $(listId);
    ul.textContent = '';
    items.forEach((i) => ul.appendChild(build(i)));
    if (emptyId) $(emptyId).hidden = items.length > 0;
  }

  function render(d) {
    if (!d || !Array.isArray(d.aPagar) || !Array.isArray(d.pagas) || !d.totais || !d.opcoes || !d.permissoes) throw new Error('despesas malformadas');
    data = d;
    competencia = d.competencia;
    const months = d.competencias.includes(competencia) ? d.competencias : d.competencias.concat(competencia).sort();
    options($('exp-comp'), months.map((c) => [c, monthName(c)]), competencia);
    $('exp-new').hidden = !d.permissoes.registrar;
    $('exp-gen').hidden = !d.permissoes.registrar;
    $('exp-fixed-new').hidden = !d.permissoes.registrar;
    $('exp-aviso').textContent = d.aviso || '';
    $('exp-aviso').hidden = !d.aviso;
    const box = $('exp-totals');
    box.textContent = '';
    [['Pagas', d.totais.pagas], ['A pagar', d.totais.aPagar], ['Recebido no mês', d.totais.receita], ['Resultado do mês', d.totais.resultado]].forEach(([label, v]) => {
      const card = el('div', 'total-card');
      card.appendChild(el('span', 'total-label', label));
      card.appendChild(el('strong', '', money(v)));
      box.appendChild(card);
    });
    fill('exp-pending', d.aPagar, expenseLine, 'exp-pending-empty');
    fill('exp-paid', d.pagas, expenseLine, 'exp-paid-empty');
    fill('exp-cats', d.porCategoria, (c) => line(c.categoria, '', money(c.total), []));
    fill('exp-fixed', d.fixas, (f) => line(f.descricao, [f.categoria, 'dia ' + f.dia_vencimento + ' · ' + (f.valor ? money(f.valor) : 'valor variável'), f.status === 'Ativa' ? '' : 'inativa'].filter(Boolean).join(' · '), '',
      d.permissoes.registrar ? [button('Editar', 'secondary', (b) => openDialog('fixa', f, b))] : []));
    show('exp-ready');
    onMonth(competencia);
  }

  async function load() {
    const mine = ++requestId;
    show('exp-loading');
    let resp;
    try {
      resp = await api.call('despesas.listar', [{ competencia }]);
    } catch (e) {
      if (mine === requestId) showError(e && e.name === 'TransportError' ? e.message : GENERIC_ERROR);
      return;
    }
    if (mine !== requestId) return;
    try {
      if (resp.ok) { render(resp.data); return; }
      if (AUTH_CODES[resp.error.code]) { onAuthFailure(resp.error.code); return; }
      showError(resp.error.message, resp.correlationId);
    } catch (e) {
      if (mine === requestId) showError(GENERIC_ERROR);
    }
  }

  function showError(message, reference) {
    $('exp-error-msg').textContent = message;
    $('exp-error-ref').textContent = reference ? 'Código de referência: ' + reference : '';
    show('exp-error');
  }

  // ---------- Janela ----------
  function dialogError(text) {
    $('exp-dialog-error').textContent = text || '';
    $('exp-dialog-error').hidden = !text;
  }

  function dataLabel() {
    const paid = dialog && (dialog.kind === 'pagar' || $('exp-f-situacao').value === 'paga');
    $('exp-f-data-label').textContent = paid ? 'Data do pagamento' : 'Vencimento';
    $('exp-f-forma-box').hidden = !paid;
  }

  function openDialog(kind, item, opener) {
    if (!data) return;
    dialog = { kind, item, opener };
    BOXES.forEach((b) => { $('exp-f-' + b + '-box').hidden = !FIELDS[kind].includes(b); });
    $('exp-dialog-title').textContent = TITLES[kind];
    $('exp-dialog-info').textContent = kind === 'pagar' || kind === 'cancelar' ? item.descricao + ' · ' + money(item.valor) + (kind === 'cancelar' ? '. Nada é apagado: a despesa fica como cancelada.' : '') : '';
    options($('exp-f-categoria'), [['', 'Escolha…']].concat(data.opcoes.categorias.map((c) => [c, c])), item ? item.categoria : '');
    options($('exp-f-forma'), [['', 'Escolha…']].concat(data.opcoes.formas.map((f) => [f, formaLabel(f)])), '');
    options($('exp-f-situacao'), [['paga', 'Já foi paga'], ['prevista', 'Ainda vou pagar']], 'paga');
    options($('exp-f-status'), [['Ativa', 'Ativa'], ['Inativa', 'Inativa']], item && kind === 'fixa' ? item.status : 'Ativa');
    $('exp-f-descricao').value = item ? item.descricao : '';
    $('exp-f-fornecedor').value = item ? item.fornecedor : '';
    $('exp-f-valor').value = item && item.valor ? String(item.valor).replace('.', ',') : '';
    $('exp-f-data').value = data.hoje;
    $('exp-f-dia').value = item && item.dia_vencimento ? String(item.dia_vencimento) : '';
    $('exp-f-observacao').value = '';
    $('exp-f-motivo').value = '';
    if (kind === 'novo' || kind === 'pagar') dataLabel();
    $('exp-save').disabled = false;
    dialogError('');
    $('exp-dialog').hidden = false;
    $('exp-inner').inert = true;
    $('exp-f-' + FIELDS[kind][0]).focus();
  }

  function closeDialog(restoreFocus = true) {
    if (!dialog) return;
    const opener = dialog.opener;
    dialog = null;
    $('exp-dialog').hidden = true;
    $('exp-inner').inert = false;
    if (restoreFocus && opener && opener.focus) opener.focus();
  }

  const v = (id) => $('exp-f-' + id).value;

  function request(kind, item) {
    if (kind === 'cancelar') return ['despesas.cancelar', [item.expense_id, { motivo: v('motivo') }], 'Despesa cancelada.'];
    const valor = parseMoney(v('valor'));
    if (kind === 'pagar') return ['despesas.pagar', [item.expense_id, { valor, data: v('data'), forma: v('forma') }], 'Pagamento registrado.'];
    const base = { categoria: v('categoria'), descricao: v('descricao'), fornecedor: v('fornecedor') };
    if (kind === 'fixa') {
      const fixa = { ...base, dia_vencimento: Number(v('dia')), valor: v('valor').trim() === '' ? 0 : valor, status: v('status') };
      if (item) fixa.fixed_id = item.fixed_id;
      return ['despesas.salvarFixa', [fixa], 'Conta fixa salva.'];
    }
    const situacao = v('situacao');
    return ['despesas.lancar', [{ situacao, ...base, valor, data: v('data'), forma: situacao === 'paga' ? v('forma') : '', observacao: v('observacao') }], 'Despesa lançada.'];
  }

  async function send(acao, args, success) {
    const mine = dialog;
    let resp;
    try {
      resp = await api.call(acao, args);
    } catch (e) {
      if (e && e.name === 'TransportError' && e.kind === 'timeout') {
        closeDialog();
        notify(TIMEOUT, 'error');
        await load();
        setNotice(TIMEOUT);
      } else if (dialog === mine) dialogError(e && e.name === 'TransportError' ? e.message : GENERIC_ERROR);
      return;
    }
    if (!resp.ok) {
      if (AUTH_CODES[resp.error.code]) { onAuthFailure(resp.error.code); return; }
      const fields = Array.isArray(resp.error.fields) ? resp.error.fields.map((f) => f.mensagem).join(' ') : '';
      if (dialog === mine) dialogError(fields || resp.error.message);
      return;
    }
    const message = typeof success === 'function' ? success(resp.data) : success;
    closeDialog();
    notify(message);
    await load();
    setNotice(message);
  }

  async function guarded(task) {
    if (submitting) return;
    submitting = true;
    $('exp-save').disabled = true;
    $('exp-gen').disabled = true;
    try { await task(); } finally {
      submitting = false;
      $('exp-save').disabled = false;
      $('exp-gen').disabled = false;
    }
  }

  function exportCsv() {
    if (!data) return;
    const lines = [['Situação', 'Categoria', 'Descrição', 'Fornecedor', 'Vencimento', 'Pago em', 'Forma', 'Valor'].map(csvCell).join(';')];
    data.aPagar.concat(data.pagas).forEach((i) => lines.push([i.status === 'Paga' ? 'Paga' : 'A pagar', i.categoria, i.descricao, i.fornecedor, dateBR(i.vencimento), dateBR(i.data_pagamento), formaLabel(i.forma), String(i.valor).replace('.', ',')].map(csvCell).join(';')));
    download('despesas-' + competencia + '.csv', '﻿' + lines.join('\r\n') + '\r\n');
  }

  $('exp-comp').addEventListener('change', () => { competencia = $('exp-comp').value; setNotice(''); load(); });
  $('exp-new').addEventListener('click', () => openDialog('novo', null, $('exp-new')));
  $('exp-fixed-new').addEventListener('click', () => openDialog('fixa', null, $('exp-fixed-new')));
  $('exp-gen').addEventListener('click', () => guarded(() => send('despesas.gerarFixas', [{ competencia }],
    (r) => (r.criadas ? r.criadas + (r.criadas === 1 ? ' conta fixa gerada.' : ' contas fixas geradas.') : 'As contas fixas deste mês já estavam geradas.'))));
  $('exp-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!dialog) return;
    const { kind, item } = dialog;
    guarded(() => send(...request(kind, item)));
  });
  $('exp-f-situacao').addEventListener('change', dataLabel);
  $('exp-cancel').addEventListener('click', () => closeDialog());
  $('exp-dialog-backdrop').addEventListener('click', () => closeDialog());
  $('exp-retry').addEventListener('click', () => { load(); });
  $('exp-refresh').addEventListener('click', () => { setNotice(''); load(); });
  $('exp-csv').addEventListener('click', exportCsv);
  doc.addEventListener('keydown', (e) => { if (dialog && e && e.key === 'Escape') closeDialog(); });

  return {
    activate() { if (loaded) return; loaded = true; load(); },
    showMonth(comp) { if (loaded && competencia === comp) return; loaded = true; competencia = comp; load(); },
    reset() {
      requestId += 1;
      loaded = false;
      data = null;
      competencia = '';
      closeDialog(false);
      setNotice('');
      ['exp-totals', 'exp-pending', 'exp-paid', 'exp-cats', 'exp-fixed', 'exp-comp', 'exp-aviso', 'exp-error-msg', 'exp-error-ref'].forEach((id) => { $(id).textContent = ''; });
      PARTS.forEach((p) => { $(p).hidden = true; });
    },
  };
}
