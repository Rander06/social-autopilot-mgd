import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { GoogleGenAI, Type } from "@google/genai";
import sharp from "sharp";
import {
  normalizeLegacyImagePreference,
  normalizeLegacyTextPreference,
} from "./ai-catalog";
import {
  MAX_PHOTO_STORAGE_SIDE_PX,
  MAX_PHOTO_UPLOAD_BYTES,
  validatePhotoDimensions,
} from "./presets";
import {
  prepareInstagramVideoStoryContainer,
  publishFacebookFeedVideo,
  publishFacebookReel,
  publishFacebookVideoStory,
  publishInstagramReel,
  publishInstagramStoryContainer,
} from "./reels-engine";
import {
  AIProvider,
  AIPhotoMode,
  AspectRatio,
  GeneratedContentPayload,
  ImageAIProvider,
  PostFormat,
  PublishedMetaChannelIds,
  PublishTargets,
  TopicPhotoRole,
} from "./types";
import { isRealExternalPostId } from "./meta-published-ids";

export function cleanCreativePrompt(raw?: string | null): string {
  return (raw || "")
    .replace(/\[cite:\s*[^\]]+\]/gi, "")
    .replace(/^Prompt da imagem\s*,?\s*/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const META_GRAPH_BASE_URL = "https://graph.facebook.com/v21.0";

export interface R2StorageConfig {
  accountId?: string | null;
  accessKeyId?: string | null;
  secretAccessKey?: string | null;
  bucketName?: string | null;
  publicUrl?: string | null;
}

export function hasCompleteR2Config(cfg?: R2StorageConfig | null): boolean {
  return Boolean(
    cfg?.accountId?.trim() &&
      cfg?.accessKeyId?.trim() &&
      cfg?.secretAccessKey?.trim() &&
      cfg?.bucketName?.trim() &&
      cfg?.publicUrl?.trim()
  );
}

export function getPlatformDefaultR2Config(): R2StorageConfig | null {
  const cfg: R2StorageConfig = {
    accountId: process.env.R2_ACCOUNT_ID?.trim() || null,
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() || null,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() || null,
    bucketName: process.env.R2_BUCKET_NAME?.trim() || null,
    publicUrl: process.env.R2_PUBLIC_URL?.trim() || null,
  };
  return hasCompleteR2Config(cfg) ? cfg : null;
}

export function resolveEffectiveR2Config(r2Config?: R2StorageConfig): {
  config: R2StorageConfig;
  mode: "custom" | "platform";
} {
  if (hasCompleteR2Config(r2Config)) {
    return { config: r2Config!, mode: "custom" };
  }
  const platformCfg = getPlatformDefaultR2Config();
  if (platformCfg) {
    return { config: platformCfg, mode: "platform" };
  }
  throw new Error(
    "Armazenamento Cloudflare R2 não configurado no servidor (variáveis R2_* ausentes)."
  );
}

function getR2Client(r2Config?: R2StorageConfig) {
  const { config: effective, mode } = resolveEffectiveR2Config(r2Config);
  const accountId = effective.accountId!.trim();
  const accessKeyId = effective.accessKeyId!.trim();
  const secretAccessKey = effective.secretAccessKey!.trim();
  const bucketName = effective.bucketName!.trim();
  const publicUrl = effective.publicUrl!.trim().replace(/\/+$/, "");

  let parsedPublicUrl: URL;
  try {
    parsedPublicUrl = new URL(publicUrl);
  } catch {
    throw new Error(
      "R2_PUBLIC_URL inválida. Informe uma URL pública completa iniciando com https://."
    );
  }
  if (parsedPublicUrl.protocol !== "https:" && parsedPublicUrl.protocol !== "http:") {
    throw new Error("R2_PUBLIC_URL deve iniciar com https://.");
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });

  return { client, bucketName, publicUrl, mode };
}

export const MAX_TOPIC_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024;
export const WARN_TOPIC_VIDEO_UPLOAD_BYTES = 40 * 1024 * 1024;

export async function createR2PresignedPutUrl(params: {
  key: string;
  contentType: string;
  expiresInSec?: number;
  r2Config?: R2StorageConfig;
}): Promise<{ uploadUrl: string; publicUrl: string; key: string }> {
  const { client, bucketName, publicUrl } = getR2Client(params.r2Config);
  const cmd = new PutObjectCommand({
    Bucket: bucketName,
    Key: params.key,
    ContentType: params.contentType,
  });
  const uploadUrl = await getSignedUrl(client, cmd, {
    expiresIn: params.expiresInSec ?? 600,
  });
  return {
    uploadUrl,
    publicUrl: `${publicUrl}/${params.key}`,
    key: params.key,
  };
}

export async function listCompanyR2Objects(params: {
  companyId: string;
  r2Config?: R2StorageConfig;
}): Promise<{
  mode: "custom" | "platform";
  publicUrl: string;
  items: Array<{
    key: string;
    url: string;
    sizeBytes: number;
    lastModified: string | null;
  }>;
}> {
  const { client, bucketName, publicUrl, mode } = getR2Client(params.r2Config);
  const prefix = `companies/${params.companyId}/`;
  const tmpPrefix = `${prefix}tmp-uploads/`;
  const tmpStoriesPrefix = `${prefix}tmp-stories/`;
  const items: Array<{
    key: string;
    url: string;
    sizeBytes: number;
    lastModified: string | null;
  }> = [];

  let continuationToken: string | undefined = undefined;
  let guard = 0;
  do {
    const out: ListObjectsV2CommandOutput = await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: prefix,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      })
    );
    for (const obj of out.Contents || []) {
      const key = obj.Key || "";
      if (
        !key ||
        !key.startsWith(prefix) ||
        key.startsWith(tmpPrefix) ||
        key.startsWith(tmpStoriesPrefix)
      ) {
        continue;
      }
      items.push({
        key,
        url: `${publicUrl}/${key}`,
        sizeBytes: Math.max(0, Number(obj.Size || 0)),
        lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
      });
    }
    continuationToken = out.IsTruncated ? out.NextContinuationToken : undefined;
    guard += 1;
  } while (continuationToken && guard < 20);

  return { mode, publicUrl, items };
}

export async function deleteCompanyR2Keys(params: {
  companyId: string;
  keys: string[];
  r2Config?: R2StorageConfig;
}): Promise<{ deletedKeys: string[]; failedKeys: string[] }> {
  const prefix = `companies/${params.companyId}/`;
  const safeKeys = Array.from(
    new Set(
      (params.keys || [])
        .map((k) => String(k || "").trim())
        .filter((k) => k.startsWith(prefix) && !k.includes(".."))
    )
  );
  if (safeKeys.length === 0) {
    return { deletedKeys: [], failedKeys: [] };
  }

  const { client, bucketName } = getR2Client(params.r2Config);
  const deletedKeys: string[] = [];
  const failedKeys: string[] = [];

  for (let i = 0; i < safeKeys.length; i += 1000) {
    const chunk = safeKeys.slice(i, i + 1000);
    const out = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucketName,
        Delete: {
          Objects: chunk.map((Key) => ({ Key })),
          Quiet: false,
        },
      })
    );
    const errKeys = new Set(
      (out.Errors || []).map((e) => e.Key).filter(Boolean) as string[]
    );
    for (const k of chunk) {
      if (errKeys.has(k)) failedKeys.push(k);
      else deletedKeys.push(k);
    }
  }

  return { deletedKeys, failedKeys };
}

export async function uploadBufferToR2(
  buffer: Buffer,
  key: string,
  contentType = "image/png",
  r2Config?: R2StorageConfig
): Promise<string> {
  const { client, bucketName, publicUrl } = getR2Client(r2Config);
  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  );
  return `${publicUrl}/${key}`;
}

const VALID_CHUNK_UPLOAD_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
export const MAX_PHOTO_UPLOAD_CHUNKS = 16;

function buildPhotoChunkKey(
  companyId: string,
  uploadId: string,
  chunkIndex: number
): string {
  return `companies/${companyId}/tmp-uploads/${uploadId}/part-${String(
    chunkIndex
  ).padStart(4, "0")}`;
}

/**
 * Grava uma parte binária temporária no R2 para uploads acima do limite HTTP serverless.
 */
export async function uploadPhotoChunkToR2(params: {
  companyId: string;
  uploadId: string;
  chunkIndex: number;
  buffer: Buffer;
  r2Config?: R2StorageConfig;
}): Promise<void> {
  if (!VALID_CHUNK_UPLOAD_ID_RE.test(params.uploadId)) {
    throw new Error("Identificador de upload em partes inválido.");
  }
  if (
    !Number.isInteger(params.chunkIndex) ||
    params.chunkIndex < 0 ||
    params.chunkIndex >= MAX_PHOTO_UPLOAD_CHUNKS
  ) {
    throw new Error("Índice de parte do upload inválido.");
  }
  const { client, bucketName } = getR2Client(params.r2Config);
  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: buildPhotoChunkKey(
        params.companyId,
        params.uploadId,
        params.chunkIndex
      ),
      Body: params.buffer,
      ContentType: "application/octet-stream",
    })
  );
}

/**
 * Reúne partes temporárias do R2 em um Buffer único e remove os arquivos temporários ao concluir.
 */
export async function assembleAndCleanupR2Chunks(params: {
  companyId: string;
  uploadId: string;
  chunkCount: number;
  r2Config?: R2StorageConfig;
}): Promise<Buffer> {
  if (!VALID_CHUNK_UPLOAD_ID_RE.test(params.uploadId)) {
    throw new Error("Identificador de upload em partes inválido.");
  }
  if (
    !Number.isInteger(params.chunkCount) ||
    params.chunkCount < 1 ||
    params.chunkCount > MAX_PHOTO_UPLOAD_CHUNKS
  ) {
    throw new Error("Quantidade de partes do upload inválida.");
  }
  const { client, bucketName } = getR2Client(params.r2Config);
  const keys = Array.from({ length: params.chunkCount }, (_, idx) =>
    buildPhotoChunkKey(params.companyId, params.uploadId, idx)
  );

  try {
    const partBuffers = await Promise.all(
      keys.map(async (key, idx) => {
        const res = await client.send(
          new GetObjectCommand({ Bucket: bucketName, Key: key })
        );
        const byteArr = await res.Body?.transformToByteArray();
        if (!byteArr || byteArr.byteLength === 0) {
          throw new Error(
            `Parte ${idx + 1} do envio temporário não encontrada ou vazia.`
          );
        }
        return Buffer.from(byteArr);
      })
    );
    const totalBytes = partBuffers.reduce((acc, b) => acc + b.byteLength, 0);
    if (totalBytes > MAX_ORIGINAL_PHOTO_UPLOAD_BYTES) {
      throw new Error(
        "Imagem excede o limite máximo de 10 MB por foto. Reduza o tamanho ou envie outra imagem."
      );
    }
    return Buffer.concat(partBuffers, totalBytes);
  } finally {
    try {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucketName,
          Delete: {
            Objects: keys.map((Key) => ({ Key })),
            Quiet: true,
          },
        })
      );
    } catch {
      // limpeza melhor-esforço para não mascarar erro principal
    }
  }
}

