"use client";

import { useCallback, useEffect, useState } from "react";
import { INTEGRATION_GUIDES } from "@/lib/integration-guides";
import type {
  CommentAutomationLog,
  CommentAutomationMatchMode,
  CommentAutomationPlatform,
  CommentAutomationRule,
  CommentAutomationStatus,
  Topic,
} from "@/lib/types";
import { PdfGuideButton } from "./PdfGuideButton";

interface CommentAutomationPanelProps {
  mode: "comments_monitor" | "settings";
  companyId: string;
  companyName: string;
  topics: Topic[];
  isDemoAccount?: boolean;
  onOpenSettings?: () => void;
  onOpenMonitor?: () => void;
  onNotice?: (notice: { type: "success" | "error"; text: string }) => void;
}

interface AutomationApiState {
  enabled: boolean;
  hasAppSecret: boolean;
  hasMetaToken: boolean;
  igUserId: string;
  fbPageId: string;
  webhookUrl: string;
  verifyTokenConfigured: boolean;
  rules: CommentAutomationRule[];
  logs: CommentAutomationLog[];
  schemaPending?: boolean;
}

function StatusBadge({
  status,
  kind,
}: {
  status: CommentAutomationStatus;
  kind: "dm" | "public";
}) {
  if (status === "SENT") {
    return (
      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
        {kind === "dm" ? "Privado enviado" : "Comentário respondido"}
      </span>
    );
  }
  if (status === "ERROR") {
    return (
      <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
        {kind === "dm" ? "Erro no privado" : "Erro no comentário"}
      </span>
    );
  }
  return (
    <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
      {kind === "dm" ? "Privado ignorado" : "Comentário não enviado"}
    </span>
  );
}

