// Visita da gestão (29/11/2026, servidor 2026-11-30-a, recurso visitaGestao): ranking, detalhe da visita e documento para assinatura.
// Usado pelo regional.html (GDI e Robson) e pelo placar.html (gerente). Só desenha; quem busca os dados é a página.
(function () {
  if (window.VISITA) return;
  const css = `
  .vis-faixa-verde{color:var(--d-green,#2ecc71)} .vis-faixa-amarelo{color:var(--d-yellow,#f1c40f)} .vis-faixa-vermelho{color:var(--d-danger,#ff4444)}
  .vis-bg-verde{background:rgba(46,204,113,.14);border-color:var(--d-green,#2ecc71)!important}
  .vis-bg-amarelo{background:rgba(241,196,15,.14);border-color:var(--d-yellow,#f1c40f)!important}
  .vis-bg-vermelho{background:rgba(255,68,68,.14);border-color:var(--d-danger,#ff4444)!important}
  .vis-rank{width:100%;border-collapse:collapse;font-size:.85rem}
  .vis-rank th{text-align:left;font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--d-muted,#999);padding:6px 6px;border-bottom:1px solid var(--d-line,#333)}
  .vis-rank td{padding:9px 6px;border-bottom:1px solid var(--d-line,#333);vertical-align:middle}
  .vis-rank tr.minha td{background:rgba(255,208,0,.08);font-weight:700}
  .vis-rank tr.clic{cursor:pointer}
  .vis-rank .num{font-weight:800;font-size:1rem;white-space:nowrap}
  .vis-pos{display:inline-flex;width:24px;height:24px;border-radius:50%;align-items:center;justify-content:center;background:var(--d-card-2,#222);font-weight:800;font-size:.75rem}
  .vis-evo{font-size:.75rem;font-weight:700;white-space:nowrap}
  .vis-cab{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:.82rem;color:var(--d-text2,#ccc);margin:6px 0 10px}
  .vis-nota{font-family:'Space Grotesk',Inter,Arial,sans-serif;font-size:2.6rem;font-weight:800;line-height:1}
  .vis-blocos{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin:12px 0}
  .vis-bloco{border:1px solid var(--d-line,#333);border-radius:12px;padding:10px}
  .vis-bloco b{display:block;font-size:.78rem;line-height:1.25;margin-bottom:4px}
  .vis-bloco span{font-weight:800;font-size:1.15rem}
  .vis-bloco small{display:block;font-size:.68rem;color:var(--d-muted,#999)}
  .vis-crit{background:rgba(255,68,68,.14);border:2px solid var(--d-danger,#ff4444);border-radius:12px;padding:10px 12px;margin:10px 0;font-size:.85rem;color:var(--d-t-err,#ff8a8a);font-weight:700}
  .vis-ponto{border:1px solid var(--d-line,#333);border-left:4px solid var(--d-danger,#ff4444);border-radius:10px;padding:10px 12px;margin:8px 0;font-size:.84rem}
  .vis-ponto .q{color:var(--d-muted,#999);font-size:.72rem;text-transform:uppercase;font-weight:700;margin-top:6px}
  .vis-it{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px dashed var(--d-line,#333);font-size:.82rem}
  .vis-it em{font-style:normal;font-weight:800;white-space:nowrap}
  .vis-sec{font-size:.72rem;text-transform:uppercase;letter-spacing:.05em;font-weight:800;color:var(--d-gold,#FFD000);margin:14px 0 4px}
  .vis-foto{color:var(--d-gold,#FFD000);font-weight:700;font-size:.78rem}
  .vis-modal{position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:16px;-webkit-overflow-scrolling:touch}
  .vis-modal .caixa{background:var(--d-card,#14161c);color:var(--d-text,#fff);border:1px solid var(--d-line,#333);border-radius:16px;max-width:720px;width:100%;padding:18px;margin:auto 0}
  .vis-modal .fechar{float:right;background:none;border:1px solid var(--d-line,#333);color:var(--d-text,#fff);border-radius:10px;padding:8px 12px;font-weight:700;cursor:pointer}
  .vis-btn{display:block;width:100%;padding:13px;border-radius:12px;border:none;font-weight:800;font-size:.92rem;cursor:pointer;margin-top:10px}
  .vis-btn.sec{background:var(--d-card-2,#222);color:var(--d-text,#fff);border:1px solid var(--d-line,#333)}
  @media(max-width:420px){.vis-rank .esc{display:none}.vis-nota{font-size:2.2rem}}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = n => n == null ? '—' : String(n).replace('.', ',');
  function faixa(n, f) { f = f || { verde: 85, amarelo: 70 }; return n == null ? '' : (n >= f.verde ? 'verde' : (n >= f.amarelo ? 'amarelo' : 'vermelho')); }
  const bola = fx => fx === 'verde' ? '🟢' : (fx === 'amarelo' ? '🟡' : (fx === 'vermelho' ? '🔴' : '⚪'));
  function evo(e) { if (e == null) return '<span class="vis-evo" style="color:var(--d-muted,#999)">—</span>'; if (e > 0) return '<span class="vis-evo vis-faixa-verde">▲ ' + num(e) + '</span>'; if (e < 0) return '<span class="vis-evo vis-faixa-vermelho">▼ ' + num(Math.abs(e)) + '</span>'; return '<span class="vis-evo" style="color:var(--d-muted,#999)">= 0</span>'; }

  // ranking: [{unidade, posicao, media3, ultima, ultimaDia, evolucao, faixa, faixaUltima, visitas}]
  function rankingHtml(lista, op) {
    op = op || {};
    if (!lista || !lista.length) return '<div style="color:var(--d-muted,#999);font-size:.85rem">Nenhuma visita lançada ainda.</div>';
    return '<table class="vis-rank"><thead><tr><th>#</th><th>Loja</th><th>Média 3</th><th>Última</th><th class="esc">Evolução</th></tr></thead><tbody>' +
      lista.map(x => {
        const clic = op.aoClicar && (op.tudo || x.unidade === op.minha) && x.visitas;
        return '<tr class="' + (x.unidade === op.minha ? 'minha ' : '') + (clic ? 'clic' : '') + '"' + (clic ? ' onclick="' + op.aoClicar + '(\'' + esc(x.unidade).replace(/'/g, "\\'") + '\')"' : '') + '>' +
          '<td>' + (x.posicao ? '<span class="vis-pos">' + x.posicao + '</span>' : '') + '</td>' +
          '<td>' + esc(x.unidade) + (x.ultimaDia ? '<div style="font-size:.68rem;color:var(--d-muted,#999);font-weight:400">' + esc(x.ultimaDia) + ' · ' + x.visitas + ' visita(s)</div>' : '<div style="font-size:.68rem;color:var(--d-muted,#999);font-weight:400">sem visita</div>') + '</td>' +
          '<td class="num vis-faixa-' + (x.faixa || '') + '">' + bola(x.faixa) + ' ' + num(x.media3) + '</td>' +
          '<td class="num vis-faixa-' + (x.faixaUltima || '') + '">' + num(x.ultima) + '</td>' +
          '<td class="esc">' + evo(x.evolucao) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div style="font-size:.7rem;color:var(--d-muted,#999);margin-top:8px">🟢 85 ou mais · 🟡 70 a 84 · 🔴 abaixo de 70. Média das 3 últimas visitas.</div>';
  }

  // detalhe completo de uma visita (visCompleta do servidor)
  function detalheHtml(v, f) {
    const fx = faixa(v.nota, f), itens = v.itens || [];
    const pontos = itens.filter(i => typeof i.nota === 'number' && i.nota <= 2);
    const fortes = (v.blocos || []).filter(b => b.nota != null && b.nota >= 85).map(b => b.nome);
    let h = '<div class="vis-cab"><span>🏪 <b>' + esc(v.unidade) + '</b></span><span>📅 ' + esc(v.dia) + ' ' + esc(v.hora) + '</span><span>👤 ' + esc(v.visitante) + '</span><span>' + (v.tipo === 'surpresa' ? '🤫 Surpresa' : '📣 Anunciada') + '</span><span>👔 Gerente do turno: ' + esc(v.gerenteTurno) + '</span></div>';
    h += '<div style="display:flex;align-items:baseline;gap:8px"><span class="vis-nota vis-faixa-' + fx + '">' + num(v.nota) + '</span><span style="color:var(--d-muted,#999)">de 100 ' + bola(fx) + '</span></div>';
    if ((v.criticos || []).length) h += '<div class="vis-crit">🚨 ITEM CRÍTICO FORA DO PADRÃO (o bloco ficou zerado):<br>' + v.criticos.map(esc).join('<br>') + '</div>';
    h += '<div class="vis-blocos">' + (v.blocos || []).map(b => '<div class="vis-bloco vis-bg-' + (b.nota == null ? '' : faixa(b.nota, f)) + '"><b>' + esc(b.nome) + '</b><span class="vis-faixa-' + (b.nota == null ? '' : faixa(b.nota, f)) + '">' + (b.nota == null ? '—' : num(b.nota)) + '</span><small>peso ' + b.peso + (b.zerado ? ' · zerado' : '') + '</small></div>').join('') + '</div>';
    if (fortes.length) h += '<div class="vis-sec">👏 Pontos fortes</div><div style="font-size:.84rem">' + fortes.map(esc).join(' · ') + '</div>';
    if (pontos.length) {
      h += '<div class="vis-sec">🔧 Pontos a corrigir (' + pontos.length + ')</div>' + pontos.map(p => '<div class="vis-ponto"><b>' + esc(p.bloco) + ' › ' + esc(p.item) + '</b> <span class="vis-faixa-vermelho" style="font-weight:800">nota ' + p.nota + '</span>' + (p.critico ? ' <span style="background:var(--d-danger,#f44);color:#fff;border-radius:10px;padding:1px 7px;font-size:.66rem;font-weight:800">CRÍTICO</span>' : '') +
        '<div class="q">O que foi encontrado</div>' + esc(p.obs) + '<div class="q">O que fazer</div>' + esc(p.fazer) +
        '<div class="q">Responsável · prazo</div>' + esc(p.responsavel) + ' · até ' + esc(p.prazo) + (p.foto ? ' · <a class="vis-foto" href="' + esc(p.foto) + '" target="_blank" rel="noopener">📷 ver foto</a>' : '') + '</div>').join('');
    }
    const comb = itens.filter(i => i.combinado);
    if (comb.length) h += '<div class="vis-sec">🎯 Combinado com o gerente sobre os números</div>' + comb.map(c => '<div class="vis-ponto" style="border-left-color:var(--d-gold,#FFD000)"><b>' + esc(c.item) + '</b><div class="q">Prazo</div>até ' + esc(c.prazo) + '</div>').join('');
    if (v.obs) h += '<div class="vis-sec">📝 Observações da visita</div><div style="font-size:.84rem;white-space:pre-wrap">' + esc(v.obs) + '</div>';
    const porBloco = {}; itens.filter(i => !i.combinado).forEach(i => { (porBloco[i.bloco || 'Outros'] = porBloco[i.bloco || 'Outros'] || []).push(i); });
    h += '<details style="margin-top:12px"><summary style="cursor:pointer;font-weight:700;font-size:.85rem">Ver todos os itens (' + itens.length + ')</summary>' +
      Object.keys(porBloco).map(b => '<div class="vis-sec">' + esc(b) + '</div>' + porBloco[b].map(i => '<div class="vis-it"><span>' + esc(i.item) + (i.obs && i.nota > 2 ? '<br><small style="color:var(--d-muted,#999)">' + esc(i.obs) + '</small>' : '') + (i.foto && i.nota > 2 ? ' <a class="vis-foto" href="' + esc(i.foto) + '" target="_blank" rel="noopener">📷</a>' : '') + '</span><em class="vis-faixa-' + (typeof i.nota === 'number' ? (i.nota >= 4 ? 'verde' : (i.nota === 3 ? 'amarelo' : 'vermelho')) : '') + '">' + (i.nota === 'na' ? 'N/A' : (i.nota == null ? '—' : i.nota + '/5')) + '</em></div>').join('')).join('') + '</details>';
    h += '<div style="font-size:.78rem;margin-top:12px;color:' + (v.ciencia === 'ciente' ? 'var(--d-green,#2ecc71)' : 'var(--d-yellow,#f1c40f)') + ';font-weight:700">' + (v.ciencia === 'ciente' ? '✅ Ciência do gerente: ' + esc(v.cienciaPor) + ' em ' + esc(v.cienciaEm) : '⏳ Esperando a ciência do gerente no placar') + '</div>';
    return h;
  }

  function modal(html) {
    let m = document.getElementById('visModal');
    if (!m) { m = document.createElement('div'); m.id = 'visModal'; m.className = 'vis-modal'; m.addEventListener('click', e => { if (e.target === m) fechar(); }); document.body.appendChild(m); }
    m.innerHTML = '<div class="caixa"><button class="fechar" onclick="VISITA.fechar()">✕ Fechar</button>' + html + '</div>'; m.style.display = 'flex'; document.body.style.overflow = 'hidden';
  }
  function fechar() { const m = document.getElementById('visModal'); if (m) m.style.display = 'none'; document.body.style.overflow = ''; }

  // documento para assinatura (A4, com a logo)
  function imprimir(v, f) {
    const logo = new URL('logo-emblema.png', location.href).href, itens = v.itens || [];
    const pontos = itens.filter(i => typeof i.nota === 'number' && i.nota <= 2);
    const fortes = (v.blocos || []).filter(b => b.nota != null && b.nota >= 85).map(b => b.nome);
    const cor = n => { const x = faixa(n, f); return x === 'verde' ? '#1e8e4e' : (x === 'amarelo' ? '#b8860b' : '#c0392b'); };
    const html = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Relatório de visita · ' + esc(v.unidade) + ' · ' + esc(v.dia) + '</title><style>' +
      '@page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;color:#111;font-size:11.5px;margin:0}h1{font-size:18px;margin:0}h2{font-size:12.5px;margin:14px 0 6px;color:#B5121B;text-transform:uppercase;letter-spacing:.04em}' +
      '.topo{display:flex;align-items:center;gap:12px;border-bottom:3px solid #B5121B;padding-bottom:8px}.topo img{width:54px}.cab td{padding:2px 10px 2px 0}table.t{width:100%;border-collapse:collapse}table.t th,table.t td{border:1px solid #ccc;padding:5px 6px;text-align:left}table.t th{background:#f4f4f4}' +
      '.nota{font-size:30px;font-weight:800}.crit{border:2px solid #c0392b;background:#fdecea;padding:8px;font-weight:700;margin:8px 0}.ass{display:flex;gap:30px;margin-top:40px}.ass div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}.peq{font-size:10px;color:#555}</style></head><body>' +
      '<div class="topo"><img src="' + logo + '" alt="Dina Pizza"><div><h1>Relatório de visita à loja</h1><div class="peq">Dina Pizza Gastronomia</div></div></div>' +
      '<table class="cab" style="margin-top:10px"><tr><td><b>Loja:</b> ' + esc(v.unidade) + '</td><td><b>Data:</b> ' + esc(v.dia) + ' ' + esc(v.hora) + '</td><td><b>Visita:</b> ' + (v.tipo === 'surpresa' ? 'surpresa' : 'anunciada') + '</td></tr><tr><td><b>Quem visitou:</b> ' + esc(v.visitante) + '</td><td colspan="2"><b>Gerente do turno:</b> ' + esc(v.gerenteTurno) + '</td></tr></table>' +
      '<h2>Nota da loja</h2><div class="nota" style="color:' + cor(v.nota) + '">' + num(v.nota) + ' <span style="font-size:13px;color:#555">de 100</span></div>' +
      ((v.criticos || []).length ? '<div class="crit">ITEM CRÍTICO FORA DO PADRÃO (bloco zerado): ' + v.criticos.map(esc).join('; ') + '</div>' : '') +
      '<table class="t" style="margin-top:8px"><tr><th>Bloco</th><th>Peso</th><th>Nota</th></tr>' + (v.blocos || []).map(b => '<tr><td>' + esc(b.nome) + '</td><td>' + b.peso + '</td><td style="font-weight:700;color:' + (b.nota == null ? '#555' : cor(b.nota)) + '">' + (b.nota == null ? '—' : num(b.nota)) + (b.zerado ? ' (zerado)' : '') + '</td></tr>').join('') + '</table>' +
      '<h2>Pontos fortes</h2><div>' + (fortes.length ? fortes.map(esc).join(' · ') : '—') + '</div>' +
      '<h2>Pontos a corrigir</h2>' + (pontos.length ? '<table class="t"><tr><th>Item</th><th>Nota</th><th>O que foi encontrado</th><th>O que fazer</th><th>Responsável</th><th>Prazo</th></tr>' + pontos.map(p => '<tr><td>' + esc(p.bloco) + ' › ' + esc(p.item) + (p.critico ? ' <b style="color:#c0392b">(crítico)</b>' : '') + '</td><td>' + p.nota + '</td><td>' + esc(p.obs) + '</td><td>' + esc(p.fazer) + '</td><td>' + esc(p.responsavel) + '</td><td>' + esc(p.prazo) + '</td></tr>').join('') + '</table>' : '<div>Nenhum.</div>') +
      (itens.some(i => i.combinado) ? '<h2>Combinado com o gerente sobre os números</h2><table class="t"><tr><th>Combinado</th><th>Prazo</th></tr>' + itens.filter(i => i.combinado).map(c => '<tr><td>' + esc(c.item) + '</td><td>' + esc(c.prazo) + '</td></tr>').join('') + '</table>' : '') +
      (v.obs ? '<h2>Observações</h2><div style="white-space:pre-wrap">' + esc(v.obs) + '</div>' : '') +
      '<p class="peq" style="margin-top:14px">' + (v.ciencia === 'ciente' ? 'Ciência digital no placar: ' + esc(v.cienciaPor) + ' em ' + esc(v.cienciaEm) + '.' : 'Ciência digital no placar: pendente.') + ' Para advertência formal vale este documento assinado.</p>' +
      '<div class="ass"><div>Gerente da loja<br><span class="peq">' + esc(v.gerenteTurno) + '</span></div><div>Quem visitou<br><span class="peq">' + esc(v.visitante) + '</span></div></div>' +
      '<script>window.onload=function(){setTimeout(function(){window.print();},300);}<\/script></body></html>';
    const w = window.open('', '_blank');
    if (!w) { alert('O navegador bloqueou a janela do documento. Permita janelas deste site e tente de novo.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  window.VISITA = { faixa, bola, num, esc, evo, rankingHtml, detalheHtml, modal, fechar, imprimir };
})();
