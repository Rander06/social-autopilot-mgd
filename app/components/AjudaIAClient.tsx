"use client";

import { useEffect, useRef, useState } from "react";
import {
  AssistantChatMessage,
  AssistantNavigationTarget,
  AssistantTopicDraft,
  ONBOARDING_DAILY_LIMIT,
} from "@/lib/assistant-knowledge";
import { AIProvider, CompanyIntegrationsPublic } from "@/lib/types";
import {
  getAiProviderGuide,
  INTEGRATION_GUIDES,
} from "@/lib/integration-guides";
import {
  DoubleConfirmDeleteModal,
  DoubleConfirmRequest,
} from "./DoubleConfirmDeleteModal";
import { PdfGuideButton } from "./PdfGuideButton";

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
      "Copie a chave da Gemini API (AIza...), cole abaixo e clique em Testar e Validar. Evite chaves do Vertex AI Express (AQ...).",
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

async function parseJsonResponseSafe<T>(res: Response): Promise<T> {
  const raw = await res.text();
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 504 || /an error occurred|timeout|gateway/i.test(raw)) {
      throw new Error(
        "O servidor demorou para responder (tempo limite / alta demanda na API). Tente novamente em alguns segundos."
      );
    }
    throw new Error(
      `Resposta inesperada do servidor (HTTP ${res.status}). Tente novamente.`
    );
  }
}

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
    const sanitized = msgs.slice(-80).map((m) => {
      if (!m.ephemeralImagePreview) return m;
      const { ephemeralImagePreview: _ignored, ...rest } = m;
      void _ignored;
      return rest;
    });
    window.localStorage.setItem(
      getMessagesStorageKey(companyId, scope),
      JSON.stringify(sanitized)
    );
  } catch {
    // Ignora quota/modo privado sem quebrar a interface
  }
}

