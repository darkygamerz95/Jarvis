import { ShieldAlert, Check, X } from "lucide-react";
import type { PendingConfirmation } from "../types/jarvis";

interface ConfirmationModalProps {
  pending: PendingConfirmation | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationModal({ pending, onConfirm, onCancel }: ConfirmationModalProps) {
  if (!pending) return null;

  const { parsed } = pending;
  const recipient = String(parsed.params.recipient || "");
  const body = String(parsed.params.body || "");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0a1329] border border-cyan-500/30 p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-title" className="font-display text-lg font-semibold text-white">
              Confirm Action
            </h3>
            <p className="mt-1 text-sm text-slate-300 leading-relaxed">
              {parsed.confirmationSummary || parsed.spokenResponse}
            </p>
          </div>
        </div>

        {(recipient || body) && (
          <div className="mt-4 rounded-xl bg-[#060c1d] border border-slate-800 p-4 space-y-2 text-sm">
            {recipient && (
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Recipient</span>
                <span className="font-medium text-cyan-200 truncate">{recipient}</span>
              </div>
            )}
            {body && (
              <div>
                <span className="text-slate-400 block mb-1">Message</span>
                <p className="text-slate-100 leading-relaxed">{body}</p>
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-700 text-sm font-medium text-slate-300 hover:bg-slate-800/70 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <X className="h-4 w-4" />
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" />
            Confirm & Execute
          </button>
        </div>
      </div>
    </div>
  );
}
