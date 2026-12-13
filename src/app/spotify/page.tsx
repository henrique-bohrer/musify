"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Heart,
  ListMusic,
  Loader2,
  LogOut,
  Pause,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { GlassPanel } from "@/components/design-system";
import { ensureClientSession } from "@/lib/api/clientSync";
import { formatDuration, resolveSafeMediaUrl } from "@/lib/security/sanitize";
import type { MappedSpotifyPlaylistSummary } from "@/lib/spotify/spotifyMapper";
import {
  spotifyWebPlayback,
  type SpotifyEngineSnapshot,
} from "@/lib/spotify/webPlaybackEngine";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { EnrichedMediaItem } from "@/types/media";

interface SpotifyStatusResponse {
  configured: boolean;
  connected: boolean;
  redirectUri: string;
  apiError?: string;
  missing?: {
    clientId: boolean;
    clientSecret: boolean;
  };
  profile?: {
    displayName: string;
    product: string;
    isPremium: boolean;
    imageUrl: string;
  };
}

function describeOAuthError(code: string, redirectUri: string): string {
  if (code === "access_denied") {
    return "Autorização cancelada no Spotify. Clique em 'Conectar com Spotify' novamente para autorizar.";
  }
  if (code === "invalid_state") {
    return "Sessão OAuth expirada ou inválida. Recarregue esta página e clique em Conectar novamente.";
  }
  if (code === "not_configured") {
    return "Credenciais do Spotify não configuradas nas variáveis de ambiente do servidor.";
  }
  if (code.startsWith("token_exchange_failed")) {
    return `O Spotify recusou a troca do código (${code}). Confirme no Spotify Developer Dashboard se a Redirect URI cadastrada é exatamente ${redirectUri} e se o Client Secret está correto.`;
  }
  return `Não foi possível concluir a conexão com o Spotify (${code}).`;
}

