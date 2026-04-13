/**
 * Extracts the URL from a note's YAML frontmatter.
 * Looks for common URL property names: `source` and `url`.
 * Returns the URL string if found, or null otherwise.
 */
export function extractUrlFromFrontmatter(content: string): string | null {
	const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
	if (!frontmatterMatch) return null;

	const frontmatterBlock = frontmatterMatch[1];

	for (const line of frontmatterBlock.split('\n')) {
		const colonIdx = line.indexOf(':');
		if (colonIdx === -1) continue;

		const key = line.slice(0, colonIdx).trim().toLowerCase();
		if (key !== 'source' && key !== 'url') continue;

		let value = line.slice(colonIdx + 1).trim();

		// Strip surrounding quotes
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}

		if (value.startsWith('http')) return value;
	}

	return null;
}

/**
 * Finds a note that already contains the given URL in its frontmatter.
 * Returns the path of the first matching note, or null if none found.
 */
export function findDuplicateUrl(
	notes: Array<{ path: string; content: string }>,
	url: string
): string | null {
	for (const note of notes) {
		const noteUrl = extractUrlFromFrontmatter(note.content);
		if (noteUrl === url) return note.path;
	}
	return null;
}
