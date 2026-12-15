import { NextResponse } from "next/server";
import { ENRICHED_CATALOG } from "@/data/catalog";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIdentifier,
} from "@/lib/security/rateLimit";
import { searchParamsSchema } from "@/lib/validators/schemas";

export async function GET(request: Request) {
  const ip = getClientIdentifier(request);
  const rl = await checkRateLimit(`search:${ip}`, { limit: 60, windowMs: 60_000 });
  const rlHeaders = buildRateLimitHeaders(rl);

  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Limite de buscas excedido. Aguarde antes de tentar novamente." },
      { status: 429, headers: rlHeaders }
    );
  }

  const url = new URL(request.url);
  const parsed = searchParamsSchema.safeParse({
    q: url.searchParams.get("q") ?? "",
    type: url.searchParams.get("type") ?? "all",
    limit: url.searchParams.get("limit") ?? 24,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Parâmetros de busca inválidos.",
        details: parsed.error.issues.map((i) => i.message),
      },
      { status: 400, headers: rlHeaders }
    );
  }

  const { q, type, limit } = parsed.data;
  const normalizedQuery = q.toLowerCase();

  const matches = ENRICHED_CATALOG.filter((item) => {
    if (type !== "all" && item.type !== type) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      item.title,
      item.creator.name,
      item.collection.title,
      item.genre,
      item.description ?? "",
      ...item.chapters.map((c) => c.title),
      ...(item.lyrics?.lines.map((l) => l.text) ?? []),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  }).slice(0, limit);

  return NextResponse.json(
    {
      query: q,
      type,
      total: matches.length,
      items: matches,
    },
    { status: 200, headers: rlHeaders }
  );
}
