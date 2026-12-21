"use client";

import { useEffect, useRef } from "react";

export interface FloatingNoticeItem {
  id?: string;
  type: "success" | "warning" | "error";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface FloatingNoticeToastProps {
  items: FloatingNoticeItem[];
  onDismiss: (index: number) => void;
}

export function FloatingNoticeToast({
  items,
  onDismiss,
}: FloatingNoticeToastProps) {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const signature = items
    .map((item, idx) => `${item.id ?? idx}:${item.type}:${item.text}`)
    .join("|");

  useEffect(() => {
    if (items.length === 0) return;

    const timers: number[] = [];
    // Agenda auto-fechamento apenas para sucesso e aviso; erros permanecem fixos até fechar
    for (let idx = items.length - 1; idx >= 0; idx -= 1) {
      const item = items[idx];
      if (item.type === "error") continue;
      const delayMs =
        item.type === "warning"
          ? 10_000
          : item.actionLabel
            ? 12_000
            : 6_000;
      const targetIndex = idx;
      const timer = window.setTimeout(() => {
        onDismissRef.current(targetIndex);
      }, delayMs);
      timers.push(timer);
    }

    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-3"
      aria-live="polite"
    >
      <div className="pointer-events-auto w-full max-w-2xl space-y-2">
        {items.map((item, idx) => {
          const isError = item.type === "error";
          const isWarning = item.type === "warning";

          return (
            <div
              key={item.id ?? `${item.type}-${idx}-${item.text.slice(0, 24)}`}
              role={isError ? "alert" : "status"}
              className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-xl backdrop-blur-md transition sm:items-center sm:text-sm ${
                isError
                  ? "border-rose-300 bg-rose-50/95 text-rose-900 ring-1 ring-rose-200/80"
                  : isWarning
                    ? "border-amber-300 bg-amber-50/95 text-amber-950 ring-1 ring-amber-200/80"
                    : "border-emerald-300 bg-emerald-50/95 text-emerald-900 ring-1 ring-emerald-200/80"
              }`}
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full sm:mt-0 ${
                  isError
                    ? "bg-rose-600 text-white"
                    : isWarning
                      ? "bg-amber-500 text-white"
                      : "bg-emerald-600 text-white"
                }`}
                aria-hidden="true"
              >
                {isError ? (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : isWarning ? (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      fillRule="evenodd"
                      d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 5a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 5Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                      clipRule="evenodd"
                    />
                  </svg>
                )}
              </span>

              <span className="min-w-0 flex-1 break-words leading-snug">
                {item.text}
              </span>

              <div className="flex shrink-0 items-center gap-1.5">
                {item.actionLabel && item.onAction && (
                  <button
                    type="button"
                    onClick={item.onAction}
                    className={`rounded-lg border bg-white px-2.5 py-1 text-[11px] font-extrabold shadow-xs transition ${
                      isError
                        ? "border-rose-300 text-rose-800 hover:bg-rose-100"
                        : isWarning
                          ? "border-amber-300 text-amber-900 hover:bg-amber-100"
                          : "border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                    }`}
                  >
                    {item.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(idx)}
                  className={`rounded-lg border bg-white/80 px-2.5 py-1 text-[11px] font-bold transition ${
                    isError
                      ? "border-rose-200 text-rose-800 hover:bg-rose-100"
                      : isWarning
                        ? "border-amber-200 text-amber-900 hover:bg-amber-100"
                        : "border-emerald-200 text-emerald-800 hover:bg-emerald-100"
                  }`}
                >
                  Fechar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
