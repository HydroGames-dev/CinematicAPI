/**
 * JavaScript ports of the camera models (src/cinematic/model/*.php, ModelFactory.php) and of the update loop of
 * BaseModel::start() / tick() / send(): 20 ticks per second, a new shot every `interval` ticks computed for the end
 * of the transition and eased linearly by the client.
 *
 * Shared by the Model Builder (preview) and the Cutscene Builder (camera view). No DOM and no three.js: the caller
 * describes the world with `world = { entityState(ref, t), getPath(name) }` where entityState() returns
 * {feet, eyes, yaw, pitch} of a simulated entity ("@self" = the viewer) at model time t, and getPath() returns the
 * saved path data of a name (or null).
 */
import { CameraMath, CameraPath, Ease, Json, PlaybackMode, lerpRotation, vec, vecAdd, vecSub, vecScale } from './cinematic.js';
import { findModel } from './catalog.js';

export const TICK = 0.05; // BaseModel::TICK_SECONDS
export const EYE_HEIGHT = 1.62; // Player eye height
/** Preview length of models that run until stopped. */
export const OPEN_LENGTH = 20;

const toVec = (value, field) => Json.toVector3(value, field);
const num = (p, key, fallback) => (p[key] != null ? Json.float(p[key], key) : fallback);

/** Anchor::of(): coordinates, or an entity followed at its eyes (or feet). */
function anchor(world, value, eyeLevel = true) {
	if (Array.isArray(value) || (value && typeof value === 'object')) {
		const point = toVec(value, 'anchor');
		return { entity: null, point, resolve: () => point };
	}
	const ref = value ?? '@self';
	return { entity: ref, point: null, resolve: (now) => (eyeLevel ? world.entityState(ref, now).eyes : world.entityState(ref, now).feet) };
}

function shotLookingAt(position, target) {
	return { position, rotation: CameraMath.lookAt(position, target) };
}

function smooth(current, desired, smoothing, dt) {
	if (current === null || smoothing <= 0) return desired;
	return CameraMath.lerpVector(current, desired, CameraMath.smoothingFactor(smoothing, dt));
}

/**
 * ModelFactory::create(): builds the port of a model from its type and parameters (only the set ones).
 * Returns {type, duration, interval, clearOnFinish, clientSide?, start(ctx), compute(time, dt, now, ctx), pose?(now)}
 * where compute() returns {position, rotation} or null (= keep the camera as it is). Throws like the plugin on
 * invalid parameters.
 */
