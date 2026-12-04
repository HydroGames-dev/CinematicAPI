/**
 * Wiki viewer: renders docs/wiki/<slug>.md with marked.
 *
 * - docs/wiki/pages.json is an array of {slug, title, section}; the sidebar groups pages by section in file order
 * - wiki.html?page=<slug> selects a page (default "home"); links to "x.md" / "x.md#anchor" become wiki.html?page=x#anchor
 * - headings get GitHub-style ids with anchor links, code blocks are highlighted
 * - search filters by title and, once the page texts are loaded, by content
 */
import { Marked } from '../../../vendor/marked/marked.esm.js';
import { initPage, el, $, escapeHtml, copyText, GITHUB_URL, SITE_URL } from '../ui.js';
import { highlight } from '../highlight.js';

initPage('wiki');

const WIKI_DIR = 'wiki/';
const DEFAULT_PAGE = 'home';
const SITE_PAGES = /^(?:index|editor|cutscene|models|easing|presets|replay|commands|plugin|wiki|404)\.html(?:[?#].*)?$/;
const sidebar = $('.wiki-sidebar');
const article = $('#wiki-article');
const nav = $('#wiki-nav');
const tocEl = $('#wiki-toc');
const searchInput = $('#wiki-search');
const resultsEl = $('#wiki-results');

/** @type {{slug: string, title: string, section: string}[]} */
let pages = [];
const textCache = new Map();
let currentSlug = null;

// ---------------------------------------------------------------------------------------------------------------
// Markdown rendering

/** GitHub-style heading slug: lower case, punctuation removed, spaces -> "-". */
function slugify(text, used) {
	let slug = text.toLowerCase().trim()
		.replace(/<[^>]+>/g, '')
		.replace(/[^\p{L}\p{N}\s_-]/gu, '')
		.replace(/\s/g, '-');
	if (used.has(slug)) {
		let n = 1;
		while (used.has(`${slug}-${n}`)) n++;
		slug = `${slug}-${n}`;
	}
	used.add(slug);
	return slug;
}

/** Rewrites a link target: wiki pages to wiki.html?page=..., other relative paths relative to docs/wiki/. */
function rewriteHref(href) {
	if (!href) return href;
	// the pages link to the published site so that they also work on GitHub: keep those links on this copy of the site
	if (href.startsWith(SITE_URL)) {
		const rest = href.slice(SITE_URL.length);
		if (rest === '' || rest.startsWith('#')) return `index.html${rest}`;
		if (SITE_PAGES.test(rest)) return rest;
	}
	if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return href; // absolute URL, protocol or in-page anchor
	const match = href.match(/^(?:\.\/)?([A-Za-z0-9_\-./]+?)\.md(#.*)?$/);
	if (match && !match[1].includes('../')) {
		const slug = match[1].replace(/^wiki\//, '');
		return `wiki.html?page=${encodeURIComponent(slug)}${match[2] ?? ''}`;
	}
	if (href.startsWith('../')) return href.slice(3); // ../editor.html -> editor.html (site root)
	if (SITE_PAGES.test(href)) return href; // links to the site's own tools
	return WIKI_DIR + href.replace(/^\.\//, '');
}

function createMarked(headings) {
	const used = new Set();
	return new Marked({
		gfm: true,
		renderer: {
			heading({ tokens, depth }) {
				const html = this.parser.parseInline(tokens);
				const text = html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
				const id = slugify(text, used);
				headings.push({ depth, id, text });
				return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link to this section">#</a>${html}</h${depth}>\n`;
			},
			code({ text, lang }) {
				let language = (lang || '').trim().split(/\s+/)[0];
				if (!language && /^\/[a-z]/m.test(text)) language = 'command'; // unlabelled blocks of /commands
				return `<div class="code-block"><pre class="code"${language ? ` data-lang="${escapeHtml(language)}"` : ''}><code>${highlight(text, language)}</code></pre><button class="btn btn-sm copy-btn" type="button">Copy</button></div>\n`;
			},
			link({ href, title, tokens }) {
				const text = this.parser.parseInline(tokens);
				const target = rewriteHref(href);
				const external = /^https?:\/\//i.test(target);
				return `<a href="${escapeHtml(target)}"${title ? ` title="${escapeHtml(title)}"` : ''}${external ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`;
			},
			image({ href, title, text }) {
				return `<img src="${escapeHtml(rewriteHref(href))}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy">`;
			},
			table(token) {
				// wrap tables so they can scroll horizontally on small screens
				return `<div class="table-wrap">${this.constructor.prototype.table.call(this, token)}</div>`;
			},
		},
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Data

async function loadIndex() {
	const response = await fetch(`${WIKI_DIR}pages.json`, { cache: 'no-cache' });
	if (!response.ok) throw new Error(`pages.json: HTTP ${response.status}`);
	const data = await response.json();
	if (!Array.isArray(data)) throw new Error('pages.json must be an array');
	return data.filter((p) => p && typeof p.slug === 'string').map((p) => ({ slug: p.slug, title: String(p.title ?? p.slug), section: String(p.section ?? 'Pages') }));
}

async function loadText(slug) {
	if (textCache.has(slug)) return textCache.get(slug);
	const response = await fetch(`${WIKI_DIR}${encodeURIComponent(slug)}.md`, { cache: 'no-cache' });
	if (!response.ok) throw new Error(response.status === 404 ? 'not-found' : `HTTP ${response.status}`);
	const text = await response.text();
	textCache.set(slug, text);
	return text;
}

// ---------------------------------------------------------------------------------------------------------------
// Sidebar

function renderNav() {
	nav.innerHTML = '';
	const sections = new Map();
	for (const page of pages) {
		if (!sections.has(page.section)) sections.set(page.section, []);
		sections.get(page.section).push(page);
	}
	for (const [section, items] of sections) {
		nav.append(el('h2', { class: 'wiki-section' }, section), el('ul', {}, items.map((page) => el('li', {},
			el('a', {
				href: `wiki.html?page=${encodeURIComponent(page.slug)}`, dataset: { slug: page.slug },
				class: page.slug === currentSlug ? 'active' : '', 'aria-current': page.slug === currentSlug ? 'page' : null,
			}, page.title)))));
	}
}

function markActive() {
	for (const link of nav.querySelectorAll('a[data-slug]')) {
		const active = link.dataset.slug === currentSlug;
		link.classList.toggle('active', active);
		if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Page rendering

function pageUrl(slug, hash = '') {
	return `wiki.html?page=${encodeURIComponent(slug)}${hash}`;
}

async function showPage(slug, { hash = location.hash, push = false, fromLink = push } = {}) {
	currentSlug = slug;
	if (push) history.pushState({ slug }, '', pageUrl(slug, hash));
	markActive();
	const meta = pages.find((p) => p.slug === slug);
	let text;
	try {
		// unknown slugs are reported without a request (when the index is loaded)
		if (pages.length && !meta && !textCache.has(slug)) throw new Error('not-found');
		text = await loadText(slug);
	} catch (e) {
		if (slug !== currentSlug) return;
		article.innerHTML = '';
		article.append(
			el('h1', {}, e.message === 'not-found' ? 'Page not found' : 'Could not load this page'),
			el('p', {}, e.message === 'not-found' ? `There is no wiki page called "${slug}".` : `Loading "${slug}" failed (${e.message}).`),
			el('p', {}, el('a', { href: pageUrl(DEFAULT_PAGE) }, 'Go to the wiki home'), ' or pick a page from the list.'));
		tocEl.innerHTML = '';
		document.title = 'Wiki · CinematicAPI';
		return;
	}
	if (slug !== currentSlug) return; // a newer navigation won

	const headings = [];
	article.innerHTML = createMarked(headings).parse(text);
	const title = meta?.title ?? headings.find((h) => h.depth === 1)?.text ?? slug;
	document.title = `${title} · CinematicAPI Wiki`;

	// previous / next + edit link
	const index = pages.findIndex((p) => p.slug === slug);
	const prev = pages[index - 1];
	const next = pages[index + 1];
	article.append(el('nav', { class: 'wiki-pager', 'aria-label': 'Previous and next page' },
		prev ? el('a', { class: 'card card-link', href: pageUrl(prev.slug) }, el('span', { class: 'muted small' }, '← Previous'), el('strong', {}, prev.title)) : el('span'),
		next ? el('a', { class: 'card card-link next', href: pageUrl(next.slug) }, el('span', { class: 'muted small' }, 'Next →'), el('strong', {}, next.title)) : el('span')));
	article.append(el('p', { class: 'muted small wiki-edit' }, el('a', { href: `${GITHUB_URL}/blob/master/docs/wiki/${encodeURIComponent(slug)}.md`, target: '_blank', rel: 'noopener' }, 'Edit this page on GitHub')));

	for (const button of article.querySelectorAll('.copy-btn')) {
		button.addEventListener('click', () => copyText(button.previousElementSibling.textContent));
	}
	renderToc(headings);

	if (hash && hash.length > 1) {
		const target = document.getElementById(decodeURIComponent(hash.slice(1)));
		if (target) { target.scrollIntoView(); return; }
	}
	// on narrow screens the page list sits above the article: when moving to another page, start at the article
	const stacked = fromLink && getComputedStyle(sidebar).position === 'static';
	window.scrollTo(0, stacked ? Math.max(0, article.getBoundingClientRect().top + window.scrollY - ($('#site-header')?.offsetHeight ?? 0)) : 0);
}

function renderToc(headings) {
	tocEl.innerHTML = '';
	const items = headings.filter((h) => h.depth === 2 || h.depth === 3);
	if (items.length < 2) return;
	tocEl.append(el('h2', { class: 'wiki-section' }, 'On this page'), el('ul', {}, items.map((h) => el('li', { class: `depth-${h.depth}` }, el('a', { href: `#${h.id}` }, h.text)))));
}

// ---------------------------------------------------------------------------------------------------------------
// Navigation without reloading

document.addEventListener('click', (e) => {
	const link = e.target.closest('a');
	if (!link || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || link.target === '_blank') return;
	const url = new URL(link.href, location.href);
	if (url.origin !== location.origin || !url.pathname.endsWith('/wiki.html')) return;
	const slug = url.searchParams.get('page') ?? DEFAULT_PAGE;
	e.preventDefault();
	if (slug === currentSlug && url.hash) {
		history.pushState({ slug }, '', pageUrl(slug, url.hash));
		document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
		return;
	}
	// leaving the search results: show the page list again
	searchInput.value = '';
	resultsEl.hidden = true;
	nav.hidden = false;
	showPage(slug, { hash: url.hash, push: slug !== currentSlug || location.hash !== '', fromLink: true });
	article.focus({ preventScroll: true });
});

window.addEventListener('popstate', () => {
	const slug = new URLSearchParams(location.search).get('page') ?? DEFAULT_PAGE;
	if (slug !== currentSlug) showPage(slug, { hash: location.hash });
});

// ---------------------------------------------------------------------------------------------------------------
// Search: titles immediately, page text once loaded

let textsLoading = null;
function loadAllTexts() {
	textsLoading ??= Promise.allSettled(pages.map((p) => loadText(p.slug)));
	return textsLoading;
}

function snippet(text, query) {
	const plain = text.replace(/```[\s\S]*?```/g, ' ')
		.replace(/\]\([^)\s]*\)/g, ']') // link targets
		.replace(/^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/gm, ' ') // table separator rows
		.replace(/[#*`>|[\]()]/g, ' ').replace(/\s+/g, ' '); // "_" stays: names such as in_out_sine are searched for
	const index = plain.toLowerCase().indexOf(query);
	if (index < 0) return null;
	const start = Math.max(0, index - 50);
	const end = Math.min(plain.length, index + query.length + 70);
	const before = escapeHtml(plain.slice(start, index));
	const match = escapeHtml(plain.slice(index, index + query.length));
	const after = escapeHtml(plain.slice(index + query.length, end));
	return `${start > 0 ? '…' : ''}${before}<mark>${match}</mark>${after}${end < plain.length ? '…' : ''}`;
}

async function search() {
	const query = searchInput.value.trim().toLowerCase();
	if (query.length === 0) {
		resultsEl.hidden = true;
		nav.hidden = false;
		return;
	}
	const titleHits = pages.filter((p) => p.title.toLowerCase().includes(query) || p.section.toLowerCase().includes(query));
	const render = (textHits) => {
		resultsEl.innerHTML = '';
		resultsEl.hidden = false;
		nav.hidden = true;
		const all = [...titleHits.map((p) => ({ page: p, html: null })), ...textHits.filter((h) => !titleHits.includes(h.page))];
		if (all.length === 0) {
			resultsEl.append(el('p', { class: 'muted small' }, query.length < 3 ? 'No page title matches.' : 'Nothing found.'));
			return;
		}
		resultsEl.append(el('ul', {}, all.slice(0, 30).map(({ page, html }) => el('li', {},
			el('a', { href: pageUrl(page.slug) }, el('strong', {}, page.title), html ? el('span', { class: 'snippet', html }) : el('span', { class: 'muted small' }, ` · ${page.section}`))))));
	};
	render([]);
	if (query.length >= 3) {
		await loadAllTexts();
		if (searchInput.value.trim().toLowerCase() !== query) return;
		const textHits = [];
		for (const page of pages) {
			const text = textCache.get(page.slug);
			const html = text ? snippet(text, query) : null;
			if (html) textHits.push({ page, html });
		}
		render(textHits);
	}
}

searchInput.addEventListener('input', search);
searchInput.addEventListener('keydown', (e) => {
	if (e.key === 'Enter') resultsEl.querySelector('a')?.click();
	if (e.key === 'Escape') { searchInput.value = ''; search(); }
});

// ---------------------------------------------------------------------------------------------------------------
// Start

async function start() {
	const slug = new URLSearchParams(location.search).get('page') ?? DEFAULT_PAGE;
	try {
		pages = await loadIndex();
	} catch (e) {
		// the wiki has not been published yet (or pages.json is broken): explain instead of failing
		nav.append(el('p', { class: 'muted small' }, 'No page index.'));
		searchInput.disabled = true;
		article.innerHTML = '';
		article.append(
			el('h1', {}, 'The wiki is on its way'),
			el('p', {}, 'The documentation pages could not be loaded (', el('code', {}, 'wiki/pages.json'), ` is missing or invalid: ${e.message}).`),
			el('p', {}, 'Meanwhile, the ', el('a', { href: `${GITHUB_URL}#readme`, target: '_blank', rel: 'noopener' }, 'README on GitHub'),
				' and the PHP doc comments describe the API, and the tools on this site (', el('a', { href: 'editor.html' }, 'Path Editor'), ', ',
				el('a', { href: 'cutscene.html' }, 'Cutscene Builder'), ', ', el('a', { href: 'models.html' }, 'Model Builder'), ') generate working code.'));
		// a page may still exist even without the index
		try {
			await loadText(slug);
			currentSlug = null;
			await showPage(slug, { hash: location.hash });
		} catch { /* nothing to show */ }
		return;
	}
	renderNav();
	await showPage(slug, { hash: location.hash });
	history.replaceState({ slug }, '', pageUrl(slug, location.hash));
}

start();
