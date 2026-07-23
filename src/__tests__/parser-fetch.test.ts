import { describe, expect, it } from 'vitest';
import {
	extractUrl,
	getCharsetFromContentType,
	getCharsetFromHtml,
	httpErrorMessage,
} from '../fetch-utils';

describe('extractUrl', () => {
	it('finds the first URL in shared text', () => {
		expect(extractUrl('Check this out: https://example.com/a?x=1 great read')).toBe(
			'https://example.com/a?x=1'
		);
		expect(extractUrl('http://example.com')).toBe('http://example.com');
	});

	it('returns null when there is no URL', () => {
		expect(extractUrl('just some text')).toBeNull();
		expect(extractUrl('')).toBeNull();
	});
});

describe('getCharsetFromContentType', () => {
	it('extracts charset from a content-type header', () => {
		expect(getCharsetFromContentType('text/html; charset=ISO-8859-1')).toBe('ISO-8859-1');
		expect(getCharsetFromContentType('text/html; charset="Shift_JIS"')).toBe('Shift_JIS');
		expect(getCharsetFromContentType('text/html;charset=utf-8')).toBe('utf-8');
	});

	it('returns empty string when no charset is present', () => {
		expect(getCharsetFromContentType('text/html')).toBe('');
		expect(getCharsetFromContentType('')).toBe('');
	});
});

describe('getCharsetFromHtml', () => {
	it('extracts charset from meta charset tags', () => {
		expect(getCharsetFromHtml('<head><meta charset="gbk"></head>')).toBe('gbk');
		expect(getCharsetFromHtml('<meta charset=euc-jp>')).toBe('euc-jp');
	});

	it('extracts charset from http-equiv meta tags', () => {
		expect(
			getCharsetFromHtml(
				'<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'
			)
		).toBe('windows-1252');
	});

	it('returns empty string when no charset is declared', () => {
		expect(getCharsetFromHtml('<head><title>x</title></head>')).toBe('');
	});
});

describe('httpErrorMessage', () => {
	it('describes blocked requests', () => {
		expect(httpErrorMessage(403)).toContain('403');
		expect(httpErrorMessage(403)).toContain('blocked');
	});

	it('describes not found, rate limiting, and server errors', () => {
		expect(httpErrorMessage(404)).toContain('404');
		expect(httpErrorMessage(429)).toContain('429');
		expect(httpErrorMessage(503)).toContain('503');
	});
});
