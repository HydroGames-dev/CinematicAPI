/**
 * Camera of a cutscene at any time, for the Cutscene Builder's game screen: replays the camera events (camera shots,
 * models, paths, clear) and teleports in order, like CutscenePlayer runs them.
 *
 * The world is a flat preview world. The watching player ("@self") stands still where the cutscene teleports them
 * (or at `viewer`); other entity references are players standing still next to them. Models run through the ports
 * of modelsim.js with clear_on_finish turned off, like ModelAction does. Player presets (third person, follow orbit,
 * boom...) are placed like the client places them (presetCamera() of modelsim.js) and paths play in their playback
 * mode (PathPlaybackPreview of cinematic.js). Blocks do not push a third-person camera closer: the preview world
 * is flat.
 *
 * Three-free so the self-test can run it in Node.
 */
import { CameraMath, CameraPath, Ease, Json, PathPlaybackPreview, PlaybackMode, vec, vecAdd, vecScale } from './cinematic.js';
import { findModel, parseEntityReference } from './catalog.js';
import { buildModel, simulateModel, modelPoseAt, presetCamera, resolvePreset, EYE_HEIGHT, PLAYER_HEIGHT } from './modelsim.js';

/** Presets the client switches to without a transition ("The Camera System": eased transitions to them are not allowed). */
const NO_EASE_PRESETS = ['minecraft:first_person', 'minecraft:third_person', 'minecraft:third_person_front'];

const CAMERA_EVENTS = new Set(['camera', 'model', 'path', 'clear']);
/** Model parameters that name a point the camera looks at or moves around. */
const SUBJECT_KEYS = ['center', 'target', 'look_at', 'base'];
/** Longest stretch a model that runs until stopped is simulated for. */
const MAX_MODEL_SECONDS = 600;

const num = (value, fallback) => {
	const n = Number(value);
	return value == null || value === '' || !Number.isFinite(n) ? fallback : n;
};
const toVec = (value) => {
	try {
		return value == null ? null : Json.toVector3(value);
	} catch {
		return null;
	}
};

/**
 * Where the preview puts the watching player's feet when the user did not choose: where a teleport at the start
 * puts them, else below the first point the camera looks at or moves around, else below the first camera position,
 * else 0, 64, 0.
 */
export function previewViewerFeet(events) {
	const teleport = events.find((e) => e.type === 'teleport' && e.time <= 0.05 && toVec(e.data.position));
	if (teleport) return toVec(teleport.data.position);
	const below = (p) => vec(Math.floor(p.x), Math.floor(p.y - EYE_HEIGHT), Math.floor(p.z));
	for (const event of events) {
		if (event.type === 'camera' && toVec(event.data.lookAt)) return below(toVec(event.data.lookAt));
		if (event.type === 'model') {
			for (const key of SUBJECT_KEYS) {
				const point = toVec(event.data.params?.[key]);
				if (point) return below(point);
			}
		}
	}
	for (const event of events) {
		if (event.type === 'camera' && toVec(event.data.position)) return below(toVec(event.data.position));
		if (event.type === 'model') {
			for (const key of ['position', 'from', 'to']) {
				const point = toVec(event.data.params?.[key]);
				if (point) return below(point);
			}
		}
	}
	return vec(0, 64, 0);
}

/**
 * Builds the camera track of a cutscene.
 * `events`: Cutscene.getEvents() ({time, type, data}, sorted). Options: `viewer` = {feet, yaw, pitch} at the start,
 * `duration` = the cutscene length, `resolvePath(name)` = CameraPath of the library or null,
 * `getPathData(name)` = raw path data of the library or null (for "path" models), `presets` = custom preset
 * definitions (config.yml keys) besides the bundled ones.
 *
 * Returns {poseAt(t), entityAt(ref, t), others, targets}: poseAt gives {position, rotation, fov (null = unchanged),
 * firstPerson, event, note}; `others` are the entity references besides the viewer; `targets` the fixed points
 * the camera looks at or moves around.
 */
