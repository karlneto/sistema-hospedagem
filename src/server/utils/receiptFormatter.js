// receiptFormatter.js — Formatador de cupom térmico
export function centerText(text, width) {
  text = String(text).substring(0, width);
  const pad = Math.floor((width - text.length) / 2);
  return " ".repeat(Math.max(0, pad)) + text;
}

export function leftRight(left, right, width) {
  left = String(left);
  right = String(right);
  const totalLen = left.length + right.length;
  if (totalLen >= width) {
    return (left.substring(0, width - right.length - 1) + " " + right).substring(0, width);
  }
  const spaces = width - totalLen;
  return left + " ".repeat(spaces) + right;
}

export function divider(width, char = "-") {
  return char.repeat(width);
}

export function wrapText(text, width) {
  const words = String(text).split(" ");
  const lines = [];
  let current = "";
  for (const word of words) {
    if ((current + " " + word).trim().length <= width) {
      current = (current + " " + word).trim();
    } else {
      if (current) lines.push(current);
      current = word.substring(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function padRight(text, width) {
  text = String(text).substring(0, width);
  return text + " ".repeat(width - text.length);
}

export function padLeft(text, width) {
  text = String(text).substring(0, width);
  return " ".repeat(width - text.length) + text;
}

export function formatCols(cols, widths) {
  // cols: array de strings, widths: array de inteiros (positivo=right, negativo=left)
  let line = "";
  for (let i = 0; i < cols.length; i++) {
    const w = Math.abs(widths[i]);
    const text = String(cols[i]).substring(0, w);
    if (widths[i] > 0) {
      line += padLeft(text, w);
    } else {
      line += padRight(text, w);
    }
  }
  return line;
}

export default { centerText, leftRight, divider, wrapText, padRight, padLeft, formatCols };