function extractR2KeyFromPublicUrl(
  rawUrl: string,
  publicUrl: string
): string | null {
  const cleanUrl = rawUrl.trim();
  const basePrefix = `${publicUrl.replace(/\/+$/, "")}/`;
  if (!cleanUrl || !cleanUrl.startsWith(basePrefix)) return null;
  const withoutOrigin = cleanUrl.slice(basePrefix.length).split(/[?#]/)[0];
  if (!withoutOrigin) return null;
  try {
    return decodeURIComponent(withoutOrigin).replace(/^\/+/, "");
  } catch {
    return withoutOrigin.replace(/^\/+/, "");
  }
}

export async function deleteR2AssetsByUrls(params: {
  urls: string[];
  r2Config?: R2StorageConfig;
  companyId?: string;
}): Promise<{ deletedUrls: string[]; failed: string[] }> {
  const uniqueUrls = Array.from(
    new Set((params.urls || []).map((u) => String(u || "").trim()).filter(Boolean))
  );
  if (uniqueUrls.length === 0) {
    return { deletedUrls: [], failed: [] };
  }

  const { client, bucketName, publicUrl } = getR2Client(params.r2Config);
  const keyToUrl = new Map<string, string>();
  const companyPrefix = params.companyId
    ? `companies/${params.companyId}/`
    : null;

  for (const url of uniqueUrls) {
    const key = extractR2KeyFromPublicUrl(url, publicUrl);
    if (!key) continue;
    if (companyPrefix && !key.startsWith(companyPrefix)) continue;
    keyToUrl.set(key, url);
  }

  const keys = Array.from(keyToUrl.keys());
  if (keys.length === 0) {
    return { deletedUrls: [], failed: [] };
  }

  const deletedUrls: string[] = [];
  const failed: string[] = [];

  for (let i = 0; i < keys.length; i += 1000) {
    const chunk = keys.slice(i, i + 1000);
    const out = await client.send(
      new DeleteObjectsCommand({
        Bucket: bucketName,
        Delete: {
          Objects: chunk.map((Key) => ({ Key })),
          Quiet: false,
        },
      })
    );
    const errKeys = new Set(
      (out.Errors || []).map((e) => e.Key).filter(Boolean) as string[]
    );
    for (const k of chunk) {
      const originalUrl = keyToUrl.get(k);
      if (!originalUrl) continue;
      if (errKeys.has(k)) failed.push(originalUrl);
      else deletedUrls.push(originalUrl);
    }
  }

  return { deletedUrls, failed };
}

export async function testR2Connection(r2Config?: R2StorageConfig): Promise<{
  valid: boolean;
  mode: "custom";
  bucket?: string;
  message: string;
}> {
  try {
    const { client, bucketName } = getR2Client(r2Config);
    await client.send(
      new ListObjectsV2Command({ Bucket: bucketName, MaxKeys: 1 })
    );
    return {
      valid: true,
      mode: "custom",
      bucket: bucketName,
      message: `Bucket próprio "${bucketName}" conectado com sucesso.`,
    };
  } catch (err) {
    return {
      valid: false,
      mode: "custom",
      message:
        err instanceof Error
          ? `Falha no Cloudflare R2: ${err.message}`
          : "Falha ao conectar no Cloudflare R2.",
    };
  }
}

function appendLog(logs: string[], msg: string) {
  logs.push(`[${new Date().toISOString()}] ${msg}`);
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `${label} atingiu tempo limite (${Math.round(ms / 1000)}s).`
              )
            ),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildCopywritingPrompt(params: {
  companyName: string;
  topicTitle: string;
  promptInstructions: string;
  offerPrice?: string | null;
  benefits: string[];
  format: PostFormat;
  slidesCount: number;
  ctaDefault: string;
  previousHeadlines: string[];
}): string {
  const antiRepeatBlock =
    params.previousHeadlines.length > 0
      ? `\nMEMÓRIA ANTI-REPETIÇÃO (NUNCA repita nem copie estes últimos títulos já publicados neste assunto):\n${params.previousHeadlines
        .map((h, i) => `${i + 1}. "${h}"`)
        .join("\n")}\n`
      : "";

  const benefitsBlock =
    params.benefits.length > 0
      ? `DIFERENCIAIS / BENEFÍCIOS PRINCIPAIS:\n${params.benefits
        .map((b) => `- ${b}`)
        .join("\n")}`
      : "";

  const angleRotationHint =
    params.previousHeadlines.length > 0
      ? `\nROTAÇÃO DE ÂNGULO (OBRIGATÓRIO): Escolha UM ângulo/diferencial diferente dos últimos posts (alterne entre: dor principal do público, benefício prático do produto/serviço, prova de confiança/qualidade, facilidade no atendimento/entrega e oferta ou condição especial) para cada post ter chamada e benefícios inéditos.`
      : "";

  return `Você é o estrategista de marketing e copywriter sênior escrevendo para a empresa "${params.companyName}".

ASSUNTO DO POST: ${params.topicTitle}
INSTRUÇÕES E BRIEFING DO CLIENTE:
${cleanCreativePrompt(params.promptInstructions)}

REGRA DE FOCO ABSOLUTO: Baseie 100% do título, benefícios, legenda e hashtags EXCLUSIVAMENTE no produto, serviço ou tema descrito no briefing acima. Se o briefing divulgar um produto específico (como calçados, roupas, gastronomia, imóveis, estética etc.), fale 100% sobre esse produto — NUNCA misture com o ramo ou o nome "${params.companyName}" se o briefing não citar isso.

OFERTA / PREÇO EM DESTAQUE: ${params.offerPrice || "Consulte condições especiais"}
CTA PADRÃO DESEJADO: ${params.ctaDefault}
${benefitsBlock}
FORMATO SOLICITADO: ${params.format === "CAROUSEL"
      ? `CARROSSEL com EXATAMENTE ${params.slidesCount} slides`
      : "IMAGEM ÚNICA (1 slide principal)"
    }
${antiRepeatBlock}${angleRotationHint}
REGRAS ESTRITAS:
0. Se as instruções acima citarem explicitamente um título entre aspas para o topo da arte (ex: um título explícito entre aspas no briefing), use EXATAMENTE esse título em "headline_arte".
1. NUNCA use emojis nos textos das artes (tema_visual, headline_arte, subtitulo_arte, dor_vs_solucao, destaque_selo, beneficios, slides). Use emojis APENAS no campo "legenda".
2. tema_visual: Frase curta (2 a 4 palavras) para badge no topo da arte.
3. headline_arte: De 5 a 8 palavras, inédita e com ortografia 100% perfeita em português. Deve abrir com um gancho direto que chame o comprador ideal pela dor ou pelo perfil (ex.: pergunta direta ao cliente ou resultado prático claro), evitando frases vagas ou corporativas genéricas.
4. subtitulo_arte: Frase informativa de 8 a 12 palavras explicando a proposta de valor e reforçando o benefício ou preço (${params.offerPrice || ""}).
5. dor_vs_solucao: Frase persuasiva de 10 a 14 palavras contrastando a dor do cliente com a solução prática.
6. destaque_selo: Selo em caixa alta de 3 a 6 palavras (ex: frase curta de destaque fiel ao produto ou serviço descrito acima).
7. beneficios: Array com exatamente 4 diferenciais informativos e completos de **5 a 7 palavras cada**, 100% fiéis EXCLUSIVAMENTE ao produto, serviço ou tema descrito no briefing do cliente (NUNCA invente recursos de outros segmentos como imóveis, Airbnb, calendário ou WhatsApp se o briefing não falar disso), escritos com ortografia e acentuação 100% perfeitas em português (não corte para 2 palavras genéricas e não escreva parágrafos longos de várias frases).
8. slides: Array com EXATAMENTE ${params.format === "CAROUSEL" ? params.slidesCount : 1
    } objetos, cada um contendo:
   - badge (ex: "CAPA", "PARTE 02", "OFERTA" — curto)
   - title (título curto e direto da página, máx. 7 palavras)
   - body (frase informativa e fluida de 12 a 18 palavras para ficar nítida na leitura da página)
   - highlight (detalhe ou gancho exclusivo DESTA página em 3 a 6 palavras — NUNCA repita o mesmo preço/frase em todas as páginas)${params.format === "CAROUSEL"
      ? `
   IMPORTANTE — CARROSSEL ESTILO LIVRO (LEITURA CONTÍNUA EM CAPÍTULOS):
   Escreva as ${params.slidesCount} páginas como capítulos seguidos de um livro que a pessoa vai arrastando e lendo em sequência fluida (100% sobre o tema do briefing, sem repetir benefícios nem textos entre páginas):
   * Página 1 (Capa / Abertura): Gancho forte que desperta curiosidade ou mostra o cenário principal do tema e termina convidando a virar a página (ex.: "Arraste para descobrir o que espera por você"). NÃO despeje lista de benefícios nem preço/CTA final na Página 1.
   * Páginas 2 até ${Math.max(2, params.slidesCount - 1)} (Capítulos em continuação): Cada página DEVE continuar naturalmente a leitura da página anterior (usando conectores fluidos como "Além disso...", "E não para por aí...", "Na prática...", "Outro diferencial...", "Seguindo para o próximo espaço/detalhe...") apresentando UM ambiente, etapa, serviço ou benefício inédito do briefing, diferente das páginas anteriores.
   * Última página (Página ${params.slidesCount} — Fechamento & Oferta): Conclui a história conectando tudo o que o leitor acabou de ver, apresenta a condição/preço (${params.offerPrice || "condição especial"}) e encerra com a chamada para ação ("${params.ctaDefault}").`
      : ""
    }
9. legenda: Copy persuasiva em português do Brasil com linguagem simples e direta voltada ao resultado prático para o comprador final, dividida em parágrafos curtos (destacando os 3 a 4 benefícios mais fortes sem criar muro de texto), emojis estratégicos e CTA final alinhado a "${params.ctaDefault}". PROIBIDO usar jargão técnico de bastidor ou infraestrutura (como chaves de API, protocolos, servidores, hospedagem em nuvem ou siglas de TI) quando o público for cliente final — a menos que o briefing do cliente solicite conteúdo técnico explicitamente.
10. hashtags: Entre 3 e 5 hashtags bem direcionadas ao perfil do comprador e ao nicho real, separadas por espaço (evite listas longas com 8 a 10 tags amplas ou genéricas que diluem a entrega).

Retorne EXCLUSIVAMENTE um JSON válido com as chaves:
{
  "tema_visual": string,
  "headline_arte": string,
  "subtitulo_arte": string,
  "dor_vs_solucao": string,
  "destaque_selo": string,
  "beneficios": string[],
  "slides": [{ "badge": string, "title": string, "body": string, "highlight": string }],
  "legenda": string,
  "hashtags": string
}`;
}

function normalizePayload(
  raw: Partial<GeneratedContentPayload>,
  slidesCount: number,
  fallbackBenefits: string[]
): GeneratedContentPayload {
  const slides = Array.isArray(raw.slides) ? raw.slides : [];
  while (slides.length < slidesCount) {
    const num = slides.length + 1;
    slides.push({
      badge: `SLIDE ${num}`,
      title: raw.headline_arte || "Solução Completa Para Você",
      body:
        raw.subtitulo_arte ||
        "Qualidade, agilidade e atendimento personalizado para o seu negócio.",
      highlight: raw.destaque_selo || "",
    });
  }

  return {
    tema_visual: raw.tema_visual || "Destaque Especial",
    headline_arte: raw.headline_arte || "Transforme Seus Resultados Hoje",
    subtitulo_arte: raw.subtitulo_arte || "Conheça nossa condição especial",
    dor_vs_solucao:
      raw.dor_vs_solucao ||
      "Chega de perder tempo com soluções improvisadas que não convertem.",
    destaque_selo: raw.destaque_selo || "OFERTA ESPECIAL",
    beneficios:
      Array.isArray(raw.beneficios) && raw.beneficios.length > 0
        ? raw.beneficios.slice(0, 6)
        : fallbackBenefits.slice(0, 6),
    slides: slides.slice(0, slidesCount),
    legenda: raw.legenda || "Confira essa novidade! Comente EU QUERO.",
    hashtags: raw.hashtags || "#MarketingDigital #Qualidade #Novidade",
  };
}

function extractJsonString(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1);
  }
  return text.trim();
}

interface VisionImageInline {
  base64: string;
  mimeType: string;
}

async function prepareVisionThumbnails(
  urls: string[],
  logs: string[]
): Promise<VisionImageInline[]> {
  const cleanUrls = urls
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter((u) => u.startsWith("https://"))
    .slice(0, 3);
  if (cleanUrls.length === 0) return [];

  const results = await Promise.all(
    cleanUrls.map(async (url): Promise<VisionImageInline | null> => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const rawBuf = Buffer.from(await res.arrayBuffer());
        const thumbBuf = await sharp(rawBuf)
          .rotate()
          .resize(768, 768, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 80, mozjpeg: true })
          .toBuffer();
        return {
          base64: thumbBuf.toString("base64"),
          mimeType: "image/jpeg",
        };
      } catch (err) {
        appendLog(
          logs,
          `Leitura visual (Vision): aviso ao carregar imagem (${
            err instanceof Error ? err.message : String(err)
          }).`
        );
        return null;
      }
    })
  );
  return results.filter((item): item is VisionImageInline => item !== null);
}

async function runGeminiText(
  apiKey: string,
  prompt: string,
  logs: string[],
  preferredModel?: string | null,
  visionImages?: VisionImageInline[]
): Promise<{ raw: Partial<GeneratedContentPayload>; model: string }> {
  const ai = new GoogleGenAI({ apiKey });
  const envModel = process.env.GEMINI_MODEL?.trim();
  const migratedExplicit = preferredModel
    ? normalizeLegacyTextPreference("GEMINI", preferredModel)
    : null;
  const explicit = migratedExplicit?.model?.trim();
  const candidates = Array.from(
    new Set([
      ...(explicit && explicit.startsWith("gemini-") ? [explicit] : []),
      ...(envModel ? [envModel] : []),
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
    ])
  );

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    appendLog(logs, `Multi-IA [Gemini]: Tentando modelo ${model}...`);
    let includeThinkingZero = !/lite/i.test(model);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents:
              visionImages && visionImages.length > 0
                ? [
                    {
                      role: "user",
                      parts: [
                        ...visionImages.map((img) => ({
                          inlineData: {
                            mimeType: img.mimeType,
                            data: img.base64,
                          },
                        })),
                        { text: prompt },
                      ],
                    },
                  ]
                : prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  tema_visual: { type: Type.STRING },
                  headline_arte: { type: Type.STRING },
                  subtitulo_arte: { type: Type.STRING },
                  dor_vs_solucao: { type: Type.STRING },
                  destaque_selo: { type: Type.STRING },
                  beneficios: { type: Type.ARRAY, items: { type: Type.STRING } },
                  slides: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        badge: { type: Type.STRING },
                        title: { type: Type.STRING },
                        body: { type: Type.STRING },
                        highlight: { type: Type.STRING },
                      },
                      required: ["badge", "title", "body"],
                    },
                  },
                  legenda: { type: Type.STRING },
                  hashtags: { type: Type.STRING },
                },
                required: [
                  "tema_visual",
                  "headline_arte",
                  "subtitulo_arte",
                  "dor_vs_solucao",
                  "destaque_selo",
                  "beneficios",
                  "slides",
                  "legenda",
                  "hashtags",
                ],
              },
              ...(includeThinkingZero
                ? { thinkingConfig: { thinkingBudget: 0 } }
                : {}),
              temperature: 0.9,
            },
          }),
          14_000,
          `Gemini (${model})`
        );
        if (!response.text) throw new Error("Resposta vazia do Gemini.");
        return {
          raw: JSON.parse(extractJsonString(response.text)),
          model: `GEMINI (${model})`,
        };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (includeThinkingZero && /INVALID_ARGUMENT|thinking/i.test(msg)) {
          includeThinkingZero = false;
          continue;
        }
        appendLog(logs, `Multi-IA [Gemini ${model}] falhou: ${msg}`);
        if (i < candidates.length - 1) {
          await new Promise((r) => setTimeout(r, 150));
        }
        break;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Todos os modelos Gemini falharam.");
}

