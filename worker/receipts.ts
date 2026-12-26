// worker/receipts.ts — Formatação térmica 40 colunas (Ocupação, Turno e Relatório Compacto)

export function formatMoney(val: number | null | undefined): string {
  const n = Number(val) || 0;
  return `R$ ${n.toFixed(2).replace(".", ",")}`;
}

export function formatDateTimeBr(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShortTimeBr(iso: string | null | undefined, includeDate = false): string {
  if (!iso) return "--:--";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (isNaN(d.getTime())) return "--:--";
  if (includeDate) {
    return d.toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return d.toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuration(mins: number): string {
  const m = Math.max(0, Math.floor(mins || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}min` : `${rem}min`;
}

function center(text: string, width = 40): string {
  const clean = text.slice(0, width);
  const pad = Math.max(0, Math.floor((width - clean.length) / 2));
  return " ".repeat(pad) + clean;
}

function row(left: string, right: string, width = 40): string {
  const r = String(right);
  const maxLeft = Math.max(1, width - r.length - 1);
  const l = String(left).slice(0, maxLeft);
  const spaces = Math.max(1, width - l.length - r.length);
  return l + " ".repeat(spaces) + r;
}

export function buildOccupationReceipt(data: {
  unitName: string;
  cnpj?: string;
  address?: string;
  phone?: string;
  footerMessage?: string;
  roomNumber: string;
  roomTypeName?: string;
  occupationId: number;
  userName: string;
  startedAt: string;
  endedAt: string | null;
  timeMinutes: number;
  calculationDetails: Array<{ label: string; amount: number }>;
  products: Array<{ product_name?: string; name?: string; quantity: number; unit_price: number; total_price: number }>;
  payments: Array<{ method_name: string; amount: number; received_amount?: number; change_amount?: number }>;
  totalAmount: number;
  paidAmount: number;
}): string {
  const W = 40;
  const sep = "-".repeat(W);
  const dsep = "=".repeat(W);
  const out: string[] = [];

  out.push(center((data.unitName || "MOTEL EXEMPLO").toUpperCase(), W));
  if (data.cnpj) out.push(center(`CNPJ: ${data.cnpj}`, W));
  if (data.address) out.push(center(data.address, W));
  if (data.phone) out.push(center(`Tel: ${data.phone}`, W));
  out.push(dsep);
  out.push(center(`EXTRATO DO QUARTO ${data.roomNumber}`, W));
  out.push(sep);
  out.push(row("Ocupacao:", `#${data.occupationId}`, W));
  if (data.roomTypeName) out.push(row("Categoria:", data.roomTypeName, W));
  out.push(row("Atendente:", data.userName || "-", W));
  out.push(row("Entrada:", formatDateTimeBr(data.startedAt), W));
  out.push(row("Saida:", formatDateTimeBr(data.endedAt || new Date().toISOString()), W));
  out.push(row("Permanencia:", formatDuration(data.timeMinutes), W));
  out.push(sep);
  out.push("HOSPEDAGEM");
  for (const d of data.calculationDetails || []) {
    out.push(row(`  ${d.label}`, formatMoney(d.amount), W));
  }

  if (data.products && data.products.length > 0) {
    out.push(sep);
    out.push("CONSUMO");
    for (const p of data.products) {
      const pName = p.product_name || p.name || "Item";
      out.push(row(`  ${p.quantity}x ${pName}`, formatMoney(p.total_price), W));
    }
  }

  out.push(dsep);
  out.push(row("TOTAL A PAGAR:", formatMoney(data.totalAmount), W));
  out.push(sep);

  if (data.payments && data.payments.length > 0) {
    out.push("PAGAMENTOS");
    let totalChange = 0;
    for (const pay of data.payments) {
      out.push(row(`  ${pay.method_name}`, formatMoney(pay.amount), W));
      if (pay.change_amount && pay.change_amount > 0) {
        totalChange += pay.change_amount;
      }
    }
    if (totalChange > 0) {
      out.push(row("  Troco devolvido:", formatMoney(totalChange), W));
    }
  }

  out.push(dsep);
  out.push(center(data.footerMessage || "Obrigado pela preferencia!", W));
  return out.join("\n");
}

export function buildSessionReceipt(summary: any, unitName = "MOTEL EXEMPLO"): string {
  const W = 40;
  const sep = "-".repeat(W);
  const dsep = "=".repeat(W);
  const s = summary.session;
  const f = summary.financial;
  const out: string[] = [];

  out.push(center(unitName.toUpperCase(), W));
  out.push(center(`FECHAMENTO DE CAIXA #${s.id}`, W));
  out.push(dsep);
  out.push(row("Operador:", s.user_name || s.username || "-", W));
  out.push(row("Camareira:", s.maid_name || "N/A", W));
  out.push(row("Abertura:", formatDateTimeBr(s.opened_at), W));
  out.push(row("Fechamento:", formatDateTimeBr(s.closed_at || new Date().toISOString()), W));
  out.push(sep);
  out.push("RESUMO FINANCEIRO");
  out.push(row("Fundo Inicial:", formatMoney(f.opening_amount), W));
  out.push(row("Dinheiro:", formatMoney(f.cash_received), W));
  out.push(row("Pix:", formatMoney(f.pix_received), W));
  out.push(row("Debito:", formatMoney(f.debit_received), W));
  out.push(row("Credito:", formatMoney(f.credit_received), W));
  out.push(sep);
  out.push(row("TOTAL RECEBIDO:", formatMoney(f.total_received), W));
  out.push(row("Esperado Gaveta:", formatMoney(f.expected_balance), W));
  if (f.counted_amount !== null && f.counted_amount !== undefined) {
    out.push(row("Contado Gaveta:", formatMoney(f.counted_amount), W));
    out.push(row("Diferenca:", formatMoney(f.difference), W));
  }
  out.push(sep);
  out.push(
    `Quartos: Ab:${summary.rooms?.opened?.length || 0} | Fim:${summary.rooms?.closed?.length || 0} | Canc:${f.cancel_qty || 0}`
  );
  if (summary.products_sold && summary.products_sold.length > 0) {
    out.push(sep);
    out.push("PRODUTOS VENDIDOS NO TURNO");
    for (const p of summary.products_sold) {
      out.push(row(`${p.total_qty}x ${p.name}`, formatMoney(p.total_revenue), W));
    }
  }
  out.push(dsep);
  return out.join("\n");
}

export function buildDetailedReportReceipt(data: {
  unitName: string;
  from: string;
  to: string;
  sessions: any[];
  occupations: any[];
  products: any[];
  paymentsByMethod?: Record<string, number>;
}): string {
  const W = 40;
  const sep = "-".repeat(W);
  const dsep = "=".repeat(W);
  const multiDay = data.from !== data.to;
  const out: string[] = [];

  const finishedOccs = (data.occupations || []).filter((o) => o.status === "finished");
  const canceledOccs = (data.occupations || []).filter((o) => o.status === "canceled");
  const activeOccs = (data.occupations || []).filter((o) => o.status === "active");

  const totalOccRevenue = finishedOccs.reduce((sum, o) => sum + (Number(o.total_amount_snapshot) || 0), 0);
  const totalProdRevenue = (data.products || []).reduce((sum, p) => sum + (Number(p.total_price) || 0), 0);
  const totalProdItems = (data.products || []).reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
  const totalRoomsOnly = Math.max(0, totalOccRevenue - totalProdRevenue);

  const fmtDate = (d: string) => {
    const parts = d.split("-");
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
  };

  out.push(center((data.unitName || "MOTEL EXEMPLO").toUpperCase(), W));
  out.push(center("RELATORIO DETALHADO (COMPACTO)", W));
  out.push(center(`Periodo: ${fmtDate(data.from)} a ${fmtDate(data.to)}`, W));
  out.push(dsep);
  out.push(row("FATURAMENTO TOTAL:", formatMoney(totalOccRevenue), W));
  out.push(row("  Hospedagens:", formatMoney(totalRoomsOnly), W));
  out.push(row(`  Consumo (${totalProdItems} un):`, formatMoney(totalProdRevenue), W));
  out.push(
    `Turnos: ${(data.sessions || []).length} | Qts Fim:${finishedOccs.length} Ab:${activeOccs.length} Canc:${canceledOccs.length}`
  );

  if (data.paymentsByMethod && Object.keys(data.paymentsByMethod).length > 0) {
    out.push(sep);
    for (const [m, val] of Object.entries(data.paymentsByMethod)) {
      out.push(row(`  ${m}:`, formatMoney(val), W));
    }
  }

  out.push(dsep);
  out.push(`[TURNOS DE CAIXA (${(data.sessions || []).length})]`);
  for (const s of data.sessions || []) {
    const op = (s.username || "OP").slice(0, 8);
    const cam = (s.maid_name || "-").slice(0, 8);
    const tIn = formatShortTimeBr(s.opened_at, multiDay);
    const tOut = s.closed_at ? formatShortTimeBr(s.closed_at, false) : "ABERTO";
    out.push(`#${s.id} ${op}/${cam} ${tIn}->${tOut}`);
    out.push(
      `  Ini:${(Number(s.opening_amount) || 0).toFixed(0)} Esp:${(Number(s.closing_amount) || 0).toFixed(2)} Cont:${s.counted_amount != null ? Number(s.counted_amount).toFixed(2) : "-"}`
    );
  }

  out.push(sep);
  out.push(`[OCUPACOES (${(data.occupations || []).length})]`);
  for (const o of data.occupations || []) {
    const tIn = formatShortTimeBr(o.started_at, multiDay);
    const tOut = o.ended_at ? formatShortTimeBr(o.ended_at, false) : "--:--";
    const st = o.status === "finished" ? "FIM" : o.status === "active" ? "ABE" : "CAN";
    const val = formatMoney(o.total_amount_snapshot || 0);
    out.push(row(`Q${o.room_number} ${tIn}-${tOut} ${st}`, val, W));
  }

  if (data.products && data.products.length > 0) {
    out.push(sep);
    out.push("[CONSUMO AGRUPADO]");
    const grouped: Record<string, { qty: number; total: number }> = {};
    for (const p of data.products) {
      const k = p.product_name || "Item";
      if (!grouped[k]) grouped[k] = { qty: 0, total: 0 };
      grouped[k].qty += Number(p.quantity) || 0;
      grouped[k].total += Number(p.total_price) || 0;
    }
    const sorted = Object.entries(grouped).sort((a, b) => b[1].total - a[1].total);
    for (const [name, g] of sorted) {
      out.push(row(`${g.qty}x ${name.slice(0, 22)}`, formatMoney(g.total), W));
    }
  }

  out.push(dsep);
  out.push(center(`Impresso em ${formatDateTimeBr(new Date().toISOString())}`, W));
  return out.join("\n");
}
