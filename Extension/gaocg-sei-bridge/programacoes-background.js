/**
 * GAOCG Conecta - envio programado de SOFs (v0.73.0, pedido do usuário 2026-12-21).
 *
 * Carregado por background.js. O app programa um grupo de SOFs do Lote e entrega aqui a chave dessa
 * programação (PROGRAMACAO_SOF_GUARDAR): a sessão do app dura 24 h e não chegaria até a data marcada. As
 * SOFs só são buscadas no servidor na hora, então o que for editado ou cancelado até lá vale.
 *
 * Perto da hora, confere se o SEI está logado, avisa 30, 20 e 10 minutos antes se não estiver, e conta ao
 * servidor que este computador está acordado: se ele não estiver, o servidor avisa por e-mail. Na hora,
 * põe as SOFs na fila (fila-background.js). Passados 15 minutos sem conseguir, não envia mais sozinho.
 */
const CHAVE_PROGRAMACOES_ = "programacoesSof"; // [{ id, chave, quando, avisos, conferidoEm, seiOk, erro }]
const ALARME_PROGRAMACOES_ = "programacoesSof";
const MINUTO_MS_ = 60000;
const ANTECEDENCIA_MS_ = 35 * MINUTO_MS_;
const TOLERANCIA_PROGRAMACAO_MS_ = 15 * MINUTO_MS_;
const MARCOS_AVISO_ = [10, 20, 30];

const lerProgramacoes_ = async () => (await chrome.storage.local.get(CHAVE_PROGRAMACOES_))[CHAVE_PROGRAMACOES_] || [];

let ordemProgramacoes_ = Promise.resolve();
/** Lê, altera e grava sem outra alteração no meio. */
function mudarProgramacoes_(alterar) {
  const vez = ordemProgramacoes_.then(async () => {
    const lista = await lerProgramacoes_();
    await chrome.storage.local.set({ [CHAVE_PROGRAMACOES_]: alterar(lista) || lista });
  });
  ordemProgramacoes_ = vez.catch(() => {});
  return vez;
}
const esquecerProgramacao_ = id => mudarProgramacoes_(lista => lista.filter(p => p.id !== id));
const anotarProgramacao_ = (id, dados) => mudarProgramacoes_(lista => { const p = lista.find(x => x.id === id); if (p) Object.assign(p, dados); });

/** Pedido do app (chamado por onMessageExternal). Devolve null se não for daqui. */
async function pedidoDeProgramacao_(mensagem) {
  if (mensagem.type !== "PROGRAMACAO_SOF_GUARDAR") return null;
  const quando = new Date(mensagem.quando).getTime();
  if (!mensagem.id || !/^[0-9a-f]{64}$/.test(String(mensagem.chave)) || !(quando > Date.now())) return { ok: false, erro: "Programação inválida." };
  await mudarProgramacoes_(lista => { lista.push({ id: String(mensagem.id), chave: mensagem.chave, quando: quando, avisos: [], conferidoEm: 0, seiOk: null, erro: "" }); });
  vigiarProgramacoes_();
  return { ok: true };
}

/** { ok, erro }. Com uma aba do SEI aberta, testa o endereço dela (já validado pelo SEI); sem aba, a página inicial. */
async function conferirLoginSei_() {
  try {
    const { url } = await enderecoDoSei_();
    const r = await comLeitorEfisco_(() => pedirAoSei_({ tipo: "CONFERIR_LOGIN", url: url }));
    return { ok: !!r.ok, erro: r.ok ? "" : r.parar ? "O SEI não está logado neste navegador." : r.erro };
  } catch (e) {
    return { ok: false, erro: "Não consegui conferir o SEI." };
  }
}

