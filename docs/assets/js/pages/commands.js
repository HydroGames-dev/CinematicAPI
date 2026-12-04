/**
 * Command builder: a form for every /cinematic sub-command (catalog.js COMMANDS, from command/*.php), with the
 * permission it needs. "model" and "path generate" use the model / generator parameter specs.
 */
import { initPage, el, $, codeBlock, store } from '../ui.js';
import { COMMANDS, PERMISSIONS, MODELS, findModel } from '../catalog.js';
import { GENERATORS } from '../cinematic.js';
import { modelToCommand, generatorCommand, commandValue } from '../codegen.js';
import { buildForm } from '../fields.js';

initPage('commands');

const listEl = $('#command-list');
const headEl = $('#command-head');
const formEl = $('#command-form');
const outputEl = $('#command-output');
let current = null;

// ---------------------------------------------------------------------------------------------------------------
// Navigation list grouped like /cinematic help

function renderList(filter = '') {
	listEl.innerHTML = '';
	const query = filter.trim().toLowerCase();
	const groups = new Map();
	for (const command of COMMANDS) {
		if (query && !command.id.includes(query) && !command.description.toLowerCase().includes(query)) continue;
		if (!groups.has(command.group)) groups.set(command.group, []);
		groups.get(command.group).push(command);
	}
	for (const [group, commands] of groups) {
		listEl.append(el('h3', { class: 'nav-group' }, group), el('ul', { class: 'item-list' }, commands.map((command) => el('li', {},
			el('button', {
				class: `item${current?.id === command.id ? ' selected' : ''}`, type: 'button', 'aria-current': current?.id === command.id ? 'true' : null,
				onclick: () => select(command.id),
			}, el('span', { class: 'label mono' }, command.id), command.inGame ? el('span', { class: 'meta', title: 'In game only' }, '🎮') : null)))));
	}
	if (!groups.size) listEl.append(el('p', { class: 'muted small' }, 'No command matches.'));
}

$('#command-filter').addEventListener('input', (e) => renderList(e.target.value));

// ---------------------------------------------------------------------------------------------------------------
// Form + output

function select(id) {
	current = COMMANDS.find((c) => c.id === id) ?? COMMANDS[0];
	store.set('commands.current', current.id);
	history.replaceState(null, '', `#${encodeURIComponent(current.id.replace(' ', '-'))}`);
	renderList($('#command-filter').value);
	renderHead();
	formEl.innerHTML = '';
	if (current.special === 'model') return modelForm();
	if (current.special === 'generate') return generateForm();
	positionalForm();
}

function renderHead() {
	const permission = PERMISSIONS[current.permission];
	headEl.innerHTML = '';
	headEl.append(
		el('h2', { class: 'mono command-title' }, `/cinematic ${current.id}`),
		el('p', {}, current.description),
		el('div', { class: 'row gap-sm command-meta' },
			el('span', { class: 'badge info', title: permission?.description }, `permission: ${current.permission}`),
			el('span', { class: `badge${permission?.default === 'op' ? ' warn' : ''}` }, `default: ${permission?.default === 'op' ? 'operators' : 'everyone'}`),
			current.inGame ? el('span', { class: 'badge accent' }, 'in game only') : el('span', { class: 'badge' }, 'console or game'),
			current.aliases?.length ? el('span', { class: 'muted small' }, `aliases: ${current.aliases.join(', ')}`) : null),
		el('p', { class: 'muted small mono' }, `Usage: /cinematic ${current.usage}`));
}

/** Field spec for a positional argument. */
function argSpec(arg, index) {
	const base = { key: `a${index}`, label: arg.name, help: arg.help, min: arg.min, max: arg.max, required: arg.required };
	switch (arg.type) {
		case 'target': return { ...base, type: 'string', placeholder: '@s', help: arg.help ?? 'Player name, @s (you) or @a (everyone online)' };
		case 'rest': return { ...base, type: 'string', placeholder: arg.default ?? '' };
		case 'enum': return { ...base, type: 'enum', options: arg.options, optional: !arg.required && !arg.options.includes('') && arg.default === undefined, default: arg.default };
		case 'hud': return { ...base, type: 'hud' };
		case 'color': return { ...base, type: 'color', default: arg.default };
		case 'name': return { ...base, type: 'string', placeholder: 'name', help: arg.help ?? 'Letters, digits, _ - .' };
		default: return { ...base, type: arg.type, default: arg.default };
	}
}

