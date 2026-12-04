/**
 * Model builder: pick a camera model (ModelFactory types), fill its parameters, watch a simulated preview and copy
 * the fluent PHP, the factory call, the /cinematic model command or a cutscene event.
 *
 * The preview runs the JavaScript ports of the model classes (modelsim.js) through the same update loop as
 * BaseModel::tick(). Entities are simulated players walking on a figure eight. Client-side models are placed like
 * the game client does: presets of "attach" with presetCamera(), "path" in its playback mode (PathPlaybackPreview).
 */
import {
	THREE, createViewport, createGround, textSprite, cameraFrustum, orient, applyCameraPose, polyline, helperLayer, frameBox, playerFigure, setPlayerFigureLabel, placePlayerFigure,
} from '../scene.js';
import { CameraMath, CameraPath, PlaybackMode, vec, phpRound } from '../cinematic.js';
import { MODELS, Cutscene, findModel, parseEntityReference } from '../catalog.js';
import { buildModel as buildModelPort, simulateModel, modelPoseAt, presetCamera, resolvePreset, EYE_HEIGHT, OPEN_LENGTH } from '../modelsim.js';
import { modelToPhp, modelToFactoryPhp, modelToCommand, cleanParams } from '../codegen.js';
import { buildForm, createField } from '../fields.js';
import {
	initPage, el, $, clock, store, library, debounce, toast, outputPanel, libraryDialog, makeShareUrl, readHashParam, decodeShare, promptDialog, shareDialog,
} from '../ui.js';

initPage('models');

// ---------------------------------------------------------------------------------------------------------------
// State

const saved = store.get('models.state', {});
const state = {
	type: findModel(saved.type)?.type ?? 'orbit',
	params: saved.params && typeof saved.params === 'object' ? saved.params : {},
	motion: saved.motion === 'still' ? 'still' : 'walk',
	origin: Array.isArray(saved.origin) ? saved.origin : null,
};
/** Parameters of the current model (each model type keeps its own). */
const params = () => (state.params[state.type] ??= exampleParams(state.type));
const persist = debounce(() => store.set('models.state', state), 300);

