/**
 * Replay viewer: opens .replay files (gzip JSON written by ReplayRecorder / Replay::encode()), plays the actors and
 * block changes in 3D like ReplayPlayer, lists chat, deaths and markers, and turns a movement into a camera path
 * (Replay::toCameraPath(), the same as /cinematic replay topath).
 */
import { THREE, createViewport, createGround, textSprite, helperLayer, polyline, frameBox, paletteColor, applyCameraPose } from '../scene.js';
import { Replay, TICKS_PER_SECOND, CameraMath, isValidName, phpRound } from '../cinematic.js';
import { initPage, el, $, $$, clock, fmt, toast, pickFile, onFileDrop, library, store, outputPanel, mcFormat } from '../ui.js';
import { createField } from '../fields.js';

initPage('replay');

const TELEPORT_DISTANCE_SQUARED = 64.0; // ReplayPlayer::TELEPORT_DISTANCE_SQUARED
const HUMAN_EYE_HEIGHT = 1.62;

let replay = null;
let actors = new Map(); // id -> view data
let blocks = []; // {x, y, z, timeline: [{tick, index}]}
let events = []; // {tick, type, actor, text}
let markers = [];
let time = 0;
let playing = false;
let selectedActor = null;
let lastBlockTick = null;
let generatedPath = null;
const view = { trails: 'selected', labels: true, blocks: true, ...store.get('replay.view', {}) };

// ---------------------------------------------------------------------------------------------------------------
// 3D scene

const viewport = createViewport($('#viewport'), { onFrame, label: '3D replay view. Drag to orbit, right-drag to pan, scroll to zoom.' });
const { scene, camera, controls, pipCamera } = viewport;
pipCamera.fov = 70;
let ground = null;
const actorGroup = new THREE.Group();
const trailGroup = new THREE.Group();
scene.add(actorGroup, trailGroup);
let blockMesh = null;
const pathLine = helperLayer(polyline([], new THREE.LineDashedMaterial({ color: 0xffb547, dashSize: 0.6, gapSize: 0.3 })));
scene.add(pathLine);

// ---------------------------------------------------------------------------------------------------------------
// Loading

function isHuman(actor) {
	return actor.kind === 'player' || actor.kind === 'human';
}

function actorLabel(actor) {
	if (actor.name) return actor.name;
	return actor.type.replace(/^minecraft:/, '');
}

/** Builds lookup tables like ReplayPlayer::applyFrame() does while playing. */
function prepare(loaded) {
	replay = loaded;
	actors = new Map();
	let index = 0;
	for (const actor of replay.actors.values()) {
		actors.set(actor.id, { actor, color: paletteColor(index++), samples: [], states: [], mesh: null, label: null, present: false });
	}
	const ensure = (id) => {
		if (!actors.has(id)) {
			const actor = { id, kind: 'entity', type: 'unknown', name: `#${id}`, width: 0.6, height: 1.8, hasSkin: false };
			actors.set(id, { actor, color: paletteColor(index++), samples: [], states: [], mesh: null, label: null, present: false });
		}
		return actors.get(id);
	};
	const lastMove = new Map();
	const lastState = new Map();
	events = [];
	const blockMap = new Map();
	for (const [x, y, z, paletteIndex] of replay.initialBlocks) blockMap.set(`${x}:${y}:${z}`, { x, y, z, timeline: [{ tick: -1, index: paletteIndex }] });
	for (const frame of replay.frames) {
		const t = frame.t;
		for (const id of frame.despawn) {
			lastMove.delete(id);
			lastState.delete(id);
			ensure(id).samples.push({ tick: t, present: false });
		}
		for (const id of frame.spawn) {
			lastState.set(id, {});
			const data = ensure(id);
			data.states.push({ tick: t, state: {} });
			const move = lastMove.get(id);
			data.samples.push({ tick: t, present: !!move, move });
		}
		for (const [id, move] of frame.move) {
			lastMove.set(id, move);
			ensure(id).samples.push({ tick: t, present: true, move });
		}
		for (const [id, changes] of frame.state) {
			const state = { ...(lastState.get(id) ?? {}), ...changes };
			lastState.set(id, state);
			ensure(id).states.push({ tick: t, state });
		}
		for (const [x, y, z, paletteIndex] of frame.blocks) {
			const key = `${x}:${y}:${z}`;
			if (!blockMap.has(key)) blockMap.set(key, { x, y, z, timeline: [{ tick: -1, index: -1 }] });
			blockMap.get(key).timeline.push({ tick: t, index: paletteIndex });
		}
		for (const event of frame.events) {
			if (!event || typeof event !== 'object') continue;
			const actor = typeof event.actor === 'number' ? replay.actors.get(event.actor) : null;
			const who = actor ? actorLabel(actor) : '?';
			switch (event.type) {
				case 'chat': events.push({ tick: t, type: 'chat', actor: event.actor, icon: '💬', text: `<${who}> ${event.message ?? ''}`, message: String(event.message ?? '') }); break;
				case 'death': events.push({ tick: t, type: 'death', actor: event.actor, icon: '☠', text: `${who} died` }); break;
				case 'respawn': events.push({ tick: t, type: 'respawn', actor: event.actor, icon: '↺', text: `${who} respawned` }); break;
				case 'hurt': events.push({ tick: t, type: 'hurt', actor: event.actor, icon: '✶', text: `${who} was hurt`, minor: true }); break;
				case 'swing': events.push({ tick: t, type: 'swing', actor: event.actor, icon: '✋', text: `${who} swung`, minor: true, hidden: true }); break;
				case 'marker': events.push({ tick: t, type: 'marker', icon: '◆', text: String(event.label ?? '') }); break;
				default: events.push({ tick: t, type: String(event.type ?? '?'), actor: event.actor, icon: '•', text: `${event.type ?? 'event'}${actor ? ` (${who})` : ''}`, minor: true });
			}
		}
	}
	blocks = [...blockMap.values()];
	markers = replay.getMarkers();
	time = 0;
	lastBlockTick = null;
	selectedActor = [...actors.values()].find((a) => isHuman(a.actor))?.actor.id ?? actors.keys().next().value ?? null;
	generatedPath = null;
	followAnchor = null;
	pathLine.userData.update([]);
	buildScene();
	renderPanels();
	frame();
	update();
	$('#empty-message').hidden = true;
	setControlsEnabled(true);
}