function positionalForm() {
	const values = {};
	current.args.forEach((arg, i) => {
		// required arguments start with their example value so the command is usable right away
		if (arg.required && arg.default !== undefined) values[`a${i}`] = arg.default;
		if (arg.type === 'enum' && arg.required && arg.default === undefined) values[`a${i}`] = arg.options[0];
	});
	if (current.args.length === 0) formEl.append(el('p', { class: 'muted small wide' }, 'This command has no arguments.'));
	buildForm(formEl, current.args.map(argSpec), values, () => renderOutput(buildPositional(values)));
	renderOutput(buildPositional(values));
}

/** Positional arguments: earlier optional arguments are filled with their defaults when a later one is set. */
function buildPositional(values) {
	const warnings = [];
	const parts = [`/cinematic ${current.id}`];
	const present = (i) => {
		const v = values[`a${i}`];
		return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
	};
	let last = -1;
	current.args.forEach((arg, i) => { if (present(i) || arg.required) last = i; });
	for (let i = 0; i <= last; i++) {
		const arg = current.args[i];
		let value = values[`a${i}`];
		if (!present(i)) {
			if (arg.type === 'target') value = '@s';
			else if (arg.default !== undefined && arg.default !== null && arg.default !== '') value = arg.default;
			else if (arg.required) { warnings.push(`"${arg.name}" is required.`); value = `<${arg.name}>`; }
			else continue;
		}
		if (arg.type === 'hud') {
			parts.push(...value);
			continue;
		}
		const text = commandValue(value);
		if (/\s/.test(text) && arg.type !== 'rest') warnings.push(`"${arg.name}" contains spaces: commands split arguments at spaces.`);
		if (arg.type !== 'string' && arg.type !== 'rest' && arg.type !== 'target' && arg.type !== 'name' && typeof value === 'number') {
			if (arg.min !== undefined && value < arg.min) warnings.push(`"${arg.name}" is below the minimum (${arg.min}).`);
			if (arg.max !== undefined && value > arg.max) warnings.push(`"${arg.name}" is above the maximum (${arg.max}).`);
		}
		parts.push(text);
	}
	if (values.a0 === '@s' || Object.values(values).includes('@s')) warnings.push('@s means "me": from the console, use a player name instead.');
	return { command: parts.join(' ').trim(), warnings };
}

function modelForm() {
	const typeSelect = el('select', { id: 'model-type' }, MODELS.map((m) => el('option', { value: m.type }, `${m.type}${m.aliases.length ? ` (${m.aliases.join(', ')})` : ''}`)));
	const forInput = el('input', { type: 'text', id: 'model-for', placeholder: 'empty = you', autocomplete: 'off' });
	const params = el('div', { class: 'form-grid wide' });
	const description = el('p', { class: 'muted small wide' });
	formEl.append(
		el('div', { class: 'field' }, el('label', { for: 'model-type' }, 'Model'), typeSelect),
		el('div', { class: 'field' }, el('label', { for: 'model-for' }, 'for (player or @a)'), forInput),
		description, params);
	let values = {};
	const update = () => {
		const result = modelToCommand(typeSelect.value, values, forInput.value.trim());
		renderOutput(result, `Positions: x,y,z, "here" (your eyes) or ~,~5,~ (relative). Entities: @self, @player:Name or @entity:id.`);
	};
	const build = () => {
		const model = findModel(typeSelect.value);
		description.textContent = model.description;
		params.innerHTML = '';
		values = {};
		buildForm(params, [...model.params, ...model.commonParams], values, update);
		update();
	};
	typeSelect.addEventListener('change', build);
	forInput.addEventListener('input', update);
	build();
}

