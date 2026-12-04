/**
 * Form field builder shared by the tools. A field spec looks like
 *   {key, type, label?, default?, optional?, help?, options?, min?, max?}
 * and createField(spec, value, onChange) returns {element, get(), set(value)}.
 *
 * Value conventions (match the JSON formats of the plugin):
 *  - vector  -> [x, y, z] (or null)       - vec2 -> [x, y]       - rotation -> [yaw, pitch] (or {yaw, pitch} with spec.objectRotation)
 *  - anchor  -> [x, y, z] or an entity reference string ("@self", "@player:Steve", "@entity:12")
 *  - entity  -> entity reference string   - empty optional values -> null
 */
import { EASES, Ease, Colors, PlaybackMode } from './cinematic.js';
import { ALL_PRESET_NAMES, HUD_ELEMENTS, parseEntityReference } from './catalog.js';
import { el, library } from './ui.js';

let fieldCounter = 0;
const uid = (key) => `f-${String(key).replace(/\W/g, '')}-${++fieldCounter}`;

function labelText(spec) {
	return spec.label ?? spec.key.replace(/_/g, ' ');
}

const numberOrNull = (text) => {
	if (text === '' || text === null || text === undefined) return null;
	const n = Number(text);
	return Number.isFinite(n) ? n : null;
};

function numberInput(id, value, spec, placeholder) {
	return el('input', {
		type: 'number', id, step: spec.step ?? 'any', inputmode: 'decimal',
		min: spec.min, max: spec.max,
		value: value ?? '', placeholder: placeholder ?? (spec.default != null && typeof spec.default !== 'object' ? String(spec.default) : ''),
	});
}

function ensureDatalist(id, values) {
	let list = document.getElementById(id);
	if (!list) {
		list = el('datalist', { id });
		document.body.append(list);
	}
	list.innerHTML = '';
	for (const value of values) list.append(el('option', { value }));
	return id;
}

/** Wraps a control with label + help text. */
function wrap(spec, id, control, { group = false } = {}) {
	const help = spec.help ? el('div', { class: 'field-help', id: `${id}-help` }, spec.help) : null;
	if (help && control.setAttribute && !group) control.setAttribute('aria-describedby', `${id}-help`);
	if (group) {
		return el('fieldset', { class: `field field-group field-${spec.type}` },
			el('legend', {}, labelText(spec), spec.required ? el('span', { class: 'req', title: 'required' }, ' *') : null),
			control, help);
	}
	return el('div', { class: `field field-${spec.type}` },
		el('label', { for: id }, labelText(spec), spec.required ? el('span', { class: 'req', title: 'required' }, ' *') : null),
		control, help);
}

