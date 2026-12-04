/**
 * 404 page: shared header plus a suggestion when the missing URL looks like a wiki page or a tool.
 */
import { initPage, el, $ } from '../ui.js';

initPage('');

const last = location.pathname.split('/').filter(Boolean).pop() ?? '';
const name = decodeURIComponent(last).replace(/\.(md|html?)$/i, '').toLowerCase();
const tools = { editor: 'editor.html', cutscene: 'cutscene.html', models: 'models.html', easing: 'easing.html', presets: 'presets.html', replay: 'replay.html', commands: 'commands.html', plugin: 'plugin.html' };

async function suggest() {
	if (!name) return;
	if (tools[name]) {
		$('#suggestion').append('Did you mean ', el('a', { href: tools[name] }, tools[name]), '?');
		return;
	}
	try {
		const pages = await (await fetch('wiki/pages.json')).json();
		const page = pages.find((p) => p.slug === name);
		if (page) $('#suggestion').append('This looks like the wiki page ', el('a', { href: `wiki.html?page=${encodeURIComponent(page.slug)}` }, page.title), '.');
	} catch { /* no wiki index */ }
}
suggest();
