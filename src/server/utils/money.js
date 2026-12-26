// money.js — Utilitários de formatação monetária
export function formatCurrency(value) {
  if (value == null || isNaN(value)) return "R$ 0,00";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(value);
}

export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseCurrency(str) {
  if (!str) return 0;
  const cleaned = String(str).replace(/[R$\s.]/g, "").replace(",", ".");
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

export default { formatCurrency, round2, parseCurrency };
