/**
 * Model builder: pick a camera model (ModelFactory types), fill its parameters, watch a simulated preview and copy
 * the fluent PHP, the factory call, the /cinematic model command or a cutscene event.
 *
 * The preview runs JavaScript ports of the model classes (src/cinematic/model/*.php) through the same update loop
 * as BaseModel::tick(): 20 ticks per second, a new shot every `interval` ticks computed for the end of the
 * transition and eased linearly by the client. Entities are simulated players walking on a figure eight.
 */
import { THREE, createViewport, createGround, textSprite, cameraFrustum, orient, applyCameraPose, polyline, helperLayer, frameBox } from '../scene.js';
import { CameraMath, CameraPath, Ease, Json, lerpRotation, vec, vecAdd, vecSub, vecScale, phpRound } from '../cinematic.js';
import { MODELS, findModel, parseEntityReference } from '../catalog.js';
import { modelToPhp, modelToFactoryPhp, modelToCommand, cleanParams } from '../codegen.js';
import { buildForm, createField } from '../fields.js';
import {
	initPage, el, $, clock, store, library, debounce, toast, outputPanel, libraryDialog, makeShareUrl, readHashParam, decodeShare, promptDialog, shareDialog,
} from '../ui.js';

initPage('models');

const TICK = 0.05; // BaseModel::TICK_SECONDS
const EYE_HEIGHT = 1.62; // Player eye height
const DEG = Math.PI / 180;
const OPEN_LENGTH = 20; // preview length of models that run until stopped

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

const toVec = (value, field) => Json.toVector3(value, field);

/** Anchor::of(): coordinates, or an entity followed at its eyes (or feet). */
function anchor(value, eyeLevel = true) {
	if (Array.isArray(value) || (value && typeof value === 'object')) {
		const point = toVec(value, 'anchor');
		return { entity: null, resolve: () => point };
	}
	const ref = value ?? '@self';
	return { entity: ref, resolve: (now) => (eyeLevel ? entityState(ref, now).eyes : entityState(ref, now).feet) };
}

// ---------------------------------------------------------------------------------------------------------------
// Model ports. Each returns {duration, interval, clearOnFinish, start(ctx), compute(time, dt, now)} where compute
// returns {position, rotation} or null (= keep the camera as it is).

function shotLookingAt(position, target) {
	return { position, rotation: CameraMath.lookAt(position, target) };
}

function smooth(current, desired, smoothing, dt) {
	if (current === null || smoothing <= 0) return desired;
	return CameraMath.lerpVector(current, desired, CameraMath.smoothingFactor(smoothing, dt));
}

const num = (p, key, fallback) => (p[key] != null ? Json.float(p[key], key) : fallback);

