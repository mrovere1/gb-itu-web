// Fluxo da página: inicializando -> login -> sessão -> painel. Não importa nada: recebe tudo por injeção.
// Regras: o sistema só aparece depois de `sessao` responder ok; sessao roda uma vez por sessão;
// ACESSO_NEGADO e NAO_AUTENTICADO encerram a sessão; respostas de sessões antigas são descartadas.

const VIEWS = ['view-boot', 'view-boot-error', 'view-login', 'view-session', 'view-app'];
const AUTH_FAILURES = Object.freeze({
  ACESSO_NEGADO: 'Esta conta não tem acesso ao sistema. Procure a administração.',
  NAO_AUTENTICADO: 'Sua sessão expirou. Entre novamente.',
});
const IDLE_MESSAGE = 'Sessão encerrada por inatividade. Entre novamente.';
const GENERIC_LOGIN_ERROR = 'Não foi possível entrar. Tente novamente.';
const SIGNOUT_FAILED_MESSAGE = 'Não foi possível encerrar a sessão com segurança. Feche esta aba do navegador antes de deixar o computador.';
const UNEXPECTED_RESPONSE = 'O servidor respondeu de forma inesperada. Tente novamente em instantes.';
const ACTIVITY_EVENTS = ['keydown', 'pointerdown', 'touchstart', 'scroll'];

const MENSALIDADES_PERFIS = ['Administrador', 'Gestor', 'Financeiro']; // só a vitrine: o servidor é quem autoriza
const ALUNOFULL_PERFIS = ['Administrador'];   // só a vitrine: o servidor é quem autoriza
const PAGAMENTO_PERFIS = ['Administrador', 'Financeiro']; // vitrine da ação rápida; o servidor autoriza
const TABS = [['dashboard', 'tab-dashboard', 'view-dashboard'], ['students', 'tab-students', 'view-students'], ['mensalidades', 'tab-mensalidades', 'view-mensalidades'], ['alunofull', 'tab-alunofull', 'view-alunofull'], ['despesas', 'tab-despesas', 'view-despesas']];

