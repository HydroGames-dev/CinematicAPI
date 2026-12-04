/**
 * Path Editor: a 3D keyframe editor for CinematicAPI camera paths.
 *
 * The path is a CameraPath from cinematic.js (a port of the PHP class), so timing, sampling and JSON output are
 * exactly what the plugin does. Everything else here is UI: the three.js scene, the keyframe list, the inspector,
 * tools, undo/redo, drafts, share links and exports.
 */
import {
	initPage, el, $, toast, copyText, downloadText, pickFile, onFileDrop, store, library, makeShareUrl, readHashParam,
	decodeShare, outputPanel, modal, confirmDialog, libraryDialog, fmt, debounce, cssVar,
} from '../ui.js';
import {
	CameraPath, Keyframe, Interpolation, CameraMath, GENERATORS, PathPlaybackPreview, PlaybackMode, isValidName, vec, vecAdd, vecSub, phpRound, Json,
} from '../cinematic.js';
import { pathToPhp, pathCommands, generatorCommand } from '../codegen.js';
import { createField, buildForm } from '../fields.js';
import {
	THREE, createViewport, createGround, helperLayer, textSprite, cameraFrustum, orient, applyCameraPose, polyline,
	blockBox, pointerNdc, intersectPlaneY, frameBox, paletteColor, LAYER_HELPERS,
} from '../scene.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';

initPage('editor');

// ---------------------------------------------------------------------------------------------------------------
// State

/** @type {CameraPath} */
let path = demoPath();
/**
 * Reference markers (editor only, never part of the path JSON): {label, from: [x,y,z], to: [x,y,z]|null}.
 * The demo path circles an example build, so the camera preview shows what the camera frames.
 */
let refs = [{ label: 'Example build', from: [-4, 64, -4], to: [3, 69, 3] }];
let selected = -1;
let time = 0;
let playing = false;
let addMode = false;
let gizmoOnLookAt = false;
const view = { frustums: true, labels: true, lookLines: true, groundY: 64, snap: false };
/** Playback mode the preview shows (PlaybackMode): editor only, not part of the path JSON. */
let previewMode = PlaybackMode.values.includes(store.get('editor.previewMode')) ? store.get('editor.previewMode') : PlaybackMode.SMOOTH;
/** @type {PathPlaybackPreview|null} the path played in previewMode, rebuilt after every change */
let playback = null;

/** The path as the plugin plays it in the preview mode (what the playhead, the camera preview and the curve show). */
function playbackPreview() {
	if (playback === null || playback.path !== path || playback.mode !== previewMode) playback = new PathPlaybackPreview(path, previewMode);
	return playback;
}

function demoPath() {
	const center = vec(0, 64, 0);
	return CameraPath.create('my_path')
		.lookingAt(vec(-14, 72, 14), center, 2, 'linear')
		.lookingAt(vec(0, 74, 18), center, 3, 'in_out_sine')
		.lookingAt(vec(14, 70, 10), center, 3, 'in_out_sine', 1)
		.lookingAt(vec(10, 67, -6), vec(0, 65, 0), 3, 'out_quad');
}

// ---------------------------------------------------------------------------------------------------------------
// Undo / redo: snapshots with full precision (the JSON format rounds positions)

const undoStack = { stack: [], index: -1 };

function snapshot() {
	return JSON.stringify({
		path: {
			name: path.name, interpolation: path.interpolation, loop: path.loop, world: path.world, preset: path.preset,
			author: path.author, description: path.description,
			keyframes: path.keyframes.map((k) => ({ position: k.position, yaw: k.yaw, pitch: k.pitch, lookAt: k.lookAt, duration: k.duration, hold: k.hold, ease: k.ease, fov: k.fov, label: k.label })),
		},
		refs,
		selected,
	});
}

function restore(json) {
	const state = JSON.parse(json);
	const p = new CameraPath(state.path.name);
	Object.assign(p, { interpolation: state.path.interpolation, loop: state.path.loop, world: state.path.world, preset: state.path.preset, author: state.path.author, description: state.path.description });
	p.keyframes = state.path.keyframes.map((k) => new Keyframe(k.position, k));
	path = p;
	refs = state.refs ?? [];
	selected = Math.min(state.selected ?? -1, path.keyframes.length - 1);
}

/** Records the current state as a new history entry (if it changed). */
function commit() {
	const state = snapshot();
	if (undoStack.stack[undoStack.index] === state) return;
	undoStack.stack.splice(undoStack.index + 1);
	undoStack.stack.push(state);
	if (undoStack.stack.length > 200) undoStack.stack.shift();
	undoStack.index = undoStack.stack.length - 1;
	updateUndoButtons();
	saveDraft();
}
const commitSoon = debounce(commit, 450);

function undo() {
	commit();
	if (undoStack.index <= 0) return;
	undoStack.index--;
	restore(undoStack.stack[undoStack.index]);
	refreshAll();
	updateUndoButtons();
	saveDraft();
}

function redo() {
	if (undoStack.index >= undoStack.stack.length - 1) return;
	undoStack.index++;
	restore(undoStack.stack[undoStack.index]);
	refreshAll();
	updateUndoButtons();
	saveDraft();
}

function updateUndoButtons() {
	$('#btn-undo').disabled = undoStack.index <= 0;
	$('#btn-redo').disabled = undoStack.index >= undoStack.stack.length - 1;
}

const saveDraft = debounce(() => {
	store.set('editor.draft', { path: path.toArray(), refs, view: { groundY: view.groundY } });
}, 400);

// ---------------------------------------------------------------------------------------------------------------
// 3D scene

const viewportEl = $('#viewport');
const pipEl = $('#pip');
const viewport = createViewport(viewportEl, {
	pip: { element: pipEl },
	onFrame,
	label: '3D view of the path. Drag to orbit, right-drag to pan, scroll to zoom. Click a keyframe to select it.',
});
const { scene, camera, controls, pipCamera, renderer } = viewport;
viewport.setPip(true);

const groups = {
	ground: null,
	curve: new THREE.Group(),
	markers: new THREE.Group(),
	refs: new THREE.Group(),
};
scene.add(groups.curve, groups.markers, groups.refs);

// the playhead: where the path camera is at the current time
const playhead = new THREE.Group();
const playheadFrustum = cameraFrustum(0xffcc33, 2.4, 70);
const playheadBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.7), new THREE.MeshStandardMaterial({ color: 0xffcc33, emissive: 0x553300 }));
playhead.add(playheadFrustum, playheadBody);
helperLayer(playhead);
scene.add(playhead);

// hover ghost for "add on click"
const ghost = new THREE.Group();
const ghostBall = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0x5ec8f2, transparent: true, opacity: 0.6 }));
const ghostLine = polyline([vec(0, 0, 0), vec(0, -1, 0)], new THREE.LineDashedMaterial({ color: 0x5ec8f2, dashSize: 0.4, gapSize: 0.3 }));
ghost.add(ghostBall, ghostLine);
ghost.visible = false;
helperLayer(ghost);
scene.add(ghost);

// gizmo: attached to a proxy object, never to a marker (markers are rebuilt on every change)
const gizmoProxy = new THREE.Object3D();
scene.add(gizmoProxy);
const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setSize(0.8);
gizmo.getRaycaster().layers.enableAll();
const gizmoHelper = gizmo.getHelper();
helperLayer(gizmoHelper);
scene.add(gizmoHelper);
gizmo.addEventListener('dragging-changed', (e) => {
	controls.enabled = !e.value;
	if (!e.value) commit();
});
gizmo.addEventListener('change', () => viewport.invalidate());
gizmo.addEventListener('objectChange', () => {
	const keyframe = path.keyframes[selected];
	if (!keyframe) return;
	const p = vec(gizmoProxy.position.x, gizmoProxy.position.y, gizmoProxy.position.z);
	if (gizmoOnLookAt && keyframe.lookAt) keyframe.lookAt = p;
	else keyframe.position = p;
	refreshScene();
	refreshList();
	inspector.sync();
	refreshOutputSoon();
	refreshStats();
});

function disposeGroup(group) {
	for (const child of [...group.children]) {
		child.traverse((o) => {
			o.userData.dispose?.();
			o.geometry?.dispose();
			if (o.material && !o.userData.dispose) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
		});
		group.remove(child);
	}
}

