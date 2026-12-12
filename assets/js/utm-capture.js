/* Atribuição de campanha (UTMs e IDs de clique) para o payload do CRM.
   Grava os parâmetros da URL de chegada no localStorage, para que continuem
   disponíveis se a pessoa navegar para outra página antes de enviar o formulário.
   - ultimo: última chegada com parâmetros (é o que vai em `atribuicao`).
   - primeiro: primeira chegada com parâmetros, nunca sobrescrita enquanto válida.
   Só guarda parâmetros de campanha e a página de entrada; nenhum dado do formulário.
   Expira em 90 dias. */
(function () {
  'use strict';
  var KEY = 'fvg-atribuicao-v1';
  var VALIDADE = 90 * 24 * 60 * 60 * 1000;
  var CHAVES = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'wbraid', 'gbraid', 'msclkid', 'ttclid', 'oppref'];

  function lerUrl(search) {
    var saida = {};
    try {
      var parametros = new URLSearchParams(search || '');
      CHAVES.forEach(function (chave) {
        var valor = parametros.get(chave);
        if (valor && valor.trim()) saida[chave] = valor.trim().slice(0, 256);
      });
    } catch (e) {}
    return saida;
  }
  function vazio(obj) { return !obj || !Object.keys(obj).length; }
  function toque(params) {
    var t = {};
    CHAVES.forEach(function (chave) { if (params[chave]) t[chave] = params[chave]; });
    t.landing_page = (location.pathname || '/').slice(0, 160);
    t.capturado_em = Date.now();
    return t;
  }
  function valido(t) {
    return t && typeof t === 'object' && Number.isFinite(t.capturado_em) && Date.now() - t.capturado_em <= VALIDADE;
  }
  function ler() {
    try {
      var salvo = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!salvo || typeof salvo !== 'object') return {};
      return { primeiro: valido(salvo.primeiro) ? salvo.primeiro : null, ultimo: valido(salvo.ultimo) ? salvo.ultimo : null };
    } catch (e) { return {}; }
  }
  function gravar(estado) {
    try { localStorage.setItem(KEY, JSON.stringify(estado)); } catch (e) {}
  }
  function limpar(t) {
    if (!t) return {};
    var saida = {};
    CHAVES.concat(['landing_page']).forEach(function (chave) {
      if (typeof t[chave] === 'string' && t[chave]) saida[chave] = t[chave];
    });
    if (Number.isFinite(t.capturado_em)) saida.capturado_em = new Date(t.capturado_em).toISOString();
    return saida;
  }

  var daUrl = lerUrl(location.search);
  var estado = ler();
  if (!vazio(daUrl)) {
    var atual = toque(daUrl);
    estado = { primeiro: estado.primeiro || atual, ultimo: atual };
    gravar(estado);
  }

  window.FVGAtribuicao = {
    chaves: CHAVES.slice(),
    /* Último toque: parâmetros da URL atual têm prioridade sobre o que foi salvo. */
    get: function () {
      var url = lerUrl(location.search);
      return vazio(url) ? limpar(ler().ultimo) : limpar(toque(url));
    },
    primeiro: function () { return limpar(ler().primeiro); }
  };
})();
