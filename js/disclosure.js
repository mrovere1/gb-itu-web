// Blocos recolhíveis no celular: o botão alterna data-open nos blocos que controla. No computador o CSS mostra tudo.

export function wireDisclosure(doc, pairs) {
  pairs.forEach(([buttonId, boxIds]) => {
    const button = doc.getElementById(buttonId);
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      button.setAttribute('aria-expanded', String(open));
      boxIds.forEach((id) => doc.getElementById(id).setAttribute('data-open', String(open)));
    });
  });
}
