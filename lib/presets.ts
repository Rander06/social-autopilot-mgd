import type { BrandCardLayout } from "./types";

export const MAX_PHOTO_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MIN_PHOTO_SHORT_SIDE_PX = 600;
export const MIN_PHOTO_LONG_SIDE_PX = 720;
export const MAX_PHOTO_STORAGE_SIDE_PX = 1280;

export const PHOTO_UPLOAD_SPEC_TEXT =
  "Padrão obrigatório: mínimo 600 px no menor lado e 720 px no maior lado (ideal: 1080×1080 px Feed 1:1, 1080×1350 px 4:5 ou 1080×1920 px Stories 9:16) • Máx. 10 MB por foto • Formatos: JPG, PNG, WebP ou HEIC de iPhone (miniaturas abaixo do mínimo são bloqueadas; acima de 1280 px o sistema redimensiona preservando a nitidez).";

export function validatePhotoDimensions(
  width?: number | null,
  height?: number | null,
  fileName?: string
): string | null {
  if (!width || !height || width <= 0 || height <= 0) {
    return `Não foi possível ler as dimensões${fileName ? ` de "${fileName}"` : ""}. Envie uma imagem válida (JPG, PNG, WebP ou HEIC) com mínimo de ${MIN_PHOTO_SHORT_SIDE_PX} px no menor lado e ${MIN_PHOTO_LONG_SIDE_PX} px no maior lado.`;
  }
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  if (
    shortSide < MIN_PHOTO_SHORT_SIDE_PX ||
    longSide < MIN_PHOTO_LONG_SIDE_PX
  ) {
    return `Imagem${fileName ? ` "${fileName}"` : ""} fora do padrão (${width}×${height} px). O mínimo exigido é ${MIN_PHOTO_SHORT_SIDE_PX} px no menor lado e ${MIN_PHOTO_LONG_SIDE_PX} px no maior lado (ideal: 1080×1080 px, 1080×1350 px ou 1080×1920 px).`;
  }
  return null;
}

export interface LuminousThemePreset {
  id: string;
  name: string;
  description: string;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  bg_color: string;
  text_color: string;
}

export type BrandColorFieldKey =
  | "primary_color"
  | "secondary_color"
  | "accent_color"
  | "bg_color"
  | "text_color";

export const BRAND_COLOR_FIELDS: Array<{
  field: BrandColorFieldKey;
  label: string;
  fallback: string;
}> = [
  { field: "primary_color", label: "Primária", fallback: "#4F46E5" },
  { field: "secondary_color", label: "Secundária", fallback: "#06B6D4" },
  { field: "accent_color", label: "Selo/Sucesso", fallback: "#10B981" },
  { field: "bg_color", label: "Fundo", fallback: "#F8FAFC" },
  { field: "text_color", label: "Texto", fallback: "#0F172A" },
];

