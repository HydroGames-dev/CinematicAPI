/**
 * Code generators: PHP (fluent API of the plugin), YAML (config.yml presets) and /cinematic commands.
 *
 * Generated PHP uses only real method names and signatures from src/cinematic, with the matching `use` imports.
 * Values are taken from the same normalized data as the JSON exports, so code and files always agree.
 */
import { CameraPath, Ease, Json, PlaybackMode, ShakeType, phpRound } from './cinematic.js';
import { MODELS, findModel, commonModelCalls, parseEntityReference, EVENT_TYPES, Cutscene, PRESET_FIELDS } from './catalog.js';

// ---------------------------------------------------------------------------------------------------------------
// PHP literals

/** Double-quoted PHP string literal (escapes \, ", $ and control characters). */
export function phpString(value) {
	let out = '"';
	for (const ch of String(value)) {
		const code = ch.codePointAt(0);
		if (ch === '\\') out += '\\\\';
		else if (ch === '"') out += '\\"';
		else if (ch === '$') out += '\\$';
		else if (ch === '\n') out += '\\n';
		else if (ch === '\r') out += '\\r';
		else if (ch === '\t') out += '\\t';
		else if (code < 0x20 || code === 0x7f) out += `\\u{${code.toString(16)}}`;
		else out += ch;
	}
	return out + '"';
}

/** Float literal: 2 -> "2.0", 0.5 -> "0.5". */
export function phpFloat(value) {
	const n = Number(value);
	if (!Number.isFinite(n)) return '0.0';
	const rounded = phpRound(n, 6);
	const text = String(rounded);
	return /[.eE]/.test(text) ? text : `${text}.0`;
}

/** Number as written in a JSON-like PHP array: ints stay ints. */
export function phpNumber(value) {
	const n = Number(value);
	return Number.isInteger(n) ? String(n) : String(phpRound(n, 6));
}

/** Any JSON value as a PHP short-array literal. */
export function phpValue(value, indent = '') {
	if (value === null || value === undefined) return 'null';
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return phpNumber(value);
	if (typeof value === 'string') return phpString(value);
	if (Array.isArray(value)) {
		const simple = value.every((v) => v === null || typeof v !== 'object');
		if (simple) return `[${value.map((v) => phpValue(v)).join(', ')}]`;
		const inner = indent + '\t';
		return `[\n${value.map((v) => inner + phpValue(v, inner)).join(',\n')}\n${indent}]`;
	}
	const entries = Object.entries(value);
	if (entries.length === 0) return '[]';
	const simple = entries.length <= 4 && entries.every(([, v]) => v === null || typeof v !== 'object' || (Array.isArray(v) && v.every((x) => typeof x !== 'object')));
	if (simple) return `[${entries.map(([k, v]) => `${phpString(k)} => ${phpValue(v)}`).join(', ')}]`;
	const inner = indent + '\t';
	return `[\n${entries.map(([k, v]) => `${inner}${phpString(k)} => ${phpValue(v, inner)}`).join(',\n')}\n${indent}]`;
}

/** Variable-name friendly identifier: "Steve_2" -> "$steve2". */
function identifier(text, fallback = 'value') {
	const cleaned = String(text).replace(/[^A-Za-z0-9]+/g, ' ').trim();
	if (cleaned === '') return fallback;
	const parts = cleaned.split(/\s+/);
	let id = parts[0].toLowerCase() + parts.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join('');
	if (/^[0-9]/.test(id)) id = fallback + id;
	return id;
}

// ---------------------------------------------------------------------------------------------------------------
// Code context: collects `use` imports and preamble statements

export class PhpContext {
	constructor() {
		this.uses = new Set();
		this.pre = [];
		this.vars = new Map();
	}

	/** Registers an import and returns the short class name. */
	use(fqcn) {
		this.uses.add(fqcn);
		return fqcn.split('\\').pop();
	}

	float(v) { return phpFloat(v); }
	bool(v) { return v ? 'true' : 'false'; }
	string(v) { return phpString(v); }
	ease(name) { return `${this.use('cinematic\\camera\\Ease')}::${Ease.caseName(Ease.fromString(name))}`; }

	vector(v) {
		const p = Json.toVector3(v);
		return `new ${this.use('pocketmine\\math\\Vector3')}(${phpNumber(p.x)}, ${phpNumber(p.y)}, ${phpNumber(p.z)})`;
	}

