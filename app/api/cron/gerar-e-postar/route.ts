import { NextRequest, NextResponse } from "next/server";
import {
  decodeImageSelectionOverride,
  decodeTextSelectionOverride,
  resolveCompanyAIServicePreferences,
  resolveTopicImageSelection,
  resolveTopicTextSelection,
  toLegacyImageProvider,
  toLegacyTextProvider,
} from "@/lib/ai-catalog";
import {
  AICreditError,
  autoTagUntaggedTopicPhotos,
  buildOnTheFlyStory916Url,
  buildVertical916FromFeedUrl,
  cleanCreativePrompt,
  deleteR2AssetsByUrls,
  encodeCreativeJpegBuffer,
  enhanceProductPhotoWithAI,
  generateContentWithMultiAI,
  generateFullCreativeWithAI,
  optimizeOriginalPhotoForR2,
  publishToMetaChannels,
  publishToTikTok,
  ReferencePhotoInput,
  uploadBufferToR2,
} from "@/lib/ai-engine";
import { renderArtSlidesBuffers } from "@/lib/art-renderer";
import { assignUniquePhotosToSlides } from "@/lib/carousel-photo-matcher";
import { normalizeBrandCardLayout } from "@/lib/presets";
import { getSessionFromRequest } from "@/lib/crypto";
import {
  buildDemoStudioPreviewResult,
  isDemoCompany,
} from "@/lib/demo-mode";
import {
  checkR2MediaUrlAlive,
  selectNextRepostCandidate,
} from "@/lib/repost-engine";
import {
  generateVeoBackgroundClip,
  ReelsAudioMood,
  renderReelsMp4WithCloudRun,
  splitVideoForStoriesWithCloudRun,
} from "@/lib/reels-engine";
import {
  appendAuditLog,
  assertCompanyStorageQuota,
  checkCompanyQuotaAndStatus,
  findDueScheduledTopics,
  getBrandSettings,
  getCompanySecrets,
    getLastTopicHeadlines,
  incrementCompanyPostUsage,
  listPhotosByCompany,
  listPostsHistory,
  listTopicsByCompany,
  markTopicPhotoUsed,
  normalizePublishTargets,
  pickNextTopicForCompany,
  pickNextTopicPhoto,
  pickNextTopicPhotosBatch,
  pickTopicReferencePhotos,
  recordGeneratedPost,
  refreshTikTokTokenIfNeeded,
  updatePostRecord,
  updateTopicPhotoMetadata,
  upsertTopic,
} from "@/lib/store";
import {
  AIPhotoMode,
  AspectRatio,
  GeneratedContentPayload,
  isCreativeAiPhotoMode,
  isPlanAiPhotoRequired,
  PostFormat,
  PublishedMetaChannelIds,
  PublishTargets,
  Topic,
  TopicPhotoUsageMode,
  TopicRepostCaptionMode,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function getSaoPauloSlotAndDow(now = new Date()): { slot: string; dow: number } {
  // Adiciona 5 minutos para tolerar pequenos adiantamentos do pg_cron (ex.: 11:59:58)
  const adjusted = new Date(now.getTime() + 5 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(adjusted);

  const partMap: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") partMap[p.type] = p.value;
  }

  const dowMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const dow = dowMap[partMap.weekday || ""] ?? adjusted.getUTCDay();
  const hh = (partMap.hour || "10").padStart(2, "0");
  const mm = Number(partMap.minute || "0") >= 30 ? "30" : "00";
  return { slot: `${hh}:${mm}`, dow };
}

async function runPostPipeline(params: {
  companyId: string;
  topic?: Topic | null;
  customTitle?: string;
  customPrompt?: string;
  offerPrice?: string | null;
  benefits?: string[];
  format?: PostFormat;
  slidesCount?: number;
  aspectRatio?: AspectRatio;
  aiPhotoMode?: AIPhotoMode;
  aiPhotoPrompt?: string | null;
  photoUsageMode?: TopicPhotoUsageMode | null;
  preferredTextAI?: "GEMINI" | "OPENAI" | "CLAUDE" | null;
  preferredTextModel?: string | null;
  preferredImageAI?: "GEMINI" | "OPENAI" | "OPENAI_MINI" | null;
  preferredImageModel?: string | null;
  allowImageFallback?: boolean;
  publishToStories?: boolean;
  publishTargets?: Partial<PublishTargets> | null;
  manualPhotoUrl?: string | null;
  manualPhotoBase64?: string | null;
  manualPhotoContentType?: string | null;
  editedContent?: GeneratedContentPayload | null;
  existingImageUrls?: string[] | null;
  existingStoryImageUrls?: string[] | null;
  existingVideoUrl?: string | null;
  videoDurationSec?: number | null;
  reelsAudioMood?: ReelsAudioMood | null;
  previewOnly?: boolean;
  saveAsDraft?: boolean;
  forcePublish?: boolean;
  draftPostId?: string | null;
  repostSourcePostId?: string | null;
  repostCaptionModeOverride?: TopicRepostCaptionMode;
  repostTestOnly?: boolean;
  userId?: string | null;
}) {
  const pipelineStartedAt = Date.now();
  const logs: string[] = [];
  const log = (m: string) => logs.push(`[${new Date().toISOString()}] ${m}`);

  const quota = await checkCompanyQuotaAndStatus(params.companyId);
  if (!quota.allowed) {
    throw new Error(quota.reason || "Empresa bloqueada ou cota atingida.");
  }

  const topic = params.topic || null;
  const format: PostFormat =
    params.format || topic?.post_format || "SINGLE";
  const slidesCount =
    format === "CAROUSEL"
      ? Math.min(8, Math.max(2, params.slidesCount || topic?.slides_count || 3))
      : 1;
  const rawAiPhotoMode: AIPhotoMode =
    params.aiPhotoMode || topic?.ai_photo_mode || "NONE";
  const aiPhotoMode: AIPhotoMode =
    rawAiPhotoMode === "EDITORIAL_MOCKUP" || rawAiPhotoMode === "AI_REAL_PHOTOS"
      ? "AI_FULL_CREATIVE"
      : rawAiPhotoMode;
  const isCreativeAi = isCreativeAiPhotoMode(aiPhotoMode);
  const isRawVideo = aiPhotoMode === "RAW_VIDEO";
  const resolvedPhotoUsageMode: TopicPhotoUsageMode =
    params.photoUsageMode ||
    topic?.photo_usage_mode ||
    (isCreativeAi ? "MULTI_REFERENCE" : "SINGLE_QUEUE");
  const skipAllTopicPhotos =
    aiPhotoMode === "AI_FULL_CREATIVE" && resolvedPhotoUsageMode === "NO_PHOTO";
  const shouldUseMultiRef =
    isCreativeAi && resolvedPhotoUsageMode === "MULTI_REFERENCE";
  const isSequentialMultiSlideMode =
    (aiPhotoMode === "RAW_ART" || aiPhotoMode === "NONE") && slidesCount > 1;
  const shouldPickQueuedPhoto =
    !skipAllTopicPhotos &&
    !params.manualPhotoUrl?.trim() &&
    !params.manualPhotoBase64 &&
    (shouldUseMultiRef || !params.editedContent?.original_photo_url) &&
    Boolean(topic);

  const [brand, secrets, prefetchedHeadlines] = await Promise.all([
    getBrandSettings(params.companyId),
    getCompanySecrets(params.companyId),
    !params.editedContent && topic
      ? getLastTopicHeadlines(params.companyId, topic.id, 10)
      : Promise.resolve([] as string[]),
  ]);
  const reusingExistingImages = Boolean(
    !params.previewOnly &&
      params.existingImageUrls &&
      params.existingImageUrls.length > 0
  );
  const cardLayout = normalizeBrandCardLayout(brand.card_layout);
  const shouldUseSemanticSlideMatcher =
    aiPhotoMode === "NONE" &&
    Boolean(topic) &&
    !params.manualPhotoUrl?.trim() &&
    !params.manualPhotoBase64 &&
    !reusingExistingImages &&
    (format === "CAROUSEL" || cardLayout === "split_dual_photo");

  const activeTopicPhotos =
    shouldUseSemanticSlideMatcher && topic
      ? (await listPhotosByCompany(params.companyId)).filter(
          (p) => p.topic_id === topic.id && p.include_in_ai !== false
        )
      : [];

  const effectiveQueueCount =
    aiPhotoMode === "NONE" && cardLayout === "split_dual_photo"
      ? slidesCount === 1
        ? 2
        : Math.min(12, slidesCount * 2)
      : isSequentialMultiSlideMode
        ? slidesCount
        : 1;
  const rawArtPauseWhenDone =
    (aiPhotoMode === "RAW_ART" || isRawVideo) &&
    topic?.raw_art_queue_mode === "PAUSE_WHEN_DONE";
  const onlyUnusedForRawArt = rawArtPauseWhenDone && !params.previewOnly;
  const queueMediaFilter: "IMAGE" | "VIDEO" = isRawVideo ? "VIDEO" : "IMAGE";
  const [prefetchedPhotoBatch, prefetchedRefPhotos] =
    shouldPickQueuedPhoto && topic && !shouldUseSemanticSlideMatcher
      ? shouldUseMultiRef
        ? [
            [] as Awaited<ReturnType<typeof pickNextTopicPhotosBatch>>,
            await pickTopicReferencePhotos(params.companyId, topic.id, 6),
          ]
        : effectiveQueueCount > 1
          ? [
              await pickNextTopicPhotosBatch(
                params.companyId,
                topic.id,
                effectiveQueueCount,
                {
                  onlyUnused: onlyUnusedForRawArt ? true : undefined,
                  mediaType: queueMediaFilter,
                }
              ),
              [] as Awaited<ReturnType<typeof pickTopicReferencePhotos>>,
            ]
          : [
              await pickNextTopicPhoto(params.companyId, topic.id, {
                onlyUnused: onlyUnusedForRawArt ? true : undefined,
                mediaType: queueMediaFilter,
              }).then((p) => (p ? [p] : [])),
              [] as Awaited<ReturnType<typeof pickTopicReferencePhotos>>,
            ]
      : [
          [] as Awaited<ReturnType<typeof pickNextTopicPhotosBatch>>,
          [] as Awaited<ReturnType<typeof pickTopicReferencePhotos>>,
        ];
  const publishTargets = normalizePublishTargets(
    params.publishTargets || topic?.publish_targets,
    params.publishToStories ?? topic?.publish_to_stories
  );
  const needsFeed = publishTargets.ig_feed || publishTargets.fb_feed;
  const needsReels = Boolean(publishTargets.ig_reels || publishTargets.fb_reels);
  const needsVertical =
    publishTargets.ig_stories ||
    publishTargets.fb_stories ||
    publishTargets.tiktok_feed ||
    needsReels;
  const aspectRatio: AspectRatio =
    !needsFeed && needsVertical ? "9:16" : "1:1";

  if (format === "CAROUSEL" && !quota.plan.allow_carousel) {
    throw new Error(
      `O plano "${quota.plan.name}" não habilita Carrosséis. Faça upgrade no Super Admin.`
    );
  }

  if (isPlanAiPhotoRequired(aiPhotoMode) && !quota.plan.allow_ai_photo) {
    throw new Error(
      `O plano "${quota.plan.name}" não habilita Imagem/Foto com IA. Use Padrão (Cards originais) ou Arte Pronta, ou faça upgrade de plano.`
    );
  }

  const approvalMode =
    !params.forcePublish && topic?.approval_mode === "DRAFT"
      ? "DRAFT"
      : "AUTO";

  const needsMetaTarget =
    publishTargets.ig_feed ||
    publishTargets.ig_stories ||
    publishTargets.ig_reels ||
    publishTargets.fb_feed ||
    publishTargets.fb_stories ||
    publishTargets.fb_reels;

  const hasAnyClientAiKey = Boolean(
    secrets.gemini_api_key?.trim() ||
      secrets.openai_api_key?.trim() ||
      secrets.anthropic_api_key?.trim()
  );

  const hasMetaConnected = Boolean(
    secrets.meta_access_token?.trim() &&
      (secrets.ig_user_id?.trim() || secrets.fb_page_id?.trim())
  );
  const hasTikTokConnected = Boolean(secrets.tiktok_enabled);
  const manualRepostPostId = params.repostSourcePostId?.trim() || null;
  const shouldCheckTopicRepost =
    !manualRepostPostId &&
    !params.previewOnly &&
    !params.draftPostId &&
    !reusingExistingImages &&
    !params.manualPhotoUrl?.trim() &&
    !params.manualPhotoBase64 &&
    aiPhotoMode !== "RAW_ART" &&
    !isRawVideo &&
    Boolean(topic?.repost_mode && topic.repost_mode !== "OFF");

  if (manualRepostPostId || shouldCheckTopicRepost) {
    const companyPosts = await listPostsHistory(params.companyId, 500);
    const repostOnlyTargetIsReels =
      needsReels &&
      !needsFeed &&
      !publishTargets.ig_stories &&
      !publishTargets.fb_stories &&
      !publishTargets.tiktok_feed;
    const topicTitleForRepost =
      params.customTitle?.trim() || topic?.title || "Campanha Especial";

    let chosenCandidate: Awaited<ReturnType<typeof listPostsHistory>>[number] | null =
      null;
    let aliveVideoUrl: string | null = null;
    let usedCooldownFallback = false;

    if (manualRepostPostId) {
      const sourcePost = companyPosts.find(
        (p) => p.id === manualRepostPostId && p.company_id === params.companyId
      );
      if (!sourcePost) {
        throw new Error("Post original não encontrado para repostagem.");
      }
      const srcUrls = Array.isArray(sourcePost.image_urls_json)
        ? sourcePost.image_urls_json
            .map((u) => (typeof u === "string" ? u.trim() : ""))
            .filter(Boolean)
        : [];
      if (srcUrls.length === 0) {
        throw new Error("Este post não possui imagem salva no R2 para repostar.");
      }
      for (const u of srcUrls) {
        const alive = await checkR2MediaUrlAlive(u);
        if (!alive) {
          throw new Error(
            "A mídia deste post já foi excluída do armazenamento R2 e não pode ser repostada."
          );
        }
      }
      if (
        needsReels &&
        typeof sourcePost.content_json?.video_url === "string" &&
        sourcePost.content_json.video_url.trim()
      ) {
        const vidUrl = sourcePost.content_json.video_url.trim();
        const vidAlive = await checkR2MediaUrlAlive(vidUrl);
        if (vidAlive) aliveVideoUrl = vidUrl;
      }
      chosenCandidate = { ...sourcePost, image_urls_json: srcUrls };
    } else if (topic?.repost_mode && topic.repost_mode !== "OFF") {
      const targetPool = topic.repost_target_pool ?? 15;
      const selection = await selectNextRepostCandidate({
        posts: companyPosts,
        topicId: topic.id,
        format,
        needsReels,
        repostOnlyTargetIsReels,
        mode: topic.repost_mode,
        targetPoolSize: targetPool,
        minAgeDays: topic.repost_min_days ?? 15,
        cycleRepostCount: topic.repost_cycle_reposts ?? 3,
        cycleNewCount: topic.repost_cycle_new ?? 0,
      });

      if (selection.action === "CREATE_NEW") {
        if (params.repostTestOnly) {
          const skipMsg =
            selection.createNewReason === "INTERLEAVE_NEW_TURN"
              ? `Teste de repost: ${selection.cycleStatusText} Nenhuma arte nova foi gerada pelo botão de teste (0 gastos de IA/R2).`
              : `Acervo atual: ${selection.alivePoolCount}/${targetPool} criativo(s) vivo(s) no R2. Nenhuma arte nova foi gerada pelo botão de teste — o repost automático começará ao atingir ${targetPool} criativos.`;
          log(skipMsg);
          return {
            success: true,
            skippedNewCreation: true,
            alivePoolCount: selection.alivePoolCount,
            targetPool,
            message: skipMsg,
            logs,
          };
        }
        log(
          selection.createNewReason === "INTERLEAVE_NEW_TURN"
            ? selection.cycleStatusText ||
                "Ciclo de intercalação: gerando novo criativo antes do próximo bloco de repostagens."
            : `Acervo de repostagem: ${selection.alivePoolCount}/${targetPool} criativo(s) vivo(s) no R2 — gerando novo criativo até atingir a meta.`
        );
      } else if (selection.action === "SKIP_EMPTY_POOL") {
        const skipMsg = `Repostagem pausada: nenhuma mídia viva encontrada no R2 para o assunto "${topicTitleForRepost}" (Modo: Só Repostar Acervo). Nenhum gasto de IA ou R2 foi gerado.`;
        log(skipMsg);
        await recordGeneratedPost({
          company_id: params.companyId,
          topic_id: topic.id,
          topic_title: topicTitleForRepost,
          ai_provider_used: "REPOST (Pausado)",
          format,
          aspect_ratio: aspectRatio,
          slides_count: 0,
          headline: "Repostagem pausada: acervo vazio no R2",
          content_json: {
            tema_visual: "",
            headline_arte: "Repostagem pausada: acervo vazio no R2",
            subtitulo_arte: "",
            dor_vs_solucao: "",
            destaque_selo: "",
            beneficios: [],
            slides: [],
            legenda: skipMsg,
            hashtags: "",
          },
          image_urls_json: [],
          publish_targets: publishTargets,
          ig_post_id: null,
          fb_post_id: null,
          tiktok_post_id: null,
          status: "ERROR",
          logs_json: logs,
        }).catch(() => {});
        await appendAuditLog({
          company_id: params.companyId,
          user_id: params.userId,
          action: "REPOST_SKIPPED_EMPTY_POOL",
          details_json: {
            topic_id: topic.id,
            topic_title: topicTitleForRepost,
          },
        }).catch(() => {});
        throw new Error(skipMsg);
      } else if (selection.candidate) {
        chosenCandidate = selection.candidate;
        aliveVideoUrl = selection.aliveVideoUrl ?? null;
        usedCooldownFallback = Boolean(selection.usedCooldownFallback);
      }
    }

    if (chosenCandidate) {
      if (!hasMetaConnected && !hasTikTokConnected) {
        throw new Error(
          "Nenhuma rede social conectada (Instagram/Facebook ou TikTok). Conecte suas redes na aba Integrações antes de repostar."
        );
      }
      if (
        !params.previewOnly &&
        !params.saveAsDraft &&
        approvalMode === "AUTO" &&
        needsMetaTarget &&
        !secrets.meta_access_token?.trim()
      ) {
        throw new Error(
          "META_ACCESS_TOKEN não configurado nas Integrações desta empresa."
        );
      }

      const captionMode: TopicRepostCaptionMode =
        params.repostCaptionModeOverride || topic?.repost_caption_mode || "SAME";
      const repostImageUrls = [...chosenCandidate.image_urls_json];
      const repostFormat: PostFormat =
        repostImageUrls.length > 1 ? "CAROUSEL" : "SINGLE";
      const repostAspectRatio: AspectRatio =
        !needsFeed && needsVertical ? "9:16" : chosenCandidate.aspect_ratio || aspectRatio;
      const repostStoryImageUrls = needsVertical
        ? repostAspectRatio === "9:16"
          ? [...repostImageUrls]
          : repostImageUrls.map((u) => buildOnTheFlyStory916Url(u))
        : [];
      const repostVideoUrl = needsReels ? aliveVideoUrl : null;
      if (needsReels && !aliveVideoUrl) {
        log(
          "Vídeo Reels anterior não está mais no R2; repostando imagem sem gerar novo MP4 (0 MB no R2)."
        );
      }

      const baseContent: GeneratedContentPayload = {
        ...chosenCandidate.content_json,
        is_repost: true,
        reposted_from_post_id: chosenCandidate.id,
        exclude_from_repost: false,
      };
      delete baseContent.published_meta_ids;
      delete baseContent.organic_metrics;

      let repostProviderUsed = "REPOST (0 MB R2)";
      if (captionMode === "NEW_AI") {
        if (!hasAnyClientAiKey) {
          log(
            "Legenda nova por IA solicitada, mas nenhuma chave de IA está cadastrada — reutilizando legenda original."
          );
        } else {
          try {
            const aiPrefsRepost = resolveCompanyAIServicePreferences({
              preferred_text_ai: secrets.preferred_text_ai,
              preferred_image_ai: secrets.preferred_image_ai,
              ai_service_preferences: secrets.ai_service_preferences,
            });
            const resolvedTextPref =
              resolveTopicTextSelection(
                params.preferredTextAI || topic?.preferred_text_ai,
                params.preferredTextModel || topic?.preferred_text_model
              ) || aiPrefsRepost.post_copy;
            const refreshed = await generateContentWithMultiAI({
              companyName: quota.company.name,
              topicTitle: topicTitleForRepost,
              promptInstructions: `${topic?.prompt_instructions || ""}\nEscreva uma NOVA legenda e hashtags (ângulo diferente da anterior) para republicar a arte já pronta com título: "${chosenCandidate.headline}".`.trim(),
              offerPrice: topic?.offer_price || null,
              benefits: topic?.benefits_json || [],
              format: repostFormat,
              slidesCount: repostImageUrls.length,
              ctaDefault: brand.cta_default || "Fale conosco no WhatsApp",
              previousHeadlines: [chosenCandidate.headline],
              preferredProvider: toLegacyTextProvider(resolvedTextPref.provider),
              preferredModel: resolvedTextPref.model,
              keys: {
                gemini: secrets.gemini_api_key,
                openai: secrets.openai_api_key,
                anthropic: secrets.anthropic_api_key,
              },
              logs,
            });
            baseContent.legenda =
              refreshed.content.legenda || baseContent.legenda;
            baseContent.hashtags =
              refreshed.content.hashtags || baseContent.hashtags;
            repostProviderUsed = `REPOST + ${refreshed.providerUsed} (Legenda)`;
          } catch (capErr) {
            log(
              `Aviso ao renovar legenda por IA (${
                capErr instanceof Error ? capErr.message : String(capErr)
              }); reutilizando legenda original.`
            );
          }
        }
      }

      baseContent.video_url = repostVideoUrl;
      log(
        `Repostagem ativada: reutilizando mídia existente do R2 (post original ${chosenCandidate.id}, 0 KB gravados no R2${
          usedCooldownFallback ? ", acervo em rotação rápida" : ""
        }).`
      );

      if (approvalMode === "DRAFT" && !manualRepostPostId) {
        log(
          "Assunto configurado como Aprovação Manual: repost salvo como rascunho no Dashboard."
        );
        const savedDraft = await recordGeneratedPost({
          company_id: params.companyId,
          topic_id: topic?.id || chosenCandidate.topic_id || null,
          topic_title: topicTitleForRepost,
          ai_provider_used: repostProviderUsed,
          format: repostFormat,
          aspect_ratio: repostAspectRatio,
          slides_count: repostImageUrls.length,
          headline: baseContent.headline_arte || chosenCandidate.headline,
          content_json: baseContent,
          image_urls_json: repostImageUrls,
          story_image_urls_json: repostStoryImageUrls,
          publish_targets: publishTargets,
          ig_post_id: null,
          fb_post_id: null,
          tiktok_post_id: null,
          status: "PENDING_APPROVAL",
          logs_json: logs,
        });
        await appendAuditLog({
          company_id: params.companyId,
          user_id: params.userId,
          action: "POST_DRAFT_CREATED",
          details_json: {
            post_id: savedDraft.id,
            reposted_from_post_id: chosenCandidate.id,
            headline: savedDraft.headline,
          },
        });
        return {
          success: true,
          status: "PENDING_APPROVAL",
          isRepost: true,
          providerUsed: repostProviderUsed,
          imageProviderUsed: "REPOST (0 MB R2)",
          postRecord: savedDraft,
          imageUrl: repostImageUrls[0],
          imageUrls: repostImageUrls,
          storyImageUrls: repostStoryImageUrls,
          videoUrl: repostVideoUrl,
          publishTargets,
          post: baseContent,
          logs,
        };
      }

      const fullCaptionRepost = `${(baseContent.legenda || "").trim()}\n\n${(
        baseContent.hashtags || ""
      ).trim()}`.trim();
      const freshTikTokTokenRepost = await refreshTikTokTokenIfNeeded(
        params.companyId
      );
      const siteBaseUrlRepost = (
        process.env.NEXT_PUBLIC_SITE_URL || "https://social.pilotflow.com.br"
      )
        .trim()
        .replace(/\/+$/, "");
      const verticalOrFeedForTikTokRepost =
        repostStoryImageUrls.length > 0 ? repostStoryImageUrls : repostImageUrls;
      const tiktokImageUrlsRepost = verticalOrFeedForTikTokRepost.map((u) =>
        u.includes("/api/media/proxy?")
          ? u
          : `${siteBaseUrlRepost}/api/media/proxy?url=${encodeURIComponent(u)}`
      );

      let savedRepost = await recordGeneratedPost({
        company_id: params.companyId,
        topic_id: topic?.id || chosenCandidate.topic_id || null,
        topic_title: topicTitleForRepost,
        ai_provider_used: repostProviderUsed,
        format: repostFormat,
        aspect_ratio: repostAspectRatio,
        slides_count: repostImageUrls.length,
        headline: baseContent.headline_arte || chosenCandidate.headline,
        content_json: baseContent,
        image_urls_json: repostImageUrls,
        story_image_urls_json: repostStoryImageUrls,
        publish_targets: publishTargets,
        ig_post_id: null,
        fb_post_id: null,
        tiktok_post_id: null,
        status: "PENDING_APPROVAL",
        logs_json: logs,
      });
      const trackedRepostId = savedRepost.id;
      let igIdRepost: string | null = null;
      let fbIdRepost: string | null = null;
      let tkIdRepost: string | null = null;
      let metaIdsRepost: PublishedMetaChannelIds = {};

      try {
        const [metaSettled, tkSettled] = await Promise.allSettled([
          publishToMetaChannels({
            igUserId: secrets.ig_user_id,
            fbPageId: secrets.fb_page_id,
            metaAccessToken: secrets.meta_access_token,
            imageUrls: repostImageUrls,
            storyImageUrls: repostStoryImageUrls,
            videoUrl: repostVideoUrl,
            caption: fullCaptionRepost,
            publishTargets,
            publishToStories:
              publishTargets.ig_stories || publishTargets.fb_stories,
            logs,
            onPartialPublish: async (ids) => {
              if (ids.instagramPostId) igIdRepost = ids.instagramPostId;
              if (ids.facebookPostId) fbIdRepost = ids.facebookPostId;
              if (ids.channelIds) {
                metaIdsRepost = { ...metaIdsRepost, ...ids.channelIds };
              }
              const patch: Parameters<typeof updatePostRecord>[1] = {
                logs_json: [...logs],
                content_json: {
                  ...baseContent,
                  published_meta_ids: metaIdsRepost,
                },
              };
              if (ids.instagramPostId) patch.ig_post_id = ids.instagramPostId;
              if (ids.facebookPostId) patch.fb_post_id = ids.facebookPostId;
              await updatePostRecord(trackedRepostId, patch).catch(() => {});
            },
          }),
          publishToTikTok({
            tiktokAccessToken: freshTikTokTokenRepost,
            enabled: Boolean(
              secrets.tiktok_enabled && publishTargets.tiktok_feed
            ),
            imageUrls: tiktokImageUrlsRepost,
            caption: fullCaptionRepost,
            logs,
            onPublished: async (tkId) => {
              tkIdRepost = tkId;
              await updatePostRecord(trackedRepostId, {
                tiktok_post_id: tkId,
                logs_json: [...logs],
              }).catch(() => {});
            },
          }),
        ]);

        if (tkSettled.status === "fulfilled" && tkSettled.value) {
          tkIdRepost = tkSettled.value;
        }
        if (metaSettled.status === "fulfilled") {
          igIdRepost = metaSettled.value.instagramPostId;
          fbIdRepost = metaSettled.value.facebookPostId;
          if (metaSettled.value.channelIds) {
            metaIdsRepost = {
              ...metaIdsRepost,
              ...metaSettled.value.channelIds,
            };
          }
        }
        if (metaSettled.status === "rejected") throw metaSettled.reason;
        if (tkSettled.status === "rejected") throw tkSettled.reason;

        const updatedRepost = await updatePostRecord(trackedRepostId, {
          status: "PUBLISHED",
          created_at: new Date().toISOString(),
          content_json: {
            ...baseContent,
            published_meta_ids: metaIdsRepost,
          },
          ig_post_id: igIdRepost,
          fb_post_id: fbIdRepost,
          tiktok_post_id: tkIdRepost,
          logs_json: logs,
        });
        if (updatedRepost) savedRepost = updatedRepost;
        await incrementCompanyPostUsage(
          params.companyId,
          topic?.id || chosenCandidate.topic_id
        );
      } catch (pubErr) {
        logs.push(
          `ERRO_PUBLICACAO: ${
            pubErr instanceof Error ? pubErr.message : String(pubErr)
          }`
        );
        await updatePostRecord(trackedRepostId, {
          status: "ERROR",
          content_json: {
            ...baseContent,
            published_meta_ids: metaIdsRepost,
          },
          ...(igIdRepost ? { ig_post_id: igIdRepost } : {}),
          ...(fbIdRepost ? { fb_post_id: fbIdRepost } : {}),
          ...(tkIdRepost ? { tiktok_post_id: tkIdRepost } : {}),
          logs_json: logs,
        }).catch(() => {});
        throw pubErr;
      }

      await appendAuditLog({
        company_id: params.companyId,
        user_id: params.userId,
        action: "POST_REPOSTED",
        details_json: {
          post_id: savedRepost.id,
          reposted_from_post_id: chosenCandidate.id,
          providerUsed: repostProviderUsed,
          instagramPostId: igIdRepost,
          facebookPostId: fbIdRepost,
          tiktokPostId: tkIdRepost,
        },
      });

      return {
        success: true,
        status: "PUBLISHED",
        isRepost: true,
        mode: repostFormat === "CAROUSEL" ? "carrossel" : "imagem",
        providerUsed: repostProviderUsed,
        imageProviderUsed: "REPOST (0 MB R2)",
        imageUrl: repostImageUrls[0],
        imageUrls: repostImageUrls,
        storyImageUrls: repostStoryImageUrls,
        videoUrl: repostVideoUrl,
        publishTargets,
        instagramPostId: igIdRepost,
        facebookPostId: fbIdRepost,
        tiktokPostId: tkIdRepost,
        generatedAt: savedRepost.created_at,
        post: baseContent,
        postRecord: savedRepost,
        logs,
      };
    }
  }

  if (params.repostTestOnly) {
    return {
      success: true,
      skippedNewCreation: true,
      message:
        "O Modo de Repostagem está desativado neste assunto. Nenhuma arte nova foi gerada pelo teste.",
      logs,
    };
  }

  if (!isDemoCompany(params.companyId)) {
    if (!isRawVideo) {
    await assertCompanyStorageQuota(params.companyId, 500 * 1024);
  }
  }

  if (!hasAnyClientAiKey) {
    throw new Error(
      "Nenhuma chave de IA própria configurada nesta empresa. Cadastre sua chave (Gemini, OpenAI ou Claude) na aba Integrações."
    );
  }

  const hasCompleteClientR2 = Boolean(
    secrets.r2_config.accountId?.trim() &&
      secrets.r2_config.accessKeyId?.trim() &&
      secrets.r2_config.secretAccessKey?.trim() &&
      secrets.r2_config.bucketName?.trim() &&
      secrets.r2_config.publicUrl?.trim()
  );
  if (!hasCompleteClientR2) {
    throw new Error(
      "Cloudflare R2 próprio da empresa não configurado ou desconectado. Preencha os 5 campos do seu R2 na aba Integrações antes de gerar ou publicar."
    );
  }

  if (!hasMetaConnected && !hasTikTokConnected) {
    throw new Error(
      "Nenhuma rede social conectada (Instagram/Facebook ou TikTok). Conecte suas redes na aba Integrações antes de criar ou publicar posts."
    );
  }

  if (
    !params.previewOnly &&
    !params.saveAsDraft &&
    approvalMode === "AUTO" &&
    needsMetaTarget &&
    !secrets.meta_access_token?.trim()
  ) {
    throw new Error(
      "META_ACCESS_TOKEN não configurado nas Integrações desta empresa."
    );
  }

  const topicTitle =
    params.customTitle?.trim() || topic?.title || "Campanha Especial";
  const promptInstructions =
    params.customPrompt?.trim() ||
    topic?.prompt_instructions ||
    "Crie um post altamente persuasivo destacando nossos diferenciais.";
  const offerPrice =
    params.offerPrice !== undefined
      ? params.offerPrice
      : topic?.offer_price || null;
  const benefits =
    params.benefits && params.benefits.length > 0
      ? params.benefits
      : topic?.benefits_json || [];
  const aiPhotoPrompt =
    params.aiPhotoPrompt !== undefined
      ? params.aiPhotoPrompt
      : topic?.ai_photo_prompt || null;
  const aiPrefs = resolveCompanyAIServicePreferences({
    preferred_text_ai: secrets.preferred_text_ai,
    preferred_image_ai: secrets.preferred_image_ai,
    ai_service_preferences: secrets.ai_service_preferences,
  });

  const resolvedTextOverride = resolveTopicTextSelection(
    params.preferredTextAI ||
      (!params.preferredTextModel ? topic?.preferred_text_ai : null) ||
      null,
    params.preferredTextModel ||
      (!params.preferredTextAI ? topic?.preferred_text_model : null) ||
      null
  );
  const effectiveTextProvider =
    (resolvedTextOverride
      ? toLegacyTextProvider(resolvedTextOverride.provider)
      : null) || toLegacyTextProvider(aiPrefs.post_copy.provider);
  const effectiveTextModel = resolvedTextOverride
    ? resolvedTextOverride.model
    : aiPrefs.post_copy.model;

  const overrideImageModelRaw =
    params.preferredImageModel ||
    (!params.preferredImageAI ? topic?.preferred_image_model : null) ||
    null;
  const overrideImageAI =
    params.preferredImageAI ||
    (!params.preferredImageModel ? topic?.preferred_image_ai : null) ||
    null;
  const resolvedOverride = resolveTopicImageSelection(
    overrideImageAI,
    overrideImageModelRaw
  );

  const effectivePhotoEnhanceAI =
    (resolvedOverride ? toLegacyImageProvider(resolvedOverride.provider) : null) ||
    toLegacyImageProvider(aiPrefs.photo_enhance.provider);
  const effectivePhotoEnhanceModel = resolvedOverride
    ? resolvedOverride.model
    : aiPrefs.photo_enhance.model;

  const effectiveImageAI =
    (resolvedOverride ? toLegacyImageProvider(resolvedOverride.provider) : null) ||
    toLegacyImageProvider(aiPrefs.creative_image.provider);
  const effectiveImageModel = resolvedOverride
    ? resolvedOverride.model
    : aiPrefs.creative_image.model;
  const allowMultiAiInPlan = quota.plan.allow_multi_ai !== false;
  const shouldAllowFallback =
    allowMultiAiInPlan &&
    (Boolean(params.allowImageFallback) || Boolean(secrets.allow_image_ai_fallback));

  if (
    rawArtPauseWhenDone &&
    topic &&
    !params.previewOnly &&
    !params.manualPhotoUrl?.trim() &&
    !params.manualPhotoBase64 &&
    prefetchedPhotoBatch.length === 0
  ) {
    const allTopicPhotos = (await listPhotosByCompany(params.companyId)).filter(
      (p) =>
        p.topic_id === topic.id &&
        p.include_in_ai !== false &&
        (p.media_type || "IMAGE") === queueMediaFilter
    );
    if (allTopicPhotos.length > 0) {
      await upsertTopic(
        params.companyId,
        { ...topic, is_active: false },
        params.userId ?? undefined
      );
      const doneMsg = isRawVideo
        ? `Todos os ${allTopicPhotos.length} vídeo(s) do assunto "${topicTitle}" já foram postados 1x. Assunto pausado automaticamente.`
        : `Todas as ${allTopicPhotos.length} arte(s) pronta(s) do assunto "${topicTitle}" já foram postadas 1x. Assunto pausado automaticamente.`;
      log(doneMsg);
      await appendAuditLog({
        company_id: params.companyId,
        user_id: params.userId,
        action: "RAW_ART_QUEUE_COMPLETED",
        details_json: {
          topic_id: topic.id,
          topic_title: topicTitle,
          total_photos: allTopicPhotos.length,
        },
      }).catch(() => {});
      throw new Error(doneMsg);
    }
  }

  if (
    isRawVideo &&
    !params.existingVideoUrl?.trim() &&
    !params.editedContent?.video_url &&
    prefetchedPhotoBatch.length === 0
  ) {
    throw new Error(
      "Nenhum vídeo MP4 ativo encontrado no assunto. Envie ao menos 1 vídeo na fila do assunto ou selecione um vídeo manual no Estúdio."
    );
  }

  log(
    `Iniciando pipeline para "${quota.company.name}" | Assunto: "${topicTitle}" | ${format} (${slidesCount}x ${aspectRatio})`
  );

  const isVideoMediaUrl = (u?: string | null): boolean =>
    Boolean(u && /\.(mp4|mov|m4v|webm)(\?|$)/i.test(u.trim()));

  // 1. Resolver Foto(s) Original(is) do Produto (Manual, Kit Multi-Referência, Fila Sequencial ou Sem Foto)
  let originalPhotoUrl =
    params.manualPhotoUrl?.trim() && !isVideoMediaUrl(params.manualPhotoUrl)
      ? params.manualPhotoUrl.trim()
      : null;
  let queuedPhoto = null as Awaited<ReturnType<typeof pickNextTopicPhoto>>;
  let queuedPhotoBatch = [] as Awaited<ReturnType<typeof pickNextTopicPhotosBatch>>;
  let queuedRefPhotos = [] as Awaited<ReturnType<typeof pickTopicReferencePhotos>>;

  if (isRawVideo) {
    if (prefetchedPhotoBatch.length > 0) {
      queuedPhotoBatch = prefetchedPhotoBatch;
      queuedPhoto = prefetchedPhotoBatch[0];
    }
    const manualVidCandidate =
      params.existingVideoUrl?.trim() ||
      params.editedContent?.video_url?.trim() ||
      null;
    if (manualVidCandidate && !queuedPhoto && topic) {
      const topicItems = await listPhotosByCompany(params.companyId);
      const matched = topicItems.find(
        (p) =>
          p.topic_id === topic.id &&
          p.original_url.trim() === manualVidCandidate
      );
      if (matched) queuedPhoto = matched;
    }
    if (!originalPhotoUrl && params.manualPhotoBase64) {
      const cleanB64 = params.manualPhotoBase64.replace(
        /^data:[^;]+;base64,/,
        ""
      );
      const mime = params.manualPhotoContentType || "image/jpeg";
      const optimized = await optimizeOriginalPhotoForR2(
        Buffer.from(cleanB64, "base64"),
        mime
      );
      originalPhotoUrl = await uploadBufferToR2(
        optimized.buffer,
        `companies/${params.companyId}/originals/${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 7)}.${optimized.ext}`,
        optimized.contentType,
        secrets.r2_config
      );
      log(`Capa personalizada do vídeo enviada ao R2: ${originalPhotoUrl}`);
    } else if (
      !originalPhotoUrl &&
      params.editedContent?.original_photo_url &&
      !isVideoMediaUrl(params.editedContent.original_photo_url)
    ) {
      originalPhotoUrl = params.editedContent.original_photo_url.trim();
    } else if (
      !originalPhotoUrl &&
      queuedPhoto?.enhanced_url?.trim() &&
      !isVideoMediaUrl(queuedPhoto.enhanced_url)
    ) {
      originalPhotoUrl = queuedPhoto.enhanced_url.trim();
    }
    if (queuedPhoto) {
      log(
        `Fila de vídeos selecionou vídeo ${queuedPhoto.id} (usado ${queuedPhoto.times_used}x).`
      );
    }
  } else if (!originalPhotoUrl && params.manualPhotoBase64) {
    const cleanB64 = params.manualPhotoBase64.replace(
      /^data:[^;]+;base64,/,
      ""
    );
    const mime = params.manualPhotoContentType || "image/jpeg";
    const optimized = await optimizeOriginalPhotoForR2(
      Buffer.from(cleanB64, "base64"),
      mime
    );
    originalPhotoUrl = await uploadBufferToR2(
      optimized.buffer,
      `companies/${params.companyId}/originals/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}.${optimized.ext}`,
      optimized.contentType,
      secrets.r2_config
    );
    log(`Foto original otimizada e enviada ao R2: ${originalPhotoUrl}`);
  } else if (!originalPhotoUrl && params.editedContent?.original_photo_url) {
    originalPhotoUrl = params.editedContent.original_photo_url.trim();
  } else if (skipAllTopicPhotos) {
    log(
      "Modo 100% IA sem foto anexada: gerando toda a cena diretamente a partir do prompt."
    );
  } else if (!originalPhotoUrl && prefetchedRefPhotos.length > 0) {
    queuedRefPhotos = prefetchedRefPhotos;
    originalPhotoUrl = prefetchedRefPhotos[0].original_url;
    log(
      `Kit Multi-Referência selecionou ${prefetchedRefPhotos.length} foto(s) ativas do assunto para a IA combinar.`
    );
  } else if (!originalPhotoUrl && prefetchedPhotoBatch.length > 0) {
    queuedPhotoBatch = prefetchedPhotoBatch;
    queuedPhoto = prefetchedPhotoBatch[0];
    originalPhotoUrl = prefetchedPhotoBatch[0].original_url;
    log(
      prefetchedPhotoBatch.length > 1
        ? `Fila sequencial selecionou ${prefetchedPhotoBatch.length} foto(s) do assunto para os slides.`
        : `Fila de fotos sem repetição selecionou foto ${prefetchedPhotoBatch[0].id} (usada ${prefetchedPhotoBatch[0].times_used}x).`
    );
  }

  // 2. Ambientação / Melhoria de Foto com IA (se configurado e plano permitir)
  let enhancedPhotoUrl: string | null =
    params.editedContent?.enhanced_photo_url || null;

  if (
    !enhancedPhotoUrl &&
    originalPhotoUrl &&
    aiPhotoMode === "ENHANCE" &&
    quota.plan.allow_ai_photo
  ) {
    enhancedPhotoUrl = await enhanceProductPhotoWithAI({
      companyId: params.companyId,
      originalPhotoUrl,
      aiPhotoMode,
      aiPhotoPrompt,
      preferredImageAI: effectivePhotoEnhanceAI,
      preferredImageModel: effectivePhotoEnhanceModel,
      allowFallback: shouldAllowFallback,
      keys: {
        gemini: secrets.gemini_api_key,
        openai: secrets.openai_api_key,
      },
      r2Config: secrets.r2_config,
      logs,
    });
  }

  const photoToRender = enhancedPhotoUrl || originalPhotoUrl;
  const referencePhotosForAI: ReferencePhotoInput[] =
    queuedRefPhotos.length > 0 && isCreativeAi
      ? queuedRefPhotos.map((p) => ({
          url: p.original_url,
          role: p.role,
          label: p.label,
        }))
      : photoToRender
        ? [
            {
              url: photoToRender,
              role: queuedPhoto?.role || "REFERENCE",
              label: queuedPhoto?.label || null,
            },
          ]
        : [];

  const autoTagPromise =
    shouldUseSemanticSlideMatcher && activeTopicPhotos.length > 0
      ? autoTagUntaggedTopicPhotos({
          photos: activeTopicPhotos.map((p) => ({
            id: p.id,
            url: p.enhanced_url || p.original_url,
            label: p.label,
          })),
          keys: {
            gemini: secrets.gemini_api_key,
            openai: secrets.openai_api_key,
          },
          logs,
        })
      : Promise.resolve(new Map<string, string>());

  // 3. Gerar Copy com Multi-IA + Memória Anti-Repetição (ou usar texto editado do preview)
  let content: GeneratedContentPayload;
  let providerUsed = "MANUAL_EDIT";
  let previousHeadlines: string[] = [];

  if (params.editedContent) {
    content = params.editedContent;
    log("Usando conteúdo editado manualmente pelo usuário no Estúdio.");
  } else {
    previousHeadlines = prefetchedHeadlines;
    if (previousHeadlines.length > 0) {
      log(
        `Memória anti-repetição carregou ${previousHeadlines.length} títulos anteriores.`
      );
    }

    const rawArtVisionUrls =
      aiPhotoMode === "RAW_ART" && topic?.raw_art_vision_caption !== false
        ? queuedPhotoBatch.length > 0
          ? queuedPhotoBatch
              .map((p) => p.original_url)
              .filter((u): u is string => Boolean(u && u.trim()))
          : photoToRender
            ? [photoToRender]
            : []
        : isRawVideo && topic?.raw_art_vision_caption !== false
          ? originalPhotoUrl?.trim() && !isVideoMediaUrl(originalPhotoUrl)
            ? [originalPhotoUrl.trim()]
            : queuedPhoto?.enhanced_url?.trim() &&
                !isVideoMediaUrl(queuedPhoto.enhanced_url)
              ? [queuedPhoto.enhanced_url.trim()]
              : []
          : [];

    const effectivePromptForAI =
      isRawVideo && queuedPhoto?.label?.trim()
        ? `${promptInstructions}\n\nCONTEXTO ESPECÍFICO DESTE VÍDEO: ${queuedPhoto.label.trim()}`
        : promptInstructions;

    const aiRes = await generateContentWithMultiAI({
      companyName: quota.company.name,
      topicTitle,
      promptInstructions: effectivePromptForAI,
      offerPrice,
      benefits,
      format,
      slidesCount,
      ctaDefault: brand.cta_default,
      previousHeadlines,
      preferredProvider: effectiveTextProvider,
      preferredModel: effectiveTextModel,
      keys: {
        gemini: secrets.gemini_api_key,
        openai: secrets.openai_api_key,
        anthropic: secrets.anthropic_api_key,
      },
      visionImageUrls:
        rawArtVisionUrls.length > 0 ? rawArtVisionUrls : undefined,
      logs,
    });
    content = aiRes.content;
    providerUsed = aiRes.providerUsed;
  }

  let slidePhotoPairs: Array<[string | null, string | null]> | undefined;
  if (shouldUseSemanticSlideMatcher && activeTopicPhotos.length > 0) {
    const generatedTags = await autoTagPromise;
    if (generatedTags.size > 0) {
      const updates: Array<Promise<unknown>> = [];
      for (const ph of activeTopicPhotos) {
        const tag = generatedTags.get(ph.id);
        if (tag && !ph.label?.trim()) {
          ph.label = tag;
          updates.push(
            updateTopicPhotoMetadata({
              companyId: params.companyId,
              photoId: ph.id,
              label: tag,
            }).catch(() => null)
          );
        }
      }
      if (updates.length > 0) {
        await Promise.all(updates);
      }
    }

    const photosPerSlide: 1 | 2 = cardLayout === "split_dual_photo" ? 2 : 1;
    const slidesForMatching =
      format === "CAROUSEL"
        ? content.slides.slice(0, slidesCount)
        : [
            {
              badge: content.tema_visual,
              title: content.headline_arte,
              body: [
                content.subtitulo_arte,
                content.dor_vs_solucao,
                ...(content.beneficios || []),
              ]
                .filter(Boolean)
                .join(" "),
              highlight: offerPrice || "",
            },
          ];

    const matchedPerSlide = assignUniquePhotosToSlides({
      slides: slidesForMatching,
      photos: activeTopicPhotos,
      photosPerSlide,
    });

    slidePhotoPairs = matchedPerSlide.map((pair) => [
      pair[0] ? pair[0].enhanced_url || pair[0].original_url : null,
      pair[1] ? pair[1].enhanced_url || pair[1].original_url : null,
    ]);

    const seenMatchedIds = new Set<string>();
    const uniqueMatchedPhotos: typeof activeTopicPhotos = [];
    for (const pair of matchedPerSlide) {
      for (const ph of pair) {
        if (!seenMatchedIds.has(ph.id)) {
          seenMatchedIds.add(ph.id);
          uniqueMatchedPhotos.push(ph);
        }
      }
    }
    queuedPhotoBatch = uniqueMatchedPhotos;
    if (uniqueMatchedPhotos[0]) {
      originalPhotoUrl = uniqueMatchedPhotos[0].original_url;
    }
    log(
      `Correspondência visual selecionou ${uniqueMatchedPhotos.length} foto(s) única(s) alinhadas ao texto de cada página.`
    );
  }

  if (!params.previewOnly) {
    if (queuedRefPhotos.length > 0) {
      await Promise.all(
        queuedRefPhotos.map((p) => markTopicPhotoUsed(p, null))
      );
    } else if (queuedPhotoBatch.length > 0) {
      const seenBatchIds = new Set<string>();
      const uniqueBatch = queuedPhotoBatch.filter((p) => {
        if (seenBatchIds.has(p.id)) return false;
        seenBatchIds.add(p.id);
        return true;
      });
      await Promise.all(
        uniqueBatch.map((p, idx) =>
          markTopicPhotoUsed(
            p,
            idx === 0 ? enhancedPhotoUrl : null,
            aiPhotoPrompt
          )
        )
      );
    } else if (queuedPhoto) {
      await markTopicPhotoUsed(queuedPhoto, enhancedPhotoUrl, aiPhotoPrompt);
    }

    if (rawArtPauseWhenDone && topic) {
      const activeAfter = (await listPhotosByCompany(params.companyId)).filter(
        (p) =>
          p.topic_id === topic.id &&
          p.include_in_ai !== false &&
          (p.media_type || "IMAGE") === queueMediaFilter
      );
      const remainingUnused = activeAfter.filter(
        (p) => (p.times_used || 0) === 0
      ).length;
      if (activeAfter.length > 0 && remainingUnused === 0) {
        await upsertTopic(
          params.companyId,
          { ...topic, is_active: false },
          params.userId ?? undefined
        );
        log(
          isRawVideo
            ? `Último vídeo da fila publicado (${activeAfter.length}/${activeAfter.length}). Assunto pausado automaticamente.`
            : `Última arte da fila publicada (${activeAfter.length}/${activeAfter.length}). Assunto pausado automaticamente.`
        );
        await appendAuditLog({
          company_id: params.companyId,
          user_id: params.userId,
          action: "RAW_ART_QUEUE_COMPLETED",
          details_json: {
            topic_id: topic.id,
            topic_title: topicTitle,
            total_photos: activeAfter.length,
          },
        }).catch(() => {});
      }
    }
  }

  const cleanedPhotoPrompt = cleanCreativePrompt(aiPhotoPrompt);
  const cleanedMainPrompt = cleanCreativePrompt(promptInstructions);
  const hasVisualDirectives = (text: string) =>
    /#[0-9a-f]{6}|\b(?:fundo\s+(?:escuro|claro|preto|branco|azul|verde|roxo|bege|creme|terracota|gradiente|degrad[êe])|paleta\s+de\s+cores|estilo\s+(?:editorial|minimalista|glassmorphism|revista|noturno)|composi[çc][ãa]o\s+em\s+2\s+colunas)\b/i.test(
      text
    );
  const cleanedVisualPrompt = cleanedMainPrompt || cleanedPhotoPrompt;

  if (!params.editedContent) {
    const explicitTitleMatch = cleanedVisualPrompt.match(
      /(?:t[íi]tulo|headline)[^:"\n]{0,60}:\s*["“]([^"”]+)["”]/i
    );
    if (explicitTitleMatch?.[1]?.trim()) {
      content.headline_arte = explicitTitleMatch[1].trim();
    }
  }

  content.original_photo_url = originalPhotoUrl;
  content.enhanced_photo_url = enhancedPhotoUrl;

  // 4. Renderizar Artes PNG via @vercel/og (ou Criativo IA / Arte Pronta) e Subir no Cloudflare R2
  const imageUrls: string[] = [];

  if (isRawVideo) {
    const rawVideoUrl =
      params.existingVideoUrl?.trim() ||
      queuedPhoto?.original_url?.trim() ||
      params.editedContent?.video_url?.trim() ||
      "";
    const coverThumbUrl =
      originalPhotoUrl?.trim() && !isVideoMediaUrl(originalPhotoUrl)
        ? originalPhotoUrl.trim()
        : queuedPhoto?.enhanced_url?.trim() &&
            !isVideoMediaUrl(queuedPhoto.enhanced_url)
          ? queuedPhoto.enhanced_url.trim()
          : null;
    log(
      "Modo 4 (Vídeo Pronto): reutilizando vídeo MP4 enviado sem regravar no R2."
    );
    if (coverThumbUrl) {
      imageUrls.push(coverThumbUrl);
    }
    content.original_photo_url = coverThumbUrl;
    content.video_url = rawVideoUrl || null;
    content.is_raw_video = true;
  } else if (
    !params.previewOnly &&
    params.existingImageUrls &&
    params.existingImageUrls.length > 0
  ) {
    log(
      `Reutilizando ${params.existingImageUrls.length} arte(s) já gerada(s) na prévia (sem gerar nova imagem).`
    );
    imageUrls.push(...params.existingImageUrls);
  } else if (aiPhotoMode === "RAW_ART" && (queuedPhotoBatch.length > 0 || photoToRender)) {
    log(
      queuedPhotoBatch.length > 1
        ? `Modo Arte Pronta: usando ${slidesCount} arte(s) da sequência enviada sem sobrepor textos.`
        : "Modo Arte Pronta: usando imagem enviada diretamente sem sobrepor textos."
    );
    for (let i = 0; i < slidesCount; i++) {
      const slideUrl =
        queuedPhotoBatch.length > 0
          ? queuedPhotoBatch[i % queuedPhotoBatch.length].original_url
          : (photoToRender as string);
      imageUrls.push(slideUrl);
    }
  } else if (isCreativeAi) {
    const freePromptBase =
      cleanedVisualPrompt ||
      cleanCreativePrompt(promptInstructions) ||
      cleanCreativePrompt(topicTitle) ||
      "Crie uma arte publicitária visual de alta qualidade fiel ao tema do assunto.";
    const noRefNote =
      skipAllTopicPhotos || referencePhotosForAI.length === 0
        ? '\n\nNão há foto anexada: crie toda a cena, produto/ambiente e composição visual diretamente a partir do prompt acima e adicione a frase "Imagem gerada por IA" bem pequena no centro inferior do criativo.'
        : "";
    const normalizedOfferPrice =
      typeof offerPrice === "string" ? offerPrice.trim() : "";
    const normalizedBenefits = (benefits || [])
      .map((b) => (typeof b === "string" ? b.trim() : ""))
      .filter(Boolean);
    const topicDataDirectiveLines: string[] = [
      `\n\nDADOS OFICIAIS EXCLUSIVOS DESTE ASSUNTO ("${topicTitle}"):`,
      normalizedOfferPrice
        ? `- Preço / Condição na Arte (Opcional): EXIBA EXATAMENTE "${normalizedOfferPrice}" (use apenas este valor informado na coluna deste assunto; NUNCA altere o valor, NUNCA copie valores/preços que apareçam dentro de capturas de tela de referência e NUNCA invente outro preço).`
        : `- Preço / Condição na Arte (Opcional): vazio (não foi informado preço nesta coluna; só exiba preço se estiver escrito explicitamente nas instruções acima deste assunto, e JAMAIS copie valores de capturas de tela de referência ou invente preços).`,
    ];
    if (normalizedBenefits.length > 0) {
      topicDataDirectiveLines.push(
        `- Benefícios oficiais cadastrados neste assunto: ${normalizedBenefits.join(" | ")}.`
      );
    }
    const topicDataDirective = topicDataDirectiveLines.join("\n");

    const variationSlot = (previousHeadlines.length % 4) + 1;
    const recentHeadlinesNote =
      previousHeadlines.length > 0
        ? ` Evite repetir o conceito visual ou títulos já publicados recentemente (${previousHeadlines
            .slice(0, 5)
            .map((h) => `"${h}"`)
            .join(", ")}).`
        : "";
    const variationDirective = `\n\nREGRA DE ORIGINALIDADE E NÃO REPETIÇÃO DESTA EXECUÇÃO:
- Tema/gancho inédito definido para este post: "${content.headline_arte}" (${content.tema_visual}).
- Caso o prompt acima descreva múltiplas opções de layout (ex.: 1, 2, 3, 4 ou A, B, C, D), aplique prioritariamente a opção de índice #${variationSlot} nesta geração para alternar os formatos entre postagens.
- Crie uma composição visual, ângulo e distribuição das fotos anexadas diferentes das gerações anteriores.${recentHeadlinesNote}`;
    log(
      `Modo 3 (100% IA — Prompt Livre): enviando prompt direto com variação anti-repetição (#${variationSlot} | "${content.headline_arte}").`
    );

    let aiResults: Array<string | null> = [];
    try {
      if (slidesCount === 1) {
        const singleUrl = await generateFullCreativeWithAI({
          companyId: params.companyId,
          promptText: `${freePromptBase}${noRefNote}${topicDataDirective}${variationDirective}`,
          aspectRatio,
          preferredImageAI: effectiveImageAI,
          preferredImageModel: effectiveImageModel,
          allowFallback: shouldAllowFallback,
          referencePhotoUrl: skipAllTopicPhotos ? null : photoToRender,
          referencePhotos: skipAllTopicPhotos ? [] : referencePhotosForAI,
          brandLogoUrl: null,
          brandLogoDarkUrl: null,
          keys: {
            gemini: secrets.gemini_api_key,
            openai: secrets.openai_api_key,
          },
          r2Config: secrets.r2_config,
          maxWaitMs: Math.max(45_000, 80_000 - (Date.now() - pipelineStartedAt)),
          logs,
        });
        aiResults = [singleUrl];
      } else {
        const remainingAiBudgetMs = Math.max(
          35_000,
          75_000 - (Date.now() - pipelineStartedAt)
        );

        aiResults = await Promise.all(
          Array.from({ length: slidesCount }, (_, idx) => {
            const sl = content.slides[idx] || {
              badge: `SLIDE ${idx + 1}`,
              title: content.headline_arte,
              body: content.subtitulo_arte,
              highlight: "",
            };
            const slideBody = (sl.body || content.subtitulo_arte || "")
              .split(/\s+/)
              .slice(0, 16)
              .join(" ");
            const slidePrompt = `${freePromptBase}${noRefNote}${topicDataDirective}${variationDirective}\n\nContexto deste slide (${idx + 1}/${slidesCount} do carrossel): "${sl.title}"${slideBody ? ` — ${slideBody}` : ""}. Mantenha identidade visual coesa entre os slides seguindo livremente as instruções do prompt acima.`;

            return generateFullCreativeWithAI({
              companyId: params.companyId,
              promptText: slidePrompt,
              aspectRatio,
              preferredImageAI: effectiveImageAI,
              preferredImageModel: effectiveImageModel,
              allowFallback: shouldAllowFallback,
              referencePhotoUrl: skipAllTopicPhotos ? null : photoToRender,
              referencePhotos: skipAllTopicPhotos ? [] : referencePhotosForAI,
              brandLogoUrl: null,
              brandLogoDarkUrl: null,
              keys: {
                gemini: secrets.gemini_api_key,
                openai: secrets.openai_api_key,
              },
              r2Config: secrets.r2_config,
              maxWaitMs: remainingAiBudgetMs,
              isCarouselSlide: true,
              logs,
            });
          })
        );
      }
    } catch (err) {
      if (err instanceof AICreditError) {
        log(err.message);
        if (!params.forcePublish) {
          await recordGeneratedPost({
            company_id: params.companyId,
            topic_id: topic?.id || null,
            topic_title: topicTitle,
            ai_provider_used: providerUsed,
            format,
            aspect_ratio: aspectRatio,
            slides_count: slidesCount,
            headline: content.headline_arte,
            content_json: content,
            image_urls_json: [],
            ig_post_id: null,
            fb_post_id: null,
            tiktok_post_id: null,
            status: "ERROR",
            logs_json: [err.message, ...logs],
          });
        }
        (err as AICreditError & { logs?: string[] }).logs = logs;
        throw err;
      }
      throw err;
    }

    const anyFailed = aiResults.some((u) => !u);
    if (anyFailed) {
      const diagDetails = logs
        .filter((l) =>
          /(?:indisponível|erro:|não retornou|ausente|falhou)/i.test(l)
        )
        .slice(-3)
        .join(" | ");
      const err = new Error(
        diagDetails
          ? `Falha ao gerar imagem na IA: ${diagDetails}`
          : "Não foi possível gerar a imagem com a IA de imagem (Gemini/OpenAI). Verifique os logs para detalhes."
      ) as Error & { logs?: string[] };
      err.logs = logs;
      throw err;
    }
    for (const u of aiResults) {
      if (u) imageUrls.push(u);
    }
  } else {
    const batchUrls =
      queuedPhotoBatch.length > 0
        ? queuedPhotoBatch.map((p) => p.enhanced_url || p.original_url)
        : photoToRender
          ? [photoToRender]
          : [];
    log(
      `Renderizando ${slidesCount} arte(s) PNG (${aiPhotoMode}) em ${aspectRatio}...`
    );
    const buffers = await renderArtSlidesBuffers({
      brand,
      content,
      format,
      slidesCount,
      aspectRatio,
      offerPrice,
      productPhotoUrl: enhancedPhotoUrl || originalPhotoUrl,
      productPhotoUrls: batchUrls,
      slidePhotoPairs,
      aiPhotoMode,
      customPrompt: cleanedVisualPrompt || promptInstructions,
    });

    const stamp = Date.now();
    for (let i = 0; i < buffers.length; i++) {
      const encoded = await encodeCreativeJpegBuffer(buffers[i]);
      const key = `companies/${params.companyId}/posts/${stamp}-slide-${i + 1}.${encoded.ext}`;
      const url = await uploadBufferToR2(
        encoded.buffer,
        key,
        encoded.mime,
        secrets.r2_config
      );
      imageUrls.push(url);
    }
  }
  log(`Upload no R2 concluído (${imageUrls.length} imagem(ns)).`);

  const tikTokTokenPromise =
    !params.previewOnly && approvalMode !== "DRAFT"
      ? refreshTikTokTokenIfNeeded(params.companyId)
      : Promise.resolve(null);

  let storyImageUrls: string[] = [];
  if (
    !params.previewOnly &&
    params.existingStoryImageUrls &&
    params.existingStoryImageUrls.length > 0
  ) {
    storyImageUrls = [...params.existingStoryImageUrls];
  } else if (needsVertical) {
    if (aspectRatio === "9:16") {
      storyImageUrls = [...imageUrls];
    } else {
      storyImageUrls = await Promise.all(
        imageUrls.map((u) =>
          buildVertical916FromFeedUrl({
            companyId: params.companyId,
            feedImageUrl: u,
            r2Config: secrets.r2_config,
            logs,
          })
        )
      );
      log(
        `Versão vertical 1080×1920 (9:16) preparada sob demanda (0 MB extras no R2) para Stories/Reels/TikTok (${storyImageUrls.length} imagem(ns)).`
      );
    }
  }

  const effectiveAudioMood: ReelsAudioMood =
    params.reelsAudioMood || content.reels_audio_mood || "energetic";

  let videoUrl: string | null = null;
  if (isRawVideo) {
    videoUrl =
      params.existingVideoUrl?.trim() ||
      queuedPhoto?.original_url?.trim() ||
      params.editedContent?.video_url?.trim() ||
      null;
  } else if (needsReels) {
    if (!params.previewOnly && params.existingVideoUrl?.trim()) {
      videoUrl = params.existingVideoUrl.trim();
      log(`Reaproveitando vídeo Reels já renderizado na prévia: ${videoUrl}`);
    } else {
      const reelsPref = aiPrefs.reels_video;
      const isVeoModel = /^veo-/i.test(reelsPref.model);
      if (isVeoModel && secrets.gemini_api_key?.trim()) {
        try {
          log(`Gerando clipe base vertical com Google Veo (${reelsPref.model})...`);
          const veoRawUrl = await generateVeoBackgroundClip({
            companyId: params.companyId,
            apiKey: secrets.gemini_api_key.trim(),
            model: reelsPref.model,
            visualPrompt: `${content.tema_visual || topicTitle}. ${
              cleanedVisualPrompt || promptInstructions
            }`,
            r2Config: secrets.r2_config,
            uploadToR2: async (buffer, key, contentType, r2Cfg) =>
              uploadBufferToR2(buffer, key, contentType, r2Cfg),
            logs,
          });
          videoUrl = await renderReelsMp4WithCloudRun({
            companyId: params.companyId,
            mode: "veo_overlay",
            backgroundVideoUrl: veoRawUrl,
            headline: content.headline_arte,
            cta: brand.cta_default,
            logoUrl: brand.logo_url,
            audioMood: effectiveAudioMood,
            overlayText: true,
            overlayLogo: Boolean(brand.logo_url),
            r2Config: secrets.r2_config,
            uploadToR2: async (buffer, key, contentType, r2Cfg) =>
              uploadBufferToR2(buffer, key, contentType, r2Cfg),
            logs,
          });
        } catch (veoErr) {
          log(
            `Google Veo aviso (${
              veoErr instanceof Error ? veoErr.message : String(veoErr)
            }), usando fallback Motion Reels FFmpeg...`
          );
        }
      }

      if (!videoUrl) {
        const sourceFrames =
          storyImageUrls.length > 0 ? storyImageUrls : imageUrls;
        videoUrl = await renderReelsMp4WithCloudRun({
          companyId: params.companyId,
          mode: "motion",
          imageUrls: sourceFrames,
          audioMood: effectiveAudioMood,
          overlayText: false,
          overlayLogo: false,
          r2Config: secrets.r2_config,
          uploadToR2: async (buffer, key, contentType, r2Cfg) =>
            uploadBufferToR2(buffer, key, contentType, r2Cfg),
          logs,
        });
      }
    }
  }

  content.video_url = videoUrl;
  content.is_raw_video = isRawVideo || Boolean(content.is_raw_video);
  content.reels_audio_mood =
    needsReels && !isRawVideo ? effectiveAudioMood : null;

  const formatDetectedModel = (raw: string): string => {
    const trimmed = raw.trim();
    if (/^gemini-/i.test(trimmed)) return `GEMINI (${trimmed})`;
    if (/^OpenAI\s+/i.test(trimmed)) {
      return `OPENAI (${trimmed.replace(/^OpenAI\s+/i, "").trim()})`;
    }
    return trimmed;
  };
  const detectedImageProviders = Array.from(
    new Set(
      logs
        .map((l) => l.match(/Criativo 100% IA \(([^)]+)\) concluído:/i)?.[1])
        .filter((v): v is string => Boolean(v))
        .map(formatDetectedModel)
    )
  );
  const imageProviderUsed =
    detectedImageProviders.length > 0
      ? detectedImageProviders.join(", ")
      : effectiveImageAI;
  content.image_provider_used = imageProviderUsed;

  if (params.previewOnly) {
    let activeDraftId = params.draftPostId || null;

    if (activeDraftId) {
      const updated = await updatePostRecord(activeDraftId, {
        headline: content.headline_arte,
        content_json: content,
        image_urls_json: imageUrls,
        story_image_urls_json: storyImageUrls,
        publish_targets: publishTargets,
        format,
        aspect_ratio: aspectRatio,
        slides_count: imageUrls.length,
        logs_json: logs,
      });
      if (!updated) {
        activeDraftId = null;
      } else {
        log(`Rascunho ${activeDraftId} atualizado com novas artes e textos.`);
      }
    }

    if (!activeDraftId && params.saveAsDraft) {
      const savedDraft = await recordGeneratedPost({
        company_id: params.companyId,
        topic_id: topic?.id || null,
        topic_title: topicTitle,
        ai_provider_used: providerUsed,
        format,
        aspect_ratio: aspectRatio,
        slides_count: imageUrls.length,
        headline: content.headline_arte,
        content_json: content,
        image_urls_json: imageUrls,
        story_image_urls_json: storyImageUrls,
        publish_targets: publishTargets,
        ig_post_id: null,
        fb_post_id: null,
        tiktok_post_id: null,
        status: "PENDING_APPROVAL",
        logs_json: logs,
      });
      activeDraftId = savedDraft.id;
      log(`Rascunho ${activeDraftId} salvo com artes e textos editados.`);
    }

    return {
      previewOnly: true,
      draftPostId: activeDraftId,
      companyId: params.companyId,
      topicId: topic?.id || null,
      topicTitle,
      providerUsed,
      imageProviderUsed,
      format,
      aspectRatio,
      slidesCount: imageUrls.length,
      imageUrl: imageUrls[0],
      imageUrls,
      storyImageUrls,
      videoUrl,
      publishTargets,
      post: content,
      logs,
    };
  }

  if (approvalMode === "DRAFT") {
    log(
      "Assunto configurado como Aprovação Manual: salvo como rascunho no Dashboard."
    );
    const savedDraft = await recordGeneratedPost({
      company_id: params.companyId,
      topic_id: topic?.id || null,
      topic_title: topicTitle,
      ai_provider_used: providerUsed,
      format,
      aspect_ratio: aspectRatio,
      slides_count: imageUrls.length,
      headline: content.headline_arte,
      content_json: content,
      image_urls_json: imageUrls,
      story_image_urls_json: storyImageUrls,
      publish_targets: publishTargets,
      ig_post_id: null,
      fb_post_id: null,
      tiktok_post_id: null,
      status: "PENDING_APPROVAL",
      logs_json: logs,
    });

    await appendAuditLog({
      company_id: params.companyId,
      user_id: params.userId,
      action: "POST_DRAFT_CREATED",
      details_json: { post_id: savedDraft.id, headline: content.headline_arte },
    });

    return {
      success: true,
      status: "PENDING_APPROVAL",
      providerUsed,
      imageProviderUsed,
      postRecord: savedDraft,
      imageUrl: imageUrls[0],
      imageUrls,
      storyImageUrls,
      videoUrl,
      publishTargets,
      post: content,
      logs,
    };
  }

  // 5. Pré-persistir em posts_history ANTES da publicação externa para nunca perder registros em timeouts/falhas parciais
  const fullCaption = `${content.legenda.trim()}\n\n${content.hashtags.trim()}`;
  const freshTikTokToken = await tikTokTokenPromise;
  const siteBaseUrl = (
    process.env.NEXT_PUBLIC_SITE_URL || "https://social.pilotflow.com.br"
  )
    .trim()
    .replace(/\/+$/, "");
  const verticalOrFeedForTikTok =
    storyImageUrls.length > 0 ? storyImageUrls : imageUrls;
  const tiktokImageUrls = verticalOrFeedForTikTok.map((u) =>
    u.includes("/api/media/proxy?")
      ? u
      : `${siteBaseUrl}/api/media/proxy?url=${encodeURIComponent(u)}`
  );

  let trackedPostId: string | null = params.draftPostId?.trim() || null;
  let savedPost: Awaited<ReturnType<typeof recordGeneratedPost>> | null = null;
  if (trackedPostId) {
    savedPost = await updatePostRecord(trackedPostId, {
      headline: content.headline_arte,
      content_json: content,
      image_urls_json: imageUrls,
      story_image_urls_json: storyImageUrls,
      publish_targets: publishTargets,
      format,
      aspect_ratio: aspectRatio,
      slides_count: imageUrls.length,
      logs_json: logs,
    });
    if (!savedPost) trackedPostId = null;
  }
  if (!trackedPostId) {
    savedPost = await recordGeneratedPost({
      company_id: params.companyId,
      topic_id: topic?.id || null,
      topic_title: topicTitle,
      ai_provider_used: providerUsed,
      format,
      aspect_ratio: aspectRatio,
      slides_count: imageUrls.length,
      headline: content.headline_arte,
      content_json: content,
      image_urls_json: imageUrls,
      story_image_urls_json: storyImageUrls,
      publish_targets: publishTargets,
      ig_post_id: null,
      fb_post_id: null,
      tiktok_post_id: null,
      status: "PENDING_APPROVAL",
      logs_json: logs,
    });
    trackedPostId = savedPost.id;
  }
  if (!savedPost || !trackedPostId) {
    throw new Error("Falha ao registrar post no histórico antes da publicação.");
  }

  let instagramPostId: string | null = null;
  let facebookPostId: string | null = null;
  let tiktokPostId: string | null = null;
  let publishedMetaIds: PublishedMetaChannelIds = {};
  let tempStoryVideoUrls: string[] = [];

  const effectiveVideoDurationSec =
    typeof params.videoDurationSec === "number" &&
    Number.isFinite(params.videoDurationSec) &&
    params.videoDurationSec > 0
      ? params.videoDurationSec
      : queuedPhoto?.duration_sec || 0;

  if (
    isRawVideo &&
    videoUrl &&
    (publishTargets.ig_stories || publishTargets.fb_stories) &&
    effectiveVideoDurationSec > 60
  ) {
    try {
      const splitRes = await splitVideoForStoriesWithCloudRun({
        companyId: params.companyId,
        videoUrl,
        durationSec: effectiveVideoDurationSec,
        segmentSec: 58,
        maxParts: 3,
        r2Config: secrets.r2_config,
        uploadToR2: async (buf, key, ct, r2) =>
          uploadBufferToR2(buf, key, ct, r2),
        logs,
      });
      tempStoryVideoUrls = splitRes.segmentUrls;
    } catch (splitErr) {
      log(
        `Aviso Stories > 60s: não foi possível dividir automaticamente (${
          splitErr instanceof Error ? splitErr.message : String(splitErr)
        }). Será tentado envio direto ou fallback de capa 9:16.`
      );
    }
  }

  const tiktokVideoUrl =
    isRawVideo && videoUrl
      ? `${siteBaseUrl}/api/media/proxy?format=video&url=${encodeURIComponent(
          videoUrl
        )}`
      : null;

  try {
    const [metaSettled, tkSettled] = await Promise.allSettled([
      publishToMetaChannels({
        igUserId: secrets.ig_user_id,
        fbPageId: secrets.fb_page_id,
        metaAccessToken: secrets.meta_access_token,
        imageUrls,
        storyImageUrls,
        videoUrl,
        isRawVideo,
        storyVideoUrls: tempStoryVideoUrls,
        caption: fullCaption,
        publishTargets,
        publishToStories:
          publishTargets.ig_stories || publishTargets.fb_stories,
        logs,
        onPartialPublish: async (ids) => {
          if (ids.instagramPostId) instagramPostId = ids.instagramPostId;
          if (ids.facebookPostId) facebookPostId = ids.facebookPostId;
          if (ids.channelIds) {
            publishedMetaIds = { ...publishedMetaIds, ...ids.channelIds };
          }
          if (!trackedPostId) return;
          const patch: Parameters<typeof updatePostRecord>[1] = {
            logs_json: [...logs],
            content_json: {
              ...content,
              published_meta_ids: publishedMetaIds,
            },
          };
          if (ids.instagramPostId) patch.ig_post_id = ids.instagramPostId;
          if (ids.facebookPostId) patch.fb_post_id = ids.facebookPostId;
          await updatePostRecord(trackedPostId, patch).catch(() => {});
        },
      }),
      publishToTikTok({
        tiktokAccessToken: freshTikTokToken,
        enabled: Boolean(secrets.tiktok_enabled && publishTargets.tiktok_feed),
        imageUrls: tiktokImageUrls,
        videoUrl: tiktokVideoUrl,
        caption: fullCaption,
        logs,
        onPublished: async (tkId) => {
          tiktokPostId = tkId;
          if (!trackedPostId) return;
          await updatePostRecord(trackedPostId, {
            tiktok_post_id: tkId,
            logs_json: [...logs],
          }).catch(() => {});
        },
      }),
    ]);

    if (tkSettled.status === "fulfilled" && tkSettled.value) {
      tiktokPostId = tkSettled.value;
    }
    if (metaSettled.status === "fulfilled") {
      instagramPostId = metaSettled.value.instagramPostId;
      facebookPostId = metaSettled.value.facebookPostId;
      if (metaSettled.value.channelIds) {
        publishedMetaIds = {
          ...publishedMetaIds,
          ...metaSettled.value.channelIds,
        };
      }
    }

    if (metaSettled.status === "rejected") {
      throw metaSettled.reason;
    }
    if (tkSettled.status === "rejected") {
      throw tkSettled.reason;
    }

    const finalContentWithMeta: GeneratedContentPayload = {
      ...content,
      published_meta_ids: publishedMetaIds,
    };
    const updated = await updatePostRecord(trackedPostId, {
      status: "PUBLISHED",
      created_at: new Date().toISOString(),
      content_json: finalContentWithMeta,
      ig_post_id: instagramPostId,
      fb_post_id: facebookPostId,
      tiktok_post_id: tiktokPostId,
      logs_json: logs,
    });
    if (updated) savedPost = updated;
    await incrementCompanyPostUsage(params.companyId, topic?.id);
  } catch (pubErr) {
    logs.push(
      `ERRO_PUBLICACAO: ${
        pubErr instanceof Error ? pubErr.message : String(pubErr)
      }`
    );
    if (trackedPostId) {
      await updatePostRecord(trackedPostId, {
        status: "ERROR",
        content_json: {
          ...content,
          published_meta_ids: publishedMetaIds,
        },
        ...(instagramPostId ? { ig_post_id: instagramPostId } : {}),
        ...(facebookPostId ? { fb_post_id: facebookPostId } : {}),
        ...(tiktokPostId ? { tiktok_post_id: tiktokPostId } : {}),
        logs_json: logs,
      }).catch(() => {});
    }
    throw pubErr;
  } finally {
    if (tempStoryVideoUrls.length > 0) {
      await deleteR2AssetsByUrls({
        urls: tempStoryVideoUrls,
        r2Config: secrets.r2_config,
        companyId: params.companyId,
      }).catch(() => {});
    }
  }

  await appendAuditLog({
    company_id: params.companyId,
    user_id: params.userId,
    action: "POST_PUBLISHED",
    details_json: {
      post_id: savedPost?.id || trackedPostId,
      providerUsed,
      instagramPostId,
      facebookPostId,
      tiktokPostId,
    },
  });

  return {
    success: true,
    status: "PUBLISHED",
    mode: format === "CAROUSEL" ? "carrossel" : "imagem",
    providerUsed,
    imageProviderUsed,
    imageUrl: imageUrls[0],
    imageUrls,
    storyImageUrls,
    videoUrl,
    publishTargets,
    instagramPostId,
    facebookPostId,
    tiktokPostId,
    generatedAt: savedPost.created_at,
    post: content,
    postRecord: savedPost,
    logs,
  };
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  const querySecret = request.nextUrl.searchParams.get("secret")?.trim();
  const session = getSessionFromRequest(request);

  const isAuthorized =
    Boolean(session) ||
    (Boolean(cronSecret) &&
      (authHeader === `Bearer ${cronSecret}` || querySecret === cronSecret));

  if (!isAuthorized) {
    return NextResponse.json(
      {
        error:
          "Não autorizado. Informe o CRON_SECRET válido no header Authorization ou faça login no painel.",
      },
      { status: 401 }
    );
  }

  try {
    const source = request.nextUrl.searchParams.get("source");
    const slotParam = request.nextUrl.searchParams.get("slot");

    // Execução via agendador Supabase pg_cron (por dia e horário exatos)
    if (source === "supabase_cron") {
      const currentBr = getSaoPauloSlotAndDow();
      const targetSlot = slotParam || currentBr.slot;
      const rawDueList = await findDueScheduledTopics(targetSlot, currentBr.dow);
      const dueList = rawDueList.filter(
        (item) => !isDemoCompany(item.company.id)
      );

      if (dueList.length > 0) {
        await appendAuditLog({
          company_id: dueList[0].company.id,
          action: "CRON_SLOT_DISPATCHED",
          details_json: {
            slot: targetSlot,
            dow: currentBr.dow,
            count: dueList.length,
            topics: dueList.map((d) => ({
              company_id: d.company.id,
              topic_id: d.topic.id,
              title: d.topic.title,
            })),
          },
        }).catch(() => {});
      }

      const BATCH_SIZE = 3;
      const results: Array<{
        company: string;
        topic: string;
        ok: boolean;
        result?: unknown;
        error?: string;
      }> = [];

      for (let i = 0; i < dueList.length; i += BATCH_SIZE) {
        const batch = dueList.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (item) => {
            try {
              const r = await runPostPipeline({
                companyId: item.company.id,
                topic: item.topic,
              });
              return {
                company: item.company.name,
                topic: item.topic.title,
                ok: true,
                result: r,
              };
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              await appendAuditLog({
                company_id: item.company.id,
                action: "CRON_POST_ERROR",
                details_json: {
                  topic_id: item.topic.id,
                  topic_title: item.topic.title,
                  slot: targetSlot,
                  dow: currentBr.dow,
                  error: errMsg,
                },
              }).catch(() => {});
              return {
                company: item.company.name,
                topic: item.topic.title,
                ok: false,
                error: errMsg,
              };
            }
          })
        );
        results.push(...batchResults);
      }

      return NextResponse.json({
        success: true,
        source: "supabase_cron",
        slot: targetSlot,
        dow: currentBr.dow,
        processed: results.length,
        results,
      });
    }

    // Execução via Vercel Cron ou chamada direta GET
    const companyId =
      request.nextUrl.searchParams.get("companyId")?.trim() ||
      session?.companyId ||
      "comp-mgd";
    const topicId = request.nextUrl.searchParams.get("topicId")?.trim();
    const tipoParam = request.nextUrl.searchParams.get("tipo");

    const topics = await listTopicsByCompany(companyId);
    const topic = topicId
      ? topics.find((t) => t.id === topicId) || null
      : await pickNextTopicForCompany(companyId);

    const result = await runPostPipeline({
      companyId,
      topic,
      format:
        tipoParam === "carrossel"
          ? "CAROUSEL"
          : tipoParam === "imagem"
            ? "SINGLE"
            : undefined,
      forcePublish: true,
      userId: session?.userId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Erro interno ao gerar e publicar post.";
    return NextResponse.json(
      { error: message, logs: [message] },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization");

  const isAuthorized =
    Boolean(session) ||
    (Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`);

  if (!isAuthorized) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const requestedCompanyId =
      typeof body.companyId === "string" ? body.companyId.trim() : "";
    const companyId =
      session?.role === "SUPER_ADMIN" && requestedCompanyId
        ? requestedCompanyId
        : session?.companyId || requestedCompanyId || "comp-mgd";

    const topicId =
      typeof body.topicId === "string" ? body.topicId.trim() : "";
    const topics = await listTopicsByCompany(companyId);
    const topic = topicId ? topics.find((t) => t.id === topicId) || null : null;

    if (isDemoCompany(companyId)) {
      const brand = await getBrandSettings(companyId);
      const simulated = buildDemoStudioPreviewResult({
        companyId,
        brand,
        topic,
        customTitle:
          typeof body.customTitle === "string" ? body.customTitle : undefined,
        customPrompt:
          typeof body.customPrompt === "string" ? body.customPrompt : undefined,
        format:
          body.format === "CAROUSEL" || body.format === "SINGLE"
            ? body.format
            : undefined,
        slidesCount:
          typeof body.slidesCount === "number" ? body.slidesCount : undefined,
        aspectRatio:
          body.aspectRatio === "1:1" ||
          body.aspectRatio === "4:5" ||
          body.aspectRatio === "9:16"
            ? body.aspectRatio
            : undefined,
        editedContent:
          body.editedContent && typeof body.editedContent === "object"
            ? (body.editedContent as GeneratedContentPayload)
            : null,
        publishTargets:
          body.publishTargets && typeof body.publishTargets === "object"
            ? (body.publishTargets as Partial<PublishTargets>)
            : null,
        previewOnly: Boolean(body.previewOnly),
      });
      return NextResponse.json(simulated, { status: 200 });
    }

    const result = await runPostPipeline({
      companyId,
      topic,
      customTitle:
        typeof body.customTitle === "string" ? body.customTitle : undefined,
      customPrompt:
        typeof body.customPrompt === "string" ? body.customPrompt : undefined,
      offerPrice:
        typeof body.offerPrice === "string" ? body.offerPrice : undefined,
      benefits: Array.isArray(body.benefits)
        ? (body.benefits as string[])
        : undefined,
      format:
        body.format === "CAROUSEL" || body.format === "SINGLE"
          ? body.format
          : undefined,
      slidesCount:
        typeof body.slidesCount === "number" ? body.slidesCount : undefined,
      aspectRatio:
        body.aspectRatio === "1:1" ||
          body.aspectRatio === "4:5" ||
          body.aspectRatio === "9:16"
          ? body.aspectRatio
          : undefined,
      aiPhotoMode:
        body.aiPhotoMode === "ENHANCE" ||
          body.aiPhotoMode === "ORIGINAL_FRAME" ||
          body.aiPhotoMode === "EDITORIAL_MOCKUP" ||
          body.aiPhotoMode === "AI_FULL_CREATIVE" ||
          body.aiPhotoMode === "AI_REAL_PHOTOS" ||
          body.aiPhotoMode === "RAW_ART" ||
          body.aiPhotoMode === "RAW_VIDEO" ||
          body.aiPhotoMode === "NONE"
          ? body.aiPhotoMode
          : undefined,
      aiPhotoPrompt:
        typeof body.aiPhotoPrompt === "string"
          ? body.aiPhotoPrompt
          : undefined,
      photoUsageMode:
        body.photoUsageMode === "MULTI_REFERENCE" ||
        body.photoUsageMode === "SINGLE_QUEUE" ||
        body.photoUsageMode === "NO_PHOTO"
          ? body.photoUsageMode
          : undefined,
      preferredTextAI: (() => {
        if (
          typeof body.preferredTextModel === "string" &&
          body.preferredTextModel.trim()
        ) {
          return decodeTextSelectionOverride(body.preferredTextModel)
            .preferredTextAI;
        }
        return body.preferredTextAI === "GEMINI" ||
          body.preferredTextAI === "OPENAI" ||
          body.preferredTextAI === "CLAUDE"
          ? body.preferredTextAI
          : null;
      })(),
      preferredTextModel:
        typeof body.preferredTextModel === "string" &&
        body.preferredTextModel.trim()
          ? decodeTextSelectionOverride(body.preferredTextModel)
              .preferredTextModel
          : null,
      preferredImageAI: (() => {
        if (typeof body.preferredImageModel === "string" && body.preferredImageModel.trim()) {
          return decodeImageSelectionOverride(body.preferredImageModel).preferredImageAI;
        }
        return body.preferredImageAI === "GEMINI" ||
          body.preferredImageAI === "OPENAI" ||
          body.preferredImageAI === "OPENAI_MINI"
          ? body.preferredImageAI
          : null;
      })(),
      preferredImageModel:
        typeof body.preferredImageModel === "string" &&
        body.preferredImageModel.trim()
          ? decodeImageSelectionOverride(body.preferredImageModel)
              .preferredImageModel
          : null,
      allowImageFallback: Boolean(body.allowImageFallback),
      publishToStories:
        typeof body.publishToStories === "boolean"
          ? body.publishToStories
          : undefined,
      publishTargets:
        body.publishTargets && typeof body.publishTargets === "object"
          ? (body.publishTargets as Partial<PublishTargets>)
          : null,
      manualPhotoUrl:
        typeof body.manualPhotoUrl === "string"
          ? body.manualPhotoUrl
          : undefined,
      manualPhotoBase64:
        typeof body.manualPhotoBase64 === "string"
          ? body.manualPhotoBase64
          : undefined,
      manualPhotoContentType:
        typeof body.manualPhotoContentType === "string"
          ? body.manualPhotoContentType
          : undefined,
      editedContent:
        body.editedContent && typeof body.editedContent === "object"
          ? (body.editedContent as GeneratedContentPayload)
          : null,
      existingImageUrls: Array.isArray(body.existingImageUrls)
        ? body.existingImageUrls.filter(
          (u): u is string => typeof u === "string" && u.trim().length > 0
        )
        : null,
      existingStoryImageUrls: Array.isArray(body.existingStoryImageUrls)
        ? body.existingStoryImageUrls.filter(
          (u): u is string => typeof u === "string" && u.trim().length > 0
        )
        : null,
      existingVideoUrl:
        typeof body.existingVideoUrl === "string" && body.existingVideoUrl.trim()
          ? body.existingVideoUrl.trim()
          : null,
      videoDurationSec:
        typeof body.videoDurationSec === "number" &&
        Number.isFinite(body.videoDurationSec) &&
        body.videoDurationSec > 0
          ? body.videoDurationSec
          : null,
      reelsAudioMood:
        body.reelsAudioMood === "none" ||
          body.reelsAudioMood === "energetic" ||
          body.reelsAudioMood === "calm" ||
          body.reelsAudioMood === "corporate"
          ? body.reelsAudioMood
          : null,
      previewOnly: Boolean(body.previewOnly),
      saveAsDraft: Boolean(body.saveAsDraft),
      forcePublish: true,
      draftPostId:
        typeof body.draftPostId === "string" && body.draftPostId.trim()
          ? body.draftPostId.trim()
          : null,
      repostSourcePostId:
        typeof body.repostSourcePostId === "string" &&
        body.repostSourcePostId.trim()
          ? body.repostSourcePostId.trim()
          : null,
      repostCaptionModeOverride:
        body.repostCaptionMode === "NEW_AI"
          ? "NEW_AI"
          : body.repostCaptionMode === "SAME"
            ? "SAME"
            : undefined,
      repostTestOnly: Boolean(body.repostTestOnly),
      userId: session?.userId,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof AICreditError) {
      const attachedLogs = (error as Error & { logs?: string[] }).logs;
      return NextResponse.json(
        {
          error: error.message,
          code: "AI_CREDIT_EXHAUSTED",
          failedProvider: error.failedProvider,
          alternativeProvider: error.alternativeProvider,
          logs:
            Array.isArray(attachedLogs) && attachedLogs.length > 0
              ? attachedLogs
              : [error.message],
        },
        { status: 402 }
      );
    }
    const message =
      error instanceof Error
        ? error.message
        : "Erro ao processar criação/publicação do post.";
    const attachedLogs = (error as Error & { logs?: string[] }).logs;
    return NextResponse.json(
      {
        error: message,
        logs:
          Array.isArray(attachedLogs) && attachedLogs.length > 0
            ? attachedLogs
            : [message],
      },
      { status: 500 }
    );
  }
}