async function runOpenAIText(
  apiKey: string,
  prompt: string,
  logs: string[],
  preferredModel?: string | null,
  visionImages?: VisionImageInline[]
): Promise<{ raw: Partial<GeneratedContentPayload>; model: string }> {
  const migratedExplicit = preferredModel
    ? normalizeLegacyTextPreference("OPENAI", preferredModel)
    : null;
  const explicit = migratedExplicit?.model?.trim();
  const models = Array.from(
    new Set([
      ...(explicit && /^(?:gpt-|o[1-9])/i.test(explicit) ? [explicit] : []),
      "gpt-6-luna",
      "gpt-5.4-mini",
    ])
  );
  let lastError: unknown;

  for (const model of models) {
    appendLog(logs, `Multi-IA [OpenAI]: Tentando ${model}...`);
    let useTemp = !/^(?:gpt-5|gpt-6|o[1-9])/i.test(model);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const payload: Record<string, unknown> = {
          model,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "Você responde apenas com JSON válido em português do Brasil.",
            },
            {
              role: "user",
              content:
                visionImages && visionImages.length > 0
                  ? [
                      { type: "text", text: prompt },
                      ...visionImages.map((img) => ({
                        type: "image_url",
                        image_url: {
                          url: `data:${img.mimeType};base64,${img.base64}`,
                          detail: "low",
                        },
                      })),
                    ]
                  : prompt,
            },
          ],
        };
        if (useTemp) {
          payload.temperature = 0.85;
        }

        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(22_000),
        });

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          error?: { message?: string };
        };

        if (!res.ok || !data.choices?.[0]?.message?.content) {
          const errMsg = data.error?.message || res.statusText;
          if (useTemp && /temperature/i.test(errMsg)) {
            useTemp = false;
            continue;
          }
          throw new Error(`OpenAI (${model}) falhou (HTTP ${res.status}): ${errMsg}`);
        }

        return {
          raw: JSON.parse(extractJsonString(data.choices[0].message.content)),
          model: `OPENAI (${model})`,
        };
      } catch (err) {
        lastError = err;
        appendLog(
          logs,
          `Multi-IA [OpenAI ${model}] falhou: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        break;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Todos os modelos de texto OpenAI falharam.");
}

async function runClaudeText(
  apiKey: string,
  prompt: string,
  logs: string[],
  preferredModel?: string | null,
  visionImages?: VisionImageInline[]
): Promise<{ raw: Partial<GeneratedContentPayload>; model: string }> {
  const migratedExplicit = preferredModel
    ? normalizeLegacyTextPreference("CLAUDE", preferredModel)
    : null;
  const explicit = migratedExplicit?.model?.trim();
  const models = Array.from(
    new Set([
      ...(explicit && explicit.startsWith("claude-") ? [explicit] : []),
      "claude-haiku-5-5",
      "claude-sonnet-5-5",
    ])
  );
  let lastErr: unknown;

  for (const model of models) {
    appendLog(logs, `Multi-IA [Claude]: Tentando ${model}...`);
    let useTemp = true;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_tokens: 2048,
            ...(useTemp ? { temperature: 0.85 } : {}),
            messages: [
              {
                role: "user",
                content:
                  visionImages && visionImages.length > 0
                    ? [
                        ...visionImages.map((img) => ({
                          type: "image",
                          source: {
                            type: "base64",
                            media_type: img.mimeType,
                            data: img.base64,
                          },
                        })),
                        { type: "text", text: prompt },
                      ]
                    : prompt,
              },
            ],
          }),
          signal: AbortSignal.timeout(22_000),
        });

        const data = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
          error?: { message?: string };
        };

        const textBlock = data.content?.find((c) => c.type === "text")?.text;
        if (!res.ok || !textBlock) {
          const rawErr = data.error?.message || res.statusText;
          if (useTemp && /temperature/i.test(rawErr)) {
            useTemp = false;
            continue;
          }
          if (/not scoped to a workspace|anthropic-workspace-id/i.test(rawErr)) {
            lastErr = new Error(
              "Claude: chave da Anthropic sem Workspace vinculado. Gere uma chave com escopo de Workspace ou remova a chave na aba Integrações."
            );
            appendLog(logs, `Multi-IA [Claude ${model}] falhou: ${lastErr instanceof Error ? lastErr.message : rawErr}`);
            break;
          }
          const err = new Error(`Claude HTTP ${res.status}: ${rawErr}`);
          lastErr = err;
          appendLog(logs, `Multi-IA [Claude ${model}] falhou: ${err.message}`);
          if (
            res.status === 401 ||
            res.status === 403 ||
            /credit|balance|billing|authentication|invalid x-api-key/i.test(rawErr)
          ) {
            break;
          }
          break;
        }

        return {
          raw: JSON.parse(extractJsonString(textBlock)),
          model: `CLAUDE (${model})`,
        };
      } catch (err) {
        lastErr = err;
        appendLog(
          logs,
          `Multi-IA [Claude ${model}] falhou: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
        break;
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error("Modelos Anthropic Claude falharam.");
}

export async function generateContentWithMultiAI(params: {
  companyName: string;
  topicTitle: string;
  promptInstructions: string;
  offerPrice?: string | null;
  benefits: string[];
  format: PostFormat;
  slidesCount: number;
  ctaDefault: string;
  previousHeadlines: string[];
  preferredProvider: AIProvider;
  preferredModel?: string | null;
  keys: {
    gemini?: string | null;
    openai?: string | null;
    anthropic?: string | null;
  };
  visionImageUrls?: string[];
  logs: string[];
}): Promise<{ content: GeneratedContentPayload; providerUsed: string }> {
  let prompt = buildCopywritingPrompt({
    companyName: params.companyName,
    topicTitle: params.topicTitle,
    promptInstructions: params.promptInstructions,
    offerPrice: params.offerPrice,
    benefits: params.benefits,
    format: params.format,
    slidesCount: params.slidesCount,
    ctaDefault: params.ctaDefault,
    previousHeadlines: params.previousHeadlines,
  });

  const visionImages =
    params.visionImageUrls && params.visionImageUrls.length > 0
      ? await prepareVisionThumbnails(params.visionImageUrls, params.logs)
      : [];
  if (visionImages.length > 0) {
    prompt += `\n\nLEITURA VISUAL DA ARTE PRONTA ANEXADA: Analise atentamente a(s) imagem(ns) anexada(s) acima (produto, textos/ofertas visíveis, cores e contexto) e escreva a legenda, título e hashtags 100% alinhados com o que realmente aparece nesta imagem específica.`;
    appendLog(
      params.logs,
      `Leitura visual (Vision) ativada: ${visionImages.length} imagem(ns) enviada(s) para a IA de texto.`
    );
  }

  const order: AIProvider[] = Array.from(
    new Set([params.preferredProvider, "GEMINI", "OPENAI", "CLAUDE"] as AIProvider[])
  );

  const available = order.filter((p) => {
    if (p === "GEMINI") return Boolean(params.keys.gemini?.trim());
    if (p === "OPENAI") return Boolean(params.keys.openai?.trim());
    if (p === "CLAUDE") return Boolean(params.keys.anthropic?.trim());
    return false;
  });

  if (available.length === 0) {
    throw new Error(
      "Nenhuma chave de IA (Gemini, OpenAI ou Claude) configurada nas Integrações desta empresa."
    );
  }

  const providerErrors: string[] = [];
  for (const provider of available) {
    try {
      let res: { raw: Partial<GeneratedContentPayload>; model: string };
      const targetModel =
        provider === params.preferredProvider ? params.preferredModel : null;
      if (provider === "GEMINI") {
        res = await runGeminiText(
          params.keys.gemini!,
          prompt,
          params.logs,
          targetModel,
          visionImages
        );
      } else if (provider === "OPENAI") {
        res = await runOpenAIText(
          params.keys.openai!,
          prompt,
          params.logs,
          targetModel,
          visionImages
        );
      } else {
        res = await runClaudeText(
          params.keys.anthropic!,
          prompt,
          params.logs,
          targetModel,
          visionImages
        );
      }

      const normalized = normalizePayload(
        res.raw,
        params.format === "CAROUSEL" ? params.slidesCount : 1,
        params.benefits
      );
      appendLog(
        params.logs,
        `Passo A concluído via ${res.model}: "${normalized.headline_arte}".`
      );
      return { content: normalized, providerUsed: res.model };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      providerErrors.push(`${provider}: ${msg}`);
    }
  }

  throw new Error(
    providerErrors.length > 0
      ? `Falha nas IAs de texto: ${providerErrors.join(" | ")}`
      : "Falha em todos os provedores de IA disponíveis."
  );
}

/**
 * Classifica automaticamente fotos sem etiqueta usando visão multimodal em baixa resolução,
 * de forma 100% genérica para qualquer segmento, para casar cada página do carrossel com sua foto.
 */
export async function autoTagUntaggedTopicPhotos(params: {
  photos: Array<{ id: string; url: string; label?: string | null }>;
  keys: { gemini?: string | null; openai?: string | null };
  logs: string[];
}): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const untagged = params.photos
    .filter((p) => !p.label?.trim() && p.url?.trim())
    .slice(0, 16);
  if (untagged.length === 0) return result;

  const geminiKey = params.keys.gemini?.trim();
  const openaiKey = params.keys.openai?.trim();
  if (!geminiKey && !openaiKey) return result;

  const prepared = (
    await Promise.all(
      untagged.map(async (photo, idx) => {
        try {
          const res = await fetch(photo.url, { signal: AbortSignal.timeout(5000) });
          if (!res.ok) return null;
          const rawBuf = Buffer.from(await res.arrayBuffer());
          const thumbBuf = await sharp(rawBuf)
            .rotate()
            .resize(256, 256, { fit: "inside", withoutEnlargement: true })
            .jpeg({ quality: 70 })
            .toBuffer();
          return {
            id: photo.id,
            index: idx,
            base64: thumbBuf.toString("base64"),
          };
        } catch {
          return null;
        }
      })
    )
  ).filter((item): item is NonNullable<typeof item> => item !== null);

  if (prepared.length === 0) return result;

  const instruction = `Analise cada imagem numerada de 0 a ${prepared.length - 1}. Para cada imagem, retorne uma etiqueta curta e objetiva (2 a 5 palavras em português do Brasil) descrevendo o elemento principal visível (ex: fachada externa, área com piscina, churrasqueira gourmet, salão com mesas, quarto com cama, produto principal, prato servido, atendimento ao cliente). Responda EXCLUSIVAMENTE em JSON válido: {"items":[{"index":0,"label":"..."}]}`;

  const parseTagResponse = (rawText: string) => {
    const parsed = JSON.parse(extractJsonString(rawText)) as {
      items?: Array<{ index?: number; label?: string }>;
    };
    for (const item of parsed.items || []) {
      const idx = Number(item.index);
      const label = typeof item.label === "string" ? item.label.trim().slice(0, 48) : "";
      const matched = prepared[idx];
      if (matched && label) {
        result.set(matched.id, label);
      }
    }
  };

  if (geminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const parts: Array<
        { inlineData: { mimeType: string; data: string } } | { text: string }
      > = [{ text: instruction }];
      prepared.forEach((p, idx) => {
        parts.push({ text: `Imagem ${idx}:` });
        parts.push({ inlineData: { mimeType: "image/jpeg", data: p.base64 } });
      });
      const response = await withTimeout(
        ai.models.generateContent({
          model: "gemini-3.8-flash",
          contents: [{ role: "user", parts }],
          config: {
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
            temperature: 0.2,
          },
        }),
        12_000,
        "AutoTag Gemini"
      );
      if (response.text) {
        parseTagResponse(response.text);
        if (result.size > 0) {
          appendLog(
            params.logs,
            `Auto-etiquetagem visual identificou ${result.size} foto(s) do assunto para combinar com as páginas.`
          );
          return result;
        }
      }
    } catch {
      // fallback para OpenAI se disponível
    }
  }

  if (openaiKey) {
    try {
      const contentParts: Array<
        | { type: "text"; text: string }
        | { type: "image_url"; image_url: { url: string; detail: "low" } }
      > = [{ type: "text", text: instruction }];
      prepared.forEach((p, idx) => {
        contentParts.push({ type: "text", text: `Imagem ${idx}:` });
        contentParts.push({
          type: "image_url",
          image_url: {
            url: `data:image/jpeg;base64,${p.base64}`,
            detail: "low",
          },
        });
      });
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-5.4-mini",
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: contentParts }],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content;
      if (res.ok && text) {
        parseTagResponse(text);
        if (result.size > 0) {
          appendLog(
            params.logs,
            `Auto-etiquetagem visual identificou ${result.size} foto(s) do assunto para combinar com as páginas.`
          );
        }
      }
    } catch {
      // segue sem bloquear o pipeline
    }
  }

  return result;
}

export async function enhanceProductPhotoWithAI(params: {
  companyId: string;
  originalPhotoUrl: string;
  aiPhotoMode: AIPhotoMode;
  aiPhotoPrompt?: string | null;
  preferredImageAI: ImageAIProvider;
  preferredImageModel?: string | null;
  allowFallback?: boolean;
  keys: { gemini?: string | null; openai?: string | null };
  r2Config?: R2StorageConfig;
  logs: string[];
}): Promise<string | null> {
  if (
    params.aiPhotoMode !== "ENHANCE" ||
    !params.aiPhotoPrompt?.trim() ||
    params.aiPhotoPrompt
      .toLowerCase()
      .includes("usar foto original apenas")
  ) {
    return null;
  }

  try {
    const imgRes = await fetch(params.originalPhotoUrl, {
      signal: AbortSignal.timeout(8000),
    });
    if (!imgRes.ok) {
      appendLog(
        params.logs,
        "Ambientação IA: não foi possível baixar a foto original, mantendo original."
      );
      return null;
    }
    const mimeType = imgRes.headers.get("content-type") || "image/png";
    const originalBuffer = Buffer.from(await imgRes.arrayBuffer());

    const editInstruction = `${params.aiPhotoPrompt.trim()}. Preserve fielmente o produto original, suas cores, formato e detalhes, gerando fotografia publicitária nítida e iluminada em alta qualidade.`;

    const allowFallback = params.allowFallback ?? true;
    const preferOpenAi =
      params.preferredImageAI === "OPENAI" ||
      params.preferredImageAI === "OPENAI_MINI";
    const photoOrder: Array<"OPENAI" | "GEMINI"> = preferOpenAi
      ? allowFallback
        ? ["OPENAI", "GEMINI"]
        : ["OPENAI"]
      : allowFallback
        ? ["GEMINI", "OPENAI"]
        : ["GEMINI"];

    for (const stepProvider of photoOrder) {
      if (stepProvider === "OPENAI" && params.keys.openai) {
        const migratedExplicit = params.preferredImageModel
          ? normalizeLegacyImagePreference("OPENAI", params.preferredImageModel)
          : null;
        const explicitOpenAiModel =
          migratedExplicit && /(?:chatgpt-image|gpt-image)/i.test(migratedExplicit.model)
            ? migratedExplicit.model
            : null;
        const openAiModels = Array.from(
          new Set([
            ...(explicitOpenAiModel ? [explicitOpenAiModel] : []),
            ...(params.preferredImageAI === "OPENAI_MINI"
              ? ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]
              : ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]),
          ])
        );
        for (const openAiModel of openAiModels) {
          try {
            appendLog(
              params.logs,
              `Ambientação IA: gerando cenário do produto via OpenAI (${openAiModel})...`
            );
            const form = new FormData();
            form.append("model", openAiModel);
            form.append("prompt", editInstruction);
            form.append("size", "1024x1024");
            form.append(
              "image",
              new Blob([originalBuffer], { type: mimeType }),
              "product.png"
            );

            const res = await fetch("https://api.openai.com/v1/images/edits", {
              method: "POST",
              headers: { Authorization: `Bearer ${params.keys.openai}` },
              body: form,
              signal: AbortSignal.timeout(45_000),
            });

            const data = (await res.json()) as {
              data?: Array<{ b64_json?: string; url?: string }>;
              error?: { message?: string };
            };

            const item = data.data?.[0];
            let outBuf: Buffer | null = null;
            if (res.ok && item?.b64_json) {
              outBuf = Buffer.from(item.b64_json, "base64");
            } else if (res.ok && item?.url) {
              const fetched = await fetch(item.url, {
                signal: AbortSignal.timeout(15_000),
              });
              if (fetched.ok) outBuf = Buffer.from(await fetched.arrayBuffer());
            }

            if (outBuf) {
              const encoded = await encodeCreativeJpegBuffer(outBuf);
              const uploaded = await uploadBufferToR2(
                encoded.buffer,
                `companies/${params.companyId}/enhanced/${Date.now()}.${encoded.ext}`,
                encoded.mime,
                params.r2Config
              );
              appendLog(
                params.logs,
                `Ambientação IA (OpenAI ${openAiModel}) concluída: ${uploaded}`
              );
              return uploaded;
            }

            appendLog(
              params.logs,
              `Ambientação IA (OpenAI ${openAiModel}) ignorada (${data.error?.message || res.statusText
              }).`
            );
          } catch (err) {
            appendLog(
              params.logs,
              `Ambientação IA (OpenAI ${openAiModel}) erro: ${err instanceof Error ? err.message : String(err)
              }`
            );
          }
        }
      }

      if (stepProvider === "GEMINI" && params.keys.gemini) {
        const explicitGeminiEdit =
          params.preferredImageModel &&
          params.preferredImageModel.startsWith("gemini-")
            ? params.preferredImageModel
            : null;
        const geminiEditModels = Array.from(
          new Set([
            ...(explicitGeminiEdit ? [explicitGeminiEdit] : []),
            "gemini-3.1-flash-image",
            "gemini-3-pro-image",
            "gemini-2.5-flash-image",
          ])
        );
        for (const editModel of geminiEditModels) {
          try {
            appendLog(
              params.logs,
              `Ambientação IA: tentando edição da foto via ${editModel}...`
            );
            const ai = new GoogleGenAI({ apiKey: params.keys.gemini });
            const res = await withTimeout(
              ai.models.generateContent({
                model: editModel,
                contents: [
                  {
                    role: "user",
                    parts: [
                      {
                        inlineData: {
                          mimeType,
                          data: originalBuffer.toString("base64"),
                        },
                      },
                      { text: editInstruction },
                    ],
                  },
                ],
                config: { responseModalities: ["IMAGE", "TEXT"] },
              }),
              25_000,
              `Gemini Image (${editModel})`
            );

            const parts = res.candidates?.[0]?.content?.parts || [];
            const imgPart = parts.find((p) => p.inlineData?.data);
            if (imgPart?.inlineData?.data) {
              const outBuf = Buffer.from(imgPart.inlineData.data, "base64");
              const encoded = await encodeCreativeJpegBuffer(outBuf);
              const uploaded = await uploadBufferToR2(
                encoded.buffer,
                `companies/${params.companyId}/enhanced/${Date.now()}.${encoded.ext}`,
                encoded.mime,
                params.r2Config
              );
              appendLog(
                params.logs,
                `Ambientação IA (${editModel}) concluída: ${uploaded}`
              );
              return uploaded;
            }
          } catch (err) {
            appendLog(
              params.logs,
              `Ambientação IA (${editModel}) sem cota ou indisponível: ${err instanceof Error ? err.message.slice(0, 140) : String(err)
              }`
            );
          }
        }
      }
    }
  } catch (err) {
    appendLog(
      params.logs,
      `Ambientação IA fallback para foto original: ${err instanceof Error ? err.message : String(err)
      }`
    );
  }

  return null;
}

export class AICreditError extends Error {
  failedProvider: "GEMINI" | "OPENAI";
  alternativeProvider: "GEMINI" | "OPENAI" | null;
  constructor(
    message: string,
    failedProvider: "GEMINI" | "OPENAI",
    alternativeProvider: "GEMINI" | "OPENAI" | null
  ) {
    super(message);
    this.name = "AICreditError";
    this.failedProvider = failedProvider;
    this.alternativeProvider = alternativeProvider;
  }
}

function isCreditOrQuotaError(msg: string): boolean {
  return /429|quota|insufficient_quota|credit_balance|billing|RESOURCE_EXHAUSTED|limit:\s*0|exceeded/i.test(
    msg
  );
}

