import React, { useEffect, useState } from "react";
import {
  apiFetch,
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  setStoredAuth,
} from "./api";
import { ReceptionView } from "./ReceptionView";
import { AdminView } from "./AdminView";
import { PWAInstallButton } from "./PWAInstallButton";
import { PrintModal } from "./PrintModal";

export const MOTEL_UNITS: Record<number, { id: number; name: string }> = {
  1: { id: 1, name: "Unidade Exemplo 1" },
  2: { id: 2, name: "Unidade Exemplo 2" },
  3: { id: 3, name: "Unidade Exemplo 3" },
};

function detectUnitId(): number {
  const host = window.location.hostname.toLowerCase();
  const p = window.location.pathname.toLowerCase();

  if (p.startsWith("/unidade2") || p.startsWith("/u2")) return 2;
  if (p.startsWith("/unidade3") || p.startsWith("/u3")) return 3;
  if (p.startsWith("/unidade1") || p.startsWith("/u1")) return 1;

  if (host.startsWith("unidade2")) return 2;
  if (host.startsWith("unidade3")) return 3;
  return 1;
}

export const App: React.FC = () => {
  const [unitId] = useState<number>(detectUnitId());
  const isAdminPath = window.location.pathname.toLowerCase().startsWith("/admin");
  const [user, setUser] = useState<any | null>(getStoredUser());
  const [unitName, setUnitName] = useState<string>(MOTEL_UNITS[unitId]?.name || "Unidade Exemplo 1");

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  useEffect(() => {
    document.title = isAdminPath ? `Admin — ${unitName}` : unitName;
    const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement;
    if (manifestLink) {
      manifestLink.href = isAdminPath
        ? "/manifest.webmanifest?screen=admin"
        : `/manifest.webmanifest?unit=${unitId}`;
    }

    apiFetch("/api/units/public")
      .then((list: any[]) => {
        const found = (list || []).find((u) => u.id === unitId);
        if (found?.name) {
          setUnitName(found.name);
          document.title = isAdminPath ? `Admin — ${found.name}` : found.name;
        }
      })
      .catch(() => {});
  }, [unitId, unitName, isAdminPath]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiFetch("/api/auth/me", { unitId })
      .then((res) => {
        if (res?.user) setUser(res.user);
      })
      .catch(() => {
        clearStoredAuth();
        setUser(null);
      });
  }, [unitId]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setLoggingIn(true);
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username,
          password,
          unit_id: unitId,
        }),
      });
      setStoredAuth(res.token, res.user, unitId);
      setUser(res.user);
    } catch (err: any) {
      setLoginError(err.message || "Usuário ou senha inválidos");
    } finally {
      setLoggingIn(false);
    }
  };

  const [cashClosedReceipt, setCashClosedReceipt] = useState<{ title: string; content: string } | null>(null);

  const handleLogout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {}
    clearStoredAuth();
    setUser(null);
    setPassword("");
  };

  const handleCashSessionClosed = (receiptText: string, sessionId?: number | string) => {
    // 1. Limpeza imediata de autenticação no localStorage e memória
    clearStoredAuth();
    setUser(null);
    setPassword("");
    // 2. Apresenta o comprovante térmico de encerramento de turno sobre a tela de login
    if (receiptText) {
      setCashClosedReceipt({
        title: `Fechamento de Caixa #${sessionId || ""}`,
        content: receiptText,
      });
    }
  };

  if (user) {
    if (user.is_admin === 1) {
      return <AdminView user={user} initialUnitId={unitId} onLogout={handleLogout} />;
    }
    if (!isAdminPath) {
      return (
        <ReceptionView
          unitId={unitId}
          unitTitle={unitName}
          user={user}
          onLogout={handleLogout}
          onCashSessionClosed={handleCashSessionClosed}
        />
      );
    }
  }

  return (
    <>
      <main className="flex min-h-screen items-center justify-center bg-[#f0f2f5] p-4">
      <form
        onSubmit={handleLogin}
        className="w-full max-w-[360px] rounded-xl border border-[#dde1e7] bg-white p-7 shadow-sm"
      >
        <h1 className="mb-6 text-center text-xl font-bold text-[#1a1d23]">
          {isAdminPath ? "Administração" : unitName}
        </h1>

        {loginError && (
          <p className="mb-4 rounded-lg bg-[#fee2e2] px-3 py-2 text-center text-xs font-medium text-[#dc2626]">
            {loginError}
          </p>
        )}

        <div className="mb-4">
          <label htmlFor="username" className="mb-1.5 block text-xs font-medium text-[#1a1d23]">
            Usuário / Operador
          </label>
          <input
            id="username"
            type="text"
            required
            autoFocus
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#dde1e7] bg-white px-3 text-sm text-[#1a1d23] outline-none transition focus:border-[#2563eb] focus:ring-2 focus:ring-[#dbeafe]"
          />
        </div>

        <div className="mb-6">
          <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-[#1a1d23]">
            Senha
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#dde1e7] bg-white px-3 text-sm text-[#1a1d23] outline-none transition focus:border-[#2563eb] focus:ring-2 focus:ring-[#dbeafe]"
          />
        </div>

        <button
          type="submit"
          disabled={loggingIn}
          className="h-11 w-full rounded-lg bg-[#2563eb] text-sm font-semibold text-white transition hover:bg-[#1d4ed8] disabled:opacity-50"
        >
          {loggingIn ? "Entrando..." : "Entrar"}
        </button>

        <div className="mt-4 pt-4 border-t border-[#dde1e7]">
          <PWAInstallButton variant="login" unitName={isAdminPath ? "Admin" : unitName} />
        </div>
      </form>
    </main>
    {cashClosedReceipt && (
      <PrintModal
        title={cashClosedReceipt.title}
        content={cashClosedReceipt.content}
        closeButtonText="Concluir e Ir para Login"
        onClose={() => setCashClosedReceipt(null)}
      />
    )}
    </>
  );
};
