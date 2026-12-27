export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type Format = "base64" | "base64url" | "url" | "hex";
