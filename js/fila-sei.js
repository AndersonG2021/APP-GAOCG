/**
 * GAOCG App - quadro "Fila do SEI" (2026-12-17), no canto da tela.
 *
 * Mostra o andamento das SOFs que a extensão está criando no SEI em segundo plano e o que precisa da
 * pessoa. A fila mora na extensão (background.js): recarregar ou fechar o app não a interrompe.
 */
const FilaSei = (function () {
  const INTERVALO_MS = 3000;
  const ROTULOS = { espera: 'Na fila', rodando: 'Criando', feito: 'Pronta', erro: 'Parou', conferir: 'Confira no SEI' };
  let ligado = false;
  let dados = null;
  let aberto = true;
  let ultimoHtml = '';
  const vistos = {}; // sofId -> assinatura do que já foi refletido na lista do app

  const andando = () => !!dados && !dados.pausa && dados.itens.some(i => i.situacao === 'espera' || i.situacao === 'rodando');

  async function consultar() {
    const r = await SeiBridge.filaConsultar();
    if (!r.ok) return r;
    dados = r;
    await refletirNoApp();
    pintar();
    return r;
  }

  /** Acompanha enquanto houver algo andando (após enviar ou ao entrar no app) e para sozinho. */
  async function acompanhar() {
    if (ligado) return;
    ligado = true;
    try {
      for (let falhas = 0; falhas < 5;) {
        const r = await consultar();
        if (r.ok) { falhas = 0; if (!andando()) break; }
        else if (r.tentarDeNovo) falhas++;
        else break;
        await new Promise(ok => setTimeout(ok, INTERVALO_MS));
      }
    } finally { ligado = false; }
  }

  /** A extensão grava o processo e o número da SOF no app. Se não conseguiu (sem sessão), grava por aqui. */
  async function refletirNoApp() {
    let mudou = false;
    for (const i of dados.itens) {
      if (i.gravar) {
        try {
          await Api.chamar('atualizarSof', { id: i.sofId, data: i.gravar }, { semSpinner: true });
          await SeiBridge.filaAcao(i.sofId, 'gravado');
          mudou = true;
        } catch (err) { /* tenta de novo na próxima consulta */ }
      }
      const assinatura = [i.numeroProcesso, i.numeroSof, i.situacao].join('|');
      const antes = vistos[i.sofId];
      if (antes === assinatura) continue;
      vistos[i.sofId] = assinatura;
      if (antes === undefined) continue;
      mudou = true;
      if (i.situacao === 'feito') UI.toast('SOF ' + (i.numeroSof || i.sofId) + ' criada no processo ' + i.numeroProcesso + '. Falta assinar no SEI.', 'sucesso');
      if (i.situacao === 'erro' || i.situacao === 'conferir') { aberto = true; UI.toast(i.rotulo + ': ' + (i.erro || 'a criação no SEI parou.'), 'erro'); }
    }
    if (mudou) TelaSof.recarregarSeVisivel().catch(() => {});
  }

  function itemHtml(i) {
    const esc = UI.escaparHtml;
    const botao = (acao, texto) => `<button type="button" class="srap-link" data-fila="${acao}" data-id="${esc(i.sofId)}">${texto}</button>`;
    let acoes = '';
    if (i.situacao === 'feito') acoes = botao('remover', 'Tirar da lista');
    else if (i.situacao === 'espera') acoes = i.lote ? botao('devolver', 'Voltar ao lote para corrigir') : botao('remover', 'Cancelar envio');
    else if (i.situacao === 'erro') acoes = botao('repetir', 'Tentar de novo') + (i.lote ? botao('devolver', 'Voltar ao lote para corrigir') : botao('remover', 'Desistir'));
    else if (i.situacao === 'conferir' && i.conferir === 'processo') acoes = botao('informar', 'O processo existe: informar o número') + botao('liberar', 'Não existe: criar de novo');
    else if (i.situacao === 'conferir') acoes = botao('remover', 'A SOF está lá') + botao('liberar', 'Não está: criar de novo');
    const onde = i.numeroProcesso ? 'Processo ' + esc(i.numeroProcesso) : 'Processo novo';
    const detalhe = i.erro || (i.situacao === 'rodando' ? i.passo : '');
    return `<li class="fila-${esc(i.situacao)}">
      <div class="fila-linha"><strong>${esc(i.rotulo)}</strong><span class="fila-selo">${ROTULOS[i.situacao] || ''}</span></div>
      <div class="fila-det">${i.numeroSof ? 'SOF ' + esc(i.numeroSof) + ' · ' : ''}${onde}</div>
      ${detalhe ? `<div class="fila-det">${esc(detalhe)}</div>` : ''}${i.aviso ? `<div class="fila-det">${esc(i.aviso)}</div>` : ''}
      ${acoes ? `<div class="fila-acoes">${acoes}</div>` : ''}</li>`;
  }

  function pintar() {
    let el = document.getElementById('filaSei');
    const itens = dados ? dados.itens : [];
    if (!itens.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('section');
      el.id = 'filaSei';
      el.setAttribute('aria-label', 'Fila do SEI');
      el.addEventListener('click', clicar);
      document.body.appendChild(el);
      ultimoHtml = '';
    }
    const prontas = itens.filter(i => i.situacao === 'feito').length;
    const problema = dados.pausa || itens.some(i => i.situacao === 'erro' || i.situacao === 'conferir');
    const html = `<button type="button" class="fila-topo${problema ? ' fila-problema' : ''}" data-fila="dobrar" aria-expanded="${aberto}">
        <span>Fila do SEI: ${prontas} de ${itens.length} pronta${itens.length > 1 ? 's' : ''}</span><span aria-hidden="true">${aberto ? '▾' : '▴'}</span></button>
      ${aberto ? `${dados.pausa ? `<div class="fila-pausa">${UI.escaparHtml(dados.pausa)} <button type="button" class="botao" data-fila="continuar">Continuar</button></div>` : ''}
      <ul>${itens.map(itemHtml).join('')}</ul>${prontas > 1 ? '<button type="button" class="srap-link fila-limpar" data-fila="limpar">Tirar as prontas da lista</button>' : ''}` : ''}`;
    if (html === ultimoHtml) return; // redesenhar à toa perderia o foco do teclado
    ultimoHtml = html;
    el.innerHTML = html;
  }

  async function clicar(ev) {
    const b = ev.target.closest('[data-fila]');
    if (!b) return;
    const acao = b.dataset.fila;
    if (acao === 'dobrar') { aberto = !aberto; pintar(); return; }
    let valor = '';
    if (acao === 'informar') {
      valor = (prompt('Número do processo criado no SEI:') || '').trim();
      if (!valor) return;
      if (!/^\d{10}\.\d{6}\/\d{4}-\d{2}$/.test(valor)) { UI.toast('Número fora do padrão 0000000000.000000/0000-00.', 'erro'); return; }
    }
    if (acao === 'liberar' && !confirm('Você conferiu no SEI e ele não foi criado? Se já existir, vai ficar em dobro.')) return;
    b.disabled = true;
    const r = await SeiBridge.filaAcao(b.dataset.id || '', acao, valor);
    if (!r.ok) UI.toast(r.erro || 'A extensão não respondeu.', 'erro');
    else if (acao === 'devolver') {
      try {
        await Api.chamar('devolverAoLote', { sofId: b.dataset.id, numeroProcesso: r.numeroProcesso });
        UI.toast('A SOF voltou ao lote.', 'sucesso');
      } catch (err) { UI.toast('A SOF saiu da fila, mas não voltou ao lote: ' + err.message + ' Ela está na lista de SOFs.', 'erro'); }
      TelaSof.recarregarSeVisivel().catch(() => {});
    }
    ultimoHtml = '';
    await consultar();
    acompanhar();
  }

  function esconder() {
    dados = null;
    pintar();
  }

  return { acompanhar, esconder };
})();
