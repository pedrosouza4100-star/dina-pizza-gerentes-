/* Acesso (19/12/2026): manda junto, em toda chamada ao servidor do placar, a senha (embaralhada) de quem está na tela.
   Fica antes dos outros scripts da página. Não muda nada do que a tela faz; só acrescenta o campo `cred`.
   O servidor confere no "portão de segurança" (segPortao no Codigo.gs). Nenhuma senha fica escrita aqui. */
(function () {
  if (window.DINA_ACESSO) return; window.DINA_ACESSO = 1;
  var SERV = '/macros/s/AKfycby-MpaSNNJ_hb4Vw6X139dBGR_PmBFD8gXJwSfxgbuis9ulOEuN6Rcdg4_D6BbBwuFc/exec';
  function ls(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function ss(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function cred(unidade) {
    var logada = ls('dina_unidade_logada'), lista = [unidade ? ls('dina_senha_' + unidade) : '', logada ? ls('dina_senha_' + logada) : '',
      ss('dina_teste_admin'), ss('dina_adm_hash'), ls('dina_gestao_hash'), ss('dina_gestao_hash'), ls('dina_agenda_hash'), ls('dina_nutri_hash'),
      ls('vg_chave'), ls('pv_chave'), ss('esc_painel')], usa = [];
    lista.forEach(function (h) { if (/^-?\d{1,12}$/.test(h) && usa.indexOf(h) < 0 && usa.length < 4) usa.push(h); });
    return usa.join(',');
  }
  function nosso(u) { return String(u || '').indexOf(SERV) >= 0; }
  function comCred(u) {
    try {
      var x = new URL(u, location.href), c;
      if (x.searchParams.get('cred')) return u;
      c = cred(x.searchParams.get('unidade') || '');
      var tk = new URLSearchParams(location.search).get('t'), pag = location.pathname;
      if (/equipe-hortifruti/.test(pag) && tk && !x.searchParams.get('tk')) x.searchParams.set('tk', tk);
      if (c) x.searchParams.set('cred', c);
      return x.toString();
    } catch (e) { return u; }
  }
  var fetch0 = window.fetch && window.fetch.bind(window);
  if (fetch0) window.fetch = function (url, opt) {
    try {
      if (typeof url === 'string' && nosso(url)) {
        if (opt && String(opt.method || '').toUpperCase() === 'POST' && typeof opt.body === 'string') {
          var d = JSON.parse(opt.body);
          if (d && typeof d === 'object' && !d.cred) { var c = cred(d.unidade || d.gerente || ''); if (c) { d.cred = c; opt = Object.assign({}, opt, { body: JSON.stringify(d) }); } }
        } else url = comCred(url);
      }
    } catch (e) {}
    return fetch0(url, opt);
  };
  ['appendChild', 'insertBefore'].forEach(function (nome) {
    var orig = Node.prototype[nome];
    Node.prototype[nome] = function (el, ref) {
      try { if (el && el.tagName === 'SCRIPT' && nosso(el.src)) { var n = comCred(el.src); if (n !== el.src) el.src = n; } } catch (e) {}
      return nome === 'appendChild' ? orig.call(this, el) : orig.call(this, el, ref);
    };
  });
})();