export function createApp({ doc, auth, api, dashboard, students, mensalidades = { activate() {}, reset() {}, openWith() {} }, alunofull = { activate() {}, reset() {} }, despesas = { activate() {}, reset() {} }, restoreSession = false,
  nav = { current: () => ({ tab: 'dashboard' }), push() {}, replace() {}, onPop() {} }, closeOverlay = () => false, notify = () => {},
  setTimer = (fn, ms) => globalThis.setTimeout(fn, ms), clearTimer = (id) => globalThis.clearTimeout(id) }) {
  const $ = (id) => doc.getElementById(id);
  let perfil = '';            // perfil da sessão (só vitrine: quem autoriza é o servidor)
  let busy = false;           // login em andamento
  let signedIn = false;       // já há usuário do Firebase (evita carregar a sessão duas vezes)
  let generation = 0;         // invalida respostas de sessões que já terminaram
  let pendingMessage = '';    // aviso a mostrar quando voltar ao login
  let tab = 'dashboard';      // aba na tela
  let inApp = false;          // sistema aberto: só então a URL é escrita (o login não apaga a rota pedida)
  let route = { tab: 'dashboard' };

  function show(view) {
    VIEWS.forEach((v) => { $(v).hidden = v !== view; });
  }

  /** Menu lateral recolhível (celular): data-open no menu, aria-expanded no botão e fundo que fecha ao clicar. */
  function setNav(open, focus) {
    $('sidebar').setAttribute('data-open', String(open));
    $('nav-toggle').setAttribute('aria-expanded', String(open));
    $('sidebar-backdrop').hidden = !open;
    if (open) $('tab-dashboard').focus();
    else if (focus) $('nav-toggle').focus();
  }

  function revealTab(view) {
    tab = view;
    setNav(false, false);
    TABS.forEach(([name, tabId, viewId]) => {
      $(viewId).hidden = name !== view;
      if (name === view) $(tabId).setAttribute('aria-current', 'page');
      else $(tabId).removeAttribute('aria-current');
    });
  }

  let exitTimer = null;       // janela de "voltar de novo para sair"

  function cancelExit() {
    if (exitTimer !== null) { clearTimer(exitTimer); exitTimer = null; }
  }

  /** A guarda só é criada depois de um toque: navegadores ignoram no voltar as entradas criadas sem gesto. */
  function armGuard() {
    if (inApp && exitTimer === null && nav.guard) nav.guard(route);
  }

  function setRoute(next, replace) {
    route = next;
    if (!inApp) return;
    cancelExit();
    if (replace) nav.replace(next);
    else nav.push(next);
  }

  function activateTab(view) {
    if (view === 'students') students.activate();
    if (view === 'mensalidades') mensalidades.activate();
    if (view === 'alunofull') alunofull.activate();
    if (view === 'despesas') despesas.activate();
  }

  function showTab(view) {
    revealTab(view);
    setRoute({ tab: view });
    activateTab(view);
  }

  /** Abre o cadastro de um aluno a partir do painel. */
  function openStudent(id) {
    students.open(id);
    revealTab('students');
    setRoute({ tab: 'students', id });
  }

  /** Abre a aba Mensalidades já filtrada (vindo da área de trabalho do painel). Só o mês vai para a URL. */
  function openMensalidade(filters) {
    mensalidades.openWith(filters);
    revealTab('mensalidades');
    setRoute({ tab: 'mensalidades', comp: (filters && filters.competencia) || '' });
  }

  /** Abre o painel de pacote de um aluno (atalho da busca). */
  function openPackageFor(id) {
    alunofull.openPackageFor(id);
    revealTab('alunofull');
    setRoute({ tab: 'alunofull' });
    activateTab('alunofull');
  }

  /** A tela de Alunos avisa quando abre um detalhe (id) ou volta para a lista (null). */
  function studentRoute(id) {
    if (tab === 'students') setRoute(id ? { tab: 'students', id } : { tab: 'students' });
  }

  function monthRoute(comp) {
    if (tab === 'mensalidades') setRoute({ tab: 'mensalidades', comp }, true);
  }

  const allowed = (view) => view === 'dashboard' || view === 'students'
    || (view === 'despesas' && MENSALIDADES_PERFIS.includes(perfil))
    || (view === 'mensalidades' && MENSALIDADES_PERFIS.includes(perfil)) || (view === 'alunofull' && ALUNOFULL_PERFIS.includes(perfil));

  /** Mostra a tela da URL (depois do login ou no voltar do navegador), sem empilhar nada novo. */
  function applyRoute(wanted) {
    const next = allowed(wanted.tab) ? wanted : { tab: 'dashboard' };
    revealTab(next.tab);
    route = next;
    nav.replace(next);
    if (next.tab === 'students') {
      if (next.id) students.open(next.id);
      else if (students.showList) students.showList();
      else students.activate();
    } else if (next.tab === 'mensalidades' && next.comp && mensalidades.showMonth) mensalidades.showMonth(next.comp);
    else if (next.tab === 'despesas' && next.comp && despesas.showMonth) despesas.showMonth(next.comp);
    else if (next.tab === 'alunofull' && alunofull.setView) { alunofull.setView(next.view || 'grid'); activateTab(next.tab); }
    else activateTab(next.tab);
  }

  function onPop(info) {
    if (!inApp) return;
    cancelExit();
    const restore = nav.restore || nav.push;
    if (closeOverlay()) { restore(route); return; } // voltar com algo aberto: só fecha
    if (info && info.atExit) {
      notify('Toque em voltar de novo para sair.');
      exitTimer = setTimer(() => { exitTimer = null; if (inApp) restore(route); }, 2500);
      return;
    }
    applyRoute(nav.current());
  }

  function expenseMonthRoute(comp) {
    if (tab === 'despesas') setRoute({ tab: 'despesas', comp }, true);
  }

  /** O Financeiro por aluno avisa quando a pessoa troca de visão. */
  function viewRoute(view) {
    if (tab === 'alunofull') setRoute({ tab: 'alunofull', view });
  }

  function showLogin(message) {
    $('login-password').value = '';
    $('login-error').textContent = message || '';
    $('login-error').hidden = !message;
    show('view-login');
    $('login-email').focus();
  }

  function showSessionError(message, reference) {
    $('session-error-msg').textContent = message;
    $('session-error-ref').textContent = reference ? 'Código de referência: ' + reference : '';
    $('session-loading').hidden = true;
    $('session-error-box').hidden = false;
    show('view-session');
    $('session-retry').focus();
  }

  function toLogin() {
    generation += 1;
    inApp = false;
    cancelExit();
    $('login-reset').hidden = true;
    signedIn = false;
    perfil = '';
    if (dashboard.setPerfil) dashboard.setPerfil('');
    dashboard.reset();
    students.reset();
    mensalidades.reset();
    alunofull.reset();
    despesas.reset();
    setNav(false, false);
    $('tab-mensalidades').hidden = true;
    $('tab-alunofull').hidden = true;
    $('tab-despesas').hidden = true;
    revealTab('dashboard');
    route = { tab: 'dashboard' };
    $('user-line').textContent = '';
    const message = pendingMessage;
    pendingMessage = '';
    showLogin(message);
  }

  async function endSession(message) {
    pendingMessage = message;
    generation += 1;
    const signedOut = await auth.logout();
    if (!signedOut) pendingMessage = (pendingMessage ? pendingMessage + ' ' : '') + SIGNOUT_FAILED_MESSAGE;
    if (pendingMessage) toLogin();
  }

  async function loadSession() {
    const mine = ++generation;
    $('session-loading').hidden = false;
    $('session-error-box').hidden = true;
    show('view-session');
    let resp;
    try {
      resp = await api.call('sessao');
    } catch (e) {
      if (mine !== generation) return;
      showSessionError(e && e.name === 'TransportError' ? e.message : 'Não foi possível entrar. Tente novamente.');
      return;
    }
    if (mine !== generation) return;
    try {
      if (resp.ok) {
        const usuario = resp.data.usuario;
        perfil = usuario.perfil;
        if (dashboard.setPerfil) dashboard.setPerfil(perfil);
        $('user-line').textContent = usuario.nome + ' · ' + usuario.perfil;
        $('tab-mensalidades').hidden = !MENSALIDADES_PERFIS.includes(usuario.perfil);
        $('tab-alunofull').hidden = !ALUNOFULL_PERFIS.includes(usuario.perfil);
        $('tab-despesas').hidden = !MENSALIDADES_PERFIS.includes(usuario.perfil);
        show('view-app');
        inApp = true;
        const wanted = nav.current();
        if (wanted.tab !== 'dashboard') applyRoute(wanted);
        const result = await dashboard.load();
        if (mine === generation && !result.ok && AUTH_FAILURES[result.code]) await endSession(AUTH_FAILURES[result.code]);
        return;
      }
      const code = resp.error && resp.error.code;
      if (AUTH_FAILURES[code]) {
        await endSession(AUTH_FAILURES[code]);
        return;
      }
      showSessionError(resp.error.message, resp.correlationId);
    } catch (e) {
      // Resposta com formato inesperado: nunca deixar a tela presa em "Entrando…".
      if (mine === generation) showSessionError(UNEXPECTED_RESPONSE);
    }
  }

  function handleUser(user) {
    if (!user) {
      toLogin();
      return;
    }
    if (signedIn) return;
    signedIn = true;
    loadSession();
  }

  async function onLoginSubmit(e) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    $('login-submit').disabled = true;
    $('login-error').hidden = true;
    try {
      await auth.login($('login-email').value, $('login-password').value, $('login-remember').checked);
    } catch (err) {
      showLogin(err && err.name === 'AuthError' ? err.message : GENERIC_LOGIN_ERROR);
    } finally {
      busy = false;
      $('login-submit').disabled = false;
      $('login-password').value = '';
    }
  }

  async function onLogout() {
    pendingMessage = '';
    generation += 1;
    const signedOut = await auth.logout();
    if (!signedOut) pendingMessage = SIGNOUT_FAILED_MESSAGE;
    toLogin();
    nav.replace({ tab: 'dashboard' }); // a rota de quem saiu não fica para o próximo
  }

  /** Chamado pela autenticação logo antes de encerrar por inatividade. */
  function onIdle() {
    pendingMessage = IDLE_MESSAGE;
  }

  /** Chamado pela autenticação quando a saída por inatividade não foi confirmada pelo Firebase. */
  function onSignOutFailed() {
    pendingMessage = (pendingMessage ? pendingMessage + ' ' : '') + SIGNOUT_FAILED_MESSAGE;
    toLogin();
  }

  /** Chamado pelas telas de Alunos quando o servidor recusa a sessão. */
  function onAuthFailure(code) {
    if (signedIn && AUTH_FAILURES[code]) endSession(AUTH_FAILURES[code]);
  }

  /** Senha visível só quando a pessoa pede; o valor nunca sai do campo. */
  function setPasswordVisible(visible) {
    $('login-password').type = visible ? 'text' : 'password';
    $('login-show').textContent = visible ? 'Ocultar' : 'Mostrar';
    $('login-show').setAttribute('aria-pressed', String(visible));
  }

  /** Aviso de Caps Lock: só reage a eventos reais de teclado. */
  function checkCaps(e) {
    if (!e || typeof e.getModifierState !== 'function') return;
    $('login-caps').hidden = !e.getModifierState('CapsLock');
  }

  function openReset() {
    $('login-reset-email').value = $('login-email').value;
    $('login-reset-msg').textContent = '';
    $('login-reset-msg').hidden = true;
    $('login-reset').hidden = false;
    $('login-reset-email').focus();
  }

  function closeReset() {
    $('login-reset').hidden = true;
    $('login-email').focus();
  }

  async function sendReset() {
    $('login-reset-send').disabled = true;
    $('login-reset-msg').hidden = false;
    $('login-reset-msg').textContent = 'Enviando…';
    try {
      await auth.resetPassword($('login-reset-email').value);
      $('login-reset-msg').textContent = 'Se este e-mail estiver cadastrado, você receberá um link para criar uma nova senha. Confira também a caixa de spam.';
    } catch (e) {
      $('login-reset-msg').textContent = e && e.name === 'AuthError' ? e.message : 'Não foi possível enviar agora. Tente de novo.';
    } finally {
      $('login-reset-send').disabled = false;
    }
  }

  function canRegisterPayment() {
    return PAGAMENTO_PERFIS.includes(perfil);
  }

  async function openNewStudent() {
    showTab('students');
    await students.openCreate();
  }

  function start() {
    // Quem pediu "lembrar-me" pode ter sessão a restaurar: mostra o boot. Os demais veem o login na hora,
    // sem esperar o SDK do Firebase terminar de carregar.
    if (restoreSession) show('view-boot');
    else showLogin('');
    setNav(false, false);
    ACTIVITY_EVENTS.forEach((name) => doc.addEventListener(name, () => auth.touch()));
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden) auth.checkIdle(); });
    $('login-form').addEventListener('submit', onLoginSubmit);
    $('login-show').addEventListener('click', () => setPasswordVisible($('login-password').type !== 'text'));
    $('login-password').addEventListener('keydown', checkCaps);
    $('login-password').addEventListener('keyup', checkCaps);
    $('login-forgot').addEventListener('click', openReset);
    $('login-reset-cancel').addEventListener('click', closeReset);
    $('login-reset-send').addEventListener('click', sendReset);
    $('login-reset-email').addEventListener('keydown', (e) => {
      if (e && e.key === 'Enter') { if (e.preventDefault) e.preventDefault(); sendReset(); }
    });
    $('tab-dashboard').addEventListener('click', () => showTab('dashboard'));
    $('tab-students').addEventListener('click', () => showTab('students'));
    $('tab-mensalidades').addEventListener('click', () => showTab('mensalidades'));
    $('tab-alunofull').addEventListener('click', () => showTab('alunofull'));
    $('tab-despesas').addEventListener('click', () => showTab('despesas'));
    $('nav-toggle').addEventListener('click', () => setNav($('sidebar').getAttribute('data-open') !== 'true', true));
    $('sidebar-backdrop').addEventListener('click', () => setNav(false, true));
    doc.addEventListener('keydown', (e) => { if (e && e.key === 'Escape' && $('sidebar').getAttribute('data-open') === 'true') setNav(false, true); });
    $('logout').addEventListener('click', onLogout);
    $('session-logout').addEventListener('click', onLogout);
    $('session-retry').addEventListener('click', () => { loadSession(); });
    nav.onPop(onPop);
    doc.addEventListener('pointerdown', armGuard);
    auth.start(handleUser);
    if (typeof window !== 'undefined' && window.__gbBootOk) window.__gbBootOk(); // desarma a tela de erro de carregamento
  }

  return {
    start, onIdle, onSignOutFailed, onAuthFailure, openStudent, openMensalidade, openNewStudent, openPackageFor, studentRoute, monthRoute, viewRoute, expenseMonthRoute,
    canRegisterPayment, canRegisterPackage: () => ALUNOFULL_PERFIS.includes(perfil),
  };
}
