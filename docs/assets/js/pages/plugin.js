/**
 * Plugin generator page: pick paths and cutscenes, add triggers, download a .phar (or the source as a zip).
 * The files themselves come from ../plugingen.js.
 */
import { CameraPath, PlaybackMode, isValidName } from '../cinematic.js';
import { Cutscene } from '../catalog.js';
import { highlight } from '../highlight.js';
import { pluginFiles, validate, assetKey, referencedPaths, defaultNamespace, permissionPrefix, PERMISSION_DEFAULTS } from '../plugingen.js';
import { PharWriter } from '../phar.js';
import { ZipWriter } from '../zip.js';
import { createField } from '../fields.js';
import { initPage, el, $, toast, pickFile, onFileDrop, library, store, downloadBlob, copyText, confirmDialog, debounce, fmt } from '../ui.js';

initPage('plugin');

const STORE_KEY = 'plugin.config';
const PERMISSION_LABELS = { true: 'everyone', op: 'operators', notop: 'everyone except operators', false: 'nobody (grant it with a permissions plugin)' };

function emptyConfig() {
	return { name: 'MyCinematics', version: '1.0.0', author: '', namespace: '', description: '', assets: [], triggers: [] };
}

let config = loadConfig();
let selectedFile = null;

function loadConfig() {
	const saved = store.get(STORE_KEY, null);
	if (!saved || typeof saved !== 'object') return emptyConfig();
	const base = emptyConfig();
	return {
		...base,
		...saved,
		assets: Array.isArray(saved.assets) ? saved.assets.filter((a) => a && (a.kind === 'path' || a.kind === 'cutscene') && typeof a.name === 'string') : [],
		triggers: Array.isArray(saved.triggers) ? saved.triggers.filter((t) => t && (t.type === 'command' || t.type === 'join')) : [],
	};
}

const save = debounce(() => store.set(STORE_KEY, config), 300);
window.addEventListener('pagehide', () => save.flush()); // keep the last edit when the page closes

// Rebuilding every file can take tens of milliseconds with big paths: while typing, rebuild once the typing pauses
const scheduleOutput = debounce(() => renderOutput(), 150);

