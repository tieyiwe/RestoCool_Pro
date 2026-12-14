"use client";

const etags = new Map<string, string>();
const MAX_ETAGS = 256;

export async function fetchConditionalJson<T>(url: string, init: RequestInit = {}): Promise<{ response: Response; data: T | null }> {
  const headers = new Headers(init.headers);
  const etag = etags.get(url);
  if (etag && !headers.has("If-None-Match")) headers.set("If-None-Match", etag);

  const response = await fetch(url, { ...init, cache: "no-store", headers });
  if (response.status === 304) return { response, data: null };

  const nextEtag = response.headers.get("ETag");
  if (nextEtag) {
    etags.delete(url);
    etags.set(url, nextEtag);
    if (etags.size > MAX_ETAGS) etags.delete(etags.keys().next().value!);
  } else {
    etags.delete(url);
  }

  if (!response.ok) return { response, data: null };
  return { response, data: (await response.json().catch(() => null)) as T | null };
}
