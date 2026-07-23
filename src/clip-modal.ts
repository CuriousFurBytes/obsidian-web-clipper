import {
	App,
	Component,
	MarkdownRenderer,
	Modal,
	Setting,
	Notice,
	TFolder,
	setIcon,
	DropdownComponent,
	TextComponent,
	TextAreaComponent,
	ButtonComponent,
} from 'obsidian';
import { ClipTemplate, ClippedPage, WebClipperSettings } from './types';
import { applyTemplate, generateNoteContent, findMatchingTemplate } from './template';
import { findExistingClip } from './duplicates';
import { saveClippedNote } from './note-writer';
import { openInActiveLeaf } from './vault-utils';

export class ClipModal extends Modal {
	private page: ClippedPage;
	private settings: WebClipperSettings;
	private selectedTemplate: ClipTemplate;
	private folder: string;
	private filename: string;
	private frontmatter: Record<string, string>;
	private bodyContent: string;

	// UI components for live updates
	private folderInput: TextComponent | null = null;
	private filenameInput: TextComponent | null = null;
	private propertiesContainer: HTMLElement | null = null;
	private bodyArea: TextAreaComponent | null = null;

	constructor(app: App, page: ClippedPage, settings: WebClipperSettings) {
		super(app);
		this.page = page;
		this.settings = settings;

		this.selectedTemplate = findMatchingTemplate(
			page.url,
			settings.templates,
			settings.defaultTemplateId
		);
		this.applySelectedTemplate();
	}

	private applySelectedTemplate() {
		const applied = applyTemplate(this.selectedTemplate, this.page);
		this.filename = applied.filename;
		this.frontmatter = applied.frontmatter;
		this.bodyContent = applied.body;
		this.folder = this.selectedTemplate.folder || this.settings.defaultFolder;
	}

	onOpen() {
		const { contentEl, titleEl } = this;
		contentEl.empty();
		contentEl.addClass('web-clipper-modal');

		titleEl.setText('Web Clipper');

		this.renderHeader(contentEl);
		this.renderDuplicateWarning(contentEl);
		this.renderTemplateSelector(contentEl);
		this.renderFileSettings(contentEl);
		this.renderProperties(contentEl);
		this.renderBody(contentEl);
		this.renderActions(contentEl);
	}

	private renderHeader(container: HTMLElement) {
		const header = container.createDiv({ cls: 'web-clipper-header' });

		if (this.page.ogImage) {
			const thumb = header.createDiv({ cls: 'web-clipper-thumb' });
			const img = thumb.createEl('img', {
				attr: { src: this.page.ogImage, alt: '' },
			});
			// Drop the thumbnail cleanly if the image can't be loaded
			img.addEventListener('error', () => thumb.remove());
		}

		const meta = header.createDiv({ cls: 'web-clipper-header-meta' });
		if (this.page.siteName) {
			meta.createEl('span', {
				text: this.page.siteName,
				cls: 'web-clipper-site-chip',
			});
		}
		meta.createEl('div', {
			text: this.page.title || 'Untitled',
			cls: 'web-clipper-page-title',
		});
		const urlEl = meta.createEl('a', {
			text: this.page.url,
			cls: 'web-clipper-url',
			href: this.page.url,
		});
		urlEl.addEventListener('click', (e) => e.preventDefault());
	}

	private renderDuplicateWarning(container: HTMLElement) {
		const existing = findExistingClip(this.app, this.page.url);
		if (!existing) return;

		const banner = container.createDiv({ cls: 'web-clipper-duplicate-warning' });
		const icon = banner.createSpan({ cls: 'web-clipper-warning-icon' });
		setIcon(icon, 'alert-triangle');
		banner.createEl('span', {
			text: `This URL is already clipped: ${existing.path}`,
			cls: 'web-clipper-warning-text',
		});
		const openBtn = banner.createEl('button', { text: 'Open existing' });
		openBtn.addEventListener('click', async () => {
			await openInActiveLeaf(this.app, existing);
			this.close();
		});
	}

	private renderTemplateSelector(container: HTMLElement) {
		new Setting(container)
			.setName('Template')
			.setDesc('Select a template to apply')
			.addDropdown((dropdown: DropdownComponent) => {
				for (const t of this.settings.templates) {
					dropdown.addOption(t.id, t.name);
				}
				dropdown.setValue(this.selectedTemplate.id);
				dropdown.onChange((value: string) => {
					const template = this.settings.templates.find(t => t.id === value);
					if (template) {
						this.selectedTemplate = template;
						this.applySelectedTemplate();
						this.refreshFields();
					}
				});
			});
	}

	private renderFileSettings(container: HTMLElement) {
		new Setting(container)
			.setName('Folder')
			.setDesc('Folder to save the note in')
			.addText((text: TextComponent) => {
				this.folderInput = text;
				text.setPlaceholder('Clippings');
				text.setValue(this.folder);
				text.onChange((value: string) => {
					this.folder = value;
				});

				// Add folder suggest via datalist
				const folders = this.getFolderSuggestions();
				if (folders.length > 0) {
					text.inputEl.setAttribute('list', 'web-clipper-folders');
					const datalist = container.createEl('datalist', {
						attr: { id: 'web-clipper-folders' },
					});
					for (const f of folders) {
						datalist.createEl('option', { attr: { value: f } });
					}
				}
			});

		new Setting(container)
			.setName('Filename')
			.addText((text: TextComponent) => {
				this.filenameInput = text;
				text.setValue(this.filename);
				text.onChange((value: string) => {
					this.filename = value;
				});
			});
	}

