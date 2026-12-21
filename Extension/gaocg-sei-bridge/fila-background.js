/**
 * GAOCG Conecta - fila de SOFs criadas no SEI em segundo plano (v0.72.0, pedido do usuário 2026-12-16).
 *
 * Carregado por background.js (importScripts). O app manda a SOF pronta (FILA_SOF_ADICIONAR) e
 * acompanha (FILA_SOF_CONSULTAR / FILA_SOF_ACAO). Uma SOF por vez, cada uma numa aba própria aberta
 * por trás e fechada no fim: a pessoa segue usando o SEI, e navegar nele não interrompe a fila.
 *
 * Tudo fica em chrome.storage.local, porque o navegador desliga este script quando ele fica parado.
 * Só este arquivo grava a fila, e uma alteração por vez (mudarFila_).
 *
 * Situações: espera -> rodando -> feito | erro (dá para tentar de novo) | conferir (o SEI não
 * confirmou um "salvar": só a pessoa, olhando o SEI, decide se cria de novo).
 */
const CHAVE_FILA_SOF_ = "filaSof"; // { itens, ativo: { sofId, abaId, noticia, inicio } | null, pausa, processos }
const ALARME_FILA_SOF_ = "filaSof";
const SILENCIO_FILA_MS_ = 3 * 60 * 1000;
const LIMITE_ITEM_FILA_MS_ = 15 * 60 * 1000;
const CAMPOS_PASSO_FILA_ = ["passo", "aviso", "unidade", "numeroProcesso", "enviadoProcesso", "enviadoDocumento", "idDocumento", "urlEditor", "numeroSof", "textoOk"];
const REGEX_PROCESSO_FILA_ = /^\d{5,10}\.\d{6}\/\d{4}-\d{2}$/;

let ordemFila_ = Promise.resolve();

async function lerFila_() {
  const guardada = (await chrome.storage.local.get(CHAVE_FILA_SOF_))[CHAVE_FILA_SOF_] || {};
  return Object.assign({ itens: [], ativo: null, pausa: "", processos: {} }, guardada);
}

/** Lê, altera e grava sem outra alteração no meio. Devolve o que `alterar(fila)` devolver. */
function mudarFila_(alterar) {
  const vez = ordemFila_.then(async () => {
    const fila = await lerFila_();
    const retorno = await alterar(fila);
    await chrome.storage.local.set({ [CHAVE_FILA_SOF_]: fila });
    return retorno;
  });
  ordemFila_ = vez.catch(() => {});
  return vez;
}

const itemDaFila_ = (fila, sofId) => fila.itens.find(i => i.sofId === String(sofId));

/* ---------- pedidos do app ---------- */

function itemParaOApp_(i) {
  return {
    sofId: i.sofId, rotulo: i.rotulo, situacao: i.situacao, passo: i.passo || "", erro: i.erro || "", conferir: i.conferir || "",
    numeroProcesso: i.numeroProcesso || "", numeroSof: i.numeroSof || "",
    lote: !!i.lote && podeDevolver_(i),
    aviso: [i.aviso, i.unidade && i.processoNovo ? "Processo criado na unidade " + i.unidade + "." : ""].filter(Boolean).join(" "),
    gravar: i.gravarFalhou ? pendenteDeGravar_(i) : null
  };
}

/** Nada desta SOF nasceu no SEI (o processo pode já existir): ela pode voltar ao lote do app para ser corrigida. */
function podeDevolver_(i) {
  return (i.situacao === "espera" || i.situacao === "erro") && !i.idDocumento && !i.enviadoDocumento && !(i.enviadoProcesso && !i.numeroProcesso);
}

/** Processo e número que a SOF do app ainda não tem. */
function pendenteDeGravar_(i) {
  const dados = {};
  if (i.numeroProcesso && i.numeroProcesso !== i.gravado.sei) dados.sei = i.numeroProcesso;
  if (i.numeroSof && i.numeroSof !== i.gravado.sof_numero) dados.sof_numero = i.numeroSof;
  return Object.keys(dados).length ? dados : null;
}

