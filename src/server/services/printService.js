// printService.js — Impressão térmica (simulada + CUPS/lp)
import { queryOne, execute, now } from "../db.js";
import { calculateRoomCharge } from "./billingService.js";
import { getSessionSummary } from "./sessionService.js";
import { centerText, leftRight, divider, wrapText } from "../utils/receiptFormatter.js";
import { formatDateTime, formatDuration, formatTime, formatDate, diffMinutes } from "../utils/date.js";
import { formatCurrency } from "../utils/money.js";
import { spawnSync } from "child_process";

function getSetting(key, def = "") {
  const row = queryOne("SELECT value FROM settings WHERE key = ?", [key]);
  return row?.value ?? def;
}

export function formatRoomReceipt(occupationId, isPreview = false) {
  const charge = calculateRoomCharge(occupationId, { forceMinCharge: true });
  const room = queryOne("SELECT * FROM rooms WHERE id = ?", [charge.room_id]);
  const width = parseInt(getSetting("largura_cupom", "40"));
  const establishment = getSetting("nome_estabelecimento", "Estabelecimento");
  const footer = getSetting("mensagem_cupom", "Obrigado pela preferencia!");

  const lines = [];
  lines.push(divider(width, "="));
  lines.push(centerText(establishment, width));
  lines.push(centerText(isPreview ? "CONFERENCIA DE CONSUMO" : "RECIBO DE HOSPEDAGEM", width));
  lines.push(divider(width, "="));
  lines.push(leftRight("Quarto:", room?.number || "—", width));
  lines.push(leftRight("Entrada:", formatDateTime(charge.started_at), width));
  if (charge.ended_at) lines.push(leftRight("Saída:", formatDateTime(charge.ended_at), width));
  lines.push(leftRight("Tempo:", formatDuration(charge.time_minutes), width));
  lines.push(divider(width));

  // Itens de cobrança
  if (charge.overnight_applied) {
    lines.push(leftRight("Pernoite:", formatCurrency(charge.overnight_amount), width));
  } else {
    lines.push(leftRight("Valor base:", formatCurrency(charge.base_amount), width));
    if (charge.surcharge_amount > 0) {
      lines.push(leftRight("Acréscimos:", formatCurrency(charge.surcharge_amount), width));
    }
  }

  // Produtos
  if (charge.products.length > 0) {
    lines.push(divider(width));
    lines.push(centerText("PRODUTOS", width));
    for (const p of charge.products) {
      const qty = `${p.quantity}x`;
      const name = p.product_name.substring(0, width - 14);
      const total = formatCurrency(p.total_price);
      lines.push(`${qty} ${name.padEnd(width - qty.length - total.length - 2)} ${total}`);
    }
  }

  lines.push(divider(width));
  lines.push(leftRight("TOTAL:", formatCurrency(charge.total_amount), width));
  lines.push(leftRight("Pago:", formatCurrency(charge.paid_amount), width));
  if (charge.remaining_amount > 0) {
    lines.push(leftRight("RESTANTE:", formatCurrency(charge.remaining_amount), width));
  }

  // Pagamentos
  if (charge.payments.length > 0) {
    lines.push(divider(width));
    for (const p of charge.payments) {
      lines.push(leftRight(p.method_name + ":", formatCurrency(p.amount), width));
      if (p.change_amount > 0) lines.push(leftRight("  Troco:", formatCurrency(p.change_amount), width));
    }
  }

  lines.push(divider(width, "="));
  lines.push(centerText(footer, width));
  lines.push(centerText(formatDateTime(now()), width));
  lines.push(divider(width, "="));
  lines.push("");
  lines.push("");

  return lines.join("\n");
}

