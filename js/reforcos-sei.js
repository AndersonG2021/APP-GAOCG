/**
 * GAOCG App - "Buscar reforços no SEI" (2026-12-15, pedido do usuário), na aba Notas de Empenho.
 *
 * Para cada processo das NEs escolhidas, a extensão GAOCG Conecta lê as Notas de Empenho da árvore
 * do SEI em segundo plano (SeiBridge.buscarReforcos). Aqui aparecem só os reforços que ainda não
 * estão no app, e a pessoa confere e marca quais anexar: nada é anexado sozinho.
 */
const ReforcosSei = (function () {
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const soDigitos_ = t => String(t || '').replace(/\D/g, '');
  const faltaAtender_ = g => Number(g.falta_atendido) > 0.005;

  /**
   * @param {object[]} alvos - NEs (grupos de listarNotasEmpenho) que a pessoa quer conferir
   * @param {object[]} todos - todas as NEs do app, para saber o que já está lançado
   * @param {Function} aoAnexar - chamada ao fechar a janela, quando algum reforço foi anexado
   */
  function abrir(alvos, todos, aoAnexar) {
    const umaSo = alvos.length === 1;
    const semProcesso = alvos.filter(g => !soDigitos_(g.sof_sei)).length;
    const comProcesso = alvos.filter(g => soDigitos_(g.sof_sei));
    const jaAtendidas = comProcesso.filter(g => !faltaAtender_(g)).length;
    let fechada = false, anexou = false;

    UI.abrirModal('Buscar reforços no SEI', `
      <div id="refSeiInicio">
        <p>A consulta roda em segundo plano, sem abrir telas do SEI. Você confere os reforços encontrados antes de anexar.</p>
        <p class="ajuda">Antes de começar, entre no SEI neste navegador, na unidade SES-GAOCG.</p>
        ${!umaSo && jaAtendidas ? `<label><input type="checkbox" id="refSeiTodas" /> Incluir também as NEs com todo o valor solicitado já atendido (${jaAtendidas})</label>` : ''}
        <p id="refSeiResumo"></p>
        ${semProcesso ? `<p class="aviso-divergencia">${semProcesso} NE(s) não têm número de processo na SOF e ficam fora da busca.</p>` : ''}
      </div>
      <div id="refSeiAndamento" class="oculto" role="status"><p id="refSeiTexto"></p><progress id="refSeiBarra" value="0" max="1" style="width:100%"></progress></div>
      <div id="refSeiResultado"></div>`,
      `<button class="botao" id="btnRefSeiFechar">Fechar</button><button class="botao primario" id="btnRefSeiAcao">Buscar</button>`,
      { grande: true });

    const el = id => document.getElementById(id);
    // Guardados agora: outra janela pode abrir enquanto a busca ainda responde.
    const andamento = el('refSeiAndamento'), texto = el('refSeiTexto'), barra = el('refSeiBarra'), resultado = el('refSeiResultado');
    const botao = el('btnRefSeiAcao'), chkTodas = el('refSeiTodas');
    UI.aoFecharModal(() => { fechada = true; if (anexou) aoAnexar(); });
    el('btnRefSeiFechar').addEventListener('click', UI.fecharModal);

    const escolhidas = () => comProcesso.filter(g => umaSo || faltaAtender_(g) || (chkTodas && chkTodas.checked));
    const processosDe = nes => {
      const mapa = new Map();
      nes.forEach(g => { if (!mapa.has(soDigitos_(g.sof_sei))) mapa.set(soDigitos_(g.sof_sei), g.sof_sei); });
      return Array.from(mapa.values());
    };
    const resumir = () => {
      const nes = escolhidas(), n = processosDe(nes).length;
      el('refSeiResumo').textContent = n ? `${nes.length} NE(s) em ${n} processo(s).` : 'Nenhuma NE para consultar.';
      botao.disabled = !n;
    };
    if (chkTodas) chkTodas.addEventListener('change', resumir);
    resumir();
    botao.onclick = buscar;

    const mostrar = (t, feito, total) => { texto.textContent = t; barra.max = total || 1; barra.value = feito; };

    async function buscar() {
      const nes = escolhidas(), processos = processosDe(nes);
      el('refSeiInicio').classList.add('oculto');
      andamento.classList.remove('oculto');
      let parar = false;
      // Conta como janela em uso: clicar fora minimiza (a busca continua) em vez de fechar e interromper.
      resultado.dispatchEvent(new Event('change', { bubbles: true }));
      botao.textContent = 'Parar busca';
      botao.onclick = () => { parar = true; botao.disabled = true; botao.textContent = 'Parando...'; };

      const achados = new Map(), ilegiveis = [], falhas = [];
      const numerosAlvo = new Set(nes.map(g => g.numero_ne));
      const foraDaBusca = new Set();
      let feitos = 0, erroGeral = '';
      for (const numero of processos) {
        if (parar || fechada) break;
        mostrar(`Consultando o processo ${numero} (${feitos + 1} de ${processos.length})...`, feitos, processos.length);
        const r = await SeiBridge.buscarReforcos(numero);
        if (!r.ok && r.parar) { erroGeral = r.erro; break; }
        feitos++;
        if (!r.ok) { falhas.push(numero + ': ' + (r.erro || 'sem resposta.')); continue; }
        if (r.pastasComErro) falhas.push(numero + ': ' + r.pastasComErro + ' pasta(s) da árvore não abriram.');
        r.documentos.forEach(d => {
          if (!d.ne) { ilegiveis.push({ processo: numero, nome: d.nome, erro: d.erro }); return; }
          const mae = todos.filter(g => g.numero_ne === d.ne.mae);
          if (mae.some(g => g.reforcos_agrupados.some(x => x.numero_ne_reforco === d.ne.numero))) return;
          if (!numerosAlvo.has(d.ne.mae)) { foraDaBusca.add(d.ne.numero + ' (NE ' + d.ne.mae + ')'); return; }
          if (achados.has(d.ne.numero)) return;
          achados.set(d.ne.numero, Object.assign({ processo: numero, unidade: mae[0] ? mae[0].unidade_nome : '', alerta: avisoDoReforco_(d, mae) }, d));
        });
      }
      if (fechada) return;
      mostrarResultado(Array.from(achados.values()), { ilegiveis, falhas, foraDaBusca: Array.from(foraDaBusca), erroGeral, feitos, total: processos.length });
    }

    /** Reforço lançado à mão, sem número, no mesmo mês: pode ser o mesmo documento. */
    function avisoDoReforco_(d, mae) {
      if (d.aviso) return d.aviso;
      const meses = d.ne.meses.map(m => m.mes);
      const semNumero = mae.some(g => g.reforcos_agrupados.some(x => !x.numero_ne_reforco && x.meses.some(m => meses.includes(Number(m.mes)))));
      if (semNumero) return 'Já há um reforço sem número neste mês no app. Confira se não é o mesmo.';
      return d.ne.cronogramaConfere ? '' : 'Os meses lidos não somam o total. Confira no SEI.';
    }

    function listaHtml_(titulo, itens) {
      return itens.length ? `<details><summary>${UI.escaparHtml(titulo)} (${itens.length})</summary><ul>${itens.map(i => `<li>${UI.escaparHtml(i)}</li>`).join('')}</ul></details>` : '';
    }

    function mostrarResultado(itens, r) {
      andamento.classList.add('oculto');
      const incompleta = r.feitos < r.total;
      const conclusao = itens.length ? `${itens.length} reforço(s) fora do app. Marque os que deseja anexar.`
        : r.feitos && !r.falhas.length && !r.ilegiveis.length ? 'Nenhum reforço novo encontrado.' : 'Nenhum reforço novo identificado.';
      resultado.innerHTML = `
        ${r.erroGeral ? `<p style="color:var(--vermelho)">${UI.escaparHtml(r.erroGeral)}</p>` : ''}
        ${incompleta ? `<p class="aviso-divergencia">Busca incompleta: ${r.feitos} de ${r.total} processo(s) consultado(s).</p>` : ''}
        ${r.feitos ? `<p>${conclusao}</p>` : ''}
        ${itens.length ? `<div style="overflow-x:auto"><table class="tabela">
          <thead><tr><th><input type="checkbox" id="refSeiMarcarTodos" aria-label="Marcar todos" /></th><th>Reforço</th><th>NE mãe</th><th>Unidade</th><th>Meses</th><th>Valor</th><th>Situação</th></tr></thead>
          <tbody>${itens.map(d => `<tr>
            <td><input type="checkbox" class="ref-sei-item" data-id="${UI.escaparHtml(d.id)}" aria-label="Anexar ${UI.escaparHtml(d.ne.numero)}" /></td>
            <td title="${UI.escaparHtml(d.nome)}"><strong>${UI.escaparHtml(d.ne.numero)}</strong></td>
            <td>${UI.escaparHtml(d.ne.mae)}</td>
            <td>${UI.escaparHtml(d.unidade || '-')}<br><span class="ajuda">${UI.escaparHtml(d.processo)}</span></td>
            <td>${d.ne.meses.map(m => `${MESES[m.mes - 1]}: ${UI.formatarMoeda(m.valor)}`).join('<br>') || '-'}</td>
            <td>${d.ne.total === null ? '-' : UI.formatarMoeda(d.ne.total)}</td>
            <td data-situacao="${UI.escaparHtml(d.id)}" style="white-space:normal">${d.alerta ? `<span class="aviso-divergencia">${UI.escaparHtml(d.alerta)}</span>` : 'Fora do app'}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${listaHtml_('Documentos que não consegui ler: confira no SEI e, se for reforço, use "+ Reforço"', r.ilegiveis.map(i => `${i.processo} - ${i.nome}: ${i.erro}`))}
        ${listaHtml_('Reforços de NEs que não entraram nesta busca ou não estão no app', r.foraDaBusca)}
        ${listaHtml_('Processos com problema na consulta', r.falhas)}`;

      if (!itens.length) {
        botao.disabled = false;
        botao.textContent = 'Buscar de novo';
        botao.onclick = () => { resultado.innerHTML = ''; buscar(); };
        return;
      }
      const caixas = Array.from(resultado.querySelectorAll('.ref-sei-item'));
      const todosChk = resultado.querySelector('#refSeiMarcarTodos');
      const marcadas = () => caixas.filter(c => c.checked && !c.disabled);
      const atualizar = () => {
        const livres = caixas.filter(c => !c.disabled);
        botao.textContent = `Anexar marcados (${marcadas().length})`;
        botao.disabled = !marcadas().length;
        todosChk.disabled = !livres.length;
        todosChk.checked = !!livres.length && livres.every(c => c.checked);
      };
      caixas.forEach(c => c.addEventListener('change', atualizar));
      todosChk.addEventListener('change', () => { caixas.forEach(c => { if (!c.disabled) c.checked = todosChk.checked; }); atualizar(); });
      atualizar();

      botao.onclick = async () => {
        const fila = marcadas();
        botao.disabled = true;
        todosChk.disabled = true;
        caixas.forEach(c => { c.disabled = true; });
        const resolvidas = new Set();
        andamento.classList.remove('oculto');
        for (let i = 0; i < fila.length && !fechada; i++) {
          const caixa = fila[i], celula = resultado.querySelector(`[data-situacao="${CSS.escape(caixa.dataset.id)}"]`);
          mostrar(`Anexando ${i + 1} de ${fila.length}... Fechar a janela interrompe os que faltam.`, i, fila.length);
          celula.textContent = 'Anexando...';
          const r2 = await SeiBridge.anexarReforco(caixa.dataset.id);
          const reg = r2.ok ? r2.dados : null;
          const certo = !!reg && (reg.resultado === 'anexado' || reg.resultado === 'ja_estava');
          if (certo) {
            resolvidas.add(caixa);
            caixa.checked = false;
            anexou = true;
            // Janela fechada durante este envio: a atualização da tela não pode ficar para trás.
            if (fechada) aoAnexar();
          }
          celula.innerHTML = certo
            ? `<span class="selo verde">${reg.resultado === 'anexado' ? 'Anexado' : 'Já estava no app'}</span>${reg.motivo ? '<br>' + UI.escaparHtml(reg.motivo) : ''}`
            : `<span class="selo vermelho">Não anexado</span><br>${UI.escaparHtml(reg ? reg.motivo : r2.erro || 'A extensão não respondeu.')}`;
        }
        andamento.classList.add('oculto');
        caixas.forEach(c => { c.disabled = resolvidas.has(c); });
        atualizar();
      };
    }
  }

  return { abrir };
})();