	vector2(v) {
		const p = Json.toVector2(v);
		return `new ${this.use('pocketmine\\math\\Vector2')}(${phpNumber(p.x)}, ${phpNumber(p.y)})`;
	}

	rotation(v) {
		const yaw = Array.isArray(v) ? v[0] : v.yaw;
		const pitch = Array.isArray(v) ? v[1] : v.pitch;
		return `new ${this.use('cinematic\\math\\Rotation')}(${phpFloat(yaw ?? 0)}, ${phpFloat(pitch ?? 0)})`;
	}

	viewerEyes() { return '$player->getEyePos()'; }

	/** Entity reference ("@self", "@player:Steve", "@entity:12") as a PHP expression, declaring a variable if needed. */
	entity(ref) {
		const parsed = parseEntityReference(ref);
		if (parsed.kind === 'viewer') return '$player';
		const key = `${parsed.kind}:${parsed.value}`;
		if (this.vars.has(key)) return this.vars.get(key);
		const server = this.use('pocketmine\\Server');
		let name;
		if (parsed.kind === 'player') {
			name = '$' + identifier(parsed.value, 'target');
			this.pre.push(`${name} = ${server}::getInstance()->getPlayerExact(${phpString(parsed.value)}) ?? throw new \\RuntimeException(${phpString(`${parsed.value} is not online`)});`);
		} else {
			const id = Math.trunc(Number(parsed.value)) || 0;
			name = `$entity${id}`;
			this.pre.push(`${name} = ${server}::getInstance()->getWorldManager()->findEntity(${id}) ?? throw new \\RuntimeException(${phpString(`Entity ${id} not found`)});`);
		}
		this.vars.set(key, name);
		return name;
	}

	/** A position (array/object) or an entity reference (string), like ModelParams::anchor(). */
	anchor(value) {
		if (value !== null && typeof value === 'object') return this.vector(value);
		return this.entity(value);
	}

	renderUses() {
		return [...this.uses].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())).map((u) => `use ${u};`).join('\n');
	}
}

/** expr->a(...)->b(...) with one call per line. */
export function chain(expr, calls, indent = '\t') {
	if (calls.length === 0) return expr;
	return expr + calls.map(([method, ...args]) => `\n${indent}->${method}(${args.join(', ')})`).join('');
}