function adicionarNaFila_(pedido) {
  return mudarFila_(fila => {
    const p = pedido || {};
    const numero = String(p.numeroProcesso || "").trim();
    const sofId = String(p.sofId || "");
    if (!sofId || !p.documento || !p.documento.conteudoHtml) return { ok: false, erro: "Pedido incompleto." };
    if (numero ? !REGEX_PROCESSO_FILA_.test(numero) : !p.mesmoDe && !(p.processoNovo && p.processoNovo.especificacao)) return { ok: false, erro: "Processo não informado." };
    const existente = itemDaFila_(fila, sofId);
    if (existente && existente.situacao !== "erro" && existente.situacao !== "espera") return { ok: false, erro: "esta SOF já está na fila" };
    const novo = {
      sofId: sofId, rotulo: String(p.rotulo || sofId), documento: p.documento, situacao: "espera",
      numeroProcesso: numero, mesmoDe: numero ? "" : String(p.mesmoDe || ""), processoNovo: numero || p.mesmoDe ? null : p.processoNovo,
      gravado: { sei: numero }, lote: !!p.lote, prog: p.prog || null // prog: { id, chave } do envio programado
    };
    if (!existente) fila.itens.push(novo);
    // Já começou no SEI: aproveita o que foi criado e só troca o texto.
    else if (existente.numeroProcesso && !existente.mesmoDe && (existente.processoNovo || existente.idDocumento)) Object.assign(existente, { documento: p.documento, situacao: "espera", erro: "" });
    else fila.itens[fila.itens.indexOf(existente)] = novo;
    return { ok: true };
  });
}

function removerDaFila_(fila, item) {
  fila.itens.splice(fila.itens.indexOf(item), 1);
  // Quem dependia do processo que este item ia criar: o próximo assume a criação.
  if (item.numeroProcesso) return;
  const dependentes = fila.itens.filter(i => i.mesmoDe === item.sofId);
  const herdeiro = dependentes.shift();
  if (!herdeiro) return;
  Object.assign(herdeiro, { mesmoDe: "", processoNovo: item.processoNovo });
  dependentes.forEach(i => { i.mesmoDe = herdeiro.sofId; });
}

function acaoNaFila_(sofId, acao, valor) {
  return mudarFila_(fila => {
    if (acao === "continuar") { fila.pausa = ""; return { ok: true }; }
    if (acao === "limpar") { fila.itens.filter(i => i.situacao === "feito" && !pendenteDeGravar_(i)).forEach(i => removerDaFila_(fila, i)); return { ok: true }; }
    const item = itemDaFila_(fila, sofId);
    if (!item) return { ok: false, erro: "Esta SOF não está mais na fila." };
    if (acao === "gravado") { item.gravado = { sei: item.numeroProcesso, sof_numero: item.numeroSof }; item.gravarFalhou = false; return { ok: true }; }
    if (item.situacao === "rodando") return { ok: false, erro: "Esta SOF está sendo criada agora. Espere terminar." };
    const voltar = mudancas => { Object.assign(item, { situacao: "espera", erro: "", conferir: "" }, mudancas); return { ok: true }; };
    if (acao === "remover") {
      if (item.situacao === "conferir" && item.conferir === "processo") return { ok: false, erro: "Antes, confira no SEI se o processo foi criado." };
      removerDaFila_(fila, item);
      return { ok: true };
    }
    if (acao === "devolver") {
      if (!podeDevolver_(item)) return { ok: false, erro: "Esta SOF já começou a ser criada no SEI." };
      removerDaFila_(fila, item);
      return { ok: true, numeroProcesso: item.numeroProcesso || "" };
    }
    if (acao === "repetir" && item.situacao === "erro") return voltar({});
    if (acao === "liberar" && item.situacao === "conferir") return voltar(item.conferir === "processo" ? { enviadoProcesso: false } : { enviadoDocumento: false });
    if (acao === "informar" && item.situacao === "conferir" && item.conferir === "processo") {
      if (!REGEX_PROCESSO_FILA_.test(String(valor))) return { ok: false, erro: "Número de processo inválido." };
      fila.processos[item.sofId] = valor;
      return voltar({ numeroProcesso: valor });
    }
    return { ok: false, erro: "Ação não permitida agora." };
  });
}