export function CommentAutomationPanel({
  mode,
  companyId,
  companyName,
  topics,
  isDemoAccount = false,
  onOpenSettings,
  onOpenMonitor,
  onNotice,
}: CommentAutomationPanelProps) {
  const [state, setState] = useState<AutomationApiState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Monitor filters
  const [platformFilter, setPlatformFilter] = useState<
    "ALL" | CommentAutomationPlatform
  >("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "SENT" | "ERROR"
  >("ALL");

  // Settings form state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [topicId, setTopicId] = useState<string>("");
  const [isActive, setIsActive] = useState(true);
  const [applyInstagram, setApplyInstagram] = useState(true);
  const [applyFacebook, setApplyFacebook] = useState(true);
  const [matchMode, setMatchMode] =
    useState<CommentAutomationMatchMode>("KEYWORDS");
  const [keywordsText, setKeywordsText] = useState("EU QUERO, LINK, VALOR");
  const [dmMessage, setDmMessage] = useState(
    "Oi! Tudo bem? Aqui está o link com todas as informações que você pediu:"
  );
  const [ctaUrl, setCtaUrl] = useState("");
  const [ctaButtonLabel, setCtaButtonLabel] = useState("Acessar link");
  const [replyPublicEnabled, setReplyPublicEnabled] = useState(true);
  const [publicReplyIg, setPublicReplyIg] = useState(
    "Te enviei o link no Direct!"
  );
  const [publicReplyFb, setPublicReplyFb] = useState(
    "Te enviei o link no Messenger!"
  );

  // Webhook block
  const [webhookSectionOpen, setWebhookSectionOpen] = useState(false);
  const [appSecretInput, setAppSecretInput] = useState("");
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const loadState = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/comment-automations?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || "Não foi possível carregar as automações de comentários."
        );
      }
      setState(data as AutomationApiState);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : "Erro ao carregar automações de comentários."
      );
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  function resetForm() {
    setEditingRuleId(null);
    setTopicId("");
    setIsActive(true);
    setApplyInstagram(true);
    setApplyFacebook(true);
    setMatchMode("KEYWORDS");
    setKeywordsText("EU QUERO, LINK, VALOR");
    setDmMessage(
      "Oi! Tudo bem? Aqui está o link com todas as informações que você pediu:"
    );
    setCtaUrl("");
    setCtaButtonLabel("Acessar link");
    setReplyPublicEnabled(true);
    setPublicReplyIg("Te enviei o link no Direct!");
    setPublicReplyFb("Te enviei o link no Messenger!");
  }

  function startEditRule(rule: CommentAutomationRule) {
    setEditingRuleId(rule.id);
    setTopicId(rule.topic_id || "");
    setIsActive(rule.is_active);
    setApplyInstagram(rule.apply_instagram);
    setApplyFacebook(rule.apply_facebook);
    setMatchMode(rule.match_mode);
    setKeywordsText((rule.keywords_json || []).join(", "));
    setDmMessage(rule.dm_message || "");
    setCtaUrl(rule.cta_url || "");
    setCtaButtonLabel(rule.cta_button_label || "Acessar link");
    setReplyPublicEnabled(rule.reply_public_enabled);
    setPublicReplyIg(rule.public_reply_ig || "Te enviei o link no Direct!");
    setPublicReplyFb(
      rule.public_reply_fb || "Te enviei o link no Messenger!"
    );
  }

  async function postAction(
    actionName: string,
    payload: Record<string, unknown>,
    successMsg?: string
  ) {
    if (isDemoAccount) {
      onNotice?.({
        type: "error",
        text: "Modo demonstração: alterações de automação ficam bloqueadas nesta conta modelo.",
      });
      return null;
    }
    setBusyAction(actionName);
    try {
      const res = await fetch("/api/comment-automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: actionName,
          companyId,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Falha ao salvar alteração.");
      }
      if (successMsg) {
        onNotice?.({ type: "success", text: successMsg });
      }
      await loadState();
      return data;
    } catch (err) {
      onNotice?.({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao executar ação.",
      });
      return null;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    const res = await postAction(
      "save_rule",
      {
        id: editingRuleId || undefined,
        topicId: topicId || null,
        isActive,
        applyInstagram,
        applyFacebook,
        matchMode,
        keywordsText,
        dmMessage,
        ctaUrl: ctaUrl.trim() || null,
        ctaButtonLabel: ctaButtonLabel.trim() || "Acessar link",
        replyPublicEnabled,
        publicReplyIg:
          publicReplyIg.trim() || "Te enviei o link no Direct!",
        publicReplyFb:
          publicReplyFb.trim() || "Te enviei o link no Messenger!",
      },
      editingRuleId
        ? "Regra de automação atualizada com sucesso!"
        : "Regra de automação criada com sucesso!"
    );
    if (res) {
      resetForm();
    }
  }

  const topicMap = new Map(topics.map((t) => [t.id, t]));
  const rules = state?.rules || [];
  const logs = state?.logs || [];

  const filteredLogs = logs.filter((log) => {
    if (platformFilter !== "ALL" && log.platform !== platformFilter) {
      return false;
    }
    if (statusFilter === "SENT" && log.dm_status !== "SENT") return false;
    if (
      statusFilter === "ERROR" &&
      log.dm_status !== "ERROR" &&
      log.public_reply_status !== "ERROR"
    ) {
      return false;
    }
    return true;
  });

  if (loading && !state) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs font-semibold text-slate-500 shadow-xs">
        Carregando automação de comentários (Instagram Direct &amp; Facebook Messenger)...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-800">
        <p className="font-bold">{loadError}</p>
        <button
          type="button"
          onClick={() => void loadState()}
          className="rounded-xl border border-rose-300 bg-white px-3.5 py-2 font-bold text-rose-700 hover:bg-rose-100"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  const schemaWarning = state?.schemaPending ? (
    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
      <p className="font-extrabold">
        SQL pendente no Supabase para ativar este módulo
      </p>
      <p className="mt-1">
        Execute o script{" "}
        <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono">
          supabase/migration_comment_automations.sql
        </code>{" "}
        no SQL Editor do seu projeto Supabase para criar as tabelas{" "}
        <code>comment_automations</code> e <code>comment_automation_logs</code>.
      </p>
    </div>
  ) : null;

  if (mode === "comments_monitor") {
    const sentCount = logs.filter((l) => l.dm_status === "SENT").length;
    const errorCount = logs.filter(
      (l) => l.dm_status === "ERROR" || l.public_reply_status === "ERROR"
    ).length;

    return (
      <div className="space-y-5">
        {schemaWarning}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold text-slate-900">
                Comentários (Facebook &amp; Instagram)
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                  state?.enabled
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {state?.enabled
                  ? "Automação Ativa"
                  : "Automação Desligada (Opcional)"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Acompanhamento dos comentários recebidos na empresa{" "}
              <strong>{companyName}</strong> com envio automático no Direct /
              Messenger e resposta pública padronizada.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadState()}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              {loading ? "Atualizando..." : "Atualizar"}
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95"
              >
                Configurar Palavras e Respostas →
              </button>
            )}
          </div>
        </div>

        {!state?.enabled && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950">
            <div>
              <p className="font-extrabold">
                A automação de mensagens está desligada para esta empresa.
              </p>
              <p className="mt-0.5 text-indigo-800">
                Este recurso é opcional: só ative em Configurações quando quiser
                responder automaticamente comentários com link clicável no
                Direct e Messenger.
              </p>
            </div>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Ativar e configurar →
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Comentários processados
            </p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {logs.length}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Direct / Messenger enviados
            </p>
            <p className="mt-1 text-2xl font-extrabold text-emerald-700">
              {sentCount}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-200/80 bg-white p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
              Ocorrências / Erros
            </p>
            <p className="mt-1 text-2xl font-extrabold text-rose-700">
              {errorCount}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", "Todas as redes"],
                ["INSTAGRAM", "Instagram"],
                ["FACEBOOK", "Facebook"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPlatformFilter(val)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  platformFilter === val
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", "Todos status"],
                ["SENT", "Enviados"],
                ["ERROR", "Com erro"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  statusFilter === val
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            <p className="font-bold text-slate-700">
              Nenhum comentário automatizado registrado ainda.
            </p>
            <p className="mt-1">
              Assim que alguém comentar uma palavra-chave configurada em um post
              do Instagram ou Facebook, o histórico aparecerá aqui em tempo real.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredLogs.map((log) => {
              const matchedRule = log.automation_id
                ? rules.find((r) => r.id === log.automation_id)
                : undefined;
              const topic = log.topic_id ? topicMap.get(log.topic_id) : undefined;
              return (
                <div
                  key={log.id}
                  className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-4 text-xs shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          log.platform === "INSTAGRAM"
                            ? "bg-fuchsia-100 text-fuchsia-800"
                            : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {log.platform === "INSTAGRAM"
                          ? "Instagram"
                          : "Facebook"}
                      </span>
                      <span className="font-extrabold text-slate-900">
                        {log.commenter_name || "Seguidor"}
                      </span>
                      {log.matched_keyword && (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          Palavra: {log.matched_keyword}
                        </span>
                      )}
                      {topic ? (
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Assunto: {topic.title}
                        </span>
                      ) : matchedRule ? (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {matchedRule.topic_id
                            ? "Regra de assunto"
                            : "Regra Global"}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(log.created_at).toLocaleString("pt-BR")}
                    </span>
                  </div>

                  {log.comment_text && (
                    <p className="rounded-xl bg-slate-50 px-3 py-2 text-slate-700">
                      &ldquo;{log.comment_text}&rdquo;
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={log.dm_status} kind="dm" />
                    <StatusBadge
                      status={log.public_reply_status}
                      kind="public"
                    />
                    {log.error_message && (
                      <span className="text-[11px] font-semibold text-rose-700">
                        {log.error_message}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // mode === "settings" -> Configurações > Auto-DM (Comentários)
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {schemaWarning}

      {/* Bloco Principal: Opt-in opcional */}
      <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Auto-DM por Comentário (Instagram Direct &amp; Facebook Messenger)
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Recurso opcional: quando ativado, envia o link clicável no privado
              (Direct/Messenger) e responde publicamente no comentário de quem
              comentar suas palavras-chave.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenMonitor && (
              <button
                type="button"
                onClick={onOpenMonitor}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Ver Aba Comentários →
              </button>
            )}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                void postAction(
                  "toggle_enabled",
                  { enabled: !state?.enabled },
                  !state?.enabled
                    ? "Automação de Comentários ativada para esta empresa!"
                    : "Automação de Comentários desligada."
                )
              }
              className={`rounded-xl px-4 py-2 text-xs font-extrabold shadow-xs transition disabled:opacity-60 ${
                state?.enabled
                  ? "border border-emerald-300 bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-slate-300 bg-slate-200 text-slate-800 hover:bg-slate-300"
              }`}
            >
              {busyAction === "toggle_enabled"
                ? "Salvando..."
                : state?.enabled
                  ? "Ativado (Clique p/ desligar)"
                  : "Desligado (Clique p/ ativar)"}
            </button>
          </div>
        </div>

        {/* Bloco recolhível: Configuração do Webhook na Meta */}
        <div className="space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/40 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setWebhookSectionOpen((p) => !p)}
              className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
            >
              <span className="font-extrabold uppercase tracking-wider text-cyan-900">
                Configuração do Webhook na Meta
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  state?.hasMetaToken && state.fbPageId
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {state?.hasMetaToken && state.fbPageId
                  ? "Meta conectada"
                  : "Conecte Meta em Integrações"}
              </span>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <PdfGuideButton
                guide={INTEGRATION_GUIDES.comment_automation}
                size="xs"
              />
              <button
                type="button"
                onClick={() => setWebhookSectionOpen((p) => !p)}
                className="rounded-lg border border-cyan-200 bg-white px-2.5 py-1 text-[11px] font-bold text-cyan-900 hover:bg-cyan-50"
              >
                {webhookSectionOpen ? "Encolher ▲" : "Estender ▼"}
              </button>
            </div>
          </div>

          {webhookSectionOpen && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="rounded-xl border border-cyan-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">
                    URL do Callback Webhook (cole na Meta)
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <code className="truncate font-mono text-[11px] text-slate-900">
                      {state?.webhookUrl ||
                        "https://social.pilotflow.com.br/api/meta/webhook"}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          state?.webhookUrl ||
                            "https://social.pilotflow.com.br/api/meta/webhook"
                        );
                        setCopiedWebhook(true);
                        setTimeout(() => setCopiedWebhook(false), 2000);
                      }}
                      className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedWebhook ? "Copiado!" : "Copiar"}
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-cyan-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">
                    Verify Token no servidor
                  </p>
                  <p className="mt-1 text-[11px] font-bold text-slate-800">
                    {state?.verifyTokenConfigured
                      ? "Configurado (META_WEBHOOK_VERIFY_TOKEN)"
                      : "Pendente — defina META_WEBHOOK_VERIFY_TOKEN na Vercel/.env"}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[220px] flex-1">
                  <label className="block text-[11px] font-bold text-slate-700">
                    App Secret do App Meta (opcional — validação HMAC)
                    {state?.hasAppSecret && (
                      <span className="ml-1.5 text-emerald-700">(Salvo)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={appSecretInput}
                    onChange={(e) => setAppSecretInput(e.target.value)}
                    placeholder="Cole o App Secret caso use app próprio por cliente..."
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    const ok = await postAction(
                      "toggle_enabled",
                      { appSecret: appSecretInput.trim() || null },
                      "Configuração de segurança do Webhook salva!"
                    );
                    if (ok) setAppSecretInput("");
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                >
                  Salvar Secret
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || !state?.hasMetaToken || !state.fbPageId}
                  onClick={() =>
                    void postAction(
                      "subscribe_page",
                      {},
                      "Página inscrita nos eventos feed e messages da Meta!"
                    )
                  }
                  className="rounded-xl bg-cyan-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-cyan-800 disabled:opacity-50"
                >
                  {busyAction === "subscribe_page"
                    ? "Inscrevendo..."
                    : "Inscrever Página no Webhook"}
                </button>
              </div>
              <p className="text-[11px] text-cyan-950">
                No Meta for Developers do seu App, assine o campo{" "}
                <code>comments</code> em <strong>Instagram</strong> e{" "}
                <code>feed</code> em <strong>Page</strong>, e garanta as
                permissões <code>instagram_manage_messages</code> e{" "}
                <code>pages_messaging</code> no token permanente.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Formulário de Regra (Global ou por Assunto/Produto) */}
      <form
        onSubmit={(e) => void handleSaveRule(e)}
        className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            {editingRuleId
              ? "Editar Regra de Palavra-Chave & Resposta"
              : "Nova Regra de Palavra-Chave & Resposta"}
          </h3>
          {editingRuleId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Cancelar edição
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Onde aplicar esta regra (Global ou por Assunto)
            </label>
            <select
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
            >
              <option value="">
                Global (qualquer post desta empresa sem regra própria)
              </option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  Assunto: {t.title}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[10px] text-slate-500">
              Regras ligadas a um Assunto têm prioridade sobre a regra Global e
              permitem enviar um link específico para cada produto/serviço.
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">
              Gatilho do comentário
            </label>
            <select
              value={matchMode}
              onChange={(e) =>
                setMatchMode(
                  e.target.value === "ANY" ? "ANY" : "KEYWORDS"
                )
              }
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900"
            >
              <option value="KEYWORDS">
                Quando comentar palavras-chave específicas
              </option>
              <option value="ANY">Em qualquer comentário do post</option>
            </select>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-xs font-bold text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={applyInstagram}
                  onChange={(e) => setApplyInstagram(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Instagram (Direct)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={applyFacebook}
                  onChange={(e) => setApplyFacebook(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                Facebook (Messenger)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                Regra ativa
              </label>
            </div>
          </div>
        </div>

        {matchMode === "KEYWORDS" && (
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Palavras-chave (separadas por vírgula — ignora acentos e maiúsculas)
            </label>
            <input
              type="text"
              value={keywordsText}
              onChange={(e) => setKeywordsText(e.target.value)}
              placeholder="Ex: EU QUERO, LINK, VALOR, PREÇO, ORÇAMENTO"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700">
            Mensagem privada (enviada no Direct do Instagram e no Messenger do Facebook)
          </label>
          <textarea
            rows={3}
            required
            value={dmMessage}
            onChange={(e) => setDmMessage(e.target.value)}
            placeholder="Oi! Aqui está o link que você pediu..."
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Link clicável (Site ou WhatsApp)
            </label>
            <input
              type="url"
              value={ctaUrl}
              onChange={(e) => setCtaUrl(e.target.value)}
              placeholder="https://seusite.com.br ou https://wa.me/55..."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700">
              Texto do botão no Messenger (Facebook)
            </label>
            <input
              type="text"
              maxLength={20}
              value={ctaButtonLabel}
              onChange={(e) => setCtaButtonLabel(e.target.value)}
              placeholder="Acessar link"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
            />
            <span className="mt-1 block text-[10px] text-slate-500">
              No Messenger o link vai como botão clicável; no Direct do Instagram
              vai clicável na mensagem.
            </span>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <label className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800">
            <input
              type="checkbox"
              checked={replyPublicEnabled}
              onChange={(e) => setReplyPublicEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
            />
            Responder também publicamente embaixo do comentário da pessoa
          </label>
          {replyPublicEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Resposta pública no Instagram
                </label>
                <input
                  type="text"
                  value={publicReplyIg}
                  onChange={(e) => setPublicReplyIg(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Resposta pública no Facebook
                </label>
                <input
                  type="text"
                  value={publicReplyFb}
                  onChange={(e) => setPublicReplyFb(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={busyAction !== null}
          className="w-full rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-3 text-xs font-extrabold text-white shadow-sm hover:opacity-95 disabled:opacity-60"
        >
          {busyAction === "save_rule"
            ? "Salvando regra..."
            : editingRuleId
              ? "Salvar Alterações da Regra"
              : "Salvar Regra de Automação"}
        </button>
      </form>

      {/* Lista de Regras Cadastradas */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900">
            Regras Cadastradas ({rules.length})
          </h3>
        </div>

        {rules.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
            Nenhuma regra cadastrada ainda. Crie uma regra Global ou específica
            por Assunto acima.
          </p>
        ) : (
          <div className="space-y-2.5">
            {rules.map((rule) => {
              const topic = rule.topic_id
                ? topicMap.get(rule.topic_id)
                : undefined;
              return (
                <div
                  key={rule.id}
                  className={`space-y-2 rounded-xl border p-4 text-xs ${
                    rule.is_active
                      ? "border-slate-200 bg-slate-50/50"
                      : "border-slate-200 bg-slate-100/70 opacity-75"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                          topic
                            ? "bg-amber-100 text-amber-900"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {topic
                          ? `Assunto: ${topic.title}`
                          : rule.topic_id
                            ? "Assunto removido"
                            : "Global (Todos os posts)"}
                      </span>
                      {rule.apply_instagram && (
                        <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-[10px] font-bold text-fuchsia-800">
                          Instagram Direct
                        </span>
                      )}
                      {rule.apply_facebook && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                          Facebook Messenger
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          rule.is_active
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {rule.is_active ? "Ativa" : "Pausada"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startEditRule(rule)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void postAction(
                            "delete_rule",
                            { id: rule.id },
                            "Regra removida."
                          )
                        }
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] font-semibold text-slate-700">
                    Gatilho:{" "}
                    {rule.match_mode === "ANY"
                      ? "Qualquer comentário"
                      : rule.keywords_json.join(", ") || "—"}
                  </p>
                  <p className="text-slate-700">
                    <strong>Privado:</strong> {rule.dm_message}{" "}
                    {rule.cta_url && (
                      <span className="font-mono text-indigo-700">
                        ({rule.cta_url})
                      </span>
                    )}
                  </p>
                  {rule.reply_public_enabled && (
                    <p className="text-[11px] text-slate-500">
                      <strong>Resposta pública:</strong> IG: &ldquo;
                      {rule.public_reply_ig}&rdquo; • FB: &ldquo;
                      {rule.public_reply_fb}&rdquo;
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
