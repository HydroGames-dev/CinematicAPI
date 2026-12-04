/**
 * Descriptions of the CinematicAPI PHP API used by the web tools: camera models (ModelFactory.php + model classes),
 * cutscene event types (ActionFactory.php + cutscene/action/*.php), camera presets (Preset*.php), HUD elements,
 * placeholders and the /cinematic command tree (command/*.php, plugin.yml).
 *
 * Defaults listed here are the real defaults of the PHP classes. Keep them in sync when the plugin changes.
 */
import { CameraPath, Ease, Json, Colors, ShakeType, PlaybackMode, phpRound, isValidName } from './cinematic.js';

// ---------------------------------------------------------------------------------------------------------------
// HUD, placeholders, presets

/** pocketmine\network\mcpe\protocol\types\hud\HudElement, lower-cased like Hud::names(). */
export const HUD_ELEMENTS = [
	'paper_doll', 'armor', 'tooltips', 'touch_controls', 'crosshair', 'hotbar', 'health',
	'xp', 'food', 'air_bubbles', 'horse_health', 'status_effects', 'item_text',
];

/** Placeholders.php */
export const PLACEHOLDERS = [
	['{player}', 'Viewer name'], ['{name}', 'Viewer name'], ['{display_name}', 'Display name'], ['{world}', 'World folder name'],
	['{x}', 'Block X'], ['{y}', 'Block Y'], ['{z}', 'Block Z'], ['{online}', 'Players online'],
];

/** PresetRegistry.php: vanilla presets (always registered, audio listener + player effects set as below). */
export const VANILLA_PRESETS = [
	{ name: 'minecraft:free', constant: 'Preset::FREE', audio: 'camera', description: 'A free-floating camera: any position and rotation. Used by cinematics, paths, shots and every server-driven camera model. Sounds are heard from the camera.' },
	{ name: 'minecraft:first_person', constant: 'Preset::FIRST_PERSON', audio: 'player', description: "The player's normal first-person view. Switching to it gives the view back." },
	{ name: 'minecraft:third_person', constant: 'Preset::THIRD_PERSON', audio: 'player', description: 'Third-person view behind the player (F5). The player keeps full control.' },
	{ name: 'minecraft:third_person_front', constant: 'Preset::THIRD_PERSON_FRONT', audio: 'player', description: 'Third-person view in front of the player, looking back at them.' },
	{ name: 'minecraft:follow_orbit', constant: 'Preset::FOLLOW_ORBIT', audio: 'player', description: 'Orbiting third-person camera following the player; supports radius, view offset and entity offset. The base of most custom presets.' },
	{ name: 'minecraft:fixed_boom', constant: 'Preset::FIXED_BOOM', audio: 'player', description: 'Boom camera with a fixed direction following the player (strategy / top-down style).' },
];

/** Presets.php: extra presets shipped with CinematicAPI (config.yml extra-presets: true). */
export const EXTRA_PRESETS = [
	{ name: 'cinematic:free_player_audio', constant: 'Presets::FREE_PLAYER_AUDIO', inherit: 'minecraft:free', fields: { audio_listener: 'player', player_effects: false }, description: 'Free camera that hears sounds from the player instead of the camera (good for spectating).' },
	{ name: 'cinematic:close_orbit', constant: 'Presets::CLOSE_ORBIT', inherit: 'minecraft:follow_orbit', fields: { radius: 2.5 }, description: 'Third-person camera close behind the player.' },
	{ name: 'cinematic:wide_orbit', constant: 'Presets::WIDE_ORBIT', inherit: 'minecraft:follow_orbit', fields: { radius: 12.0 }, description: 'Third-person camera far behind the player, for big builds and vehicles.' },
	{ name: 'cinematic:over_shoulder', constant: 'Presets::OVER_SHOULDER', inherit: 'minecraft:follow_orbit', fields: { radius: 3.0, view_offset: [0.9, 0.3] }, description: 'Over-the-shoulder third-person view, shifted to the right.' },
	{ name: 'cinematic:over_shoulder_left', constant: 'Presets::OVER_SHOULDER_LEFT', inherit: 'minecraft:follow_orbit', fields: { radius: 3.0, view_offset: [-0.9, 0.3] }, description: 'Over-the-shoulder third-person view, shifted to the left.' },
	{ name: 'cinematic:chase', constant: 'Presets::CHASE', inherit: 'minecraft:follow_orbit', fields: { radius: 6.0, entity_offset: [0, 1, 0] }, description: 'Low chase camera looking slightly over the player.' },
	{ name: 'cinematic:boom_close', constant: 'Presets::BOOM_CLOSE', inherit: 'minecraft:fixed_boom', fields: { radius: 6.0 }, description: 'Fixed-direction boom camera, close.' },
	{ name: 'cinematic:boom_far', constant: 'Presets::BOOM_FAR', inherit: 'minecraft:fixed_boom', fields: { radius: 20.0 }, description: 'Fixed-direction boom camera, far (strategy / overview).' },
];

export const ALL_PRESET_NAMES = [...VANILLA_PRESETS, ...EXTRA_PRESETS].map((p) => p.name);

/**
 * Fields of Preset::fromArray() (config.yml `presets:` entries). `php` is the fluent setter.
 * Fields marked phpOnly have a PHP setter but are not read from config.yml.
 */
export const PRESET_FIELDS = [
	{ key: 'name', type: 'string', required: true, label: 'Name', help: 'Namespaced identifier, e.g. myserver:drone' },
	{ key: 'inherit', type: 'preset', label: 'Inherit from', help: 'Every unset value comes from this preset' },
	{ key: 'position', type: 'vector', label: 'Position', help: 'Default camera position (free presets)' },
	{ key: 'rotation', type: 'rotation', label: 'Rotation', help: 'Default yaw / pitch (free presets)' },
	{ key: 'radius', type: 'float', label: 'Radius', help: 'Distance from the entity (follow_orbit / fixed_boom based)' },
	{ key: 'view_offset', type: 'vec2', label: 'View offset', help: 'Screen-space offset [x, y] (third person / orbit)' },
	{ key: 'entity_offset', type: 'vector', label: 'Entity offset', help: 'Pivot offset from the followed entity' },
	{ key: 'audio_listener', type: 'enum', options: ['camera', 'player'], label: 'Audio listener', help: 'Where sounds are heard from' },
	{ key: 'player_effects', type: 'bool', label: 'Player effects', help: 'Render effects such as nausea and darkness' },
	{ key: 'yaw_limits', type: 'vec2', label: 'Yaw limits', help: '[min, max] yaw the player may rotate the camera' },
	{ key: 'rotation_speed', type: 'float', label: 'Rotation speed', help: 'How quickly the camera follows look input' },
	{ key: 'snap_to_target', type: 'bool', label: 'Snap to target', help: 'Snap instantly onto the camera target' },
	{ key: 'horizontal_rotation_limit', type: 'vec2', label: 'Horizontal rotation limit', phpOnly: true, help: 'Min/max yaw (PHP only)' },
	{ key: 'vertical_rotation_limit', type: 'vec2', label: 'Vertical rotation limit', phpOnly: true, help: 'Min/max pitch (PHP only)' },
	{ key: 'continue_targeting', type: 'bool', label: 'Continue targeting', phpOnly: true, help: 'Keep tracking outside the limits (PHP only)' },
	{ key: 'block_listening_radius', type: 'float', label: 'Block listening radius', phpOnly: true, help: '(PHP only)' },
];

// ---------------------------------------------------------------------------------------------------------------
// Camera models (ModelFactory.php)

/** Entity references accepted by ModelParams::entity(). */
export const ENTITY_REFERENCE_HELP = '"@self" = the viewer, "@player:Steve" (or just "Steve") = an online player, "@entity:123" = an entity by runtime id';

const COMMON_PARAMS = [
	{ key: 'duration', type: 'float', default: null, common: true, help: 'Seconds before the model stops by itself (empty = until stopped)' },
	{ key: 'interval', type: 'int', default: 1, common: true, help: 'Ticks between camera updates (1 = smoothest)' },
	{ key: 'preset', type: 'preset', default: 'minecraft:free', common: true, help: 'Camera preset used for the shots' },
	{ key: 'clear_on_finish', type: 'bool', default: true, common: true, help: 'Give the view back when the model finishes' },
];
const PATH_COMMON_PARAMS = COMMON_PARAMS.filter((p) => p.key === 'interval' || p.key === 'clear_on_finish');

const ORBIT_PARAMS = [
	{ key: 'center', type: 'anchor', default: '@self', help: 'Point [x, y, z] or entity to circle around (entities are followed at eye level)' },
	{ key: 'radius', type: 'float', default: 6.0, help: 'Distance from the center in blocks' },
	{ key: 'height', type: 'float', default: 3.0, help: 'Height above the center in blocks' },
	{ key: 'speed', type: 'float', default: 20.0, help: 'Degrees per second: positive = clockwise seen from above (north at the top), negative = counter-clockwise' },
	{ key: 'clockwise', type: 'bool', default: null, help: 'Forces the direction, keeping the speed: true = clockwise seen from above (positive speed), false = counter-clockwise' },
	{ key: 'look_offset', type: 'float', default: 0.0, help: 'Look this much above the center (e.g. 1.5 for a head)' },
	{ key: 'revolutions', type: 'float', default: null, help: 'Stop after this many turns (sets the duration)' },
	{ key: 'start_angle', type: 'float', default: null, help: '0 = south, 90 = west, 180 = north, 270 = east. Empty = start behind the current camera' },
];

