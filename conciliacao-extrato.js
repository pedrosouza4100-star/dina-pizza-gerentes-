// Conciliação bancária — leitura do extrato OFX e conferência com a agenda (02/12/2026).
// Tudo acontece NO NAVEGADOR: o extrato não é enviado ao servidor nem guardado (tem nome e CPF de cliente nos Pix).
// As regras de leitura (quais textos são venda de cada banco, entre empresas etc.) vêm do servidor (cncEntrar.extrato),
// que fica no repositório privado. Usado pelo conciliacao.html. Teste: projetos/conciliacao/testes/ (backend).
// 04/12/2026: lê também o relatório de conciliação do iFood (.xlsx, um por perfil e mês) com um leitor de .xlsx próprio
// (sem biblioteca de fora) e confere o iFood conta por conta do BTG, juntando as entradas da quarta até a terça seguinte.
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
    // 10/12: o banco escreve no DTEND a data final do filtro (ex.: 31/12 num extrato baixado em 09/12); vale o último lançamento
    const fimDeclarado = fim; if (ds.length && fim > ds[ds.length - 1]) fim = ds[ds.length - 1];
    return { ok: true, arquivo: nomeArquivo || '', banco: banco, contaFim: conta.replace(/\D/g, '').slice(-4), ini: ini, fim: fim, fimDeclarado: fimDeclarado, linhas: linhas };
  }

  // ── leitor de .xlsx (zip + XML), só o necessário para o relatório do iFood ──
  async function inflar(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
  }
  function zipEntradas(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('não é xlsx');
    const n = dv.getUint16(e + 10, true), out = {}; let p = dv.getUint32(e + 16, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      out[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl))] = { met: dv.getUint16(p + 10, true), csz: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) };
      p += 46 + nl + xl + cl;
    }
    return { dv: dv, u8: u8, ent: out };
  }
  async function zipTexto(z, nome) {
    const e = z.ent[nome]; if (!e) return '';
    const ini = e.off + 30 + z.dv.getUint16(e.off + 26, true) + z.dv.getUint16(e.off + 28, true), dados = z.u8.subarray(ini, ini + e.csz);
    const raw = e.met === 0 ? dados : e.met === 8 ? await inflar(dados) : null;
    if (!raw) throw new Error('compressão desconhecida');
    return new TextDecoder('utf-8').decode(raw);
  }
  function xmlTxt(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); }).replace(/&amp;/g, '&');
  }
  function textos(x) { return (x.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map(function (t) { return xmlTxt(t.replace(/^<t(?:\s[^>]*)?>/, '').replace(/<\/t>$/, '')); }).join(''); }
  function colNum(r) { let n = 0; const l = /^[A-Z]+/.exec(r || ''); if (!l) return -1; for (let i = 0; i < l[0].length; i++) n = n * 26 + l[0].charCodeAt(i) - 64; return n - 1; }
  // devolve as linhas da 1ª planilha como listas de valores
  async function lerXlsx(buffer) {
    const z = zipEntradas(new Uint8Array(buffer));
    const ss = (await zipTexto(z, 'xl/sharedStrings.xml')).match(/<si>[\s\S]*?<\/si>/g) || [];
    const comp = ss.map(textos);
    const folha = Object.keys(z.ent).filter(function (k) { return /^xl\/worksheets\/[^/]+\.xml$/.test(k); }).sort()[0];
    if (!folha) throw new Error('sem planilha');
    const xml = await zipTexto(z, folha), linhas = [];
    (xml.match(/<row\b[\s\S]*?<\/row>/g) || []).forEach(function (row) {
      const l = []; let seq = 0; const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let m;
      while ((m = re.exec(row))) {
        const at = m[1], ref = /\br="([A-Z]+\d+)"/.exec(at), t = (/\bt="([^"]+)"/.exec(at) || [])[1] || 'n', corpo = m[2] || '';
        const col = ref ? colNum(ref[1]) : seq; seq = col + 1;
        const v = (/<v>([\s\S]*?)<\/v>/.exec(corpo) || [])[1];
        let val = '';
        if (t === 's') val = comp[+v] != null ? comp[+v] : '';
        else if (t === 'inlineStr') val = textos(corpo);
        else if (t === 'str' || t === 'e') val = xmlTxt(v || '');
        else if (t === 'b') val = v === '1';
        else val = v == null || v === '' ? '' : Number(v);
        l[col] = val;
      }
      for (let i = 0; i < l.length; i++) if (l[i] === undefined) l[i] = '';
      linhas.push(l);
    });
    return linhas;
  }

  // ── relatório de conciliação do iFood (portal do parceiro: um arquivo por perfil e mês) ──
  function diaLocal(v) { // data e hora do iFood (UTC, com Z) → dia em Brasília (UTC−3)
    const s = String(v || ''); if (/T.*Z$/.test(s)) { const t = Date.parse(s); if (!isNaN(t)) return new Date(t - 3 * 3600000).toISOString().slice(0, 10); } return diaIfood(v);
  }
  function diaIfood(v) {
    if (typeof v === 'number' && v > 20000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); return d.toISOString().slice(0, 10); }
    const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
  }
  function compIfood(tipo, desc) {
    if (tipo === 'Entrada Financeira') return 'entradas';
    if (/^Comiss/i.test(desc)) return 'comissao';
    if (/Taxa de transa/i.test(desc)) return 'transacao';
    if (/entrega/i.test(desc)) return 'entrega';
    if (/an[uú]ncio/i.test(desc)) return 'anuncios';
    if (/Taxa de servi/i.test(desc)) return 'taxaServico';
    if (/custeada pel[oa] (iFood|Ind[uú]stria)/i.test(desc)) return 'promocoes';
    return 'outros';
  }
  function lerIfood(linhas, nomeArquivo, cfg) {
    const H = (linhas[0] || []).map(function (x) { return String(x || '').trim(); }), c = function (n) { return H.indexOf(n); };
    const need = ['loja_id_curto', 'data_repasse_esperada', 'valor', 'impacto_no_repasse', 'tipo_lancamento', 'descricao_lancamento'];
    if (need.some(function (n) { return c(n) < 0; })) return { ok: false, arquivo: nomeArquivo || '', erro: 'esta planilha não é o relatório de conciliação do iFood.' };
    const perfis = (cfg && cfg.perfis) || {}, contas = (cfg && cfg.contas) || {}, rep = {};
    // 03/12: resumo do mês inteiro (painel do iFood): tudo do relatório, sem olhar a data do repasse
    const res = { vendas: 0, base11: 0, entradas: 0, comissao: 0, transacao: 0, entrega: 0, anuncios: 0, taxaServico: 0, promocoes: 0, conveniencia: 0, outros: 0, promoLoja: 0, promoDeliv: 0, naEntrega: 0, repasse: 0, pctComissao: {} };
    let perfil = '', comp = '', n = 0, ultimaVenda = '';
    const pedV = {}, pedC = {}, baseP = {}, base11P = {}, PP = {}; // PP: soma por pedido (página das lojas com entrega do iFood) // 09/12: base da comissão por pedido (cancelado inteiro = zero; nunca negativa)
    // 04/12: pedidos com venda e pedidos cancelados inteiros (entrega própria = R$ por pedido entregue)
    for (let i = 1; i < linhas.length; i++) {
      const l = linhas[i]; if (!l || !l.length) continue;
      const p = String(l[c('loja_id_curto')] === '' ? '' : l[c('loja_id_curto')]).replace(/\.0+$/, '');
      if (p) perfil = perfil || p;
      if (c('competencia') >= 0 && l[c('competencia')]) comp = comp || String(l[c('competencia')]);
      const imp = String(l[c('impacto_no_repasse')]).toUpperCase();
      if (c('pedido_associado_ifood') >= 0 && c('fato_gerador') >= 0 && l[c('pedido_associado_ifood')]) { const fg = String(l[c('fato_gerador')]), pd = String(l[c('pedido_associado_ifood')]); if (/^Venda/i.test(fg)) pedV[pd] = 1; else if (/^Cancelamento Total/i.test(fg)) pedC[pd] = 1; }
      { const tp = String(l[c('tipo_lancamento')]), ds = String(l[c('descricao_lancamento')]), vv = numero(l[c('valor')]);
        const pdq = c('pedido_associado_ifood') >= 0 ? String(l[c('pedido_associado_ifood')] || '') : '';
        if (pdq) { const q = PP[pdq] || (PP[pdq] = { com: 0, flex: 0, tr: 0, ent: 0, din: 0, serv: 0, conv: 0, pI: 0, pL: 0, pLD: 0 });
          if (ds === 'Comissão do iFood') q.com -= vv; else if (/valor flex/i.test(ds)) q.flex -= vv; else if (/Taxa de transa/i.test(ds)) q.tr -= vv; else if (/Taxa entrega iFood|Solicitação de entrega/i.test(ds)) q.ent -= vv;
          else if (tp === 'Entrada Financeira') q.din += vv; else if (/Taxa de servi/i.test(ds)) q.serv -= vv; else if (/conveni/i.test(ds)) q.conv -= vv; else if (/custeada pel[oa] (iFood|Ind[uú]stria)/i.test(ds)) q.pI += vv;
          else if (/^Promoção custeada pela loja no delivery/i.test(ds)) q.pLD -= vv; else if (/^Promoção custeada pela loja/i.test(ds)) q.pL -= vv; }
        // 09/12 (revisão): a base da comissão é o valor do pedido depois do cupom da loja e antes do cupom do iFood. O sinal vem do valor da comissão:
        // comissão cobrada (valor negativo) = venda, soma a base; comissão devolvida (valor positivo, cancelamento total ou parcial) = tira a base (o parcial já vem com a base negativa)
        if (ds === 'Comissão do iFood') { const cn = vv > 0 ? -1 : 1, bc = c('base_calculo') >= 0 ? Math.abs(numero(l[c('base_calculo')])) * cn : 0, pc = c('percentual_taxa') >= 0 ? String(Math.round(numero(l[c('percentual_taxa')]) * 1000) / 10) : '';
          const pdk = c('pedido_associado_ifood') >= 0 && l[c('pedido_associado_ifood')] ? String(l[c('pedido_associado_ifood')]) : '_' + i;
          baseP[pdk] = n2((baseP[pdk] || 0) + bc); if (pc === '11') base11P[pdk] = n2((base11P[pdk] || 0) + bc); if (pc && cn > 0) res.pctComissao[pc] = (res.pctComissao[pc] || 0) + 1; }
        if (imp === 'SIM') { let kk = compIfood(tp, ds); if (kk === 'outros' && /conveni/i.test(ds)) kk = 'conveniencia'; res[kk] = n2(res[kk] + vv); res.repasse = n2(res.repasse + vv); }
        else if (/^Promoção custeada pela loja no delivery/i.test(ds)) res.promoDeliv = n2(res.promoDeliv - vv);
        else if (/^Promoção custeada pela loja/i.test(ds)) res.promoLoja = n2(res.promoLoja - vv);
        else if (tp === 'Entrada Financeira') res.naEntrega = n2(res.naEntrega + vv); }
      // 09/12: até que dia de venda o relatório vai (hora de Brasília) e até que dia de venda cada repasse junta (data_apuracao_fim)
      if (c('data_criacao_pedido_associado') >= 0) { const dc = diaLocal(l[c('data_criacao_pedido_associado')]); if (dc && dc > ultimaVenda) ultimaVenda = dc; }
      const d = diaIfood(l[c('data_repasse_esperada')]); if (!d) continue;
      const fimAp = c('data_apuracao_fim') >= 0 ? diaIfood(l[c('data_apuracao_fim')]) : '';
      if (fimAp) { const r1 = rep[d] || (rep[d] = { dia: d, valor: 0, comps: {}, naEntrega: 0 }); if (!r1.fim || fimAp > r1.fim) r1.fim = fimAp; }
      // 03/12: pago na entrega (dinheiro ou máquina da loja) = entrada com impacto NÃO: vai direto para a loja, não entra no repasse
      if (imp !== 'SIM') { if (String(l[c('tipo_lancamento')]) === 'Entrada Financeira') { const r0 = rep[d] || (rep[d] = { dia: d, valor: 0, comps: {}, naEntrega: 0 }); r0.naEntrega = n2((r0.naEntrega || 0) + numero(l[c('valor')])); } continue; }
      const v = numero(l[c('valor')]), k = compIfood(String(l[c('tipo_lancamento')]), String(l[c('descricao_lancamento')]));
      const r = rep[d] || (rep[d] = { dia: d, valor: 0, comps: {}, naEntrega: 0 });
      r.valor = n2(r.valor + v); r.comps[k] = n2((r.comps[k] || 0) + v); n++;
    }
    if (!perfil) return { ok: false, arquivo: nomeArquivo || '', erro: 'não achei o número do perfil do iFood nesse relatório.' };
    res.pedidos = Object.keys(pedV).filter(function (pd) { return !pedC[pd]; }).length;
    Object.keys(baseP).forEach(function (pd) { if (pedC[pd]) return; res.vendas = n2(res.vendas + Math.max(0, baseP[pd])); res.base11 = n2(res.base11 + Math.max(0, base11P[pd] || 0)); });
    // 09/12: pedidos entregues (com venda, sem cancelamento total), somados pedido a pedido; entrega paga pelo cliente = entrada − taxa de serviço − parcelamento + cupom do iFood − base
    const pp = { n: 0, base: 0, com: 0, flex: 0, tr: 0, ent: 0, cli: 0, pL: 0, pI: 0, pLD: 0, gratis: 0 };
    Object.keys(pedV).forEach(function (pd) { if (pedC[pd] || !PP[pd]) return; const q = PP[pd], b = Math.max(0, baseP[pd] || 0), cli = n2(q.din - q.serv - q.conv + q.pI - b);
      pp.n++; pp.base += b; pp.com += q.com; pp.flex += q.flex; pp.tr += q.tr; pp.ent += q.ent; pp.cli += cli; pp.pL += q.pL; pp.pI += q.pI; pp.pLD += q.pLD; if (cli <= 0.05 && q.ent > 0.05) pp.gratis++; }); // entrega grátis paga pela loja: o cliente não pagou e o iFood cobrou a entrega
    Object.keys(pp).forEach(function (k) { pp[k] = n2(pp[k]); }); res.porPedido = pp;
    const pf = perfis[perfil] || {}, ct = contas[pf.conta] || {};
    return { ok: true, tipo: 'ifood', arquivo: nomeArquivo || '', perfil: perfil, ultimaVenda: ultimaVenda, loja: pf.loja || '', conta: pf.conta || '', contaNome: ct.nome || '',
      competencia: comp, repasses: rep, lancamentos: n, resumo: res, aviso: pf.conta ? '' : 'perfil ' + perfil + ' não está na lista de perfis' };
  }

  // ── relatório de anúncios do iFood (Portal do Parceiro › Anúncios › desempenho; aba Resumo) ──
  function moeda(v) { if (typeof v === 'number') return v; const s = String(v || '').replace(/[^\d,.-]/g, ''); return numero(s); }
  function diaBR(s) { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(s || '')); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; }
  function lerAds(linhas, nomeArquivo) {
    let h = -1; for (let i = 0; i < Math.min(linhas.length, 5); i++) if ((linhas[i] || []).some(function (x) { return String(x).trim() === 'Total investido'; })) { h = i; break; }
    if (h < 0) return { ok: false, arquivo: nomeArquivo || '', erro: 'esta planilha não é o relatório de conciliação do iFood nem o de anúncios.' };
    const H = linhas[h].map(function (x) { return String(x || '').trim(); }), c = function (n) { return H.indexOf(n); };
    let geral = null, sec = null, de = '', ate = '';
    for (let i = h + 1; i < linhas.length; i++) { const l = linhas[i] || [], a = String(l[0] || '').trim(), d = diaBR(a);
      if (d) { if (!de || d < de) de = d; if (!ate || d > ate) ate = d; } if (a === 'Geral') geral = l; if (/^M[ée]trica secund/i.test(a)) sec = l; }
    // o ROAS e o custo por pedido são os que o próprio iFood informa (linha "Métrica secundária"); só sem ela é que se calcula
    const txtSec = sec ? sec.map(function (x) { return String(x || ''); }).join(' | ') : '';
    const mR = /ROAS\s*([\d.,]+)\s*X/i.exec(txtSec), mC = /Custo por pedido:\s*R\$\s*([\d.,]+)/i.exec(txtSec.replace(/\u00a0/g, ' '));
    if (!geral || c('Total investido') < 0) return { ok: false, arquivo: nomeArquivo || '', erro: 'não achei a linha "Geral" no relatório de anúncios.' };
    const inv = moeda(geral[c('Total investido')]), vend = c('Vendas via Anúncios') >= 0 ? moeda(geral[c('Vendas via Anúncios')]) : 0;
    const ped = c('Pedidos via anuncios') >= 0 ? Number(geral[c('Pedidos via anuncios')]) || 0 : 0, nov = c('Novos clientes') >= 0 ? Number(geral[c('Novos clientes')]) || 0 : 0;
    return { ok: true, tipo: 'ads', arquivo: nomeArquivo || '', investido: n2(inv), vendas: n2(vend), pedidos: ped, novos: nov, de: de, ate: ate,
      roas: mR ? numero(mR[1]) : inv > 0 ? Math.round(vend / inv * 10) / 10 : 0, roasDoIfood: !!mR, custoPedido: mC ? numero(mC[1]) : ped > 0 ? n2(inv / ped) : 0, mes: de.slice(0, 7) };
  }

  // ── painel do iFood: custo, investimento, anúncios e ranking (só com os relatórios carregados) ──
  // limites combinados com o Robson (03/12): investimento (anúncios + promoção paga pela loja) ÷ vendas: verde até 5%, amarelo até 8%, vermelho até 11%, acima = acima do limite
  function corInvest(p) { return p <= 5 ? 'verde' : p <= 8 ? 'amarelo' : p <= 11 ? 'vermelho' : 'acima'; }
  // 09/12 (Robson): relatório "Sua negociação detalhada Cielo" (Minha Conta Cielo › negociação de recebíveis = antecipações), .csv
  // Cada antecipação ("Identificação na Cielo") entra no Sicredi como UM Pix da CIELO S.A com exatamente o valor líquido (conferido em out e nov/2026)
  // 15/12 (Robson): "Recebíveis Detalhado - Lançamentos" da Cielo (.csv): as linhas "Valor cedido em negociação" dizem, por data de pagamento,
  // quanto do crédito já foi antecipado (e em qual negociação). Um arquivo só por mês, no lugar de um relatório por antecipação.
  function lerRecebiveis(texto, nomeArquivo) {
    const L = String(texto || '').split(/\r?\n/), hi = L.findIndex(function (l) { return /^Data de pagamento;/.test(l) && /Tipo de lan/.test(l); });
    if (hi < 0) return { ok: false, arquivo: nomeArquivo || '', erro: 'este .csv não é o relatório de recebíveis da Cielo.' };
    const H = L[hi].split(';'), col = function (re) { return H.findIndex(function (h) { return re.test(h); }); };
    const iPg = col(/^Data de pagamento$/), iTipo = col(/^Tipo de lan/), iLiq = col(/^Valor l.quido$/), iDn = col(/^Data da negocia/), iId = col(/^Identifica..o da negocia..o$/);
    const iso = function (s) { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(s || '').trim()); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
    const num = function (s) { return Number(String(s || '').trim().replace(/\./g, '').replace(',', '.')) || 0; };
    const N = {}; let de = '', ate = '', total = 0;
    for (let i = hi + 1; i < L.length; i++) { const x = L[i].split(';'); if (x.length < 10) continue; const pg = iso(x[iPg]); if (!pg) continue;
      if (!de || pg < de) de = pg; if (!ate || pg > ate) ate = pg;
      if (!/cedido em negocia/i.test(x[iTipo] || '')) continue;
      const v = Math.abs(num(x[iLiq])), id = String(x[iId] || '').trim() || '?', n = N[id] || (N[id] = { id: id, dataNeg: iso(x[iDn]), porData: {}, cedido: 0 });
      n.porData[pg] = n2((n.porData[pg] || 0) + v); n.cedido = n2(n.cedido + v); total = n2(total + v); }
    return { ok: true, tipo: 'receb', arquivo: nomeArquivo || '', de: de, ate: ate, cedidos: Object.keys(N).map(function (k) { return N[k]; }), total: total };
  }
  // crédito antecipado por negociação: relatório de negociação (com o dia em que entrou) + recebíveis (cedido por data de pagamento); mesma negociação e data = vale o maior
  function negsCredito(arquivos) {
    const L = antecipacoes(arquivos).lista.map(function (n) { return { id: n.id, dia: n.dia || '', porData: Object.assign({}, n.porData || {}), taxa: n.taxa, taxaPct: n.taxaPct }; }), por = {};
    L.forEach(function (n) { por[n.id] = n; });
    arquivos.forEach(function (a) { if (!(a.ok && a.tipo === 'receb')) return; a.cedidos.forEach(function (c) {
      const n = por[c.id] || (por[c.id] = (L.push({ id: c.id, dia: '', dataNeg: c.dataNeg, porData: {}, soRecebiveis: true }), L[L.length - 1]));
      if (!n.dataNeg) n.dataNeg = c.dataNeg;
      Object.keys(c.porData).forEach(function (d) { n.porData[d] = n2(Math.max(n.porData[d] || 0, c.porData[d])); }); }); });
    return L;
  }
  function lerNegociacao(texto, nomeArquivo) {
    const L = String(texto || '').split(/\r?\n/), hi = L.findIndex(function (l) { return /Identifica..o na Cielo/.test(l) && /l.quido da antecipa/i.test(l); });
    if (hi < 0) return { ok: false, arquivo: nomeArquivo || '', erro: 'este .csv não é o relatório de negociação de recebíveis da Cielo.' };
    const H = L[hi].split(';'), c = function (re) { return H.findIndex(function (h) { return re.test(h); }); };
    const iPag = c(/pagamento original/i), iId = c(/Identifica/i), iAnt = c(/^Valor antecipado/i), iTx = c(/^Valor da taxa/i), iLiq = c(/l.quido/i), iBand = c(/^Bandeira/i);
    const num = function (x) { return Number(String(x || '').replace(/[^\d,-]/g, '').replace(',', '.')) || 0; }, iso = function (d) { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(d || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
    const per = /negocia..o:\s*(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/i.exec(L.slice(0, hi).join(' ')), N = {};
    for (let i = hi + 1; i < L.length; i++) { const x = L[i].split(';'); if (x.length < H.length - 1 || !x[iId]) continue;
      const id = String(x[iId]).trim(), n = N[id] || (N[id] = { id: id, antecipado: 0, taxa: 0, liquido: 0, unidades: 0, pagtoDe: '', pagtoAte: '', bandeiras: {}, porData: {} }), pg = iso(x[iPag]);
      n.antecipado = n2(n.antecipado + num(x[iAnt])); if (pg) n.porData[pg] = n2((n.porData[pg] || 0) + num(x[iAnt])); n.taxa = n2(n.taxa - num(x[iTx])); n.liquido = n2(n.liquido + num(x[iLiq])); n.unidades++;
      if (pg && (!n.pagtoDe || pg < n.pagtoDe)) n.pagtoDe = pg; if (pg > n.pagtoAte) n.pagtoAte = pg; if (iBand >= 0) n.bandeiras[x[iBand]] = 1; }
    const negs = Object.keys(N).map(function (k) { const n = N[k]; n.taxaPct = n.antecipado ? Math.round(n.taxa / n.antecipado * 10000) / 100 : 0; n.bandeiras = Object.keys(n.bandeiras); return n; });
    if (!negs.length) return { ok: false, arquivo: nomeArquivo || '', erro: 'o relatório de negociação da Cielo veio sem nenhuma antecipação.' };
    return { ok: true, tipo: 'neg', arquivo: nomeArquivo || '', de: per ? iso(per[1]) : '', ate: per ? iso(per[2]) : '', negs: negs };
  }
  // liga cada antecipação ao dia em que entrou no Sicredi: um Pix da CIELO S.A com o mesmo líquido; senão, a soma das linhas "CIELO ANTEC…" do dia (até 3 negociações juntas)
  function antecipacoes(arquivos) {
    const negs = {}, cand = [], antDia = {};
    arquivos.forEach(function (a) { if (a.ok && a.tipo === 'neg') a.negs.forEach(function (n) { negs[n.id] = Object.assign({}, n); }); });
    arquivos.forEach(function (a) { if (!a.ok || a.tipo || String(a.banco) !== '748') return; (a.linhas || []).forEach(function (l) { if (!(l.valor > 0)) return; const m = String(l.memo || '').toUpperCase();
      if (/CIELO S\.?A/.test(m)) cand.push({ dia: l.dia, valor: l.valor, usado: false }); else if (/CIELO ANTEC/.test(m)) antDia[l.dia] = n2((antDia[l.dia] || 0) + l.valor); }); });
    const lista = Object.keys(negs).map(function (k) { return negs[k]; }).sort(function (a, b) { return a.pagtoDe < b.pagtoDe ? -1 : 1; });
    lista.forEach(function (n) { const x = cand.filter(function (c) { return !c.usado && Math.abs(c.valor - n.liquido) <= 0.01; })[0]; if (x) { x.usado = true; n.dia = x.dia; n.como = 'pix'; } });
    Object.keys(antDia).forEach(function (d) { const resto = lista.filter(function (n) { return !n.dia; }), alvo = antDia[d];
      for (let i = 0; i < resto.length; i++) { if (Math.abs(resto[i].liquido - alvo) <= 0.01) { resto[i].dia = d; resto[i].como = 'antec'; return; }
        for (let j = i + 1; j < resto.length; j++) { if (Math.abs(resto[i].liquido + resto[j].liquido - alvo) <= 0.01) { resto[i].dia = resto[j].dia = d; resto[i].como = resto[j].como = 'antec'; return; }
          for (let k = j + 1; k < resto.length; k++) if (Math.abs(resto[i].liquido + resto[j].liquido + resto[k].liquido - alvo) <= 0.01) { resto[i].dia = resto[j].dia = resto[k].dia = d; resto[i].como = resto[j].como = resto[k].como = 'antec'; return; } } } });
    const porDia = {}; lista.forEach(function (n) { if (n.dia) porDia[n.dia] = n2((porDia[n.dia] || 0) + n.liquido); });
    return { lista: lista, porDia: porDia, temSicredi: arquivos.some(function (a) { return a.ok && !a.tipo && String(a.banco) === '748'; }) };
  }
  // 09/12 (Robson: "o mais próximo da realidade"): a agenda (estimada pelas vendas do Alpha) com o que já se sabe de verdade:
  // (1) iFood: com os relatórios de conciliação do iFood carregados, o valor que o iFood diz que vai pagar substitui a estimativa
  //     (só quando a loja tem os relatórios de todos os perfis para os meses das vendas daquele pagamento);
  // (2) Cielo: o crédito que já foi antecipado (relatório de negociação) sai do dia em que venceria, porque o dinheiro já entrou.
  const REG_IFOOD = ['ifood', 'ifood_entrega', 'ifood_arauc'], REG_CRED = ['credito', 'elo_credito', 'amex', 'hiper'];
  function agendaReal(agenda, arquivos, cfgIf) {
    if (!agenda) return agenda;
    const perfis = (cfgIf && cfgIf.perfis) || {}, contas = (cfgIf && cfgIf.contas) || {}, de = agenda.de, ate = agenda.ate;
    const vistos = {}, rels = arquivos.filter(function (a) { if (!(a.ok && a.tipo === 'ifood' && a.perfil && a.competencia)) return false; const k = a.perfil + '|' + a.competencia; if (vistos[k]) return false; vistos[k] = 1; return true; });
    const negs = negsCredito(arquivos);
    if (!rels.length && !negs.length) return agenda;
    const perfisLoja = {}; Object.keys(perfis).forEach(function (p) { const lj = perfis[p].loja; (perfisLoja[lj] = perfisLoja[lj] || []).push(p); });
    const tem = {}; rels.forEach(function (a) { tem[a.perfil + '|' + a.competencia] = a; });
    // pagamento da quarta d = vendas de segunda a domingo, 30 a 24 dias antes (mesma regra do servidor); cada mês tem o seu relatório
    const mesesDe = function (d) { const t = Date.parse(d + 'T12:00:00Z'), m = {}; for (let i = 24; i <= 30; i++) m[new Date(t - i * 86400000).toISOString().slice(0, 7)] = 1; return Object.keys(m); };
    // a loja está coberta no dia d quando TODOS os perfis dela têm o relatório de cada mês e o relatório já passou do fim da apuração
    const cobre = function (lj, d) { const ps = perfisLoja[lj] || []; return ps.length > 0 && mesesDe(d).every(function (mes) { return ps.every(function (p) { const a = tem[p + '|' + mes]; if (!a) return false;
      const fim = (a.repasses && a.repasses[d] && a.repasses[d].fim) || ''; return !fim || (a.ultimaVenda && a.ultimaVenda >= fim); }); }); };
    const relDia = {};
    const filtro = agenda.lojas && agenda.lojas.length ? agenda.lojas : null;
    rels.forEach(function (a) { const lj = (perfis[a.perfil] || {}).loja || a.loja; if (!lj || (filtro && filtro.indexOf(lj) < 0)) return; const banco = (contas[(perfis[a.perfil] || {}).conta] || {}).banco || 'BTG';
      Object.keys(a.repasses || {}).forEach(function (d) { const k = lj + '|' + d, x = relDia[k] || (relDia[k] = { loja: lj, dia: d, valor: 0, banco: banco, meses: {} }); x.valor = n2(x.valor + a.repasses[d].valor); x.meses[a.competencia] = 1; }); });
    const linhas = [], trocados = {}, usados = {}, tirados = {};
    (agenda.linhas || []).forEach(function (l) {
      if (REG_IFOOD.indexOf(l.regra) >= 0 && cobre(l.loja, l.previsto)) { trocados[l.loja + '|' + l.previsto] = 1; return; }
      linhas.push(l); });
    // relatório do iFood no lugar da estimativa (e pagamentos que só o relatório conhece, dentro do período e com os meses cobertos)
    Object.keys(relDia).forEach(function (k) { const x = relDia[k]; if (x.dia < de || x.dia > ate) return;
      if (!trocados[k] && !cobre(x.loja, x.dia)) return;
      usados[k] = 1; linhas.push({ id: 'rel|' + k, previsto: x.dia, banco: x.banco, loja: x.loja, regra: 'ifood_relatorio', conf: x.banco === 'Santander Araucária' ? 'ifood_arauc' : 'ifood', nome: 'iFood (relatório do iFood)', taxa: null, relatorio: true, bruto: null, liquido: x.valor, diasVenda: [] }); });
    // crédito da Cielo já antecipado sai do dia em que venceria (até o crédito previsto naquele dia)
    const antDia = {}; negs.forEach(function (n) { Object.keys(n.porData || {}).forEach(function (d) { (antDia[d] = antDia[d] || []).push({ id: n.id, valor: n.porData[d], dia: n.dia || n.dataNeg || '' }); }); });
    // com só algumas lojas escolhidas não dá para separar a antecipação por loja (a Cielo antecipa o total): fica de fora
    if (filtro) Object.keys(antDia).forEach(function (d) { delete antDia[d]; });
    Object.keys(antDia).forEach(function (d) { if (d < de || d > ate) return; const cred = linhas.filter(function (l) { return l.previsto === d && REG_CRED.indexOf(l.regra) >= 0 && l.conf === 'sicredi'; }).reduce(function (s, l) { return s + l.liquido; }, 0);
      const ant = antDia[d].reduce(function (s, x) { return s + x.valor; }, 0), tira = n2(Math.min(ant, cred)); if (!(tira > 0)) return; tirados[d] = 1;
      linhas.push({ id: 'ant|' + d, previsto: d, banco: 'Sicredi', loja: 'Todas', regra: 'antecipado', conf: 'sicredi', nome: 'Crédito da Cielo já antecipado (' + antDia[d].map(function (x) { return 'nº ' + x.id + (x.dia ? ', antecipado em ' + x.dia.slice(8) + '/' + x.dia.slice(5, 7) : ''); }).join('; ') + ')', antecipado: true, taxa: null, bruto: null, liquido: -tira, diasVenda: [], semCobrir: n2(ant - tira) }); });
    linhas.sort(function (a, b) { return a.previsto < b.previsto ? -1 : a.previsto > b.previsto ? 1 : (a.banco + a.loja + a.nome).localeCompare(b.banco + b.loja + b.nome); });
    const dias = {}; linhas.forEach(function (l) { const x = dias[l.previsto] || (dias[l.previsto] = { dia: l.previsto, bruto: 0, liquido: 0, bancos: {} }); x.bruto = n2(x.bruto + (l.bruto || 0)); x.liquido = n2(x.liquido + l.liquido);
      const b = x.bancos[l.banco] || (x.bancos[l.banco] = { bruto: 0, liquido: 0 }); b.bruto = n2(b.bruto + (l.bruto || 0)); b.liquido = n2(b.liquido + l.liquido); });
    return Object.assign({}, agenda, { linhas: linhas, dias: Object.keys(dias).sort().map(function (k) { return dias[k]; }), real: { ifood: Object.keys(usados).length, antecipado: Object.keys(tirados).length, trocados: Object.keys(trocados).length } });
  }
  // 09/12 (Robson): conferência do DIA no Sicredi (Pix e Cielo). Tinha que cair = Pix + débito das vendas com previsão naquele dia.
  // O crédito da Cielo fica à parte: a Rosi antecipa quando precisa, então o crédito do dia normalmente já entrou antes. A antecipação que entrou no dia é marcada por ela.
  const DIA_PIXDEB = ['pix', 'debito', 'elo_debito'], DIA_CRED = ['credito', 'elo_credito', 'amex', 'hiper'];
  // 09/12 (validação com o extrato real de novembro): o Sicredi lança o Pix e a Cielo do sábado e do domingo na segunda. Na segunda, a conta junta sábado, domingo e segunda (dias).
  function diaSicredi(agenda, conf, dia, antecipacao, dias) {
    const DS = dias && dias.length ? dias : [dia];
    // 10/12: o conferir já tira a antecipação do "caiu" (antCaiu); aqui ela volta e é tirada à parte (antecipacao)
    const out = { dia: dia, dias: DS, pix: 0, debito: 0, credito: 0, esperado: 0, caiu: 0, qtd: 0, temExtrato: false, fimExtrato: '', antecipacao: n2(Number(antecipacao) || 0), porLoja: {} };
    (agenda && agenda.linhas || []).forEach(function (l) { if (l.conf !== 'sicredi' || DS.indexOf(l.previsto) < 0) return;
      if (DIA_PIXDEB.indexOf(l.regra) >= 0) { if (l.regra === 'pix') out.pix = n2(out.pix + l.liquido); else out.debito = n2(out.debito + l.liquido); out.porLoja[l.loja] = n2((out.porLoja[l.loja] || 0) + l.liquido); }
      else if (DIA_CRED.indexOf(l.regra) >= 0) out.credito = n2(out.credito + l.liquido); });
    out.esperado = n2(out.pix + out.debito);
    const g = conf && (conf.grupos || []).filter(function (x) { return x.id === 'sicredi'; })[0];
    if (g) { out.fimExtrato = g.fimExtrato || ''; out.temExtrato = !!g.fimExtrato && dia <= g.fimExtrato; (g.dias || []).forEach(function (x) { if (DS.indexOf(x.dia) < 0) return; out.caiu = n2(out.caiu + x.caiu + (x.antCaiu || 0)); out.qtd += x.qtdCaiu || 0; }); }
    const tol = Math.max(5, out.esperado * 0.02);
    out.dif = n2(out.caiu - out.antecipacao - out.esperado); out.difComCredito = n2(out.dif - out.credito);
    // 10/12 (Robson): 3 situações para a Rosi: bateu (até 2%), olhar amanhã (até 5%: costuma ser a virada da meia-noite, que compensa no dia seguinte), diferença (explicar)
    out.situacao = !out.temExtrato ? 'sem_extrato' : Math.abs(out.dif) <= tol ? 'bateu' : (out.credito > 0 && Math.abs(out.difComCredito) <= Math.max(tol, out.credito * 0.02)) ? 'bateu_credito'
      : Math.abs(out.dif) <= Math.max(5, out.esperado * 0.05) ? 'olhar' : 'diferenca';
    out.pct = out.esperado ? n2(out.dif / out.esperado * 100) : 0;
    out.tol = n2(tol); return out;
  }
  function painelIfood(arquivos, cfg, cmvPct, mes, lojasFiltro, entregaRs, sobraMin) {
    const sMin = sobraMin == null || sobraMin === '' ? 30 : Number(sobraMin) || 0; // 09/12 (Robson): sobra mínima de R$ 30 a cada R$ 100 define o teto de investimento de cada loja
    const perfis = (cfg && cfg.perfis) || {}, rels = {}, meses = {};
    arquivos.forEach(function (a) { if (a.ok && a.tipo === 'ifood' && a.resumo && a.competencia) { meses[a.competencia] = 1; rels[a.perfil + '|' + a.competencia] = a; } });
    const lista = Object.keys(meses).sort(); if (!lista.length) return null;
    if (!mes || !meses[mes]) mes = lista[lista.length - 1];
    const cmv = (Number(cmvPct) || 0) / 100, porPerfil = {};
    Object.keys(rels).forEach(function (k) { const a = rels[k]; if (a.competencia !== mes) return; if (lojasFiltro && lojasFiltro.length && lojasFiltro.indexOf(a.loja) < 0) return; porPerfil[a.perfil] = a; }); // 04/12: filtro de lojas
    // anúncios: o relatório de anúncios é ligado ao perfil cujo gasto com anúncios (relatório do iFood) é igual ao "Total investido"; sem igual exato = escolher
    const ads = [], adsSem = [], vistosAds = {};
    arquivos.forEach(function (a) {
      if (!a.ok || a.tipo !== 'ads') return;
      const ch = [a.investido, a.vendas, a.pedidos, a.de, a.ate].join('|'); if (vistosAds[ch] && a.investido > 0) return; vistosAds[ch] = 1; // o mesmo relatório escolhido 2 vezes
      if (a.mes && a.mes !== mes) return;
      if (!(a.investido > 0)) { adsSem.push(a); return; }
      let p = a.perfilEscolhido || '';
      if (!p) { const iguais = Object.keys(porPerfil).filter(function (q) { return Math.abs(-porPerfil[q].resumo.anuncios - a.investido) < 0.01; }); if (iguais.length === 1) p = iguais[0]; }
      if (!p && lojasFiltro && lojasFiltro.length) { const fora = Object.keys(rels).some(function (k) { const r = rels[k]; return r.competencia === mes && lojasFiltro.indexOf(r.loja) < 0 && Math.abs(-r.resumo.anuncios - a.investido) < 0.01; }); if (fora) return; }
      ads.push({ a: a, perfil: p });
    });
    const lojas = {}, linhasAds = [], semAdsPerfil = {}, porPerfilNum = {}, provas = [], mem = { base: 0, comissao: 0, transacao: 0, entregaBruta: 0, entCliente: 0, conveniencia: 0, promoDeliv: 0, repasse: 0, naEntrega: 0, pedidos: 0 };
    Object.keys(porPerfil).forEach(function (p) {
      const r = porPerfil[p].resumo, lj = porPerfil[p].loja || ('perfil ' + p), L = lojas[lj] || (lojas[lj] = { loja: lj, vendas: 0, recebido: 0, custo: 0, invest: 0, anuncios: 0, promoLoja: 0, ifood: 0, servico: 0, taxas: 0, entregaIfood: 0, ajustes: 0, entregaPropria: 0, pedidosProprios: 0, perfis: [], ads: [] });
      // 09/12 (revisão do Robson, conta que fecha no centavo): vendas = valor do pedido a preço de cardápio (base da comissão + cupom pago pela loja), sem os cancelados;
      // recebido = repasse + pago na entrega; custo = vendas − recebido + entrega própria. A taxa de serviço é paga pelo cliente e o cupom do iFood cobre o desconto do cliente: os dois não são custo da Dina.
      // Perfil com entrega do iFood: o que sobra na conta (recebido − base + comissão + transação + entrega + conveniência + anúncios − ajustes) é a entrega paga pelo cliente.
      // 04/12 (Robson): entrega própria é grátis para o cliente e a Dina paga (média R$ 9,70 por pedido, editável); perfil com entrega do iFood fica fora; pedido cancelado inteiro fica fora
      const entIfood = (perfis[p] || {}).taxa === 20.6, pedProp = entIfood ? 0 : (r.pedidos || 0), entProp = n2(pedProp * (entregaRs || 0));
      const vendas = n2(r.vendas + r.promoLoja), recebido = n2(r.repasse + r.naEntrega), anunc = n2(-r.anuncios);
      // a taxa de conveniência do parcelamento é paga pelo cliente (está na entrada) e o iFood retém: como a taxa de serviço, não é custo da Dina
      const resto = n2(recebido - (r.vendas + r.comissao + r.transacao + r.entrega + r.anuncios + r.outros));
      const taxas = n2(-r.comissao - r.transacao), entIf = n2(-r.entrega - (entIfood ? resto : 0)), ajustes = n2(r.outros + (entIfood ? 0 : resto));
      const custo = n2(vendas - recebido + entProp);
      semAdsPerfil[p] = vendas ? (custo - anunc) / vendas : 0; porPerfilNum[p] = { vendas: vendas, custo: custo, anuncios: anunc };
      // 09/12: PROVA independente. Vendas por outro caminho: o que o cliente pagou (entrada no app e na entrega) − taxa de serviço − parcelamento + cupom do iFood.
      // Entrega própria: tem que bater com a base da comissão. Entrega do iFood: a parte da entrega paga pelo cliente tem que ficar entre zero e o que o iFood cobrou.
      const viaDin = n2(r.entradas + r.naEntrega + r.taxaServico + r.conveniencia + r.promocoes), difV = n2(viaDin - r.vendas), tolV = Math.max(50, Math.abs(r.vendas) * 0.005);
      const nomeP = lj + ' · ' + p;
      if (entIfood) { const okE = resto >= -5 && resto <= -r.entrega + 5; provas.push({ perfil: p, loja: lj, ok: okE, texto: nomeP + ': entrega paga pelo cliente ' + resto.toFixed(2) + ' de ' + (-r.entrega).toFixed(2) + ' cobrados pelo iFood' }); }
      else provas.push({ perfil: p, loja: lj, ok: Math.abs(difV) <= tolV, texto: nomeP + ': vendas pela comissão ' + r.vendas.toFixed(2) + ' × pelo dinheiro do cliente ' + viaDin.toFixed(2) + ' (diferença ' + difV.toFixed(2) + ')' });
      const somaPartes = n2(taxas + entIf + r.promoLoja + anunc + entProp - ajustes); if (Math.abs(somaPartes - custo) > 0.02) provas.push({ perfil: p, loja: lj, ok: false, texto: nomeP + ': as partes somam ' + somaPartes + ' e o custo é ' + custo });
      mem.base = n2(mem.base + r.vendas); mem.comissao = n2(mem.comissao - r.comissao); mem.transacao = n2(mem.transacao - r.transacao); mem.entregaBruta = n2(mem.entregaBruta - r.entrega); mem.entCliente = n2(mem.entCliente + (entIfood ? resto : 0));
      mem.conveniencia = n2(mem.conveniencia - r.conveniencia); mem.promoDeliv = n2(mem.promoDeliv + (r.promoDeliv || 0)); mem.repasse = n2(mem.repasse + r.repasse); mem.naEntrega = n2(mem.naEntrega + r.naEntrega); mem.pedidos += (r.pedidos || 0);
      L.vendas = n2(L.vendas + vendas); L.recebido = n2(L.recebido + recebido); L.custo = n2(L.custo + custo); L.anuncios = n2(L.anuncios + anunc); L.promoLoja = n2(L.promoLoja + r.promoLoja);
      L.invest = n2(L.anuncios + L.promoLoja); L.ifood = n2(L.ifood + r.promocoes); L.servico = n2(L.servico - r.taxaServico); L.perfis.push(p);
      L.taxas = n2(L.taxas + taxas); L.entregaIfood = n2(L.entregaIfood + entIf); L.ajustes = n2(L.ajustes + ajustes); L.entregaPropria = n2(L.entregaPropria + entProp); L.pedidosProprios += pedProp;
    });
    ads.forEach(function (x) {
      // 04/12 (Robson): no perfil de entrega própria, cada pedido do anúncio também custa a entrega (R$ por pedido ÷ ticket do anúncio)
      // 09/12 (revisão): empate = 1 ÷ (1 − CMV − custo real do perfil sem os anúncios, em % das vendas: taxas, entrega do iFood ou própria, cupons e ajustes)
      const pf = perfis[x.perfil] || {}, tk = x.a.pedidos ? x.a.vendas / x.a.pedidos : 0, sp = x.perfil ? semAdsPerfil[x.perfil] : null, sa = sp != null && sp >= 0 && sp < 1 - cmv - 0.05 ? sp : ((pf.taxa || 13.6) / 100); // sem número confiável do perfil, usa a taxa do contrato
      const entPct = 0, be = Math.round(1 / Math.max(0.05, 1 - cmv - sa) * 10) / 10;
      const cor = !x.perfil ? '' : x.a.roas < be ? 'vermelho' : x.a.roas < be * 1.5 ? 'amarelo' : 'verde';
      const ln = { arquivo: x.a.arquivo, perfil: x.perfil, loja: pf.loja || (porPerfil[x.perfil] || {}).loja || '', investido: x.a.investido, vendas: x.a.vendas, pedidos: x.a.pedidos, novos: x.a.novos,
        roas: x.a.roas, custoPedido: x.a.custoPedido, equilibrio: be, cor: cor, taxa: pf.taxa || 13.6, ticket: Math.round(tk * 100) / 100, entregaPct: entPct, semAnunciosPct: Math.round(sa * 1000) / 10 };
      linhasAds.push(ln); if (ln.loja && lojas[ln.loja]) lojas[ln.loja].ads.push(ln);
    });
    // teto de investimento (anúncios + cupons) para sobrar a sobra mínima: 100 − CMV − custo sem o investimento − sobra mínima
    function tetoDe(L) { if (!L.vendas) { L.teto = 0; L.cortarPct = 0; L.cortarRs = 0; L.corInvest = 'dentro'; return; }
      const tetoExato = Math.max(0, 100 - cmv * 100 - (L.custo - L.invest) / L.vendas * 100 - sMin); // conta sem arredondar
      L.teto = Math.round(tetoExato * 10) / 10; L.cortarRs = Math.max(0, n2(L.invest - tetoExato / 100 * L.vendas)); L.cortarPct = Math.round(L.cortarRs / L.vendas * 1000) / 10; L.corInvest = L.cortarRs > 0.5 ? 'acima' : 'dentro'; }
    const tot = { vendas: 0, recebido: 0, custo: 0, invest: 0, anuncios: 0, promoLoja: 0, ifood: 0, servico: 0, taxas: 0, entregaIfood: 0, ajustes: 0, entregaPropria: 0, pedidosProprios: 0, exclusividade: 0 };
    Object.keys(porPerfil).forEach(function (p) { const r = porPerfil[p].resumo; tot.exclusividade = n2(tot.exclusividade + (r.base11 || 0) * 0.01); }); // 09/12: 1% da base dos pedidos com comissão de 11%
    const ranking = Object.keys(lojas).map(function (k) {
      const L = lojas[k], pc = function (v) { return L.vendas ? Math.round(v / L.vendas * 1000) / 10 : 0; };
      ['vendas', 'recebido', 'custo', 'invest', 'anuncios', 'promoLoja', 'ifood', 'servico', 'taxas', 'entregaIfood', 'ajustes', 'entregaPropria', 'pedidosProprios'].forEach(function (f) { tot[f] = n2(tot[f] + L[f]); });
      L.taxasPct = pc(L.taxas); L.entregaPct = pc(L.entregaPropria); L.entregaIfoodPct = pc(L.entregaIfood); L.ajustesPct = pc(L.ajustes); L.custoPct = pc(L.custo); L.investPct = pc(L.invest); L.anunciosPct = pc(L.anuncios); L.promoLojaPct = pc(L.promoLoja);
      L.sobra = Math.round((100 - cmv * 100 - L.custoPct) * 10) / 10; tetoDe(L);
      L.parteIfood = (L.ifood + L.invest) ? Math.round(L.ifood / (L.ifood + L.invest) * 100) : 0;
      const piorAds = L.ads.reduce(function (w, x) { return !w || ['verde', 'amarelo', 'vermelho'].indexOf(x.cor) > ['verde', 'amarelo', 'vermelho'].indexOf(w.cor) ? x : w; }, null);
      L.recAnuncios = !L.ads.length ? '' : piorAds.cor === 'vermelho' ? 'pausar' : piorAds.cor === 'amarelo' ? 'ajustar' : 'manter';
      return L;
    }).sort(function (a, b) { return b.sobra - a.sobra; });
    ranking.forEach(function (L, i) { L.posicao = i + 1; });
    const pt = function (v) { return tot.vendas ? Math.round(v / tot.vendas * 1000) / 10 : 0; };
    tot.taxasPct = pt(tot.taxas); tot.entregaPct = pt(tot.entregaPropria); tot.entregaIfoodPct = pt(tot.entregaIfood); tot.ajustesPct = pt(tot.ajustes); tot.anunciosPct = pt(tot.anuncios); tot.promoLojaPct = pt(tot.promoLoja);
    tot.custoPct = pt(tot.custo); tot.investPct = pt(tot.invest); tot.sobra = Math.round((100 - cmv * 100 - tot.custoPct) * 10) / 10; tetoDe(tot);
    tot.cortarRs = n2(ranking.reduce(function (x, L) { return x + L.cortarRs; }, 0)); tot.cortarPct = pt(tot.cortarRs); tot.corInvest = tot.cortarRs > 0.5 ? 'acima' : 'dentro'; // rede = soma do que cada loja passou do teto (sem compensar uma loja com a folga da outra)
    tot.parteIfood = (tot.ifood + tot.invest) ? Math.round(tot.ifood / (tot.ifood + tot.invest) * 100) : 0;
    const semRel = Object.keys(perfis).filter(function (p) { return !porPerfil[p] && !(lojasFiltro && lojasFiltro.length && lojasFiltro.indexOf(perfis[p].loja) < 0); }).map(function (p) { return p + ' (' + perfis[p].loja + ')'; });
    const semAds = Object.keys(porPerfil).filter(function (p) { return porPerfil[p].resumo.anuncios < 0 && !linhasAds.some(function (x) { return x.perfil === p; }); }).map(function (p) { return p + ' (' + porPerfil[p].loja + ')'; });
    // 09/12 (Robson): perfis com entrega do iFood (Isaac, Araucária, Campo Largo, São José, e os de Capão Raso e Água Verde), comparados por pedido
    const soIfood = [];
    Object.keys(porPerfil).filter(function (p) { return (perfis[p] || {}).taxa === 20.6; }).forEach(function (p) {
      const r = porPerfil[p].resumo, q = r.porPedido || {}, nm = porPerfilNum[p] || {}; if (!q.n) return; const pe = function (v) { return n2(v / q.n); };
      const lj = porPerfil[p].loja || ('perfil ' + p), mista = Object.keys(porPerfil).some(function (o) { return o !== p && porPerfil[o].loja === lj && (perfis[o] || {}).taxa !== 20.6; });
      if (Math.abs(q.base - r.vendas) > 1) provas.push({ perfil: p, loja: lj, ok: false, texto: lj + ' · ' + p + ': pedidos somados ' + q.base.toFixed(2) + ' × vendas do relatório ' + r.vendas.toFixed(2) });
      const pcV = function (v) { return nm.vendas ? Math.round(v / nm.vendas * 1000) / 10 : 0; };
      soIfood.push({ loja: lj, perfil: p, mista: mista, pedidos: q.n, ticket: pe(q.base), comFixa: pe(q.com), comPct: q.base ? Math.round(q.com / q.base * 1000) / 10 : 0, flex: pe(q.flex), comissao: pe(q.com + q.flex), transacao: pe(q.tr),
        entCobrada: pe(q.ent), entCliente: pe(q.cli), entDina: pe(q.ent - q.cli), gratisPct: Math.round(q.gratis / q.n * 1000) / 10, gratis: q.gratis, cupomDina: pe(q.pL), cupomIfood: pe(q.pI), cupomEntregaLoja: q.pLD,
        custoIfoodPct: q.base ? Math.round((q.com + q.flex + q.tr + q.ent - q.cli) / q.base * 1000) / 10 : 0, custoIfoodMes: n2(q.com + q.flex + q.tr + q.ent - q.cli), cupomIfoodMes: q.pI,
        anunciosPct: pcV(nm.anuncios || 0), sobra: Math.round((100 - cmv * 100 - pcV(nm.custo || 0)) * 10) / 10 }); });
    soIfood.sort(function (a, b) { return a.custoIfoodPct - b.custoIfoodPct; });
    // comparação dos planos de comissão: perfil com comissão fixa acima de 11% e sem valor flexível × média do valor flexível das outras
    const comFlex = soIfood.filter(function (x) { return x.flex > 0; }), flexMed = comFlex.length ? n2(comFlex.reduce(function (a, x) { return a + x.flex * x.pedidos; }, 0) / comFlex.reduce(function (a, x) { return a + x.pedidos; }, 0)) : 0;
    soIfood.forEach(function (x) { if (x.flex > 0 || x.comPct <= 11.5 || !flexMed) return; const eco = n2((x.comPct - 11) / 100 * x.ticket - flexMed);
      x.planoAlt = { flexMedio: flexMed, economiaPedido: eco, economiaMes: n2(eco * x.pedidos), empateTicket: n2(flexMed / ((x.comPct - 11) / 100)) }; });
    return { mes: mes, meses: lista, cmv: cmvPct, entregaRs: entregaRs || 0, sobraMin: sMin, soIfood: soIfood, provas: provas, provaOk: provas.every(function (x) { return x.ok; }), mem: mem, tot: tot, ranking: ranking, anuncios: linhasAds.sort(function (a, b) { return b.roas - a.roas; }),
      adsNaoLigados: ads.filter(function (x) { return !x.perfil; }).map(function (x) { return x.a; }), adsZerados: adsSem.length, semRelatorio: semRel, semAnuncio: semAds };
  }
  // quarta-feira da semana de pagamento do iFood em que a entrada cai (entra de quarta até a terça seguinte)
  function quartaDe(d) { let x = d, g = 0; while (new Date(x + 'T12:00:00').getDay() !== 3 && g++ < 7) x = somaDias(x, -1); return x; }

  // classifica as linhas de todos os arquivos com as regras do servidor
  function classificar(arquivos, cfg) {
    const regras = (cfg.regras || []).map(function (r) { return { tipo: r.tipo, grupo: r.grupo || '', banco: r.banco || '', conta: r.conta || '', re: new RegExp(r.re, 'i') }; });
    const contasIf = (cfg.ifood && cfg.ifood.contas) || {};
    arquivos.forEach(function (a) {
      if (!a.ok || a.tipo) return; // OFX não tem tipo; iFood e anúncios não passam aqui
      // 09/12: mesmo banco, contas diferentes (Santander da R S × de Araucária; Itaú da R S × da ADFIN)
      a.bancoNome = (cfg.contas || {})[a.banco + '|' + a.contaFim] || (cfg.bancos || {})[a.banco] || ('Banco ' + a.banco);
      a.ifoodConta = ''; Object.keys(contasIf).forEach(function (k) { if (contasIf[k].final && contasIf[k].final === a.contaFim && a.bancoNome === contasIf[k].banco) a.ifoodConta = k; });
      // conta do iFood no BTG: pelo CNPJ que aparece nos créditos de cartão
      let ifoodGrupo = '';
      a.linhas.forEach(function (l) { const c = /CNPJ:?\s*(32111808\d{6})/i.exec(l.memo); if (c && cfg.ifoodCnpj && cfg.ifoodCnpj[c[1]]) ifoodGrupo = cfg.ifoodCnpj[c[1]]; });
      a.ifoodGrupo = ifoodGrupo;
      a.linhas.forEach(function (l) {
        l.tipo = ''; l.grupo = '';
        for (let i = 0; i < regras.length; i++) {
          const r = regras[i];
          if (r.banco && r.banco !== a.banco) continue;
          if (r.conta && r.conta !== a.contaFim) continue;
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
      if (a.tipo === 'ads') return { arquivo: a.arquivo, ok: true, tipo: 'ads', de: a.de, ate: a.ate, investido: a.investido, roas: a.roas };
      if (a.tipo === 'receb') return { arquivo: a.arquivo, ok: true, tipo: 'receb', de: a.de, ate: a.ate, n: a.cedidos.length, total: a.total };
      if (a.tipo === 'neg') return { arquivo: a.arquivo, ok: true, tipo: 'neg', de: a.de, ate: a.ate, n: a.negs.length, liquido: a.negs.reduce(function (x, n) { return n2(x + n.liquido); }, 0) };
      if (a.tipo === 'ifood') return { arquivo: a.arquivo, ok: true, tipo: 'ifood', perfil: a.perfil, loja: a.loja, conta: a.contaNome, competencia: a.competencia,
        repasses: Object.keys(a.repasses).length, aviso: a.aviso };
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
    // 04/12: com relatório do iFood, o iFood é conferido por conta do BTG (o estimado sai)
    const rels = {}; arquivos.forEach(function (a) { if (a.ok && a.tipo === 'ifood' && a.conta) rels[a.perfil + '|' + a.competencia] = a; });
    const temRel = Object.keys(rels).length > 0, cIf = cfg.ifood || {}, contasIf = cIf.contas || {}, perfisIf = cIf.perfis || {};
    (cfg.grupos || []).forEach(function (g) { if (!(temRel && /^ifood/.test(g.id))) grupo(g.id); });
    if (temRel) {
      Object.keys(contasIf).forEach(function (k) {
        const lojas = [], faltam = [];
        Object.keys(perfisIf).forEach(function (p) { if (perfisIf[p].conta !== k) return; if (lojas.indexOf(perfisIf[p].loja) < 0) lojas.push(perfisIf[p].loja);
          if (!Object.keys(rels).some(function (r) { return r.split('|')[0] === p; })) faltam.push(p + ' (' + perfisIf[p].loja + ')'); });
        const ct = contasIf[k], id = 'ifc_' + k;
        ordem.push(id);
        grupos[id] = { id: id, nome: 'iFood · ' + ct.nome + ' · ' + lojas.join(', '), banco: ct.banco, tolPct: 1, acumulado: false, estimado: false, relatorio: true,
          nota: faltam.length ? 'Falta o relatório do iFood destes perfis: ' + faltam.join(', ') + '. Sem ele, o "tinha que cair" fica menor.' : '',
          dias: {}, fimExtrato: '', comps: {}, naEntrega: 0, conta: k };
      });
      Object.keys(rels).forEach(function (r) {
        const a = rels[r], g = grupos['ifc_' + a.conta]; if (!g) return;
        Object.keys(a.repasses).forEach(function (d) {
          if (d < de || d > ate) return;
          const x = a.repasses[d], dd = g.dias[d] || (g.dias[d] = { dia: d, esperado: 0, caiu: 0, qtdCaiu: 0 });
          dd.esperado = n2(dd.esperado + x.valor); dd.naEntrega = n2((dd.naEntrega || 0) + (x.naEntrega || 0)); g.naEntrega = n2(g.naEntrega + (x.naEntrega || 0));
          Object.keys(x.comps).forEach(function (k) { g.comps[k] = n2((g.comps[k] || 0) + x.comps[k]); });
        });
      });
    }
    // até que dia cada banco tem extrato
    const fimBanco = {};
    arquivos.forEach(function (a) { if (a.ok && !a.tipo && a.fim && (!fimBanco[a.bancoNome] || a.fim > fimBanco[a.bancoNome])) fimBanco[a.bancoNome] = a.fim; });
    (agenda.linhas || []).forEach(function (l) {
      if (l.previsto < de || l.previsto > ate) return;
      if (temRel && /^ifood/.test(l.conf || '')) return; // o relatório do iFood manda
      const g = grupo(l.conf || 'sem_grupo'), d = g.dias[l.previsto] || (g.dias[l.previsto] = { dia: l.previsto, esperado: 0, caiu: 0, qtdCaiu: 0 });
      d.esperado = n2(d.esperado + l.liquido);
    });
    // 10/12 (Robson): no Cartões e Pix (Sicredi) o crédito da Cielo que já foi antecipado (relatórios de negociação) sai do "tinha que cair"
    // no dia em que venceria (até o crédito previsto naquele dia), e o dinheiro da antecipação sai do "caiu" no dia em que entrou.
    // Com só algumas lojas escolhidas não dá para separar (a Cielo antecipa o total): fica como estava.
    const antC = (agenda.lojas && agenda.lojas.length) ? { lista: [], porDia: {} } : antecipacoes(arquivos), antVence = {}, credDia = {};
    const listaCred = (agenda.lojas && agenda.lojas.length) ? [] : negsCredito(arquivos);
    listaCred.forEach(function (n) { Object.keys(n.porData || {}).forEach(function (d) { antVence[d] = n2((antVence[d] || 0) + n.porData[d]); }); });
    (agenda.linhas || []).forEach(function (l) { if (l.conf === 'sicredi' && REG_CRED.indexOf(l.regra) >= 0) credDia[l.previsto] = n2((credDia[l.previsto] || 0) + l.liquido); });
    if (listaCred.length) {
      const g = grupo('sicredi'); g.antEsp = 0; g.antCaiu = 0;
      Object.keys(antVence).forEach(function (d) { if (d < de || d > ate) return; const tira = n2(Math.min(antVence[d], credDia[d] || 0)); if (!(tira > 0)) return;
        const x = g.dias[d] || (g.dias[d] = { dia: d, esperado: 0, caiu: 0, qtdCaiu: 0 }); x.esperado = n2(x.esperado - tira); x.antEsp = tira; g.antEsp = n2(g.antEsp + tira); });
    }
    arquivos.forEach(function (a) {
      if (!a.ok || a.tipo) return;
      a.linhas.forEach(function (l) {
        if (l.tipo !== 'venda') return;
        // iFood: a entrada vale para a quarta da semana (o cartão pode cair num lançamento separado, no mesmo dia ou depois)
        const ehIfood = /^ifood/.test(l.grupo), dia = ehIfood ? quartaDe(l.dia) : l.dia;
        if (dia < de || dia > ate) return;
        let gid = l.grupo;
        if (ehIfood && temRel) { if (!a.ifoodConta || !grupos['ifc_' + a.ifoodConta]) return; gid = 'ifc_' + a.ifoodConta; }
        const g = grupo(gid), d = g.dias[dia] || (g.dias[dia] = { dia: dia, esperado: 0, caiu: 0, qtdCaiu: 0 });
        d.caiu = n2(d.caiu + l.valor); d.qtdCaiu++;
        if (!g.fimExtrato || a.fim > g.fimExtrato) g.fimExtrato = a.fim;
      });
      // (10/12) o dinheiro das antecipações sai do "caiu" do Sicredi no dia em que entrou
      // conta do iFood com extrato carregado: vale como "tem extrato" mesmo sem entrada no período
      if (temRel && a.ifoodConta && grupos['ifc_' + a.ifoodConta]) { const g = grupos['ifc_' + a.ifoodConta]; if (!g.fimExtrato || a.fim > g.fimExtrato) g.fimExtrato = a.fim; }
    });
    if (antC.lista.length && grupos.sicredi) { const g = grupos.sicredi;
      Object.keys(antC.porDia || {}).forEach(function (d) { if (d < de || d > ate || !g.dias[d]) return; const tira = n2(Math.min(antC.porDia[d], g.dias[d].caiu)); if (!(tira > 0)) return;
        g.dias[d].caiu = n2(g.dias[d].caiu - tira); g.dias[d].antCaiu = tira; g.antCaiu = n2(g.antCaiu + tira); }); }
    const saida = [];
    ordem.forEach(function (id) {
      const g = grupos[id];
      g.fimExtrato = g.fimExtrato || (g.relatorio ? '' : fimBanco[g.banco]) || '';
      const dias = Object.keys(g.dias).sort().map(function (k) { return g.dias[k]; }).filter(function (d) { return d.esperado || d.caiu; });
      let acum = 0, totE = 0, totC = 0, antE = 0, antK = 0;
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
        if (d.sit !== 'aguardando' && d.sit !== 'sem_extrato') { totE = n2(totE + d.esperado); totC = n2(totC + d.caiu); acum = n2(acum + d.dif); antE = n2(antE + (d.antEsp || 0)); antK = n2(antK + (d.antCaiu || 0)); }
        d.acumulado = acum;
      });
      if (!dias.length) return;
      const difTot = n2(totC - totE), tolTot = Math.max(5, Math.abs(totE) * g.tolPct / 100);
      const sitTot = !g.fimExtrato ? 'sem_extrato' : (!totE && !totC) ? 'aguardando' : Math.abs(difTot) <= tolTot ? 'caiu' : 'diferenca';
      saida.push({ id: g.id, nome: g.nome, banco: g.banco, estimado: g.estimado, acumulado: g.acumulado, nota: g.nota, fimExtrato: g.fimExtrato,
        esperado: totE, caiu: totC, dif: difTot, sit: sitTot, cont: cont, dias: dias, relatorio: !!g.relatorio, comps: g.comps || null, naEntrega: g.naEntrega || 0, antEsp: antE, antCaiu: antK });
    });
    // entradas que não são venda nem entre empresas (para alguém olhar), juntas pelo texto sem números
    const outros = {}, internas = {}, saidas = {};
    arquivos.forEach(function (a) {
      if (!a.ok || a.tipo) return;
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
    arquivos.forEach(function (a) { if (!a.ok || a.tipo) return; if (a.ini && (!ini || a.ini < ini)) ini = a.ini; if (a.fim && (!fim || a.fim > fim)) fim = a.fim; });
    if (ini && fim && somaDias(ini, 30) < fim) fim = somaDias(ini, 30);
    return { de: ini, ate: fim };
  }

  const CNCX = { lerOfx: lerOfx, classificar: classificar, resumoArquivos: resumoArquivos, conferir: conferir, periodo: periodo, numero: numero,
    agendaReal: agendaReal, lerRecebiveis: lerRecebiveis, negsCredito: negsCredito, lerNegociacao: lerNegociacao, antecipacoes: antecipacoes, diaSicredi: diaSicredi, lerXlsx: lerXlsx, lerIfood: lerIfood, quartaDe: quartaDe, lerAds: lerAds, painelIfood: painelIfood, corInvest: corInvest };
  if (typeof module !== 'undefined' && module.exports) module.exports = CNCX; else raiz.CNCX = CNCX;
})(typeof window !== 'undefined' ? window : this);