function color(name, fallback) {
	try { return new THREE.Color(cssVar(name) || fallback); } catch { return new THREE.Color(fallback); }
}

/** Ground grid around the path, rebuilt when the path moves far or the theme changes. */
let groundKey = '';
function refreshGround(force = false) {
	const bounds = path.getBounds() ?? { min: vec(-8, 64, -8), max: vec(8, 64, 8), center: vec(0, 64, 0) };
	const refBoxes = refs.map(refBounds);
	for (const b of refBoxes) {
		bounds.min = vec(Math.min(bounds.min.x, b.min.x), 0, Math.min(bounds.min.z, b.min.z));
		bounds.max = vec(Math.max(bounds.max.x, b.max.x), 0, Math.max(bounds.max.z, b.max.z));
	}
	const cx = Math.round((bounds.min.x + bounds.max.x) / 2 / 16) * 16;
	const cz = Math.round((bounds.min.z + bounds.max.z) / 2 / 16) * 16;
	const extent = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
	const size = Math.min(512, Math.max(64, Math.ceil((extent + 48) / 16) * 16));
	const key = `${cx}:${cz}:${size}:${view.groundY}`;
	if (!force && key === groundKey) return;
	groundKey = key;
	if (groups.ground) {
		disposeGroup(groups.ground);
		scene.remove(groups.ground);
	}
	groups.ground = createGround({ cx, cz, y: view.groundY, size });
	scene.add(groups.ground);
}

function refBounds(ref) {
	const a = Json.toVector3(ref.from);
	const b = ref.to ? Json.toVector3(ref.to) : a;
	return {
		min: vec(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
		max: vec(Math.max(a.x, b.x) + 1, Math.max(a.y, b.y) + 1, Math.max(a.z, b.z) + 1),
	};
}

/** Rebuilds the curve, keyframe markers and reference markers. */
function refreshScene() {
	disposeGroup(groups.curve);
	disposeGroup(groups.markers);
	disposeGroup(groups.refs);
	const accent = color('--accent', '#f5b942');
	const accent2 = color('--accent-2', '#5ec8f2');

	// curve (where the camera goes in the preview mode): solid where visible, faint where hidden behind things
	playback = null;
	const points = path.keyframes.length ? playbackPreview().curvePoints(24) : [];
	if (points.length > 1) {
		groups.curve.add(polyline(points, new THREE.LineBasicMaterial({ color: accent })));
		const hidden = polyline(points, new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.22, depthTest: false }));
		hidden.renderOrder = 1;
		groups.curve.add(hidden);
	}

	path.keyframes.forEach((keyframe, index) => {
		const isSelected = index === selected;
		const tint = isSelected ? accent : index === 0 ? new THREE.Color('#4ad991') : accent2;
		const marker = new THREE.Group();
		marker.position.set(keyframe.position.x, keyframe.position.y, keyframe.position.z);

		const ball = new THREE.Mesh(new THREE.SphereGeometry(isSelected ? 0.42 : 0.32, 18, 14), new THREE.MeshStandardMaterial({ color: tint, emissive: tint.clone().multiplyScalar(0.35) }));
		ball.userData.keyframe = index;
		marker.add(ball);

		if (view.frustums) {
			const frustum = cameraFrustum(tint, isSelected ? 2 : 1.5, previewFov(keyframe.fov));
			const rotation = keyframe.getRotation();
			orient(frustum, rotation.yaw, rotation.pitch);
			marker.add(frustum);
		}
		if (view.labels) {
			const text = keyframe.label ? `${index + 1} · ${keyframe.label}` : String(index + 1);
			const label = textSprite(text, { color: isSelected ? '#1b1405' : '#ffffff', background: isSelected ? '#f5b942' : 'rgba(10,14,22,0.75)', size: 0.55 });
			label.position.set(0, 1.0, 0);
			marker.add(label);
		}
		if (keyframe.lookAt && view.lookLines) {
			const target = vecSub(keyframe.lookAt, keyframe.position);
			const line = polyline([vec(0, 0, 0), target], new THREE.LineDashedMaterial({ color: tint, dashSize: 0.5, gapSize: 0.35, transparent: true, opacity: 0.8 }));
			marker.add(line);
			const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(isSelected ? 0.35 : 0.25), new THREE.MeshBasicMaterial({ color: tint, wireframe: true }));
			diamond.position.set(target.x, target.y, target.z);
			diamond.userData.lookAtOf = index;
			marker.add(diamond);
		}
		groups.markers.add(marker);
	});
	helperLayer(groups.markers);
	helperLayer(groups.curve);

	refs.forEach((ref, index) => {
		const b = refBounds(ref);
		const c = paletteColor(index + 3);
		const size = vec(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
		const box = blockBox(b.min, size, c, ref.to ? 0.25 : 0.55);
		groups.refs.add(box);
		if (ref.label) {
			const label = textSprite(ref.label, { color: '#ffffff', size: 0.6 });
			label.position.set((b.min.x + b.max.x) / 2, b.max.y + 0.7, (b.min.z + b.max.z) / 2);
			groups.refs.add(label);
		}
	});

	updateGizmo();
	refreshGround();
	updatePlayhead();
	viewport.invalidate();
}

function updateGizmo() {
	const keyframe = path.keyframes[selected];
	$('#gizmo-target').hidden = !keyframe?.lookAt;
	if (!keyframe || (lookThrough && !playing)) {
		if (gizmo.object) gizmo.detach();
		return;
	}
	if (gizmoOnLookAt && !keyframe.lookAt) gizmoOnLookAt = false;
	$('#gizmo-target').setAttribute('aria-pressed', String(gizmoOnLookAt));
	const p = gizmoOnLookAt ? keyframe.lookAt : keyframe.position;
	if (!gizmo.dragging) gizmoProxy.position.set(p.x, p.y, p.z);
	if (gizmo.object !== gizmoProxy) gizmo.attach(gizmoProxy);
	gizmo.setTranslationSnap(view.snap ? 0.5 : null);
}

/** Moves the playhead camera and the preview camera to the sample at the current time. */
function updatePlayhead() {
	updatePipVisibility();
	if (path.keyframes.length === 0) {
		playhead.visible = false;
		// nothing left to look through (e.g. the last keyframe was deleted while looking through)
		if (lookThrough) setLookThrough(false);
		viewport.invalidate();
		return;
	}
	const sample = playbackPreview().poseAt(time);
	playhead.visible = !lookThrough;
	playhead.position.set(sample.position.x, sample.position.y, sample.position.z);
	orient(playhead, sample.rotation.yaw, sample.rotation.pitch);
	applyCameraPose(pipCamera, sample.position, sample.rotation, previewFov(sample.fov));
	viewport.invalidate();
}

/** FOV for the 3D preview: the default when unset, kept in the range the game accepts (1-179). */
function previewFov(fov) {
	return Math.min(179, Math.max(1, fov ?? CameraPath.DEFAULT_FOV));
}

window.addEventListener('themechange', () => { refreshGround(true); refreshScene(); });

// ---------------------------------------------------------------------------------------------------------------
// Pointer: select markers, add keyframes on click, hover ghost

const raycaster = new THREE.Raycaster();
raycaster.layers.enableAll();
let pointerDown = null;

renderer.domElement.addEventListener('pointerdown', (e) => {
	pointerDown = { x: e.clientX, y: e.clientY, t: performance.now(), onGizmo: gizmo.axis !== null || gizmo.dragging };
});

renderer.domElement.addEventListener('pointerup', (e) => {
	if (!pointerDown || e.button !== 0) return;
	const moved = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y);
	const quick = performance.now() - pointerDown.t < 500;
	const onGizmo = pointerDown.onGizmo;
	pointerDown = null;
	if (moved > 5 || !quick || onGizmo || lookThrough) return;

	raycaster.setFromCamera(pointerNdc(e, renderer.domElement), camera);
	const hits = raycaster.intersectObjects(groups.markers.children, true);
	const hit = hits.find((h) => h.object.userData.keyframe !== undefined || h.object.userData.lookAtOf !== undefined);
	if (hit) {
		const index = hit.object.userData.keyframe ?? hit.object.userData.lookAtOf;
		gizmoOnLookAt = hit.object.userData.lookAtOf !== undefined;
		select(index);
		return;
	}
	if (addMode) {
		const point = intersectPlaneY(e, renderer.domElement, camera, placeY());
		if (point) addKeyframeAt(vec(round2(point.x), round2(point.y), round2(point.z)));
		return;
	}
	select(-1);
});