function buildModel(type, p) {
	const spec = findModel(type);
	if (!spec) throw new Error(`Unknown camera model "${type}"`);
	const viewer0 = entityState('@self', 0);
	let model;
	switch (spec.type) {
		case 'fixed': {
			const position = p.position != null ? toVec(p.position, 'position') : viewer0.eyes;
			const lookAt = p.look_at != null ? toVec(p.look_at, 'look_at') : null;
			const rotation = lookAt === null && (p.yaw != null || p.pitch != null) ? { yaw: num(p, 'yaw', viewer0.yaw), pitch: num(p, 'pitch', viewer0.pitch) } : null;
			let sent = false;
			model = {
				start() { sent = false; },
				compute(time, dt, now, ctx) {
					if (sent) return null;
					sent = true;
					if (lookAt) return shotLookingAt(position, lookAt);
					return { position, rotation: rotation ?? ctx.cameraRotation };
				},
			};
			break;
		}
		case 'target': {
			const position = p.position != null ? toVec(p.position, 'position') : viewer0.eyes;
			const target = anchor(p.target);
			const smoothing = num(p, 'smoothing', 0);
			let current = null;
			model = {
				anchors: [target],
				start() { current = null; },
				compute(time, dt, now) {
					const desired = CameraMath.lookAt(position, target.resolve(now));
					current = current === null || smoothing <= 0 ? desired : lerpRotation(current, desired, CameraMath.smoothingFactor(smoothing, dt));
					return { position, rotation: current };
				},
			};
			break;
		}
		case 'orbit':
		case 'spiral': {
			const center = anchor(p.center);
			let radius = num(p, 'radius', 6.0);
			let height = num(p, 'height', 3.0);
			let speed = num(p, 'speed', 20.0);
			if (p.clockwise != null) speed = Json.bool(p.clockwise, 'clockwise') ? Math.abs(speed) : -Math.abs(speed);
			const lookOffset = num(p, 'look_offset', 0.0);
			let duration = null;
			if (p.revolutions != null) {
				if (speed === 0) throw new Error('Set a non-zero speed before revolutions()');
				duration = Math.abs((360 * Json.float(p.revolutions, 'revolutions')) / speed);
			}
			const startAngle = p.start_angle != null ? Json.float(p.start_angle, 'start_angle') : null;
			let endRadius = 12.0;
			let endHeight = 12.0;
			let ease = 'in_out_sine';
			const spiral = spec.type === 'spiral';
			if (spiral) {
				if (p.radius_from != null || p.radius_to != null) { radius = num(p, 'radius_from', 3.0); endRadius = num(p, 'radius_to', 12.0); }
				if (p.height_from != null || p.height_to != null) { height = num(p, 'height_from', 1.0); endHeight = num(p, 'height_to', 12.0); }
				if (p.ease != null) ease = Ease.fromString(p.ease);
			}
			let angle = 0;
			const progress = (time) => Ease.apply(ease, model.duration === null || model.duration <= 0 ? 1.0 : time / model.duration);
			model = {
				duration,
				anchors: [center],
				start(ctx) {
					if (spiral && model.duration === null) model.duration = 10.0;
					angle = startAngle ?? CameraMath.lookAt(center.resolve(0), ctx.cameraPosition).yaw;
				},
				compute(time, dt, now) {
					const c = center.resolve(now);
					const r = spiral ? CameraMath.lerp(radius, endRadius, progress(time)) : radius;
					const h = spiral ? CameraMath.lerp(height, endHeight, progress(time)) : height;
					const position = CameraMath.orbitPoint(c, r, angle + speed * time, h);
					return shotLookingAt(position, vecAdd(c, vec(0, lookOffset, 0)));
				},
			};
			break;
		}
		case 'follow': {
			const ref = p.entity ?? '@self';
			const distance = num(p, 'distance', 5.0);
			const height = num(p, 'height', 2.0);
			const side = num(p, 'side', 0.0);
			const lookHeight = p.look_height != null ? Json.float(p.look_height, 'look_height') : null;
			const smoothing = num(p, 'smoothing', 8.0);
			const fixedYaw = p.fixed_yaw != null ? Json.float(p.fixed_yaw, 'fixed_yaw') : null;
			let current = null;
			let resolvedLookHeight = EYE_HEIGHT;
			model = {
				entities: [ref],
				start() { current = null; resolvedLookHeight = lookHeight ?? EYE_HEIGHT; },
				compute(time, dt, now) {
					const s = entityState(ref, now);
					const yaw = fixedYaw ?? s.yaw;
					const back = vecScale(CameraMath.horizontalDirection(yaw), -distance);
					const right = vecScale(CameraMath.horizontalDirection(yaw + 90.0), side);
					const desired = vecAdd(vecAdd(vecAdd(s.feet, back), right), vec(0, height, 0));
					current = smooth(current, desired, smoothing, dt);
					return shotLookingAt(current, vecAdd(s.feet, vec(0, resolvedLookHeight, 0)));
				},
			};
			break;
		}
		case 'shoulder': {
			const ref = p.entity ?? '@self';
			const distance = num(p, 'distance', 2.5);
			const side = num(p, 'side', 0.8);
			const height = num(p, 'height', 0.2);
			const smoothing = num(p, 'smoothing', 12.0);
			let current = null;
			model = {
				entities: [ref],
				start() { current = null; },
				compute(time, dt, now) {
					const s = entityState(ref, now);
					const look = CameraMath.direction(s.yaw, s.pitch);
					const right = vecScale(CameraMath.horizontalDirection(s.yaw + 90.0), side);
					const desired = vecAdd(vecAdd(vecSub(s.eyes, vecScale(look, distance)), right), vec(0, height, 0));
					current = smooth(current, desired, smoothing, dt);
					return shotLookingAt(current, vecAdd(s.eyes, vecScale(look, 32)));
				},
			};
			break;
		}
		case 'fixed_angle':
		case 'topdown':
		case 'isometric':
		case 'sidescroller': {
			const d = spec.sim;
			const target = anchor(p.target, false); // entities are followed at their feet
			const yaw = num(p, 'yaw', d.yaw);
			const pitch = num(p, 'pitch', d.pitch);
			const distance = num(p, 'distance', d.distance);
			const smoothing = num(p, 'smoothing', d.smoothing);
			const lockY = p.lock_y != null ? Json.float(p.lock_y, 'lock_y') : null;
			let current = null;
			model = {
				anchors: [target],
				start() { current = null; },
				compute(time, dt, now) {
					let desired = vecSub(target.resolve(now), vecScale(CameraMath.direction(yaw, pitch), distance));
					if (lockY !== null) desired = vec(desired.x, lockY, desired.z);
					current = smooth(current, desired, smoothing, dt);
					return { position: current, rotation: { yaw, pitch } };
				},
			};
			break;
		}
		case 'pov': {
			const ref = p.entity ?? '@self';
			const behind = num(p, 'behind', 0.0);
			const offset = p.offset != null ? toVec(p.offset, 'offset') : vec(0, 0, 0);
			model = {
				entities: [ref],
				start() {},
				compute(time, dt, now) {
					const s = entityState(ref, now);
					let position = vecAdd(s.eyes, offset);
					if (behind !== 0) position = vecSub(position, vecScale(CameraMath.direction(s.yaw, s.pitch), behind));
					return { position, rotation: { yaw: s.yaw, pitch: s.pitch } };
				},
			};
			break;
		}
		case 'dolly':
		case 'crane': {
			let from;
			let to;
			if (spec.type === 'dolly') {
				from = p.from != null ? toVec(p.from, 'from') : null;
				if (p.to == null) throw new Error('Missing required parameter "to"');
				to = toVec(p.to, 'to');
			} else {
				const base = p.base != null ? toVec(p.base, 'base') : viewer0.eyes;
				from = vecAdd(base, vec(0, num(p, 'from_height', 0.0), 0));
				to = vecAdd(base, vec(0, num(p, 'to_height', 10.0), 0));
			}
			const lookAt = p.look_at != null ? anchor(p.look_at) : null;
			const ease = p.ease != null ? Ease.fromString(p.ease) : 'in_out_sine';
			const rotation = (value, field) => {
				if (value == null) return null;
				if (Array.isArray(value)) return { yaw: Json.float(value[0], field), pitch: Json.float(value[1], field) };
				return { yaw: Json.float(value.yaw ?? 0, field), pitch: Json.float(value.pitch ?? 0, field) };
			};
			const toRotation = spec.type === 'dolly' ? rotation(p.to_rotation, 'to_rotation') : null;
			const fromRotation = toRotation !== null ? rotation(p.from_rotation, 'from_rotation') : null;
			let resolvedFrom = null;
			let resolvedFromRotation = null;
			model = {
				duration: 5.0,
				anchors: lookAt ? [lookAt] : [],
				start(ctx) {
					resolvedFrom = from ?? ctx.cameraPosition;
					resolvedFromRotation = fromRotation ?? ctx.cameraRotation;
				},
				compute(time, dt, now) {
					const t = model.duration === null || model.duration <= 0 ? 1.0 : time / model.duration;
					const u = Ease.apply(ease, t);
					const position = CameraMath.lerpVector(resolvedFrom ?? to, to, u);
					if (lookAt) return shotLookingAt(position, lookAt.resolve(now));
					const start = resolvedFromRotation ?? { yaw: 0, pitch: 0 };
					return { position, rotation: lerpRotation(start, toRotation ?? start, u) };
				},
				track: () => [resolvedFrom ?? from ?? viewer0.eyes, to],
			};
			break;
		}
		case 'attach': {
			// client-side attachment: approximated here (the real camera is positioned by the client's preset)
			const ref = p.entity ?? '@self';
			const preset = String(p.attach_preset ?? 'minecraft:third_person');
			const lockOn = p.lock_on != null && Json.bool(p.lock_on, 'lock_on');
			const offset = p.entity_offset != null ? toVec(p.entity_offset, 'entity_offset') : vec(0, 0, 0);
			model = {
				entities: [ref],
				clientSide: true,
				start() {},
				compute: () => null,
				pose(now) {
					const s = entityState(ref, now);
					const pivot = vecAdd(s.eyes, offset);
					const look = CameraMath.direction(s.yaw, s.pitch);
					const front = /front/.test(preset);
					const position = vecAdd(pivot, vecScale(look, front ? 4 : -4));
					if (front || lockOn) return shotLookingAt(position, pivot);
					return { position, rotation: { yaw: s.yaw, pitch: s.pitch } };
				},
			};
			break;
		}
		case 'path': {
			const name = p.path ?? p.name ?? '';
			const data = library.get('paths', name);
			if (!data) throw new Error(name ? `The path "${name}" is not in your library. Save it in the Path Editor (or import it there) to preview it here.` : 'Enter the name of a saved path.');
			const path = CameraPath.fromArray(data);
			if (path.keyframes.length === 0) throw new Error(`The path "${name}" has no keyframes.`);
			const speed = Math.max(0.01, num(p, 'speed', 1.0));
			const loop = p.loop != null ? Json.bool(p.loop, 'loop') : path.loop;
			const length = path.getDuration();
			model = {
				duration: loop ? null : length / speed,
				clientSide: true,
				path,
				start() {},
				compute: () => null,
				pose(now) {
					let t = now * speed;
					if (loop && length > 0) t %= length;
					const sample = path.sample(Math.min(t, length));
					return { position: sample.position, rotation: sample.rotation, fov: sample.fov };
				},
			};
			break;
		}
		default:
			throw new Error(`No preview for "${type}"`);
	}

	// ModelFactory::applyCommon()
	model.duration ??= null;
	model.interval = 1;
	model.clearOnFinish = true;
	if (spec.type !== 'path' && p.duration != null) model.duration = Json.float(p.duration, 'duration');
	if (p.interval != null) model.interval = Math.max(1, Json.int(p.interval, 'interval'));
	if (p.clear_on_finish != null) model.clearOnFinish = Json.bool(p.clear_on_finish, 'clear_on_finish');
	model.type = spec.type;
	return model;
}