	private renderProperties(container: HTMLElement) {
		const section = container.createDiv();
		new Setting(section).setName('Properties').setHeading();
		this.propertiesContainer = section.createDiv();
		this.renderPropertyFields();
	}

	private renderPropertyFields() {
		if (!this.propertiesContainer) return;
		this.propertiesContainer.empty();

		for (const [key, value] of Object.entries(this.frontmatter)) {
			new Setting(this.propertiesContainer)
				.setName(key)
				.addText((text: TextComponent) => {
					text.setValue(value);
					text.onChange((newValue: string) => {
						this.frontmatter[key] = newValue;
					});
				});
		}
	}

	private renderBody(container: HTMLElement) {
		const section = container.createDiv({ cls: 'web-clipper-body' });
		new Setting(section).setName('Content').setHeading();

		const bodySetting = new Setting(section)
			.addTextArea((textarea: TextAreaComponent) => {
				this.bodyArea = textarea;
				textarea.setValue(this.bodyContent);
				textarea.onChange((value: string) => {
					this.bodyContent = value;
				});
				textarea.inputEl.rows = 15;
			});
		bodySetting.settingEl.addClass('web-clipper-textarea-setting');
	}

	private renderActions(container: HTMLElement) {
		const btnContainer = container.createDiv({ cls: 'modal-button-container' });

		new Setting(btnContainer)
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText('Cancel');
				btn.onClick(() => this.close());
			})
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText('Review & Save');
				btn.setCta();
				btn.onClick(() => {
					new ClipPreviewModal(this.app, this.settings, this.page, {
						frontmatter: this.frontmatter,
						body: this.bodyContent,
						folder: this.folder,
						filename: this.filename,
					}).open();
					this.close();
				});
			});
	}

	private refreshFields() {
		if (this.folderInput) this.folderInput.setValue(this.folder);
		if (this.filenameInput) this.filenameInput.setValue(this.filename);
		if (this.bodyArea) this.bodyArea.setValue(this.bodyContent);
		this.renderPropertyFields();
	}

	private getFolderSuggestions(): string[] {
		const folders: string[] = [];
		const recurse = (folder: TFolder) => {
			folders.push(folder.path);
			for (const child of folder.children) {
				if (child instanceof TFolder) {
					recurse(child);
				}
			}
		};
		recurse(this.app.vault.getRoot());
		return folders.filter(f => f !== '/');
	}

	onClose() {
		this.contentEl.empty();
	}
}

interface ClipDraft {
	frontmatter: Record<string, string>;
	body: string;
	folder: string;
	filename: string;
}

class ClipPreviewModal extends Modal {
	private settings: WebClipperSettings;
	private page: ClippedPage;
	private draft: ClipDraft;
	private renderComponent: Component;

	constructor(
		app: App,
		settings: WebClipperSettings,
		page: ClippedPage,
		draft: ClipDraft
	) {
		super(app);
		this.settings = settings;
		this.page = page;
		this.draft = draft;
		this.renderComponent = new Component();
	}

	onOpen() {
		const { contentEl, titleEl } = this;
		contentEl.addClass('web-clipper-preview-modal');

		titleEl.setText('Preview Clipping');

		// Destination path chip
		const info = contentEl.createDiv({ cls: 'web-clipper-preview-info' });
		const pathChip = info.createDiv({ cls: 'web-clipper-preview-filepath' });
		const folderIcon = pathChip.createSpan({ cls: 'web-clipper-path-icon' });
		setIcon(folderIcon, 'folder');
		pathChip.createSpan({
			text: `${this.draft.folder}/${this.draft.filename}.md`,
		});

		// Rendered preview
		const previewContainer = contentEl.createDiv({ cls: 'web-clipper-preview' });
		const content = generateNoteContent(this.draft.frontmatter, this.draft.body);
		this.renderComponent.load();
		MarkdownRenderer.render(
			this.app,
			content,
			previewContainer,
			'',
			this.renderComponent,
		);

		// Actions
		const btnContainer = contentEl.createDiv({ cls: 'modal-button-container' });
		new Setting(btnContainer)
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText('Back');
				btn.onClick(() => this.close());
			})
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText('Save Note');
				btn.setCta();
				btn.onClick(() => this.saveNote());
			});
	}

	private async saveNote() {
		try {
			await saveClippedNote(this.app, this.settings, this.page, this.draft);
			this.close();
		} catch (err) {
			new Notice(`Error saving clip: ${(err as Error).message}`);
			console.error('Web Clipper save error:', err);
		}
	}

	onClose() {
		this.renderComponent.unload();
		this.contentEl.empty();
	}
}