renderer.domElement.addEventListener('pointermove', (e) => {
	if (!addMode || gizmo.dragging || lookThrough) {
		if (ghost.visible) { ghost.visible = false; viewport.invalidate(); }
		return;
	}
	const point = intersectPlaneY(e, renderer.domElement, camera, placeY());
	ghost.visible = !!point;
	if (point) {
		ghost.position.copy(point);
		ghostLine.userData.update([vec(0, 0, 0), vec(0, view.groundY - point.y, 0)]);
	}
	viewport.invalidate();
});
renderer.domElement.addEventListener('pointerleave', () => { ghost.visible = false; viewport.invalidate(); });

const round2 = (v) => Math.round(v * 2) / 2;
const placeY = () => {
	const y = Number($('#place-y').value);
	return Number.isFinite(y) ? y : view.groundY + 6;
};

// ---------------------------------------------------------------------------------------------------------------
// Editing operations

/** Rotation for a new keyframe: towards the orbit target, or along the direction of travel. */
function defaultRotation(position) {
	const target = controls.target;
	const toTarget = vec(target.x - position.x, target.y - position.y, target.z - position.z);
	if (Math.hypot(toTarget.x, toTarget.y, toTarget.z) > 2) return CameraMath.lookAt(position, vec(target.x, target.y, target.z));
	const previous = path.keyframes[selected >= 0 ? selected : path.keyframes.length - 1];
	if (previous) return { yaw: CameraMath.lookAt(previous.position, position).yaw, pitch: 10 };
	return { yaw: 0, pitch: 10 };
}

function insertIndex() {
	return selected >= 0 ? selected + 1 : path.keyframes.length;
}

function addKeyframeAt(position, rotation = defaultRotation(position)) {
	const previous = path.keyframes[selected >= 0 ? selected : path.keyframes.length - 1];
	// a comfortable default speed of about 5 blocks/s, between 1 and 6 seconds
	const distance = previous ? Math.hypot(position.x - previous.position.x, position.y - previous.position.y, position.z - previous.position.z) : 10;
	const duration = Math.round(Math.min(6, Math.max(1, distance / 5)) * 2) / 2;
	const keyframe = new Keyframe(position, { duration, ease: previous?.ease ?? 'linear' });
	keyframe.setRotation(phpRound(CameraMath.wrapDegrees(rotation.yaw), 3), phpRound(rotation.pitch, 3));
	const index = insertIndex();
	path.insert(index, keyframe);
	selected = index;
	changed();
	toast(`Keyframe ${index + 1} added`);
}

/** Pose of the editor (orbit) camera in Minecraft terms. */
function viewCameraPose() {
	const direction = new THREE.Vector3();
	camera.getWorldDirection(direction);
	const position = vec(phpRound(camera.position.x, 2), phpRound(camera.position.y, 2), phpRound(camera.position.z, 2));
	const rotation = CameraMath.lookAt(vec(0, 0, 0), vec(direction.x, direction.y, direction.z));
	return { position, rotation };
}

function addAtView() {
	const { position, rotation } = viewCameraPose();
	addKeyframeAt(position, rotation);
}

function duplicateSelected() {
	const keyframe = path.keyframes[selected];
	if (!keyframe) return;
	const copy = keyframe.copy();
	copy.position = vecAdd(copy.position, vec(1, 0, 0));
	path.insert(selected + 1, copy);
	selected++;
	changed();
}

function deleteSelected() {
	if (!path.keyframes[selected]) return;
	path.remove(selected);
	selected = Math.min(selected, path.keyframes.length - 1);
	changed();
}

function moveSelected(direction) {
	const to = selected + direction;
	if (selected < 0 || to < 0 || to >= path.keyframes.length) return;
	path.move(selected, to);
	selected = to;
	changed();
}