export function createField(spec, value, onChange = () => {}) {
	const id = uid(spec.key);
	const emit = (v) => onChange(v);

	switch (spec.type) {
		case 'float':
		case 'int': {
			const input = numberInput(id, value, spec);
			if (spec.type === 'int') input.step = '1';
			input.addEventListener('input', () => {
				let v = numberOrNull(input.value);
				if (v !== null && spec.type === 'int') v = Math.trunc(v);
				emit(v);
			});
			return { element: wrap(spec, id, input), get: () => numberOrNull(input.value), set: (v) => { input.value = v ?? ''; } };
		}
		case 'string':
		case 'name':
		case 'text': {
			const input = spec.type === 'text' ? el('textarea', { id, rows: 3 }) : el('input', { type: 'text', id, spellcheck: 'false', autocomplete: 'off' });
			input.value = value ?? '';
			if (spec.placeholder || (spec.default != null && spec.default !== '')) input.placeholder = spec.placeholder ?? String(spec.default);
			input.addEventListener('input', () => emit(input.value === '' && spec.optional ? null : input.value));
			return { element: wrap(spec, id, input), get: () => input.value, set: (v) => { input.value = v ?? ''; } };
		}
		case 'bool': {
			if (spec.default === null || spec.optional) {
				// tri-state: unset / true / false
				const select = el('select', { id },
					el('option', { value: '' }, spec.default === null || spec.default === undefined ? '(default)' : `(default: ${spec.default})`),
					el('option', { value: 'true' }, 'true'), el('option', { value: 'false' }, 'false'));
				select.value = value === true ? 'true' : value === false ? 'false' : '';
				select.addEventListener('change', () => emit(select.value === '' ? null : select.value === 'true'));
				return { element: wrap(spec, id, select), get: () => (select.value === '' ? null : select.value === 'true'), set: (v) => { select.value = v === true ? 'true' : v === false ? 'false' : ''; } };
			}
			const input = el('input', { type: 'checkbox', id });
			input.checked = value ?? spec.default ?? false;
			input.addEventListener('change', () => emit(input.checked));
			const help = spec.help ? el('div', { class: 'field-help' }, spec.help) : null;
			return {
				element: el('div', { class: 'field field-bool' }, el('label', { class: 'check', for: id }, input, el('span', {}, labelText(spec))), help),
				get: () => input.checked, set: (v) => { input.checked = !!v; },
			};
		}
		case 'enum':
		case 'mode': {
			const options = spec.type === 'mode' ? PlaybackMode.values : spec.options;
			const select = el('select', { id });
			if (spec.optional) select.append(el('option', { value: '' }, '(none)'));
			for (const option of options) select.append(el('option', { value: option }, option === '' ? '(none)' : option));
			select.value = value ?? spec.default ?? (spec.optional ? '' : options[0]);
			select.addEventListener('change', () => emit(select.value === '' && spec.optional ? null : select.value));
			return { element: wrap(spec, id, select), get: () => select.value, set: (v) => { select.value = v ?? ''; } };
		}
		case 'ease': {
			const select = el('select', { id });
			if (spec.optional || spec.default === null) select.append(el('option', { value: '' }, spec.default ? `(default: ${spec.default})` : '(none)'));
			for (const ease of EASES) select.append(el('option', { value: ease }, `${Ease.displayName(ease)} (${ease})`));
			select.value = value ?? (spec.optional || spec.default === null ? '' : spec.default ?? 'linear');
			select.addEventListener('change', () => emit(select.value === '' ? null : select.value));
			return { element: wrap(spec, id, select), get: () => select.value || null, set: (v) => { select.value = v ?? ''; } };
		}
		case 'preset': {
			const input = el('input', { type: 'text', id, list: ensureDatalist('dl-presets', ALL_PRESET_NAMES), spellcheck: 'false', autocomplete: 'off' });
			input.value = value ?? '';
			input.placeholder = spec.default ?? 'minecraft:free';
			input.addEventListener('input', () => emit(input.value === '' ? null : input.value));
			return { element: wrap(spec, id, input), get: () => input.value || null, set: (v) => { input.value = v ?? ''; } };
		}
		case 'path':
		case 'pathname': {
			const names = library.list('paths').map((p) => p.name);
			const input = el('input', { type: 'text', id, list: ensureDatalist('dl-paths', names), spellcheck: 'false', autocomplete: 'off', placeholder: 'saved path name' });
			input.value = value ?? '';
			input.addEventListener('input', () => emit(input.value === '' ? null : input.value));
			return { element: wrap(spec, id, input), get: () => input.value || null, set: (v) => { input.value = v ?? ''; } };
		}
		case 'vector':
		case 'vec2':
		case 'rotation': {
			const axes = spec.type === 'vector' ? ['x', 'y', 'z'] : spec.type === 'vec2' ? ['x', 'y'] : ['yaw', 'pitch'];
			const current = toList(value, axes);
			const inputs = axes.map((axis, i) => {
				const input = numberInput(`${id}-${axis}`, current?.[i], { step: 'any' }, spec.placeholders?.[i] ?? axis);
				input.setAttribute('aria-label', `${labelText(spec)} ${axis}`);
				return input;
			});
			const read = () => {
				const values = inputs.map((input) => numberOrNull(input.value));
				if (values.every((v) => v === null)) return null;
				const list = values.map((v) => v ?? 0);
				return spec.objectRotation && spec.type === 'rotation' ? { yaw: list[0], pitch: list[1] } : list;
			};
			for (const input of inputs) input.addEventListener('input', () => emit(read()));
			const row = el('div', { class: `vec-inputs vec-${axes.length}` }, inputs.map((input, i) => el('label', { class: 'vec-axis' }, el('span', {}, axes[i]), input)));
			if (spec.fallback) row.append(el('span', { class: 'muted small vec-fallback' }, `empty = ${spec.fallback}`));
			return {
				element: wrap(spec, id, row, { group: true }),
				get: read,
				set: (v) => { const list = toList(v, axes); inputs.forEach((input, i) => { input.value = list?.[i] ?? ''; }); },
			};
		}
		case 'color': {
			const input = el('input', { type: 'text', id, spellcheck: 'false', autocomplete: 'off', placeholder: spec.default ?? '#000000' });
			input.value = value ?? '';
			const swatch = el('input', { type: 'color', 'aria-label': `${labelText(spec)} picker` });
			const sync = () => {
				const rgb = Colors.tryParse(input.value || spec.default || '#000000');
				input.classList.toggle('invalid', !rgb);
				if (rgb) swatch.value = Colors.toHex(rgb);
			};
			input.addEventListener('input', () => { sync(); emit(input.value === '' ? null : input.value); });
			swatch.addEventListener('input', () => { input.value = swatch.value; sync(); emit(swatch.value); });
			sync();
			return { element: wrap(spec, id, el('div', { class: 'row gap-sm' }, swatch, input)), get: () => input.value, set: (v) => { input.value = v ?? ''; sync(); } };
		}
		case 'hud': {
			const selected = new Set((value ?? []).map((v) => String(v).toLowerCase()));
			const boxes = HUD_ELEMENTS.map((name) => {
				const box = el('input', { type: 'checkbox', value: name });
				box.checked = selected.has(name);
				box.addEventListener('change', () => emit(read()));
				return el('label', { class: 'check' }, box, el('span', {}, name));
			});
			const read = () => boxes.map((label) => label.querySelector('input')).filter((b) => b.checked).map((b) => b.value);
			return {
				element: wrap({ ...spec, help: spec.help ?? 'None selected = all elements' }, id, el('div', { class: 'check-grid' }, boxes), { group: true }),
				get: read,
				set: (v) => { const s = new Set(v ?? []); boxes.forEach((label) => { label.querySelector('input').checked = s.has(label.querySelector('input').value); }); },
			};
		}
		case 'anchor':
		case 'entity':
			return referenceField(spec, value, emit, id);
		default:
			throw new Error(`Unknown field type ${spec.type}`);
	}
}