/** Required parameters start with an example so the preview works right away. */
function exampleParams(type) {
	switch (type) {
		case 'dolly': return { from: [-8, 66, 6], to: [8, 66, 6], look_at: '@self' };
		case 'crane': return { look_at: '@self' };
		case 'path': return { path: library.list('paths')[0]?.name ?? 'intro' };
		case 'spiral': return { duration: 10 };
		default: return {};
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Simulated world: "you" (the viewer, @self) and, when referenced, another player walking a figure eight

const world = {
	origin: vec(0, 64, 0),
};

const isViewer = (ref) => parseEntityReference(ref).kind === 'viewer';
const entityLabel = (ref) => {
	const parsed = parseEntityReference(ref);
	if (parsed.kind === 'viewer') return 'you (@self)';
	return parsed.kind === 'entity' ? `entity #${parsed.value}` : parsed.value;
};

/** Position and look direction of a simulated entity at time t. */
function entityState(ref, t) {
	const other = !isViewer(ref);
	const o = world.origin;
	let feet;
	let yaw;
	let pitch;
	if (state.motion === 'still') {
		feet = other ? vec(o.x + 5, o.y, o.z - 3) : vec(o.x, o.y, o.z);
		yaw = (other ? 120 : 180) + 40 * Math.sin(0.45 * t);
		pitch = 4 + 10 * Math.sin(0.8 * t + 1);
	} else {
		const w = 0.45; // figure eight: ~14 s per lap at about walking speed
		const u = w * (other ? t + Math.PI / w : t);
		feet = vec(o.x + 8 * Math.sin(u), o.y, o.z + 4 * Math.sin(2 * u));
		const velocity = vec(8 * Math.cos(u), 0, 8 * Math.cos(2 * u));
		yaw = CameraMath.lookAt(vec(0, 0, 0), velocity).yaw;
		pitch = 6 + 6 * Math.sin(0.7 * t);
	}
	return { feet, eyes: vec(feet.x, feet.y + EYE_HEIGHT, feet.z), yaw, pitch, eyeHeight: EYE_HEIGHT };
}

/** Custom preset of the Presets page builder (config.yml keys), so attach_preset can use it. */
const customPresets = () => {
	const preset = store.get('presets.builder', null);
	return preset && typeof preset === 'object' ? [preset] : [];
};

/** The simulated world seen by the model ports (modelsim.js). */
const simWorld = { entityState, getPath: (name) => library.get('paths', name), get presets() { return customPresets(); } };

/** A path of the library as a CameraPath (for the cutscene duration), or null. */
function resolvePath(name) {
	const data = typeof name === 'string' && name !== '' ? library.get('paths', name) : null;
	try {
		return data ? CameraPath.fromArray(data) : null;
	} catch {
		return null;
	}
}

function buildModel(type, p) {
	return buildModelPort(type, p, simWorld);
}

function simulate(m) {
	return simulateModel(m, simWorld, { limit: OPEN_LENGTH });
}

/** Camera pose at time t: {position, rotation, firstPerson}. */
function poseAt(s, m, t) {
	return modelPoseAt(s, m, t, simWorld);
}

// ---------------------------------------------------------------------------------------------------------------
// 3D scene

const pipEl = $('#pip');
const viewport = createViewport($('#viewport'), { pip: { element: pipEl }, onFrame, label: '3D preview. Drag to orbit, right-drag to pan, scroll to zoom.' });
const { scene, pipCamera } = viewport;
viewport.setPip(true);

let ground = null;
function rebuildGround() {
	if (ground) {
		scene.remove(ground);
		ground.traverse((o) => { o.geometry?.dispose(); o.userData.dispose?.(); });
	}
	ground = createGround({ cx: world.origin.x, cz: world.origin.z, y: world.origin.y, size: 64 });
	scene.add(ground);
}
window.addEventListener('themechange', () => { rebuildGround(); viewport.invalidate(); });

const figures = {
	viewer: playerFigure(0x31a3c4, 'you (@self)'),
	other: playerFigure(0xd9822b, 'Steve'),
};
scene.add(figures.viewer, figures.other);

const frustum = helperLayer(cameraFrustum(0xffb547, 1.6, 70));
scene.add(frustum);
const cameraDot = helperLayer(new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb547 })));
scene.add(cameraDot);
const trail = helperLayer(polyline([], new THREE.LineBasicMaterial({ color: 0xffb547, transparent: true, opacity: 0.65 })));
const walkTrail = helperLayer(polyline([], new THREE.LineDashedMaterial({ color: 0x31a3c4, dashSize: 0.5, gapSize: 0.35, transparent: true, opacity: 0.6 })));
const otherTrail = helperLayer(polyline([], new THREE.LineDashedMaterial({ color: 0xd9822b, dashSize: 0.5, gapSize: 0.35, transparent: true, opacity: 0.6 })));
scene.add(trail, walkTrail, otherTrail);
const markerGroup = new THREE.Group();
scene.add(markerGroup);

// ---------------------------------------------------------------------------------------------------------------
// Simulation lifecycle

let model = null;
let sim = null;
let time = 0;
let playing = true;
let lookThrough = false;
let pipOn = true;
let otherRef = null;

function referencedEntities(p, spec) {
	const refs = new Set();
	for (const field of spec.params) {
		const value = p[field.key];
		if ((field.type === 'entity' || field.type === 'anchor') && !Array.isArray(value) && value != null && field.key !== 'look_at') refs.add(String(value));
		if (field.key === 'look_at' && typeof value === 'string') refs.add(value);
		if ((field.type === 'entity' || field.type === 'anchor') && value == null && field.default === '@self') refs.add('@self');
	}
	return [...refs];
}

/** Puts the simulated world around the first coordinates of the parameters (or 0, 64, 0). */
function updateOrigin(p, spec) {
	if (state.origin) {
		world.origin = vec(...state.origin);
		return;
	}
	let origin = vec(0, 64, 0);
	for (const key of ['center', 'target', 'look_at', 'position', 'base', 'to', 'from']) {
		const value = p[key];
		if (spec.params.some((f) => f.key === key) && Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) {
			origin = vec(Math.floor(value[0]), Math.floor(value[1] - EYE_HEIGHT), Math.floor(value[2]));
			break;
		}
	}
	world.origin = origin;
}

