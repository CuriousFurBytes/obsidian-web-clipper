import { describe, expect, it } from 'vitest';
import { normalizeClipUrl } from '../duplicates';
import { isRetryableStatus } from '../fetch-utils';

describe('normalizeClipUrl', () => {
	it('strips hash fragments and trailing slashes', () => {
		expect(normalizeClipUrl('https://example.com/article/#section')).toBe(
			'https://example.com/article'
		);
		expect(normalizeClipUrl('https://example.com/article/')).toBe(
			'https://example.com/article'
		);
	});

	it('strips common tracking parameters but keeps meaningful ones', () => {
		expect(
			normalizeClipUrl('https://example.com/a?utm_source=x&utm_medium=y&id=42')
		).toBe('https://example.com/a?id=42');
		expect(normalizeClipUrl('https://example.com/a?fbclid=abc')).toBe(
			'https://example.com/a'
		);
	});

	it('treats equivalent URLs as equal', () => {
		expect(normalizeClipUrl('https://example.com/a/?utm_source=tw#top')).toBe(
			normalizeClipUrl('https://example.com/a')
		);
	});

	it('returns trimmed input for invalid URLs', () => {
		expect(normalizeClipUrl('  not a url  ')).toBe('not a url');
	});
});

describe('isRetryableStatus', () => {
	it('marks rate limits, timeouts, and server errors retryable', () => {
		expect(isRetryableStatus(429)).toBe(true);
		expect(isRetryableStatus(408)).toBe(true);
		expect(isRetryableStatus(500)).toBe(true);
		expect(isRetryableStatus(503)).toBe(true);
	});

	it('marks client errors as permanent', () => {
		expect(isRetryableStatus(403)).toBe(false);
		expect(isRetryableStatus(404)).toBe(false);
	});
});