export async function applyBrandLogoToImageBuffer(
  imageBuf: Buffer,
  brandLogoLightUrl?: string | null,
  brandLogoDarkUrl?: string | null
): Promise<Buffer> {
  const lightUrl = brandLogoLightUrl?.trim() || null;
  const darkUrl = brandLogoDarkUrl?.trim() || null;
  if (!lightUrl && !darkUrl) return imageBuf;

  try {
    const baseImage = sharp(imageBuf);
    const baseMeta = await baseImage.metadata();
    const canvasW = baseMeta.width || 1024;
    const canvasH = baseMeta.height || 1024;
    const isVertical = canvasH / canvasW >= 1.35;

    const maxLogoW = Math.max(120, Math.round(canvasW * 0.21));
    const maxLogoH = Math.max(48, Math.round(canvasW * 0.085));
    const marginX = Math.max(28, Math.round(canvasW * 0.042));
    const marginBottom = isVertical
      ? Math.max(80, Math.round(canvasH * 0.085))
      : Math.max(28, Math.round(canvasH * 0.04));

    // Mede a luminosidade real da região do canto inferior esquerdo da arte
    let isDarkBackground = false;
    try {
      const sampleLeft = Math.min(marginX, canvasW - 20);
      const sampleTop = Math.max(0, canvasH - maxLogoH - marginBottom);
      const sampleW = Math.min(maxLogoW, canvasW - sampleLeft);
      const sampleH = Math.min(maxLogoH, canvasH - sampleTop);
      const regionStats = await sharp(imageBuf)
        .extract({
          left: sampleLeft,
          top: sampleTop,
          width: Math.max(10, sampleW),
          height: Math.max(10, sampleH),
        })
        .stats();
      const rMean = regionStats.channels[0]?.mean ?? 200;
      const gMean = regionStats.channels[1]?.mean ?? 200;
      const bMean = regionStats.channels[2]?.mean ?? 200;
      const luminance = 0.299 * rMean + 0.587 * gMean + 0.114 * bMean;
      isDarkBackground = luminance < 135;
    } catch {
      isDarkBackground = false;
    }

    // Escolhe a logo ideal para o fundo detectado (Fundo Escuro -> darkUrl; Fundo Claro -> lightUrl)
    const chosenUrl = isDarkBackground
      ? darkUrl || lightUrl
      : lightUrl || darkUrl;
    if (!chosenUrl) return imageBuf;

    // Se o fundo da arte é escuro mas o cliente só enviou a logo de fundo claro (ou vice-versa), aplica uma pílula suave de contraste
    const needsContrastPill =
      (isDarkBackground && !darkUrl && Boolean(lightUrl)) ||
      (!isDarkBackground && !lightUrl && Boolean(darkUrl));

    const logoRes = await fetch(chosenUrl, {
      signal: AbortSignal.timeout(8000),
    });
    if (!logoRes.ok) return imageBuf;
    const rawLogoBuf = Buffer.from(await logoRes.arrayBuffer());

    let trimmedLogoBuf = rawLogoBuf;
    try {
      trimmedLogoBuf = await sharp(rawLogoBuf).trim().png().toBuffer();
    } catch {
      trimmedLogoBuf = rawLogoBuf;
    }

    const resizedLogoBuf = await sharp(trimmedLogoBuf)
      .resize({
        width: maxLogoW,
        height: maxLogoH,
        fit: "inside",
        withoutEnlargement: false,
      })
      .png()
      .toBuffer();

    const logoMeta = await sharp(resizedLogoBuf).metadata();
    const lw = logoMeta.width || maxLogoW;
    const lh = logoMeta.height || maxLogoH;

    const left = Math.min(marginX, Math.max(0, canvasW - lw));
    const top = Math.min(
      Math.max(marginX, canvasH - lh - marginBottom),
      Math.max(0, canvasH - lh)
    );

    const layers: Array<{ input: Buffer; left: number; top: number }> = [];

    if (needsContrastPill) {
      const padX = 14;
      const padY = 10;
      const pillW = Math.min(canvasW, lw + padX * 2);
      const pillH = Math.min(canvasH, lh + padY * 2);
      const pillFill = isDarkBackground
        ? "rgba(255,255,255,0.92)"
        : "rgba(15,23,42,0.88)";
      const pillSvg = Buffer.from(
        `<svg width="${pillW}" height="${pillH}" xmlns="http://www.w3.org/2000/svg">
          <rect width="${pillW}" height="${pillH}" rx="14" ry="14" fill="${pillFill}" />
        </svg>`
      );
      layers.push({
        input: pillSvg,
        left: Math.max(0, left - padX),
        top: Math.max(0, top - padY),
      });
    }

    layers.push({
      input: resizedLogoBuf,
      left,
      top,
    });

    return await sharp(imageBuf).composite(layers).png().toBuffer();
  } catch {
    return imageBuf;
  }
}

export const MAX_ORIGINAL_PHOTO_UPLOAD_BYTES = MAX_PHOTO_UPLOAD_BYTES; // 10 MB

function isHeicOrHeifBuffer(buf: Buffer, rawMime?: string | null): boolean {
  const mime = (rawMime || "").toLowerCase();
  if (mime.includes("heic") || mime.includes("heif")) return true;
  if (buf.byteLength < 12) return false;
  if (buf.toString("ascii", 4, 8) !== "ftyp") return false;
  const brand = buf.toString("ascii", 8, 12).toLowerCase();
  return (
    brand === "heic" ||
    brand === "heix" ||
    brand === "hevc" ||
    brand === "hevx" ||
    brand === "mif1" ||
    brand === "msf1" ||
    brand === "heif"
  );
}

async function decodeHeicBufferToJpeg(
  buf: Buffer,
  rawMime?: string | null
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!isHeicOrHeifBuffer(buf, rawMime)) {
    return { buffer: buf, mimeType: rawMime || "image/jpeg" };
  }
  const mod = await import("heic-convert");
  const convertFn =
    typeof mod.default === "function"
      ? mod.default
      : (mod as unknown as (opts: {
          buffer: Buffer;
          format: "JPEG" | "PNG";
          quality?: number;
        }) => Promise<ArrayBuffer>);
  const jpegArrayBuffer = await convertFn({
    buffer: buf,
    format: "JPEG",
    quality: 0.92,
  });
  return { buffer: Buffer.from(jpegArrayBuffer), mimeType: "image/jpeg" };
}