function select(index) {
	selected = index;
	if (index >= 0 && !playing) {
		// put the playhead on the keyframe (arrival time)
		time = path.getKeyframeTimes()[index] ?? 0;
	}
	refreshScene();
	refreshList();
	inspector.render();
	refreshTimeline();
	if (index >= 0) $(`#kf-list [data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' });
}

/** Call after any change of the path: refreshes everything and records history. */
function changed({ immediate = true } = {}) {
	time = Math.min(time, path.getDuration());
	refreshScene();
	refreshList();
	inspector.render();
	refreshSettings();
	refreshTimeline();
	refreshOutput();
	refreshStats();
	if (immediate) commit(); else commitSoon();
}

function refreshAll() {
	refreshScene();
	refreshList();
	inspector.render();
	refreshSettings();
	refreshRefs();
	refreshTimeline();
	refreshOutput();
	refreshStats();
}

function loadPath(newPath, { newRefs = refs, frame = true, message = null } = {}) {
	stop();
	path = newPath;
	refs = newRefs;
	selected = path.keyframes.length ? 0 : -1;
	time = 0;
	refreshAll();
	commit();
	if (frame) frameAll();
	fitPlaceY();
	if (message) toast(message, 'success');
}

/** "Add on click" places keyframes at the height of the loaded path (paths are often far above y=64). */
function fitPlaceY() {
	const bounds = path.getBounds(false);
	if (bounds) $('#place-y').value = String(Math.round(bounds.center.y * 2) / 2);
}

function frameAll() {
	const bounds = path.getBounds();
	if (!bounds) {
		frameBox(viewport, vec(-10, view.groundY, -10), vec(10, view.groundY + 10, 10));
		return;
	}
	frameBox(viewport, bounds.min, bounds.max);
}

// ---------------------------------------------------------------------------------------------------------------
// Keyframe list

const list = $('#kf-list');
let dragFrom = -1;

function refreshList() {
	// the list is rebuilt: keep the keyboard focus in it (on the selected keyframe) if it was there
	const hadFocus = list.contains(document.activeElement);
	list.innerHTML = '';
	if (path.keyframes.length === 0) {
		list.append(el('li', { class: 'empty-state' }, 'No keyframes yet. Turn on "Add on click" and click in the 3D view, or press C to add one at the view camera.'));
	}
	const times = path.getKeyframeTimes();
	path.keyframes.forEach((keyframe, index) => {
		const p = keyframe.position;
		const meta = index === 0 && !path.loop ? 'start' : `${fmt(keyframe.duration)}s${keyframe.hold > 0 ? ` +${fmt(keyframe.hold)}` : ''}`;
		const button = el('button', {
			class: `item${index === selected ? ' selected' : ''}`, type: 'button', 'aria-pressed': String(index === selected),
			title: `Arrives at ${fmt(times[index])}s · ${keyframe.ease}${keyframe.lookAt ? ' · look-at' : ''}`,
			onclick: () => select(index),
		},
		el('span', { class: 'idx' }, index + 1),
		el('span', { class: 'label' }, keyframe.label || `${fmt(p.x, 1)}, ${fmt(p.y, 1)}, ${fmt(p.z, 1)}`),
		keyframe.lookAt ? el('span', { class: 'meta', title: 'Looks at a point' }, '◎') : null,
		el('span', { class: 'meta' }, meta));
		const li = el('li', { draggable: 'true', dataset: { index } }, button);
		li.addEventListener('dragstart', (e) => { dragFrom = index; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(index)); });
		li.addEventListener('dragover', (e) => { if (dragFrom >= 0) { e.preventDefault(); li.classList.add('drop-target'); } });
		li.addEventListener('dragleave', () => li.classList.remove('drop-target'));
		li.addEventListener('drop', (e) => {
			e.preventDefault();
			li.classList.remove('drop-target');
			if (dragFrom >= 0 && dragFrom !== index) {
				path.move(dragFrom, index);
				selected = index;
				changed();
			}
			dragFrom = -1;
		});
		li.addEventListener('dragend', () => { dragFrom = -1; });
		list.append(li);
	});
	if (hadFocus) (list.querySelector('.item.selected') ?? list.querySelector('.item') ?? $('#kf-add')).focus();
	const has = selected >= 0;
	$('#kf-dup').disabled = !has;
	$('#kf-del').disabled = !has;
	$('#kf-up').disabled = !has || selected === 0;
	$('#kf-down').disabled = !has || selected === path.keyframes.length - 1;
}

$('#kf-add').addEventListener('click', addAtView);
$('#kf-dup').addEventListener('click', duplicateSelected);
$('#kf-del').addEventListener('click', deleteSelected);
$('#kf-up').addEventListener('click', () => moveSelected(-1));
$('#kf-down').addEventListener('click', () => moveSelected(1));

// ---------------------------------------------------------------------------------------------------------------
// Inspector

const inspector = (() => {
	const container = $('#inspector');
	let fields = {};
	let renderedFor = null;

	function render() {
		container.innerHTML = '';
		fields = {};
		const keyframe = path.keyframes[selected];
		renderedFor = keyframe ?? null;
		$('#inspector-sub').textContent = keyframe ? `#${selected + 1} of ${path.keyframes.length}` : '';
		if (!keyframe) {
			container.append(el('p', { class: 'muted small' }, path.keyframes.length ? 'Select a keyframe in the list or the 3D view to edit it.' : 'Add keyframes to start.'));
			return;
		}
		const first = selected === 0;
		const add = (key, spec, value, apply) => {
			const field = createField({ key, ...spec }, value, (v) => { apply(v); afterEdit(); });
			fields[key] = field;
			container.append(field.element);
			return field;
		};

		add('label', { type: 'string', label: 'Label', help: 'Optional name (shown in the editor and /cinematic path info)' }, keyframe.label, (v) => { keyframe.label = v ?? ''; });
		add('position', { type: 'vector', label: 'Camera position', required: true }, [r4(keyframe.position.x), r4(keyframe.position.y), r4(keyframe.position.z)], (v) => { if (v) keyframe.position = Json.toVector3(v); });

		const aimMode = createField({ key: 'aim', type: 'enum', label: 'Aim', options: ['rotation', 'lookAt'], help: 'Fixed yaw/pitch, or always look at a point' }, keyframe.lookAt ? 'lookAt' : 'rotation', (v) => {
			if (v === 'lookAt' && !keyframe.lookAt) {
				const d = CameraMath.direction(keyframe.yaw, keyframe.pitch);
				keyframe.lookAt = vec(r4(keyframe.position.x + d.x * 8), r4(keyframe.position.y + d.y * 8), r4(keyframe.position.z + d.z * 8));
			} else if (v === 'rotation' && keyframe.lookAt) {
				const r = keyframe.getRotation();
				keyframe.setRotation(phpRound(r.yaw, 3), phpRound(r.pitch, 3));
				keyframe.lookAt = null;
				gizmoOnLookAt = false;
			}
			afterEdit();
			render();
		});
		aimMode.element.querySelector('select').options[0].textContent = 'Yaw / pitch';
		aimMode.element.querySelector('select').options[1].textContent = 'Look at a point';
		container.append(aimMode.element);

		if (keyframe.lookAt) {
			add('lookAt', { type: 'vector', label: 'Look at', required: true, help: 'Drag the ◇ target in the 3D view (or press T to move it with the gizmo)' }, [r4(keyframe.lookAt.x), r4(keyframe.lookAt.y), r4(keyframe.lookAt.z)], (v) => { if (v) keyframe.lookAt = Json.toVector3(v); });
		} else {
			add('rotation', { type: 'rotation', label: 'Rotation', placeholders: ['yaw', 'pitch'], help: 'Yaw: 0 = south, 90 = west, 180 = north, 270 = east. Pitch: -90 up … 90 down.' }, [r3(keyframe.yaw), r3(keyframe.pitch)], (v) => { if (v) keyframe.setRotation(v[0], v[1]); });
		}

		add('duration', {
			type: 'float', label: 'Duration (s)', min: 0, step: 0.1,
			help: first ? (path.loop ? 'Travel time from the last keyframe back to this one (closing the loop).' : 'Not used: the path starts here. (Used for the closing segment when looping.)') : 'Travel time from the previous keyframe to this one.',
		}, r3(keyframe.duration), (v) => keyframe.setDuration(v ?? 0));
		add('hold', { type: 'float', label: 'Hold (s)', min: 0, step: 0.1, help: 'Time the camera stays here before moving on.' }, r3(keyframe.hold), (v) => keyframe.setHold(v ?? 0));
		add('ease', { type: 'ease', label: 'Ease', default: 'linear', help: first && !path.loop ? 'Only used when looping.' : 'Shapes the movement arriving at this keyframe.' }, keyframe.ease, (v) => { keyframe.ease = v ?? 'linear'; });
		add('fov', { type: 'float', label: 'Field of view', min: 1, max: 179, optional: true, placeholder: 'default (70)', help: 'Degrees, 1-179. Empty = unchanged. Interpolated between keyframes (70 where unset).' }, keyframe.fov, (v) => { keyframe.fov = v === null ? null : previewFov(v); });

		const actions = el('div', { class: 'row gap-sm inspector-actions' },
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Move this keyframe to where the 3D view camera is, looking the same way', onclick: () => {
				const pose = viewCameraPose();
				keyframe.position = pose.position;
				if (keyframe.lookAt) keyframe.lookAt = null;
				keyframe.setRotation(phpRound(CameraMath.wrapDegrees(pose.rotation.yaw), 3), phpRound(pose.rotation.pitch, 3));
				changed();
			} }, 'Set from view'),
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Look at the point the 3D view orbits around', onclick: () => {
				const t = controls.target;
				keyframe.lookAt = vec(r4(t.x), r4(t.y), r4(t.z));
				changed();
			} }, 'Aim at view target'),
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Move the 3D view to this camera', onclick: () => {
				const r = keyframe.getRotation();
				const d = CameraMath.direction(r.yaw, r.pitch);
				// orbit around a point a few blocks in front of the camera, so the view starts exactly at the keyframe
				controls.target.set(keyframe.position.x + d.x * 6, keyframe.position.y + d.y * 6, keyframe.position.z + d.z * 6);
				camera.position.set(keyframe.position.x, keyframe.position.y, keyframe.position.z);
				controls.update();
				viewport.invalidate();
			} }, 'View from here'));
		container.append(actions);
	}

	/**
	 * Updates field values without rebuilding the form: after the gizmo moved the keyframe, and when a field is
	 * left, so it shows the value actually stored (pitch clamped to ±90, durations ≥ 0, FOV 1-179...).
	 */
	function sync() {
		const keyframe = path.keyframes[selected];
		if (!keyframe || keyframe !== renderedFor) return;
		fields.position?.set([r4(keyframe.position.x), r4(keyframe.position.y), r4(keyframe.position.z)]);
		if (keyframe.lookAt) fields.lookAt?.set([r4(keyframe.lookAt.x), r4(keyframe.lookAt.y), r4(keyframe.lookAt.z)]);
		else fields.rotation?.set([r3(keyframe.yaw), r3(keyframe.pitch)]);
		fields.duration?.set(r3(keyframe.duration));
		fields.hold?.set(r3(keyframe.hold));
		fields.fov?.set(keyframe.fov);
	}
	container.addEventListener('change', (e) => { if (e.target.matches('input')) sync(); });

	function afterEdit() {
		time = Math.min(time, path.getDuration());
		refreshScene();
		refreshList();
		refreshTimeline();
		refreshOutputSoon();
		refreshStats();
		commitSoon();
	}

	return { render, sync };
})();

const r4 = (v) => phpRound(v, 4);
const r3 = (v) => phpRound(v, 3);

// ---------------------------------------------------------------------------------------------------------------
// Path settings

