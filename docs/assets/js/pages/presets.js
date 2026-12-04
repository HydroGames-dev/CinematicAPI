/**
 * Presets: tables of the vanilla and bundled presets, and a builder producing a config.yml entry
 * (Preset::fromArray() keys) and the equivalent Preset::create() PHP.
 */
import { initPage, el, $, copyText, outputPanel, store, debounce } from '../ui.js';
import { VANILLA_PRESETS, EXTRA_PRESETS, PRESET_FIELDS } from '../catalog.js';
import { presetToYaml, presetToPhp } from '../codegen.js';
import { buildForm } from '../fields.js';

initPage('presets');

const copyButton = (text, label) => el('button', { class: 'btn btn-sm', type: 'button', 'aria-label': `Copy ${text}`, onclick: () => copyText(text, `Copied ${text}`) }, label);

$('#vanilla-table').append(
	el('thead', {}, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'PHP'), el('th', {}, 'Sounds from'), el('th', {}, 'Description'))),
	el('tbody', {}, VANILLA_PRESETS.map((p) => el('tr', {},
		el('td', {}, el('div', { class: 'row gap-sm nowrap' }, el('code', {}, p.name), copyButton(p.name, 'Copy'))),
		el('td', {}, el('code', {}, p.constant)),
		el('td', {}, p.audio),
		el('td', {}, p.description)))));

const describeFields = (fields) => Object.entries(fields).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join(', ');
$('#extra-table').append(
	el('thead', {}, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'PHP'), el('th', {}, 'Based on'), el('th', {}, 'Settings'), el('th', {}, 'Description'))),
	el('tbody', {}, EXTRA_PRESETS.map((p) => el('tr', {},
		el('td', {}, el('div', { class: 'row gap-sm nowrap' }, el('code', {}, p.name), copyButton(p.name, 'Copy'))),
		el('td', {}, el('code', {}, p.constant)),
		el('td', {}, el('code', {}, p.inherit)),
		el('td', { class: 'mono small' }, describeFields(p.fields)),
		el('td', {}, p.description,
			el('div', {}, el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => loadIntoBuilder(p) }, 'Use as a starting point')))))));

// ---------------------------------------------------------------------------------------------------------------
// Builder

const DEFAULT = { name: 'myserver:drone', inherit: 'minecraft:follow_orbit', radius: 8, view_offset: [0, 1] };
let values = store.get('presets.builder', { ...DEFAULT });
const form = $('#preset-form');

const output = outputPanel($('#preset-output'), [
	{
		id: 'yaml', label: 'config.yml', lang: 'yaml', get: () => `presets:\n${presetToYaml(values)}`,
		note: () => notes('Replace "presets: []" in plugin_data/CinematicAPI/config.yml (or add the entry to your list), then restart the server.'),
	},
	{ id: 'php', label: 'PHP', lang: 'php', get: () => presetToPhp(values), note: () => notes() },
	{ id: 'commands', label: 'Use it', lang: 'command', get: () => `/cinematic presets\n/cinematic preset ${values.name || 'myserver:preset'}\n/cinematic preset ${values.name || 'myserver:preset'} @a 1.5\n/cinematic preset minecraft:first_person`, note: () => notes() },
], { title: 'Preset output' });

function phpOnlyUsed() {
	return PRESET_FIELDS.some((f) => f.phpOnly && values[f.key] != null);
}

function notes(text = null) {
	const items = [];
	if (!values.name) items.push('A name is required.');
	else if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/i.test(values.name)) items.push('Use a namespaced name such as "myserver:drone".');
	if (values.name && /^minecraft:/i.test(values.name)) items.push('The minecraft: namespace is reserved for vanilla presets.');
	if (phpOnlyUsed()) items.push('Fields marked "PHP only" are not read from config.yml: they appear only in the PHP output.');
	if (!text && !items.length) return null;
	return el('div', {}, text ? el('div', {}, text) : null, items.length ? el('ul', { class: 'warn-text' }, items.map((i) => el('li', {}, i))) : null);
}

const save = debounce(() => store.set('presets.builder', values), 300);
// keep the last edit when the page is left before the debounced save ran
window.addEventListener('pagehide', () => store.set('presets.builder', values));

function renderForm() {
	form.innerHTML = '';
	const grid = el('div', { class: 'form-grid' });
	form.append(grid);
	const specs = PRESET_FIELDS.map((f) => ({
		...f,
		default: f.key === 'name' ? undefined : f.type === 'bool' ? null : f.default,
		optional: f.key !== 'name',
		label: f.phpOnly ? `${f.label} (PHP only)` : f.label,
		placeholders: f.key === 'yaw_limits' || f.key.endsWith('rotation_limit') ? ['min', 'max'] : f.type === 'rotation' ? ['yaw', 'pitch'] : undefined,
	}));
	buildForm(grid, specs, values, () => { output.refresh(); save(); });
	form.append(el('div', { class: 'row gap-sm' },
		el('button', { class: 'btn btn-sm', type: 'button', onclick: () => { values = { ...DEFAULT }; save(); renderForm(); output.refresh(); } }, 'Reset'),
		el('button', { class: 'btn btn-sm', type: 'button', onclick: () => { values = { name: values.name || 'myserver:preset' }; save(); renderForm(); output.refresh(); } }, 'Clear fields')));
}

function loadIntoBuilder(preset) {
	values = { name: preset.name.replace(/^cinematic:/, 'myserver:'), inherit: preset.inherit, ...preset.fields };
	save();
	renderForm();
	output.refresh();
	$('#builder-heading').scrollIntoView({ behavior: 'smooth' });
}

renderForm();
output.refresh();
