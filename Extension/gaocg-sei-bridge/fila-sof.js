/**
 * GAOCG Conecta - cria UMA SOF no SEI em segundo plano (v0.72.0).
 *
 * Roda só na aba que fila-background.js abre por trás, uma por SOF, e fecha no fim. Os passos usam
 * as telas do próprio SEI dentro de uma janela invisível desta aba, então nada muda na tela que a
 * pessoa está usando. Técnica da criação em lote da extensão SEI Monitor (uso autorizado pelo
 * usuário, 2026-12-16): a janela de trabalho fica numa moldura com "ifrArvore" e
 * "ifrConteudoVisualizacao" falsos, porque as telas do SEI mexem nas janelas vizinhas.
 *
 * Nunca duplicar: antes de cada "salvar" o item é marcado como enviado (avisar_ espera a gravação).
 * Se a resposta não chega, a fila para em "conferir" e só a pessoa decide criar de novo.
 *
 * Compartilha o contexto de content-sei.js (documentosDisponiveis_, aguardarCondicao_ etc.).
 */
if (!window.gaocgFilaSof_) {
  window.gaocgFilaSof_ = true;

  (function () {
    const normal = t => semAcentos_(String(t || "")).toLowerCase().replace(/\s+/g, " ").trim();
    let trabalho = null; // iframe onde as telas do SEI abrem

    function erroConferir(qual, texto) {
      const erro = new Error(texto);
      erro.conferir = qual;
      return erro;
    }

    /* ---------- janela invisível ---------- */

    function abrirJanela() {
      const fora = document.createElement("iframe");
      // Sem allow-modals nem allow-popups: alertas não travam a aba e o SEI não abre o editor em outra janela.
      fora.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
      fora.style.cssText = "position:fixed;left:-12000px;top:0;width:1200px;height:900px;border:0;visibility:hidden";
      document.body.appendChild(fora);
      const d = fora.contentDocument;
      d.open();
      d.write('<!DOCTYPE html><html><body style="margin:0"><iframe id="ifrArvore" name="ifrArvore" style="width:10px;height:10px"></iframe><iframe id="ifrConteudoVisualizacao" name="ifrConteudoVisualizacao" style="width:10px;height:10px"></iframe><iframe id="gaocgTrabalho" name="gaocgTrabalho" style="width:1150px;height:880px;border:0"></iframe></body></html>');
      d.close();
      trabalho = d.getElementById("gaocgTrabalho");
    }

    /** Executa `acao` (que navega a janela) e espera a tela seguinte carregar. */
    function navegar(acao, limiteMs) {
      return new Promise((ok, falhou) => {
        const carregou = () => {
          clearTimeout(limite);
          setTimeout(() => ok(trabalho.contentDocument), 150); // deixa o script da página montar a tela
        };
        const limite = setTimeout(() => {
          trabalho.removeEventListener("load", carregou);
          falhou(new Error("O SEI demorou demais para responder."));
        }, limiteMs || 90000);
        trabalho.addEventListener("load", carregou, { once: true });
        acao();
      });
    }

    const pagina = (op, dados) => chrome.runtime.sendMessage({ type: "FILA_SOF_PAGINA", op: op, dados: dados || {} });

    /** O que o SEI disse: exceção na tela ou alert('...') escrito na página (a janela invisível não mostra alertas). */
    function recusa(doc) {
      const textos = [];
      if (doc) {
        for (const script of Array.from(doc.querySelectorAll("script:not([src])"))) {
          for (const m of (script.textContent || "").matchAll(/(?:^|[^.\w])alert\(\s*(['"])((?:\\.|(?!\1).){3,300})\1\s*\)/g)) {
            textos.push(m[2].replace(/\\n/g, " ").replace(/\\(.)/g, "$1"));
          }
        }
        const naTela = mensagemDeRecusaSei_(doc);
        if (naTela) textos.unshift(naTela);
      }
      return textos.length ? ": " + Array.from(new Set(textos)).slice(0, 2).join(" | ") : ".";
    }

    async function marcarRestrito(doc, hipotese) {
      const radio = doc.getElementById("optRestrito");
      if (!radio) throw new Error('Não encontrei a opção "Restrito" na tela do SEI.');
      if (!radio.checked) radio.click();
      const acharOpcao = () => {
        const select = doc.getElementById("selHipoteseLegal");
        return select && Array.from(select.options).find(o => normal(o.text).indexOf(normal(hipotese)) === 0);
      };
      const opcao = await aguardarCondicao_(acharOpcao, 20000);
      if (!opcao) throw new Error('A hipótese legal "' + hipotese + '" não apareceu na tela do SEI.');
      await esperar_(400); // o SEI termina de montar a lista
      const select = doc.getElementById("selHipoteseLegal");
      select.value = opcao.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      if (select.value !== opcao.value) throw new Error("Não consegui marcar a hipótese legal.");
      // Espelhos escondidos do formulário (vistos na tela real, 2026-09-04).
      const nivel = doc.getElementById("hdnStaNivelAcessoLocal");
      const idHipotese = doc.getElementById("hdnIdHipoteseLegal");
      if (nivel) nivel.value = "1";
      if (idHipotese) idHipotese.value = opcao.value;
    }

    const idDaEscolha = ancora => (/escolher\((\d+)\)/.exec((ancora && ancora.getAttribute("onclick")) || "") || [])[1];
    const ancorasDeTipo = doc => Array.from(doc.querySelectorAll('a.ancoraOpcao, a[onclick*="escolher("]')).filter(idDaEscolha);

    function lerProcessoAberto(doc) {
      const titulo = doc.querySelector("#divInfraBarraLocalizacao h1");
      const texto = ((titulo && titulo.textContent) || "") + " " + (doc.title || "");
      const arvore = doc.getElementById("ifrArvore");
      const id = (/[?&]id_procedimento=(\d+)/.exec((arvore && arvore.getAttribute("src")) || "") || [])[1] || "";
      return { numero: (texto.match(REGEX_PROCESSO_SEI_) || [])[0] || "", id: id };
    }

    /* ---------- 1. processo ---------- */

    /** Link do menu do SEI, já com o código de validação da sessão. Vem da tela desta aba, não da janela invisível. */
    function linkDoMenu(acao) {
      for (const doc of documentosDisponiveis_(document)) {
        const a = Array.from(doc.querySelectorAll('a[href*="acao=' + acao + '"]')).find(x => new RegExp("acao=" + acao + "(&|$)").test(x.getAttribute("href")));
        if (a) return new URL(a.getAttribute("href"), doc.baseURI).href;
      }
      return "";
    }

    async function incluirAssunto(doc, codigo) {
      const tem = () => Array.from((doc.getElementById("selAssuntos") || { options: [] }).options).some(o => normal(o.text).indexOf(normal(codigo) + " ") === 0);
      await esperar_(1500); // o SEI sugere sozinho os assuntos do tipo escolhido
      if (tem()) return;
      const ajax = /controlador_ajax\.php\?acao_ajax=assunto_auto_completar[^'"\s<>]*/.exec(doc.documentElement.innerHTML);
      if (!ajax) throw new Error("Não encontrei a busca de assuntos na tela do SEI.");
      const resposta = await fetch(new URL(ajax[0].replace(/&amp;/g, "&"), doc.baseURI).href, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "palavras_pesquisa=" + encodeURIComponent(codigo)
      });
      const xml = new TextDecoder("iso-8859-1").decode(await resposta.arrayBuffer());
      const itens = Array.from(new DOMParser().parseFromString(xml.replace(/^\s*<\?xml[^>]*>/, ""), "text/html").querySelectorAll("item"));
      const item = itens.find(i => normal(i.getAttribute("descricao")).indexOf(normal(codigo) + " ") === 0);
      if (!item) throw new Error('Não encontrei o assunto "' + codigo + '" na busca do SEI.');
      const r = await pagina("assunto", { id: item.getAttribute("id"), texto: item.getAttribute("descricao") });
      if (!r.ok || !tem()) throw new Error('Não consegui incluir o assunto "' + item.getAttribute("descricao") + '".');
    }

    async function criarProcesso(item, avisar) {
      const dados = item.processoNovo;
      const url = linkDoMenu("procedimento_escolher_tipo");
      if (!url) throw new Error('Não encontrei "Iniciar Processo" no menu do SEI desta unidade.');
      await avisar({ passo: "Abrindo um processo novo" });
      let doc = await navegar(() => { trabalho.src = url; });
      const formTipos = () => doc && doc.getElementById("frmProcedimentoEscolherTipo");
      const acharTipo = () => idDaEscolha(ancorasDeTipo(doc).find(a => normal(a.textContent) === normal(dados.tipo)));
      if (!formTipos()) throw new Error('O SEI não abriu a tela "Iniciar Processo"' + recusa(doc));
      let idTipo = acharTipo();
      if (!idTipo && doc.getElementById("hdnFiltroTipoProcedimento")) { // a tela abre só com os tipos mais usados da unidade
        doc = await navegar(() => { doc.getElementById("hdnFiltroTipoProcedimento").value = "T"; formTipos().submit(); });
        idTipo = formTipos() && acharTipo();
      }
      if (!idTipo) throw new Error('O tipo de processo "' + dados.tipo + '" não aparece no SEI desta unidade.');
      doc = await navegar(() => { doc.getElementById("hdnIdTipoProcedimento").value = idTipo; formTipos().submit(); });
      if (!await aguardarCondicao_(() => doc.getElementById("frmProcedimentoCadastro") && doc.getElementById("txtDescricao"), 20000)) {
        throw new Error("O SEI não abriu o formulário do processo novo" + recusa(doc));
      }
      await avisar({ passo: "Preenchendo o processo novo" });
      doc.getElementById("txtDescricao").value = dados.especificacao.slice(0, 100);
      await incluirAssunto(doc, dados.assunto);
      await marcarRestrito(doc, dados.hipoteseLegal);
      const validacao = await pagina("validar");
      if (!validacao.ok) throw new Error("O SEI não aceitou o formulário do processo: " + ((validacao.alertas || []).join(" | ") || validacao.erro || "motivo não informado") + ".");

      await avisar({ passo: "Salvando o processo novo", enviadoProcesso: true });
      const semResposta = "O pedido do processo novo foi enviado, mas o SEI não confirmou. Confira no SEI se ele foi criado.";
      try {
        doc = await navegar(() => { doc.getElementById("hdnFlagProcedimentoCadastro").value = "2"; doc.getElementById("frmProcedimentoCadastro").submit(); }, 180000);
      } catch (e) { throw erroConferir("processo", semResposta); }
      if (!doc) throw erroConferir("processo", semResposta);
      if (doc.getElementById("frmProcedimentoCadastro")) {
        const motivo = recusa(doc);
        await avisar({ enviadoProcesso: false });
        throw new Error("O SEI devolveu o formulário do processo sem salvar" + motivo);
      }
      const aberto = await aguardarCondicao_(() => { const p = lerProcessoAberto(trabalho.contentDocument); return p.numero && p; }, 20000);
      if (!aberto) throw erroConferir("processo", semResposta);
      item.numeroProcesso = aberto.numero;
      await avisar({ numeroProcesso: aberto.numero, unidade: siglaDaUnidade() });
    }

    const siglaDaUnidade = () => { try { return siglaUnidadeSei_(); } catch (e) { return ""; } };

    /** Abre o processo na janela invisível pela pesquisa rápida e confere se é mesmo o pedido. */
    async function abrirProcesso(item, avisar) {
      await avisar({ passo: "Abrindo o processo" });
      const campo = document.querySelector('#txtPesquisaRapida, input[name="txtPesquisaRapida"]');
      const form = campo && campo.form;
      if (!form) throw new Error("Não encontrei a pesquisa do SEI.");
      const campos = camposDoFormulario_(form);
      definirCampo_(campos, campo.name || "txtPesquisaRapida", item.numeroProcesso);
      const destino = new URL(form.getAttribute("action") || location.href, document.baseURI).href;

      const inicial = trabalho.contentDocument;
      const envio = inicial.createElement("form");
      envio.method = form.getAttribute("method") || "post";
      envio.action = destino;
      for (const [nome, valor] of campos) {
        const oculto = inicial.createElement("input");
        oculto.type = "hidden"; oculto.name = nome; oculto.value = valor;
        envio.appendChild(oculto);
      }
      inicial.body.appendChild(envio);
      HTMLFormElement.prototype.submit.call(envio);

      // A pesquisa redireciona mais de uma vez. Tela parada por 8 s sem a árvore = não abriu.
      let parada = { doc: null, desde: 0 };
      const doc = await aguardarCondicao_(() => {
        const atual = trabalho.contentDocument;
        if (!atual || atual === inicial || atual.readyState !== "complete") { parada = { doc: null, desde: 0 }; return null; }
        if (atual.getElementById("ifrArvore")) return atual;
        if (parada.doc !== atual) parada = { doc: atual, desde: Date.now() };
        return Date.now() - parada.desde > 8000 ? "parada" : null;
      }, 60000, 400);
      if (!doc || doc === "parada") {
        throw new Error("O SEI não abriu o processo " + item.numeroProcesso + ". Confira o número e se a sua unidade tem acesso a ele.");
      }
      const aberto = lerProcessoAberto(doc);
      if (digitos_(aberto.numero) !== digitos_(item.numeroProcesso)) {
        throw new Error("A pesquisa do SEI abriu " + (aberto.numero ? "outro processo (" + aberto.numero + ")" : "uma tela sem o número do processo") + ". Nada foi criado.");
      }
      item.numeroProcesso = aberto.numero;
    }

    /* ---------- 2. documento ---------- */

    const linkNoHtml = (doc, padrao) => { const m = padrao.exec(doc.documentElement.innerHTML); return m ? new URL(m[0].replace(/&amp;/g, "&"), doc.baseURI).href : ""; };

    /** Id do tipo pedido. Os rótulos estão em ordem de preferência; a e-SOF (eletrônica) nunca serve. */
    function acharTipoDocumento(doc, config) {
      const excluir = (config.excluir || []).map(normal);
      const opcoes = ancorasDeTipo(doc).map(a => ({ id: idDaEscolha(a), texto: normal(a.textContent) })).filter(o => !excluir.some(t => o.texto.indexOf(t) !== -1));
      for (const rotulo of config.rotulos) {
        const alvo = normal(rotulo);
        const achada = opcoes.find(o => o.texto === alvo) || opcoes.filter(o => o.texto.indexOf(alvo) !== -1).sort((a, b) => a.texto.length - b.texto.length)[0];
        if (achada) return achada.id;
      }
      return "";
    }

    async function criarDocumento(item, avisar) {
      const pedido = item.documento;
      await avisar({ passo: "Criando o documento da SOF" });
      const link = await aguardarCondicao_(acharLinkIncluirDocumento_, 30000, 400);
      if (!link) throw new Error('Não encontrei "Incluir Documento" no processo ' + item.numeroProcesso + ". Confira se ele está aberto na sua unidade.");
      let doc = await navegar(() => { trabalho.src = link; });
      const form = doc && doc.getElementById("frmDocumentoEscolherTipo");
      if (!form) throw new Error("O SEI não abriu a lista de tipos de documento" + recusa(doc));
      const idSerie = acharTipoDocumento(doc, Object.assign({}, MAPA_TIPO_DOCUMENTO.sof, pedido.tipoConfig));
      if (!idSerie) throw new Error("O tipo de documento SOF não aparece no SEI desta unidade.");
      doc = await navegar(() => { doc.getElementById("hdnIdSerie").value = idSerie; form.submit(); });
      if (!await aguardarCondicao_(() => doc.getElementById("frmDocumentoCadastro") && doc.getElementById("optRestrito"), 20000)) {
        throw new Error("O SEI não abriu o formulário do documento" + recusa(doc));
      }
      if ((doc.getElementById("hdnIdSerie") || { value: idSerie }).value !== idSerie) throw new Error("O SEI não aceitou o tipo de documento escolhido.");

      marcarOpcaoPorRotulo_(pedido.textoInicial || "Nenhum");
      const preencher = (rotulo, valor) => {
        const campo = valor && campoPorRotulo_(rotulo);
        if (campo) { campo.value = valor; dispararChange_(campo); }
      };
      // O número da SOF só nasce com o documento: "SOF 000/0000" na árvore seria um nome errado.
      if (!/0{3}\/0{4}/.test(pedido.numero || "")) preencher("Nome na Árvore", pedido.numero);
      preencher("Descrição", pedido.descricaoEspecificacao);
      preencher("Observações desta unidade", pedido.observacoes);
      await marcarRestrito(doc, pedido.hipoteseLegal || "Controle Interno");

      await avisar({ passo: "Salvando o documento da SOF", enviadoDocumento: true });
      const semResposta = "O pedido da SOF foi enviado, mas o SEI não confirmou. Confira no processo " + item.numeroProcesso + " se ela foi criada.";
      try {
        doc = await navegar(() => { doc.getElementById("hdnFlagDocumentoCadastro").value = "2"; doc.getElementById("frmDocumentoCadastro").submit(); }, 180000);
      } catch (e) { throw erroConferir("documento", semResposta); }
      if (!doc) throw erroConferir("documento", semResposta);
      if (doc.getElementById("frmDocumentoCadastro")) {
        const motivo = recusa(doc);
        await avisar({ enviadoDocumento: false });
        throw new Error("O SEI devolveu o formulário da SOF sem salvar" + motivo);
      }
      item.urlEditor = linkNoHtml(doc, /controlador\.php\?acao=editor_montar[^'"\s<>]+/);
      const comId = item.urlEditor || linkNoHtml(doc, /controlador\.php\?acao=(?:procedimento|arvore)_visualizar[^'"\s<>]*id_documento=\d+[^'"\s<>]*/);
      item.idDocumento = (/[?&]id_documento=(\d+)/.exec(comId) || [])[1] || "";
      if (!item.idDocumento) throw erroConferir("documento", semResposta);
      await avisar({ idDocumento: item.idDocumento, urlEditor: item.urlEditor });
    }

    /* ---------- 3. texto ---------- */

    /** Retomada: o link guardado pode ter vencido, então procura o do mesmo documento na árvore do processo. */
    async function acharEditor(item, avisar) {
      await abrirProcesso(item, avisar);
      const padrao = new RegExp("controlador\\.php\\?acao=editor_montar[^'\"\\s<>\\\\]*id_documento=" + item.idDocumento + "(?!\\d)[^'\"\\s<>\\\\]*");
      const url = await aguardarCondicao_(() => {
        for (const doc of documentosDisponiveis_()) { const achado = linkNoHtml(doc, padrao); if (achado) return achado; }
        return "";
      }, 25000, 500);
      if (!url) throw new Error("A SOF foi criada no processo " + item.numeroProcesso + ", mas não consegui reabrir o texto dela. Edite o documento no SEI.");
      return url;
    }

    const botaoSalvar = () => acharEm_("button.salvar__buttonview") || acharTodos_("button.ck-button").find(b => {
      const rotulo = b.querySelector(".ck-button__label");
      return /^Salvar\b/i.test((b.getAttribute("data-cke-tooltip-text") || (rotulo && rotulo.textContent) || "").trim());
    });
    const desligado = b => b.classList.contains("ck-disabled") || b.disabled || b.getAttribute("aria-disabled") === "true";

    async function escreverTexto(item, avisar, retomada) {
      await avisar({ passo: "Escrevendo o texto da SOF" });
      const url = !retomada && item.urlEditor ? item.urlEditor : await acharEditor(item, avisar);
      await navegar(() => { trabalho.src = url; });
      if (!await aguardarCondicao_(corpoDoEditor_, 60000, 400)) throw new Error("A SOF foi criada, mas o editor do SEI não abriu para receber o texto.");
      await aguardarEditorEstabilizar_(1500, 30000);

      // Na retomada o número guardado vale mais: o editor pode já estar com o texto do app.
      let numero = item.numeroSof || await aguardarCondicao_(() => numeroSofNoModelo_(corpoDoEditor_()), 8000, 400) || "";
      if (/^0+\/0+$/.test(numero)) numero = "";
      if (numero && !item.numeroSof) { item.numeroSof = numero; await avisar({ numeroSof: numero }); }
      let html = item.documento.conteudoHtml;
      const marcador = item.documento.marcadorNumeroSof;
      if (numero && marcador) html = html.split(marcador).join(numero);
      html = sanitizarHtmlDocumento_(html);

      // Só a API do editor serve: escrever direto na página não muda o que o SEI grava (CKEditor 5).
      let colou = false;
      for (let tentativa = 0; tentativa < 3 && !colou; tentativa++) {
        const r = await pedirInjecaoNoMainWorld_(html);
        await esperar_(1200);
        colou = r.ok && conteudoConfere_(html);
      }
      if (!colou) throw new Error("A SOF foi criada, mas não consegui escrever o texto no editor do SEI.");

      await avisar({ passo: "Salvando o texto da SOF" });
      const botao = await aguardarCondicao_(() => { const b = botaoSalvar(); return b && !desligado(b) && b; }, 15000);
      if (!botao) throw new Error("O texto foi escrito, mas o botão Salvar do SEI não ficou disponível.");
      clicarComoUsuario_(botao);
      // O botão só apaga de novo quando o SEI confirma a gravação.
      const apagou = () => { const b = botaoSalvar(); return b && desligado(b); };
      const salvou = await aguardarCondicao_(apagou, 60000, 300);
      if (salvou) await esperar_(3000); // numa gravação recusada o botão apaga e volta a acender
      if (!salvou || !apagou()) throw new Error("O SEI não confirmou a gravação do texto da SOF.");
      item.aviso = numero ? "" : "Não consegui ler o número que o SEI deu a esta SOF: corrija no documento e no app.";
      await avisar({ textoOk: true, aviso: item.aviso });
    }

    /* ---------- 4. bloco de assinatura ---------- */

    /** Endereço com o código da sessão que aparece na tela (ou em `texto`) para `acao` deste documento. */
    function linkDoDocumento(acao, id, texto) {
      const padrao = new RegExp("controlador\\.php\\?acao=" + acao + "&[^'\"\\s<>\\\\]*", "g");
      const doc = texto === undefined ? null : texto;
      const fontes = doc === null ? documentosDisponiveis_().map(d => [d.documentElement.innerHTML, d.baseURI]) : [[doc, trabalho.contentDocument.baseURI]];
      for (const [html, base] of fontes) {
        for (const m of html.replace(/&amp;/g, "&").matchAll(padrao)) {
          if (new RegExp("[?&]id_documento=" + id + "(?!\\d)").test(m[0])) return new URL(m[0], base).href;
        }
      }
      return "";
    }

    /** Técnica da extensão SEI Monitor: tela "Incluir em Bloco de Assinatura" do próprio documento. */
    async function incluirNoBloco(item, avisar) {
      const numero = String(item.documento.bloco);
      await abrirProcesso(item, avisar);
      await avisar({ passo: "Incluindo no bloco " + numero });
      const id = item.idDocumento;
      let url = await aguardarCondicao_(() => linkDoDocumento("bloco_escolher", id), 4000, 500);
      if (!url) {
        const visao = await aguardarCondicao_(() => linkDoDocumento("arvore_visualizar", id), 20000, 500);
        if (visao) {
          const resposta = await fetch(visao, { credentials: "include" });
          url = linkDoDocumento("bloco_escolher", id, new TextDecoder("iso-8859-1").decode(await resposta.arrayBuffer()));
        }
      }
      if (!url) { // abre o documento na árvore, como um clique, e espera os botões dele
        for (const d of documentosDisponiveis_()) {
          const no = d.querySelector('a[href*="id_documento=' + id + '"][target]');
          if (no) { no.click(); break; }
        }
        url = await aguardarCondicao_(() => linkDoDocumento("bloco_escolher", id), 25000, 500);
      }
      if (!url) throw new Error('não encontrei o botão "Incluir em Bloco de Assinatura".');

      let doc = await navegar(() => { trabalho.src = url; });
      let select = doc && doc.getElementById("selBloco");
      if (!select) throw new Error("o SEI não abriu a tela de inclusão em bloco" + recusa(doc));
      const opcao = () => Array.from(select.options).find(o => o.value === numero || new RegExp("^\\s*" + numero + "\\b").test(o.text));
      let escolhida = opcao();
      if (!escolhida) throw new Error("o bloco não aparece no SEI para este documento (disponibilizado, concluído ou de outra unidade).");
      if (select.value !== escolhida.value) {
        doc = await navegar(() => { select.value = escolhida.value; select.form.submit(); });
        select = doc && doc.getElementById("selBloco");
        if (!select) throw new Error("a tela de inclusão em bloco não voltou como esperado.");
        escolhida = opcao();
        if (escolhida) select.value = escolhida.value;
      }
      const botao = doc.getElementById("sbmIncluir");
      if (!botao) throw new Error('não encontrei o botão "Incluir" da tela de bloco.');
      doc = await navegar(() => { botao.click(); });
      const dito = recusa(doc);
      if (dito !== "." && !/j[aá] (est|consta)/i.test(dito) && /erro|n[aã]o|inv[aá]lid/i.test(dito)) throw new Error("o SEI recusou" + dito);
    }

    /* ---------- condução ---------- */

    async function executar(item) {
      const avisar = async mudancas => {
        const r = await chrome.runtime.sendMessage({ type: "FILA_SOF_PASSO", sofId: item.sofId, mudancas: mudancas });
        // Sem a anotação gravada, um "salvar" poderia se repetir numa retomada.
        if (!r || !r.ok) throw new Error("A fila foi interrompida.");
      };
      const batimento = setInterval(() => { avisar({}).catch(() => {}); }, 20000);
      let fim;
      try {
        abaDaFila_ = true; // desliga o que content-sei.js faz sozinho nesta aba
        abrirJanela();
        janelaBusca_ = trabalho;
        const retomada = !!item.idDocumento;
        if (!item.numeroProcesso) {
          if (item.enviadoProcesso) throw erroConferir("processo", "O pedido do processo novo já tinha sido enviado. Confira no SEI se ele foi criado.");
          await criarProcesso(item, avisar);
        } else if (!retomada) await abrirProcesso(item, avisar);
        if (!item.idDocumento) {
          if (item.enviadoDocumento) throw erroConferir("documento", "O pedido da SOF já tinha sido enviado. Confira no processo " + item.numeroProcesso + " se ela foi criada.");
          await criarDocumento(item, avisar);
        }
        await escreverTexto(item, avisar, retomada);
        if (item.documento.bloco) {
          // A SOF já está pronta: falhar aqui só deixa um aviso, para nunca criar outra.
          let resultado;
          try { await incluirNoBloco(item, avisar); resultado = "Incluída no bloco " + item.documento.bloco + "."; }
          catch (erro) { resultado = "A SOF ficou FORA do bloco " + item.documento.bloco + ": " + erro.message + " Inclua pelo SEI."; }
          await avisar({ aviso: [item.aviso, resultado].filter(Boolean).join(" ") });
        }
        fim = { situacao: "feito" };
      } catch (erro) {
        fim = { situacao: erro.conferir ? "conferir" : "erro", conferir: erro.conferir || "", erro: String((erro && erro.message) || erro) };
      } finally {
        clearInterval(batimento);
      }
      chrome.runtime.sendMessage({ type: "FILA_SOF_FIM", sofId: item.sofId, fim: fim }).catch(() => {});
    }

    let rodando = false;
    chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
      if (!mensagem || mensagem.type !== "FILA_SOF_EXECUTAR" || remetente.id !== chrome.runtime.id) return false;
      responder({ ok: !rodando });
      if (!rodando) { rodando = true; executar(mensagem.item); }
      return false;
    });
  })();
}
