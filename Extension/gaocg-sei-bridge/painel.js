/**
 * GAOCG Conecta - painel lateral com o app GAOCG (teste em 2026-11-30, publicado na v0.74.0).
 *
 * O painel só mostra o app PUBLICADO (gaocg.netlify.app) num iframe: o código do app não
 * entra na extensão, então mudanças no app continuam valendo na hora, sem revisão da loja.
 *
 * - Ícone da extensão: abre este painel (background.js liga openPanelOnActionClick).
 * - "Abrir no app" num cartão do SEI: background.js grava {processo} em
 *   chrome.storage.session (CHAVE_DESTINO_) e abre o painel; aqui o app é carregado com
 *   ?processo=...#sof, e o app abre a SOF desse processo (js/app.js).
 * - ⚙ troca o app pelas configurações (o antigo popup.html), sem recarregar o app.
 * - Login: o app no painel pede a sessão da extensão (ver o listener de "message" abaixo).
 * - Avisos da extensão para o app (recibos alterados): o painel não é uma aba, então
 *   chrome.tabs.sendMessage não chega aqui; background.js também manda por
 *   chrome.runtime.sendMessage e este script repassa ao iframe por postMessage.
 */
const URL_APP_ = "https://gaocg.netlify.app/";
const ORIGEM_APP_ = new URL(URL_APP_).origin;
const CHAVE_DESTINO_ = "painelDestinoGaocg";

const quadroApp = document.getElementById("app");
const quadroConfig = document.getElementById("config");
const btnConfig = document.getElementById("btnConfig");

/** Endereço do app; com processo, abre direto na SOF dele. */
function urlDoApp_(destino) {
  if (!destino || !destino.processo) return URL_APP_;
  return URL_APP_ + "?processo=" + encodeURIComponent(destino.processo) + "#sof";
}

function mostrarApp_() {
  quadroConfig.hidden = true;
  quadroApp.hidden = false;
  btnConfig.setAttribute("aria-pressed", "false");
}

function abrirDestino_(destino) {
  mostrarApp_();
  quadroApp.src = urlDoApp_(destino);
}

async function iniciar_() {
  let destino = null;
  try {
    const d = await chrome.storage.session.get(CHAVE_DESTINO_);
    destino = d[CHAVE_DESTINO_] || null;
    // Só vale uma vez: fechar e reabrir o painel pelo ícone volta ao app normal.
    if (destino) await chrome.storage.session.remove(CHAVE_DESTINO_);
  } catch (e) { destino = null; }
  abrirDestino_(destino);
}

// Painel já aberto e o usuário clicou "Abrir no app" de novo, em outro processo.
chrome.storage.onChanged.addListener((mudancas, area) => {
  if (area !== "session") return;
  // Entrou no app numa aba com o painel parado na tela de login: o painel entra junto.
  if (mudancas.sessaoGaocg && mudancas.sessaoGaocg.newValue) enviarSessao_();
  if (!mudancas[CHAVE_DESTINO_]) return;
  const destino = mudancas[CHAVE_DESTINO_].newValue;
  if (!destino) return;
  abrirDestino_(destino);
  chrome.storage.session.remove(CHAVE_DESTINO_).catch(() => {});
});

chrome.runtime.onMessage.addListener((mensagem) => {
  if (!mensagem || mensagem.type !== "GAOCG_RECIBOS_ALTERADOS" || !quadroApp.contentWindow) return false;
  quadroApp.contentWindow.postMessage({
    origem: "gaocg-sei-bridge",
    tipo: "recibos-alterados",
    alteracoes: Array.isArray(mensagem.alteracoes) ? mensagem.alteracoes : []
  }, ORIGEM_APP_);
  return false;
});

/**
 * Login: o app guarda a sessão em sessionStorage, que começa vazio a cada vez que o painel
 * abre. Sem sessão, o app (js/app.js) pede a da extensão; aqui ela vai de volta com o
 * token e o usuário que o próprio app passou à extensão ao entrar (SESSAO_GAOCG). Só
 * responde ao iframe do app, e só para a origem do app.
 */
window.addEventListener("message", (evento) => {
  const d = evento.data;
  if (evento.source !== quadroApp.contentWindow || evento.origin !== ORIGEM_APP_) return;
  if (!d || d.origem !== "gaocg-app" || d.tipo !== "pedir-sessao") return;
  enviarSessao_();
});

async function enviarSessao_() {
  let token = null, usuario = null;
  try {
    const s = await chrome.storage.session.get(["sessaoGaocg", "sessaoGaocgUsuario"]);
    token = s.sessaoGaocg || null;
    usuario = s.sessaoGaocgUsuario || null;
  } catch (e) { token = null; }
  if (!quadroApp.contentWindow) return;
  quadroApp.contentWindow.postMessage({
    origem: "gaocg-sei-bridge",
    tipo: "sessao",
    token: token && usuario ? token : null,
    usuario: token && usuario ? usuario : null
  }, ORIGEM_APP_);
}

document.getElementById("btnRecarregar").addEventListener("click", () => {
  mostrarApp_();
  // O endereço atual do iframe é de outra origem (não dá para ler); recarrega o inicial.
  quadroApp.src = quadroApp.src;
});

btnConfig.addEventListener("click", () => {
  const abrir = quadroConfig.hidden;
  if (abrir && !quadroConfig.src) quadroConfig.src = "popup.html";
  quadroConfig.hidden = !abrir;
  quadroApp.hidden = abrir;
  btnConfig.setAttribute("aria-pressed", String(abrir));
});

document.getElementById("btnTelaCheia").addEventListener("click", () => {
  chrome.tabs.create({ url: URL_APP_ });
});

iniciar_();
