/**
 * GAOCG Conecta - quais OBs do E-fisco ainda não estão no app (2026-12-15, pedido do usuário).
 * Usado pelo background.js (número no ícone e notificação), pelo painel e pela página das OBs,
 * para os três mostrarem sempre a mesma quantidade.
 */
const GRUPOS_UNIDADE_EFISCO_ = { hospital: ["HOSPITAL"], upa: ["UPA"], upae_carreta: ["UPAE", "CARRETA"] };

function normalizarTipoUnidade_(t) {
  return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
}

function tiposDosGrupos_(grupos) {
  return [].concat(...(grupos || []).map(g => GRUPOS_UNIDADE_EFISCO_[g] || []));
}

/** Não anexadas e não dispensadas, só das unidades marcadas no painel. */
function obsForaDoApp_(obs, config) {
  const tipos = tiposDosGrupos_(config && config.grupos);
  return Object.values(obs || {}).filter(o =>
    ["nova", "pendente", "anexando"].indexOf(o.estado) !== -1 && tipos.indexOf(normalizarTipoUnidade_(o.tipo_unidade)) !== -1);
}
