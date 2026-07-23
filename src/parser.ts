import { requestUrl, RequestUrlResponse } from 'obsidian';
import { ClippedPage } from './types';
import { Readability } from '@mozilla/readability';
import {
	BROWSER_HEADERS,
	FetchError,
	getCharsetFromContentType,
	getCharsetFromHtml,
	httpErrorMessage,
	isRetryableStatus,
} from './fetch-utils';

export async function fetchAndParsePage(url: string): Promise<ClippedPage> {
	const html = await fetchHtml(url);
	return parseHtml(html, url);
}

async function fetchHtml(url: string): Promise<string> {
	let response: RequestUrlResponse;
	try {
		response = await requestUrl({ url, headers: BROWSER_HEADERS, throw: false });
	} catch (err) {
		// requestUrl throws even with throw:false on network-level failures
		throw new FetchError(
			`Could not reach the site — ${(err as Error).message || 'network error'}`,
			true
		);
	}

	// A few sites reject a spoofed browser UA but accept the default one,
	// so retry once without custom headers before giving up.
	if (response.status >= 400) {
		try {
			const fallback = await requestUrl({ url, throw: false });
			if (fallback.status < 400) {
				response = fallback;
			}
		} catch {
			// keep the original response's status for the error below
		}
	}

	if (response.status >= 400) {
		throw new FetchError(
			httpErrorMessage(response.status),
			isRetryableStatus(response.status)
		);
	}

	return decodeResponse(response);
}

// Decode the response body honoring the page's declared charset.
// requestUrl's .text always decodes as UTF-8, which garbles pages served
// as ISO-8859-1, Shift_JIS, GBK, etc.
function decodeResponse(response: RequestUrlResponse): string {
	const contentType = getHeader(response.headers, 'content-type');
	let charset = getCharsetFromContentType(contentType);

	if (!charset) {
		// Sniff <meta charset=...> from the first chunk of the document
		const head = new TextDecoder('utf-8', { fatal: false }).decode(
			response.arrayBuffer.slice(0, 4096)
		);
		charset = getCharsetFromHtml(head);
	}

	if (charset && !/^utf-?8$/i.test(charset)) {
		try {
			return new TextDecoder(charset).decode(response.arrayBuffer);
		} catch {
			// Unknown/unsupported charset — fall through to default decoding
		}
	}

	return response.text;
}

function getHeader(headers: Record<string, string>, name: string): string {
	for (const key of Object.keys(headers)) {
		if (key.toLowerCase() === name.toLowerCase()) {
			return headers[key];
		}
	}
	return '';
}

export function parseHtml(html: string, url: string): ClippedPage {
	const doc = new DOMParser().parseFromString(html, 'text/html');
	const article = runReadability(doc, url);

	const title = getMetaContent(doc, 'og:title')
		|| doc.querySelector('title')?.textContent?.trim()
		|| article?.title
		|| '';

	const author = getMetaContent(doc, 'author')
		|| getMetaContent(doc, 'article:author')
		|| getMetaContent(doc, 'og:article:author')
		|| doc.querySelector('[rel="author"]')?.textContent?.trim()
		|| article?.byline
		|| '';

	const description = getMetaContent(doc, 'og:description')
		|| getMetaContent(doc, 'description')
		|| article?.excerpt
		|| '';

	const ogImage = getMetaContent(doc, 'og:image') || '';

	const siteName = getMetaContent(doc, 'og:site_name')
		|| article?.siteName
		|| new URL(url).hostname
		|| '';

	const publishedDate = getMetaContent(doc, 'article:published_time')
		|| getMetaContent(doc, 'date')
		|| article?.publishedTime
		|| '';

	const contentElement = article
		? new DOMParser().parseFromString(article.content, 'text/html').body
		: extractMainContent(doc);
	const content = htmlToMarkdown(contentElement);

	return {
		url,
		title,
		author,
		description,
		ogImage: resolveUrl(ogImage, url),
		siteName,
		publishedDate,
		content,
		rawHtml: html,
	};
}

function getMetaContent(doc: Document, name: string): string {
	const selectors = [
		`meta[property="${name}"]`,
		`meta[name="${name}"]`,
		`meta[itemprop="${name}"]`,
	];

	for (const selector of selectors) {
		const el = doc.querySelector(selector);
		if (el) {
			const content = el.getAttribute('content')?.trim();
			if (content) return content;
		}
	}
	return '';
}

function resolveUrl(href: string, baseUrl: string): string {
	if (!href) return '';
	try {
		return new URL(href, baseUrl).href;
	} catch {
		return href;
	}
}

interface ReadableArticle {
	title: string;
	content: string;
	byline: string;
	excerpt: string;
	siteName: string;
	publishedTime: string;
}

