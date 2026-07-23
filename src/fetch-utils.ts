// Pure helpers for the fetch pipeline. Kept free of Obsidian imports so
// they can be unit-tested under vitest.

// Many sites (Cloudflare, news sites, Medium, etc.) return 403 for requests
// that don't look like they come from a real browser, so we send the same
// headers a desktop browser would.
export const BROWSER_HEADERS: Record<string, string> = {
	'User-Agent':
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
	'Accept':
		'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
	'Accept-Language': 'en-US,en;q=0.9',
};

/**
 * Error thrown by the fetch pipeline. `retryable` marks failures that are
 * worth re-attempting later (network down, rate limit, server error) as
 * opposed to permanent ones (blocked, not found).
 */
export class FetchError extends Error {
	retryable: boolean;

	constructor(message: string, retryable: boolean) {
		super(message);
		this.name = 'FetchError';
		this.retryable = retryable;
	}
}

export function isRetryableStatus(status: number): boolean {
	return status === 408 || status === 429 || status >= 500;
}

export function httpErrorMessage(status: number): string {
	switch (status) {
		case 401:
		case 403:
			return `The site blocked the request (HTTP ${status}). It may require a login or use bot protection.`;
		case 404:
			return 'Page not found (HTTP 404). Check that the URL is correct.';
		case 429:
			return 'The site is rate-limiting requests (HTTP 429). Try again in a moment.';
		default:
			if (status >= 500) {
				return `The site returned a server error (HTTP ${status}). Try again later.`;
			}
			return `Request failed (HTTP ${status}).`;
	}
}

/** Extract the first http(s) URL from a blob of shared text, if any. */
export function extractUrl(text: string): string | null {
	if (!text) return null;
	const match = text.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
	return match ? match[0] : null;
}

export function getCharsetFromContentType(contentType: string): string {
	const match = contentType?.match(/charset\s*=\s*["']?([\w-]+)/i);
	return match ? match[1] : '';
}

export function getCharsetFromHtml(html: string): string {
	const charsetMatch = html.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i);
	return charsetMatch ? charsetMatch[1] : '';
}
