/**
 * GAOCG Conecta - leitura da competência no PDF da Ordem Bancária (2026-12-15).
 *
 * A lista do E-fisco não traz a competência; ela só aparece na observação do PDF da OB.
 * O PDF é lido aqui, dentro do navegador: nada é enviado ao app nem a outro serviço.
 * Não é um leitor de PDF geral: atende ao PDF que o E-fisco gera (iText 2.1.7, com texto
 * de verdade, fontes Identity-H com ToUnicode). Se o formato mudar, a competência fica
 * "não identificada" e o resto continua funcionando.
 */
const MESES_PDF_OB_ = ["JANEIRO", "FEVEREIRO", "MARCO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];

async function descompactarPdfOb_(bytes) {
  const fluxo = new DecompressionStream("deflate");
  const escritor = fluxo.writable.getWriter();
  escritor.write(bytes).catch(() => {});
  escritor.close().catch(() => {});
  const leitor = fluxo.readable.getReader();
  const partes = [];
  // Sobra de bytes depois do fim do conteúdo dá erro no final: o que já saiu é válido.
  try { for (;;) { const r = await leitor.read(); if (r.done) break; partes.push(r.value); } } catch (e) { /* fica com o que leu */ }
  let texto = "";
  partes.forEach(p => { for (let i = 0; i < p.length; i += 0x8000) texto += String.fromCharCode.apply(null, p.subarray(i, i + 0x8000)); });
  return texto;
}

function binarioPdfOb_(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}

/** Tabela ToUnicode: código de 2 bytes -> texto. */
function mapaUnicodePdfOb_(cmap) {
  const mapa = {};
  const uni = h => (h.match(/.{4}/g) || []).map(x => String.fromCharCode(parseInt(x, 16))).join("");
  (cmap.match(/beginbfchar[\s\S]*?endbfchar/g) || []).forEach(b => {
    for (const m of b.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) mapa[parseInt(m[1], 16)] = uni(m[2]);
  });
  (cmap.match(/beginbfrange[\s\S]*?endbfrange/g) || []).forEach(b => {
    for (const m of b.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]{4})>/gi)) {
      const ini = parseInt(m[1], 16), fim = Math.min(parseInt(m[2], 16), ini + 0xffff), base = parseInt(m[3], 16);
      for (let c = ini; c <= fim; c++) mapa[c] = String.fromCharCode(base + c - ini);
    }
  });
  return mapa;
}

/** Texto entre parênteses do PDF, com os escapes resolvidos, em bytes. */
function desescaparPdfOb_(s) {
  const simples = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
  return s.replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (_, e) =>
    /^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8) & 255) : /^[\r\n]/.test(e) ? "" : simples[e] || e);
}

async function textoDoPdfOb_(buffer) {
  const bytes = new Uint8Array(buffer);
  const pdf = binarioPdfOb_(bytes);
  const objetos = {};
  for (const m of pdf.matchAll(/(?:^|[\r\n])(\d+) 0 obj/g)) objetos[m[1]] = m.index + m[0].length;
  const conteudoDe = async num => {
    const ini = objetos[num];
    if (ini === undefined) return "";
    const s = /stream\r?\n/g;
    s.lastIndex = ini;
    const m = s.exec(pdf);
    if (!m) return "";
    const fim = pdf.indexOf("endstream", s.lastIndex);
    return descompactarPdfOb_(bytes.subarray(s.lastIndex, fim));
  };
  const cabecalho = num => {
    const ini = objetos[num];
    const fim = Math.min(...["endobj", "stream"].map(x => pdf.indexOf(x, ini)).filter(i => i >= 0));
    return pdf.slice(ini, fim);
  };

  // Nome da fonte na página (F2) -> tabela ToUnicode dela.
  const fontes = {};
  for (const m of pdf.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    if (m[1] in fontes || objetos[m[2]] === undefined) continue;
    const tu = /\/ToUnicode (\d+) 0 R/.exec(cabecalho(m[2]));
    fontes[m[1]] = tu ? mapaUnicodePdfOb_(await conteudoDe(tu[1])) : null;
  }

  let saida = "";
  for (const num of Object.keys(objetos)) {
    const cab = cabecalho(num);
    if (!/\/FlateDecode/.test(cab) || /\/Subtype ?\/Image|\/Length1/.test(cab)) continue;
    const conteudo = await conteudoDe(num);
    if (!/\bBT\b/.test(conteudo)) continue;
    let fonte = null;
    for (const m of conteudo.matchAll(/\/(F\d+) [\d.]+ Tf|\(((?:\\[\s\S]|[^\\()])*)\)|\bET\b/g)) {
      if (m[1]) fonte = fontes[m[1]] || null;
      else if (m[2] !== undefined) {
        const b = desescaparPdfOb_(m[2]);
        if (!fonte) { saida += b; continue; }
        for (let i = 0; i + 1 < b.length; i += 2) saida += fonte[(b.charCodeAt(i) << 8) | b.charCodeAt(i + 1)] || "";
      } else saida += "\n";
    }
  }
  return saida;
}

/** Mesma regra do app (extrairCompetenciaLe_, recibos.ts): "COMP. SETEMBRO/26" -> "set.26". */
function competenciaDoTextoOb_(texto) {
  const re = /COMP(?:ET[ÊE]NCIA)?\s*\.*\s*:?\s*([A-ZÀ-Ú]{3,9}|\d{1,2})\s*(?:\/|\.|-|\s+DE\s+|\s)\s*(\d{4}|\d{2})(?!\d)/gi;
  for (const m of String(texto || "").matchAll(re)) {
    const mes = m[1].toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const i = /^\d+$/.test(mes) ? Number(mes) - 1 : MESES_PDF_OB_.findIndex(x => x.indexOf(mes) === 0);
    if (i >= 0 && i <= 11) return MESES_PDF_OB_[i].slice(0, 3).toLowerCase() + "." + m[2].slice(-2);
  }
  return "";
}