async function compressEphemeralImage(file: File): Promise<{
  dataUrl: string;
  name: string;
}> {
  const MAX_EDGE = 1280;
  const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Falha ao ler imagem."));
      reader.readAsDataURL(blob);
    });

  const rawDataUrl = await readAsDataUrl(file);
  if (file.type === "image/gif" || typeof document === "undefined") {
    return { dataUrl: rawDataUrl, name: file.name || "print.png" };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Imagem inválida."));
      el.src = rawDataUrl;
    });

    const scale = Math.min(1, MAX_EDGE / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { dataUrl: rawDataUrl, name: file.name || "print.jpg" };
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const compressedUrl = canvas.toDataURL("image/jpeg", 0.82);
    return {
      dataUrl: compressedUrl.length < rawDataUrl.length ? compressedUrl : rawDataUrl,
      name: file.name || "print.jpg",
    };
  } catch {
    return { dataUrl: rawDataUrl, name: file.name || "print.png" };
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
  hasClientKey: boolean,
  isConfigured = false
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

  if (isConfigured) {
    return [
      {
        id: "init-client-ready",
        role: "assistant",
        modeUsed: "CLIENT_OWN_KEY",
        providerLabel: "Sua Chave de IA",
        content: `Olá! Tudo pronto na ${companyName} — suas integrações principais já estão conectadas.\n\nComo posso ajudar hoje?\n• Criar ou revisar um Assunto & Prompt de alta conversão\n• Tirar dúvidas de Campanhas, BMs e Meta Ads\n• Diagnosticar algum erro (pode descrever ou anexar um print em 📷 / Ctrl+V)`,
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
  const [savingModelSwitch, setSavingModelSwitch] = useState(false);
  const [highDemandPrompt, setHighDemandPrompt] = useState<{
    text: string;
    imageDataUrl: string | null;
    imageName: string | null;
    failedProvider: AIProvider;
    failedModel: string;
    errorMessage: string;
    alternatives: Array<{
      provider: AIProvider;
      model: string;
      label: string;
      costSummary: string;
    }>;
  } | null>(null);
  const [attachedImage, setAttachedImage] = useState<{
    dataUrl: string;
    name: string;
  } | null>(null);
  const [preparingImage, setPreparingImage] = useState(false);
  const [showTokenNotice, setShowTokenNotice] = useState(false);
  const [activeChipGroup, setActiveChipGroup] = useState<
    "none" | "setup" | "growth"
  >("none");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextH = Math.min(el.scrollHeight, 140);
    el.style.height = `${Math.max(36, nextH)}px`;
    el.style.overflowY = el.scrollHeight > 140 ? "auto" : "hidden";
  }, [input]);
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
  const [onboardingStep, setOnboardingStep] = useState<1 | 2>(() => {
    const hasAi = Boolean(
      integrations.has_gemini_key ||
        integrations.has_openai_key ||
        integrations.has_anthropic_key
    );
    const hasR2 = Boolean(
      integrations.r2_account_id?.trim() &&
        integrations.r2_bucket_name?.trim() &&
        integrations.r2_public_url?.trim() &&
        integrations.has_r2_access_key &&
        integrations.has_r2_secret_key
    );
    return hasAi && !hasR2 ? 2 : 1;
  });
  const [r2AccountId, setR2AccountId] = useState(
    integrations.r2_account_id || ""
  );
  const [r2BucketName, setR2BucketName] = useState(
    integrations.r2_bucket_name || ""
  );
  const [r2PublicUrl, setR2PublicUrl] = useState(
    integrations.r2_public_url || ""
  );
  const [r2AccessKeyId, setR2AccessKeyId] = useState("");
  const [r2SecretAccessKey, setR2SecretAccessKey] = useState("");
  const [validatingR2, setValidatingR2] = useState(false);
  const [r2Status, setR2Status] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const INITIAL_VISIBLE_MESSAGES = 8;
  const LOAD_MORE_STEP = 8;
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_MESSAGES);
  const [applyingDraftId, setApplyingDraftId] = useState<string | null>(null);
  const [deleteConfirmRequest, setDeleteConfirmRequest] =
    useState<DoubleConfirmRequest | null>(null);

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
  const hasSavedClientR2 = Boolean(
    integrations.r2_account_id?.trim() &&
    integrations.r2_bucket_name?.trim() &&
    integrations.r2_public_url?.trim() &&
    integrations.has_r2_access_key &&
    integrations.has_r2_secret_key
  );

  useEffect(() => {
    setR2AccountId(integrations.r2_account_id || "");
    setR2BucketName(integrations.r2_bucket_name || "");
    setR2PublicUrl(integrations.r2_public_url || "");
  }, [
    integrations.r2_account_id,
    integrations.r2_bucket_name,
    integrations.r2_public_url,
    companyId,
  ]);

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
  const hasAnyOwnKey = Boolean(
    integrations.has_gemini_key ||
      integrations.has_openai_key ||
      integrations.has_anthropic_key
  );
  const hasMetaConfigured = Boolean(
    integrations.has_meta_token &&
      (integrations.ig_user_id?.trim() || integrations.fb_page_id?.trim())
  );
  const hasR2Configured = Boolean(
    integrations.r2_account_id?.trim() &&
      integrations.r2_bucket_name?.trim() &&
      integrations.r2_public_url?.trim() &&
      integrations.has_r2_access_key &&
      integrations.has_r2_secret_key
  );
  const hasTikTokConfigured = Boolean(integrations.has_tiktok_token);
  const isCoreConfigured = hasAnyOwnKey && hasMetaConfigured && hasR2Configured;

  useEffect(() => {
    if (
      variant === "panel" &&
      isCoreConfigured &&
      messages.length === 1 &&
      messages[0].id === "init-client"
    ) {
      const upgraded = createInitialAssistantMessages(companyName, true, true);
      setMessages(upgraded);
      saveStoredAssistantMessages(companyId, "system", upgraded);
    }
  }, [
    variant,
    isCoreConfigured,
    messages,
    companyName,
    companyId,
    setMessages,
  ]);
  const activeClientKeyLabel = service7Pref
    ? `${service7Pref.provider} · ${service7Pref.model}`
    : integrations.has_gemini_key
      ? `Google Gemini (${integrations.gemini_key_mask || "Ativa"})`
      : integrations.has_openai_key
        ? `OpenAI (${integrations.openai_key_mask || "Ativa"})`
        : integrations.has_anthropic_key
          ? `Anthropic Claude (${integrations.anthropic_key_mask || "Ativa"})`
          : "Sua Chave de IA";

  async function handleSelectEphemeralImage(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setChatError("Selecione apenas uma imagem/print (PNG, JPG ou WebP).");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setChatError("Imagem muito grande. Envie um arquivo de até 12 MB.");
      return;
    }
    setChatError(null);
    setPreparingImage(true);
    try {
      const prepared = await compressEphemeralImage(file);
      setAttachedImage(prepared);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Não foi possível ler a imagem."
      );
    } finally {
      setPreparingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSendQuestion(
    customPrompt?: string,
    options?: {
      overridePreference?: { provider: AIProvider; model: string };
      retryPayload?: {
        text: string;
        imageDataUrl: string | null;
        imageName: string | null;
      };
    }
  ) {
    const rawText = options?.retryPayload
      ? options.retryPayload.text
      : (customPrompt ?? input).trim();
    const currentAttachment = options?.retryPayload
      ? options.retryPayload.imageDataUrl
        ? {
            dataUrl: options.retryPayload.imageDataUrl,
            name: options.retryPayload.imageName || "print.png",
          }
        : null
      : customPrompt
        ? null
        : attachedImage;
    if ((!rawText && !currentAttachment) || sending) return;

    const text =
      rawText ||
      "Analise este print/imagem e me ajude a resolver o que aparece na tela.";

    setChatError(null);
    setHighDemandPrompt(null);
    if (!customPrompt && !options?.retryPayload) {
      setInput("");
      setAttachedImage(null);
    }

    const lastMsg = messages[messages.length - 1];
    const shouldAppendUserMsg =
      !options?.retryPayload ||
      !lastMsg ||
      lastMsg.role !== "user" ||
      lastMsg.content !== text;

    const baseHistory = shouldAppendUserMsg ? messages : messages.slice(0, -1);

    if (shouldAppendUserMsg) {
      const userMsg: AssistantChatMessage = {
        id: `usr-${Date.now()}`,
        role: "user",
        content: text,
        ...(currentAttachment
          ? { ephemeralImagePreview: currentAttachment.dataUrl }
          : {}),
        createdAt: new Date().toISOString(),
      };
      setMessages([...messages, userMsg]);
    }
    setSending(true);

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          message: text,
          ...(currentAttachment
            ? { image: { dataUrl: currentAttachment.dataUrl } }
            : {}),
          ...(options?.overridePreference
            ? { overridePreference: options.overridePreference }
            : {}),
          history: baseHistory.slice(-12).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = await parseJsonResponseSafe<{
        reply?: string;
        mode?: "ONBOARDING_PILOTFLOW" | "CLIENT_OWN_KEY";
        providerLabel?: string;
        remainingOnboardingToday?: number | null;
        suggestedTab?: AssistantNavigationTarget | null;
        topicDraft?: AssistantTopicDraft | null;
        error?: string;
        highDemand?: boolean;
        failedProvider?: AIProvider;
        failedModel?: string;
        alternatives?: Array<{
          provider: AIProvider;
          model: string;
          label: string;
          costSummary: string;
        }>;
      }>(res);

      if (typeof data.remainingOnboardingToday === "number") {
        setRemainingOnboarding(data.remainingOnboardingToday);
      }

      if (!res.ok) {
        if (data.highDemand && data.failedModel && data.failedProvider) {
          setHighDemandPrompt({
            text,
            imageDataUrl: currentAttachment?.dataUrl || null,
            imageName: currentAttachment?.name || null,
            failedProvider: data.failedProvider,
            failedModel: data.failedModel,
            errorMessage:
              data.error ||
              `O modelo ${data.failedModel} está com pico de demanda temporário (erro 503).`,
            alternatives: Array.isArray(data.alternatives)
              ? data.alternatives
              : [],
          });
          return;
        }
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

  async function handleAuthorizeModelSwitch(
    alternative: {
      provider: AIProvider;
      model: string;
      label: string;
      costSummary: string;
    },
    saveAsDefault: boolean
  ) {
    if (!highDemandPrompt || sending || savingModelSwitch) return;
    const retryPayload = {
      text: highDemandPrompt.text,
      imageDataUrl: highDemandPrompt.imageDataUrl,
      imageName: highDemandPrompt.imageName,
    };

    if (saveAsDefault) {
      setSavingModelSwitch(true);
      try {
        const res = await fetch("/api/saas/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save_integrations",
            companyId,
            integrations: {
              ai_service_preferences: {
                assistant_chat: {
                  provider: alternative.provider,
                  model: alternative.model,
                },
              },
            },
          }),
        });
        const data = await parseJsonResponseSafe<{
          integrations?: CompanyIntegrationsPublic;
          error?: string;
        }>(res);
        if (!res.ok) {
          throw new Error(
            data.error || "Não foi possível salvar o novo modelo padrão."
          );
        }
        if (data.integrations) {
          onKeyActivated?.(data.integrations);
        }
      } catch (err) {
        setChatError(
          err instanceof Error
            ? err.message
            : "Erro ao salvar preferência do novo modelo."
        );
        setSavingModelSwitch(false);
        return;
      }
      setSavingModelSwitch(false);
    }

    await handleSendQuestion(undefined, {
      overridePreference: {
        provider: alternative.provider,
        model: alternative.model,
      },
      retryPayload,
    });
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
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25_000);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          action: "validate_and_save_ai_key",
          companyId,
          provider: selectedProvider,
          apiKey: cleanKey,
        }),
      });
      const data = await parseJsonResponseSafe<{
        ok?: boolean;
        message?: string;
        integrations?: CompanyIntegrationsPublic;
        error?: string;
      }>(res);

      if (!res.ok || !data.integrations) {
        throw new Error(
          data.error || "Não foi possível validar essa chave de IA."
        );
      }

      setApiKeyInput("");
      setKeyStatus({
        type: "success",
        text: hasSavedClientR2
          ? `${data.message || "Chave validada e ativa!"} Seu R2 já está ativo — confira o Passo 2 ou clique em "Iniciar Sistema →".`
          : `${data.message || "Chave validada e ativa!"} Agora clique em "Próximo: Configurar R2 (10 GB Grátis) →".`,
      });
      onKeyActivated?.(data.integrations);

      setMessages((prev) => [
        ...prev,
        {
          id: `sys-ready-${Date.now()}`,
          role: "assistant",
          modeUsed: "CLIENT_OWN_KEY",
          providerLabel: `Sua Chave · ${selectedProvider}`,
          content: hasSavedClientR2
            ? `Excelente! Sua chave ${PROVIDER_SETUP_INFO[selectedProvider].name} foi testada, validada e salva com sucesso.\n\nComo seu Cloudflare R2 também já está configurado, clique em "Iniciar Sistema →" para entrar no painel.`
            : `Excelente! Sua chave ${PROVIDER_SETUP_INFO[selectedProvider].name} foi validada e salva com sucesso (Passo 1/2).\n\nAgora clique em "Próximo: Configurar R2 (10 GB Grátis) →" ao lado para conectar seu próprio bucket Cloudflare R2 e liberar o acesso ao painel.`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      setKeyStatus({
        type: "error",
        text: isAbort
          ? "Tempo esgotado ao testar conexão na API (25s). Tente novamente."
          : err instanceof Error
            ? err.message
            : "Falha ao testar chave de IA.",
      });
    } finally {
      clearTimeout(timeoutId);
      setValidatingKey(false);
    }
  }

  async function handleValidateAndSaveR2(e: React.FormEvent) {
    e.preventDefault();
    setValidatingR2(true);
    setR2Status(null);
    try {
      const res = await fetch("/api/saas/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "validate_and_save_r2",
          companyId,
          r2_account_id: r2AccountId,
          r2_bucket_name: r2BucketName,
          r2_public_url: r2PublicUrl,
          r2_access_key_id: r2AccessKeyId,
          r2_secret_access_key: r2SecretAccessKey,
        }),
      });
      const data = await parseJsonResponseSafe<{
        ok?: boolean;
        message?: string;
        integrations?: CompanyIntegrationsPublic;
        error?: string;
      }>(res);

      if (!res.ok || !data.integrations) {
        throw new Error(
          data.error || "Não foi possível validar suas credenciais Cloudflare R2."
        );
      }

      const savedBucket =
        data.integrations.r2_bucket_name || r2BucketName.trim();
      setR2AccessKeyId("");
      setR2SecretAccessKey("");
      setR2Status({
        type: "success",
        text: `${data.message || "Cloudflare R2 conectado!"} Agora clique em "Iniciar Sistema →".`,
      });
      onKeyActivated?.(data.integrations);

      setMessages((prev) => [
        ...prev,
        {
          id: `r2-ready-${Date.now()}`,
          role: "assistant",
          modeUsed: "CLIENT_OWN_KEY",
          providerLabel: "Cloudflare R2 Conectado",
          content: `Perfeito! Seu bucket próprio "${savedBucket}" no Cloudflare R2 foi testado, salvo com criptografia AES-256 e conectado.\n\nAgora você já concluiu os 2 passos obrigatórios — clique em "Iniciar Sistema →" ao lado para abrir o PilotFlow!`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setR2Status({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Falha ao validar Cloudflare R2.",
      });
    } finally {
      setValidatingR2(false);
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

  const setupGuideChips: Array<{
    label: string;
    prompt: string;
    selectProvider?: AIProvider;
  }> = [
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
  ];

  const growthGuideChips: Array<{
    label: string;
    prompt: string;
    selectProvider?: AIProvider;
  }> = [
    {
      label: "Criar Assunto e Prompt",
      prompt:
        "Me ajude a criar um Assunto e Prompt profissional para o meu negócio.",
    },
    {
      label: "Revisar Meu Prompt",
      prompt:
        "Quero revisar e melhorar um prompt que já uso para evitar criativos repetidos e aplicar as boas práticas do PilotFlow. Posso colar aqui?",
    },
    {
      label: "Campanhas & BMs",
      prompt:
        "Como configurar múltiplas BMs, CPA máximo e criar campanhas na aba Campanhas?",
    },
    {
      label: "Erro na Meta / Token",
      prompt:
        "Estou com erro na Meta (token expirado, Gerar token bloqueado ou permissão). Como corrigir?",
    },
    {
      label: "WhatsApp & Relatórios",
      prompt:
        "Como funciona o envio para WhatsApp dos posts e os relatórios de campanhas?",
    },
  ];

  const onboardingChips: Array<{
    label: string;
    prompt: string;
    selectProvider?: AIProvider;
  }> = [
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
    {
      label: "Passo a passo Cloudflare R2",
      prompt:
        "Me dê o passo a passo completo em Português para criar e conectar o Cloudflare R2 (10 GB grátis).",
    },
  ];

  const renderChatBody = (compactHeight: boolean) => (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Barra superior centralizada com apenas 2 botões de categoria */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-slate-100 bg-slate-50/80 px-2.5 py-2 sm:px-3">
        {variant === "onboarding_gate" ? (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {onboardingChips.map((chip) => (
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
                className="shrink-0 whitespace-nowrap rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[10px] font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50 sm:text-[11px]"
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setActiveChipGroup((prev) =>
                    prev === "setup" ? "none" : "setup"
                  )
                }
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  activeChipGroup === "setup"
                    ? "border-indigo-500 bg-indigo-600 text-white shadow-xs"
                    : "border-slate-200 bg-white text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
                }`}
              >
                <span>Passos iniciais</span>
                <span className="text-[10px]">
                  {activeChipGroup === "setup" ? "▴" : "▾"}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveChipGroup((prev) =>
                    prev === "growth" ? "none" : "growth"
                  )
                }
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  activeChipGroup === "growth"
                    ? "border-indigo-500 bg-indigo-600 text-white shadow-xs"
                    : "border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
                }`}
              >
                <span>Assuntos, Prompts &amp; Ads</span>
                <span className="text-[10px]">
                  {activeChipGroup === "growth" ? "▴" : "▾"}
                </span>
              </button>
            </div>

            {activeChipGroup !== "none" && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-slate-200/70 pt-2">
                {(activeChipGroup === "setup"
                  ? setupGuideChips
                  : growthGuideChips
                ).map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    disabled={sending}
                    onClick={() => {
                      setActiveChipGroup("none");
                      void handleSendQuestion(chip.prompt);
                    }}
                    className="shrink-0 whitespace-nowrap rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[10px] font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:opacity-50 sm:text-[11px]"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Lista de mensagens (abre direto nas mais novas e carrega anteriores ao rolar para cima) */}
      <div
        ref={listContainerRef}
        onScroll={handleMessagesScroll}
        className={`min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-3.5 ${
          compactHeight ? "" : "min-h-[240px] max-h-[55dvh] sm:max-h-[430px]"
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
                {msg.ephemeralImagePreview && (
                  <div className="mb-2 space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={msg.ephemeralImagePreview}
                      alt="Print temporário enviado na pergunta"
                      className="max-h-40 w-auto rounded-lg border border-white/30 object-contain"
                    />
                    <span className="block text-[9px] font-semibold opacity-80">
                      Print temporário (não salvo no sistema nem no R2)
                    </span>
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
                    <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">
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

      {highDemandPrompt && (
        <div className="mx-2.5 mb-2 max-h-56 shrink-0 space-y-2 overflow-y-auto rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950 sm:mx-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-extrabold text-amber-950">
                ⚠️ Alta demanda temporária no modelo {highDemandPrompt.failedModel}
              </p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-amber-900">
                {highDemandPrompt.errorMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHighDemandPrompt(null)}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
            >
              Fechar
            </button>
          </div>

          <button
            type="button"
            disabled={sending || savingModelSwitch}
            onClick={() =>
              void handleSendQuestion(undefined, {
                retryPayload: {
                  text: highDemandPrompt.text,
                  imageDataUrl: highDemandPrompt.imageDataUrl,
                  imageName: highDemandPrompt.imageName,
                },
              })
            }
            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
          >
            Tentar novamente no mesmo modelo ({highDemandPrompt.failedModel})
          </button>

          {highDemandPrompt.alternatives.length > 0 && (
            <div className="space-y-1.5 border-t border-amber-200 pt-2">
              <p className="text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
                Você autoriza trocar para outro modelo disponível?
              </p>
              {highDemandPrompt.alternatives.slice(0, 3).map((alt) => (
                <div
                  key={`${alt.provider}-${alt.model}`}
                  className="rounded-lg border border-amber-200 bg-white p-2"
                >
                  <p className="font-bold text-slate-900">
                    {alt.provider} · {alt.label}
                  </p>
                  <p className="text-[10px] text-slate-600">{alt.costSummary}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={sending || savingModelSwitch}
                      onClick={() =>
                        void handleAuthorizeModelSwitch(alt, false)
                      }
                      className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      Autorizar só desta vez
                    </button>
                    <button
                      type="button"
                      disabled={sending || savingModelSwitch}
                      onClick={() => void handleAuthorizeModelSwitch(alt, true)}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-extrabold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                    >
                      {savingModelSwitch
                        ? "Salvando..."
                        : "Autorizar e definir como padrão"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {chatError && (
        <div className="mx-2.5 mb-2 shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-800 sm:mx-3">
          {chatError}
        </div>
      )}

      {/* Aviso de consumo de tokens com encolher/estender */}
      <div className="shrink-0 border-t border-amber-200/80 bg-amber-50/70 px-2.5 py-1 text-[10px] leading-snug text-amber-950 sm:px-3">
        <button
          type="button"
          onClick={() => setShowTokenNotice((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 py-0.5 text-left font-bold text-amber-950 hover:text-amber-800"
        >
          <span className="truncate">
            {hasAnyOwnKey
              ? "⚠️ Aviso de tokens (média aprox.)"
              : `ℹ️ Modo Onboarding (${
                  remainingOnboarding ?? ONBOARDING_DAILY_LIMIT
                }/${ONBOARDING_DAILY_LIMIT} grátis hoje)`}
          </span>
          <span className="shrink-0 text-[10px] font-extrabold text-amber-800">
            {showTokenNotice ? "Encolher ▴" : "Estender ▾"}
          </span>
        </button>
        {showTokenNotice && (
          <p className="mt-1 border-t border-amber-200/70 pt-1 text-[10px] leading-relaxed text-amber-950">
            {hasAnyOwnKey ? (
              <>
                Usa sua chave própria e consome tokens. Texto simples:{" "}
                <strong>~US$ 0,0002–0,001</strong>/pergunta · Com print/imagem:{" "}
                <strong>~US$ 0,001–0,005</strong>/envio{" "}
                <em>(3× a 10× mais tokens que texto)</em>.
              </>
            ) : (
              <>
                Durante o Onboarding você tem até {ONBOARDING_DAILY_LIMIT}{" "}
                perguntas/dia grátis. Após ativar sua chave própria, o chat
                consome tokens{" "}
                <em>
                  (média aprox.: ~US$ 0,0002–0,001 texto · ~US$ 0,001–0,005 com
                  print/imagem)
                </em>
                .
              </>
            )}
          </p>
        )}
      </div>

      {/* Preview da imagem temporária + aviso de gasto de tokens */}
      {attachedImage && (
        <div className="flex shrink-0 items-start gap-2 border-t border-amber-200 bg-amber-50/90 px-2.5 py-2 sm:gap-2.5 sm:px-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachedImage.dataUrl}
            alt={attachedImage.name}
            className="h-11 w-11 shrink-0 rounded-lg border border-amber-300 bg-white object-cover sm:h-12 sm:w-12"
          />
          <div className="min-w-0 flex-1 text-[10px] leading-snug text-amber-950">
            <p className="truncate font-extrabold">
              Print anexado: {attachedImage.name}
            </p>
            <p className="mt-0.5">
              ⚠️ <strong>Gasto extra de tokens:</strong> imagem consome mais
              tokens (~<strong>US$ 0,001–0,005</strong>). Uso momentâneo —{" "}
              <strong>não salva no sistema nem no R2</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAttachedImage(null)}
            className="shrink-0 rounded-lg border border-amber-300 bg-white px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
          >
            Remover
          </button>
        </div>
      )}

      {/* Formulário de pergunta (suporta colar prompts multilinha e prints com Ctrl+V) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendQuestion();
        }}
        className="flex shrink-0 items-end gap-1.5 border-t border-slate-200 bg-white p-2.5 sm:gap-2 sm:p-3"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) =>
            void handleSelectEphemeralImage(e.target.files?.[0] || null)
          }
        />
        <button
          type="button"
          disabled={sending || preparingImage}
          onClick={() => fileInputRef.current?.click()}
          title="Anexar print temporário (aviso: enviar imagem consome ~3x a 10x mais tokens; não salva no sistema nem no R2)"
          aria-label="Anexar imagem ou print temporário"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
        >
          {preparingImage ? (
            <span className="text-[11px] font-bold">...</span>
          ) : (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          )}
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (let i = 0; i < items.length; i++) {
              const item = items[i];
              if (item.type.startsWith("image/")) {
                const file = item.getAsFile();
                if (file) {
                  e.preventDefault();
                  void handleSelectEphemeralImage(file);
                  break;
                }
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleSendQuestion();
            }
          }}
          placeholder="Pergunte, cole um print (Ctrl+V) ou peça um prompt..."
          maxLength={12000}
          className="min-w-0 flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-indigo-500 focus:bg-white sm:px-3"
        />
        <button
          type="submit"
          disabled={sending || preparingImage || (!input.trim() && !attachedImage)}
          className="h-9 shrink-0 rounded-xl bg-indigo-600 px-3 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-50 sm:px-3.5"
        >
          Enviar
        </button>
      </form>
    </div>
  );

  // ==================== MODO 1: TELA INICIAL DE ATIVAÇÃO ====================
  if (variant === "onboarding_gate") {
    const provInfo = PROVIDER_SETUP_INFO[selectedProvider];
    const canGoNextToR2 = hasSavedClientKey || isPreviewMode;
    const canStart = (hasSavedClientKey && hasSavedClientR2) || isPreviewMode;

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
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="inline-block rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-800">
                  Passo {onboardingStep} de 2 Obrigatório · Ativação Inicial
                </span>
                <h1 className="mt-1.5 text-lg font-extrabold text-slate-900 sm:text-xl">
                  {onboardingStep === 1
                    ? "1. Conecte sua própria Chave de IA"
                    : "2. Conecte seu Cloudflare R2 próprio (10 GB Grátis)"}
                </h1>
                <p className="mt-1 text-xs text-slate-600">
                  {onboardingStep === 1
                    ? "Teste e valide sua chave de API (Gemini, OpenAI ou Claude) para continuar para o Passo 2 (Armazenamento R2)."
                    : "Todas as suas artes, fotos e vídeos ficam salvos exclusivamente no seu próprio bucket Cloudflare R2. Preencha os 5 campos abaixo e valide para abrir o sistema."}
                </p>
              </div>

              <div className="flex items-center gap-2 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setOnboardingStep(1)}
                  className={`rounded-xl px-3 py-1.5 transition ${onboardingStep === 1
                    ? "bg-indigo-600 text-white shadow-xs"
                    : hasSavedClientKey
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-200 text-slate-600"
                    }`}
                >
                  {hasSavedClientKey ? "✓ " : ""}1. Chave de IA
                </button>
                <span className="text-slate-400">→</span>
                <button
                  type="button"
                  disabled={!canGoNextToR2}
                  onClick={() => {
                    if (canGoNextToR2) setOnboardingStep(2);
                  }}
                  className={`rounded-xl px-3 py-1.5 transition ${onboardingStep === 2
                    ? "bg-cyan-600 text-white shadow-xs"
                    : hasSavedClientR2
                      ? "bg-emerald-100 text-emerald-800"
                      : canGoNextToR2
                        ? "bg-indigo-100 text-indigo-800 hover:bg-indigo-200"
                        : "cursor-not-allowed bg-slate-200 text-slate-400"
                    }`}
                >
                  {hasSavedClientR2 ? "✓ " : ""}2. Cloudflare R2
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Coluna Esquerda: Passo 1 (IA) ou Passo 2 (R2) */}
            <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              {onboardingStep === 1 ? (
                <>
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
                      <p className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-[11px] leading-relaxed text-indigo-950">
                        <strong>Observação:</strong> a IA escolhida agora pode
                        ser alterada no futuro em{" "}
                        <strong>Configurações → Integrações</strong>, e você
                        também pode conectar e usar as <strong>3 IAs</strong>{" "}
                        (Gemini, OpenAI e Claude) juntas no sistema.
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-slate-800">
                          Como pegar sua chave {provInfo.name}:
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <PdfGuideButton
                            guide={getAiProviderGuide(selectedProvider)}
                            size="xs"
                          />
                          <a
                            href={provInfo.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-extrabold text-indigo-600 underline hover:text-indigo-800"
                          >
                            {provInfo.urlLabel}
                          </a>
                        </div>
                      </div>
                      <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] text-slate-600">
                        {provInfo.steps.map((s) => (
                          <li key={s}>{s}</li>
                        ))}
                      </ol>
                    </div>

                    <form
                      onSubmit={handleValidateAndSaveKey}
                      className="space-y-3"
                    >
                      <div>
                        <label className="block text-xs font-bold text-slate-700">
                          2. Cole sua chave API ({provInfo.name})
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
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
                      disabled={!canGoNextToR2}
                      onClick={() => setOnboardingStep(2)}
                      className={`w-full rounded-xl px-4 py-3 text-sm font-extrabold shadow-sm transition ${canGoNextToR2
                          ? "bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 text-white hover:opacity-95"
                          : "cursor-not-allowed bg-slate-200 text-slate-500"
                        }`}
                    >
                      {canGoNextToR2
                        ? "Próximo: Configurar Cloudflare R2 →"
                        : "Teste e valide sua chave de IA para continuar"}
                    </button>
                    <p className="mt-2 text-center text-[10px] text-slate-500">
                      Suas chaves ficam criptografadas em AES-256 no servidor.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setOnboardingStep(1)}
                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        ← Voltar ao Passo 1 (IA)
                      </button>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${hasSavedClientR2
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                          }`}
                      >
                        {hasSavedClientR2 ? "R2 Conectado" : "Obrigatório"}
                      </span>
                    </div>

                    <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-extrabold text-cyan-950">
                          Passo a passo completo — Cloudflare R2 (10 GB Grátis/mês):
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <PdfGuideButton
                            guide={INTEGRATION_GUIDES.cloudflare_r2}
                            label="Abrir passo a passo R2 (PDF)"
                            tone="cyan"
                            size="xs"
                          />
                          <a
                            href="https://dash.cloudflare.com/"
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] font-extrabold text-cyan-700 underline hover:text-cyan-900"
                          >
                            dash.cloudflare.com ↗
                          </a>
                        </div>
                      </div>
                      <p className="mt-1 text-[10px] font-medium text-cyan-800">
                        Dica: o site da Cloudflare tem opção de idioma em{" "}
                        <strong>Português (Brasil)</strong> no seletor do
                        topo/rodapé da página.
                      </p>
                      <ol className="mt-2.5 list-decimal space-y-2 pl-4 text-[11px] leading-relaxed text-cyan-950/90">
                        <li>
                          <strong>Acesse e ative o R2:</strong> entre em{" "}
                          <a
                            href="https://dash.cloudflare.com/"
                            target="_blank"
                            rel="noreferrer"
                            className="font-bold text-cyan-800 underline"
                          >
                            dash.cloudflare.com
                          </a>
                          , faça login (ou crie sua conta grátis) e abra no menu
                          lateral{" "}
                          <strong>
                            Armazenamento e bancos de dados → Armazenamento de
                            objetos R2
                          </strong>
                          . No primeiro acesso, a Cloudflare pode pedir um cartão
                          para habilitar o serviço, mas os{" "}
                          <strong>primeiros 10 GB/mês são gratuitos</strong>.
                        </li>
                        <li>
                          <strong>1º campo — ID da Conta:</strong> na tela{" "}
                          <strong>Visão geral</strong> do R2, copie o{" "}
                          <strong>ID da conta</strong> na barra lateral direita
                          (no celular/iPhone, role a tela até{" "}
                          <strong>Detalhes da conta</strong>) e cole em{" "}
                          <strong>ID da Conta</strong> abaixo.
                        </li>
                        <li>
                          <strong>2º campo — Nome do Bucket:</strong> clique em{" "}
                          <strong>Criar bucket</strong>, escolha um nome apenas
                          com <strong>letras minúsculas, números e hífen</strong>{" "}
                          (sem espaços/acentos, ex.:{" "}
                          <code>minha-empresa-media</code>), confirme em{" "}
                          <strong>Criar bucket</strong> e cole o mesmo nome em{" "}
                          <strong>Nome do Bucket</strong>.
                        </li>
                        <li>
                          <strong>3º campo — URL Pública:</strong> entre dentro
                          do bucket criado → clique na aba{" "}
                          <strong>Configurações</strong> → role até{" "}
                          <strong>URL de desenvolvimento pública</strong> →
                          clique em <strong>Habilitar</strong> (se pedir
                          confirmação, digite <code>allow</code> e confirme).
                          Copie o link gerado (
                          <code>https://pub-xxxx.r2.dev</code>, sem barra no
                          final) e cole em <strong>URL Pública</strong>.
                        </li>
                        <li>
                          <strong>
                            4º e 5º campos — Chaves de Acesso:
                          </strong>{" "}
                          volte à tela inicial do{" "}
                          <strong>Armazenamento de objetos R2</strong> → toque em{" "}
                          <strong>
                            Gerenciar tokens de API do R2 → Criar token de API
                          </strong>{" "}
                          (no celular, fica em{" "}
                          <strong>Detalhes da conta → Gerenciar</strong>). Dê um
                          nome (ex.: <code>pilotflow</code>), marque a permissão{" "}
                          <strong>Leitura e gravação de objetos</strong> e clique
                          em <strong>Criar token de API</strong>.
                        </li>
                        <li>
                          <strong>Atenção ao copiar as chaves:</strong> copie na
                          hora o <strong>ID da Chave de Acesso</strong> e a{" "}
                          <strong>Chave de Acesso Secreta</strong>. A Cloudflare
                          mostra a chave secreta{" "}
                          <strong>apenas uma única vez</strong> na criação (se
                          fechar sem copiar, basta criar um novo token).
                        </li>
                        <li>
                          <strong>Testar e liberar acesso:</strong> após
                          preencher os 5 campos abaixo, clique em{" "}
                          <strong>Testar e Salvar R2</strong>. Com o status
                          verde, o botão <strong>Iniciar Sistema →</strong> será
                          liberado!
                        </li>
                      </ol>
                    </div>

                    <form
                      onSubmit={handleValidateAndSaveR2}
                      className="space-y-2.5"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700">
                            ID da Conta (R2_ACCOUNT_ID)
                          </label>
                          <input
                            value={r2AccountId}
                            onChange={(e) => setR2AccountId(e.target.value)}
                            placeholder="Ex.: a1b2c3d4..."
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700">
                            Nome do Bucket (R2_BUCKET_NAME)
                          </label>
                          <input
                            value={r2BucketName}
                            onChange={(e) => setR2BucketName(e.target.value)}
                            placeholder="Ex.: minha-loja-media"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          URL Pública (R2_PUBLIC_URL)
                        </label>
                        <input
                          value={r2PublicUrl}
                          onChange={(e) => setR2PublicUrl(e.target.value)}
                          placeholder="https://pub-xxxx.r2.dev"
                          className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700">
                            ID da Chave de Acesso{" "}
                            {integrations.has_r2_access_key && (
                              <span className="font-mono text-[10px] text-emerald-700">
                                ({integrations.r2_access_key_mask})
                              </span>
                            )}
                          </label>
                          <input
                            type="password"
                            value={r2AccessKeyId}
                            onChange={(e) => setR2AccessKeyId(e.target.value)}
                            placeholder="ID da Chave de Acesso..."
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700">
                            Chave de Acesso Secreta{" "}
                            {integrations.has_r2_secret_key && (
                              <span className="font-mono text-[10px] text-emerald-700">
                                ({integrations.r2_secret_key_mask})
                              </span>
                            )}
                          </label>
                          <input
                            type="password"
                            value={r2SecretAccessKey}
                            onChange={(e) =>
                              setR2SecretAccessKey(e.target.value)
                            }
                            placeholder="Chave de Acesso Secreta..."
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={validatingR2}
                        className="w-full rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2.5 text-xs font-extrabold text-cyan-900 transition hover:bg-cyan-100 disabled:opacity-60"
                      >
                        {validatingR2
                          ? "Testando conexão com Cloudflare R2..."
                          : "Testar e Salvar R2"}
                      </button>
                    </form>

                    {r2Status && (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${r2Status.type === "success"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-rose-200 bg-rose-50 text-rose-800"
                          }`}
                      >
                        {r2Status.text}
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
                        : "Teste e salve seu Cloudflare R2 para Iniciar Sistema"}
                    </button>
                    <p className="mt-2 text-center text-[10px] text-slate-500">
                      Credenciais R2 também ficam criptografadas em AES-256.
                    </p>
                  </div>
                </>
              )}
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
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 px-3 py-2 text-[11px] font-extrabold text-white shadow-lg shadow-indigo-500/30 transition hover:scale-[1.02] sm:bottom-5 sm:right-6 sm:z-30 sm:gap-2 sm:px-4 sm:py-2.5 sm:text-xs"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[10px] sm:text-[11px]">
            IA
          </span>
          <span>Ajuda IA</span>
        </button>
      )}

      {isOpen && (
        <div
          role="dialog"
          aria-label="Ajuda IA"
          className="fixed inset-x-2 top-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:inset-auto sm:bottom-4 sm:right-5 sm:h-[min(620px,calc(100dvh-5.75rem))] sm:max-h-[calc(100dvh-5.75rem)] sm:w-[420px] sm:max-w-[calc(100vw-2rem)]"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 bg-slate-900 px-3.5 py-2.5 text-white sm:px-4 sm:py-3">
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
                    setDeleteConfirmRequest({
                      title: "Limpar histórico do chat",
                      itemName: "Conversa atual da Ajuda IA",
                      description:
                        "Todas as mensagens desta conversa serão removidas e o chat voltará às opções iniciais.",
                      confirmCheckboxLabel:
                        "Sim, desejo limpar o histórico desta conversa.",
                      confirmButtonLabel: "Confirmar Limpeza",
                      onConfirm: () => {
                        const fresh = createInitialAssistantMessages(
                          companyName,
                          true,
                          isCoreConfigured
                        );
                        saveStoredAssistantMessages(companyId, "system", fresh);
                        setMessages(fresh);
                      },
                    });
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

      <DoubleConfirmDeleteModal
        request={deleteConfirmRequest}
        onClose={() => setDeleteConfirmRequest(null)}
      />
    </>
  );
}