function rebuild({ keepTime = false } = {}) {
	const spec = findModel(state.type);
	const p = cleanParams(params());
	const previousOrigin = world.origin;
	updateOrigin(p, spec);
	if (!ground || previousOrigin.x !== world.origin.x || previousOrigin.y !== world.origin.y || previousOrigin.z !== world.origin.z) rebuildGround();

	const refs = referencedEntities(p, spec);
	otherRef = refs.find((r) => !isViewer(r)) ?? null;
	figures.other.visible = otherRef !== null;
	if (otherRef && otherRef !== figures.other.userData.ref) {
		figures.other.userData.ref = otherRef;
		setPlayerFigureLabel(figures.other, entityLabel(otherRef));
	}

	const errorEl = $('#sim-error');
	try {
		model = buildModel(state.type, p);
		sim = simulate(model);
		errorEl.hidden = true;
	} catch (e) {
		model = null;
		sim = null;
		errorEl.hidden = false;
		errorEl.textContent = `Preview unavailable: ${e.message}`;
	}
	if (!keepTime) time = 0;
	updatePip();
	updateTrails();
	updateMarkers(p, spec);
	updateTimeline();
	renderPose();
}

function previewLength() {
	return sim ? sim.length : OPEN_LENGTH;
}

function updateTrails() {
	const length = previewLength();
	const step = 0.1;
	const camera = [];
	const viewerPath = [];
	const otherPath = [];
	for (let t = 0; t <= length + 1e-9; t += step) {
		if (sim && model) {
			const pose = poseAt(sim, model, t);
			if (!pose.firstPerson) camera.push(pose.position);
		}
		viewerPath.push(entityState('@self', t).feet);
		if (otherRef) otherPath.push(entityState(otherRef, t).feet);
	}
	trail.userData.update(camera);
	walkTrail.userData.update(state.motion === 'walk' ? viewerPath.map((v) => vec(v.x, v.y + 0.02, v.z)) : []);
	otherTrail.userData.update(state.motion === 'walk' && otherRef ? otherPath.map((v) => vec(v.x, v.y + 0.02, v.z)) : []);
}

function updateMarkers(p, spec) {
	for (const child of [...markerGroup.children]) {
		markerGroup.remove(child);
		child.traverse((o) => { o.geometry?.dispose(); o.userData.dispose?.(); });
	}
	for (const field of spec.params) {
		const value = p[field.key];
		if (!Array.isArray(value) || value.length !== 3 || !['vector', 'anchor'].includes(field.type) || field.key === 'offset' || field.key === 'entity_offset') continue;
		const point = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0x7ee0a1 }));
		point.position.set(value[0], value[1], value[2]);
		const label = textSprite(field.key, { size: 0.35, color: '#7ee0a1' });
		label.position.set(value[0], value[1] + 0.6, value[2]);
		markerGroup.add(helperLayer(point), helperLayer(label));
	}
	if (model?.path) {
		// where the camera goes in the model's playback mode
		const points = model.playback ? model.playback.curvePoints(12) : model.path.getCurvePoints(12);
		if (points.length) markerGroup.add(helperLayer(polyline(points, new THREE.LineBasicMaterial({ color: 0x7ee0a1, transparent: true, opacity: 0.5 }))));
	}
}

function renderPose() {
	const t = time;
	const pose = sim && model ? poseAt(sim, model, t) : null;
	// a figure the camera is inside (first person, pov) is only drawn in the editor view, not in the camera view
	placePlayerFigure(figures.viewer, entityState('@self', t), pose?.position ?? null);
	if (otherRef) placePlayerFigure(figures.other, entityState(otherRef, t), pose?.position ?? null);
	const visible = !!pose;
	frustum.visible = visible && !pose.firstPerson && !lookThrough;
	cameraDot.visible = frustum.visible;
	if (pose) {
		frustum.position.set(pose.position.x, pose.position.y, pose.position.z);
		cameraDot.position.copy(frustum.position);
		orient(frustum, pose.rotation.yaw, pose.rotation.pitch);
		applyCameraPose(pipCamera, pose.position, pose.rotation, pose.fov ?? 70);
	}
	$('#time-label').textContent = `${clock(t)} / ${clock(previewLength())}`;
	$('#scrub').setAttribute('aria-valuetext', `${phpRound(t, 1)} of ${phpRound(previewLength(), 1)} seconds`);
	const scrub = $('#scrub');
	scrub.max = String(previewLength());
	scrub.value = String(t);
	const status = !pose ? '' : pose.firstPerson ? 'first person (view given back)' : `camera ${fmtVec(pose.position)} · yaw ${phpRound(CameraMath.wrapDegrees(pose.rotation.yaw), 1)} pitch ${phpRound(pose.rotation.pitch, 1)}`;
	$('#hint').textContent = status;
	viewport.invalidate();
}

const fmtVec = (v) => `${phpRound(v.x, 1)}, ${phpRound(v.y, 1)}, ${phpRound(v.z, 1)}`;

