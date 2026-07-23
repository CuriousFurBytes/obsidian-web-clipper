import { App, Notice, TFile, normalizePath } from 'obsidian';
import { ClippedPage, WebClipperSettings } from './types';
import { generateNoteContent } from './template';
import { saveSnapshots } from './snapshot';
import { ensureFolder, openInActiveLeaf, uniquePath } from './vault-utils';

/** Everything needed to write a clipped note, after templating/editing. */
export interface NoteDraft {
	folder: string;
	filename: string;
	frontmatter: Record<string, string>;
	body: string;
}

/**
 * Single save pipeline for clipped notes, shared by quick-save, the preview
 * modal, and queued retries: creates the folder, writes the note under a
 * collision-free name, saves any enabled snapshots, and applies the
 * notification / open-after-save preferences.
 */
export async function saveClippedNote(
	app: App,
	settings: WebClipperSettings,
	page: ClippedPage,
	draft: NoteDraft
): Promise<TFile> {
	const folderPath = normalizePath(draft.folder);
	await ensureFolder(app, folderPath);

	const path = uniquePath(app, folderPath, draft.filename, 'md');
	const content = generateNoteContent(draft.frontmatter, draft.body);
	const file = await app.vault.create(path, content);

	await saveSnapshots(app, settings, page, folderPath, file.basename);

	if (settings.showNotification) {
		new Notice(`Clipped: ${file.basename}`);
	}
	if (settings.openNoteAfterSave) {
		await openInActiveLeaf(app, file);
	}

	return file;
}