function generateForm() {
	const typeSelect = el('select', { id: 'gen-type' }, Object.entries(GENERATORS).map(([id, g]) => el('option', { value: id }, g.label)));
	const nameInput = el('input', { type: 'text', id: 'gen-name', value: 'my_path', autocomplete: 'off' });
	const params = el('div', { class: 'form-grid wide' });
	const description = el('p', { class: 'muted small wide' });
	formEl.append(
		el('div', { class: 'field' }, el('label', { for: 'gen-type' }, 'Shape'), typeSelect),
		el('div', { class: 'field' }, el('label', { for: 'gen-name' }, 'Path name'), nameInput),
		description, params);
	let values = {};
	const update = () => {
		const spec = GENERATORS[typeSelect.value];
		const command = generatorCommand(typeSelect.value, nameInput.value.trim() || '<name>', values, spec.params);
		const warnings = [];
		if (!/^[A-Za-z0-9_\-.]{1,64}$/.test(nameInput.value.trim())) warnings.push('The name may only contain letters, digits, _ - . (1-64 characters).');
		renderOutput({ command, warnings }, 'Empty positions default to your eyes; you can also type "here" or ~ in game. Edit the result visually in the Path Editor.');
	};
	const build = () => {
		const spec = GENERATORS[typeSelect.value];
		description.textContent = spec.description;
		params.innerHTML = '';
		values = {};
		buildForm(params, spec.params.map((p) => ({ ...p, required: p.key === 'to', fallback: p.type === 'vector' && p.key !== 'to' && p.key !== 'look_at' ? 'your eyes' : undefined })), values, update);
		update();
	};
	typeSelect.addEventListener('change', build);
	nameInput.addEventListener('input', update);
	build();
}

function renderOutput({ command, warnings = [] }, note = null) {
	outputEl.innerHTML = '';
	outputEl.append(...[
		el('h3', { class: 'section-title' }, 'Command'),
		codeBlock(command, 'command'),
		warnings.length ? el('ul', { class: 'warn-text small' }, warnings.map((w) => el('li', {}, w))) : null,
		note ? el('p', { class: 'muted small' }, note) : null,
		el('p', { class: 'muted small' }, 'Paste it in the chat (with the slash) or the server console (the slash is optional there).'),
	].filter(Boolean));
}

// ---------------------------------------------------------------------------------------------------------------
// Reference tables

$('#perm-table').append(
	el('thead', {}, el('tr', {}, el('th', {}, 'Permission'), el('th', {}, 'Default'), el('th', {}, 'Grants'))),
	el('tbody', {}, Object.entries(PERMISSIONS).map(([name, p]) => el('tr', {},
		el('td', {}, el('code', {}, name)), el('td', {}, p.default === 'op' ? 'operators' : 'everyone'), el('td', {}, p.description)))));

$('#all-table').append(
	el('thead', {}, el('tr', {}, el('th', {}, 'Command'), el('th', {}, 'Permission'), el('th', {}, 'Description'))),
	el('tbody', {}, COMMANDS.map((c) => el('tr', {},
		el('td', {}, el('a', { href: `#${c.id.replace(' ', '-')}`, class: 'mono', onclick: (e) => { e.preventDefault(); select(c.id); $('.command-main').scrollIntoView({ behavior: 'smooth' }); } }, `/cinematic ${c.usage}`)),
		el('td', {}, el('code', {}, c.permission)),
		el('td', {}, c.description, c.inGame ? el('span', { class: 'badge accent', style: { marginLeft: '0.4rem' } }, 'in game') : null)))));

// start with the command from the URL hash, the last used one or "model"
const fromHash = decodeURIComponent(location.hash.slice(1)).replace('-', ' ');
select(COMMANDS.some((c) => c.id === fromHash) ? fromHash : store.get('commands.current', 'model'));
