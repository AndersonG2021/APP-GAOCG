/**
 * GAOCG App - Nova SOF enxuta (2026-12-17, pedido do usuário).
 *
 * A pessoa informa unidade, objeto, valor mensal e período. O cronograma, o texto do "Objeto da
 * despesa" e os demais campos são preenchidos a partir da última SOF da unidade e do cadastro, com a
 * prévia do documento ao lado. Regras compartilhadas com o formulário completo ficam em TelaSof.interno.
 *
 * A SOF pode ir para o Lote (js/lote-sof.js), para ser corrigida e enviada depois junto com outras, ou
 * ser enviada na hora. As contas e textos daqui servem também às linhas do lote (`interno`, sem modal).
 *
 * O envio não abre nem troca nenhuma tela do SEI: a SOF é gravada aqui e vai para a fila da extensão
 * (js/fila-sei.js e Extension/gaocg-sei-bridge/fila-sof.js), que cria o processo, se for preciso, e o
 * documento. A assinatura continua manual.
 */
const SofRapida = (function () {
  const TES = 'CONTRATO DE GESTÃO (TES)';
  const SUS = 'CONTRATO DE GESTÃO (SUS)';
  // Só um indicador desta tela: a SOF tem mais de um objeto, cada um com fonte, valor e cronograma.
  // Não é gravado nem entra na lista de Objetos (decisão do usuário).
  const TES_SUS = 'CONTRATO DE GESTÃO (TES + SUS)';
  const TIPO_REGULAR = 'Pagamentos Regulares';
  const TIPO_INVESTIMENTO = 'Investimento';
  const NUMERO_PROVISORIO = '000/0000';
  const LIMITE_TEXTO = 2000; // mesmo limite do backend (sof.ts): acima disso o texto seria cortado
  const PADRAO_SOLICITACAO = 'DOTAÇÃO ORÇAMENTÁRIA E PROGRAMAÇÃO FINANCEIRA PARA EMPENHO';
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

  // O cadastro de unidades guarda só a sigla da OSS; o documento usa o nome por extenso.
  const NOME_OSS = {
    FGH: 'FUNDAÇÃO GESTÃO HOSPITALAR MARTINIANO FERNANDES - FGH',
    FMSA: 'FUNDAÇÃO MANOEL DA SILVA ALMEIDA - HOSPITAL MARIA LUCINDA',
    HTRI: 'HOSPITAL DO TRICENTENÁRIO - HTRI',
    ISMEP: 'INSTITUTO SOCIAL DAS MEDIANEIRAS DA PAZ - ISMEP',
    SPCC: 'SOCIEDADE PERNAMBUCANA DE COMBATE AO CÂNCER - SPCC'
  };

  const INICIO_PADRAO = 'Solicitamos {empenho} da despesa no valor total de **{total}** ({extenso}), {fontes}, para fazer face ao pagamento das parcelas de **{periodo}** do exercício financeiro de **{ano}**, ';
  const FIM_PADRAO = 'celebrado entre a SES/PE e a Organização Social de Saúde **{oss}**, cujo objeto é o gerenciamento, operacionalização e execução das ações e serviços de saúde na unidade **{unidade}**.';
  const MODELOS_FIXOS = [
    { id: 'padrao', nome: 'Padrão (contrato, rateio e serviços)', texto: INICIO_PADRAO + 'referente ao {complemento}Contrato de Gestão nº **{contrato}**, ' + FIM_PADRAO },
    { id: 'prorrogacao', nome: 'Prorrogação de vigência', texto: INICIO_PADRAO + 'conforme **{documentos}**, referente à prorrogação de vigência do {complemento}Contrato de Gestão nº **{contrato}**, ' + FIM_PADRAO }
  ];
  const TIPO_MODELO = 'MODELO_OBJETO_DESPESA';
  /** Campos automáticos do texto: nome no modelo -> explicação (também é o que aparece em amarelo quando falta). */
  const CAMPOS_TEXTO = {
    empenho: 'novo empenho ou reforço', total: 'valor total', extenso: 'valor por extenso', fontes: 'fontes', periodo: 'meses', ano: 'ano',
    complemento: 'rateio ou serviço', objeto: 'objeto', contrato: 'contrato de gestão', oss: 'OSS', unidade: 'unidade', documentos: 'documentos da prorrogação', ne: 'nº da NE'
  };

  /**
   * Demais campos da SOF. `de: 'ultima'` = herdado da última SOF da unidade. O que é próprio de cada
   * pedido (T.A., PCA, justificativa, convênio) nunca é herdado.
   */
  const DEMAIS = [
    { titulo: 'Cadastro' },
    { c: 'contrato_snapshot', r: 'Contrato de Gestão', ob: 1 }, { c: 'ta', r: 'T.A.' }, { c: 'ceo', r: 'Contrato CEO', ob: 1 },
    { c: 'contrato', r: 'Número do Contrato' }, { c: 'dea', r: 'DEA', ob: 1, op: ['NÃO', 'SIM'] }, { c: 'sei_data', r: 'Data', t: 'date' },
    { c: 'sei_tipo_solicitacao', r: 'Solicito', ob: 1, op: () => TelaSof.interno.OPCOES_SEI_SOLICITACAO, largo: 1 },
    { c: 'sei_area_setor_solicitante', r: 'Área/setor solicitante', ob: 1, de: 'ultima' }, { c: 'sei_tema_poas', r: 'Tema POAS', ob: 1, op: () => [''].concat(TelaSof.interno.OPCOES_TEMA_POAS) },
    { titulo: 'Destinação e classificação' },
    { c: 'oss_snapshot', r: 'OSS', ob: 1 }, { c: 'sei_destinacao', r: 'Destinação', ob: 1 }, { c: 'sei_credor', r: 'Credor', ob: 1 },
    { c: 'sei_credor_cnpj', r: 'CNPJ', ob: 1 }, { c: 'sei_acao', r: 'Ação', ob: 1 }, { c: 'sei_subacao', r: 'Subação', ob: 1 }, { c: 'sei_grupo_despesa', r: 'Grupo de despesa', ob: 1 },
    { titulo: 'Solicitante e ordenador' },
    { c: 'sei_solicitante_nome', r: 'Solicitante: nome', ob: 1, de: 'ultima' }, { c: 'sei_solicitante_cargo', r: 'Solicitante: cargo', ob: 1, de: 'ultima' }, { c: 'sei_solicitante_setor', r: 'Solicitante: setor', ob: 1, de: 'ultima' },
    { c: 'sei_ordenador_nome', r: 'Ordenador: nome', ob: 1, de: 'ultima' }, { c: 'sei_ordenador_cargo', r: 'Ordenador: cargo', ob: 1, de: 'ultima' }, { c: 'sei_ordenador_setor', r: 'Ordenador: setor', ob: 1, de: 'ultima' },
    { titulo: 'Quando houver' },
    { c: 'sei_previsto_pca', r: 'Previsto no PCA?', op: ['', 'SIM', 'NÃO'] }, { c: 'sei_numero_pca', r: 'Nº do PCA' }, { c: 'sei_numero_dfd', r: 'Nº do DFD' },
    { c: 'sei_justificativa_pleito', r: 'Justificativa do pleito para a CPF/SAD', t: 'area', largo: 1 }, { c: 'sei_medida_compensatoria_poas', r: 'Medida compensatória POAS', t: 'area', largo: 1 },
    { c: 'sei_convenio_numero', r: 'Nº do Convênio ou Portaria' }, { c: 'sei_convenio_efisco', r: 'Nº do E-fisco' }, { c: 'sei_convenio_conta', r: 'Nº da Conta' }, { c: 'sei_convenio_banco', r: 'Banco' },
    { c: 'sei_contrapartida_convenio', r: 'Contrapartida do Convênio Nº' }, { c: 'sei_contrapartida_conta', r: 'Nº da Conta (contrapartida)' }, { c: 'sei_contrapartida_banco', r: 'Banco (contrapartida)' },
    { c: 'observacao', r: 'Observação', t: 'area', largo: 1 }
  ];
  const CAMPOS_DEMAIS = DEMAIS.filter(d => d.c);
  const SEM_UNIDADE = ['dea', 'sei_data', 'sei_tipo_solicitacao']; // valem antes de escolher a unidade
  const CAMPOS_ASSINATURA = ['sei_assinatura_ne_nome', 'sei_assinatura_ne_cargo', 'sei_assinatura_nl_nome', 'sei_assinatura_nl_cargo'];

  const esc = v => UI.escaparHtml(v);
  const cent = n => Math.round(n * 100) / 100;
  const num = v => Number(v) || 0;
  const dinheiro = n => num(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  /** SOFs lidas do SEI guardaram acentos como entidade ("UPAE&acute;s"): sem isto a entidade sairia no documento. */
  const limpo = v => {
    const t = String(v === null || v === undefined ? '' : v).replace(/​/g, '');
    if (!/&[a-z#0-9]+;/i.test(t)) return t.trim();
    return (new DOMParser().parseFromString(t.replace(/</g, '&lt;'), 'text/html').body.textContent || '').trim();
  };

  let base = { unidades: [], sofs: [], objetos: [], oss: [] };
  let modelos = MODELOS_FIXOS.slice();
  // SOFs do lote que criam um processo e podem ceder o número a outras: id da linha ->
  // { rotulo, sofId, sei }. `sofId` só depois de enviada; `sei` quando o processo já existe.
  let pais = {};
  let e = null; // estado do modal aberto (ou da linha do lote em conta, ver com_)

  /* ======================= contas e textos (sem tela) ======================= */

  function porExtenso(valor) {
    const total = Math.round(valor * 100);
    const inteiro = Math.floor(total / 100);
    const centavos = total % 100;
    const ate19 = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
    const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
    const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
    const ate999 = n => {
      if (n === 100) return 'cem';
      const p = [];
      if (n > 99) p.push(centenas[Math.floor(n / 100)]);
      n %= 100;
      if (n > 19) { p.push(dezenas[Math.floor(n / 10)]); n %= 10; }
      if (n) p.push(ate19[n]);
      return p.join(' e ');
    };
    const bi = Math.floor(inteiro / 1e9), mi = Math.floor(inteiro / 1e6) % 1000, mil = Math.floor(inteiro / 1000) % 1000, un = inteiro % 1000;
    const partes = [];
    if (bi) partes.push(ate999(bi) + (bi > 1 ? ' bilhões' : ' bilhão'));
    if (mi) partes.push(ate999(mi) + (mi > 1 ? ' milhões' : ' milhão'));
    if (mil) partes.push(mil === 1 ? 'mil' : ate999(mil) + ' mil');
    if (un) partes.push(ate999(un));
    let texto = '';
    partes.forEach((parte, i) => {
      const ultima = i === partes.length - 1;
      if (i) texto += ultima && (!un || un < 100 || un % 100 === 0) ? ' e ' : ultima && mil ? ' ' : ', ';
      texto += parte;
    });
    if (inteiro) texto += (inteiro >= 1e6 && inteiro % 1e6 === 0 ? ' de' : '') + (inteiro === 1 ? ' real' : ' reais');
    if (centavos) texto += (inteiro ? ' e ' : '') + ate999(centavos) + (centavos > 1 ? ' centavos' : ' centavo');
    return texto;
  }

  /** { i: {a,m,d}, f: {a,m,d}, fimIso } com o fim limitado a 31/12 do ano de início: a SOF é de um exercício só. */
  function lerPeriodo(inicio, fim) {
    const p = x => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(x || ''); return m && { a: +m[1], m: +m[2], d: +m[3] }; };
    const i = p(inicio), f = p(fim);
    if (!i || !f || i.a < 2000 || f.a < 2000 || fim < inicio) return null;
    const passou = f.a > i.a;
    return { i, f: passou ? { a: i.a, m: 12, d: 31 } : f, passou, fimIso: passou ? i.a + '-12-31' : fim };
  }

  function cronogramaDe(valor) {
    const p = lerPeriodo(e.ini, e.fim);
    if (!p || !valor) return {};
    return TelaSof.interno.calcularCronograma(e.ini, p.fimIso, valor, e.tipo === TIPO_INVESTIMENTO) || {};
  }

  const somaBloco = b => cent(Object.values(b.cron).reduce((s, v) => s + num(v), 0));
  const totalSof = () => cent(e.blocos.reduce((s, b) => s + somaBloco(b), 0));
  const unidadeAtual = () => base.unidades.find(u => String(u.id) === String(e.unidadeId)) || null;
  const sofsDaUnidade = id => base.sofs.filter(s => String(s.unidade_id) === String(id)); // da mais nova para a mais antiga
  const nomeSof = s => s.sof_numero && s.sof_numero !== NUMERO_PROVISORIO ? s.sof_numero : s.id;

  /* ---- valor mensal sugerido ---- */

  const OBJETOS_FORA_DO_CONTRATO = ['RATEIO', 'TEA', 'BERA', 'AVCCOMALTEPLASE'];

  function valorDoCadastro(u, objeto) {
    const tas = (u.tas || []).filter(t => !t.vencido);
    if (objeto === SUS) return num(u.valor_contrato_gestao_sus);
    if (objeto === TES) {
      return cent(num(u.valor_contrato_gestao) + tas
        .filter(t => t.tipo_pagamento !== 'sazonal' && OBJETOS_FORA_DO_CONTRATO.indexOf(norm(t.objeto)) === -1)
        .reduce((s, t) => s + num(t.valor_ta), 0));
    }
    return cent(tas.filter(t => norm(t.objeto) === norm(objeto)).reduce((s, t) => s + num(t.valor_ta), 0));
  }

  function sugerirBloco(objeto) {
    const u = unidadeAtual();
    const bloco = { objeto, fonte: /\(SUS\)/i.test(objeto) ? 'SUS' : 'TESOURO', valor: 0, cron: {}, origem: '', outro: 0 };
    if (!u || !objeto) return bloco;
    for (const s of sofsDaUnidade(u.id)) {
      const f = (s.fontes || []).find(x => x.objeto === objeto && num(x.parcela_mensal) > 0);
      if (!f) continue;
      bloco.valor = num(f.parcela_mensal);
      bloco.fonte = f.fonte || bloco.fonte;
      bloco.origem = 'Veio da última SOF (' + nomeSof(s) + ')';
      break;
    }
    const cadastro = valorDoCadastro(u, objeto);
    if (!bloco.valor && cadastro) { bloco.valor = cadastro; bloco.origem = 'Veio do cadastro da unidade'; }
    else if (cadastro && Math.abs(cadastro - bloco.valor) >= 0.01) bloco.outro = cadastro;
    bloco.cron = cronogramaDe(bloco.valor);
    return bloco;
  }

  /* ---- texto do objeto da despesa ---- */

  function camposDoTexto() {
    const u = unidadeAtual();
    const p = lerPeriodo(e.ini, e.fim);
    const total = totalSof();
    const porFonte = {};
    e.blocos.forEach(b => { porFonte[b.fonte] = cent((porFonte[b.fonte] || 0) + somaBloco(b)); });
    const fontes = Object.keys(porFonte).filter(f => porFonte[f] > 0);
    let periodo = '';
    if (p) {
      const ultimo = new Date(p.f.a, p.f.m, 0).getDate();
      const de = (p.i.d > 1 ? p.i.d + ' de ' : '') + MESES[p.i.m - 1];
      const ate = (p.f.d < ultimo ? p.f.d + ' de ' : '') + MESES[p.f.m - 1];
      periodo = p.i.m === p.f.m && p.i.d === 1 && p.f.d >= ultimo ? MESES[p.i.m - 1] : de + ' a ' + ate;
    }
    const objetos = Array.from(new Set(e.blocos.map(b => b.objeto).filter(Boolean)));
    const servico = objetos.length === 1 && [TES, SUS, 'RATEIO'].indexOf(objetos[0]) === -1 ? objetos[0] : '';
    const nes = e.ne.split(/[\s,;]+(?:e\s+)?/).map(x => x.trim()).filter(x => x && x !== 'e');
    const sigla = limpo(e.demais.oss_snapshot);
    return {
      empenho: e.empenho !== 'reforco' ? '**NOVO** empenhamento'
        : nes.length > 1 ? '**REFORÇO** das Notas de Empenho nº ' + nes.map(n => '**' + n + '**').join(' e ')
          : '**REFORÇO** da Nota de Empenho nº **' + (nes[0] || '[' + CAMPOS_TEXTO.ne + ']') + '**',
      total: total ? 'R$ ' + dinheiro(total) : '',
      extenso: total ? porExtenso(total) : '',
      fontes: !fontes.length ? '' : fontes.length > 1
        ? 'sendo ' + fontes.map(f => '**R$ ' + dinheiro(porFonte[f]) + '** na fonte **' + (f === 'Outra' ? 'OP Crédito' : f) + '**').join(' e ')
        : 'na fonte **' + (fontes[0] === 'Outra' ? 'OP Crédito' : fontes[0]) + '**',
      periodo, ano: p ? String(p.i.a) : '',
      complemento: objetos.length === 1 && objetos[0] === 'RATEIO' ? '**Rateio dos Custos Indiretos da Administração Central** do '
        : servico ? '**' + servico + '**, no âmbito do ' : '',
      objeto: objetos.join(' e '),
      contrato: limpo(e.demais.contrato_snapshot), oss: NOME_OSS[norm(sigla)] || sigla, unidade: u ? u.nome : '', documentos: ''
    };
  }

  /** Preenche o modelo. O que falta vira "[explicação]", que aparece em amarelo e impede o envio. */
  function montarTexto(modelo) {
    const c = camposDoTexto();
    return modelo.texto.replace(/\{(\w+)\}/g, (tudo, k) => {
      if (!CAMPOS_TEXTO[k] || k === 'ne') return tudo;
      return c[k] || (k === 'complemento' ? '' : '[' + CAMPOS_TEXTO[k] + ']');
    });
  }

  /** Texto editado à mão que não cita mais o total do cronograma (o valor mudou depois da edição). */
  const textoComTotalAntigo = () => e.editado && totalSof() > 0 && e.texto.indexOf(dinheiro(totalSof())) === -1;

  const PENDENTES = Object.keys(CAMPOS_TEXTO).map(k => '[' + CAMPOS_TEXTO[k] + ']');
  function marcarPendentes(html) {
    PENDENTES.forEach(p => { html = html.split(esc(p)).join('<mark>' + esc(p) + '</mark>'); });
    return html;
  }

  /** Caminho inverso, para salvar como modelo um texto já preenchido. */
  function textoParaModelo(texto) {
    // O texto editado não acompanha mudanças depois da edição: vale também o que valia quando ele foi
    // preenchido. Sem isso, um total antigo ficaria fixo no modelo e iria para outras SOFs.
    const pares = [camposDoTexto(), e.camposDoTextoEditado || {}].flatMap(c => Object.keys(c).map(k => [k, c[k]]));
    pares.filter(([, v]) => v && v.length > 2).sort((a, b) => b[1].length - a[1].length)
      .forEach(([k, v]) => { texto = texto.split(v).join('{' + k + '}'); });
    Object.keys(CAMPOS_TEXTO).forEach(k => { texto = texto.split('[' + CAMPOS_TEXTO[k] + ']').join('{' + k + '}'); });
    return texto;
  }

  /* ---- demais campos ---- */

  function hoje() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /** O objeto gravado na SOF é o do primeiro bloco: "TES + SUS" é só um indicador desta tela. */
  const objetoPrincipal = () => (e.blocos[0] ? e.blocos[0].objeto : '');

  /**
   * O que já foi informado para a unidade (2026-12-21, pedido do usuário: o campo digitado numa vez vale para
   * as próximas): as SOFs do lote, só no que a pessoa digitou, e depois as da lista. Da mais nova para a mais antiga.
   */
  function informadosDaUnidade(unidadeId) {
    const doLote = LoteSof.linhas().filter(l => l.id !== e.linhaId && String(l.estado.unidadeId) === String(unidadeId)).reverse().map(l => Object.assign(
      { tipo: l.estado.tipo, objeto: ((l.estado.blocos || [])[0] || {}).objeto },
      Object.fromEntries(Object.keys(l.estado.tocados || {}).map(c => [c, l.estado.demais[c]]))));
    return doLote.concat(sofsDaUnidade(unidadeId));
  }

  /** Valores iniciais dos demais campos para a unidade, o tipo e o objeto escolhidos. */
  function valoresIniciais() {
    const u = unidadeAtual();
    const ultima = (u && sofsDaUnidade(u.id)[0]) || {};
    const informados = u ? informadosDaUnidade(u.id) : [];
    const informado = (c, serve) => (informados.find(s => limpo(s[c]) && (!serve || serve(s))) || {})[c];
    // Ação, subação e grupo mudam com o tipo da SOF; a subação, também com o objeto.
    const doTipo = s => norm(s.tipo) === norm(e.tipo);
    const doObjeto = s => doTipo(s) && s.objeto === objetoPrincipal();
    // Unidade ainda sem SOF: responsáveis e setor vêm da SOF mais recente do app, e o Tema POAS (tipo "Outro"), da
    // SOF mais recente de uma unidade do mesmo tipo.
    const geral = base.sofs[0] || {};
    const tipoDe = s => (base.unidades.find(x => x.id === s.unidade_id) || {}).tipo;
    const mesmoTipo = (u && base.sofs.find(s => s.sei_tema_poas && tipoDe(s) === u.tipo)) || {};
    const resolvido = u ? TelaSof.interno.resolverAcaoSubacaoGd(u, e.tipo, objetoPrincipal()) : {};
    const inicial = {
      contrato_snapshot: (u && u.contrato_gestao) || informado('contrato_snapshot'), ceo: (u && u.contrato_ceo) || informado('ceo'), dea: 'NÃO', sei_data: hoje(), contrato: ultima.contrato,
      sei_tipo_solicitacao: PADRAO_SOLICITACAO, oss_snapshot: (u && u.oss) || informado('oss_snapshot'), sei_credor_cnpj: (u && u.cnpj) || informado('sei_credor_cnpj'),
      sei_acao: resolvido.acao || informado('sei_acao', doTipo), sei_grupo_despesa: resolvido.gd || informado('sei_grupo_despesa', doTipo),
      sei_subacao: resolvido.subacao || informado('sei_subacao', doObjeto) || informado('sei_subacao', doTipo),
      sei_destinacao: informado('sei_destinacao') || (u && u.tipo), sei_credor: informado('sei_credor') || (u && u.nome), sei_tema_poas: TelaSof.interno.temaPoasDaUnidade(u) || informado('sei_tema_poas') || mesmoTipo.sei_tema_poas
    };
    const valores = {};
    CAMPOS_DEMAIS.forEach(d => {
      const v = d.de === 'ultima' ? informado(d.c) || geral[d.c] : inicial[d.c];
      valores[d.c] = u || SEM_UNIDADE.indexOf(d.c) !== -1 ? limpo(v) : '';
    });
    return valores;
  }

  /** SOF do lote com obrigatório em branco que foi informado depois, em outra SOF ou no cadastro da unidade. */
  function completarVazios() {
    // Linha do lote anterior à regra do Tema POAS: passa a valer o tema da unidade.
    const tema = !e.tocados.sei_tema_poas && TelaSof.interno.temaPoasDaUnidade(unidadeAtual());
    if (tema) e.demais = Object.assign({}, e.demais, { sei_tema_poas: tema });
    const vazios = unidadeAtual() ? CAMPOS_DEMAIS.filter(d => d.ob && !e.demais[d.c] && !e.tocados[d.c]) : [];
    if (!vazios.length) return;
    const valores = valoresIniciais();
    e.demais = Object.assign({}, e.demais, Object.fromEntries(vazios.map(d => [d.c, valores[d.c]])));
  }

  /** O que a pessoa já digitou (`tocados`) não é sobrescrito. */
  function preencherDemais() {
    const u = unidadeAtual();
    const ultima = (u && sofsDaUnidade(u.id)[0]) || {};
    const valores = valoresIniciais();
    CAMPOS_DEMAIS.forEach(d => { if (!e.tocados[d.c]) e.demais[d.c] = valores[d.c]; });
    CAMPOS_ASSINATURA.forEach(c => { e.demais[c] = limpo(ultima[c]); });
  }

  /* ---- dados e validação ---- */

  const processoValido = n => /^\d{10}\.\d{6}\/\d{4}-\d{2}$/.test(String(n || '').trim());

  function numeroDoProcesso() {
    if (e.proc === 'existe') return e.processo.trim();
    return (e.proc === 'mesmo' && pais[e.mesmoDe] && pais[e.mesmoDe].sei) || '';
  }

  function dadosDaSof() {
    const d = e.demais;
    const temPeriodo = !!lerPeriodo(e.ini, e.fim);
    return Object.assign({}, d, {
      unidade_id: e.unidadeId, tipo: e.tipo, objeto: objetoPrincipal(), sei: numeroDoProcesso(), sof_numero: NUMERO_PROVISORIO,
      periodo_inicio: e.ini, periodo_fim: e.fim,
      cnpj_snapshot: d.sei_credor_cnpj, acao_snapshot: d.sei_acao, subacao_snapshot: d.sei_subacao, gd_snapshot: d.sei_grupo_despesa,
      sei_objeto_despesa: e.texto, sei_manutencao_linhas: '[]', completo: true,
      fontes: e.blocos.map(b => ({
        fonte: b.fonte, objeto: b.objeto, codigo_poas: '', parcela_mensal: b.valor,
        cronograma: temPeriodo ? Object.keys(b.cron).map(m => ({ mes: Number(m), valor: num(b.cron[m]) })) : []
      }))
    });
  }

  /** O que falta para gravar/enviar: [{ r: rótulo, alvo: seletor }]. */
  function faltando() {
    const f = [];
    const add = (r, alvo) => f.push({ r, alvo });
    if (!e.unidadeId) add('unidade', '[data-x="uni"]');
    if (!e.objeto) add('objeto', '[data-x="obj"]');
    if (!lerPeriodo(e.ini, e.fim)) add('período', '[data-x="ini"]');
    if (e.empenho === 'reforco' && !e.ne) add('nota de empenho a reforçar', '[data-x="ne"]');
    if (e.proc === 'existe' && !processoValido(e.processo)) add(e.processo ? 'número do processo completo (0000000000.000000/0000-00)' : 'número do processo', '[data-x="processo"]');
    if (e.proc === 'mesmo' && !pais[e.mesmoDe]) add('processo', '[data-x="mesmoDe"]');
    e.blocos.forEach((b, i) => {
      const n = e.blocos.length > 1 ? ' (objeto ' + (i + 1) + ')' : '';
      if (!b.objeto) add('objeto' + n, `[data-i="${i}"] [data-o]`);
      if (!(b.valor > 0)) add('valor mensal' + n, `[data-i="${i}"] [data-v]`);
      else if (lerPeriodo(e.ini, e.fim) && !(somaBloco(b) > 0)) add('cronograma' + n, `[data-i="${i}"] [data-v]`);
    });
    if (e.unidadeId) CAMPOS_DEMAIS.filter(d => d.ob && !e.demais[d.c]).forEach(d => add(d.r, `[data-d="${d.c}"]`));
    if (!f.length) {
      const pend = PENDENTES.filter(p => e.texto.indexOf(p) !== -1);
      if (!e.texto.trim()) add('texto do objeto da despesa', '[data-x="texto"]');
      else if (pend.length) add('completar no texto ' + pend.join(', '), '[data-x="texto"]');
      else if (e.texto.length > LIMITE_TEXTO) add('encurtar o texto do objeto da despesa (passou de ' + LIMITE_TEXTO + ' caracteres)', '[data-x="texto"]');
    }
    return f;
  }

  /* ======================= modelos de texto ======================= */

  async function carregarModelos() {
    modelos = MODELOS_FIXOS.slice();
    try {
      (await TelaListas.obterOpcoes(TIPO_MODELO)).forEach(o => {
        try {
          const m = JSON.parse(o.valor);
          if (m.nome && m.texto) modelos.push({ id: String(o.id), nome: m.nome, texto: m.texto, salvo: true });
        } catch (err) { /* modelo ilegível: fica de fora */ }
      });
    } catch (err) { /* servidor sem os modelos: seguem só os de fábrica */ }
  }

  const modeloAtual = () => modelos.find(m => m.id === e.modeloId) || modelos[0];

  function abrirEditorDeModelo() {
    const m = modeloAtual();
    const area = $('editorModelo');
    area.innerHTML = `
      <div class="srap-bloco">
        <div class="srap-cab"><strong>Modelo de texto</strong><button type="button" class="srap-link" data-a="mod-fechar">Fechar</button></div>
        <div class="campo"><label>Nome do modelo *</label><input data-x="modNome" aria-label="Nome do modelo" maxlength="80" value="${esc(m.salvo ? m.nome : '')}" /></div>
        <div class="campo"><label>Texto *</label><textarea data-x="modTexto" aria-label="Texto do modelo" rows="9">${esc(e.editado ? textoParaModelo(e.texto) : m.texto)}</textarea>
          <div class="ajuda">O que está entre chaves é preenchido sozinho em cada SOF. Use **texto** para negrito. Clique num campo para inserir:</div></div>
        <div class="srap-chips">${Object.keys(CAMPOS_TEXTO).filter(k => k !== 'ne').map(k => `<button type="button" data-chip="${k}" title="${esc(CAMPOS_TEXTO[k])}">{${k}}</button>`).join('')}</div>
        <div class="srap-acoes">
          ${m.salvo ? '<button type="button" class="botao perigo" data-a="mod-excluir">Excluir modelo</button><button type="button" class="botao" data-a="mod-alterar">Salvar alteração</button>' : ''}
          <button type="button" class="botao primario" data-a="mod-novo">Salvar como novo</button>
        </div>
      </div>`;
    area.classList.remove('oculto');
    area.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function gravarModelo(acao) {
    const m = modeloAtual();
    const meu = e;
    if (acao === 'excluir' && !confirm('Excluir o modelo "' + m.nome + '"? As SOFs já feitas com ele não mudam.')) return;
    const nome = $('modNome').value.trim();
    const texto = $('modTexto').value.trim();
    if (acao !== 'excluir' && (!nome || !texto)) { avisar('Informe o nome e o texto do modelo.', true); return; }
    try {
      const valor = JSON.stringify({ nome, texto });
      let id = m.id;
      if (acao === 'excluir') { await Api.chamar('excluirOpcao', { id: m.id }); id = MODELOS_FIXOS[0].id; }
      else if (acao === 'alterar') await Api.chamar('atualizarOpcao', { id: m.id, data: { valor } });
      else id = String((await Api.chamar('criarOpcao', { data: { tipo_lista: TIPO_MODELO, valor } })).id);
      Api.invalidarCache('listarOpcoes');
      await carregarModelos();
      if (e !== meu) return;
      e.modeloId = id;
      e.editado = false;
      $('editorModelo').classList.add('oculto');
      pintarModelos();
      atualizar();
      avisar(acao === 'excluir' ? 'Modelo excluído.' : 'Modelo salvo.');
    } catch (err) {
      if (e === meu) avisar(/tipo_lista/.test(err.message) ? 'O servidor do app ainda não aceita modelos de texto: falta publicar a atualização dele.' : err.message, true);
    }
  }

  /* ======================= modal ======================= */

  // Sempre dentro do próprio modal: minimizado, ele perde os ids (ver marcarComoAtivo_, js/app.js).
  const $ = x => e.raiz.querySelector(`[data-x="${x}"]`);

  /** Dados que todas as contas usam. `paisDoLote`: ver `pais`. */
  async function preparar(unidades, paisDoLote) {
    // O cadastro da unidade pode ter recebido a Ação de uma SOF enviada há pouco: relê e atualiza a mesma lista da tela.
    Api.invalidarCache('listarUnidades');
    const [todas, objetos, oss, , novas] = await Promise.all([
      Api.chamar('listarSof', { page: 1, pageSize: 100000 }),
      TelaListas.obterOpcoes('OBJETO'), TelaListas.obterOpcoes('OSS'), carregarModelos(),
      Api.chamar('listarUnidades', { somenteAtivas: true, pageSize: 100000 }, { cache: true })
    ]);
    unidades.splice(0, unidades.length, ...novas.items);
    base = { unidades, sofs: todas.items || [], objetos: objetos.map(o => o.valor).filter(o => norm(o) !== norm(TES_SUS)), oss: oss.map(o => o.valor) };
    pais = paisDoLote || {};
  }

  function estadoNovo() {
    return {
      proc: 'existe', processo: '', mesmoDe: '', unidadeId: '', objeto: '', tipo: TIPO_REGULAR, empenho: 'novo', ne: '', neSugerida: '',
      ini: '', fim: '', blocos: [], modeloId: modelos[0].id, texto: '', editado: false, camposDoTextoEditado: null, demais: {}, tocados: {}, bloco: ''
    };
  }
  const CAMPOS_ESTADO = Object.keys(estadoNovo());
  /** Só o que se guarda no lote: sem elementos da tela nem controle do modal. */
  const guardavel = est => JSON.parse(JSON.stringify(Object.fromEntries(CAMPOS_ESTADO.map(c => [c, est[c]]))));

  /** `linha`: { id, estado } do lote, para editar. Sem ela, SOF nova. */
  async function abrir(unidades, linha) {
    await LoteSof.prepararBase(unidades);
    UI.abrirModal(linha ? 'Editar SOF do lote' : 'Nova SOF', corpoHtml(linha), `
      <span class="srap-msg" data-x="msg" role="status"></span>
      ${linha ? '' : `<button type="button" class="botao" data-a="salvar" title="Grava na lista de SOFs, sem mandar ao SEI">Só salvar</button>
      <button type="button" class="botao" data-a="lote-outra" title="Guarda esta no lote e mantém unidade, período e processo para a próxima">Salvar no lote e fazer outra</button>`}
      <button type="button" class="botao" data-a="enviar">Enviar agora ao SEI</button>
      <button type="button" class="botao primario" data-a="lote" title="Guarda para corrigir e enviar depois. Pode faltar informação">Salvar no lote</button>`, { grande: true });
    const raiz = document.querySelector('#sobreposicaoModal .modal');
    raiz.classList.add('srap-modal');
    e = Object.assign(estadoNovo(), linha && guardavel(linha.estado), { raiz, chave: TelaSof.interno.gerarChave(), salva: null, ocupado: false, nes: null, linhaId: linha ? linha.id : '' });
    if (!modelos.some(m => m.id === e.modeloId)) e.modeloId = modelos[0].id;
    ligar();
    if (linha) { completarVazios(); mostrarEstado(); } else preencherDemais();
    carregarBlocos();
    pintarPais();
    pintarModelos();
    pintarBlocos();
    pintarDemais();
    atualizar();
    UI.tornarPesquisavel($('uni'));
    UI.tornarPesquisavel($('obj'));
  }

  /** Linha do lote reaberta: os campos recebem o que foi guardado, sem disparar os preenchimentos automáticos. */
  function mostrarEstado() {
    if (e.objeto && !Array.from($('obj').options).some(o => o.value === e.objeto)) $('obj').add(new Option(e.objeto, e.objeto));
    [['uni', 'unidadeId'], ['obj', 'objeto'], ['tipo', 'tipo'], ['empenho', 'empenho'], ['ne', 'ne'], ['ini', 'ini'], ['fim', 'fim'], ['processo', 'processo']]
      .forEach(([x, c]) => { $(x).value = e[c]; });
    if (e.editado) $('texto').innerHTML = marcarPendentes(TelaSof.interno.textoParaHtml(e.texto));
    sugerirProcessos();
  }

  function pintarPais() {
    const ids = Object.keys(pais).filter(id => id !== e.linhaId && (!pais[id].sofId || id === e.mesmoDe));
    $('mesmoDe').innerHTML = '<option value="">Selecione...</option>' + ids.map(id => `<option value="${esc(id)}" ${id === e.mesmoDe ? 'selected' : ''}>${esc(pais[id].rotulo)}</option>`).join('');
    e.temPais = ids.length > 0;
  }

  function opcoesObjeto() {
    const lista = base.objetos.slice();
    lista.splice(Math.max(lista.indexOf(TES), lista.indexOf(SUS)) + 1, 0, TES_SUS);
    return lista;
  }

  function corpoHtml(linha) {
    return `
    <div class="srap-grade">
      <form class="srap-form" onsubmit="return false">
        <div class="srap-cab"><span class="srap-sec">Dados da SOF</span>${linha ? '' : '<button type="button" class="srap-link" data-a="completo">Usar o formulário completo</button>'}</div>
        <div class="campo"><label>Unidade *</label><select data-x="uni" aria-label="Unidade"><option value="">Selecione...</option>${base.unidades.map(u => `<option value="${esc(u.id)}">${esc(u.nome)}</option>`).join('')}</select></div>
        <div class="campo"><label>Objeto *</label><select data-x="obj" aria-label="Objeto"><option value="">Selecione...</option>${opcoesObjeto().map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}</select></div>
        <div class="srap-2">
          <div class="campo"><label>Período: início *</label><input type="date" data-x="ini" aria-label="Início do período" /></div>
          <div class="campo"><label>Período: fim *</label><input type="date" data-x="fim" aria-label="Fim do período" /></div>
          <div class="campo"><label>Tipo de SOF *</label><select data-x="tipo" aria-label="Tipo de SOF">${TelaSof.interno.OPCOES_SOF_TIPO.map(t => `<option ${t === TIPO_REGULAR ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
          <div class="campo"><label>Empenho *</label><select data-x="empenho" aria-label="Empenho"><option value="novo">Novo</option><option value="reforco">Reforço de NE</option></select></div>
        </div>
        <div class="campo oculto" data-x="cNe"><label>Nota de Empenho a reforçar *</label><input data-x="ne" aria-label="Nota de Empenho a reforçar" placeholder="2026NE000000" /><div class="ajuda" data-x="aNe"></div></div>
        <div data-x="avisoPeriodo"></div>

        <div class="srap-sec">Processo no SEI</div>
        <div class="srap-op">
          <label><input type="radio" name="srapProc" value="existe" checked /> Já existe</label>
          <label><input type="radio" name="srapProc" value="novo" /> Criar um processo novo</label>
          <label><input type="radio" name="srapProc" value="mesmo" disabled /> O mesmo de outra SOF do lote</label>
        </div>
        <div class="campo" data-x="cProcesso"><label>Número do processo *</label><input data-x="processo" aria-label="Número do processo" placeholder="0000000000.000000/0000-00" /><div class="srap-sugestoes" data-x="sugProc"></div></div>
        <div class="campo oculto" data-x="cMesmo"><label>SOF que cria o processo *</label><select data-x="mesmoDe" aria-label="SOF que cria o processo"></select></div>
        <div class="srap-nota oculto" data-x="nProcesso"></div>

        <div class="srap-sec">Valores e cronograma</div>
        <div data-x="blocos"></div>
        <button type="button" class="botao oculto" data-a="mais">+ Adicionar objeto</button>

        <div class="srap-sec">Objeto da despesa</div>
        <div class="campo"><label>Modelo de texto</label><select data-x="modelo" aria-label="Modelo de texto"></select></div>
        <div class="srap-texto" data-x="texto" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Objeto da despesa"></div>
        <div class="srap-cab srap-abaixo"><span class="ajuda" data-x="nTexto"></span>
          <span class="srap-links"><button type="button" class="srap-link oculto" data-a="refazer">Voltar ao modelo</button>${Auth.ehGerente() ? '<button type="button" class="srap-link" data-a="modelo">Salvar ou alterar modelo</button>' : ''}</span></div>
        <div data-x="avisoTexto"></div>
        <div class="oculto" data-x="editorModelo"></div>

        <details class="srap-demais" data-x="detDemais"><summary>Demais campos da SOF <span data-x="contaDemais"></span></summary><div data-x="demais"></div></details>

        <div class="srap-sec">Bloco de assinatura no SEI</div>
        <div class="campo"><div class="srap-sel-sei"><select data-x="bloco" aria-label="Bloco de assinatura"><option value="">Não incluir em bloco</option></select>
          <button type="button" class="botao" data-a="blocos" title="Ler de novo os blocos no SEI">Atualizar</button></div>
          <div class="ajuda" data-x="aBloco"></div></div>
      </form>
      <div class="srap-previa"><div class="srap-sec">Como ficará no SEI</div><div data-x="folha"></div></div>
    </div>`;
  }

  function pintarModelos() {
    $('modelo').innerHTML = modelos.map(m => `<option value="${esc(m.id)}" ${m.id === e.modeloId ? 'selected' : ''}>${esc(m.nome)}</option>`).join('');
  }

  function pintarBlocos() {
    const varios = e.objeto === TES_SUS;
    e.raiz.querySelector('[data-a="mais"]').classList.toggle('oculto', !varios);
    if (!e.blocos.length) { $('blocos').innerHTML = '<div class="srap-nota">Escolha a unidade e o objeto para trazer os valores.</div>'; return; }
    const opcao = (v, atual) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(v)}</option>`;
    const fontes = TelaSof.interno.OPCOES_FONTE;
    $('blocos').innerHTML = e.blocos.map((b, i) => `
      <div class="srap-bloco" data-i="${i}">
        ${varios ? `<div class="srap-cab"><strong>Objeto ${i + 1}</strong>${e.blocos.length > 1 ? '<button type="button" class="srap-link" data-a="tirar">Remover</button>' : ''}</div>
        <div class="campo"><label>Objeto *</label><select data-o aria-label="Objeto ${i + 1}"><option value="">Selecione...</option>${base.objetos.map(o => opcao(o, b.objeto)).join('')}</select></div>` : ''}
        <div class="srap-2">
          <div class="campo"><label>Valor mensal *</label><input data-v type="text" inputmode="decimal" class="campo-moeda" aria-label="Valor mensal" value="${b.valor ? dinheiro(b.valor) : ''}" placeholder="0,00" />
            <div class="ajuda">${esc(b.origem || 'Sem valor anterior: digite.')}${b.outro ? `. No cadastro: R$ ${dinheiro(b.outro)} <button type="button" class="srap-link" data-a="usar-cadastro">usar este</button>` : ''}</div></div>
          <div class="campo"><label>Fonte *</label><select data-f aria-label="Fonte">${fontes.map(f => `<option value="${f}" ${f === b.fonte ? 'selected' : ''}>${f === 'Outra' ? 'OP Crédito' : f}</option>`).join('')}</select></div>
        </div>
        <div class="srap-meses">${MESES.map((m, k) => `<div><label>${m.slice(0, 3)}</label><input data-m="${k + 1}" type="text" inputmode="decimal" class="campo-moeda" aria-label="${m}" value="${b.cron[k + 1] ? dinheiro(b.cron[k + 1]) : ''}" ${b.cron[k + 1] === undefined ? 'disabled' : ''} /></div>`).join('')}</div>
        <div class="srap-total"><span>Total solicitado</span><span data-t>R$ ${dinheiro(somaBloco(b))}</span></div>
      </div>`).join('');
  }

  function pintarDemais() {
    const campo = d => {
      const v = e.demais[d.c] || '';
      const ops = typeof d.op === 'function' ? d.op() : d.c === 'oss_snapshot' ? [''].concat(base.oss) : d.op;
      const attr = `data-d="${d.c}" aria-label="${esc(d.r)}"`;
      const entrada = ops
        ? `<select ${attr}>${(v && ops.indexOf(v) === -1 ? [v] : []).concat(ops).map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(o || '-')}</option>`).join('')}</select>`
        : d.t === 'area' ? `<textarea ${attr} rows="2">${esc(v)}</textarea>` : `<input ${attr} type="${d.t || 'text'}" value="${esc(v)}" />`;
      return `<div class="campo${d.largo ? ' srap-largo' : ''}"><label>${esc(d.r)}${d.ob ? ' *' : ''}</label>${entrada}</div>`;
    };
    let html = '';
    DEMAIS.forEach(d => { html += d.titulo ? `${html ? '</div>' : ''}<div class="srap-sub">${esc(d.titulo)}</div><div class="srap-2">` : campo(d); });
    $('demais').innerHTML = html + '</div>';
  }

  /** Tudo o que depende dos dados: avisos, texto, faltantes e prévia. */
  function atualizar() {
    const u = unidadeAtual();
    const p = lerPeriodo(e.ini, e.fim);
    const pad = SeiBridge.PADRAO_PROCESSO_NOVO;
    $('cProcesso').classList.toggle('oculto', e.proc !== 'existe');
    $('nProcesso').classList.toggle('oculto', e.proc === 'existe');
    $('nProcesso').innerHTML = e.proc === 'novo'
      ? `A extensão cria o processo na unidade em que o seu SEI estiver:<br><strong>Tipo:</strong> ${esc(pad.tipo)}<br><strong>Especificação:</strong> ${u ? esc(u.nome) : '(nome da unidade)'}<br><strong>Assunto:</strong> ${esc(pad.assunto)} - Contratação e execução de serviço<br><strong>Acesso:</strong> Restrito, ${esc(pad.hipoteseLegal)}`
      : pais[e.mesmoDe] && pais[e.mesmoDe].sei ? 'Processo: <strong>' + esc(pais[e.mesmoDe].sei) + '</strong>' : 'As duas precisam ser enviadas juntas: esta entra no processo assim que ele for criado.';
    $('cMesmo').classList.toggle('oculto', e.proc !== 'mesmo');
    e.raiz.querySelectorAll('input[name="srapProc"]').forEach(r => {
      r.checked = r.value === e.proc;
      if (r.value === 'mesmo') r.disabled = !e.temPais;
    });

    $('cNe').classList.toggle('oculto', e.empenho !== 'reforco');
    $('aNe').textContent = e.neSugerida && e.ne === e.neSugerida ? 'Sugerida pela NE já cadastrada para este objeto. Confira.' : '';
    $('avisoPeriodo').innerHTML = e.ini && e.fim && !p ? '<div class="srap-nota srap-alerta">Confira o período: o fim vem antes do início ou a data está incompleta.</div>'
      : p && p.passou ? `<div class="srap-nota srap-alerta">O período passa de ${p.i.a}. O cronograma e o texto usam só os meses de ${p.i.a}.</div>` : '';

    if (!e.editado) {
      e.texto = montarTexto(modeloAtual());
      $('texto').innerHTML = marcarPendentes(TelaSof.interno.textoParaHtml(e.texto));
    }
    $('nTexto').textContent = (e.editado ? 'Texto alterado só nesta SOF: não muda mais sozinho.' : 'Pode alterar à vontade: vale só para esta SOF.')
      + (e.texto.length > LIMITE_TEXTO ? ' Passou de ' + LIMITE_TEXTO + ' caracteres.' : '');
    $('avisoTexto').innerHTML = textoComTotalAntigo() ? `<div class="srap-nota srap-alerta">O texto não cita o total atual (R$ ${dinheiro(totalSof())}). Corrija o texto ou clique em "Voltar ao modelo".</div>` : '';
    e.raiz.querySelector('[data-a="refazer"]').classList.toggle('oculto', !e.editado);
    const vazios = u ? CAMPOS_DEMAIS.filter(d => d.ob && !e.demais[d.c]).length : 0;
    $('contaDemais').textContent = vazios ? '(' + vazios + ' a preencher)' : '';
    clearTimeout(temporizadorPrevia);
    temporizadorPrevia = setTimeout(pintarPrevia, 120);
  }

  let temporizadorPrevia = null;

  /** A prévia usa o mesmo gerador do documento enviado (montarDocumentoSeiHtml_), isolada do CSS do app. */
  function pintarPrevia() {
    const dados = dadosDaSof();
    // Marcadores trocados por amarelo DEPOIS do escape do gerador: a marca nunca vai para o SEI.
    CAMPOS_DEMAIS.filter(d => d.ob && !dados[d.c]).forEach(d => { dados[d.c] = '⟦' + d.r + '⟧'; });
    const doc = new DOMParser().parseFromString(TelaSof.interno.montarDocumento(dados), 'text/html');
    const estilo = (doc.querySelector('style') || {}).textContent || '';
    const corpo = marcarPendentes(doc.body.innerHTML).replace(/⟦(.+?)⟧/g, '<mark>[$1]</mark>');
    const alvo = $('folha');
    const sombra = alvo.shadowRoot || alvo.attachShadow({ mode: 'open' });
    sombra.innerHTML = `<style>${estilo.replace(/\bbody\s*\{/, '.folha {')}
      .folha { background: #fff; margin: 0; padding: 24px; width: 950px; box-sizing: border-box; box-shadow: 0 1px 4px rgba(0,0,0,.25); }
      mark { background: #ff0; color: #000; }</style><div class="folha">${corpo}</div>`;
    ajustarPrevia();
  }

  function ajustarPrevia() {
    const alvo = e && $('folha');
    const folha = alvo && alvo.shadowRoot && alvo.shadowRoot.querySelector('.folha');
    if (folha && alvo.clientWidth) folha.style.zoom = Math.min(1, alvo.clientWidth / 950);
  }
  window.addEventListener('resize', ajustarPrevia);

  function avisar(texto, erro) {
    const el = $('msg');
    el.textContent = texto || '';
    el.classList.toggle('srap-erro', !!erro);
  }

  /** Tipo de SOF e valores que o objeto escolhido pede. */
  function aplicarObjeto() {
    if (norm(e.objeto) === 'PLANODEINVESTIMENTO') e.tipo = TIPO_INVESTIMENTO;
    else if (e.objeto && e.tipo === TIPO_INVESTIMENTO) e.tipo = TIPO_REGULAR;
    e.blocos = !e.objeto ? [] : (e.objeto === TES_SUS ? [TES, SUS] : [e.objeto]).map(sugerirBloco);
  }

  function trocarObjeto() {
    aplicarObjeto();
    $('tipo').value = e.tipo;
    redesenhar();
    sugerirNe();
  }

  function redesenhar() {
    preencherDemais();
    pintarBlocos();
    pintarDemais();
    atualizar();
  }

  function trocarUnidade(anterior) {
    e.nes = null;
    // O que foi digitado era da outra unidade e iria para o cadastro desta.
    if (anterior) Object.keys(e.tocados).forEach(c => { if (SEM_UNIDADE.indexOf(c) === -1) delete e.tocados[c]; });
    sugerirProcessos();
    trocarObjeto();
  }

  function sugerirProcessos() {
    const numeros = Array.from(new Set(sofsDaUnidade(e.unidadeId).map(s => s.sei).filter(processoValido))).slice(0, 3);
    $('sugProc').innerHTML = numeros.length ? 'Já usados nesta unidade: ' + numeros.map(n => `<button type="button" class="srap-link" data-proc="${esc(n)}">${esc(n)}</button>`).join(' ') : '';
  }

  /** Reforço: sugere a NE original já cadastrada para o mesmo objeto e fonte (a mais recente). */
  async function sugerirNe() {
    if (e.empenho !== 'reforco' || !e.unidadeId || !e.blocos.length) return;
    const meu = e, unidadeId = e.unidadeId;
    if (!e.nes) {
      let nes;
      try { nes = await Api.chamar('listarNotasEmpenhoPorUnidade', { unidadeId }, { semSpinner: true }); } catch (err) { return; }
      if (e !== meu || e.unidadeId !== unidadeId) return;
      e.nes = nes;
    }
    if (e.ne && e.ne !== e.neSugerida) return; // a pessoa digitou outra
    const achadas = e.blocos.map(b => e.nes.filter(n => norm(n.objeto) === norm(b.objeto) && n.fonte === b.fonte).map(n => n.numero_ne).sort().pop()).filter(Boolean);
    e.neSugerida = Array.from(new Set(achadas)).join(' e ');
    e.ne = e.neSugerida;
    $('ne').value = e.ne;
    atualizar();
  }

  function recalcular() {
    e.blocos.forEach(b => { b.cron = cronogramaDe(b.valor); });
    pintarBlocos();
    atualizar();
  }

  function ligar() {
    const r = e.raiz;
    const meu = e;

    r.addEventListener('input', ev => {
      const t = ev.target;
      if (e !== meu) return;
      if (t.dataset.x === 'bloco') {
        e.bloco = t.value;
        e.tocados.bloco = true;
        if (meu.sigla) localStorage.setItem('gaocg_bloco_' + meu.sigla, t.value);
        return;
      }
      if (t.dataset.d) { e.demais[t.dataset.d] = t.value.trim(); e.tocados[t.dataset.d] = true; atualizar(); return; }
      if (t.dataset.x === 'processo') { e.processo = t.value.trim(); return; }
      if (t.dataset.x === 'ne') { e.ne = t.value.trim(); atualizar(); return; }
      if (t.dataset.x === 'texto') {
        // Trecho amarelo já preenchido pela pessoa deixa de ser pendência.
        t.querySelectorAll('mark').forEach(m => { if (PENDENTES.indexOf(m.textContent) === -1) m.style.background = 'none'; });
        if (!e.editado) e.camposDoTextoEditado = camposDoTexto();
        e.editado = true;
        e.texto = TelaSof.interno.htmlParaTexto(t);
        atualizar();
        return;
      }
      const caixa = t.closest('[data-i]');
      const b = caixa && e.blocos[caixa.dataset.i];
      if (!b) return;
      if (t.matches('[data-v]')) {
        b.valor = UI.parseValorBr(t.value) || 0;
        b.origem = 'Digitado por você';
        b.cron = cronogramaDe(b.valor);
        caixa.querySelectorAll('[data-m]').forEach(m => { const v = b.cron[m.dataset.m]; m.value = v ? dinheiro(v) : ''; m.disabled = v === undefined; });
      } else if (t.matches('[data-m]')) b.cron[t.dataset.m] = UI.parseValorBr(t.value) || 0;
      else return;
      caixa.querySelector('[data-t]').textContent = 'R$ ' + dinheiro(somaBloco(b));
      atualizar();
    });

    r.addEventListener('change', ev => {
      const t = ev.target;
      if (e !== meu) return;
      const caixa = t.closest('[data-i]');
      const b = caixa && e.blocos[caixa.dataset.i];
      if (t.name === 'srapProc') { e.proc = t.value; atualizar(); return; }
      if (b && t.matches('[data-o]')) { e.blocos[caixa.dataset.i] = sugerirBloco(t.value); redesenhar(); return; }
      if (b && t.matches('[data-f]')) { b.fonte = t.value; atualizar(); return; }
      if (b && t.matches('[data-v],[data-m]')) { const v = UI.parseValorBr(t.value); if (v !== null) t.value = v ? dinheiro(v) : ''; return; }
      switch (t.dataset.x) {
        case 'uni': { const antes = e.unidadeId; e.unidadeId = t.value; trocarUnidade(antes); break; }
        case 'obj': e.objeto = t.value; trocarObjeto(); break;
        case 'tipo': e.tipo = t.value; e.blocos.forEach(x => { x.cron = cronogramaDe(x.valor); }); redesenhar(); break;
        case 'ini': case 'fim': e[t.dataset.x] = t.value; recalcular(); break;
        case 'empenho': e.empenho = t.value; atualizar(); sugerirNe(); break;
        case 'modelo': trocarModelo(t); break;
        case 'mesmoDe': e.mesmoDe = t.value; atualizar(); break;
      }
    });

    // Colar do Word/SEI traz estilos e tabelas: no texto só cabem letras e negrito.
    $('texto').addEventListener('paste', ev => {
      ev.preventDefault();
      document.execCommand('insertText', false, ev.clipboardData.getData('text/plain').replace(/\s*\r?\n\s*/g, ' '));
    });

    r.addEventListener('click', ev => {
      const t = ev.target.closest('[data-a],[data-proc],[data-chip]');
      if (!t || e !== meu) return;
      if (t.dataset.proc) { e.processo = t.dataset.proc; $('processo').value = e.processo; return; }
      if (t.dataset.chip) { const a = $('modTexto'); a.setRangeText('{' + t.dataset.chip + '}', a.selectionStart, a.selectionEnd, 'end'); a.focus(); return; }
      const caixa = t.closest('[data-i]');
      const i = caixa ? Number(caixa.dataset.i) : -1;
      switch (t.dataset.a) {
        case 'mais': e.blocos.push(sugerirBloco('')); pintarBlocos(); atualizar(); break;
        case 'tirar': e.blocos.splice(i, 1); redesenhar(); break;
        case 'usar-cadastro': Object.assign(e.blocos[i], { valor: e.blocos[i].outro, outro: 0, origem: 'Veio do cadastro da unidade' }); recalcular(); break;
        case 'refazer': e.editado = false; atualizar(); break;
        case 'modelo': abrirEditorDeModelo(); break;
        case 'mod-fechar': $('editorModelo').classList.add('oculto'); break;
        case 'mod-novo': gravarModelo('novo'); break;
        case 'mod-alterar': gravarModelo('alterar'); break;
        case 'mod-excluir': gravarModelo('excluir'); break;
        case 'blocos': carregarBlocos(true); break;
        case 'completo':
          if (e.unidadeId && !confirm('O formulário completo abre em branco. Descartar o que foi preenchido aqui?')) break;
          TelaSof.interno.formularioCompleto();
          break;
        case 'salvar': case 'enviar': case 'lote': case 'lote-outra': concluir(t.dataset.a); break;
      }
    });
  }

  function trocarModelo(select) {
    if (e.editado && !confirm('Trocar de modelo apaga as alterações que você fez no texto. Continuar?')) { select.value = e.modeloId; return; }
    e.modeloId = select.value;
    e.editado = false;
    $('editorModelo').classList.add('oculto');
    atualizar();
  }

  /* ======================= gravar e enviar ======================= */

  function mostrarFaltas(f) {
    avisar('Falta: ' + f.map(x => x.r).join(', ') + '.', true);
    if (f.some(x => /data-d=/.test(x.alvo))) $('detDemais').open = true;
    f.forEach((x, i) => {
      let el = e.raiz.querySelector(x.alvo);
      // Select pesquisável: o visível é o campo criado ao lado dele.
      if (el && el.nextElementSibling && el.nextElementSibling.classList.contains('select-pesquisavel')) el = el.nextElementSibling;
      if (!el) return;
      if (!i) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.remove('piscar-campo');
      void el.offsetWidth;
      el.classList.add('piscar-campo');
      setTimeout(() => el.classList.remove('piscar-campo'), 2200);
    });
  }

  /** modo: 'salvar' (na lista de SOFs) | 'lote' | 'lote-outra' (mantém o modal para a próxima) | 'enviar' (na hora). */
  /** Blocos da sigla aberta no SEI. SOF nova começa com o último escolhido nessa sigla. */
  async function carregarBlocos(forcar) {
    const meu = e;
    const pintar = r => {
      const sel = meu.raiz.querySelector('[data-x="bloco"]');
      sel.innerHTML = SeiBridge.opcoesBlocosHtml(r, meu.bloco);
      meu.raiz.querySelector('[data-x="aBloco"]').textContent = !r ? 'Lendo os blocos no SEI...' : !r.ok ? r.erro
        : 'Sigla aberta: ' + (r.unidade || '?') + '. A SOF entra no bloco depois de criada; o bloco não é disponibilizado.';
    };
    pintar(null);
    const r = await SeiBridge.listarBlocos(forcar);
    if (e !== meu) return;
    if (r.ok) {
      meu.sigla = r.unidade || '';
      const ultimo = localStorage.getItem('gaocg_bloco_' + meu.sigla) || '';
      if (!meu.linhaId && !meu.tocados.bloco && !meu.bloco && r.blocos.some(b => b.numero === ultimo)) meu.bloco = ultimo;
    }
    pintar(r);
  }

  async function concluir(modo) {
    if (e.ocupado) return;
    const meu = e;
    if (meu.raiz.querySelector('.campo-moeda.campo-invalido') || !UI.validarCamposMoeda(meu.raiz)) { avisar('Há um valor que não é número. Confira os campos em vermelho.', true); return; }
    const f = faltando();
    const noLote = modo === 'lote' || modo === 'lote-outra';
    // No lote pode faltar informação; sem unidade e objeto a linha não teria nem nome.
    const impede = noLote ? f.filter(x => /"(uni|obj)"/.test(x.alvo)) : f;
    if (impede.length) { mostrarFaltas(impede); return; }
    if (modo === 'enviar' && e.proc === 'mesmo' && !pais[e.mesmoDe].sofId && !pais[e.mesmoDe].sei) {
      avisar('O processo desta SOF será criado por outra do lote. Salve no lote e envie as duas juntas.', true);
      return;
    }

    if (textoComTotalAntigo() && !confirm('O texto do objeto da despesa não cita o total atual (R$ ' + dinheiro(totalSof()) + '). Continuar assim mesmo?')) return;

    const travar = sim => { meu.ocupado = sim; meu.raiz.querySelectorAll('.modal-rodape button').forEach(b => { b.disabled = sim; }); };
    if (noLote || meu.linhaId) {
      travar(true);
      avisar('Gravando...');
      try {
        const id = await LoteSof.guardar(meu.linhaId, guardavel(meu));
        if (modo === 'lote-outra') { prepararProxima(); return; }
        if (modo === 'enviar') { await LoteSof.enviarAgora([id]); UI.fecharModal(); return; }
        UI.toast(f.length ? 'Salva no lote. Falta: ' + f.map(x => x.r).join(', ') + '.' : 'Salva no lote, pronta para enviar.', 'sucesso');
        UI.fecharModal();
      } catch (err) {
        if (e === meu) avisar(err.message, true); else UI.toast(err.message, 'erro');
      } finally { travar(false); }
      return;
    }
    const enviar = modo !== 'salvar';
    // Processo que ainda não existe: novo, ou o de outra SOF que a extensão está criando.
    const mesmoDe = e.proc === 'mesmo' && !pais[e.mesmoDe].sei ? pais[e.mesmoDe].sofId || '' : '';
    const dados = dadosDaSof();
    const u = unidadeAtual();
    const rotulo = u.nome + ' - ' + e.objeto;
    const especificacao = e.proc === 'novo' ? u.nome : '';
    travar(true);
    avisar('Gravando...');
    try {
      // Confere a extensão ANTES de gravar: sem ela, processo novo não tem como nascer.
      const fila = enviar ? await SeiBridge.situacaoDaFila() : '';
      if (enviar && (fila === 'ausente' || (fila === 'antiga' && (especificacao || mesmoDe)))) {
        avisar(fila === 'ausente'
          ? 'Não encontrei a extensão GAOCG Conecta neste navegador. Você pode usar "Só salvar" e enviar depois.'
          : 'Para criar o processo, atualize a extensão GAOCG Conecta para a versão 0.72.0. Por enquanto, use "Só salvar" ou informe um processo que já existe.', true);
        return;
      }
      if (enviar && meu.bloco && !(await SeiBridge.filaConsultar()).blocos) {
        avisar('Para incluir em bloco, atualize a extensão GAOCG Conecta para a versão 0.75.0, ou escolha "Não incluir em bloco".', true);
        return;
      }
      // Mesmo cuidado do formulário completo: gravada uma vez, novo clique atualiza em vez de criar outra SOF.
      const resposta = meu.salva
        ? await Api.chamar('atualizarSof', { id: meu.salva.id, data: dados })
        : await Api.chamar('criarSof', { data: Object.assign({ chave_idempotencia: meu.chave }, dados) });
      const sof = Object.assign({}, resposta, dados, { id: resposta.id });
      meu.salva = sof;
      Api.invalidarCache('obterTemplateSof');
      TelaSof.recarregarSeVisivel().catch(() => {});

      if (fila === 'ok') {
        const r = await SeiBridge.filaAdicionar({ sof, html: TelaSof.interno.montarDocumento(sof), rotulo, especificacao, mesmoDe, bloco: meu.bloco });
        if (!r.ok) throw new Error('A SOF foi salva, mas não entrou na fila do SEI: ' + (r.erro || 'a extensão não respondeu') + '. Clique em enviar de novo.');
        FilaSei.acompanhar();
      } else if (enviar) {
        // Extensão antiga: caminho anterior, com a tela do SEI à vista.
        await SeiBridge.enviarSof(sof, TelaSof.interno.montarDocumento(sof));
        TelaSof.interno.buscarNumeroSof(sof.id, sof.sei);
      }

      UI.toast(fila === 'ok' ? 'SOF salva. O SEI está sendo preenchido em segundo plano.'
        : 'SOF salva.' + (dados.sei ? '' : ' Ela ficou sem número de processo.'), 'sucesso');
      UI.fecharModal();
    } catch (err) {
      avisar(err.message, true);
    } finally {
      travar(false);
    }
  }

  /** Mantém unidade, período, processo e demais campos; objeto, valores e texto recomeçam. */
  function prepararProxima() {
    pais = LoteSof.pais();
    pintarPais();
    Object.assign(e, { empenho: 'novo', ne: '', neSugerida: '', editado: false });
    $('empenho').value = 'novo';
    $('ne').value = '';
    $('obj').value = '';
    $('obj').dispatchEvent(new Event('change', { bubbles: true }));
    UI.tornarPesquisavel($('obj'));
    e.raiz.querySelector('.srap-form').scrollTop = 0;
    avisar('Guardada no lote. Escolha o próximo objeto: unidade, período e processo foram mantidos.');
  }

  /* ======================= linhas do lote (sem modal) ======================= */

  /** Faz contas com o estado de uma linha e devolve o do modal ao lugar. `fn` não pode ser assíncrona. */
  function com_(estado, fn) {
    const antes = e;
    e = estado;
    try { return fn(); } finally { e = antes; }
  }

  const refazerTexto = () => { if (!e.editado) e.texto = montarTexto(modeloAtual()); };

  /** Estado de uma SOF nova já preenchida. inicial: { unidadeId, objeto, ini, fim, proc, mesmoDe }. */
  function novaLinha(inicial) {
    const est = Object.assign(estadoNovo(), inicial);
    return com_(est, () => { aplicarObjeto(); preencherDemais(); refazerTexto(); return guardavel(est); });
  }

  /** Aplica o que foi mudado direto na linha: { valor, ini, fim, proc, processo, mesmoDe }. */
  function alterarLinha(estado, mudancas) {
    const est = Object.assign(estadoNovo(), guardavel(estado));
    return com_(est, () => {
      const { valor, ...resto } = mudancas;
      if (valor !== undefined) {
        Object.assign(e.blocos[0], { valor, origem: 'Digitado por você' });
      }
      Object.assign(e, resto);
      if (valor !== undefined || 'ini' in resto || 'fim' in resto) e.blocos.forEach(b => { b.cron = cronogramaDe(b.valor); });
      refazerTexto();
      return guardavel(est);
    });
  }

  function resumo(estado) {
    return com_(Object.assign(estadoNovo(), estado), () => {
      const u = unidadeAtual();
      completarVazios();
      refazerTexto();
      const mesmas = base.sofs.filter(s => String(s.unidade_id) === String(e.unidadeId) && s.periodo_inicio === e.ini && s.periodo_fim === e.fim
        && e.blocos.some(b => (s.fontes || []).some(f => f.objeto === b.objeto)));
      return {
        unidade: u ? u.nome : 'Unidade inativa ou excluída', objeto: e.objeto, blocos: e.blocos.length, valor: cent(e.blocos.reduce((s, b) => s + num(b.valor), 0)), total: totalSof(),
        faltas: (u ? [] : ['unidade']).concat(faltando().map(f => f.r)), textoAntigo: !!textoComTotalAntigo(), repetida: e.ini && mesmas.length ? nomeSof(mesmas[0]) : ''
      };
    });
  }

  /** Dados da SOF e documento prontos para o SEI, ou null se faltar algo. A Data não alterada pela pessoa vira `dataIso`. */
  function envioDaLinha(estado, dataIso) {
    const est = Object.assign(estadoNovo(), guardavel(estado));
    return com_(est, () => {
      if (!e.tocados.sei_data) e.demais.sei_data = dataIso || hoje();
      completarVazios();
      refazerTexto();
      const u = unidadeAtual();
      if (!u || faltando().length) return null;
      const dados = dadosDaSof();
      return SeiBridge.envioDaSof({
        sof: dados, html: TelaSof.interno.montarDocumento(dados), rotulo: u.nome + ' - ' + e.objeto,
        especificacao: e.proc === 'novo' ? u.nome : '', mesmoDe: e.proc === 'mesmo' ? e.mesmoDe : '', bloco: e.bloco
      });
    });
  }

  /** Objetos que a unidade já teve: [{ objeto, recente }], do mais usado há pouco ao mais antigo. */
  function objetosDaUnidade(unidadeId) {
    const limite = new Date(Date.now() - 366 * 86400000).toISOString().slice(0, 10);
    const vistos = {};
    sofsDaUnidade(unidadeId).forEach(s => {
      let objs = Array.from(new Set((s.fontes || []).map(f => f.objeto)));
      if (objs.includes(TES) && objs.includes(SUS)) objs = [TES_SUS].concat(objs.filter(o => o !== TES && o !== SUS));
      const recente = String(s.periodo_fim || s.data_criacao || '').slice(0, 10) >= limite;
      objs.filter(o => o === TES_SUS || base.objetos.includes(o)).forEach(o => { vistos[o] = vistos[o] || recente; });
    });
    return Object.keys(vistos).map(o => ({ objeto: o, recente: vistos[o] })).sort((a, b) => b.recente - a.recente);
  }

  return { abrir, porExtenso, preparar, interno: { novaLinha, alterarLinha, resumo, envioDaLinha, objetosDaUnidade, opcoesObjeto, definirPais: p => { pais = p; }, dinheiro } };
})();