export function formatHistoryReceipt(historySnapshotJson) {
  const charge = JSON.parse(historySnapshotJson);
  const width = parseInt(getSetting("largura_cupom", "40"));
  const establishment = getSetting("nome_estabelecimento", "Estabelecimento");
  const footer = getSetting("mensagem_cupom", "Obrigado pela preferencia!");

  const lines = [];
  lines.push(divider(width, "="));
  lines.push(centerText(establishment, width));
  lines.push(centerText("HISTÓRICO DE HOSPEDAGEM", width));
  lines.push(divider(width, "="));
  lines.push(leftRight("Quarto:", charge.room_name || charge.room_number || "—", width));
  lines.push(leftRight("Entrada:", formatDateTime(charge.started_at), width));
  if (charge.ended_at) lines.push(leftRight("Saída:", formatDateTime(charge.ended_at), width));
  lines.push(leftRight("Tempo:", formatDuration(charge.time_minutes), width));
  lines.push(divider(width));

  // Itens de cobrança
  if (charge.overnight_amount > 0) {
    lines.push(leftRight("Pernoite:", formatCurrency(charge.overnight_amount), width));
  } else {
    lines.push(leftRight("Valor base:", formatCurrency(charge.base_amount), width));
    if (charge.surcharge_amount > 0) {
      lines.push(leftRight("Acréscimos:", formatCurrency(charge.surcharge_amount), width));
    }
  }

  // Produtos
  if (charge.products && charge.products.length > 0) {
    lines.push(divider(width));
    lines.push(centerText("PRODUTOS", width));
    for (const p of charge.products) {
      const qty = `${p.quantity}x`;
      const name = p.name.substring(0, width - 14);
      const total = formatCurrency(p.total_price);
      lines.push(`${qty} ${name.padEnd(width - qty.length - total.length - 2)} ${total}`);
    }
  }

  lines.push(divider(width));
  lines.push(leftRight("TOTAL:", formatCurrency(charge.total_amount), width));
  lines.push(leftRight("Pago:", formatCurrency(charge.paid_amount), width));

  // Pagamentos
  if (charge.payments && charge.payments.length > 0) {
    lines.push(divider(width));
    for (const p of charge.payments) {
      lines.push(leftRight(p.method_name + ":", formatCurrency(p.amount), width));
      if (p.change_amount > 0) lines.push(leftRight("  Troco:", formatCurrency(p.change_amount), width));
    }
  }

  lines.push(divider(width, "="));
  lines.push(centerText(footer, width));
  lines.push(centerText(formatDateTime(now()), width));
  lines.push(divider(width, "="));
  lines.push("");
  lines.push("");

  return lines.join("\n");
}

export function formatCashClosingReceipt(sessionId) {
  const data = getSessionSummary(sessionId);
  const width = parseInt(getSetting("largura_cupom", "40"));
  const establishment = getSetting("nome_estabelecimento", "Estabelecimento");
  const fin = data.financial;
  const rooms = data.rooms;
  const lines = [];

  lines.push(divider(width, "="));
  lines.push(centerText(establishment, width));
  lines.push(centerText("FECHAMENTO DE CAIXA", width));
  lines.push(divider(width, "="));
  lines.push(leftRight("Operador:", data.session.user_name, width));
  lines.push(leftRight("Camareira:", data.session.maid_name || "—", width));
  lines.push(leftRight("Abertura:", formatDateTime(data.session.opened_at), width));
  lines.push(leftRight("Fechamento:", formatDateTime(data.session.closed_at || now()), width));
  lines.push(divider(width));

  lines.push(centerText("RESUMO DE RECEBIMENTOS", width));
  lines.push(leftRight("Vendas Realizadas:", String(rooms.closed.length), width));
  lines.push(divider(width));
  for (const [m, v] of Object.entries(data.methods)) {
    lines.push(leftRight(`${m}:`, formatCurrency(v), width));
  }
  lines.push(divider(width));

  lines.push(centerText("DETALHE DE CONSUMO (PRODUTOS)", width));
  if (data.products_sold.length === 0) {
    lines.push(centerText("(Sem vendas de produtos)", width));
  } else {
    for (const p of data.products_sold) {
      lines.push(leftRight(`${p.total_qty}x ${p.name.substring(0, width - 15)}`, formatCurrency(p.total_revenue), width));
    }
  }
  lines.push(divider(width));

  lines.push(centerText("DETALHE QUARTOS ENCERRADOS", width));
  if (rooms.closed.length === 0) {
    lines.push(centerText("(Nenhum quarto encerrado)", width));
  } else {
    for (const r of rooms.closed) {
      const t1 = formatTime(r.started_at);
      const t2 = formatTime(r.ended_at);
      lines.push(leftRight(`Qto ${r.number} (${t1} - ${t2})`, formatCurrency(r.total_amount_snapshot), width));
    }
  }
  lines.push(divider(width));

  if (rooms.canceled.length > 0) {
    lines.push(centerText("CANCELAMENTOS NO TURNO", width));
    for (const r of rooms.canceled) {
      const t1 = formatTime(r.started_at);
      const t2 = formatTime(r.canceled_at);
      lines.push(leftRight(`Qto ${r.number} (${t1} - ${t2})`, "CANCELADO", width));
      lines.push(wrapText(`Motivo: ${r.cancel_reason || "—"}`, width, "  "));
    }
    lines.push(divider(width));
  }

  if (rooms.still_open.length > 0) {
    lines.push(centerText("QUARTOS QUE FICARAM ABERTOS", width));
    for (const r of rooms.still_open) {
      const occ = queryOne("SELECT started_at FROM occupations WHERE id = ?", [r.id]);
      if (occ) {
        const t1 = formatTime(occ.started_at);
        lines.push(leftRight(`Qto ${r.number} (Entrada: ${t1})`, "EM ABERTO", width));
      }
    }
    lines.push(divider(width));
  }

  lines.push(divider(width, "="));
  lines.push(centerText("Conferido em " + formatDateTime(now()), width));
  lines.push(divider(width, "="));
  lines.push("");
  lines.push("");
  return lines.join("\n");
}

