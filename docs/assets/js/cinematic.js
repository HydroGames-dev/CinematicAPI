/**
 * CinematicAPI core library for the browser (and Node).
 *
 * A faithful JavaScript port of the PHP plugin's maths and data formats:
 *  - src/cinematic/camera/Ease.php             -> Ease
 *  - src/cinematic/math/CameraMath.php         -> CameraMath (+ Rotation helpers)
 *  - src/cinematic/path/*.php                  -> Keyframe, CameraPath, Interpolation, PlaybackMode, PathGenerator,
 *                                                 PathPlaybackPreview (PathPlayback.php + what the client shows)
 *  - src/cinematic/replay/Replay.php (subset)  -> Replay (parsing + toCameraPath)
 *  - src/cinematic/util/Json.php / Colors.php  -> Json, Colors
 *
 * Every formula, default value and JSON key mirrors the PHP code, so a path sampled here is the path the
 * server plays. This file has no DOM dependency: it is also imported by the Node self-test (docs/tests).
 *
 * Conventions (Minecraft):
 *  - yaw 0 = south (+Z), 90 = west (-X), 180 = north (-Z), 270 = east (+X)
 *  - pitch -90 = straight up, 0 = horizon, 90 = straight down
 *  - vectors are plain objects {x, y, z}
 */

// ---------------------------------------------------------------------------------------------------------------
// Small helpers

/** PHP-compatible round(): half away from zero, with PHP's "pre-rounding" to 15 significant digits. */
export function phpRound(value, precision = 0) {
	if (!Number.isFinite(value)) return value;
	const factor = 10 ** precision;
	const scaled = Number((Math.abs(value) * factor).toPrecision(15));
	const result = Math.round(scaled) / factor;
	return value < 0 ? -result : result;
}

/** PHP fmod(): the result has the sign of the dividend, exactly like JavaScript's % operator. */
export const fmod = (a, b) => a % b;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const DEG = Math.PI / 180;

export const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const vecAdd = (a, b) => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const vecSub = (a, b) => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const vecScale = (a, s) => vec(a.x * s, a.y * s, a.z * s);
export const vecDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vecCopy = (a) => (a == null ? null : vec(a.x, a.y, a.z));

// ---------------------------------------------------------------------------------------------------------------
// Json (src/cinematic/util/Json.php): lenient readers, rounded writers

export const Json = {
	fromVector3(v, precision = 4) {
		return { x: phpRound(v.x, precision), y: phpRound(v.y, precision), z: phpRound(v.z, precision) };
	},
	fromVector2(v, precision = 4) {
		return { x: phpRound(v.x, precision), y: phpRound(v.y, precision) };
	},
	/** Accepts {"x","y","z"} or [x, y, z]. */
	toVector3(value, field = 'vector') {
		if (Array.isArray(value) && value.length === 3) {
			return vec(Json.float(value[0], field), Json.float(value[1], field), Json.float(value[2], field));
		}
		if (value && typeof value === 'object' && !Array.isArray(value) && value.x != null && value.y != null && value.z != null) {
			return vec(Json.float(value.x, field), Json.float(value.y, field), Json.float(value.z, field));
		}
		throw new Error(`"${field}" must be {"x":..,"y":..,"z":..} or [x, y, z]`);
	},
	toVector3OrNull(value, field = 'vector') {
		return value == null ? null : Json.toVector3(value, field);
	},
	toVector2(value, field = 'vector') {
		if (Array.isArray(value) && value.length === 2) {
			return { x: Json.float(value[0], field), y: Json.float(value[1], field) };
		}
		if (value && typeof value === 'object' && value.x != null && value.y != null) {
			return { x: Json.float(value.x, field), y: Json.float(value.y, field) };
		}
		throw new Error(`"${field}" must be {"x":..,"y":..} or [x, y]`);
	},
	float(value, field = 'value') {
		if (typeof value === 'number' && Number.isFinite(value)) return value;
		if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
		throw new Error(`"${field}" must be a number`);
	},
	floatOrNull(value, field = 'value') {
		return value == null ? null : Json.float(value, field);
	},
	int(value, field = 'value') {
		return Math.trunc(Json.float(value, field));
	},
	string(value, field = 'value') {
		if (typeof value === 'string') return value;
		if (typeof value === 'number') return String(value);
		throw new Error(`"${field}" must be a string`);
	},
	bool(value, field = 'value') {
		if (typeof value === 'boolean') return value;
		if (value === 1 || value === 0) return value === 1; // JSON 1.0 / 0.0 decode to the same numbers
		if (typeof value === 'string') {
			switch (value.trim().toLowerCase()) {
				case 'true': case 'yes': case 'on': case '1': return true;
				case 'false': case 'no': case 'off': case '0': return false;
			}
		}
		throw new Error(`"${field}" must be true or false`);
	},
	array(value, field = 'value') {
		if (value === null || typeof value !== 'object') throw new Error(`"${field}" must be an object or list`);
		return value;
	},
};

/** PHP's array_is_list() for decoded JSON: arrays are lists, and so is an empty object ({} decodes to []). */
export function isJsonList(value) {
	if (Array.isArray(value)) return true;
	return value !== null && typeof value === 'object' && Object.keys(value).length === 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Ease (src/cinematic/camera/Ease.php)

/** Every curve, in the declaration order of the PHP enum (used by Ease::fromOrdinal for 1.x files). */
export const EASES = [
	'linear', 'spring',
	'in_quad', 'out_quad', 'in_out_quad',
	'in_cubic', 'out_cubic', 'in_out_cubic',
	'in_quart', 'out_quart', 'in_out_quart',
	'in_quint', 'out_quint', 'in_out_quint',
	'in_sine', 'out_sine', 'in_out_sine',
	'in_expo', 'out_expo', 'in_out_expo',
	'in_circ', 'out_circ', 'in_out_circ',
	'in_bounce', 'out_bounce', 'in_out_bounce',
	'in_back', 'out_back', 'in_out_back',
	'in_elastic', 'out_elastic', 'in_out_elastic',
	'inverse_lerp',
];

function bounceOut(t) {
	const n1 = 7.5625;
	const d1 = 2.75;
	if (t < 1 / d1) return n1 * t * t;
	if (t < 2 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
	if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
	t -= 2.625 / d1;
	return n1 * t * t + 0.984375;
}

const EASE_FUNCTIONS = {
	linear: (t) => t,
	inverse_lerp: (t) => t,
	spring: (t) => 1 - Math.cos(t * Math.PI * 4.5) * Math.exp(-6 * t),

	in_quad: (t) => t * t,
	out_quad: (t) => 1 - (1 - t) * (1 - t),
	in_out_quad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),

	in_cubic: (t) => t ** 3,
	out_cubic: (t) => 1 - Math.pow(1 - t, 3),
	in_out_cubic: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - Math.pow(-2 * t + 2, 3) / 2),

	in_quart: (t) => t ** 4,
	out_quart: (t) => 1 - Math.pow(1 - t, 4),
	in_out_quart: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2),

	in_quint: (t) => t ** 5,
	out_quint: (t) => 1 - Math.pow(1 - t, 5),
	in_out_quint: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2),

	in_sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
	out_sine: (t) => Math.sin((t * Math.PI) / 2),
	in_out_sine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,

	in_expo: (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
	out_expo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
	in_out_expo: (t) => {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		if (t < 0.5) return Math.pow(2, 20 * t - 10) / 2;
		return (2 - Math.pow(2, -20 * t + 10)) / 2;
	},

	in_circ: (t) => 1 - Math.sqrt(1 - t * t),
	out_circ: (t) => Math.sqrt(1 - Math.pow(t - 1, 2)),
	in_out_circ: (t) => (t < 0.5
		? (1 - Math.sqrt(1 - Math.pow(2 * t, 2))) / 2
		: (Math.sqrt(1 - Math.pow(-2 * t + 2, 2)) + 1) / 2),

	in_bounce: (t) => 1 - bounceOut(1 - t),
	out_bounce: (t) => bounceOut(t),
	in_out_bounce: (t) => (t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceOut(2 * t - 1)) / 2),

	in_back: (t) => 2.70158 * t ** 3 - 1.70158 * t * t,
	out_back: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
	in_out_back: (t) => (t < 0.5
		? (Math.pow(2 * t, 2) * ((2.5949095 + 1) * 2 * t - 2.5949095)) / 2
		: (Math.pow(2 * t - 2, 2) * ((2.5949095 + 1) * (t * 2 - 2) + 2.5949095) + 2) / 2),

	in_elastic: (t) => {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * ((2 * Math.PI) / 3));
	},
	out_elastic: (t) => {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
	},
	in_out_elastic: (t) => {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		if (t < 0.5) return -(Math.pow(2, 20 * t - 10) * Math.sin((20 * t - 11.125) * ((2 * Math.PI) / 4.5))) / 2;
		return (Math.pow(2, -20 * t + 10) * Math.sin((20 * t - 11.125) * ((2 * Math.PI) / 4.5))) / 2 + 1;
	},
};