/** Last entry with tick <= t (entries sorted by tick). */
function lastAt(entries, t) {
	let lo = 0;
	let hi = entries.length - 1;
	let found = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (entries[mid].tick <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
	}
	return found;
}

/** Interpolated pose of an actor at a fractional tick, or null when it is not in the world. */
function actorPose(data, tick) {
	const i = lastAt(data.samples, tick);
	if (i < 0) return null;
	const sample = data.samples[i];
	if (!sample.present || !sample.move) return null;
	let [x, y, z, yaw, pitch] = sample.move;
	const next = data.samples[i + 1];
	if (next && next.present && next.move) {
		const [nx, ny, nz, nyaw, npitch] = next.move;
		const gap = next.tick - sample.tick;
		const start = gap <= 3 ? sample.tick : next.tick - 1; // the client smooths over about a tick
		const span = next.tick - start;
		const teleport = (nx - x) ** 2 + (ny - y) ** 2 + (nz - z) ** 2 > TELEPORT_DISTANCE_SQUARED;
		if (!teleport && tick > start && span > 0) {
			const u = Math.min(1, (tick - start) / span);
			x += (nx - x) * u; y += (ny - y) * u; z += (nz - z) * u;
			yaw = CameraMath.lerpAngle(yaw, nyaw, u);
			pitch += (npitch - pitch) * u;
		}
	}
	return { x, y, z, yaw, pitch };
}

function actorState(data, tick) {
	const i = lastAt(data.states, tick);
	return i < 0 ? {} : data.states[i].state;
}

/** Minecraft formatting codes (§a, §l...) removed, for the event list. */
const plain = (text) => String(text).replace(/§[0-9a-z]/gi, '');

function eyeHeight(actor) {
	return isHuman(actor) ? HUMAN_EYE_HEIGHT : actor.height * 0.85;
}

// ---------------------------------------------------------------------------------------------------------------
// Scene objects

function disposeGroup(group) {
	for (const child of [...group.children]) {
		group.remove(child);
		child.traverse((o) => { o.geometry?.dispose(); if (o.material && !o.material.shared) o.material.dispose?.(); o.userData.dispose?.(); });
	}
}

function blockColor(name) {
	const n = name.replace(/^minecraft:/, '');
	const named = [
		[/glass/, '#a8d8f0'], [/stone_brick|stone|cobble|andesite|deepslate/, '#8d8d8d'], [/dirt|mud|podzol/, '#7a5534'], [/grass/, '#5f9e3f'],
		[/sand/, '#dccf9a'], [/plank|log|wood/, '#a27d4a'], [/water/, '#3f76e4'], [/lava/, '#e6641e'], [/leaves/, '#3e8a2e'], [/brick/, '#9c4f3d'],
		[/gold/, '#f5cf3a'], [/iron/, '#d8d8d8'], [/diamond/, '#5ee0d4'], [/obsidian/, '#2b1f3c'], [/tnt/, '#d2392b'], [/wool|concrete|terracotta/, null],
	];
	const dyes = { white: '#e9ecec', orange: '#f07613', magenta: '#bd44b3', light_blue: '#3aafd9', yellow: '#f8c527', lime: '#70b919', pink: '#ed8dac', gray: '#3e4447', light_gray: '#8e8e86', cyan: '#158991', purple: '#792aac', blue: '#35399d', brown: '#724728', green: '#546d1b', red: '#a12722', black: '#141519' };
	for (const [pattern, color] of named) {
		if (!pattern.test(n)) continue;
		if (color) return color;
		const dye = Object.keys(dyes).sort((a, b) => b.length - a.length).find((d) => n.startsWith(`${d}_`));
		if (dye) return dyes[dye];
	}
	let hash = 0;
	for (const c of n) hash = (hash * 31 + c.charCodeAt(0)) | 0;
	return `hsl(${Math.abs(hash) % 360}, 45%, 55%)`;
}