export default function SpotifyPage() {
  const [status, setStatus] = useState<SpotifyStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [loadingPlaylistId, setLoadingPlaylistId] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<MappedSpotifyPlaylistSummary[]>([]);
  const [likedTracks, setLikedTracks] = useState<EnrichedMediaItem[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] =
    useState<MappedSpotifyPlaylistSummary | null>(null);
  const [selectedTracks, setSelectedTracks] = useState<EnrichedMediaItem[]>([]);
  const [connectedBanner, setConnectedBanner] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const [sdkState, setSdkState] = useState<SpotifyEngineSnapshot>(() =>
    spotifyWebPlayback.getSnapshot()
  );

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const registerSpotifyItems = usePlayerStore((s) => s.registerSpotifyItems);
  const importSpotifyPlaylist = usePlayerStore((s) => s.importSpotifyPlaylist);

  // Subscribe to Spotify Web Playback SDK state
  useEffect(() => {
    return spotifyWebPlayback.subscribe(setSdkState);
  }, []);

  const handleSelectPlaylist = useCallback(
    async (pl: MappedSpotifyPlaylistSummary) => {
      setSelectedPlaylist(pl);
      setLoadingPlaylistId(pl.id);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/spotify/playlists/${encodeURIComponent(pl.id)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
          }
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setErrorMsg(
            err.error ?? "Não foi possível carregar as faixas desta playlist."
          );
          return;
        }
        const data = (await res.json()) as { tracks?: EnrichedMediaItem[] };
        const tracks = data.tracks ?? [];
        setSelectedTracks(tracks);
        if (tracks.length > 0) {
          registerSpotifyItems(tracks);
        }
      } finally {
        setLoadingPlaylistId(null);
      }
    },
    [registerSpotifyItems]
  );

  const loadSpotifyLibrary = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      const res = await fetch("/api/spotify/library", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(
          err.error ?? "Não foi possível carregar sua biblioteca do Spotify."
        );
        return;
      }
      const data = (await res.json()) as {
        playlists?: MappedSpotifyPlaylistSummary[];
        likedTracks?: EnrichedMediaItem[];
        warnings?: string[];
      };
      const loadedPlaylists = data.playlists ?? [];
      const loadedLiked = data.likedTracks ?? [];

      setPlaylists(loadedPlaylists);
      setLikedTracks(loadedLiked);
      if (loadedLiked.length > 0) {
        registerSpotifyItems(loadedLiked);
      }
      if (data.warnings && data.warnings.length > 0) {
        setErrorMsg(data.warnings.join(" "));
      }
      // Automatically open first playlist so user immediately sees tracks right on this page
      if (loadedPlaylists.length > 0) {
        void handleSelectPlaylist(loadedPlaylists[0]!);
      }
    } catch {
      setErrorMsg("Erro de rede ao consultar sua biblioteca do Spotify.");
    } finally {
      setLoadingLibrary(false);
    }
  }, [registerSpotifyItems, handleSelectPlaylist]);

  useEffect(() => {
    let cancelled = false;

    // Inspect OAuth callback query parameters (?connected=1 or ?error=...)
    const params = new URLSearchParams(window.location.search);
    const justConnected = params.get("connected") === "1";
    const oauthErr = params.get("error");
    if (justConnected || oauthErr) {
      window.history.replaceState({}, "", "/spotify");
    }

    fetch("/api/spotify/status", {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((res) => res.json() as Promise<SpotifyStatusResponse>)
      .then((data) => {
        if (cancelled) return;
        setStatus(data);

        if (oauthErr) {
          setErrorMsg(describeOAuthError(oauthErr, data.redirectUri));
        } else if (data.apiError) {
          setErrorMsg(data.apiError);
        }

        if (data.connected) {
          setConnectedBanner(
            justConnected
              ? `Conexão com o Spotify concluída com sucesso! Bem-vindo(a), ${data.profile?.displayName ?? "ouvinte"}. Suas músicas e playlists estão listadas abaixo.`
              : `Conta Spotify conectada com sucesso (${data.profile?.displayName ?? "Spotify"}).`
          );
          void loadSpotifyLibrary();
          // Always initialize Web Playback SDK when connected (Spotify Feb 2026 removed `product` from /v1/me)
          void spotifyWebPlayback.connect(usePlayerStore.getState().volume);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg("Não foi possível verificar o status da integração Spotify.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [loadSpotifyLibrary]);

  const handleDisconnect = async () => {
    const csrf = await ensureClientSession();
    await fetch("/api/spotify/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: csrf ? { "x-csrf-token": csrf } : {},
    });
    spotifyWebPlayback.disconnect();
    setPlaylists([]);
    setLikedTracks([]);
    setSelectedPlaylist(null);
    setSelectedTracks([]);
    setConnectedBanner(null);
    setFeedback("Conta Spotify desconectada com segurança.");
    setStatus((prev) =>
      prev ? { ...prev, connected: false, profile: undefined } : prev
    );
  };

  const handlePlaySpotifyTrack = (
    track: EnrichedMediaItem,
    group: EnrichedMediaItem[]
  ) => {
    registerSpotifyItems(group);
    if (currentTrackId === track.id) {
      togglePlay();
    } else {
      playTrack(track.id, { queueIds: group.map((t) => t.id) });
    }
  };

  const handleImportCollectionToMusify = (
    title: string,
    description: string,
    coverUrl: string,
    tracks: EnrichedMediaItem[]
  ) => {
    const created = importSpotifyPlaylist(title, description, coverUrl, tracks);
    if (created) {
      setFeedback(
        `Playlist "${created.title}" (${tracks.length} faixas) importada para a sua Biblioteca do Musify!`
      );
    }
  };

  const redirectUri =
    status?.redirectUri ?? "http://127.0.0.1:3000/api/spotify/callback";
  const isHostedProduction =
    !redirectUri.includes("127.0.0.1") && !redirectUri.includes("localhost");

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#1DB954]">
            Integração Spotify
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Sua Conta Spotify
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#A1A1AA]">
            Acesse suas playlists e músicas curtidas e ouça direto pelo Musify.
          </p>
        </div>

        {status?.connected && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingLibrary}
              onClick={() => void loadSpotifyLibrary()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition hover:bg-white/12 disabled:opacity-50"
            >
              <RefreshCw
                className={loadingLibrary ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"}
              />
              Atualizar músicas
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-white transition hover:bg-rose-500/20 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              Desconectar
            </button>
          </div>
        )}
      </header>

      {/* Prominent Success Connection Alert */}
      {connectedBanner && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3.5 text-sm text-emerald-100 shadow-lg shadow-emerald-950/30"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <div>
              <p className="font-semibold text-white">Spotify conectado com sucesso!</p>
              <p className="mt-0.5 text-xs text-emerald-100/90">{connectedBanner}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setConnectedBanner(null)}
            className="rounded-lg p-1 text-emerald-200/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/12 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {(errorMsg || sdkState.error) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-100"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span>{errorMsg || sdkState.error}</span>
        </div>
      )}

      {/* Loading state */}
      {loadingStatus && (
        <GlassPanel variant="surface" className="flex items-center gap-3 p-6 text-sm text-[#9CA4B8]">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
          Verificando configuração e sessão Spotify...
        </GlassPanel>
      )}

      {/* Setup instructions when credentials are not configured yet */}
      {!loadingStatus && status && !status.configured && (
        <GlassPanel variant="elevated" className="space-y-5 p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                {isHostedProduction
                  ? "Ative o Spotify nas Variáveis de Ambiente da Vercel"
                  : "Configure suas credenciais do Spotify em 3 passos"}
              </h2>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Compatível com todos os planos do Spotify (Free, Universitário, Duo, Family e Individual). Assim que as credenciais estiverem ativas no servidor, o botão <strong>Conectar com Spotify</strong> aparece aqui automaticamente.
              </p>
              {status.missing && (
                <div className="mt-2.5 flex flex-wrap gap-2 text-[11px]">
                  <span
                    className={[
                      "rounded-md px-2 py-0.5 font-mono",
                      status.missing.clientId
                        ? "bg-amber-500/15 text-amber-200"
                        : "bg-emerald-500/15 text-emerald-200",
                    ].join(" ")}
                  >
                    Client ID: {status.missing.clientId ? "ausente no servidor" : "configurado"}
                  </span>
                  <span
                    className={[
                      "rounded-md px-2 py-0.5 font-mono",
                      status.missing.clientSecret
                        ? "bg-amber-500/15 text-amber-200"
                        : "bg-emerald-500/15 text-emerald-200",
                    ].join(" ")}
                  >
                    Client Secret: {status.missing.clientSecret ? "ausente no servidor" : "configurado"}
                  </span>
                </div>
              )}
            </div>
          </div>

          <ol className="space-y-3 text-xs text-[#D4D4D8]">
            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="font-semibold text-white">
                1. Cadastre esta Redirect URI no Spotify Developer Dashboard
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 font-mono text-xs text-emerald-200">
                  {redirectUri}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(redirectUri);
                    setCopiedUri(true);
                    window.setTimeout(() => setCopiedUri(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/8 px-2.5 py-1.5 text-[11px] text-white hover:bg-white/15"
                >
                  <Copy className="h-3 w-3" />
                  {copiedUri ? "Copiado!" : "Copiar"}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-[#A1A1AA]">
                Abra{" "}
                <a
                  href="https://developer.spotify.com/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-300 underline hover:text-emerald-200"
                >
                  developer.spotify.com/dashboard
                  <ExternalLink className="h-3 w-3" />
                </a>{" "}
                → selecione seu app → <strong>Settings → Redirect URIs</strong> → adicione a URL acima e salve.
              </p>
            </li>

            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="font-semibold text-white">
                {isHostedProduction
                  ? "2. Adicione as variáveis em Vercel → Project Settings → Environment Variables"
                  : "2. Preencha o arquivo .env.local na raiz do projeto"}
              </p>
              <p className="mt-1.5 text-[11px] text-[#A1A1AA]">
                {isHostedProduction
                  ? "Cadastre as 4 variáveis de ambiente listadas no .env.example (Client ID, Client Secret, Redirect URI acima e uma chave de sessão de 32+ caracteres) marcando o ambiente Production."
                  : "Copie .env.example para .env.local, preencha seu Client ID, Client Secret, Redirect URI e chave de sessão."}
              </p>
            </li>

            <li className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <p className="font-semibold text-white">
                {isHostedProduction
                  ? "3. Faça um Redeploy na Vercel para aplicar as variáveis"
                  : "3. Reinicie o servidor local (npm run dev)"}
              </p>
              <p className="mt-1.5 text-[11px] text-[#A1A1AA]">
                {isHostedProduction
                  ? "Na aba Deployments da Vercel, clique nos três pontos do último deploy → Redeploy. Depois recarregue esta página e o botão verde Conectar com Spotify aparecerá."
                  : "Depois de reiniciar, acesse http://127.0.0.1:3000/spotify para clicar em Conectar com Spotify."}
              </p>
            </li>
          </ol>
        </GlassPanel>
      )}

      {/* Connect CTA when configured but not logged in */}
      {!loadingStatus && status?.configured && !status.connected && (
        <GlassPanel variant="elevated" className="space-y-4 p-6">
          <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                Credenciais configuradas — pronto para conectar!
              </h2>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Compatível com todos os planos do Spotify (Free, Universitário, Duo, Family e Individual).
              </p>
            </div>
            <a
              href="/api/spotify/login"
              className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#1DB954] px-6 py-3 text-sm font-semibold text-[#0B0D12] shadow-lg transition hover:brightness-110"
            >
              <Radio className="h-4 w-4" />
              Conectar com Spotify
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3 text-[11px] text-[#A1A1AA]">
            <span>Redirect URI ativa no servidor:</span>
            <code className="rounded bg-black/40 px-2 py-0.5 font-mono text-emerald-200">
              {redirectUri}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(redirectUri);
                setCopiedUri(true);
                window.setTimeout(() => setCopiedUri(false), 2000);
              }}
              className="inline-flex items-center gap-1 rounded border border-white/12 bg-white/6 px-2 py-0.5 text-[11px] text-white hover:bg-white/12"
            >
              <Copy className="h-3 w-3" />
              {copiedUri ? "Copiado!" : "Copiar"}
            </button>
          </div>
        </GlassPanel>
      )}

      {/* Connected Profile + BOTH Playlists and Liked Songs right on this screen */}
      {!loadingStatus && status?.connected && status.profile && (
        <div className="space-y-8">
          {/* Profile & Connection Status Summary */}
          <GlassPanel variant="surface" className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-center gap-3.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={resolveSafeMediaUrl(status.profile.imageUrl)}
                alt={status.profile.displayName}
                className="h-14 w-14 rounded-full object-cover ring-2 ring-emerald-400/60"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-lg font-semibold text-white">
                    {status.profile.displayName}
                  </p>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    Conectado
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[#A1A1AA]">
                  Compatível com todos os planos (Free, Universitário, Duo, Family e Individual) ·{" "}
                  <span
                    className={
                      sdkState.isReady
                        ? "font-medium text-emerald-300"
                        : "font-medium text-[#D4D4D8]"
                    }
                  >
                    {sdkState.isReady
                      ? "Player integrado pronto"
                      : sdkState.isConnecting
                        ? "Conectando player integrado..."
                        : "Modo compatível ativo (clique em Play em qualquer música)"}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-center">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2">
                <p className="font-mono text-lg font-bold text-white">
                  {playlists.length}
                </p>
                <p className="text-[11px] text-[#9CA4B8]">Playlists</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2">
                <p className="font-mono text-lg font-bold text-white">
                  {likedTracks.length}
                </p>
                <p className="text-[11px] text-[#9CA4B8]">Curtidas</p>
              </div>
            </div>
          </GlassPanel>

          {loadingLibrary && (
            <GlassPanel variant="subtle" className="flex items-center gap-2.5 p-4 text-xs text-[#9CA4B8]">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
              Carregando músicas curtidas e playlists da sua conta Spotify...
            </GlassPanel>
          )}

          {/* SECTION 1: Suas Playlists no Spotify */}
          {!loadingLibrary && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <ListMusic className="h-5 w-5 text-emerald-300" />
                <h2 className="font-display text-xl font-semibold text-white">
                  Suas Playlists ({playlists.length})
                </h2>
              </div>

              {playlists.length === 0 ? (
                <GlassPanel variant="subtle" className="p-6 text-xs text-[#9CA4B8]">
                  Nenhuma playlist encontrada nesta conta do Spotify.
                </GlassPanel>
              ) : (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1 lg:col-span-5">
                    {playlists.map((pl) => {
                      const selected = selectedPlaylist?.id === pl.id;
                      return (
                        <GlassPanel
                          key={pl.id}
                          variant={selected ? "elevated" : "surface"}
                          interactive
                          onClick={() => void handleSelectPlaylist(pl)}
                          className={[
                            "flex items-center gap-3 p-3",
                            selected ? "ring-1 ring-emerald-400/50" : "",
                          ].join(" ")}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={resolveSafeMediaUrl(pl.coverUrl)}
                            alt={pl.name}
                            className="h-14 w-14 shrink-0 rounded-xl object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-display text-sm font-semibold text-white">
                              {pl.name}
                            </p>
                            <p className="truncate text-xs text-[#9CA4B8]">
                              {pl.ownerName} · {pl.trackCount} faixas
                            </p>
                          </div>
                          {loadingPlaylistId === pl.id && (
                            <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
                          )}
                        </GlassPanel>
                      );
                    })}
                  </div>

                  <div className="lg:col-span-7">
                    {selectedPlaylist ? (
                      <GlassPanel variant="surface" className="p-5">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                          <div className="min-w-0">
                            <h3 className="truncate font-display text-lg font-bold text-white">
                              {selectedPlaylist.name}
                            </h3>
                            <p className="text-xs text-[#9CA4B8]">
                              {selectedTracks.length} faixas carregadas
                            </p>
                          </div>
                          {selectedTracks.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleImportCollectionToMusify(
                                  selectedPlaylist.name,
                                  selectedPlaylist.description,
                                  selectedPlaylist.coverUrl,
                                  selectedTracks
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-white/90"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Importar para Biblioteca
                            </button>
                          )}
                        </div>

                        {selectedTracks.length === 0 && loadingPlaylistId !== selectedPlaylist.id ? (
                          <p className="py-6 text-center text-xs text-[#9CA4B8]">
                            Esta playlist não retornou faixas reproduzíveis.
                          </p>
                        ) : (
                          <div className="max-h-[360px] divide-y divide-white/8 overflow-y-auto pr-1">
                            {selectedTracks.map((track) => {
                              const active = currentTrackId === track.id;
                              return (
                                <div
                                  key={track.id}
                                  className="flex items-center gap-3 py-2.5"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePlaySpotifyTrack(track, selectedTracks)
                                    }
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-[#1DB954] hover:text-[#0B0D12]"
                                  >
                                    {active && isPlaying ? (
                                      <Pause className="h-3.5 w-3.5 fill-current" />
                                    ) : (
                                      <Play className="h-3.5 w-3.5 translate-x-0.5 fill-current" />
                                    )}
                                  </button>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={resolveSafeMediaUrl(track.resolvedCoverUrl)}
                                    alt={track.title}
                                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold text-white">
                                      {track.title}
                                    </p>
                                    <p className="truncate text-[11px] text-[#9CA4B8]">
                                      {track.creator.name} · {track.collection.title}
                                    </p>
                                  </div>
                                  <span className="font-mono text-[11px] tabular-nums text-[#9CA4B8]">
                                    {formatDuration(track.durationSeconds)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </GlassPanel>
                    ) : (
                      <GlassPanel variant="subtle" className="p-8 text-center text-xs text-[#9CA4B8]">
                        Clique em uma playlist à esquerda para listar, tocar e importar suas músicas.
                      </GlassPanel>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* SECTION 2: Suas Músicas Curtidas no Spotify */}
          {!loadingLibrary && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Heart className="h-5 w-5 text-emerald-300" />
                  <h2 className="font-display text-xl font-semibold text-white">
                    Suas Músicas Curtidas ({likedTracks.length})
                  </h2>
                </div>
                {likedTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleImportCollectionToMusify(
                        "Curtidas do Spotify",
                        "Músicas curtidas importadas da sua conta Spotify",
                        likedTracks[0]?.resolvedCoverUrl ??
                          "/media/covers/default.svg",
                        likedTracks
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-white/90"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Importar curtidas para Biblioteca
                  </button>
                )}
              </div>

              {likedTracks.length === 0 ? (
                <GlassPanel variant="subtle" className="p-6 text-xs text-[#9CA4B8]">
                  Nenhuma música curtida retornada pela conta do Spotify.
                </GlassPanel>
              ) : (
                <GlassPanel variant="surface" className="divide-y divide-white/8 overflow-hidden">
                  {likedTracks.map((track) => {
                    const active = currentTrackId === track.id;
                    return (
                      <div
                        key={track.id}
                        className="flex items-center gap-3 px-4 py-3 transition hover:bg-white/[0.04]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            handlePlaySpotifyTrack(track, likedTracks)
                          }
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-[#1DB954] hover:text-[#0B0D12]"
                        >
                          {active && isPlaying ? (
                            <Pause className="h-4 w-4 fill-current" />
                          ) : (
                            <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                          )}
                        </button>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={resolveSafeMediaUrl(track.resolvedCoverUrl)}
                          alt={track.title}
                          className="h-11 w-11 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-sm font-semibold text-white">
                            {track.title}
                          </p>
                          <p className="truncate text-xs text-[#9CA4B8]">
                            {track.creator.name} · {track.collection.title}
                          </p>
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[#9CA4B8]">
                          {formatDuration(track.durationSeconds)}
                        </span>
                      </div>
                    );
                  })}
                </GlassPanel>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