export const Ease = {
	LINEAR: 'linear',
	values: EASES,

	/** Evaluates a curve. t is clamped to 0..1; back/elastic/spring curves overshoot on purpose. */
	apply(name, t) {
		const fn = EASE_FUNCTIONS[name];
		if (!fn) throw new Error(`Unknown ease "${name}"`);
		return fn(clamp(t, 0, 1));
	},

	/** "in_out_sine" -> "In Out Sine" (Ease::getDisplayName()). */
	displayName(name) {
		return name.split('_').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
	},

	/** "in_out_sine" -> "IN_OUT_SINE" (the PHP enum case name). */
	caseName(name) {
		return name.toUpperCase();
	},

	/** Ease::tryFromString(): accepts in_out_sine, inOutSine, easeInOutSine, IN-OUT-SINE, "in out sine". */
	tryFromString(name) {
		if (typeof name !== 'string') return null;
		let normalized = name.trim();
		normalized = normalized.replace(/([a-z])([A-Z])/g, '$1_$2');
		normalized = normalized.replace(/[\s-]+/g, '_').toLowerCase();
		if (normalized.startsWith('ease_')) normalized = normalized.slice(5);
		return EASES.includes(normalized) ? normalized : null;
	},

	fromString(name) {
		const ease = Ease.tryFromString(name);
		if (ease === null) throw new Error(`Unknown ease "${name}". Valid values: ${EASES.join(', ')}`);
		return ease;
	},

	/** Old integer constants of CinematicAPI 1.x files. */
	fromOrdinal(ordinal) {
		return EASES[ordinal] ?? 'linear';
	},

	/** Whether the curve leaves the 0..1 range. */
	overshoots(name) {
		return /back|elastic|spring/.test(name);
	},
};

// ---------------------------------------------------------------------------------------------------------------
// CameraMath (src/cinematic/math/CameraMath.php) + Rotation helpers

