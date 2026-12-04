/**
 * Shared UI helpers: site header/footer, theme, toasts, clipboard, downloads, file picking, local library
 * (saved paths / cutscenes in localStorage), share links, Minecraft text formatting and output panels.
 */
import { highlight } from './highlight.js';

export const GITHUB_URL = 'https://github.com/HydroGames-dev/CinematicAPI';
export const SITE_URL = 'https://hydrogames-dev.github.io/CinematicAPI/';

const NAV = [
	{ id: 'home', label: 'Home', href: 'index.html' },
	{ id: 'editor', label: 'Path Editor', href: 'editor.html' },
	{ id: 'cutscene', label: 'Cutscene Builder', href: 'cutscene.html' },
	{ id: 'models', label: 'Model Builder', href: 'models.html' },
	{
		id: 'tools', label: 'Tools', children: [
			{ id: 'easing', label: 'Easing curves', href: 'easing.html', description: 'Visualise and compare every ease' },
			{ id: 'presets', label: 'Presets', href: 'presets.html', description: 'Camera presets and preset builder' },
			{ id: 'replay', label: 'Replay Viewer', href: 'replay.html', description: 'Open .replay files in 3D' },
			{ id: 'commands', label: 'Command Builder', href: 'commands.html', description: 'Every /cinematic command' },
			{ id: 'plugin', label: 'Plugin Generator', href: 'plugin.html', description: 'Download a ready-to-run plugin' },
		],
	},
	{ id: 'wiki', label: 'Wiki', href: 'wiki.html' },
];

// ---------------------------------------------------------------------------------------------------------------
// DOM helpers