export function cutsceneCamera(events, { viewer, duration, resolvePath = () => null, getPathData = () => null, presets = [] }) {
	// the watching player: where they stand, changed by teleports
	const states = [{ time: -Infinity, feet: viewer.feet, yaw: viewer.yaw ?? 0, pitch: viewer.pitch ?? 0 }];
	for (const event of events) {
		if (event.type !== 'teleport') continue;
		const feet = toVec(event.data.position);
		if (!feet) continue;
		const previous = states[states.length - 1];
		states.push({ time: event.time, feet, yaw: num(event.data.yaw, previous.yaw), pitch: num(event.data.pitch, previous.pitch) });
	}

	// other referenced entities stand still around the viewer's first position, facing them
	const others = [];
	const targets = [];
	for (const event of events) {
		if (event.type === 'camera' && toVec(event.data.lookAt)) targets.push(toVec(event.data.lookAt));
		if (event.type !== 'model') continue;
		const spec = findModel(event.data.model);
		const params = event.data.params ?? {};
		for (const field of spec?.params ?? []) {
			const value = params[field.key];
			if ((field.type === 'entity' || field.type === 'anchor') && typeof value === 'string' && parseEntityReference(value).kind !== 'viewer' && !others.includes(value)) others.push(value);
			if (SUBJECT_KEYS.includes(field.key) && value != null && typeof value === 'object' && toVec(value)) targets.push(toVec(value));
		}
	}

	function viewerAt(t) {
		let state = states[0];
		for (const s of states) if (s.time <= t) state = s;
		return state;
	}

	function entityAt(ref, t) {
		const index = parseEntityReference(ref).kind === 'viewer' ? -1 : others.indexOf(String(ref));
		const me = viewerAt(t);
		let feet = me.feet;
		let yaw = me.yaw;
		let pitch = me.pitch;
		if (index >= 0) {
			const home = states[0].feet;
			const angle = 0.9 + index * 2.4;
			feet = vec(home.x + 5 * Math.sin(angle), home.y, home.z + 5 * Math.cos(angle));
			yaw = CameraMath.lookAt(feet, home).yaw;
			pitch = 0;
		}
		return { feet, eyes: vec(feet.x, feet.y + EYE_HEIGHT, feet.z), yaw, pitch, eyeHeight: EYE_HEIGHT, height: PLAYER_HEIGHT };
	}

	const firstPerson = (t) => {
		const s = entityAt('@self', t);
		return { position: s.eyes, rotation: { yaw: s.yaw, pitch: s.pitch }, fov: null, firstPerson: true };
	};

	// one segment per camera event; each starts from the pose the camera had just before it
	const cameraEvents = events.filter((e) => CAMERA_EVENTS.has(e.type));
	const segments = [];
	const poseAt = (t) => {
		let segment = null;
		for (const s of segments) if (s.start <= t) segment = s;
		if (segment === null || t >= duration) return { ...firstPerson(t), event: null, note: null };
		return { fov: null, note: null, ...segment.pose(t), event: segment.event };
	};
	cameraEvents.forEach((event, i) => {
		const from = poseAt(event.time);
		const next = cameraEvents[i + 1]?.time ?? duration;
		const pose = segmentFor(event, from, Math.max(0.05, Math.min(MAX_MODEL_SECONDS, next - event.time)));
		segments.push({ start: event.time, event, pose });
	});

	function segmentFor(event, from, length) {
		const d = event.data;
		const hold = (note) => () => ({ position: from.position, rotation: from.rotation, firstPerson: from.firstPerson, note });
		switch (event.type) {
			case 'clear':
				return (t) => firstPerson(t);
			case 'camera':
				return (t) => shotPose(d, t - event.time, from, t);
			case 'path': {
				let path = null;
				try {
					path = d.path !== null && typeof d.path === 'object' ? CameraPath.fromArray(d.path) : resolvePath(d.path);
				} catch {
					path = null;
				}
				if (!path) return hold(typeof d.path === 'string' && d.path !== '' ? `"${d.path}" is not in your library: no preview` : 'No path: the event does nothing');
				if (path.keyframes.length === 0) return hold('The path has no keyframes');
				const speed = Math.max(0.01, num(d.speed, 1));
				let mode = PlaybackMode.SMOOTH;
				try { mode = PlaybackMode.fromString(d.mode ?? 'smooth'); } catch { /* invalid: smooth */ }
				// PathAction: PathPlayback in its mode, clear_on_finish off (the last pose stays when it ends)
				const playback = new PathPlaybackPreview(path, mode, { speed, maxSeconds: MAX_MODEL_SECONDS });
				return (t) => {
					const pose = playback.poseAt(t - event.time);
					return { position: pose.position, rotation: pose.rotation, fov: pose.fov ?? null, firstPerson: false };
				};
			}
			case 'model': {
				const world = { entityState: (ref, local) => entityAt(ref, event.time + local), getPath: getPathData, presets };
				try {
					const model = buildModel(String(d.model ?? ''), d.params ?? {}, world);
					model.clearOnFinish = false;
					const sim = simulateModel(model, world, { start: { position: from.position, rotation: from.rotation }, limit: length + 0.1 });
					return (t) => {
						const pose = modelPoseAt(sim, model, t - event.time, world);
						return { ...pose, firstPerson: false, note: pose.notes?.length ? pose.notes.join('; ') : null };
					};
				} catch (e) {
					return hold(`No preview: ${e.message}`);
				}
			}
			default:
				return hold(null);
		}
	}

	/** CameraAction: Shot::toInstruction() with the client's ease from the current camera. */
	function shotPose(d, age, from, t) {
		const preset = resolvePreset(typeof d.preset === 'string' ? d.preset : 'minecraft:free', presets);
		const target = presetPose(preset, d, t);
		let ease = null;
		try { ease = d.ease != null ? Ease.fromString(d.ease) : null; } catch { ease = null; }
		const easeTime = num(d.easeTime, 1);
		if (ease === null || easeTime <= 0 || age >= easeTime || NO_EASE_PRESETS.includes(preset.base)) return target;
		const u = Ease.apply(ease, age / easeTime);
		const position = vecAdd(from.position, vecScale(vec(target.position.x - from.position.x, target.position.y - from.position.y, target.position.z - from.position.z), u));
		const facing = preset.base === 'minecraft:free' ? toVec(d.lookAt) : null;
		const rotation = facing ? CameraMath.lookAt(position, facing) : {
			yaw: from.rotation.yaw + (target.rotation.yaw - from.rotation.yaw) * u,
			pitch: from.rotation.pitch + (target.rotation.pitch - from.rotation.pitch) * u,
		};
		return { ...target, position, rotation, firstPerson: false };
	}

	/** Where the client puts the camera for a shot's preset (presetCamera() of modelsim.js), around the viewer. */
	function presetPose(preset, d, t) {
		const me = entityAt('@self', t);
		if (preset.base === 'minecraft:first_person') return firstPerson(t);
		const pose = presetCamera(preset, me, { rotation: d.rotation, position: d.position, entityOffset: d.entityOffset, viewOffset: d.viewOffset, facing: d.lookAt });
		return { position: pose.position, rotation: pose.rotation, firstPerson: false, note: pose.notes.length ? pose.notes.join('; ') : null };
	}

	return { poseAt, entityAt, others, targets };
}