function fixedAngleSpec(type, className, description, aliases, d) {
	return {
		type, className, description, aliases,
		params: [
			{ key: 'target', type: 'anchor', default: '@self', help: 'Point or entity to follow (entities at their feet)' },
			{ key: 'yaw', type: 'float', default: d.yaw, help: 'Viewing direction (0 = looking south, 90 = west, 180 = north, 270 = east)' },
			{ key: 'pitch', type: 'float', default: d.pitch, help: 'Viewing angle down (positive = looking down)' },
			{ key: 'distance', type: 'float', default: d.distance, help: 'Distance from the target in blocks' },
			{ key: 'smoothing', type: 'float', default: d.smoothing, help: 'Position smoothing (0 = rigid)' },
			{ key: 'lock_y', type: 'float', default: null, help: 'Keep the camera at this Y instead of following vertically' },
		],
		php(p, c) {
			const calls = [];
			// a missing half keeps the model's own default (ModelFactory)
			if (p.yaw != null || p.pitch != null) calls.push(['angle', c.float(p.yaw ?? d.yaw), c.float(p.pitch ?? d.pitch)]);
			if (p.distance != null) calls.push(['distance', c.float(p.distance)]);
			if (p.smoothing != null) calls.push(['smoothing', c.float(p.smoothing)]);
			if (p.lock_y != null) calls.push(['lockY', c.float(p.lock_y)]);
			return { expr: `${c.use(`cinematic\\model\\${className}`)}::following(${c.anchor(p.target, 'feet')})`, calls };
		},
		sim: { kind: 'fixed_angle', ...d },
	};
}

/**
 * Every model type of ModelFactory::registerDefaults(), with parameter schema and a PHP fluent code generator.
 * php(p, c) receives only the parameters that are set and a code context (see codegen.js) and returns
 * { expr, calls: [[method, ...args]] , pre?: [statements] }.
 */
export const MODELS = [
	{
		type: 'fixed', className: 'FixedModel', aliases: ['static'],
		description: 'Static camera at a position, optionally looking at a point',
		params: [
			{ key: 'position', type: 'vector', default: null, fallback: 'viewer eyes', help: 'Camera position (default: the viewer\'s eyes)' },
			{ key: 'look_at', type: 'vector', default: null, help: 'Point to look at (wins over yaw/pitch)' },
			{ key: 'yaw', type: 'float', default: null, help: 'Used when look_at is empty (empty = the viewer\'s current yaw)' },
			{ key: 'pitch', type: 'float', default: null, help: 'Used when look_at is empty (empty = the viewer\'s current pitch)' },
		],
		php(p, c) {
			const calls = [];
			if (p.look_at != null) calls.push(['lookAt', c.vector(p.look_at)]);
			// ModelFactory fills a missing half with the viewer's current rotation
			else if (p.yaw != null || p.pitch != null) calls.push(['rotation', p.yaw != null ? c.float(p.yaw) : '$player->getLocation()->yaw', p.pitch != null ? c.float(p.pitch) : '$player->getLocation()->pitch']);
			return { expr: `${c.use('cinematic\\model\\FixedModel')}::at(${p.position != null ? c.vector(p.position) : c.viewerEyes()})`, calls };
		},
		sim: { kind: 'fixed' },
	},
	{
		type: 'target', className: 'TargetModel', aliases: ['track', 'lookat'],
		description: 'Stationary camera that keeps aiming at a moving target',
		params: [
			{ key: 'position', type: 'vector', default: null, fallback: 'viewer eyes', help: 'Camera position (default: the viewer\'s eyes)' },
			{ key: 'target', type: 'anchor', default: '@self', help: 'Point or entity to aim at' },
			{ key: 'smoothing', type: 'float', default: 0.0, help: 'Delays the rotation like a human operator (0 = instant, 4..10 = cinematic)' },
		],
		php(p, c) {
			const calls = [['target', c.anchor(p.target)]];
			if (p.smoothing != null) calls.push(['smoothing', c.float(p.smoothing)]);
			return { expr: `${c.use('cinematic\\model\\TargetModel')}::from(${p.position != null ? c.vector(p.position) : c.viewerEyes()})`, calls };
		},
		sim: { kind: 'target' },
	},
	{
		type: 'orbit', className: 'OrbitModel', aliases: ['circle', 'turntable'],
		description: 'Circles around a point or entity',
		params: ORBIT_PARAMS,
		php(p, c) {
			return { expr: `${c.use('cinematic\\model\\OrbitModel')}::around(${c.anchor(p.center)})`, calls: orbitCalls(p, c) };
		},
		sim: { kind: 'orbit' },
	},
	{
		type: 'spiral', className: 'SpiralModel', aliases: ['helix'],
		description: 'Orbit whose radius and height change over time (reveal shots)',
		intrinsicDuration: 10,
		params: [
			...ORBIT_PARAMS.filter((x) => x.key !== 'radius' && x.key !== 'height'),
			{ key: 'radius_from', type: 'float', default: 6.0, help: 'Start radius' },
			{ key: 'radius_to', type: 'float', default: 12.0, help: 'End radius' },
			{ key: 'height_from', type: 'float', default: 3.0, help: 'Start height' },
			{ key: 'height_to', type: 'float', default: 12.0, help: 'End height' },
			{ key: 'ease', type: 'ease', default: 'in_out_sine', help: 'Easing of the radius/height change' },
		],
		php(p, c) {
			const calls = orbitCalls(p, c);
			if (p.radius_from != null || p.radius_to != null) calls.push(['radiusRange', c.float(p.radius_from ?? 6.0), c.float(p.radius_to ?? 12.0)]);
			if (p.height_from != null || p.height_to != null) calls.push(['heightRange', c.float(p.height_from ?? 3.0), c.float(p.height_to ?? 12.0)]);
			if (p.ease != null) calls.push(['ease', c.ease(p.ease)]);
			return { expr: `${c.use('cinematic\\model\\SpiralModel')}::around(${c.anchor(p.center)})`, calls };
		},
		sim: { kind: 'spiral' },
	},
	{
		type: 'follow', className: 'FollowModel', aliases: ['chase', 'third_person'],
		description: 'Chase camera behind an entity',
		params: [
			{ key: 'entity', type: 'entity', default: '@self', help: 'Entity to follow' },
			{ key: 'distance', type: 'float', default: 5.0, help: 'Horizontal distance behind (negative = in front)' },
			{ key: 'height', type: 'float', default: 2.0, help: 'Height above the feet' },
			{ key: 'side', type: 'float', default: 0.0, help: 'Sideways offset (positive = right)' },
			{ key: 'look_height', type: 'float', default: null, help: 'Height above the feet to aim at (empty = eye level, 0 = the feet)' },
			{ key: 'smoothing', type: 'float', default: 8.0, help: '0 = rigid, 3..10 = smooth drone feel' },
			{ key: 'fixed_yaw', type: 'float', default: null, help: 'Use a fixed direction instead of turning with the entity' },
		],
		php(p, c) {
			const calls = [];
			for (const [key, method] of [['distance', 'distance'], ['height', 'height'], ['side', 'side'], ['look_height', 'lookHeight'], ['smoothing', 'smoothing'], ['fixed_yaw', 'fixedYaw']]) {
				if (p[key] != null) calls.push([method, c.float(p[key])]);
			}
			return { expr: `${c.use('cinematic\\model\\FollowModel')}::behind(${c.entity(p.entity)})`, calls };
		},
		sim: { kind: 'follow' },
	},
	{
		type: 'shoulder', className: 'ShoulderModel', aliases: ['over_shoulder'],
		description: 'Over-the-shoulder camera',
		params: [
			{ key: 'entity', type: 'entity', default: '@self', help: 'Entity to look over' },
			{ key: 'distance', type: 'float', default: 2.5, help: 'Distance behind the eyes' },
			{ key: 'side', type: 'float', default: 0.8, help: 'Positive = right shoulder, negative = left' },
			{ key: 'height', type: 'float', default: 0.2, help: 'Height relative to the eyes' },
			{ key: 'smoothing', type: 'float', default: 12.0, help: 'Position smoothing (0 = rigid)' },
		],
		php(p, c) {
			const calls = [];
			for (const key of ['distance', 'side', 'height', 'smoothing']) if (p[key] != null) calls.push([key, c.float(p[key])]);
			return { expr: `${c.use('cinematic\\model\\ShoulderModel')}::of(${c.entity(p.entity)})`, calls };
		},
		sim: { kind: 'shoulder' },
	},
	fixedAngleSpec('fixed_angle', 'FixedAngleModel', 'Follows a target from a constant angle and distance', [], { yaw: 0.0, pitch: 45.0, distance: 12.0, smoothing: 6.0 }),
	fixedAngleSpec('topdown', 'TopDownModel', "Bird's-eye view straight down", ['top_down', 'birdseye'], { yaw: 180.0, pitch: 89.9, distance: 18.0, smoothing: 6.0 }),
	fixedAngleSpec('isometric', 'IsometricModel', 'Classic isometric (35.26°) view', ['iso'], { yaw: 225.0, pitch: 35.264, distance: 16.0, smoothing: 6.0 }),
	fixedAngleSpec('sidescroller', 'SideScrollerModel', '2D platformer-style side view', ['side_scroller', '2d'], { yaw: 180.0, pitch: 5.0, distance: 14.0, smoothing: 8.0 }),
	{
		type: 'pov', className: 'PovModel', aliases: ['spectate', 'first_person'],
		description: "See through another entity's eyes",
		params: [
			{ key: 'entity', type: 'entity', default: '@self', help: 'Entity whose eyes to use' },
			{ key: 'behind', type: 'float', default: 0.0, help: 'Pull the camera back along the view direction' },
			{ key: 'offset', type: 'vector', default: null, help: 'World-space offset added to the eye position' },
		],
		php(p, c) {
			const calls = [];
			if (p.behind != null) calls.push(['behind', c.float(p.behind)]);
			if (p.offset != null) calls.push(['offset', c.vector(p.offset)]);
			return { expr: `${c.use('cinematic\\model\\PovModel')}::of(${c.entity(p.entity)})`, calls };
		},
		sim: { kind: 'pov' },
	},
	{
		type: 'dolly', className: 'DollyModel', aliases: ['track_shot', 'slide'],
		description: 'Straight move between two points (track shot)',
		intrinsicDuration: 5,
		params: [
			{ key: 'from', type: 'vector', default: null, fallback: 'current camera', help: 'Start of the track (empty = wherever the camera is)' },
			{ key: 'to', type: 'vector', default: null, required: true, help: 'End of the track' },
			{ key: 'look_at', type: 'anchor', default: null, optional: true, help: 'Keep a point or entity in frame' },
			{ key: 'ease', type: 'ease', default: 'in_out_sine', help: 'Easing of the move' },
			{ key: 'from_rotation', type: 'rotation', default: null, help: '[yaw, pitch] at the start (empty = current), used with to_rotation' },
			{ key: 'to_rotation', type: 'rotation', default: null, help: '[yaw, pitch] at the end, used when look_at is empty' },
		],
		php(p, c) {
			const calls = [];
			if (p.look_at != null) calls.push(['lookAt', c.anchor(p.look_at)]);
			if (p.ease != null) calls.push(['ease', c.ease(p.ease)]);
			if (p.to_rotation != null) calls.push(['rotations', p.from_rotation != null ? c.rotation(p.from_rotation) : 'null', c.rotation(p.to_rotation)]);
			const dolly = c.use('cinematic\\model\\DollyModel');
			const to = c.vector(p.to ?? [0, 0, 0]);
			return { expr: p.from != null ? `${dolly}::between(${c.vector(p.from)}, ${to})` : `${dolly}::to(${to})`, calls };
		},
		sim: { kind: 'dolly' },
	},
	{
		type: 'crane', className: 'CraneModel', aliases: ['jib', 'pedestal'],
		description: 'Vertical rise or descent',
		intrinsicDuration: 5,
		params: [
			{ key: 'base', type: 'vector', default: null, fallback: 'viewer eyes', help: 'Point above which the camera moves (default: the viewer\'s eyes)' },
			{ key: 'from_height', type: 'float', default: 0.0, help: 'Start height above the base' },
			{ key: 'to_height', type: 'float', default: 10.0, help: 'End height above the base' },
			{ key: 'look_at', type: 'anchor', default: null, optional: true, help: 'Keep a point or entity in frame' },
			{ key: 'ease', type: 'ease', default: 'in_out_sine', help: 'Easing of the move' },
		],
		php(p, c) {
			const calls = [];
			if (p.look_at != null) calls.push(['lookAt', c.anchor(p.look_at)]);
			if (p.ease != null) calls.push(['ease', c.ease(p.ease)]);
			const base = p.base != null ? c.vector(p.base) : c.viewerEyes();
			return { expr: `${c.use('cinematic\\model\\CraneModel')}::rise(${base}, ${c.float(p.from_height ?? 0.0)}, ${c.float(p.to_height ?? 10.0)})`, calls };
		},
		sim: { kind: 'crane' },
	},
	{
		type: 'attach', className: 'EntityAttachModel', aliases: ['entity_attach', 'mount'],
		description: 'Client-side camera attachment to an entity (smoothest, no server updates)',
		params: [
			{ key: 'entity', type: 'entity', default: '@self', help: 'Entity to attach the camera to' },
			{ key: 'attach_preset', type: 'preset', default: 'minecraft:third_person', help: 'third_person, third_person_front, follow_orbit or a custom preset' },
			{ key: 'lock_on', type: 'bool', default: false, help: 'Also target (look at) the entity, useful with follow_orbit' },
			{ key: 'entity_offset', type: 'vector', default: null, help: 'Pivot offset' },
		],
		php(p, c) {
			const calls = [];
			if (p.attach_preset != null) calls.push(['preset', c.string(p.attach_preset)]);
			if (p.lock_on != null) calls.push(['lockOn', c.bool(p.lock_on)]);
			if (p.entity_offset != null) calls.push(['entityOffset', c.vector(p.entity_offset)]);
			return { expr: `${c.use('cinematic\\model\\EntityAttachModel')}::to(${c.entity(p.entity)})`, calls };
		},
		sim: { kind: 'attach' },
	},
	{
		type: 'path', className: 'PathPlayback', aliases: ['spline'],
		description: 'Plays a saved camera path',
		commonParams: PATH_COMMON_PARAMS,
		params: [
			{ key: 'path', type: 'path', default: null, required: true, help: 'Name of a saved path (plugin_data/CinematicAPI/paths/<name>.json). "name" works too' },
			{ key: 'mode', type: 'mode', default: 'smooth', help: 'smooth (recommended), keyframe or spline' },
			{ key: 'speed', type: 'float', default: 1.0, help: 'Playback speed multiplier' },
			{ key: 'loop', type: 'bool', default: null, help: "Override the path's loop setting" },
		],
		php(p, c) {
			const name = p.path ?? p.name ?? '';
			c.use('cinematic\\Cinematic');
			const pre = [`$path = Cinematic::paths()->get(${c.string(name)}) ?? throw new \\InvalidArgumentException(${c.string(`Unknown camera path "${name}"`)});`];
			const calls = [];
			if (p.speed != null) calls.push(['speed', c.float(p.speed)]);
			if (p.loop != null) calls.push(['loop', c.bool(p.loop)]);
			return { pre, expr: `(new ${c.use('cinematic\\path\\PathPlayback')}($path, ${c.use('cinematic\\path\\PlaybackMode')}::${PlaybackMode.fromString(p.mode ?? 'smooth').toUpperCase()}))`, calls };
		},
		sim: { kind: 'path' },
	},
];

