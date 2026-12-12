import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  isSafeMediaUrl,
  isValidHexColor,
  safeHexColor,
  sanitizeSearchQuery,
  sanitizeText,
} from "../../src/lib/security/sanitize";
import { parseLrcContent } from "../../src/lib/media/lrcParser";

interface CheckResult {
  id: string;
  category: string;
  severity: "CRÍTICA" | "ALTA" | "MÉDIA" | "BAIXA";
  title: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function record(
  id: string,
  category: string,
  severity: CheckResult["severity"],
  title: string,
  passed: boolean,
  detail: string
) {
  results.push({ id, category, severity, title, passed, detail });
  const icon = passed ? "PASS" : "FAIL";
  console.log(`[${icon}] (${severity}) ${id} — ${title}: ${detail}`);
}

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

async function waitForServer(baseUrl: string, timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/search?q=obsidiana`);
      if (res.status < 500) return;
    } catch {
      // Wait for server startup
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Servidor de produção não iniciou dentro do tempo limite.");
}

async function runStaticAndUnitSecurityTests() {
  // 1. Static source scan (no dangerouslySetInnerHTML / eval / new Function / innerHTML)
  const srcFiles = walkFiles(path.join(process.cwd(), "src"), [".ts", ".tsx"]);
  const dangerousPatterns = [
    { name: "dangerouslySetInnerHTML", re: /\bdangerouslySetInnerHTML\b/ },
    { name: "eval()", re: /\beval\s*\(/ },
    { name: "new Function()", re: /\bnew\s+Function\s*\(/ },
    { name: ".innerHTML", re: /\.innerHTML\s*=/ },
  ];
  const staticHits: string[] = [];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const pat of dangerousPatterns) {
      if (pat.re.test(content)) {
        staticHits.push(`${path.relative(process.cwd(), file)} (${pat.name})`);
      }
    }
  }
  record(
    "SAST-01",
    "Análise Estática",
    "CRÍTICA",
    "Ausência de sinks XSS/RCE perigosos no código-fonte",
    staticHits.length === 0,
    staticHits.length === 0
      ? `${srcFiles.length} arquivos auditados, 0 sinks perigosos`
      : `Encontrados: ${staticHits.join(", ")}`
  );

  // 2. XSS sanitizer edge cases
  const xssPayloads = [
    { input: "<img src=x onerror=alert(1)>", label: "img onerror clássico" },
    { input: "<svg/onload=alert(1)>", label: "svg onload" },
    { input: "<img src=x onerror=alert(1)", label: "tag não fechada (unclosed tag bypass)" },
    { input: "<<script>alert(1)//<</script>", label: "tag aninhada ofuscada" },
    { input: "javascript:alert(document.cookie)", label: "esquema javascript:" },
  ];
  const failedXss: string[] = [];
  for (const tc of xssPayloads) {
    const out = sanitizeText(tc.input, 500);
    if (/[<>]/.test(out) || /onerror\s*=|onload\s*=|javascript:/i.test(out)) {
      failedXss.push(`${tc.label} => "${out}"`);
    }
  }
  record(
    "XSS-01",
    "XSS & Sanitização",
    "ALTA",
    "Sanitização rigorosa de payloads XSS (incluindo tags não fechadas e aninhadas)",
    failedXss.length === 0,
    failedXss.length === 0
      ? "Todos os 5 vetores neutralizados sem '<', '>', event handlers ou esquemas perigosos"
      : `Falhas: ${failedXss.join(" | ")}`
  );

  // 2b. LRC parser XSS sanitization test
  const maliciousLrc = `[00:05.20]<img src=x onerror=alert(1)> Verso seguro
[00:10.00]<<script>alert(1)//<</script>Segunda linha`;
  const parsedLrc = parseLrcContent(maliciousLrc);
  const lrcSafe =
    parsedLrc.length === 2 &&
    parsedLrc.every(
      (line) => !/[<>]/.test(line.text) && !/onerror|script/i.test(line.text)
    );
  record(
    "XSS-03",
    "XSS & Sanitização",
    "ALTA",
    "Parser de letras .lrc neutraliza XSS em timestamps e versos",
    lrcSafe,
    lrcSafe
      ? `2 linhas sanitizadas: "${parsedLrc[0]?.text}" | "${parsedLrc[1]?.text}"`
      : `Falha no parser LRC: ${JSON.stringify(parsedLrc)}`
  );

  // 3. Search wildcard & injection sanitization
  const sq = sanitizeSearchQuery("'%_\\<script>alert(1)</script> OR 1=1");
  record(
    "INJ-01",
    "Injection",
    "MÉDIA",
    "Sanitização de wildcards SQL e HTML na busca",
    !/[%_\\<>]/.test(sq),
    `Saída sanitizada: "${sq}"`
  );

  // 4. Media URL & SSRF abuse tests
  const maliciousUrls = [
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "http://cdn.example.com/audio.mp3",
    "//evil.com/audio.mp3",
    "/media/audio/../../etc/passwd",
    "https://127.0.0.1/internal.mp3",
    "https://localhost/internal.mp3",
    "https://localhost./internal.mp3",
    "https://169.254.169.254/latest/meta-data/",
    "https://10.0.0.5/private.mp3",
    "https://192.168.1.10/private.mp3",
    "https://172.16.0.5/private.mp3",
    "https://[::1]/loopback.mp3",
    "https://[0:0:0:0:0:0:0:1]/loopback.mp3",
    "https://[::ffff:7f00:1]/mapped.mp3",
    "https://2130706433/decimal-loopback.mp3",
  ];
  const bypassedUrls = maliciousUrls.filter((u) => isSafeMediaUrl(u));
  record(
    "URL-01",
    "Media/URL Abuse & SSRF",
    "ALTA",
    "Bloqueio de protocolos maliciosos, path traversal e alvos SSRF (incl. trailing dot & IPv6)",
    bypassedUrls.length === 0,
    bypassedUrls.length === 0
      ? `Todas as ${maliciousUrls.length} URLs maliciosas bloqueadas`
      : `URLs que passaram indevidamente: ${bypassedUrls.join(", ")}`
  );

  // Valid URLs still allowed
  const validUrls = ["/media/audio/track-01.mp3", "https://cdn.musify.example/track.mp3"];
  const rejectedValid = validUrls.filter((u) => !isSafeMediaUrl(u));
  record(
    "URL-02",
    "Media/URL Abuse & SSRF",
    "BAIXA",
    "Aceitação de URLs legítimas (relativas / e HTTPS público)",
    rejectedValid.length === 0,
    rejectedValid.length === 0
      ? "URLs seguras aceitas corretamente"
      : `Rejeitadas indevidamente: ${rejectedValid.join(", ")}`
  );

  // 5. CSS Custom Property injection
  const badColor = "#000000; background: url(javascript:alert(1))";
  record(
    "CSS-01",
    "XSS & CSS Injection",
    "MÉDIA",
    "Validação estrita de cor hexadecimal para Adaptive Ambient Glow",
    !isValidHexColor(badColor) && safeHexColor(badColor) === "#E8A85A",
    `Payload bloqueado e substituído por fallback seguro (${safeHexColor(badColor)})`
  );

  // 6. Client-side Production Bundle Leak Inspection
  const staticBundleDir = path.join(process.cwd(), ".next", "static");
  const bundleFiles = walkFiles(staticBundleDir, [".js"]);
  const forbiddenBundleTokens = [
    "MUSIFY_SESSION_SECRET",
    "SPOTIFY_CLIENT_SECRET",
    "EPHEMERAL_DEV_SECRET",
    "EPHEMERAL_FALLBACK_KEY",
    "createSignedSessionToken",
    "verifySignedSessionToken",
    "encryptJsonCookie",
    "PRIVATE KEY-----",
    "sk_live_",
    "/api/admin",
  ];
  const bundleLeaks: string[] = [];
  for (const file of bundleFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const token of forbiddenBundleTokens) {
      if (content.includes(token)) {
        bundleLeaks.push(`${path.basename(file)} contém "${token}"`);
      }
    }
  }
  record(
    "LEAK-01",
    "Vazamento Client-Side",
    "CRÍTICA",
    "Inspeção do bundle de produção (.next/static) por segredos e funções server-only",
    bundleFiles.length > 0 && bundleLeaks.length === 0,
    bundleFiles.length === 0
      ? "Pasta .next/static não encontrada (execute npm run build primeiro)"
      : bundleLeaks.length === 0
        ? `${bundleFiles.length} chunks client-side auditados, 0 vazamentos`
        : `Vazamentos: ${bundleLeaks.join(", ")}`
  );
}

