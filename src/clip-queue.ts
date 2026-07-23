import { Notice } from 'obsidian';
import { QueuedClip } from './types';
import { FetchError } from './fetch-utils';

const MAX_ATTEMPTS = 5;

interface QueueHost {
	settings: { clipQueue: QueuedClip[] };
	saveSettings(): Promise<void>;
}

/**
 * Persistent retry queue for clips that failed for transient reasons.
 * The actual clipping is injected so the queue stays independent of the
 * fetch/save pipeline.
 */
export class ClipQueue {
	constructor(
		private host: QueueHost,
		private clip: (url: string) => Promise<void>
	) {}

	get size(): number {
		return this.host.settings.clipQueue.length;
	}

	async add(url: string, error: string): Promise<void> {
		const existing = this.host.settings.clipQueue.find(q => q.url === url);
		if (existing) {
			existing.lastError = error;
		} else {
			this.host.settings.clipQueue.push({
				url,
				addedAt: new Date().toISOString(),
				attempts: 0,
				lastError: error,
			});
		}
		await this.host.saveSettings();
	}

	async clear(): Promise<void> {
		this.host.settings.clipQueue = [];
		await this.host.saveSettings();
	}

	/**
	 * Retry every queued clip. Successful and permanently-failed entries are
	 * removed; retryable failures stay queued until MAX_ATTEMPTS.
	 */
	async process(): Promise<void> {
		if (this.size === 0) return;

		let saved = 0;
		for (const item of [...this.host.settings.clipQueue]) {
			try {
				await this.clip(item.url);
				this.remove(item.url);
				saved++;
			} catch (err) {
				item.attempts++;
				item.lastError = (err as Error).message;
				const retryable = err instanceof FetchError && err.retryable;
				if (!retryable || item.attempts >= MAX_ATTEMPTS) {
					this.remove(item.url);
					new Notice(`Web Clipper: Giving up on queued clip ${item.url} — ${item.lastError}`);
				}
			}
		}

		await this.host.saveSettings();

		if (saved > 0) {
			new Notice(`Web Clipper: Saved ${saved} queued clip(s)`);
		}
	}

	private remove(url: string): void {
		this.host.settings.clipQueue = this.host.settings.clipQueue.filter(
			q => q.url !== url
		);
	}
}
