import { GoogleGenAI } from "@google/genai";
import type { R2StorageConfig } from "@/lib/ai-engine";

export type ReelsAudioMood = "none" | "energetic" | "calm" | "corporate";

const META_GRAPH_BASE_URL = "https://graph.facebook.com/v21.0";

function appendReelLog(logs: string[], msg: string) {
  logs.push(`[${new Date().toISOString()}] ${msg}`);
}

function resolveReelsAudioUrl(mood?: ReelsAudioMood | null): string | null {
  if (!mood || mood === "none") return null;
  if (mood === "energetic") {
    return process.env.REELS_AUDIO_ENERGETIC_URL?.trim() || null;
  }
  if (mood === "calm") {
    return process.env.REELS_AUDIO_CALM_URL?.trim() || null;
  }
  if (mood === "corporate") {
    return process.env.REELS_AUDIO_CORPORATE_URL?.trim() || null;
  }
  return null;
}

/**
 * Gera um clipe de vídeo vertical (9:16) sem texto usando Google Veo via `@google/genai`,
 * baixa o MP4 e envia o arquivo bruto para o R2 para que o Cloud Run FFmpeg aplique logo, texto e áudio.
 */
export async function generateVeoBackgroundClip(params: {
  companyId: string;
  apiKey: string;
  model: string;
  visualPrompt: string;
  r2Config?: R2StorageConfig;
  uploadToR2: (
    buf: Buffer,
    key: string,
    contentType: string,
    r2?: R2StorageConfig
  ) => Promise<string>;
  logs: string[];
}): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const targetModel =
    params.model === "veo-2.0-generate-001"
      ? "veo-2.0-generate-001"
      : "veo-3.1-generate-001";

  appendReelLog(
    params.logs,
    `Reels Veo: Iniciando geração de cena 9:16 com ${targetModel}...`
  );

  let operation = await ai.models.generateVideos({
    model: targetModel,
    source: {
      prompt: `${params.visualPrompt}. Vertical 9:16 full-bleed cinematic real-life video, smooth camera motion, NO text, NO words, NO letters, NO logos, NO watermarks.`,
    },
    config: {
      numberOfVideos: 1,
      aspectRatio: "9:16",
    },
  });

  const startedAt = Date.now();
  while (!operation.done) {
    if (Date.now() - startedAt > 140_000) {
      throw new Error("Tempo limite aguardando o Google Veo gerar o vídeo.");
    }
    await new Promise((resolve) => setTimeout(resolve, 8000));
    operation = await ai.operations.getVideosOperation({ operation });
  }

  const videoUri =
    operation.response?.generatedVideos?.[0]?.video?.uri || null;
  if (!videoUri) {
    throw new Error("Google Veo concluiu sem retornar URI do vídeo.");
  }

  const downloadRes = await fetch(videoUri, {
    headers: { "x-goog-api-key": params.apiKey },
    signal: AbortSignal.timeout(45_000),
  });
  if (!downloadRes.ok) {
    throw new Error(
      `Falha ao baixar MP4 gerado pelo Google Veo (HTTP ${downloadRes.status}).`
    );
  }

  const videoBuffer = Buffer.from(await downloadRes.arrayBuffer());
  const rawKey = `companies/${params.companyId}/reels/veo-raw-${Date.now()}.mp4`;
  const r2Url = await params.uploadToR2(
    videoBuffer,
    rawKey,
    "video/mp4",
    params.r2Config
  );
  appendReelLog(
    params.logs,
    `Reels Veo: Clipe base (${Math.round(videoBuffer.length / 1024)} KB) salvo no R2.`
  );
  return r2Url;
}

/**
 * Chama o worker Node + FFmpeg hospedado no Google Cloud Run para renderizar o MP4 final (1080×1920 H.264/AAC)
 * e sobe o vídeo pronto no Cloudflare R2 da empresa.
 */