/** Mensagens do app (chamado por onMessageExternal, em background.js). Devolve null se não for da fila. */
async function pedidoDaFila_(mensagem) {
  if (mensagem.type === "FILA_SOF_CONSULTAR") {
    const fila = await lerFila_();
    return { ok: true, pausa: fila.pausa, itens: fila.itens.map(itemParaOApp_), programa: true, blocos: true, programacoes: (await lerProgramacoes_()).map(p => p.id) };
  }
  let resposta = null;
  if (mensagem.type === "FILA_SOF_ADICIONAR") resposta = await adicionarNaFila_(mensagem.item);
  else if (mensagem.type === "FILA_SOF_ACAO") resposta = await acaoNaFila_(mensagem.sofId, mensagem.acao, mensagem.valor);
  else return null;
  tocarFila_();
  return resposta;
}

/* ---------- execução ---------- */

/** Começa a próxima SOF, se nenhuma estiver rodando. Pode ser chamada à vontade. */
async function tocarFila_() {
  const item = await mudarFila_(fila => {
    if (fila.ativo || fila.pausa) return null;
    for (const i of fila.itens.filter(x => x.situacao === "espera")) {
      if (!i.numeroProcesso && i.mesmoDe) {
        const numero = fila.processos[i.mesmoDe];
        if (numero) i.numeroProcesso = numero;
        else if (itemDaFila_(fila, i.mesmoDe)) continue; // espera a SOF que cria o processo
        else { Object.assign(i, { situacao: "erro", erro: "O processo novo da SOF anterior não foi criado. Desista deste envio e mande a SOF de novo com o número do processo." }); continue; }
      }
      Object.assign(i, { situacao: "rodando", passo: "Abrindo o SEI", erro: "", aviso: "" });
      fila.ativo = { sofId: i.sofId, abaId: 0, inicio: Date.now(), noticia: Date.now() };
      return JSON.parse(JSON.stringify(i));
    }
    return null;
  });
  if (!item) {
    const fila = await lerFila_();
    if (!fila.ativo) chrome.alarms.clear(ALARME_FILA_SOF_);
    return;
  }
  chrome.alarms.create(ALARME_FILA_SOF_, { periodInMinutes: 1 });
  try {
    const abaId = await abrirAbaDaFila_(item.sofId);
    const r = await chrome.tabs.sendMessage(abaId, { type: "FILA_SOF_EXECUTAR", item: item });
    if (!r || !r.ok) throw new Error("A aba do SEI não aceitou o pedido.");
  } catch (erro) {
    await encerrarItem_(item.sofId, { situacao: "erro", erro: erro.message, pausa: erro.semLogin ? "O SEI pediu login. Entre no SEI neste navegador e continue a fila." : "" });
  }
}

/** Endereço inicial de uma aba do SEI já aberta (traz o código de validação); sem nenhuma, a página inicial. */
async function enderecoDoSei_() {
  const abas = (await chrome.tabs.query({ url: "https://sei.pe.gov.br/*" })).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const aba of abas) {
    try {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: aba.id },
        func: () => { const a = document.querySelector('a[href*="acao=procedimento_controlar"]'); return a ? a.href : ""; }
      });
      if (r && /^https:\/\/sei\.pe\.gov\.br\//.test(r.result || "")) return { url: r.result, janela: aba.windowId };
    } catch (e) { /* aba que não deixa ler: tenta a próxima */ }
  }
  return { url: "https://sei.pe.gov.br/", janela: abas[0] && abas[0].windowId };
}