function orbitCalls(p, c) {
	const calls = [];
	if (p.radius != null) calls.push(['radius', c.float(p.radius)]);
	if (p.height != null) calls.push(['height', c.float(p.height)]);
	if (p.speed != null) calls.push(['speed', c.float(p.speed)]);
	if (p.clockwise != null) calls.push(['clockwise', c.bool(p.clockwise)]);
	if (p.look_offset != null) calls.push(['lookOffset', c.float(p.look_offset)]);
	if (p.revolutions != null) calls.push(['revolutions', c.float(p.revolutions)]);
	if (p.start_angle != null) calls.push(['startAngle', c.float(p.start_angle)]);
	return calls;
}

for (const model of MODELS) model.commonParams ??= COMMON_PARAMS;

/**
 * ModelAction::expectedDuration(): the "duration" parameter, otherwise the model's own length (dolly/crane 5 s,
 * spiral 10 s, revolutions, a non-looping path) when it can be created without a viewer; 0 otherwise.
 */
function modelEventDuration(d, resolvePath) {
	const p = d.params ?? {};
	if (p.duration != null) return Json.float(p.duration, 'duration');
	const spec = findModel(d.model);
	if (!spec) return 0;
	for (const param of spec.params) {
		const value = p[param.key];
		// entity references (and positions that default to the viewer) cannot be resolved before playing
		if (param.type === 'anchor' && (typeof value === 'string' || (value == null && !param.optional))) return 0;
		if (param.type === 'vector' && value == null && (param.required || param.fallback === 'viewer eyes')) return 0;
	}
	if (spec.type === 'path') {
		const path = resolvePath?.(p.path ?? p.name);
		if (!path) return 0;
		const loop = p.loop != null ? Json.bool(p.loop, 'loop') : path.loop;
		return loop ? 0 : path.getDuration() / Math.max(0.01, Number(p.speed ?? 1));
	}
	if (p.revolutions != null) {
		const speed = Number(p.speed ?? 20);
		return speed === 0 ? 0 : Math.abs((360 * Json.float(p.revolutions, 'revolutions')) / speed);
	}
	return spec.intrinsicDuration ?? 0;
}

export function findModel(type) {
	const lower = String(type ?? '').toLowerCase();
	return MODELS.find((m) => m.type === lower || m.aliases.includes(lower)) ?? null;
}

/** ModelFactory::applyCommon() as fluent calls. */
export function commonModelCalls(model, p, c) {
	const calls = [];
	if (model.type === 'path') {
		if (p.interval != null) calls.push(['interval', String(Math.trunc(p.interval))]);
		if (p.clear_on_finish != null) calls.push(['clearOnFinish', c.bool(p.clear_on_finish)]);
		return calls;
	}
	if (p.duration != null) calls.push(['duration', c.float(p.duration)]);
	if (p.interval != null) calls.push(['interval', String(Math.trunc(p.interval))]);
	if (p.preset != null) calls.push(['withPreset', c.string(p.preset)]);
	if (p.clear_on_finish != null) calls.push(['clearOnFinish', c.bool(p.clear_on_finish)]);
	return calls;
}

