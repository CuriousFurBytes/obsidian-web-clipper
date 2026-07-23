import { App, ButtonComponent, Modal, Setting } from 'obsidian';

export interface ConfirmModalOptions {
	title: string;
	message: string;
	ctaText?: string;
	/** Style the confirm button as destructive (red). */
	destructive?: boolean;
	onConfirm: () => void | Promise<void>;
}

/** Small reusable confirmation dialog for destructive or surprising actions. */
export class ConfirmModal extends Modal {
	private options: ConfirmModalOptions;

	constructor(app: App, options: ConfirmModalOptions) {
		super(app);
		this.options = options;
	}

	onOpen() {
		const { contentEl, titleEl } = this;
		contentEl.addClass('web-clipper-confirm-modal');
		titleEl.setText(this.options.title);

		contentEl.createEl('p', {
			text: this.options.message,
			cls: 'web-clipper-confirm-message',
		});

		new Setting(contentEl.createDiv({ cls: 'modal-button-container' }))
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText('Cancel');
				btn.onClick(() => this.close());
			})
			.addButton((btn: ButtonComponent) => {
				btn.setButtonText(this.options.ctaText ?? 'Confirm');
				if (this.options.destructive) {
					btn.setWarning();
				} else {
					btn.setCta();
				}
				btn.onClick(async () => {
					this.close();
					await this.options.onConfirm();
				});
			});
	}

	onClose() {
		this.contentEl.empty();
	}
}