export const CameraMath = {
	/** Rotation {yaw, pitch} needed to look from `from` towards `to`. */
	lookAt(from, to) {
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const dz = to.z - from.z;
		const horizontal = Math.sqrt(dx * dx + dz * dz);
		if (horizontal < 1.0e-9 && Math.abs(dy) < 1.0e-9) return { yaw: 0, pitch: 0 };
		const yaw = horizontal < 1.0e-9 ? 0.0 : Math.atan2(dz, dx) / DEG - 90.0;
		const pitch = -Math.atan2(dy, horizontal) / DEG;
		return { yaw: CameraMath.wrapDegrees(yaw), pitch };
	},

	/** Unit direction vector of a yaw/pitch (Entity::getDirectionVector()). */
	direction(yaw, pitch) {
		const y = -Math.sin(pitch * DEG);
		const xz = Math.cos(pitch * DEG);
		return vec(-xz * Math.sin(yaw * DEG), y, xz * Math.cos(yaw * DEG));
	},

	horizontalDirection(yaw) {
		return vec(-Math.sin(yaw * DEG), 0.0, Math.cos(yaw * DEG));
	},

	/** Point on a horizontal circle; angle 0 = south (+Z), increasing like yaw. */
	orbitPoint(center, radius, angleDegrees, height = 0.0) {
		const rad = angleDegrees * DEG;
		return vec(center.x - Math.sin(rad) * radius, center.y + height, center.z + Math.cos(rad) * radius);
	},

	/** Wraps an angle into (-180, 180]. */
	wrapDegrees(angle) {
		angle = fmod(angle, 360.0);
		if (angle <= -180.0) angle += 360.0;
		else if (angle > 180.0) angle -= 360.0;
		return angle;
	},

	clampPitch(pitch) {
		return clamp(pitch, -90.0, 90.0);
	},

	angleDelta(from, to) {
		return CameraMath.wrapDegrees(to - from);
	},

	lerpAngle(from, to, t) {
		return from + CameraMath.angleDelta(from, to) * t;
	},

	lerp(a, b, t) {
		return a + (b - a) * t;
	},

	lerpVector(a, b, t) {
		return vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
	},

	unwrapAngles(angles) {
		const result = [];
		let previous = null;
		for (const angle of angles) {
			const value = previous === null ? angle : previous + CameraMath.angleDelta(previous, angle);
			result.push(value);
			previous = value;
		}
		return result;
	},

	/** Uniform Catmull-Rom between p1 and p2. */
	catmullRom(p0, p1, p2, p3, t) {
		const t2 = t * t;
		const t3 = t2 * t;
		return 0.5 * (
			(2 * p1) +
			(-p0 + p2) * t +
			(2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
			(-p0 + 3 * p1 - 3 * p2 + p3) * t3
		);
	},

	catmullRomVector(p0, p1, p2, p3, t) {
		return vec(
			CameraMath.catmullRom(p0.x, p1.x, p2.x, p3.x, t),
			CameraMath.catmullRom(p0.y, p1.y, p2.y, p3.y, t),
			CameraMath.catmullRom(p0.z, p1.z, p2.z, p3.z, t),
		);
	},

	/** Frame-rate independent exponential smoothing factor (0 sharpness = no smoothing). */
	smoothingFactor(sharpness, deltaSeconds) {
		if (sharpness <= 0.0) return 1.0;
		return 1.0 - Math.exp(-sharpness * deltaSeconds);
	},
};

/** Rotation::lerp(): shortest way for yaw, linear pitch. */
export function lerpRotation(a, b, t) {
	return { yaw: CameraMath.lerpAngle(a.yaw, b.yaw, t), pitch: a.pitch + (b.pitch - a.pitch) * t };
}

// ---------------------------------------------------------------------------------------------------------------
// Enums

export const Interpolation = {
	LINEAR: 'linear',
	CATMULL_ROM: 'catmull_rom',
	STEP: 'step',
	values: ['catmull_rom', 'linear', 'step'],
	labels: { catmull_rom: 'Smooth curve (Catmull-Rom)', linear: 'Straight lines', step: 'Cuts (no movement)' },
	fromString(name) {
		switch (String(name).trim().toLowerCase()) {
			case 'linear': case 'line': case 'straight': return 'linear';
			case 'catmull_rom': case 'catmull-rom': case 'catmullrom': case 'catmull': case 'smooth': case 'spline': case 'curve': return 'catmull_rom';
			case 'step': case 'cut': case 'cuts': case 'none': return 'step';
			default: throw new Error(`Unknown interpolation "${name}" (use linear, catmull_rom or step)`);
		}
	},
};

export const PlaybackMode = {
	SMOOTH: 'smooth',
	KEYFRAME: 'keyframe',
	SPLINE: 'spline',
	values: ['smooth', 'keyframe', 'spline'],
	descriptions: {
		smooth: 'Server samples the path every tick (recommended: every interpolation, look-at and FOV).',
		keyframe: 'One camera instruction per keyframe; curves are flattened to straight lines.',
		spline: 'Experimental native client spline; smoothest, ignores FOV.',
	},
	fromString(name) {
		switch (String(name).trim().toLowerCase()) {
			case 'smooth': case 'server': case 'sampled': return 'smooth';
			case 'keyframe': case 'keyframes': case 'native': case 'ease': return 'keyframe';
			case 'spline': case 'client': return 'spline';
			default: throw new Error(`Unknown playback mode "${name}" (use smooth, keyframe or spline)`);
		}
	},
};

export const ShakeType = {
	values: ['rotational', 'positional'],
	fromString(name) {
		switch (String(name).toLowerCase()) {
			case 'positional': case 'position': case 'pos': return 'positional';
			case 'rotational': case 'rotation': case 'rot': return 'rotational';
			default: throw new Error(`Unknown shake type "${name}" (use positional or rotational)`);
		}
	},
};

// ---------------------------------------------------------------------------------------------------------------
// Keyframe (src/cinematic/path/Keyframe.php)

export class Keyframe {
	/**
	 * `duration` = seconds to travel FROM the previous keyframe TO this one, `hold` = seconds to stay here,
	 * `ease` shapes the movement arriving here. The camera looks at `lookAt` when set, otherwise yaw/pitch.
	 */
	constructor(position, { yaw = 0.0, pitch = 0.0, lookAt = null, duration = 2.0, hold = 0.0, ease = 'linear', fov = null, label = '' } = {}) {
		this.position = vecCopy(position);
		this.yaw = yaw;
		this.pitch = CameraMath.clampPitch(pitch); // clamped like the PHP constructor
		this.lookAt = vecCopy(lookAt);
		this.duration = Math.max(0.0, duration);
		this.hold = Math.max(0.0, hold);
		this.ease = ease;
		this.fov = fov;
		this.label = label;
	}

	/** Keyframe::rotation(): sets yaw/pitch, clamping the pitch. */
	setRotation(yaw, pitch) {
		this.yaw = yaw;
		this.pitch = CameraMath.clampPitch(pitch);
		return this;
	}

	setDuration(seconds) { this.duration = Math.max(0.0, seconds); return this; }

	setHold(seconds) { this.hold = Math.max(0.0, seconds); return this; }

	/** Effective rotation: towards lookAt if set, otherwise yaw/pitch. */
	getRotation() {
		if (this.lookAt !== null) return CameraMath.lookAt(this.position, this.lookAt);
		return { yaw: this.yaw, pitch: this.pitch };
	}

	translate(offset) {
		this.position = vecAdd(this.position, offset);
		if (this.lookAt !== null) this.lookAt = vecAdd(this.lookAt, offset);
		return this;
	}

	copy() {
		return new Keyframe(this.position, {
			yaw: this.yaw, pitch: this.pitch, lookAt: this.lookAt, duration: this.duration, hold: this.hold,
			ease: this.ease, fov: this.fov, label: this.label,
		});
	}

	/** Keyframe::toArray(): exact keys, order and rounding of the PHP serializer. */
	toArray() {
		const data = {
			position: Json.fromVector3(this.position),
			yaw: phpRound(this.yaw, 3),
			pitch: phpRound(this.pitch, 3),
			duration: phpRound(this.duration, 3),
			hold: phpRound(this.hold, 3),
			ease: this.ease,
		};
		if (this.lookAt !== null) data.lookAt = Json.fromVector3(this.lookAt);
		if (this.fov !== null) data.fov = this.fov;
		if (this.label !== '') data.label = this.label;
		return data;
	}

	/** Keyframe::fromArray(): current format and 1.x waypoints ({"easeTime", "easeType": int}). */
	static fromArray(data) {
		let ease = 'linear';
		const rawEase = data.ease ?? data.easeType ?? null;
		if (typeof rawEase === 'string') ease = Ease.fromString(rawEase);
		else if (typeof rawEase === 'number' && Number.isInteger(rawEase)) ease = Ease.fromOrdinal(rawEase);
		const label = data.label ?? data.name ?? '';
		return new Keyframe(Json.toVector3(data.position ?? null, 'position'), {
			yaw: Json.float(data.yaw ?? 0.0, 'yaw'),
			pitch: Json.float(data.pitch ?? 0.0, 'pitch'),
			lookAt: Json.toVector3OrNull(data.lookAt ?? null, 'lookAt'),
			duration: Json.float(data.duration ?? data.easeTime ?? 2.0, 'duration'),
			hold: Json.float(data.hold ?? 0.0, 'hold'),
			ease,
			fov: Json.floatOrNull(data.fov ?? null, 'fov'),
			label: typeof label === 'string' ? label : '',
		});
	}
}

// ---------------------------------------------------------------------------------------------------------------
// CameraPath (src/cinematic/path/CameraPath.php)

export class CameraPath {
	static FORMAT = 'cinematic:path';
	static VERSION = 2;
	static DEFAULT_FOV = 70.0;
	static DEFAULT_PRESET = 'minecraft:free';

	constructor(name = 'path') {
		this.name = name;
		/** @type {Keyframe[]} */
		this.keyframes = [];
		this.interpolation = Interpolation.CATMULL_ROM;
		this.loop = false;
		this.world = null;
		this.preset = CameraPath.DEFAULT_PRESET;
		this.author = '';
		this.description = '';
	}

	static create(name = 'path') { return new CameraPath(name); }

	// --- fluent builder (same names as PHP) ---
	setInterpolation(interpolation) { this.interpolation = Interpolation.fromString(interpolation); return this; }
	setLoop(loop = true) { this.loop = loop; return this; }

	add(...keyframes) { this.keyframes.push(...keyframes); return this; }

	/** CameraPath::point(position, yaw, pitch, duration = 2, ease = linear, hold = 0) */
	point(position, yaw = 0.0, pitch = 0.0, duration = 2.0, ease = 'linear', hold = 0.0) {
		return this.add(new Keyframe(position, { yaw, pitch, duration, hold, ease }));
	}

	/** CameraPath::lookingAt(position, lookAt, duration = 2, ease = linear, hold = 0) */
	lookingAt(position, lookAt, duration = 2.0, ease = 'linear', hold = 0.0) {
		return this.add(new Keyframe(position, { lookAt, duration, hold, ease }));
	}

	insert(index, keyframe) {
		index = clamp(index, 0, this.keyframes.length);
		this.keyframes.splice(index, 0, keyframe);
		return this;
	}

	remove(index) {
		const removed = this.keyframes[index] ?? null;
		if (removed !== null) this.keyframes.splice(index, 1);
		return removed;
	}

	move(from, to) {
		const keyframe = this.remove(from);
		if (keyframe !== null) this.insert(to, keyframe);
		return this;
	}

	count() { return this.keyframes.length; }

	// --- timing ---

	/** Whether keyframe `index` has an outgoing segment. */
	hasSegment(index) {
		const n = this.keyframes.length;
		return index < n - 1 || (this.loop && n > 1);
	}

	/** Duration of the segment leaving keyframe `index` (= the next keyframe's duration). */
	getSegmentDuration(index) {
		if (!this.hasSegment(index)) return 0.0;
		return this.keyframes[(index + 1) % this.keyframes.length].duration;
	}

	/** Total playback time in seconds, including holds. */
	getDuration() {
		let total = 0.0;
		this.keyframes.forEach((keyframe, index) => { total += keyframe.hold + this.getSegmentDuration(index); });
		return total;
	}

	/** Time at which the camera reaches each keyframe. */
	getKeyframeTimes() {
		const times = [];
		let t = 0.0;
		this.keyframes.forEach((keyframe, index) => {
			times.push(t);
			t += keyframe.hold + this.getSegmentDuration(index);
		});
		return times;
	}

	/** Recomputes every duration so the camera travels at a constant speed (blocks per second). */
	setSpeed(blocksPerSecond) {
		if (blocksPerSecond <= 0) throw new Error('Speed must be positive');
		const n = this.keyframes.length;
		for (let i = 0; i < n; ++i) {
			if (this.hasSegment(i)) this.keyframes[(i + 1) % n].setDuration(this.getSegmentLength(i) / blocksPerSecond);
		}
		return this;
	}

	/** Scales the travel durations (not holds) so the whole path lasts `seconds`. */
	setTotalDuration(seconds) {
		let holds = 0.0;
		let travel = 0.0;
		const n = this.keyframes.length;
		for (let i = 0; i < n; ++i) {
			holds += this.keyframes[i].hold;
			travel += this.getSegmentDuration(i);
		}
		if (travel <= 0) return this;
		const factor = Math.max(0.0, seconds - holds) / travel;
		for (let i = 0; i < n; ++i) {
			if (this.hasSegment(i)) {
				const next = this.keyframes[(i + 1) % n];
				next.setDuration(next.duration * factor);
			}
		}
		return this;
	}

	// --- sampling ---

	/**
	 * Where the camera is, and where it looks, at a time (seconds).
	 * @returns {{position: {x:number,y:number,z:number}, rotation: {yaw:number,pitch:number}, fov: number|null, keyframe: number, segmentProgress: number}}
	 */
	sample(time) {
		const n = this.keyframes.length;
		if (n === 0) throw new Error('Cannot sample an empty path');
		if (n === 1) return this.keyframeSample(0, 0.0);
		const total = this.getDuration();
		if (this.loop && total > 0) {
			time = fmod(time, total);
			if (time < 0) time += total;
		} else {
			time = clamp(time, 0.0, total);
		}

		let t = 0.0;
		for (let i = 0; i < n; ++i) {
			const hold = this.keyframes[i].hold;
			if (time <= t + hold) return this.keyframeSample(i, 0.0);
			t += hold;
			if (!this.hasSegment(i)) return this.keyframeSample(i, 0.0);
			const duration = this.getSegmentDuration(i);
			if (duration > 0 && time <= t + duration) return this.segmentSample(i, (i + 1) % n, (time - t) / duration);
			t += duration;
		}
		return this.keyframeSample(this.loop ? 0 : n - 1, 0.0);
	}

	sampleProgress(progress) {
		return this.sample(progress * this.getDuration());
	}

	keyframeSample(index, progress) {
		const keyframe = this.keyframes[index];
		return { position: vecCopy(keyframe.position), rotation: keyframe.getRotation(), fov: keyframe.fov, keyframe: index, segmentProgress: progress };
	}

	neighbor(index, direction) {
		const n = this.keyframes.length;
		const result = index + direction;
		if (this.loop) return ((result % n) + n) % n;
		return clamp(result, 0, n - 1);
	}

	segmentSample(from, to, local) {
		if (this.interpolation === Interpolation.STEP) {
			// cut to the next keyframe once its arrival time is reached
			return local >= 1.0 ? this.keyframeSample(to, 0.0) : this.keyframeSample(from, local);
		}
		const a = this.keyframes[from];
		const b = this.keyframes[to];
		const u = Ease.apply(b.ease, local);
		const position = this.interpolatePosition(from, to, u);

		let rotation;
		if (a.lookAt !== null && b.lookAt !== null) {
			rotation = CameraMath.lookAt(position, CameraMath.lerpVector(a.lookAt, b.lookAt, u));
		} else if (this.interpolation === Interpolation.CATMULL_ROM) {
			const r0 = this.keyframes[this.neighbor(from, -1)].getRotation();
			const r1 = a.getRotation();
			const r2 = b.getRotation();
			const r3 = this.keyframes[this.neighbor(to, 1)].getRotation();
			// make the four yaws continuous around r1 so the spline never spins the long way
			const y1 = r1.yaw;
			const y0 = y1 + CameraMath.angleDelta(y1, r0.yaw);
			const y2 = y1 + CameraMath.angleDelta(y1, r2.yaw);
			const y3 = y2 + CameraMath.angleDelta(r2.yaw, r3.yaw);
			rotation = {
				yaw: CameraMath.catmullRom(y0, y1, y2, y3, u),
				pitch: CameraMath.clampPitch(CameraMath.catmullRom(r0.pitch, r1.pitch, r2.pitch, r3.pitch, u)),
			};
		} else {
			rotation = lerpRotation(a.getRotation(), b.getRotation(), u);
		}

		const fovA = a.fov;
		const fovB = b.fov;
		const fov = fovA === null && fovB === null ? null : CameraMath.lerp(fovA ?? CameraPath.DEFAULT_FOV, fovB ?? CameraPath.DEFAULT_FOV, u);
		return { position, rotation, fov, keyframe: from, segmentProgress: u };
	}

	interpolatePosition(from, to, u) {
		const p1 = this.keyframes[from].position;
		const p2 = this.keyframes[to].position;
		if (this.interpolation === Interpolation.CATMULL_ROM) {
			const p0 = this.keyframes[this.neighbor(from, -1)].position;
			const p3 = this.keyframes[this.neighbor(to, 1)].position;
			return CameraMath.catmullRomVector(p0, p1, p2, p3, u);
		}
		return CameraMath.lerpVector(p1, p2, u);
	}

	/** Approximate length of the segment leaving keyframe `index` (straight distance for step paths). */
	getSegmentLength(index, resolution = 16) {
		if (!this.hasSegment(index)) return 0.0;
		const to = (index + 1) % this.keyframes.length;
		let length = 0.0;
		let previous = this.interpolatePosition(index, to, 0.0);
		for (let i = 1; i <= resolution; ++i) {
			const point = this.interpolatePosition(index, to, i / resolution);
			length += vecDistance(point, previous);
			previous = point;
		}
		return length;
	}

	getLength(resolution = 16) {
		let length = 0.0;
		for (let i = 0; i < this.keyframes.length; ++i) length += this.getSegmentLength(i, resolution);
		return length;
	}

	/**
	 * Geometry of the curve (independent of timing) for drawing: `resolution` points per segment.
	 * For step paths the straight connections are returned (the camera cuts along them).
	 */
	getCurvePoints(resolution = 24) {
		const n = this.keyframes.length;
		if (n === 0) return [];
		if (n === 1) return [vecCopy(this.keyframes[0].position)];
		const points = [vecCopy(this.keyframes[0].position)];
		for (let i = 0; i < n; ++i) {
			if (!this.hasSegment(i)) break;
			const to = (i + 1) % n;
			if (this.interpolation === Interpolation.STEP) {
				points.push(vecCopy(this.keyframes[to].position));
				continue;
			}
			for (let s = 1; s <= resolution; ++s) points.push(this.interpolatePosition(i, to, s / resolution));
		}
		return points;
	}

	/**
	 * CameraPath::buildSplineData(), the content of toSplineInstruction(): the curve (keyframe positions, the first
	 * again when looping), progress keys {value, time, ease} and rotation keys {pitch, yaw, time, ease}. A hold adds
	 * a second key with the same value at its end (linear).
	 */
	buildSplineData(timeScale = 1.0) {
		const count = this.keyframes.length;
		const curve = this.keyframes.map((k) => vecCopy(k.position));
		const closes = this.loop && count > 1;
		if (closes) curve.push(vecCopy(this.keyframes[0].position));
		// unwrapped yaws (350 -> 370, not 350 -> 10): the client blends the raw values
		const rawYaws = this.keyframes.map((k) => k.getRotation().yaw);
		if (closes) rawYaws.push(rawYaws[0]);
		const yaws = CameraMath.unwrapAngles(rawYaws);
		const segments = Math.max(1, curve.length - 1);
		const progress = [];
		const rotations = [];
		let t = 0.0;
		this.keyframes.forEach((keyframe, index) => {
			const value = index / segments;
			const { pitch } = keyframe.getRotation();
			const yaw = yaws[index];
			progress.push({ value, time: t * timeScale, ease: keyframe.ease });
			rotations.push({ pitch, yaw, time: t * timeScale, ease: keyframe.ease });
			if (keyframe.hold > 0) {
				t += keyframe.hold;
				progress.push({ value, time: t * timeScale, ease: Ease.LINEAR });
				rotations.push({ pitch, yaw, time: t * timeScale, ease: Ease.LINEAR });
			}
			t += this.getSegmentDuration(index);
		});
		if (closes) {
			const first = this.keyframes[0];
			progress.push({ value: 1.0, time: t * timeScale, ease: first.ease });
			rotations.push({ pitch: first.getRotation().pitch, yaw: yaws[count], time: t * timeScale, ease: first.ease });
		}
		return { curve, progress, rotations };
	}

	// --- transformations ---

	/** Moves the whole path (positions and look-at points). */
	translate(offset) {
		for (const keyframe of this.keyframes) keyframe.translate(offset);
		return this;
	}

	/** Copy travelling in the opposite direction (port of CameraPath::reversed()). */
	reversed() {
		const copy = this.copy();
		const old = this.keyframes;
		const n = old.length;
		const reversed = [...old].reverse().map((k) => k.copy());
		for (let k = 1; k < n; ++k) {
			const source = old[n - k];
			reversed[k].setDuration(source.duration);
			reversed[k].ease = source.ease;
		}
		if (n > 0) {
			// the closing segment of a loop (last -> first) is the original closing segment, travelled backwards
			reversed[0].setDuration(old[0].duration);
			reversed[0].ease = old[0].ease;
		}
		copy.keyframes = reversed;
		return copy;
	}

	copy(name = null) {
		const copy = new CameraPath(name ?? this.name);
		copy.interpolation = this.interpolation;
		copy.loop = this.loop;
		copy.world = this.world;
		copy.preset = this.preset;
		copy.author = this.author;
		copy.description = this.description;
		copy.keyframes = this.keyframes.map((k) => k.copy());
		return copy;
	}

	/** Axis-aligned bounds of keyframe positions (and look-at points). */
	getBounds(includeLookAt = true) {
		if (this.keyframes.length === 0) return null;
		const min = vec(Infinity, Infinity, Infinity);
		const max = vec(-Infinity, -Infinity, -Infinity);
		const grow = (p) => {
			min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z);
			max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z);
		};
		for (const k of this.keyframes) {
			grow(k.position);
			if (includeLookAt && k.lookAt) grow(k.lookAt);
		}
		return { min, max, center: vecScale(vecAdd(min, max), 0.5) };
	}

	// --- serialization ---

	/** CameraPath::toArray(): the exact JSON structure the plugin writes. */
	toArray() {
		const data = {
			format: CameraPath.FORMAT,
			version: CameraPath.VERSION,
			name: this.name,
			interpolation: this.interpolation,
			loop: this.loop,
			preset: this.preset,
		};
		if (this.world !== null) data.world = this.world;
		if (this.author !== '' || this.description !== '') data.meta = { author: this.author, description: this.description };
		data.keyframes = this.keyframes.map((k) => k.toArray());
		return data;
	}

	/** CameraPath::fromArray(): current format, [x,y,z] vectors and CinematicAPI 1.x waypoint lists. */
	static fromArray(data, fallbackName = 'path') {
		// `$data !== [] && array_is_list($data)`: "[]" and "{}" are an empty path, not a 1.x waypoint list
		if (isJsonList(data) && Object.keys(data).length > 0) {
			const path = new CameraPath(fallbackName);
			path.interpolation = Interpolation.LINEAR;
			const list = Array.isArray(data) ? data : [];
			list.forEach((waypoint, index) => path.add(Keyframe.fromArray(Json.array(waypoint, `waypoint #${index}`))));
			return path;
		}
		const name = data.name ?? fallbackName;
		const path = new CameraPath(typeof name === 'string' && name !== '' ? name : fallbackName);
		if (data.interpolation != null) path.interpolation = Interpolation.fromString(Json.string(data.interpolation, 'interpolation'));
		path.loop = data.loop != null && Json.bool(data.loop, 'loop');
		if (typeof data.world === 'string') path.world = data.world;
		if (typeof data.preset === 'string') path.preset = data.preset;
		if (data.meta && typeof data.meta === 'object') {
			path.author = typeof data.meta.author === 'string' ? data.meta.author : '';
			path.description = typeof data.meta.description === 'string' ? data.meta.description : '';
		}
		const keyframes = Json.array(data.keyframes ?? [], 'keyframes');
		Object.values(keyframes).forEach((keyframe, index) => {
			try {
				path.add(Keyframe.fromArray(Json.array(keyframe, 'keyframe')));
			} catch (e) {
				throw new Error(`Keyframe #${index + 1}: ${e.message}`);
			}
		});
		return path;
	}

	/** Pretty JSON with 4-space indentation (like PHP's JSON_PRETTY_PRINT). */
	toJson(pretty = true) {
		return JSON.stringify(this.toArray(), null, pretty ? 4 : undefined);
	}

	static fromJson(json, fallbackName = 'path') {
		let data;
		try {
			data = JSON.parse(json);
		} catch (e) {
			throw new Error(`Invalid JSON: ${e.message}`);
		}
		return CameraPath.fromArray(Json.array(data, 'path'), fallbackName);
	}
}

