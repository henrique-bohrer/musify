import { NextResponse } from "next/server";
import { getMediaById } from "@/data/catalog";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { isSafeMediaUrl } from "@/lib/security/sanitize";
import { safeIdSchema } from "@/lib/validators/schemas";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`media:${ip}`, { limit: 120, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de requisições excedido." },
      { status: 429, headers: rlHeaders }
    );
  }

  const { id } = await context.params;
  const parsedId = safeIdSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: "Identificador de mídia inválido." },
      { status: 400, headers: rlHeaders }
    );
  }

  const media = getMediaById(parsedId.data);
  if (!media) {
    return NextResponse.json(
      { error: "Mídia não encontrada." },
      { status: 404, headers: rlHeaders }
    );
  }

  // Defense-in-depth media URL verification before returning to client
  if (
    !isSafeMediaUrl(media.audioUrl) ||
    (media.videoUrl && !isSafeMediaUrl(media.videoUrl))
  ) {
    return NextResponse.json(
      { error: "Fonte de mídia rejeitada por validação de segurança." },
      { status: 422, headers: rlHeaders }
    );
  }

  return NextResponse.json(
    { item: media },
    {
      status: 200,
      headers: {
        ...rlHeaders,
        "Cache-Control": "public, max-age=60, stale-while-revalidate=120",
      },
    }
  );
}
