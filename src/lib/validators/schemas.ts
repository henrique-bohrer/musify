import { z } from "zod";
import { isSafeMediaUrl, isValidHexColor, sanitizeSearchQuery, sanitizeText } from "@/lib/security/sanitize";

export const safeMediaUrlSchema = z
  .string()
  .trim()
  .min(1, "URL de mídia obrigatória")
  .max(2048, "URL de mídia excede o limite permitido")
  .refine((val) => isSafeMediaUrl(val), {
    message: "URL inválida ou protocolo não permitido (use apenas https:// ou caminho local /)",
  });

export const hexColorSchema = z
  .string()
  .trim()
  .refine((val) => isValidHexColor(val), {
    message: "Cor hexadecimal inválida (formato esperado: #RRGGBB)",
  });

export const safeIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/, "Identificador contém caracteres inválidos");

export const mediaTypeFilterSchema = z.enum([
  "all",
  "music",
  "podcast_episode",
  "audiobook_chapter",
]);

export const searchParamsSchema = z.object({
  q: z
    .string()
    .max(100, "Consulta limitada a 100 caracteres")
    .default("")
    .transform((val) => sanitizeSearchQuery(val)),
  type: mediaTypeFilterSchema.default("all"),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});

export const playbackProgressSchema = z
  .object({
    mediaItemId: safeIdSchema,
    collectionId: safeIdSchema,
    positionSeconds: z.number().finite().min(0).max(86400),
    playbackRate: z.number().finite().min(0.5).max(3.0).default(1.0),
    isCompleted: z.boolean().default(false),
  })
  .strict();

export const bookmarkCreateSchema = z
  .object({
    mediaItemId: safeIdSchema,
    timestampSeconds: z.number().finite().min(0).max(86400),
    note: z
      .string()
      .max(500, "Nota limitada a 500 caracteres")
      .default("")
      .transform((val) => sanitizeText(val, 500)),
  })
  .strict();

export const bookmarkDeleteSchema = z
  .object({
    id: safeIdSchema,
  })
  .strict();

export const playlistCreateSchema = z
  .object({
    title: z
      .string()
      .min(1, "Título obrigatório")
      .max(100, "Título limitado a 100 caracteres")
      .transform((val) => sanitizeText(val, 100))
      .refine((val) => val.length >= 1, "Título inválido após sanitização"),
    description: z
      .string()
      .max(300, "Descrição limitada a 300 caracteres")
      .optional()
      .default("")
      .transform((val) => sanitizeText(val, 300)),
    isPublic: z.boolean().optional().default(false),
    itemIds: z.array(safeIdSchema).max(200).optional().default([]),
  })
  .strict();

export const playlistUpdateSchema = z
  .object({
    id: safeIdSchema,
    title: z
      .string()
      .min(1)
      .max(100)
      .transform((val) => sanitizeText(val, 100))
      .refine((val) => val.length >= 1, "Título inválido")
      .optional(),
    description: z
      .string()
      .max(300)
      .transform((val) => sanitizeText(val, 300))
      .optional(),
    itemIds: z.array(safeIdSchema).max(200).optional(),
  })
  .strict();

export type SearchParamsInput = z.infer<typeof searchParamsSchema>;
export type PlaybackProgressInput = z.infer<typeof playbackProgressSchema>;
export type BookmarkCreateInput = z.infer<typeof bookmarkCreateSchema>;
export type PlaylistCreateInput = z.infer<typeof playlistCreateSchema>;
export type PlaylistUpdateInput = z.infer<typeof playlistUpdateSchema>;