/** Parses an entity reference like ModelParams::resolveEntity(): {kind: 'viewer'|'player'|'entity', value} */
export function parseEntityReference(value) {
	if (value == null || value === '') return { kind: 'viewer' };
	const raw = String(value);
	const lower = raw.toLowerCase();
	if (lower === '@self' || lower === '@viewer' || lower === '@s') return { kind: 'viewer' };
	if (lower.startsWith('@entity:')) return { kind: 'entity', value: raw.slice(8) };
	if (lower.startsWith('@player:')) return { kind: 'player', value: raw.slice(8) };
	if (raw.trim() !== '' && Number.isFinite(Number(raw))) return { kind: 'entity', value: raw };
	return { kind: 'player', value: raw };
}

// ---------------------------------------------------------------------------------------------------------------
// Cutscene events (ActionFactory.php)

/**
 * Field types: float, int, string, text (multi-line), bool, ease, color, vector, vec2, rotation, enum, preset,
 * hud (list), model (model type + params), path (name or embedded path), mode.
 * `normalize(data)` reproduces what the plugin writes after reading the event (Action::fromArray()->toArray()).
 */
export const EVENT_TYPES = {
	camera: {
		label: 'Camera shot', track: 'camera', icon: '🎥', php: 'shot',
		description: 'Moves the camera to a shot (stops any running model or path).',
		fields: [
			{ key: 'preset', type: 'preset', default: 'minecraft:free', label: 'Preset' },
			{ key: 'position', type: 'vector', optional: true, label: 'Position' },
			{ key: 'rotation', type: 'rotation', optional: true, label: 'Rotation (yaw, pitch)' },
			{ key: 'lookAt', type: 'vector', optional: true, label: 'Look at', help: 'The client keeps the camera pointed at this point' },
			{ key: 'ease', type: 'ease', optional: true, label: 'Transition ease', help: 'Empty = instant cut' },
			{ key: 'easeTime', type: 'float', default: 1.0, label: 'Transition seconds', showIf: (d) => d.ease != null },
			{ key: 'viewOffset', type: 'vec2', optional: true, label: 'View offset' },
			{ key: 'entityOffset', type: 'vector', optional: true, label: 'Entity offset' },
			{ key: 'default', type: 'bool', optional: true, label: 'Mark as default camera' },
		],
		normalize(d) {
			const out = { preset: typeof d.preset === 'string' ? d.preset : 'minecraft:free' };
			if (d.position != null) out.position = Json.fromVector3(Json.toVector3(d.position, 'position'));
			if (d.rotation != null && typeof d.rotation === 'object') out.rotation = { yaw: Json.float(d.rotation.yaw ?? 0, 'rotation.yaw'), pitch: Json.float(d.rotation.pitch ?? 0, 'rotation.pitch') };
			if (d.lookAt != null) out.lookAt = Json.fromVector3(Json.toVector3(d.lookAt, 'lookAt'));
			if (d.ease != null) {
				out.ease = Ease.fromString(Json.string(d.ease, 'ease'));
				out.easeTime = Json.float(d.easeTime ?? 1.0, 'easeTime');
			}
			if (d.viewOffset != null) out.viewOffset = Json.fromVector2(Json.toVector2(d.viewOffset, 'viewOffset'));
			if (d.entityOffset != null) out.entityOffset = Json.fromVector3(Json.toVector3(d.entityOffset, 'entityOffset'));
			if (d.default != null) out.default = Json.bool(d.default, 'default');
			return out;
		},
		duration: (d) => (d.ease != null ? Number(d.easeTime ?? 1.0) : 0),
		summary: (d) => `${d.preset ?? 'minecraft:free'}${d.ease ? ` · ${d.ease} ${d.easeTime}s` : ' · cut'}`,
	},
	model: {
		label: 'Camera model', track: 'camera', icon: '🌀', php: 'modelType',
		description: 'Starts a camera model (orbit, follow, dolly...) by type with parameters.',
		fields: [
			{ key: 'model', type: 'model', default: 'orbit', label: 'Model' },
			{ key: 'params', type: 'params', default: {}, label: 'Parameters' },
		],
		normalize(d) {
			// PHP writes an empty params map as [] (empty array); {} is equivalent and easier to edit here
			const params = d.params == null ? {} : Json.array(d.params, 'params');
			return { model: Json.string(d.model ?? null, 'model'), params: Array.isArray(params) && params.length === 0 ? {} : params };
		},
		duration: (d, resolvePath) => modelEventDuration(d, resolvePath),
		summary: (d) => `${d.model}${d.params && d.params.duration != null ? ` · ${d.params.duration}s` : ''}`,
	},
	path: {
		label: 'Camera path', track: 'camera', icon: '〰️', php: 'path',
		description: 'Plays a camera path, referenced by name or embedded in the cutscene.',
		fields: [
			{ key: 'path', type: 'pathref', default: '', label: 'Path' },
			{ key: 'mode', type: 'mode', default: 'smooth', label: 'Playback mode' },
			{ key: 'speed', type: 'float', default: 1.0, min: 0.01, label: 'Speed' },
		],
		normalize(d) {
			const raw = d.path ?? null;
			const path = raw !== null && typeof raw === 'object' ? CameraPath.fromArray(raw).toArray() : Json.string(raw, 'path');
			const mode = d.mode != null ? PlaybackMode.fromString(Json.string(d.mode, 'mode')) : 'smooth';
			const speed = Json.float(d.speed ?? 1.0, 'speed');
			// PathAction: rejects speed <= 0, then clamps to PathPlayback's minimum of 0.01
			if (speed <= 0) throw new Error(`Path speed must be greater than 0, got ${phpRound(speed, 14)}`);
			return { path, mode, speed: Math.max(0.01, speed) };
		},
		duration: (d, resolvePath) => {
			const path = typeof d.path === 'object' && d.path !== null ? CameraPath.fromArray(d.path) : resolvePath?.(d.path);
			if (!path) return 0;
			const speed = Number(d.speed ?? 1);
			return speed > 0 ? path.getDuration() / speed : 0;
		},
		summary: (d) => `${typeof d.path === 'object' && d.path ? `${d.path.name ?? 'embedded'} (embedded)` : d.path || '(no path)'} · ${d.mode ?? 'smooth'}${Number(d.speed ?? 1) !== 1 ? ` · ${d.speed}x` : ''}`,
	},
	clear: {
		label: 'Clear camera', track: 'camera', icon: '👁️', php: 'clearCamera',
		description: "Returns the view to the viewer's eyes (the cutscene keeps running).",
		fields: [],
		normalize: () => ({}),
		duration: () => 0,
		summary: () => 'back to player view',
	},
	fade: {
		label: 'Fade', track: 'screen', icon: '◐', php: 'fade',
		description: 'Fades the screen to a colour and back.',
		fields: [
			{ key: 'color', type: 'color', default: '#000000', label: 'Colour', help: '#rrggbb, #rgb or a dye name (black, light_blue...)' },
			{ key: 'fadeIn', type: 'float', default: 0.5, min: 0, label: 'Fade in (s)' },
			{ key: 'stay', type: 'float', default: 0.5, min: 0, label: 'Stay (s)' },
			{ key: 'fadeOut', type: 'float', default: 0.5, min: 0, label: 'Fade out (s)' },
		],
		normalize(d) {
			Colors.parse(Json.string(d.color ?? '#000000', 'color'));
			validateNumbers(d, 'fadeIn', 'stay', 'fadeOut');
			return stripMeta(d); // EffectAction keeps the raw data; defaults apply when it runs
		},
		duration: (d) => Number(d.fadeIn ?? 0.5) + Number(d.stay ?? 0.5) + Number(d.fadeOut ?? 0.5),
		summary: (d) => `${d.color ?? '#000000'} · ${d.fadeIn ?? 0.5}/${d.stay ?? 0.5}/${d.fadeOut ?? 0.5}s`,
	},
	shake: {
		label: 'Shake', track: 'screen', icon: '〽️', php: 'shake',
		description: 'Shakes the camera (shakes stack on the client).',
		fields: [
			{ key: 'intensity', type: 'float', default: 0.5, min: 0, max: 4, label: 'Intensity (0-4)' },
			{ key: 'duration', type: 'float', default: 1.0, min: 0, label: 'Duration (s)' },
			{ key: 'shakeType', type: 'enum', options: ShakeType.values, default: 'rotational', label: 'Type' },
		],
		normalize(d) {
			ShakeType.fromString(Json.string(d.shakeType ?? 'rotational', 'shakeType'));
			validateNumbers(d, 'intensity', 'duration');
			return stripMeta(d);
		},
		duration: (d) => Number(d.duration ?? 0),
		summary: (d) => `${d.shakeType ?? 'rotational'} ${d.intensity ?? 0.5} · ${d.duration ?? 0}s`,
	},
	stop_shake: {
		label: 'Stop shake', track: 'screen', icon: '⏹', php: 'stopShake',
		description: 'Stops every running camera shake.',
		fields: [],
		normalize: (d) => stripMeta(d),
		duration: () => 0,
		summary: () => 'stop all shakes',
	},
	fov: {
		label: 'Field of view', track: 'screen', icon: '🔭', php: 'fov',
		description: 'Changes the field of view (zoom) or resets it.',
		fields: [
			{ key: 'reset', type: 'bool', default: false, label: 'Reset to the player\'s FOV' },
			{ key: 'fov', type: 'float', default: 70, min: 1, max: 179, label: 'FOV (degrees)', showIf: (d) => !d.reset },
			{ key: 'duration', type: 'float', default: 0.0, min: 0, label: 'Transition (s)' },
			{ key: 'ease', type: 'ease', default: 'linear', label: 'Ease' },
		],
		normalize(d) {
			Ease.fromString(Json.string(d.ease ?? 'linear', 'ease'));
			validateNumbers(d, 'fov', 'duration');
			if (d.reset != null) Json.bool(d.reset, 'reset');
			const out = { ...stripMeta(d) };
			if (out.reset === false) delete out.reset;
			if (out.reset) delete out.fov;
			return out;
		},
		duration: (d) => Number(d.duration ?? 0),
		summary: (d) => (d.reset ? 'reset' : `${d.fov ?? 70}°`) + (Number(d.duration ?? 0) > 0 ? ` · ${d.duration}s ${d.ease ?? 'linear'}` : ''),
	},
	hud: {
		label: 'HUD', track: 'screen', icon: '▦', php: 'hud',
		description: 'Shows or hides HUD elements (none selected = all; hiding keeps touch controls).',
		fields: [
			{ key: 'visible', type: 'bool', default: true, label: 'Visible' },
			{ key: 'elements', type: 'hud', default: [], label: 'Elements' },
		],
		normalize(d) {
			const elements = Object.values(Json.array(d.elements ?? [], 'elements')).map((e) => Json.string(e, 'elements'));
			for (const element of elements) {
				const normalized = element.trim().replace(/[ -]/g, '_').toLowerCase();
				if (!HUD_ELEMENTS.includes(normalized)) throw new Error(`Unknown HUD element "${element}". Valid: ${HUD_ELEMENTS.join(', ')}`);
			}
			// EffectAction keeps the raw data (only "visible" and "elements" are read when the event runs)
			return stripMeta(d);
		},
		duration: () => 0,
		summary: (d) => `${d.visible === false ? 'hide' : 'show'} ${d.elements && d.elements.length ? d.elements.join(', ') : 'all'}`,
	},
	title: {
		label: 'Title', track: 'text', icon: 'T', php: 'title',
		description: 'Big title with an optional subtitle. Supports § colour codes and placeholders.',
		fields: [
			{ key: 'title', type: 'string', default: '', label: 'Title' },
			{ key: 'subtitle', type: 'string', default: '', label: 'Subtitle' },
			{ key: 'fadeIn', type: 'float', default: 0.5, min: 0, label: 'Fade in (s)' },
			{ key: 'stay', type: 'float', default: 2.0, min: 0, label: 'Stay (s)' },
			{ key: 'fadeOut', type: 'float', default: 0.5, min: 0, label: 'Fade out (s)' },
		],
		normalize: (d) => ({
			title: Json.string(d.title ?? d.text ?? '', 'title'), subtitle: Json.string(d.subtitle ?? '', 'subtitle'),
			fadeIn: Json.float(d.fadeIn ?? 0.5, 'fadeIn'), stay: Json.float(d.stay ?? 2.0, 'stay'), fadeOut: Json.float(d.fadeOut ?? 0.5, 'fadeOut'),
		}),
		duration: (d) => Number(d.fadeIn ?? 0.5) + Number(d.stay ?? 2) + Number(d.fadeOut ?? 0.5),
		summary: (d) => d.title || '(empty title)',
	},
	message: textEvent('Chat message', 'message', '💬', 'Sends a chat message.'),
	actionbar: textEvent('Action bar', 'actionbar', '▭', 'Shows text above the hotbar.'),
	tip: textEvent('Tip', 'tip', 'ℹ', 'Shows a tip (above the hotbar, lower than the action bar).'),
	popup: textEvent('Popup', 'popup', '⬚', 'Shows a popup text.'),
	sound: {
		label: 'Sound', track: 'sound', icon: '♪', php: 'sound',
		description: 'Plays (or stops) a sound by its resource pack name, at the camera.',
		fields: [
			{ key: 'sound', type: 'string', default: 'random.levelup', label: 'Sound name', help: 'e.g. random.levelup, music.game.creative, mob.enderdragon.growl' },
			{ key: 'stop', type: 'bool', default: false, label: 'Stop instead of play', help: 'Stops this sound, or every sound when the name is empty' },
			{ key: 'volume', type: 'float', default: 1.0, min: 0, label: 'Volume', showIf: (d) => !d.stop },
			{ key: 'pitch', type: 'float', default: 1.0, min: 0, label: 'Pitch', showIf: (d) => !d.stop },
		],
		normalize(d) {
			const sound = Json.string(d.sound ?? '', 'sound');
			if (d.stop != null && Json.bool(d.stop, 'stop')) return { sound, stop: true };
			return { sound, volume: Json.float(d.volume ?? 1.0, 'volume'), pitch: Json.float(d.pitch ?? 1.0, 'pitch') };
		},
		duration: () => 0,
		summary: (d) => (d.stop ? `stop ${d.sound || 'all'}` : d.sound),
	},
	command: {
		label: 'Command', track: 'world', icon: '/', php: 'command',
		description: 'Runs a command as the console or as the viewer. Supports placeholders: give {player} diamond 1.',
		fields: [
			{ key: 'command', type: 'string', default: '', label: 'Command', help: 'Without the leading slash' },
			{ key: 'as', type: 'enum', options: ['console', 'player'], default: 'console', label: 'Run as' },
		],
		normalize(d) {
			// CommandAction: "as" is "console" or "player" (any letter case), anything else is rejected
			const as = Json.string(d.as ?? 'console', 'as').toLowerCase();
			if (as !== 'console' && as !== 'player') throw new Error(`"as" must be "console" or "player", got "${as}"`);
			return { command: Json.string(d.command ?? '', 'command'), as };
		},
		duration: () => 0,
		summary: (d) => `/${String(d.command ?? '').replace(/^\//, '')}${d.as === 'player' ? ' (as player)' : ''}`,
	},
	teleport: {
		label: 'Teleport', track: 'world', icon: '⤳', php: 'teleport',
		description: "Teleports the viewer's body (not the camera), e.g. to load chunks near the next shot.",
		fields: [
			{ key: 'position', type: 'vector', default: [0, 64, 0], label: 'Position' },
			{ key: 'yaw', type: 'float', optional: true, label: 'Yaw' },
			{ key: 'pitch', type: 'float', optional: true, label: 'Pitch' },
			{ key: 'world', type: 'string', optional: true, label: 'World folder' },
		],
		normalize(d) {
			const out = { position: Json.fromVector3(Json.toVector3(d.position ?? null, 'position')) };
			const yaw = Json.floatOrNull(d.yaw ?? null, 'yaw');
			const pitch = Json.floatOrNull(d.pitch ?? null, 'pitch');
			if (yaw !== null) out.yaw = yaw;
			if (pitch !== null) out.pitch = pitch;
			if (typeof d.world === 'string') out.world = d.world;
			return out;
		},
		duration: () => 0,
		summary: (d) => {
			const p = d.position ? Json.toVector3(d.position) : { x: 0, y: 0, z: 0 };
			return `${p.x} ${p.y} ${p.z}${d.world ? ` in ${d.world}` : ''}`;
		},
	},
};