export async function optimizeOriginalPhotoForR2(
  rawBuf: Buffer,
  rawMime?: string | null
): Promise<{ buffer: Buffer; ext: "jpg" | "png"; contentType: string }> {
  if (rawBuf.byteLength > MAX_ORIGINAL_PHOTO_UPLOAD_BYTES) {
    throw new Error(
      "Imagem muito grande: limite máximo de 10 MB por foto antes da compressão."
    );
  }
  const decoded = await decodeHeicBufferToJpeg(rawBuf, rawMime);
  const workingBuf = decoded.buffer;
  const safeMime = (decoded.mimeType || "image/jpeg").toLowerCase();

  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(workingBuf).rotate().metadata();
  } catch (err) {
    if (isHeicOrHeifBuffer(rawBuf, rawMime)) {
      throw new Error(
        `Não foi possível converter a foto HEIC/HEIF: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    throw new Error(
      "Não foi possível processar a imagem enviada. Verifique se é um arquivo JPG, PNG, WebP ou HEIC válido."
    );
  }

  const dimError = validatePhotoDimensions(meta.width, meta.height);
  if (dimError) {
    throw new Error(dimError);
  }

  const resized = sharp(workingBuf).rotate().resize(
    MAX_PHOTO_STORAGE_SIDE_PX,
    MAX_PHOTO_STORAGE_SIDE_PX,
    {
      fit: "inside",
      withoutEnlargement: true,
    }
  );
  const jpgBuf = await resized
    .flatten({ background: "#FFFFFF" })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
  return { buffer: jpgBuf, ext: "jpg", contentType: "image/jpeg" };
}

export async function encodeCreativeJpegBuffer(
  imageBuf: Buffer
): Promise<{ buffer: Buffer; ext: string; mime: string }> {
  try {
    const jpegBuf = await sharp(imageBuf)
      .flatten({ background: "#0F172A" })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    return { buffer: jpegBuf, ext: "jpg", mime: "image/jpeg" };
  } catch {
    return { buffer: imageBuf, ext: "png", mime: "image/png" };
  }
}

export interface ReferencePhotoInput {
  url: string;
  role?: TopicPhotoRole | string | null;
  label?: string | null;
}

function getReferenceRoleLabelPt(role?: string | null): string {
  switch (role) {
    case "PRODUCT":
      return "Produto Principal";
    case "BACKGROUND":
      return "Fundo / Cenário";
    case "MODEL":
      return "Pessoa / Modelo";
    default:
      return "Referência Visual";
  }
}

async function normalizeReferenceBuffer(
  rawBuf: Buffer,
  rawMime: string
): Promise<{
  buffer: Buffer;
  mimeType: string;
  width?: number;
  height?: number;
} | null> {
  let workingBuf = rawBuf;
  const safeMime = rawMime.split(";")[0].trim().toLowerCase();
  if (safeMime.includes("text/html") || safeMime.includes("application/json")) {
    return null;
  }
  if (isHeicOrHeifBuffer(rawBuf, safeMime)) {
    try {
      const converted = await decodeHeicBufferToJpeg(rawBuf, safeMime);
      workingBuf = converted.buffer;
    } catch {
      return null;
    }
  }
  try {
    const meta = await sharp(workingBuf).metadata();
    if (!meta.width || !meta.height) {
      return null;
    }
    const needsResize =
      meta.width > 1280 ||
      meta.height > 1280 ||
      workingBuf.byteLength > 1_200_000 ||
      (meta.format !== "jpeg" && meta.format !== "png" && meta.format !== "webp");
    if (!needsResize && (meta.format === "jpeg" || meta.format === "png" || meta.format === "webp")) {
      const mimeType =
        meta.format === "png"
          ? "image/png"
          : meta.format === "webp"
            ? "image/webp"
            : "image/jpeg";
      return {
        buffer: workingBuf,
        mimeType,
        width: meta.width,
        height: meta.height,
      };
    }
    const out = await sharp(workingBuf)
      .rotate()
      .resize(1280, 1280, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: out.data,
      mimeType: "image/jpeg",
      width: out.info.width,
      height: out.info.height,
    };
  } catch {
    return null;
  }
}

export async function generateFullCreativeWithAI(params: {
  companyId: string;
  promptText: string;
  aspectRatio: AspectRatio;
  preferredImageAI: ImageAIProvider;
  preferredImageModel?: string | null;
  allowFallback?: boolean;
  referencePhotoUrl?: string | null;
  referencePhotos?: ReferencePhotoInput[];
  brandLogoUrl?: string | null;
  brandLogoDarkUrl?: string | null;
  keys: { gemini?: string | null; openai?: string | null };
  r2Config?: R2StorageConfig;
  maxWaitMs?: number;
  isCarouselSlide?: boolean;
  logs: string[];
}): Promise<string | null> {
  const baseCleanedPrompt = cleanCreativePrompt(params.promptText);
  if (!baseCleanedPrompt) return null;

  const startedAt = Date.now();
  const budgetMs = Math.max(
    25_000,
    Math.min(90_000, params.maxWaitMs ?? 75_000)
  );

  const hasOfficialLogo = Boolean(
    params.brandLogoUrl?.trim() || params.brandLogoDarkUrl?.trim()
  );
  const suppressTextOnArt =
    /\b(?:sem\s+(?:textos?|escrita|palavras)|NÃO escreva nenhum texto)\b/i.test(
      baseCleanedPrompt
    );
  const fullBleedAndOrthoRule = suppressTextOnArt
    ? `Fundo e enquadramento 100% full-bleed de ponta a ponta — PROIBIDO faixa branca, borda externa, textos, títulos, selos ou marcas d'água na imagem.`
    : `Fundo e enquadramento 100% full-bleed de ponta a ponta — sem faixa branca ou borda externa acidental. Se o prompt solicitar textos, renderize com ortografia e acentuação perfeitas em português do Brasil (ç, ã, á, é, ó).`;
  const cleanedPrompt = suppressTextOnArt
    ? `${baseCleanedPrompt}\n\n${fullBleedAndOrthoRule}`
    : `${baseCleanedPrompt}\n\n${fullBleedAndOrthoRule}`;

  const dedupedRefs: ReferencePhotoInput[] = [];
  const seenUrls = new Set<string>();
  const addRefCandidate = (item?: ReferencePhotoInput | null) => {
    const cleanUrl = item?.url?.trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    dedupedRefs.push({
      url: cleanUrl,
      role: item?.role || null,
      label: item?.label?.trim() || null,
    });
  };
  for (const r of params.referencePhotos || []) addRefCandidate(r);
  if (params.referencePhotoUrl?.trim()) {
    addRefCandidate({ url: params.referencePhotoUrl.trim(), role: "REFERENCE" });
  }
  const normalizedPref: "GEMINI" | "OPENAI" =
    params.preferredImageAI === "OPENAI" ||
      params.preferredImageAI === "OPENAI_MINI"
      ? "OPENAI"
      : "GEMINI";
  const cappedRefs = dedupedRefs.slice(0, 6);

  const failedRefNotes: string[] = [];
  const loadedRefs = (
    await Promise.all(
      cappedRefs.map(async (refItem, idx) => {
        try {
          const refRes = await fetch(refItem.url, {
            signal: AbortSignal.timeout(8000),
          });
          if (!refRes.ok) {
            failedRefNotes.push(`#${idx + 1} (HTTP ${refRes.status})`);
            return null;
          }
          const rawMime = refRes.headers.get("content-type") || "image/png";
          const rawBuf = Buffer.from(await refRes.arrayBuffer());
          const normalized = await normalizeReferenceBuffer(rawBuf, rawMime);
          if (!normalized) {
            failedRefNotes.push(`#${idx + 1} (imagem inválida: ${rawMime})`);
            return null;
          }
          return {
            ...refItem,
            buffer: normalized.buffer,
            mimeType: normalized.mimeType,
            width: normalized.width,
            height: normalized.height,
          };
        } catch (err) {
          failedRefNotes.push(
            `#${idx + 1} (${err instanceof Error ? err.message : "timeout"})`
          );
          return null;
        }
      })
    )
  ).filter((item): item is NonNullable<typeof item> => item !== null);

  if (failedRefNotes.length > 0) {
    appendLog(
      params.logs,
      `Aviso: ${failedRefNotes.length} foto(s) de referência falharam ao baixar: ${failedRefNotes.join(", ")}.`
    );
  }

  if (loadedRefs.length > 0) {
    const dimsSummary = loadedRefs
      .map((r, i) => `#${i + 1}${r.width && r.height ? `(${r.width}x${r.height})` : ""}`)
      .join(", ");
    appendLog(
      params.logs,
      `Criativo IA: ${loadedRefs.length} imagem(ns) de referência carregada(s) [${dimsSummary}].`
    );
  }

  const needsAiImageLabel =
    loadedRefs.length === 0 && !/Imagem gerada por IA/i.test(cleanedPrompt);
  const aiImageLabelRule = needsAiImageLabel
    ? `\nREGRA VISUAL (SEM FOTO ANEXADA): Como não há fotos anexadas, adicione a frase "Imagem gerada por IA" bem pequena e discreta exatamente no centro inferior do criativo (fonte minimalista e legível, com contraste suave).`
    : "";
  const effectivePrompt = `${cleanedPrompt}${aiImageLabelRule}`;

  const refMapPrompt =
    loadedRefs.length === 1
      ? loadedRefs[0].label || (loadedRefs[0].role && loadedRefs[0].role !== "REFERENCE")
        ? `\nIMAGEM DE REFERÊNCIA ANEXADA (${getReferenceRoleLabelPt(loadedRefs[0].role)}${
            loadedRefs[0].label ? ` — ${loadedRefs[0].label}` : ""
          }): preserve e utilize esta referência fielmente conforme o prompt.`
        : ""
      : loadedRefs.length > 1
        ? `\nVOCÊ RECEBEU ${loadedRefs.length} IMAGENS DE REFERÊNCIA NUMERADAS DE 1 A ${loadedRefs.length} COMO BANCO DE OPÇÕES — você NÃO precisa colocar todas na mesma arte: escolha livremente 1, 2, 3 ou quantas fotos combinarem melhor com o layout e tema deste criativo, mantendo fidelidade fiel aos ambientes/produtos reais das fotos escolhidas:\n${loadedRefs
            .map(
              (r, idx) =>
                `- Imagem ${idx + 1} (${getReferenceRoleLabelPt(r.role)})${
                  r.label ? `: "${r.label}"` : ""
                }`
            )
            .join("\n")}`
        : "";

  const otherProvider: "GEMINI" | "OPENAI" =
    normalizedPref === "OPENAI" ? "GEMINI" : "OPENAI";
  const hasPrimaryKey =
    normalizedPref === "OPENAI"
      ? Boolean(params.keys.openai?.trim())
      : Boolean(params.keys.gemini?.trim());
  const hasOtherKey =
    otherProvider === "OPENAI"
      ? Boolean(params.keys.openai?.trim())
      : Boolean(params.keys.gemini?.trim());
  const order: Array<"GEMINI" | "OPENAI"> =
    !hasPrimaryKey && hasOtherKey
      ? [otherProvider]
      : params.allowFallback
        ? [normalizedPref, otherProvider]
        : [normalizedPref];

  let creditErrorDetected: { provider: "GEMINI" | "OPENAI"; detail: string } | null =
    null;

  for (const provider of order) {
    if (provider === "OPENAI" && !params.keys.openai?.trim()) {
      appendLog(params.logs, "Criativo IA: chave OpenAI não configurada nesta empresa.");
    }
    if (provider === "GEMINI" && !params.keys.gemini?.trim()) {
      appendLog(params.logs, "Criativo IA: chave Gemini não configurada nesta empresa.");
    }
    if (provider === "OPENAI" && params.keys.openai?.trim()) {
      const openAiKey = params.keys.openai.trim();
      const gptSize = params.aspectRatio === "1:1" ? "1024x1024" : "1024x1536";
      const migratedExplicit = params.preferredImageModel
        ? normalizeLegacyImagePreference("OPENAI", params.preferredImageModel)
        : null;
      const explicitOpenAiModel =
        migratedExplicit &&
        /(?:chatgpt-image|gpt-image)/i.test(migratedExplicit.model)
          ? migratedExplicit.model
          : null;
      const baseOpenAiModels =
        params.preferredImageAI === "OPENAI"
          ? ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]
          : ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
      const openAiModels = Array.from(
        new Set([
          ...(explicitOpenAiModel ? [explicitOpenAiModel] : []),
          ...baseOpenAiModels,
        ])
      );

      const extractOpenAiBuffer = async (data: {
        data?: Array<{ b64_json?: string; url?: string }>;
      }): Promise<Buffer | null> => {
        const first = data.data?.[0];
        if (first?.b64_json) return Buffer.from(first.b64_json, "base64");
        if (first?.url) {
          const r = await fetch(first.url, { signal: AbortSignal.timeout(15_000) });
          if (r.ok) return Buffer.from(await r.arrayBuffer());
        }
        return null;
      };

      const clampOpenAiPrompt = (rawPrompt: string): string => {
        const limit = 24_000;
        if (rawPrompt.length <= limit) return rawPrompt;
        const suffix = refMapPrompt ? `\n${refMapPrompt}` : "";
        const available = Math.max(400, limit - suffix.length - 10);
        return `${rawPrompt.slice(0, available).trim()}${suffix}`.slice(0, limit);
      };

      for (const openAiModel of openAiModels) {
        const remaining = budgetMs - (Date.now() - startedAt);
        if (remaining < 6_000) break;
        try {
          let res: Response;
          if (loadedRefs.length > 0) {
            const openAiRefs = loadedRefs.slice(0, 6);
            const rawOpenAiEditPrompt = refMapPrompt
              ? `${effectivePrompt}\n${refMapPrompt}`
              : effectivePrompt;
            const openAiEditPrompt = clampOpenAiPrompt(rawOpenAiEditPrompt);
            const buildEditForm = (refsToSend: typeof loadedRefs, useArrayField: boolean) => {
              const form = new FormData();
              form.append("model", openAiModel);
              form.append("prompt", openAiEditPrompt);
              form.append("size", gptSize);
              refsToSend.forEach((refItem, idx) => {
                const fieldName = useArrayField ? "image[]" : "image";
                const ext = refItem.mimeType.includes("jpeg") ? "jpg" : "png";
                form.append(
                  fieldName,
                  new Blob([new Uint8Array(refItem.buffer)], {
                    type: refItem.mimeType,
                  }),
                  `ref-${idx + 1}.${ext}`
                );
              });
              return form;
            };

            appendLog(
              params.logs,
              `Criativo IA: gerando arte completa via OpenAI (${openAiModel} edit com ${openAiRefs.length} ref)...`
            );
            res = await fetch("https://api.openai.com/v1/images/edits", {
              method: "POST",
              headers: { Authorization: `Bearer ${openAiKey}` },
              body: buildEditForm(openAiRefs, openAiRefs.length > 1),
              signal: AbortSignal.timeout(remaining),
            });

            if (!res.ok && openAiRefs.length > 1) {
              const fallbackRemaining = budgetMs - (Date.now() - startedAt);
              if (fallbackRemaining >= 6_000) {
                const firstErrText = await res.clone().text().catch(() => "");
                appendLog(
                  params.logs,
                  `Criativo IA: ${openAiModel} (multi-edit HTTP ${res.status}) falhou${firstErrText ? `: ${firstErrText.slice(0, 180)}` : ""}; tentando referência principal...`
                );
                res = await fetch("https://api.openai.com/v1/images/edits", {
                  method: "POST",
                  headers: { Authorization: `Bearer ${openAiKey}` },
                  body: buildEditForm([openAiRefs[0]], false),
                  signal: AbortSignal.timeout(fallbackRemaining),
                });
              }
            }
          } else {
            const openAiGenPrompt = clampOpenAiPrompt(effectivePrompt);
            appendLog(
              params.logs,
              `Criativo IA: gerando arte completa via OpenAI (${openAiModel})...`
            );
            res = await fetch("https://api.openai.com/v1/images/generations", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${openAiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model: openAiModel,
                prompt: openAiGenPrompt,
                size: gptSize,
              }),
              signal: AbortSignal.timeout(remaining),
            });
          }

          const data = (await res.json().catch(() => ({}))) as {
            data?: Array<{ b64_json?: string; url?: string }>;
            error?: { message?: string };
          };
          const rawOutBuf = res.ok ? await extractOpenAiBuffer(data) : null;
          if (rawOutBuf) {
            const stampedBuf = hasOfficialLogo
              ? await applyBrandLogoToImageBuffer(
                rawOutBuf,
                params.brandLogoUrl,
                params.brandLogoDarkUrl
              )
              : rawOutBuf;
            const { buffer: outBuf, ext, mime } = await encodeCreativeJpegBuffer(stampedBuf);
            const url = await uploadBufferToR2(
              outBuf,
              `companies/${params.companyId}/ai-creatives/${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 6)}.${ext}`,
              mime,
              params.r2Config
            );
            appendLog(
              params.logs,
              `Criativo 100% IA (OpenAI ${openAiModel}) concluído: ${url}`
            );
            return url;
          }
          const errMsg = data.error?.message || res.statusText || `HTTP ${res.status}`;
          if (isCreditOrQuotaError(errMsg) && !creditErrorDetected) {
            creditErrorDetected = { provider: "OPENAI", detail: errMsg };
          }
          appendLog(
            params.logs,
            `Criativo IA (OpenAI ${openAiModel} HTTP ${res.status}) indisponível: ${errMsg}`
          );
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          if (isCreditOrQuotaError(errMsg) && !creditErrorDetected) {
            creditErrorDetected = { provider: "OPENAI", detail: errMsg };
          }
          appendLog(
            params.logs,
            `Criativo IA (OpenAI ${openAiModel}) erro: ${errMsg}`
          );
        }
      }
    }

    if (provider === "GEMINI" && params.keys.gemini?.trim()) {
      const ai = new GoogleGenAI({ apiKey: params.keys.gemini.trim() });
      const baseGeminiModels = params.isCarouselSlide
        ? [
          "gemini-3.1-flash-image",
          "gemini-3-pro-image",
          "gemini-2.5-flash-image",
        ]
        : [
          "gemini-3-pro-image",
          "gemini-3.1-flash-image",
          "gemini-2.5-flash-image",
        ];
      // Respeita exatamente o modelo Gemini selecionado pelo cliente (sem alternar Pro/Flash automaticamente)
      const explicitGeminiModel =
        params.preferredImageModel &&
        params.preferredImageModel.startsWith("gemini-")
          ? params.preferredImageModel
          : null;
      const geminiModels = Array.from(
        new Set([
          ...(explicitGeminiModel ? [explicitGeminiModel] : []),
          ...baseGeminiModels,
        ])
      );
      for (const model of geminiModels) {
        const remaining = Math.min(45_000, budgetMs - (Date.now() - startedAt));
        if (remaining < 5_000) break;
        try {
          appendLog(
            params.logs,
            `Criativo IA: tentando gerar arte completa via ${model}...`
          );
          const parts: Array<
            { inlineData: { mimeType: string; data: string } } | { text: string }
          > = [];
          if (loadedRefs.length === 1) {
            const singleRef = loadedRefs[0];
            if (singleRef.label || (singleRef.role && singleRef.role !== "REFERENCE")) {
              parts.push({
                text: `Imagem de Referência (${getReferenceRoleLabelPt(singleRef.role)}${
                  singleRef.label ? ` - ${singleRef.label}` : ""
                }):`,
              });
            }
            parts.push({
              inlineData: {
                mimeType: singleRef.mimeType,
                data: singleRef.buffer.toString("base64"),
              },
            });
          } else if (loadedRefs.length > 1) {
            if (refMapPrompt) {
              parts.push({ text: refMapPrompt.trim() });
            }
            loadedRefs.forEach((refItem, idx) => {
              parts.push({
                text: `Imagem ${idx + 1} (${getReferenceRoleLabelPt(refItem.role)}${
                  refItem.label ? ` - ${refItem.label}` : ""
                }):`,
              });
              parts.push({
                inlineData: {
                  mimeType: refItem.mimeType,
                  data: refItem.buffer.toString("base64"),
                },
              });
            });
          }
          parts.push({
            text: suppressTextOnArt
              ? `${effectivePrompt}\nProporção exata: ${params.aspectRatio}. Composição 100% full-bleed de ponta a ponta sem nenhum texto ou marca d'água.`
              : `${effectivePrompt}\nProporção exata: ${params.aspectRatio}. Composição 100% full-bleed de ponta a ponta (sem bordas ou faixas brancas externas), seguindo fielmente as instruções do prompt acima com ortografia e acentuação perfeitas em PT-BR caso haja textos solicitados.`,
          });

          const imageConfig: { aspectRatio: string; imageSize?: string } = {
            aspectRatio: params.aspectRatio === "9:16" ? "9:16" : "1:1",
          };
          if (model !== "gemini-2.5-flash-image") {
            imageConfig.imageSize = "1K";
          }

          const res = await withTimeout(
            ai.models.generateContent({
              model,
              contents: [{ role: "user", parts }],
              config: {
                responseModalities: ["IMAGE", "TEXT"],
                imageConfig,
              },
            }),
            remaining,
            `Criativo ${model}`
          );
          const resParts = res.candidates?.[0]?.content?.parts || [];
          const imgPart = resParts.find((p) => p.inlineData?.data);
          if (imgPart?.inlineData?.data) {
            const rawOutBuf = Buffer.from(imgPart.inlineData.data, "base64");
            const stampedBuf = hasOfficialLogo
              ? await applyBrandLogoToImageBuffer(
                rawOutBuf,
                params.brandLogoUrl,
                params.brandLogoDarkUrl
              )
              : rawOutBuf;
            const { buffer: outBuf, ext, mime } = await encodeCreativeJpegBuffer(stampedBuf);
            const url = await uploadBufferToR2(
              outBuf,
              `companies/${params.companyId}/ai-creatives/${Date.now()}-${Math.random()
                .toString(36)
                .slice(2, 6)}.${ext}`,
              mime,
              params.r2Config
            );
            appendLog(
              params.logs,
              `Criativo 100% IA (${model}) concluído: ${url}`
            );
            return url;
          }
          const finishReason = res.candidates?.[0]?.finishReason || "sem_imagem";
          const textReply = resParts
            .map((p) => p.text)
            .filter(Boolean)
            .join(" ")
            .slice(0, 140);
          appendLog(
            params.logs,
            `Criativo IA (${model}) indisponível: resposta sem imagem (${finishReason}${textReply ? ` — ${textReply}` : ""})`
          );
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          if (isCreditOrQuotaError(errMsg) && !creditErrorDetected) {
            creditErrorDetected = { provider: "GEMINI", detail: errMsg };
          }
          appendLog(
            params.logs,
            `Criativo IA (${model}) indisponível: ${errMsg}`
          );
        }
      }
    }
  }

  if (creditErrorDetected) {
    const label =
      creditErrorDetected.provider === "OPENAI"
        ? "OpenAI"
        : "Google Gemini";
    throw new AICreditError(
      `Post não gerado: chave ${label} sem crédito, cota ou faturamento ativo.`,
      creditErrorDetected.provider,
      hasOtherKey ? otherProvider : null
    );
  }

  return null;
}

export async function inspectMetaTokenValidity(
  metaToken: string,
  targets?: {
    fbPageId?: string | null;
    igUserId?: string | null;
  }
): Promise<{
  valid: boolean;
  name?: string;
  expires_at: string | null;
  days_remaining: number | null;
  warning?: string;
  permissions: string[];
  facebook_page?: {
    valid: boolean;
    configured?: boolean;
    page_id?: string | null;
    name?: string | null;
    message: string;
  };
  instagram_account?: {
    valid: boolean;
    configured?: boolean;
    ig_user_id?: string | null;
    username?: string | null;
    message: string;
  };
}> {
  try {
    const meRes = await fetch(
      `${META_GRAPH_BASE_URL}/me?fields=id,name&access_token=${encodeURIComponent(
        metaToken
      )}`
    );
    const meData = (await meRes.json()) as {
      id?: string;
      name?: string;
      error?: { message?: string };
    };
    if (!meRes.ok || !meData.id) {
      return {
        valid: false,
        expires_at: null,
        days_remaining: null,
        warning: meData.error?.message || "Token Meta inválido ou expirado.",
        permissions: [],
      };
    }

    const permRes = await fetch(
      `${META_GRAPH_BASE_URL}/me/permissions?access_token=${encodeURIComponent(
        metaToken
      )}`
    );
    const permData = (await permRes.json()) as {
      data?: Array<{ permission: string; status: string }>;
    };
    const permissions = (permData.data || [])
      .filter((p) => p.status === "granted")
      .map((p) => p.permission);

    // Tenta consultar data_access_expires_at via debug_token com o próprio token
    const debugRes = await fetch(
      `${META_GRAPH_BASE_URL}/debug_token?input_token=${encodeURIComponent(
        metaToken
      )}&access_token=${encodeURIComponent(metaToken)}`
    );
    const debugData = (await debugRes.json()) as {
      data?: { expires_at?: number; data_access_expires_at?: number };
    };

    const expUnix = debugData.data?.expires_at;
    let expiresAt: string | null = null;
    let daysRemaining: number | null = null;
    let warning: string | undefined;

    if (expUnix && expUnix > 0) {
      const expMs = expUnix * 1000;
      expiresAt = new Date(expMs).toISOString();
      daysRemaining = Math.ceil((expMs - Date.now()) / (1000 * 60 * 60 * 24));
      if (daysRemaining <= 7) {
        warning = `Atenção: seu token Meta expira em ${daysRemaining} dia(s). Gere um Token de Usuário do Sistema permanente.`;
      }
    }

    let facebookPageResult:
      | {
          valid: boolean;
          configured?: boolean;
          page_id?: string | null;
          name?: string | null;
          message: string;
        }
      | undefined;
    let instagramResult:
      | {
          valid: boolean;
          configured?: boolean;
          ig_user_id?: string | null;
          username?: string | null;
          message: string;
        }
      | undefined;

    if (targets) {
      const fbId = (targets.fbPageId || "").trim();
      const igId = (targets.igUserId || "").trim();
      const hasFbPerm =
        permissions.length === 0 || permissions.includes("pages_manage_posts");
      const hasIgPerm =
        permissions.length === 0 ||
        permissions.includes("instagram_content_publish");

      if (!fbId) {
        facebookPageResult = {
          valid: false,
          configured: false,
          page_id: null,
          message:
            "FB_PAGE_ID não configurado — postagem no Facebook indisponível.",
        };
      } else {
        try {
          const pageRes = await fetch(
            `${META_GRAPH_BASE_URL}/${fbId}?fields=id,name,access_token&access_token=${encodeURIComponent(
              metaToken
            )}`
          );
          const pageData = (await pageRes.json()) as {
            id?: string;
            name?: string;
            access_token?: string;
            error?: { message?: string };
          };
          if (!pageRes.ok || !pageData.access_token) {
            facebookPageResult = {
              valid: false,
              page_id: fbId,
              name: pageData.name || null,
              message:
                pageData.error?.message ||
                "Página do Facebook sem Page Access Token — reconecte a Página ou gere novo token com acesso total à Página.",
            };
          } else if (!hasFbPerm) {
            facebookPageResult = {
              valid: false,
              page_id: fbId,
              name: pageData.name || null,
              message: `Página "${pageData.name || fbId}" acessível, porém falta permissão pages_manage_posts para publicar.`,
            };
          } else {
            facebookPageResult = {
              valid: true,
              page_id: fbId,
              name: pageData.name || fbId,
              message: `Página "${pageData.name || fbId}" pronta para publicar.`,
            };
          }
        } catch (pageErr) {
          facebookPageResult = {
            valid: false,
            page_id: fbId,
            message:
              pageErr instanceof Error
                ? pageErr.message
                : "Erro ao verificar Página do Facebook.",
          };
        }
      }

      if (!igId) {
        instagramResult = {
          valid: false,
          configured: false,
          ig_user_id: null,
          message:
            "IG_USER_ID não configurado — postagem no Instagram indisponível.",
        };
      } else {
        try {
          const igRes = await fetch(
            `${META_GRAPH_BASE_URL}/${igId}?fields=id,username&access_token=${encodeURIComponent(
              metaToken
            )}`
          );
          const igData = (await igRes.json()) as {
            id?: string;
            username?: string;
            error?: { message?: string };
          };
          if (!igRes.ok || !igData.id) {
            instagramResult = {
              valid: false,
              ig_user_id: igId,
              message:
                igData.error?.message ||
                "Conta Instagram Business inacessível com este token.",
            };
          } else if (!hasIgPerm) {
            instagramResult = {
              valid: false,
              ig_user_id: igId,
              username: igData.username || null,
              message: `Conta @${igData.username || igId} acessível, porém falta permissão instagram_content_publish para publicar.`,
            };
          } else {
            instagramResult = {
              valid: true,
              ig_user_id: igId,
              username: igData.username || igId,
              message: `Instagram @${igData.username || igId} pronto para publicar.`,
            };
          }
        } catch (igErr) {
          instagramResult = {
            valid: false,
            ig_user_id: igId,
            message:
              igErr instanceof Error
                ? igErr.message
                : "Erro ao verificar conta Instagram.",
          };
        }
      }
    }

    return {
      valid: true,
      name: meData.name,
      expires_at: expiresAt,
      days_remaining: daysRemaining,
      warning,
      permissions,
      ...(facebookPageResult ? { facebook_page: facebookPageResult } : {}),
      ...(instagramResult ? { instagram_account: instagramResult } : {}),
    };
  } catch (err) {
    return {
      valid: false,
      expires_at: null,
      days_remaining: null,
      warning:
        err instanceof Error ? err.message : "Erro ao validar token Meta.",
      permissions: [],
    };
  }
}

