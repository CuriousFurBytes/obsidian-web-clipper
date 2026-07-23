import { App, ButtonComponent, Modal, Setting, TextComponent } from 'obsidian';

/** Prompt for a URL to clip, submitted on Enter or via the Clip button. */
export class ManualUrlModal extends Modal {
	private onSubmit: (url: string) => void;
	private urlValue = '';

	constructor(app: App, onSubmit: (url: string) => void) {
		super(app);
		this.onSubmit = onSubmit;
	}

	onOpen() {
		const { contentEl, titleEl } = this;
		titleEl.setText('Clip URL');

		new Setting(contentEl)
			.setName('URL')
			.setDesc('Enter a URL to clip')
			.addText((text: TextComponent) => {
				text.setPlaceholder('https://example.com/article');
				text.onChange((value: string) => {
					this.urlValue = value;
				});
				text.inputEl.addEventListener('keydown', (e: KeyboardEvent) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						this.submit();
					}
				});
				// Focus the input after the modal renders
				setTimeout(() => text.inputEl.focus(), 10);
			});

		new Setting(contentEl).addButton((btn: ButtonComponent) => {
			btn.setButtonText('Clip');
			btn.setCta();
			btn.onClick(() => this.submit());
		});
	}

	private submit() {
		const url = this.urlValue.trim();
		if (url) {
			this.onSubmit(url);
			this.close();
		}
	}

	onClose() {
		this.contentEl.empty();
	}
}
