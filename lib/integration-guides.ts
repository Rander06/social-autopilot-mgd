export type IntegrationGuideId =
  | "gemini"
  | "openai"
  | "claude"
  | "cloudflare_r2"
  | "tiktok"
  | "meta_1_bm_app"
  | "meta_2_system_user_token"
  | "meta_3_connect_test"
  | "campaigns_ad_account"
  | "brand_identity"
  | "topics_schedule"
  | "comment_automation";

export interface IntegrationGuide {
  id: IntegrationGuideId;
  href: string;
  label: string;
  shortLabel: string;
  title: string;
  stepBadge?: string;
}

export const INTEGRATION_GUIDES: Record<IntegrationGuideId, IntegrationGuide> = {
  gemini: {
    id: "gemini",
    href: "/guias/01-gemini-e-conta-de-pagamento.pdf",
    label: "Passo a passo Gemini (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: Gemini e ligação à conta de pagamento",
  },
  openai: {
    id: "openai",
    href: "/guias/02-openai-saldo-recarga-e-chave.pdf",
    label: "Passo a passo OpenAI (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: OpenAI saldo, recarga e chave",
  },
  claude: {
    id: "claude",
    href: "/guias/03-anthropic-claude-saldo-creditos-e-chave.pdf",
    label: "Passo a passo Claude (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: Anthropic Claude saldo, créditos e chave",
  },
  cloudflare_r2: {
    id: "cloudflare_r2",
    href: "/guias/04-cloudflare-r2.pdf",
    label: "Passo a passo Cloudflare R2 (PDF)",
    shortLabel: "Passo a passo R2 (PDF)",
    title: "Abrir guia em PDF: Cloudflare R2 (armazenamento das imagens)",
  },
  tiktok: {
    id: "tiktok",
    href: "/guias/11-tiktok.pdf",
    label: "Passo a passo TikTok (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: TikTok — conectar conta em 1 clique",
  },
  meta_1_bm_app: {
    id: "meta_1_bm_app",
    href: "/guias/05-meta-bm-pagina-instagram-app.pdf",
    stepBadge: "1/3",
    label: "1/3 • BM, Página, IG e App (PDF)",
    shortLabel: "1/3 • BM, Página, IG e App",
    title: "Abrir guia Meta 1/3: BM, Página, Instagram e aplicativo",
  },
  meta_2_system_user_token: {
    id: "meta_2_system_user_token",
    href: "/guias/06-meta-usuario-sistema-ativos-conta-token.pdf",
    stepBadge: "2/3",
    label: "2/3 • Usuário do Sistema e Token (PDF)",
    shortLabel: "2/3 • Usuário do Sistema e Token",
    title:
      "Abrir guia Meta 2/3: Usuário do sistema, ativos, conta de anúncios e token permanente",
  },
  meta_3_connect_test: {
    id: "meta_3_connect_test",
    href: "/guias/07-conectar-meta-no-pilot-flow-e-teste.pdf",
    stepBadge: "3/3",
    label: "3/3 • Conectar IDs e Testar (PDF)",
    shortLabel: "3/3 • Conectar IDs e Testar",
    title:
      "Abrir guia Meta 3/3: Conectar Meta no Pilot Flow e testar conexões",
  },
  campaigns_ad_account: {
    id: "campaigns_ad_account",
    href: "/guias/08-campanhas-conta-de-anuncios.pdf",
    label: "Passo a passo: Contas de Anúncios (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: Campanhas — conectar a conta de anúncios",
  },
  brand_identity: {
    id: "brand_identity",
    href: "/guias/09-identidade-visual.pdf",
    label: "Passo a passo: Cores e Logo (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title: "Abrir guia em PDF: Identidade Visual (cores e logo)",
  },
  topics_schedule: {
    id: "topics_schedule",
    href: "/guias/10-assuntos-agenda-e-primeiro-rascunho.pdf",
    label: "Passo a passo: Assuntos e Agenda (PDF)",
    shortLabel: "Passo a passo (PDF)",
    title:
      "Abrir guia em PDF: Assuntos & Agenda e primeiro rascunho",
  },
  comment_automation: {
    id: "comment_automation",
    href: "/guias/12-automacao-comentarios-direct-messenger.pdf",
    label: "Passo a passo: Webhook e Auto-DM (PDF)",
    shortLabel: "Passo a passo Auto-DM",
    title:
      "Abrir guia em PDF: Automação de Comentários -> Direct e Messenger",
  },
};

export const META_INTEGRATION_GUIDES: IntegrationGuide[] = [
  INTEGRATION_GUIDES.meta_1_bm_app,
  INTEGRATION_GUIDES.meta_2_system_user_token,
  INTEGRATION_GUIDES.meta_3_connect_test,
];

export function getAiProviderGuide(
  provider: "GEMINI" | "OPENAI" | "CLAUDE"
): IntegrationGuide {
  if (provider === "OPENAI") return INTEGRATION_GUIDES.openai;
  if (provider === "CLAUDE") return INTEGRATION_GUIDES.claude;
  return INTEGRATION_GUIDES.gemini;
}