// ---------------------------------------------------------------------------------------------------------------
// PathPlaybackPreview: a path as the player sees it in each playback mode (src/cinematic/path/PathPlayback.php and
// what the game client does with the instructions it sends)

const PLAYBACK_TICK = 0.05; // BaseModel::TICK_SECONDS, the server tick

/**
 * Camera pose of `PathPlayback` at `t` seconds (real time) after it started, for a playback mode:
 *  - smooth: every tick the server sends the sample one tick ahead, eased linearly over that tick, so the camera
 *    follows path.sample(t * speed).
 *  - keyframe: PathPlayback's ticks are replayed: a cut to the first keyframe, then one eased "set" per keyframe,
 *    sent on the first tick at or after the time the camera leaves the previous keyframe, with the arriving
 *    keyframe's ease and the segment duration (speed applied); the first keyframe is left on the start tick. The
 *    client eases from wherever the camera is: positions move in straight lines, yaw and pitch are interpolated as
 *    sent (PathPlayback keeps the yaw continuous for that) and the FOV runs on its own channel.
 *    Step paths cut on the tick each keyframe is reached (and back to the first one when a loop wraps).
 *  - spline: a cut to the first sample, then the client plays CameraPath::toSplineInstruction() (buildSplineData()):
 *    progress and rotation keys are eased with the key they arrive at, and the progress (0..1) is a position on a
 *    uniform Catmull-Rom curve through the keyframes, with unwrapped yaws. It is sent with the playback speed (key
 *    times / speed), again when a loop wraps, and the server stops after getDuration() / speed. Only the first
 *    keyframe's FOV is applied (the cut).
 * When a playback that changed the FOV stops, the FOV eases back to the player's own in 0.3 s (PathPlayback::stop()).
 * The last pose stays after the end (cutscenes; models clear the camera, see modelsim.js).
 *
 * The Bedrock documentation does not say which curve the client uses for an instruction without a spline type, nor
 * how it interpolates rotation keys: Catmull-Rom (the curve of the Script API's CatmullRomSpline, "passes through
 * all" its control points, with the end points repeated) and a plain eased lerp of the sent values are used.
 */
