import { App, TFile, normalizePath } from 'obsidian';

/** Create the folder (and any missing parents) if it doesn't exist yet. */
export async function ensureFolder(app: App, folderPath: string): Promise<void> {
	if (!app.vault.getAbstractFileByPath(folderPath)) {
		await app.vault.createFolder(folderPath);
	}
}

/**
 * Return `folder/basename.ext`, appending " 1", " 2", … to the basename
 * until the path doesn't collide with an existing file.
 */
export function uniquePath(
	app: App,
	folderPath: string,
	basename: string,
	ext: string
): string {
	let path = normalizePath(`${folderPath}/${basename}.${ext}`);
	let counter = 1;
	while (app.vault.getAbstractFileByPath(path)) {
		path = normalizePath(`${folderPath}/${basename} ${counter}.${ext}`);
		counter++;
	}
	return path;
}

/** Open a file in the active leaf. */
export async function openInActiveLeaf(app: App, file: TFile): Promise<void> {
	await app.workspace.getLeaf(false).openFile(file);
}
