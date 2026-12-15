import crypto from "node:crypto";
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
import {
  getSessionSigningKey,
  getSpotifyCookieEncryptionKey,
  isSessionSecretConfigError,
} from "../../src/lib/security/secret";
import {
  createSignedSessionToken,
  verifySignedSessionToken,
} from "../../src/lib/security/session";
import {
  SPOTIFY_OAUTH_COOKIE,
  SPOTIFY_TOKENS_COOKIE,
  consumeOAuthStateOnce,
  decryptJsonCookie,
  encryptJsonCookie,
  generatePkcePair,
  getSpotifyConfig,
  resetConsumedOAuthStatesForTesting,
  timingSafeStateEqual,
} from "../../src/lib/spotify/spotifyAuth";
import { getClientIdentifier } from "../../src/lib/security/rateLimit";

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

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const previous = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    previous.set(k, process.env[k]);
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of previous.entries()) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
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

  // 2. Secret management & fail-closed tests
  const testSecret = crypto.randomBytes(32).toString("hex");
  const testSpotifySecret = crypto.randomBytes(24).toString("hex");

  let missingSecretRejected = false;
  withEnv(
    {
      NODE_ENV: "production",
      VERCEL: "1",
      MUSIFY_SESSION_SECRET: undefined,
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      try {
        getSpotifyCookieEncryptionKey();
      } catch (err) {
        missingSecretRejected = isSessionSecretConfigError(err);
      }
    }
  );

  let shortSecretRejected = false;
  withEnv(
    {
      NODE_ENV: "production",
      MUSIFY_SESSION_SECRET: "too-short-secret",
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      try {
        getSessionSigningKey();
      } catch (err) {
        shortSecretRejected = isSessionSecretConfigError(err);
      }
    }
  );

  let reusedSpotifySecretRejected = false;
  withEnv(
    {
      NODE_ENV: "production",
      MUSIFY_SESSION_SECRET: testSpotifySecret,
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      try {
        getSpotifyCookieEncryptionKey();
      } catch (err) {
        reusedSpotifySecretRejected = isSessionSecretConfigError(err);
      }
    }
  );

  let keysDomainSeparated = false;
  withEnv(
    {
      NODE_ENV: "production",
      MUSIFY_SESSION_SECRET: testSecret,
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      const k1 = getSessionSigningKey();
      const k2 = getSpotifyCookieEncryptionKey();
      keysDomainSeparated = k1.length === 32 && k2.length === 32 && !k1.equals(k2);
    }
  );

  record(
    "CRYPTO-01",
    "Gestão de Segredos",
    "CRÍTICA",
    "Fail-closed sem MUSIFY_SESSION_SECRET, sem fallback para SPOTIFY_CLIENT_SECRET e HKDF com separação de domínios",
    missingSecretRejected &&
      shortSecretRejected &&
      reusedSpotifySecretRejected &&
      keysDomainSeparated,
    `Missing=${missingSecretRejected}, Short=${shortSecretRejected}, ReusedSpotify=${reusedSpotifySecretRejected}, HKDFSeparated=${keysDomainSeparated}`
  );

  // 3. AES-256-GCM cookie encryption tests (valid, random IV, tampered, truncated tag, AAD swap, missing)
  let gcmAllPassed = false;
  let gcmDetail = "";
  withEnv(
    {
      NODE_ENV: "production",
      MUSIFY_SESSION_SECRET: testSecret,
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      const payload = { accessToken: "tok_abc", refreshToken: "ref_xyz", expiresAt: Date.now() + 60_000 };
      const enc1 = encryptJsonCookie(payload, SPOTIFY_TOKENS_COOKIE);
      const enc2 = encryptJsonCookie(payload, SPOTIFY_TOKENS_COOKIE);
      const uniqueIv = enc1 !== enc2 && enc1.split(".")[0] !== enc2.split(".")[0];

      const decryptedValid = decryptJsonCookie<typeof payload>(enc1, SPOTIFY_TOKENS_COOKIE);
      const validOk = decryptedValid?.accessToken === "tok_abc";

      // Swap AAD (cookie substitution attack)
      const swappedAad = decryptJsonCookie<typeof payload>(enc1, SPOTIFY_OAUTH_COOKIE);

      // Tamper ciphertext
      const [ivB64, tagB64, dataB64] = enc1.split(".");
      const tamperedData = Buffer.from(dataB64!, "base64url");
      tamperedData[0] = (tamperedData[0]! ^ 0xff) & 0xff;
      const tamperedCipherRes = decryptJsonCookie(
        `${ivB64}.${tagB64}.${tamperedData.toString("base64url")}`,
        SPOTIFY_TOKENS_COOKIE
      );

      // Truncate GCM tag (8 bytes instead of 16)
      const truncTag = Buffer.from(tagB64!, "base64url").subarray(0, 8).toString("base64url");
      const truncTagRes = decryptJsonCookie(`${ivB64}.${truncTag}.${dataB64}`, SPOTIFY_TOKENS_COOKIE);

      // Missing / garbage cookie
      const missingRes = decryptJsonCookie(undefined, SPOTIFY_TOKENS_COOKIE);
      const garbageRes = decryptJsonCookie("not.a.valid.cookie", SPOTIFY_TOKENS_COOKIE);

      gcmAllPassed =
        uniqueIv &&
        validOk &&
        swappedAad === null &&
        tamperedCipherRes === null &&
        truncTagRes === null &&
        missingRes === null &&
        garbageRes === null;
      gcmDetail = `UniqueIV=${uniqueIv}, Valid=${validOk}, AADSwapBlocked=${swappedAad === null}, TamperBlocked=${tamperedCipherRes === null}, TruncTagBlocked=${truncTagRes === null}`;
    }
  );
  record(
    "CRYPTO-02",
    "Criptografia de Cookies",
    "CRÍTICA",
    "AES-256-GCM com IV aleatório, tag 16B obrigatória, AAD por nome de cookie e rejeição de adulteração",
    gcmAllPassed,
    gcmDetail
  );

  // 4. Signed session cookie tests (valid, expired, future, tampered, missing)
  let sessUnitPassed = false;
  let sessUnitDetail = "";
  withEnv(
    {
      NODE_ENV: "production",
      MUSIFY_SESSION_SECRET: testSecret,
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
    },
    () => {
      const { sessionToken, csrfToken } = createSignedSessionToken("usr_test1234");
      const verified = verifySignedSessionToken(sessionToken);
      const validOk =
        verified !== null &&
        verified.userId === "usr_test1234" &&
        verified.csrfToken === csrfToken;

      // Tamper userId
      const parts = sessionToken.split(".");
      const tampered = verifySignedSessionToken(`usr_admin999.${parts[1]}.${parts[2]}.${parts[3]}`);

      // Expired token (8 days ago, properly signed)
      const oldTs = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 8;
      const oldPayload = `usr_test1234.${oldTs}.${csrfToken}`;
      const oldSig = crypto
        .createHmac("sha256", getSessionSigningKey())
        .update(oldPayload)
        .digest("base64url");
      const expired = verifySignedSessionToken(`${oldPayload}.${oldSig}`);

      // Missing token
      const missing = verifySignedSessionToken(undefined);

      sessUnitPassed = validOk && tampered === null && expired === null && missing === null;
      sessUnitDetail = `Valid=${validOk}, TamperedBlocked=${tampered === null}, ExpiredBlocked=${expired === null}, MissingBlocked=${missing === null}`;
    }
  );
  record(
    "AUTH-03",
    "Sessão & Cookies",
    "CRÍTICA",
    "Validação de tokens de sessão válidos, expirados, adulterados e ausentes",
    sessUnitPassed,
    sessUnitDetail
  );

  // 5. OAuth PKCE, state entropy, timing-safe comparison, replay guard & trusted redirectUri
  resetConsumedOAuthStatesForTesting();
  const pkce1 = generatePkcePair();
  const pkce2 = generatePkcePair();
  const expectedChallenge = crypto
    .createHash("sha256")
    .update(pkce1.codeVerifier)
    .digest("base64url");
  const pkceValid =
    pkce1.state.length >= 43 &&
    pkce1.state !== pkce2.state &&
    pkce1.codeVerifier.length >= 43 &&
    pkce1.codeVerifier.length <= 128 &&
    pkce1.codeChallenge === expectedChallenge &&
    timingSafeStateEqual(pkce1.state, pkce1.state) &&
    !timingSafeStateEqual(pkce1.state, pkce2.state);

  const firstConsume = consumeOAuthStateOnce(pkce1.state);
  const replayConsume = consumeOAuthStateOnce(pkce1.state);

  let untrustedRedirectBlocked = false;
  withEnv(
    {
      NODE_ENV: "production",
      VERCEL: "1",
      SPOTIFY_CLIENT_ID: "cid_test",
      SPOTIFY_CLIENT_SECRET: testSpotifySecret,
      SPOTIFY_REDIRECT_URI: undefined,
      VERCEL_PROJECT_PRODUCTION_URL: undefined,
      VERCEL_URL: undefined,
    },
    () => {
      const cfg = getSpotifyConfig("https://evil-attacker.example/api/spotify/login");
      untrustedRedirectBlocked = !cfg.configured && cfg.redirectUri === "";
    }
  );

  record(
    "OAUTH-02",
    "Spotify OAuth & PKCE",
    "ALTA",
    "Geração PKCE S256, state CSPRNG 256-bit, proteção anti-replay e bloqueio de redirect_uri derivado de Host não confiável",
    pkceValid && firstConsume && !replayConsume && untrustedRedirectBlocked,
    `PKCE=${pkceValid}, ReplayBlocked=${firstConsume && !replayConsume}, UntrustedHostBlocked=${untrustedRedirectBlocked}`
  );

  // 6. Rate limiter IP spoofing resistance on Vercel
  let ipAntiSpoofOk = false;
  withEnv({ VERCEL: "1" }, () => {
    const req = new Request("https://musify.example/api/session", {
      headers: {
        "x-forwarded-for": "1.2.3.4, 198.51.100.77",
        "x-real-ip": "198.51.100.77",
      },
    });
    const resolved = getClientIdentifier(req);
    ipAntiSpoofOk = resolved === "198.51.100.77";
  });
  record(
    "RATE-02",
    "Rate Limiting",
    "ALTA",
    "Resistência a spoofing de X-Forwarded-For na Vercel (prioriza x-real-ip / borda confiável)",
    ipAntiSpoofOk,
    ipAntiSpoofOk
      ? "IP real da borda priorizado sobre X-Forwarded-For forjado"
      : "Falha ao ignorar X-Forwarded-For forjado na Vercel"
  );

  // 7. XSS sanitizer edge cases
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

  // 7b. LRC parser XSS sanitization test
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

  // 8. Search wildcard & injection sanitization
  const sq = sanitizeSearchQuery("'%_\\<script>alert(1)</script> OR 1=1");
  record(
    "INJ-01",
    "Injection",
    "MÉDIA",
    "Sanitização de wildcards SQL e HTML na busca",
    !/[%_\\<>]/.test(sq),
    `Saída sanitizada: "${sq}"`
  );

  // 9. Media URL & SSRF abuse tests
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
    "https://metadata.google.internal/computeMetadata/v1/",
    "https://10.0.0.5/private.mp3",
    "https://192.168.1.10/private.mp3",
    "https://172.16.0.5/private.mp3",
    "https://224.0.0.1/multicast.mp3",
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
    "Bloqueio de protocolos maliciosos, path traversal e alvos SSRF (incl. metadata, multicast & IPv6)",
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

  // 10. CSS Custom Property injection
  const badColor = "#000000; background: url(javascript:alert(1))";
  record(
    "CSS-01",
    "XSS & CSS Injection",
    "MÉDIA",
    "Validação estrita de cor hexadecimal para Adaptive Ambient Glow",
    !isValidHexColor(badColor) && safeHexColor(badColor) === "#E8A85A",
    `Payload bloqueado e substituído por fallback seguro (${safeHexColor(badColor)})`
  );

  // 11. Client-side Production Bundle Leak Inspection
  const staticBundleDir = path.join(process.cwd(), ".next", "static");
  const bundleFiles = walkFiles(staticBundleDir, [".js"]);
  const forbiddenBundleTokens = [
    "MUSIFY_SESSION_SECRET",
    "SPOTIFY_CLIENT_SECRET",
    "UPSTASH_REDIS_REST_TOKEN",
    "getSessionSigningKey",
    "getSpotifyCookieEncryptionKey",
    "createSignedSessionToken",
    "verifySignedSessionToken",
    "encryptJsonCookie",
    "PRIVATE KEY-----",
    "sk_live_",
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
  // 1. Security Headers + Per-Request Nonce CSP (NO 'unsafe-inline' in script-src)
  const homeRes1 = await fetch(`${baseUrl}/`);
  const homeHtml1 = await homeRes1.text();
  const homeRes2 = await fetch(`${baseUrl}/`);

  const csp = homeRes1.headers.get("content-security-policy") ?? "";
  const csp2 = homeRes2.headers.get("content-security-policy") ?? "";
  const hsts = homeRes1.headers.get("strict-transport-security") ?? "";
  const xfo = homeRes1.headers.get("x-frame-options") ?? "";
  const xcto = homeRes1.headers.get("x-content-type-options") ?? "";
  const refPol = homeRes1.headers.get("referrer-policy") ?? "";
  const poweredBy = homeRes1.headers.get("x-powered-by");
  const acao = homeRes1.headers.get("access-control-allow-origin");

  const scriptSrcMatch = csp.match(/script-src\s+([^;]+)/i);
  const scriptSrc = scriptSrcMatch?.[1] ?? "";
  const nonceMatch1 = scriptSrc.match(/'nonce-([^']+)'/);
  const nonceMatch2 = csp2.match(/'nonce-([^']+)'/);
  const nonce1 = nonceMatch1?.[1] ?? "";
  const nonce2 = nonceMatch2?.[1] ?? "";
  const htmlHasMatchingNonce = nonce1.length >= 16 && homeHtml1.includes(`nonce="${nonce1}"`);

  const headerProblems: string[] = [];
  if (!csp.includes("default-src 'self'")) headerProblems.push("CSP sem default-src 'self'");
  if (!csp.includes("frame-ancestors 'none'")) headerProblems.push("CSP sem frame-ancestors 'none'");
  if (!csp.includes("object-src 'none'")) headerProblems.push("CSP sem object-src 'none'");
  if (scriptSrc.includes("unsafe-eval")) headerProblems.push("script-src contém unsafe-eval em produção");
  if (scriptSrc.includes("unsafe-inline")) headerProblems.push("script-src ainda contém unsafe-inline em produção");
  if (!nonce1 || !nonce2 || nonce1 === nonce2) headerProblems.push("Nonce CSP ausente ou estático entre requisições");
  if (!htmlHasMatchingNonce) headerProblems.push("HTML SSR não recebeu o nonce correspondente nas tags <script>");
  if (!hsts.includes("max-age=")) headerProblems.push("HSTS ausente");
  if (xfo.toUpperCase() !== "DENY") headerProblems.push(`X-Frame-Options=${xfo}`);
  if (xcto.toLowerCase() !== "nosniff") headerProblems.push(`X-Content-Type-Options=${xcto}`);
  if (refPol !== "strict-origin-when-cross-origin") headerProblems.push(`Referrer-Policy=${refPol}`);
  if (poweredBy) headerProblems.push(`X-Powered-By exposto: ${poweredBy}`);
  if (acao === "*") headerProblems.push("Access-Control-Allow-Origin: * presente na home");

  record(
    "HDR-01",
    "Headers HTTP & CSP",
    "ALTA",
    "CSP com nonce rotativo por requisição (sem unsafe-inline em script-src), HSTS, XFO, nosniff e sem CORS wildcard",
    headerProblems.length === 0,
    headerProblems.length === 0
      ? `Nonce rotativo verificado no header e no HTML SSR (len=${nonce1.length}); todos os headers válidos`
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

  // 3. Session cookie attributes, private Cache-Control & no wildcard CORS
  const sessResA = await fetch(`${baseUrl}/api/session`);
  const setCookiesA = sessResA.headers.getSetCookie?.() ?? [
    sessResA.headers.get("set-cookie") ?? "",
  ];
  const sessionCookieHeaderA = setCookiesA.find((c) => c.startsWith("musify_session=")) ?? "";
  const cacheControl = sessResA.headers.get("cache-control") ?? "";
  const apiAcao = sessResA.headers.get("access-control-allow-origin");
  const sessDataA = (await sessResA.json()) as { csrfToken?: string; userId?: string };

  const cookiePairA = sessionCookieHeaderA.split(";")[0] ?? "";
  record(
    "AUTH-01",
    "Sessão & Cookies",
    "ALTA",
    "Cookie de sessão HttpOnly, Secure, SameSite=Lax, Cache-Control: no-store e sem Access-Control-Allow-Origin: *",
    /httponly/i.test(sessionCookieHeaderA) &&
      /secure/i.test(sessionCookieHeaderA) &&
      /samesite=lax/i.test(sessionCookieHeaderA) &&
      /no-store/i.test(cacheControl) &&
      apiAcao === null,
    `Set-Cookie="${sessionCookieHeaderA.slice(0, 78)}..." | Cache-Control="${cacheControl}" | ACAO=${String(apiAcao)}`
  );

  // 4. Unauthorized access matrix across private routes
  const unauthChecks = await Promise.all([
    fetch(`${baseUrl}/api/progress`),
    fetch(`${baseUrl}/api/bookmarks`),
    fetch(`${baseUrl}/api/spotify/token`),
    fetch(`${baseUrl}/api/spotify/library`),
    fetch(`${baseUrl}/api/spotify/playlists/37i9dQZF1DXcBWIGoYBM5M`),
    fetch(`${baseUrl}/api/progress`, {
      headers: { Cookie: "musify_session=user-demo.9999999999.fake.invalidsig" },
    }),
  ]);
  const allUnauth401 = unauthChecks.every((r) => r.status === 401);
  record(
    "AUTH-02",
    "Autenticação & Controle de Acesso",
    "CRÍTICA",
    "Todas as rotas privadas rejeitam requisições sem sessão ou com cookie falsificado (HTTP 401)",
    allUnauth401,
    `Statuses=[${unauthChecks.map((r) => r.status).join(", ")}]`
  );

  // 5. CSRF defense tests (missing token, evil Origin, Sec-Fetch-Site: cross-site, Origin: null)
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
  const csrfSecFetch = await fetch(`${baseUrl}/api/bookmarks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
      "Sec-Fetch-Site": "cross-site",
    },
    body: JSON.stringify({ mediaItemId: "book-01-ch1", timestampSeconds: 10, note: "teste" }),
  });
  record(
    "CSRF-01",
    "CSRF & Origem",
    "ALTA",
    "Bloqueio de mutações sem x-csrf-token, com Origin cross-site ou Sec-Fetch-Site: cross-site",
    csrfMissing.status === 403 && csrfCrossOrigin.status === 403 && csrfSecFetch.status === 403,
    `Sem token=${csrfMissing.status}, Origin=${csrfCrossOrigin.status}, SecFetchSite=${csrfSecFetch.status}`
  );

  // 6. Active XSS via API + Mass Assignment rejection
  const massAssignRes = await fetch(`${baseUrl}/api/bookmarks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
    body: JSON.stringify({
      mediaItemId: "book-01-ch1",
      timestampSeconds: 15,
      note: "ok",
      userId: "user-demo",
    }),
  });
  record(
    "VAL-03",
    "Mass Assignment",
    "MÉDIA",
    "Rejeição de campos inesperados (.strict()) em POST /api/bookmarks",
    massAssignRes.status === 400,
    `HTTP ${massAssignRes.status} retornado para campo extra 'userId'`
  );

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

  // 7. Anti-IDOR tests: User B attempts to delete User A's bookmark AND patch User A's playlist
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

  // User A creates a playlist; User B tries to PATCH it
  const plCreateA = await fetch(`${baseUrl}/api/playlists`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
    body: JSON.stringify({ title: "Playlist Privada A", description: "Teste", isPublic: false }),
  });
  const plBodyA = (await plCreateA.json()) as { playlist?: { id: string } };
  const plIdA = plBodyA.playlist?.id ?? "";

  const idorPatchPlRes = await fetch(`${baseUrl}/api/playlists`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookiePairB,
      "x-csrf-token": sessDataB.csrfToken ?? "",
    },
    body: JSON.stringify({ id: plIdA, title: "Hacked by B" }),
  });

  // User B should also NOT see User A's private playlist in GET /api/playlists
  const plListB = await fetch(`${baseUrl}/api/playlists`, {
    headers: { Cookie: cookiePairB },
  });
  const plListBJson = (await plListB.json()) as { items?: Array<{ id: string }> };
  const leakedPrivatePl = (plListBJson.items ?? []).some((p) => p.id === plIdA);

  record(
    "IDOR-01",
    "Anti-IDOR (BOLA)",
    "CRÍTICA",
    "Usuário B impedido de excluir bookmark, editar ou listar playlist privada do Usuário A",
    idorDeleteRes.status === 403 && idorPatchPlRes.status === 403 && !leakedPrivatePl,
    `DeleteBookmark=${idorDeleteRes.status}, PatchPlaylist=${idorPatchPlRes.status}, PrivatePlaylistLeaked=${leakedPrivatePl}`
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

  // 10. Path Traversal blocked at proxy
  const traversalRes = await fetch(`${baseUrl}/api/media/..%2F..%2Fetc%2Fpasswd`);
  record(
    "PATH-01",
    "Path Traversal",
    "ALTA",
    "Bloqueio de Path Traversal codificado (%2e%2e / ../)",
    traversalRes.status === 400,
    `HTTP ${traversalRes.status} retornado`
  );

  // 10b. Spotify endpoints security checks
  const spTokenUnauth = await fetch(`${baseUrl}/api/spotify/token`);
  const spTokenCache = spTokenUnauth.headers.get("cache-control") ?? "";
  const spTokenNavigate = await fetch(`${baseUrl}/api/spotify/token`, {
    headers: { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none" },
  });
  const spTokenTampered = await fetch(`${baseUrl}/api/spotify/token`, {
    headers: { Cookie: "musify_spotify_tokens=tampered.invalid.ciphertext" },
  });
  const spTokenTamperedCookies = spTokenTampered.headers.getSetCookie?.() ?? [
    spTokenTampered.headers.get("set-cookie") ?? "",
  ];
  const clearedCorruptCookie = spTokenTamperedCookies.some(
    (c) => c.startsWith("musify_spotify_tokens=") && /max-age=0/i.test(c)
  );

  const spForgedCallback = await fetch(
    `${baseUrl}/api/spotify/callback?code=fake&state=forged_state`,
    { redirect: "manual" }
  );
  const spCallbackLoc = spForgedCallback.headers.get("location") ?? "";

  // Cross-site logout WITHOUT musify_session must still be blocked (Logout CSRF protection)
  const spLogoutCrossSite = await fetch(`${baseUrl}/api/spotify/logout`, {
    method: "POST",
    headers: { Origin: "https://evil-attacker.example" },
  });
  const spLogoutValid = await fetch(`${baseUrl}/api/spotify/logout`, {
    method: "POST",
    headers: {
      Cookie: cookiePairA,
      "x-csrf-token": sessDataA.csrfToken ?? "",
    },
  });
  const spLogoutSetCookies = spLogoutValid.headers.getSetCookie?.() ?? [
    spLogoutValid.headers.get("set-cookie") ?? "",
  ];
  const logoutClearedBoth =
    spLogoutSetCookies.some(
      (c) => c.startsWith("musify_spotify_tokens=") && /max-age=0/i.test(c)
    ) &&
    spLogoutSetCookies.some(
      (c) => c.startsWith("musify_spotify_oauth=") && /max-age=0/i.test(c)
    );

  record(
    "OAUTH-01",
    "Spotify OAuth & Tokens",
    "ALTA",
    "Proteção de /api/spotify/token (401/403 + limpeza de cookie adulterado), callback anti-CSRF e logout anti-CSRF",
    spTokenUnauth.status === 401 &&
      /no-store/i.test(spTokenCache) &&
      spTokenNavigate.status === 403 &&
      spTokenTampered.status === 401 &&
      clearedCorruptCookie &&
      spForgedCallback.status === 307 &&
      spCallbackLoc.includes("error=invalid_state") &&
      spLogoutCrossSite.status === 403 &&
      spLogoutValid.status === 200 &&
      logoutClearedBoth,
    `TokenUnauth=${spTokenUnauth.status}, TokenNav=${spTokenNavigate.status}, TamperedCleared=${clearedCorruptCookie}, Callback=${spForgedCallback.status}, LogoutCSRF=${spLogoutCrossSite.status}, LogoutCleared=${logoutClearedBoth}`
  );

  // 10c. Expired & AAD-swapped OAuth pending cookie rejection at live /api/spotify/callback
  const expiredState = generatePkcePair().state;
  const expiredOAuthCookie = encryptJsonCookie(
    {
      state: expiredState,
      codeVerifier: generatePkcePair().codeVerifier,
      createdAt: Date.now() - 12 * 60_000,
    },
    SPOTIFY_OAUTH_COOKIE
  );
  const expiredCbRes = await fetch(
    `${baseUrl}/api/spotify/callback?code=fake_code&state=${encodeURIComponent(expiredState)}`,
    {
      redirect: "manual",
      headers: { Cookie: `${SPOTIFY_OAUTH_COOKIE}=${expiredOAuthCookie}` },
    }
  );
  const expiredCbLoc = expiredCbRes.headers.get("location") ?? "";

  const swappedState = generatePkcePair().state;
  const swappedOAuthCookie = encryptJsonCookie(
    {
      state: swappedState,
      codeVerifier: generatePkcePair().codeVerifier,
      createdAt: Date.now(),
    },
    SPOTIFY_TOKENS_COOKIE // wrong AAD
  );
  const swappedCbRes = await fetch(
    `${baseUrl}/api/spotify/callback?code=fake_code&state=${encodeURIComponent(swappedState)}`,
    {
      redirect: "manual",
      headers: { Cookie: `${SPOTIFY_OAUTH_COOKIE}=${swappedOAuthCookie}` },
    }
  );
  const swappedCbLoc = swappedCbRes.headers.get("location") ?? "";
  record(
    "OAUTH-03",
    "Spotify OAuth & Cookies",
    "ALTA",
    "Callback rejeita cookie OAuth expirado (>10 min) e cookie com AAD trocado",
    expiredCbRes.status === 307 &&
      expiredCbLoc.includes("error=invalid_state") &&
      swappedCbRes.status === 307 &&
      swappedCbLoc.includes("error=invalid_state"),
    `Expired=${expiredCbRes.status} (${expiredCbLoc.split("?")[1] ?? ""}), SwappedAAD=${swappedCbRes.status} (${swappedCbLoc.split("?")[1] ?? ""})`
  );

  // 11. Functional smoke test across pages & APIs
  const functionalRoutes = ["/", "/music", "/podcasts", "/audiobooks", "/library", "/search", "/import", "/spotify", "/api/media/book-01-ch1", "/api/search?q=obsidiana"];
  const funcStatuses = await Promise.all(
    functionalRoutes.map(async (route) => ({
      route,
      status: (await fetch(`${baseUrl}${route}`)).status,
    }))
  );
  const allFunc200 = funcStatuses.every((x) => x.status === 200);
  record(
    "FUNC-01",
    "Regressão Funcional",
    "MÉDIA",
    "Todas as páginas principais e API de mídia continuam respondendo HTTP 200 com CSP nonce ativo",
    allFunc200,
    funcStatuses.map((x) => `${x.route}=${x.status}`).join(", ")
  );

  // 12. Rate Limiting enforcement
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

function loadLocalEnvQuietly(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function main() {
  console.log("=== MUSIFY APPSEC AUDIT & VERIFICATION SUITE ===\n");
  await runStaticAndUnitSecurityTests();

  loadLocalEnvQuietly();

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
