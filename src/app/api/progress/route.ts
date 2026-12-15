import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSessionSecretConfigError } from "@/lib/security/secret";
import {
  getVerifiedSessionFromRequest,
  parseSafeJsonBody,
  verifyMutationSecurity,
} from "@/lib/security/session";
import {
  listUserProgress,
  upsertUserProgress,
} from "@/lib/server/userDataStore";
import { playbackProgressSchema } from "@/lib/validators/schemas";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`progress-get:${ip}`, {
    limit: 60,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  let session;
  try {
    session = getVerifiedSessionFromRequest(request);
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        { error: "Serviço temporariamente indisponível por configuração de segurança." },
        { status: 503, headers: rlHeaders }
      );
    }
    session = null;
  }

  if (!session) {
    return NextResponse.json(
      { error: "Sessão autenticada obrigatória." },
      { status: 401, headers: rlHeaders }
    );
  }

  // Scoped strictly to session.userId (ignores any userId query param — Anti-IDOR)
  const items = listUserProgress(session.userId);
  return NextResponse.json({ items }, { status: 200, headers: rlHeaders });
}

export async function POST(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`progress-post:${ip}`, {
    limit: 90,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de atualizações excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  let session;
  try {
    session = getVerifiedSessionFromRequest(request);
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        { error: "Serviço temporariamente indisponível por configuração de segurança." },
        { status: 503, headers: rlHeaders }
      );
    }
    session = null;
  }

  if (!session) {
    return NextResponse.json(
      { error: "Sessão autenticada obrigatória." },
      { status: 401, headers: rlHeaders }
    );
  }

  const userRl = await checkRateLimit(`progress-post-usr:${session.userId}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!userRl.allowed) {
    return NextResponse.json(
      { error: "Limite de atualizações de progresso por sessão excedido." },
      { status: 429, headers: { ...buildRateLimitHeaders(userRl), ...PRIVATE_HEADERS } }
    );
  }

  const csrfCheck = verifyMutationSecurity(request, session);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { error: csrfCheck.reason },
      { status: 403, headers: rlHeaders }
    );
  }

  const bodyResult = await parseSafeJsonBody(request, 8192);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.error },
      { status: bodyResult.status, headers: rlHeaders }
    );
  }

  const parsed = playbackProgressSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Dados de progresso inválidos.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const saved = upsertUserProgress(session.userId, parsed.data);
  if (!saved) {
    return NextResponse.json(
      { error: "Item de mídia não encontrado." },
      { status: 404, headers: rlHeaders }
    );
  }

  return NextResponse.json(
    { progress: saved },
    { status: 200, headers: rlHeaders }
  );
}
