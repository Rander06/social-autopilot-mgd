import { NextRequest, NextResponse } from "next/server";
import { deleteCompanyR2Keys } from "@/lib/ai-engine";
import { getSessionFromRequest, SessionPayload } from "@/lib/crypto";
import {
  DEMO_MODE_READONLY_MESSAGE,
  isDemoVisitorSession,
} from "@/lib/demo-mode";
import {
  appendAuditLog,
  getCompanySecrets,
  getCompanyStorageSnapshot,
} from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveCompanyScope(
  session: SessionPayload,
  requestedCompanyId?: string | null
): string | null {
  if (session.role === "SUPER_ADMIN") {
    return requestedCompanyId?.trim() || session.companyId || null;
  }
  return session.companyId;
}

export async function GET(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const companyId = resolveCompanyScope(
    session,
    request.nextUrl.searchParams.get("companyId")
  );
  if (!companyId) {
    return NextResponse.json(
      { error: "Empresa não identificada." },
      { status: 400 }
    );
  }

  const summaryOnly = request.nextUrl.searchParams.get("summary") === "1";

  try {
    const snap = await getCompanyStorageSnapshot(companyId, !summaryOnly);
    if (summaryOnly) {
      return NextResponse.json({ summary: snap.summary });
    }
    return NextResponse.json({
      summary: snap.summary,
      files: snap.files,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao consultar armazenamento.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const companyId = resolveCompanyScope(
    session,
    typeof body.companyId === "string" ? body.companyId : null
  );
  if (!companyId) {
    return NextResponse.json(
      { error: "Empresa não identificada." },
      { status: 400 }
    );
  }
  if (isDemoVisitorSession(session.role, companyId)) {
    return NextResponse.json(
      { error: DEMO_MODE_READONLY_MESSAGE },
      { status: 403 }
    );
  }

  const action = String(body.action || "");

  try {
    if (action === "delete_files") {
      const requestedKeys = Array.isArray(body.keys)
        ? body.keys.map((k) => String(k || "").trim()).filter(Boolean)
        : [];
      const allowInUse = Boolean(body.allowInUse);
      if (requestedKeys.length === 0) {
        return NextResponse.json(
          { error: "Selecione pelo menos 1 arquivo para excluir." },
          { status: 400 }
        );
      }

      const prefix = `companies/${companyId}/`;
      const [secrets, snap] = await Promise.all([
        getCompanySecrets(companyId),
        getCompanyStorageSnapshot(companyId, true),
      ]);
      const byKey = new Map(snap.files.map((f) => [f.key, f]));

      const allowedKeys: string[] = [];
      let blockedCount = 0;
      let freedBytes = 0;

      for (const k of requestedKeys) {
        if (!k.startsWith(prefix) || k.includes("..")) {
          blockedCount += 1;
          continue;
        }
        const item = byKey.get(k);
        if (!item) continue;
        if (item.category === "BRAND_LOGOS") {
          blockedCount += 1;
          continue;
        }
        if (item.inUse && !allowInUse) {
          blockedCount += 1;
          continue;
        }
        allowedKeys.push(k);
        freedBytes += item.sizeBytes;
      }

      if (allowedKeys.length === 0) {
        return NextResponse.json(
          {
            error:
              blockedCount > 0
                ? "Os arquivos selecionados estão protegidos (logomarca ou em uso em Assuntos/Rascunhos)."
                : "Nenhum arquivo válido encontrado para excluir.",
          },
          { status: 400 }
        );
      }

      const delRes = await deleteCompanyR2Keys({
        companyId,
        keys: allowedKeys,
        r2Config: secrets.r2_config,
      });

      await appendAuditLog({
        company_id: companyId,
        user_id: session.userId,
        action: "STORAGE_FILES_DELETED",
        details_json: {
          deleted_count: delRes.deletedKeys.length,
          failed_count: delRes.failedKeys.length,
          blocked_count: blockedCount,
          freed_bytes: freedBytes,
        },
      }).catch(() => {});

      const updated = await getCompanyStorageSnapshot(companyId, true);
      return NextResponse.json({
        summary: updated.summary,
        files: updated.files,
        deletedCount: delRes.deletedKeys.length,
        failedCount: delRes.failedKeys.length,
        blockedCount,
        freedBytes,
      });
    }

    if (action === "cleanup_old_published") {
      const rawDays = Number(body.olderThanDays ?? 60);
      const olderThanDays =
        rawDays === 7 ||
        rawDays === 15 ||
        rawDays === 30 ||
        rawDays === 60 ||
        rawDays === 90
          ? rawDays
          : 60;
      const cutoffMs = Date.now() - olderThanDays * 86_400_000;

      const [secrets, snap] = await Promise.all([
        getCompanySecrets(companyId),
        getCompanyStorageSnapshot(companyId, true),
      ]);

      const targets = snap.files.filter((f) => {
        if (!f.isPublishedPostMedia || f.inUse || f.category === "BRAND_LOGOS") {
          return false;
        }
        const dateStr = f.postCreatedAt || f.lastModified;
        if (!dateStr) return false;
        const ts = new Date(dateStr).getTime();
        return Number.isFinite(ts) && ts < cutoffMs;
      });

      if (targets.length === 0) {
        return NextResponse.json({
          summary: snap.summary,
          files: snap.files,
          deletedCount: 0,
          freedBytes: 0,
          message: `Nenhuma mídia de post publicado há mais de ${olderThanDays} dias encontrada.`,
        });
      }

      const freedBytes = targets.reduce((acc, f) => acc + f.sizeBytes, 0);
      const delRes = await deleteCompanyR2Keys({
        companyId,
        keys: targets.map((t) => t.key),
        r2Config: secrets.r2_config,
      });

      await appendAuditLog({
        company_id: companyId,
        user_id: session.userId,
        action: "STORAGE_CLEANUP_PUBLISHED",
        details_json: {
          older_than_days: olderThanDays,
          deleted_count: delRes.deletedKeys.length,
          freed_bytes: freedBytes,
        },
      }).catch(() => {});

      const updated = await getCompanyStorageSnapshot(companyId, true);
      return NextResponse.json({
        summary: updated.summary,
        files: updated.files,
        deletedCount: delRes.deletedKeys.length,
        freedBytes,
      });
    }

    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao processar ação de armazenamento.",
      },
      { status: 500 }
    );
  }
}