export class PathPlaybackPreview {
	/**
	 * `speed`: PathPlayback::speed() (0.01 or more), `loop`: PathPlayback::loop() (null = the path's own setting),
	 * `maxSeconds`: how long a looping playback is simulated for.
	 */
	constructor(path, mode = PlaybackMode.SMOOTH, { speed = 1.0, loop = null, maxSeconds = 3600 } = {}) {
		this.path = path;
		this.mode = PlaybackMode.fromString(mode);
		this.speed = Math.max(0.01, speed);
		this.loop = loop ?? path.loop;
		this.duration = path.getDuration();
		this.maxTicks = Math.ceil(maxSeconds / PLAYBACK_TICK);
		this.times = path.getKeyframeTimes();
		this.spline = this.mode === PlaybackMode.SPLINE ? path.buildSplineData() : null;
		this.hasFov = path.keyframes.some((k) => k.fov !== null);
		/** Real time of the tick PathPlayback::tick() returns false on (the camera model stops), null while looping. */
		this.finishedAt = null;
		if (!this.loop || this.duration <= 0) {
			const step = PLAYBACK_TICK * this.speed;
			if (this.duration / step > 1.0e6) {
				this.finishedAt = Math.ceil(this.duration / step) * PLAYBACK_TICK;
			} else {
				let time = 0.0;
				let tick = 0;
				do {
					tick++;
					time += step;
				} while (time < this.duration);
				this.finishedAt = tick * PLAYBACK_TICK;
			}
		}
		this.sim = null;
	}

	/** {position, rotation, fov} at `t` seconds (fov null = the player's own / unchanged). */
	poseAt(t) {
		const path = this.path;
		if (path.keyframes.length === 0) return null;
		t = Math.max(0.0, t);
		if (this.mode === PlaybackMode.SMOOTH) {
			let local = t * this.speed;
			if (this.loop && this.duration > 0) local = fmod(local, this.duration);
			const sample = path.sample(Math.min(local, this.duration));
			let fov = sample.fov;
			if (this.finishedAt !== null && this.hasFov && t >= this.finishedAt) {
				const u = (t - this.finishedAt) / 0.3;
				fov = u >= 1 ? null : CameraMath.lerp(path.sample(this.duration).fov ?? CameraPath.DEFAULT_FOV, CameraPath.DEFAULT_FOV, u);
			}
			return { position: sample.position, rotation: sample.rotation, fov };
		}
		this.run(t);
		const fov = this.fovAt(t);
		if (this.mode === PlaybackMode.SPLINE) {
			const starts = this.sim.splines;
			let start = starts[0];
			for (const s of starts) if (s <= t + 1.0e-9) start = s;
			// the spline is sent with the playback speed (toSplineInstruction(ease, speed)): key times / speed
			return { ...this.splinePose(Math.min((t - start) * this.speed, this.duration)), fov };
		}
		const pose = this.setPoseAt(t);
		return { position: pose.position, rotation: pose.rotation, fov };
	}

	/** Points to draw the path the camera travels in this mode (`resolution` points per segment). */
	curvePoints(resolution = 24) {
		const path = this.path;
		const n = path.keyframes.length;
		if (this.mode === PlaybackMode.SMOOTH || n < 2) return path.getCurvePoints(resolution);
		if (this.mode === PlaybackMode.SPLINE) {
			const curve = this.spline.curve;
			const points = [vecCopy(curve[0])];
			for (let segment = 0; segment < curve.length - 1; segment++) {
				for (let s = 1; s <= resolution; s++) points.push(splinePoint(curve, (segment + s / resolution) / (curve.length - 1)));
			}
			return points;
		}
		// keyframe mode: where the camera actually goes over one playback (cuts for step paths)
		if (path.interpolation === Interpolation.STEP) return path.getCurvePoints(resolution);
		const end = Math.min(this.maxTicks * PLAYBACK_TICK, this.finishedAt !== null ? this.finishedAt + PLAYBACK_TICK : this.duration / this.speed + PLAYBACK_TICK);
		this.run(end);
		const count = Math.max(2, resolution * n);
		const times = [];
		for (let i = 0; i <= count; i++) times.push((end * i) / count);
		for (const set of this.sim.sets) {
			if (set.time <= end) times.push(set.time);
			if (set.easeTime > 0 && set.time + set.easeTime <= end) times.push(set.time + set.easeTime);
		}
		times.sort((a, b) => a - b);
		return times.map((time) => this.setPoseAt(time).position);
	}

	// --- server side (PathPlayback::start() and tick()) ---

