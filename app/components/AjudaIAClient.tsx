"use client";

import { useEffect, useRef, useState } from "react";
import {
  AssistantChatMessage,
  AssistantNavigationTarget,
  AssistantTopicDraft,
  ONBOARDING_DAILY_LIMIT,
} from "@/lib/assistant-knowledge";
import { AIProvider, CompanyIntegrationsPublic } from "@/lib/types";

const TAB_LABELS: Record<AssistantNavigationTarget, string> = {
  dashboard: "Dashboard",
  topics: "Assuntos & Produtos",
  studio: "Estúdio Manual",
  brand: "Identidade Visual",
  integrations: "Integrações",
  history: "Histórico de Posts",
  campaigns: "Campanhas",
  support: "Suporte",
};

const PROVIDER_SETUP_INFO: Record<
  AIProvider,
  {
    name: string;
    badge: string;
    url: string;
    urlLabel: string;
    placeholder: string;
    steps: string[];
  }
> = {
  GEMINI: {
    name: "Google Gemini",
    badge: "Recomendado",
    url: "https://aistudio.google.com/apikey",
    urlLabel: "Abrir Google AI Studio →",
    placeholder: "Cole sua chave Gemini (ex: AIzaSy...)",
    steps: [
      "Acesse o Google AI Studio com sua conta Google.",
      "Clique em Get API key -> Create API key.",
      "Copie a chave (AIza...), cole abaixo e clique em Testar e Validar.",
    ],
  },
  OPENAI: {
    name: "OpenAI (ChatGPT)",
    badge: "Pré-pago",
    url: "https://platform.openai.com/api-keys",
    urlLabel: "Abrir OpenAI API Keys →",
    placeholder: "Cole sua chave OpenAI (ex: sk-proj-...)",
    steps: [
      "Acesse OpenAI API Keys e crie uma Secret Key.",
      "Confirme se há saldo em Billing na conta OpenAI.",
      "Cole a chave abaixo e clique em Testar e Validar.",
    ],
  },
  CLAUDE: {
    name: "Anthropic Claude",
    badge: "Opcional",
    url: "https://console.anthropic.com/settings/keys",
    urlLabel: "Abrir Anthropic Console →",
    placeholder: "Cole sua chave Claude (ex: sk-ant-...)",
    steps: [
      "Acesse o Console da Anthropic e crie uma API Key.",
      "Confirme se há créditos em Billing na sua conta.",
      "Cole a chave abaixo e clique em Testar e Validar.",
    ],
  },
};

export type AssistantStorageScope = "onboarding" | "system";

const STORAGE_PREFIX = "pilotflow_ajuda_ia_v1";
const OPEN_STORAGE_PREFIX = "pilotflow_ajuda_ia_open_v1";

function getMessagesStorageKey(companyId: string, scope: AssistantStorageScope): string {
  return `${STORAGE_PREFIX}:${companyId}:${scope}`;
}