function textEvent(label, kind, icon, description) {
	return {
		label, track: 'text', icon, php: kind, description: `${description} Supports § colour codes and placeholders.`,
		fields: [{ key: 'text', type: 'string', default: '', label: 'Text' }],
		normalize: (d) => ({ text: Json.string(d.text ?? '', 'text') }),
		duration: () => 0,
		summary: (d) => d.text || '(empty)',
	};
}

/** EffectAction::validateNumbers(): present values must be numbers >= 0. */
function validateNumbers(d, ...keys) {
	for (const key of keys) {
		if (d[key] != null && Json.float(d[key], key) < 0) throw new Error(`"${key}" cannot be negative`);
	}
}

/** Copies an effect's data (EffectAction keeps unknown keys) without the event's time and type. */
function stripMeta(d) {
	const copy = { ...d };
	delete copy.time;
	delete copy.type;
	return copy;
}

export const EVENT_TRACKS = [
	{ id: 'camera', label: 'Camera' },
	{ id: 'screen', label: 'Screen' },
	{ id: 'text', label: 'Text' },
	{ id: 'sound', label: 'Sound' },
	{ id: 'world', label: 'World' },
];

/** Default data for a new event of a type. */
export function defaultEventData(type) {
	const spec = EVENT_TYPES[type];
	const data = {};
	for (const field of spec.fields) {
		if (field.optional) continue;
		data[field.key] = structuredClone(field.default);
	}
	if (type === 'model') data.params = { duration: 6 };
	if (type === 'camera') data.position = [0, 80, 0];
	return data;
}

// ---------------------------------------------------------------------------------------------------------------
// Event length (resizing events on the Cutscene Builder timeline)

/** Shortest length an event gets by resizing it: one server tick. */
export const MIN_EVENT_LENGTH = 0.05;