	/** Simulates the server ticks up to `t` seconds. */
	run(t) {
		const path = this.path;
		let sim = this.sim;
		if (sim === null) {
			sim = this.sim = { tick: 0, time: 0.0, nextKeyframe: 0, nextDeparture: 0, loops: 0, lastYaw: null, lastFov: null, fovChanged: false, done: false, sets: [], fovs: [], splines: [] };
			this.sendSample(0.0, path.sample(0.0), 0.0);
			if (this.mode === PlaybackMode.SPLINE) sim.splines.push(0.0);
			this.fireKeyframes(0.0);
			if (this.mode === PlaybackMode.KEYFRAME) this.sendKeyframeDepartures(0.0);
		}
		while (!sim.done && sim.tick < this.maxTicks && (sim.tick + 1) * PLAYBACK_TICK <= t + 1.0e-9) {
			const now = ++sim.tick * PLAYBACK_TICK;
			sim.time += PLAYBACK_TICK * this.speed;
			if (sim.time >= this.duration) {
				if (this.loop && this.duration > 0) {
					this.fireKeyframes(now);
					sim.time = fmod(sim.time, this.duration);
					sim.nextKeyframe = 0;
					sim.nextDeparture = 0;
					sim.loops++;
					if (this.mode === PlaybackMode.SPLINE) sim.splines.push(now);
				} else {
					sim.time = this.duration;
					this.fireKeyframes(now);
					if (this.mode !== PlaybackMode.SPLINE) this.sendSample(now, path.sample(this.duration), PLAYBACK_TICK);
					sim.done = true;
					// PathPlayback::stop(): resetFov(0.3)
					if (sim.fovChanged) sim.fovs.push({ time: now, fov: null, ease: Ease.LINEAR, easeTime: 0.3, from: this.fovAt(now) });
					break;
				}
			}
			this.fireKeyframes(now);
			if (this.mode === PlaybackMode.KEYFRAME) this.sendKeyframeDepartures(now);
		}
	}

	fireKeyframes(now) {
		const sim = this.sim;
		while (sim.nextKeyframe < this.times.length && sim.time >= this.times[sim.nextKeyframe]) {
			const index = sim.nextKeyframe++;
			if (this.mode === PlaybackMode.KEYFRAME && this.path.interpolation === Interpolation.STEP && (index > 0 || sim.loops > 0)) {
				this.sendSample(now, this.path.sample(this.times[index]), 0.0);
			}
		}
	}

	sendKeyframeDepartures(now) {
		const path = this.path;
		const sim = this.sim;
		if (path.interpolation === Interpolation.STEP) return;
		const count = path.keyframes.length;
		while (sim.nextDeparture < count && sim.time >= this.times[sim.nextDeparture] + path.keyframes[sim.nextDeparture].hold) {
			const index = sim.nextDeparture++;
			const segment = path.getSegmentDuration(index);
			if (segment <= 0) continue;
			const next = path.keyframes[(index + 1) % count];
			const rotation = next.getRotation();
			this.sendSet(now, next.position, { yaw: this.continuousYaw(rotation.yaw), pitch: rotation.pitch }, next.ease, segment / this.speed);
			if (next.fov !== null) this.sendFov(now, next.fov, segment / this.speed, next.ease);
		}
	}

	continuousYaw(yaw) {
		const sim = this.sim;
		sim.lastYaw = sim.lastYaw === null ? yaw : sim.lastYaw + CameraMath.angleDelta(sim.lastYaw, yaw);
		return sim.lastYaw;
	}

	sendSample(now, sample, easeSeconds) {
		const rotation = { yaw: this.continuousYaw(sample.rotation.yaw), pitch: sample.rotation.pitch };
		this.sendSet(now, sample.position, rotation, easeSeconds > 0 ? Ease.LINEAR : null, easeSeconds);
		if (sample.fov !== null) this.sendFov(now, sample.fov, easeSeconds, Ease.LINEAR);
	}

	sendSet(now, position, rotation, ease, easeTime) {
		this.sim.sets.push({ time: now, position: vecCopy(position), rotation, ease, easeTime: ease === null ? 0.0 : easeTime, from: this.setPoseAt(now) });
	}

	sendFov(now, fov, seconds, ease) {
		const sim = this.sim;
		if (sim.lastFov !== null && Math.abs(sim.lastFov - fov) < 0.05) return;
		sim.lastFov = fov;
		sim.fovChanged = true;
		sim.fovs.push({ time: now, fov, ease, easeTime: seconds, from: this.fovAt(now) });
	}

	// --- client side ---

	/** Where the "set" instructions sent so far put the camera at `t` (each ease starts where the camera is). */
	setPoseAt(t) {
		const sets = this.sim.sets;
		const set = lastAt(sets, t);
		if (set === null) return null;
		const target = { position: set.position, rotation: set.rotation };
		if (set.easeTime <= 0 || set.from === null) return target;
		const local = (t - set.time) / set.easeTime;
		if (local >= 1) return target;
		const u = Ease.apply(set.ease, local);
		const from = set.from;
		return {
			position: CameraMath.lerpVector(from.position, set.position, u),
			rotation: { yaw: CameraMath.lerp(from.rotation.yaw, set.rotation.yaw, u), pitch: CameraMath.lerp(from.rotation.pitch, set.rotation.pitch, u) },
		};
	}

	/** FOV the instructions sent so far give at `t`; null = the player's own. */
	fovAt(t) {
		const entry = lastAt(this.sim.fovs, t);
		if (entry === null) return null;
		const local = entry.easeTime > 0 ? (t - entry.time) / entry.easeTime : 1;
		if (local >= 1) return entry.fov;
		const target = entry.fov ?? CameraPath.DEFAULT_FOV;
		return CameraMath.lerp(entry.from ?? CameraPath.DEFAULT_FOV, target, Ease.apply(entry.ease, local));
	}

	/** The client's spline at `c` seconds after it was sent. */
	splinePose(c) {
		const { curve, progress, rotations } = this.spline;
		const alpha = keyedValue(progress, c, (k) => k.value);
		return {
			position: splinePoint(curve, alpha),
			rotation: { yaw: keyedValue(rotations, c, (k) => k.yaw), pitch: keyedValue(rotations, c, (k) => k.pitch) },
		};
	}
}

/** Last entry of a time-ordered list at or before `t` (the later one on equal times). */
function lastAt(list, t) {
	let lo = 0;
	let hi = list.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (list[mid].time <= t + 1.0e-9) lo = mid + 1;
		else hi = mid;
	}
	return lo === 0 ? null : list[lo - 1];
}

/** Value of time-ordered keys at `t`, eased with the ease of the key it moves towards. */
function keyedValue(keys, t, value) {
	if (keys.length === 0) return 0.0;
	let index = -1;
	while (index + 1 < keys.length && keys[index + 1].time <= t) index++;
	if (index < 0) return value(keys[0]);
	if (index === keys.length - 1) return value(keys[index]);
	const a = keys[index];
	const b = keys[index + 1];
	const span = b.time - a.time;
	if (span <= 0) return value(b);
	return CameraMath.lerp(value(a), value(b), Ease.apply(b.ease, (t - a.time) / span));
}

/** Point at `alpha` (0..1) of a uniform Catmull-Rom curve through `curve`, end points repeated. */
function splinePoint(curve, alpha) {
	const m = curve.length - 1;
	if (m <= 0) return vecCopy(curve[0]);
	const s = clamp(alpha, 0.0, 1.0) * m;
	const segment = Math.min(m - 1, Math.floor(s));
	const u = s - segment;
	return CameraMath.catmullRomVector(curve[Math.max(0, segment - 1)], curve[segment], curve[segment + 1], curve[Math.min(m, segment + 2)], u);
}

/** PathManager::isValidName(): letters, digits, "_", "-" and "." (max 64). Same rule for cutscenes and replays. */
export function isValidName(name) {
	return /^[A-Za-z0-9_\-.]{1,64}$/.test(name);
}

// ---------------------------------------------------------------------------------------------------------------
// PathGenerator (src/cinematic/path/PathGenerator.php)