export async function renderVertical916JpegBuffer(
  rawBuf: Buffer
): Promise<Buffer> {
  const rotated = sharp(rawBuf).rotate().flatten({ background: "#F5EFE6" });
  const meta = await rotated.metadata();
  const w = meta.width || 1080;
  const h = meta.height || 1080;

  // Se já for vertical (~9:16), apenas padroniza em 1080x1920 JPEG
  if (h / w >= 1.5) {
    return await rotated
      .resize(1080, 1920, { fit: "cover" })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
  }

  // Redimensiona a arte central para largura 1080px mantendo proporção original
  const resizedBuf = await rotated
    .resize({ width: 1080, height: 1440, fit: "inside" })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
  const resizedMeta = await sharp(resizedBuf).metadata();
  const rw = resizedMeta.width || 1080;
  const rh = resizedMeta.height || 1080;
  const stripH = Math.min(10, Math.max(2, Math.floor(rh * 0.02)));

  // Extrai a cor média real da borda superior e da borda inferior da própria arte (sem blur)
  const [topStats, botStats] = await Promise.all([
    sharp(resizedBuf)
      .extract({ left: 0, top: 0, width: rw, height: stripH })
      .stats(),
    sharp(resizedBuf)
      .extract({ left: 0, top: rh - stripH, width: rw, height: stripH })
      .stats(),
  ]);

  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  const topHex = `#${toHex(topStats.channels[0]?.mean ?? 245)}${toHex(
    topStats.channels[1]?.mean ?? 239
  )}${toHex(topStats.channels[2]?.mean ?? 230)}`;
  const botHex = `#${toHex(botStats.channels[0]?.mean ?? 184)}${toHex(
    botStats.channels[1]?.mean ?? 74
  )}${toHex(botStats.channels[2]?.mean ?? 39)}`;

  const topOffset = Math.max(0, Math.round((1920 - rh) / 2));
  const botStartPct = Math.round(((topOffset + rh) / 1920) * 100);
  const topEndPct = Math.round((topOffset / 1920) * 100);

  const bgSvg = Buffer.from(
    `<svg width="1080" height="1920" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${topHex}" />
          <stop offset="${topEndPct}%" stop-color="${topHex}" />
          <stop offset="${botStartPct}%" stop-color="${botHex}" />
          <stop offset="100%" stop-color="${botHex}" />
        </linearGradient>
      </defs>
      <rect width="1080" height="1920" fill="url(#bg)" />
    </svg>`
  );

  return await sharp(bgSvg)
    .composite([
      {
        input: resizedBuf,
        top: topOffset,
        left: Math.max(0, Math.round((1080 - rw) / 2)),
      },
    ])
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
}

export function buildOnTheFlyStory916Url(
  feedImageUrl: string,
  siteBaseUrl?: string
): string {
  const trimmed = feedImageUrl.trim();
  if (!trimmed.startsWith("https://")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.pathname === "/api/media/proxy" &&
      parsed.searchParams.get("format") === "story916"
    ) {
      return trimmed;
    }
  } catch {
    return trimmed;
  }
  const base = (
    siteBaseUrl ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://social.pilotflow.com.br"
  )
    .trim()
    .replace(/\/+$/, "");
  return `${base}/api/media/proxy?url=${encodeURIComponent(trimmed)}&format=story916`;
}

export async function buildVertical916FromFeedUrl(params: {
  companyId: string;
  feedImageUrl: string;
  r2Config?: R2StorageConfig;
  logs?: string[];
}): Promise<string> {
  void params.companyId;
  void params.r2Config;
  void params.logs;
  return buildOnTheFlyStory916Url(params.feedImageUrl);
}