export async function renderReelsMp4WithCloudRun(params: {
  companyId: string;
  mode: "motion" | "veo_overlay";
  imageUrls?: string[];
  backgroundVideoUrl?: string | null;
  headline?: string;
  cta?: string;
  logoUrl?: string | null;
  audioMood?: ReelsAudioMood | null;
  overlayText?: boolean;
  overlayLogo?: boolean;
  r2Config?: R2StorageConfig;
  uploadToR2: (
    buf: Buffer,
    key: string,
    contentType: string,
    r2?: R2StorageConfig
  ) => Promise<string>;
  logs: string[];
}): Promise<string> {
  const workerUrl = process.env.REELS_RENDER_WORKER_URL?.trim().replace(
    /\/+$/,
    ""
  );
  if (!workerUrl) {
    throw new Error(
      "Worker Cloud Run de Reels não configurado no servidor (REELS_RENDER_WORKER_URL). Faça o deploy da pasta workers/reels-renderer no Google Cloud Run e configure a variável na Vercel."
    );
  }

  const workerSecret = process.env.REELS_RENDER_WORKER_SECRET?.trim() || "";
  const audioUrl = resolveReelsAudioUrl(params.audioMood);

  appendReelLog(
    params.logs,
    `Cloud Run FFmpeg: Renderizando Reels 1080×1920 (${
      params.mode === "veo_overlay"
        ? "Veo + Overlay"
        : `Motion ${params.imageUrls?.length || 1} cena(s)`
    })...`
  );

  const res = await fetch(`${workerUrl}/render`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(workerSecret ? { Authorization: `Bearer ${workerSecret}` } : {}),
    },
    body: JSON.stringify({
      mode: params.mode,
      imageUrls: params.imageUrls || [],
      backgroundVideoUrl: params.backgroundVideoUrl || null,
      headline: params.headline || "",
      cta: params.cta || "",
      logoUrl: params.logoUrl || null,
      audioUrl,
      overlayText: Boolean(params.overlayText),
      overlayLogo: Boolean(params.overlayLogo),
    }),
    signal: AbortSignal.timeout(155_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(
      `Cloud Run Reels Worker erro (HTTP ${res.status}): ${errText.slice(0, 300)}`
    );
  }

  const mp4Buffer = Buffer.from(await res.arrayBuffer());
  const finalKey = `companies/${params.companyId}/reels/reel-${Date.now()}.mp4`;
  const finalUrl = await params.uploadToR2(
    mp4Buffer,
    finalKey,
    "video/mp4",
    params.r2Config
  );

  appendReelLog(
    params.logs,
    `Cloud Run FFmpeg: Reels MP4 pronto (${Math.round(
      mp4Buffer.length / 1024
    )} KB) hospedado no R2.`
  );
  return finalUrl;
}

/**
 * Publica Reels no Instagram via Graph API v21.0 (create container REELS -> poll FINISHED -> media_publish).
 */