export function formatDetailedReport(data = {}) {
  const width = parseInt(getSetting("largura_cupom", "40"));
  const establishment = getSetting("nome_estabelecimento", "Estabelecimento");
  const lines = [];

  const from = data?.from || "";
  const to = data?.to || "";
  const occupations = data?.occupations || [];
  const products = data?.products || [];
  const sessions = data?.sessions || [];

  // Cálculos consolidados para o cabeçalho executivo
  const finishedOccs = occupations.filter(o => o.status !== "canceled");
  const canceledOccs = occupations.filter(o => o.status === "canceled");
  const totalAmount = occupations.reduce((sum, o) => sum + (Number(o.total_amount_snapshot) || 0), 0);
  const totalProductsRevenue = products.reduce((sum, p) => sum + (Number(p.total_price) || 0), 0);
  const totalProductsQty = products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);

  // Período formatado de forma limpa
  let periodTitle = "RELATÓRIO DETALHADO";
  if (from && to) {
    if (from === to) {
      periodTitle = `EXTRATO DO DIA ${formatDate(from)}`;
    } else {
      periodTitle = `${formatDate(from)} A ${formatDate(to)}`;
    }
  }

  lines.push(divider(width, "="));
  lines.push(centerText(establishment, width));
  lines.push(centerText(periodTitle, width));
  lines.push(divider(width, "="));

  // Resumo de Faturamento (topo executivo)
  lines.push(leftRight("FATURAMENTO TOTAL:", formatCurrency(totalAmount), width));
  const occLabel = `Hospedagens (${finishedOccs.length}${canceledOccs.length ? `/${canceledOccs.length}canc` : ""}):`;
  lines.push(leftRight(occLabel, formatCurrency(Math.max(0, totalAmount - totalProductsRevenue)), width));
  if (totalProductsQty > 0) {
    lines.push(leftRight(`Produtos (${totalProductsQty} un):`, formatCurrency(totalProductsRevenue), width));
  }
  lines.push(divider(width, "-"));

  // Cabeçalho da listagem de quartos
  const isSingleDay = from && to && from === to;
  lines.push(leftRight(isSingleDay ? "QTO   HORÁRIO / TEMPO" : "QTO   DATA  HORÁRIO / TEMPO", "VALOR", width));
  lines.push(divider(width, "-"));

  if (occupations.length === 0) {
    lines.push(centerText("(Nenhuma ocupação no período)", width));
  } else {
    for (let i = 0; i < occupations.length; i++) {
      const o = occupations[i];
      const isCanceled = o.status === "canceled";
      const roomTag = `Q.${o.room_number || "—"}`;

      const tStart = o.started_at ? formatTime(o.started_at) : "--:--";
      const dayPrefix = (!isSingleDay && o.started_at) ? formatDate(o.started_at).substring(0, 5) + " " : "";
      let timeDesc = tStart;

      if (o.ended_at) {
        const tEnd = formatTime(o.ended_at);
        const durMin = Math.max(0, diffMinutes(o.started_at, o.ended_at));
        const durHours = Math.floor(durMin / 60);
        const durMins = durMin % 60;
        const durStr = durHours > 0 ? `${durHours}h${durMins ? durMins : ""}` : `${durMin}m`;
        const isNextDay = formatDate(o.started_at) !== formatDate(o.ended_at);
        timeDesc = `${tStart}>${tEnd} (${durStr}${isNextDay ? "+1" : ""})`;
      } else if (isCanceled) {
        timeDesc = `${tStart} [CANCELADO]`;
      } else {
        timeDesc = `${tStart}>EM ABERTO`;
      }

      // Linha 1 do quarto: Quarto + Data + Horário à esquerda, Valor à direita
      const valStr = isCanceled ? "CANCELADO" : formatCurrency(o.total_amount_snapshot || 0);
      lines.push(leftRight(`${roomTag} ${dayPrefix}${timeDesc}`, valStr, width));

      // Linha 2 do quarto: Operadores ou motivo de cancelamento
      if (isCanceled) {
        if (o.cancel_reason) {
          lines.push(`  Motivo: ${String(o.cancel_reason).substring(0, width - 11)}`);
        }
      } else {
        const opStr = (o.opened_by || "—").substring(0, 10);
        const camStr = (o.maid_name || "—").substring(0, 10);
        lines.push(`  Op: ${opStr} | Cam: ${camStr}`);
      }

      // Produtos consumidos nessa ocupação (1 linha concisa por produto)
      const occProducts = products.filter(p => p.occupation_id === o.id);
      if (occProducts.length > 0) {
        for (const p of occProducts) {
          const pName = String(p.product_name || "Item").substring(0, width - 18);
          const pLeft = `  + ${p.quantity}x ${pName}`;
          const pRight = formatCurrency(p.total_price || 0);
          lines.push(leftRight(pLeft, pRight, width));
        }
      }

      // Espaçador leve entre quartos se não for o último
      if (i < occupations.length - 1) {
        lines.push("");
      }
    }
  }

  lines.push(divider(width, "-"));

  // Resumo ultra compacto de sessões/turnos
  if (sessions.length > 0) {
    lines.push(centerText("TURNOS DE CAIXA", width));
    for (const s of sessions) {
      const dtStr = (!isSingleDay && s.opened_at) ? formatDate(s.opened_at).substring(0, 5) + " " : "";
      const t1 = s.opened_at ? formatTime(s.opened_at) : "--:--";
      const t2 = s.closed_at ? formatTime(s.closed_at) : "aberto";
      const userStr = (s.username || "—").substring(0, 8);
      const sessLine = `Cx#${s.id} ${dtStr}${userStr} (${t1}-${t2})`;
      lines.push(sessLine.substring(0, width));
    }
    lines.push(divider(width, "-"));
  }

  lines.push(centerText("Emitido em " + formatDateTime(now()), width));
  lines.push(divider(width, "="));
  lines.push("");
  return lines.join("\n");
}

