"use client";

/**
 * Client-side wrapper for the official Spotify Web Playback SDK.
 * - Loads https://sdk.scdn.co/spotify-player.js lazily ONLY when Spotify is connected.
 * - Auto-connects and awaits `ready` (device_id) on first play, calls activateElement(),
 *   and transfers playback automatically if Spotify returns 404 on first start.
 */

interface SpotifyPlayerState {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: {
    current_track?: {
      uri?: string;
    };
  };
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  addListener: (event: string, cb: (data: unknown) => void) => void;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  getCurrentState: () => Promise<SpotifyPlayerState | null>;
}

interface SpotifyGlobalNamespace {
  Player: new (options: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }) => SpotifySdkPlayer;
}

declare global {
  interface Window {
    Spotify?: SpotifyGlobalNamespace;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export interface SpotifyEngineSnapshot {
  isReady: boolean;
  isConnecting: boolean;
  deviceId: string | null;
  error: string | null;
  isPaused: boolean;
  positionMs: number;
  durationMs: number;
  activeUri: string | null;
}

type Listener = (snapshot: SpotifyEngineSnapshot) => void;

class SpotifyWebPlaybackEngine {
  private player: SpotifySdkPlayer | null = null;
  private sdkLoadedPromise: Promise<void> | null = null;
  private readyPromise: Promise<string | null> | null = null;
  private listeners = new Set<Listener>();
  private snapshot: SpotifyEngineSnapshot = {
    isReady: false,
    isConnecting: false,
    deviceId: null,
    error: null,
    isPaused: true,
    positionMs: 0,
    durationMs: 0,
    activeUri: null,
  };

  private emit() {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private update(patch: Partial<SpotifyEngineSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.emit();
  }

  public getSnapshot(): SpotifyEngineSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  private async fetchFreshAccessToken(): Promise<string | null> {
    try {
      const res = await fetch("/api/spotify/token", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { accessToken?: string };
      return typeof data.accessToken === "string" ? data.accessToken : null;
    } catch {
      return null;
    }
  }

  private loadSdkScript(): Promise<void> {
    if (typeof window === "undefined") return Promise.resolve();
    if (window.Spotify?.Player) return Promise.resolve();
    if (this.sdkLoadedPromise) return this.sdkLoadedPromise;

    this.sdkLoadedPromise = new Promise<void>((resolve, reject) => {
      window.onSpotifyWebPlaybackSDKReady = () => resolve();

      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://sdk.scdn.co/spotify-player.js"]'
      );
      if (existing) {
        if (window.Spotify?.Player) resolve();
        return;
      }

      const script = document.createElement("script");
      script.src = "https://sdk.scdn.co/spotify-player.js";
      script.async = true;
      script.onerror = () => {
        this.sdkLoadedPromise = null;
        reject(new Error("Falha ao carregar Spotify Web Playback SDK."));
      };
      document.body.appendChild(script);
    });

    return this.sdkLoadedPromise;
  }

  /**
   * Connects to Spotify Web Playback SDK and resolves with `deviceId` once `ready` fires.
   */
  public async connect(initialVolume = 0.85): Promise<string | null> {
    if (this.snapshot.isReady && this.snapshot.deviceId) {
      return this.snapshot.deviceId;
    }
    if (this.readyPromise) {
      return this.readyPromise;
    }

    this.update({ isConnecting: true, error: null });

    this.readyPromise = new Promise<string | null>(async (resolve) => {
      let settled = false;
      const finish = (deviceId: string | null) => {
        if (settled) return;
        settled = true;
        this.readyPromise = null;
        this.update({ isConnecting: false });
        resolve(deviceId);
      };

      const timeout = window.setTimeout(() => {
        if (!settled) {
          this.update({
            error:
              "Tempo esgotado ao inicializar o Spotify Web Playback SDK. Verifique se o navegador permite DRM (Conteúdo Protegido).",
          });
          finish(null);
        }
      }, 12_000);

      try {
        await this.loadSdkScript();
        if (!window.Spotify?.Player) {
          window.clearTimeout(timeout);
          this.update({
            error: "Spotify Web Playback SDK indisponível neste navegador.",
          });
          finish(null);
          return;
        }

        if (this.player) {
          this.player.disconnect();
        }

        const player = new window.Spotify.Player({
          name: "Musify Web Player",
          volume: Math.max(0, Math.min(1, initialVolume)),
          getOAuthToken: (cb) => {
            void this.fetchFreshAccessToken().then((token) => {
              if (token) cb(token);
            });
          },
        });

        player.addListener("ready", (data) => {
          window.clearTimeout(timeout);
          const deviceId = (data as { device_id?: string })?.device_id ?? null;
          this.update({
            isReady: Boolean(deviceId),
            isConnecting: false,
            deviceId,
            error: null,
          });
          finish(deviceId);
        });

        player.addListener("not_ready", () => {
          this.update({ isReady: false, deviceId: null });
        });

        player.addListener("initialization_error", (raw) => {
          window.clearTimeout(timeout);
          const msg = (raw as { message?: string })?.message ?? "";
          this.update({
            isReady: false,
            error: `Erro ao inicializar DRM do Spotify no navegador${msg ? `: ${msg}` : ""}.`,
          });
          finish(null);
        });

        player.addListener("authentication_error", () => {
          window.clearTimeout(timeout);
          this.update({
            isReady: false,
            error: "Sessão Spotify expirada ou sem permissão streaming. Reconecte em /spotify.",
          });
          finish(null);
        });

        player.addListener("account_error", () => {
          window.clearTimeout(timeout);
          this.update({
            isReady: false,
            error: "O Spotify informou que esta conta não tem permissão para o Web Playback SDK (requer plano Premium/Family ativo).",
          });
          finish(null);
        });

        player.addListener("playback_error", (raw) => {
          const msg = (raw as { message?: string })?.message ?? "";
          this.update({
            error: `Erro de reprodução Spotify${msg ? `: ${msg}` : ""}.`,
          });
        });

        player.addListener("player_state_changed", (raw) => {
          const st = raw as SpotifyPlayerState | null;
          if (!st) return;
          this.update({
            isPaused: st.paused,
            positionMs: st.position,
            durationMs: st.duration,
            activeUri: st.track_window?.current_track?.uri ?? this.snapshot.activeUri,
          });
        });

        this.player = player;
        const ok = await player.connect();
        if (!ok) {
          window.clearTimeout(timeout);
          this.update({
            error: "Não foi possível estabelecer conexão com o Spotify Web Playback SDK.",
          });
          finish(null);
        }
      } catch {
        window.clearTimeout(timeout);
        this.update({
          error: "Não foi possível carregar o script do Spotify Web Playback SDK.",
        });
        finish(null);
      }
    });

    return this.readyPromise;
  }

  public disconnect(): void {
    if (this.player) {
      this.player.disconnect();
      this.player = null;
    }
    this.readyPromise = null;
    this.update({
      isReady: false,
      isConnecting: false,
      deviceId: null,
      isPaused: true,
      activeUri: null,
      error: null,
    });
  }

  public async playUri(
    uri: string,
    positionMs = 0
  ): Promise<{ ok: boolean; error?: string }> {
    if (!/^spotify:track:[A-Za-z0-9]{10,40}$/.test(uri)) {
      return { ok: false, error: "URI Spotify inválida." };
    }

    // Ensure SDK is connected and ready before attempting playback
    let deviceId = this.snapshot.deviceId;
    if (!this.snapshot.isReady || !deviceId) {
      deviceId = await this.connect();
    }
    if (!deviceId) {
      return {
        ok: false,
        error:
          this.snapshot.error ??
          "Spotify Web Player não ficou pronto. Verifique se o DRM está habilitado no navegador.",
      };
    }

    // Unlock browser autoplay audio element on user click gesture
    if (this.player?.activateElement) {
      await this.player.activateElement().catch(() => {});
    }

    const token = await this.fetchFreshAccessToken();
    if (!token) {
      return { ok: false, error: "Token Spotify indisponível. Reconecte em /spotify." };
    }

    const startPlayback = async () =>
      fetch(
        `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            uris: [uri],
            position_ms: Math.max(0, Math.floor(positionMs)),
          }),
        }
      );

    try {
      let res = await startPlayback();

      // If Spotify hasn't activated the new browser device yet (404), transfer playback and retry once
      if (res.status === 404) {
        await fetch("https://api.spotify.com/v1/me/player", {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ device_ids: [deviceId], play: false }),
        });
        await new Promise((r) => setTimeout(r, 400));
        res = await startPlayback();
      }

      if (!res.ok) {
        if (res.status === 403) {
          return {
            ok: false,
            error:
              "O Spotify recusou o comando de play (HTTP 403). Confirme se sua conta está ativa em Settings → User Management no Spotify Developer Dashboard.",
          };
        }
        return {
          ok: false,
          error: `Spotify retornou HTTP ${res.status} ao iniciar reprodução.`,
        };
      }

      this.update({ activeUri: uri, isPaused: false, error: null });
      return { ok: true };
    } catch {
      return { ok: false, error: "Erro de rede ao acionar reprodução no Spotify." };
    }
  }

  public async pause(): Promise<void> {
    try {
      await this.player?.pause();
    } catch {
      // ignore
    }
  }

  public async resume(): Promise<void> {
    try {
      if (this.player?.activateElement) {
        await this.player.activateElement().catch(() => {});
      }
      await this.player?.resume();
    } catch {
      // ignore
    }
  }

  public async seek(positionMs: number): Promise<void> {
    try {
      await this.player?.seek(Math.max(0, Math.floor(positionMs)));
    } catch {
      // ignore
    }
  }

  public async setVolume(volume: number): Promise<void> {
    try {
      await this.player?.setVolume(Math.max(0, Math.min(1, volume)));
    } catch {
      // ignore
    }
  }
}

export const spotifyWebPlayback = new SpotifyWebPlaybackEngine();
