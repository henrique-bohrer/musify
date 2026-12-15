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
  createUserPlaylist,
  listAccessiblePlaylists,
  updateUserPlaylist,
} from "@/lib/server/userDataStore";
import {
  playlistCreateSchema,
  playlistUpdateSchema,
} from "@/lib/validators/schemas";

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Cookie",
};

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`pl-get:${ip}`, {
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

  let currentUserId = "";
  try {
    const session = getVerifiedSessionFromRequest(request);
    currentUserId = session?.userId ?? "";
  } catch (err) {
    if (isSessionSecretConfigError(err)) {
      return NextResponse.json(
        { error: "Serviço temporariamente indisponível por configuração de segurança." },
        { status: 503, headers: rlHeaders }
      );
    }
  }

  const items = listAccessiblePlaylists(currentUserId).map(
    ({ userId, ...publicFields }) => ({
      ...publicFields,
      isOwner: Boolean(currentUserId && userId === currentUserId),
    })
  );
  return NextResponse.json({ items }, { status: 200, headers: rlHeaders });
}

export async function POST(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`pl-post:${ip}`, {
    limit: 30,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de criação de playlists excedido." },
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

  const userRl = await checkRateLimit(`pl-post-usr:${session.userId}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!userRl.allowed) {
    return NextResponse.json(
      { error: "Limite de criação de playlists por sessão excedido." },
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

  const bodyResult = await parseSafeJsonBody(request, 16_384);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.error },
      { status: bodyResult.status, headers: rlHeaders }
    );
  }

  const parsed = playlistCreateSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Dados da playlist inválidos.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const created = createUserPlaylist(session.userId, parsed.data);
  if (!created) {
    return NextResponse.json(
      { error: "Limite máximo de playlists atingido para esta sessão." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { userId: _owner, ...publicCreated } = created;
  void _owner;
  return NextResponse.json(
    { playlist: { ...publicCreated, isOwner: true } },
    { status: 201, headers: rlHeaders }
  );
}

export async function PATCH(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`pl-patch:${ip}`, {
    limit: 40,
    windowMs: 60_000,
  });
  const rlHeaders = { ...buildRateLimitHeaders(rl), ...PRIVATE_HEADERS };
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de atualização excedido." },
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

  const csrfCheck = verifyMutationSecurity(request, session);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { error: csrfCheck.reason },
      { status: 403, headers: rlHeaders }
    );
  }

  const bodyResult = await parseSafeJsonBody(request, 16_384);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.error },
      { status: bodyResult.status, headers: rlHeaders }
    );
  }

  const parsed = playlistUpdateSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Atualização de playlist inválida.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const outcome = updateUserPlaylist(session.userId, parsed.data.id, {
    title: parsed.data.title,
    description: parsed.data.description,
    itemIds: parsed.data.itemIds,
  });

  if (outcome.status === "not_found") {
    return NextResponse.json(
      { error: "Playlist não encontrada." },
      { status: 404, headers: rlHeaders }
    );
  }
  if (outcome.status === "forbidden") {
    return NextResponse.json(
      { error: "Acesso negado: você não é o proprietário desta playlist." },
      { status: 403, headers: rlHeaders }
    );
  }

  const { userId: _owner, ...publicUpdated } = outcome.playlist;
  void _owner;
  return NextResponse.json(
    { playlist: { ...publicUpdated, isOwner: true } },
    { status: 200, headers: rlHeaders }
  );
}