const settings = (() => {
	const container = $('#settings');
	let fields = {};
	const specs = [
		{ key: 'name', type: 'name', label: 'Name', required: true, help: 'Letters, digits, _ - . (max 64). Saved as <name>.json' },
		{ key: 'interpolation', type: 'enum', label: 'Interpolation', options: Interpolation.values },
		{ key: 'loop', type: 'bool', label: 'Loop (last keyframe flies back to the first)', default: false },
		{ key: 'preset', type: 'preset', label: 'Camera preset', default: CameraPath.DEFAULT_PRESET },
		{ key: 'world', type: 'string', label: 'World', optional: true, placeholder: 'any world', help: 'Optional folder name of the world the path belongs to' },
		{ key: 'author', type: 'string', label: 'Author', default: '' },
		{ key: 'description', type: 'text', label: 'Description', default: '' },
	];
	for (const spec of specs) {
		const field = createField(spec, path[spec.key], (v) => {
			switch (spec.key) {
				case 'name': path.name = v ?? ''; break;
				case 'interpolation': path.setInterpolation(v); break;
				case 'loop': path.setLoop(!!v); break;
				case 'preset': path.preset = v || CameraPath.DEFAULT_PRESET; break;
				case 'world': path.world = v || null; break;
				default: path[spec.key] = v ?? '';
			}
			validateName();
			const structural = spec.key === 'interpolation' || spec.key === 'loop';
			if (structural) changed(); else { refreshOutputSoon(); commitSoon(); }
		});
		fields[spec.key] = field;
		container.append(field.element);
	}
	const select = fields.interpolation.element.querySelector('select');
	for (const option of select.options) option.textContent = Interpolation.labels[option.value] ?? option.value;

	// how the playhead, the camera preview and the curve play the path: editor only, remembered in this browser
	const modeField = createField({
		key: 'previewMode', type: 'enum', options: PlaybackMode.values, label: 'Preview mode',
		help: 'Not saved in the path: shows how the plugin plays it in this playback mode, which you choose when playing it (Export → Commands).',
	}, previewMode, (v) => {
		previewMode = PlaybackMode.fromString(v);
		store.set('editor.previewMode', previewMode);
		refreshScene();
		refreshOutput();
	});
	const modeLabels = { smooth: 'Smooth (server, every tick)', keyframe: 'Keyframe (one ease per keyframe)', spline: 'Spline (client spline)' };
	for (const option of modeField.element.querySelector('select').options) option.textContent = modeLabels[option.value] ?? option.value;
	fields.loop.element.after(modeField.element);

	function validateName() {
		const input = fields.name.element.querySelector('input');
		const valid = isValidName(path.name);
		input.classList.toggle('invalid', !valid);
		input.setAttribute('aria-invalid', String(!valid));
	}

	return {
		refresh() {
			for (const spec of specs) fields[spec.key].set(spec.key === 'world' ? path.world : path[spec.key]);
			validateName();
		},
	};
})();
const refreshSettings = () => settings.refresh();

// ---------------------------------------------------------------------------------------------------------------
// Tools

(() => {
	const container = $('#tools');
	const numberInput = (value, label, attrs = {}) => el('input', { type: 'number', value, step: 'any', 'aria-label': label, ...attrs });

	const speedInput = numberInput(5, 'Blocks per second', { min: 0.1 });
	const totalInput = numberInput(10, 'Total seconds', { min: 0.1 });
	container.append(
		el('div', { class: 'tool-row' }, el('label', { class: 'tool-label' }, 'Constant speed'), speedInput, el('span', { class: 'muted small' }, 'blocks/s'),
			el('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
				const speed = Number(speedInput.value);
				if (!(speed > 0)) return toast('Enter a speed above 0', 'error');
				path.setSpeed(speed);
				changed();
			} }, 'Apply')),
		el('div', { class: 'tool-row' }, el('label', { class: 'tool-label' }, 'Total duration'), totalInput, el('span', { class: 'muted small' }, 's'),
			el('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
				const seconds = Number(totalInput.value);
				if (!(seconds > 0)) return toast('Enter a duration above 0', 'error');
				path.setTotalDuration(seconds);
				changed();
			} }, 'Apply')),
	);

	const translate = createField({ key: 'translate', type: 'vector', label: 'Move by (blocks)', placeholders: ['dx', 'dy', 'dz'] }, null);
	const centerOn = createField({ key: 'center', type: 'vector', label: 'Move centre to', help: 'Translates the path so the centre of its bounds lands on this point (e.g. your build).' }, null);
	container.append(translate.element, el('div', { class: 'row gap-sm tool-buttons' }, el('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
		const v = translate.get();
		if (!v) return toast('Enter an offset', 'error');
		path.translate(vec(v[0], v[1], v[2]));
		changed();
		frameAll();
	} }, 'Move path')));
	container.append(centerOn.element, el('div', { class: 'row gap-sm tool-buttons' }, el('button', { class: 'btn btn-sm', type: 'button', onclick: () => {
		const v = centerOn.get();
		const bounds = path.getBounds(false);
		if (!v || !bounds) return toast('Enter a point (and add keyframes first)', 'error');
		path.translate(vec(r4(v[0] - bounds.center.x), r4(v[1] - bounds.center.y), r4(v[2] - bounds.center.z)));
		changed();
		frameAll();
	} }, 'Centre path')));

	container.append(el('div', { class: 'row gap-sm tool-buttons' },
		el('button', { class: 'btn btn-sm', type: 'button', title: 'Same as CameraPath::reversed() and /cinematic path reverse', onclick: () => {
			if (path.keyframes.length < 2) return;
			const reversed = path.reversed();
			path.keyframes = reversed.keyframes;
			selected = selected >= 0 ? path.keyframes.length - 1 - selected : -1;
			changed();
		} }, 'Reverse'),
		el('button', { class: 'btn btn-sm', type: 'button', onclick: openGenerator }, 'Generate…'),
		el('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: async () => {
			if (path.keyframes.length && !(await confirmDialog('Remove all keyframes?', 'This keeps the path settings. You can undo it.', 'Remove all'))) return;
			path.keyframes = [];
			selected = -1;
			changed();
		} }, 'Clear keyframes')));
})();

