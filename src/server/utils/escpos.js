// escpos.js — Comandos ESC/POS para impressoras térmicas
export const ESC = "\x1B";
export const GS = "\x1D";

export const CMD = {
  RESET: ESC + "@",
  ALIGN_LEFT: ESC + "a\x00",
  ALIGN_CENTER: ESC + "a\x01",
  ALIGN_RIGHT: ESC + "a\x02",
  BOLD_ON: ESC + "E\x01",
  BOLD_OFF: ESC + "E\x00",
  LINE_SPACING_DEFAULT: ESC + "2",
  LINE_SPACING_COMPACT: ESC + "3\x18", // 24 dots para reduzir espaçamento vertical
  CUT: GS + "V\x41\x03", // Full cut
};

export function getFeedCommand(lines) {
  const n = Math.max(1, Math.min(255, lines));
  return ESC + "d" + String.fromCharCode(n);
}

/**
 * Converte texto para o Buffer esperado pela impressora (removendo acentos para compatibilidade básica)
 */
export function formatEscPos(text) {
  // Converte caracteres tipográficos comuns (travessão, aspas curvas, marcadores, espaço não separável)
  let cleaned = String(text)
    .replace(/\u00A0/g, " ")
    .replace(/[—–]/g, "-")
    .replace(/[•·]/g, "*")
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'");
  const normalized = cleaned.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return Buffer.from(normalized, "ascii");
}