// Run Mozilla Readability (the engine behind Firefox Reader Mode) for
// high-quality article extraction. Returns null when the page isn't
// article-like, in which case we fall back to the selector heuristics.
function runReadability(doc: Document, url: string): ReadableArticle | null {
	try {
		// Readability mutates the document, so work on a clone
		const clone = doc.cloneNode(true) as Document;
		const article = new Readability(clone, { charThreshold: 100 }).parse();
		if (!article?.content || (article.textContent?.trim().length ?? 0) < 100) {
			return null;
		}
		return {
			title: article.title ?? '',
			content: article.content,
			byline: article.byline ?? '',
			excerpt: article.excerpt ?? '',
			siteName: article.siteName ?? '',
			publishedTime: article.publishedTime ?? '',
		};
	} catch (err) {
		console.warn('Web Clipper: Readability failed, using fallback extraction', err, url);
		return null;
	}
}

function extractMainContent(doc: Document): Element {
	// Try common content selectors in priority order
	const selectors = [
		'article',
		'[role="main"]',
		'main',
		'.post-content',
		'.article-content',
		'.entry-content',
		'.content',
		'#content',
		'.post',
		'.article',
	];

	for (const selector of selectors) {
		const el = doc.querySelector(selector);
		if (el && el.textContent && el.textContent.trim().length > 100) {
			return el;
		}
	}

	return doc.body || doc.documentElement;
}

function htmlToMarkdown(element: Element): string {
	// Remove unwanted elements
	const clone = element.cloneNode(true) as Element;
	const removeSelectors = [
		'script', 'style', 'nav', 'header', 'footer',
		'.sidebar', '.nav', '.menu', '.advertisement', '.ad',
		'.comments', '.comment', '#comments', '.social-share',
		'.related-posts', '.newsletter', 'iframe', 'noscript',
	];
	for (const selector of removeSelectors) {
		clone.querySelectorAll(selector).forEach(el => el.remove());
	}

	return convertNode(clone).trim();
}

function convertNode(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return node.textContent?.replace(/\s+/g, ' ') || '';
	}

	if (node.nodeType !== Node.ELEMENT_NODE) {
		return '';
	}

	const el = node as Element;
	const tag = el.tagName.toLowerCase();
	const children = Array.from(el.childNodes).map(convertNode).join('');

	switch (tag) {
		case 'h1': return `\n\n# ${children.trim()}\n\n`;
		case 'h2': return `\n\n## ${children.trim()}\n\n`;
		case 'h3': return `\n\n### ${children.trim()}\n\n`;
		case 'h4': return `\n\n#### ${children.trim()}\n\n`;
		case 'h5': return `\n\n##### ${children.trim()}\n\n`;
		case 'h6': return `\n\n###### ${children.trim()}\n\n`;
		case 'p': return `\n\n${children.trim()}\n\n`;
		case 'br': return '\n';
		case 'hr': return '\n\n---\n\n';
		case 'strong':
		case 'b': return `**${children.trim()}**`;
		case 'em':
		case 'i': return `*${children.trim()}*`;
		case 'code': return `\`${children.trim()}\``;
		case 'pre': {
			const codeEl = el.querySelector('code');
			const lang = codeEl?.className?.match(/language-(\w+)/)?.[1] || '';
			const text = codeEl?.textContent || el.textContent || '';
			return `\n\n\`\`\`${lang}\n${text.trim()}\n\`\`\`\n\n`;
		}
		case 'blockquote': return `\n\n> ${children.trim().replace(/\n/g, '\n> ')}\n\n`;
		case 'a': {
			const href = el.getAttribute('href');
			if (href && children.trim()) {
				return `[${children.trim()}](${href})`;
			}
			return children;
		}
		case 'img': {
			const src = el.getAttribute('src');
			const alt = el.getAttribute('alt') || '';
			if (src) return `![${alt}](${src})`;
			return '';
		}
		case 'ul':
		case 'ol': return `\n\n${children}\n\n`;
		case 'li': {
			const parent = el.parentElement;
			if (parent?.tagName.toLowerCase() === 'ol') {
				const index = Array.from(parent.children).indexOf(el) + 1;
				return `${index}. ${children.trim()}\n`;
			}
			return `- ${children.trim()}\n`;
		}
		case 'table': return convertTable(el);
		case 'figure': return children;
		case 'figcaption': return `\n*${children.trim()}*\n`;
		case 'div':
		case 'section':
		case 'span':
		case 'article':
		case 'main':
			return children;
		default:
			return children;
	}
}

function convertTable(table: Element): string {
	const rows = table.querySelectorAll('tr');
	if (rows.length === 0) return '';

	const result: string[] = [];

	rows.forEach((row, rowIndex) => {
		const cells = row.querySelectorAll('th, td');
		const cellTexts = Array.from(cells).map(cell =>
			cell.textContent?.trim().replace(/\|/g, '\\|') || ''
		);
		result.push(`| ${cellTexts.join(' | ')} |`);

		if (rowIndex === 0) {
			result.push(`| ${cellTexts.map(() => '---').join(' | ')} |`);
		}
	});

	return `\n\n${result.join('\n')}\n\n`;
}