const pedirProgramacao_ = (acao, p, dados) => postarNoAppGaocg_(Object.assign({ action: acao, id: p.id, chave: p.chave }, dados));
const horaDaProgramacao_ = p => new Date(p.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function antesDaHora_(p) {
  const falta = p.quando - Date.now();
  const marco = MARCOS_AVISO_.find(m => falta <= m * MINUTO_MS_);
  const marcoNovo = !!marco && !p.avisos.includes(marco);
  if (!marcoNovo && Date.now() - p.conferidoEm < 2.5 * MINUTO_MS_) return;
  const login = await conferirLoginSei_();
  const r = await pedirProgramacao_("progVerificar", p, { sei_ok: login.ok });
  // Cancelada, excluída ou toda enviada na mão: nada mais a fazer.
  if (r.ok ? !r.data.pendentes : /não encontrada/.test(r.error || "")) { await esquecerProgramacao_(p.id); return; }
  await anotarProgramacao_(p.id, { conferidoEm: Date.now(), seiOk: login.ok, avisos: marcoNovo ? p.avisos.concat(marco) : p.avisos });
  if (login.ok) chrome.notifications.clear("programacao-login-" + p.id);
  else if (marcoNovo) {
    await notificarEfisco_("programacao-login-" + p.id, "GAOCG: envio de SOF em " + Math.max(1, Math.round(falta / MINUTO_MS_)) + " min",
      login.erro + " Entre no SEI para o envio programado de " + horaDaProgramacao_(p) + " acontecer.", [{ title: "Abrir o SEI" }]);
  }
}

async function naHora_(p) {
  if (Date.now() - p.quando > TOLERANCIA_PROGRAMACAO_MS_) {
    const r = await pedirProgramacao_("progVerificar", p, {});
    await esquecerProgramacao_(p.id);
    if (r.ok && r.data.pendentes) await avisarPerdida_(p);
    return;
  }
  const login = await conferirLoginSei_();
  if (!login.ok) {
    if (p.erro !== login.erro) {
      await notificarEfisco_("programacao-login-" + p.id, "GAOCG: está na hora de enviar as SOFs", login.erro + " Entre no SEI em até 15 minutos para o envio acontecer.", [{ title: "Abrir o SEI" }]);
    }
    await anotarProgramacao_(p.id, { erro: login.erro });
    return;
  }
  const r = await pedirProgramacao_("progEnviar", p, {});
  if (!r.ok) { await anotarProgramacao_(p.id, { erro: r.error || "O app GAOCG não respondeu." }); return; }
  if (r.data.perdida) { await esquecerProgramacao_(p.id); await avisarPerdida_(p); return; }
  const recusadas = [];
  for (const item of r.data.itens) {
    const posto = await adicionarNaFila_(Object.assign({}, item, { prog: { id: p.id, chave: p.chave } }));
    if (!posto.ok && !/já está na fila/.test(posto.erro)) recusadas.push(item.rotulo);
  }
  await esquecerProgramacao_(p.id); // só depois de tudo na fila: se o navegador fechar antes, o pedido se repete sem duplicar
  chrome.notifications.clear("programacao-login-" + p.id);
  tocarFila_();
  const fora = recusadas.length + r.data.puladas.length;
  await notificarEfisco_("programacao-inicio-" + p.id, "GAOCG: envio programado",
    r.data.itens.length - recusadas.length + " SOF(s) entraram na fila do SEI. Deixe o Chrome aberto." + (fora ? " " + fora + " não puderam ser enviadas: confira no app." : ""), [{ title: "Abrir o app GAOCG" }]);
}

function avisarPerdida_(p) {
  return notificarEfisco_("programacao-perdida-" + p.id, "GAOCG: envio programado não realizado",
    "O envio de " + horaDaProgramacao_(p) + " não foi feito" + (p.erro ? " (" + p.erro.replace(/\.$/, "") + ")" : "") + ". As SOFs continuam no lote: envie agora ou programe outra hora.", [{ title: "Abrir o app GAOCG" }]);
}

let vigiando_ = null;
/** Pode ser chamada à vontade: uma conferência por vez. */
function vigiarProgramacoes_() {
  if (!vigiando_) vigiando_ = conferirProgramacoes_().catch(() => {}).finally(() => { vigiando_ = null; });
  return vigiando_;
}

async function conferirProgramacoes_() {
  // Já agenda o próximo minuto: se o navegador desligar este script no meio, ele volta.
  await agendarProgramacoes_();
  for (const p of await lerProgramacoes_()) {
    if (p.quando - Date.now() > ANTECEDENCIA_MS_) continue;
    try {
      await (p.quando > Date.now() ? antesDaHora_(p) : naHora_(p));
    } catch (e) { /* sem internet: tenta de novo no próximo minuto */ }
  }
  await agendarProgramacoes_();
}

async function agendarProgramacoes_() {
  const lista = await lerProgramacoes_();
  const fila = await lerFila_();
  const perto = lista.some(p => p.quando - Date.now() <= ANTECEDENCIA_MS_);
  // Não deixa o computador suspender sozinho perto da hora nem durante o envio. Fechar a tampa ainda suspende.
  const acordado = perto || fila.itens.some(i => i.prog && !fila.pausa && (i.situacao === "espera" || i.situacao === "rodando"));
  if (chrome.power) { if (acordado) chrome.power.requestKeepAwake("system"); else chrome.power.releaseKeepAwake(); }
  if (acordado) chrome.alarms.create(ALARME_PROGRAMACOES_, { delayInMinutes: 1, periodInMinutes: 1 });
  else if (lista.length) chrome.alarms.create(ALARME_PROGRAMACOES_, { when: Math.min(...lista.map(p => p.quando)) - ANTECEDENCIA_MS_ });
  else chrome.alarms.clear(ALARME_PROGRAMACOES_);
}

function aoClicarProgramacao_(id) {
  if (id.indexOf("programacao-") !== 0) return;
  chrome.tabs.create({ url: id.indexOf("programacao-login-") === 0 ? "https://sei.pe.gov.br/" : URL_APP_GAOCG_, active: true });
  chrome.notifications.clear(id);
}
chrome.notifications.onClicked.addListener(aoClicarProgramacao_);
chrome.notifications.onButtonClicked.addListener(id => aoClicarProgramacao_(id));
chrome.alarms.onAlarm.addListener(alarme => { if (alarme.name === ALARME_PROGRAMACOES_) vigiarProgramacoes_(); });
chrome.runtime.onStartup.addListener(vigiarProgramacoes_);
chrome.runtime.onInstalled.addListener(vigiarProgramacoes_);
