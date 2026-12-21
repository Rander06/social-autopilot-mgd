"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CompanyStorageSummary,
  StorageCreationMode,
  StorageObjectCategory,
  StorageObjectItem,
} from "@/lib/types";

interface StorageManagerPanelProps {
  companyId: string;
  companyName: string;
  isDemoAccount?: boolean;
  supportWhatsapp?: string;
  onSummaryUpdated?: (summary: CompanyStorageSummary) => void;
  onNotice?: (notice: { type: "success" | "error"; text: string }) => void;
  onHistoryPostsDeleted?: () => void;
}

const CATEGORY_LABELS: Record<StorageObjectCategory, string> = {
  TOPIC_PHOTOS: "Fotos de Assuntos",
  POSTS_CREATIVES: "Posts / Criativos",
  STORIES: "Stories 9:16",
  REELS_VIDEOS: "Vídeos Reels",
  BRAND_LOGOS: "Logomarca",
  OTHER: "Outros",
};

const CREATION_MODE_BADGES: Record<StorageCreationMode, string> = {
  NONE: "Modo 1: Padrão",
  RAW_ART: "Modo 2: Arte Pronta",
  AI_FULL_CREATIVE: "Modo 3: 100% IA",
  RAW_VIDEO: "Modo 4: Vídeo Pronto",
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const kb = bytes / 1000;
  if (kb < 1000) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1000;
  if (mb < 1000) return `${mb.toFixed(mb < 10 ? 2 : 1).replace(".", ",")} MB`;
  return `${(mb / 1000).toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} GB`;
}

function formatDurationEstimate(totalPosts: number): string {
  if (totalPosts < 1) return "Menos de 1 dia";
  if (totalPosts < 45) return `~${totalPosts} dia${totalPosts === 1 ? "" : "s"}`;
  const months = totalPosts / 30;
  if (months < 12) {
    const rounded = months < 3 ? months.toFixed(1).replace(".", ",") : String(Math.round(months));
    return `~${rounded} ${Math.round(months) === 1 ? "mês" : "meses"}`;
  }
  const years = Math.floor(months / 12);
  const remMonths = Math.round(months - years * 12);
  if (remMonths <= 0) return `~${years} ano${years > 1 ? "s" : ""}`;
  return `~${years} ano${years > 1 ? "s" : ""} e ${remMonths} ${remMonths === 1 ? "mês" : "meses"}`;
}

function formatBrl(val: number): string {
  return `R$ ${Number(val || 0).toFixed(2).replace(".", ",")}`;
}

