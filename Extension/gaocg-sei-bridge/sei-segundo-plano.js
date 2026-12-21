/**
 * GAOCG Conecta - leitura de um processo do SEI em segundo plano (2026-12-15, pedido do usuário).
 *
 * Acha o processo pelo número e lista as Notas de Empenho da árvore sem abrir aba nem mexer na tela
 * do SEI. Usa o login que a pessoa já tem no navegador (nunca digita senha) e só LÊ: pesquisa,
 * abre a árvore e as pastas e baixa PDFs. Roda numa página da extensão (precisa de DOMParser).
 *
 * Os endereços do SEI levam um código de validação (infra_hash) que só o próprio SEI gera. Por isso
 * a pesquisa parte sempre do formulário "Pesquisar..." de uma página que o SEI entregou: a de uma
 * aba já aberta ou, sem aba, a página inicial. Nenhum endereço é montado à mão.
 */
const URL_SEI_ = "https://sei.pe.gov.br/";
const LIMITE_SEI_MS_ = 45000;
const REGEX_NE_ARVORE_ = /\d{4}\s*NE\s*\d{6}|nota\s+de\s+empenho/i;

// Os processos das NEs de reforço só tramitam na SES-GAOCG (usuário, 2026-12-15): em outra unidade não há acesso.
const UNIDADE_NE_SEI_ = "SES-GAOCG";

class SemLoginSei_ extends Error {}
class UnidadeErradaSei_ extends Error {}

/** Sigla da unidade ativa no topo da página do SEI, sem espaços; "" se não achar. */
function unidadeDaPaginaSei_(doc) {
  for (const seletor of ["#lnkInfraUnidade", "#selInfraUnidades", "[id*='InfraUnidade']"]) {
    const el = doc.querySelector(seletor);
    if (!el) continue;
    const opcao = el.tagName === "SELECT" && (el.querySelector("option[selected]") || el.options[0]);
    const sigla = (opcao ? opcao.textContent : el.textContent || el.value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, "");
    if (/[A-Z]/.test(sigla)) return sigla;
  }
  return "";
}

const soDigitosSei_ = t => String(t || "").replace(/\D/g, "");

async function pedirSei_(url, opcoes) {
  if (new URL(url).origin + "/" !== URL_SEI_) throw new Error("Endereço fora do SEI.");
  let resposta;
  try {
    resposta = await fetch(url, Object.assign({ credentials: "include", cache: "no-store", signal: AbortSignal.timeout(LIMITE_SEI_MS_) }, opcoes || {}));
  } catch (e) {
    throw new Error(e && e.name === "TimeoutError" ? "O SEI demorou demais para responder." : "Não consegui falar com o SEI.");
  }
  if (!resposta.ok) throw new Error("O SEI respondeu com erro (HTTP " + resposta.status + ").");
  return resposta;
}

/** Página do SEI (ISO-8859-1) com o endereço final, depois dos redirecionamentos. */
async function paginaSei_(url, corpo) {
  const resposta = await pedirSei_(url, corpo ? {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: corpo.toString()
  } : null);
  const charset = (/charset=([\w-]+)/i.exec(resposta.headers.get("content-type") || "") || [])[1] || "iso-8859-1";
  const html = new TextDecoder(charset).decode(await resposta.arrayBuffer());
  const doc = new DOMParser().parseFromString(html, "text/html");
  if (/\/sip\/|acao=login/i.test(resposta.url) || doc.querySelector("input[type=password]")) throw new SemLoginSei_("Entre no SEI neste navegador.");
  return { url: resposta.url, html: html, doc: doc };
}

const absolutoSei_ = (href, base) => new URL(String(href || "").replace(/&amp;/g, "&"), base).href;

/** Formulário "Pesquisar..." do topo do SEI: { acao, campos, nome, unidade }. */
function formularioPesquisaSei_(doc, base) {
  const campo = doc.querySelector('#txtPesquisaRapida, input[name="txtPesquisaRapida"], input[placeholder*="Pesquisar" i]');
  const form = campo && campo.closest("form");
  if (!form || !campo.name) return null;
  const campos = Array.from(form.querySelectorAll("input[type=hidden]")).filter(i => i.name).map(i => [i.name, i.value]);
  return { acao: absolutoSei_(form.getAttribute("action"), base), campos: campos, nome: campo.name, unidade: unidadeDaPaginaSei_(doc) };
}