function buildScene() {
	disposeGroup(actorGroup);
	disposeGroup(trailGroup);
	if (blockMesh) { scene.remove(blockMesh); blockMesh.geometry.dispose(); blockMesh.material.dispose(); blockMesh = null; }
	lastBlockTick = null; // the new block mesh starts empty: place the blocks again on the next update

	for (const data of actors.values()) {
		const { actor } = data;
		const group = new THREE.Group();
		const width = Math.max(0.2, actor.width);
		const height = Math.max(0.2, actor.height);
		const material = new THREE.MeshStandardMaterial({ color: data.color, roughness: 0.8, transparent: true });
		const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), material);
		body.position.y = height / 2;
		const edges = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
		body.add(edges);
		// facing: a nose on the front face at eye height, and a look line
		const eye = eyeHeight(actor);
		const head = new THREE.Group();
		head.position.y = eye;
		const nose = new THREE.Mesh(new THREE.BoxGeometry(width * 0.35, width * 0.2, width * 0.3), new THREE.MeshStandardMaterial({ color: 0x222222 }));
		nose.position.z = width / 2 + width * 0.12;
		const look = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 2.2)]), new THREE.LineBasicMaterial({ color: data.color }));
		helperLayer(look);
		head.add(nose, look);
		group.add(body, head);
		const label = textSprite(actorLabel(actor), { size: 0.4, color: '#ffffff' });
		label.position.y = height + 0.45;
		group.add(label);
		group.userData = { body, head, label, material, height };
		data.mesh = group;
		actorGroup.add(group);

		const track = replay.getTrack(actor.id).map((m) => ({ x: m.x, y: m.y + 0.05, z: m.z }));
		const trail = helperLayer(polyline(track, new THREE.LineBasicMaterial({ color: data.color, transparent: true, opacity: 0.55 })));
		trail.userData.actorId = actor.id;
		trailGroup.add(trail);
	}

	if (blocks.length) {
		const geometry = new THREE.BoxGeometry(1, 1, 1);
		const material = new THREE.MeshStandardMaterial({ roughness: 0.9, transparent: true, opacity: 0.92 });
		blockMesh = new THREE.InstancedMesh(geometry, material, blocks.length);
		blockMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
		blockMesh.setColorAt(0, new THREE.Color(1, 1, 1));
		blockMesh.frustumCulled = false;
		scene.add(blockMesh);
	}

	const box = bounds();
	if (ground) {
		scene.remove(ground);
		ground.traverse((o) => { o.geometry?.dispose(); o.userData.dispose?.(); });
	}
	const size = Math.min(320, Math.max(48, Math.ceil(Math.max(box.max.x - box.min.x, box.max.z - box.min.z) + 24)));
	ground = createGround({ cx: (box.min.x + box.max.x) / 2, cz: (box.min.z + box.max.z) / 2, y: Math.floor(box.min.y), size });
	scene.add(ground);
	applyView();
}

function bounds() {
	const min = { x: Infinity, y: Infinity, z: Infinity };
	const max = { x: -Infinity, y: -Infinity, z: -Infinity };
	const add = (x, y, z) => {
		min.x = Math.min(min.x, x); min.y = Math.min(min.y, y); min.z = Math.min(min.z, z);
		max.x = Math.max(max.x, x); max.y = Math.max(max.y, y); max.z = Math.max(max.z, z);
	};
	for (const data of actors.values()) for (const s of data.samples) if (s.move) add(s.move[0], s.move[1], s.move[2]);
	for (const b of blocks) add(b.x, b.y, b.z);
	if (min.x === Infinity) { const o = replay?.origin ?? { x: 0, y: 64, z: 0 }; add(o.x, o.y, o.z); }
	return { min, max };
}

function frame() {
	if (!replay) return;
	const { min, max } = bounds();
	frameBox(viewport, min, { x: max.x, y: max.y + 2, z: max.z });
	followAnchor = null; // "follow actor" keeps the framed camera position and looks at the actor from there
	update();
}

window.addEventListener('themechange', () => { if (replay) buildScene(); update(); });

// ---------------------------------------------------------------------------------------------------------------
// Update at the current time

const matrix = new THREE.Matrix4();
const color = new THREE.Color();
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

function updateBlocks(tick) {
	if (!blockMesh) return;
	const whole = Math.floor(tick);
	if (whole === lastBlockTick) return;
	lastBlockTick = whole;
	blocks.forEach((block, i) => {
		const entry = block.timeline[lastAt(block.timeline, whole)];
		const name = entry && entry.index >= 0 ? replay.blockPalette[entry.index]?.name ?? 'minecraft:air' : 'minecraft:air';
		if (!view.blocks || name === 'minecraft:air' || entry.index < 0) {
			blockMesh.setMatrixAt(i, hidden);
		} else {
			matrix.makeTranslation(block.x + 0.5, block.y + 0.5, block.z + 0.5);
			blockMesh.setMatrixAt(i, matrix);
			color.set(blockColor(name));
			blockMesh.setColorAt(i, color);
		}
	});
	blockMesh.instanceMatrix.needsUpdate = true;
	if (blockMesh.instanceColor) blockMesh.instanceColor.needsUpdate = true;
}

function recentEvent(actorId, types, tick, window) {
	for (let i = lastAt(events, tick); i >= 0; i--) {
		const event = events[i];
		if (tick - event.tick > window) return null;
		if (event.actor === actorId && types.includes(event.type)) return event;
	}
	return null;
}