/** PathAction::MIN_SPEED (PathPlayback::speed() clamps to it too). */
const MIN_PATH_SPEED = 0.01;

/** A number field as the action reads it (a number or a numeric string; missing = fallback), otherwise NaN. */
const numberOr = (value, fallback) => {
	if (value == null) return fallback;
	return typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
};

/**
 * How the length of an event (Action::getDuration()) can be changed, e.g. by dragging its end on the timeline.
 * The length is not stored: it comes from the event's fields, and which one depends on the type:
 *  - camera shot with an ease: easeTime (Shot::getEaseTime()); a cut has no length
 *  - model: params.duration (ModelAction: "duration" wins over the model's own length), or params.revolutions when
 *    the length comes from them (OrbitModel::revolutions(): 360 * turns / |speed|); a path model: params.speed
 *    (PathPlayback::getExpectedDuration() = path length / speed), unless it loops or the path is not in the library
 *  - path: speed (PathAction::getDuration() = path length / speed, at least PathAction::MIN_SPEED), when the path
 *    is embedded or in the library
 *  - fade, title: stay (the length is fade in + stay + fade out; in and out are kept, stay never goes below 0)
 *  - shake: duration; field of view: duration (the transition; 0 = an instant change)
 * Instant events (HUD, chat message, action bar, tip, popup, sound, command, teleport, clear camera, stop shake)
 * give null, like events whose length cannot be worked out here.
 *
 * Returns {key, inParams, label, unit, min, max, value(length)}: the field (in data.params when inParams), the
 * shortest and longest length it allows, and the field value that gives a length.
 */
export function eventResizer(event, resolvePath) {
	const d = event.data ?? {};
	const field = (key, label, unit, min, value) => ({ key, inParams: false, label, unit, min, max: Infinity, value });
	switch (event.type) {
		case 'camera':
			return d.ease != null ? field('easeTime', 'Transition', 's', MIN_EVENT_LENGTH, (length) => length) : null;
		case 'model':
			return modelResizer(d, resolvePath);
		case 'path': {
			let path;
			try {
				path = d.path !== null && typeof d.path === 'object' ? CameraPath.fromArray(d.path) : resolvePath?.(d.path);
			} catch {
				return null;
			}
			return pathSpeedResizer(path, false);
		}
		case 'fade':
		case 'title': {
			const fadeIn = numberOr(d.fadeIn, 0.5);
			const fadeOut = numberOr(d.fadeOut, 0.5);
			if (!(fadeIn >= 0 && fadeOut >= 0)) return null;
			return field('stay', 'Stay', 's', Math.max(MIN_EVENT_LENGTH, fadeIn + fadeOut), (length) => Math.max(0, length - fadeIn - fadeOut));
		}
		case 'shake':
			return field('duration', 'Duration', 's', MIN_EVENT_LENGTH, (length) => length);
		case 'fov':
			return field('duration', 'Transition', 's', 0, (length) => length);
		default:
			return null;
	}
}

function pathSpeedResizer(path, inParams) {
	const length = path ? path.getDuration() : 0;
	if (!(length > 0)) return null;
	return { key: 'speed', inParams, label: 'Speed', unit: '×', min: Math.min(MIN_EVENT_LENGTH, length / MIN_PATH_SPEED), max: length / MIN_PATH_SPEED, value: (seconds) => length / seconds };
}

function modelResizer(d, resolvePath) {
	const spec = findModel(d.model);
	const p = d.params ?? {};
	if (!spec || typeof p !== 'object' || (Array.isArray(p) && p.length)) return null;
	if (spec.type === 'path') {
		// PathPlayback ignores "duration" (ModelAction still counts it for the cutscene length): leave those alone
		if (p.duration != null) return null;
		const path = resolvePath?.(p.path ?? p.name);
		let loop;
		try {
			loop = p.loop != null ? Json.bool(p.loop, 'loop') : path?.loop;
		} catch {
			return null;
		}
		return loop ? null : pathSpeedResizer(path, true);
	}
	if (p.duration == null && p.revolutions != null) {
		let counted = 0;
		try { counted = modelEventDuration(d, resolvePath); } catch { /* invalid: set the duration instead */ }
		const speed = numberOr(p.speed, 20);
		const turns = numberOr(p.revolutions, NaN);
		if (counted > 0 && speed !== 0 && Number.isFinite(speed) && Number.isFinite(turns)) {
			return { key: 'revolutions', inParams: true, label: 'Revolutions', unit: 'turns', min: MIN_EVENT_LENGTH, max: Infinity, value: (length) => (Math.sign(turns) || 1) * (length * Math.abs(speed)) / 360 };
		}
	}
	return { key: 'duration', inParams: true, label: 'Duration', unit: 's', min: MIN_EVENT_LENGTH, max: Infinity, value: (length) => length };
}

/**
 * Gives an event a new length by changing the field eventResizer() names, in place. The length is clamped to what
 * the field allows. Returns the event's new length (Action::getDuration()), or null when its length cannot change.
 */
export function setEventLength(event, length, resolvePath) {
	const resizer = eventResizer(event, resolvePath);
	if (!resizer || !Number.isFinite(length)) return null;
	if (resizer.inParams && (event.data.params == null || Array.isArray(event.data.params))) event.data.params = {};
	const fields = resizer.inParams ? event.data.params : event.data;
	const target = Math.min(resizer.max, Math.max(resizer.min, length));
	const exact = resizer.value(target);
	// the shortest value that keeps the length within half a millisecond (a speed of 0.6667 rather than 0.666667)
	for (let digits = 3; digits <= 6; digits++) {
		fields[resizer.key] = Math.round(exact * 10 ** digits) / 10 ** digits;
		if (Math.abs(Cutscene.eventDuration(event, resolvePath) - target) < 5e-4) break;
	}
	return Cutscene.eventDuration(event, resolvePath);
}

// ---------------------------------------------------------------------------------------------------------------
// Cutscene model (cutscene/Cutscene.php)

let nextEventId = 1;

/** Event types in ActionFactory registration order (used in error messages, like PHP). */
const FACTORY_ORDER = ['camera', 'model', 'path', 'fade', 'shake', 'stop_shake', 'fov', 'hud', 'clear', 'title', 'message', 'actionbar', 'tip', 'popup', 'sound', 'command', 'teleport'];

export class Cutscene {
	static FORMAT = 'cinematic:cutscene';
	static VERSION = 1;
	static DEFAULT_SKIP_HINT = '§7Sneak to skip';

	constructor(name = 'cutscene') {
		this.name = name;
		this.description = '';
		this.settings = { skippable: true, skipHint: Cutscene.DEFAULT_SKIP_HINT, hideHud: true, freeze: true, invisible: false, restorePosition: true };
		/** Explicit length in seconds, or null = ends with the last action. */
		this.duration = null;
		/** @type {{id:number, time:number, type:string, data:object}[]} */
		this.events = [];
	}

	add(time, type, data) {
		if (!EVENT_TYPES[type]) throw new Error(`Unknown cutscene event type "${type}"`);
		const event = { id: nextEventId++, time: Math.max(0, time), type, data };
		this.events.push(event);
		return event;
	}

	/** Stable sort by time (events at the same time keep their insertion order). */
	getEvents() {
		return this.events.map((e, i) => [i, e]).sort((a, b) => a[1].time - b[1].time || a[0] - b[0]).map(([, e]) => e);
	}

	/** Duration of one event's action (Action::getDuration()). */
	static eventDuration(event, resolvePath) {
		try {
			return Math.max(0, EVENT_TYPES[event.type].duration(event.data, resolvePath) || 0);
		} catch {
			return 0;
		}
	}

	/** Cutscene::getDuration(): explicit, or the end of the last action (at least 0.05s). */
	getDuration(resolvePath) {
		if (this.duration !== null) return this.duration;
		let end = 0;
		for (const event of this.events) end = Math.max(end, event.time + Cutscene.eventDuration(event, resolvePath));
		return Math.max(end, 0.05);
	}

	/** Cutscene::toArray(): events are {"time", "type", ...action fields}. Throws on invalid event data. */
	toArray() {
		const events = this.getEvents().map((event, index) => {
			try {
				return { time: event.time, type: event.type, ...EVENT_TYPES[event.type].normalize(event.data) };
			} catch (e) {
				throw new Error(`Event #${index + 1} (${event.type} at ${event.time}s): ${e.message}`);
			}
		});
		return {
			format: Cutscene.FORMAT,
			version: Cutscene.VERSION,
			name: this.name,
			description: this.description,
			settings: { ...this.settings },
			duration: this.duration,
			events,
		};
	}

	toJson() {
		return JSON.stringify(this.toArray(), null, 4);
	}