/** A snippet with its `use` block. */
export function snippet(context, body) {
	const uses = context.renderUses();
	return `${uses ? uses + '\n\n' : ''}${body}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Paths

/** Fluent builder calls for a path (CameraPath::create(...)->...). Returns the expression. */
export function pathExpression(path, c, indent = '\t') {
	const data = path.toArray();
	const calls = [];
	if (path.interpolation !== 'catmull_rom') calls.push(['interpolation', `${c.use('cinematic\\path\\Interpolation')}::${path.interpolation.toUpperCase()}`]);
	if (path.loop) calls.push(['loop']);
	if (path.preset !== CameraPath.DEFAULT_PRESET) calls.push(['preset', phpString(path.preset)]);
	if (path.world !== null) calls.push(['world', phpString(path.world)]);
	if (path.author !== '') calls.push(['author', phpString(path.author)]);
	if (path.description !== '') calls.push(['description', phpString(path.description)]);
	for (const k of data.keyframes) {
		const named = [];
		const needsKeyframe = k.fov != null || (k.label != null && k.label !== '') || (k.lookAt && (k.yaw !== 0 || k.pitch !== 0));
		if (needsKeyframe) {
			// fov/label are only reachable through the Keyframe constructor
			if (k.yaw !== 0) named.push(`yaw: ${phpFloat(k.yaw)}`);
			if (k.pitch !== 0) named.push(`pitch: ${phpFloat(k.pitch)}`);
			if (k.lookAt) named.push(`lookAt: ${c.vector(k.lookAt)}`);
			if (k.duration !== 2) named.push(`duration: ${phpFloat(k.duration)}`);
			if (k.hold !== 0) named.push(`hold: ${phpFloat(k.hold)}`);
			if (k.ease !== 'linear') named.push(`ease: ${c.ease(k.ease)}`);
			if (k.fov != null) named.push(`fov: ${phpFloat(k.fov)}`);
			if (k.label) named.push(`label: ${phpString(k.label)}`);
			calls.push(['add', `new ${c.use('cinematic\\path\\Keyframe')}(${[c.vector(k.position), ...named].join(', ')})`]);
			continue;
		}
		if (k.lookAt) {
			if (k.duration !== 2) named.push(`duration: ${phpFloat(k.duration)}`);
			if (k.ease !== 'linear') named.push(`ease: ${c.ease(k.ease)}`);
			if (k.hold !== 0) named.push(`hold: ${phpFloat(k.hold)}`);
			calls.push(['lookingAt', c.vector(k.position), c.vector(k.lookAt), ...named]);
		} else {
			if (k.yaw !== 0) named.push(`yaw: ${phpFloat(k.yaw)}`);
			if (k.pitch !== 0) named.push(`pitch: ${phpFloat(k.pitch)}`);
			if (k.duration !== 2) named.push(`duration: ${phpFloat(k.duration)}`);
			if (k.ease !== 'linear') named.push(`ease: ${c.ease(k.ease)}`);
			if (k.hold !== 0) named.push(`hold: ${phpFloat(k.hold)}`);
			calls.push(['point', c.vector(k.position), ...named]);
		}
	}
	return chain(`${c.use('cinematic\\path\\CameraPath')}::create(${phpString(path.name)})`, calls, indent);
}

/** Complete PHP snippet creating, registering and playing a path, in a playback mode (paths do not store one). */
export function pathToPhp(path, mode = PlaybackMode.SMOOTH) {
	const c = new PhpContext();
	const expr = pathExpression(path, c);
	c.use('cinematic\\Cinematic');
	mode = PlaybackMode.fromString(mode);
	const modeArg = mode === PlaybackMode.SMOOTH ? '' : `, ${c.use('cinematic\\path\\PlaybackMode')}::${mode.toUpperCase()}`;
	const body = `$path = ${expr};

// make it available by name (/cinematic path play ${path.name}, cutscenes...)
Cinematic::paths()->register($path);
// or write it to plugin_data/CinematicAPI/paths/${path.name}.json:
// Cinematic::paths()->save($path);

// play it for a player${modeArg ? ` (${mode} mode: the mode is chosen when playing, the path does not store it)` : ''}
Cinematic::camera($player)->playPath($path${modeArg});`;
	return snippet(c, body);
}

/** In-game commands for a path; `mode` = the playback mode to play it in (the path does not store one). */
export function pathCommands(path, mode = PlaybackMode.SMOOTH) {
	mode = PlaybackMode.fromString(mode);
	return [
		`/cinematic reload`,
		mode === PlaybackMode.SMOOTH ? `/cinematic path play ${path.name}` : `/cinematic path play ${path.name} @s ${mode}`,
		`/cinematic path play ${path.name} @a ${mode} 1`,
		`/cinematic path info ${path.name}`,
		`/cinematic editor ${path.name}`,
	];
}

// ---------------------------------------------------------------------------------------------------------------
// Models

/** Parameters that are actually set (non-null, non-empty). */
export function cleanParams(params) {
	const out = {};
	for (const [key, value] of Object.entries(params ?? {})) {
		if (value === null || value === undefined || value === '') continue;
		out[key] = value;
	}
	return out;
}

/** `$model = XModel::...;` + play, using the fluent API. */
export function modelToPhp(type, params) {
	const spec = findModel(type);
	if (!spec) throw new Error(`Unknown camera model "${type}"`);
	const p = cleanParams(params);
	const c = new PhpContext();
	const built = spec.php(p, c);
	const calls = [...built.calls, ...commonModelCalls(spec, p, c)];
	c.use('cinematic\\Cinematic');
	const pre = [...c.pre, ...(built.pre ?? [])];
	const body = `// $player: the Player who watches
${pre.length ? pre.join('\n') + '\n' : ''}$model = ${chain(built.expr, calls)};
Cinematic::camera($player)->play($model);`;
	return snippet(c, body);
}

/** Cinematic::playModel() with the same parameter array as JSON files. */
export function modelToFactoryPhp(type, params) {
	const c = new PhpContext();
	c.use('cinematic\\Cinematic');
	return snippet(c, `// exactly what cutscene files and /cinematic model do
Cinematic::playModel(${phpString(type)}, ${phpValue(cleanParams(params))}, $player);`);
}

/** Formats a parameter value for `key=value` command arguments (see Args::keyValues()). */
export function commandValue(value) {
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return phpNumber(value);
	if (Array.isArray(value)) return value.map((v) => phpNumber(v)).join(',');
	if (value && typeof value === 'object') {
		if ('x' in value) return [value.x, value.y, value.z].map((v) => phpNumber(v)).join(',');
		if ('yaw' in value) return [value.yaw, value.pitch].map((v) => phpNumber(v)).join(',');
	}
	return String(value);
}

/** `/cinematic model <type> key=value ... [for=...]`; returns {command, warnings}. */
export function modelToCommand(type, params, forTarget = '') {
	const warnings = [];
	const parts = ['/cinematic model', type];
	for (const [key, value] of Object.entries(cleanParams(params))) {
		const text = commandValue(value);
		if (/\s/.test(text)) warnings.push(`"${key}" contains spaces, which commands cannot pass. Use the JSON or PHP output instead.`);
		parts.push(`${key}=${text}`);
	}
	if (forTarget) parts.push(`for=${forTarget}`);
	return { command: parts.join(' '), warnings };
}

/**
 * `/cinematic path generate <type> <name> key=value...` for the generator dialog of the path editor.
 * Only parameters that differ from the command defaults are written.
 */
export function generatorCommand(type, name, params, specs) {
	const parts = ['/cinematic path generate', type, name];
	for (const spec of specs) {
		const value = params[spec.key];
		if (value === null || value === undefined || value === '') continue;
		if (spec.default !== undefined && JSON.stringify(value) === JSON.stringify(spec.default)) continue;
		parts.push(`${spec.key}=${commandValue(value)}`);
	}
	return parts.join(' ');
}

// ---------------------------------------------------------------------------------------------------------------
// Cutscenes

/** Shot::... expression for a camera event (normalized data). */
function shotExpression(d, c) {
	const shot = c.use('cinematic\\camera\\Shot');
	let expr;
	const calls = [];
	if (d.preset === 'minecraft:free') {
		expr = d.position ? `${shot}::at(${c.vector(d.position)})` : `${shot}::free()`;
	} else {
		expr = `${shot}::preset(${phpString(d.preset)})`;
		if (d.position) calls.push(['position', c.vector(d.position)]);
	}
	if (d.rotation) calls.push(['rotation', phpFloat(d.rotation.yaw), phpFloat(d.rotation.pitch)]);
	if (d.lookAt) calls.push(['lookAt', c.vector(d.lookAt)]);
	if (d.ease) calls.push(['ease', c.ease(d.ease), phpFloat(d.easeTime)]);
	if (d.viewOffset) calls.push(['viewOffset', phpFloat(d.viewOffset.x), phpFloat(d.viewOffset.y)]);
	if (d.entityOffset) calls.push(['entityOffset', c.vector(d.entityOffset)]);
	if (d.default != null) calls.push(['asDefault', c.bool(d.default)]);
	return calls.length === 0 ? expr : expr + calls.map(([m, ...a]) => `->${m}(${a.join(', ')})`).join('');
}

/** Cutscene::create(...)->... builder code. */
export function cutsceneToPhp(cutscene) {
	const data = cutscene.toArray();
	const c = new PhpContext();
	const C = c.use('cinematic\\cutscene\\Cutscene');
	const pre = [];
	let embedded = 0;
	const calls = [];
	if (data.description !== '') calls.push(['description', phpString(data.description)]);
	const s = data.settings;
	if (s.skippable !== true) calls.push(['skippable', c.bool(s.skippable)]);
	if (s.skipHint !== Cutscene.DEFAULT_SKIP_HINT) calls.push(['skipHint', s.skipHint === null ? 'null' : phpString(s.skipHint)]);
	if (s.hideHud !== true) calls.push(['hideHud', c.bool(s.hideHud)]);
	if (s.freeze !== true) calls.push(['freeze', c.bool(s.freeze)]);
	if (s.invisible !== false) calls.push(['invisible', c.bool(s.invisible)]);
	if (s.restorePosition !== true) calls.push(['restorePosition', c.bool(s.restorePosition)]);
	if (data.duration !== null) calls.push(['end', phpFloat(data.duration)]);

	for (const e of data.events) {
		const t = phpFloat(e.time);
		switch (e.type) {
			case 'camera': calls.push(['shot', t, shotExpression(e, c)]); break;
			case 'model': calls.push(['modelType', t, phpString(e.model), phpValue(e.params, '\t')]); break;
			case 'path': {
				let ref;
				if (typeof e.path === 'object') {
					embedded++;
					ref = `$path${embedded}`;
					pre.push(`${ref} = ${pathExpression(CameraPath.fromArray(e.path), c)};`);
				} else {
					ref = phpString(e.path);
				}
				const args = [t, ref];
				if (e.mode !== 'smooth' || e.speed !== 1) args.push(`${c.use('cinematic\\path\\PlaybackMode')}::${PlaybackMode.fromString(e.mode).toUpperCase()}`);
				if (e.speed !== 1) args.push(phpFloat(e.speed));
				calls.push(['path', ...args]);
				break;
			}
			case 'clear': calls.push(['clearCamera', t]); break;
			case 'fade': calls.push(['fade', t, phpString(e.color ?? '#000000'), phpFloat(e.fadeIn ?? 0.5), phpFloat(e.stay ?? 0.5), phpFloat(e.fadeOut ?? 0.5)]); break;
			case 'shake': calls.push(['shake', t, phpFloat(e.intensity ?? 0.5), phpFloat(e.duration ?? 1), `${c.use('cinematic\\camera\\ShakeType')}::${ShakeType.fromString(e.shakeType ?? 'rotational').toUpperCase()}`]); break;
			case 'stop_shake': calls.push(['at', t, `${c.use('cinematic\\cutscene\\action\\EffectAction')}::stopShake()`]); break;
			case 'fov':
				if (e.reset) calls.push(['resetFov', t, phpFloat(e.duration ?? 0), c.ease(e.ease ?? 'linear')]);
				else calls.push(['fov', t, phpFloat(e.fov ?? 70), phpFloat(e.duration ?? 0), c.ease(e.ease ?? 'linear')]);
				break;
			case 'hud': {
				const names = Object.values(e.elements ?? []);
				const hud = names.length ? c.use('pocketmine\\network\\mcpe\\protocol\\types\\hud\\HudElement') : '';
				const elements = names.map((name) => `${hud}::${String(name).trim().replace(/[ -]/g, '_').toUpperCase()}`);
				calls.push(['hud', t, c.bool(e.visible ?? true), ...(elements.length ? [`[${elements.join(', ')}]`] : [])]);
				break;
			}
			case 'title': {
				const args = [t, phpString(e.title)];
				const custom = e.fadeIn !== 0.5 || e.stay !== 2 || e.fadeOut !== 0.5;
				if (e.subtitle !== '' || custom) args.push(phpString(e.subtitle));
				if (custom) args.push(phpFloat(e.fadeIn), phpFloat(e.stay), phpFloat(e.fadeOut));
				calls.push(['title', ...args]);
				break;
			}
			case 'message': case 'actionbar': case 'tip': case 'popup': calls.push([e.type, t, phpString(e.text)]); break;
			case 'sound':
				if (e.stop) calls.push(['stopSound', t, ...(e.sound !== '' ? [phpString(e.sound)] : [])]);
				else calls.push(['sound', t, phpString(e.sound), phpFloat(e.volume), phpFloat(e.pitch)]);
				break;
			case 'command': calls.push(['command', t, phpString(e.command), ...(e.as === 'player' ? ['false'] : [])]); break;
			case 'teleport': {
				const args = [t, c.vector(e.position)];
				if (e.yaw != null) args.push(`yaw: ${phpFloat(e.yaw)}`);
				if (e.pitch != null) args.push(`pitch: ${phpFloat(e.pitch)}`);
				if (e.world != null) args.push(`world: ${phpString(e.world)}`);
				calls.push(['teleport', ...args]);
				break;
			}
			default: throw new Error(`No PHP builder for "${e.type}"`);
		}
	}
	c.use('cinematic\\Cinematic');
	const body = `${pre.length ? pre.join('\n\n') + '\n\n' : ''}$cutscene = ${chain(`${C}::create(${phpString(data.name)})`, calls)};

// make it available by name (/cinematic cutscene play ${data.name})
Cinematic::cutscenes()->register($cutscene);
// or write it to plugin_data/CinematicAPI/cutscenes/${data.name}.json:
// Cinematic::cutscenes()->save($cutscene);

// play it
$cutscene->play($player);`;
	return snippet(c, body);
}

// ---------------------------------------------------------------------------------------------------------------
// Presets

/** YAML scalar, quoted when needed. */
export function yamlScalar(value) {
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return phpNumber(value);
	const text = String(value);
	if (/^[A-Za-z_][A-Za-z0-9_.:/-]*$/.test(text) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(text) && !/: /.test(text)) return text;
	return JSON.stringify(text);
}

/** One `presets:` entry of config.yml (Preset::fromArray() keys). */
export function presetToYaml(preset) {
	const lines = [];
	const vecList = (v) => `[${v.map((x) => (Number.isInteger(x) ? `${x}` : phpNumber(x))).join(', ')}]`;
	for (const field of PRESET_FIELDS) {
		if (field.phpOnly) continue;
		const value = preset[field.key];
		if (value === undefined || value === null || value === '') continue;
		let text;
		if (field.type === 'vector' || field.type === 'vec2') text = vecList(value);
		else if (field.type === 'rotation') text = `{yaw: ${phpNumber(value[0])}, pitch: ${phpNumber(value[1])}}`;
		else text = yamlScalar(value);
		lines.push(`${field.key}: ${text}`);
	}
	return lines.map((line, i) => (i === 0 ? `  - ${line}` : `    ${line}`)).join('\n');
}

/** Preset::create(...)->... + registration. */
export function presetToPhp(preset) {
	const c = new PhpContext();
	const P = c.use('cinematic\\camera\\preset\\Preset');
	const calls = [];
	if (preset.inherit) {
		const vanilla = { 'minecraft:free': 'FREE', 'minecraft:first_person': 'FIRST_PERSON', 'minecraft:third_person': 'THIRD_PERSON', 'minecraft:third_person_front': 'THIRD_PERSON_FRONT', 'minecraft:follow_orbit': 'FOLLOW_ORBIT', 'minecraft:fixed_boom': 'FIXED_BOOM' };
		calls.push(['inherit', vanilla[preset.inherit] ? `${P}::${vanilla[preset.inherit]}` : phpString(preset.inherit)]);
	}
	if (preset.position) calls.push(['position', c.vector(preset.position)]);
	if (preset.rotation) calls.push(['rotation', `yaw: ${phpFloat(preset.rotation[0])}`, `pitch: ${phpFloat(preset.rotation[1])}`]);
	if (preset.radius != null) calls.push(['radius', phpFloat(preset.radius)]);
	if (preset.view_offset) calls.push(['viewOffset', c.vector2(preset.view_offset)]);
	if (preset.entity_offset) calls.push(['entityOffset', c.vector(preset.entity_offset)]);
	if (preset.audio_listener) calls.push(['audioListener', `${c.use('cinematic\\camera\\preset\\AudioListener')}::${preset.audio_listener.toUpperCase()}`]);
	if (preset.player_effects != null) calls.push(['playerEffects', c.bool(preset.player_effects)]);
	if (preset.yaw_limits) calls.push(['yawLimits', phpFloat(preset.yaw_limits[0]), phpFloat(preset.yaw_limits[1])]);
	if (preset.rotation_speed != null) calls.push(['rotationSpeed', phpFloat(preset.rotation_speed)]);
	if (preset.snap_to_target != null) calls.push(['snapToTarget', c.bool(preset.snap_to_target)]);
	if (preset.horizontal_rotation_limit) calls.push(['horizontalRotationLimit', c.vector2(preset.horizontal_rotation_limit)]);
	if (preset.vertical_rotation_limit) calls.push(['verticalRotationLimit', c.vector2(preset.vertical_rotation_limit)]);
	if (preset.continue_targeting != null) calls.push(['continueTargeting', c.bool(preset.continue_targeting)]);
	if (preset.block_listening_radius != null) calls.push(['blockListeningRadius', phpFloat(preset.block_listening_radius)]);
	c.use('cinematic\\Cinematic');
	const body = `// in onEnable(): presets are sent to every player (again) when registered
Cinematic::presets()->register(
	${chain(`${P}::create(${phpString(preset.name || 'myserver:preset')})`, calls, '\t\t')}
);

// use it
Cinematic::camera($player)->usePreset(${phpString(preset.name || 'myserver:preset')});`;
	return snippet(c, body);
}

export { MODELS, EVENT_TYPES };