const camMode = () => $('#cam-mode').value;
let followAnchor = null;

function update() {
	if (!replay) return;
	const tick = time * TICKS_PER_SECOND;
	let visible = 0;
	let selectedPose = null;
	for (const [id, data] of actors) {
		const pose = actorPose(data, tick);
		const group = data.mesh;
		data.present = !!pose;
		group.visible = !!pose && !(camMode() === 'pov' && id === selectedActor);
		if (!pose) continue;
		visible++;
		const state = actorState(data, tick);
		group.position.set(pose.x, pose.y, pose.z);
		group.rotation.y = -pose.yaw * (Math.PI / 180);
		const { head, body, material, label } = group.userData;
		head.rotation.x = Math.max(-89, Math.min(89, pose.pitch)) * (Math.PI / 180);
		const sneak = state.sneaking ? 0.83 : 1;
		body.scale.y = sneak;
		body.position.y = (group.userData.height * sneak) / 2;
		head.position.y = eyeHeight(data.actor) * sneak;
		const hurt = recentEvent(id, ['hurt', 'death'], tick, 8);
		material.color.set(hurt ? '#ff4d4d' : data.color);
		material.opacity = state.invisible ? 0.25 : 1;
		label.visible = view.labels;
		if (id === selectedActor) selectedPose = pose;
	}
	updateBlocks(tick);

	// cameras
	const mode = camMode();
	if (mode === 'pov' && selectedPose) {
		const data = actors.get(selectedActor);
		applyCameraPose(pipCamera, { x: selectedPose.x, y: selectedPose.y + eyeHeight(data.actor), z: selectedPose.z }, { yaw: selectedPose.yaw, pitch: selectedPose.pitch }, 70);
	}
	if (mode === 'follow' && selectedPose) {
		const target = new THREE.Vector3(selectedPose.x, selectedPose.y + 1, selectedPose.z);
		if (followAnchor) camera.position.add(target.clone().sub(followAnchor));
		controls.target.copy(target);
		followAnchor = target;
	} else {
		followAnchor = null;
	}

	// chat + marker overlays
	const chat = $('#replay-chat');
	chat.innerHTML = '';
	for (const event of events.slice(Math.max(0, lastAt(events, tick) - 40), lastAt(events, tick) + 1)) {
		if (event.type === 'chat' && tick - event.tick < 8 * TICKS_PER_SECOND) {
			const who = replay.actors.get(event.actor);
			chat.append(el('div', { html: `<span style="color:#9aa3ad">[Replay] &lt;${mcFormat(who ? actorLabel(who) : '?')}&gt;</span> ${mcFormat(event.message)}` }));
		}
	}
	while (chat.children.length > 6) chat.firstChild.remove();
	const marker = [...markers].reverse().find((m) => m.tick <= tick && tick - m.tick < 2.5 * TICKS_PER_SECOND);
	$('#replay-tip').textContent = marker ? `◆ ${marker.label}` : '';

	$('#time-label').textContent = `${clock(time)} / ${clock(replay.getDuration())}`;
	const scrub = $('#scrub');
	scrub.value = String(time);
	scrub.setAttribute('aria-valuetext', `${fmt(time, 1)} of ${fmt(replay.getDuration(), 1)} seconds`);
	let hint = `tick ${Math.floor(tick)} · ${visible} actor${visible === 1 ? '' : 's'} in the world`;
	// following or looking through an actor that is not there: the camera stays where it last saw it
	if (mode !== 'free' && selectedActor !== null && !selectedPose) hint += ` · ${actorLabel(actors.get(selectedActor).actor)} is not in the world now`;
	$('#hint').textContent = hint;
	updateEventHighlight(tick);
	updateActorPresence();
	viewport.invalidate();
}

function onFrame(dt) {
	if (!playing || !replay) return;
	time += dt * Number($('#speed').value);
	const total = replay.getDuration();
	if (time >= total) {
		if ($('#repeat').checked) { time = 0; lastBlockTick = null; }
		else { time = total; setPlaying(false); }
	}
	update();
}

function setPlaying(on) {
	playing = on && !!replay;
	const button = $('#btn-play');
	button.textContent = playing ? '⏸ Pause' : '▶ Play';
	button.setAttribute('aria-label', playing ? 'Pause (Space)' : 'Play (Space)');
	if (playing && time >= replay.getDuration()) time = 0;
}

function seek(seconds) {
	time = Math.max(0, Math.min(replay?.getDuration() ?? 0, seconds));
	lastBlockTick = null;
	update();
}

// ---------------------------------------------------------------------------------------------------------------
// Panels

