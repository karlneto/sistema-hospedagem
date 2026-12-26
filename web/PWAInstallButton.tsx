import React, { useEffect, useState } from "react";
import { Download, Monitor, Smartphone, Check, X, Info } from "lucide-react";

interface PWAInstallButtonProps {
  className?: string;
  variant?: "topbar" | "login" | "minimal";
  unitName?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = "",
  variant = "topbar",
  unitName,
}) => {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    // Verifica se já está rodando em modo aplicativo independente
    const isStandaloneMode =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true ||
      document.referrer.includes("android-app://");

    setIsStandalone(isStandaloneMode);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === "accepted") {
          setIsInstalled(true);
        }
        setDeferredPrompt(null);
      } catch (err) {
        console.warn("[PWA] Erro ao disparar prompt de instalação:", err);
      }
    } else {
      // Se o navegador ainda não disparou o evento nativo ou for iOS/Safari
      setShowHelpModal(true);
    }
  };

  // Se já estiver rodando instalado em tela cheia como PWA, não precisa exibir o botão
  if (isStandalone) {
    return null;
  }

  const appTitle = unitName ? `App ${unitName}` : "Instalar App";

  return (
    <>
      {variant === "login" ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border border-[#2563eb] bg-[#eff6ff] px-4 py-2.5 text-xs font-bold text-[#2563eb] transition hover:bg-[#dbeafe] ${className}`}
        >
          <Download className="h-4 w-4 text-[#2563eb]" />
          <span>Instalar Aplicativo no Computador / Celular</span>
        </button>
      ) : variant === "minimal" ? (
        <button
          type="button"
          onClick={handleInstallClick}
          title="Instalar este sistema como aplicativo no computador ou celular"
          className={`flex items-center gap-1.5 rounded-lg border border-[#dde1e7] bg-[#f9fafb] px-2.5 py-1 text-xs font-semibold text-[#1a1d23] hover:bg-[#dde1e7] ${className}`}
        >
          <Download className="h-3.5 w-3.5 text-[#2563eb]" />
          <span className="hidden sm:inline">Instalar</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          title="Instalar como aplicativo no computador ou celular para funcionar offline"
          className={`flex items-center gap-1.5 rounded-lg border border-[#2563eb] bg-[#eff6ff] px-2.5 py-1 text-xs font-bold text-[#2563eb] shadow-2xs transition hover:bg-[#dbeafe] ${className}`}
        >
          <Download className="h-3.5 w-3.5 text-[#2563eb]" />
          <span className="hidden sm:inline">{appTitle}</span>
          <span className="sm:hidden">Instalar</span>
        </button>
      )}

      {/* MODAL INFORMATIVO: CASO O NAVEGADOR EXIJA ATIVAÇÃO MANUAL */}
      {showHelpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#dde1e7] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#dde1e7] pb-3">
              <div className="flex items-center gap-2">
                <Download className="h-5 w-5 text-[#2563eb]" />
                <h3 className="text-base font-bold text-[#1a1d23]">Como Instalar o Aplicativo</h3>
              </div>
              <button
                onClick={() => setShowHelpModal(false)}
                className="rounded-lg p-1 text-[#6b7280] hover:bg-[#f3f4f6]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs leading-relaxed text-[#4b5563]">
              <p className="font-medium text-[#1a1d23]">
                O sistema é um <strong>Aplicativo PWA com funcionamento Offline</strong>. Para instalar diretamente no seu dispositivo:
              </p>

              <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3">
                <div className="flex items-center gap-2 font-bold text-[#1a1d23] mb-1">
                  <Monitor className="h-4 w-4 text-[#2563eb]" />
                  <span>No Computador (Google Chrome / Microsoft Edge):</span>
                </div>
                <p>
                  Olhe na <strong>barra de endereços</strong> lá em cima (onde fica a URL do site). Clique no ícone de <strong>computador com seta para baixo</strong> ou no menu de 3 pontinhos do navegador e escolha <strong>"Instalar Sistema de Hospedagem"</strong>.
                </p>
              </div>

              <div className="rounded-lg border border-[#dde1e7] bg-[#f9fafb] p-3">
                <div className="flex items-center gap-2 font-bold text-[#1a1d23] mb-1">
                  <Smartphone className="h-4 w-4 text-[#16a34a]" />
                  <span>No Celular / Tablet (Android ou iPhone):</span>
                </div>
                <p>
                  <strong>No Android (Chrome):</strong> Toque no menu de 3 pontinhos e selecione <strong>"Instalar aplicativo"</strong> ou <strong>"Adicionar à tela inicial"</strong>.
                </p>
                <p className="mt-1">
                  <strong>No iPhone (Safari):</strong> Toque no botão de <strong>Compartilhar</strong> (quadrado com seta para cima) e escolha <strong>"Adicionar à Tela de Início"</strong>.
                </p>
              </div>

              <div className="rounded-lg bg-[#eff6ff] p-3 text-[#1e40af]">
                <div className="flex items-center gap-1.5 font-bold mb-1">
                  <Info className="h-4 w-4" />
                  <span>Vantagem do App Instalado:</span>
                </div>
                <p>
                  Abre como um programa nativo na tela inteira sem as abas do navegador e continua funcionando e salvando as ocupações mesmo se a internet cair!
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                onClick={() => setShowHelpModal(false)}
                className="h-9 rounded-lg bg-[#2563eb] px-4 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
              >
                Entendi, Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