/** Abre a aba por trás, espera o SEI carregar com a pessoa logada e põe nela o script que cria a SOF. */
async function abrirAbaDaFila_(sofId) {
  const destino = await enderecoDoSei_();
  const opcoes = { url: destino.url.split("#")[0] + "#gaocgFila", active: false };
  if (destino.janela !== undefined) opcoes.windowId = destino.janela;
  const aba = await chrome.tabs.create(opcoes);
  await mudarFila_(fila => { if (fila.ativo && fila.ativo.sofId === sofId) fila.ativo.abaId = aba.id; });
  chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {});

  let semLoginDesde = 0;
  for (const fim = Date.now() + 60000; Date.now() < fim;) {
    await new Promise(r => setTimeout(r, 700));
    const atual = await chrome.tabs.get(aba.id).catch(() => { throw new Error("A aba do SEI foi fechada."); });
    if (atual.status !== "complete") continue;
    let tela = null;
    try {
      tela = (await chrome.scripting.executeScript({
        target: { tabId: aba.id },
        func: () => ({ logado: !!document.querySelector('#txtPesquisaRapida, a[href*="acao=procedimento_controlar"]'), login: !!document.querySelector("input[type=password]") })
      }))[0].result;
    } catch (e) { continue; } // a página ainda está trocando
    if (tela.logado) {
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["fila-sof.js"] });
      return aba.id;
    }
    if (!tela.login) { semLoginDesde = 0; continue; }
    if (!semLoginDesde) semLoginDesde = Date.now();
    if (Date.now() - semLoginDesde > 3000) throw Object.assign(new Error("O SEI pediu login."), { semLogin: true });
  }
  throw new Error("O SEI não abriu em um minuto.");
}

/** Fim de uma SOF: registra, fecha a aba e chama a próxima. */
async function encerrarItem_(sofId, fim) {
  const ativo = await mudarFila_(fila => {
    if (!fila.ativo || fila.ativo.sofId !== sofId) return null;
    const item = itemDaFila_(fila, sofId);
    const antes = fila.ativo;
    fila.ativo = null;
    if (fim.pausa) { fila.pausa = fim.pausa; Object.assign(item, { situacao: "espera", erro: "" }); }
    else Object.assign(item, { situacao: fim.situacao, conferir: fim.conferir || "", erro: fim.erro || "", passo: "" });
    if (item.situacao === "feito") item.documento = null; // o texto já está no SEI: não precisa ocupar espaço
    return antes;
  });
  if (!ativo) return;
  if (ativo.abaId) chrome.tabs.remove(ativo.abaId).catch(() => {});
  await gravarNoApp_(sofId);
  tocarFila_();
}

/** Parou sem avisar (aba fechada, página travada): o que foi enviado e não confirmado precisa de conferência. */
async function interromperItem_(motivo) {
  const fila = await lerFila_();
  const item = fila.ativo && itemDaFila_(fila, fila.ativo.sofId);
  if (!item) { if (fila.ativo) await mudarFila_(f => { f.ativo = null; }); return; }
  const conferir = item.enviadoProcesso && !item.numeroProcesso ? "processo" : item.enviadoDocumento && !item.idDocumento ? "documento" : "";
  await encerrarItem_(item.sofId, {
    situacao: conferir ? "conferir" : "erro", conferir: conferir,
    erro: motivo + (conferir ? " O pedido já tinha ido para o SEI: confira " + (conferir === "processo" ? "se o processo foi criado." : "no processo " + item.numeroProcesso + " se a SOF foi criada.") : "")
  });
}

async function vigiarFila_() {
  const { ativo } = await lerFila_();
  if (!ativo) { tocarFila_(); return; }
  const agora = Date.now();
  const existe = !ativo.abaId || await chrome.tabs.get(ativo.abaId).then(() => true, () => false);
  if (!existe) await interromperItem_("A aba do SEI foi fechada.");
  else if (agora - ativo.noticia > SILENCIO_FILA_MS_ || agora - ativo.inicio > LIMITE_ITEM_FILA_MS_) await interromperItem_("O SEI parou de responder.");
}

