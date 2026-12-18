import crypto from "node:crypto";
import {
  buildFacebookMessengerPayload,
  buildInstagramDirectPayload,
  isOwnAccountComment,
  selectMatchingAutomationRule,
} from "./comment-automation-rules";
import {
  findCompanyIdByMetaChannel,
  findTopicIdByExternalPostId,
  getCompanySecrets,
  isCompanyCommentDmAllowed,
  listCommentAutomationsByCompany,
  reserveCommentAutomationLog,
  updateCommentAutomationLogResult,
} from "./store";
import type {
  CommentAutomationPlatform,
  CommentAutomationRule,
  CommentAutomationStatus,
} from "./types";

const META_GRAPH_VERSION = "v26.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

export interface MetaWebhookCommentEvent {
  platform: CommentAutomationPlatform;
  accountExternalId: string;
  postExternalId: string | null;
  commentId: string;
  commenterId: string | null;
  commenterName: string | null;
  commentText: string;
}

export class InvalidWebhookSignatureError extends Error {
  constructor() {
    super("Assinatura X-Hub-Signature-256 inválida.");
    this.name = "InvalidWebhookSignatureError";
  }
}

export function verifyMetaWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): boolean {
  const cleanSecret = appSecret.trim();
  if (!cleanSecret || !signatureHeader) return false;
  const expectedPrefix = "sha256=";
  const cleanSig = signatureHeader.trim();
  if (!cleanSig.startsWith(expectedPrefix)) return false;

  const providedHex = cleanSig.slice(expectedPrefix.length).trim();
  const computedHex = crypto
    .createHmac("sha256", cleanSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  try {
    const providedBuf = Buffer.from(providedHex, "hex");
    const computedBuf = Buffer.from(computedHex, "hex");
    if (providedBuf.length === 0 || providedBuf.length !== computedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(providedBuf, computedBuf);
  } catch {
    return false;
  }
}

async function metaGraphPost(
  path: string,
  accessToken: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; error?: string; raw?: Record<string, unknown> }> {
  const res = await fetch(`${META_GRAPH_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });

  const data = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!res.ok || data.error) {
    const errObj =
      data.error && typeof data.error === "object"
        ? (data.error as { message?: string; code?: number; error_subcode?: number })
        : undefined;
    const msg =
      errObj?.message || `Meta Graph API HTTP ${res.status} em ${path}`;
    return { ok: false, error: msg, raw: data };
  }
  return { ok: true, raw: data };
}

export async function resolveMetaPageAccessToken(
  systemToken: string,
  fbPageId: string
): Promise<string> {
  const cleanPageId = fbPageId.trim();
  if (!cleanPageId) return systemToken;
  try {
    const res = await fetch(
      `${META_GRAPH_BASE}/${encodeURIComponent(cleanPageId)}?fields=access_token`,
      {
        headers: { Authorization: `Bearer ${systemToken}` },
        signal: AbortSignal.timeout(10_000),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
    };
    if (res.ok && typeof data.access_token === "string" && data.access_token.trim()) {
      return data.access_token.trim();
    }
  } catch {
    // fallback para systemToken
  }
  return systemToken;
}

export async function subscribePageToMetaWebhook(params: {
  metaAccessToken: string;
  fbPageId: string;
}): Promise<{ success: boolean; detail: string }> {
  const pageToken = await resolveMetaPageAccessToken(
    params.metaAccessToken,
    params.fbPageId
  );
  const res = await metaGraphPost(
    `/${encodeURIComponent(params.fbPageId.trim())}/subscribed_apps`,
    pageToken,
    {
      subscribed_fields: ["feed", "messages"],
    }
  );
  if (!res.ok) {
    return {
      success: false,
      detail:
        res.error ||
        "Não foi possível inscrever a Página no Webhook da Meta.",
    };
  }
  return {
    success: true,
    detail: "Página inscrita nos eventos feed e messages do Webhook Meta!",
  };
}

export function extractMetaCommentEvents(
  payload: unknown
): MetaWebhookCommentEvent[] {
  if (!payload || typeof payload !== "object") return [];
  const p = payload as {
    object?: string;
    entry?: Array<{
      id?: string;
      changes?: Array<{
        field?: string;
        value?: Record<string, unknown>;
      }>;
    }>;
  };

  const objectType = String(p.object || "").toLowerCase();
  const entries = Array.isArray(p.entry) ? p.entry : [];
  const events: MetaWebhookCommentEvent[] = [];

  for (const entry of entries) {
    const accountExternalId = String(entry?.id || "").trim();
    if (!accountExternalId) continue;
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];

    for (const change of changes) {
      const field = String(change?.field || "").toLowerCase();
      const value =
        change?.value && typeof change.value === "object" ? change.value : null;
      if (!value) continue;

      if (objectType === "instagram" && field === "comments") {
        const commentId = String(value.id || "").trim();
        const commentText = String(value.text || "").trim();
        const from =
          value.from && typeof value.from === "object"
            ? (value.from as { id?: string; username?: string })
            : undefined;
        const media =
          value.media && typeof value.media === "object"
            ? (value.media as { id?: string })
            : undefined;
        if (!commentId || !commentText) continue;
        events.push({
          platform: "INSTAGRAM",
          accountExternalId,
          postExternalId: media?.id ? String(media.id).trim() : null,
          commentId,
          commenterId: from?.id ? String(from.id).trim() : null,
          commenterName: from?.username ? `@${String(from.username).trim()}` : null,
          commentText,
        });
      }

      if (objectType === "page" && field === "feed") {
        const item = String(value.item || "").toLowerCase();
        const verb = String(value.verb || "").toLowerCase();
        if (item !== "comment" || verb !== "add") continue;
        const commentId = String(value.comment_id || "").trim();
        const commentText = String(value.message || "").trim();
        const from =
          value.from && typeof value.from === "object"
            ? (value.from as { id?: string; name?: string })
            : undefined;
        if (!commentId || !commentText) continue;
        events.push({
          platform: "FACEBOOK",
          accountExternalId,
          postExternalId: value.post_id ? String(value.post_id).trim() : null,
          commentId,
          commenterId: from?.id ? String(from.id).trim() : null,
          commenterName: from?.name ? String(from.name).trim() : null,
          commentText,
        });
      }
    }
  }

  return events;
}

async function executeInstagramRule(params: {
  accessToken: string;
  igUserId: string;
  commentId: string;
  rule: CommentAutomationRule;
}): Promise<{
  dmStatus: CommentAutomationStatus;
  publicReplyStatus: CommentAutomationStatus;
  errorMessage: string | null;
}> {
  const errors: string[] = [];
  const dmPayload = buildInstagramDirectPayload({
    commentId: params.commentId,
    dmMessage: params.rule.dm_message,
    ctaUrl: params.rule.cta_url,
  });

  const dmRes = await metaGraphPost(
    `/${encodeURIComponent(params.igUserId)}/messages`,
    params.accessToken,
    dmPayload
  );
  const dmStatus: CommentAutomationStatus = dmRes.ok ? "SENT" : "ERROR";
  if (!dmRes.ok && dmRes.error) {
    errors.push(`Direct IG: ${dmRes.error}`);
  }

  let publicReplyStatus: CommentAutomationStatus = "SKIPPED";
  if (params.rule.reply_public_enabled) {
    const pubText =
      params.rule.public_reply_ig?.trim() || "Te enviei o link no Direct!";
    const pubRes = await metaGraphPost(
      `/${encodeURIComponent(params.commentId)}/replies`,
      params.accessToken,
      { message: pubText }
    );
    publicReplyStatus = pubRes.ok ? "SENT" : "ERROR";
    if (!pubRes.ok && pubRes.error) {
      errors.push(`Comentário IG: ${pubRes.error}`);
    }
  }

  return {
    dmStatus,
    publicReplyStatus,
    errorMessage: errors.length > 0 ? errors.join(" | ") : null,
  };
}

async function executeFacebookRule(params: {
  accessToken: string;
  fbPageId: string;
  commentId: string;
  rule: CommentAutomationRule;
}): Promise<{
  dmStatus: CommentAutomationStatus;
  publicReplyStatus: CommentAutomationStatus;
  errorMessage: string | null;
}> {
  const errors: string[] = [];
  const pageToken = await resolveMetaPageAccessToken(
    params.accessToken,
    params.fbPageId
  );
  const payloads = buildFacebookMessengerPayload({
    commentId: params.commentId,
    dmMessage: params.rule.dm_message,
    ctaUrl: params.rule.cta_url,
    ctaButtonLabel: params.rule.cta_button_label,
  });

  let dmRes = await metaGraphPost(
    `/${encodeURIComponent(params.fbPageId)}/messages`,
    pageToken,
    payloads.primary
  );
  if (!dmRes.ok && payloads.fallback) {
    // Caso a Meta recuse template de botão em algum contexto, envia texto com URL clicável
    dmRes = await metaGraphPost(
      `/${encodeURIComponent(params.fbPageId)}/messages`,
      pageToken,
      payloads.fallback
    );
  }
  const dmStatus: CommentAutomationStatus = dmRes.ok ? "SENT" : "ERROR";
  if (!dmRes.ok && dmRes.error) {
    errors.push(`Messenger FB: ${dmRes.error}`);
  }

  let publicReplyStatus: CommentAutomationStatus = "SKIPPED";
  if (params.rule.reply_public_enabled) {
    const pubText =
      params.rule.public_reply_fb?.trim() || "Te enviei o link no Messenger!";
    const pubRes = await metaGraphPost(
      `/${encodeURIComponent(params.commentId)}/comments`,
      pageToken,
      { message: pubText }
    );
    publicReplyStatus = pubRes.ok ? "SENT" : "ERROR";
    if (!pubRes.ok && pubRes.error) {
      errors.push(`Comentário FB: ${pubRes.error}`);
    }
  }

  return {
    dmStatus,
    publicReplyStatus,
    errorMessage: errors.length > 0 ? errors.join(" | ") : null,
  };
}

export async function processIncomingMetaWebhookPayload(params: {
  payload: unknown;
  rawBody: string;
  signatureHeader: string | null;
}): Promise<{
  eventsReceived: number;
  processed: number;
  skipped: number;
}> {
  const globalSecret = process.env.META_APP_SECRET?.trim() || "";
  const events = extractMetaCommentEvents(params.payload);

  if (events.length === 0 && globalSecret) {
    const validGlobal = verifyMetaWebhookSignature(
      params.rawBody,
      params.signatureHeader,
      globalSecret
    );
    if (!validGlobal) {
      throw new InvalidWebhookSignatureError();
    }
  }

  let processed = 0;
  let skipped = 0;

  for (const evt of events) {
    try {
      const companyId = await findCompanyIdByMetaChannel(
        evt.platform,
        evt.accountExternalId
      );
      if (!companyId) {
        if (globalSecret) {
          const validGlobal = verifyMetaWebhookSignature(
            params.rawBody,
            params.signatureHeader,
            globalSecret
          );
          if (!validGlobal) {
            throw new InvalidWebhookSignatureError();
          }
        }
        skipped += 1;
        continue;
      }

      const [secrets, planAccess] = await Promise.all([
        getCompanySecrets(companyId),
        isCompanyCommentDmAllowed(companyId),
      ]);

      const companySecret = secrets.meta_app_secret?.trim() || "";
      if (companySecret || globalSecret) {
        const validCompany = companySecret
          ? verifyMetaWebhookSignature(
              params.rawBody,
              params.signatureHeader,
              companySecret
            )
          : false;
        const validGlobal = globalSecret
          ? verifyMetaWebhookSignature(
              params.rawBody,
              params.signatureHeader,
              globalSecret
            )
          : false;
        if (!validCompany && !validGlobal) {
          throw new InvalidWebhookSignatureError();
        }
      }

      if (
        isOwnAccountComment({
          platform: evt.platform,
          commenterId: evt.commenterId,
          igUserId: secrets.ig_user_id,
          fbPageId: secrets.fb_page_id,
        })
      ) {
        skipped += 1;
        continue;
      }

      if (
        !planAccess.allowed ||
        !secrets.meta_webhook_enabled ||
        !secrets.meta_access_token
      ) {
        skipped += 1;
        continue;
      }

      const [{ rules }, topicId] = await Promise.all([
        listCommentAutomationsByCompany(companyId),
        findTopicIdByExternalPostId(companyId, evt.platform, evt.postExternalId),
      ]);

      const match = selectMatchingAutomationRule({
        platform: evt.platform,
        commentText: evt.commentText,
        topicId,
        rules,
      });

      if (!match) {
        skipped += 1;
        continue;
      }

      const reservation = await reserveCommentAutomationLog({
        company_id: companyId,
        automation_id: match.rule.id,
        topic_id: topicId,
        platform: evt.platform,
        post_external_id: evt.postExternalId,
        comment_id: evt.commentId,
        commenter_id: evt.commenterId,
        commenter_name: evt.commenterName,
        comment_text: evt.commentText,
        matched_keyword: match.matchedKeyword,
        dm_status: "SKIPPED",
        public_reply_status: "SKIPPED",
        error_message: null,
      });

      if (!reservation.reserved) {
        skipped += 1;
        continue;
      }

      const execResult =
        evt.platform === "INSTAGRAM"
          ? await executeInstagramRule({
              accessToken: secrets.meta_access_token,
              igUserId: secrets.ig_user_id || evt.accountExternalId,
              commentId: evt.commentId,
              rule: match.rule,
            })
          : await executeFacebookRule({
              accessToken: secrets.meta_access_token,
              fbPageId: secrets.fb_page_id || evt.accountExternalId,
              commentId: evt.commentId,
              rule: match.rule,
            });

      await updateCommentAutomationLogResult(reservation.id, companyId, {
        dm_status: execResult.dmStatus,
        public_reply_status: execResult.publicReplyStatus,
        error_message: execResult.errorMessage,
      });
      processed += 1;
    } catch (err) {
      if (err instanceof InvalidWebhookSignatureError) {
        throw err;
      }
      skipped += 1;
    }
  }

  return {
    eventsReceived: events.length,
    processed,
    skipped,
  };
}