/** `abas`: [{ url, html }] das abas do SEI já abertas, da usada por último para a mais antiga. */
function pesquisaDasAbas_(abas) {
  for (const aba of abas || []) {
    const achado = formularioPesquisaSei_(new DOMParser().parseFromString(aba.html, "text/html"), aba.url);
    if (achado) return achado;
  }
  return null;
}

/** A unidade não é trocada aqui: isso mudaria o SEI que a pessoa tem aberto. */
function conferirUnidadeSei_(pesquisa) {
  if (pesquisa.unidade && pesquisa.unidade !== UNIDADE_NE_SEI_) {
    throw new UnidadeErradaSei_("O SEI está na unidade " + pesquisa.unidade + ". Troque para " + UNIDADE_NE_SEI_ + " no SEI e busque de novo.");
  }
  return pesquisa;
}

async function obterPesquisaSei_(abas, qualquerUnidade) {
  const conferir = qualquerUnidade ? p => p : conferirUnidadeSei_;
  const daAba = pesquisaDasAbas_(abas);
  if (daAba) return conferir(Object.assign(daAba, { origem: "aba aberta" }));
  const inicio = await paginaSei_(URL_SEI_);
  const form = formularioPesquisaSei_(inicio.doc, inicio.url);
  if (!form) throw new SemLoginSei_("Não achei a pesquisa do SEI. Entre no SEI neste navegador.");
  return conferir(Object.assign(form, { origem: "página inicial" }));
}

/**
 * Blocos de assinatura da unidade aberta no SEI que ainda aceitam documento (v0.75.0). Só lê a tela
 * Blocos > Assinatura; o endereço sai do menu de uma página que o SEI entregou.
 */
async function listarBlocosSei_(abas) {
  const seletor = 'a[href*="acao=bloco_assinatura_listar"]';
  let url = "", unidade = "";
  for (const aba of abas || []) {
    const doc = new DOMParser().parseFromString(aba.html, "text/html");
    const a = doc.querySelector(seletor);
    if (a) { url = absolutoSei_(a.getAttribute("href"), aba.url); unidade = unidadeDaPaginaSei_(doc); break; }
  }
  if (!url) {
    const inicio = await paginaSei_(URL_SEI_);
    const a = inicio.doc.querySelector(seletor);
    if (!a) throw new SemLoginSei_("Entre no SEI neste navegador para ver os blocos.");
    url = absolutoSei_(a.getAttribute("href"), inicio.url);
    unidade = unidadeDaPaginaSei_(inicio.doc);
  }

  const blocos = [], vistos = new Set();
  const ler = doc => doc.querySelectorAll("#tblBlocos tr").forEach(tr => {
    const a = tr.querySelector('td[data-label="Número"] a');
    const numero = a ? a.textContent.trim() : "";
    if (!numero || vistos.has(numero)) return;
    vistos.add(numero);
    const celula = r => ((tr.querySelector('td[data-label="' + r + '"]') || {}).textContent || "").replace(/\s+/g, " ").trim();
    const concluido = a.classList.contains("ancoraBlocoConcluido") || tr.classList.contains("trVermelha");
    if (!concluido && /^(gerado|retornado)$/i.test(celula("Estado"))) blocos.push({ numero: numero, descricao: celula("Descrição") });
  });
  let pagina = await paginaSei_(url);
  if (!pagina.doc.getElementById("tblBlocos") && !pagina.doc.getElementById("frmBlocoLista")) throw new Error("Não consegui abrir a lista de blocos do SEI.");
  unidade = unidadeDaPaginaSei_(pagina.doc) || unidade;
  ler(pagina.doc);
  for (let n = 0; n < 15; n++) {
    const form = pagina.doc.getElementById("frmBlocoLista"), atual = pagina.doc.getElementById("hdnInfraPaginaAtual");
    if (!pagina.doc.querySelector("#lnkInfraProximaPaginaSuperior, #lnkInfraProximaPaginaInferior") || !form || !atual) break;
    const campos = new URLSearchParams();
    for (const c of Array.from(form.querySelectorAll("input[name], select[name]"))) {
      if (/^(submit|button|image)$/i.test(c.type) || (/^(checkbox|radio)$/i.test(c.type) && !c.checked)) continue;
      campos.append(c.name, c.value);
    }
    campos.set("hdnInfraPaginaAtual", String(Number(atual.value || 0) + 1));
    const antes = vistos.size;
    pagina = await paginaSei_(absolutoSei_(form.getAttribute("action"), url), campos);
    ler(pagina.doc);
    if (vistos.size === antes) break;
  }
  return { unidade: unidade, blocos: blocos };
}

