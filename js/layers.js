// O que o "voltar" do navegador fecha antes de trocar de tela. Cada camada: [id] fecha com Escape; [id, botão] fecha pelo botão.

export function createLayers(doc, pressEscape, list) {
  const visible = (el) => (el.closest ? !el.hidden && !el.closest('[hidden]') : !el.hidden);
  return {
    closeTop() {
      const layer = list.find(([id]) => visible(doc.getElementById(id)));
      if (!layer) return false;
      if (layer[1]) doc.getElementById(layer[1]).click();
      else pressEscape();
      return true;
    },
  };
}