// ---------------------------------------------------------------------------------------------------------------
// BaseModel::start() / tick() / send() → list of shots with their client transitions

function simulate(model) {
	const viewer0 = entityState('@self', 0);
	const ctx = { cameraPosition: viewer0.eyes, cameraRotation: { yaw: viewer0.yaw, pitch: viewer0.pitch } };
	const sends = [];
	let lastRotation = null;
	const send = (shot, time, ease) => {
		let rotation = shot.rotation;
		if (lastRotation !== null) rotation = { yaw: lastRotation.yaw + CameraMath.angleDelta(lastRotation.yaw, rotation.yaw), pitch: rotation.pitch };
		lastRotation = rotation;
		ctx.cameraPosition = shot.position;
		ctx.cameraRotation = rotation;
		sends.push({ time, ease, pose: { position: shot.position, rotation } });
	};

	model.start(ctx);
	const first = model.compute(0.0, 0.0, 0.0, ctx);
	if (first) send(first, 0, 0);

	// with a duration, Camera::tickModel() stops the model on the tick where elapsed >= duration
	let elapsed = 0.0;
	let ticksSinceUpdate = 0;
	let timeSinceUpdate = 0.0;
	let finishedAt = null;
	const limit = model.duration !== null ? model.duration + 2 * TICK : OPEN_LENGTH;
	for (let tick = 1; tick * TICK <= limit + 1e-9; tick++) {
		const now = tick * TICK;
		elapsed += TICK;
		timeSinceUpdate += TICK;
		const finished = model.duration !== null && elapsed >= model.duration;
		if (++ticksSinceUpdate >= model.interval || finished) {
			const step = model.interval * TICK;
			let target = elapsed + step;
			if (model.duration !== null) target = Math.min(target, model.duration);
			const shot = model.compute(target, timeSinceUpdate, now, ctx);
			if (shot) send(shot, now, step);
			ticksSinceUpdate = 0;
			timeSinceUpdate = 0.0;
		}
		if (finished) { finishedAt = now; break; }
	}
	// the pose each transition starts from
	for (let i = 0; i < sends.length; i++) {
		sends[i].from = i === 0 ? { position: viewer0.eyes, rotation: { yaw: viewer0.yaw, pitch: viewer0.pitch } } : poseFromSends(sends, i - 1, sends[i].time);
	}
	return { sends, finishedAt, length: finishedAt !== null ? finishedAt + 1.5 : OPEN_LENGTH };
}