function enderecoDaArvore_(pagina) {
  const quadro = pagina.doc.querySelector('iframe#ifrArvore, iframe[name="ifrArvore"], iframe[src*="acao=procedimento_visualizar"]');
  const src = quadro && quadro.getAttribute("src");
  return src ? absolutoSei_(src, pagina.url) : "";
}

/** Mesmas regras da leitura com o processo aberto (documentosDoScriptSei_, content-sei.js). */
function documentosDoHtmlSei_(texto, base) {
  const fontes = {};
  for (const m of texto.matchAll(/Nos\[(\d+)\]\.src\s*=\s*'([^']*)'/g)) fontes[m[1]] = m[2];
  const documentos = [];
  for (const m of texto.matchAll(/Nos\[(\d+)\]\s*=\s*new infraArvoreNo\("DOCUMENTO","(\d+)","[^"]*",(?:"[^"]*"|null),(?:"[^"]*"|null),"([^"]*)"/g)) {
    const src = fontes[m[1]] || "";
    if (/acao=documento_download_anexo/.test(src)) documentos.push({ id: m[2], nome: m[3], url: absolutoSei_(src, base) });
  }
  return documentos;
}

/** Endereço da página do processo, para abrir numa aba; "" se a pesquisa não levou direto a ele. */
async function enderecoDoProcessoSei_(numero, pesquisa) {
  const corpo = new URLSearchParams(pesquisa.campos);
  corpo.set(pesquisa.nome, String(numero).trim());
  const pagina = await paginaSei_(pesquisa.acao, corpo);
  if (/acao=procedimento_trabalhar/.test(pagina.url)) return pagina.url;
  const link = Array.from(pagina.doc.querySelectorAll('a[href*="acao=procedimento_trabalhar"]')).find(a => soDigitosSei_(a.textContent) === soDigitosSei_(numero));
  return link ? absolutoSei_(link.getAttribute("href"), pagina.url) : "";
}

/** { numeroProcesso, pastas, documentos, notas }: documentos PDF do processo, e os que são NE pelo nome. */
async function lerProcessoSei_(numero, pesquisa, aoPasso) {
  const passo = aoPasso || (() => {});
  const alvo = soDigitosSei_(numero);
  if (alvo.length < 10) throw new Error("Número de processo inválido.");
  const corpo = new URLSearchParams(pesquisa.campos);
  corpo.set(pesquisa.nome, String(numero).trim());
  let pagina = await paginaSei_(pesquisa.acao, corpo);
  passo("pesquisa", (/acao=(\w+)/.exec(pagina.url) || [])[1] || "sem ação no endereço");
  let urlArvore = enderecoDaArvore_(pagina);
  if (!urlArvore) {
    // Caiu na lista de resultados: segue só o link com exatamente este número.
    const link = Array.from(pagina.doc.querySelectorAll('a[href*="acao=procedimento_trabalhar"]')).find(a => soDigitosSei_(a.textContent) === alvo);
    if (!link) throw new Error("O SEI não abriu o processo " + numero + " (não existe ou sem acesso nesta unidade).");
    pagina = await paginaSei_(absolutoSei_(link.getAttribute("href"), pagina.url));
    passo("resultado da lista", "processo aberto");
    urlArvore = enderecoDaArvore_(pagina);
    if (!urlArvore) throw new Error("O SEI abriu o processo sem a árvore de documentos.");
  }
  const arvore = await paginaSei_(urlArvore);
  const processo = /new infraArvoreNo\("PROCESSO","(\d+)",[^,]*,"[^"]*",(?:"[^"]*"|null),"([^"]*)"/.exec(arvore.html);
  if (!processo) throw new Error("Não consegui ler a árvore do processo " + numero + ".");
  // Nunca seguir com outro processo (ex.: a pesquisa abriu um relacionado).
  if (soDigitosSei_(processo[2]) !== alvo) throw new Error("O SEI abriu o processo " + processo[2] + ", não o " + numero + ".");
  const documentos = documentosDoHtmlSei_(arvore.html, arvore.url);

  // Pastas recolhidas: o SEI só entrega o conteúdo quando o frmArvore é enviado ao link da pasta.
  const form = arvore.doc.getElementById("frmArvore");
  const pastas = form ? Array.from(arvore.html.matchAll(/Pastas\[(\d+)\]\['link'\]\s*=\s*'([^']*)'/g)) : [];
  let pastasComErro = 0;
  for (const [, n, link] of pastas) {
    const protocolos = (new RegExp("Pastas\\[" + n + "\\]\\['protocolos'\\]\\s*=\\s*'([^']*)'").exec(arvore.html) || [])[1] || "";
    const dados = new URLSearchParams();
    Array.from(form.elements).forEach(e => { if (e.name) dados.set(e.name, e.value); });
    dados.set("hdnPastaAtual", "PASTA" + n);
    dados.set("hdnProtocolos", protocolos);
    try {
      const pasta = await paginaSei_(absolutoSei_(link, arvore.url), dados);
      documentos.push(...documentosDoHtmlSei_(pasta.html, arvore.url));
    } catch (e) {
      if (e instanceof SemLoginSei_) throw e;
      pastasComErro++;
    }
  }
  const unicos = Array.from(new Map(documentos.map(d => [d.id, d])).values());
  passo("árvore", unicos.length + " PDF(s), " + pastas.length + " pasta(s)" + (pastasComErro ? ", " + pastasComErro + " não abriram" : ""));
  return { numeroProcesso: processo[2], pastas: pastas.length, pastasComErro: pastasComErro, documentos: unicos, notas: unicos.filter(d => REGEX_NE_ARVORE_.test(d.nome)) };
}

