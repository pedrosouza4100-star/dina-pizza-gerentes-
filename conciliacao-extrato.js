// Conciliação bancária — leitura do extrato OFX e conferência com a agenda (02/12/2026).
// Tudo acontece NO NAVEGADOR: o extrato não é enviado ao servidor nem guardado (tem nome e CPF de cliente nos Pix).
// As regras de leitura (quais textos são venda de cada banco, entre empresas etc.) vêm do servidor (cncEntrar.extrato),
// que fica no repositório privado. Usado pelo conciliacao.html. Teste: projetos/conciliacao/testes/ (backend).
(function (raiz) {
  'use strict';

  function n2(v) { return Math.round((Number(v) || 0) * 100) / 100; }

  // valor do OFX: "1234.56", "1234,56", "1.234,56" ou "-37313.73"
  function numero(s) {
    s = String(s || '').trim().replace(/\s/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    const v = Number(s); return isFinite(v) ? v : 0;
  }
  function campo(bloco, tag) {
    const m = new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i').exec(bloco);
    return m ? m[1].trim() : '';
  }
  function dia(s) { s = String(s || ''); return /^\d{8}/.test(s) ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : ''; }

  // lê 1 arquivo OFX (com ou sem as tags fechadas)
  function lerOfx(texto, nomeArquivo) {
    texto = String(texto || '');
    if (!/<OFX>/i.test(texto) || !/<STMTTRN>/i.test(texto)) return { ok: false, arquivo: nomeArquivo || '', erro: 'Não parece um extrato OFX.' };
    const banco = String(Number(campo(texto, 'BANKID')) || campo(texto, 'BANKID') || campo(texto, 'FID'));
    const conta = campo(texto, 'ACCTID');
    const linhas = [];
    const re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi; let m;
    while ((m = re.exec(texto))) {
      const b = m[1], d = dia(campo(b, 'DTPOSTED')), v = numero(campo(b, 'TRNAMT'));
      if (!d) continue;
      linhas.push({ dia: d, valor: n2(v), memo: campo(b, 'MEMO') || campo(b, 'NAME') });
    }
    let ini = dia(campo(texto, 'DTSTART')), fim = dia(campo(texto, 'DTEND'));
    const ds = linhas.map(function (l) { return l.dia; }).sort();
    if (!ini && ds.length) ini = ds[0];
    if (!fim && ds.length) fim = ds[ds.length - 1];
    return { ok: true, arquivo: nomeArquivo || '', banco: banco, contaFim: conta.replace(/\D/g, '').slice(-4), ini: ini, fim: fim, linhas: linhas };
  }

  // classifica as linhas de todos os arquivos com as regras do servidor
  function classificar(arquivos, cfg) {
    const regras = (cfg.regras || []).map(function (r) { return { tipo: r.tipo, grupo: r.grupo || '', banco: r.banco || '', re: new RegExp(r.re, 'i') }; });
    arquivos.forEach(function (a) {
      if (!a.ok) return;
      a.bancoNome = (cfg.bancos || {})[a.banco] || ('Banco ' + a.banco);
      // conta do iFood no BTG: pelo CNPJ que aparece nos créditos de cartão
      let ifoodGrupo = '';
      a.linhas.forEach(function (l) { const c = /CNPJ:?\s*(32111808\d{6})/i.exec(l.memo); if (c && cfg.ifoodCnpj && cfg.ifoodCnpj[c[1]]) ifoodGrupo = cfg.ifoodCnpj[c[1]]; });
      a.ifoodGrupo = ifoodGrupo;
      a.linhas.forEach(function (l) {
        l.tipo = ''; l.grupo = '';
        for (let i = 0; i < regras.length; i++) {
          const r = regras[i];
          if (r.banco && r.banco !== a.banco) continue;
          if (r.tipo === 'venda' && !(l.valor > 0)) continue;
          if (!r.re.test(l.memo)) continue;
          l.tipo = r.tipo; l.grupo = r.grupo; break;
        }
        if (!l.tipo) l.tipo = l.valor < 0 ? 'saida' : 'outros';
        if (l.tipo === 'venda' && l.grupo === 'ifood') l.grupo = ifoodGrupo || 'ifood_sem_conta';
      });
    });
    return arquivos;
  }

  // resumo de cada arquivo (para a tela mostrar o que foi lido)
  function resumoArquivos(arquivos) {
    return arquivos.map(function (a) {
      if (!a.ok) return { arquivo: a.arquivo, ok: false, erro: a.erro };
      const t = { venda: 0, interna: 0, saida: 0, outros: 0, ignorar: 0 }, n = { venda: 0, interna: 0, saida: 0, outros: 0, ignorar: 0 };
      a.linhas.forEach(function (l) { t[l.tipo] = n2((t[l.tipo] || 0) + l.valor); n[l.tipo] = (n[l.tipo] || 0) + 1; });
      return { arquivo: a.arquivo, ok: true, banco: a.bancoNome, contaFim: a.contaFim, ini: a.ini, fim: a.fim, linhas: a.linhas.length, total: t, qtd: n,
        ifood: a.ifoodGrupo || '' };
    });
  }

  function somaDias(d, n) { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }

  // confere: agenda (cncAgenda, todas as lojas) × extratos classificados, no período [de, ate]
  function conferir(agenda, arquivos, cfg) {
    const de = agenda.de, ate = agenda.ate, grupos = {}, ordem = [];
    function grupo(id) {
      if (grupos[id]) return grupos[id];
      let g = null; (cfg.grupos || []).forEach(function (x) { if (x.id === id) g = x; });
      if (!g) g = id === 'ifood_sem_conta' ? { id: id, nome: 'iFood (conta do BTG não identificada)', banco: 'BTG', tolPct: 5, estimado: true }
        : { id: id, nome: 'Outros (' + id + ')', banco: '?', tolPct: 2 };
      ordem.push(id);
      return (grupos[id] = { id: id, nome: g.nome, banco: g.banco, tolPct: g.tolPct || 2, acumulado: !!g.acumulado, estimado: !!g.estimado, nota: g.nota || '', dias: {}, fimExtrato: '' });
    }
    (cfg.grupos || []).forEach(function (g) { grupo(g.id); });
    // até que dia cada banco tem extrato
    const fimBanco = {};
    arquivos.forEach(function (a) { if (a.ok && a.fim && (!fimBanco[a.bancoNome] || a.fim > fimBanco[a.bancoNome])) fimBanco[a.bancoNome] = a.fim; });
    (agenda.linhas || []).forEach(function (l) {
      if (l.previsto < de || l.previsto > ate) return;
      const g = grupo(l.conf || 'sem_grupo'), d = g.dias[l.previsto] || (g.dias[l.previsto] = { dia: l.previsto, esperado: 0, caiu: 0, qtdCaiu: 0 });
      d.esperado = n2(d.esperado + l.liquido);
    });
    arquivos.forEach(function (a) {
      if (!a.ok) return;
      a.linhas.forEach(function (l) {
        if (l.tipo !== 'venda' || l.dia < de || l.dia > ate) return;
        const g = grupo(l.grupo), d = g.dias[l.dia] || (g.dias[l.dia] = { dia: l.dia, esperado: 0, caiu: 0, qtdCaiu: 0 });
        d.caiu = n2(d.caiu + l.valor); d.qtdCaiu++;
        if (!g.fimExtrato || a.fim > g.fimExtrato) g.fimExtrato = a.fim;
      });
    });
    const saida = [];
    ordem.forEach(function (id) {
      const g = grupos[id];
      g.fimExtrato = g.fimExtrato || fimBanco[g.banco] || '';
      const dias = Object.keys(g.dias).sort().map(function (k) { return g.dias[k]; }).filter(function (d) { return d.esperado || d.caiu; });
      let acum = 0, totE = 0, totC = 0;
      const cont = { caiu: 0, diferenca: 0, pendente: 0, sem_previsao: 0, aguardando: 0, sem_extrato: 0 };
      dias.forEach(function (d) {
        d.dif = n2(d.caiu - d.esperado);
        const tol = Math.max(5, Math.abs(d.esperado) * g.tolPct / 100);
        if (!g.fimExtrato) d.sit = 'sem_extrato';
        else if (d.dia > g.fimExtrato) d.sit = 'aguardando';
        else if (!d.caiu) d.sit = 'pendente';
        else if (!d.esperado) d.sit = 'sem_previsao';
        else d.sit = Math.abs(d.dif) <= tol ? 'caiu' : 'diferenca';
        cont[d.sit]++;
        if (d.sit !== 'aguardando' && d.sit !== 'sem_extrato') { totE = n2(totE + d.esperado); totC = n2(totC + d.caiu); acum = n2(acum + d.dif); }
        d.acumulado = acum;
      });
      if (!dias.length) return;
      const difTot = n2(totC - totE), tolTot = Math.max(5, Math.abs(totE) * g.tolPct / 100);
      const sitTot = !g.fimExtrato ? 'sem_extrato' : (!totE && !totC) ? 'aguardando' : Math.abs(difTot) <= tolTot ? 'caiu' : 'diferenca';
      saida.push({ id: g.id, nome: g.nome, banco: g.banco, estimado: g.estimado, acumulado: g.acumulado, nota: g.nota, fimExtrato: g.fimExtrato,
        esperado: totE, caiu: totC, dif: difTot, sit: sitTot, cont: cont, dias: dias });
    });
    // entradas que não são venda nem entre empresas (para alguém olhar), juntas pelo texto sem números
    const outros = {}, internas = {}, saidas = {};
    arquivos.forEach(function (a) {
      if (!a.ok) return;
      a.linhas.forEach(function (l) {
        if (l.dia < de || l.dia > ate) return;
        if (l.tipo === 'outros') { const k = a.bancoNome + '|' + l.memo.replace(/\d/g, '').replace(/\s+/g, ' ').trim().slice(0, 48); const o = outros[k] || (outros[k] = { banco: a.bancoNome, texto: k.split('|')[1], qtd: 0, valor: 0 }); o.qtd++; o.valor = n2(o.valor + l.valor); }
        if (l.tipo === 'interna') { const x = internas[a.bancoNome] || (internas[a.bancoNome] = { banco: a.bancoNome, entrou: 0, saiu: 0 }); if (l.valor > 0) x.entrou = n2(x.entrou + l.valor); else x.saiu = n2(x.saiu + l.valor); }
        if (l.tipo === 'saida') { const s = saidas[a.bancoNome] || (saidas[a.bancoNome] = { banco: a.bancoNome, qtd: 0, valor: 0 }); s.qtd++; s.valor = n2(s.valor + l.valor); }
      });
    });
    return { de: de, ate: ate, grupos: saida,
      outros: Object.keys(outros).map(function (k) { return outros[k]; }).sort(function (a, b) { return b.valor - a.valor; }),
      internas: Object.keys(internas).map(function (k) { return internas[k]; }),
      saidas: Object.keys(saidas).map(function (k) { return saidas[k]; }) };
  }

  // período coberto pelos extratos (para sugerir o mesmo período na agenda; a agenda vai até 31 dias)
  function periodo(arquivos) {
    let ini = '', fim = '';
    arquivos.forEach(function (a) { if (!a.ok) return; if (a.ini && (!ini || a.ini < ini)) ini = a.ini; if (a.fim && (!fim || a.fim > fim)) fim = a.fim; });
    if (ini && fim && somaDias(ini, 30) < fim) fim = somaDias(ini, 30);
    return { de: ini, ate: fim };
  }

  const CNCX = { lerOfx: lerOfx, classificar: classificar, resumoArquivos: resumoArquivos, conferir: conferir, periodo: periodo, numero: numero };
  if (typeof module !== 'undefined' && module.exports) module.exports = CNCX; else raiz.CNCX = CNCX;
})(typeof window !== 'undefined' ? window : this);
