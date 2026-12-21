/**
 * GAOCG Conecta - leitor do SEI no documento offscreen (v0.71.0). Só o background pede. O documento
 * offscreen não tem chrome.tabs: o HTML das abas do SEI já abertas vem no pedido (sei-segundo-plano.js).
 */
async function lerNesDoProcesso_(numero, abas, ignorar) {
  const processo = await lerProcessoSei_(numero, await obterPesquisaSei_(abas));
  const pular = new Set(ignorar || []);
  const notas = [];
  for (const doc of processo.notas.filter(d => !pular.has(d.id))) {
    const nota = { id: doc.id, nome: doc.nome, url: doc.url, ne: null, erro: "" };
    try {
      nota.ne = dadosDaNe_(await textoDoPdfOb_(await baixarPdfSei_(doc.url)));
      if (!nota.ne) nota.erro = "O PDF não tem texto que dê para ler.";
    } catch (e) {
      nota.erro = String(e && e.message ? e.message : e);
    }
    notas.push(nota);
  }
  return { numeroProcesso: processo.numeroProcesso, pastasComErro: processo.pastasComErro, notas: notas };
}

/** Envio programado (programacoes-background.js): há alguém logado no SEI? */
async function conferirLogin_(url) {
  const pagina = await paginaSei_(url || URL_SEI_);
  if (!formularioPesquisaSei_(pagina.doc, pagina.url)) throw new SemLoginSei_("Entre no SEI neste navegador.");
  return true;
}

chrome.runtime.onMessage.addListener((mensagem, remetente, responder) => {
  if (!mensagem || mensagem.alvo !== "offscreen-sei" || remetente.id !== chrome.runtime.id) return false;
  const tarefa = mensagem.tipo === "LER_NES" ? lerNesDoProcesso_(mensagem.numero, mensagem.abas, mensagem.ignorar)
    : mensagem.tipo === "BAIXAR_PDF" ? baixarPdfSei_(mensagem.url).then(paraBase64_)
    : mensagem.tipo === "ENDERECO_PROCESSO" ? obterPesquisaSei_(mensagem.abas, true).then(p => enderecoDoProcessoSei_(mensagem.numero, p))
    : mensagem.tipo === "LISTAR_BLOCOS" ? listarBlocosSei_(mensagem.abas)
    : mensagem.tipo === "CONFERIR_LOGIN" ? conferirLogin_(mensagem.url)
    : Promise.reject(new Error("Pedido desconhecido."));
  tarefa
    .then(dados => responder({ ok: true, dados: dados }))
    // parar: o problema vale para todos os processos (sem login, unidade errada), não adianta seguir.
    .catch(e => responder({ ok: false, parar: e instanceof SemLoginSei_ || e instanceof UnidadeErradaSei_, erro: String(e && e.message ? e.message : e) }));
  return true;
});
