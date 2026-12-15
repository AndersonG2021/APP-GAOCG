/**
 * GAOCG Conecta - aviso das OBs fora do app dentro da página do SEI e do app (v0.70.1, pedido do usuário).
 *
 * A notificação do Windows não aparece para quem tem os avisos do Chrome desligados no sistema; este
 * cartão não depende disso. Ele aparece quando o usuário atualiza a tela (F5) e quando a busca acha OB
 * nova, e fica até ser fechado, até "Ver OBs" ou até não restar OB fora do app. Quem conta é o background.js.
 */
(() => {
  let hospedeiro = null;
  let titulo = null;

  const enviar = tipo => { try { chrome.runtime.sendMessage({ type: tipo }).catch(() => {}); } catch (e) { /* extensão recarregada */ } };
  const textoTotal = n => n === 1 ? "1 OB ainda não está no app" : n + " OBs ainda não estão no app";

  function fechar() {
    if (hospedeiro) hospedeiro.remove();
    hospedeiro = titulo = null;
  }

  function criar(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto) e.textContent = texto;
    return e;
  }

  function mostrar(total, linhas) {
    fechar();
    hospedeiro = document.createElement("div");
    // No SEI o canto de baixo costuma ter botões de outras extensões: o cartão fica acima deles.
    const base = location.hostname === "sei.pe.gov.br" ? 150 : 24;
    hospedeiro.style.cssText = "all:initial;position:fixed;right:16px;bottom:" + base + "px;z-index:2147483646";
    const raiz = hospedeiro.attachShadow({ mode: "closed" });
    const estilo = criar("style");
    estilo.textContent = `
      .cartao { width: 330px; max-width: calc(100vw - 32px); box-sizing: border-box; background: #fff; color: #222; border: 1px solid #d5d9de;
        border-left: 5px solid #c62828; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.28); padding: 12px 14px; font: 13px/1.45 system-ui, sans-serif; }
      .topo { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
      .origem { font-size: 11px; color: #666; }
      .titulo { font-size: 15px; font-weight: 700; margin: 1px 0 6px; }
      .linha { color: #444; font-size: 12px; overflow-wrap: anywhere; }
      button { font: inherit; cursor: pointer; border: 0; }
      .fechar { background: none; font-size: 20px; line-height: 1; color: #666; padding: 0 2px; }
      .ver { margin-top: 10px; background: #2f7d4a; color: #fff; font-weight: 600; padding: 7px 14px; border-radius: 6px; }
      button:focus-visible { outline: 2px solid #1d4fa3; outline-offset: 2px; }`;
    const cartao = criar("div", "cartao");
    cartao.setAttribute("role", "status");
    const topo = criar("div", "topo");
    const textos = criar("div");
    titulo = criar("div", "titulo", textoTotal(total));
    textos.append(criar("div", "origem", "GAOCG Conecta · Ordens Bancárias"), titulo);
    const x = criar("button", "fechar", "×");
    x.type = "button";
    x.title = "Fechar";
    x.setAttribute("aria-label", "Fechar aviso");
    x.addEventListener("click", fechar);
    topo.append(textos, x);
    const ver = criar("button", "ver", "Ver OBs");
    ver.type = "button";
    ver.addEventListener("click", () => { enviar("GAOCG_VER_OBS"); fechar(); });
    cartao.append(topo, ...(linhas || []).map(l => criar("div", "linha", l)), ver);
    raiz.append(estilo, cartao);
    document.documentElement.appendChild(hospedeiro);
  }

  chrome.runtime.onMessage.addListener(mensagem => {
    if (!mensagem) return false;
    if (mensagem.type === "GAOCG_AVISO_OBS") mostrar(mensagem.total, mensagem.linhas);
    // Anexou ou dispensou: o cartão aberto acompanha a conta e some no zero.
    else if (mensagem.type === "GAOCG_TOTAL_OBS" && hospedeiro) {
      if (mensagem.total) titulo.textContent = textoTotal(mensagem.total);
      else fechar();
    }
    return false;
  });

  const navegacao = performance.getEntriesByType("navigation")[0];
  if (navegacao && navegacao.type === "reload") enviar("GAOCG_TELA_ATUALIZADA");
})();