function renderPanels() {
	const duration = replay.getDuration();
	$('#replay-stats').textContent = `${replay.name} · ${replay.world} · ${clock(duration)} · ${replay.actors.size} actors · ${replay.frames.length} frames`;
	$('#actor-count').textContent = String(actors.size);
	const scrub = $('#scrub');
	scrub.max = String(duration);

	// marker ticks on the scrubber
	const ticks = $('#ticks');
	ticks.innerHTML = '';
	for (const m of markers) ticks.append(el('div', { class: 'tick marker', title: m.label, style: { left: `${duration > 0 ? (m.tick / TICKS_PER_SECOND / duration) * 100 : 0}%` } }));

	renderActors();

	const markerBox = $('#markers');
	markerBox.innerHTML = '';
	markerBox.append(markers.length
		? el('ul', { class: 'marker-list' }, markers.map((m) => el('li', {}, el('button', { type: 'button', onclick: () => seek(m.tick / TICKS_PER_SECOND) }, el('span', { class: 't' }, clock(m.tick / TICKS_PER_SECOND)), m.label || '(no label)'))))
		: el('p', { class: 'muted small' }, 'No markers. Add some while recording with /cinematic replay mark <label>.'));

	const info = $('#info');
	info.innerHTML = '';
	const rows = [
		['Name', replay.name], ['World', replay.world], ['Author', replay.author || '—'], ['Description', replay.description || '—'],
		['Recorded', replay.recordedAt ? new Date(replay.recordedAt * 1000).toLocaleString() : '—'],
		['Origin', `${fmt(replay.origin.x)}, ${fmt(replay.origin.y)}, ${fmt(replay.origin.z)}`],
		['Length', `${fmt(duration, 2)} s (${replay.durationTicks} ticks)`], ['Frames', String(replay.frames.length)],
		['Changed blocks', String(blocks.length)], ['Block types', String(replay.blockPalette.length)],
	];
	info.append(el('table', { class: 'info-table' }, el('tbody', {}, rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row' }, k), el('td', {}, v))))));

	const list = $('#event-list');
	list.innerHTML = '';
	const shown = events.filter((e) => !e.hidden);
	$('#event-count').textContent = `${shown.length}`;
	if (!shown.length) list.append(el('li', { class: 'empty-state' }, 'No chat, deaths or markers in this replay.'));
	for (const event of shown) {
		const item = el('li', { 'data-tick': String(event.tick) }, el('button', { type: 'button', onclick: () => seek(event.tick / TICKS_PER_SECOND) },
			el('span', { class: 't' }, clock(event.tick / TICKS_PER_SECOND).replace(/\.\d+$/, '')), el('span', { 'aria-hidden': 'true' }, event.icon), el('span', { class: 'txt', title: plain(event.text) }, plain(event.text))));
		list.append(item);
	}
	currentEventIndex = -2;
	renderTopathForm();
	renderViewSettings();
}

/** Before a replay is opened: say what each panel will show instead of leaving it blank. */
function renderEmptyState() {
	$('#actor-list').append(el('li', { class: 'empty-state' }, 'The players and entities of the replay appear here.'));
	$('#markers').append(el('p', { class: 'muted small' }, 'Open a replay to jump to its markers.'));
	$('#info').append(el('p', { class: 'muted small' }, 'Name, world, author and length of the open replay.'));
	$('#event-list').append(el('li', { class: 'empty-state' }, 'Chat, deaths and markers appear here.'));
	$('#topath-form').append(el('p', { class: 'muted small' }, 'Open a replay first.'));
	renderViewSettings();
	setControlsEnabled(false);
}

/** The playback controls do nothing without a replay. */
function setControlsEnabled(enabled) {
	for (const id of ['#btn-start', '#btn-play', '#scrub', '#btn-frame']) $(id).disabled = !enabled;
}

function renderActors() {
	const list = $('#actor-list');
	list.innerHTML = '';
	const sorted = [...actors.values()].sort((a, b) => (isHuman(b.actor) - isHuman(a.actor)) || actorLabel(a.actor).localeCompare(actorLabel(b.actor)));
	for (const data of sorted) {
		const { actor } = data;
		const selected = actor.id === selectedActor;
		list.append(el('li', {}, el('button', {
			class: `item${selected ? ' selected' : ''}`, type: 'button', 'aria-current': selected ? 'true' : null, 'data-actor': String(actor.id),
			onclick: () => selectActor(actor.id),
		},
		el('span', { class: 'swatch', style: { background: data.color } }),
		el('span', { class: 'label' }, actorLabel(actor)),
		el('span', { class: 'meta' }, isHuman(actor) ? actor.kind : actor.type.replace(/^minecraft:/, '')))));
	}
}

function updateActorPresence() {
	for (const button of $$('#actor-list [data-actor]')) {
		const data = actors.get(Number(button.dataset.actor));
		button.classList.toggle('absent', !data?.present);
		button.title = data?.present ? '' : 'Not in the world at this time';
	}
}

function selectActor(id) {
	selectedActor = id;
	renderActors();
	applyView();
	const select = $('#topath-actor');
	if (select) { select.value = String(id); select.dispatchEvent(new Event('change')); }
	update();
}

let currentEventIndex = -2;
function updateEventHighlight(tick) {
	const items = $$('#event-list li[data-tick]');
	let current = -1;
	items.forEach((item, i) => { if (Number(item.dataset.tick) <= tick) current = i; });
	if (current === currentEventIndex) return;
	currentEventIndex = current;
	items.forEach((item, i) => {
		item.classList.toggle('past', i < current);
		item.classList.toggle('current', i === current);
	});
	if (current >= 0 && playing) items[current].scrollIntoView({ block: 'nearest' });
}

function renderViewSettings() {
	const box = $('#view-settings');
	box.innerHTML = '';
	const trails = el('select', { id: 'view-trails' }, el('option', { value: 'selected' }, 'selected actor'), el('option', { value: 'all' }, 'all actors'), el('option', { value: 'none' }, 'none'));
	trails.value = view.trails;
	trails.addEventListener('change', () => { view.trails = trails.value; saveView(); });
	const check = (key, label) => {
		const input = el('input', { type: 'checkbox' });
		input.checked = view[key];
		input.addEventListener('change', () => { view[key] = input.checked; lastBlockTick = null; saveView(); });
		return el('label', { class: 'check' }, input, el('span', {}, label));
	};
	box.append(el('div', { class: 'field' }, el('label', { for: 'view-trails' }, 'Movement trails'), trails),
		el('div', { class: 'stack gap-sm' }, check('labels', 'Name labels'), check('blocks', 'Changed blocks')));
}

function saveView() {
	store.set('replay.view', view);
	applyView();
	update();
}

function applyView() {
	for (const trail of trailGroup.children) trail.visible = view.trails === 'all' || (view.trails === 'selected' && trail.userData.actorId === selectedActor);
	viewport.invalidate();
}

// ---------------------------------------------------------------------------------------------------------------
// Camera path export (Replay::toCameraPath)

let topath = { actor: null, spacing: 0.5, eye: null, name: '' };
let pathOutput = null;

function defaultPathName(actor) {
	// actors that share a label (unnamed zombies, two "Guard"s) get their id too, so their paths do not overwrite each other
	const label = actorLabel(actor);
	const shared = [...actors.values()].filter((d) => actorLabel(d.actor) === label).length > 1;
	return `${replay.name}_${label}${shared ? `_${actor.id}` : ''}`.replace(/[^A-Za-z0-9_\-.]/g, '_').slice(0, 64);
}

/** How the command names an actor: by name when Replay::findActor() finds this very actor with it, else by id. */
function commandActorRef(actor) {
	return actor.name !== '' && !/\s/.test(actor.name) && replay.findActor(actor.name) === actor ? actor.name : String(actor.id);
}

function renderTopathForm() {
	const form = $('#topath-form');
	form.innerHTML = '';
	$('#topath-output').innerHTML = '';
	pathOutput = null;
	const candidates = [...actors.values()].filter((d) => d.samples.some((s) => s.move));
	if (!candidates.length) {
		form.append(el('p', { class: 'muted small' }, 'No actor moved in this replay.'));
		return;
	}
	const initial = actors.get(selectedActor)?.actor ?? candidates[0].actor;
	topath = { actor: initial.id, spacing: 0.5, eye: null, name: defaultPathName(initial) };
	const select = el('select', { id: 'topath-actor' }, candidates.map((d) => el('option', { value: String(d.actor.id) }, `${actorLabel(d.actor)} (${d.actor.kind}, id ${d.actor.id})`)));
	select.value = String(topath.actor);
	const nameField = createField({ key: 'name', type: 'name', label: 'Path name', help: 'Letters, digits, _ - .' }, topath.name, (v) => { topath.name = v ?? ''; generate(); });
	select.addEventListener('change', () => {
		topath.actor = Number(select.value);
		topath.name = defaultPathName(actors.get(topath.actor).actor);
		nameField.set(topath.name);
		generate();
	});
	form.append(
		el('div', { class: 'field' }, el('label', { for: 'topath-actor' }, 'Actor'), select),
		createField({ key: 'spacing', type: 'float', label: 'Keyframe every (s)', default: 0.5, min: 0.05, max: 10, help: 'Smaller = closer to the real movement, more keyframes (0.05 - 10)' }, 0.5, (v) => { topath.spacing = v ?? 0.5; generate(); }).element,
		createField({ key: 'eye', type: 'float', label: 'Eye height', default: null, min: 0, help: 'Camera height above the feet. Empty = 1.62 for players, 85 % of the height for other entities' }, null, (v) => { topath.eye = v; generate(); }).element,
		nameField.element,
	);
	generate();
}

function generate() {
	const box = $('#topath-output');
	if (!replay || topath.actor === null) return;
	let path;
	const warnings = [];
	try {
		const spacing = Math.max(0.05, Math.min(10, Number(topath.spacing) || 0.5));
		if (spacing !== topath.spacing) warnings.push('The command accepts a spacing between 0.05 and 10 s.');
		path = replay.toCameraPath(topath.actor, topath.name || null, spacing, topath.eye);
	} catch (e) {
		box.innerHTML = '';
		box.append(el('p', { class: 'warn-text' }, e.message));
		return;
	}
	if (!isValidName(path.name)) warnings.push('The path name may only contain letters, digits, _ - . (1-64 characters).');
	if (!isValidName(replay.name)) warnings.push(`"${replay.name}" is not a replay name the server accepts, so the command says <replay>: put the name of the file in plugin_data/CinematicAPI/replays there (without .replay).`);
	generatedPath = path;
	pathLine.userData.update(path.getCurvePoints(10));
	viewport.invalidate();

	if (!pathOutput) {
		box.innerHTML = '';
		const stats = el('p', { class: 'small', id: 'topath-stats' });
		const warn = el('ul', { class: 'warn-text small', id: 'topath-warnings' });
		const actions = el('div', { class: 'row gap-sm', style: { margin: '0.5rem 0' } },
			el('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => openInEditor() }, 'Open in the Path Editor'),
			el('button', { class: 'btn btn-sm', type: 'button', onclick: () => { if (saveGenerated()) toast(`Saved "${generatedPath.name}" to your library`, 'success'); } }, 'Save to library'));
		const outputBox = el('div');
		box.append(stats, warn, actions, outputBox);
		pathOutput = outputPanel(outputBox, [
			{ id: 'json', label: 'Path JSON', lang: 'json', get: () => generatedPath.toJson(), filename: () => `${generatedPath.name}.json`, note: () => el('span', {}, 'Save as ', el('code', {}, `plugin_data/CinematicAPI/paths/${generatedPath.name}.json`), ', then /cinematic path reload.') },
			{
				id: 'command', label: 'Command', lang: 'command',
				get: () => {
					const ref = commandActorRef(actors.get(topath.actor).actor);
					// the server knows a replay by its file name (letters, digits, _ - . only); a renamed download may not be one
					const replayRef = isValidName(replay.name) ? replay.name : '<replay>';
					return `/cinematic replay topath ${replayRef} ${ref} ${generatedPath.name} ${phpRound(Math.max(0.05, Math.min(10, Number(topath.spacing) || 0.5)), 3)}\n/cinematic path play ${generatedPath.name}`;
				},
				note: () => `The replay is called "${replay.name}" here; the server knows it by its file name in plugin_data/CinematicAPI/replays (without .replay), so change it in the command if the file is named differently. The actor is named by its id when its name has spaces or is shared, and the default eye height is used.`,
			},
		], { title: 'Camera path output' });
	} else {
		pathOutput.refresh();
	}
	$('#topath-stats').textContent = `${path.keyframes.length} keyframes · ${fmt(path.getDuration())} s · ${fmt(path.getLength(), 1)} blocks`;
	const warn = $('#topath-warnings');
	warn.innerHTML = '';
	for (const w of warnings) warn.append(el('li', {}, w));
}

function saveGenerated() {
	if (!generatedPath || !isValidName(generatedPath.name)) {
		toast('Give the path a valid name first', 'error');
		return false;
	}
	return library.save('paths', generatedPath.name, generatedPath.toArray()); // false (with a toast) when the storage is full
}

function openInEditor() {
	if (!saveGenerated()) return;
	location.href = `editor.html?open=${encodeURIComponent(generatedPath.name)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Opening files

async function openFile(file) {
	if (!file) return;
	try {
		const base = file.name.replace(/\.(replay|json)$/i, '');
		const loaded = await Replay.decode(new Uint8Array(await file.arrayBuffer()), base);
		// any JSON object reads as a replay with nothing in it (a camera path, a cutscene...): say so instead
		if (!loaded.frames.length && !loaded.actors.size) throw new Error('there is nothing to play in it (no actors, no frames). Is it a .replay file from plugin_data/CinematicAPI/replays?');
		// replays loaded from the plugin's folder are named after the file
		if (isValidName(base)) loaded.name = base;
		setPlaying(false);
		prepare(loaded);
		toast(`Opened "${loaded.name}" (${clock(loaded.getDuration())})`, 'success');
	} catch (e) {
		toast(`Could not open ${file.name}: ${e.message}`, 'error', 7000);
	}
}

$('#btn-open').addEventListener('click', async () => openFile(await pickFile('.replay,.json,application/gzip,application/json')));
// the whole page takes the file (a drop next to the 3D view would otherwise make the browser open the file itself)
onFileDrop($('#main'), openFile);
$('#btn-demo').addEventListener('click', () => { setPlaying(false); prepare(new Replay(demoReplay(), 'demo_arena')); setPlaying(true); });

// ---------------------------------------------------------------------------------------------------------------
// Controls

$('#btn-play').addEventListener('click', () => setPlaying(!playing));
$('#btn-start').addEventListener('click', () => seek(0));
$('#scrub').addEventListener('input', (e) => { setPlaying(false); seek(Number(e.target.value)); });
$('#btn-frame').addEventListener('click', frame);
$('#cam-mode').addEventListener('change', () => {
	const pov = camMode() === 'pov';
	viewport.setViewCamera(pov ? pipCamera : null);
	controls.enabled = !pov;
	followAnchor = null;
	if (replay && selectedActor === null && camMode() !== 'free') toast('Select an actor first', 'error');
	update();
});

window.addEventListener('keydown', (e) => {
	const target = e.target;
	if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
	if (e.ctrlKey || e.metaKey || e.altKey || !replay) return;
	if (e.key === ' ') { e.preventDefault(); setPlaying(!playing); }
	else if (e.key === 'Home') seek(0);
	else if (e.key === 'End') seek(replay.getDuration());
	else if (e.key === 'f' || e.key === 'F') frame();
	else if (e.key === 'ArrowRight') seek(time + (e.shiftKey ? 10 : 1));
	else if (e.key === 'ArrowLeft') seek(time - (e.shiftKey ? 10 : 1));
});

// ---------------------------------------------------------------------------------------------------------------
// Demo replay: two players, a zombie and a wolf; Steve builds a wall

function demoReplay() {
	const frames = [];
	const palette = [{ name: 'minecraft:air' }, { name: 'minecraft:stone_bricks' }, { name: 'minecraft:glass' }, { name: 'minecraft:oak_planks' }];
	const initialBlocks = [];
	const wall = [];
	for (let i = 0; i < 9; i++) for (let level = 0; level < 3; level++) wall.push([-4 + i, 64 + level, 12]);
	for (const [x, y, z] of wall) initialBlocks.push([x, y, z, 0]);
	const yawOf = (dx, dz) => CameraMath.lookAt({ x: 0, y: 0, z: 0 }, { x: dx, y: 0, z: dz }).yaw;
	const r = (v) => Math.round(v * 1000) / 1000;
	let zombieDead = false;
	const DURATION = 600;
	for (let t = 0; t <= DURATION; t++) {
		const f = { t, move: {}, events: [] };
		if (t === 0) f.spawn = [1, 2, 3, 4];
		// Alex walks a circle around the centre
		const a = t / 20 * 0.42;
		const alex = [8 * Math.sin(a), 64, 8 * Math.cos(a)];
		f.move[1] = [r(alex[0]), 64, r(alex[2]), r(yawOf(Math.cos(a), -Math.sin(a))), r(5 * Math.sin(t / 30))];
		// Steve walks along the wall and places blocks
		const progress = Math.min(1, t / 420);
		const sx = -4 + progress * 8;
		f.move[2] = [r(sx), 64, 9.5, 0, 35];
		if (t > 20 && t <= 425 && t % 15 === 0) {
			const index = Math.floor((t - 21) / 15);
			if (index < wall.length) {
				const [x, y, z] = wall[(index % 9) * 3 + Math.floor(index / 9)];
				f.blocks = [[x, y, z, y === 66 ? 2 : 1]];
				f.events.push({ type: 'swing', actor: 2 });
			}
		}
		if (t === 500) f.blocks = [[0, 65, 12, 0]];
		if (t === 520) { f.blocks = [[0, 65, 12, 3]]; f.events.push({ type: 'swing', actor: 2 }); }
		if (t >= 300 && t <= 340 && (t === 300 || t === 340)) f.state = { 2: { sneaking: t === 300 } };
		// the zombie walks towards Alex until it dies
		if (!zombieDead) {
			const start = [14, 64, -14];
			const u = Math.min(1, t / 230);
			const zx = start[0] + (alex[0] - start[0]) * u * 0.9;
			const zz = start[2] + (alex[2] - start[2]) * u * 0.9;
			f.move[3] = [r(zx), 64, r(zz), r(yawOf(alex[0] - zx, alex[2] - zz)), 0];
		}
		if (t === 200 || t === 215 || t === 230) { f.events.push({ type: 'swing', actor: 1 }, { type: 'hurt', actor: 3 }); }
		if (t === 240) { f.events.push({ type: 'death', actor: 3 }); zombieDead = true; delete f.move[3]; }
		if (t === 260) f.despawn = [3];
		// the wolf follows Alex with a delay
		const b = Math.max(0, t - 30) / 20 * 0.42;
		f.move[4] = [r(7 * Math.sin(b)), 64, r(7 * Math.cos(b)), r(yawOf(Math.cos(b), -Math.sin(b))), 0];
		if (t === 20) f.events.push({ type: 'chat', actor: 1, message: "Let's build the arena!" });
		if (t === 110) f.events.push({ type: 'chat', actor: 2, message: 'On it, §7placing the wall' });
		if (t === 245) f.events.push({ type: 'chat', actor: 1, message: '§aGot him!' });
		if (t === 430) f.events.push({ type: 'chat', actor: 2, message: 'Wall done ✔' });
		if (t === 0) f.events.push({ type: 'marker', label: 'Start', data: {} });
		if (t === 240) f.events.push({ type: 'marker', label: 'Zombie defeated', data: {} });
		if (t === 430) f.events.push({ type: 'marker', label: 'Wall finished', data: {} });
		if (!f.events.length) delete f.events;
		frames.push(f);
	}
	return {
		format: 1, generator: 'CinematicAPI', name: 'demo_arena', world: 'world', origin: { x: 0, y: 64, z: 0 }, recordedAt: 1764806400,
		author: 'CinematicAPI website', description: 'Generated demo: Steve builds a wall while Alex fights a zombie', tickRate: 20, duration: DURATION,
		actors: [
			{ id: 1, kind: 'player', type: 'minecraft:player', name: 'Alex', width: 0.6, height: 1.8 },
			{ id: 2, kind: 'player', type: 'minecraft:player', name: 'Steve', width: 0.6, height: 1.8 },
			{ id: 3, kind: 'entity', type: 'minecraft:zombie', name: '', width: 0.6, height: 1.9 },
			{ id: 4, kind: 'entity', type: 'minecraft:wolf', name: '', width: 0.6, height: 0.85 },
		],
		blockPalette: palette, itemPalette: [], initialBlocks, frames,
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Start

if (new URLSearchParams(location.search).has('demo')) {
	prepare(new Replay(demoReplay(), 'demo_arena'));
} else {
	renderEmptyState();
}
