import { NextRequest, NextResponse } from "next/server";
import {
  InvalidWebhookSignatureError,
  processIncomingMetaWebhookPayload,
} from "@/lib/meta-comment-automation";

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get("hub.mode");
  const verifyToken = request.nextUrl.searchParams.get("hub.verify_token");
  const challenge = request.nextUrl.searchParams.get("hub.challenge");
  const expectedToken = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim();

  if (
    mode === "subscribe" &&
    expectedToken &&
    verifyToken === expectedToken &&
    challenge !== null
  ) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json(
    { error: "Falha na verificação do Webhook Meta." },
    { status: 403 }
  );
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  let payload: unknown = {};
  try {
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return NextResponse.json(
      { error: "Payload JSON inválido." },
      { status: 400 }
    );
  }

  const signature = request.headers.get("x-hub-signature-256");
  try {
    const result = await processIncomingMetaWebhookPayload({
      payload,
      rawBody,
      signatureHeader: signature,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof InvalidWebhookSignatureError) {
      return NextResponse.json({ error: err.message }, { status: 403 });
    }
    return NextResponse.json({
      ok: true,
      warning:
        err instanceof Error ? err.message : "Erro ao processar webhook Meta.",
    });
  }
}