/** Grava na SOF do app o processo criado e o número dado pelo SEI. Sem sessão, o app grava quando consultar a fila. */
async function gravarNoApp_(sofId) {
  const item = itemDaFila_(await lerFila_(), sofId);
  const dados = item && pendenteDeGravar_(item);
  if (!dados) return;
  let ok = false;
  try {
    if (item.prog) ok = !!(await postarNoAppGaocg_({ action: "progGravar", id: item.prog.id, chave: item.prog.chave, sofId: sofId, data: dados })).ok;
    else {
      const token = (await chrome.storage.session.get(CHAVE_SESSAO_GAOCG_))[CHAVE_SESSAO_GAOCG_];
      ok = !!token && !!(await postarNoAppGaocg_({ action: "atualizarSof", token: token, id: sofId, data: dados })).ok;
    }
  } catch (e) { /* o app grava */ }
  await mudarFila_(fila => {
    const i = itemDaFila_(fila, sofId);
    if (!i) return;
    if (ok) { Object.assign(i.gravado, dados); i.gravarFalhou = !!pendenteDeGravar_(i); }
    else i.gravarFalhou = true;
  });
}

/* ---------- mensagens da aba da fila ---------- */

/** Roda na página do SEI (MAIN world), só no quadro que tem o formulário do processo novo. */
function acaoNoFormularioDoProcesso_(op, dados) {
  if (!document.getElementById("frmProcedimentoCadastro")) return null;
  try {
    if (op === "assunto") {
      window.objLupaAssuntos.adicionar(String(dados.id), String(dados.texto), document.getElementById("txtAssunto"));
      const oculto = document.getElementById("hdnAssuntos");
      return { ok: !!(oculto && oculto.value) };
    }
    const alertas = [];
    window.alert = m => { alertas.push(String(m)); };
    window.confirm = m => { alertas.push(String(m)); return false; };
    const aceitou = typeof window.OnSubmitForm === "function" ? !!window.OnSubmitForm() : true;
    return { ok: aceitou && !alertas.length, alertas: alertas };
  } catch (e) {
    return { ok: false, erro: String((e && e.message) || e) };
  }
}

chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
  if (!mensagem || !/^FILA_SOF_(PASSO|FIM|PAGINA)$/.test(mensagem.type) || remetente.id !== chrome.runtime.id || !remetente.tab) return false;
  (async () => {
    const abaId = remetente.tab.id;
    if (mensagem.type === "FILA_SOF_PASSO") {
      const ok = await mudarFila_(fila => {
        // Aba que a fila já deu por perdida não pode continuar salvando coisas no SEI.
        if (!fila.ativo || fila.ativo.abaId !== abaId || fila.ativo.sofId !== mensagem.sofId) return false;
        const item = itemDaFila_(fila, mensagem.sofId);
        fila.ativo.noticia = Date.now();
        CAMPOS_PASSO_FILA_.forEach(c => { if (c in mensagem.mudancas) item[c] = mensagem.mudancas[c]; });
        if (mensagem.mudancas.numeroProcesso) fila.processos[item.sofId] = item.numeroProcesso;
        return true;
      });
      responder({ ok: ok });
      if (ok && (mensagem.mudancas.numeroProcesso || mensagem.mudancas.numeroSof)) gravarNoApp_(mensagem.sofId);
      return;
    }
    const fila = await lerFila_();
    if (!fila.ativo || fila.ativo.abaId !== abaId) { responder({ ok: false, erro: "Fora da fila." }); return; }
    if (mensagem.type === "FILA_SOF_FIM") {
      responder({ ok: true });
      await encerrarItem_(mensagem.sofId, mensagem.fim);
      return;
    }
    const resultados = await chrome.scripting.executeScript({
      target: { tabId: abaId, allFrames: true }, world: "MAIN", func: acaoNoFormularioDoProcesso_, args: [mensagem.op, mensagem.dados || {}]
    });
    responder(resultados.map(r => r && r.result).find(Boolean) || { ok: false, erro: "Formulário do processo não encontrado." });
  })().catch(erro => responder({ ok: false, erro: String((erro && erro.message) || erro) }));
  return true;
});

chrome.tabs.onRemoved.addListener(async abaId => {
  const { ativo } = await lerFila_();
  if (ativo && ativo.abaId === abaId) interromperItem_("A aba do SEI foi fechada.");
});
chrome.alarms.onAlarm.addListener(alarme => { if (alarme.name === ALARME_FILA_SOF_) vigiarFila_(); });
chrome.runtime.onStartup.addListener(vigiarFila_);
chrome.runtime.onInstalled.addListener(vigiarFila_);
