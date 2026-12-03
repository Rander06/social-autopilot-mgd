"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface SearchableSelectOption {
  value: string;
  label: string;
}

function normalizeSearchText(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Dropdown clicável com campo de pesquisa integrado para digitar e filtrar opções.
 */
export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Selecione...",
  searchPlaceholder = "Digite para buscar...",
  emptyText = "Nenhuma opção encontrada.",
  ariaLabel,
  disabled = false,
  className = "",
  buttonClassName = "",
}: {
  value: string;
  onChange: (nextValue: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return options;
    return options.filter((o) => normalizeSearchText(o.label).includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleSelect(val: string) {
    onChange(val);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className={`relative min-w-0 w-full ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            if (!prev) setQuery("");
            return !prev;
          });
        }}
        className={`flex w-full items-center justify-between gap-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${
          buttonClassName ||
          "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none hover:border-slate-300 focus:border-indigo-500"
        }`}
      >
        <span
          className={`min-w-0 truncate ${
            selectedOption ? "text-slate-800" : "font-normal text-slate-400"
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="shrink-0 text-[10px] text-slate-500">
          {open ? "▲" : "▾"}
        </span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-full min-w-[220px] max-w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
          <div className="relative flex items-center">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (filteredOptions.length > 0) {
                    handleSelect(filteredOptions[0].value);
                  }
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full rounded-lg border border-indigo-200 bg-slate-50 px-2.5 py-1.5 pr-7 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="absolute right-2 text-xs font-bold text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            )}
          </div>

          <div
            role="listbox"
            className="mt-1.5 max-h-52 space-y-0.5 overflow-y-auto pr-0.5"
          >
            {filteredOptions.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-[11px] text-slate-400">
                {emptyText}
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={`${opt.value}-${opt.label}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(opt.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                      isSelected
                        ? "bg-indigo-50 font-extrabold text-indigo-700"
                        : "font-semibold text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span className="min-w-0 break-words">{opt.label}</span>
                    {isSelected && (
                      <span className="shrink-0 text-[11px] text-indigo-600">
                        ✓
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
