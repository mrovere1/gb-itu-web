// Rotas na URL (#/…), para o botão voltar do celular funcionar. Só vão para a URL a tela, o ID do aluno e o mês:
// nunca nome, CPF, telefone ou texto de busca.

const SLUGS = Object.freeze({ dashboard: 'inicio', students: 'alunos', mensalidades: 'mensalidades', alunofull: 'financeiro', despesas: 'despesas' });
const TABS = Object.fromEntries(Object.entries(SLUGS).map(([tab, slug]) => [slug, tab]));
const STUDENT_ID = /^ALU-[A-Za-z0-9-]{1,60}$/;
const VIEWS = Object.freeze({ families: 'familias', list: 'lista', grid: 'quadro' });
const VIEW_NAMES = Object.fromEntries(Object.entries(VIEWS).map(([v, s]) => [s, v]));
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseRoute(hash) {
  const m = /^#\/([a-z]+)(?:\/([^/?]+))?(?:\?([mv])=([^&]*))?$/.exec(String(hash || ''));
  const tab = m && Object.prototype.hasOwnProperty.call(TABS, m[1]) ? TABS[m[1]] : '';
  if (!tab) return { tab: 'dashboard' };
  const route = { tab };
  if (tab === 'students' && m[2] && STUDENT_ID.test(m[2])) route.id = m[2];
  if ((tab === 'mensalidades' || tab === 'despesas') && m[3] === 'm' && MONTH.test(m[4])) route.comp = m[4];
  if (tab === 'alunofull' && m[3] === 'v' && Object.prototype.hasOwnProperty.call(VIEW_NAMES, m[4])) route.view = VIEW_NAMES[m[4]];
  return route;
}

export function formatRoute(route) {
  const base = '#/' + (SLUGS[route.tab] || SLUGS.dashboard);
  if (route.tab === 'students' && route.id && STUDENT_ID.test(route.id)) return base + '/' + route.id;
  if ((route.tab === 'mensalidades' || route.tab === 'despesas') && route.comp && MONTH.test(route.comp)) return base + '?m=' + route.comp;
  if (route.tab === 'alunofull' && VIEWS[route.view]) return base + '?v=' + VIEWS[route.view];
  return base;
}

// state.gb: 'screen' em toda tela do app; 'exit' na entrada-guarda abaixo da primeira (voltar até ela = tentar sair).
const SCREEN = Object.freeze({ gb: 'screen' });

export function createNav(win) {
  const restore = (route) => win.history.pushState(SCREEN, '', formatRoute(route));
  return {
    current: () => parseRoute(win.location.hash),
    push(route) { if (win.location.hash !== formatRoute(route)) restore(route); },
    restore,
    replace(route) { win.history.replaceState(win.history.state, '', formatRoute(route)); },
    guard(route) {
      const state = win.history.state;
      if (state && state.gb) return;
      win.history.replaceState({ gb: 'exit' }, '', formatRoute(route));
      restore(route);
    },
    onPop(fn) {
      win.addEventListener('popstate', () => {
        const h = win.location.hash;
        if (h && !h.startsWith('#/')) return; // âncora da própria página (ex.: "pular para o conteúdo")
        const state = win.history.state;
        fn({ atExit: !!state && state.gb === 'exit' });
      });
    },
  };
}
