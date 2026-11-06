/**
 * Minimal Telegram Bot API client (fetch). The bot token comes from
 * TELEGRAM_BOT_TOKEN and is never logged or included in error messages.
 * Only call from actions (it performs network requests).
 */

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly status: number,
    readonly description: string,
    readonly retryAfter?: number,
  ) {
    super(`Telegram ${method} failed (${status}): ${description}`);
  }
  /** The user blocked the bot or deleted their account. */
  get isBlocked() {
    return this.status === 403;
  }
}

export function botToken() {
  return process.env.TELEGRAM_BOT_TOKEN || undefined;
}

export function botConfigured() {
  return !!botToken();
}

export function botUsername() {
  return (process.env.TELEGRAM_BOT_USERNAME || "").replace(/^@/, "") || null;
}

type ApiResponse<T> = { ok: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } };

export async function callTelegram<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
  const token = botToken();
  if (!token) throw new TelegramApiError(method, 0, "bot not configured");
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    let body: ApiResponse<T>;
    try {
      body = (await res.json()) as ApiResponse<T>;
    } catch {
      throw new TelegramApiError(method, res.status, "invalid response");
    }
    if (body.ok) return body.result as T;
    const retryAfter = body.parameters?.retry_after;
    if ((body.error_code === 429 || res.status === 429) && retryAfter !== undefined && retryAfter <= 3 && attempt === 0) {
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }
    throw new TelegramApiError(method, body.error_code ?? res.status, (body.description ?? "error").slice(0, 200), retryAfter);
  }
  throw new TelegramApiError(method, 429, "rate limited");
}

/** Public base URL of the website (Mini App lives at /tg). */
export function siteUrl() {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Telegram only accepts https URLs for Web App and URL buttons in production. */
export function isPublicHttps(url: string) {
  return /^https:\/\//.test(url) && !/^https:\/\/(localhost|127\.0\.0\.1)/.test(url);
}

export function miniAppUrl(path = "") {
  return `${siteUrl()}/tg${path}`;
}
