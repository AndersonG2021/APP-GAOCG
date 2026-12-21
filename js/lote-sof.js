/**
 * GAOCG App - Lote de SOFs (2026-12-21, pedido do usuário), aba "Lote" da tela SOF.
 *
 * A pessoa adiciona várias SOFs, corrige à vontade e só depois envia ao SEI, na hora ou em data e hora
 * programadas. As linhas ficam no servidor, fora da lista oficial (não contam em total nem relatório), e
 * viram SOF no envio. Cada um vê o seu lote; o gerente, todos. Contas e textos: SofRapida.interno.
 */
const LoteSof = (function () {
  const esc = v => UI.escaparHtml(v);
  const calc = () => SofRapida.interno;
  const reais = n => 'R$ ' + calc().dinheiro(n);
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  const PROCESSO = /^\d{10}\.\d{6}\/\d{4}-\d{2}$/;
  const CHAVE_EMAIL = 'gaocg_email_avisos_sof';

  let unidades = [];
  let dados = { itens: [], enviadas: [], programacoes: [] };
  let marcadas = new Set();
  let daqui = []; // programações guardadas na extensão deste computador
  let aba = 'lista';
  let ocupado = false;

  const painel = () => document.getElementById('painelLoteSof');
  const linhaDe = id => dados.itens.find(l => l.id === id);
  const programacaoDe = l => dados.programacoes.find(p => p.id === l.programacao_id) || null;
  const quandoTexto = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const diaIso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const periodo = est => [est.ini, est.fim].map(d => d.split('-').reverse().slice(0, 2).join('/')).join(' a ');

  /** SOFs que criam (ou criaram) um processo e podem ceder o número a outras: ver `pais` em js/sof-rapida.js. */
  function pais() {
    const p = {};
    dados.itens.filter(l => l.estado.proc === 'novo').forEach(l => {
      const u = unidades.find(x => String(x.id) === String(l.estado.unidadeId));
      p[l.id] = { rotulo: (u ? u.nome : 'Unidade') + ' - ' + l.estado.objeto + (l.estado.ini ? ' (' + periodo(l.estado) + ')' : ''), sofId: '', sei: '' };
    });
    // A que criaria o processo passou a usar um que já existe: quem depende dela vai para o mesmo.
    dados.itens.filter(l => l.estado.proc === 'existe' && dados.itens.some(o => o.estado.proc === 'mesmo' && o.estado.mesmoDe === l.id))
      .forEach(l => { p[l.id] = { rotulo: 'Processo ' + (l.estado.processo || 'a informar'), sofId: '', sei: PROCESSO.test(l.estado.processo) ? l.estado.processo : '' }; });
    dados.enviadas.forEach(x => { p[x.id] = { rotulo: 'SOF ' + x.sof_id + ' (já enviada)', sofId: x.sof_id, sei: x.sei }; });
    return p;
  }

  async function carregar() {
    dados = await Api.chamar('listarLote', {}, { semSpinner: true });
    marcadas = new Set(Array.from(marcadas).filter(linhaDe));
    calc().definirPais(pais());
    contar();
  }

  function contar() {
    const el = document.getElementById('contaLoteSof');
    if (el) el.textContent = dados.itens.length ? '(' + dados.itens.length + ')' : '';
  }

  /** Usado também pela janela Nova SOF, que oferece "o mesmo processo de outra SOF do lote". */
  async function prepararBase(lista) {
    unidades = lista;
    try { await carregar(); } catch (err) { dados = { itens: [], enviadas: [], programacoes: [] }; }
    await SofRapida.preparar(unidades, pais());
  }

  /** Chamado por TelaSof.render: abas e contagem. */
  function ligar(lista) {
    unidades = lista;
    aba = 'lista';
    marcadas.clear();
    document.querySelectorAll('[data-aba-sof]').forEach(b => b.addEventListener('click', () => trocarAba(b.dataset.abaSof)));
    painel().addEventListener('click', clicar);
    painel().addEventListener('change', mudar);
    carregar().catch(() => {});
  }

  // A hora de um envio programado passou com o app aberto: mostra o que aconteceu com ele.
  setInterval(() => {
    if (aba !== 'lote' || document.hidden || !painel()) return;
    if (!dados.programacoes.some(p => !p.perdida && new Date(p.quando) <= Date.now())) return;
    recarregar();
    FilaSei.acompanhar();
  }, 20000);

  function trocarAba(qual) {
    aba = qual;
    document.querySelectorAll('[data-aba-sof]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.abaSof === aba)));
    document.getElementById('painelListaSof').classList.toggle('oculto', aba !== 'lista');
    painel().classList.toggle('oculto', aba !== 'lote');
    if (aba === 'lote') abrirAba();
  }

  async function abrirAba() {
    painel().innerHTML = '<p class="ajuda">Carregando o lote...</p>';
    try {
      await carregar();
      await SofRapida.preparar(unidades, pais());
      daqui = (await SeiBridge.filaConsultar()).programacoes || [];
      pintar();
    } catch (err) {
      if (painel()) painel().innerHTML = `<div class="srap-nota srap-alerta">${esc(/desconhecida/.test(err.message) ? 'O servidor do app ainda não tem o Lote: falta publicar a atualização dele.' : err.message)}</div>`;
    }
  }

  async function recarregar() {
    if (!painel()) return;
    try { await carregar(); } catch (err) { return; }
    if (aba === 'lote' && painel().querySelector('.lote-topo')) repintar();
  }

  /* ======================= tela ======================= */

  function situacao(l, r) {
    const p = programacaoDe(l);
    if (p && p.perdida) return { selo: 'vermelho', texto: 'Horário passou', det: 'Não foi enviada em ' + quandoTexto(p.quando) + '. Envie agora ou programe outra hora.' };
    if (r.faltas.length) return { selo: 'amarelo', texto: 'Falta preencher', det: r.faltas.join(', ') };
    if (p) return { selo: 'azul', texto: 'Programada', det: quandoTexto(p.quando) + (daqui.includes(p.id) ? '' : '. O envio sai do computador em que foi programado.') };
    if (r.textoAntigo) return { selo: 'amarelo', texto: 'Confira o texto', det: 'O texto não cita o total atual.' };
    return { selo: 'verde', texto: 'Pronta', det: '' };
  }

  function processoHtml(l, listaPais) {
    const est = l.estado;
    const ids = Object.keys(listaPais).filter(id => id !== l.id && (!listaPais[id].sofId || id === est.mesmoDe));
    const valor = est.proc === 'mesmo' ? 'mesmo:' + est.mesmoDe : est.proc;
    const op = (v, t) => `<option value="${esc(v)}" ${v === valor ? 'selected' : ''}>${esc(t)}</option>`;
    return `<select data-campo="proc" aria-label="Processo">${est.proc === 'mesmo' && !listaPais[est.mesmoDe] ? '<option value="" selected disabled>Selecione...</option>' : ''}
        ${op('existe', 'Já existe')}${op('novo', 'Criar um novo')}
        ${ids.length ? `<optgroup label="O mesmo de">${ids.map(id => op('mesmo:' + id, listaPais[id].rotulo)).join('')}</optgroup>` : ''}</select>
      ${est.proc === 'existe' ? `<input data-campo="processo" aria-label="Número do processo" placeholder="0000000000.000000/0000-00" value="${esc(est.processo)}" />` : ''}`;
  }

  /* Blocos de assinatura da sigla aberta no SEI (null enquanto lê). */
  let blocos = null, lendoBlocos = false;
  async function carregarBlocos() {
    if (lendoBlocos) return;
    lendoBlocos = true;
    const r = await SeiBridge.listarBlocos();
    lendoBlocos = false;
    const mudou = JSON.stringify(r) !== JSON.stringify(blocos);
    blocos = r;
    if (mudou && painel() && painel().querySelector('.lote-topo')) repintar();
  }

  /** "Bloco para todas": vale para as marcadas ou, sem marca, para o lote inteiro. */
  async function blocoParaTodas(valor) {
    const alvo = dados.itens.filter(l => !marcadas.size || marcadas.has(l.id));
    alvo.forEach(l => { l.estado = calc().alterarLinha(l.estado, { bloco: valor }); });
    try {
      await gravar(alvo);
      repintar();
    } catch (err) {
      UI.toast(err.message, 'erro');
      await recarregar();
      if (painel()) pintar();
    }
  }

  async function conferirBloco_(ids, fila) {
    if (!fila.blocos && ids.some(id => (linhaDe(id) || { estado: {} }).estado.bloco)) {
      throw new Error('Para incluir em bloco, atualize a extensão GAOCG Conecta para a versão 0.75.0. Nada foi enviado.');
    }
  }

  function linhaHtml(l, listaPais) {
    const est = l.estado;
    const r = calc().resumo(est);
    const s = situacao(l, r);
    const acao = (a, t) => `<button type="button" class="srap-link" data-l="${a}">${t}</button>`;
    const dono = Auth.ehGerente() && l.usuario_id !== Auth.usuario().id ? `<div class="lote-det">De ${esc(l.usuario_nome || l.usuario_id)}</div>` : '';
    return `<tr data-linha="${esc(l.id)}">
      <td><input type="checkbox" data-l="marcar" ${marcadas.has(l.id) ? 'checked' : ''} aria-label="Marcar ${esc(r.unidade + ', ' + r.objeto)}" /></td>
      <td><strong>${esc(r.unidade)}</strong><div class="lote-det">${esc(r.objeto)}</div>${dono}
        ${r.repetida ? `<div class="lote-det lote-atencao">Já existe SOF igual: ${esc(r.repetida)}</div>` : ''}
        <div class="lote-acoes">${acao('editar', 'Editar')}${acao('duplicar', 'Duplicar')}${l.programacao_id ? acao('cancelar', 'Cancelar programação') : ''}${acao('excluir', 'Excluir')}</div></td>
      <td><span class="selo ${s.selo}">${s.texto}</span>${s.det ? `<div class="lote-det">${esc(s.det)}</div>` : ''}</td>
      <td>${r.blocos === 1 ? `<input data-campo="valor" type="text" inputmode="decimal" class="campo-moeda" aria-label="Valor mensal" placeholder="0,00" value="${r.valor ? calc().dinheiro(r.valor) : ''}" />` : `${reais(r.valor)}<div class="lote-det">Soma de ${r.blocos} objetos: altere em Editar</div>`}
        <div class="lote-det">Total: ${reais(r.total)}</div></td>
      <td><input data-campo="ini" type="date" aria-label="Início do período" value="${esc(est.ini)}" /><input data-campo="fim" type="date" aria-label="Fim do período" value="${esc(est.fim)}" /></td>
      <td>${processoHtml(l, listaPais)}</td>
      <td><select data-campo="bloco" aria-label="Bloco de assinatura">${SeiBridge.opcoesBlocosHtml(blocos, est.bloco)}</select></td></tr>`;
  }

  function pintar() {
    const alvo = painel();
    if (!alvo) return;
    const listaPais = pais();
    calc().definirPais(listaPais);
    const itens = dados.itens;
    alvo.innerHTML = `
      <div class="lote-topo"><p class="ajuda">Nada vai ao SEI até você enviar. Corrija direto na linha ou em Editar.</p>
        ${itens.length ? `<label class="lote-bloco">${marcadas.size ? 'Bloco para as marcadas' : 'Bloco para todas'}
          <select data-todas="bloco"><option value="__" selected disabled>Selecione...</option>${SeiBridge.opcoesBlocosHtml(blocos, '')}</select></label>` : ''}
        <span class="lote-botoes"><button type="button" class="botao" data-l="uma">+ Adicionar uma</button><button type="button" class="botao" data-l="varias">+ Adicionar várias</button></span></div>
      ${!itens.length ? '<div class="srap-nota lote-vazio">O lote está vazio. Adicione as SOFs que você quer preparar.</div>' : `
      <div class="lote-rolagem"><table class="lote-tabela">
        <thead><tr><th><input type="checkbox" data-l="todas" aria-label="Marcar todas" ${marcadas.size === itens.length ? 'checked' : ''} /></th><th>Unidade e objeto</th><th>Situação</th><th>Valor mensal</th><th>Período</th><th>Processo</th><th>Bloco de assinatura</th></tr></thead>
        <tbody>${itens.map(l => linhaHtml(l, listaPais)).join('')}</tbody></table></div>
      <div class="lote-rodape" id="loteRodape"></div>`}`;
    pintarRodape();
    if (itens.length) carregarBlocos();
  }

  function pintarRodape() {
    const el = document.getElementById('loteRodape');
    if (!el) return;
    const n = marcadas.size;
    const total = Array.from(marcadas).reduce((s, id) => s + calc().resumo(linhaDe(id).estado).total, 0);
    el.innerHTML = `<span>${n ? plural(n, 'marcada', 'marcadas') + ', total de ' + reais(total) : 'Marque as SOFs que quer enviar.'}</span>
      <span class="lote-botoes"><button type="button" class="botao" data-l="excluir-marcadas" ${n ? '' : 'disabled'}>Excluir</button>
      <button type="button" class="botao primario" data-l="enviar" ${n ? '' : 'disabled'}>Enviar ${n || ''} ao SEI</button></span>`;
  }

  /** Redesenha sem tirar o cursor do campo nem apagar o que está sendo digitado. */
  function repintar() {
    const f = document.activeElement;
    const tr = f && f.closest && f.closest('#painelLoteSof [data-linha]');
    const onde = tr && f.dataset.campo ? [tr.dataset.linha, f.dataset.campo] : null;
    if (onde && f.tagName === 'INPUT' && f.value !== f.defaultValue) return; // a tela se atualiza quando este campo mudar
    pintar();
    const novo = onde && painel().querySelector(`[data-linha="${onde[0]}"] [data-campo="${onde[1]}"]`);
    if (novo) novo.focus();
  }

  /* ======================= gravar ======================= */

  let vez = Promise.resolve(); // uma gravação por vez: a versão da linha muda a cada uma

  /** linhas: [{ id, estado }], novas ou do lote. A versão vale a de quando chega a vez dela. */
  function gravar(linhas, dataIso) {
    const passo = vez.then(async () => {
      const r = await Api.chamar('salvarLote', {
        itens: linhas.map(l => {
          const atual = linhaDe(l.id);
          const p = atual && programacaoDe(atual);
          return { id: l.id, versao: atual ? atual.versao : 0, estado: l.estado, envio: calc().envioDaLinha(l.estado, dataIso || (p && !p.perdida ? diaIso(new Date(p.quando)) : '')) };
        })
      }, { semSpinner: true });
      r.itens.forEach(s => {
        const atual = linhaDe(s.id);
        const pedida = linhas.find(l => l.id === s.id);
        if (!atual) dados.itens.push(Object.assign({ usuario_nome: '' }, s));
        // `pedida === atual`: mudança direto na linha, que pode ter mudado de novo durante a gravação.
        else Object.assign(atual, { versao: s.versao, programacao_id: s.programacao_id }, pedida === atual ? {} : { estado: s.estado });
      });
      calc().definirPais(pais());
      contar();
    });
    vez = passo.catch(() => {});
    return passo;
  }

  /** Da janela Nova SOF / Editar. Devolve o id da linha. */
  async function guardar(id, estado) {
    if (id && !linhaDe(id)) throw new Error('Esta SOF não está mais no lote. Ela pode ter sido enviada ou excluída.');
    const nova = id || crypto.randomUUID();
    await gravar([{ id: nova, estado }]);
    if (aba === 'lote') pintar();
    return nova;
  }

  async function mudar(ev) {
    const t = ev.target;
    if (t.dataset.todas === 'bloco') { blocoParaTodas(t.value); return; }
    const campo = t.dataset.campo;
    const tr = t.closest('[data-linha]');
    if (!campo || !tr) return;
    const linha = linhaDe(tr.dataset.linha);
    let m = {};
    if (campo === 'valor') {
      const v = t.value.trim() ? UI.parseValorBr(t.value) : 0;
      if (v === null || v < 0) { UI.toast('Valor inválido.', 'erro'); return; }
      m.valor = v;
    } else if (campo === 'proc') {
      const [proc, mesmoDe] = t.value.split(':');
      if (proc === 'mesmo' && dados.itens.some(l => l.estado.proc === 'mesmo' && l.estado.mesmoDe === linha.id)) {
        UI.toast('Outra SOF do lote usa o processo desta. Mude aquela primeiro.', 'erro');
        pintar();
        return;
      }
      m = { proc, mesmoDe: mesmoDe || '' };
    } else m[campo] = t.value.trim();
    linha.estado = calc().alterarLinha(linha.estado, m);
    calc().definirPais(pais());
    t.defaultValue = t.value;
    try {
      await gravar([linha]);
      repintar();
    } catch (err) {
      UI.toast(err.message, 'erro');
      await recarregar();
      if (painel()) pintar();
    }
  }

  /* ======================= ações ======================= */

  async function clicar(ev) {
    const b = ev.target.closest('[data-l]');
    if (!b) return;
    const tr = b.closest('[data-linha]');
    const id = tr ? tr.dataset.linha : '';
    const acao = b.dataset.l;
    if (acao === 'marcar') { if (b.checked) marcadas.add(id); else marcadas.delete(id); pintarRodape(); return; }
    if (acao === 'todas') { marcadas = new Set(b.checked ? dados.itens.map(l => l.id) : []); pintar(); return; }
    if (ocupado) return;
    ocupado = true;
    try {
      await vez; // o que foi digitado na linha precisa estar gravado
      if (acao === 'uma') await SofRapida.abrir(unidades);
      else if (acao === 'varias') abrirVarias();
      else if (acao === 'editar') await editar(id);
      else if (acao === 'duplicar') await duplicar(id);
      else if (acao === 'excluir') await excluir([id]);
      else if (acao === 'excluir-marcadas') await excluir(Array.from(marcadas));
      else if (acao === 'cancelar') await cancelar(id);
      else if (acao === 'enviar') abrirEnvio(Array.from(marcadas));
    } catch (err) {
      UI.toast(err.message, 'erro');
      await recarregar();
    } finally { ocupado = false; }
  }

  async function editar(id) {
    await carregar(); // a versão mais nova, se o gerente mexeu
    const l = linhaDe(id);
    if (!l) { pintar(); throw new Error('Esta SOF não está mais no lote.'); }
    await SofRapida.abrir(unidades, l);
  }

  async function duplicar(id) {
    await gravar([{ id: crypto.randomUUID(), estado: JSON.parse(JSON.stringify(linhaDe(id).estado)) }]);
    pintar();
    UI.toast('SOF duplicada. Ajuste o que for diferente.', 'sucesso');
  }

  const dependentes = ids => dados.itens.filter(l => l.estado.proc === 'mesmo' && ids.includes(l.estado.mesmoDe) && !ids.includes(l.id));

  async function excluir(ids) {
    const dep = dependentes(ids).length;
    if (!confirm('Excluir ' + plural(ids.length, 'SOF', 'SOFs') + ' do lote? Não dá para desfazer.'
      + (dep ? ' ' + plural(dep, 'outra SOF usa o processo que seria criado e ficará', 'outras SOFs usam o processo que seria criado e ficarão') + ' sem processo.' : ''))) return;
    await Api.chamar('excluirLote', { ids });
    await recarregar();
    UI.toast(ids.length === 1 ? 'SOF excluída do lote.' : 'SOFs excluídas do lote.', 'sucesso');
  }

  async function cancelar(id) {
    const dep = dependentes([id]).filter(l => l.programacao_id).length;
    if (dep && !confirm('A programação de ' + plural(dep, 'outra SOF que usa', 'outras SOFs que usam') + ' o processo desta também será cancelada. Continuar?')) return;
    await Api.chamar('cancelarProgramacao', { ids: [id] });
    await recarregar();
    UI.toast('Programação cancelada. A SOF continua no lote.', 'sucesso');
  }

  /* ======================= adicionar várias ======================= */

  function abrirVarias() {
    const opcao = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    UI.abrirModal('Adicionar várias SOFs', `
      <div class="srap-2">
        <div class="campo"><label for="lvIni">Período: início *</label><input type="date" id="lvIni" /></div>
        <div class="campo"><label for="lvFim">Período: fim *</label><input type="date" id="lvFim" /></div>
      </div>
      <div class="campo"><label for="lvProc">Processo no SEI</label><select id="lvProc">${opcao('novo', 'Criar um para cada SOF')}${opcao('unidade', 'Criar um por unidade')}${opcao('existe', 'Definir em cada linha')}</select></div>
      <div class="campo"><label for="lvUni">Adicionar unidade</label><select id="lvUni"><option value="">Selecione...</option>${unidades.map(u => opcao(u.id, u.nome)).join('')}</select></div>
      <div id="lvUnidades"></div>`,
    '<span class="srap-msg" id="lvMsg" role="status"></span><button type="button" class="botao primario" id="lvOk" disabled>Pôr no lote</button>');
    const raiz = document.querySelector('#sobreposicaoModal .modal');
    const $ = id => raiz.querySelector('#' + id);
    const escolhas = []; // [{ id, nome, objetos: [{ objeto, marcado }] }]
    let gravando = false;

    const total = () => escolhas.reduce((s, u) => s + u.objetos.filter(o => o.marcado).length, 0);
    const mostrar = () => {
      $('lvUnidades').innerHTML = escolhas.map((u, i) => `<div class="srap-bloco" data-u="${i}">
        <div class="srap-cab"><strong>${esc(u.nome)}</strong><button type="button" class="srap-link" data-v="tirar">Remover</button></div>
        <div class="lote-chips">${u.objetos.map((o, k) => `<button type="button" data-o="${k}" aria-pressed="${o.marcado}">${esc(o.objeto)}</button>`).join('')}
          <select data-v="outro" aria-label="Outro objeto para ${esc(u.nome)}"><option value="">+ Outro objeto</option>${calc().opcoesObjeto().filter(o => !u.objetos.some(x => x.objeto === o)).map(o => opcao(o, o)).join('')}</select></div></div>`).join('');
      const n = total();
      $('lvOk').disabled = !n || gravando;
      $('lvOk').textContent = n ? 'Pôr ' + n + ' no lote' : 'Pôr no lote';
    };
    const avisar = (t, erro) => { $('lvMsg').textContent = t; $('lvMsg').classList.toggle('srap-erro', !!erro); };

    raiz.addEventListener('change', ev => {
      const t = ev.target;
      if (t.id === 'lvUni' && t.value) {
        const u = unidades.find(x => String(x.id) === t.value);
        if (escolhas.some(x => x.id === u.id)) avisar(u.nome + ' já está na lista.', true);
        else {
          // Só o que a unidade teve no último ano vem marcado; o mais antigo aparece para escolher.
          escolhas.push({ id: u.id, nome: u.nome, objetos: calc().objetosDaUnidade(u.id).map(o => ({ objeto: o.objeto, marcado: o.recente })) });
          avisar('');
        }
        t.value = '';
        UI.tornarPesquisavel(t);
        mostrar();
      } else if (t.dataset.v === 'outro' && t.value) {
        escolhas[t.closest('[data-u]').dataset.u].objetos.push({ objeto: t.value, marcado: true });
        mostrar();
      }
    });
    raiz.addEventListener('click', async ev => {
      const caixa = ev.target.closest('[data-u]');
      if (caixa && ev.target.dataset.o !== undefined) {
        const o = escolhas[caixa.dataset.u].objetos[ev.target.dataset.o];
        o.marcado = !o.marcado;
        mostrar();
        const mesmo = raiz.querySelector(`[data-u="${caixa.dataset.u}"] [data-o="${ev.target.dataset.o}"]`);
        if (mesmo) mesmo.focus();
        return;
      }
      if (caixa && ev.target.dataset.v === 'tirar') { escolhas.splice(caixa.dataset.u, 1); mostrar(); return; }
      if (ev.target.id !== 'lvOk' || gravando) return;
      const ini = $('lvIni').value, fim = $('lvFim').value;
      if (!ini || !fim || fim < ini) { avisar('Informe um período válido.', true); (ini ? $('lvFim') : $('lvIni')).focus(); return; }
      if (total() > 100) { avisar('Adicione no máximo 100 SOFs por vez.', true); return; }
      const modo = $('lvProc').value;
      const novas = [];
      escolhas.forEach(u => {
        let primeira = '';
        u.objetos.filter(o => o.marcado).forEach(o => {
          const id = crypto.randomUUID();
          const usaPrimeira = modo === 'unidade' && primeira;
          novas.push({ id, estado: calc().novaLinha({ unidadeId: String(u.id), objeto: o.objeto, ini, fim, proc: usaPrimeira ? 'mesmo' : modo === 'existe' ? 'existe' : 'novo', mesmoDe: usaPrimeira ? primeira : '' }) });
          if (!primeira) primeira = id;
        });
      });
      gravando = true;
      mostrar();
      avisar('Gravando...');
      try {
        // As dependentes só contam como completas se a que cria o processo já for conhecida.
        await vez;
        const conhecidos = pais();
        novas.filter(l => l.estado.proc === 'novo').forEach(l => { conhecidos[l.id] = { rotulo: '', sofId: '', sei: '' }; });
        calc().definirPais(conhecidos);
        await gravar(novas);
        novas.forEach(l => marcadas.add(l.id));
        pintar();
        UI.fecharModal();
        UI.toast(plural(novas.length, 'SOF adicionada', 'SOFs adicionadas') + ' ao lote. Confira os valores antes de enviar.', 'sucesso');
      } catch (err) { gravando = false; mostrar(); avisar(err.message, true); }
    });
    mostrar();
    UI.tornarPesquisavel($('lvUni'));
  }

  /* ======================= enviar e programar ======================= */

  /** Mensagem do que impede o envio, ou ''. */
  function problemaNoEnvio(ids) {
    const listaPais = pais();
    for (const id of ids) {
      const l = linhaDe(id);
      if (!l) return 'Uma das SOFs não está mais no lote. Atualize a tela.';
      const r = calc().resumo(l.estado);
      if (r.faltas.length) return r.unidade + ' - ' + r.objeto + ': falta ' + r.faltas.join(', ') + '.';
      const pai = l.estado.proc === 'mesmo' && listaPais[l.estado.mesmoDe];
      if (pai && !pai.sofId && !ids.includes(l.estado.mesmoDe)) return r.unidade + ' - ' + r.objeto + ' usa o processo de outra SOF do lote. Marque também: ' + pai.rotulo + '.';
    }
    return '';
  }

  function abrirEnvio(ids) {
    const problema = problemaNoEnvio(ids);
    if (problema) { UI.toast(problema, 'erro'); return; }
    const antigos = ids.filter(id => calc().resumo(linhaDe(id).estado).textoAntigo).length;
    const novos = ids.filter(id => linhaDe(id).estado.proc === 'novo').length;
    const n = plural(ids.length, 'SOF', 'SOFs');
    UI.abrirModal('Enviar ' + n + ' ao SEI', `
      ${antigos ? `<div class="srap-nota srap-alerta">Em ${plural(antigos, 'SOF', 'SOFs')}, o texto que você alterou não cita o total atual. Confira antes de enviar.</div>` : ''}
      <p>${novos ? plural(novos, 'processo novo será criado', 'processos novos serão criados') + ' na unidade em que o seu SEI estiver.' : 'Nenhum processo novo será criado.'} A assinatura continua manual.</p>
      <div class="srap-op">
        <label><input type="radio" name="leQuando" value="agora" checked /> Enviar agora</label>
        <label><input type="radio" name="leQuando" value="programar" /> Programar envio</label>
      </div>
      <div id="leProg" class="oculto">
        <div class="srap-2">
          <div class="campo"><label for="leData">Data *</label><input type="date" id="leData" min="${diaIso(new Date())}" value="${diaIso(new Date(Date.now() + 86400000))}" /></div>
          <div class="campo"><label for="leHora">Hora *</label><input type="time" id="leHora" value="08:00" /></div>
        </div>
        <div class="campo"><label for="leEmail">E-mail para avisos</label><input type="email" id="leEmail" value="${esc(emailGuardado())}" />
          <div class="ajuda">Sem ele, você não é avisado se este computador estiver suspenso ou desligado.</div></div>
        <div class="srap-nota">Na hora marcada, este computador precisa estar ligado, com o Chrome aberto e o SEI logado. Se não estiver, avisamos 30, 20 e 10 minutos antes. Com mais de 15 minutos de atraso, nada é enviado e as SOFs continuam no lote.</div>
      </div>`,
    `<span class="srap-msg" id="leMsg" role="status"></span><button type="button" class="botao primario" id="leOk">Enviar ${n}</button>`, { pequeno: true });
    const raiz = document.querySelector('#sobreposicaoModal .modal');
    const $ = id => raiz.querySelector('#' + id);
    const programar = () => raiz.querySelector('[name="leQuando"][value="programar"]').checked;
    raiz.addEventListener('change', ev => {
      if (ev.target.name !== 'leQuando') return;
      $('leProg').classList.toggle('oculto', !programar());
      $('leOk').textContent = (programar() ? 'Programar ' : 'Enviar ') + n;
    });
    $('leOk').addEventListener('click', async () => {
      const avisar = (t, erro) => { $('leMsg').textContent = t; $('leMsg').classList.toggle('srap-erro', !!erro); };
      $('leOk').disabled = true;
      avisar(programar() ? 'Programando...' : 'Enviando...');
      try {
        if (programar()) {
          const email = $('leEmail').value.trim();
          const quando = new Date($('leData').value + 'T' + $('leHora').value);
          if (isNaN(quando) || quando - Date.now() < 120000) throw new Error('Escolha uma data e hora que ainda não passou.');
          if (email && !$('leEmail').checkValidity()) throw new Error('Confira o e-mail.');
          await programarEnvio(ids, quando, email);
          try { localStorage.setItem(CHAVE_EMAIL, email); } catch (err) { /* só não lembra */ }
        } else await enviarAgora(ids);
        UI.fecharModal();
      } catch (err) {
        avisar(err.message, true);
        $('leOk').disabled = false;
        recarregar();
      }
    });
  }

  function emailGuardado() {
    try { return localStorage.getItem(CHAVE_EMAIL) || ''; } catch (err) { return ''; }
  }

  /** Regrava as linhas com a data do envio e o documento montado agora. */
  async function atualizarDocumentos(ids, dataIso) {
    await vez;
    await carregar();
    const problema = problemaNoEnvio(ids);
    if (problema) throw new Error(problema);
    await gravar(ids.map(linhaDe), dataIso);
  }

  async function enviarAgora(ids) {
    // Confere a extensão ANTES: depois daqui as linhas já são SOFs da lista oficial.
    const fila = await SeiBridge.filaConsultar();
    if (!fila.programa) throw new Error(semExtensao(fila) + ' Nada foi enviado.');
    await conferirBloco_(ids, fila);
    await atualizarDocumentos(ids, diaIso(new Date()));
    const { itens } = await Api.chamar('enviarLote', { ids });
    const fora = [];
    for (const item of itens) {
      // Se a que cria o processo não entrou na fila, as que dependem dela também não entram.
      const r = fora.some(f => f.sofId === item.mesmoDe) ? { ok: false, erro: 'o processo não será criado' } : await SeiBridge.filaAdicionarItem(item);
      if (!r.ok) fora.push({ sofId: item.sofId, erro: String(r.erro || 'a extensão não respondeu').replace(/\.$/, '') });
    }
    for (const f of fora) await Api.chamar('devolverAoLote', { sofId: f.sofId }).catch(() => {});
    FilaSei.acompanhar();
    ids.forEach(id => marcadas.delete(id));
    TelaSof.recarregarSeVisivel().catch(() => {});
    if (fora.length === itens.length) throw new Error('Nada foi enviado: ' + fora[0].erro + '. As SOFs continuam no lote.');
    UI.toast(plural(itens.length - fora.length, 'SOF entrou', 'SOFs entraram') + ' na fila do SEI.'
      + (fora.length ? ' ' + plural(fora.length, 'voltou', 'voltaram') + ' ao lote: ' + fora[0].erro + '.' : ''), fora.length ? 'erro' : 'sucesso');
  }

  const semExtensao = fila => (fila.ok || fila.antiga
    ? 'Atualize a extensão GAOCG Conecta para a versão 0.73.0 para usar o lote.'
    : 'Não encontrei a extensão GAOCG Conecta neste navegador. É ela que cria as SOFs no SEI.');

  async function programarEnvio(ids, quando, email) {
    const ext = await SeiBridge.filaConsultar();
    if (!ext.programa) throw new Error(semExtensao(ext));
    await conferirBloco_(ids, ext);
    await atualizarDocumentos(ids, diaIso(quando));
    const p = await Api.chamar('programarLote', { ids, quando: quando.toISOString(), email });
    const r = await SeiBridge.programacaoGuardar(p);
    if (!r.ok) {
      await Api.chamar('cancelarProgramacao', { ids }).catch(() => {});
      throw new Error('A extensão não guardou a programação: ' + (r.erro || 'não respondeu') + '.');
    }
    daqui.push(p.id);
    ids.forEach(id => marcadas.delete(id));
    await recarregar();
    UI.toast('Envio programado para ' + quandoTexto(p.quando) + '.', 'sucesso');
  }

  return { ligar, recarregar, prepararBase, linhas: () => dados.itens, pais, guardar, enviarAgora };
})();
