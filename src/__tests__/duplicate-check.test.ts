import { describe, it, expect } from 'vitest';
import { extractUrlFromFrontmatter, findDuplicateUrl } from '../duplicate-check';

describe('extractUrlFromFrontmatter', () => {
	it('extracts URL from source property', () => {
		const content = `---
source: https://example.com/article
author: Jane
---

Body content`;
		expect(extractUrlFromFrontmatter(content)).toBe('https://example.com/article');
	});

	it('extracts URL from url property', () => {
		const content = `---
url: https://example.com/page
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBe('https://example.com/page');
	});

	it('extracts double-quoted URL', () => {
		const content = `---
source: "https://example.com/article"
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBe('https://example.com/article');
	});

	it('extracts single-quoted URL', () => {
		const content = `---
source: 'https://example.com/article'
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBe('https://example.com/article');
	});

	it('returns null when no URL property in frontmatter', () => {
		const content = `---
title: Some Note
author: Jane
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBeNull();
	});

	it('returns null when there is no frontmatter', () => {
		const content = `Just a plain note without frontmatter`;
		expect(extractUrlFromFrontmatter(content)).toBeNull();
	});

	it('returns null when source value is not a URL', () => {
		const content = `---
source: local file reference
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBeNull();
	});

	it('returns null for empty content', () => {
		expect(extractUrlFromFrontmatter('')).toBeNull();
	});

	it('handles URLs with query strings and fragments', () => {
		const content = `---
source: https://example.com/article?id=42&ref=home#section
---

Body`;
		expect(extractUrlFromFrontmatter(content)).toBe('https://example.com/article?id=42&ref=home#section');
	});
});

describe('findDuplicateUrl', () => {
	it('returns null for empty notes array', () => {
		expect(findDuplicateUrl([], 'https://example.com')).toBeNull();
	});

	it('returns null when no notes match the URL', () => {
		const notes = [
			{ path: 'Note1.md', content: '---\nsource: https://other.com\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBeNull();
	});

	it('returns the path of the matching note', () => {
		const notes = [
			{ path: 'Note1.md', content: '---\nsource: https://example.com/article\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBe('Note1.md');
	});

	it('returns the path of the matching note among several', () => {
		const notes = [
			{ path: 'Note1.md', content: '---\nsource: https://other.com\n---\n\nBody' },
			{ path: 'Note2.md', content: '---\nsource: https://example.com/article\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBe('Note2.md');
	});

	it('returns first match when multiple notes share the same URL', () => {
		const notes = [
			{ path: 'Clippings/First.md', content: '---\nsource: https://example.com/article\n---\n\nBody' },
			{ path: 'Clippings/Second.md', content: '---\nsource: https://example.com/article\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBe('Clippings/First.md');
	});

	it('handles notes without frontmatter', () => {
		const notes = [
			{ path: 'Note1.md', content: 'Just plain text' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com')).toBeNull();
	});

	it('matches against the url frontmatter key as well as source', () => {
		const notes = [
			{ path: 'Note1.md', content: '---\nurl: https://example.com/article\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBe('Note1.md');
	});

	it('does not do partial URL matching', () => {
		const notes = [
			{ path: 'Note1.md', content: '---\nsource: https://example.com\n---\n\nBody' },
		];
		expect(findDuplicateUrl(notes, 'https://example.com/article')).toBeNull();
	});
});
