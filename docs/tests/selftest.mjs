#!/usr/bin/env node
/**
 * Self-test of the JavaScript port (docs/assets/js/cinematic.js + catalog.js) against values derived from the
 * PHP sources (src/cinematic). Run from the repository root:
 *
 *     node docs/tests/selftest.mjs
 *
 * Exits with code 1 when a check fails.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
	Ease, EASES, CameraMath, CameraPath, Keyframe, PathGenerator, PathPlaybackPreview, Interpolation, PlaybackMode, Replay, Colors, Json, phpRound, vec, vecDistance,
} from '../assets/js/cinematic.js';
import { Cutscene, MODELS, HUD_ELEMENTS, findModel, eventResizer, setEventLength, MIN_EVENT_LENGTH } from '../assets/js/catalog.js';
import { buildModel, simulateModel, modelPoseAt, presetCamera, resolvePreset, EYE_HEIGHT, ORBIT_RADIUS, THIRD_PERSON_DISTANCE } from '../assets/js/modelsim.js';
import { cutsceneCamera, previewViewerFeet } from '../assets/js/cutscenesim.js';
import { pathToPhp, pathCommands, cutsceneToPhp, modelToPhp, modelToCommand, phpString } from '../assets/js/codegen.js';
import { sha256 } from '../assets/js/phar.js';
import { pluginYml, mainPhp, validate as validatePlugin } from '../assets/js/plugingen.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let failures = 0;
let checks = 0;

function ok(condition, message) {
	checks++;
	if (!condition) {
		failures++;
		console.error(`✗ ${message}`);
	}
}
function near(actual, expected, message, epsilon = 1e-6) {
	ok(Math.abs(actual - expected) <= epsilon, `${message}: expected ${expected}, got ${actual}`);
}
function nearVec(actual, expected, message, epsilon = 1e-6) {
	ok(Math.abs(actual.x - expected.x) <= epsilon && Math.abs(actual.y - expected.y) <= epsilon && Math.abs(actual.z - expected.z) <= epsilon,
		`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
const norm = (yaw) => ((yaw % 360) + 360) % 360;

// --- Ease.php ---------------------------------------------------------------------------------------------------
ok(EASES.length === 33, '33 ease curves');
for (const ease of EASES) {
	near(Ease.apply(ease, 0), 0, `${ease}(0)`);
	near(Ease.apply(ease, 1), 1, `${ease}(1)`);
}
near(Ease.apply('linear', 0.25), 0.25, 'linear(0.25)');
near(Ease.apply('in_quad', 0.5), 0.25, 'in_quad(0.5)');
near(Ease.apply('out_quad', 0.5), 0.75, 'out_quad(0.5)');
near(Ease.apply('in_cubic', 0.5), 0.125, 'in_cubic(0.5)');
near(Ease.apply('in_out_sine', 0.5), 0.5, 'in_out_sine(0.5)');
near(Ease.apply('in_out_cubic', 0.5), 0.5, 'in_out_cubic(0.5)');
near(Ease.apply('in_expo', 0.5), 1 / 32, 'in_expo(0.5) = 2^-5');
near(Ease.apply('in_sine', 1 / 3), 1 - Math.cos(Math.PI / 6), 'in_sine(1/3)');
near(Ease.apply('out_bounce', 0.5), 7.5625 * (0.5 - 1.5 / 2.75) ** 2 + 0.75, 'out_bounce(0.5)');
ok(Ease.apply('in_back', 0.3) < 0, 'in_back overshoots below 0');
ok(Ease.apply('out_elastic', 0.2) > 1, 'out_elastic overshoots above 1');
near(Ease.apply('linear', 2), 1, 'input is clamped to 0..1');
ok(Ease.fromString('inOutSine') === 'in_out_sine', 'fromString camelCase');
ok(Ease.fromString('ease-in-out-sine') === 'in_out_sine', 'fromString ease- prefix');
ok(Ease.fromString(' IN OUT SINE ') === 'in_out_sine', 'fromString spaces/upper');
ok(Ease.tryFromString('wobbly') === null, 'unknown ease');
ok(Ease.fromOrdinal(16) === 'in_out_sine' && Ease.fromOrdinal(999) === 'linear', 'fromOrdinal');
ok(Ease.displayName('in_out_sine') === 'In Out Sine', 'display name');

// --- CameraMath.php / Rotation.php -----------------------------------------------------------------------------------
const o = vec(0, 64, 0);
near(norm(CameraMath.lookAt(o, vec(0, 64, 10)).yaw), 0, 'south = yaw 0');
near(norm(CameraMath.lookAt(o, vec(-10, 64, 0)).yaw), 90, 'west = yaw 90');
near(norm(CameraMath.lookAt(o, vec(0, 64, -10)).yaw), 180, 'north = yaw 180');
near(norm(CameraMath.lookAt(o, vec(10, 64, 0)).yaw), 270, 'east = yaw 270');
near(CameraMath.lookAt(o, vec(0, 54, 0)).pitch, 90, 'looking down = +90');
near(CameraMath.lookAt(o, vec(0, 74, 10)).pitch, -45, 'looking up 45 = -45');
for (const [yaw, pitch] of [[0, 0], [90, 0], [45, 30], [200, -60]]) {
	const d = CameraMath.direction(yaw, pitch);
	near(Math.hypot(d.x, d.y, d.z), 1, `direction(${yaw}, ${pitch}) is a unit vector`);
	const back = CameraMath.lookAt(vec(0, 0, 0), d);
	near(norm(back.yaw), norm(yaw), `direction/lookAt round trip yaw ${yaw}`);
	near(back.pitch, pitch, `direction/lookAt round trip pitch ${pitch}`);
}
near(norm(CameraMath.lerpAngle(350, 10, 0.5)), 0, 'lerpAngle takes the short way');
near(CameraMath.wrapDegrees(-180), 180, 'wrapDegrees(-180) = 180');
near(CameraMath.wrapDegrees(540), 180, 'wrapDegrees(540) = 180');
const full = CameraMath.smoothingFactor(8, 0.1);
const half = CameraMath.smoothingFactor(8, 0.05);
near(full, 1 - (1 - half) ** 2, 'smoothing factor is frame-rate independent');
nearVec(CameraMath.orbitPoint(vec(0, 0, 0), 10, 90, 2), vec(-10, 2, 0), 'orbit angle 90 = west');

// --- CameraPath.php timing and sampling ---------------------------------------------------------------------------------
const a = vec(0, 70, 0), b = vec(10, 70, 0), c = vec(10, 70, 10);
const path = CameraPath.create('test')
	.point(a, 0, 0, 5)                          // first keyframe: duration ignored (no loop)
	.point(b, 90, 10, 2, 'linear', 1)           // 2s to get here, hold 1s
	.point(c, 180, -10, 3, 'in_out_sine');      // 3s to get here
near(path.getDuration(), 6, 'duration = 2 + 1 + 3');
ok(JSON.stringify(path.getKeyframeTimes()) === '[0,2,6]', `keyframe times [0,2,6], got ${JSON.stringify(path.getKeyframeTimes())}`);
nearVec(path.sample(0).position, a, 'sample(0) = first keyframe');
nearVec(path.sample(2).position, b, 'sample(2) = keyframe 2 (catmull-rom passes through keyframes)');
nearVec(path.sample(2.5).position, b, 'holding at keyframe 2');
ok(path.sample(2.5).keyframe === 1 && path.sample(2.5).segmentProgress === 0, 'hold sample reports keyframe 1, progress 0');
nearVec(path.sample(6).position, c, 'sample(6) = last keyframe');
nearVec(path.sample(100).position, c, 'clamped after the end');
nearVec(path.sample(-3).position, a, 'clamped before the start');
near(path.sample(4.5).segmentProgress, 0.5, 'in_out_sine midpoint progress = 0.5');
// segment 0 (linear ease): catmull-rom with duplicated endpoint p0 = p1
const s1 = path.sample(1);
nearVec(s1.position, CameraMath.catmullRomVector(a, a, b, c, 0.5), 'catmull-rom endpoint duplication');
const lin = path.copy().setInterpolation('linear');
nearVec(lin.sample(1).position, vec(5, 70, 0), 'linear midpoint');
near(lin.sample(1).rotation.yaw, 45, 'linear yaw midpoint');
near(lin.sample(1).rotation.pitch, 5, 'linear pitch midpoint');
const step = path.copy().setInterpolation('step');
nearVec(step.sample(1.9).position, a, 'step stays on the keyframe until the cut');

// yaw interpolation never spins the long way
const spin = CameraPath.create('spin').setInterpolation('linear').point(a, 170).point(b, -170, 0, 2);
near(norm(spin.sample(1).rotation.yaw), 180, '170 -> -170 passes through 180');

// fov: null + 30 lerps from the default 70
const fov = CameraPath.create('fov').setInterpolation('linear');
fov.add(new Keyframe(a), new Keyframe(b, { fov: 30, duration: 2 }));
near(fov.sample(1).fov, 50, 'fov lerp from default 70');
ok(CameraPath.create('x').point(a).point(b).sample(1).fov === null, 'no fov when no keyframe sets one');

// look-at on both keyframes
const look = CameraPath.create('look').setInterpolation('linear').lookingAt(vec(0, 70, -10), vec(0, 70, 0)).lookingAt(vec(10, 70, -10), vec(10, 70, 0), 2);
near(norm(look.sample(1).rotation.yaw), 0, 'look-at interpolated target keeps facing south');

// loop: last -> first segment uses the first keyframe's duration
const loop = CameraPath.create('loop').setLoop(true).point(a, 0, 0, 4).point(b, 0, 0, 2).point(c, 0, 0, 3);
near(loop.getDuration(), 9, 'looping duration includes the closing segment');
nearVec(loop.sample(9).position, a, 'loop wraps to the start');
nearVec(loop.sample(11).position, b, 'loop modulo');

// setSpeed / setTotalDuration
const speed = CameraPath.create('speed').setInterpolation('linear').point(a).point(b).point(c);
speed.setSpeed(5);
near(speed.keyframes[1].duration, 2, 'setSpeed: 10 blocks at 5 b/s');
near(speed.keyframes[2].duration, 2, 'setSpeed second segment');
near(speed.keyframes[0].duration, 2, 'setSpeed leaves the first keyframe');
speed.keyframes[1].setHold(1);
speed.setTotalDuration(10);
near(speed.keyframes[1].duration, 4.5, 'setTotalDuration scales travel (10 - 1 hold) / 4');
near(speed.getDuration(), 10, 'setTotalDuration total');
near(speed.getLength(), 20, 'length of two 10-block lines');

// reversed()
const rev = path.reversed();
nearVec(rev.keyframes[0].position, c, 'reversed starts at the end');
near(rev.keyframes[1].duration, 3, 'reversed segment c->b takes 3s');
ok(rev.keyframes[1].ease === 'in_out_sine', 'reversed keeps the segment ease');
near(rev.keyframes[2].duration, 2, 'reversed segment b->a takes 2s');
near(rev.getDuration(), path.getDuration(), 'reversed duration');

// CameraPathTest::testReversedLoopKeepsSegmentTimings
const loopPath = CameraPath.create('loop').setInterpolation(Interpolation.LINEAR).setLoop(true)
	.point(vec(0, 0, 0), 0, 0, 4.0).point(vec(10, 0, 0), 0, 0, 1.0).point(vec(10, 0, 10), 0, 0, 2.0);
const loopReversed = loopPath.reversed();
near(loopReversed.getDuration(), loopPath.getDuration(), 'reversed loop keeps the total duration');
ok(JSON.stringify(loopReversed.getKeyframeTimes()) === '[0,2,3]', `reversed loop keyframe times: ${loopReversed.getKeyframeTimes()}`);
near(loopReversed.keyframes[0].duration, 4, 'reversed loop keeps the closing segment');

// CameraPathTest::testStepPathsHaveALength
const stepPath = CameraPath.create('cuts').setInterpolation(Interpolation.STEP).point(vec(0, 0, 0), 0, 0, 0).point(vec(0, 0, 10), 0, 0, 1.0);
near(stepPath.getLength(), 10, 'step paths have a length');
stepPath.setSpeed(5);
near(stepPath.getDuration(), 2, 'setSpeed on step paths');

// translate
const moved = path.copy().translate(vec(1, 2, 3));
nearVec(moved.keyframes[0].position, vec(1, 72, 3), 'translate');

// --- JSON format ------------------------------------------------------------------------------------------------------------
path.world = 'world';
path.author = 'me';
path.keyframes[2].label = 'End';
path.keyframes[1].lookAt = vec(5, 64, 5);
path.keyframes[1].fov = 50;
const json = path.toJson();
const data = JSON.parse(json);
ok(data.format === 'cinematic:path' && data.version === 2, 'format/version');
ok(data.interpolation === 'catmull_rom' && data.loop === false && data.preset === 'minecraft:free', 'path header');
ok(data.meta.author === 'me' && data.meta.description === '', 'meta');
ok(JSON.stringify(Object.keys(data)) === JSON.stringify(['format', 'version', 'name', 'interpolation', 'loop', 'preset', 'world', 'meta', 'keyframes']), 'key order like CameraPath::toArray()');
ok(JSON.stringify(Object.keys(data.keyframes[1])) === JSON.stringify(['position', 'yaw', 'pitch', 'duration', 'hold', 'ease', 'lookAt', 'fov']), 'keyframe keys like Keyframe::toArray()');
ok(CameraPath.fromJson(json).toJson() === json, 'JSON round trip is stable');
const rounded = CameraPath.create('r').point(vec(1.234567, 2, -1.00005), 12.34567, -0.0005, 1.00049).toArray();
ok(rounded.keyframes[0].position.x === 1.2346 && rounded.keyframes[0].position.z === -1.0001, 'positions rounded to 4 decimals, half away from zero');
ok(rounded.keyframes[0].yaw === 12.346 && rounded.keyframes[0].duration === 1, 'yaw/duration rounded to 3 decimals');
near(phpRound(-2.5), -3, 'phpRound half away from zero');
near(phpRound(1.005, 2), 1.01, 'phpRound pre-rounding');
// vectors as lists, 1.x waypoint lists
const listVectors = CameraPath.fromArray({ name: 'v', keyframes: [{ position: [1, 2, 3], lookAt: [4, 5, 6] }] });
nearVec(listVectors.keyframes[0].lookAt, vec(4, 5, 6), '[x,y,z] vectors');
const legacy = CameraPath.fromArray([{ position: { x: 1, y: 2, z: 3 }, easeTime: 3, easeType: 16, name: 'wp' }], 'old');
ok(legacy.name === 'old' && legacy.interpolation === 'linear', '1.x list: fallback name and linear interpolation');
ok(legacy.keyframes[0].duration === 3 && legacy.keyframes[0].ease === 'in_out_sine' && legacy.keyframes[0].label === 'wp', '1.x waypoint fields');
// CameraPathTest::testPitchIsClamped / testEmptyObjectIsAnEmptyPath
ok(Keyframe.fromArray({ position: [0, 0, 0], pitch: 120 }).pitch === 90, 'pitch clamped when loading JSON');
ok(new Keyframe(vec(0, 0, 0), { pitch: -200 }).pitch === -90, 'pitch clamped by the Keyframe constructor');
for (const empty of ['{}', '[]']) {
	const emptyPath = CameraPath.fromJson(empty, 'empty');
	ok(emptyPath.keyframes.length === 0 && emptyPath.name === 'empty' && emptyPath.interpolation === 'catmull_rom', `"${empty}" is an empty path, not a 1.x waypoint list`);
}
ok(Interpolation.fromString('smooth') === 'catmull_rom' && Interpolation.fromString('cut') === 'step', 'interpolation aliases');
ok(PlaybackMode.fromString('native') === 'keyframe', 'playback mode aliases');
let threw = false;
try { CameraPath.fromArray({ keyframes: [{ position: [1, 2] }] }); } catch (e) { threw = e.message.startsWith('Keyframe #1'); }
ok(threw, 'invalid keyframe reports its number');

// --- PathGenerator.php --------------------------------------------------------------------------------------------------
const orbit = PathGenerator.orbit('o', vec(0, 64, 0));
ok(orbit.count() === 12 && orbit.loop && orbit.interpolation === 'catmull_rom', 'orbit: 12 looping keyframes');
nearVec(orbit.keyframes[0].position, vec(0, 69, 10), 'orbit starts south at radius 10, height 5');
near(orbit.getDuration(), 12, 'orbit duration');
const halfOrbit = PathGenerator.orbit('h', vec(0, 64, 0), 10, 5, 12, 6, 180);
ok(halfOrbit.count() === 7 && !halfOrbit.loop, 'partial orbit gets points + 1 keyframes, no loop');
near(halfOrbit.getDuration(), 12, 'partial orbit duration');
const spiral = PathGenerator.spiral('s', vec(0, 64, 0), 4, 14, 1, 12, 1.5, 15, 12);
ok(spiral.count() === 19, 'spiral: trunc(12 * 1.5) + 1 keyframes');
nearVec(spiral.keyframes[18].position, CameraMath.orbitPoint(vec(0, 64, 0), 14, 540, 12), 'spiral ends at radius_to / height_to');
const line = PathGenerator.line('l', vec(0, 70, 0), vec(0, 70, 20));
ok(line.count() === 2 && line.interpolation === 'linear' && line.keyframes[1].ease === 'in_out_sine' && line.keyframes[0].duration === 0, 'line generator');
const eight = PathGenerator.figureEight('e', vec(0, 64, 0));
ok(eight.count() === 16 && eight.loop, 'figure eight');
nearVec(eight.keyframes[0].position, vec(12, 70, 0), 'figure eight starts east');
const crane = PathGenerator.crane('c', vec(0, 64, 0), 1, 12);
nearVec(crane.keyframes[0].position, vec(0, 65, 6), 'crane start (back offset south)');
nearVec(crane.keyframes[0].lookAt, vec(0, 64, 0), 'crane looks at the base');

// --- Replay.php toCameraPath ------------------------------------------------------------------------------------------------
const replay = new Replay({
	name: 'race', world: 'arena', duration: 40,
	actors: [{ id: 1, kind: 'player', type: 'minecraft:player', name: 'Steve', width: 0.6, height: 1.8 }, { id: 2, kind: 'entity', type: 'minecraft:pig', name: 'Pig', width: 0.9, height: 0.9 }],
	frames: Array.from({ length: 25 }, (_, t) => ({ t, move: { 1: [t, 64, 0, 270, 0], ...(t % 2 === 0 ? { 2: [0, 64, t, 0, 0] } : {}) } })),
});
const fromReplay = replay.toCameraPath('steve');
ok(fromReplay.name === 'race_Steve' && fromReplay.world === 'arena', 'toCameraPath name/world');
ok(fromReplay.count() === 4, `toCameraPath: ticks 0, 10, 20 and the last move 24 (got ${fromReplay.count()})`);
near(fromReplay.keyframes[0].position.y, 65.62, 'human eye height 1.62');
near(fromReplay.keyframes[3].duration, 0.2, 'last keyframe duration (24 - 20) / 20');
const pigPath = replay.toCameraPath(2, null, 0.25);
near(pigPath.keyframes[0].position.y, 64 + 0.9 * 0.85, 'entity eye height = height * 0.85');
ok(replay.findActor('2').name === 'Pig', 'numeric actor names resolve as ids');
// Replay::decode(): the .replay file is gzip JSON; a damaged one gets a clear message (like "Corrupted replay file")
{
	const gz = gzipSync(JSON.stringify({ name: 'gz', actors: [{ id: 1, kind: 'player', name: 'Alex' }], frames: [{ t: 0, spawn: [1], move: { 1: [0, 64, 0, 0, 0] } }] }));
	const decoded = await Replay.decode(new Uint8Array(gz), 'fallback');
	ok(decoded.name === 'gz' && decoded.actors.get(1).name === 'Alex' && decoded.frames.length === 1, 'Replay.decode reads gzip JSON');
	let message = '';
	try { await Replay.decode(new Uint8Array(gz.subarray(0, gz.length - 12)), 'fallback'); } catch (e) { message = e.message; }
	ok(/^Corrupted replay file/.test(message), `damaged .replay file: clear error (got "${message}")`);
}

// --- Colors.php ---------------------------------------------------------------------------------------------------------------
ok(JSON.stringify(Colors.parse('f80')) === '[255,136,0]' && JSON.stringify(Colors.parse('black')) === '[0,0,0]' && JSON.stringify(Colors.parse('light blue')) === '[58,179,218]', 'colour parsing');

// --- Cutscenes ----------------------------------------------------------------------------------------------------------------
const welcomeText = readFileSync(join(root, 'resources', 'cutscenes', 'welcome.json'), 'utf8');
const welcome = Cutscene.fromJson(welcomeText);
ok(welcome.events.length === 6 && welcome.getDuration() === 10, 'welcome.json loads (6 events, 10s)');
ok(JSON.stringify(welcome.toArray()) === JSON.stringify(JSON.parse(welcomeText)), 'welcome.json round trips unchanged');
const auto = Cutscene.fromArray({ events: [{ time: 1, type: 'title', title: 'Hi' }, { time: 0.5, type: 'fade' }] });
near(auto.getDuration(), 4, 'automatic duration = 1 + title 3s');
ok(auto.getEvents()[0].type === 'fade', 'events sorted by time');
threw = false;
try { Cutscene.fromArray({ events: [{ time: 0, type: 'explode' }] }); } catch (e) { threw = /Unknown cutscene event type/.test(e.message); }
ok(threw, 'unknown event type');

// --- Code generation smoke tests --------------------------------------------------------------------------------------------
const php = pathToPhp(path);
ok(php.includes('use cinematic\\path\\CameraPath;') && php.includes('CameraPath::create("test")'), 'path PHP');
ok(php.includes('new Keyframe(new Vector3(10, 70, 0)'), 'keyframes with fov use the Keyframe constructor');
ok(cutsceneToPhp(welcome).includes('->modelType(0.0, "spiral"'), 'cutscene PHP');
ok(modelToPhp('orbit', { center: [0, 80, 0], radius: 12 }).includes('OrbitModel::around(new Vector3(0, 80, 0))'), 'model PHP');
ok(modelToCommand('orbit', { center: [0, 80, 0], radius: 12, clockwise: true }).command === '/cinematic model orbit center=0,80,0 radius=12 clockwise=true', 'model command');
ok(phpString('a"$b\\') === '"a\\"\\$b\\\\"', 'PHP string escaping');
ok(MODELS.length === 15 && findModel('helix').type === 'spiral', 'model catalog');
ok(modelToPhp('topdown', { pitch: 80 }).includes('->angle(180.0, 80.0)'), 'fixed-angle models keep their default yaw');
ok(modelToPhp('isometric', { yaw: 45 }).includes('->angle(45.0, 35.264)'), 'fixed-angle models keep their default pitch');
ok(modelToPhp('fixed', { position: [0, 70, 0], yaw: 90 }).includes('->rotation(90.0, $player->getLocation()->pitch)'), 'fixed model keeps the viewer pitch');

// --- Json.php ---------------------------------------------------------------------------------------------------------
for (const [input, expected] of [[true, true], [false, false], [1, true], [0, false], [1.0, true], ['yes', true], [' On ', true], ['1', true], ['TRUE', true], ['no', false], ['off', false], ['0', false], ['false', false]]) {
	ok(Json.bool(input) === expected, `Json.bool(${JSON.stringify(input)}) = ${expected}`);
}
for (const input of ['maybe', 2, null, [], '']) {
	let rejected = false;
	try { Json.bool(input, 'flag'); } catch (e) { rejected = e.message === '"flag" must be true or false'; }
	ok(rejected, `Json.bool rejects ${JSON.stringify(input)}`);
}

// --- HUD (pocketmine\network\mcpe\protocol\types\hud\HudElement cases, lower-cased like Hud::names()) -----------
ok(HUD_ELEMENTS.join(',') === 'paper_doll,armor,tooltips,touch_controls,crosshair,hotbar,health,xp,food,air_bubbles,horse_health,status_effects,item_text', 'HUD element names');
{
	const hud = Cutscene.fromArray({ events: [{ time: 0, type: 'hud', visible: false, elements: ['XP', 'air-bubbles', 'item text'] }] });
	ok(cutsceneToPhp(hud).includes('[HudElement::XP, HudElement::AIR_BUBBLES, HudElement::ITEM_TEXT]'), 'HUD elements in PHP');
	let rejected = false;
	try { Cutscene.fromArray({ events: [{ time: 0, type: 'hud', elements: ['hunger'] }] }); } catch (e) { rejected = /Unknown HUD element "hunger"/.test(e.message); }
	ok(rejected, 'unknown HUD element rejected');
}

// --- Camera models (modelsim.js ports of src/cinematic/model/*.php through BaseModel::tick()) ----------------------
{
	// the viewer stands at 0 64 0 looking south (yaw 0)
	const world = { entityState: () => ({ feet: vec(0, 64, 0), eyes: vec(0, 64 + EYE_HEIGHT, 0), yaw: 0, pitch: 0 }), getPath: () => null };
	const run = (type, params, start = null) => {
		const model = buildModel(type, params, world);
		const sim = simulateModel(model, world, { start, limit: 12 });
		return { model, sim, at: (t) => modelPoseAt(sim, model, t, world) };
	};
	// CameraMath::orbitPoint(): angle 0 = south (+Z); positive speed = clockwise seen from above with north up
	const orbit = run('orbit', { center: [0, 70, 0], radius: 10, height: 0, speed: 90, start_angle: 0 });
	nearVec(orbit.at(0).position, vec(0, 70, 10), 'orbit: angle 0 is south of the centre');
	nearVec(orbit.at(1).position, vec(-10, 70, 0), 'orbit: positive speed goes south -> west (clockwise)');
	nearVec(orbit.at(2).position, vec(0, 70, -10), 'orbit: then north');
	near(norm(orbit.at(0).rotation.yaw), 180, 'orbit: the camera looks at the centre');
	nearVec(run('orbit', { center: [0, 70, 0], radius: 10, height: 0, speed: 90, start_angle: 0, clockwise: false }).at(1).position, vec(10, 70, 0), 'orbit: clockwise=false goes south -> east');
	nearVec(run('orbit', { center: [0, 70, 0], radius: 5, height: 2 }, { position: vec(20, 70, 0), rotation: { yaw: 90, pitch: 0 } }).at(0).position, vec(5, 72, 0), 'orbit: starts on the side of the current camera');
	near(run('orbit', { center: [0, 70, 0], speed: 30, revolutions: 2 }).model.duration, 24, 'orbit: revolutions set the duration');
	near(run('orbit', { center: [0, 70, 0], speed: 30, revolutions: 2, duration: 3 }).model.duration, 3, 'orbit: duration wins over revolutions');
	const spiral = run('spiral', { center: [0, 64, 0], speed: 0, start_angle: 0, clear_on_finish: false });
	ok(spiral.model.duration === 10 && Math.abs(spiral.sim.finishedAt - 10) < 0.06, 'spiral: 10 s by default');
	nearVec(spiral.at(11).position, vec(0, 76, 12), 'spiral: ends at radius 12, height 12');
	nearVec(run('follow', { smoothing: 0 }).at(0).position, vec(0, 66, -5), 'follow: 5 blocks behind, 2 above the feet');
	nearVec(run('shoulder', { smoothing: 0 }).at(0).position, vec(-0.8, 64 + EYE_HEIGHT + 0.2, -2.5), 'shoulder: behind the eyes, right shoulder (west when facing south)');
	nearVec(run('pov', {}).at(0).position, vec(0, 64 + EYE_HEIGHT, 0), 'pov: at the eyes');
	const topdown = run('topdown', { target: [0, 64, 0], smoothing: 0 }).at(0);
	ok(Math.abs(topdown.position.y - (64 + 18 * Math.sin(89.9 * Math.PI / 180))) < 1e-6 && topdown.rotation.pitch === 89.9, 'topdown: 18 blocks above, looking down');
	const dolly = run('dolly', { from: [0, 70, 0], to: [10, 70, 0], clear_on_finish: false });
	ok(dolly.model.duration === 5, 'dolly: 5 s by default');
	nearVec(dolly.at(2.5).position, vec(5, 70, 0), 'dolly: half way at half time (in_out_sine)', 1e-3);
	nearVec(dolly.at(6).position, vec(10, 70, 0), 'dolly: ends at "to"');
	ok(run('dolly', { from: [0, 70, 0], to: [10, 70, 0] }).at(6).firstPerson === true, 'clear_on_finish: the view goes back to the viewer');
	nearVec(run('crane', { base: [0, 64, 0], to_height: 8, clear_on_finish: false }).at(6).position, vec(0, 72, 0), 'crane: rises to_height above the base');
	threw = false;
	try { buildModel('dolly', { from: [0, 64, 0] }, world); } catch (e) { threw = /Missing required parameter "to"/.test(e.message); }
	ok(threw, 'dolly: "to" is required');
	threw = false;
	try { buildModel('spiral', { ease: 'wobbly' }, world); } catch { threw = true; }
	ok(threw, 'spiral: unknown ease rejected');
	// ModelAction::expectedDuration(): only models that can be created without a viewer count their own length
	near(Cutscene.eventDuration({ type: 'model', data: { model: 'dolly', params: { from: [0, 64, 0], to: [5, 64, 0] } } }), 5, 'cutscene: dolly between points counts 5 s');
	near(Cutscene.eventDuration({ type: 'model', data: { model: 'dolly', params: { from: [0, 64, 0], to: [5, 64, 0], look_at: '@self' } } }), 0, 'cutscene: dolly looking at @self counts 0 s');
	near(Cutscene.eventDuration({ type: 'model', data: { model: 'spiral', params: { center: [0, 64, 0] } } }), 10, 'cutscene: spiral around a point counts 10 s');
}

// --- Cutscene camera (cutscenesim.js: the Cutscene Builder's game screen) -------------------------------------------
{
	const c = new Cutscene('camera_test');
	c.add(1, 'camera', { preset: 'minecraft:free', position: [10, 70, 0], lookAt: [0, 70, 0] });
	c.add(2, 'camera', { preset: 'minecraft:free', position: [0, 70, 10], rotation: { yaw: 180, pitch: 0 }, ease: 'linear', easeTime: 2 });
	c.add(5, 'model', { model: 'dolly', params: { from: [0, 80, 0], to: [10, 80, 0], duration: 1 } });
	c.add(7, 'clear', {});
	c.add(8, 'teleport', { position: [100, 64, 100], yaw: 90 });
	c.add(9, 'camera', { preset: 'minecraft:third_person_front' });
	const events = c.getEvents();
	const cam = cutsceneCamera(events, { viewer: { feet: vec(0, 64, 0), yaw: 0, pitch: 0 }, duration: 10 });
	const at = (t) => cam.poseAt(t);
	ok(at(0.5).firstPerson && Math.abs(at(0.5).position.y - (64 + EYE_HEIGHT)) < 1e-9, 'cutscene camera: player view before the first camera event');
	nearVec(at(1.5).position, vec(10, 70, 0), 'cutscene camera: a cut jumps to the shot');
	near(at(1.5).rotation.yaw, 90, 'cutscene camera: lookAt from the east faces west (yaw 90)');
	nearVec(at(3).position, vec(5, 70, 5), 'cutscene camera: a linear ease is halfway after half its time');
	nearVec(at(4.5).position, vec(0, 70, 10), 'cutscene camera: the ease ends on the shot');
	nearVec(at(6.5).position, vec(10, 80, 0), 'cutscene camera: a finished model keeps its last shot (clear_on_finish is off in cutscenes)');
	ok(!at(6.5).firstPerson, 'cutscene camera: no view reset when a model ends');
	ok(at(7.5).firstPerson, 'cutscene camera: "clear" gives the view back');
	nearVec(at(8.5).position, vec(100, 64 + EYE_HEIGHT, 100), 'cutscene camera: teleports move the player view');
	near(at(8.5).rotation.yaw, 90, 'cutscene camera: teleport yaw');
	const front = at(9.5);
	ok(front.position.x < 100 - 3 && !front.firstPerson, 'cutscene camera: third_person_front sits in front of the player (west, yaw 90)');
	near(front.rotation.yaw, -90, 'cutscene camera: third_person_front looks back at the player', 1e-6);
	ok(at(10).firstPerson, 'cutscene camera: player view after the end');
	nearVec(previewViewerFeet(events), vec(0, 68, 0), 'preview: the player stands below the first point the camera looks at');
	nearVec(previewViewerFeet([{ time: 0, type: 'teleport', data: { position: [5, 70, 5] } }, ...events]), vec(5, 70, 5), 'preview: a teleport at the start places the player');
}

// --- Player presets (modelsim.js presetCamera(): where the client puts third_person, follow_orbit, fixed_boom...) --
{
	const me = { feet: vec(0, 64, 0), eyes: vec(0, 64 + EYE_HEIGHT, 0), yaw: 0, pitch: 0 };
	const cameraOf = (name, options = {}, subject = me, custom = []) => presetCamera(resolvePreset(name, custom), subject, options);
	let pose = cameraOf('minecraft:third_person');
	nearVec(pose.position, vec(0, 64 + EYE_HEIGHT, -THIRD_PERSON_DISTANCE), 'preset third_person: 4 blocks behind the eyes (facing south)');
	ok(pose.rotation.yaw === 0 && pose.rotation.pitch === 0 && pose.notes.length === 1, 'preset third_person: looks where the player looks; the distance is flagged as undocumented');
	pose = cameraOf('minecraft:third_person_front', { look: { yaw: 0, pitch: 30 } });
	nearVec(pose.position, vec(0, 64 + EYE_HEIGHT - 4 * Math.sin(Math.PI / 6), 4 * Math.cos(Math.PI / 6)), 'preset third_person_front: 4 blocks in front of the eyes, along the look');
	ok(norm(pose.rotation.yaw) === 180 && pose.rotation.pitch === -30, 'preset third_person_front: looks back at the eyes');
	nearVec(cameraOf('minecraft:follow_orbit').position, vec(0, 64.9, -ORBIT_RADIUS), 'preset follow_orbit: radius 10 from the center of the player (0.9 above the feet)');
	pose = cameraOf('minecraft:follow_orbit', { look: { yaw: 0, pitch: 30 } });
	nearVec(pose.position, vec(0, 64.9 + 5, -10 * Math.cos(Math.PI / 6)), 'preset follow_orbit: the look input turns it around the pivot');
	nearVec(cameraOf('minecraft:follow_orbit', { rotation: { yaw: 90, pitch: 0 } }).position, vec(10, 64.9, 0), 'preset follow_orbit: a rotation sent is where it starts');
	pose = cameraOf('minecraft:fixed_boom', { look: { yaw: 90, pitch: -20 } });
	nearVec(pose.position, vec(0, 64.9 + 10 * Math.SQRT1_2, -10 * Math.SQRT1_2), 'preset fixed_boom: fixed 45° angle whatever the look input (default assumed)');
	ok(pose.rotation.pitch === 45 && pose.notes.length === 1, 'preset fixed_boom: the assumed default angle is flagged');
	nearVec(cameraOf('cinematic:boom_far', { rotation: { yaw: 180, pitch: 90 } }).position, vec(0, 84.9, 0), 'preset boom_far: radius 20, straight down with a sent rotation');
	nearVec(cameraOf('cinematic:close_orbit').position, vec(0, 64.9, -2.5), 'preset close_orbit: radius 2.5');
	nearVec(cameraOf('cinematic:over_shoulder').position, vec(-0.9, 65.2, -3), 'preset over_shoulder: radius 3, view offset 0.9 right (west when facing south) and 0.3 up');
	nearVec(cameraOf('cinematic:over_shoulder_left').position, vec(0.9, 65.2, -3), 'preset over_shoulder_left: shifted to the left');
	nearVec(cameraOf('cinematic:chase').position, vec(0, 65.9, -6), 'preset chase: radius 6, entity offset 1 up');
	nearVec(cameraOf('cinematic:chase', { entityOffset: [0, 0, 0], viewOffset: [0, 0] }).position, vec(0, 64.9, -6), 'preset: the instruction\'s offsets win over the preset\'s');
	nearVec(cameraOf('minecraft:follow_orbit', { look: { yaw: 0, pitch: 90 }, viewOffset: [0, 1] }).position, vec(0, 74.9, 1), 'preset view offset: "up" is the screen\'s up');
	const custom = [{ name: 'myserver:drone', inherit: 'cinematic:over_shoulder', radius: 8 }, { name: 'myserver:far', inherit: 'myserver:drone', radius: 500 }];
	const drone = resolvePreset('myserver:drone', custom);
	ok(drone.base === 'minecraft:follow_orbit' && drone.radius === 8 && drone.view_offset[0] === 0.9, 'resolvePreset: custom presets inherit unset values (radius 8 + over_shoulder\'s view offset)');
	nearVec(cameraOf('myserver:far', {}, me, custom).position, vec(-0.9, 65.2, -100), 'preset radius: at most 100');
	ok(resolvePreset('cinematic:free_player_audio').base === 'minecraft:free' && resolvePreset('nope:nope').known === false, 'resolvePreset: free_player_audio is a free camera, unknown names are flagged');
	nearVec(cameraOf('minecraft:free', { position: [1, 2, 3] }).position, vec(1, 2, 3), 'preset free: the instruction\'s position');
	// EntityAttachModel: the preset around the attached entity, turned by the viewer's look input; lock_on targets the entity
	const world = { entityState: (ref) => (ref === '@self' ? { ...me, yaw: 90 } : { feet: vec(5, 64, 0), eyes: vec(5, 64 + EYE_HEIGHT, 0), yaw: 0, pitch: 0 }), getPath: () => null, presets: custom };
	const attached = (params) => {
		const model = buildModel('attach', params, world);
		return modelPoseAt(simulateModel(model, world, { limit: 1 }), model, 0.5, world);
	};
	nearVec(attached({ entity: 'Steve' }).position, vec(5 + THIRD_PERSON_DISTANCE, 64 + EYE_HEIGHT, 0), 'attach: third_person behind the entity\'s eyes, along the viewer\'s look (west)');
	pose = attached({ entity: 'Steve', attach_preset: 'minecraft:follow_orbit', entity_offset: [0, 1, 0], lock_on: true });
	nearVec(pose.position, vec(15, 65.9, 0), 'attach: follow_orbit around the entity with entity_offset');
	ok(Math.abs(pose.rotation.yaw - 90) < 1e-9 && Math.abs(pose.rotation.pitch - Math.atan2(1, 10) * 180 / Math.PI) < 1e-9, 'attach lock_on: turned to the entity\'s center');
	nearVec(attached({ entity: 'Steve', attach_preset: 'myserver:drone' }).position, vec(13, 65.2, -0.9), 'attach: custom presets');
	// CameraAction: eased transitions to the F5 views are cuts, to orbit presets they ease
	const c = new Cutscene('presets');
	c.add(1, 'camera', { preset: 'minecraft:free', position: [10, 70, 0], lookAt: [0, 70, 0] });
	c.add(2, 'camera', { preset: 'minecraft:third_person', ease: 'linear', easeTime: 2 });
	c.add(5, 'camera', { preset: 'minecraft:follow_orbit', ease: 'linear', easeTime: 2 });
	const cam = cutsceneCamera(c.getEvents(), { viewer: { feet: vec(0, 64, 0), yaw: 0, pitch: 0 }, duration: 10 });
	nearVec(cam.poseAt(2.05).position, vec(0, 64 + EYE_HEIGHT, -4), 'cutscene camera: an eased shot to third_person cuts');
	ok(/not documented/.test(cam.poseAt(2.05).note), 'cutscene camera: the undocumented third-person distance is noted');
	nearVec(cam.poseAt(6).position, vec(0, (64 + EYE_HEIGHT + 64.9) / 2, -7), 'cutscene camera: an eased shot to follow_orbit eases');
}

// --- Path playback modes (cinematic.js PathPlaybackPreview: PathPlayback.php and the client) -------------------------
{
	const a = vec(0, 70, 0), b = vec(10, 70, 0), c = vec(10, 70, 10);
	const distanceToSegment = (p, s, e) => {
		const d = vec(e.x - s.x, e.y - s.y, e.z - s.z);
		const length = d.x * d.x + d.y * d.y + d.z * d.z;
		const u = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - s.x) * d.x + (p.y - s.y) * d.y + (p.z - s.z) * d.z) / length));
		return Math.hypot(p.x - s.x - d.x * u, p.y - s.y - d.y * u, p.z - s.z - d.z * u);
	};
	const onLines = (points, keyframes) => points.every((p) => keyframes.slice(1).some((k, i) => distanceToSegment(p, keyframes[i], k) < 1e-9));
	// keyframe mode, holds of a tick or more: every keyframe is reached, in straight lines
	const held = CameraPath.create('held').setInterpolation('linear').point(a, 0, 0, 0, 'linear', 0.25).point(b, 90, 0, 2, 'in_out_sine', 0.5).point(c, 180, 0, 2);
	const keyframe = new PathPlaybackPreview(held, 'keyframe');
	const times = held.getKeyframeTimes();
	nearVec(keyframe.poseAt(times[1] + 0.25).position, b, 'keyframe mode: reaches the keyframe and holds');
	near(keyframe.poseAt(times[1] + 0.25).rotation.yaw, 90, 'keyframe mode: with the keyframe\'s rotation');
	const samples = [];
	for (let t = 0; t <= 5; t += 0.05) samples.push(keyframe.poseAt(t).position);
	ok(onLines(samples, [a, b, c]), 'keyframe mode: the camera moves in straight lines between keyframes');
	ok(onLines(keyframe.curvePoints(8), [a, b, c]), 'keyframe mode: the drawn curve is straight lines');
	nearVec(keyframe.poseAt(0.25 + 1).position, CameraMath.lerpVector(a, b, Ease.apply('in_out_sine', 0.5)), 'keyframe mode: the arriving keyframe\'s ease, from the departure tick');
	nearVec(keyframe.poseAt(10).position, c, 'keyframe mode: ends on the last keyframe');
	// without holds the first keyframe is left at once (PathPlayback::start() sends the first departure)
	const straight = CameraPath.create('straight').setInterpolation('linear').point(a, 0, 0, 0).point(b, 90, 0, 2).point(c, 180, 0, 2);
	const lagging = new PathPlaybackPreview(straight, 'keyframe');
	nearVec(lagging.poseAt(0.05).position, vec(0.25, 70, 0), 'keyframe mode: the first ease starts at once');
	nearVec(lagging.poseAt(1).position, vec(5, 70, 0), 'keyframe mode: halfway one second after the departure');
	ok(vecDistance(lagging.poseAt(2).position, b) <= 0.25 + 1e-9, 'keyframe mode without holds: misses the keyframe by at most one tick of travel');
	near(lagging.finishedAt, 4.05, 'keyframe mode: stops on the tick the playback time reaches the duration');
	near(new PathPlaybackPreview(straight, 'keyframe', { speed: 2 }).poseAt(0.5).position.x, 5, 'keyframe mode: speed 2 halves the eases');
	const spin = CameraPath.create('spin').setInterpolation('linear').point(a, 170, 0, 0).point(b, -170, 0, 2);
	near(new PathPlaybackPreview(spin, 'keyframe').poseAt(1).rotation.yaw, 180, 'keyframe mode: the yaw is sent continuous (never the long way)');
	const cuts = new PathPlaybackPreview(CameraPath.create('cuts').setInterpolation('step').point(a, 0, 0, 0).point(b, 0, 0, 1).point(c, 0, 0, 1), 'keyframe');
	ok(vecDistance(cuts.poseAt(0.95).position, a) < 1e-9 && vecDistance(cuts.poseAt(1).position, b) < 1e-9 && vecDistance(cuts.poseAt(2).position, c) < 1e-9, 'keyframe mode, step path: cuts on the tick each keyframe is reached');
	const loopingCuts = new PathPlaybackPreview(CameraPath.create('cuts').setInterpolation('step').setLoop(true).point(a, 0, 0, 1).point(b, 0, 0, 1).point(c, 0, 0, 1), 'keyframe');
	ok(vecDistance(loopingCuts.poseAt(2.95).position, c) < 1e-9 && vecDistance(loopingCuts.poseAt(3.05).position, a) < 1e-9, 'keyframe mode, looping step path: cuts back to the first keyframe when the loop wraps');
	const zoom = CameraPath.create('zoom').setInterpolation('linear').point(a, 0, 0, 0).point(b, 0, 0, 2);
	zoom.keyframes[1].fov = 30;
	const zooming = new PathPlaybackPreview(zoom, 'keyframe');
	ok(Math.abs(zooming.poseAt(1).fov - 50) < 1e-9, 'keyframe mode: the FOV eases with the keyframe (from the player\'s 70)');
	ok(zooming.poseAt(2.1).fov > 31 && zooming.poseAt(2.35).fov === null, 'keyframe mode: the FOV goes back in 0.3 s when the playback stops');
	near(new PathPlaybackPreview(zoom, 'smooth').poseAt(1).fov, 50, 'smooth mode: path.sample() FOV');
	// spline mode: CameraPath::buildSplineData() played by the client
	const curve = CameraPath.create('curve').point(a, 0, 0, 0).point(b, 90, 10, 2, 'in_out_sine').point(c, 180, 0, 3).point(vec(0, 75, 10), 270, 0, 2, 'linear', 0.5);
	const data = curve.buildSplineData();
	ok(data.curve.length === 4 && data.progress.length === 5 && data.progress[1].value === 1 / 3 && data.progress[4].time === 7.5 && data.rotations[1].pitch === 10, 'buildSplineData: curve, progress and rotation keys (a hold adds a key)');
	const looped = curve.copy().setLoop(true).buildSplineData();
	ok(looped.curve.length === 5 && looped.progress[looped.progress.length - 1].value === 1 && looped.progress[1].value === 0.25, 'buildSplineData: a loop closes the curve on the first keyframe');
	const spline = new PathPlaybackPreview(curve, 'spline');
	const smooth = new PathPlaybackPreview(curve, 'smooth');
	curve.getKeyframeTimes().forEach((time, index) => {
		nearVec(spline.poseAt(time).position, curve.keyframes[index].position, `spline mode: at keyframe ${index + 1} at its time`);
		const rotation = curve.keyframes[index].getRotation();
		ok(Math.abs(spline.poseAt(time).rotation.yaw - rotation.yaw) < 1e-6 && Math.abs(spline.poseAt(time).rotation.pitch - rotation.pitch) < 1e-6, `spline mode: keyframe ${index + 1}'s rotation at its time`);
	});
	ok([0.3, 1, 1.7, 3.3, 6.1].every((t) => vecDistance(spline.poseAt(t).position, smooth.poseAt(t).position) < 1e-9), 'spline mode: a Catmull-Rom path follows the same curve as smooth mode');
	nearVec(spline.poseAt(7.25).position, vec(0, 75, 10), 'spline mode: holds stay on the keyframe');
	const fast = new PathPlaybackPreview(curve, 'spline', { speed: 2 });
	ok(vecDistance(fast.poseAt(0.5).position, spline.poseAt(1).position) < 1e-9 && fast.finishedAt < 3.85, 'spline mode: the spline is sent with the speed; the server stops after duration / speed');
	const turn = CameraPath.create('turn').setInterpolation('linear').point(a, 170, 0, 0).point(b, -170, 0, 2);
	near(new PathPlaybackPreview(turn, 'spline').poseAt(1).rotation.yaw, 180, 'spline mode: yaws are unwrapped (170 to -170 turns through 180, not 0)');
	ok(turn.buildSplineData(0.5).progress[1].time === 1, 'buildSplineData: the time scale multiplies the key times');
	const lines = new PathPlaybackPreview(straight, 'spline');
	ok(lines.curvePoints(8).some((p) => p.z < -1e-3), 'spline mode: the instruction has no curve type, straight paths are drawn as Catmull-Rom');
	const circle = new PathPlaybackPreview(curve.copy().setLoop(true), 'spline');
	nearVec(circle.poseAt(7.6).position, circle.poseAt(0.05).position, 'spline mode, loop: the spline is sent again when the server wraps');
	// path models and cutscene path events play in their mode
	const library = { held: held.toArray(), straight: straight.toArray() };
	const modelWorld = { entityState: () => ({ feet: vec(0, 64, 0), eyes: vec(0, 64 + EYE_HEIGHT, 0), yaw: 0, pitch: 0 }), getPath: (name) => library[name] ?? null };
	const model = buildModel('path', { path: 'held', mode: 'keyframe' }, modelWorld);
	const sim = simulateModel(model, modelWorld, { limit: 12 });
	ok(model.mode === 'keyframe' && sim.finishedAt === model.playback.finishedAt, 'path model: keyframe mode, stops on PathPlayback\'s last tick');
	const keyframeModel = buildModel('path', { path: 'straight', mode: 'keyframe' }, modelWorld);
	const smoothModel = buildModel('path', { path: 'straight' }, modelWorld);
	ok(modelPoseAt(simulateModel(keyframeModel, modelWorld), keyframeModel, 0.05, modelWorld).position.x > 0.2 && modelPoseAt(simulateModel(smoothModel, modelWorld), smoothModel, 0.05, modelWorld).position.x > 0.2, 'path model: keyframe and smooth modes both leave the first keyframe at once');
	ok(modelPoseAt(sim, model, sim.finishedAt + 0.1, modelWorld).firstPerson === true, 'path model: the view goes back when it ends');
	threw = false;
	try { buildModel('path', { path: 'held', mode: 'zigzag' }, modelWorld); } catch (e) { threw = /Unknown playback mode/.test(e.message); }
	ok(threw, 'path model: unknown mode rejected');
	const scene = new Cutscene('modes');
	scene.add(1, 'path', { path: held.toArray(), mode: 'spline', speed: 1 });
	const sceneCamera = cutsceneCamera(scene.getEvents(), { viewer: { feet: vec(0, 64, 0), yaw: 0, pitch: 0 }, duration: 10 });
	const splineHeld = new PathPlaybackPreview(held, 'spline');
	nearVec(sceneCamera.poseAt(2.7).position, splineHeld.poseAt(1.7).position, 'cutscene camera: a path event plays in its mode');
	nearVec(sceneCamera.poseAt(9).position, c, 'cutscene camera: the last pose stays after a path');
	// exports: the mode is chosen when playing (PathCommands "play <name> [player] [mode] [speed]", Camera::playPath())
	ok(pathCommands(held)[1] === '/cinematic path play held' && pathCommands(held, 'spline').includes('/cinematic path play held @s spline'), 'path commands: play in the preview mode');
	ok(pathToPhp(held).includes('->playPath($path);') && pathToPhp(held, 'keyframe').includes('->playPath($path, PlaybackMode::KEYFRAME);') && pathToPhp(held, 'keyframe').includes('use cinematic\\path\\PlaybackMode;'), 'path PHP: playPath() with the mode');
}

// --- Resizing events (catalog.js: the field each action's getDuration() comes from) ------------------------------------
{
	const intro = CameraPath.create('intro');
	intro.point(vec(0, 70, 0), 0, 0, 0, 'linear').point(vec(10, 70, 0), 90, 0, 4, 'linear');
	const circle = CameraPath.create('circle');
	circle.point(vec(0, 70, 0), 0, 0, 0, 'linear').point(vec(10, 70, 0), 90, 0, 4, 'linear').setLoop(true);
	const library = { intro, circle };
	const resolve = (name) => library[name] ?? null;
	const resized = (type, data, length) => {
		const event = { type, data };
		const result = setEventLength(event, length, resolve);
		return { data: event.data, length: result, key: eventResizer({ type, data }, resolve)?.key ?? null };
	};
	// TextAction / EffectAction: fade in + stay + fade out, only the stay changes, never below 0
	let r = resized('fade', { color: '#000000', fadeIn: 0.5, stay: 0.5, fadeOut: 1 }, 4);
	ok(r.data.stay === 2.5 && r.data.fadeIn === 0.5 && r.data.fadeOut === 1 && r.length === 4, 'resize fade: the stay changes, fade in / out are kept');
	r = resized('fade', { fadeIn: 0.5, stay: 2, fadeOut: 1 }, 0.2);
	ok(r.data.stay === 0 && r.length === 1.5, 'resize fade: the stay never goes below 0');
	r = resized('fade', { fadeIn: 0, stay: 1, fadeOut: 0 }, 0);
	near(r.length, MIN_EVENT_LENGTH, 'resize fade without fades: at least one tick');
	r = resized('title', { title: 'Hi' }, 5);
	ok(r.data.stay === 4 && r.data.fadeIn === undefined && r.length === 5, 'resize title: stay = length - default fade in / out (0.5 + 0.5)');
	// Shot::getEaseTime(): only shots with an ease have a length
	r = resized('camera', { preset: 'minecraft:free', ease: 'in_out_sine', easeTime: 1 }, 2.5);
	ok(r.data.easeTime === 2.5 && r.length === 2.5, 'resize camera shot: the ease time');
	ok(resized('camera', { preset: 'minecraft:free' }, 2).length === null, 'resize camera cut: not resizable');
	near(resized('camera', { ease: 'linear', easeTime: 1 }, 0).length, MIN_EVENT_LENGTH, 'resize camera shot: at least one tick');
	// EffectAction::getDuration(): shake and fov durations
	r = resized('shake', { intensity: 1 }, 3);
	ok(r.data.duration === 3 && r.length === 3, 'resize shake: the duration');
	r = resized('fov', { fov: 30, duration: 1 }, -1);
	ok(r.data.duration === 0 && r.length === 0, 'resize fov: the transition, down to an instant change');
	// ModelAction: "duration" wins; revolutions when the length comes from them; a path model's speed
	r = resized('model', { model: 'orbit', params: { center: [0, 70, 0], duration: 6 } }, 8.25);
	ok(r.key === 'duration' && r.data.params.duration === 8.25 && r.length === 8.25, 'resize model: params.duration');
	r = resized('model', { model: 'dolly', params: { from: [0, 64, 0], to: [5, 64, 0] } }, 2);
	ok(r.data.params.duration === 2 && r.length === 2, 'resize dolly (5 s by default): sets params.duration');
	r = resized('model', { model: 'follow', params: {} }, 4);
	ok(r.data.params.duration === 4 && r.length === 4, 'resize follow (runs until stopped): sets params.duration');
	r = resized('model', { model: 'orbit', params: { center: [0, 70, 0], speed: -30, revolutions: 2 } }, 6);
	ok(r.key === 'revolutions' && r.data.params.revolutions === 0.5 && r.data.params.duration === undefined && r.length === 6, 'resize orbit with revolutions: the number of turns');
	r = resized('model', { model: 'spiral', params: { center: [0, 64, 0], speed: 20, revolutions: 1 } }, 9);
	ok(r.data.params.revolutions === 0.5 && r.length === 9, 'resize spiral with revolutions: the number of turns');
	r = resized('model', { model: 'orbit', params: { center: '@self', speed: 30, revolutions: 2 } }, 6);
	ok(r.key === 'duration' && r.data.params.duration === 6 && r.length === 6, 'resize orbit around the viewer (length unknown without a viewer): sets params.duration');
	r = resized('model', { model: 'path', params: { path: 'intro' } }, 8);
	ok(r.key === 'speed' && r.data.params.speed === 0.5 && r.length === 8, 'resize path model: params.speed = path length / length');
	ok(resized('model', { model: 'path', params: { path: 'circle' } }, 8).length === null, 'resize path model: not when the path loops');
	ok(resized('model', { model: 'path', params: { path: 'intro', loop: true } }, 8).length === null, 'resize path model: not when "loop" is on');
	ok(resized('model', { model: 'path', params: { path: 'missing' } }, 8).length === null, 'resize path model: not when the path is unknown');
	ok(resized('model', { model: 'nope', params: {} }, 8).length === null, 'resize unknown model: not resizable');
	// PathAction::getDuration() = path length / speed, speed >= PathAction::MIN_SPEED
	r = resized('path', { path: 'intro', mode: 'smooth', speed: 1 }, 2);
	ok(r.data.speed === 2 && r.length === 2, 'resize path: the speed');
	r = resized('path', { path: 'intro', speed: 1 }, 6);
	ok(r.data.speed === 0.6667 && Math.abs(r.length - 6) < 5e-4, 'resize path: a short speed close to the length');
	r = resized('path', { path: 'intro', speed: 1 }, 1000);
	ok(r.data.speed === 0.01 && r.length === 400, 'resize path: the speed stays >= 0.01');
	r = resized('path', { path: intro.toArray(), speed: 1 }, 8);
	ok(r.data.speed === 0.5 && r.length === 8, 'resize path: embedded path');
	ok(resized('path', { path: 'missing', speed: 1 }, 8).length === null, 'resize path: not when the path is not in the library');
	for (const [type, data] of [['clear', {}], ['stop_shake', {}], ['hud', { visible: false, elements: [] }], ['message', { text: 'a' }], ['actionbar', { text: 'a' }], ['tip', { text: 'a' }], ['popup', { text: 'a' }], ['sound', { sound: 'random.pop' }], ['command', { command: 'say hi' }], ['teleport', { position: [0, 64, 0] }]]) {
		ok(eventResizer({ type, data }, resolve) === null, `resize ${type}: instant, not resizable`);
	}
	// the resized values load in the plugin's loader (Cutscene::fromArray()) with the same lengths
	const c = new Cutscene('resized');
	const events = [
		['fade', { color: '#000000', fadeIn: 0.5, stay: 0.5, fadeOut: 0.5 }, 3.2], ['title', { title: 'Hi', subtitle: '', fadeIn: 0.5, stay: 2, fadeOut: 0.5 }, 1.75],
		['camera', { preset: 'minecraft:free', position: [0, 80, 0], ease: 'linear', easeTime: 1 }, 2.35], ['shake', { intensity: 0.5, duration: 1, shakeType: 'rotational' }, 0.6],
		['fov', { fov: 50, duration: 0, ease: 'linear' }, 1.5], ['model', { model: 'orbit', params: { center: [0, 80, 0], speed: 20, revolutions: 1 } }, 4.5],
		['model', { model: 'crane', params: { base: [0, 64, 0] } }, 7.05], ['path', { path: intro.toArray(), mode: 'smooth', speed: 1 }, 3],
	].map(([type, data, length], i) => {
		const event = c.add(i, type, data);
		setEventLength(event, length, resolve);
		return [event, length];
	});
	const loaded = Cutscene.fromJson(c.toJson());
	ok(loaded.events.length === events.length, 'resized cutscene loads');
	for (const [event, length] of events) {
		const back = loaded.events.find((e) => e.time === event.time);
		near(Cutscene.eventDuration(back, resolve), length, `resized ${event.type} keeps its length after export and load`, 5e-4);
	}
}

// --- Plugin generator -----------------------------------------------------------------------------------------------
{
	const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
	ok(hex(sha256(new TextEncoder().encode('abc'))) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256("abc")');
	ok(hex(sha256(new Uint8Array(0))) === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'SHA-256("")');
	const path = CameraPath.create('intro_path');
	path.point(vec(0, 70, 0), 0, 0, 0, 'linear').point(vec(5, 70, 5), 90, 0, 3, 'linear');
	const config = {
		name: 'MyCams', version: '1.0.0', author: 'Some One', namespace: '', description: '',
		assets: [{ kind: 'path', name: 'intro_path', data: path.toArray() }],
		triggers: [{ type: 'command', asset: 'path:intro_path', command: 'intro', permission: 'true', others: true, othersPermission: 'op', mode: 'smooth' }],
	};
	ok(validatePlugin(config).length === 0, 'plugin config valid');
	const yml = pluginYml(config);
	ok(yml.includes('main: someone\\mycams\\Main') && yml.includes('depend: [CinematicAPI]') && yml.includes('permission: mycams.command.intro'), 'plugin.yml');
	const php = mainPhp(config);
	ok(php.includes('namespace someone\\mycams;') && php.includes('$this->playPath("intro_path", $player, PlaybackMode::SMOOTH);') && !php.includes('Listener'), 'Main.php');
	ok(validatePlugin({ ...config, namespace: 'pocketmine\\test' }).some((p) => p.level === 'error'), 'pocketmine namespace rejected');
	ok(validatePlugin({ ...config, triggers: [{ ...config.triggers[0], command: 'Bad Command' }] }).some((p) => p.level === 'error'), 'bad command rejected');
	// plugin.yml goes through yaml_parse(): "Yes" / "on" would become booleans, "123" an integer array key
	const yesYml = pluginYml({ ...config, name: 'Yes', triggers: [{ ...config.triggers[0], command: 'on' }, { ...config.triggers[0], command: '1v1' }] });
	ok(yesYml.includes('name: "Yes"') && yesYml.includes('  "on":') && yesYml.includes('  "1v1":') && yesYml.includes('permission: yes.command.on'), 'plugin.yml quotes YAML keywords');
	ok(validatePlugin({ ...config, triggers: [{ ...config.triggers[0], command: '123' }] }).some((p) => p.level === 'error' && /only a number/.test(p.message)), 'number-only command rejected');
	ok(validatePlugin({ ...config, assets: [{ kind: 'path', name: 'intro_path', data: {} }] }).some((p) => p.level === 'error' && /no keyframes/.test(p.message)), 'empty path rejected (playPath() would throw)');
}

console.log(`${checks - failures}/${checks} checks passed`);
process.exit(failures === 0 ? 0 : 1);