export const PathGenerator = {
	/** A circle around a point, looking at it. 360 degrees closes into a loop. */
	orbit(name, center, radius = 10.0, height = 5.0, duration = 12.0, points = 12, degrees = 360.0, startAngle = 0.0, lookHeight = 0.0) {
		points = Math.max(3, Math.trunc(points));
		const full = degrees >= 360.0;
		const path = CameraPath.create(name).setInterpolation(Interpolation.CATMULL_ROM).setLoop(full);
		const count = full ? points : points + 1;
		const segmentTime = duration / points;
		const lookAt = vecAdd(center, vec(0, lookHeight, 0));
		for (let i = 0; i < count; ++i) {
			const angle = startAngle + (degrees * i) / points;
			path.lookingAt(CameraMath.orbitPoint(center, radius, angle, height), lookAt, segmentTime);
		}
		return path;
	},

	/** An orbit that changes radius and height while turning (reveal). */
	spiral(name, center, fromRadius, toRadius, fromHeight, toHeight, turns = 1.0, duration = 15.0, pointsPerTurn = 12, startAngle = 0.0) {
		const total = Math.max(4, Math.trunc(pointsPerTurn * turns));
		const path = CameraPath.create(name).setInterpolation(Interpolation.CATMULL_ROM);
		const segmentTime = duration / total;
		for (let i = 0; i <= total; ++i) {
			const t = i / total;
			const angle = startAngle + 360.0 * turns * t;
			const radius = CameraMath.lerp(fromRadius, toRadius, t);
			const height = CameraMath.lerp(fromHeight, toHeight, t);
			path.lookingAt(CameraMath.orbitPoint(center, radius, angle, height), center, segmentTime);
		}
		return path;
	},

	/** A straight move, optionally keeping a point in view. */
	line(name, from, to, lookAt = null, duration = 5.0, ease = 'in_out_sine') {
		const path = CameraPath.create(name).setInterpolation(Interpolation.LINEAR);
		const direction = CameraMath.lookAt(from, to);
		const start = new Keyframe(from, { yaw: direction.yaw, pitch: direction.pitch, lookAt, duration: 0.0 });
		const end = new Keyframe(to, { yaw: direction.yaw, pitch: direction.pitch, lookAt, duration, hold: 0.0, ease });
		return path.add(start, end);
	},

	/** A figure-eight (lemniscate) around a point. */
	figureEight(name, center, radius = 12.0, height = 6.0, duration = 16.0, points = 16) {
		points = Math.max(8, Math.trunc(points));
		const path = CameraPath.create(name).setInterpolation(Interpolation.CATMULL_ROM).setLoop(true);
		for (let i = 0; i < points; ++i) {
			const t = (360.0 * i / points) * DEG;
			const denominator = 1 + Math.sin(t) ** 2;
			const x = (radius * Math.cos(t)) / denominator;
			const z = ((radius * Math.sin(t) * Math.cos(t)) / denominator) * 2;
			path.lookingAt(vecAdd(center, vec(x, height, z)), center, duration / points);
		}
		return path;
	},

	/** Rises straight up above a point while looking at it (crane / drone take-off). */
	crane(name, base, fromHeight, toHeight, duration = 6.0, backOffset = 6.0) {
		const from = vecAdd(base, vec(0, fromHeight, backOffset));
		const to = vecAdd(base, vec(0, toHeight, backOffset));
		return PathGenerator.line(name, from, to, base, duration);
	},
};

/**
 * Generator parameters as used by `/cinematic path generate <type> <name> key=value...` (PathCommands.php),
 * including the command's defaults. `vector` params fall back to the player's eye position in game.
 */
export const GENERATORS = {
	orbit: {
		label: 'Orbit', aliases: ['circle'], description: 'Circle around a point, looking at it. 360° closes into a loop.',
		params: [
			{ key: 'center', type: 'vector', label: 'Center', required: true },
			{ key: 'radius', type: 'float', default: 10.0 },
			{ key: 'height', type: 'float', default: 5.0, help: 'Height above the center' },
			{ key: 'duration', type: 'float', default: 12.0 },
			{ key: 'points', type: 'int', default: 12, help: 'Number of keyframes (min 3)' },
			{ key: 'degrees', type: 'float', default: 360.0, help: 'How far to go around' },
			{ key: 'start_angle', type: 'float', default: 0.0, help: '0 = south, 90 = west, 180 = north, 270 = east' },
			{ key: 'look_height', type: 'float', default: 0.0, help: 'Look this much above the center' },
		],
		build: (name, p) => PathGenerator.orbit(name, p.center, p.radius, p.height, p.duration, p.points, p.degrees, p.start_angle, p.look_height),
	},
	spiral: {
		label: 'Spiral', aliases: ['helix'], description: 'Orbit that changes radius and height while turning (reveal shot).',
		params: [
			{ key: 'center', type: 'vector', label: 'Center', required: true },
			{ key: 'radius_from', type: 'float', default: 4.0 },
			{ key: 'radius_to', type: 'float', default: 14.0 },
			{ key: 'height_from', type: 'float', default: 1.0 },
			{ key: 'height_to', type: 'float', default: 12.0 },
			{ key: 'turns', type: 'float', default: 1.0 },
			{ key: 'duration', type: 'float', default: 15.0 },
			{ key: 'points', type: 'int', default: 12, help: 'Keyframes per turn' },
			{ key: 'start_angle', type: 'float', default: 0.0 },
		],
		build: (name, p) => PathGenerator.spiral(name, p.center, p.radius_from, p.radius_to, p.height_from, p.height_to, p.turns, p.duration, p.points, p.start_angle),
	},
	line: {
		label: 'Line / dolly', aliases: ['dolly'], description: 'Straight move, optionally keeping a point in view.',
		params: [
			{ key: 'from', type: 'vector', label: 'From', required: true },
			{ key: 'to', type: 'vector', label: 'To', required: true },
			{ key: 'look_at', type: 'vector', label: 'Look at', optional: true },
			{ key: 'duration', type: 'float', default: 5.0 },
			{ key: 'ease', type: 'ease', default: 'in_out_sine' },
		],
		build: (name, p) => PathGenerator.line(name, p.from, p.to, p.look_at ?? null, p.duration, p.ease),
	},
	figure8: {
		label: 'Figure eight', aliases: ['figure_eight', 'eight'], description: 'Looping lemniscate around a point.',
		params: [
			{ key: 'center', type: 'vector', label: 'Center', required: true },
			{ key: 'radius', type: 'float', default: 12.0 },
			{ key: 'height', type: 'float', default: 6.0 },
			{ key: 'duration', type: 'float', default: 16.0 },
			{ key: 'points', type: 'int', default: 16, help: 'Number of keyframes (min 8)' },
		],
		build: (name, p) => PathGenerator.figureEight(name, p.center, p.radius, p.height, p.duration, p.points),
	},
	crane: {
		label: 'Crane', aliases: ['rise'], description: 'Rises above a point while looking down at it.',
		params: [
			{ key: 'base', type: 'vector', label: 'Base', required: true },
			{ key: 'from_height', type: 'float', default: 1.0 },
			{ key: 'to_height', type: 'float', default: 12.0 },
			{ key: 'duration', type: 'float', default: 6.0 },
			{ key: 'back', type: 'float', default: 6.0, help: 'Distance south of the base (+Z)' },
		],
		build: (name, p) => PathGenerator.crane(name, p.base, p.from_height, p.to_height, p.duration, p.back),
	},
};

// ---------------------------------------------------------------------------------------------------------------
// Colors (src/cinematic/util/Colors.php)

/** DyeColor RGB values used by PocketMine-MP 5 (DyeColor::getRgbValue()). */
export const DYE_COLORS = {
	white: [0xf0, 0xf0, 0xf0], orange: [0xf9, 0x80, 0x1d], magenta: [0xc7, 0x4e, 0xbd], light_blue: [0x3a, 0xb3, 0xda],
	yellow: [0xfe, 0xd8, 0x3d], lime: [0x80, 0xc7, 0x1f], pink: [0xf3, 0x8b, 0xaa], gray: [0x47, 0x4f, 0x52],
	light_gray: [0x9d, 0x9d, 0x97], cyan: [0x16, 0x9c, 0x9c], purple: [0x89, 0x32, 0xb8], blue: [0x3c, 0x44, 0xaa],
	brown: [0x83, 0x54, 0x32], green: [0x5e, 0x7c, 0x16], red: [0xb0, 0x2e, 0x26], black: [0x1d, 0x1d, 0x21],
};