async function baixarPdfSei_(url) {
  const buffer = await (await pedirSei_(url)).arrayBuffer();
  if (String.fromCharCode(...new Uint8Array(buffer.slice(0, 5))) !== "%PDF-") throw new Error("O SEI não devolveu um PDF.");
  return buffer;
}

/*
 * Os 12 valores do cronograma saem do PDF por linha da tabela (3 colunas de 4 meses): jan, mai, set,
 * fev, jun, out... Conferido em NEs reais com os meses no nome do arquivo.
 */
const ORDEM_CRONOGRAMA_NE_ = [1, 5, 9, 2, 6, 10, 3, 7, 11, 4, 8, 12];

/** Prévia da NE lida no navegador (textoDoPdfOb_): { numero, mae, total, meses: [{mes, valor}] } ou null. */
function dadosDaNe_(textoPdf) {
  const t = String(textoPdf || "").replace(/\s+/g, " ");
  const numeros = Array.from(new Set((t.match(/\b\d{4}NE\d{6}\b/gi) || []).map(x => x.toUpperCase())));
  if (!/NOTA\s+DE\s+EMPENHO/i.test(t) || !numeros.length) return null;
  const valor = x => Number(x.replace(/\./g, "").replace(",", "."));
  const reValor = /\d{1,3}(?:\.\d{3})*,\d{2}/g;
  const total = /(?<!PRE[ÇC]O\s)\bTOTAL\s*:?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i.exec(t);
  const inicio = t.search(/CRONOGRAMA\s+DE\s+DESEMBOLSO/i);
  const valores = inicio >= 0 ? (t.slice(inicio).match(reValor) || []).slice(0, 12).map(valor) : [];
  const meses = valores.length === 12
    ? valores.map((v, i) => ({ mes: ORDEM_CRONOGRAMA_NE_[i], valor: v })).filter(m => m.valor > 0).sort((a, b) => a.mes - b.mes) : [];
  const totalNe = total ? valor(total[1]) : null;
  const soma = Math.round(meses.reduce((s, m) => s + m.valor, 0) * 100) / 100;
  return { numero: numeros[0], mae: numeros[1] || "", total: totalNe, meses: meses, cronogramaConfere: totalNe !== null && Math.abs(soma - totalNe) < 0.01 };
}