/** Generators: same maths and parameters as PathGenerator / /cinematic path generate. */
function openGenerator() {
	const typeSelect = el('select', { id: 'gen-type' }, Object.entries(GENERATORS).map(([id, g]) => el('option', { value: id }, g.label)));
	const description = el('p', { class: 'muted small' });
	const form = el('div', { class: 'form-grid' });
	const command = el('pre', { class: 'code' });
	const modeSelect = el('select', { id: 'gen-mode' }, el('option', { value: 'replace' }, 'Replace the current keyframes'), el('option', { value: 'append' }, 'Append to the current keyframes'));
	let values = {};
	const target = controls.target;
	const here = [Math.round(target.x), Math.round(target.y), Math.round(target.z)];

	const params = () => GENERATORS[typeSelect.value].params;
	function fill(p) {
		const out = {};
		for (const spec of params()) {
			let value = p[spec.key] ?? spec.default ?? null;
			if (spec.type === 'vector' && value) value = Json.toVector3(value);
			out[spec.key] = value;
		}
		return out;
	}
	function updateCommand() {
		command.textContent = generatorCommand(typeSelect.value, isValidName(path.name) ? path.name : 'my_path', values, params());
	}
	function build() {
		form.innerHTML = '';
		const type = GENERATORS[typeSelect.value];
		description.textContent = type.description;
		values = {};
		for (const spec of type.params) {
			if (spec.type === 'vector' && spec.required) values[spec.key] = spec.key === 'to' ? [here[0] + 20, here[1] + 6, here[2]] : spec.key === 'from' ? [here[0] - 20, here[1] + 6, here[2]] : [...here];
		}
		buildForm(form, type.params.map((s) => ({ ...s, placeholder: s.default != null ? String(s.default) : undefined })), values, updateCommand);
		updateCommand();
	}
	typeSelect.addEventListener('change', build);
	const body = el('div', {},
		el('div', { class: 'form-grid' },
			el('div', { class: 'field' }, el('label', { for: 'gen-type' }, 'Shape'), typeSelect),
			el('div', { class: 'field' }, el('label', { for: 'gen-mode' }, 'Result'), modeSelect)),
		description, form,
		el('h3', { class: 'small' }, 'Same path in game'), command,
		el('p', { class: 'muted small' }, 'Positions default to your eyes in game; "here" and ~ also work there.'));
	build();
	modal('Generate a path', body, {
		wide: true,
		actions: [{
			label: 'Generate', primary: true, run: () => {
				try {
					for (const spec of params()) if (spec.required && values[spec.key] == null) throw new Error(`"${spec.label ?? spec.key}" is required`);
					const generated = GENERATORS[typeSelect.value].build(path.name, fill(values));
					if (modeSelect.value === 'append') {
						path.keyframes.push(...generated.keyframes);
					} else {
						path.keyframes = generated.keyframes;
						path.setInterpolation(generated.interpolation).setLoop(generated.loop);
					}
					selected = path.keyframes.length ? 0 : -1;
					time = 0;
					changed();
					refreshSettings();
					frameAll();
					toast(`Generated ${generated.keyframes.length} keyframes`, 'success');
				} catch (e) {
					toast(e.message, 'error', 4000);
					return false;
				}
			},
		}],
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Reference markers

function refreshRefs() {
	const container = $('#refs');
	container.innerHTML = '';
	container.append(el('p', { class: 'muted small' }, 'Mark builds or spots from your world (block coordinates, e.g. from F3 / debug screen) to place the camera around them. Markers are saved with the draft and share links, not in the path JSON.'));
	const ul = el('ul', { class: 'item-list ref-list' });
	refs.forEach((ref, index) => {
		const from = ref.from.join(' ');
		const coords = ref.to ? `${from} → ${ref.to.join(' ')}` : from;
		ul.append(el('li', {}, el('div', { class: 'item' },
			el('span', { class: 'swatch', style: { background: paletteColor(index + 3) } }),
			el('span', { class: 'ref-text', title: `${ref.label || 'Marker'}: ${coords}` },
				el('span', { class: 'label' }, ref.label || 'Marker'),
				el('span', { class: 'meta' }, coords)),
			el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Look at ${ref.label || 'marker'}`, title: 'Focus', onclick: () => { const b = refBounds(ref); frameBox(viewport, b.min, b.max); } }, '⌖'),
			el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Delete ${ref.label || 'marker'}`, title: 'Delete', onclick: () => { refs.splice(index, 1); refreshRefs(); refreshScene(); commit(); } }, '✕'))));
	});
	if (refs.length) container.append(ul);

	const label = el('input', { type: 'text', id: 'ref-label', placeholder: 'Castle gate', autocomplete: 'off' });
	const coords = el('input', { type: 'text', id: 'ref-coords', placeholder: '120 64 -35  or  120 64 -35 130 80 -20', autocomplete: 'off', spellcheck: 'false' });
	const add = () => {
		const numbers = coords.value.replace(/[,;~]/g, ' ').trim().split(/\s+/).filter(Boolean).map(Number);
		if (!(numbers.length === 3 || numbers.length === 6) || numbers.some((n) => !Number.isFinite(n))) {
			coords.classList.add('invalid');
			return toast('Enter 3 numbers (a block) or 6 numbers (two corners of a box)', 'error');
		}
		coords.classList.remove('invalid');
		refs.push({ label: label.value.trim(), from: numbers.slice(0, 3).map(Math.floor), to: numbers.length === 6 ? numbers.slice(3).map(Math.floor) : null });
		label.value = '';
		coords.value = '';
		refreshRefs();
		refreshScene();
		commit();
		const b = refBounds(refs[refs.length - 1]);
		frameBox(viewport, b.min, b.max);
	};
	coords.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
	container.append(
		el('div', { class: 'field' }, el('label', { for: 'ref-label' }, 'Label'), label),
		el('div', { class: 'field' }, el('label', { for: 'ref-coords' }, 'Block coordinates'), coords, el('div', { class: 'field-help' }, 'One block (x y z) or two opposite corners of a box (x1 y1 z1 x2 y2 z2).')),
		el('div', { class: 'row gap-sm' }, el('button', { class: 'btn btn-sm', type: 'button', onclick: add }, 'Add marker'),
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Marker at the point the 3D view orbits around', onclick: () => {
				const t = controls.target;
				coords.value = `${Math.floor(t.x)} ${Math.floor(t.y)} ${Math.floor(t.z)}`;
				add();
			} }, 'Mark view target')));
}

// ---------------------------------------------------------------------------------------------------------------
// View settings

(() => {
	const container = $('#view-settings');
	const toggle = (key, label) => createField({ key, type: 'bool', label }, view[key], (v) => { view[key] = v; refreshScene(); });
	container.append(
		toggle('frustums', 'Camera frustums').element,
		toggle('labels', 'Keyframe labels').element,
		toggle('lookLines', 'Look-at lines').element,
		createField({ key: 'snap', type: 'bool', label: 'Snap gizmo to ½ block' }, view.snap, (v) => { view.snap = v; updateGizmo(); }).element,
		createField({ key: 'groundY', type: 'float', label: 'Ground height (Y)', help: 'Height of the grid, e.g. the ground level of your build.' }, view.groundY, (v) => {
			view.groundY = v ?? 64;
			refreshGround(true);
			viewport.invalidate();
			saveDraft();
		}).element,
	);
})();

// ---------------------------------------------------------------------------------------------------------------
// Overlay buttons, look-through, picture-in-picture

let lookThrough = false;
let pipOn = true;

function setAddMode(on) {
	addMode = on;
	$('#mode-add').setAttribute('aria-pressed', String(on));
	$('#mode-add').classList.toggle('active', on);
	renderer.domElement.style.cursor = on ? 'crosshair' : '';
	if (!on) ghost.visible = false;
	updateHint();
	viewport.invalidate();
}

function setLookThrough(on) {
	lookThrough = on && path.keyframes.length > 0;
	$('#btn-look').setAttribute('aria-pressed', String(lookThrough));
	$('#btn-look').classList.toggle('active', lookThrough);
	viewport.setViewCamera(lookThrough ? pipCamera : null);
	controls.enabled = !lookThrough;
	updateGizmo();
	updatePlayhead();
	updateHint();
}

function setPip(on) {
	pipOn = on;
	$('#btn-pip').setAttribute('aria-pressed', String(on));
	$('#btn-pip').classList.toggle('active', on);
	updatePipVisibility();
}

/** The preview window shows the path camera: hidden when turned off, when looking through, or with no keyframes. */
function updatePipVisibility() {
	const visible = pipOn && !lookThrough && path.keyframes.length > 0;
	pipEl.hidden = !visible;
	viewportEl.classList.toggle('pip-visible', visible);
	viewport.setPip(visible);
}

const coarsePointer = matchMedia('(pointer: coarse)').matches;

function updateHint() {
	const hint = $('#hint');
	if (lookThrough) hint.innerHTML = 'Viewing through the path camera. <kbd>V</kbd> or <kbd>Esc</kbd> to go back.';
	else if (addMode) hint.innerHTML = coarsePointer ? 'Tap to add a keyframe on the plane at the chosen Y. Tap "Add on click" again to stop.' : 'Click to add a keyframe on the plane at the chosen Y. <kbd>A</kbd> to stop adding.';
	else if (coarsePointer) hint.textContent = 'Drag: orbit · Two fingers: pan and zoom · Tap a keyframe to select';
	else hint.innerHTML = 'Drag: orbit · Right-drag: pan · Wheel: zoom · Click a keyframe to select · <kbd>?</kbd> help';
}

$('#mode-add').addEventListener('click', () => setAddMode(!addMode));
$('#btn-frame').addEventListener('click', frameAll);
$('#btn-look').addEventListener('click', () => setLookThrough(!lookThrough));
$('#btn-pip').addEventListener('click', () => setPip(!pipOn));
$('#gizmo-target').addEventListener('click', () => { gizmoOnLookAt = !gizmoOnLookAt; updateGizmo(); viewport.invalidate(); });
$('#place-y').addEventListener('change', () => viewport.invalidate());

// ---------------------------------------------------------------------------------------------------------------
// Timeline and playback

const scrub = $('#scrub');
const ticks = $('#ticks');
let speed = 1;

function refreshTimeline() {
	const duration = path.getDuration();
	scrub.max = String(Math.max(0.01, duration));
	scrub.value = String(time);
	ticks.innerHTML = '';
	if (duration > 0) {
		const times = path.getKeyframeTimes();
		times.forEach((t, index) => {
			const left = `${(t / duration) * 100}%`;
			const hold = path.keyframes[index].hold;
			if (hold > 0) ticks.append(el('span', { class: 'hold', style: { left, width: `${(Math.min(hold, duration - t) / duration) * 100}%` } }));
			ticks.append(el('span', { class: `tick${index === selected ? ' selected' : ''}`, style: { left } }));
		});
	}
	updateTimeLabel();
}

