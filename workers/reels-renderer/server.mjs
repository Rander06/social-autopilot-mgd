import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const PORT = Number(process.env.PORT || 8080);
const WORKER_SECRET = (process.env.REELS_RENDER_WORKER_SECRET || "").trim();
const FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const FONT_REGULAR = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Payload excede limite permitido.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return JSON.parse(raw || "{}");
}

function escapeDrawtext(text) {
  return String(text || "")
    .replaceAll("\\", "\\\\")
    .replaceAll(":", "\\:")
    .replaceAll("'", "\\'")
    .replaceAll("%", "\\%")
    .replace(/\r?\n/g, " ")
    .trim();
}

function wrapLines(text, maxChars = 28, maxLines = 3) {
  const words = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const lines = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

async function downloadToFile(url, destPath, timeoutMs = 30_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`Falha ao baixar mídia (${res.status}): ${url}`);
  }
  const arr = await res.arrayBuffer();
  await fs.writeFile(destPath, Buffer.from(arr));
  return destPath;
}

function runFfmpeg(args, timeoutMs = 150_000) {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", ["-y", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("FFmpeg excedeu o tempo máximo de renderização."));
    }, timeoutMs);

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg falhou (código ${code}): ${stderr.slice(-600)}`));
    });
  });
}

async function renderReelVideo(body) {
  const jobDir = path.join(
    os.tmpdir(),
    `reel-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`
  );
  await fs.mkdir(jobDir, { recursive: true });

  try {
    const mode = body.mode === "veo_overlay" ? "veo_overlay" : "motion";
    const imageUrls = Array.isArray(body.imageUrls)
      ? body.imageUrls.filter((u) => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, 6)
      : [];
    const bgVideoUrl =
      typeof body.backgroundVideoUrl === "string" &&
      /^https?:\/\//i.test(body.backgroundVideoUrl)
        ? body.backgroundVideoUrl.trim()
        : "";
    const logoUrl =
      typeof body.logoUrl === "string" && /^https?:\/\//i.test(body.logoUrl)
        ? body.logoUrl.trim()
        : "";
    const audioUrl =
      typeof body.audioUrl === "string" && /^https?:\/\//i.test(body.audioUrl)
        ? body.audioUrl.trim()
        : "";

    const headline =
      typeof body.headline === "string" ? body.headline.trim().slice(0, 120) : "";
    const cta = typeof body.cta === "string" ? body.cta.trim().slice(0, 60) : "";

    const inputs = [];
    const filterParts = [];
    let totalDuration = 10;

    if (mode === "veo_overlay" && bgVideoUrl) {
      const bgPath = path.join(jobDir, "bg.mp4");
      await downloadToFile(bgVideoUrl, bgPath, 60_000);
      totalDuration = Math.max(5, Math.min(20, Number(body.durationSec) || 8));
      inputs.push("-stream_loop", "-1", "-t", String(totalDuration), "-i", bgPath);
      filterParts.push(
        `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1[basev]`
      );
    } else {
      if (imageUrls.length === 0) {
        throw new Error("Informe ao menos 1 URL de imagem em imageUrls.");
      }
      const perSlideSec =
        imageUrls.length === 1
          ? Math.max(6, Math.min(15, Number(body.durationSec) || 9))
          : 3.5;
      const xfadeDur = 0.45;
      totalDuration =
        imageUrls.length === 1
          ? perSlideSec
          : Math.max(
              6,
              imageUrls.length * perSlideSec - (imageUrls.length - 1) * xfadeDur
            );

      for (let i = 0; i < imageUrls.length; i += 1) {
        const imgPath = path.join(jobDir, `img-${i}.jpg`);
        await downloadToFile(imageUrls[i], imgPath);
        inputs.push("-loop", "1", "-t", String(perSlideSec), "-i", imgPath);

        const frames = Math.round(perSlideSec * 30);
        const zoomExpr =
          i % 2 === 0
            ? `min(zoom+0.0008,1.10)`
            : `if(eq(on,1),1.10,max(zoom-0.0008,1.0))`;
        filterParts.push(
          `[${i}:v]scale=1280:2276:force_original_aspect_ratio=increase,crop=1280:2276,` +
            `zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=30,setsar=1[v${i}]`
        );
      }

      if (imageUrls.length === 1) {
        filterParts.push(`[v0]null[basev]`);
      } else {
        let prevLabel = "v0";
        for (let i = 1; i < imageUrls.length; i += 1) {
          const offset = Math.max(0.5, i * (perSlideSec - xfadeDur)).toFixed(2);
          const outLabel = i === imageUrls.length - 1 ? "basev" : `xf${i}`;
          filterParts.push(
            `[${prevLabel}][v${i}]xfade=transition=fade:duration=${xfadeDur}:offset=${offset}[${outLabel}]`
          );
          prevLabel = outLabel;
        }
      }
    }

    let currentVideoLabel = "basev";
    let nextInputIdx = inputs.filter((x) => x === "-i").length;

    // Sobreposição opcional de texto/CTA (útil no Veo sem texto; no Motion com artes já prontas pode omitir)
    const shouldOverlayText = Boolean(body.overlayText && (headline || cta));
    if (shouldOverlayText) {
      filterParts.push(
        `[${currentVideoLabel}]drawbox=x=0:y=1420:w=1080:h=500:color=black@0.48:t=fill[bgbar]`
      );
      currentVideoLabel = "bgbar";

      const lines = wrapLines(headline, 26, 3);
      lines.forEach((line, idx) => {
        const out = `hl${idx}`;
        const yPos = 1475 + idx * 62;
        filterParts.push(
          `[${currentVideoLabel}]drawtext=fontfile=${FONT_BOLD}:text='${escapeDrawtext(
            line
          )}':fontcolor=white:fontsize=50:x=(w-text_w)/2:y=${yPos}:shadowcolor=black@0.7:shadowx=2:shadowy=2[${out}]`
        );
        currentVideoLabel = out;
      });

      if (cta) {
        filterParts.push(
          `[${currentVideoLabel}]drawbox=x=180:y=1690:w=720:h=86:color=#4f46e5@0.95:t=fill[ctabox]`
        );
        filterParts.push(
          `[ctabox]drawtext=fontfile=${FONT_REGULAR}:text='${escapeDrawtext(
            cta
          )}':fontcolor=white:fontsize=34:x=(w-text_w)/2:y=1716[ctatxt]`
        );
        currentVideoLabel = "ctatxt";
      }
    }

    // Logo opcional (quando solicitado overlayLogo)
    if (body.overlayLogo && logoUrl) {
      try {
        const logoPath = path.join(jobDir, "logo.png");
        await downloadToFile(logoUrl, logoPath);
        const logoIdx = nextInputIdx;
        nextInputIdx += 1;
        inputs.push("-i", logoPath);
        filterParts.push(
          `[${logoIdx}:v]scale=180:-1:force_original_aspect_ratio=decrease[logoscaled]`
        );
        filterParts.push(
          `[${currentVideoLabel}][logoscaled]overlay=56:150[withlogo]`
        );
        currentVideoLabel = "withlogo";
      } catch {
        // Ignora falha de download da logo sem interromper o vídeo
      }
    }

    // Áudio AAC obrigatório para máxima compatibilidade no Reels & TikTok
    const audioIdx = nextInputIdx;
    if (audioUrl) {
      try {
        const audioPath = path.join(jobDir, "audio.mp3");
        await downloadToFile(audioUrl, audioPath);
        inputs.push("-stream_loop", "-1", "-i", audioPath);
      } catch {
        inputs.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
      }
    } else {
      inputs.push("-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo");
    }

    const fadeStart = Math.max(0.5, totalDuration - 1.2).toFixed(2);
    filterParts.push(
      `[${audioIdx}:a]atrim=0:${totalDuration.toFixed(2)},afade=t=out:st=${fadeStart}:d=1.0[outa]`
    );

    const outPath = path.join(jobDir, "output.mp4");
    await runFfmpeg([
      ...inputs,
      "-filter_complex",
      filterParts.join(";"),
      "-map",
      `[${currentVideoLabel}]`,
      "-map",
      "[outa]",
      "-t",
      totalDuration.toFixed(2),
      "-threads",
      "0",
      "-c:v",
      "libx264",
      "-preset",
      "superfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "30",
      "-c:a",
      "aac",
      "-ar",
      "44100",
      "-ac",
      "2",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      outPath,
    ]);

    return await fs.readFile(outPath);
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function trimVideoSegment(body) {
  const videoUrl =
    typeof body.videoUrl === "string" && /^https?:\/\//i.test(body.videoUrl)
      ? body.videoUrl.trim()
      : "";
  if (!videoUrl) {
    throw new Error("Informe uma URL de vídeo válida em videoUrl.");
  }
  const startSec = Math.max(0, Number(body.startSec) || 0);
  const durationSec = Math.max(2, Math.min(58, Number(body.durationSec) || 58));

  const jobDir = path.join(
    os.tmpdir(),
    `trim-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`
  );
  await fs.mkdir(jobDir, { recursive: true });

  try {
    const srcPath = path.join(jobDir, "source.mp4");
    const outPath = path.join(jobDir, "segment.mp4");
    await downloadToFile(videoUrl, srcPath, 90_000);

    // Re-encode compatível com Instagram Stories (30fps CFR, H.264/AAC, yuv420p, <= 58s e dimensões pares)
    await runFfmpeg(
      [
        "-ss",
        String(startSec),
        "-i",
        srcPath,
        "-t",
        String(durationSec),
        "-threads",
        "0",
        "-vf",
        "scale='min(1080,trunc(iw/2)*2)':-2",
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "24",
        "-maxrate",
        "3500k",
        "-bufsize",
        "7000k",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        outPath,
      ],
      150_000
    );

    return await fs.readFile(outPath);
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
    return sendJson(res, 200, { ok: true, service: "pilotflow-reels-renderer" });
  }

  if (req.method === "POST" && req.url === "/render") {
    if (WORKER_SECRET) {
      const auth = String(req.headers.authorization || "");
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (token !== WORKER_SECRET) {
        return sendJson(res, 401, { error: "Unauthorized" });
      }
    }

    try {
      const body = await readJsonBody(req);
      const mp4Buffer = await renderReelVideo(body);
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": String(mp4Buffer.length),
      });
      res.end(mp4Buffer);
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Erro ao renderizar MP4.",
      });
    }
    return;
  }

  if (req.method === "POST" && req.url === "/trim") {
    if (WORKER_SECRET) {
      const auth = String(req.headers.authorization || "");
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (token !== WORKER_SECRET) {
        return sendJson(res, 401, { error: "Unauthorized" });
      }
    }

    try {
      const body = await readJsonBody(req);
      const mp4Buffer = await trimVideoSegment(body);
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": String(mp4Buffer.length),
      });
      res.end(mp4Buffer);
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : "Erro ao cortar vídeo MP4.",
      });
    }
    return;
  }

  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => {
  console.log(`pilotflow-reels-renderer listening on :${PORT}`);
});
