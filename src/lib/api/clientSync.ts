"use client";

/**
 * Client-side secure session bootstrap & CSRF-protected API sync.
 * Keeps CSRF token only in memory (never in localStorage).
 */

let inMemoryCsrfToken: string | null = null;
let sessionPromise: Promise<string | null> | null = null;

export async function ensureClientSession(): Promise<string | null> {
  if (inMemoryCsrfToken) return inMemoryCsrfToken;
  if (sessionPromise) return sessionPromise;

  sessionPromise = fetch("/api/session", {
    method: "GET",
    credentials: "same-origin",
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { csrfToken?: string };
      if (typeof data.csrfToken === "string" && data.csrfToken.length > 0) {
        inMemoryCsrfToken = data.csrfToken;
        return inMemoryCsrfToken;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      sessionPromise = null;
    });

  return sessionPromise;
}

export async function syncProgressToServer(payload: {
  mediaItemId: string;
  collectionId: string;
  positionSeconds: number;
  playbackRate: number;
  isCompleted: boolean;
}): Promise<void> {
  try {
    const csrfToken = await ensureClientSession();
    if (!csrfToken) return;

    await fetch("/api/progress", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": csrfToken,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Offline or transient network error — local-first state remains intact
  }
}