function poseFromSends(sends, index, t) {
	const s = sends[index];
	if (!s.ease) return s.pose;
	const u = Math.max(0, Math.min(1, (t - s.time) / s.ease));
	if (u >= 1) return s.pose;
	const from = s.from;
	return {
		position: CameraMath.lerpVector(from.position, s.pose.position, u),
		rotation: { yaw: from.rotation.yaw + (s.pose.rotation.yaw - from.rotation.yaw) * u, pitch: from.rotation.pitch + (s.pose.rotation.pitch - from.rotation.pitch) * u },
	};
}

/** Camera pose at time t: {position, rotation, firstPerson}. */
function poseAt(sim, model, t) {
	const viewer = entityState('@self', t);
	const firstPerson = { position: viewer.eyes, rotation: { yaw: viewer.yaw, pitch: viewer.pitch }, firstPerson: true };
	if (sim.finishedAt !== null && t >= sim.finishedAt && model.clearOnFinish) return firstPerson;
	if (model.clientSide) return model.pose(sim.finishedAt !== null ? Math.min(t, sim.finishedAt) : t);
	let index = -1;
	for (let i = 0; i < sim.sends.length && sim.sends[i].time <= t + 1e-9; i++) index = i;
	if (index < 0) return firstPerson;
	return poseFromSends(sim.sends, index, t);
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

/** Blocky player figure facing +Z (yaw 0) with a head that pitches. */
function playerFigure(shirt, label) {
	const group = new THREE.Group();
	const material = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
	const box = (w, h, d, color, x, y, z) => {
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color));
		mesh.position.set(x, y, z);
		group.add(mesh);
		return mesh;
	};
	box(0.24, 0.75, 0.25, 0x2f3f8f, -0.125, 0.375, 0);
	box(0.24, 0.75, 0.25, 0x2f3f8f, 0.125, 0.375, 0);
	box(0.5, 0.72, 0.26, shirt, 0, 1.11, 0);
	box(0.2, 0.7, 0.24, 0xc99a74, -0.36, 1.1, 0);
	box(0.2, 0.7, 0.24, 0xc99a74, 0.36, 1.1, 0);
	const head = new THREE.Group();
	head.position.set(0, EYE_HEIGHT - 0.15, 0);
	const skull = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material(0xc99a74));
	skull.position.set(0, 0.15, 0);
	const hair = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.52), material(0x3b2a1e));
	hair.position.set(0, 0.36, -0.01);
	const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.02), material(0x1d2a5a));
	eyes.position.set(0, 0.16, 0.255);
	head.add(skull, hair, eyes);
	group.add(head);
	const tag = textSprite(label, { size: 0.32 });
	tag.position.set(0, 2.35, 0);
	group.add(tag);
	group.userData = { head, tag };
	return group;
}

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