	/** Cutscene::fromArray() */
	static fromArray(data, fallbackName = 'cutscene') {
		const name = data.name ?? fallbackName;
		const cutscene = new Cutscene(typeof name === 'string' && name !== '' ? name : fallbackName);
		if (typeof data.description === 'string') cutscene.description = data.description;
		const s = data.settings && typeof data.settings === 'object' ? data.settings : {};
		cutscene.settings.skippable = Json.bool(s.skippable ?? true, 'settings.skippable');
		cutscene.settings.hideHud = Json.bool(s.hideHud ?? true, 'settings.hideHud');
		cutscene.settings.freeze = Json.bool(s.freeze ?? true, 'settings.freeze');
		cutscene.settings.invisible = Json.bool(s.invisible ?? false, 'settings.invisible');
		cutscene.settings.restorePosition = Json.bool(s.restorePosition ?? true, 'settings.restorePosition');
		if (Object.prototype.hasOwnProperty.call(s, 'skipHint')) cutscene.settings.skipHint = s.skipHint === null ? null : Json.string(s.skipHint, 'settings.skipHint');
		cutscene.duration = Json.floatOrNull(data.duration ?? null, 'duration');
		Object.values(Json.array(data.events ?? [], 'events')).forEach((raw, index) => {
			try {
				const event = Json.array(raw, 'event');
				const type = Json.string(event.type ?? null, 'type').toLowerCase();
				if (!EVENT_TYPES[type]) throw new Error(`Unknown cutscene event type "${type}". Valid types: ${FACTORY_ORDER.join(', ')}`);
				const fields = EVENT_TYPES[type].normalize(event);
				cutscene.add(Json.float(event.time ?? 0.0, 'time'), type, fields);
			} catch (e) {
				throw new Error(`Event #${index + 1}: ${e.message}`);
			}
		});
		return cutscene;
	}

	static fromJson(json, fallbackName = 'cutscene') {
		let data;
		try {
			data = JSON.parse(json);
		} catch (e) {
			throw new Error(`Invalid JSON: ${e.message}`);
		}
		return Cutscene.fromArray(Json.array(data, 'cutscene'), fallbackName);
	}

	/** Names of the saved paths this cutscene references (for warnings and the plugin generator). */
	getReferencedPaths() {
		const names = new Set();
		for (const event of this.events) {
			if (event.type === 'path' && typeof event.data.path === 'string' && event.data.path !== '') names.add(event.data.path);
			if (event.type === 'model' && findModel(event.data.model)?.type === 'path') {
				const name = event.data.params?.path ?? event.data.params?.name;
				if (name) names.add(String(name));
			}
		}
		return [...names];
	}
}

export { isValidName, phpRound };

// ---------------------------------------------------------------------------------------------------------------
// Commands and permissions (command/*.php + plugin.yml)

export const PERMISSIONS = {
	'cinematic.command': { default: 'true', description: 'Use /cinematic (each sub-command has its own permission)' },
	'cinematic.command.skip': { default: 'true', description: 'Skip skippable cutscenes with /cinematic skip' },
	'cinematic.command.camera': { default: 'op', description: 'Presets, fade, shake, FOV, HUD and camera models' },
	'cinematic.command.path': { default: 'op', description: 'List, play, generate and delete camera paths' },
	'cinematic.command.editor': { default: 'op', description: 'In-game path editor' },
	'cinematic.command.cutscene': { default: 'op', description: 'Play and manage cutscenes' },
	'cinematic.command.replay': { default: 'op', description: 'Record, delete and convert replays (includes .watch)' },
	'cinematic.command.replay.watch': { default: 'op', description: 'Watch replays and control playback' },
	'cinematic.command.reload': { default: 'op', description: 'Reload paths and cutscenes from disk' },
};

const target = (help = 'Player name, @s (you) or @a (everyone online)') => ({ name: 'player', type: 'target', help });

/**
 * Every sub-command. `args` are positional; `keyValues` marks a key=value tail.
 * `inGame` = the sender must be a player.
 */
