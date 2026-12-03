// Rotas na URL (#/…), para o botão voltar do celular funcionar. Só vão para a URL a tela, o ID do aluno e o mês:
// nunca nome, CPF, telefone ou texto de busca.

const SLUGS = Object.freeze({ dashboard: 'inicio', students: 'alunos', mensalidades: 'mensalidades', alunofull: 'financeiro' });
const TABS = Object.fromEntries(Object.entries(SLUGS).map(([tab, slug]) => [slug, tab]));
const STUDENT_ID = /^ALU-[A-Za-z0-9-]{1,60}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseRoute(hash) {
  const m = /^#\/([a-z]+)(?:\/([^/?]+))?(?:\?m=([^&]*))?$/.exec(String(hash || ''));
  const tab = m && Object.prototype.hasOwnProperty.call(TABS, m[1]) ? TABS[m[1]] : '';
  if (!tab) return { tab: 'dashboard' };
  const route = { tab };
  if (tab === 'students' && m[2] && STUDENT_ID.test(m[2])) route.id = m[2];
  if (tab === 'mensalidades' && m[3] && MONTH.test(m[3])) route.comp = m[3];
  return route;
}

export function formatRoute(route) {
  const base = '#/' + (SLUGS[route.tab] || SLUGS.dashboard);
  if (route.tab === 'students' && route.id && STUDENT_ID.test(route.id)) return base + '/' + route.id;
  if (route.tab === 'mensalidades' && route.comp && MONTH.test(route.comp)) return base + '?m=' + route.comp;
  return base;
}

export function createNav(win) {
  return {
    current: () => parseRoute(win.location.hash),
    push(route) { const h = formatRoute(route); if (win.location.hash !== h) win.history.pushState(null, '', h); },
    replace(route) { win.history.replaceState(null, '', formatRoute(route)); },
    onPop(fn) {
      win.addEventListener('popstate', () => {
        const h = win.location.hash;
        if (h && !h.startsWith('#/')) return; // âncora da própria página (ex.: "pular para o conteúdo")
        fn();
      });
    },
  };
}