/** Normaliza #RRGGBB, RRGGBB, #RGB, RGB ou rgb(r, g, b) para #RRGGBB em maiúsculas; retorna null se inválido. */
export function normalizeBrandHexColor(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const fullHex = trimmed.match(/^#?([0-9a-fA-F]{6})$/);
  if (fullHex) {
    return `#${fullHex[1].toUpperCase()}`;
  }

  const shortHex = trimmed.match(/^#?([0-9a-fA-F]{3})$/);
  if (shortHex) {
    const [r, g, b] = shortHex[1].toUpperCase().split("");
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  const rgbMatch = trimmed.match(
    /^(?:rgb\s*\(\s*)?(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?$/i
  );
  if (rgbMatch) {
    const channels = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map(Number);
    if (channels.every((c) => Number.isInteger(c) && c >= 0 && c <= 255)) {
      return `#${channels
        .map((c) => c.toString(16).padStart(2, "0").toUpperCase())
        .join("")}`;
    }
  }

  return null;
}

export function createBrandColorDrafts(
  brand: Partial<Record<BrandColorFieldKey, string>>
): Record<BrandColorFieldKey, string> {
  const drafts = {} as Record<BrandColorFieldKey, string>;
  for (const { field, fallback } of BRAND_COLOR_FIELDS) {
    drafts[field] = normalizeBrandHexColor(String(brand[field] || "")) || fallback;
  }
  return drafts;
}

/**
 * Valida e aplica uma cor digitada ao estado da marca sem alterar Nome/CTA nem demais campos.
 * Quando inválido, mantém a última cor válida em `brand` e restaura o draft para ela.
 */
export function applyBrandColorDraft<
  T extends Record<BrandColorFieldKey, string> & { theme_preset: string },
>(
  brand: T,
  drafts: Record<BrandColorFieldKey, string>,
  field: BrandColorFieldKey,
  rawInput: string
): {
  brand: T;
  drafts: Record<BrandColorFieldKey, string>;
  error: string | null;
} {
  const fallback =
    BRAND_COLOR_FIELDS.find((item) => item.field === field)?.fallback || "#4F46E5";
  const currentValid =
    normalizeBrandHexColor(String(brand[field] || "")) || fallback;
  const normalized = normalizeBrandHexColor(rawInput);

  if (!normalized) {
    return {
      brand,
      drafts: {
        ...drafts,
        [field]: currentValid,
      },
      error: `Cor inválida ("${rawInput.trim() || "vazio"}"). Use #RRGGBB (ex: #C2511F).`,
    };
  }

  return {
    brand: {
      ...brand,
      theme_preset: "personalizado",
      [field]: normalized,
    },
    drafts: {
      ...drafts,
      [field]: normalized,
    },
    error: null,
  };
}

export const LUMINOUS_THEME_PRESETS: LuminousThemePreset[] = [
  {
    id: "luminoso-tech",
    name: "Luminoso Tech & Agência",
    description: "Índigo vibrante, ciano luminoso e esmeralda sobre fundo cristal.",
    primary_color: "#4F46E5",
    secondary_color: "#06B6D4",
    accent_color: "#10B981",
    bg_color: "#F8FAFC",
    text_color: "#0F172A",
  },
  {
    id: "moda-clean",
    name: "Moda & Varejo Clean",
    description: "Branco puro luminoso com rosa coral e detalhes em esmeralda.",
    primary_color: "#EC4899",
    secondary_color: "#F43F5E",
    accent_color: "#10B981",
    bg_color: "#FFFFFF",
    text_color: "#0F172A",
  },
  {
    id: "solar-eventos",
    name: "Solar & Lazer Vibrante",
    description: "Azul turquesa luminoso com âmbar solar e verde vivo.",
    primary_color: "#0284C7",
    secondary_color: "#F59E0B",
    accent_color: "#10B981",
    bg_color: "#F8FAFC",
    text_color: "#0F172A",
  },
  {
    id: "saude-mint",
    name: "Saúde, Estética & Clínicas",
    description: "Ciano suave, verde esmeralda e base ultra limpa.",
    primary_color: "#0891B2",
    secondary_color: "#14B8A6",
    accent_color: "#059669",
    bg_color: "#F0FDFA",
    text_color: "#0F172A",
  },
  {
    id: "neon-criativo",
    name: "Violeta Criativo",
    description: "Violeta elétrico, azul céu e verde neon sobre branco gelo.",
    primary_color: "#7C3AED",
    secondary_color: "#0EA5E9",
    accent_color: "#10B981",
    bg_color: "#F5F3FF",
    text_color: "#1E1B4B",
  },
  {
    id: "personalizado",
    name: "Personalizado da Marca",
    description: "Escolha livremente suas próprias cores abaixo.",
    primary_color: "#4F46E5",
    secondary_color: "#06B6D4",
    accent_color: "#10B981",
    bg_color: "#F8FAFC",
    text_color: "#0F172A",
  },
];

export const AI_PHOTO_PROMPT_EXAMPLES: Array<{
  label: string;
  prompt: string;
}> = [
  {
    label: "Hero Fotográfico + Celular (Site / Reservas / Produto)",
    prompt:
      "Foto real do ambiente/produto ocupando a arte com transição limpa para título em destaque, 3 ícones curtos de diferenciais, botão CTA e smartphone moderno exibindo o site oficial com fotos reais na tela.",
  },
  {
    label: "Full Bleed Editorial (Limpo e Impactante)",
    prompt:
      "Fotografia publicitária 100% tela inteira em iluminação luminosa natural, com contraste suave apenas na área do título principal e chamada curta no rodapé.",
  },
  {
    label: "Na mão / em uso real",
    prompt:
      "Mostrar o produto sendo usado por uma pessoa em ambiente real moderno e bem iluminado, preservando fielmente cores e detalhes das fotos enviadas.",
  },
  {
    label: "Vitrine Multi-Ângulos (1 Destaque + 2 Cards)",
    prompt:
      "Foto principal ampla ao fundo com 2 mini-cards arredondados mostrando outros ângulos reais enviados, título limpo e chamada direta.",
  },
];

export interface NicheTopicTemplate {
  id: string;
  label: string;
  title: string;
  offer_price: string;
  benefits: string[];
  prompt_instructions: string;
  ai_photo_prompt: string;
}

export const NICHE_TOPIC_TEMPLATES: NicheTopicTemplate[] = [
  {
    id: "chacaras-saloes",
    label: "Sites p/ Chácaras & Salões (12x R$149,90)",
    title: "Sites para Chácaras, Ranchos e Salões de Festas",
    offer_price: "12x de R$149,90",
    benefits: [
      "Simulador de Orçamento em Tempo Real",
      "Calendário Online + Sincronização Airbnb e Booking",
      "PIX Automático e Cartão 12x Direto na Sua Conta",
      "Análise do Hóspede Antes de Aprovar a Locação",
      "Contrato e Recibo Digital em PDF Automáticos",
      "IA no WhatsApp 24h (Você Assume Quando Quiser)",
      "Painel Financeiro Completo (Receitas e Despesas)",
      "Cupons de Desconto, Indicação & Clube Fidelidade",
      "Cronograma de Limpeza Exclusivo para a Diarista",
      "Área Exclusiva do Hóspede e Site 100% Editável",
      "Controle Total de Check-in, Check-out e Adicionais",
    ],
    prompt_instructions:
      'Plataforma completa com site próprio de reservas e aluguel por temporada para donos de chácaras, ranchos, casas de temporada e salões de festas, no valor de 12x de R$149,90. Deixe claro que o foco é ALUGUEL / LOCAÇÃO por temporada (nunca fale em vender imóvel). Não use a frase "sem taxas" solta na arte; enfatize que o pagamento cai direto na conta do proprietário (PIX automático ou cartão em até 12x), sem intermediários. Nunca cite nomes de clientes como "Espaço Lazer". Destaque o fim dos curiosos (simulador de orçamento em tempo real e calendário sincronizado com Airbnb/Booking), aprovação sob controle do dono, contrato e recibo em PDF automáticos, IA no WhatsApp 24h (onde você assume quando quiser), painel financeiro, cupons, indicação/fidelidade e cronograma de limpeza exclusivo para a diarista.',
    ai_photo_prompt:
      "Usar foto original apenas aplicando moldura e layout publicitário da marca",
  },
  {
    id: "criacao-sites",
    label: "Agência: Criação de Sites Variados",
    title: "Criação de Sites Profissionais e Landing Pages",
    offer_price: "Sob medida • Parcelamento em 12x",
    benefits: [
      "Design moderno e rápido para celular",
      "Integração direta com WhatsApp e Pixel Meta",
      "Estrutura otimizada para aparecer no Google",
      "Domínio próprio e certificado SSL inclusos",
    ],
    prompt_instructions:
      "Crie um post vendendo criação de sites profissionais, institucionais e landing pages de alta conversão para empresas locais, clínicas, prestadores de serviço e comércios. Mostre que quem não tem site profissional perde credibilidade e vendas no Google e nos anúncios.",
    ai_photo_prompt:
      "Produto sobre bancada premium com iluminação fotográfica profissional",
  },
  {
    id: "trafego-pago",
    label: "Agência: Tráfego Pago (Meta & Google Ads)",
    title: "Gestão de Tráfego Pago & Anúncios",
    offer_price: "Planos Mensais para Empresas",
    benefits: [
      "Campanhas no Instagram, Facebook e Google",
      "Segmentação para clientes da sua região",
      "Otimização semanal de ROI e custo por lead",
      "Relatórios claros direto no WhatsApp",
    ],
    prompt_instructions:
      "Crie um post educativo e persuasivo vendendo gestão profissional de tráfego pago (Meta Ads e Google Ads). Ataque a dor de empresários que clicam em 'Impulsionar' sem estratégia e perdem dinheiro com curiosos. Convide a comentar 'EU QUERO' para receber diagnóstico.",
    ai_photo_prompt:
      "Usar foto original apenas aplicando moldura e layout publicitário da marca",
  },
  {
    id: "redes-sociais-ia",
    label: "Agência: Redes Sociais & Automação IA",
    title: "Gestão de Redes Sociais & Automação com IA",
    offer_price: "Presença Digital Completa",
    benefits: [
      "Conteúdos estratégicos que geram autoridade",
      "Calendário editorial consistente toda semana",
      "Atendimento automatizado com IA no WhatsApp",
      "Foco em transformar seguidores em clientes",
    ],
    prompt_instructions:
      "Crie um post vendendo gestão estratégica de redes sociais combinada com automação de atendimento com IA para empresas que não têm tempo de postar todo dia nem de responder dezenas de mensagens manualmente.",
    ai_photo_prompt:
      "Usar foto original apenas aplicando moldura e layout publicitário da marca",
  },
  {
    id: "calcados",
    label: "Loja: Calçados",
    title: "Calçados Confortáveis & Lançamentos",
    offer_price: "Até 6x sem juros • Envio para todo Brasil",
    benefits: [
      "Acabamento premium e conforto o dia todo",
      "Numeração completa disponível em estoque",
      "Troca fácil garantida e atendimento rápido",
      "Desconto especial pagando no PIX",
    ],
    prompt_instructions:
      "Crie um post desejável para loja de calçados destacando conforto, estilo, versatilidade para o dia a dia ou eventos, e convidando a comentar 'EU QUERO' ou chamar no WhatsApp para garantir o tamanho antes que acabe.",
    ai_photo_prompt:
      "Colocar o produto na mão de uma pessoa em ambiente moderno e iluminado",
  },
  {
    id: "roupas-intimas",
    label: "Loja: Roupas Íntimas / Lingerie",
    title: "Moda Íntima & Lingerie Exclusiva",
    offer_price: "Kits promocionais • Entrega discreta",
    benefits: [
      "Tecido macio que não marca na roupa",
      "Modelagem anatômica com sustentação perfeita",
      "Cores clássicas e novidades da coleção",
      "Atendimento reservado pelo WhatsApp",
    ],
    prompt_instructions:
      "Crie um post elegante, respeitoso e envolvente para loja de roupas íntimas / lingerie, destacando conforto extremo, autoestima, caimento perfeito e qualidade do tecido. CTA convidando a comentar 'EU QUERO' ou clicar no link da bio.",
    ai_photo_prompt:
      "Modelo usando o produto em cenário elegante de estúdio",
  },
  {
    id: "calca-jeans",
    label: "Loja: Calças Jeans",
    title: "Calças Jeans Premium com Caimento Perfeito",
    offer_price: "10% OFF no PIX • Tamanhos 34 ao 48",
    benefits: [
      "Jeans com elastano que modela sem apertar",
      "Lavagens modernas que não desbotam fácil",
      "Cintura perfeita e costura reforçada",
      "Combina com looks casuais ou sociais",
    ],
    prompt_instructions:
      "Crie um post focado na venda de calças jeans destacando caimento impecável, conforto do elastano, durabilidade e facilidade de combinar no dia a dia ou à noite.",
    ai_photo_prompt:
      "Modelo usando o produto em cenário elegante de estúdio",
  },
];

export const WEEKDAY_LABELS = [
  { value: 0, short: "Dom", full: "Domingo" },
  { value: 1, short: "Seg", full: "Segunda" },
  { value: 2, short: "Ter", full: "Terça" },
  { value: 3, short: "Qua", full: "Quarta" },
  { value: 4, short: "Qui", full: "Quinta" },
  { value: 5, short: "Sex", full: "Sexta" },
  { value: 6, short: "Sáb", full: "Sábado" },
];

export const SCHEDULE_TIME_SLOTS: string[] = (() => {
  const slots: string[] = [];
  for (let hour = 7; hour <= 23; hour++) {
    const hh = String(hour).padStart(2, "0");
    slots.push(`${hh}:00`);
    slots.push(`${hh}:30`);
  }
  return slots;
})();

export const DEFAULT_BRAND_CARD_LAYOUT: BrandCardLayout = "classic_luminous";

export function normalizeBrandCardLayout(
  raw?: string | null
): BrandCardLayout {
  if (raw === "split_dual_photo" || raw === "editorial_full_photo") {
    return raw;
  }
  return "classic_luminous";
}

export const BRAND_CARD_LAYOUTS: Array<{
  id: BrandCardLayout;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "classic_luminous",
    label: "1. Clássico Luminoso",
    shortLabel: "Clássico",
    description:
      "Cabeçalho em degradê, card central claro com diferenciais e rodapé com botão CTA.",
  },
  {
    id: "split_dual_photo",
    label: "2. Duas Fotos + Lateral",
    shortLabel: "2 Fotos + Lateral",
    description:
      "Duas fotos reais empilhadas à esquerda (50%) e painel lateral na cor primária com logo, título em destaque, ícones e botão CTA.",
  },
  {
    id: "editorial_full_photo",
    label: "3. Foto Full-Bleed",
    shortLabel: "Full-Bleed",
    description:
      "Foto em tela inteira de ponta a ponta com degradê na base, selo no topo, benefícios translúcidos e CTA de alto contraste.",
  },
];
