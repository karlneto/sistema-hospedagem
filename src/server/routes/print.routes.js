// print.routes.js — Preview e impressão de cupons
import { formatRoomReceipt, formatHistoryReceipt, formatCashClosingReceipt, formatDetailedReport, formatTestReceipt, printRoomReceipt, printHistoryReceipt, printCashClosing, printDetailedReport, testPrinter } from "../services/printService.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

export async function handlePrint(req, url, user) {
  const path = url.pathname;

  // GET /api/print/preview/occupation/:id
  const prevOccMatch = path.match(/^\/api\/print\/preview\/occupation\/(\d+)$/);
  if (prevOccMatch && req.method === "GET") {
    try { return json({ text: formatRoomReceipt(parseInt(prevOccMatch[1]), true) }); }
    catch (e) { return json({ error: e.message }, e.status || 500); }
  }

  // POST /api/print/occupation/:id
  const printOccMatch = path.match(/^\/api\/print\/occupation\/(\d+)$/);
  if (printOccMatch && req.method === "POST") {
    try { return json(printRoomReceipt(parseInt(printOccMatch[1]), user.id)); }
    catch (e) { return json({ error: e.message }, 500); }
  }

  // GET /api/print/preview/history/:id
  const prevHistMatch = path.match(/^\/api\/print\/preview\/history\/(\d+)$/);
  if (prevHistMatch && req.method === "GET") {
    try { 
      const occ = await import("../db.js").then(db => db.queryOne("SELECT history_snapshot_json FROM occupations WHERE id = ?", [parseInt(prevHistMatch[1])]));
      if (!occ || !occ.history_snapshot_json) return json({ error: "Histórico não encontrado" }, 404);
      return json({ text: formatHistoryReceipt(occ.history_snapshot_json) }); 
    } catch (e) { return json({ error: e.message }, e.status || 500); }
  }

  // POST /api/print/history/:id
  const printHistMatch = path.match(/^\/api\/print\/history\/(\d+)$/);
  if (printHistMatch && req.method === "POST") {
    try { 
      const occ = await import("../db.js").then(db => db.queryOne("SELECT history_snapshot_json FROM occupations WHERE id = ?", [parseInt(printHistMatch[1])]));
      if (!occ || !occ.history_snapshot_json) return json({ error: "Histórico não encontrado" }, 404);
      return json(printHistoryReceipt(occ.history_snapshot_json, parseInt(printHistMatch[1]), user.id)); 
    } catch (e) { return json({ error: e.message }, 500); }
  }

  // GET /api/print/preview/session/:id
  const prevSessMatch = path.match(/^\/api\/print\/preview\/session\/(\d+)$/);
  if (prevSessMatch && req.method === "GET") {
    try { return json({ text: formatCashClosingReceipt(parseInt(prevSessMatch[1])) }); }
    catch (e) { return json({ error: e.message }, e.status || 500); }
  }

  // POST /api/print/session/:id
  const printSessMatch = path.match(/^\/api\/print\/session\/(\d+)$/);
  if (printSessMatch && req.method === "POST") {
    try { return json(printCashClosing(parseInt(printSessMatch[1]), user.id)); }
    catch (e) { return json({ error: e.message }, 500); }
  }

  // POST /api/print/test
  if (path === "/api/print/test" && req.method === "POST") {
    return json(testPrinter(user.id));
  }

  // POST /api/print/detailed-report (preview or print)
  if (path === "/api/print/detailed-report" && req.method === "POST") {
    const b = await req.json();
    const isPreview = b.preview === true;
    if (isPreview) {
      return json({ text: formatDetailedReport(b.data) });
    } else {
      return json(printDetailedReport(b.data, user.id));
    }
  }

  return null;
}