function updateTimeLabel() {
	$('#time-label').textContent = `${clock(time)} / ${clock(path.getDuration())}`;
	scrub.setAttribute('aria-valuetext', `${fmt(time)} of ${fmt(path.getDuration())} seconds`);
}

function clock(seconds) {
	const m = Math.floor(seconds / 60);
	const s = seconds - m * 60;
	return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

function play() {
	if (path.keyframes.length < 2 || path.getDuration() <= 0) return toast('Add at least two keyframes with a duration to play', 'error');
	if (time >= path.getDuration() - 1e-6) time = 0;
	playing = true;
	$('#btn-play').innerHTML = '❚❚ Pause';
	$('#btn-play').setAttribute('aria-label', 'Pause (Space)');
	updateGizmo();
}

function stop() {
	playing = false;
	$('#btn-play').innerHTML = '▶ Play';
	$('#btn-play').setAttribute('aria-label', 'Play (Space)');
	updateGizmo();
}

function onFrame(dt) {
	if (!playing) return;
	const duration = path.getDuration();
	time += dt * speed;
	if (time >= duration) {
		if ($('#repeat').checked || path.loop) time = duration > 0 ? time % duration : 0;
		else { time = duration; stop(); }
	}
	scrub.value = String(time);
	updateTimeLabel();
	updatePlayhead();
}

$('#btn-play').addEventListener('click', () => (playing ? stop() : play()));
$('#btn-start').addEventListener('click', () => { time = 0; scrub.value = '0'; updateTimeLabel(); updatePlayhead(); });
scrub.addEventListener('input', () => { time = Number(scrub.value); updateTimeLabel(); updatePlayhead(); });
$('#speed').addEventListener('change', (e) => { speed = Number(e.target.value); });

// ---------------------------------------------------------------------------------------------------------------
// Output

const output = outputPanel($('#output'), [
	{
		id: 'json', label: 'JSON', lang: 'json', get: () => path.toJson(), filename: () => `${path.name || 'path'}.json`,
		note: () => notes(`Save as plugin_data/CinematicAPI/paths/${path.name}.json, then run /cinematic reload. The file has no playback mode: choose it when playing (see Commands).`),
	},
	{ id: 'php', label: 'PHP', lang: 'php', get: () => pathToPhp(path, previewMode), filename: () => `${path.name || 'path'}.php`, note: () => notes() },
	{
		id: 'commands', label: 'Commands', lang: 'command', get: () => ['# after saving the JSON file on the server:', ...pathCommands(path, previewMode)].join('\n'),
		note: () => notes(`Plays in ${previewMode} mode (the preview mode): /cinematic path play <name> [player|@s|@a] [smooth|keyframe|spline] [speed]. In a cutscene or a "path" model, set its mode.`),
	},
], { title: 'Path export' });

function warnings() {
	const list = [];
	if (!isValidName(path.name)) list.push('The name may only contain letters, digits, _ - . (1-64 characters).');
	if (path.keyframes.length < 2) list.push('A path needs at least two keyframes to move.');
	else if (path.getDuration() <= 0) list.push('All durations are 0: the camera would jump to the end immediately.');
	return list;
}

function notes(text = null) {
	const items = warnings();
	if (!items.length && !text) return null;
	const node = el('div', {});
	if (text) node.append(el('div', {}, text));
	if (items.length) node.append(el('ul', { class: 'warn-text' }, items.map((w) => el('li', {}, w))));
	return node;
}

const refreshOutput = () => output.refresh();
const refreshOutputSoon = debounce(refreshOutput, 250);

function refreshStats() {
	const duration = path.getDuration();
	const length = path.getLength();
	$('#path-stats').textContent = `${path.keyframes.length} keyframes · ${fmt(duration)} s · ${fmt(length, 1)} blocks${duration > 0 ? ` · ${fmt(length / duration, 1)} b/s` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------------
// File actions

function importText(text, fallbackName) {
	let data;
	try {
		data = JSON.parse(text);
	} catch (e) {
		throw new Error(`Not valid JSON: ${e.message}`);
	}
	if (data && data.format === 'cinematic:cutscene') throw new Error('This is a cutscene file: open it in the Cutscene Builder.');
	if (data && data.format && data.format !== CameraPath.FORMAT) throw new Error(`Unsupported format "${data.format}"`);
	return CameraPath.fromArray(data, fallbackName);
}

/** Reads a dropped / picked path file. Throws with a readable message. */
async function readPathFile(file) {
	const fallback = file.name.replace(/\.json$/i, '').replace(/[^A-Za-z0-9_\-.]/g, '_') || 'path';
	return importText(await file.text(), fallback);
}

async function importFile(file) {
	try {
		loadPath(await readPathFile(file), { newRefs: [], message: `Imported "${file.name}"` });
	} catch (e) {
		toast(e.message, 'error', 5000);
	}
}

/** Import dialog: open a file or paste the JSON (path files, or CinematicAPI 1.x waypoint lists). */
function openImport() {
	const area = el('textarea', { id: 'import-json', rows: 10, spellcheck: 'false', autocomplete: 'off', placeholder: '{\n    "format": "cinematic:path",\n    "name": "my_path",\n    "keyframes": [ ... ]\n}' });
	// errors are shown in the dialog: toasts would be hidden behind it
	const error = el('p', { class: 'warn-text small', role: 'alert' });
	const chooseFile = async () => {
		const file = await pickFile('.json,application/json');
		if (!file) return;
		try {
			loadPath(await readPathFile(file), { newRefs: [], message: `Imported "${file.name}"` });
			dialog.close();
		} catch (e) {
			error.textContent = `${file.name}: ${e.message}`;
		}
	};
	const body = el('div', { class: 'stack' },
		el('p', {}, 'Open a path file (', el('code', {}, 'plugin_data/CinematicAPI/paths/<name>.json'), ') or paste its JSON. Waypoint lists from CinematicAPI 1.x work too. You can also drop a file on the 3D view.'),
		el('div', {}, el('button', { class: 'btn', type: 'button', onclick: chooseFile }, 'Choose a file…')),
		el('div', { class: 'field' }, el('label', { for: 'import-json' }, 'Or paste the JSON'), area),
		error);
	const dialog = modal('Import a path', body, {
		wide: true,
		actions: [{
			label: 'Import pasted JSON', primary: true, run: () => {
				if (area.value.trim() === '') {
					error.textContent = 'Paste the JSON of a path first (or choose a file).';
					area.focus();
					return false;
				}
				try {
					// a pasted 1.x waypoint list has no name: keep the current one
					const imported = importText(area.value, isValidName(path.name) ? path.name : 'path');
					loadPath(imported, { newRefs: [], message: `Imported "${imported.name}"` });
				} catch (e) {
					error.textContent = e.message;
					return false;
				}
			},
		}],
	});
	area.addEventListener('input', () => { error.textContent = ''; });
}

$('#btn-import').addEventListener('click', openImport);
onFileDrop(viewportEl, (file) => importFile(file));

$('#btn-new').addEventListener('click', async () => {
	if (path.keyframes.length && !(await confirmDialog('Start a new path?', 'The current path is replaced (you can undo, and the library keeps saved copies).', 'New path'))) return;
	loadPath(CameraPath.create('my_path'), { newRefs: [] });
	setAddMode(true);
	frameBox(viewport, vec(-16, view.groundY, -16), vec(16, view.groundY + 10, 16));
});

$('#btn-library').addEventListener('click', () => libraryDialog('paths', 'Saved paths', (data, name) => {
	try {
		loadPath(CameraPath.fromArray(data, name), { newRefs: libraryRefs(data), message: `Opened "${name}"` });
	} catch (e) {
		toast(e.message, 'error', 5000);
	}
}));

/** Library entry: the path JSON, plus the reference markers under "editorRefs" (ignored by the plugin and the other tools). */
function libraryEntry() {
	const data = path.toArray();
	if (refs.length) data.editorRefs = refs;
	return data;
}

function libraryRefs(data) {
	return Array.isArray(data?.editorRefs) ? data.editorRefs : [];
}

function saveToLibrary() {
	if (!isValidName(path.name)) {
		toast('Give the path a valid name first (letters, digits, _ - .)', 'error');
		return false;
	}
	return library.save('paths', path.name, libraryEntry());
}

$('#btn-save').addEventListener('click', () => {
	if (saveToLibrary()) toast(`Saved "${path.name}" to this browser's library`, 'success');
});