function placeFigure(figure, s) {
	figure.position.set(s.feet.x, s.feet.y, s.feet.z);
	figure.rotation.y = -s.yaw * DEG;
	figure.userData.head.rotation.x = Math.max(-89, Math.min(89, s.pitch)) * DEG;
}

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
	if (otherRef) {
		const tag = figures.other.userData.tag;
		figures.other.remove(tag);
		tag.userData.dispose?.();
		const replacement = textSprite(entityLabel(otherRef), { size: 0.32 });
		replacement.position.copy(tag.position);
		figures.other.add(replacement);
		figures.other.userData.tag = replacement;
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
		const points = model.path.getCurvePoints ? model.path.getCurvePoints(12) : [];
		if (points.length) markerGroup.add(helperLayer(polyline(points, new THREE.LineBasicMaterial({ color: 0x7ee0a1, transparent: true, opacity: 0.5 }))));
	}
}

function renderPose() {
	const t = time;
	placeFigure(figures.viewer, entityState('@self', t));
	if (otherRef) placeFigure(figures.other, entityState(otherRef, t));
	const pose = sim && model ? poseAt(sim, model, t) : null;
	const visible = !!pose;
	frustum.visible = visible && !pose.firstPerson && !lookThrough;
	cameraDot.visible = frustum.visible;
	// hide your own head in first person, like the game
	figures.viewer.userData.head.visible = !(pose?.firstPerson) || !(pipOn || lookThrough);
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
	const stats = [];
	if (model) {
		stats.push(model.duration !== null ? `stops after ${phpRound(model.duration, 2)} s` : model.type === 'attach' ? 'client-side, until stopped' : 'runs until stopped');
		if (!model.clientSide) stats.push(`${sim.sends.length} shots sent${model.interval > 1 ? ` (every ${model.interval} ticks)` : ''}`);
	}
	$('#model-stats').textContent = `${spec.className} · ${stats.join(' · ')}`;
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
	if (spec.type === 'spiral' && p.radius_to != null && p.radius_from == null) notes.push('Only radius_to is set: ModelFactory starts the radius at 3 (not at 6).');
	if (spec.type === 'spiral' && p.height_to != null && p.height_from == null) notes.push('Only height_to is set: ModelFactory starts the height at 1 (not at 3).');
	if (spec.type === 'attach') notes.push('The client moves this camera itself: the preview only approximates its presets.');
	if (spec.type === 'path') notes.push('The preview samples the path smoothly; "keyframe" and "spline" modes send fewer, longer transitions in game.');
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
			const spec = findModel(state.type);
			const p = cleanParams(params());
			const text = 'Add this object to the "events" list of a cutscene file, or build the whole cutscene in the Cutscene Builder.';
			if (spec.type !== 'path' && p.duration == null) {
				return el('div', {}, text, el('ul', { class: 'warn-text' }, el('li', {}, 'Set "duration": cutscenes only count params.duration when they work out their length' + (spec.intrinsicDuration ? ` (the model's own ${spec.intrinsicDuration} s are ignored)` : '') + '.')));
			}
			return text;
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
	viewport.setPip(pipOn && !on);
	pipEl.hidden = !pipOn || on;
	renderPose();
}
function setPip(on) {
	pipOn = on;
	$('#btn-pip').setAttribute('aria-pressed', String(on));
	$('#btn-pip').classList.toggle('active', on);
	viewport.setPip(on && !lookThrough);
	pipEl.hidden = !on || lookThrough;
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
