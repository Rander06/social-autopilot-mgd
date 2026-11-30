"use client";

import { useEffect, useState } from "react";

export interface DoubleConfirmRequest {
  title: string;
  itemName?: string;
  description: string;
  confirmCheckboxLabel?: string;
  confirmButtonLabel?: string;
  onConfirm: () => Promise<void> | void;
}

export function DoubleConfirmDeleteModal({
  request,
  onClose,
}: {
  request: DoubleConfirmRequest | null;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setChecked(false);
    setSubmitting(false);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, submitting, onClose]);

  if (!request) return null;

  async function handleConfirm() {
    if (!request || !checked || submitting) return;
    setSubmitting(true);
    try {
      await request.onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-rose-100 bg-rose-50/80 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-base text-rose-700">
              ⚠️
            </span>
            <div className="min-w-0 flex-1">
              <span className="inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
                Dupla Confirmação Obrigatória
              </span>
              <h3 className="mt-1 text-sm font-extrabold text-slate-900">
                {request.title}
              </h3>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-5 text-xs leading-relaxed text-slate-700">
          {request.itemName && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Item selecionado
              </p>
              <p className="mt-0.5 break-words font-extrabold text-slate-900">
                {request.itemName}
              </p>
            </div>
          )}

          <p className="text-slate-600">{request.description}</p>

          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs font-bold text-rose-950">
            <input
              type="checkbox"
              checked={checked}
              disabled={submitting}
              onChange={(e) => setChecked(e.target.checked)}
              aria-label={
                request.confirmCheckboxLabel ||
                "Sim, tenho certeza e desejo confirmar esta exclusão permanente."
              }
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-rose-300 text-rose-600 focus:ring-rose-500 disabled:cursor-not-allowed"
            />
            <span>
              {request.confirmCheckboxLabel ||
                "Sim, tenho certeza e desejo confirmar esta exclusão permanente."}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!checked || submitting}
            onClick={() => void handleConfirm()}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-rose-200 disabled:text-rose-500"
          >
            {submitting
              ? "Excluindo..."
              : request.confirmButtonLabel || "Confirmar Exclusão"}
          </button>
        </div>
      </div>
    </div>
  );
}