function updateTimeline() {
	const ticks = $('#ticks');
	ticks.innerHTML = '';
	if (sim?.finishedAt != null) {
		const left = (sim.finishedAt / previewLength()) * 100;
		ticks.append(el('div', { class: 'finish', style: { left: `${left}%` }, title: 'The model finishes here' }));
	}
	const spec = findModel(state.type);
	const stats = [spec.className];
	if (model) {
		stats.push(model.duration !== null ? `stops after ${phpRound(model.duration, 2)} s` : model.type === 'attach' ? 'client-side, until stopped' : 'runs until stopped');
		if (!model.clientSide) stats.push(`${sim.sends.length} ${sim.sends.length === 1 ? 'shot' : 'shots'} sent${model.interval > 1 ? ` (every ${model.interval} ticks)` : ''}`);
	}
	$('#model-stats').textContent = stats.join(' · ');
}

function onFrame(dt) {
	if (!playing || !sim) return;
	const speed = Number($('#speed').value);
	time += dt * speed;
	if (time >= previewLength()) {
		if ($('#repeat').checked) time = 0;
		else { time = previewLength(); setPlaying(false); }
	}
	renderPose();
}

function setPlaying(on) {
	playing = on;
	const button = $('#btn-play');
	button.textContent = on ? '⏸ Pause' : '▶ Play';
	button.setAttribute('aria-label', on ? 'Pause (Space)' : 'Play (Space)');
}

function frame() {
	const points = [entityState('@self', 0).feet];
	const length = previewLength();
	for (let t = 0; t <= length; t += 0.5) {
		if (sim && model) {
			const pose = poseAt(sim, model, t);
			if (!pose.firstPerson) points.push(pose.position);
		}
		points.push(entityState('@self', t).feet);
		if (otherRef) points.push(entityState(otherRef, t).feet);
	}
	const min = { x: Infinity, y: Infinity, z: Infinity };
	const max = { x: -Infinity, y: -Infinity, z: -Infinity };
	for (const p of points) {
		for (const axis of ['x', 'y', 'z']) { min[axis] = Math.min(min[axis], p[axis]); max[axis] = Math.max(max[axis], p[axis]); }
	}
	frameBox(viewport, min, max);
}

// ---------------------------------------------------------------------------------------------------------------
// Panels

function renderModelList() {
	const list = $('#model-list');
	list.innerHTML = '';
	for (const spec of MODELS) {
		const selected = spec.type === state.type;
		list.append(el('li', {}, el('button', {
			class: `item${selected ? ' selected' : ''}`, type: 'button', 'aria-current': selected ? 'true' : null,
			onclick: () => selectModel(spec.type),
		},
		el('span', { class: 'model-name' }, el('span', { class: 'mono' }, spec.type), el('span', { class: 'meta' }, spec.className)),
		el('span', { class: 'model-desc' }, spec.description))));
	}
}

function selectModel(type) {
	state.type = findModel(type)?.type ?? 'orbit';
	persist();
	renderModelList();
	renderForm();
	$('.panel-right .panel-body').scrollTop = 0;
	rebuild();
	frame();
	setPlaying(true);
}

function renderForm() {
	const spec = findModel(state.type);
	const values = params();
	$('#model-title').textContent = spec.type;
	$('#model-class').textContent = spec.aliases.length ? `aka ${spec.aliases.join(', ')}` : '';
	$('#model-description').textContent = `${spec.description}.`;
	const onChange = (_, key) => {
		// a checkbox set back to its default is the same as not set
		const field = [...spec.params, ...spec.commonParams].find((f) => f.key === key);
		if (field && typeof field.default === 'boolean' && values[key] === field.default) delete values[key];
		persist();
		output.refresh();
		renderNotes();
		rebuild({ keepTime: true });
	};
	const paramsEl = $('#params');
	paramsEl.innerHTML = '';
	buildForm(paramsEl, spec.params.map(fieldSpec), values, onChange);
	const commonEl = $('#common-params');
	commonEl.innerHTML = '';
	buildForm(commonEl, spec.commonParams.map(fieldSpec), values, onChange);
	$('#common-box').open = spec.commonParams.some((f) => values[f.key] != null);
	renderNotes();
	output.refresh();
}

function fieldSpec(param) {
	return { ...param, label: param.key, optional: param.optional ?? (param.default === null && !param.required) };
}