export const COMMANDS = [
	{ id: 'help', group: 'General', usage: 'help [page|command]', permission: 'cinematic.command', description: 'List the sub-commands you can use', args: [{ name: 'filter', type: 'string', optional: true, help: 'Page number or command name' }] },
	{ id: 'version', group: 'General', usage: 'version', aliases: ['about', 'info'], permission: 'cinematic.command', description: 'Plugin version and statistics', args: [] },
	{ id: 'reload', group: 'General', usage: 'reload', permission: 'cinematic.command.reload', description: 'Reload paths and cutscenes from disk', args: [] },
	{ id: 'skip', group: 'General', usage: 'skip', permission: 'cinematic.command.skip', inGame: true, description: 'Skip the cutscene you are watching', args: [] },

	{ id: 'presets', group: 'Camera', usage: 'presets', permission: 'cinematic.command.camera', description: 'List camera presets', args: [] },
	{ id: 'preset', group: 'Camera', usage: 'preset <name> [player|@a] [ease seconds]', permission: 'cinematic.command.camera', description: 'Switch to a camera preset (eases with in_out_sine)', args: [
		{ name: 'name', type: 'preset', required: true },
		target(),
		{ name: 'seconds', type: 'float', optional: true, min: 0, help: 'Transition time' },
	] },
	{ id: 'reset', group: 'Camera', usage: 'reset [player|@a]', aliases: ['clear'], permission: 'cinematic.command.camera', description: 'Give the camera back (stops models, FOV, shake, HUD)', args: [target()] },
	{ id: 'stop', group: 'Camera', usage: 'stop [player|@a]', permission: 'cinematic.command.camera', description: 'Stop everything: cutscene, replay, editor and camera', args: [target()] },
	{ id: 'fade', group: 'Camera', usage: 'fade [color] [in] [stay] [out] [player|@a]', permission: 'cinematic.command.camera', description: 'Fade the screen to a colour (#rrggbb or dye name) and back', args: [
		{ name: 'color', type: 'color', default: 'black' },
		{ name: 'in', type: 'float', default: 0.5, min: 0, max: 10 },
		{ name: 'stay', type: 'float', default: 0.5, min: 0, max: 10 },
		{ name: 'out', type: 'float', default: 0.5, min: 0, max: 10 },
		target(),
	] },
	{ id: 'shake', group: 'Camera', usage: 'shake [intensity] [seconds] [rotational|positional] [player|@a]', permission: 'cinematic.command.camera', description: 'Shake the camera (intensity 0-4, 0 stops all shakes)', args: [
		{ name: 'intensity', type: 'float', default: 0.5, min: 0, max: 4 },
		{ name: 'seconds', type: 'float', default: 1.0, min: 0, max: 60 },
		{ name: 'type', type: 'enum', options: ['rotational', 'positional'], default: 'rotational' },
		target(),
	] },
	{ id: 'fov', group: 'Camera', usage: 'fov <degrees|reset> [seconds] [player|@a]', permission: 'cinematic.command.camera', description: 'Change the field of view (1-179) or reset it', args: [
		{ name: 'degrees', type: 'string', required: true, default: '50', min: 1, max: 179, help: 'Degrees (1-179) or "reset"' },
		{ name: 'seconds', type: 'float', default: 0, min: 0, max: 30 },
		target(),
	] },
	{ id: 'hud', group: 'Camera', usage: 'hud <show|hide> [player|@a] [elements...]', permission: 'cinematic.command.camera', description: 'Show or hide HUD elements', args: [
		{ name: 'visibility', type: 'enum', options: ['hide', 'show'], required: true },
		target(),
		{ name: 'elements', type: 'hud', optional: true, help: 'None = all (hiding keeps touch controls)' },
	] },
	{ id: 'models', group: 'Camera', usage: 'models', permission: 'cinematic.command.camera', description: 'List camera model types and their aliases', args: [] },
	{ id: 'model', group: 'Camera', usage: 'model <type> [key=value...] [for=<player|@a>]', permission: 'cinematic.command.camera', description: 'Play a camera model, e.g. model orbit center=here radius=8 duration=10', args: [], special: 'model' },

	{ id: 'path list', group: 'Paths', usage: 'path list', aliases: ['paths'], permission: 'cinematic.command.path', description: 'List saved paths', args: [] },
	{ id: 'path play', group: 'Paths', usage: 'path play <name> [player|@a] [smooth|keyframe|spline] [speed]', permission: 'cinematic.command.path', description: 'Play a saved path', args: [
		{ name: 'name', type: 'name', required: true },
		target(),
		{ name: 'mode', type: 'enum', options: ['smooth', 'keyframe', 'spline'], default: 'smooth' },
		{ name: 'speed', type: 'float', default: 1.0, min: 0.05, max: 20 },
	] },
	{ id: 'path info', group: 'Paths', usage: 'path info <name>', permission: 'cinematic.command.path', description: 'Keyframes, duration and length of a path', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'path delete', group: 'Paths', usage: 'path delete <name>', permission: 'cinematic.command.path', description: 'Delete a path file', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'path copy', group: 'Paths', usage: 'path copy <name> <new name>', permission: 'cinematic.command.path', description: 'Save a copy of a path', args: [{ name: 'name', type: 'name', required: true }, { name: 'new name', type: 'name', required: true }] },
	{ id: 'path reverse', group: 'Paths', usage: 'path reverse <name> <new name>', permission: 'cinematic.command.path', description: 'Save a reversed copy of a path', args: [{ name: 'name', type: 'name', required: true }, { name: 'new name', type: 'name', required: true }] },
	{ id: 'path generate', group: 'Paths', usage: 'path generate <orbit|spiral|line|figure8|crane> <name> key=value...', permission: 'cinematic.command.path', description: 'Generate and save a path (positions default to your eyes; "here" and ~ work)', args: [], special: 'generate' },
	{ id: 'path reload', group: 'Paths', usage: 'path reload', permission: 'cinematic.command.path', description: 'Reload path files', args: [] },

	{ id: 'editor', group: 'Editor', usage: 'editor <name>', aliases: ['edit'], permission: 'cinematic.command.editor', inGame: true, description: 'Start editing a path (creates it if new), with hotbar tools and particle preview', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'editor save', group: 'Editor', usage: 'editor save', permission: 'cinematic.command.editor', inGame: true, description: 'Save without leaving', args: [] },
	{ id: 'editor exit', group: 'Editor', usage: 'editor exit [save]', permission: 'cinematic.command.editor', inGame: true, description: 'Leave the editor (optionally saving)', args: [{ name: 'save', type: 'enum', options: ['', 'save'], optional: true }] },
	{ id: 'editor undo', group: 'Editor', usage: 'editor undo', permission: 'cinematic.command.editor', inGame: true, description: 'Undo the last change', args: [] },
	{ id: 'editor add', group: 'Editor', usage: 'editor add', permission: 'cinematic.command.editor', inGame: true, description: 'Add a keyframe where you are', args: [] },
	{ id: 'editor select', group: 'Editor', usage: 'editor select <number>', permission: 'cinematic.command.editor', inGame: true, description: 'Select a keyframe', args: [{ name: 'number', type: 'int', required: true, default: 1, min: 1 }] },
	{ id: 'editor duration', group: 'Editor', usage: 'editor duration <seconds>', permission: 'cinematic.command.editor', inGame: true, description: 'Time to reach the selected keyframe', args: [{ name: 'seconds', type: 'float', required: true, default: 2, min: 0, max: 600 }] },
	{ id: 'editor hold', group: 'Editor', usage: 'editor hold <seconds>', permission: 'cinematic.command.editor', inGame: true, description: 'Time to stay at the selected keyframe', args: [{ name: 'seconds', type: 'float', required: true, default: 1, min: 0, max: 600 }] },
	{ id: 'editor ease', group: 'Editor', usage: 'editor ease <ease>', permission: 'cinematic.command.editor', inGame: true, description: 'Easing of the selected keyframe', args: [{ name: 'ease', type: 'ease', required: true, default: 'in_out_sine' }] },
	{ id: 'editor lookat', group: 'Editor', usage: 'editor lookat <x> <y> <z>|here|off', permission: 'cinematic.command.editor', inGame: true, description: 'Aim the selected keyframe at a point', args: [{ name: 'target', type: 'rest', required: true, default: 'here', help: '"x y z", "here" or "off"' }] },
	{ id: 'editor interpolation', group: 'Editor', usage: 'editor interpolation <catmull_rom|linear|step>', permission: 'cinematic.command.editor', inGame: true, description: 'How keyframes are connected', args: [{ name: 'interpolation', type: 'enum', options: ['catmull_rom', 'linear', 'step'], required: true }] },
	{ id: 'editor loop', group: 'Editor', usage: 'editor loop <on|off>', permission: 'cinematic.command.editor', inGame: true, description: 'Loop the path', args: [{ name: 'loop', type: 'enum', options: ['on', 'off'], required: true }] },
	{ id: 'editor speed', group: 'Editor', usage: 'editor speed <blocks/s>', permission: 'cinematic.command.editor', inGame: true, description: 'Retime the path to a constant speed', args: [{ name: 'blocks per second', type: 'float', required: true, default: 4, min: 0.05, max: 200 }] },
	{ id: 'editor total', group: 'Editor', usage: 'editor total <seconds>', permission: 'cinematic.command.editor', inGame: true, description: 'Retime the path to a total duration', args: [{ name: 'seconds', type: 'float', required: true, default: 10, min: 0.1, max: 3600 }] },
	{ id: 'editor preview', group: 'Editor', usage: 'editor preview [selected]', permission: 'cinematic.command.editor', inGame: true, description: 'Play the path (or from the selected keyframe)', args: [{ name: 'from', type: 'enum', options: ['', 'selected'], optional: true }] },
	{ id: 'editor tools', group: 'Editor', usage: 'editor tools', permission: 'cinematic.command.editor', inGame: true, description: 'Give the hotbar tools again', args: [] },

	{ id: 'cutscene list', group: 'Cutscenes', usage: 'cutscene list', aliases: ['cs', 'cutscenes'], permission: 'cinematic.command.cutscene', description: 'List cutscenes', args: [] },
	{ id: 'cutscene play', group: 'Cutscenes', usage: 'cutscene play <name> [player|@a]', permission: 'cinematic.command.cutscene', description: 'Play a cutscene', args: [{ name: 'name', type: 'name', required: true }, target()] },
	{ id: 'cutscene stop', group: 'Cutscenes', usage: 'cutscene stop [player|@a]', permission: 'cinematic.command.cutscene', description: 'Stop a running cutscene', args: [target()] },
	{ id: 'cutscene info', group: 'Cutscenes', usage: 'cutscene info <name>', permission: 'cinematic.command.cutscene', description: 'Duration and events of a cutscene', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'cutscene reload', group: 'Cutscenes', usage: 'cutscene reload', permission: 'cinematic.command.cutscene', description: 'Reload cutscene files', args: [] },

	{ id: 'replay record', group: 'Replays', usage: 'replay record <name> [radius] [max seconds]', permission: 'cinematic.command.replay', inGame: true, description: 'Start recording your world (optionally only around you)', args: [
		{ name: 'name', type: 'name', required: true },
		{ name: 'radius', type: 'float', optional: true, min: 1, max: 10000, help: 'Blocks around you (empty = whole world)' },
		{ name: 'max seconds', type: 'float', optional: true, min: 1, help: 'Stop automatically' },
	] },
	{ id: 'replay stop', group: 'Replays', usage: 'replay stop [name]', permission: 'cinematic.command.replay', description: 'Stop and save a recording', args: [{ name: 'name', type: 'name', optional: true }] },
	{ id: 'replay mark', group: 'Replays', usage: 'replay mark <label>', permission: 'cinematic.command.replay', description: 'Add a timeline marker to running recordings', args: [{ name: 'label', type: 'rest', optional: true, default: 'Marker' }] },
	{ id: 'replay list', group: 'Replays', usage: 'replay list', permission: 'cinematic.command.replay', description: 'List saved replays and running recordings', args: [] },
	{ id: 'replay info', group: 'Replays', usage: 'replay info <name>', permission: 'cinematic.command.replay', description: 'Actors, markers and changed blocks of a replay', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'replay delete', group: 'Replays', usage: 'replay delete <name>', permission: 'cinematic.command.replay', description: 'Delete a replay file', args: [{ name: 'name', type: 'name', required: true }] },
	{ id: 'replay topath', group: 'Replays', usage: 'replay topath <replay> <actor> [path] [spacing]', permission: 'cinematic.command.replay', description: "Turn an actor's movement into a camera path", args: [
		{ name: 'replay', type: 'name', required: true },
		{ name: 'actor', type: 'string', required: true, help: 'Actor name or id' },
		{ name: 'path', type: 'name', optional: true, help: 'Default: <replay>_<actor>' },
		{ name: 'spacing', type: 'float', optional: true, default: 0.5, min: 0.05, max: 10, help: 'Seconds between keyframes' },
	] },
	{ id: 'replay play', group: 'Replays', usage: 'replay play <name> [player|@a]', permission: 'cinematic.command.replay.watch', description: 'Watch a replay (alias: watch)', args: [{ name: 'name', type: 'name', required: true }, target()] },
	{ id: 'replay pause', group: 'Replays', usage: 'replay pause', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Pause the replay you are watching', args: [] },
	{ id: 'replay resume', group: 'Replays', usage: 'replay resume', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Resume (alias: unpause; toggle switches)', args: [] },
	{ id: 'replay speed', group: 'Replays', usage: 'replay speed <x>', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Playback speed (0.1 - 10)', args: [{ name: 'speed', type: 'float', required: true, default: 2, min: 0.1, max: 10 }] },
	{ id: 'replay seek', group: 'Replays', usage: 'replay seek <seconds>', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Jump to a time', args: [{ name: 'seconds', type: 'float', required: true, default: 0, min: 0 }] },
	{ id: 'replay skip', group: 'Replays', usage: 'replay skip <±seconds>', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Skip forward or back (default 10)', args: [{ name: 'seconds', type: 'float', optional: true, default: 10 }] },
	{ id: 'replay restart', group: 'Replays', usage: 'replay restart', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Start the replay again', args: [] },
	{ id: 'replay follow', group: 'Replays', usage: 'replay follow <actor> [distance]', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Chase camera behind an actor', args: [{ name: 'actor', type: 'string', required: true }, { name: 'distance', type: 'float', optional: true, default: 4, min: 0.5, max: 64 }] },
	{ id: 'replay pov', group: 'Replays', usage: 'replay pov <actor>', permission: 'cinematic.command.replay.watch', inGame: true, description: "See through an actor's eyes", args: [{ name: 'actor', type: 'string', required: true }] },
	{ id: 'replay orbit', group: 'Replays', usage: 'replay orbit <actor> [radius]', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Orbit around an actor', args: [{ name: 'actor', type: 'string', required: true }, { name: 'radius', type: 'float', optional: true, default: 6, min: 1, max: 64 }] },
	{ id: 'replay free', group: 'Replays', usage: 'replay free', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Free camera (fly around)', args: [] },
	{ id: 'replay leave', group: 'Replays', usage: 'replay leave', permission: 'cinematic.command.replay.watch', inGame: true, description: 'Stop watching (alias: exit)', args: [] },
];
