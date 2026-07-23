import { requestUrl, RequestUrlResponse } from 'obsidian';
import { ClippedPage } from './types';
import {
	BROWSER_HEADERS,
	getCharsetFromContentType,
	getCharsetFromHtml,
	httpErrorMessage,
} from './fetch-utils';

export async function fetchAndParsePage(url: string): Promise<ClippedPage> {
	const html = await fetchHtml(url);
	return parseHtml(html, url);
}

async function fetchHtml(url: string): Promise<string> {
	let response = await requestUrl({ url, headers: BROWSER_HEADERS, throw: false });

	// A few sites reject a spoofed browser UA but accept the default one,
	// so retry once without custom headers before giving up.
	if (response.status >= 400) {
		const fallback = await requestUrl({ url, throw: false });
		if (fallback.status < 400) {
			response = fallback;
		}
	}

	if (response.status >= 400) {
		throw new Error(httpErrorMessage(response.status));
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

	const title = getMetaContent(doc, 'og:title')
		|| doc.querySelector('title')?.textContent?.trim()
		|| '';

	const author = getMetaContent(doc, 'author')
		|| getMetaContent(doc, 'article:author')
		|| getMetaContent(doc, 'og:article:author')
		|| doc.querySelector('[rel="author"]')?.textContent?.trim()
		|| '';

	const description = getMetaContent(doc, 'og:description')
		|| getMetaContent(doc, 'description')
		|| '';

	const ogImage = getMetaContent(doc, 'og:image') || '';

	const siteName = getMetaContent(doc, 'og:site_name')
		|| new URL(url).hostname
		|| '';

	const publishedDate = getMetaContent(doc, 'article:published_time')
		|| getMetaContent(doc, 'date')
		|| '';

	const contentElement = extractMainContent(doc);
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