function renderNotes() {
	const spec = findModel(state.type);
	const p = cleanParams(params());
	const notes = [];
	if (spec.intrinsicDuration && p.duration == null) notes.push(`Stops by itself after ${spec.intrinsicDuration} s unless you set "duration".`);
	if ((spec.type === 'orbit' || spec.type === 'spiral') && p.revolutions != null && p.duration != null) notes.push('"duration" is applied after "revolutions" and wins.');
	if (spec.type === 'attach') {
		// presetCamera() lists what the Bedrock documentation leaves open for this preset
		const preset = resolvePreset(typeof p.attach_preset === 'string' ? p.attach_preset : 'minecraft:third_person', customPresets());
		const viewer = entityState('@self', 0);
		const open = presetCamera(preset, viewer, { entityOffset: p.entity_offset }).notes;
		notes.push(`The client places this camera from the ${preset.base.replace('minecraft:', '')} preset around the entity, turned by your look input${p.lock_on === true ? ' and kept on the entity (lock_on)' : ''}. Blocks do not push it closer in this flat preview.${open.map((n) => ` ${n.charAt(0).toUpperCase()}${n.slice(1)}.`).join('')}`);
	}
	if (spec.type === 'path') {
		let mode = PlaybackMode.SMOOTH;
		try { mode = PlaybackMode.fromString(p.mode ?? 'smooth'); } catch { /* reported by the preview */ }
		if (mode === PlaybackMode.KEYFRAME) notes.push('Keyframe mode: one eased move per keyframe, sent when the camera leaves the previous one, so the camera goes in straight lines.');
		if (mode === PlaybackMode.SPLINE) notes.push('Spline mode: the client plays the spline in the path\'s own duration whatever "speed" is (the plugin still stops after duration / speed) and uses only the first keyframe\'s FOV. Not documented, assumed: a Catmull-Rom curve and rotations blended as sent.');
	}
	if (spec.type === 'target' && p.position == null) notes.push('Without "position" the camera stays where your eyes were when the model started.');
	const box = $('#model-notes');
	box.innerHTML = '';
	if (notes.length) box.append(el('ul', { class: 'model-notes muted' }, notes.map((n) => el('li', {}, n))));
}

const output = outputPanel($('#output'), [
	{ id: 'php', label: 'PHP', lang: 'php', get: () => modelToPhp(state.type, params()), note: () => el('span', {}, 'Fluent API. ', el('code', {}, '$player'), ' is the player who watches.') },
	{ id: 'factory', label: 'PHP (factory)', lang: 'php', get: () => modelToFactoryPhp(state.type, params()), note: () => 'Same parameters as commands and cutscene files.' },
	{
		id: 'command', label: 'Command', lang: 'command', get: () => modelToCommand(state.type, params()).command,
		note: () => {
			const { warnings } = modelToCommand(state.type, params());
			return el('div', {}, 'Add for=<player> (or for=@a) to show it to someone else. Stop it with /cinematic stop.',
				warnings.length ? el('ul', { class: 'warn-text' }, warnings.map((w) => el('li', {}, w))) : null);
		},
	},
	{
		id: 'cutscene', label: 'Cutscene event', lang: 'json',
		get: () => JSON.stringify({ time: 0, type: 'model', model: state.type, params: cleanParams(params()) }, null, 4),
		note: () => {
			const text = 'Add this object to the "events" list of a cutscene file, or build the whole cutscene in the Cutscene Builder.';
			const event = { type: 'model', data: { model: state.type, params: cleanParams(params()) } };
			const seconds = Cutscene.eventDuration(event, resolvePath);
			if (seconds > 0) return el('div', {}, text, ` The cutscene counts it as ${phpRound(seconds, 2)} s.`);
			const why = state.type === 'path' ? 'the path is not in your library or loops' : 'it follows a player or has no fixed length';
			return el('div', {}, text, el('ul', { class: 'warn-text' }, el('li', {},
				`The cutscene counts this event as 0 s (${why}): set "duration" so the cutscene lasts until the shot ends.`)));
		},
	},
], { title: 'Model output' });

// ---------------------------------------------------------------------------------------------------------------
// Preview world settings

function renderWorldSettings() {
	const box = $('#world-settings');
	box.innerHTML = '';
	const field = createField({
		key: 'origin', type: 'vector', label: 'Players stand at', optional: true,
		help: 'Feet position of the simulated players. Empty = near the first coordinates you entered, else 0, 64, 0.',
	}, state.origin, (v) => { state.origin = v; persist(); rebuild({ keepTime: true }); frame(); });
	box.append(field.element, el('p', { class: 'muted small' },
		'Entity references are simulated: "@self" is you (blue), any other reference is a second player (orange). Both walk at about walking speed.'));
}

