import { Menu, MenuItem, Notice, Plugin } from 'obsidian';
import { ClippedPage, DEFAULT_SETTINGS, WebClipperSettings } from './types';
import { fetchAndParsePage } from './parser';
import { ClipModal } from './clip-modal';
import { WebClipperSettingTab } from './settings-tab';
import { applyTemplate, findMatchingTemplate } from './template';
import { extractUrl, FetchError } from './fetch-utils';
import { findExistingClip } from './duplicates';
import { saveClippedNote } from './note-writer';
import { openInActiveLeaf } from './vault-utils';
import { ClipQueue } from './clip-queue';
import { ManualUrlModal } from './manual-url-modal';
import { ConfirmModal } from './confirm-modal';

export default class WebClipperPlugin extends Plugin {
	settings: WebClipperSettings = DEFAULT_SETTINGS;
	queue: ClipQueue = new ClipQueue(this, (url) => this.clipDirect(url));

	async onload() {
		await this.loadSettings();

		this.registerShareMenus();
		this.registerProtocolHandlers();
		this.registerCommands();
		this.registerQueueTriggers();

		this.addRibbonIcon('scissors', 'Web Clipper', () => this.clipFromClipboard(true));
		this.addSettingTab(new WebClipperSettingTab(this.app, this));
	}

	// === Entry points ===

	private registerShareMenus() {
		// Hook into Obsidian's internal 'receive-text-menu' event.
		// This fires when the user shares text/URL to Obsidian from another app
		// on mobile (iOS/Android share sheet). Obsidian presents a menu, and we
		// add a "Web Clipper" button to it.
		// Note: This is an undocumented internal event (hence @ts-ignore).
		if (this.settings.extendShareMenu) {
			this.registerEvent(
				// @ts-ignore — internal Obsidian mobile event
				this.app.workspace.on('receive-text-menu', (menu: Menu, shareText: string) => {
					menu.addItem((item: MenuItem) => {
						item.setTitle('Clip to new note');
						item.setIcon('scissors');
						item.onClick(async () => {
							const url = extractUrl(shareText);
							if (url) {
								await this.clipUrl(url);
							} else {
								new Notice('Web Clipper: No URL found in shared content');
							}
						});
					});
				}),
			);
		}

		// Hook into Obsidian's 'url-menu' event for URL context menus
		// (right-click/long-press on a URL anywhere in Obsidian)
		this.registerEvent(
			// @ts-ignore — internal Obsidian event
			this.app.workspace.on('url-menu', (menu: Menu, url: string) => {
				if (url && /^https?:\/\//i.test(url)) {
					menu.addItem((item: MenuItem) => {
						item.setTitle('Clip this URL');
						item.setIcon('scissors');
						item.onClick(async () => {
							await this.clipUrl(url);
						});
					});
				}
			}),
		);
	}

	private registerProtocolHandlers() {
		// obsidian://web-clipper?url=...
		this.registerObsidianProtocolHandler('web-clipper', async (params) => {
			const url = params.url;
			if (!url) {
				new Notice('Web Clipper: No URL provided');
				return;
			}
			await this.clipUrl(url);
		});

		// obsidian://clip?url=... (or ?text=...)
		this.registerObsidianProtocolHandler('clip', async (params) => {
			const shared = params.url || params.text || params.title || '';
			const extracted = extractUrl(shared);
			if (!extracted) {
				new Notice('Web Clipper: Could not find a URL in shared content');
				return;
			}
			await this.clipUrl(extracted);
		});
	}

	private registerCommands() {
		this.addCommand({
			id: 'clip-url-from-clipboard',
			name: 'Clip URL from clipboard',
			callback: () => this.clipFromClipboard(false),
		});

		this.addCommand({
			id: 'clip-url-manual',
			name: 'Clip URL...',
			callback: () => this.openManualUrlModal(),
		});

		this.addCommand({
			id: 'retry-queued-clips',
			name: 'Retry queued clips',
			callback: async () => {
				if (this.queue.size === 0) {
					new Notice('Web Clipper: No queued clips');
					return;
				}
				await this.queue.process();
			},
		});

		this.addCommand({
			id: 'clear-clip-queue',
			name: 'Clear clip queue',
			callback: () => {
				if (this.queue.size === 0) {
					new Notice('Web Clipper: No queued clips');
					return;
				}
				new ConfirmModal(this.app, {
					title: 'Clear clip queue',
					message: `Discard ${this.queue.size} queued clip(s)? They will not be retried.`,
					ctaText: 'Clear queue',
					destructive: true,
					onConfirm: async () => {
						await this.queue.clear();
						new Notice('Web Clipper: Clip queue cleared');
					},
				}).open();
			},
		});
	}

	private registerQueueTriggers() {
		// Retry queued clips when connectivity returns...
		this.registerDomEvent(window, 'online', () => {
			void this.queue.process();
		});

		// ...and once on startup, after the vault is ready
		this.app.workspace.onLayoutReady(() => {
			void this.queue.process();
		});
	}

	private async clipFromClipboard(fallbackToManual: boolean) {
		try {
			const text = await navigator.clipboard.readText();
			const url = extractUrl(text);
			if (url) {
				await this.clipUrl(url);
			} else {
				new Notice('No URL found in clipboard. Copy a URL first.');
			}
		} catch {
			if (fallbackToManual) {
				this.openManualUrlModal();
			} else {
				new Notice('Could not read clipboard');
			}
		}
	}

	private openManualUrlModal() {
		new ManualUrlModal(this.app, async (url: string) => {
			if (url) await this.clipUrl(url);
		}).open();
	}

	// === Clipping pipeline ===

	async clipUrl(url: string) {
		try {
			new Notice('Web Clipper: Fetching page...');
			const page = await fetchAndParsePage(url);

			if (this.settings.previewBeforeSave) {
				new ClipModal(this.app, page, this.settings).open();
			} else {
				await this.quickSave(page);
			}
		} catch (err) {
			console.error('Web Clipper error:', err);
			if (err instanceof FetchError && err.retryable) {
				await this.queue.add(url, err.message);
				new Notice(`Web Clipper: ${err.message} Clip queued for retry.`);
			} else {
				new Notice(`Web Clipper: Failed to fetch page — ${(err as Error).message}`);
			}
		}
	}

	/** Fetch and quick-save without queueing — used for queued retries. */
	private async clipDirect(url: string) {
		const page = await fetchAndParsePage(url);
		await this.quickSave(page);
	}

	private async quickSave(page: ClippedPage) {
		// Skip pages that were already clipped; open the existing note instead
		const existing = findExistingClip(this.app, page.url);
		if (existing) {
			new Notice(`Web Clipper: Already clipped — ${existing.basename}`);
			if (this.settings.openNoteAfterSave) {
				await openInActiveLeaf(this.app, existing);
			}
			return;
		}

		const template = findMatchingTemplate(
			page.url,
			this.settings.templates,
			this.settings.defaultTemplateId
		);
		const applied = applyTemplate(template, page);

		await saveClippedNote(this.app, this.settings, page, {
			folder: template.folder || this.settings.defaultFolder,
			filename: applied.filename,
			frontmatter: applied.frontmatter,
			body: applied.body,
		});
	}

	// === Settings ===

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		// Ensure templates array exists
		if (!this.settings.templates || this.settings.templates.length === 0) {
			this.settings.templates = DEFAULT_SETTINGS.templates;
		}
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