export async function publishInstagramReel(params: {
  igUserId: string;
  metaAccessToken: string;
  videoUrl: string;
  caption: string;
  coverUrl?: string | null;
  logs: string[];
}): Promise<string> {
  const igId = params.igUserId.trim();
  const token = params.metaAccessToken.trim();

  appendReelLog(params.logs, "Meta IG Reels: Criando container de vídeo...");
  const createBody: Record<string, unknown> = {
    media_type: "REELS",
    video_url: params.videoUrl,
    caption: params.caption,
    share_to_feed: true,
    access_token: token,
  };
  if (params.coverUrl?.trim()) {
    createBody.cover_url = params.coverUrl.trim();
  }

  const createRes = await fetch(`${META_GRAPH_BASE_URL}/${igId}/media`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(createBody),
  });
  const createData = (await createRes.json()) as {
    id?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !createData.id) {
    throw new Error(
      `Meta IG Reels container falhou: ${
        createData.error?.message || createRes.statusText
      }`
    );
  }

  const containerId = createData.id;
  appendReelLog(
    params.logs,
    `Meta IG Reels: Container ${containerId} criado. Aguardando processamento...`
  );

  const startedAt = Date.now();
  let statusCode = "IN_PROGRESS";
  while (Date.now() - startedAt < 95_000) {
    await new Promise((r) => setTimeout(r, 4000));
    const checkRes = await fetch(
      `${META_GRAPH_BASE_URL}/${encodeURIComponent(
        containerId
      )}?fields=status_code,status&access_token=${encodeURIComponent(token)}`
    );
    const checkData = (await checkRes.json()) as {
      status_code?: string;
      status?: string;
      error?: { message?: string };
    };
    statusCode = checkData.status_code || "IN_PROGRESS";
    if (statusCode === "FINISHED") break;
    if (statusCode === "ERROR" || statusCode === "EXPIRED") {
      throw new Error(
        `Meta IG Reels processamento falhou (${statusCode}): ${
          checkData.status || checkData.error?.message || "erro de vídeo"
        }`
      );
    }
  }

  if (statusCode !== "FINISHED") {
    throw new Error(
      `Meta IG Reels demorou além do esperado para processar (status: ${statusCode}).`
    );
  }

  const pubRes = await fetch(`${META_GRAPH_BASE_URL}/${igId}/media_publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      creation_id: containerId,
      access_token: token,
    }),
  });
  const pubData = (await pubRes.json()) as {
    id?: string;
    error?: { message?: string };
  };
  if (!pubRes.ok || !pubData.id) {
    throw new Error(
      `Meta IG Reels /media_publish falhou: ${
        pubData.error?.message || pubRes.statusText
      }`
    );
  }

  appendReelLog(
    params.logs,
    `Meta IG Reels: Publicado com sucesso (ID ${pubData.id}).`
  );
  return pubData.id;
}

/**
 * Publica Reels na Página do Facebook via /video_reels (start -> rupload file_url -> finish).
 */
export async function publishFacebookReel(params: {
  fbPageId: string;
  fbPageToken: string;
  videoUrl: string;
  description: string;
  logs: string[];
}): Promise<string> {
  const fbId = params.fbPageId.trim();
  const token = params.fbPageToken.trim();

  appendReelLog(params.logs, "Meta FB Reels: Iniciando sessão de upload...");
  const startRes = await fetch(`${META_GRAPH_BASE_URL}/${fbId}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      upload_phase: "start",
      access_token: token,
    }),
  });
  const startData = (await startRes.json()) as {
    video_id?: string;
    error?: { message?: string };
  };
  if (!startRes.ok || !startData.video_id) {
    throw new Error(
      `Meta FB Reels start falhou: ${
        startData.error?.message || startRes.statusText
      }`
    );
  }

  const videoId = startData.video_id;
  const uploadRes = await fetch(
    `https://rupload.facebook.com/video-upload/v21.0/${encodeURIComponent(
      videoId
    )}`,
    {
      method: "POST",
      headers: {
        Authorization: `OAuth ${token}`,
        file_url: params.videoUrl,
      },
    }
  );
  const uploadData = (await uploadRes.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!uploadRes.ok || uploadData.error) {
    throw new Error(
      `Meta FB Reels upload file_url falhou: ${
        uploadData.error?.message || uploadRes.statusText
      }`
    );
  }

  const finishRes = await fetch(`${META_GRAPH_BASE_URL}/${fbId}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      upload_phase: "finish",
      video_state: "PUBLISHED",
      video_id: videoId,
      description: params.description,
      access_token: token,
    }),
  });
  const finishData = (await finishRes.json()) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!finishRes.ok || finishData.error) {
    throw new Error(
      `Meta FB Reels finish falhou: ${
        finishData.error?.message || finishRes.statusText
      }`
    );
  }

  appendReelLog(
    params.logs,
    `Meta FB Reels: Publicado com sucesso (video_id ${videoId}).`
  );
  return videoId;
}
