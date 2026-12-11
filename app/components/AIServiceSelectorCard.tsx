"use client";

import { useState } from "react";
import {
  AIServiceCatalogDefinition,
  AIServicePreference,
  decodeAIServiceOptionValue,
  encodeAIServiceOptionValue,
  findCatalogModelOption,
  getCatalogForService,
  toLegacyTextProvider,
} from "@/lib/ai-catalog";
import { AIProvider } from "@/lib/types";

interface AIServiceSelectorCardProps {
  definition: AIServiceCatalogDefinition;
  value: AIServicePreference;
  onChange: (next: AIServicePreference) => void;
  onRestoreDefault: () => void;
  keyAvailability?: {
    gemini: boolean;
    openai: boolean;
    claude: boolean;
  };
  allowMultiAi?: boolean;
  lockedProvider?: AIProvider | null;
}

export function AIServiceSelectorCard({
  definition,
  value,
  onChange,
  onRestoreDefault,
  keyAvailability,
  allowMultiAi = true,
  lockedProvider = null,
}: AIServiceSelectorCardProps) {
  const [expanded, setExpanded] = useState(false);

  const catalog = getCatalogForService(definition.key);
  const selectedOption =
    findCatalogModelOption(definition.key, value) || catalog[0];

  const isDefault =
    value.provider === definition.defaultPreference.provider &&
    value.model === definition.defaultPreference.model;

  const groups: Array<"Google Gemini" | "OpenAI (GPT)" | "Anthropic Claude"> =
    definition.category === "image" || definition.category === "video"
      ? ["Google Gemini", "OpenAI (GPT)"]
      : ["Google Gemini", "OpenAI (GPT)", "Anthropic Claude"];

  const hasProviderKey = (provider: string) => {
    if (!keyAvailability) return true;
    if (provider === "GEMINI") return keyAvailability.gemini;
    if (provider === "OPENAI" || provider === "OPENAI_MINI") {
      return keyAvailability.openai;
    }
    if (provider === "CLAUDE") return keyAvailability.claude;
    return true;
  };

  const isProviderBlockedByPlan = (provider: string) => {
    if (allowMultiAi || !lockedProvider) return false;
    return toLegacyTextProvider(provider as AIServicePreference["provider"]) !== lockedProvider;
  };

  return (
    <div className="flex w-full min-w-0 max-w-full flex-col justify-between space-y-2.5 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs sm:p-4">
      <div className="min-w-0 space-y-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold text-slate-900">
              {definition.title}
            </h4>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isDefault
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-indigo-100 text-indigo-800"
                }`}
              >
                {isDefault ? "Padrão" : "Personalizado"}
              </span>
              {!isDefault && (
                <button
                  type="button"
                  onClick={onRestoreDefault}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  Restaurar padrão
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] leading-snug text-slate-500">
            {definition.subtitle}
          </p>
        </div>

        <select
          value={encodeAIServiceOptionValue(value)}
          onChange={(e) =>
            onChange(
              decodeAIServiceOptionValue(
                e.target.value,
                definition.defaultPreference
              )
            )
          }
          aria-label={definition.title}
          className="w-full min-w-0 max-w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
        >
          {groups.map((groupLabel) => {
            const opts = catalog.filter((o) => o.groupLabel === groupLabel);
            if (opts.length === 0) return null;
            const isProviderBlockedByPlan = (provider: string) => {
    if (allowMultiAi || !lockedProvider) return false;
    return toLegacyTextProvider(provider as AIServicePreference["provider"]) !== lockedProvider;
  };

  return (
              <optgroup key={groupLabel} label={groupLabel}>
                {opts.map((opt) => {
                  const blockedByPlan = isProviderBlockedByPlan(opt.provider);
                  return (
                    <option
                      key={`${opt.provider}::${opt.id}`}
                      disabled={blockedByPlan}
                      value={encodeAIServiceOptionValue({
                        provider: opt.provider,
                        model: opt.id,
                      })}
                    >
                      {opt.label}
                      {blockedByPlan
                        ? " (Multi-IA bloqueado no plano)"
                        : !hasProviderKey(opt.provider)
                          ? " (chave ausente)"
                          : ""}
                    </option>
                  );
                })}
              </optgroup>
            );
          })}
        </select>
      </div>

      {/* Caixa guia do modelo selecionado + botão para expandir todos */}
      <div className="min-w-0 space-y-2 break-words rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-700">
        {selectedOption && (
          <div>
            <p className="font-bold text-slate-900">
              • {selectedOption.groupLabel} — {selectedOption.label} (
              {selectedOption.costSummary}):{" "}
              <span className="font-normal text-slate-600">
                {selectedOption.usageSummary}
              </span>
            </p>
            {!hasProviderKey(value.provider) && (
              <p className="mt-1 text-[10px] font-bold text-rose-700">
                Atenção: chave de API de {selectedOption.groupLabel} não
                configurada abaixo para esta empresa.
              </p>
            )}
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline"
          >
            {expanded
              ? "Ocultar todos os modelos e preços ▲"
              : `Ver todos os modelos e preços (${catalog.length}) ▼`}
          </button>

          {expanded && (
            <div className="mt-2 space-y-2.5 border-t border-slate-200 pt-2">
              {groups.map((groupLabel) => {
                const opts = catalog.filter(
                  (o) => o.groupLabel === groupLabel
                );
                if (opts.length === 0) return null;
                const isProviderBlockedByPlan = (provider: string) => {
    if (allowMultiAi || !lockedProvider) return false;
    return toLegacyTextProvider(provider as AIServicePreference["provider"]) !== lockedProvider;
  };

  return (
                  <div key={groupLabel} className="space-y-1">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      {groupLabel}
                    </p>
                    {opts.map((opt) => {
                      const isCurrent =
                        opt.provider === value.provider &&
                        opt.id === value.model;
                      const isProviderBlockedByPlan = (provider: string) => {
    if (allowMultiAi || !lockedProvider) return false;
    return toLegacyTextProvider(provider as AIServicePreference["provider"]) !== lockedProvider;
  };

  return (
                        <p
                          key={`${opt.provider}-${opt.id}`}
                          className={`rounded px-1.5 py-0.5 ${
                            isCurrent ? "bg-indigo-50 text-slate-900" : ""
                          }`}
                        >
                          <strong>
                            • {opt.label} ({opt.costSummary}):
                          </strong>{" "}
                          {opt.usageSummary}
                        </p>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