export async function publishToMetaChannels(params: {
  igUserId?: string | null;
  fbPageId?: string | null;
  metaAccessToken?: string | null;
  imageUrls: string[];
  storyImageUrls?: string[];
  videoUrl?: string | null;
  isRawVideo?: boolean;
  storyVideoUrls?: string[];
  caption: string;
  publishToStories?: boolean;
  publishTargets?: PublishTargets;
  logs: string[];
  onPartialPublish?: (ids: {
    instagramPostId?: string | null;
    facebookPostId?: string | null;
    channelIds?: PublishedMetaChannelIds;
  }) => Promise<void> | void;
}): Promise<{
  instagramPostId: string | null;
  facebookPostId: string | null;
  channelIds: PublishedMetaChannelIds;
}> {
  const token = params.metaAccessToken?.trim();
  const t = params.publishTargets;
  const doIgFeed = t ? t.ig_feed : true;
  const doFbFeed = t ? t.fb_feed : true;
  const doIgStories = t ? t.ig_stories : Boolean(params.publishToStories);
  const doFbStories = t ? t.fb_stories : Boolean(params.publishToStories);
  const hasVideoUrl = Boolean(params.videoUrl?.trim());
  const isRawVideo = Boolean(params.isRawVideo && hasVideoUrl);
  const doIgReels = Boolean(
    (t?.ig_reels || (isRawVideo && doIgFeed)) && hasVideoUrl
  );
  const doFbReels = Boolean(t?.fb_reels && hasVideoUrl);
  const effectiveStoryVideoUrls = (
    params.storyVideoUrls && params.storyVideoUrls.length > 0
      ? params.storyVideoUrls
      : hasVideoUrl
        ? [params.videoUrl!.trim()]
        : []
  ).filter((u) => Boolean(u?.trim()));

  if (
    !doIgFeed &&
    !doFbFeed &&
    !doIgStories &&
    !doFbStories &&
    !doIgReels &&
    !doFbReels
  ) {
    return { instagramPostId: null, facebookPostId: null, channelIds: {} };
  }

  if (!token) {
    throw new Error(
      "META_ACCESS_TOKEN não configurado nas Integrações desta empresa."
    );
  }
  if (params.imageUrls.length === 0 && !hasVideoUrl) {
    throw new Error("Nenhuma imagem ou vídeo disponível para publicar.");
  }

  let instagramPostId: string | null = null;
  let facebookPostId: string | null = null;
  let igFeedPostId: string | null = null;
  let igReelPostId: string | null = null;
  const igStoryPostIds: string[] = [];
  let fbFeedPostId: string | null = null;
  let fbReelPostId: string | null = null;
  const fbStoryPostIds: string[] = [];

  const snapshotChannelIds = (): PublishedMetaChannelIds => ({
    ig_feed: igFeedPostId,
    ig_reels: igReelPostId,
    ig_stories: [...igStoryPostIds],
    fb_feed: fbFeedPostId,
    fb_reels: fbReelPostId,
    fb_stories: [...fbStoryPostIds],
  });
  const feedErrors: { ig: Error | null; fb: Error | null } = {
    ig: null,
    fb: null,
  };
  const reelsErrors: { ig: Error | null; fb: Error | null } = {
    ig: null,
    fb: null,
  };
  const storyImgUrls = (
    params.storyImageUrls && params.storyImageUrls.length > 0
      ? params.storyImageUrls
      : params.imageUrls
  ).filter((u) => Boolean(u?.trim()));

  const publishIgMediaWithRetry = async (
    igId: string,
    creationId: string,
    initialDelayMs = 2500
  ): Promise<{ ok: boolean; id?: string; errorMessage: string }> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const waitMs = attempt === 0 ? initialDelayMs : 2000;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      const pubRes = await fetch(
        `${META_GRAPH_BASE_URL}/${igId}/media_publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            creation_id: creationId,
            access_token: token,
          }),
        }
      );
      const pubData = (await pubRes.json()) as {
        id?: string;
        error?: { message?: string; code?: number };
      };
      if (pubRes.ok && pubData.id) {
        return { ok: true, id: pubData.id, errorMessage: "" };
      }
      const errMsg = pubData.error?.message || pubRes.statusText;
      const shouldRetry =
        attempt === 0 &&
        (pubData.error?.code === 9007 ||
          /9007|not ready|not available/i.test(errMsg));
      if (!shouldRetry) {
        return { ok: false, errorMessage: errMsg };
      }
    }
    return { ok: false, errorMessage: "Meta IG media_publish timeout" };
  };

  await Promise.all([
    // 1. INSTAGRAM BUSINESS (FEED)
    (async () => {
      if (!doIgFeed || isRawVideo) return;
      if (!params.igUserId?.trim()) {
        appendLog(params.logs, "Meta IG: IG_USER_ID não informado, pulando.");
        return;
      }
      const igId = params.igUserId.trim();
      try {
        if (params.imageUrls.length === 1) {
          appendLog(
            params.logs,
            "Meta IG: Criando container de imagem única..."
          );
          const mediaRes = await fetch(`${META_GRAPH_BASE_URL}/${igId}/media`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              image_url: params.imageUrls[0],
              caption: params.caption,
              access_token: token,
            }),
          });
          const mediaData = (await mediaRes.json()) as {
            id?: string;
            error?: { message?: string };
          };
          if (!mediaRes.ok || !mediaData.id) {
            throw new Error(
              `Meta IG /media falhou: ${mediaData.error?.message || mediaRes.statusText
              }`
            );
          }

          appendLog(
            params.logs,
            `Meta IG: Container ${mediaData.id} criado. Publicando...`
          );
          const pubResult = await publishIgMediaWithRetry(igId, mediaData.id);
          if (!pubResult.ok || !pubResult.id) {
            throw new Error(
              `Meta IG /media_publish falhou: ${pubResult.errorMessage}`
            );
          }
          instagramPostId = pubResult.id;
          igFeedPostId = pubResult.id;
          appendLog(
            params.logs,
            `Meta IG: Publicado com sucesso (ID ${instagramPostId}).`
          );
          await Promise.resolve(
            params.onPartialPublish?.({
              instagramPostId,
              channelIds: snapshotChannelIds(),
            })
          ).catch(() => {});
        } else {
          appendLog(
            params.logs,
            `Meta IG Carrossel: Criando ${params.imageUrls.length} itens...`
          );
          const childrenIds = await Promise.all(
            params.imageUrls.map(async (imgUrl, idx) => {
              const childRes = await fetch(
                `${META_GRAPH_BASE_URL}/${igId}/media`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    image_url: imgUrl,
                    is_carousel_item: true,
                    access_token: token,
                  }),
                }
              );
              const childData = (await childRes.json()) as {
                id?: string;
                error?: { message?: string };
              };
              if (!childRes.ok || !childData.id) {
                throw new Error(
                  `Meta IG carrossel slide ${idx + 1} falhou: ${childData.error?.message || childRes.statusText
                  }`
                );
              }
              return childData.id;
            })
          );

          const carRes = await fetch(`${META_GRAPH_BASE_URL}/${igId}/media`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              media_type: "CAROUSEL",
              children: childrenIds,
              caption: params.caption,
              access_token: token,
            }),
          });
          const carData = (await carRes.json()) as {
            id?: string;
            error?: { message?: string };
          };
          if (!carRes.ok || !carData.id) {
            throw new Error(
              `Meta IG container CAROUSEL falhou: ${carData.error?.message || carRes.statusText
              }`
            );
          }

          appendLog(
            params.logs,
            `Meta IG Carrossel: Container ${carData.id} criado. Publicando...`
          );
          const pubResult = await publishIgMediaWithRetry(igId, carData.id);
          if (!pubResult.ok || !pubResult.id) {
            throw new Error(
              `Meta IG /media_publish carrossel falhou: ${pubResult.errorMessage}`
            );
          }
          instagramPostId = pubResult.id;
          igFeedPostId = pubResult.id;
          appendLog(
            params.logs,
            `Meta IG Carrossel: Publicado com sucesso (ID ${instagramPostId}).`
          );
          await Promise.resolve(
            params.onPartialPublish?.({
              instagramPostId,
              channelIds: snapshotChannelIds(),
            })
          ).catch(() => {});
        }
      } catch (err) {
        feedErrors.ig = err instanceof Error ? err : new Error(String(err));
        appendLog(params.logs, `Meta IG Feed erro: ${feedErrors.ig.message}`);
      }
    })(),

    // 1B. INSTAGRAM REELS (vídeo MP4 vertical)
    (async () => {
      if (!doIgReels || !params.igUserId?.trim() || !params.videoUrl?.trim()) {
        return;
      }
      const isNonVideoUrl = (u?: string | null): boolean =>
        Boolean(u?.trim() && !/\.(mp4|mov|m4v|webm)(\?|$)/i.test(u.trim()));
      const safeReelCover = isRawVideo
        ? (isNonVideoUrl(params.imageUrls[0]) ? params.imageUrls[0] : null) ||
          (isNonVideoUrl(storyImgUrls[0]) ? storyImgUrls[0] : null)
        : (isNonVideoUrl(storyImgUrls[0]) ? storyImgUrls[0] : null) ||
          (isNonVideoUrl(params.imageUrls[0]) ? params.imageUrls[0] : null);
      try {
        const reelId = await publishInstagramReel({
          igUserId: params.igUserId.trim(),
          metaAccessToken: token,
          videoUrl: params.videoUrl.trim(),
          caption: params.caption,
          coverUrl: safeReelCover,
          logs: params.logs,
        });
        igReelPostId = reelId;
        if (!instagramPostId) {
          instagramPostId = reelId;
        }
        await Promise.resolve(
          params.onPartialPublish?.({
            instagramPostId: instagramPostId || reelId,
            channelIds: snapshotChannelIds(),
          })
        ).catch(() => {});
      } catch (err) {
        reelsErrors.ig = err instanceof Error ? err : new Error(String(err));
        appendLog(params.logs, `Meta IG Reels erro: ${reelsErrors.ig.message}`);
      }
    })(),

    // 2. INSTAGRAM STORIES (vídeo no Modo 4 ou imagens em sequência 1 -> N)
    (async () => {
      if (!doIgStories || !params.igUserId?.trim()) {
        return;
      }
      const igId = params.igUserId.trim();

      if (isRawVideo && effectiveStoryVideoUrls.length > 0) {
        const totalParts = effectiveStoryVideoUrls.length;
        // Prepara todos os containers de vídeo em paralelo para acelerar o processamento na Meta
        const preparedResults = await Promise.all(
          effectiveStoryVideoUrls.map(async (vidUrl, i) => {
            const partLabel = `${i + 1}/${totalParts}`;
            for (let attempt = 0; attempt < 2; attempt += 1) {
              try {
                if (attempt > 0) {
                  await new Promise((r) => setTimeout(r, 2000));
                  appendLog(
                    params.logs,
                    `Meta IG Stories Vídeo: Repetindo preparo parte ${partLabel}...`
                  );
                }
                const containerId = await prepareInstagramVideoStoryContainer({
                  igUserId: igId,
                  metaAccessToken: token,
                  videoUrl: vidUrl,
                  partLabel,
                  logs: params.logs,
                });
                return { idx: i, partLabel, containerId };
              } catch (err) {
                if (attempt === 1) {
                  appendLog(
                    params.logs,
                    `Meta IG Stories Vídeo aviso (parte ${partLabel}): ${
                      err instanceof Error ? err.message : String(err)
                    }`
                  );
                }
              }
            }
            return null;
          })
        );

        const readyContainers = preparedResults
          .filter(
            (
              item
            ): item is { idx: number; partLabel: string; containerId: string } =>
              Boolean(item)
          )
          .sort((a, b) => a.idx - b.idx);

        // Publica na ordem exata Parte 1 -> Parte 2 -> Parte 3
        for (let i = 0; i < readyContainers.length; i += 1) {
          const item = readyContainers[i];
          try {
            const stId = await publishInstagramStoryContainer({
              igUserId: igId,
              metaAccessToken: token,
              containerId: item.containerId,
              partLabel: item.partLabel,
              logs: params.logs,
            });
            if (!igStoryPostIds.includes(stId)) {
              igStoryPostIds.push(stId);
            }
            await Promise.resolve(
              params.onPartialPublish?.({ channelIds: snapshotChannelIds() })
            ).catch(() => {});
          } catch (err) {
            appendLog(
              params.logs,
              `Meta IG Stories Vídeo aviso (publish parte ${item.partLabel}): ${
                err instanceof Error ? err.message : String(err)
              }`
            );
          }
          if (i < readyContainers.length - 1) {
            await new Promise((r) => setTimeout(r, 500));
          }
        }

        if (igStoryPostIds.length > 0) {
          return;
        }
        const safeFallbackCover =
          storyImgUrls[0] &&
          !/\.(mp4|mov|m4v|webm)(\?|$)/i.test(storyImgUrls[0])
            ? storyImgUrls[0]
            : null;
        if (!safeFallbackCover) return;
        appendLog(
          params.logs,
          "Meta IG Stories Vídeo: nenhum trecho publicado, tentando fallback com capa 9:16..."
        );
      }

      if (storyImgUrls.length === 0) return;
      const fallbackUrls = isRawVideo ? [storyImgUrls[0]] : storyImgUrls;
      const totalStories = fallbackUrls.length;
      try {
        appendLog(
          params.logs,
          totalStories > 1
            ? `Meta IG Stories: Criando ${totalStories} Stories em sequência...`
            : "Meta IG Stories: Criando Story..."
        );
        const createdResults = await Promise.all(
          fallbackUrls.map(async (url, idx) => {
            try {
              const stMediaRes = await fetch(
                `${META_GRAPH_BASE_URL}/${igId}/media`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    image_url: url,
                    media_type: "STORIES",
                    access_token: token,
                  }),
                }
              );
              const stMediaData = (await stMediaRes.json()) as {
                id?: string;
                error?: { message?: string };
              };
              if (!stMediaRes.ok || !stMediaData.id) {
                appendLog(
                  params.logs,
                  `Meta IG Stories aviso (Slide ${idx + 1}/${totalStories}): ${stMediaData.error?.message || stMediaRes.statusText
                  }`
                );
                return null;
              }
              return { idx, id: stMediaData.id };
            } catch (err) {
              appendLog(
                params.logs,
                `Meta IG Stories aviso (Slide ${idx + 1}/${totalStories}): ${err instanceof Error ? err.message : String(err)
                }`
              );
              return null;
            }
          })
        );

        const createdContainers = createdResults
          .filter((item): item is { idx: number; id: string } => Boolean(item))
          .sort((a, b) => a.idx - b.idx);
        if (createdContainers.length === 0) return;

        // Aguarda uma única vez o processamento dos containers antes de publicar na ordem
        await new Promise((r) => setTimeout(r, 2500));

        for (let i = 0; i < createdContainers.length; i++) {
          const item = createdContainers[i];
          const stPubResult = await publishIgMediaWithRetry(igId, item.id, 0);
          if (stPubResult.ok && stPubResult.id) {
            if (!igStoryPostIds.includes(stPubResult.id)) {
              igStoryPostIds.push(stPubResult.id);
            }
            appendLog(
              params.logs,
              totalStories > 1
                ? `Meta IG Stories: Slide ${item.idx + 1}/${totalStories} publicado (ID ${stPubResult.id}).`
                : `Meta IG Stories: Publicado com sucesso (ID ${stPubResult.id}).`
            );
            await Promise.resolve(
              params.onPartialPublish?.({ channelIds: snapshotChannelIds() })
            ).catch(() => {});
          } else {
            appendLog(
              params.logs,
              `Meta IG Stories aviso (Slide ${item.idx + 1}/${totalStories}): ${stPubResult.errorMessage}`
            );
          }
          if (i < createdContainers.length - 1) {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      } catch (err) {
        appendLog(
          params.logs,
          `Meta IG Stories aviso: ${err instanceof Error ? err.message : String(err)
          }`
        );
      }
    })(),

    // 3. PÁGINA DO FACEBOOK (Page Token -> Feed, Stories e Reels em paralelo)
    (async () => {
      if (!doFbFeed && !doFbStories && !doFbReels) return;
      if (!params.fbPageId?.trim()) {
        if (doFbFeed || doFbReels) {
          appendLog(params.logs, "Meta FB: FB_PAGE_ID não informado, pulando.");
        }
        return;
      }
      const fbId = params.fbPageId.trim();
      let fbPageToken: string | null = null;
      let pageName = fbId;
      try {
        appendLog(
          params.logs,
          "Meta FB: Obtendo Page Access Token da Página..."
        );
        const pageTokenRes = await fetch(
          `${META_GRAPH_BASE_URL}/${fbId}?fields=access_token,name&access_token=${encodeURIComponent(
            token
          )}`
        );
        const pageTokenData = (await pageTokenRes.json()) as {
          access_token?: string;
          name?: string;
          error?: { message?: string };
        };
        if (!pageTokenRes.ok || !pageTokenData.access_token) {
          throw new Error(
            `Meta FB Page Token falhou: ${pageTokenData.error?.message || pageTokenRes.statusText
            }`
          );
        }
        fbPageToken = pageTokenData.access_token;
        pageName = pageTokenData.name || fbId;
      } catch (err) {
        const pageErr = err instanceof Error ? err : new Error(String(err));
        if (doFbFeed) feedErrors.fb = pageErr;
        if (doFbReels) reelsErrors.fb = pageErr;
        appendLog(params.logs, `Meta FB erro: ${pageErr.message}`);
        return;
      }

      await Promise.all([
        // 3A. Facebook Feed
        (async () => {
          if (!doFbFeed || !fbPageToken) return;
          try {
            if (isRawVideo && params.videoUrl?.trim()) {
              const fbVidId = await publishFacebookFeedVideo({
                fbPageId: fbId,
                fbPageToken,
                videoUrl: params.videoUrl.trim(),
                description: params.caption,
                logs: params.logs,
              });
              facebookPostId = fbVidId;
              fbFeedPostId = fbVidId;
              await Promise.resolve(
                params.onPartialPublish?.({
                  facebookPostId,
                  channelIds: snapshotChannelIds(),
                })
              ).catch(() => {});
              return;
            }
            if (params.imageUrls.length === 1) {
              const fbRes = await fetch(`${META_GRAPH_BASE_URL}/${fbId}/photos`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  url: params.imageUrls[0],
                  message: params.caption,
                  access_token: fbPageToken,
                }),
              });
              const fbData = (await fbRes.json()) as {
                id?: string;
                post_id?: string;
                error?: { message?: string };
              };
              const fbPostId = fbData.post_id || fbData.id;
              if (!fbRes.ok || !fbPostId) {
                throw new Error(
                  `Meta FB /photos falhou: ${fbData.error?.message || fbRes.statusText
                  }`
                );
              }
              facebookPostId = fbPostId;
              fbFeedPostId = fbPostId;
              appendLog(
                params.logs,
                `Meta FB: Foto única publicada na Página "${pageName}" (ID ${facebookPostId}).`
              );
              await Promise.resolve(
                params.onPartialPublish?.({
                  facebookPostId,
                  channelIds: snapshotChannelIds(),
                })
              ).catch(() => {});
            } else {
              appendLog(
                params.logs,
                `Meta FB Multi-Fotos: Enviando ${params.imageUrls.length} slides sem publicar para compor o álbum no feed...`
              );
              const attachedMedia = await Promise.all(
                params.imageUrls.map(async (imgUrl, i) => {
                  const photoRes = await fetch(
                    `${META_GRAPH_BASE_URL}/${fbId}/photos`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        url: imgUrl,
                        published: false,
                        access_token: fbPageToken,
                      }),
                    }
                  );
                  const photoData = (await photoRes.json()) as {
                    id?: string;
                    error?: { message?: string };
                  };
                  if (!photoRes.ok || !photoData.id) {
                    throw new Error(
                      `Meta FB slide ${i + 1} (/photos published=false) falhou: ${photoData.error?.message || photoRes.statusText
                      }`
                    );
                  }
                  return { media_fbid: photoData.id };
                })
              );

              const feedRes = await fetch(`${META_GRAPH_BASE_URL}/${fbId}/feed`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  message: params.caption,
                  attached_media: attachedMedia,
                  access_token: fbPageToken,
                }),
              });
              const feedData = (await feedRes.json()) as {
                id?: string;
                error?: { message?: string };
              };

              if (feedRes.ok && feedData.id) {
                facebookPostId = feedData.id;
                fbFeedPostId = feedData.id;
                appendLog(
                  params.logs,
                  `Meta FB Multi-Fotos: Post com ${attachedMedia.length} imagens publicado na Página "${pageName}" (ID ${facebookPostId}).`
                );
                await Promise.resolve(
                  params.onPartialPublish?.({
                    facebookPostId,
                    channelIds: snapshotChannelIds(),
                  })
                ).catch(() => {});
              } else {
                appendLog(
                  params.logs,
                  `Meta FB /feed aviso (${feedData.error?.message || feedRes.statusText
                  }). Executando fallback para foto de capa em /photos...`
                );
                const fallbackRes = await fetch(
                  `${META_GRAPH_BASE_URL}/${fbId}/photos`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      url: params.imageUrls[0],
                      message: params.caption,
                      access_token: fbPageToken,
                    }),
                  }
                );
                const fallbackData = (await fallbackRes.json()) as {
                  id?: string;
                  post_id?: string;
                  error?: { message?: string };
                };
                const fbPostId = fallbackData.post_id || fallbackData.id;
                if (!fallbackRes.ok || !fbPostId) {
                  throw new Error(
                    `Meta FB fallback /photos falhou: ${fallbackData.error?.message || fallbackRes.statusText
                    }`
                  );
                }
                facebookPostId = fbPostId;
                fbFeedPostId = fbPostId;
                appendLog(
                  params.logs,
                  `Meta FB: Capa publicada via fallback (ID ${facebookPostId}).`
                );
                await Promise.resolve(
                  params.onPartialPublish?.({
                    facebookPostId,
                    channelIds: snapshotChannelIds(),
                  })
                ).catch(() => {});
              }
            }
          } catch (err) {
            feedErrors.fb = err instanceof Error ? err : new Error(String(err));
            appendLog(
              params.logs,
              `Meta FB Feed erro: ${feedErrors.fb.message}`
            );
          }
        })(),

        // 3B. Facebook Stories (vídeo no Modo 4 ou imagens em sequência 1 -> N)
        (async () => {
          if (!doFbStories || !fbPageToken) return;

          if (isRawVideo && effectiveStoryVideoUrls.length > 0) {
            const totalParts = effectiveStoryVideoUrls.length;
            for (let i = 0; i < totalParts; i += 1) {
              const vidUrl = effectiveStoryVideoUrls[i];
              try {
                appendLog(
                  params.logs,
                  totalParts > 1
                    ? `Meta FB Stories Vídeo: Publicando parte ${i + 1}/${totalParts}...`
                    : "Meta FB Stories Vídeo: Publicando vídeo..."
                );
                const fbStId = await publishFacebookVideoStory({
                  fbPageId: fbId,
                  fbPageToken,
                  videoUrl: vidUrl,
                  logs: params.logs,
                });
                if (
                  isRealExternalPostId(fbStId) &&
                  !fbStoryPostIds.includes(fbStId.trim())
                ) {
                  fbStoryPostIds.push(fbStId.trim());
                  await Promise.resolve(
                    params.onPartialPublish?.({
                      channelIds: snapshotChannelIds(),
                    })
                  ).catch(() => {});
                }
              } catch (err) {
                appendLog(
                  params.logs,
                  `Meta FB Stories Vídeo aviso (parte ${i + 1}/${totalParts}): ${
                    err instanceof Error ? err.message : String(err)
                  }`
                );
              }
              if (i < totalParts - 1) {
                await new Promise((r) => setTimeout(r, 400));
              }
            }
            if (fbStoryPostIds.length > 0) {
              return;
            }
            const safeFallbackCover =
              storyImgUrls[0] &&
              !/\.(mp4|mov|m4v|webm)(\?|$)/i.test(storyImgUrls[0])
                ? storyImgUrls[0]
                : null;
            if (!safeFallbackCover) return;
            appendLog(
              params.logs,
              "Meta FB Stories Vídeo: nenhum trecho publicado, tentando fallback com capa 9:16..."
            );
          }

          if (storyImgUrls.length === 0) return;
          const fallbackUrls = isRawVideo ? [storyImgUrls[0]] : storyImgUrls;
          const totalStories = fallbackUrls.length;
          try {
            appendLog(
              params.logs,
              totalStories > 1
                ? `Meta FB Stories: Criando ${totalStories} Stories na Página em sequência...`
                : "Meta FB Stories: Criando Story na Página..."
            );

            const uploadResults = await Promise.all(
              fallbackUrls.map(async (url, idx) => {
                try {
                  const photoRes = await fetch(
                    `${META_GRAPH_BASE_URL}/${fbId}/photos`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        url,
                        published: false,
                        access_token: fbPageToken,
                      }),
                    }
                  );
                  const photoData = (await photoRes.json()) as {
                    id?: string;
                    error?: { message?: string };
                  };
                  if (!photoRes.ok || !photoData.id) {
                    appendLog(
                      params.logs,
                      `Meta FB Stories aviso (upload Slide ${idx + 1}/${totalStories}): ${photoData.error?.message || photoRes.statusText
                      }`
                    );
                    return null;
                  }
                  return { idx, id: photoData.id };
                } catch (err) {
                  appendLog(
                    params.logs,
                    `Meta FB Stories aviso (upload Slide ${idx + 1}/${totalStories}): ${err instanceof Error ? err.message : String(err)
                    }`
                  );
                  return null;
                }
              })
            );

            const uploadedPhotos = uploadResults
              .filter((item): item is { idx: number; id: string } =>
                Boolean(item)
              )
              .sort((a, b) => a.idx - b.idx);

            for (let i = 0; i < uploadedPhotos.length; i++) {
              const item = uploadedPhotos[i];
              const stRes = await fetch(
                `${META_GRAPH_BASE_URL}/${fbId}/photo_stories`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    photo_id: item.id,
                    access_token: fbPageToken,
                  }),
                }
              );
              const stData = (await stRes.json()) as {
                post_id?: string;
                success?: boolean;
                error?: { message?: string };
              };
              if (stRes.ok && (stData.post_id || stData.success)) {
                if (
                  stData.post_id &&
                  isRealExternalPostId(stData.post_id) &&
                  !fbStoryPostIds.includes(stData.post_id.trim())
                ) {
                  fbStoryPostIds.push(stData.post_id.trim());
                  await Promise.resolve(
                    params.onPartialPublish?.({ channelIds: snapshotChannelIds() })
                  ).catch(() => {});
                }
                appendLog(
                  params.logs,
                  totalStories > 1
                    ? `Meta FB Stories: Slide ${item.idx + 1}/${totalStories} publicado (${stData.post_id || "OK"
                    }).`
                    : `Meta FB Stories: Publicado com sucesso (${stData.post_id || "OK"
                    }).`
                );
              } else {
                appendLog(
                  params.logs,
                  `Meta FB Stories aviso (Slide ${item.idx + 1}/${totalStories}): ${stData.error?.message || stRes.statusText
                  }`
                );
              }
              if (i < uploadedPhotos.length - 1) {
                await new Promise((r) => setTimeout(r, 400));
              }
            }
          } catch (err) {
            appendLog(
              params.logs,
              `Meta FB Stories aviso: ${err instanceof Error ? err.message : String(err)
              }`
            );
          }
        })(),

        // 3C. Facebook Reels
        (async () => {
          if (!doFbReels || !fbPageToken || !params.videoUrl?.trim()) return;
          try {
            const fbReelId = await publishFacebookReel({
              fbPageId: fbId,
              fbPageToken,
              videoUrl: params.videoUrl.trim(),
              description: params.caption,
              logs: params.logs,
            });
            fbReelPostId = fbReelId;
            if (!facebookPostId) {
              facebookPostId = fbReelId;
            }
            await Promise.resolve(
              params.onPartialPublish?.({
                facebookPostId: facebookPostId || fbReelId,
                channelIds: snapshotChannelIds(),
              })
            ).catch(() => {});
          } catch (err) {
            reelsErrors.fb = err instanceof Error ? err : new Error(String(err));
            appendLog(
              params.logs,
              `Meta FB Reels erro: ${reelsErrors.fb.message}`
            );
          }
        })(),
      ]);
    })(),
  ]);

  if (
    (doIgFeed && !isRawVideo) &&
    doFbFeed &&
    feedErrors.ig &&
    feedErrors.fb
  ) {
    throw new Error(
      `IG: ${feedErrors.ig.message} | FB: ${feedErrors.fb.message}`
    );
  }
  if (doIgFeed && !isRawVideo && !doFbFeed && feedErrors.ig) {
    throw feedErrors.ig;
  }
  if (doFbFeed && (!doIgFeed || isRawVideo) && feedErrors.fb) {
    throw feedErrors.fb;
  }
  if ((!doIgFeed || isRawVideo) && !doFbFeed) {
    if (doIgReels && doFbReels && reelsErrors.ig && reelsErrors.fb) {
      throw new Error(
        `IG Reels: ${reelsErrors.ig.message} | FB Reels: ${reelsErrors.fb.message}`
      );
    }
    if (doIgReels && !doFbReels && reelsErrors.ig) {
      throw reelsErrors.ig;
    }
    if (doFbReels && !doIgReels && reelsErrors.fb) {
      throw reelsErrors.fb;
    }
  }

  return {
    instagramPostId,
    facebookPostId,
    channelIds: snapshotChannelIds(),
  };
}

async function deleteMetaGraphNode(
  nodeId: string,
  accessToken: string
): Promise<{
  ok: boolean;
  isUnsupported: boolean;
  errorMsg?: string;
}> {
  try {
    const res = await fetch(
      `${META_GRAPH_BASE_URL}/${encodeURIComponent(
        nodeId.trim()
      )}?access_token=${encodeURIComponent(accessToken)}`,
      { method: "DELETE" }
    );
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string; code?: number; error_subcode?: number };
    };
    const errorMsg = data.error?.message || (!res.ok ? `HTTP ${res.status}` : "");
    const isUnsupported =
      /Unsupported delete/i.test(errorMsg) || data.error?.code === 100;
    const alreadyGone =
      !isUnsupported &&
      (data.error?.error_subcode === 33 || /does not exist/i.test(errorMsg));
    if (res.ok || data.success || alreadyGone) {
      return { ok: true, isUnsupported: false };
    }
    return { ok: false, isUnsupported, errorMsg: errorMsg || `HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      isUnsupported: false,
      errorMsg: err instanceof Error ? err.message : "erro de rede",
    };
  }
}