function changed({ triggers = false, assets = false } = {}) {
	save();
	if (assets) renderAssets();
	if (assets || triggers) renderTriggers();
	if (assets || triggers) {
		scheduleOutput.cancel();
		renderOutput();
	} else {
		scheduleOutput();
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Assets

const kindLabel = (kind) => (kind === 'path' ? 'Path' : 'Cutscene');

function describeAsset(asset) {
	try {
		if (asset.kind === 'path') {
			const path = CameraPath.fromArray(asset.data, asset.name);
			return `${path.keyframes.length} keyframes · ${fmt(path.getDuration())} s`;
		}
		const cutscene = Cutscene.fromArray(asset.data, asset.name);
		const resolve = (name) => {
			const found = config.assets.find((a) => a.kind === 'path' && a.name.toLowerCase() === String(name).toLowerCase());
			try { return found ? CameraPath.fromArray(found.data, found.name) : null; } catch { return null; }
		};
		return `${cutscene.events.length} events · ${fmt(cutscene.getDuration(resolve))} s`;
	} catch (e) {
		return null;
	}
}

/** Adds (or replaces) an asset; returns false when the data is not valid. */
function addAsset(kind, name, data, source) {
	try {
		if (kind === 'path') CameraPath.fromArray(data, name);
		else Cutscene.fromArray(data, name);
	} catch (e) {
		toast(`${kindLabel(kind)} "${name}" is not valid: ${e.message}`, 'error', 7000);
		return false;
	}
	const key = `${kind}:${name.toLowerCase()}`;
	const existing = config.assets.findIndex((a) => assetKey(a) === key);
	const asset = { kind, name, data, source };
	if (existing >= 0) config.assets[existing] = asset;
	else config.assets.push(asset);
	return true;
}

/** Adds the library paths a cutscene plays by name. */
function addReferencedPaths(asset) {
	const added = [];
	for (const name of referencedPaths(asset)) {
		if (config.assets.some((a) => a.kind === 'path' && a.name.toLowerCase() === name.toLowerCase())) continue;
		const data = library.get('paths', name);
		if (data && addAsset('path', name, data, 'library')) added.push(name);
	}
	if (added.length) toast(`Also added ${added.length === 1 ? 'the path' : 'the paths'} ${added.join(', ')} (played by "${asset.name}")`, 'info', 5000);
}

function addFromLibrary(kind, name, { quiet = false } = {}) {
	const data = library.get(kind === 'path' ? 'paths' : 'cutscenes', name);
	if (!data) {
		toast(`"${name}" is not in this browser's library`, 'error');
		return false;
	}
	if (!addAsset(kind, name, data, 'library')) return false;
	if (kind === 'cutscene') addReferencedPaths(config.assets.find((a) => assetKey(a) === `cutscene:${name.toLowerCase()}`));
	if (!quiet) toast(`Added ${kind === 'path' ? 'the path' : 'the cutscene'} "${name}"`, 'success');
	return true;
}

/** Library entries change when you edit them in the other tools: use the latest version. */
function refreshFromLibrary() {
	for (const asset of config.assets) {
		if (asset.source !== 'library') continue;
		const data = library.get(asset.kind === 'path' ? 'paths' : 'cutscenes', asset.name);
		if (data) {
			asset.data = data;
			asset.missing = false;
		} else {
			asset.missing = true;
		}
	}
}

/** Adds one uploaded .json file; returns its name, or null (after a toast that says why). */
async function uploadFile(file, { quiet = false } = {}) {
	let data;
	try {
		data = JSON.parse(await file.text());
	} catch (e) {
		toast(`${file.name} is not JSON: ${e.message}`, 'error', 6000);
		return null;
	}
	const isObject = data !== null && typeof data === 'object' && !Array.isArray(data);
	const isCutscene = isObject && (data.format === Cutscene.FORMAT || Array.isArray(data.events));
	// a path has keyframes (or is a 1.x waypoint list); anything else (a replay, a config...) would be an empty path
	const isPath = (Array.isArray(data) && data.length > 0) || (isObject && data.keyframes !== null && typeof data.keyframes === 'object' && Object.keys(data.keyframes).length > 0);
	if (!isCutscene && !isPath) {
		toast(isObject && Array.isArray(data.keyframes) ? `${file.name} has no keyframes` : `${file.name} is not a camera path or a cutscene (no keyframes, no events)`, 'error', 6000);
		return null;
	}
	const kind = isCutscene ? 'cutscene' : 'path';
	const base = file.name.replace(/\.json$/i, '');
	// the plugin's data folder names paths and cutscenes after the file; fall back to the name inside
	const name = isValidName(base) ? base : (typeof data?.name === 'string' && isValidName(data.name) ? data.name : null);
	if (!name) {
		toast(`Rename ${file.name}: names may only contain letters, digits, _ - .`, 'error', 6000);
		return null;
	}
	const replaced = config.assets.some((a) => assetKey(a) === `${kind}:${name.toLowerCase()}`);
	if (!addAsset(kind, name, data, 'upload')) return null;
	if (kind === 'cutscene') addReferencedPaths(config.assets.find((a) => assetKey(a) === `cutscene:${name.toLowerCase()}`));
	if (!quiet) toast(`${replaced ? 'Replaced' : 'Added'} the ${kind === 'path' ? 'path' : 'cutscene'} "${name}" from ${file.name}`, 'success');
	return name;
}

async function uploadFiles(files) {
	const added = [];
	for (const file of files) {
		const name = await uploadFile(file, { quiet: files.length > 1 });
		if (name) added.push(name);
	}
	if (!added.length) return;
	if (files.length > 1) toast(`Added ${added.length} of ${files.length} files: ${added.join(', ')}`, added.length === files.length ? 'success' : 'info', 5000);
	ensureTrigger();
	changed({ assets: true });
}

function renderLibrarySelect() {
	const select = $('#add-library');
	select.innerHTML = '';
	const paths = library.list('paths');
	const cutscenes = library.list('cutscenes');
	const included = new Set(config.assets.map(assetKey));
	select.append(el('option', { value: '' }, paths.length || cutscenes.length ? 'Add from the library…' : 'Your library is empty'));
	const group = (label, kind, entries) => {
		if (!entries.length) return;
		const optgroup = el('optgroup', { label });
		for (const entry of entries) {
			const key = `${kind}:${entry.name.toLowerCase()}`;
			optgroup.append(el('option', { value: key, disabled: included.has(key) ? true : null }, `${entry.name}${included.has(key) ? ' (added)' : ''}`));
		}
		select.append(optgroup);
	};
	group('Cutscenes', 'cutscene', cutscenes);
	group('Camera paths', 'path', paths);
	select.disabled = !paths.length && !cutscenes.length;
	$('#btn-add-library').disabled = select.disabled;
}

function renderAssets() {
	const list = $('#asset-list');
	list.innerHTML = '';
	if (!config.assets.length) {
		list.append(el('li', { class: 'empty-state' }, 'Nothing yet: add a path or a cutscene below.'));
	}
	const sorted = [...config.assets].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'cutscene' ? -1 : 1));
	for (const asset of sorted) {
		const summary = describeAsset(asset);
		const usedBy = config.assets.filter((a) => referencedPaths(a).some((n) => asset.kind === 'path' && n.toLowerCase() === asset.name.toLowerCase())).map((a) => a.name);
		const meta = [
			kindLabel(asset.kind),
			summary ?? el('span', { class: 'error-text' }, 'invalid'),
			asset.source === 'library' ? (asset.missing ? el('span', { class: 'warn-text', title: 'It was deleted from the library; the plugin uses the copy saved here' }, 'saved copy') : 'from the library') : 'uploaded',
			usedBy.length ? `played by ${usedBy.join(', ')}` : null,
		].filter(Boolean);
		const metaNode = el('div', { class: 'asset-meta' });
		meta.forEach((part, i) => { if (i) metaNode.append(' · '); metaNode.append(part); });
		const remove = el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Remove ${asset.name}`, title: 'Remove' }, '✕');
		remove.addEventListener('click', () => {
			config.assets = config.assets.filter((a) => a !== asset);
			for (const trigger of config.triggers) if (trigger.asset === assetKey(asset)) trigger.asset = '';
			changed({ assets: true });
		});
		const editHref = asset.kind === 'path' ? `editor.html?open=${encodeURIComponent(asset.name)}` : `cutscene.html?open=${encodeURIComponent(asset.name)}`;
		const edit = asset.source === 'library' && !asset.missing
			? el('a', { class: 'btn btn-sm btn-ghost', href: editHref, title: `Open in the ${asset.kind === 'path' ? 'Path Editor' : 'Cutscene Builder'}` }, 'Edit')
			: null;
		list.append(el('li', { 'data-asset': assetKey(asset) },
			el('span', { class: 'asset-icon', 'aria-hidden': 'true' }, asset.kind === 'path' ? '〰️' : '🎬'),
			el('div', { class: 'asset-main' }, el('div', { class: 'asset-name' }, asset.name), metaNode),
			el('div', { class: 'asset-actions' }, edit, remove)));
	}
	renderLibrarySelect();
}

$('#btn-add-library').addEventListener('click', () => {
	const value = $('#add-library').value;
	if (!value) return;
	const [kind] = value.split(':');
	const entry = library.list(kind === 'path' ? 'paths' : 'cutscenes').find((e) => `${kind}:${e.name.toLowerCase()}` === value);
	if (entry && addFromLibrary(kind, entry.name)) {
		ensureTrigger();
		changed({ assets: true });
	}
});
$('#add-library').addEventListener('change', () => $('#btn-add-library').click());
$('#btn-upload').addEventListener('click', async () => uploadFiles(await pickFile('.json,application/json', { multiple: true })));
onFileDrop($('#assets-card'), (file, files) => uploadFiles(files));

// ---------------------------------------------------------------------------------------------------------------
// Plugin info

function renderInfo() {
	const form = $('#info-form');
	form.innerHTML = '';
	const field = (spec, key) => {
		const f = createField(spec, config[key], (value) => {
			config[key] = value ?? '';
			if (key === 'name' || key === 'author') nsField.element.querySelector('input').placeholder = defaultNamespace(config);
			changed({ triggers: key === 'name' });
		});
		return f;
	};
	const nameField = field({ key: 'name', type: 'string', label: 'Plugin name', required: true, help: 'Also the .phar file name. Letters, digits, _ . -' }, 'name');
	const versionField = field({ key: 'version', type: 'string', label: 'Version', required: true }, 'version');
	const authorField = field({ key: 'author', type: 'string', label: 'Author' }, 'author');
	const nsField = field({ key: 'namespace', type: 'string', label: 'PHP namespace', help: 'Empty = author\\plugin name, lower-case' }, 'namespace');
	nsField.element.querySelector('input').placeholder = defaultNamespace(config);
	const descriptionField = field({ key: 'description', type: 'text', label: 'Description' }, 'description');
	descriptionField.element.querySelector('textarea').rows = 2;
	form.append(nameField.element, versionField.element, authorField.element, nsField.element, descriptionField.element);
}

// ---------------------------------------------------------------------------------------------------------------
// Triggers

function commandFromName(name) {
	const command = String(name).toLowerCase().replace(/[^a-z0-9_-]/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 32);
	if (/^[0-9]+$/.test(command)) return `play_${command}`.slice(0, 32); // a command cannot be only a number
	return command || 'cinematic_play';
}

function newCommandTrigger(asset) {
	let command = commandFromName(asset ? asset.name : 'play');
	const taken = new Set(config.triggers.filter((t) => t.type === 'command').map((t) => t.command));
	for (let i = 2; taken.has(command); i++) command = `${commandFromName(asset ? asset.name : 'play').slice(0, 29)}${i}`;
	return { type: 'command', asset: asset ? assetKey(asset) : '', command, description: '', permission: 'true', others: true, othersPermission: 'op', mode: 'smooth' };
}

function newJoinTrigger(asset) {
	return { type: 'join', asset: asset ? assetKey(asset) : '', delay: 40, firstJoinOnly: true, mode: 'smooth' };
}

/** The first asset gets a command so a fresh plugin does something. */
function ensureTrigger() {
	if (config.triggers.length || !config.assets.length) return;
	const asset = config.assets.find((a) => a.kind === 'cutscene') ?? config.assets[0];
	config.triggers.push(newCommandTrigger(asset));
}

function assetOptions(selected) {
	const select = el('select');
	select.append(el('option', { value: '' }, config.assets.length ? 'Choose…' : 'Add a path or cutscene first'));
	for (const asset of config.assets) select.append(el('option', { value: assetKey(asset) }, `${kindLabel(asset.kind)}: ${asset.name}`));
	select.value = config.assets.some((a) => assetKey(a) === selected) ? selected : '';
	return select;
}

function selectField(label, options, value, onChange, help = null) {
	const id = `f-${Math.random().toString(36).slice(2, 9)}`;
	const select = el('select', { id }, options.map(([v, text]) => el('option', { value: v }, text)));
	select.value = value;
	select.addEventListener('change', () => onChange(select.value));
	return el('div', { class: 'field' }, el('label', { for: id }, label), select, help ? el('div', { class: 'field-help' }, help) : null);
}

function renderTriggers() {
	const list = $('#trigger-list');
	list.innerHTML = '';
	if (!config.triggers.length) list.append(el('p', { class: 'empty-state' }, 'No trigger yet.'));
	const prefix = permissionPrefix(config);
	config.triggers.forEach((trigger, index) => {
		const asset = config.assets.find((a) => assetKey(a) === trigger.asset) ?? null;
		const title = trigger.type === 'command' ? `Command /${trigger.command || '…'}` : 'When a player joins';
		const titleNode = el('span', { class: 'trigger-title' }, title);
		const remove = el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Remove trigger ${index + 1} (${title})`, title: 'Remove' }, '✕');
		remove.addEventListener('click', () => { config.triggers.splice(index, 1); changed({ triggers: true }); });
		const grid = el('div', { class: 'form-grid' });

		const playsId = `plays-${index}`;
		const plays = assetOptions(trigger.asset);
		plays.id = playsId;
		plays.addEventListener('change', () => { trigger.asset = plays.value; changed({ triggers: true }); });
		grid.append(el('div', { class: 'field' }, el('label', { for: playsId }, 'Plays'), plays));
		if (asset?.kind === 'path') {
			grid.append(selectField('Playback mode', PlaybackMode.values.map((m) => [m, m]), trigger.mode ?? 'smooth', (v) => { trigger.mode = v; changed(); }, PlaybackMode.descriptions[trigger.mode ?? 'smooth']));
		}

		if (trigger.type === 'command') {
			const commandId = `cmd-${index}`;
			const input = el('input', { type: 'text', id: commandId, value: trigger.command, spellcheck: 'false', autocomplete: 'off', 'aria-describedby': `${commandId}-help` });
			const commandHelp = el('div', { class: 'field-help', id: `${commandId}-help` });
			const othersText = el('span');
			const othersHelp = el('div', { class: 'field-help' });
			// the texts that show the command are updated in place (re-rendering on blur would swallow the next click)
			const showCommand = () => {
				const command = trigger.command || '…';
				titleNode.textContent = `Command /${command}`;
				commandHelp.textContent = `Permission ${prefix}.command.${command}`;
				othersText.textContent = `Allow /${command} <player> to play it for someone else`;
				othersHelp.textContent = `Permission ${prefix}.command.${command}.others`;
			};
			showCommand();
			input.addEventListener('input', () => {
				trigger.command = input.value.trim().replace(/^\/+/, '').toLowerCase();
				showCommand();
				changed();
			});
			grid.append(el('div', { class: 'field' }, el('label', { for: commandId }, 'Command'), el('div', { class: 'input-prefix' }, el('span', { 'aria-hidden': 'true' }, '/'), input), commandHelp));
			grid.append(selectField('Who can use it', PERMISSION_DEFAULTS.map((p) => [p, PERMISSION_LABELS[p]]), trigger.permission, (v) => { trigger.permission = v; changed(); }));
			const description = createField({ key: 'description', type: 'string', label: 'Description', help: 'Shown in /help' }, trigger.description, (v) => { trigger.description = v ?? ''; changed(); });
			description.element.querySelector('input').placeholder = asset ? `Plays the ${asset.kind === 'path' ? 'camera path' : 'cutscene'} ${asset.name}` : '';
			description.element.classList.add('wide');
			grid.append(description.element);
			const others = el('input', { type: 'checkbox' });
			others.checked = !!trigger.others;
			const othersField = selectField('Who can use it on others', PERMISSION_DEFAULTS.map((p) => [p, PERMISSION_LABELS[p]]), trigger.othersPermission, (v) => { trigger.othersPermission = v; changed(); });
			othersField.append(othersHelp);
			othersField.hidden = !trigger.others;
			others.addEventListener('change', () => { trigger.others = others.checked; othersField.hidden = !others.checked; changed(); });
			grid.append(el('div', { class: 'field wide' }, el('label', { class: 'check' }, others, othersText)), othersField);
		} else {
			const delay = createField({ key: 'delay', type: 'int', label: 'Delay (ticks)', min: 1, max: 72000, help: `20 ticks = 1 s (now ${fmt((Number(trigger.delay) || 0) / 20)} s)` }, trigger.delay, (v) => {
				trigger.delay = v ?? 0;
				delay.element.querySelector('.field-help').textContent = `20 ticks = 1 s (now ${fmt((Number(trigger.delay) || 0) / 20)} s)`;
				changed();
			});
			grid.append(delay.element);
			const first = el('input', { type: 'checkbox' });
			first.checked = !!trigger.firstJoinOnly;
			first.addEventListener('change', () => { trigger.firstJoinOnly = first.checked; changed(); });
			grid.append(el('div', { class: 'field' }, el('label', { class: 'check' }, first, el('span', {}, "Only on the player's first join"))));
		}

		list.append(el('fieldset', { class: 'trigger-card', 'aria-label': `Trigger ${index + 1}: ${title}` },
			el('div', { class: 'trigger-head' }, el('span', { class: 'badge accent' }, trigger.type === 'command' ? 'command' : 'join'), titleNode, remove),
			grid));
	});
}

