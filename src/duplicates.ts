// Duplicate-clip detection. Only type-level Obsidian imports here so the
// pure helpers stay unit-testable under vitest.
import type { App, TFile } from 'obsidian';

/**
 * Normalize a URL for duplicate comparison: drop the hash, strip common
 * tracking parameters, and remove a trailing slash.
 */
export function normalizeClipUrl(url: string): string {
	try {
		const u = new URL(url.trim());
		u.hash = '';
		const params = u.searchParams;
		for (const key of [...params.keys()]) {
			if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|ref_src)/i.test(key)) {
				params.delete(key);
			}
		}
		let result = u.toString();
		if (result.endsWith('/')) {
			result = result.slice(0, -1);
		}
		return result;
	} catch {
		return url.trim();
	}
}

/**
 * Find a note in the vault that was already clipped from the given URL,
 * by scanning frontmatter for a matching URL value (any property name).
 */
export function findExistingClip(app: App, url: string): TFile | null {
	const target = normalizeClipUrl(url);
	if (!target) return null;

	for (const file of app.vault.getMarkdownFiles()) {
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) continue;

		for (const value of Object.values(frontmatter)) {
			if (
				typeof value === 'string' &&
				/^https?:\/\//i.test(value.trim()) &&
				normalizeClipUrl(value) === target
			) {
				return file;
			}
		}
	}

	return null;
}