export function loadStoredAssistantMessages(
  companyId: string,
  scope: AssistantStorageScope
): AssistantChatMessage[] | null {
  if (typeof window === "undefined" || !companyId) return null;
  try {
    const raw = window.localStorage.getItem(getMessagesStorageKey(companyId, scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid = parsed.filter(
      (item): item is AssistantChatMessage =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as AssistantChatMessage).id === "string" &&
        ((item as AssistantChatMessage).role === "user" ||
          (item as AssistantChatMessage).role === "assistant") &&
        typeof (item as AssistantChatMessage).content === "string"
    );
    return valid.length > 0 ? valid.slice(-80) : null;
  } catch {
    return null;
  }
}

export function saveStoredAssistantMessages(
  companyId: string,
  scope: AssistantStorageScope,
  msgs: AssistantChatMessage[]
): void {
  if (typeof window === "undefined" || !companyId) return;
  try {
    window.localStorage.setItem(
      getMessagesStorageKey(companyId, scope),
      JSON.stringify(msgs.slice(-80))
    );
  } catch {
    // Ignora quota/modo privado sem quebrar a interface
  }
}

export function clearStoredAssistantMessages(
  companyId: string,
  scope: AssistantStorageScope
): void {
  if (typeof window === "undefined" || !companyId) return;
  try {
    window.localStorage.removeItem(getMessagesStorageKey(companyId, scope));
  } catch {
    // noop
  }
}

export function loadStoredAssistantOpen(companyId: string): boolean {
  if (typeof window === "undefined" || !companyId) return false;
  try {
    return window.localStorage.getItem(`${OPEN_STORAGE_PREFIX}:${companyId}`) === "1";
  } catch {
    return false;
  }
}

export function saveStoredAssistantOpen(companyId: string, open: boolean): void {
  if (typeof window === "undefined" || !companyId) return;
  try {
    window.localStorage.setItem(
      `${OPEN_STORAGE_PREFIX}:${companyId}`,
      open ? "1" : "0"
    );
  } catch {
    // noop
  }
}

export function createInitialAssistantMessages(
  companyName: string,
  hasClientKey: boolean
): AssistantChatMessage[] {
  if (!hasClientKey) {
    return [
      {
        id: "init-onboarding",
        role: "assistant",
        modeUsed: "ONBOARDING_PILOTFLOW",
        providerLabel: "Modo Onboarding PilotFlow",
        content: `Olá! Bem-vindo(a) ao Social PilotFlow SaaS (${companyName}).\n\nAntes de abrir o painel principal, seu 1º passo obrigatório é ativar sua própria chave de API usando a IA de sua preferência:\n• Google Gemini\n• OpenAI (ChatGPT)\n• Anthropic Claude\n\nClique em uma das opções acima aqui no chat para eu te guiar no passo a passo da IA escolhida! Assim que você validar sua chave ao lado, o botão "Iniciar Sistema" será liberado e eu continuo com você dentro do sistema usando a sua própria IA.`,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  return [
    {
      id: "init-client",
      role: "assistant",
      modeUsed: "CLIENT_OWN_KEY",
      providerLabel: "Sua Chave de IA",
      content: `Bem-vindo(a) ao Social PilotFlow SaaS, ${companyName}! Sua chave de IA já está ativa e o sistema liberado.\n\nPróximos passos recomendados para deixar tudo pronto:\n1. Identidade Visual — cadastre sua logo, cores e CTA padrão.\n2. Instagram & Facebook (Meta) — conecte Token Meta, IG User ID e FB Page ID.\n3. Cloudflare R2 — configure seu bucket público para hospedar as artes.\n4. TikTok (opcional) — conecte sua conta em 1 clique.\n5. Assuntos & Prompts — crie suas categorias e seu 1º assunto automático.\n\nClique em uma das opções acima para ver o passo a passo completo ou pergunte o que falta na sua empresa!`,
      createdAt: new Date().toISOString(),
    },
  ];
}

export function AjudaIAClient({
  variant,
  companyId,
  companyName,
  integrations,
  messages,
  setMessages,
  isOpen = false,
  onOpenChange,
  onKeyActivated,
  onStartSystem,
  keyValidatedThisSession = false,
  isPreviewMode = false,
  onExitPreview,
  onLogout,
  onNavigateTab,
  onApplyTopicDraft,
}: {
  variant: "onboarding_gate" | "panel";
  companyId: string;
  companyName: string;
  integrations: CompanyIntegrationsPublic;
  messages: AssistantChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<AssistantChatMessage[]>>;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onKeyActivated?: (nextIntegrations: CompanyIntegrationsPublic) => void;
  onStartSystem?: () => void;
  keyValidatedThisSession?: boolean;
  isPreviewMode?: boolean;
  onExitPreview?: () => void;
  onLogout?: () => void;
  onNavigateTab?: (tab: AssistantNavigationTarget) => void;
  onApplyTopicDraft?: (draft: AssistantTopicDraft) => Promise<void> | void;
}) {
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [remainingOnboarding, setRemainingOnboarding] = useState<number | null>(
    ONBOARDING_DAILY_LIMIT
  );

  // Estado do formulário de ativação de chave (usado na Tela Inicial)
  const [selectedProvider, setSelectedProvider] = useState<AIProvider>("GEMINI");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [validatingKey, setValidatingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const INITIAL_VISIBLE_MESSAGES = 8;
  const LOAD_MORE_STEP = 8;
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_MESSAGES);
  const [applyingDraftId, setApplyingDraftId] = useState<string | null>(null);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const prevScrollHeightRef = useRef<number | null>(null);
  const prevMsgCountRef = useRef(messages.length);
  const prevOpenRef = useRef(isOpen);

  const hasSavedClientKey = Boolean(
    integrations.has_gemini_key ||
    integrations.has_openai_key ||
    integrations.has_anthropic_key
  );

  const hiddenMessagesCount = Math.max(0, messages.length - visibleCount);
  const visibleMessages =
    hiddenMessagesCount > 0 ? messages.slice(hiddenMessagesCount) : messages;

  // Ao abrir o chat ou trocar empresa/variante, volta à janela mais recente e abre direto no fim (sem rolar de cima a baixo)
  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;

    if (justOpened || variant === "onboarding_gate") {
      setVisibleCount(INITIAL_VISIBLE_MESSAGES);
      requestAnimationFrame(() => {
        const el = listContainerRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    }
  }, [isOpen, variant, companyId]);

  // Ao chegar nova mensagem, vai direto para a mensagem mais recente
  useEffect(() => {
    if (messages.length !== prevMsgCountRef.current) {
      const grew = messages.length > prevMsgCountRef.current;
      prevMsgCountRef.current = messages.length;
      if (messages.length <= INITIAL_VISIBLE_MESSAGES) {
        setVisibleCount(INITIAL_VISIBLE_MESSAGES);
      }
      if (grew) {
        requestAnimationFrame(() => {
          const el = listContainerRef.current;
          if (el) el.scrollTop = el.scrollHeight;
        });
      }
    }
  }, [messages.length]);

  // Ao carregar mensagens antigas para cima, mantém a âncora visual sem pulo na tela
  useEffect(() => {
    const prevH = prevScrollHeightRef.current;
    const el = listContainerRef.current;
    if (prevH !== null && el) {
      prevScrollHeightRef.current = null;
      const diff = el.scrollHeight - prevH;
      if (diff > 0) {
        el.scrollTop += diff;
      }
    }
  }, [visibleCount]);

  function loadOlderMessages() {
    if (hiddenMessagesCount <= 0) return;
    const el = listContainerRef.current;
    if (el && prevScrollHeightRef.current === null) {
      prevScrollHeightRef.current = el.scrollHeight;
    }
    setVisibleCount((prev) => Math.min(messages.length, prev + LOAD_MORE_STEP));
  }

  function handleMessagesScroll() {
    const el = listContainerRef.current;
    if (!el || hiddenMessagesCount <= 0) return;
    if (el.scrollTop <= 36) {
      loadOlderMessages();
    }
  }

  const service7Pref = integrations.ai_service_preferences?.assistant_chat;
  const activeClientKeyLabel = service7Pref
    ? `${service7Pref.provider} · ${service7Pref.model}`
    : integrations.has_gemini_key
      ? `Google Gemini (${integrations.gemini_key_mask || "Ativa"})`
      : integrations.has_openai_key
        ? `OpenAI (${integrations.openai_key_mask || "Ativa"})`
        : integrations.has_anthropic_key
          ? `Anthropic Claude (${integrations.anthropic_key_mask || "Ativa"})`
          : "Sua Chave de IA";

  async function handleSendQuestion(customPrompt?: string) {
    const text = (customPrompt ?? input).trim();
    if (!text || sending) return;

    setChatError(null);
    if (!customPrompt) setInput("");

    const userMsg: AssistantChatMessage = {
      id: `usr-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSending(true);

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          message: text,
          history: messages.slice(-12).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = (await res.json()) as {
        reply?: string;
        mode?: "ONBOARDING_PILOTFLOW" | "CLIENT_OWN_KEY";
        providerLabel?: string;
        remainingOnboardingToday?: number | null;
        suggestedTab?: AssistantNavigationTarget | null;
        topicDraft?: AssistantTopicDraft | null;
        error?: string;
      };

      if (typeof data.remainingOnboardingToday === "number") {
        setRemainingOnboarding(data.remainingOnboardingToday);
      }

      if (!res.ok) {
        throw new Error(data.error || "Não foi possível obter resposta agora.");
      }

      const aiMsg: AssistantChatMessage = {
        id: `ai-${Date.now()}`,
        role: "assistant",
        content: data.reply || "Pronto! Como posso ajudar mais?",
        modeUsed: data.mode,
        providerLabel: data.providerLabel,
        suggestedTab: data.suggestedTab || null,
        topicDraft: data.topicDraft || null,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Erro ao consultar a Ajuda IA."
      );
    } finally {
      setSending(false);
    }
  }

  async function handleValidateAndSaveKey(e: React.FormEvent) {
    e.preventDefault();
    if (validatingKey) return;
    const cleanKey = apiKeyInput.trim();
    if (!cleanKey) {
      setKeyStatus({
        type: "error",
        text: "Cole sua chave de API antes de testar.",
      });
      return;
    }

    setValidatingKey(true);
    setKeyStatus(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "validate_and_save_ai_key",
          companyId,
          provider: selectedProvider,
          apiKey: cleanKey,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        integrations?: CompanyIntegrationsPublic;
        error?: string;
      };

      if (!res.ok || !data.integrations) {
        throw new Error(
          data.error || "Não foi possível validar essa chave de IA."
        );
      }

      setApiKeyInput("");
      setKeyStatus({
        type: "success",
        text: `${data.message || "Chave validada e ativa!"} Agora clique em "Iniciar Sistema →".`,
      });
      onKeyActivated?.(data.integrations);

      setMessages((prev) => [
        ...prev,
        {
          id: `sys-ready-${Date.now()}`,
          role: "assistant",
          modeUsed: "CLIENT_OWN_KEY",
          providerLabel: `Sua Chave · ${selectedProvider}`,
          content: `Excelente! Sua chave ${PROVIDER_SETUP_INFO[selectedProvider].name} foi testada, validada e salva com sucesso.\n\nO Modo Onboarding do PilotFlow foi encerrado — clique no botão "Iniciar Sistema →" ao lado para abrir seu painel e continuar comigo usando sua própria IA.`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setKeyStatus({
        type: "error",
        text:
          err instanceof Error ? err.message : "Falha ao testar chave de IA.",
      });
    } finally {
      setValidatingKey(false);
    }
  }

  async function handleApplyDraft(msg: AssistantChatMessage) {
    if (!msg.topicDraft || !onApplyTopicDraft) return;
    setApplyingDraftId(msg.id);
    try {
      await onApplyTopicDraft(msg.topicDraft);
      onOpenChange?.(false);
    } finally {
      setApplyingDraftId(null);
    }
  }

  const quickChips: Array<{
    label: string;
    prompt: string;
    selectProvider?: AIProvider;
  }> =
    variant === "onboarding_gate"
      ? [
        {
          label: "Quero usar Google Gemini",
          prompt:
            "Quero usar Google Gemini. Me dê o passo a passo completo para criar e ativar minha chave.",
          selectProvider: "GEMINI",
        },
        {
          label: "Quero usar OpenAI (ChatGPT)",
          prompt:
            "Quero usar OpenAI (ChatGPT). Me dê o passo a passo completo para criar minha chave e conferir o saldo.",
          selectProvider: "OPENAI",
        },
        {
          label: "Quero usar Anthropic Claude",
          prompt:
            "Quero usar Anthropic Claude. Me dê o passo a passo completo para criar minha chave e ativar.",
          selectProvider: "CLAUDE",
        },
        {
          label: "Comparar as 3 IAs (preço e uso)",
          prompt:
            "Compare Google Gemini, OpenAI e Anthropic Claude para eu escolher a melhor para o meu negócio.",
        },
      ]
      : [
        {
          label: "O que falta configurar?",
          prompt: "O que falta configurar na minha empresa?",
        },
        {
          label: "1. Identidade Visual",
          prompt:
            "Me dê o passo a passo para configurar a Identidade Visual (logo, cores e CTA).",
        },
        {
          label: "2. Instagram & Facebook (Meta)",
          prompt:
            "Me dê o passo a passo para conectar Instagram e Facebook (Token Meta, IG User ID e FB Page ID).",
        },
        {
          label: "3. Cloudflare R2 (Imagens)",
          prompt:
            "Me dê o passo a passo completo para configurar o Cloudflare R2 público.",
        },
        {
          label: "4. Conectar TikTok (1 Clique)",
          prompt:
            "Me dê o passo a passo completo para conectar a conta do TikTok.",
        },
        {
          label: "5. Criar Assunto e Prompt",
          prompt:
            "Me ajude a criar um Assunto e Prompt personalizado para o meu negócio.",
        },
      ];

  const renderChatBody = (compactHeight: boolean) => (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Atalhos rápidos */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3 py-2.5">
        {quickChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={sending}
            onClick={() => {
              if (chip.selectProvider) {
                setSelectedProvider(chip.selectProvider);
                setKeyStatus(null);
              }
              void handleSendQuestion(chip.prompt);
            }}
            className="rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Lista de mensagens (abre direto nas mais novas e carrega anteriores ao rolar para cima) */}
      <div
        ref={listContainerRef}
        onScroll={handleMessagesScroll}
        className={`flex-1 space-y-3 overflow-y-auto p-3.5 ${compactHeight ? "max-h-[48vh] min-h-[260px]" : "min-h-[320px] max-h-[430px]"
          }`}
      >
        {hiddenMessagesCount > 0 && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={loadOlderMessages}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            >
              ↑ Role para cima ou clique para carregar anteriores ({hiddenMessagesCount})
            </button>
          </div>
        )}
        {visibleMessages.map((msg) => {
          const isUser = msg.role === "user";
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${isUser
                    ? "bg-indigo-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-800"
                  }`}
              >
                {!isUser &&
                  msg.providerLabel &&
                  !(variant === "panel" && msg.modeUsed === "ONBOARDING_PILOTFLOW") && (
                    <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">
                      {msg.providerLabel}
                    </div>
                  )}
                <div className="whitespace-pre-line">{msg.content}</div>

                {/* Botão de navegação sugerida (apenas quando já dentro do sistema) */}
                {!isUser &&
                  variant === "panel" &&
                  msg.suggestedTab &&
                  onNavigateTab && (
                    <div className="mt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateTab(msg.suggestedTab!);
                          onOpenChange?.(false);
                        }}
                        className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-extrabold text-indigo-800 hover:bg-indigo-100"
                      >
                        Abrir {TAB_LABELS[msg.suggestedTab]} →
                      </button>
                    </div>
                  )}

                {/* Card estruturado de Assunto & Prompt (1 clique) */}
                {!isUser && variant === "panel" && msg.topicDraft && (
                  <div className="mt-3 space-y-1.5 rounded-xl border border-emerald-200 bg-white p-3 text-[11px] text-slate-700">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-extrabold uppercase tracking-wider text-emerald-700">
                        Sugestão de Assunto Pronta
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        Categoria: {msg.topicDraft.category_name}
                      </span>
                    </div>
                    <p className="font-extrabold text-slate-900">
                      {msg.topicDraft.title}
                    </p>
                    {msg.topicDraft.offer_price && (
                      <p className="text-[10px] font-bold text-emerald-700">
                        Oferta: {msg.topicDraft.offer_price}
                      </p>
                    )}
                    <p className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
                      {msg.topicDraft.prompt_instructions}
                    </p>
                    {onApplyTopicDraft && (
                      <button
                        type="button"
                        disabled={applyingDraftId === msg.id}
                        onClick={() => void handleApplyDraft(msg)}
                        className="mt-1 w-full rounded-xl bg-emerald-600 px-3 py-2 text-center text-[11px] font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {applyingDraftId === msg.id
                          ? "Preenchendo..."
                          : "Preencher na aba Assuntos →"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex items-start">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-500">
              Ajuda IA pensando...
            </div>
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      {chatError && (
        <div className="mx-3 mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800">
          {chatError}
        </div>
      )}

      {/* Formulário de pergunta */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendQuestion();
        }}
        className="flex items-center gap-2 border-t border-slate-200 bg-white p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pergunte como configurar ou criar um assunto..."
          maxLength={1500}
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 focus:bg-white"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          Enviar
        </button>
      </form>
    </div>
  );

  // ==================== MODO 1: TELA INICIAL DE ATIVAÇÃO ====================
  if (variant === "onboarding_gate") {
    const provInfo = PROVIDER_SETUP_INFO[selectedProvider];
    const canStart = hasSavedClientKey && (keyValidatedThisSession || isPreviewMode);

    return (
      <div className="min-h-screen bg-slate-50 pb-10">
        <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 md:px-8">
            <div className="flex items-center gap-3">
              <img
                src="/logo-pilotflow.jpg"
                alt="Social PilotFlow SaaS"
                className="h-10 w-10 rounded-xl border border-slate-200 bg-white object-cover shadow-xs"
              />
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Social PilotFlow SaaS
                </p>
                <p className="text-xs text-slate-500">
                  Empresa:{" "}
                  <strong className="text-indigo-700">{companyName}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isPreviewMode && onExitPreview && (
                <button
                  type="button"
                  onClick={onExitPreview}
                  className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
                >
                  Voltar ao Painel Admin
                </button>
              )}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Sair
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 pt-6 md:px-8">
          <div className="mb-5 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-cyan-50 p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-block rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-800">
                  Passo 1 Obrigatório · Ativação Inicial
                </span>
                <h1 className="mt-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  Conecte sua própria Chave de IA para liberar o sistema
                </h1>
                <p className="mt-1 text-xs text-slate-600">
                  Para garantir total autonomia e controle dos seus custos, teste
                  e valide sua chave de API (Gemini, OpenAI ou Claude). Assim
                  que ela funcionar, o botão{" "}
                  <strong>Iniciar Sistema →</strong> será liberado e sua{" "}
                  <strong>Ajuda IA</strong> continuará com você na sua própria
                  conta.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Coluna Esquerda: Ativação e Teste Real da Chave */}
            <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              <div className="space-y-4">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    1. Escolha seu provedor de IA
                  </h2>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {(["GEMINI", "OPENAI", "CLAUDE"] as AIProvider[]).map(
                      (prov) => {
                        const active = selectedProvider === prov;
                        return (
                          <button
                            key={prov}
                            type="button"
                            onClick={() => {
                              setSelectedProvider(prov);
                              setKeyStatus(null);
                            }}
                            className={`rounded-xl border px-2 py-2 text-center text-[11px] font-extrabold transition ${active
                                ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                              }`}
                          >
                            <div>
                              {prov === "GEMINI"
                                ? "Gemini"
                                : prov === "OPENAI"
                                  ? "OpenAI"
                                  : "Claude"}
                            </div>
                            <div className="mt-0.5 text-[9px] font-bold opacity-75">
                              {PROVIDER_SETUP_INFO[prov].badge}
                            </div>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-800">
                      Como pegar sua chave {provInfo.name}:
                    </span>
                    <a
                      href={provInfo.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-extrabold text-indigo-600 underline hover:text-indigo-800"
                    >
                      {provInfo.urlLabel}
                    </a>
                  </div>
                  <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] text-slate-600">
                    {provInfo.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>

                <form onSubmit={handleValidateAndSaveKey} className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700">
                      2. Cole sua chave API ({provInfo.name})
                    </label>
                    <input
                      type="password"
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      placeholder={provInfo.placeholder}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={validatingKey}
                    className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-extrabold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-60"
                  >
                    {validatingKey
                      ? "Testando conexão na API..."
                      : "Testar e Validar Chave"}
                  </button>
                </form>

                {keyStatus && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${keyStatus.type === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                      }`}
                  >
                    {keyStatus.text}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 pt-4">
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => onStartSystem?.()}
                  className={`w-full rounded-xl px-4 py-3 text-sm font-extrabold shadow-sm transition ${canStart
                      ? "bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 text-white hover:opacity-95"
                      : "cursor-not-allowed bg-slate-200 text-slate-500"
                    }`}
                >
                  {canStart
                    ? "Iniciar Sistema →"
                    : "Teste e valide sua chave para Iniciar Sistema"}
                </button>
                <p className="mt-2 text-center text-[10px] text-slate-500">
                  Suas chaves ficam criptografadas em AES-256 no servidor.
                </p>
              </div>
            </section>

            {/* Coluna Direita: Chat PilotFlow Modo Onboarding */}
            <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold">Ajuda IA</span>
                    {!hasSavedClientKey && (
                      <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold text-cyan-200 ring-1 ring-cyan-400/40">
                        Modo Onboarding (PilotFlow)
                      </span>
                    )}
                    {hasSavedClientKey && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-emerald-400/40">
                        Conectada · {activeClientKeyLabel}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    {!hasSavedClientKey
                      ? "Tire dúvidas para gerar sua chave e configurar o painel"
                      : "Pronta para continuar com você usando sua própria chave!"}
                  </p>
                </div>
                {!hasSavedClientKey && remainingOnboarding !== null && (
                  <span className="text-[10px] font-bold text-slate-300">
                    {remainingOnboarding}/{ONBOARDING_DAILY_LIMIT} msgs hoje
                  </span>
                )}
              </div>

              {renderChatBody(false)}
            </section>
          </div>
        </main>
      </div>
    );
  }

  // ==================== MODO 2: BOTÃO + PAINEL FLUTUANTE NO SISTEMA ====================
  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={() => onOpenChange?.(true)}
          aria-label="Abrir Ajuda IA"
          className="fixed bottom-20 right-4 z-30 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-indigo-500/30 transition hover:scale-[1.02] sm:bottom-5 sm:right-6"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px]">
            IA
          </span>
          <span>Ajuda IA</span>
        </button>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-label="Ajuda IA"
          className="fixed bottom-16 right-2 left-2 z-40 flex max-h-[82vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:left-auto sm:bottom-5 sm:right-6 sm:w-[430px]"
        >
          <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-extrabold">Ajuda IA</span>
                <span className="truncate rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-emerald-400/40">
                  {activeClientKeyLabel}
                </span>
              </div>
              <p className="truncate text-[10px] text-slate-300">
                Integrações (Meta, R2, TikTok) e Criação de Assuntos
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      typeof window !== "undefined" &&
                      !window.confirm(
                        "Deseja limpar o histórico desta conversa e recomeçar das opções iniciais?"
                      )
                    ) {
                      return;
                    }
                    const fresh = createInitialAssistantMessages(companyName, true);
                    saveStoredAssistantMessages(companyId, "system", fresh);
                    setMessages(fresh);
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-300 hover:bg-slate-700 hover:text-white"
                  title="Limpar conversa"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange?.(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
              >
                Fechar
              </button>
            </div>
          </div>

          {renderChatBody(true)}
        </div>
      )}
    </>
  );
}