export function StorageManagerPanel({
  companyId,
  companyName,
  isDemoAccount = false,
  supportWhatsapp = "5534999476879",
  onSummaryUpdated,
  onNotice,
  onHistoryPostsDeleted,
}: StorageManagerPanelProps) {
  const onSummaryRef = useRef(onSummaryUpdated);
  onSummaryRef.current = onSummaryUpdated;

  const [summary, setSummary] = useState<CompanyStorageSummary | null>(null);
  const [files, setFiles] = useState<StorageObjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | StorageObjectCategory>("ALL");
  const [creationModeFilter, setCreationModeFilter] = useState<"ALL" | StorageCreationMode>("ALL");
  const [onlyCleanable, setOnlyCleanable] = useState(false);
  const [visibleCount, setVisibleCount] = useState(50);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [deleteModal, setDeleteModal] = useState<
    | { mode: "selected" }
    | { mode: "cleanup_days"; days: 7 | 15 | 30 | 60 | 90 }
    | null
  >(null);
  const [deleteAlsoFromHistory, setDeleteAlsoFromHistory] = useState(true);

  const loadStorage = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/storage?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Erro ao carregar armazenamento.");
      }
      setSummary(data.summary as CompanyStorageSummary);
      setFiles(Array.isArray(data.files) ? (data.files as StorageObjectItem[]) : []);
      setSelectedKeys([]);
      onSummaryRef.current?.(data.summary as CompanyStorageSummary);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Erro ao carregar armazenamento."
      );
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadStorage();
  }, [loadStorage]);

  useEffect(() => {
    setVisibleCount(50);
  }, [companyId, categoryFilter, creationModeFilter, onlyCleanable]);

  const filteredFiles = useMemo(() => {
    return files.filter((f) => {
      if (categoryFilter !== "ALL" && f.category !== categoryFilter) return false;
      if (creationModeFilter !== "ALL" && f.creationMode !== creationModeFilter) return false;
      if (onlyCleanable && (f.inUse || f.category === "BRAND_LOGOS")) return false;
      return true;
    });
  }, [files, categoryFilter, creationModeFilter, onlyCleanable]);

  const visibleFiles = useMemo(
    () => filteredFiles.slice(0, visibleCount),
    [filteredFiles, visibleCount]
  );
  const remainingFilesCount = Math.max(
    0,
    filteredFiles.length - visibleFiles.length
  );

  const selectedBytes = useMemo(() => {
    const selectedSet = new Set(selectedKeys);
    return files
      .filter((f) => selectedSet.has(f.key))
      .reduce((acc, f) => acc + f.sizeBytes, 0);
  }, [files, selectedKeys]);

  const capacityRows = useMemo(() => {
    const totalMb = summary?.totalLimitMb ?? 500;
    const reservedPhotosMb = Math.min(50, Math.round(totalMb * 0.1));
    const postsBudgetMb = Math.max(10, totalMb - reservedPhotosMb);
    const formats = [
      { label: "Imagem única (+ Story 9:16 grátis)", avgMb: 0.5 },
      { label: "Carrossel (5 slides)", avgMb: 2.2 },
      { label: "Vídeo Reels (MP4)", avgMb: 1.5 },
      { label: "Post completo (Feed + Story + Reels)", avgMb: 2.0 },
    ];
    return {
      totalMb,
      reservedPhotosMb,
      postsBudgetMb,
      rows: formats.map((f) => {
        const totalPosts = Math.floor(postsBudgetMb / f.avgMb);
        const perDayInOneMonth = totalPosts / 30;
        return {
          ...f,
          totalPosts,
          perDayLabel:
            perDayInOneMonth >= 10
              ? `~${Math.round(perDayInOneMonth)} posts/dia`
              : `~${perDayInOneMonth.toFixed(1).replace(".", ",")} posts/dia`,
          durationLabel: formatDurationEstimate(totalPosts),
        };
      }),
    };
  }, [summary?.totalLimitMb]);

  function toggleSelect(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  function selectAllVisibleDeletable() {
    const deletable = filteredFiles
      .filter((f) => !f.inUse && f.category !== "BRAND_LOGOS")
      .map((f) => f.key);
    setSelectedKeys(deletable);
  }

  async function handleDeleteSelected(deleteFromHistory: boolean) {
    if (selectedKeys.length === 0 || isDemoAccount) return;
    setBusy(true);
    setDeleteModal(null);
    try {
      const res = await fetch("/api/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete_files",
          companyId,
          keys: selectedKeys,
          deleteFromHistory,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao excluir arquivos.");
      setSummary(data.summary as CompanyStorageSummary);
      setFiles(Array.isArray(data.files) ? (data.files as StorageObjectItem[]) : []);
      setSelectedKeys([]);
      onSummaryRef.current?.(data.summary as CompanyStorageSummary);
      const deletedPostsCount = Number(data.deletedPostsCount || 0);
      if (deletedPostsCount > 0) {
        onHistoryPostsDeleted?.();
      }
      onNotice?.({
        type: "success",
        text: `${data.deletedCount || 0} arquivo(s) excluído(s) (${formatBytes(
          Number(data.freedBytes || 0)
        )} liberados)${
          deletedPostsCount > 0
            ? ` e ${deletedPostsCount} post(s) removido(s) do Histórico.`
            : "."
        }`,
      });
    } catch (err) {
      onNotice?.({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao excluir arquivos.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCleanupOld(
    days: 7 | 15 | 30 | 60 | 90,
    deleteFromHistory: boolean
  ) {
    if (isDemoAccount) return;
    setBusy(true);
    setDeleteModal(null);
    try {
      const res = await fetch("/api/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cleanup_old_published",
          companyId,
          olderThanDays: days,
          deleteFromHistory,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro na limpeza.");
      setSummary(data.summary as CompanyStorageSummary);
      setFiles(Array.isArray(data.files) ? (data.files as StorageObjectItem[]) : []);
      setSelectedKeys([]);
      onSummaryRef.current?.(data.summary as CompanyStorageSummary);
      const deletedPostsCount = Number(data.deletedPostsCount || 0);
      if (deletedPostsCount > 0) {
        onHistoryPostsDeleted?.();
      }
      onNotice?.({
        type: "success",
        text:
          data.deletedCount > 0
            ? `Limpeza concluída: ${data.deletedCount} arquivo(s) removido(s) (${formatBytes(
                Number(data.freedBytes || 0)
              )} liberados)${
                deletedPostsCount > 0
                  ? ` e ${deletedPostsCount} post(s) removido(s) do Histórico.`
                  : "."
              }`
            : data.message ||
              `Nenhum arquivo publicado há mais de ${days} dias para excluir.`,
      });
    } catch (err) {
      onNotice?.({
        type: "error",
        text: err instanceof Error ? err.message : "Erro na limpeza.",
      });
    } finally {
      setBusy(false);
    }
  }

  const pct = summary ? Math.min(100, Math.max(0, summary.percentUsed)) : 0;
  const barColor =
    summary?.warning95 || summary?.overLimit
      ? "bg-rose-600"
      : pct >= 80
        ? "bg-amber-500"
        : "bg-emerald-500";

  const whatsappDigits = supportWhatsapp.replace(/\D/g, "") || "5534999476879";
  const buyExtraText = encodeURIComponent(
    `Olá! Gostaria de contratar espaço extra em nuvem para a empresa "${companyName}" no PilotFlow (uso atual: ${
      summary ? formatBytes(summary.usedBytes) : "—"
    } de ${summary?.totalLimitMb ?? 500} MB).`
  );
  const buyExtraUrl = `https://wa.me/${whatsappDigits}?text=${buyExtraText}`;

  return (
    <div className="space-y-5">
      {/* Resumo & Barra de Uso */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900">
                Armazenamento em Nuvem
              </h2>
              {summary?.mode === "custom" ? (
                <span className="rounded-full bg-cyan-100 px-2.5 py-0.5 text-[10px] font-extrabold text-cyan-800">
                  Bucket Dedicado (Sem limite do plano)
                </span>
              ) : summary?.overLimit ? (
                <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                  Limite atingido • Novos envios bloqueados
                </span>
              ) : summary?.warning95 ? (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-800">
                  Quase cheio ({summary.percentUsed}%)
                </span>
              ) : (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
                  Ativo • Incluso no plano
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Gerencie suas fotos, criativos e vídeos da empresa{" "}
              <strong>{companyName}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadStorage()}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {loading ? "Atualizando..." : "Atualizar"}
            </button>
            {summary?.mode !== "custom" && (
              <a
                href={buyExtraUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95"
              >
                Contratar espaço extra →
              </a>
            )}
          </div>
        </div>

        {loadError && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
            {loadError}
          </div>
        )}

        {summary && (
          <div className="mt-4 space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <p className="font-extrabold text-slate-900">
                {formatBytes(summary.usedBytes)}{" "}
                <span className="font-semibold text-slate-500">
                  {summary.mode === "custom"
                    ? `utilizados (${summary.fileCount} arquivo(s))`
                    : `de ${summary.totalLimitMb} MB utilizados (${summary.percentUsed}%)`}
                </span>
              </p>
              {summary.mode === "platform" && (
                <div className="space-y-0.5 text-right text-[11px] font-semibold text-slate-600">
                  <p>
                    Plano: <strong>{summary.planStorageMb} MB</strong>
                    {summary.extraStorageMb > 0 && (
                      <>
                        {" "}
                        + Extra: <strong>{summary.extraStorageMb} MB</strong>
                      </>
                    )}{" "}
                    • Adicional fora do plano:{" "}
                    <strong className="text-indigo-700">
                      {formatBrl(summary.extraPricePerGbBrl)}/GB
                    </strong>
                  </p>
                  <p className="text-[10px] font-normal text-slate-500">
                    No 1º mês você paga apenas o proporcional aos dias restantes
                    até o vencimento do plano; depois vence junto com a
                    mensalidade.
                  </p>
                </div>
              )}
            </div>

            {summary.mode === "platform" && (
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2 sm:grid-cols-4">
              {(
                [
                  "POSTS_CREATIVES",
                  "TOPIC_PHOTOS",
                  "REELS_VIDEOS",
                  "BRAND_LOGOS",
                ] as StorageObjectCategory[]
              ).map((cat) => (
                <div
                  key={cat}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2"
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {CATEGORY_LABELS[cat]}
                  </p>
                  <p className="mt-0.5 text-xs font-extrabold text-slate-900">
                    {formatBytes(summary.byCategory[cat]?.bytes || 0)}{" "}
                    <span className="font-semibold text-slate-500">
                      ({summary.byCategory[cat]?.count || 0})
                    </span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tabela Dinâmica de Estimativa */}
      <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/30 p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Exemplo aproximado de quanto cabe no seu limite de{" "}
              {capacityRows.totalMb.toLocaleString("pt-BR")} MB
              {capacityRows.totalMb >= 1000
                ? ` (${(capacityRows.totalMb / 1000).toLocaleString("pt-BR", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })} GB)`
                : ""}
              ?
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Estimativa automática em JPEG otimizado (reservando{" "}
              <strong>
                {capacityRows.reservedPhotosMb.toLocaleString("pt-BR")} MB
              </strong>{" "}
              para fotos dos Assuntos e{" "}
              <strong>
                {capacityRows.postsBudgetMb.toLocaleString("pt-BR")} MB
              </strong>{" "}
              para posts):
            </p>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto rounded-xl border border-indigo-100 bg-white">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-3.5 py-2.5">Formato do Post</th>
                <th className="px-3.5 py-2.5">Peso médio</th>
                <th className="px-3.5 py-2.5">Total que cabe</th>
                <th className="px-3.5 py-2.5">Posts/dia (p/ 1 mês)</th>
                <th className="px-3.5 py-2.5">Duração (a 1 post/dia)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {capacityRows.rows.map((row) => (
                <tr key={row.label} className="hover:bg-slate-50/70">
                  <td className="px-3.5 py-2.5 font-bold text-slate-900">
                    {row.label}
                  </td>
                  <td className="px-3.5 py-2.5">
                    ~{row.avgMb.toFixed(2).replace(".", ",")} MB
                  </td>
                  <td className="px-3.5 py-2.5 font-extrabold text-indigo-700">
                    ~{row.totalPosts.toLocaleString("pt-BR")} posts
                  </td>
                  <td className="px-3.5 py-2.5">{row.perDayLabel}</td>
                  <td className="px-3.5 py-2.5 font-semibold text-emerald-700">
                    {row.durationLabel}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2.5 text-[11px] text-slate-600">
          O espaço em nuvem é acumulado enquanto os arquivos não forem apagados.{" "}
          <strong>Importante:</strong> excluir mídias de posts{" "}
          <em>já publicados</em> aqui libera espaço imediatamente e{" "}
          <strong>não apaga o post no Instagram ou Facebook</strong>.
        </p>
      </div>

      {/* Limpeza Rápida & Filtros */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", "Todas"],
                ["POSTS_CREATIVES", "Posts / Criativos"],
                ["TOPIC_PHOTOS", "Fotos de Assuntos"],
                ["REELS_VIDEOS", "Vídeos Reels"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setCategoryFilter(val)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  categoryFilter === val
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
            <select
              aria-label="Modo de criação"
              value={creationModeFilter}
              onChange={(e) =>
                setCreationModeFilter(e.target.value as "ALL" | StorageCreationMode)
              }
              className="rounded-xl border border-cyan-200 bg-cyan-50/70 px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
            >
              <option value="ALL">Modo de criação: Todos</option>
              <option value="NONE">1 - Padrão (Cards originais)</option>
              <option value="RAW_ART">2 - Arte Pronta (Imagem limpa)</option>
              <option value="AI_FULL_CREATIVE">3 - 100% IA (Prompt Livre)</option>
              <option value="RAW_VIDEO">4 - Vídeo Pronto (MP4 limpo)</option>
            </select>
            <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={onlyCleanable}
                onChange={(e) => setOnlyCleanable(e.target.checked)}
              />
              Só liberáveis
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500">
              Limpar publicados:
            </span>
            {([7, 15, 30, 60, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                disabled={busy || isDemoAccount}
                onClick={() => {
                  setDeleteAlsoFromHistory(true);
                  setDeleteModal({ mode: "cleanup_days", days });
                }}
                className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                +{days} dias
              </button>
            ))}
          </div>
        </div>

        {filteredFiles.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllVisibleDeletable}
                className="font-bold text-indigo-700 hover:underline"
              >
                Selecionar liberáveis ({filteredFiles.filter((f) => !f.inUse && f.category !== "BRAND_LOGOS").length})
              </button>
              {selectedKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedKeys([])}
                  className="font-bold text-slate-500 hover:underline"
                >
                  Limpar seleção
                </button>
              )}
            </div>
            {selectedKeys.length > 0 && (
              <button
                type="button"
                disabled={busy || isDemoAccount}
                onClick={() => {
                  setDeleteAlsoFromHistory(true);
                  setDeleteModal({ mode: "selected" });
                }}
                className="rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
              >
                {busy
                  ? "Excluindo..."
                  : `Excluir selecionadas (${selectedKeys.length} • ${formatBytes(selectedBytes)})`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Galeria de Mídias */}
      {loading && files.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Carregando arquivos da nuvem...
        </div>
      ) : filteredFiles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
          Nenhum arquivo encontrado neste filtro.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {visibleFiles.map((item) => {
            const isProtected = item.inUse || item.category === "BRAND_LOGOS";
            const isChecked = selectedKeys.includes(item.key);
            const isVideo =
              item.category === "REELS_VIDEOS" ||
              /\.(mp4|mov|webm)$/i.test(item.key);
            const dateLabel = item.lastModified
              ? new Date(item.lastModified).toLocaleDateString("pt-BR")
              : "—";
            return (
              <div
                key={item.key}
                className={`overflow-hidden rounded-xl border bg-white transition ${
                  isChecked
                    ? "border-indigo-500 ring-2 ring-indigo-200"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="relative aspect-square bg-slate-100">
                  {isVideo ? (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 text-white">
                      <span className="text-2xl">🎬</span>
                      <span className="mt-1 text-[10px] font-bold">
                        Vídeo MP4
                      </span>
                    </div>
                  ) : (
                    <img
                      src={item.url}
                      alt={CATEGORY_LABELS[item.category]}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  )}
                  <label
                    className={`absolute left-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/95 shadow-sm ${
                      isProtected ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                    }`}
                    title={
                      isProtected
                        ? `Protegido: ${item.inUseReason || "Logomarca"}`
                        : "Selecionar para exclusão"
                    }
                  >
                    <input
                      type="checkbox"
                      disabled={isProtected}
                      checked={isChecked}
                      onChange={() => toggleSelect(item.key)}
                    />
                  </label>
                  <span className="absolute right-2 top-2 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {formatBytes(item.sizeBytes)}
                  </span>
                </div>
                <div className="space-y-1 p-2.5">
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="truncate font-bold text-slate-700">
                      {CATEGORY_LABELS[item.category]}
                    </span>
                    <span className="shrink-0 text-slate-400">{dateLabel}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {item.inUse ? (
                      <span className="inline-block rounded-full bg-indigo-100 px-2 py-0.5 text-[9px] font-extrabold text-indigo-800">
                        Em uso: {item.inUseReason || "Ativo"}
                      </span>
                    ) : item.isPublishedPostMedia ? (
                      <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-extrabold text-emerald-800">
                        Post publicado (pode liberar)
                      </span>
                    ) : (
                      <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-600">
                        Disponível p/ exclusão
                      </span>
                    )}
                    {item.creationMode && (
                      <span className="inline-block rounded-full bg-cyan-50 px-2 py-0.5 text-[9px] font-bold text-cyan-800">
                        {CREATION_MODE_BADGES[item.creationMode]}
                      </span>
                    )}
                    {item.inRepostPool && (
                      <span className="inline-block rounded-full bg-teal-50 px-2 py-0.5 text-[9px] font-bold text-teal-800">
                        ♻️ No rodízio de repost
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3">
            <span className="text-xs font-semibold text-slate-600">
              Mostrando <strong>{visibleFiles.length}</strong> de{" "}
              <strong>{filteredFiles.length}</strong> arquivo(s)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {visibleCount > 50 && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(50)}
                  className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
                >
                  Mostrar apenas os últimos 50
                </button>
              )}
              {remainingFilesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 50)}
                  className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm hover:opacity-95"
                >
                  + Carregar mais 50 arquivos (restam {remainingFilesCount})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {deleteModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão de arquivos do armazenamento"
          onClick={() => {
            if (!busy) setDeleteModal(null);
          }}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 border-b border-rose-100 bg-rose-50/80 px-5 py-4">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-base text-rose-700">
                  ⚠️
                </span>
                <div className="min-w-0 flex-1">
                  <span className="inline-block rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-rose-800">
                    Confirmação de Exclusão
                  </span>
                  <h3 className="mt-1 text-sm font-extrabold text-slate-900">
                    {deleteModal.mode === "selected"
                      ? "Excluir arquivos selecionados"
                      : `Limpar publicados há mais de ${deleteModal.days} dias`}
                  </h3>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-5 text-xs leading-relaxed text-slate-700">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Resumo da ação
                </p>
                <p className="mt-0.5 font-extrabold text-slate-900">
                  {deleteModal.mode === "selected"
                    ? `${selectedKeys.length} arquivo(s) selecionado(s) • ${formatBytes(
                        selectedBytes
                      )}`
                    : `Todas as mídias de posts já publicados há mais de ${deleteModal.days} dias`}
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Logomarca e fotos em uso nos Assuntos permanecem protegidas e
                  não serão excluídas.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-extrabold text-slate-800">
                  Escolha o que deseja excluir:
                </p>

                <label className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/50 p-3 opacity-90">
                  <input
                    type="checkbox"
                    checked
                    disabled
                    className="mt-0.5 h-4 w-4 rounded border-rose-300 text-rose-600"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Excluir arquivos da nuvem (Cloudflare R2)
                    </strong>
                    <span className="mt-0.5 block text-[11px] text-slate-600">
                      Libera espaço imediatamente. Não apaga as publicações já
                      feitas no Instagram, Facebook ou TikTok.
                    </span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-indigo-300 hover:bg-indigo-50/30">
                  <input
                    type="checkbox"
                    checked={deleteAlsoFromHistory}
                    onChange={(e) =>
                      setDeleteAlsoFromHistory(e.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>
                    <strong className="text-slate-900">
                      Excluir também do Histórico de Posts
                    </strong>
                    <span className="mt-0.5 block text-[11px] text-slate-600">
                      Remove os registros vinculados no Histórico para não
                      deixar posts com imagem/miniatura quebrada.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteModal(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (deleteModal.mode === "selected") {
                    void handleDeleteSelected(deleteAlsoFromHistory);
                  } else {
                    void handleCleanupOld(
                      deleteModal.days,
                      deleteAlsoFromHistory
                    );
                  }
                }}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-rose-700 disabled:opacity-50"
              >
                {busy ? "Excluindo..." : "Confirmar Exclusão"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
