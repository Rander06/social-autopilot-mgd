export function normalizeKeywordText(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseKeywordsInput(raw: string | string[]): string[] {
  const parts = Array.isArray(raw)
    ? raw
    : String(raw || "").split(/[,;\n\r]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const clean = part.trim();
    const norm = normalizeKeywordText(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(clean);
  }
  return result;
}

export function matchCommentAgainstRule(
  commentText: string,
  rule: {
    match_mode: "KEYWORDS" | "ANY";
    keywords_json: string[];
  }
): { matched: boolean; matchedKeyword: string | null } {
  const normComment = normalizeKeywordText(commentText);
  if (!normComment) {
    return { matched: false, matchedKeyword: null };
  }

  if (rule.match_mode === "ANY") {
    return { matched: true, matchedKeyword: "*" };
  }

  const keywords = Array.isArray(rule.keywords_json) ? rule.keywords_json : [];
  const paddedComment = ` ${normComment} `;

  for (const rawKw of keywords) {
    const normKw = normalizeKeywordText(rawKw);
    if (!normKw) continue;
    if (paddedComment.includes(` ${normKw} `)) {
      return { matched: true, matchedKeyword: rawKw };
    }
    if (normKw.length >= 4 && normComment.includes(normKw)) {
      return { matched: true, matchedKeyword: rawKw };
    }
  }

  return { matched: false, matchedKeyword: null };
}

export interface MatchableAutomationRule {
  id: string;
  topic_id: string | null;
  is_active: boolean;
  apply_instagram: boolean;
  apply_facebook: boolean;
  match_mode: "KEYWORDS" | "ANY";
  keywords_json: string[];
}

/**
 * Seleciona a regra vencedora para o comentário recebido:
 * 1) Filtra apenas regras ativas no canal (Instagram ou Facebook).
 * 2) Prioriza regras vinculadas ao `topic_id` do post (quando identificado).
 * 3) Faz fallback para regras globais (`topic_id === null`).
 */
export function selectMatchingAutomationRule<
  T extends MatchableAutomationRule,
>(params: {
  platform: "INSTAGRAM" | "FACEBOOK";
  commentText: string;
  topicId: string | null;
  rules: T[];
}): { rule: T; matchedKeyword: string | null } | null {
  const channelRules = params.rules.filter((r) => {
    if (!r.is_active) return false;
    return params.platform === "INSTAGRAM"
      ? Boolean(r.apply_instagram)
      : Boolean(r.apply_facebook);
  });

  if (channelRules.length === 0) return null;

  const pickFrom = (candidates: T[]) => {
    // Regras KEYWORDS têm prioridade sobre coringas ANY dentro do mesmo nível
    const ordered = [...candidates].sort((a, b) => {
      if (a.match_mode === b.match_mode) return 0;
      return a.match_mode === "KEYWORDS" ? -1 : 1;
    });
    for (const rule of ordered) {
      const m = matchCommentAgainstRule(params.commentText, rule);
      if (m.matched) {
        return { rule, matchedKeyword: m.matchedKeyword };
      }
    }
    return null;
  };

  if (params.topicId) {
    const topicRules = channelRules.filter(
      (r) => r.topic_id === params.topicId
    );
    const topicHit = pickFrom(topicRules);
    if (topicHit) return topicHit;
  }

  const globalRules = channelRules.filter((r) => !r.topic_id);
  return pickFrom(globalRules);
}

export function isOwnAccountComment(params: {
  platform: "INSTAGRAM" | "FACEBOOK";
  commenterId?: string | null;
  igUserId?: string | null;
  fbPageId?: string | null;
}): boolean {
  const commenterId = String(params.commenterId || "").trim();
  if (!commenterId) return false;
  if (params.platform === "INSTAGRAM") {
    const ownIg = String(params.igUserId || "").trim();
    return Boolean(ownIg && commenterId === ownIg);
  }
  const ownFb = String(params.fbPageId || "").trim();
  return Boolean(ownFb && commenterId === ownFb);
}

export function isValidHttpUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== "string") return false;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function buildPrivateReplyText(
  dmMessage: string,
  ctaUrl?: string | null
): string {
  const cleanMsg = String(dmMessage || "").trim();
  const cleanUrl = String(ctaUrl || "").trim();
  if (!cleanUrl) return cleanMsg;
  if (cleanMsg.includes(cleanUrl)) return cleanMsg;
  return cleanMsg ? `${cleanMsg}\n\n${cleanUrl}` : cleanUrl;
}

export function buildInstagramDirectPayload(params: {
  commentId: string;
  dmMessage: string;
  ctaUrl?: string | null;
}) {
  return {
    recipient: { comment_id: params.commentId },
    message: {
      text: buildPrivateReplyText(params.dmMessage, params.ctaUrl),
    },
  };
}

export function buildFacebookMessengerPayload(params: {
  commentId: string;
  dmMessage: string;
  ctaUrl?: string | null;
  ctaButtonLabel?: string | null;
}) {
  const textFallbackPayload = {
    recipient: { comment_id: params.commentId },
    message: {
      text: buildPrivateReplyText(params.dmMessage, params.ctaUrl),
    },
  };

  const cleanUrl = String(params.ctaUrl || "").trim();
  const cleanMsg = String(params.dmMessage || "").trim();
  if (isValidHttpUrl(cleanUrl)) {
    const buttonLabel =
      String(params.ctaButtonLabel || "").trim() || "Acessar link";
    return {
      primary: {
        recipient: { comment_id: params.commentId },
        message: {
          attachment: {
            type: "template",
            payload: {
              template_type: "button",
              text: (cleanMsg || "Confira no link abaixo:").slice(0, 640),
              buttons: [
                {
                  type: "web_url",
                  url: cleanUrl,
                  title: buttonLabel.slice(0, 20),
                },
              ],
            },
          },
        },
      },
      fallback: textFallbackPayload,
    };
  }

  return {
    primary: textFallbackPayload,
    fallback: null,
  };
}
