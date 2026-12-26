import React from "react";
import { Printer, X } from "lucide-react";

interface PrintModalProps {
  title: string;
  content: string | null;
  onClose: () => void;
  closeButtonText?: string;
}

export const PrintModal: React.FC<PrintModalProps> = ({
  title,
  content,
  onClose,
  closeButtonText = "Fechar",
}) => {
  if (!content) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-[#dde1e7] bg-white shadow-xl">
        <header className="flex items-center justify-between border-b border-[#dde1e7] px-5 py-3.5">
          <h3 className="text-sm font-bold text-[#1a1d23]">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-[#6b7280] hover:bg-[#f3f4f6] hover:text-[#1a1d23]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto bg-[#f0f2f5] p-4">
          <pre
            id="thermal-print-area"
            className="mx-auto w-[310px] rounded border border-[#dde1e7] bg-white p-3 font-mono text-[11.5px] leading-[1.2] text-black shadow-sm whitespace-pre-wrap"
          >
            {content}
          </pre>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-[#dde1e7] bg-white px-5 py-3.5">
          <button
            onClick={onClose}
            className="h-10 rounded-lg border border-[#dde1e7] bg-[#f3f4f6] px-4 text-xs font-semibold text-[#1a1d23] hover:bg-[#dde1e7]"
          >
            {closeButtonText}
          </button>
          <button
            onClick={() => window.print()}
            className="flex h-10 items-center gap-2 rounded-lg bg-[#2563eb] px-4 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
          >
            <Printer className="h-4 w-4" />
            Imprimir
          </button>
        </footer>
      </div>
    </div>
  );
};