/** Creates an element: el('button', {class: 'btn', onclick: fn}, 'Label') */
export function el(tag, attrs = {}, ...children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs ?? {})) {
		if (value === null || value === undefined || value === false) continue;
		if (key === 'class') node.className = value;
		else if (key === 'html') node.innerHTML = value;
		else if (key === 'text') node.textContent = value;
		else if (key === 'style' && typeof value === 'object') {
			for (const [property, v] of Object.entries(value)) {
				if (property.startsWith('--')) node.style.setProperty(property, v);
				else node.style[property] = v;
			}
		}
		else if (key === 'dataset') Object.assign(node.dataset, value);
		else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
		else if (value === true) node.setAttribute(key, '');
		else node.setAttribute(key, value);
	}
	for (const child of children.flat()) {
		if (child === null || child === undefined || child === false) continue;
		node.append(child instanceof Node ? child : document.createTextNode(String(child)));
	}
	return node;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function escapeHtml(text) {
	return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Rounds for display: 1.50000001 -> "1.5". */
export function fmt(value, digits = 2) {
	if (value === null || value === undefined || Number.isNaN(value)) return '';
	const n = Number(value);
	return String(Math.round(n * 10 ** digits) / 10 ** digits);
}

/** m:ss.cc clock for timelines. */
export function clock(seconds) {
	const m = Math.floor(Math.max(0, seconds) / 60);
	const s = Math.max(0, seconds) - m * 60;
	return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Runs fn ms after the last call. The returned function also has flush() (run a pending call now) and cancel(). */
export function debounce(fn, ms = 200) {
	let timer = 0;
	let pending = null;
	const run = () => {
		const args = pending;
		pending = null;
		timer = 0;
		if (args) fn(...args);
	};
	const debounced = (...args) => {
		pending = args;
		clearTimeout(timer);
		timer = setTimeout(run, ms);
	};
	debounced.flush = () => { clearTimeout(timer); run(); };
	debounced.cancel = () => { clearTimeout(timer); pending = null; timer = 0; };
	return debounced;
}

// ---------------------------------------------------------------------------------------------------------------
// Theme

export function getTheme() {
	return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme) {
	document.documentElement.dataset.theme = theme;
	try { localStorage.setItem('cinematic.theme', theme); } catch { /* private mode */ }
	window.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
}

/** Reads a CSS custom property of the current theme. */
export function cssVar(name) {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// ---------------------------------------------------------------------------------------------------------------
// Header / footer

const ICONS = {
	sun: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
	moon: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
	github: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>',
	menu: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
	logo: '<svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true"><rect x="2" y="8" width="20" height="16" rx="3" fill="var(--accent)"/><path d="M22 13l8-4v14l-8-4z" fill="var(--accent-2)"/><circle cx="12" cy="16" r="4" fill="var(--bg)"/></svg>',
};

/**
 * Builds the shared header (navigation, theme toggle) and footer. Call once per page.
 * @param {string} active id of the current page (see NAV)
 */
export function initPage(active) {
	let header = document.getElementById('site-header');
	if (!header) {
		header = el('header', { id: 'site-header' });
		document.body.prepend(header);
	}
	header.className = 'site-header';
	header.innerHTML = '';
	const skip = el('a', { class: 'skip-link', href: '#main' }, 'Skip to content');
	const brand = el('a', { class: 'brand', href: 'index.html', html: `${ICONS.logo}<span>Cinematic<strong>API</strong></span>` });
	const menuButton = el('button', { class: 'icon-btn nav-toggle', type: 'button', 'aria-label': 'Menu', 'aria-expanded': 'false', 'aria-controls': 'site-nav', html: ICONS.menu });
	const nav = el('nav', { class: 'site-nav', id: 'site-nav', 'aria-label': 'Main' });
	const list = el('ul', { class: 'nav-list' });

	for (const item of NAV) {
		if (item.children) {
			const isActive = item.children.some((c) => c.id === active);
			const button = el('button', { class: `nav-link dropdown-toggle${isActive ? ' active' : ''}`, type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'true' }, item.label, el('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
			const menu = el('ul', { class: 'dropdown-menu', role: 'menu' });
			for (const child of item.children) {
				menu.append(el('li', { role: 'none' }, el('a', { role: 'menuitem', href: child.href, class: child.id === active ? 'active' : '', 'aria-current': child.id === active ? 'page' : null },
					el('span', { class: 'dd-label' }, child.label), el('span', { class: 'dd-desc' }, child.description))));
			}
			const li = el('li', { class: 'dropdown' }, button, menu);
			const close = () => { li.classList.remove('open'); button.setAttribute('aria-expanded', 'false'); };
			button.addEventListener('click', (e) => {
				e.stopPropagation();
				const open = !li.classList.contains('open');
				li.classList.toggle('open', open);
				button.setAttribute('aria-expanded', String(open));
				if (open) menu.querySelector('a')?.focus();
			});
			li.addEventListener('keydown', (e) => {
				const links = [...menu.querySelectorAll('a')];
				const index = links.indexOf(document.activeElement);
				if (e.key === 'Escape') { close(); button.focus(); }
				else if (e.key === 'ArrowDown') { e.preventDefault(); links[(index + 1) % links.length]?.focus(); }
				else if (e.key === 'ArrowUp') { e.preventDefault(); links[(index - 1 + links.length) % links.length]?.focus(); }
			});
			document.addEventListener('click', (e) => { if (!li.contains(e.target)) close(); });
			li.addEventListener('focusout', (e) => { if (!li.contains(e.relatedTarget)) close(); });
			list.append(li);
		} else {
			list.append(el('li', {}, el('a', { class: `nav-link${item.id === active ? ' active' : ''}`, href: item.href, 'aria-current': item.id === active ? 'page' : null }, item.label)));
		}
	}
	list.append(el('li', {}, el('a', { class: 'nav-link', href: GITHUB_URL, target: '_blank', rel: 'noopener', html: `${ICONS.github}<span>GitHub</span>` })));
	nav.append(list);

	const themeButton = el('button', { class: 'icon-btn theme-toggle', type: 'button' });
	const updateThemeButton = () => {
		const dark = getTheme() === 'dark';
		themeButton.innerHTML = dark ? ICONS.sun : ICONS.moon;
		themeButton.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
		themeButton.title = themeButton.getAttribute('aria-label');
	};
	themeButton.addEventListener('click', () => { setTheme(getTheme() === 'dark' ? 'light' : 'dark'); updateThemeButton(); });
	updateThemeButton();

	const setMenu = (open) => {
		header.classList.toggle('nav-open', open);
		menuButton.setAttribute('aria-expanded', String(open));
	};
	menuButton.addEventListener('click', () => setMenu(!header.classList.contains('nav-open')));
	// Phone menu: close it with Escape or a tap outside the header
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && header.classList.contains('nav-open')) { setMenu(false); menuButton.focus(); }
	});
	document.addEventListener('pointerdown', (e) => {
		if (header.classList.contains('nav-open') && !header.contains(e.target)) setMenu(false);
	});

	header.append(skip, el('div', { class: 'header-inner' }, brand, nav, el('div', { class: 'header-actions' }, themeButton, menuButton)));

	if (!document.querySelector('.site-footer') && !document.body.classList.contains('app')) {
		document.body.append(el('footer', { class: 'site-footer' },
			el('div', { class: 'footer-inner' },
				el('span', {}, 'CinematicAPI · MIT licensed · for PocketMine-MP 5 / Axolotl'),
				el('span', { class: 'footer-links' },
					el('a', { href: 'wiki.html' }, 'Wiki'),
					el('a', { href: GITHUB_URL, target: '_blank', rel: 'noopener' }, 'GitHub'),
					el('a', { href: 'vendor/three/LICENSE.txt' }, 'three.js licence'),
					el('a', { href: 'vendor/marked/LICENSE.md' }, 'marked licence'))),
			el('p', { class: 'footer-note' }, 'Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.')));
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Toasts

let toastHost = null;

/** Shows a short, screen-reader-announced message. type: info | success | error */
export function toast(message, type = 'info', ms = 2600) {
	if (!toastHost) {
		toastHost = el('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
		document.body.append(toastHost);
	}
	const node = el('div', { class: `toast toast-${type}` }, message);
	toastHost.append(node);
	requestAnimationFrame(() => node.classList.add('show'));
	setTimeout(() => {
		node.classList.remove('show');
		setTimeout(() => node.remove(), 300);
	}, ms);
}

// ---------------------------------------------------------------------------------------------------------------
// Clipboard, downloads, files

export async function copyText(text, label = 'Copied to clipboard') {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		// fallback for insecure contexts
		const area = el('textarea', { style: { position: 'fixed', opacity: '0' } });
		area.value = text;
		document.body.append(area);
		area.select();
		try { document.execCommand('copy'); } catch { /* ignore */ }
		area.remove();
	}
	toast(label, 'success');
}

export function downloadBlob(filename, blob) {
	const url = URL.createObjectURL(blob);
	const a = el('a', { href: url, download: filename });
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(filename, text, mime = 'application/json') {
	downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

/** Opens the file picker. Resolves with the File (or null when cancelled). */
export function pickFile(accept = '', { multiple = false } = {}) {
	return new Promise((resolve) => {
		// with `multiple`: resolves with an array of Files (empty when cancelled)
		const input = el('input', { type: 'file', accept, multiple: multiple ? true : null, style: { display: 'none' } });
		input.addEventListener('change', () => { resolve(multiple ? [...input.files] : input.files[0] ?? null); input.remove(); });
		input.addEventListener('cancel', () => { resolve(multiple ? [] : null); input.remove(); });
		document.body.append(input);
		input.click();
	});
}

/** Makes an element accept dropped files: handler(firstFile, allFiles). */
export function onFileDrop(target, handler) {
	target.addEventListener('dragover', (e) => {
		if ([...(e.dataTransfer?.types ?? [])].includes('Files')) {
			e.preventDefault();
			target.classList.add('drop-hover');
		}
	});
	target.addEventListener('dragleave', () => target.classList.remove('drop-hover'));
	target.addEventListener('drop', (e) => {
		target.classList.remove('drop-hover');
		const file = e.dataTransfer?.files?.[0];
		if (file) {
			e.preventDefault();
			handler(file, [...e.dataTransfer.files]);
		}
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Local library (localStorage)

const STORE_PREFIX = 'cinematic.';

export const store = {
	get(key, fallback = null) {
		try {
			const raw = localStorage.getItem(STORE_PREFIX + key);
			return raw === null ? fallback : JSON.parse(raw);
		} catch {
			return fallback;
		}
	},
	set(key, value) {
		try {
			localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
			return true;
		} catch {
			toast('Could not save to the browser storage (full or disabled)', 'error');
			return false;
		}
	},
	remove(key) {
		try { localStorage.removeItem(STORE_PREFIX + key); } catch { /* ignore */ }
	},
};

/**
 * Saved items shared between tools: kind = "paths" | "cutscenes" | "models".
 * Stored as {name: {data, savedAt}}.
 */
export const library = {
	all(kind) {
		return store.get(`library.${kind}`, {});
	},
	list(kind) {
		return Object.entries(library.all(kind)).map(([name, entry]) => ({ name, ...entry })).sort((a, b) => a.name.localeCompare(b.name));
	},
	get(kind, name) {
		return library.all(kind)[name]?.data ?? null;
	},
	save(kind, name, data) {
		const all = library.all(kind);
		all[name] = { data, savedAt: Date.now() };
		return store.set(`library.${kind}`, all);
	},
	remove(kind, name) {
		const all = library.all(kind);
		delete all[name];
		store.set(`library.${kind}`, all);
	},
};

// ---------------------------------------------------------------------------------------------------------------
// Share links: state compressed into the URL hash

function bytesToBase64Url(bytes) {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(text) {
	const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
	const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
	return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Encodes a JSON value for a URL hash: "z:<deflate-raw base64url>" or "j:<json base64url>". */
export async function encodeShare(value) {
	const bytes = new TextEncoder().encode(JSON.stringify(value));
	if (typeof CompressionStream !== 'undefined') {
		const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
		const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
		return 'z:' + bytesToBase64Url(compressed);
	}
	return 'j:' + bytesToBase64Url(bytes);
}

export async function decodeShare(text) {
	if (text.startsWith('z:')) {
		if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed share links');
		const stream = new Blob([base64UrlToBytes(text.slice(2))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
		return JSON.parse(await new Response(stream).text());
	}
	if (text.startsWith('j:')) return JSON.parse(new TextDecoder().decode(base64UrlToBytes(text.slice(2))));
	throw new Error('Unknown share link format');
}

/** Reads "#key=value" style state from the URL hash. */
export function readHashParam(key) {
	const hash = location.hash.slice(1);
	for (const part of hash.split('&')) {
		const [k, ...rest] = part.split('=');
		if (k === key) return decodeURIComponent(rest.join('='));
	}
	return null;
}

export async function makeShareUrl(key, value) {
	const encoded = await encodeShare(value);
	return `${location.origin}${location.pathname}#${key}=${encodeURIComponent(encoded)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Minecraft text formatting (§ codes)

const MC_COLORS = {
	0: '#000000', 1: '#0000AA', 2: '#00AA00', 3: '#00AAAA', 4: '#AA0000', 5: '#AA00AA', 6: '#FFAA00', 7: '#AAAAAA',
	8: '#555555', 9: '#5555FF', a: '#55FF55', b: '#55FFFF', c: '#FF5555', d: '#FF55FF', e: '#FFFF55', f: '#FFFFFF',
	g: '#DDD605', h: '#E3D4D1', i: '#CECACA', j: '#443A3B', m: '#971607', n: '#B4684D', p: '#DEB12D', q: '#47A036',
	s: '#2CBAA8', t: '#21497B', u: '#9A5CC6', v: '#EB7114',
};

/** Converts "§6Gold §lbold" to safe HTML spans. */
export function mcFormat(text) {
	let html = '';
	let color = null;
	let bold = false;
	let italic = false;
	const parts = String(text).split('§');
	html += escapeHtml(parts[0]);
	for (let i = 1; i < parts.length; i++) {
		const code = parts[i].charAt(0).toLowerCase();
		const rest = parts[i].slice(1);
		if (MC_COLORS[code]) { color = MC_COLORS[code]; }
		else if (code === 'l') bold = true;
		else if (code === 'o') italic = true;
		else if (code === 'r') { color = null; bold = false; italic = false; }
		if (rest === '') continue;
		const style = [color ? `color:${color}` : '', bold ? 'font-weight:700' : '', italic ? 'font-style:italic' : ''].filter(Boolean).join(';');
		html += style ? `<span style="${style}">${escapeHtml(rest)}</span>` : escapeHtml(rest);
	}
	return html;
}

// ---------------------------------------------------------------------------------------------------------------
// Code output panels

/**
 * Tabbed, highlighted code outputs with copy / download buttons.
 * tabs: [{id, label, lang, get: () => string, filename?: () => string, note?: () => string|Node}]
 * Returns {refresh(), select(id), element}.
 */
export function outputPanel(container, tabs, { title = 'Output' } = {}) {
	const tabList = el('div', { class: 'tabs', role: 'tablist', 'aria-label': title });
	const pre = el('pre', { class: 'code', tabindex: '0' });
	const note = el('div', { class: 'output-note' });
	const copyButton = el('button', { class: 'btn btn-sm', type: 'button' }, 'Copy');
	const downloadButton = el('button', { class: 'btn btn-sm', type: 'button' }, 'Download');
	const panel = el('div', { class: 'output-panel' },
		el('div', { class: 'output-head' }, tabList, el('div', { class: 'output-actions' }, copyButton, downloadButton)),
		note, pre);
	container.append(panel);
	let current = tabs[0].id;
	let text = '';
	const buttons = new Map();

	for (const tab of tabs) {
		const button = el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': 'false', id: `tab-${title.replace(/\W/g, '')}-${tab.id}` }, tab.label);
		button.addEventListener('click', () => select(tab.id));
		button.addEventListener('keydown', (e) => {
			const index = tabs.findIndex((t) => t.id === current);
			if (e.key === 'ArrowRight') { select(tabs[(index + 1) % tabs.length].id); buttons.get(current).focus(); }
			if (e.key === 'ArrowLeft') { select(tabs[(index - 1 + tabs.length) % tabs.length].id); buttons.get(current).focus(); }
		});
		buttons.set(tab.id, button);
		tabList.append(button);
	}

	function refresh() {
		const tab = tabs.find((t) => t.id === current);
		note.innerHTML = '';
		try {
			text = tab.get();
			pre.innerHTML = highlight(text, tab.lang);
			pre.classList.remove('error');
		} catch (e) {
			text = '';
			pre.textContent = `⚠ ${e.message}`;
			pre.classList.add('error');
		}
		const extra = tab.note?.();
		if (extra) note.append(extra);
		note.hidden = !extra;
		downloadButton.hidden = !tab.filename;
	}

	function select(id) {
		current = id;
		for (const [tabId, button] of buttons) {
			button.setAttribute('aria-selected', String(tabId === id));
			button.tabIndex = tabId === id ? 0 : -1;
		}
		pre.setAttribute('aria-labelledby', buttons.get(id).id);
		refresh();
	}

	copyButton.addEventListener('click', () => { if (text) copyText(text); });
	downloadButton.addEventListener('click', () => {
		const tab = tabs.find((t) => t.id === current);
		if (text && tab.filename) downloadText(tab.filename(), text, tab.lang === 'json' ? 'application/json' : 'text/plain');
	});
	select(current);
	return { refresh, select, element: panel, getText: () => text };
}

// ---------------------------------------------------------------------------------------------------------------
// Dialogs

/** Simple modal built on <dialog>. Returns the dialog; body is a Node. */
export function modal(title, body, { actions = [], wide = false, onClose } = {}) {
	const dialog = el('dialog', { class: `modal${wide ? ' modal-wide' : ''}`, 'aria-label': title });
	const close = () => dialog.close();
	const footer = el('div', { class: 'modal-actions' });
	for (const action of actions) {
		footer.append(el('button', {
			class: `btn${action.primary ? ' btn-primary' : ''}`, type: 'button',
			onclick: async () => { if ((await action.run?.()) !== false) close(); },
		}, action.label));
	}
	footer.append(el('button', { class: 'btn', type: 'button', onclick: close }, actions.length ? 'Cancel' : 'Close'));
	dialog.append(
		el('div', { class: 'modal-head' }, el('h2', {}, title), el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, '✕')),
		el('div', { class: 'modal-body' }, body),
		footer,
	);
	dialog.addEventListener('close', () => { onClose?.(); dialog.remove(); });
	document.body.append(dialog);
	dialog.showModal();
	return dialog;
}

/** Asks for confirmation. */
export function confirmDialog(title, message, confirmLabel = 'OK') {
	return new Promise((resolve) => {
		let answered = false;
		modal(title, el('p', {}, message), {
			actions: [{ label: confirmLabel, primary: true, run: () => { answered = true; resolve(true); } }],
			onClose: () => { if (!answered) resolve(false); },
		});
	});
}

/** Asks for a line of text. Resolves with the trimmed text, or null when cancelled. */
export function promptDialog(title, label, value = '', { confirmLabel = 'OK', help = null, validate = null } = {}) {
	return new Promise((resolve) => {
		let answered = false;
		const input = el('input', { type: 'text', value, spellcheck: 'false', autocomplete: 'off' });
		const error = el('p', { class: 'warn-text small', role: 'alert' });
		const submit = () => {
			const text = input.value.trim();
			const problem = validate?.(text) ?? (text === '' ? 'Enter a value.' : null);
			if (problem) { error.textContent = problem; input.focus(); return false; }
			answered = true;
			resolve(text);
			return true;
		};
		const dialog = modal(title, el('div', { class: 'field' }, el('label', {}, label, input), help ? el('div', { class: 'field-help' }, help) : null, error), {
			actions: [{ label: confirmLabel, primary: true, run: submit }],
			onClose: () => { if (!answered) resolve(null); },
		});
		input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && submit()) dialog.close(); });
		input.select();
	});
}

/** Shows a share link with a copy button. */
export function shareDialog(url, description) {
	const input = el('input', { type: 'text', value: url, readonly: true, 'aria-label': 'Share link' });
	const body = el('div', { class: 'stack' },
		el('p', {}, description),
		input,
		url.length > 8000 ? el('p', { class: 'warn-text small' }, `This link is long (${url.length} characters). Some chat apps cut long links; export the JSON instead if it does not work.`) : null);
	modal('Share link', body, { actions: [{ label: 'Copy link', primary: true, run: () => copyText(url, 'Link copied') }] });
	input.select();
}

/** Lists library items of a kind with load/delete buttons. */
export function libraryDialog(kind, title, onLoad) {
	const items = library.list(kind);
	const body = el('div', { class: 'library-list' });
	const render = () => {
		body.innerHTML = '';
		const list = library.list(kind);
		if (list.length === 0) {
			body.append(el('p', { class: 'muted' }, 'Nothing saved yet. Use "Save to library" to keep items in this browser.'));
			return;
		}
		for (const item of list) {
			body.append(el('div', { class: 'library-item' },
				el('div', {}, el('strong', {}, item.name), el('div', { class: 'muted small' }, new Date(item.savedAt).toLocaleString())),
				el('div', { class: 'row gap-sm' },
					el('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => { onLoad(item.data, item.name); dialog.close(); } }, 'Open'),
					el('button', { class: 'btn btn-sm btn-danger', type: 'button', 'aria-label': `Delete ${item.name}`, onclick: () => { library.remove(kind, item.name); render(); } }, 'Delete'))));
		}
	};
	render();
	const dialog = modal(title, body);
	return items;
}

/** A highlighted, read-only code block with a copy button. */
export function codeBlock(code, lang, { label = 'Copy' } = {}) {
	const pre = el('pre', { class: 'code', tabindex: '0', html: highlight(code, lang) });
	const button = el('button', { class: 'btn btn-sm copy-btn', type: 'button', 'aria-label': `Copy ${lang ?? ''} code` }, label);
	button.addEventListener('click', () => copyText(code));
	return el('div', { class: 'code-block' }, pre, button);
}