function toList(value, axes) {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value;
	if (typeof value === 'object') return axes.map((axis) => value[axis]);
	return null;
}

/** Entity reference (+ position for anchors) picker. */
function referenceField(spec, value, emit, id) {
	const modes = [['viewer', 'The viewer (@self)'], ['player', 'A player by name'], ['entity', 'An entity by id']];
	if (spec.type === 'anchor') modes.push(['position', 'A fixed position']);
	const optional = spec.optional || (spec.default === null && spec.type === 'anchor');
	if (optional) modes.unshift(['none', '(none)']);
	const select = el('select', { id }, modes.map(([v, label]) => el('option', { value: v }, label)));
	const text = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': `${labelText(spec)} name or id` });
	const coords = ['x', 'y', 'z'].map((axis) => {
		const input = numberInput(`${id}-${axis}`, null, { step: 'any' }, axis);
		input.setAttribute('aria-label', `${labelText(spec)} ${axis}`);
		return input;
	});
	const coordRow = el('div', { class: 'vec-inputs vec-3' }, coords.map((input, i) => el('label', { class: 'vec-axis' }, el('span', {}, 'xyz'[i]), input)));

	const set = (v) => {
		if (v === null || v === undefined || v === '') {
			select.value = optional ? 'none' : 'viewer';
		} else if (typeof v === 'object') {
			select.value = 'position';
			const list = toList(v, ['x', 'y', 'z']);
			coords.forEach((input, i) => { input.value = list[i] ?? ''; });
		} else {
			const parsed = parseEntityReference(v);
			select.value = parsed.kind;
			text.value = parsed.value ?? '';
		}
		update();
	};
	const read = () => {
		switch (select.value) {
			case 'none': return null;
			case 'viewer': return spec.default === '@self' && !optional ? null : '@self';
			case 'player': return text.value.trim() === '' ? null : `@player:${text.value.trim()}`;
			case 'entity': return text.value.trim() === '' ? null : `@entity:${text.value.trim()}`;
			case 'position': {
				const values = coords.map((input) => numberOrNull(input.value));
				return values.every((x) => x === null) ? null : values.map((x) => x ?? 0);
			}
		}
		return null;
	};
	function update() {
		text.hidden = !(select.value === 'player' || select.value === 'entity');
		text.placeholder = select.value === 'player' ? 'Steve' : 'runtime id, e.g. 42';
		coordRow.hidden = select.value !== 'position';
	}
	select.addEventListener('change', () => { update(); emit(read()); });
	text.addEventListener('input', () => emit(read()));
	coords.forEach((input) => input.addEventListener('input', () => emit(read())));
	set(value);
	return { element: wrap(spec, id, el('div', { class: 'ref-field' }, select, text, coordRow), { group: true }), get: read, set };
}

/**
 * Builds a whole form from specs into `container`. `values` is mutated on change (unset values are deleted),
 * then onChange(values) is called. Fields with showIf(values) are re-evaluated on every change.
 */
export function buildForm(container, specs, values, onChange) {
	const entries = [];
	const refresh = () => {
		for (const entry of entries) {
			if (entry.spec.showIf) entry.field.element.hidden = !entry.spec.showIf(values);
		}
	};
	for (const spec of specs) {
		const field = createField(spec, values[spec.key], (v) => {
			if (v === null || v === undefined) delete values[spec.key];
			else values[spec.key] = v;
			refresh();
			onChange(values, spec.key);
		});
		entries.push({ spec, field });
		container.append(field.element);
	}
	refresh();
	return { entries, refresh };
}
