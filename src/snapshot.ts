import { App, Notice, Platform, normalizePath } from 'obsidian';
import { ClippedPage, WebClipperSettings } from './types';

/**
 * Save the enabled snapshots (preserved HTML and/or PDF) alongside a clipped
 * note. Each snapshot failure is reported but never blocks the note itself.
 */
export async function saveSnapshots(
	app: App,
	settings: WebClipperSettings,
	page: ClippedPage,
	folderPath: string,
	basename: string
): Promise<void> {
	if (settings.saveHtmlSnapshot) {
		try {
			await saveHtmlSnapshot(app, page, folderPath, basename);
		} catch (err) {
			console.error('Web Clipper: HTML snapshot failed', err);
			new Notice(`Web Clipper: HTML snapshot failed — ${(err as Error).message}`);
		}
	}

	if (settings.savePdfSnapshot) {
		try {
			await savePdfSnapshot(app, page.url, folderPath, basename);
		} catch (err) {
			console.error('Web Clipper: PDF snapshot failed', err);
			new Notice(`Web Clipper: PDF snapshot failed — ${(err as Error).message}`);
		}
	}
}

/**
 * Save the original fetched HTML as a .html file next to the note.
 * A <base> tag is injected so relative links, images, and stylesheets
 * still resolve against the original site when the file is opened later.
 */
export async function saveHtmlSnapshot(
	app: App,
	page: ClippedPage,
	folderPath: string,
	basename: string
): Promise<string> {
	const banner = `<!-- Saved from ${page.url} on ${new Date().toISOString()} by Web Clipper Mobile -->\n`;
	let html = page.rawHtml;

	if (!/<base[\s>]/i.test(html)) {
		const baseTag = `<base href="${escapeAttribute(page.url)}">`;
		if (/<head[^>]*>/i.test(html)) {
			html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${baseTag}`);
		} else {
			html = `${baseTag}\n${html}`;
		}
	}

	const path = uniquePath(app, folderPath, basename, 'html');
	await app.vault.create(path, banner + html);
	return path;
}

/**
 * Render the live page to PDF using Electron's printToPDF.
 * Desktop only — mobile Obsidian has no embedded browser engine we can
 * drive, so on mobile this reports a notice and skips.
 */
export async function savePdfSnapshot(
	app: App,
	url: string,
	folderPath: string,
	basename: string
): Promise<string | null> {
	if (!Platform.isDesktopApp) {
		new Notice('Web Clipper: PDF capture is only available on desktop.');
		return null;
	}

	const remote = getElectronRemote();
	if (!remote?.BrowserWindow) {
		new Notice('Web Clipper: PDF capture is not supported in this Obsidian version.');
		return null;
	}

	const win = new remote.BrowserWindow({
		show: false,
		width: 1200,
		height: 1600,
		webPreferences: {
			sandbox: true,
			nodeIntegration: false,
			contextIsolation: true,
		},
	});

	try {
		await win.loadURL(url);
		// Give client-side rendering and lazy-loaded images a moment to settle
		await sleep(2000);
		const data = await win.webContents.printToPDF({
			printBackground: true,
			margins: { marginType: 'default' },
		});

		const path = uniquePath(app, folderPath, basename, 'pdf');
		await app.vault.createBinary(path, toArrayBuffer(data));
		return path;
	} finally {
		win.destroy();
	}
}

function getElectronRemote(): any {
	const req = (window as any).require;
	if (!req) return null;
	try {
		const remote = req('@electron/remote');
		if (remote) return remote;
	} catch {
		// not exposed — try the legacy module below
	}
	try {
		return req('electron')?.remote ?? null;
	} catch {
		return null;
	}
}

function uniquePath(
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

function toArrayBuffer(data: Uint8Array): ArrayBuffer {
	return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

function escapeAttribute(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