$('#btn-add-command').addEventListener('click', () => {
	const used = new Set(config.triggers.map((t) => t.asset));
	config.triggers.push(newCommandTrigger(config.assets.find((a) => !used.has(assetKey(a))) ?? config.assets[0]));
	changed({ triggers: true });
	$('#trigger-list').lastElementChild?.querySelector('select, input')?.focus();
});
$('#btn-add-join').addEventListener('click', () => {
	config.triggers.push(newJoinTrigger(config.assets.find((a) => a.kind === 'cutscene') ?? config.assets[0]));
	changed({ triggers: true });
	$('#trigger-list').lastElementChild?.querySelector('select, input')?.focus();
});

// ---------------------------------------------------------------------------------------------------------------
// Output

function byteLength(text) {
	return new TextEncoder().encode(text).length;
}

function formatSize(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	return bytes < 1024 * 1024 ? `${fmt(bytes / 1024, 1)} KB` : `${fmt(bytes / 1024 / 1024, 2)} MB`;
}

let currentProblems = [];

function renderOutput() {
	currentProblems = validate(config);
	const errors = currentProblems.filter((p) => p.level === 'error');
	const box = $('#problems-box');
	box.innerHTML = '';
	if (currentProblems.length) {
		box.append(el('ul', { class: 'plugin-problems' }, currentProblems.map((p) => el('li', { class: p.level }, el('strong', {}, p.level === 'error' ? 'Fix: ' : 'Note: '), p.message))));
	} else {
		box.append(el('p', { class: 'ok-text small' }, '✔ Ready to download.'));
	}
	for (const id of ['#btn-phar', '#btn-zip']) {
		const button = $(id);
		button.disabled = errors.length > 0;
		button.title = errors.length ? 'Fix the problems above first' : '';
	}
	$('#btn-phar').textContent = `Download ${(config.name || 'plugin')}.phar`;

	const files = pluginFiles(config);
	const list = $('#file-list');
	list.innerHTML = '';
	if (!files.some((f) => f.path === selectedFile)) selectedFile = files.find((f) => f.path.endsWith('Main.php'))?.path ?? files[0].path;
	for (const file of files) {
		let size = '';
		try { size = formatSize(byteLength(file.content())); } catch { size = 'invalid'; }
		const button = el('button', { type: 'button', 'aria-current': file.path === selectedFile ? 'true' : 'false' }, el('span', { class: 'file-path' }, file.path), el('span', { class: 'file-size' }, size));
		button.addEventListener('click', () => { selectedFile = file.path; renderOutput(); });
		list.append(el('li', {}, button));
	}
	const view = $('#file-view');
	view.innerHTML = '';
	const file = files.find((f) => f.path === selectedFile);
	let text;
	try {
		text = file.content();
	} catch (e) {
		view.append(el('p', { class: 'error-text small' }, e.message));
		return;
	}
	const pre = el('pre', { class: 'code', tabindex: '0', 'aria-label': file.path, html: highlight(text, file.lang) });
	const copy = el('button', { class: 'btn btn-sm copy-btn', type: 'button', 'aria-label': `Copy ${file.path}` }, 'Copy');
	copy.addEventListener('click', () => copyText(text));
	view.append(el('div', { class: 'code-block' }, pre, copy));
}

