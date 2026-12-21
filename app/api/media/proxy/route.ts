import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { renderVertical916JpegBuffer } from "@/lib/ai-engine";
import { isConfiguredCompanyR2Hostname } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isAllowedMediaUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.includes(":") ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
    ) {
      return false;
    }
    const envPublic = process.env.R2_PUBLIC_URL?.trim();
    if (envPublic) {
      try {
        if (host === new URL(envPublic).hostname.toLowerCase()) return true;
      } catch {
        // Ignora URL de env inválida
      }
    }
    if (host.endsWith(".r2.dev") || host.endsWith(".r2.cloudflarestorage.com")) {
      return true;
    }
    return await isConfiguredCompanyR2Hostname(host);
  } catch {
    return false;
  }
}

function sanitizeDownloadFilename(rawName: string, contentType: string): string {
  const ext = contentType.includes("mp4")
    ? ".mp4"
    : contentType.includes("quicktime")
    ? ".mov"
    : contentType.includes("video/webm")
    ? ".webm"
    : contentType.includes("png")
    ? ".png"
    : contentType.includes("webp")
    ? ".webp"
    : ".jpg";

  const cleaned = rawName
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);

  const base = cleaned || "pilotflow-arte";
  if (/\.(jpg|jpeg|png|webp|mp4|mov|m4v|webm)$/i.test(base)) {
    return base;
  }
  return `${base}${ext}`;
}

function unwrapProxyTarget(
  rawUrl: string,
  outerFormat: string
): { targetUrl: string; format: string } {
  let targetUrl = rawUrl;
  let format = outerFormat;
  for (let i = 0; i < 3; i += 1) {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.pathname !== "/api/media/proxy") break;
      const innerUrl = parsed.searchParams.get("url")?.trim();
      if (!innerUrl) break;
      if (!format) {
        format = parsed.searchParams.get("format")?.trim().toLowerCase() || "";
      }
      targetUrl = innerUrl;
    } catch {
      break;
    }
  }
  return { targetUrl, format };
}

export async function HEAD(request: NextRequest) {
  const rawTargetUrl = request.nextUrl.searchParams.get("url")?.trim() || "";
  const rawFormat =
    request.nextUrl.searchParams.get("format")?.trim().toLowerCase() || "";
  const { targetUrl } = unwrapProxyTarget(rawTargetUrl, rawFormat);

  if (!targetUrl || !(await isAllowedMediaUrl(targetUrl))) {
    return new NextResponse(null, { status: 400 });
  }

  try {
    const upstream = await fetch(targetUrl, {
      method: "HEAD",
      signal: AbortSignal.timeout(15_000),
    });
    const headers = new Headers();
    const ct = upstream.headers.get("content-type");
    if (ct) headers.set("Content-Type", ct);
    const cl = upstream.headers.get("content-length");
    if (cl) headers.set("Content-Length", cl);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=86400");
    return new NextResponse(null, { status: upstream.status, headers });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  const rawTargetUrl = request.nextUrl.searchParams.get("url")?.trim() || "";
  const rawFormat =
    request.nextUrl.searchParams.get("format")?.trim().toLowerCase() || "";
  const isDownload = request.nextUrl.searchParams.get("download") === "1";
  const requestedFilename =
    request.nextUrl.searchParams.get("filename")?.trim() || "";

  const { targetUrl, format: effectiveFormat } = unwrapProxyTarget(
    rawTargetUrl,
    rawFormat
  );

  if (!targetUrl || !(await isAllowedMediaUrl(targetUrl))) {
    return NextResponse.json({ error: "URL de mídia inválida." }, { status: 400 });
  }

  const isVideoRequest =
    effectiveFormat === "video" ||
    /\.(mp4|mov|m4v|webm)(\?|$)/i.test(targetUrl);
  const rangeHeader = request.headers.get("range");

  try {
    const upstream = await fetch(targetUrl, {
      headers: rangeHeader ? { Range: rangeHeader } : undefined,
      signal: AbortSignal.timeout(45_000),
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { error: "Mídia não encontrada." },
        { status: upstream.status }
      );
    }

    const upstreamType =
      upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ||
      "";
    if (isVideoRequest || upstreamType.startsWith("video/")) {
      const contentType = upstreamType.startsWith("video/")
        ? upstreamType
        : "video/mp4";
      const headers = new Headers();
      headers.set("Content-Type", contentType);
      const cl = upstream.headers.get("content-length");
      if (cl) headers.set("Content-Length", cl);
      const cr = upstream.headers.get("content-range");
      if (cr) headers.set("Content-Range", cr);
      headers.set("Accept-Ranges", "bytes");
      headers.set(
        "Cache-Control",
        isDownload ? "private, max-age=3600" : "public, max-age=86400"
      );
      const safeName = sanitizeDownloadFilename(
        requestedFilename || "pilotflow-video",
        contentType
      );
      headers.set(
        "Content-Disposition",
        `${isDownload ? "attachment" : "inline"}; filename="${safeName}"`
      );
      return new NextResponse(upstream.body, {
        status: upstream.status,
        headers,
      });
    }

    const rawBuffer = Buffer.from(await upstream.arrayBuffer());

    if (effectiveFormat === "story916") {
      const storyBuf = await renderVertical916JpegBuffer(rawBuffer);
      if (isDownload) {
        const safeName = sanitizeDownloadFilename(
          requestedFilename || "pilotflow-story",
          "image/jpeg"
        );
        return new NextResponse(new Uint8Array(storyBuf), {
          status: 200,
          headers: {
            "Content-Type": "image/jpeg",
            "Content-Length": String(storyBuf.byteLength),
            "Content-Disposition": `attachment; filename="${safeName}"`,
            "Cache-Control": "private, max-age=3600",
          },
        });
      }
      return new NextResponse(new Uint8Array(storyBuf), {
        status: 200,
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Length": String(storyBuf.byteLength),
          "Content-Disposition": 'inline; filename="story-916.jpg"',
          "Cache-Control": "public, max-age=86400, s-maxage=86400",
        },
      });
    }

    if (isDownload) {
      const upstreamType =
        upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ||
        "image/jpeg";
      const contentType = upstreamType.startsWith("image/")
        ? upstreamType
        : "image/jpeg";
      const safeName = sanitizeDownloadFilename(requestedFilename, contentType);

      return new NextResponse(new Uint8Array(rawBuffer), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${safeName}"`,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    // Normaliza toda imagem para JPEG dentro dos limites do TikTok Photo Mode
    // (máx. 1080x1920, mín. 720px no maior lado, sem transparência e EXIF corrigido).
    const image = sharp(rawBuffer).rotate();
    const meta = await image.metadata();
    const w = meta.width || 1080;
    const h = meta.height || 1080;

    let pipeline = image;
    if (w > 1080 || h > 1920) {
      pipeline = pipeline.resize({
        width: 1080,
        height: 1920,
        fit: "inside",
        withoutEnlargement: true,
      });
    } else if (w < 720 && h < 720) {
      pipeline = pipeline.resize({
        width: 1080,
        height: 1080,
        fit: "inside",
        withoutEnlargement: false,
      });
    }

    const jpegBuffer = await pipeline
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90 })
      .toBuffer();

    return new NextResponse(new Uint8Array(jpegBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Disposition": 'inline; filename="post.jpg"',
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Erro ao carregar mídia." },
      { status: 502 }
    );
  }
}