export const Colors = {
	/** Colors::parse(): "#ff8800", "f80", "black", "white" or a dye name. Returns [r, g, b]. */
	parse(color) {
		if (color == null) return [0, 0, 0];
		const value = String(color).trim().toLowerCase();
		if (value === 'black') return [0, 0, 0];
		if (value === 'white') return [255, 255, 255];
		let hex = value.replace(/^#+/, '');
		if (/^[0-9a-f]{3}$/.test(hex)) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
		if (/^[0-9a-f]{6}$/.test(hex)) return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
		const dye = value.replace(/[ -]/g, '_');
		if (DYE_COLORS[dye]) return [...DYE_COLORS[dye]];
		throw new Error(`Unknown colour "${color}". Use a hex value like #ff8800 or a dye colour name like light_blue`);
	},
	tryParse(color) {
		try { return Colors.parse(color); } catch { return null; }
	},
	toHex([r, g, b]) {
		return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
	},
};

// ---------------------------------------------------------------------------------------------------------------
// Replay (src/cinematic/replay/Replay.php, ReplayFrame.php, ReplayActor.php) — read-only port for the viewer

export const TICKS_PER_SECOND = 20;

export class Replay {
	constructor(data, fallbackName = 'replay') {
		const format = Json.int(data.format ?? 1, 'format');
		if (format > 1) throw new Error(`Replay format ${format} is newer than supported (1)`);
		this.name = Json.string(data.name ?? fallbackName, 'name');
		this.world = Json.string(data.world ?? 'world', 'world');
		this.origin = Json.toVector3(data.origin ?? [0, 64, 0], 'origin');
		this.recordedAt = Json.int(data.recordedAt ?? 0, 'recordedAt');
		this.author = Json.string(data.author ?? '', 'author');
		this.description = Json.string(data.description ?? '', 'description');
		this.durationTicks = Math.max(0, Json.int(data.duration ?? 0, 'duration'));
		/** @type {Map<number, {id:number, kind:string, type:string, name:string, width:number, height:number, hasSkin:boolean}>} */
		this.actors = new Map();
		for (const actor of Object.values(Json.array(data.actors ?? [], 'actors'))) {
			const a = Json.array(actor, 'actors[]');
			const parsed = {
				id: Json.int(a.id ?? null, 'actor.id'),
				kind: Json.string(a.kind ?? 'entity', 'actor.kind'),
				type: Json.string(a.type ?? 'minecraft:armor_stand', 'actor.type'),
				name: Json.string(a.name ?? '', 'actor.name'),
				width: Json.float(a.width ?? 0.6, 'actor.width'),
				height: Json.float(a.height ?? 1.8, 'actor.height'),
				hasSkin: a.skin != null,
			};
			this.actors.set(parsed.id, parsed);
		}
		this.blockPalette = Object.values(Json.array(data.blockPalette ?? [], 'blockPalette')).map((e) => ({ name: Json.string(e.name ?? 'minecraft:air', 'name') }));
		this.itemPalette = Object.values(Json.array(data.itemPalette ?? [], 'itemPalette'));
		this.initialBlocks = Object.values(Json.array(data.initialBlocks ?? [], 'initialBlocks')).map((b) => [Json.int(b[0], 'x'), Json.int(b[1], 'y'), Json.int(b[2], 'z'), Json.int(b[3], 'palette index')]);

		/** Frames sorted by tick: {t, move: Map<id,[x,y,z,yaw,pitch]>, state, spawn, despawn, blocks, events} */
		this.frames = [];
		for (const raw of Object.values(Json.array(data.frames ?? [], 'frames'))) {
			const f = Json.array(raw, 'frames[]');
			const frame = { t: Json.int(f.t ?? null, 'frame.t'), move: new Map(), state: new Map(), spawn: [], despawn: [], blocks: [], events: [] };
			for (const [actor, move] of Object.entries(Json.array(f.move ?? [], 'frame.move'))) {
				if (!Array.isArray(move) || move.length < 5) throw new Error(`frame.move.${actor} must be [x, y, z, yaw, pitch]`);
				frame.move.set(Number(actor), move.slice(0, 5).map((v, i) => Json.float(v, ['x', 'y', 'z', 'yaw', 'pitch'][i])));
			}
			for (const [actor, state] of Object.entries(Json.array(f.state ?? [], 'frame.state'))) frame.state.set(Number(actor), Json.array(state, 'frame.state'));
			frame.spawn = Object.values(Json.array(f.spawn ?? [], 'frame.spawn')).map((v) => Json.int(v, 'frame.spawn'));
			frame.despawn = Object.values(Json.array(f.despawn ?? [], 'frame.despawn')).map((v) => Json.int(v, 'frame.despawn'));
			frame.blocks = Object.values(Json.array(f.blocks ?? [], 'frame.blocks')).map((b) => [Json.int(b[0], 'x'), Json.int(b[1], 'y'), Json.int(b[2], 'z'), Json.int(b[3], 'palette index')]);
			frame.events = Object.values(Json.array(f.events ?? [], 'frame.events'));
			this.frames.push(frame);
			this.durationTicks = Math.max(this.durationTicks, frame.t);
		}
		this.frames.sort((a, b) => a.t - b.t);
	}

	getDuration() { return this.durationTicks / TICKS_PER_SECOND; }

	/** Reads a `.replay` file (gzip JSON) or plain JSON from bytes. Uses DecompressionStream when available. */
	static async decode(bytes, fallbackName = 'replay') {
		const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
		let text;
		if (data.length > 1 && data[0] === 0x1f && data[1] === 0x8b) {
			if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress gzip files (DecompressionStream is missing)');
			const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
			try {
				text = await new Response(stream).text();
			} catch {
				// a truncated or damaged download: the browser only says "Failed to fetch"
				throw new Error('Corrupted replay file (the gzip data cannot be decompressed)');
			}
		} else {
			text = new TextDecoder().decode(data);
		}
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch (e) {
			throw new Error(`Not a replay file: ${e.message}`);
		}
		return new Replay(Json.array(parsed, 'replay'), fallbackName);
	}

	/** Replay::findActor(): by id, or by case-insensitive name (players preferred), or numeric string id. */
	findActor(idOrName) {
		if (typeof idOrName === 'number') return this.actors.get(idOrName) ?? null;
		const name = String(idOrName).toLowerCase();
		let found = null;
		for (const actor of this.actors.values()) {
			if (actor.name.toLowerCase() === name) {
				if (actor.kind === 'player') return actor;
				found ??= actor;
			}
		}
		if (found === null && String(idOrName).trim() !== '' && Number.isFinite(Number(idOrName))) return this.actors.get(Math.trunc(Number(idOrName))) ?? null;
		return found;
	}

	isHuman(actor) {
		return actor.kind === 'player' || actor.kind === 'human';
	}

	/** Markers added with ReplayRecorder::mark(): [{tick, label, data}] */
	getMarkers() {
		const markers = [];
		for (const frame of this.frames) {
			for (const event of frame.events) {
				if (event && event.type === 'marker') markers.push({ tick: frame.t, label: String(event.label ?? ''), data: event.data ?? {} });
			}
		}
		return markers;
	}

	/** Moves of one actor as [{tick, x, y, z, yaw, pitch}] in tick order. */
	getTrack(actorId) {
		const track = [];
		for (const frame of this.frames) {
			const move = frame.move.get(actorId);
			if (move) track.push({ tick: frame.t, x: move[0], y: move[1], z: move[2], yaw: move[3], pitch: move[4] });
		}
		return track;
	}

	/**
	 * Port of Replay::toCameraPath(): turns an actor's movement into a camera path.
	 * @param {number|string} actor id or name
	 * @param {string|null} pathName default "<replay>_<actor name>"
	 * @param {number} everySeconds keyframe spacing
	 * @param {number|null} eyeHeight camera height above the feet (null = 1.62 for humans, height * 0.85 otherwise)
	 */
	toCameraPath(actor, pathName = null, everySeconds = 0.5, eyeHeight = null) {
		const resolved = this.findActor(actor);
		if (!resolved) throw new Error(`No actor "${actor}" in replay "${this.name}"`);
		eyeHeight ??= this.isHuman(resolved) ? 1.62 : resolved.height * 0.85;
		const step = Math.max(1, Math.trunc(phpRound(everySeconds * TICKS_PER_SECOND)));

		const path = CameraPath.create(pathName ?? `${this.name}_${resolved.name}`).setInterpolation(Interpolation.CATMULL_ROM);
		path.world = this.world;
		path.description = `Generated from replay "${this.name}" (actor ${resolved.name})`;

		let lastTick = null;
		let last = null;
		for (const frame of this.frames) {
			const move = frame.move.get(resolved.id);
			if (!move) continue;
			const tick = frame.t;
			last = [tick, move];
			if (lastTick !== null && tick - lastTick < step) continue;
			const duration = lastTick === null ? 0.0 : (tick - lastTick) / TICKS_PER_SECOND;
			path.point(vec(move[0], move[1] + eyeHeight, move[2]), move[3], move[4], duration, 'linear');
			lastTick = tick;
		}
		if (last !== null && lastTick !== null && last[0] !== lastTick) {
			const [tick, move] = last;
			path.point(vec(move[0], move[1] + eyeHeight, move[2]), move[3], move[4], (tick - lastTick) / TICKS_PER_SECOND, 'linear');
		}
		return path;
	}
}

/** ReplayPlayer::formatTime(): "m:ss". */
export function formatTime(seconds) {
	const total = Math.floor(Math.max(0, seconds));
	return `${Math.trunc(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