function buildArchive(kind) {
	scheduleOutput.flush(); // the problems of the last keystroke
	if (currentProblems.some((p) => p.level === 'error')) {
		toast('Fix the problems first', 'error');
		return;
	}
	try {
		const files = pluginFiles(config).map((f) => ({ path: f.path, content: f.content() }));
		if (kind === 'phar') {
			const phar = new PharWriter();
			for (const file of files) if (file.path !== 'README.txt') phar.add(file.path, file.content);
			downloadBlob(`${config.name}.phar`, phar.toBlob());
		} else {
			const zip = new ZipWriter();
			for (const file of files) zip.add(`${config.name}/${file.path}`, file.content);
			downloadBlob(`${config.name}-source.zip`, zip.toBlob());
		}
		toast(`Downloaded ${kind === 'phar' ? `${config.name}.phar: put it in your plugins folder` : `${config.name}-source.zip`}`, 'success', 4000);
	} catch (e) {
		toast(e.message, 'error', 6000);
	}
}

$('#btn-phar').addEventListener('click', () => buildArchive('phar'));
$('#btn-zip').addEventListener('click', () => buildArchive('zip'));
$('#btn-reset').addEventListener('click', async () => {
	if (!(await confirmDialog('Start over?', 'This clears the plugin settings, paths, cutscenes and triggers on this page (your library is not touched).', 'Start over'))) return;
	config = emptyConfig();
	store.remove(STORE_KEY);
	renderInfo();
	changed({ assets: true });
});