async function runLiveHttpSecurityTests(baseUrl: string) {
  // 1. Security Headers inspection on "/"
  const homeRes = await fetch(`${baseUrl}/`);
  const csp = homeRes.headers.get("content-security-policy") ?? "";
  const hsts = homeRes.headers.get("strict-transport-security") ?? "";
  const xfo = homeRes.headers.get("x-frame-options") ?? "";
  const xcto = homeRes.headers.get("x-content-type-options") ?? "";
  const refPol = homeRes.headers.get("referrer-policy") ?? "";
  const poweredBy = homeRes.headers.get("x-powered-by");

  const headerProblems: string[] = [];
  if (!csp.includes("default-src 'self'")) headerProblems.push("CSP sem default-src 'self'");
  if (!csp.includes("frame-ancestors 'none'")) headerProblems.push("CSP sem frame-ancestors 'none'");
  if (!csp.includes("object-src 'none'")) headerProblems.push("CSP sem object-src 'none'");
  if (csp.includes("unsafe-eval")) headerProblems.push("CSP contém unsafe-eval em produção");
  if (!hsts.includes("max-age=")) headerProblems.push("HSTS ausente");
  if (xfo.toUpperCase() !== "DENY") headerProblems.push(`X-Frame-Options=${xfo}`);
  if (xcto.toLowerCase() !== "nosniff") headerProblems.push(`X-Content-Type-Options=${xcto}`);
  if (refPol !== "strict-origin-when-cross-origin") headerProblems.push(`Referrer-Policy=${refPol}`);
  if (poweredBy) headerProblems.push(`X-Powered-By exposto: ${poweredBy}`);

  record(
    "HDR-01",
    "Headers HTTP & CSP",
    "ALTA",
    "Presença e rigor de CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy e ocultação de X-Powered-By",
    headerProblems.length === 0,
    headerProblems.length === 0
      ? "Todos os headers obrigatórios validados em produção"
      : headerProblems.join("; ")
  );

  // 2. Malformed Cookie DoS test (invalid URI encoding)
  const badCookieRes = await fetch(`${baseUrl}/api/session`, {
    headers: { Cookie: "musify_session=%E0%A4%A; broken=%ZZ" },
  });
  record(
    "DOS-01",
    "Resiliência & Parsing",
    "ALTA",
    "Cookie com percent-encoding malformado não deve gerar HTTP 500",
    badCookieRes.status !== 500,
    `HTTP ${badCookieRes.status} recebido`
  );

  // 3. Session cookie attributes & private Cache-Control
  const sessResA = await fetch(`${baseUrl}/api/session`);
  const setCookiesA = sessResA.headers.getSetCookie?.() ?? [
    sessResA.headers.get("set-cookie") ?? "",
  ];
  const sessionCookieHeaderA = setCookiesA.find((c) => c.startsWith("musify_session=")) ?? "";
  const cacheControl = sessResA.headers.get("cache-control") ?? "";
  const sessDataA = (await sessResA.json()) as { csrfToken?: string; userId?: string };

  const cookiePairA = sessionCookieHeaderA.split(";")[0] ?? "";
  record(
    "AUTH-01",
    "Sessão & Cookies",
    "ALTA",
    "Cookie de sessão HttpOnly, SameSite=Lax e Cache-Control: no-store",
    /httponly/i.test(sessionCookieHeaderA) &&
      /samesite=lax/i.test(sessionCookieHeaderA) &&
      /no-store/i.test(cacheControl),
    `Set-Cookie="${sessionCookieHeaderA.slice(0, 72)}..." | Cache-Control="${cacheControl}"`
  );

  // 4. Forged session cookie rejection
  const forgedRes = await fetch(`${baseUrl}/api/progress`, {
    headers: { Cookie: "musify_session=user-demo.9999999999.fake.invalidsig" },
  });
  record(
    "AUTH-02",
    "Sessão & Cookies",
    "CRÍTICA",
    "Rejeição de cookie de sessão falsificado (HMAC inválido)",
    forgedRes.status === 401,
    `HTTP ${forgedRes.status} retornado`
  );

  // 5. CSRF defense tests (missing token, wrong token, evil Origin)
  const csrfMissing = await fetch(`${baseUrl}/api/bookmarks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
    },
    body: JSON.stringify({ mediaItemId: "book-01-ch1", timestampSeconds: 10, note: "teste" }),
  });
  const csrfCrossOrigin = await fetch(`${baseUrl}/api/bookmarks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
      Origin: "https://evil-attacker.example",
    },
    body: JSON.stringify({ mediaItemId: "book-01-ch1", timestampSeconds: 10, note: "teste" }),
  });
  record(
    "CSRF-01",
    "CSRF & Origem",
    "ALTA",
    "Bloqueio de mutações sem x-csrf-token ou com Origin cross-site",
    csrfMissing.status === 403 && csrfCrossOrigin.status === 403,
    `Sem token=${csrfMissing.status}, Origin malicioso=${csrfCrossOrigin.status}`
  );

  // 6. Active XSS via API (Bookmark & Playlist creation with <img src=x onerror=alert(1)>)
  const bmCreateRes = await fetch(`${baseUrl}/api/bookmarks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
    body: JSON.stringify({
      mediaItemId: "book-01-ch1",
      timestampSeconds: 15,
      note: "<img src=x onerror=alert(1)> Nota legítima",
    }),
  });
  const bmCreatedBody = (await bmCreateRes.json()) as {
    bookmark?: { id: string; note: string };
  };
  const sanitizedNote = bmCreatedBody.bookmark?.note ?? "";
  record(
    "XSS-02",
    "XSS & Sanitização",
    "ALTA",
    "POST /api/bookmarks neutraliza payload <img src=x onerror=alert(1)>",
    bmCreateRes.status === 201 &&
      !sanitizedNote.includes("<") &&
      !sanitizedNote.includes("onerror"),
    `HTTP ${bmCreateRes.status}, nota persistida="${sanitizedNote}"`
  );

  // 7. Anti-IDOR test: User B attempts to delete User A's bookmark and modify User A's playlist
  const sessResB = await fetch(`${baseUrl}/api/session`);
  const setCookiesB = sessResB.headers.getSetCookie?.() ?? [
    sessResB.headers.get("set-cookie") ?? "",
  ];
  const cookiePairB =
    (setCookiesB.find((c) => c.startsWith("musify_session=")) ?? "").split(";")[0] ?? "";
  const sessDataB = (await sessResB.json()) as { csrfToken?: string };

  const bmIdA = bmCreatedBody.bookmark?.id ?? "";
  const idorDeleteRes = await fetch(
    `${baseUrl}/api/bookmarks?id=${encodeURIComponent(bmIdA)}`,
    {
      method: "DELETE",
      headers: {
        Cookie: cookiePairB,
        "x-csrf-token": sessDataB.csrfToken ?? "",
      },
    }
  );
  record(
    "IDOR-01",
    "Anti-IDOR (BOLA)",
    "CRÍTICA",
    "Usuário B impedido de excluir marcador pertencente ao Usuário A",
    idorDeleteRes.status === 403,
    `HTTP ${idorDeleteRes.status} retornado para tentativa cross-user`
  );

  // 8. Public playlists must NOT expose internal userId of other users
  const plListRes = await fetch(`${baseUrl}/api/playlists`);
  const plListBody = (await plListRes.json()) as {
    items?: Array<Record<string, unknown>>;
  };
  const exposesUserId = (plListBody.items ?? []).some(
    (item) => typeof item.userId === "string" && item.userId.length > 0
  );
  record(
    "INFO-01",
    "Exposição de Dados",
    "MÉDIA",
    "GET /api/playlists não deve expor userId interno de proprietários",
    !exposesUserId,
    exposesUserId
      ? "Campo userId exposto na listagem pública de playlists"
      : "userId interno omitido (exposto apenas isOwner)"
  );

  // 9. Oversized payload & invalid type validation
  const giantRes = await fetch(`${baseUrl}/api/playlists`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
    body: JSON.stringify({ title: "A".repeat(30_000), description: "x" }),
  });
  const badTypesRes = await fetch(`${baseUrl}/api/progress`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
    body: JSON.stringify({
      mediaItemId: "book-01-ch1",
      collectionId: "col-book-estrelas",
      positionSeconds: -500,
      playbackRate: 99,
    }),
  });
  const searchGiantRes = await fetch(
    `${baseUrl}/api/search?q=${"X".repeat(250)}&type=invalid_enum`
  );
  record(
    "VAL-01",
    "Validação & DoS",
    "ALTA",
    "Rejeição de payloads gigantes (413), tipos/limites inválidos (400) e enum inválido (400)",
    giantRes.status === 413 && badTypesRes.status === 400 && searchGiantRes.status === 400,
    `Giant=${giantRes.status}, BadProgress=${badTypesRes.status}, BadSearch=${searchGiantRes.status}`
  );

  // 9b. LRCLIB lyrics proxy validation (reject empty/oversized trackName)
  const lyricsBadRes = await fetch(
    `${baseUrl}/api/lyrics/search?trackName=${"Z".repeat(300)}`
  );
  const lyricsEmptyRes = await fetch(`${baseUrl}/api/lyrics/search?trackName=`);
  record(
    "VAL-02",
    "Validação & Proxy",
    "MÉDIA",
    "GET /api/lyrics/search rejeita parâmetros vazios ou gigantes (400)",
    lyricsBadRes.status === 400 && lyricsEmptyRes.status === 400,
    `Giant=${lyricsBadRes.status}, Empty=${lyricsEmptyRes.status}`
  );

  // 10. Path Traversal blocked at middleware
  const traversalRes = await fetch(`${baseUrl}/api/media/..%2F..%2Fetc%2Fpasswd`);
  record(
    "PATH-01",
    "Path Traversal",
    "ALTA",
    "Bloqueio de Path Traversal codificado (%2e%2e / ../)",
    traversalRes.status === 400,
    `HTTP ${traversalRes.status} retornado`
  );

  // 10b. Spotify endpoints security checks (unauth token=401 + no-store, forged OAuth callback state rejected)
  const spTokenUnauth = await fetch(`${baseUrl}/api/spotify/token`);
  const spTokenCache = spTokenUnauth.headers.get("cache-control") ?? "";
  const spForgedCallback = await fetch(
    `${baseUrl}/api/spotify/callback?code=fake&state=forged_state`,
    { redirect: "manual" }
  );
  const spCallbackLoc = spForgedCallback.headers.get("location") ?? "";
  record(
    "OAUTH-01",
    "Spotify OAuth & Tokens",
    "ALTA",
    "Proteção de /api/spotify/token (401 + no-store) e rejeição de state forjado no callback",
    spTokenUnauth.status === 401 &&
      /no-store/i.test(spTokenCache) &&
      spForgedCallback.status === 307 &&
      spCallbackLoc.includes("error="),
    `TokenUnauth=${spTokenUnauth.status} (${spTokenCache}), ForgedCallback=${spForgedCallback.status} -> ${spCallbackLoc}`
  );

  // 11. Rate Limiting enforcement
  let hit429 = false;
  let hasRetryAfter = false;
  for (let i = 0; i < 36; i++) {
    const r = await fetch(`${baseUrl}/api/session`, {
      headers: { "x-forwarded-for": "203.0.113.99" },
    });
    if (r.status === 429) {
      hit429 = true;
      hasRetryAfter = Boolean(r.headers.get("retry-after"));
      break;
    }
  }
  record(
    "RATE-01",
    "Rate Limiting",
    "MÉDIA",
    "Enforce de HTTP 429 + Retry-After sob rajada de requisições",
    hit429 && hasRetryAfter,
    hit429 ? `429 acionado com Retry-After=${hasRetryAfter}` : "Rate limit não foi acionado"
  );
}

async function main() {
  console.log("=== MUSIFY RED TEAM SECURITY AUDIT ===\n");
  await runStaticAndUnitSecurityTests();

  const port = 3457;
  const baseUrl = `http://127.0.0.1:${port}`;
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");

  const server = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: "pipe",
  });

  try {
    await waitForServer(baseUrl);
    await runLiveHttpSecurityTests(baseUrl);
  } finally {
    server.kill("SIGTERM");
  }

  const failed = results.filter((r) => !r.passed);
  console.log("\n=== RESUMO DA AUDITORIA ===");
  console.log(`Total de testes: ${results.length}`);
  console.log(`Aprovados: ${results.length - failed.length}`);
  console.log(`Falhas/Vulnerabilidades detectadas: ${failed.length}`);

  if (failed.length > 0) {
    console.log("\nVulnerabilidades a corrigir:");
    for (const f of failed) {
      console.log(`- [${f.severity}] ${f.id} (${f.category}): ${f.title} -> ${f.detail}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Erro fatal na auditoria:", err);
  process.exit(1);
});
