import React, { useEffect, useState, useCallback } from "react";
import {
  Copy,
  FileText,
  Globe,
  LogOut,
  Package,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  BedDouble,
} from "lucide-react";
import {
  apiFetch,
  formatBRL,
  formatDateTimeBr,
  todayBrIso,
} from "./api";
import { PrintModal } from "./PrintModal";
import { ReceptionView } from "./ReceptionView";
import { SyncStatusBadge } from "./SyncStatusBadge";
import { PWAInstallButton } from "./PWAInstallButton";

interface AdminViewProps {
  user: any;
  initialUnitId?: number;
  onLogout: () => void;
}

const MOTEL_NAMES: Record<number, string> = {
  1: "Unidade Exemplo 1",
  2: "Unidade Exemplo 2",
  3: "Unidade Exemplo 3",
};

export const AdminView: React.FC<AdminViewProps> = ({
  user,
  initialUnitId = 1,
  onLogout,
}) => {
  const isSuperAdmin =
    user?.username?.toLowerCase() === "admin-geral" ||
    user?.role === "superadmin" ||
    user?.is_super_admin === 1;

  const [selectedUnitId, setSelectedUnitId] = useState<number>(initialUnitId);
  const [activeTab, setActiveTab] = useState<
    "consolidated" | "multi_tools" | "clone_dev" | "rooms" | "products" | "staff" | "reports" | "reception"
  >("consolidated");

  const [consolidated, setConsolidated] = useState<any | null>(null);
  const [dateFrom, setDateFrom] = useState<string>(todayBrIso().slice(0, 7) + "-01");
  const [dateTo, setDateTo] = useState<string>(todayBrIso());

  const [units, setUnits] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [roomTypes, setRoomTypes] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [maidsList, setMaidsList] = useState<any[]>([]);
  const [detailedReport, setDetailedReport] = useState<any | null>(null);

  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: "ok" | "err" } | null>(null);
  const [printModal, setPrintModal] = useState<{ title: string; content: string } | null>(null);

  // Bulk & Clone State
  const [bulkUnits, setBulkUnits] = useState<number[]>([1, 2, 3]);
  const [bulkRoomTypeName, setBulkRoomTypeName] = useState("SUÍTE SIMPLES");
  const [bulkBasePrice, setBulkBasePrice] = useState("50");
  const [bulkOvernightPrice, setBulkOvernightPrice] = useState("120");
  const [bulkSurchargePrice, setBulkSurchargePrice] = useState("15");
  const [bulkGraceMins, setBulkGraceMins] = useState("12");

  const [bulkProdName, setBulkProdName] = useState("");
  const [bulkProdSalePrice, setBulkProdSalePrice] = useState("");
  const [bulkProdCostPrice, setBulkProdCostPrice] = useState("");
  const [bulkPercent, setBulkPercent] = useState("10");

  const [cloneSourceUnit, setCloneSourceUnit] = useState<number>(1);
  const [cloneTargetUnits, setCloneTargetUnits] = useState<number[]>([2, 3]);
  const [cloneModules, setCloneModules] = useState<string[]>([
    "products",
    "room_types",
    "rooms",
    "maids",
    "payment_methods",
  ]);
  const [cloneCopyStock, setCloneCopyStock] = useState(false);

  // Forms
  const [newRoomNumber, setNewRoomNumber] = useState("");
  const [newRoomTypeId, setNewRoomTypeId] = useState<string>("");
  const [prodSearch, setProdSearch] = useState("");
  const [newProdName, setNewProdName] = useState("");
  const [newProdCatId, setNewProdCatId] = useState<string>("");
  const [newProdPrice, setNewProdPrice] = useState("");
  const [newProdStock, setNewProdStock] = useState("20");

  const [newUserName, setNewUserName] = useState("");
  const [newUserLogin, setNewUserLogin] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserUnit, setNewUserUnit] = useState<string>("");
  const [newUserAdmin, setNewUserAdmin] = useState(false);
  const [editingUserPass, setEditingUserPass] = useState<Record<number, string>>({});

  const [newMaidName, setNewMaidName] = useState("");
  const [newMaidAllUnits, setNewMaidAllUnits] = useState(true);

  const notify = (msg: string, type: "ok" | "err" = "ok") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadConsolidated = useCallback(async () => {
    setLoading(true);
    try {
      const [consRes, unitsRes] = await Promise.all([
        apiFetch(`/api/admin/consolidated?from=${dateFrom}&to=${dateTo}`, {
          unitId: selectedUnitId,
        }),
        apiFetch("/api/units", { unitId: selectedUnitId }),
      ]);
      setConsolidated(consRes);
      setUnits(unitsRes || []);
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, selectedUnitId]);

  const loadUnitCatalog = useCallback(async () => {
    try {
      const [roomsRes, typesRes, prodsRes, catsRes] = await Promise.all([
        apiFetch("/api/rooms", { unitId: selectedUnitId }),
        apiFetch("/api/rooms/types", { unitId: selectedUnitId }),
        apiFetch("/api/products", { unitId: selectedUnitId }),
        apiFetch("/api/products/categories", { unitId: selectedUnitId }),
      ]);
      setRooms(roomsRes || []);
      setRoomTypes(typesRes || []);
      setProducts(prodsRes || []);
      setCategories(catsRes || []);
      if (typesRes?.length > 0 && !newRoomTypeId) setNewRoomTypeId(String(typesRes[0].id));
      if (catsRes?.length > 0 && !newProdCatId) setNewProdCatId(String(catsRes[0].id));
    } catch (e: any) {
      notify(e.message, "err");
    }
  }, [selectedUnitId, newRoomTypeId, newProdCatId]);

  const loadStaffAndUnits = useCallback(async () => {
    try {
      const [uRes, mRes, unRes] = await Promise.all([
        apiFetch("/api/users", { unitId: selectedUnitId }),
        apiFetch("/api/maids?all_units=true", { unitId: selectedUnitId }),
        apiFetch("/api/units", { unitId: selectedUnitId }),
      ]);
      setUsersList(uRes || []);
      setMaidsList(mRes || []);
      setUnits(unRes || []);
    } catch (e: any) {
      notify(e.message, "err");
    }
  }, [selectedUnitId]);

  const loadDetailedReport = useCallback(async () => {
    setLoading(true);
    try {
      const rep = await apiFetch(
        `/api/reports/detailed?from=${dateFrom}&to=${dateTo}`,
        { unitId: selectedUnitId }
      );
      setDetailedReport(rep);
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, selectedUnitId]);

  useEffect(() => {
    loadConsolidated();
    loadUnitCatalog();
  }, [loadConsolidated, loadUnitCatalog]);

  useEffect(() => {
    if (activeTab === "staff") loadStaffAndUnits();
    if (activeTab === "reports") loadDetailedReport();
  }, [activeTab, loadStaffAndUnits, loadDetailedReport]);

  if (activeTab === "reception") {
    return (
      <div>
        <div className="flex items-center justify-between bg-[#1a1d23] px-4 py-2 text-xs text-white">
          <span>Visualizando Recepção: {MOTEL_NAMES[selectedUnitId]}</span>
          <button
            onClick={() => setActiveTab("consolidated")}
            className="rounded bg-[#2563eb] px-3 py-1 font-semibold text-white"
          >
            Voltar ao Admin
          </button>
        </div>
        <ReceptionView
          unitId={selectedUnitId}
          unitTitle={MOTEL_NAMES[selectedUnitId]}
          user={user}
          onLogout={onLogout}
        />
      </div>
    );
  }

  const toggleBulkUnit = (id: number) => {
    setBulkUnits((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkRoomTypePrice = async () => {
    if (!bulkUnits.length) return notify("Selecione ao menos 1 motel", "err");
    try {
      await apiFetch("/api/admin/bulk-price", {
        method: "POST",
        body: JSON.stringify({
          target_type: "room_type",
          unit_ids: bulkUnits,
          name: bulkRoomTypeName,
          base_price: parseFloat(bulkBasePrice),
          overnight_price: parseFloat(bulkOvernightPrice),
          surcharge_price: parseFloat(bulkSurchargePrice),
          grace_minutes: parseInt(bulkGraceMins, 10),
        }),
      });
      notify("Tarifa atualizada");
      loadUnitCatalog();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const handleBulkProductPrice = async () => {
    if (!bulkProdName.trim() || !bulkUnits.length) return notify("Selecione o produto e unidades", "err");
    try {
      await apiFetch("/api/admin/bulk-price", {
        method: "POST",
        body: JSON.stringify({
          target_type: "product",
          unit_ids: bulkUnits,
          name: bulkProdName,
          sale_price: bulkProdSalePrice ? parseFloat(bulkProdSalePrice) : undefined,
          cost_price: bulkProdCostPrice ? parseFloat(bulkProdCostPrice) : undefined,
        }),
      });
      notify("Preço atualizado");
      loadUnitCatalog();
    } catch (e: any) {
      notify(e.message, "err");
    }
  };

  const handleCloneUnit = async () => {
    if (!cloneTargetUnits.length) return notify("Selecione o destino", "err");
    try {
      setLoading(true);
      await apiFetch("/api/admin/clone-unit", {
        method: "POST",
        body: JSON.stringify({
          source_unit_id: cloneSourceUnit,
          target_unit_ids: cloneTargetUnits,
          modules: cloneModules,
          copy_stock: cloneCopyStock,
        }),
      });
      notify("Dados clonados com sucesso");
      loadUnitCatalog();
      loadConsolidated();
    } catch (e: any) {
      notify(e.message, "err");
    } finally {
      setLoading(false);
    }
  };

  const navItems = [
    { id: "consolidated", label: "Visão Geral", icon: Globe },
    { id: "multi_tools", label: "Preços", icon: Sparkles },
    { id: "rooms", label: "Quartos", icon: BedDouble },
    { id: "products", label: "Produtos", icon: Package },
    { id: "staff", label: "Equipe", icon: Users },
    { id: "reports", label: "Relatórios", icon: FileText },
    ...(isSuperAdmin ? [{ id: "clone_dev", label: "Clonar (Dev)", icon: Copy }] : []),
  ];

  return (
    <div className="min-h-screen bg-[#f0f2f5] pb-20 text-[#1a1d23] sm:pb-6">
      {toast && (
        <div
          className={`fixed right-4 top-4 z-50 rounded-lg px-4 py-2.5 text-xs font-semibold text-white shadow-md ${
            toast.type === "err" ? "bg-[#dc2626]" : "bg-[#16a34a]"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Top Header (Mobile & Desktop) */}
      <header className="sticky top-0 z-30 border-b border-[#dde1e7] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold text-[#1a1d23]">
              {isSuperAdmin ? "Admin Dev" : "Admin"}
            </span>
            <div className="flex rounded-lg bg-[#f0f2f5] p-1">
              {[1, 2, 3].map((uId) => (
                <button
                  key={uId}
                  onClick={() => setSelectedUnitId(uId)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    selectedUnitId === uId
                      ? "bg-[#2563eb] text-white shadow-xs"
                      : "text-[#6b7280] hover:text-[#1a1d23]"
                  }`}
                >
                  {uId === 1 ? "Unidade 1" : uId === 2 ? "Unidade 2" : "Unidade 3"}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SyncStatusBadge />
            <PWAInstallButton unitName="Admin" />
            <button
              onClick={() => setActiveTab("reception")}
              className="h-9 rounded-lg border border-[#dde1e7] bg-[#f9fafb] px-3 text-xs font-semibold text-[#1a1d23] hover:bg-[#dde1e7]"
            >
              Ver Quartos
            </button>
            <button
              onClick={onLogout}
              aria-label="Sair"
              className="flex h-9 items-center gap-1 rounded-lg border border-[#dde1e7] bg-[#f9fafb] px-3 text-xs font-medium text-[#dc2626] hover:bg-[#fee2e2]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Desktop Navigation Bar */}
        <nav className="mx-auto hidden max-w-6xl gap-1 border-t border-[#dde1e7] px-4 py-1.5 sm:flex">
          {navItems.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                  activeTab === t.id
                    ? "bg-[#dbeafe] text-[#2563eb]"
                    : "text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1a1d23]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl p-4 space-y-5">
        {/* TAB 1: CONSOLIDATED OVERVIEW */}
        {activeTab === "consolidated" && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dde1e7] bg-white p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <button
                  onClick={loadConsolidated}
                  className="flex h-10 items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 text-xs font-semibold text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Atualizar
                </button>
              </div>

              {consolidated && (
                <div className="flex items-center gap-4 text-xs">
                  <span>
                    Hoje: <strong className="text-[#16a34a]">{formatBRL(consolidated.global.today_revenue)}</strong>
                  </span>
                  <span>
                    Período: <strong className="text-[#2563eb]">{formatBRL(consolidated.global.period_revenue)}</strong>
                  </span>
                </div>
              )}
            </div>

            {consolidated && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {consolidated.units.map((uData: any) => (
                  <div
                    key={uData.unit.id}
                    className={`rounded-xl border bg-white p-4 shadow-xs ${
                      selectedUnitId === uData.unit.id ? "border-[#2563eb]" : "border-[#dde1e7]"
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-[#dde1e7] pb-3">
                      <h3 className="font-bold text-[#1a1d23]">{uData.unit.name}</h3>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          uData.open_session
                            ? "bg-[#dcfce7] text-[#16a34a]"
                            : "bg-[#f3f4f6] text-[#6b7280]"
                        }`}
                      >
                        {uData.open_session
                          ? `Turno: ${uData.open_session.operator_name}`
                          : "Caixa Fechado"}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-[#f9fafb] p-2.5">
                        <span className="text-[#6b7280]">Período</span>
                        <p className="mt-0.5 text-base font-bold text-[#16a34a]">
                          {formatBRL(uData.period_revenue)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#f9fafb] p-2.5">
                        <span className="text-[#6b7280]">Hoje</span>
                        <p className="mt-0.5 text-base font-bold text-[#1a1d23]">
                          {formatBRL(uData.today_revenue)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1 text-xs text-[#6b7280]">
                      <div className="flex justify-between">
                        <span>Hospedagens ({uData.finished_occupations})</span>
                        <strong className="text-[#1a1d23]">{formatBRL(uData.lodging_revenue)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Consumo ({uData.products_qty})</span>
                        <strong className="text-[#1a1d23]">{formatBRL(uData.products_revenue)}</strong>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span>Quartos</span>
                        <span>
                          <strong className="text-[#dc2626]">{uData.rooms.occupied} ocup</strong> /{" "}
                          <strong className="text-[#16a34a]">{uData.rooms.available} liv</strong>
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 flex gap-2">
                      <button
                        onClick={() => {
                          setSelectedUnitId(uData.unit.id);
                          setActiveTab("reports");
                        }}
                        className="h-9 flex-1 rounded-lg border border-[#dde1e7] bg-[#f9fafb] text-xs font-semibold text-[#1a1d23]"
                      >
                        Relatório
                      </button>
                      <button
                        onClick={() => {
                          setSelectedUnitId(uData.unit.id);
                          setActiveTab("reception");
                        }}
                        className="h-9 flex-1 rounded-lg bg-[#2563eb] text-xs font-semibold text-white"
                      >
                        Quartos
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: BULK PRICE (Visible to Admins) */}
        {activeTab === "multi_tools" && (
          <div className="mx-auto max-w-2xl space-y-4 rounded-xl border border-[#dde1e7] bg-white p-5">
            <h2 className="text-base font-bold text-[#1a1d23]">Alterar Preços em Massa</h2>

            <div className="flex flex-wrap gap-2">
              {[1, 2, 3].map((id) => (
                <label
                  key={id}
                  className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold ${
                    bulkUnits.includes(id)
                      ? "border-[#2563eb] bg-[#dbeafe] text-[#2563eb]"
                      : "border-[#dde1e7] bg-[#f9fafb] text-[#6b7280]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={bulkUnits.includes(id)}
                    onChange={() => toggleBulkUnit(id)}
                  />
                  {MOTEL_NAMES[id]}
                </label>
              ))}
            </div>

            <div className="space-y-3 border-t border-[#dde1e7] pt-4">
              <h3 className="text-xs font-bold uppercase text-[#6b7280]">Tarifa de Suíte</h3>
              <select
                value={bulkRoomTypeName}
                onChange={(e) => setBulkRoomTypeName(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#dde1e7] px-3 text-xs font-semibold"
              >
                {roomTypes.map((rt) => (
                  <option key={rt.id} value={rt.name}>
                    {rt.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <label className="text-[11px] text-[#6b7280]">1ª Hora</label>
                  <input
                    type="number"
                    value={bulkBasePrice}
                    onChange={(e) => setBulkBasePrice(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#dde1e7] px-2.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6b7280]">Pernoite</label>
                  <input
                    type="number"
                    value={bulkOvernightPrice}
                    onChange={(e) => setBulkOvernightPrice(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#dde1e7] px-2.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6b7280]">Adicional</label>
                  <input
                    type="number"
                    value={bulkSurchargePrice}
                    onChange={(e) => setBulkSurchargePrice(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#dde1e7] px-2.5 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-[#6b7280]">Tolerância</label>
                  <input
                    type="number"
                    value={bulkGraceMins}
                    onChange={(e) => setBulkGraceMins(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#dde1e7] px-2.5 text-xs font-bold"
                  />
                </div>
              </div>
              <button
                onClick={handleBulkRoomTypePrice}
                className="h-10 w-full rounded-lg bg-[#2563eb] text-xs font-semibold text-white"
              >
                Atualizar Suíte nas Unidades Selecionadas
              </button>
            </div>

            <div className="space-y-3 border-t border-[#dde1e7] pt-4">
              <h3 className="text-xs font-bold uppercase text-[#6b7280]">Preço de Produto</h3>
              <select
                value={bulkProdName}
                onChange={(e) => {
                  setBulkProdName(e.target.value);
                  const found = products.find((p) => p.name === e.target.value);
                  if (found) {
                    setBulkProdSalePrice(String(found.sale_price));
                    setBulkProdCostPrice(String(found.cost_price));
                  }
                }}
                className="h-10 w-full rounded-lg border border-[#dde1e7] px-3 text-xs font-semibold"
              >
                <option value="">Selecione um produto...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name} ({formatBRL(p.sale_price)})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.50"
                  placeholder="Venda (R$)"
                  value={bulkProdSalePrice}
                  onChange={(e) => setBulkProdSalePrice(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-3 text-xs font-bold"
                />
                <input
                  type="number"
                  step="0.50"
                  placeholder="Custo (R$)"
                  value={bulkProdCostPrice}
                  onChange={(e) => setBulkProdCostPrice(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-3 text-xs"
                />
              </div>
              <button
                onClick={handleBulkProductPrice}
                className="h-10 w-full rounded-lg bg-[#16a34a] text-xs font-semibold text-white"
              >
                Atualizar Produto nas Unidades Selecionadas
              </button>
            </div>
          </div>
        )}

        {/* TAB DEV: CLONE DATABASE (Exclusivo Administrador geral) */}
        {activeTab === "clone_dev" && isSuperAdmin && (
          <div className="mx-auto max-w-xl space-y-4 rounded-xl border border-[#dde1e7] bg-white p-5">
            <div>
              <h2 className="text-base font-bold text-[#1a1d23]">
                Duplicar / Clonar Cadastros entre Unidades
              </h2>
              <p className="text-xs text-[#6b7280]">
                Ferramenta exclusiva do Admin Supremo (Dev).
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#6b7280]">Unidade de Origem</label>
              <select
                value={cloneSourceUnit}
                onChange={(e) => {
                  const src = Number(e.target.value);
                  setCloneSourceUnit(src);
                  setCloneTargetUnits([1, 2, 3].filter((x) => x !== src));
                }}
                className="h-10 w-full rounded-lg border border-[#dde1e7] px-3 text-xs font-semibold"
              >
                <option value={1}>Unidade Exemplo 1</option>
                <option value={2}>Unidade Exemplo 2</option>
                <option value={3}>Unidade Exemplo 3</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#6b7280]">Unidades de Destino</label>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3]
                  .filter((id) => id !== cloneSourceUnit)
                  .map((id) => (
                    <label
                      key={id}
                      className={`flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold ${
                        cloneTargetUnits.includes(id)
                          ? "border-[#2563eb] bg-[#dbeafe] text-[#2563eb]"
                          : "border-[#dde1e7] bg-[#f9fafb] text-[#6b7280]"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={cloneTargetUnits.includes(id)}
                        onChange={() =>
                          setCloneTargetUnits((prev) =>
                            prev.includes(id)
                              ? prev.filter((x) => x !== id)
                              : [...prev, id]
                          )
                        }
                      />
                      {MOTEL_NAMES[id]}
                    </label>
                  ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-[#dde1e7] pt-3 text-xs">
              {[
                { id: "products", label: "Produtos e Categorias" },
                { id: "room_types", label: "Tipos de Quarto e Tarifas" },
                { id: "rooms", label: "Mapa de Quartos" },
                { id: "maids", label: "Camareiras" },
                { id: "payment_methods", label: "Formas de Pagamento" },
              ].map((m) => (
                <label key={m.id} className="flex items-center gap-2 py-1">
                  <input
                    type="checkbox"
                    checked={cloneModules.includes(m.id)}
                    onChange={() =>
                      setCloneModules((prev) =>
                        prev.includes(m.id)
                          ? prev.filter((x) => x !== m.id)
                          : [...prev, m.id]
                      )
                    }
                  />
                  {m.label}
                </label>
              ))}
            </div>

            <button
              disabled={loading}
              onClick={handleCloneUnit}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#2563eb] text-xs font-semibold text-white"
            >
              <Copy className="h-4 w-4" />
              Clonar Cadastros Agora
            </button>
          </div>
        )}

        {/* TAB 3: ROOMS & TARIFFS */}
        {activeTab === "rooms" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#dde1e7] bg-white p-4">
              <h2 className="mb-3 text-sm font-bold text-[#1a1d23]">
                Tarifas — {MOTEL_NAMES[selectedUnitId]}
              </h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {roomTypes.map((rt, idx) => (
                  <div key={rt.id} className="space-y-2 rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3">
                    <div className="font-bold text-xs text-[#1a1d23]">{rt.name}</div>
                    <div className="grid grid-cols-4 gap-2 text-xs">
                      <div>
                        <span className="text-[11px] text-[#6b7280]">1ª Hora</span>
                        <input
                          type="number"
                          value={rt.base_price}
                          onChange={(e) => {
                            const next = [...roomTypes];
                            next[idx].base_price = parseFloat(e.target.value) || 0;
                            setRoomTypes(next);
                          }}
                          className="h-9 w-full rounded border border-[#dde1e7] bg-white px-2 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[11px] text-[#6b7280]">Pernoite</span>
                        <input
                          type="number"
                          value={rt.overnight_price}
                          onChange={(e) => {
                            const next = [...roomTypes];
                            next[idx].overnight_price = parseFloat(e.target.value) || 0;
                            setRoomTypes(next);
                          }}
                          className="h-9 w-full rounded border border-[#dde1e7] bg-white px-2 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[11px] text-[#6b7280]">Adicional</span>
                        <input
                          type="number"
                          value={rt.surcharge_price}
                          onChange={(e) => {
                            const next = [...roomTypes];
                            next[idx].surcharge_price = parseFloat(e.target.value) || 0;
                            setRoomTypes(next);
                          }}
                          className="h-9 w-full rounded border border-[#dde1e7] bg-white px-2 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[11px] text-[#6b7280]">Tolerância</span>
                        <input
                          type="number"
                          value={rt.grace_minutes}
                          onChange={(e) => {
                            const next = [...roomTypes];
                            next[idx].grace_minutes = parseInt(e.target.value, 10) || 0;
                            setRoomTypes(next);
                          }}
                          className="h-9 w-full rounded border border-[#dde1e7] bg-white px-2 font-bold"
                        />
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/rooms/types/${rt.id}`, {
                          method: "PUT",
                          unitId: selectedUnitId,
                          body: JSON.stringify(rt),
                        });
                        notify("Tarifa salva");
                        loadUnitCatalog();
                      }}
                      className="h-9 w-full rounded-lg bg-[#2563eb] text-xs font-semibold text-white"
                    >
                      Salvar
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#dde1e7] bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1a1d23]">
                  Quartos ({rooms.length})
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Nº Quarto"
                    value={newRoomNumber}
                    onChange={(e) => setNewRoomNumber(e.target.value)}
                    className="h-9 w-28 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                  />
                  <select
                    value={newRoomTypeId}
                    onChange={(e) => setNewRoomTypeId(e.target.value)}
                    className="h-9 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                  >
                    {roomTypes.map((rt) => (
                      <option key={rt.id} value={rt.id}>
                        {rt.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={async () => {
                      if (!newRoomNumber.trim()) return;
                      await apiFetch("/api/rooms", {
                        method: "POST",
                        unitId: selectedUnitId,
                        body: JSON.stringify({
                          number: newRoomNumber.trim(),
                          room_type_id: Number(newRoomTypeId),
                        }),
                      });
                      setNewRoomNumber("");
                      loadUnitCatalog();
                    }}
                    className="h-9 rounded-lg bg-[#16a34a] px-3 text-xs font-semibold text-white"
                  >
                    Adicionar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {rooms.map((r) => (
                  <div key={r.id} className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-2.5 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>{r.number}</span>
                      <span className={r.status === "occupied" ? "text-[#dc2626]" : "text-[#16a34a]"}>
                        {r.status === "occupied" ? "Ocup" : "Livre"}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-[#6b7280]">{r.type_name}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: PRODUCTS & STOCK */}
        {activeTab === "products" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#dde1e7] bg-white p-3.5 sm:grid-cols-5">
              <input
                type="text"
                placeholder="Novo produto..."
                value={newProdName}
                onChange={(e) => setNewProdName(e.target.value)}
                className="col-span-2 h-10 rounded-lg border border-[#dde1e7] px-3 text-xs"
              />
              <input
                type="number"
                step="0.50"
                placeholder="Preço (R$)"
                value={newProdPrice}
                onChange={(e) => setNewProdPrice(e.target.value)}
                className="h-10 rounded-lg border border-[#dde1e7] px-3 text-xs"
              />
              <input
                type="number"
                placeholder="Estoque"
                value={newProdStock}
                onChange={(e) => setNewProdStock(e.target.value)}
                className="h-10 rounded-lg border border-[#dde1e7] px-3 text-xs"
              />
              <button
                onClick={async () => {
                  if (!newProdName.trim()) return;
                  await apiFetch("/api/products", {
                    method: "POST",
                    unitId: selectedUnitId,
                    body: JSON.stringify({
                      name: newProdName.trim().toUpperCase(),
                      category_id: newProdCatId ? Number(newProdCatId) : null,
                      sale_price: parseFloat(newProdPrice) || 0,
                      stock_qty: parseFloat(newProdStock) || 0,
                    }),
                  });
                  setNewProdName("");
                  setNewProdPrice("");
                  notify("Produto adicionado");
                  loadUnitCatalog();
                }}
                className="col-span-2 h-10 rounded-lg bg-[#16a34a] text-xs font-semibold text-white sm:col-span-1"
              >
                Cadastrar
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#dde1e7] bg-white">
              <div className="border-b border-[#dde1e7] p-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#6b7280]" />
                  <input
                    type="text"
                    placeholder="Buscar produto..."
                    value={prodSearch}
                    onChange={(e) => setProdSearch(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#dde1e7] pl-9 pr-3 text-xs"
                  />
                </div>
              </div>

              <div className="max-h-[480px] divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                {products
                  .filter(
                    (p) =>
                      !prodSearch.trim() ||
                      p.name.toLowerCase().includes(prodSearch.toLowerCase())
                  )
                  .map((p) => (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="min-w-[140px] flex-1 font-medium text-[#1a1d23]">
                        {p.name}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.50"
                          value={p.sale_price}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setProducts((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, sale_price: val } : x))
                            );
                          }}
                          className="h-9 w-20 rounded border border-[#dde1e7] px-2 font-bold text-[#16a34a]"
                        />
                        <input
                          type="number"
                          value={p.stock_qty}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setProducts((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, stock_qty: val } : x))
                            );
                          }}
                          className="h-9 w-16 rounded border border-[#dde1e7] px-2"
                        />
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/products/${p.id}`, {
                              method: "PUT",
                              unitId: selectedUnitId,
                              body: JSON.stringify(p),
                            });
                            notify("Salvo");
                          }}
                          className="h-9 rounded-lg bg-[#2563eb] px-3 font-semibold text-white"
                        >
                          Salvar
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: STAFF (USERS & MAIDS) */}
        {activeTab === "staff" && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-[#dde1e7] bg-white p-4">
              <h2 className="text-sm font-bold text-[#1a1d23]">Usuários</h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Nome"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <input
                  type="text"
                  placeholder="Login"
                  value={newUserLogin}
                  onChange={(e) => setNewUserLogin(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <input
                  type="text"
                  placeholder="Senha"
                  value={newUserPass}
                  onChange={(e) => setNewUserPass(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <select
                  value={newUserUnit}
                  onChange={(e) => setNewUserUnit(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                >
                  <option value="">Todos os Motéis</option>
                  <option value="1">Unidade 1</option>
                  <option value="2">Unidade 2</option>
                  <option value="3">Unidade 3</option>
                </select>
              </div>
              <button
                onClick={async () => {
                  if (!newUserName.trim() || !newUserLogin.trim()) return;
                  await apiFetch("/api/users", {
                    method: "POST",
                    body: JSON.stringify({
                      name: newUserName.trim(),
                      username: newUserLogin.trim(),
                      password: newUserPass,
                      unit_id: newUserUnit ? Number(newUserUnit) : null,
                      is_admin: newUserAdmin ? 1 : 0,
                    }),
                  });
                  setNewUserName("");
                  setNewUserLogin("");
                  notify("Usuário criado");
                  loadStaffAndUnits();
                }}
                className="h-10 w-full rounded-lg bg-[#16a34a] text-xs font-semibold text-white"
              >
                Adicionar Usuário
              </button>

              <div className="divide-y divide-[#dde1e7] pt-2 text-xs">
                {usersList.map((u, idx) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="font-bold">{u.username}</span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={u.unit_id || ""}
                        onChange={(e) => {
                          const next = [...usersList];
                          next[idx].unit_id = e.target.value ? Number(e.target.value) : null;
                          setUsersList(next);
                        }}
                        className="h-8 rounded border border-[#dde1e7] px-2"
                      >
                        <option value="">Todos</option>
                        <option value="1">Unidade 1</option>
                        <option value="2">Unidade 2</option>
                        <option value="3">Unidade 3</option>
                      </select>
                      <input
                        type="password"
                        placeholder="Nova senha"
                        value={editingUserPass[u.id] || ""}
                        onChange={(e) =>
                          setEditingUserPass((prev) => ({ ...prev, [u.id]: e.target.value }))
                        }
                        className="h-8 w-24 rounded border border-[#dde1e7] px-2"
                      />
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/users/${u.id}`, {
                            method: "PUT",
                            body: JSON.stringify({
                              ...u,
                              password: editingUserPass[u.id] || undefined,
                            }),
                          });
                          setEditingUserPass((prev) => ({ ...prev, [u.id]: "" }));
                          notify("Atualizado");
                        }}
                        className="h-8 rounded bg-[#2563eb] px-2.5 font-semibold text-white"
                      >
                        Salvar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-[#dde1e7] bg-white p-4">
              <h2 className="text-sm font-bold text-[#1a1d23]">Camareiras</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nome da camareira..."
                  value={newMaidName}
                  onChange={(e) => setNewMaidName(e.target.value)}
                  className="h-10 flex-1 rounded-lg border border-[#dde1e7] px-3 text-xs"
                />
                <button
                  onClick={async () => {
                    if (!newMaidName.trim()) return;
                    await apiFetch("/api/maids", {
                      method: "POST",
                      unitId: selectedUnitId,
                      body: JSON.stringify({
                        name: newMaidName.trim(),
                        unit_id: selectedUnitId,
                        all_units: newMaidAllUnits,
                      }),
                    });
                    setNewMaidName("");
                    notify("Camareira adicionada");
                    loadStaffAndUnits();
                  }}
                  className="h-10 rounded-lg bg-[#16a34a] px-4 text-xs font-semibold text-white"
                >
                  Adicionar
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#6b7280]">
                <input
                  type="checkbox"
                  checked={newMaidAllUnits}
                  onChange={(e) => setNewMaidAllUnits(e.target.checked)}
                />
                Cadastrar nos 3 motéis
              </label>

              <div className="max-h-72 divide-y divide-[#dde1e7] overflow-y-auto pt-2 text-xs">
                {maidsList
                  .filter((m) => m.active === 1)
                  .map((m) => (
                    <div key={m.id} className="flex items-center justify-between py-2">
                      <span>
                        <strong>{m.name}</strong> ({MOTEL_NAMES[m.unit_id] || `U${m.unit_id}`})
                      </span>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/maids/${m.id}`, { method: "DELETE" });
                          loadStaffAndUnits();
                        }}
                        className="text-[#dc2626]"
                      >
                        Remover
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: DETAILED REPORT & PRINT */}
        {activeTab === "reports" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dde1e7] bg-white p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="h-10 rounded-lg border border-[#dde1e7] px-2.5 text-xs"
                />
                <button
                  onClick={loadDetailedReport}
                  className="h-10 rounded-lg bg-[#2563eb] px-3.5 text-xs font-semibold text-white"
                >
                  Filtrar
                </button>
              </div>

              {detailedReport?.receipt_text && (
                <button
                  onClick={() =>
                    setPrintModal({
                      title: `Relatório — ${MOTEL_NAMES[selectedUnitId]}`,
                      content: detailedReport.receipt_text,
                    })
                  }
                  className="flex h-10 items-center gap-1.5 rounded-lg bg-[#16a34a] px-4 text-xs font-semibold text-white"
                >
                  <Printer className="h-4 w-4" />
                  Imprimir Relatório
                </button>
              )}
            </div>

            {detailedReport && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-[#dde1e7] bg-white p-4">
                  <h3 className="mb-2 text-xs font-bold uppercase text-[#6b7280]">
                    Turnos ({detailedReport.sessions?.length || 0})
                  </h3>
                  <div className="max-h-80 divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                    {(detailedReport.sessions || []).map((s: any) => (
                      <div key={s.id} className="flex justify-between py-2">
                        <div>
                          <strong>#{s.id}</strong> {s.username} / {s.maid_name || "-"}
                          <div className="text-[11px] text-[#6b7280]">
                            {formatDateTimeBr(s.opened_at)} →{" "}
                            {s.closed_at ? formatDateTimeBr(s.closed_at) : "Aberto"}
                          </div>
                        </div>
                        <div className="text-right font-bold text-[#16a34a]">
                          {formatBRL(s.closing_amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#dde1e7] bg-white p-4">
                  <h3 className="mb-2 text-xs font-bold uppercase text-[#6b7280]">
                    Ocupações ({detailedReport.occupations?.length || 0})
                  </h3>
                  <div className="max-h-80 divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                    {(detailedReport.occupations || []).map((o: any) => (
                      <div key={o.id} className="flex justify-between py-2">
                        <span>
                          <strong>Qto {o.room_number}</strong> ({formatDateTimeBr(o.started_at)})
                        </span>
                        <strong className="text-[#16a34a]">
                          {formatBRL(o.total_amount_snapshot)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Ergonomic Navigation Bar (One-Handed Reach) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex border-t border-[#dde1e7] bg-white sm:hidden">
        {navItems.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                activeTab === t.id ? "text-[#2563eb]" : "text-[#6b7280]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label.split(" ")[0]}</span>
            </button>
          );
        })}
      </nav>

      {printModal && (
        <PrintModal
          title={printModal.title}
          content={printModal.content}
          onClose={() => setPrintModal(null)}
        />
      )}
    </div>
  );
};