// ---------------------------------------------------------------------------------------------------------------
// Start: ?path=<name> / ?cutscene=<name> from the editors

refreshFromLibrary();
const params = new URLSearchParams(location.search);
let preselected = null;
for (const kind of ['cutscene', 'path']) {
	const name = params.get(kind);
	if (!name) continue;
	if (addFromLibrary(kind, name, { quiet: true })) {
		preselected = config.assets.find((a) => assetKey(a) === `${kind}:${name.toLowerCase()}`);
		const pascal = name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join('');
		if ((config.name === emptyConfig().name || !config.name) && /^[A-Za-z]/.test(pascal)) config.name = pascal.slice(0, 64);
		toast(`Added the ${kind === 'path' ? 'path' : 'cutscene'} "${name}"`, 'success');
	}
}
if (preselected && !config.triggers.some((t) => t.asset === assetKey(preselected))) config.triggers.push(newCommandTrigger(preselected));
if (params.has('path') || params.has('cutscene')) history.replaceState(null, '', location.pathname);
ensureTrigger();
store.set(STORE_KEY, config);
renderInfo();
renderAssets();
renderTriggers();
renderOutput();

// keep the library list fresh when another tab saves something
window.addEventListener('storage', (e) => {
	if (e.key && e.key.startsWith('cinematic.library.')) {
		refreshFromLibrary();
		renderAssets();
		renderOutput();
	}
});