$('#motion').value = state.motion;
$('#motion').addEventListener('change', (e) => {
	state.motion = e.target.value;
	persist();
	rebuild({ keepTime: true });
});

// ---------------------------------------------------------------------------------------------------------------
// Toolbar, timeline, keyboard

$('#btn-play').addEventListener('click', () => {
	if (!playing && time >= previewLength()) time = 0;
	setPlaying(!playing);
});
$('#btn-start').addEventListener('click', () => { time = 0; renderPose(); });
$('#scrub').addEventListener('input', (e) => { time = Number(e.target.value); setPlaying(false); renderPose(); });
$('#btn-frame').addEventListener('click', frame);

function setLook(on) {
	lookThrough = on;
	$('#btn-look').setAttribute('aria-pressed', String(on));
	$('#btn-look').classList.toggle('active', on);
	viewport.setViewCamera(on ? pipCamera : null);
	updatePip();
	renderPose();
}
/** The camera inset shows only when there is a camera to show. */
function updatePip() {
	const show = pipOn && !lookThrough && sim !== null;
	viewport.setPip(show);
	pipEl.hidden = !show;
}
function setPip(on) {
	pipOn = on;
	$('#btn-pip').setAttribute('aria-pressed', String(on));
	$('#btn-pip').classList.toggle('active', on);
	updatePip();
	renderPose();
}
$('#btn-look').addEventListener('click', () => setLook(!lookThrough));
$('#btn-pip').addEventListener('click', () => setPip(!pipOn));
$('#btn-pip').classList.add('active');

$('#btn-reset').addEventListener('click', () => {
	state.params[state.type] = exampleParams(state.type);
	persist();
	renderForm();
	rebuild();
	toast(`Parameters of "${state.type}" reset`);
});

$('#btn-save').addEventListener('click', async () => {
	const suggestion = `${state.type}_${library.list('models').length + 1}`;
	const name = await promptDialog('Save to library', 'Name', suggestion, {
		confirmLabel: 'Save', help: 'Saved in this browser only. Existing items with the same name are replaced.',
	});
	if (!name) return;
	library.save('models', name, { type: state.type, params: cleanParams(params()) });
	toast(`Saved "${name}" to your library`, 'success');
});

$('#btn-library').addEventListener('click', () => {
	libraryDialog('models', 'Saved models', (data) => loadModel(data));
});

function loadModel(data) {
	const spec = findModel(data?.type);
	if (!spec) return toast('This is not a saved camera model', 'error');
	state.type = spec.type;
	state.params[spec.type] = data.params && typeof data.params === 'object' && !Array.isArray(data.params) ? { ...data.params } : {};
	persist();
	renderModelList();
	renderForm();
	rebuild();
	frame();
	setPlaying(true);
}

$('#btn-share').addEventListener('click', async () => {
	const url = await makeShareUrl('model', { type: state.type, params: cleanParams(params()) });
	shareDialog(url, 'Anyone with this link opens this model and its parameters here. Nothing is uploaded: everything is stored inside the link.');
});

window.addEventListener('keydown', (e) => {
	const target = e.target;
	if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
	if (e.ctrlKey || e.metaKey || e.altKey) return;
	switch (e.key) {
		case ' ': e.preventDefault(); $('#btn-play').click(); break;
		case 'Home': time = 0; renderPose(); break;
		case 'f': case 'F': frame(); break;
		case 'v': case 'V': setLook(!lookThrough); break;
		case 'p': case 'P': setPip(!pipOn); break;
		default: return;
	}
});

// ---------------------------------------------------------------------------------------------------------------
// Start: share link, ?type=, or the last state

async function boot() {
	const shared = readHashParam('model');
	if (shared) {
		try {
			const data = await decodeShare(shared);
			history.replaceState(null, '', location.pathname);
			loadModel(data);
			toast('Loaded the shared model');
			return;
		} catch {
			toast('This share link is broken', 'error');
		}
	}
	const fromQuery = new URLSearchParams(location.search).get('type');
	if (fromQuery && findModel(fromQuery)) state.type = findModel(fromQuery).type;
	renderModelList();
	renderWorldSettings();
	renderForm();
	rebuild();
	frame();
	setPlaying(true);
}
renderWorldSettings();
boot();
