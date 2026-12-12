import { NextResponse } from "next/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import {
  getVerifiedSessionFromRequest,
  parseSafeJsonBody,
  verifyMutationSecurity,
} from "@/lib/security/session";
import {
  createUserBookmark,
  deleteUserBookmark,
  listUserBookmarks,
} from "@/lib/server/userDataStore";
import {
  bookmarkCreateSchema,
  bookmarkDeleteSchema,
} from "@/lib/validators/schemas";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`bm-get:${ip}`, { limit: 60, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const session = getVerifiedSessionFromRequest(request);
  if (!session) {
    return NextResponse.json(
      { error: "Sessão autenticada obrigatória." },
      { status: 401, headers: rlHeaders }
    );
  }

  const items = listUserBookmarks(session.userId);
  return NextResponse.json({ items }, { status: 200, headers: rlHeaders });
}

export async function POST(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`bm-post:${ip}`, { limit: 40, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de criação de marcadores excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const session = getVerifiedSessionFromRequest(request);
  if (!session) {
    return NextResponse.json(
      { error: "Sessão autenticada obrigatória." },
      { status: 401, headers: rlHeaders }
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

  const parsed = bookmarkCreateSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Dados do marcador inválidos.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const created = createUserBookmark(session.userId, parsed.data);
  if (!created) {
    return NextResponse.json(
      { error: "Item de mídia não encontrado." },
      { status: 404, headers: rlHeaders }
    );
  }

  return NextResponse.json({ bookmark: created }, { status: 201, headers: rlHeaders });
}

export async function DELETE(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = checkRateLimit(`bm-del:${ip}`, { limit: 40, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const session = getVerifiedSessionFromRequest(request);
  if (!session) {
    return NextResponse.json(
      { error: "Sessão autenticada obrigatória." },
      { status: 401, headers: rlHeaders }
    );
  }

  const csrfCheck = verifyMutationSecurity(request, session);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { error: csrfCheck.reason },
      { status: 403, headers: rlHeaders }
    );
  }

  const url = new URL(request.url);
  const parsed = bookmarkDeleteSchema.safeParse({
    id: url.searchParams.get("id") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: "ID de marcador inválido." },
      { status: 400, headers: rlHeaders }
    );
  }

  const outcome = deleteUserBookmark(session.userId, parsed.data.id);
  if (outcome.status === "not_found") {
    return NextResponse.json(
      { error: "Marcador não encontrado." },
      { status: 404, headers: rlHeaders }
    );
  }
  if (outcome.status === "forbidden") {
    return NextResponse.json(
      { error: "Acesso negado a este recurso." },
      { status: 403, headers: rlHeaders }
    );
  }

  return NextResponse.json({ deleted: true }, { status: 200, headers: rlHeaders });
}
