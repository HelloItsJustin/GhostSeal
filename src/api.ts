import type { HistoryItem, PublicDocument, SealResponse, Settings, VerificationResult } from "./types";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };

  if (!response.ok) {
    throw new Error(payload.error || "GhostSeal request failed");
  }

  return payload;
}

export async function loadRegistry() {
  return request<{ documents: PublicDocument[] }>("/api/registry");
}

export async function loadHistory() {
  return request<{ history: HistoryItem[] }>("/api/history");
}

export async function loadSettings() {
  return request<{ settings: Settings }>("/api/settings");
}

export async function loadBootstrap() {
  const [registry, history, settings] = await Promise.all([loadRegistry(), loadHistory(), loadSettings()]);
  return {
    documents: registry.documents,
    history: history.history,
    settings: settings.settings
  };
}

export async function createSeal(formData: FormData) {
  return request<SealResponse>("/api/seal", {
    method: "POST",
    body: formData
  });
}

export async function verifyDocument(formData: FormData) {
  return request<VerificationResult>("/api/verify", {
    method: "POST",
    body: formData
  });
}

export async function saveSettings(settings: Partial<Settings>) {
  return request<{ settings: Settings }>("/api/settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(settings)
  });
}