export async function deleteMetaPublishedPosts(params: {
  metaAccessToken?: string | null;
  fbPageId?: string | null;
  igPostId?: string | null;
  fbPostId?: string | null;
  fbFeedId?: string | null;
  fbReelId?: string | null;
  fbStoryIds?: string[];
  igFeedId?: string | null;
  igReelId?: string | null;
  igStoryIds?: string[];
}): Promise<{
  deletedChannels: string[];
  warnings: string[];
}> {
  const deletedChannels: string[] = [];
  const warnings: string[] = [];
  const token = params.metaAccessToken?.trim();

  const fbFeedTarget =
    params.fbFeedId !== undefined ? params.fbFeedId : params.fbPostId;
  const fbReelTarget = params.fbReelId || null;
  const fbStoryTargets = (params.fbStoryIds || []).filter((id) =>
    isRealExternalPostId(id)
  );
  const igFeedTarget =
    params.igFeedId !== undefined ? params.igFeedId : params.igPostId;
  const igReelTarget = params.igReelId || null;
  const igStoryTargets = (params.igStoryIds || []).filter((id) =>
    isRealExternalPostId(id)
  );

  const hasFbAny =
    isRealExternalPostId(fbFeedTarget) ||
    isRealExternalPostId(fbReelTarget) ||
    fbStoryTargets.length > 0;
  const hasIgAny =
    isRealExternalPostId(igFeedTarget) ||
    isRealExternalPostId(igReelTarget) ||
    igStoryTargets.length > 0;

  if (!hasFbAny && !hasIgAny) {
    return { deletedChannels, warnings };
  }
  if (!token) {
    warnings.push(
      "Token Meta não configurado: o post foi removido apenas do PilotFlow."
    );
    return { deletedChannels, warnings };
  }

  let fbDeleteToken = token;
  if (hasFbAny) {
    const cleanFbPageId = params.fbPageId?.trim();
    if (cleanFbPageId) {
      try {
        const ptRes = await fetch(
          `${META_GRAPH_BASE_URL}/${encodeURIComponent(
            cleanFbPageId
          )}?fields=access_token&access_token=${encodeURIComponent(token)}`
        );
        const ptJson = (await ptRes.json()) as { access_token?: string };
        if (ptRes.ok && ptJson.access_token) {
          fbDeleteToken = ptJson.access_token;
        }
      } catch {
        // segue com o token principal caso a troca para Page Token falhe
      }
    }
  }

  if (isRealExternalPostId(fbFeedTarget)) {
    const r = await deleteMetaGraphNode(fbFeedTarget, fbDeleteToken);
    if (r.ok) {
      deletedChannels.push("Facebook Feed");
    } else {
      warnings.push(`Facebook Feed: ${r.errorMsg || "não foi possível excluir via API"}`);
    }
  }

  if (isRealExternalPostId(fbReelTarget) && fbReelTarget !== fbFeedTarget) {
    const r = await deleteMetaGraphNode(fbReelTarget, fbDeleteToken);
    if (r.ok) {
      deletedChannels.push("Facebook Reels");
    } else {
      warnings.push(
        `Facebook Reels: ${
          r.isUnsupported
            ? "a Meta não permitiu excluir este Reel via API — remova manualmente no Facebook/Meta Business Suite."
            : r.errorMsg
        }`
      );
    }
  }

  if (fbStoryTargets.length > 0) {
    const results = await Promise.all(
      fbStoryTargets.map((id) => deleteMetaGraphNode(id, fbDeleteToken))
    );
    const okCount = results.filter((r) => r.ok).length;
    const unsupportedAny = results.some((r) => !r.ok && r.isUnsupported);
    const firstErr = results.find((r) => !r.ok)?.errorMsg;
    if (okCount === fbStoryTargets.length) {
      deletedChannels.push("Facebook Stories");
    } else if (okCount > 0) {
      deletedChannels.push(`Facebook Stories (${okCount}/${fbStoryTargets.length})`);
      warnings.push(
        `Facebook Stories: ${fbStoryTargets.length - okCount} story(s) não pôde(ram) ser excluído(s) pela API da Meta (expira em 24h ou remova no app).`
      );
    } else {
      warnings.push(
        unsupportedAny
          ? "Facebook Stories: a Meta bloqueia a exclusão de Stories via API (expira em 24h ou remova manualmente no app do Facebook)."
          : `Facebook Stories: ${firstErr || "falha ao excluir via API"}`
      );
    }
  }

  if (isRealExternalPostId(igFeedTarget)) {
    const r = await deleteMetaGraphNode(igFeedTarget, token);
    if (r.ok) {
      deletedChannels.push("Instagram Feed");
    } else {
      warnings.push(
        `Instagram Feed: ${r.errorMsg || "verifique permissão instagram_manage_contents ou exclua direto no app"}`
      );
    }
  }

  if (isRealExternalPostId(igReelTarget) && igReelTarget !== igFeedTarget) {
    const r = await deleteMetaGraphNode(igReelTarget, token);
    if (r.ok) {
      deletedChannels.push("Instagram Reels");
    } else {
      warnings.push(
        `Instagram Reels: ${r.errorMsg || "verifique permissão instagram_manage_contents ou exclua direto no app"}`
      );
    }
  }

  if (igStoryTargets.length > 0) {
    const results = await Promise.all(
      igStoryTargets.map((id) => deleteMetaGraphNode(id, token))
    );
    const okCount = results.filter((r) => r.ok).length;
    const unsupportedAny = results.some((r) => !r.ok && r.isUnsupported);
    const firstErr = results.find((r) => !r.ok)?.errorMsg;
    if (okCount === igStoryTargets.length) {
      deletedChannels.push("Instagram Stories");
    } else if (okCount > 0) {
      deletedChannels.push(`Instagram Stories (${okCount}/${igStoryTargets.length})`);
      warnings.push(
        `Instagram Stories: ${igStoryTargets.length - okCount} story(s) não pôde(ram) ser excluído(s) pela API da Meta (expira em 24h ou remova no app).`
      );
    } else {
      warnings.push(
        unsupportedAny
          ? "Instagram Stories: a Meta restringe a exclusão de Stories via API (expira em 24h ou remova manualmente no app do Instagram)."
          : `Instagram Stories: ${firstErr || "verifique permissão instagram_manage_contents ou exclua direto no app"}`
      );
    }
  }

  return { deletedChannels, warnings };
}

/**
 * Estrutura preparada para publicação de fotos/carrosséis no TikTok (Content Posting API v2).
 * Será ativada automaticamente quando a empresa conectar suas credenciais TikTok Developer.
 */
export async function publishToTikTok(params: {
  tiktokAccessToken?: string | null;
  enabled: boolean;
  imageUrls: string[];
  videoUrl?: string | null;
  caption: string;
  logs: string[];
  onPublished?: (publishId: string) => Promise<void> | void;
}): Promise<string | null> {
  if (!params.enabled || !params.tiktokAccessToken?.trim()) {
    return null;
  }

  const isVideo = Boolean(params.videoUrl?.trim());
  appendLog(
    params.logs,
    isVideo
      ? "TikTok Video API v2: Enviando vídeo MP4 via PULL_FROM_URL..."
      : "TikTok Photo API v2: Enviando publicação de imagens..."
  );

  let preferredPrivacy:
    | "PUBLIC_TO_EVERYONE"
    | "FOLLOWER_OF_CREATOR"
    | "MUTUAL_FOLLOW_FRIENDS"
    | "SELF_ONLY" = "PUBLIC_TO_EVERYONE";

  try {
    const creatorRes = await fetch(
      "https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.tiktokAccessToken.trim()}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        signal: AbortSignal.timeout(8000),
      }
    );
    const creatorData = (await creatorRes.json()) as {
      data?: { privacy_level_options?: string[]; creator_username?: string };
    };
    const opts = creatorData.data?.privacy_level_options || [];
    if (opts.length > 0) {
      if (opts.includes("PUBLIC_TO_EVERYONE")) {
        preferredPrivacy = "PUBLIC_TO_EVERYONE";
      } else if (opts.includes("FOLLOWER_OF_CREATOR")) {
        preferredPrivacy = "FOLLOWER_OF_CREATOR";
      } else if (opts.includes("MUTUAL_FOLLOW_FRIENDS")) {
        preferredPrivacy = "MUTUAL_FOLLOW_FRIENDS";
      } else {
        preferredPrivacy = "SELF_ONLY";
      }
    }
  } catch {
    // Segue com PUBLIC_TO_EVERYONE como tentativa padrão
  }

  const postWithPrivacy = async (
    privacyLevel:
      | "PUBLIC_TO_EVERYONE"
      | "FOLLOWER_OF_CREATOR"
      | "MUTUAL_FOLLOW_FRIENDS"
      | "SELF_ONLY"
  ) => {
    const endpoint = isVideo
      ? "https://open.tiktokapis.com/v2/post/publish/video/init/"
      : "https://open.tiktokapis.com/v2/post/publish/content/init/";
    const payload = isVideo
      ? {
          post_info: {
            title: params.caption.slice(0, 2200),
            privacy_level: privacyLevel,
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
          },
          source_info: {
            source: "PULL_FROM_URL",
            video_url: params.videoUrl!.trim(),
          },
        }
      : {
          post_info: {
            title: params.caption.slice(0, 90),
            description: params.caption.slice(0, 4000),
            privacy_level: privacyLevel,
            disable_comment: false,
          },
          source_info: {
            source: "PULL_FROM_URL",
            photo_cover_index: 0,
            photo_images: params.imageUrls,
          },
          post_mode: "DIRECT_POST",
          media_type: "PHOTO",
        };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.tiktokAccessToken!.trim()}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      data?: { publish_id?: string };
      error?: { code?: string; message?: string };
    };
    return { res, data };
  };

  let { res, data } = await postWithPrivacy(preferredPrivacy);

  if (
    (!res.ok || data.error?.code !== "ok") &&
    preferredPrivacy !== "SELF_ONLY" &&
    /unaudited|integration guidelines|private_accounts|privacy_level/i.test(
      `${data.error?.code || ""} ${data.error?.message || ""}`
    )
  ) {
    appendLog(
      params.logs,
      "TikTok App ainda não auditado para post público: reenviando com privacidade SELF_ONLY (privado)..."
    );
    ({ res, data } = await postWithPrivacy("SELF_ONLY"));
  }

  if (!res.ok || data.error?.code !== "ok") {
    appendLog(
      params.logs,
      `TikTok API aviso: ${data.error?.message || res.statusText}`
    );
    return null;
  }

  const publishId = data.data?.publish_id || null;
  if (publishId) {
    // Consulta status inicial (até 3x para vídeos) para registrar imediatamente caso o TikTok falhe ao baixar via proxy
    const maxPolls = isVideo ? 3 : 1;
    let lastStatus = "PROCESSING";
    try {
      for (let poll = 0; poll < maxPolls; poll += 1) {
        await new Promise((resolve) => setTimeout(resolve, poll === 0 ? 1500 : 3000));
        const statusRes = await fetch(
          "https://open.tiktokapis.com/v2/post/publish/status/fetch/",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${params.tiktokAccessToken.trim()}`,
              "Content-Type": "application/json; charset=UTF-8",
            },
            body: JSON.stringify({ publish_id: publishId }),
            signal: AbortSignal.timeout(8000),
          }
        );
        const statusData = (await statusRes.json()) as {
          data?: { status?: string; fail_reason?: string };
        };
        lastStatus = statusData.data?.status || lastStatus;
        if (lastStatus === "FAILED") {
          appendLog(
            params.logs,
            `TikTok API falhou após envio (${publishId}): ${statusData.data?.fail_reason || "FAILED"}`
          );
          return null;
        }
        if (
          lastStatus === "PUBLISH_COMPLETE" ||
          lastStatus === "SEND_TO_USER_INBOX"
        ) {
          break;
        }
      }
      appendLog(
        params.logs,
        `TikTok API concluído (${lastStatus}): publish_id=${publishId}.`
      );
      await Promise.resolve(params.onPublished?.(publishId)).catch(() => {});
      return publishId;
    } catch {
      // Se a consulta rápida falhar, mantém o publish_id retornado
    }
  }
  appendLog(
    params.logs,
    `TikTok API concluído: publish_id=${publishId || "enviado"}.`
  );
  if (publishId) {
    await Promise.resolve(params.onPublished?.(publishId)).catch(() => {});
  }
  return publishId;
}