export function formatTestReceipt() {
  const width = parseInt(getSetting("largura_cupom", "40"));
  const lines = [];
  lines.push(divider(width, "="));
  lines.push(centerText("TESTE DE IMPRESSORA", width));
  lines.push(divider(width, "="));
  lines.push(centerText(`Largura: ${width} chars`, width));
  lines.push("0123456789".repeat(Math.ceil(width / 10)).substring(0, width));
  lines.push(leftRight("Esquerdo", "Direito", width));
  lines.push(centerText("Centro", width));
  lines.push(centerText("Áéíóú Ç ã õ", width));
  lines.push(leftRight("R$ 0,00", "R$ 999,99", width));
  lines.push(divider(width, "="));
  lines.push(centerText(formatDateTime(now()), width));
  lines.push(divider(width));
  lines.push("");
  return lines.join("\n");
}

import { CMD, formatEscPos, getFeedCommand } from "../utils/escpos.js";

export function printText(text, { printedBy = null, type = "other", entityId = null } = {}) {
  const mode = getSetting("modo_impressao", "simulado");
  const printer = getSetting("nome_impressora", "");
  const feedLines = parseInt(getSetting("espacamento_fim_cupom", "6"));

  // Registrar job
  const jobResult = execute(
    "INSERT INTO print_jobs (type, entity_id, text_content, status, printer_name, printed_by, created_at) VALUES (?,?,?,?,?,?,?)",
    [type, entityId, text, "pending", printer, printedBy, now()]
  );
  const jobId = jobResult.lastInsertRowid;

  try {
    if (mode === "simulado") {
      console.log("\n===== CUPOM SIMULADO =====\n" + text + "\n==========================\n");
      execute("UPDATE print_jobs SET status = 'simulated', printed_at = ? WHERE id = ?", [now(), jobId]);
      return { success: true, mode: "simulado", jobId, text };
    }

    if (mode === "arquivo") {
      const filename = `/tmp/cupom_${Date.now()}.txt`;
      require("fs").writeFileSync(filename, text, "utf-8");
      execute("UPDATE print_jobs SET status = 'printed', printed_at = ? WHERE id = ?", [now(), jobId]);
      return { success: true, mode: "arquivo", filename, jobId };
    }

    if (mode === "termica" || mode === "cups" || mode === "escpos") {
      if (!printer) throw new Error("Impressora não configurada nas configurações do sistema.");
      
      // Concatenar comandos ESC/POS: Reset + Espaçamento Compacto + Texto + Feed Mínimo + Cut
      const effectiveFeed = Math.min(3, feedLines);
      const payload = Buffer.concat([
        Buffer.from(CMD.RESET + CMD.LINE_SPACING_COMPACT),
        formatEscPos(text),
        Buffer.from(getFeedCommand(effectiveFeed)),
        Buffer.from(CMD.CUT)
      ]);

      const result = spawnSync("lp", ["-d", printer, "-o", "raw"], { input: payload });
      if (result.status !== 0) throw new Error(result.stderr?.toString() || "Erro ao enviar para a impressora. Verifique se o nome está correto no painel.");
      
      execute("UPDATE print_jobs SET status = 'printed', printed_at = ? WHERE id = ?", [now(), jobId]);
      return { success: true, mode: "termica", printer, jobId };
    }

    throw new Error(`Modo de impressão inválido: ${mode}`);
  } catch (e) {
    execute("UPDATE print_jobs SET status = 'failed', error_message = ? WHERE id = ?", [e.message, jobId]);
    return { success: false, error: e.message, jobId };
  }
}

export function printRoomReceipt(occupationId, userId = null) {
  const text = formatRoomReceipt(occupationId);
  return printText(text, { printedBy: userId, type: "room_receipt", entityId: occupationId });
}

export function printCashClosing(sessionId, userId = null) {
  const text = formatCashClosingReceipt(sessionId);
  return printText(text, { printedBy: userId, type: "cash_closing", entityId: sessionId });
}

export function printHistoryReceipt(historySnapshotJson, occupationId = null, userId = null) {
  const text = formatHistoryReceipt(historySnapshotJson);
  return printText(text, { printedBy: userId, type: "history_receipt", entityId: occupationId });
}

export function testPrinter(userId = null) {
  const text = formatTestReceipt();
  return printText(text, { printedBy: userId, type: "test" });
}

export function printDetailedReport(reportData, userId = null) {
  const text = formatDetailedReport(reportData);
  return printText(text, { printedBy: userId, type: "detailed_report" });
}

export default { 
  formatRoomReceipt, 
  formatHistoryReceipt, 
  formatCashClosingReceipt, 
  formatTestReceipt, 
  formatDetailedReport,
  printText, 
  printRoomReceipt, 
  printHistoryReceipt, 
  printCashClosing, 
  printDetailedReport,
  testPrinter 
};