$('#btn-export').addEventListener('click', () => downloadText(`${path.name || 'path'}.json`, path.toJson()));

$('#btn-share').addEventListener('click', async () => {
	const url = await makeShareUrl('path', { path: path.toArray(), refs });
	const input = el('input', { type: 'text', value: url, readonly: true, 'aria-label': 'Share link' });
	const body = el('div', { class: 'stack' },
		el('p', {}, 'Anyone with this link opens a copy of this path (and your reference markers) in the editor. Nothing is uploaded: the path is stored inside the link.'),
		input,
		url.length > 8000 ? el('p', { class: 'warn-text small' }, `This link is long (${url.length} characters). Some chat apps cut long links; export the JSON instead if it does not work.`) : null);
	modal('Share link', body, { actions: [{ label: 'Copy link', primary: true, run: () => copyText(url, 'Link copied') }] });
	input.select();
});

$('#btn-plugin').addEventListener('click', async () => {
	// the Plugin Generator reads the path from the library: saving must not silently replace another saved path
	const saved = isValidName(path.name) ? library.get('paths', path.name) : null;
	if (saved && JSON.stringify(saved) !== JSON.stringify(libraryEntry())
		&& !(await confirmDialog(`Replace the saved path "${path.name}"?`, `Your library already has a different path named "${path.name}". The Plugin Generator uses the library, so this path is saved there first. Rename this path to keep both.`, 'Replace and continue'))) return;
	if (!saveToLibrary()) return;
	location.href = `plugin.html?path=${encodeURIComponent(path.name)}`;
});

$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);

$('#btn-help').addEventListener('click', showHelp);
function showHelp() {
	const rows = [
		['Space', 'Play / pause'], ['Home', 'Back to the start'], ['A', 'Toggle "add on click"'], ['C', 'Add a keyframe at the 3D view camera'],
		['Del / Backspace', 'Delete the selected keyframe'], ['Ctrl+D', 'Duplicate the selected keyframe'], ['Alt+↑ / Alt+↓', 'Move the selected keyframe in the list'],
		['[ / ]', 'Select the previous / next keyframe'], ['T', 'Gizmo: move the position or the look-at target'], ['F', 'Frame the whole path'],
		['V', 'Look through the path camera'], ['P', 'Toggle the camera preview window'], ['Esc', 'Deselect / leave look-through'],
		['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
	];
	modal('Path Editor help', el('div', {},
		el('p', {}, 'Each keyframe is a camera position with a rotation (or a look-at point). ', el('strong', {}, 'Duration'), ' is the travel time from the previous keyframe, ', el('strong', {}, 'hold'), ' the time the camera stays, and the ', el('strong', {}, 'ease'), ' shapes the arrival. Minecraft directions: yaw 0 = south (+Z), 90 = west, 180 = north (−Z), 270 = east; pitch 90 looks down.'),
		el('p', {}, el('strong', {}, 'Preview mode'), ' (Path settings) plays the path the way the plugin does in that playback mode: ', el('strong', {}, 'Smooth'), ' follows the curve tick by tick; ',
			el('strong', {}, 'Keyframe'), ' sends one eased move per keyframe, so the camera goes in straight lines (cuts for a cuts path) and, without a hold, can leave a keyframe up to one tick before reaching it; ',
			el('strong', {}, 'Spline'), ' hands the client a spline through the keyframes (the client ignores the playback speed and the FOV after the first keyframe). The mode is not saved in the path: choose it when you play (Export → Commands).'),
		el('div', { class: 'table-wrap' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Key'), el('th', {}, 'Action'))),
			el('tbody', {}, rows.map(([k, a]) => el('tr', {}, el('td', {}, el('kbd', {}, k)), el('td', {}, a)))))),
		el('p', { class: 'muted small' }, 'Not documented, so assumed in spline mode: the curve is Catmull-Rom (the plugin sends no curve type, so straight-line paths curve too) and rotations blend between the values sent (a turn past north, yaw ±180, goes the long way round).'),
		el('p', { class: 'muted small' }, 'Your work is saved automatically in this browser. The camera preview treats the FOV as vertical; the game may frame slightly differently on very wide screens.')));
}

// ---------------------------------------------------------------------------------------------------------------
// Keyboard shortcuts

/** Whether the focused control was reached with the mouse / touch (Space then plays) or with Tab (Space presses it). */
let focusFromPointer = false;
document.addEventListener('pointerdown', () => { focusFromPointer = true; }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Tab') focusFromPointer = false; }, true);

document.addEventListener('keydown', (e) => {
	const target = e.target;
	// text entry only: shortcuts keep working after using the timeline slider or a checkbox
	const typing = target instanceof HTMLElement && (target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName)
		|| (target.tagName === 'INPUT' && !/^(range|checkbox|radio|button|color|file)$/.test(target.type)));
	if (document.querySelector('dialog[open]')) return;
	const ctrl = e.ctrlKey || e.metaKey;
	if (ctrl && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
	if (ctrl && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
	if (typing) return;
	if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
	if (ctrl || e.altKey && !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
	switch (e.key) {
		case ' ':
			// Space presses a button / checkbox reached with the Tab key (not one just clicked), except in the
			// keyframe list; everywhere else it plays
			if (!focusFromPointer && target instanceof HTMLElement && target.matches('button, a[href], summary, input:not([type="range"])') && !target.closest('#kf-list')) return;
			e.preventDefault();
			if (playing) stop(); else play();
			break;
		case 'Home': time = 0; scrub.value = '0'; updateTimeLabel(); updatePlayhead(); break;
		case 'a': case 'A': setAddMode(!addMode); break;
		case 'c': case 'C': addAtView(); break;
		case 'f': case 'F': frameAll(); break;
		case 'v': case 'V': setLookThrough(!lookThrough); break;
		case 'p': case 'P': setPip(!pipOn); break;
		case 't': case 'T': if (path.keyframes[selected]?.lookAt) { gizmoOnLookAt = !gizmoOnLookAt; updateGizmo(); viewport.invalidate(); } break;
		case 'Delete': case 'Backspace': e.preventDefault(); deleteSelected(); break;
		case '[': if (path.keyframes.length) select(Math.max(0, selected - 1)); break;
		case ']': if (path.keyframes.length) select(Math.min(path.keyframes.length - 1, selected + 1)); break;
		case 'ArrowUp': if (e.altKey) { e.preventDefault(); moveSelected(-1); } break;
		case 'ArrowDown': if (e.altKey) { e.preventDefault(); moveSelected(1); } break;
		case 'Escape': if (lookThrough) setLookThrough(false); else if (addMode) setAddMode(false); else select(-1); break;
		case '?': showHelp(); break;
		default: return;
	}
});

// ---------------------------------------------------------------------------------------------------------------
// Startup: share link > ?open=<library name> > draft > demo

async function start() {
	let loaded = false;
	const shared = readHashParam('path');
	if (shared) {
		try {
			const data = await decodeShare(shared);
			path = CameraPath.fromArray(data.path);
			refs = Array.isArray(data.refs) ? data.refs : [];
			loaded = true;
			history.replaceState(null, '', location.pathname + location.search);
			toast(`Opened shared path "${path.name}"`, 'success');
		} catch (e) {
			toast(`Could not open the share link: ${e.message}`, 'error', 6000);
		}
	}
	const open = new URLSearchParams(location.search).get('open');
	if (!loaded && open) {
		const data = library.get('paths', open);
		if (data) {
			try { path = CameraPath.fromArray(data, open); refs = libraryRefs(data); loaded = true; } catch (e) { toast(e.message, 'error'); }
		} else {
			toast(`No saved path named "${open}"`, 'error');
		}
	}
	if (!loaded) {
		const draft = store.get('editor.draft');
		if (draft?.path) {
			try {
				path = CameraPath.fromArray(draft.path);
				refs = Array.isArray(draft.refs) ? draft.refs : [];
				if (Number.isFinite(draft.view?.groundY)) view.groundY = draft.view.groundY;
			} catch { /* broken draft: keep the demo */ }
		}
	}
	selected = path.keyframes.length ? 0 : -1;
	setPip(true);
	updateHint();
	refreshAll();
	frameAll();
	fitPlaceY();
	commit();
}

start();
