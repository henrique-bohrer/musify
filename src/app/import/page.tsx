"use client";

import { useRef, useState } from "react";
import {
  CheckCircle2,
  FileAudio,
  Film,
  HardDrive,
  ImagePlus,
  Loader2,
  Mic2,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { FormatBadge, GlassPanel } from "@/components/design-system";
import {
  extractLocalFileMetadata,
  extractPaletteFromImageBlob,
} from "@/lib/media/extractMetadata";
import {
  resolvePlayableClientUrl,
  saveLocalTrackRecord,
  type StoredLocalTrackRecord,
} from "@/lib/media/localMediaDb";
import {
  validateAudioOrVideoFile,
  validateCoverImageFile,
  validateLrcFile,
} from "@/lib/media/localMediaValidator";
import {
  buildSynchronizedLyricsObject,
  parseLrcContent,
} from "@/lib/media/lrcParser";
import { formatDuration, sanitizeText } from "@/lib/security/sanitize";
import { usePlayerStore } from "@/store/usePlayerStore";
import type { LyricLine, MediaType, SynchronizedLyrics } from "@/types/media";

interface StagedImport {
  audioFile: File;
  videoFile?: File;
  coverBlob?: Blob;
  coverPreviewUrl?: string;
  lrcLyrics?: SynchronizedLyrics;
  title: string;
  artist: string;
  album: string;
  genre: string;
  type: MediaType;
  durationSeconds: number;
  dominantColor: string;
  secondaryColor: string;
  autoFetchLrcLib: boolean;
}

async function fetchLyricsFromProxy(
  trackName: string,
  artistName: string,
  durationSeconds: number
): Promise<SynchronizedLyrics | undefined> {
  try {
    const params = new URLSearchParams({
      trackName,
      artistName: artistName === "Biblioteca Local" ? "" : artistName,
      duration: String(Math.round(durationSeconds)),
    });
    const res = await fetch(`/api/lyrics/search?${params.toString()}`);
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      found?: boolean;
      isSynced?: boolean;
      lines?: LyricLine[];
      attribution?: string;
    };
    if (data.found && Array.isArray(data.lines) && data.lines.length > 0) {
      return buildSynchronizedLyricsObject(
        `tmp-${Date.now()}`,
        data.lines,
        Boolean(data.isSynced),
        data.attribution ?? "LRCLIB"
      );
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export default function ImportMediaPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  const customItems = usePlayerStore((s) => s.customItems);
  const localStorageBytes = usePlayerStore((s) => s.localStorageBytes);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const openNowPlaying = usePlayerStore((s) => s.openNowPlaying);
  const registerImportedItem = usePlayerStore((s) => s.registerImportedItem);
  const removeImportedItem = usePlayerStore((s) => s.removeImportedItem);
  const attachLyricsToTrack = usePlayerStore((s) => s.attachLyricsToTrack);
  const setContextPanel = usePlayerStore((s) => s.setContextPanel);

  const [isDragging, setIsDragging] = useState(false);
  const [staged, setStaged] = useState<StagedImport | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetchingTrackId, setFetchingTrackId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const stagePrimaryFile = async (file: File) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      const validation = await validateAudioOrVideoFile(file);
      if (!validation.ok) {
        setErrorMsg(validation.error);
        return;
      }

      const isVideoOnly = validation.kind === "video";
      const meta = await extractLocalFileMetadata(file, isVideoOnly);

      if (staged?.coverPreviewUrl) {
        URL.revokeObjectURL(staged.coverPreviewUrl);
      }

      const coverPreviewUrl = meta.coverBlob
        ? URL.createObjectURL(meta.coverBlob)
        : undefined;

      setStaged({
        audioFile: file,
        videoFile: isVideoOnly ? file : undefined,
        coverBlob: meta.coverBlob,
        coverPreviewUrl,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        genre: meta.genre,
        type: "music",
        durationSeconds: meta.durationSeconds,
        dominantColor: meta.dominantColor,
        secondaryColor: meta.secondaryColor,
        autoFetchLrcLib: true,
      });
    } catch {
      setErrorMsg("Não foi possível ler os metadados deste arquivo.");
    } finally {
      setBusy(false);
    }
  };

  const handleBatchFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    // Single file -> open staging editor for full control (video/cover/lrc)
    if (list.length === 1) {
      await stagePrimaryFile(list[0]!);
      return;
    }

    // Multiple files -> quick batch import with auto ID3 + LRCLIB!
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    let importedCount = 0;

    try {
      for (const file of list) {
        const validation = await validateAudioOrVideoFile(file);
        if (!validation.ok) continue;
        const isVideoOnly = validation.kind === "video";
        const meta = await extractLocalFileMetadata(file, isVideoOnly);
        const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        const fetchedLyrics = await fetchLyricsFromProxy(
          meta.title,
          meta.artist,
          meta.durationSeconds
        );
        const finalLyrics = fetchedLyrics
          ? { ...fetchedLyrics, id: `lyr-${id}`, mediaItemId: id }
          : undefined;

        const record: StoredLocalTrackRecord = {
          id,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          genre: meta.genre,
          type: "music",
          durationSeconds: meta.durationSeconds,
          dominantColor: meta.dominantColor,
          secondaryColor: meta.secondaryColor,
          audioBlob: file,
          videoBlob: isVideoOnly ? file : undefined,
          coverBlob: meta.coverBlob,
          lyrics: finalLyrics,
          sizeBytes: file.size + (meta.coverBlob?.size ?? 0),
          createdAt: new Date().toISOString(),
        };

        const enriched = await saveLocalTrackRecord(record);
        registerImportedItem(enriched, record.sizeBytes);
        importedCount += 1;
      }

      if (importedCount > 0) {
        setSuccessMsg(
          `${importedCount} arquivo(s) importado(s) e salvo(s) no seu dispositivo!`
        );
      } else {
        setErrorMsg("Nenhum arquivo de áudio/vídeo válido foi encontrado na seleção.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAttachCover = async (file: File) => {
    if (!staged) return;
    setErrorMsg(null);
    const check = await validateCoverImageFile(file);
    if (!check.ok) {
      setErrorMsg(check.error);
      return;
    }
    const palette = await extractPaletteFromImageBlob(file);
    if (staged.coverPreviewUrl) URL.revokeObjectURL(staged.coverPreviewUrl);
    setStaged({
      ...staged,
      coverBlob: file,
      coverPreviewUrl: URL.createObjectURL(file),
      dominantColor: palette.dominantColor,
      secondaryColor: palette.secondaryColor,
    });
  };

  const handleAttachVideo = async (file: File) => {
    if (!staged) return;
    setErrorMsg(null);
    const check = await validateAudioOrVideoFile(file);
    if (!check.ok || check.kind !== "video") {
      setErrorMsg("Para videoclipe, selecione um arquivo MP4 ou WebM válido.");
      return;
    }
    setStaged({ ...staged, videoFile: file });
  };

  const handleAttachLrc = async (file: File) => {
    if (!staged) return;
    setErrorMsg(null);
    const check = validateLrcFile(file);
    if (!check.ok) {
      setErrorMsg(check.error);
      return;
    }
    const rawText = await file.text();
    const lines = parseLrcContent(rawText);
    if (lines.length === 0) {
      setErrorMsg("Nenhuma linha com timestamp [mm:ss.xx] encontrada no arquivo .lrc.");
      return;
    }
    setStaged({
      ...staged,
      lrcLyrics: buildSynchronizedLyricsObject(
        "staged",
        lines,
        true,
        `Arquivo local (${sanitizeText(file.name, 40)})`
      ),
      autoFetchLrcLib: false,
    });
  };

  const handleConfirmImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staged) return;

    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const cleanTitle = sanitizeText(staged.title, 120) || "Faixa Importada";
      const cleanArtist = sanitizeText(staged.artist, 80) || "Biblioteca Local";
      const cleanAlbum = sanitizeText(staged.album, 100) || "Importados do Dispositivo";
      const cleanGenre = sanitizeText(staged.genre, 50) || "Importado";

      let finalLyrics = staged.lrcLyrics
        ? { ...staged.lrcLyrics, id: `lyr-${id}`, mediaItemId: id }
        : undefined;

      if (!finalLyrics && staged.autoFetchLrcLib && staged.type === "music") {
        const fetched = await fetchLyricsFromProxy(
          cleanTitle,
          cleanArtist,
          staged.durationSeconds
        );
        if (fetched) {
          finalLyrics = { ...fetched, id: `lyr-${id}`, mediaItemId: id };
        }
      }

      const sizeBytes =
        staged.audioFile.size +
        (staged.videoFile && staged.videoFile !== staged.audioFile
          ? staged.videoFile.size
          : 0) +
        (staged.coverBlob?.size ?? 0);

      const record: StoredLocalTrackRecord = {
        id,
        title: cleanTitle,
        artist: cleanArtist,
        album: cleanAlbum,
        genre: cleanGenre,
        type: staged.type,
        durationSeconds: staged.durationSeconds,
        dominantColor: staged.dominantColor,
        secondaryColor: staged.secondaryColor,
        audioBlob: staged.audioFile,
        videoBlob: staged.videoFile,
        coverBlob: staged.coverBlob,
        lyrics: finalLyrics,
        sizeBytes,
        createdAt: new Date().toISOString(),
      };

      const enriched = await saveLocalTrackRecord(record);
      registerImportedItem(enriched, sizeBytes);

      if (staged.coverPreviewUrl) {
        URL.revokeObjectURL(staged.coverPreviewUrl);
      }
      setStaged(null);
      setSuccessMsg(
        `"${cleanTitle}" salva com persistência no navegador${finalLyrics ? " + letra sincronizada pronta!" : "!"}`
      );
      playTrack(enriched.id);
    } catch {
      setErrorMsg("Erro ao salvar no IndexedDB (verifique espaço disponível no navegador).");
    } finally {
      setBusy(false);
    }
  };

  const handleFetchLyricsForExisting = async (
    trackId: string,
    title: string,
    artist: string,
    durationSeconds: number
  ) => {
    setFetchingTrackId(trackId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const fetched = await fetchLyricsFromProxy(title, artist, durationSeconds);
      if (!fetched) {
        setErrorMsg(`Nenhuma letra encontrada no LRCLIB para "${title}".`);
        return;
      }
      await attachLyricsToTrack(trackId, {
        ...fetched,
        id: `lyr-${trackId}`,
        mediaItemId: trackId,
      });
      setSuccessMsg(`Letra sincronizada encontrada e salva para "${title}"!`);
    } finally {
      setFetchingTrackId(null);
    }
  };

  const storageMb = (localStorageBytes / (1024 * 1024)).toFixed(1);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]">
            Biblioteca Local
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#F5F5F7]">
            Importar Músicas e Mídias
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#A1A1AA]">
            Envie seus arquivos MP3, WAV, M4A, OGG, FLAC ou MP4. Capa, artista e letras são preenchidos automaticamente e ficam salvos no seu aparelho.
          </p>
        </div>

        <GlassPanel variant="surface" className="flex items-center gap-3 px-4 py-2.5">
          <HardDrive className="h-4 w-4 text-[#FA2D48]" />
          <div className="text-xs">
            <p className="font-semibold text-white">{customItems.length} item(ns) salvo(s)</p>
            <p className="font-mono text-[11px] text-[#A1A1AA]">{storageMb} MB no aparelho</p>
          </div>
        </GlassPanel>
      </header>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-400/30 bg-rose-500/12 px-4 py-3 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/12 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void handleBatchFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={[
          "flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition-all",
          isDragging
            ? "border-[var(--ambient-primary)] bg-white/10 scale-[1.01]"
            : "border-white/15 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.05]",
        ].join(" ")}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".mp3,.wav,.ogg,.flac,.m4a,.mp4,.webm,audio/*,video/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleBatchFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 text-[var(--ambient-primary)]">
          {busy ? (
            <Loader2 className="h-7 w-7 animate-spin" />
          ) : (
            <Upload className="h-7 w-7" />
          )}
        </span>
        <p className="mt-4 font-display text-base font-semibold text-white">
          Arraste músicas, podcasts, audiolivros ou videoclipes aqui
        </p>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          1 arquivo abre a edição de capa, vídeo e letra · vários arquivos importam em lote
        </p>
        <p className="mt-2 text-[11px] text-[#71717A]">
          MP3, WAV, M4A, OGG, FLAC, MP4 ou WebM · até 120 MB por arquivo
        </p>
      </div>

      {/* Staging Editor for Single File Import */}
      {staged && (
        <GlassPanel variant="elevated" className="p-6">
          <form onSubmit={handleConfirmImport} className="space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-white">
                Configurar faixa antes de salvar
              </h2>
              <button
                type="button"
                onClick={() => {
                  if (staged.coverPreviewUrl) URL.revokeObjectURL(staged.coverPreviewUrl);
                  setStaged(null);
                }}
                className="text-xs text-[#9CA4B8] hover:text-white"
              >
                Cancelar
              </button>
            </div>

            <div className="flex flex-col gap-6 md:flex-row">
              {/* Cover Art Preview + Color Swatches */}
              <div className="flex flex-col items-center gap-3">
                <div className="relative h-40 w-40 overflow-hidden rounded-2xl bg-[#161A25] ring-1 ring-white/15">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={staged.coverPreviewUrl ?? "/media/covers/default.svg"}
                    alt="Prévia da capa"
                    className="h-full w-full object-cover"
                  />
                </div>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleAttachCover(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white hover:bg-white/12"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Trocar capa
                </button>
                <div className="flex items-center gap-2 text-[11px] font-mono text-[#9CA4B8]">
                  <span
                    className="h-3.5 w-3.5 rounded-full ring-1 ring-white/30"
                    style={{ backgroundColor: staged.dominantColor }}
                  />
                  <span>{staged.dominantColor}</span>
                  <span
                    className="h-3.5 w-3.5 rounded-full ring-1 ring-white/30"
                    style={{ backgroundColor: staged.secondaryColor }}
                  />
                </div>
              </div>

              {/* Metadata Fields */}
              <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="space-y-1 text-xs">
                  <span className="text-[#9CA4B8]">Título *</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={staged.title}
                    onChange={(e) => setStaged({ ...staged, title: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[#9CA4B8]">Artista / Criador</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={staged.artist}
                    onChange={(e) => setStaged({ ...staged, artist: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[#9CA4B8]">Álbum / Programa / Livro</span>
                  <input
                    type="text"
                    maxLength={100}
                    value={staged.album}
                    onChange={(e) => setStaged({ ...staged, album: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="text-[#9CA4B8]">Formato no Musify</span>
                  <select
                    value={staged.type}
                    onChange={(e) =>
                      setStaged({ ...staged, type: e.target.value as MediaType })
                    }
                    className="w-full rounded-xl border border-white/12 bg-[#12151E] px-3 py-2 text-sm text-white focus:outline-none"
                  >
                    <option value="music">Música</option>
                    <option value="podcast_episode">Podcast</option>
                    <option value="audiobook_chapter">Audiolivro</option>
                  </select>
                </label>

                {/* Optional Attachments */}
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,.mp4,.webm"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAttachVideo(f);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-xs text-white hover:bg-white/12"
                  >
                    <Film className="h-3.5 w-3.5 text-emerald-300" />
                    {staged.videoFile
                      ? `Vídeo: ${staged.videoFile.name}`
                      : "+ Anexar videoclipe (.mp4)"}
                  </button>

                  <input
                    ref={lrcInputRef}
                    type="file"
                    accept=".lrc,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAttachLrc(f);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => lrcInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] px-3 py-2 text-xs text-white hover:bg-white/12"
                  >
                    <Mic2 className="h-3.5 w-3.5 text-amber-300" />
                    {staged.lrcLyrics
                      ? `Letra .lrc (${staged.lrcLyrics.lines.length} linhas)`
                      : "+ Anexar letra (.lrc)"}
                  </button>
                </div>

                {staged.type === "music" && !staged.lrcLyrics && (
                  <label className="flex items-center gap-2.5 text-xs text-[#F4F6FB] sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={staged.autoFetchLrcLib}
                      onChange={(e) =>
                        setStaged({ ...staged, autoFetchLrcLib: e.target.checked })
                      }
                      className="h-4 w-4 rounded accent-amber-400"
                    />
                    <Sparkles className="h-3.5 w-3.5 text-[var(--ambient-primary)]" />
                    Buscar letra sincronizada automaticamente no LRCLIB ao salvar
                  </label>
                )}

                <div className="flex items-center justify-between pt-2 sm:col-span-2">
                  <span className="font-mono text-xs text-[#9CA4B8]">
                    Duração detectada: {formatDuration(staged.durationSeconds)} ·{" "}
                    {(staged.audioFile.size / (1024 * 1024)).toFixed(2)} MB
                  </span>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-xs font-semibold text-[#0B0D12] shadow-lg transition hover:bg-white/90 disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileAudio className="h-4 w-4" />
                    )}
                    Salvar e Reproduzir
                  </button>
                </div>
              </div>
            </div>
          </form>
        </GlassPanel>
      )}

      {/* Persisted Imported Tracks List */}
      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold text-white">
          Suas Mídias Importadas ({customItems.length})
        </h2>

        {customItems.length === 0 ? (
          <GlassPanel variant="surface" className="p-8 text-center">
            <p className="font-display text-sm font-semibold text-white">
              Nenhuma mídia local importada ainda
            </p>
            <p className="mt-1 text-xs text-[#9CA4B8]">
              Arraste qualquer arquivo MP3, WAV, M4A ou MP4 na área acima — ele ficará salvo no seu navegador mesmo se você recarregar a página.
            </p>
          </GlassPanel>
        ) : (
          <GlassPanel variant="surface" className="divide-y divide-white/8 overflow-hidden">
            {customItems.map((item) => {
              const active = currentTrackId === item.id;
              const isFetching = fetchingTrackId === item.id;
              const queueIds = customItems.map((x) => x.id);

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    if (currentTrackId !== item.id) {
                      playTrack(item.id, { queueIds });
                    }
                    openNowPlaying();
                  }}
                  className={[
                    "flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-white/[0.04]",
                    active ? "bg-white/[0.08]" : "",
                  ].join(" ")}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (active) {
                        togglePlay();
                      } else {
                        playTrack(item.id, { queueIds });
                      }
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white hover:text-[#0B0D12]"
                  >
                    {active && isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                    )}
                  </button>

                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvePlayableClientUrl(item.resolvedCoverUrl)}
                    alt={item.title}
                    className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate font-display text-sm font-semibold text-white">
                        {item.title}
                      </p>
                      <FormatBadge type={item.type} compact />
                      {item.videoUrl && <FormatBadge type="video" compact />}
                      {item.lyrics && (
                        <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] text-amber-200">
                          Letra ({item.lyrics.lines.length})
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[#9CA4B8]">
                      {item.creator.name} · {item.collection.title} ·{" "}
                      <span className="font-mono tabular-nums">
                        {formatDuration(item.durationSeconds)}
                      </span>
                    </p>
                  </div>

                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {item.lyrics ? (
                      <button
                        type="button"
                        onClick={() => {
                          playTrack(item.id, { queueIds });
                          setContextPanel("lyrics");
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-white/12 px-3 py-1 text-xs text-white hover:bg-white/10"
                      >
                        <Mic2 className="h-3.5 w-3.5" />
                        Ver letra
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isFetching}
                        onClick={() =>
                          void handleFetchLyricsForExisting(
                            item.id,
                            item.title,
                            item.creator.name,
                            item.durationSeconds
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] px-3 py-1 text-xs text-white hover:bg-white/12 disabled:opacity-50"
                      >
                        {isFetching ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[var(--ambient-primary)]" />
                        )}
                        Buscar letra (LRCLIB)
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`Remover ${item.title}`}
                      onClick={() => void removeImportedItem(item.id)}
                      className="rounded-lg p-2 text-[#697288] hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </GlassPanel>
        )}
      </section>
    </div>
  );
}