export function buildModel(type, p, world) {
	const spec = findModel(type);
	if (!spec) throw new Error(`Unknown camera model "${type}"`);
	const viewer0 = world.entityState('@self', 0);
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
			const target = anchor(world, p.target);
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
			const center = anchor(world, p.center);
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
				if (p.radius_from != null || p.radius_to != null) { radius = num(p, 'radius_from', radius); endRadius = num(p, 'radius_to', 12.0); }
				if (p.height_from != null || p.height_to != null) { height = num(p, 'height_from', height); endHeight = num(p, 'height_to', 12.0); }
				if (p.ease != null) ease = Ease.fromString(Json.string(p.ease, 'ease'));
			}
			let angle = 0;
			const progress = (time) => Ease.apply(ease, model.duration === null || model.duration <= 0 ? 1.0 : time / model.duration);
			model = {
				duration,
				anchors: [center],
				start(ctx) {
					if (spiral && model.duration === null) model.duration = 10.0;
					// start on the side of the centre where the camera currently is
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
					const s = world.entityState(ref, now);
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
					const s = world.entityState(ref, now);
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
			const target = anchor(world, p.target, false); // entities are followed at their feet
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
					const s = world.entityState(ref, now);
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
			const lookAt = p.look_at != null ? anchor(world, p.look_at) : null;
			const ease = p.ease != null ? Ease.fromString(Json.string(p.ease, 'ease')) : 'in_out_sine';
			const rotation = (value, field) => {
				if (value == null) return null;
				if (Array.isArray(value) && value.length === 2) return { yaw: Json.float(value[0], field), pitch: Json.float(value[1], field) };
				if (value && typeof value === 'object' && !Array.isArray(value) && (value.yaw != null || value.pitch != null)) {
					return { yaw: Json.float(value.yaw ?? 0, `${field}.yaw`), pitch: Json.float(value.pitch ?? 0, `${field}.pitch`) };
				}
				throw new Error(`"${field}" must be [yaw, pitch] or {"yaw": .., "pitch": ..}`);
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
			const preset = String(p.attach_preset != null ? Json.string(p.attach_preset, 'attach_preset') : 'minecraft:third_person');
			const lockOn = p.lock_on != null && Json.bool(p.lock_on, 'lock_on');
			const offset = p.entity_offset != null ? toVec(p.entity_offset, 'entity_offset') : vec(0, 0, 0);
			model = {
				entities: [ref],
				clientSide: true,
				start() {},
				compute: () => null,
				pose(now) {
					const s = world.entityState(ref, now);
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
			const name = p.path != null ? Json.string(p.path, 'path') : p.name != null ? Json.string(p.name, 'name') : '';
			const data = world.getPath(name);
			if (!data) {
				const error = new Error(name ? `The path "${name}" is not in your library. Save it in the Path Editor (or import it there) to preview it here.` : 'Enter the name of a saved path.');
				error.missingPath = true;
				throw error;
			}
			if (p.mode != null) PlaybackMode.fromString(Json.string(p.mode, 'mode'));
			const path = CameraPath.fromArray(data, name);
			if (path.keyframes.length === 0) throw new Error(`Path "${name}" has no keyframes`);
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
	if (spec.type !== 'path' && p.preset != null) Json.string(p.preset, 'preset');
	if (p.clear_on_finish != null) model.clearOnFinish = Json.bool(p.clear_on_finish, 'clear_on_finish');
	model.type = spec.type;
	return model;
}

/**
 * Runs BaseModel::start() and tick() and records the shots sent, with the pose each client transition starts from.
 * `start` is the camera pose when the model starts (default: the viewer's eyes); models that run until stopped
 * are simulated for `limit` seconds. Returns {sends, finishedAt, length}.
 */
export function simulateModel(model, world, { start = null, limit = OPEN_LENGTH } = {}) {
	const viewer0 = world.entityState('@self', 0);
	const initial = start ?? { position: viewer0.eyes, rotation: { yaw: viewer0.yaw, pitch: viewer0.pitch }, firstPerson: true };
	const ctx = { cameraPosition: initial.position, cameraRotation: initial.rotation };
	const sends = [];
	let lastRotation = null;
	const send = (shot, time, ease) => {
		let rotation = shot.rotation;
		// BaseModel::send(): keep the yaw continuous so the client never spins the long way round
		if (lastRotation !== null) rotation = { yaw: lastRotation.yaw + CameraMath.angleDelta(lastRotation.yaw, rotation.yaw), pitch: rotation.pitch };
		lastRotation = rotation;
		ctx.cameraPosition = shot.position;
		ctx.cameraRotation = rotation;
		sends.push({ time, ease, pose: { position: shot.position, rotation } });
	};

	model.start(ctx);
	const first = model.compute(0.0, 0.0, 0.0, ctx);
	if (first) send(first, 0, 0);

	// with a duration, Camera::tick() stops the model on the tick where elapsed >= duration
	let elapsed = 0.0;
	let ticksSinceUpdate = 0;
	let timeSinceUpdate = 0.0;
	let finishedAt = null;
	const end = model.duration !== null ? model.duration + 2 * TICK : limit;
	for (let tick = 1; tick * TICK <= end + 1e-9; tick++) {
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
		sends[i].from = i === 0 ? initial : poseFromSends(sends, i - 1, sends[i].time);
	}
	return { sends, finishedAt, length: finishedAt !== null ? finishedAt + 1.5 : limit, initial };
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

/**
 * Camera pose {position, rotation, fov?, firstPerson?} at model time t. After the model finished, the view goes back
 * to the viewer's eyes when clearOnFinish is set (cutscenes turn it off: the last shot stays).
 */
export function modelPoseAt(sim, model, t, world) {
	const viewer = world.entityState('@self', t);
	const firstPerson = { position: viewer.eyes, rotation: { yaw: viewer.yaw, pitch: viewer.pitch }, firstPerson: true };
	if (sim.finishedAt !== null && t >= sim.finishedAt && model.clearOnFinish) return firstPerson;
	if (model.clientSide) return model.pose(sim.finishedAt !== null ? Math.min(t, sim.finishedAt) : t);
	let index = -1;
	for (let i = 0; i < sim.sends.length && sim.sends[i].time <= t + 1e-9; i++) index = i;
	if (index < 0) return sim.initial ?? firstPerson;
	return poseFromSends(sim.sends, index, t);
}
