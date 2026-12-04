/**
 * Landing page: tool cards, quick start snippets, documentation links and an animated path preview.
 */
import { initPage, el, codeBlock, cssVar } from '../ui.js';
import { PathGenerator, vec } from '../cinematic.js';

initPage('home');

const TOOLS = [
	['editor.html', '🛤️ Path Editor', '3D keyframe editor with live preview, generators, undo/redo and JSON / PHP / command export.'],
	['cutscene.html', '🎬 Cutscene Builder', 'Timeline of camera shots, paths, models, titles, sounds and commands. Exports JSON and PHP.'],
	['models.html', '🧭 Model Builder', 'Configure any camera model, preview it in 3D and copy the PHP, JSON or command.'],
	['easing.html', '📈 Easing curves', 'Every ease the camera supports, plotted, animated and comparable side by side.'],
	['presets.html', '🎛️ Presets', 'Vanilla and bundled camera presets, plus a builder for config.yml and PHP.'],
	['replay.html', '⏺️ Replay Viewer', 'Open .replay files: trajectories, markers, block changes, and export a run as a path.'],
	['commands.html', '⌨️ Command Builder', 'Fill in a form, get a valid /cinematic command and the permission it needs.'],
	['plugin.html', '📦 Plugin Generator', 'Download a ready-to-run plugin that plays your paths and cutscenes on command or on join.'],
];

const DOCS = [
	['getting-started', 'Getting started', 'Install, depend and play your first camera move.'],
	['camera-basics', 'Camera basics', 'Presets, shots, fades, shakes, FOV and HUD.'],
	['paths-and-keyframes', 'Paths & keyframes', 'Timing, interpolation and the path JSON format.'],
	['camera-models', 'Camera models', 'Orbit, follow, shoulder, top-down and friends.'],
	['cutscenes', 'Cutscenes', 'Timelines of camera, text, sound and world events.'],
	['replays', 'Replays', 'Recording, watching and converting replays.'],
	['commands-and-permissions', 'Commands & permissions', 'Every /cinematic sub-command.'],
	['json-formats', 'JSON formats', 'Paths, cutscenes and replay files.'],
];

const toolGrid = document.getElementById('tool-cards');
for (const [href, title, text] of TOOLS) {
	toolGrid.append(el('a', { class: 'card card-link', href }, el('h3', {}, title), el('p', { class: 'muted' }, text)));
}

const docGrid = document.getElementById('doc-links');
for (const [slug, title, text] of DOCS) {
	docGrid.append(el('a', { class: 'card card-link', href: `wiki.html?page=${slug}` }, el('h3', {}, title), el('p', { class: 'muted' }, text)));
}
docGrid.append(el('a', { class: 'card card-link', href: 'wiki.html' }, el('h3', {}, 'All wiki pages →'), el('p', { class: 'muted' }, 'Browse and search the full documentation.')));

document.getElementById('qs-yml').append(codeBlock(`name: MyPlugin
main: myplugin\\Main
version: 1.0.0
api: 5.0.0
depend: [CinematicAPI]`, 'yaml'));

document.getElementById('qs-php').append(codeBlock(`use cinematic\\camera\\Ease;
use cinematic\\Cinematic;
use cinematic\\path\\CameraPath;
use pocketmine\\math\\Vector3;

$spawn = new Vector3(0, 64, 0);

// a smooth three-point fly-by that always looks at spawn
$path = CameraPath::create("intro")
	->lookingAt(new Vector3(0, 80, 30), $spawn)
	->lookingAt(new Vector3(30, 75, 0), $spawn, duration: 4.0, ease: Ease::IN_OUT_SINE)
	->lookingAt(new Vector3(0, 70, -30), $spawn, duration: 4.0);

$camera = Cinematic::camera($player);
$camera->fade("black", 0.5, 0.5, 0.5);
$camera->playPath($path);

// or a ready-made camera model
$camera->orbit($player, radius: 8.0);`, 'php'));

// ---------------------------------------------------------------------------------------------------------------
// Hero animation: top-down view of a generated orbit path with the camera flying along it

const canvas = document.getElementById('hero-canvas');
const ctx = canvas.getContext('2d');
const path = PathGenerator.orbit('hero', vec(0, 64, 0), 10, 5, 12, 8);
path.keyframes[3].setHold(1);
const curve = path.getCurvePoints(32);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let start = performance.now();

function draw(now) {
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	const width = canvas.clientWidth || 520;
	const height = canvas.clientHeight || 400;
	if (canvas.width !== Math.round(width * dpr)) {
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
	}
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, width, height);
	const scale = Math.min(width, height) / 30;
	// world x -> right, world z -> down (north = -Z is up)
	const px = (p) => [width / 2 + p.x * scale, height / 2 + p.z * scale];

	// grid (one line per block, over the whole canvas: it is rarely square)
	ctx.strokeStyle = cssVar('--grid-minor');
	ctx.lineWidth = 1;
	const columns = Math.ceil(width / 2 / scale);
	const rows = Math.ceil(height / 2 / scale);
	for (let i = -columns; i <= columns; i++) {
		ctx.beginPath(); ctx.moveTo(width / 2 + i * scale, 0); ctx.lineTo(width / 2 + i * scale, height); ctx.stroke();
	}
	for (let i = -rows; i <= rows; i++) {
		ctx.beginPath(); ctx.moveTo(0, height / 2 + i * scale); ctx.lineTo(width, height / 2 + i * scale); ctx.stroke();
	}
	ctx.fillStyle = cssVar('--muted');
	ctx.font = '600 12px system-ui, sans-serif';
	ctx.textAlign = 'center';
	ctx.fillText('N', width / 2, 16);
	ctx.fillText('S', width / 2, height - 8);
	ctx.fillText('W', 10, height / 2 + 4);
	ctx.fillText('E', width - 10, height / 2 + 4);

	// subject
	ctx.fillStyle = cssVar('--accent-2');
	ctx.fillRect(width / 2 - 0.5 * scale, height / 2 - 0.5 * scale, scale, scale);

	// curve
	ctx.strokeStyle = cssVar('--accent');
	ctx.lineWidth = 2.5;
	ctx.beginPath();
	curve.forEach((point, i) => { const [x, y] = px(point); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
	ctx.closePath();
	ctx.stroke();

	// keyframes
	for (const keyframe of path.keyframes) {
		const [x, y] = px(keyframe.position);
		ctx.fillStyle = cssVar('--surface');
		ctx.strokeStyle = cssVar('--accent');
		ctx.lineWidth = 2;
		ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
	}

	// camera with view cone
	const time = reduceMotion ? 1.5 : ((now - start) / 1000) % path.getDuration();
	const sample = path.sample(time);
	const [cx, cy] = px(sample.position);
	const yaw = (sample.rotation.yaw * Math.PI) / 180;
	// Minecraft yaw 0 = +Z (south = down on screen), 90 = -X (west = left)
	const dir = [-Math.sin(yaw), Math.cos(yaw)];
	const half = (35 * Math.PI) / 180;
	const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
	const l = rot(dir, -half);
	const r = rot(dir, half);
	const len = 7 * scale;
	const cone = ctx.createRadialGradient(cx, cy, 0, cx, cy, len);
	cone.addColorStop(0, 'rgba(245,185,66,0.45)');
	cone.addColorStop(1, 'rgba(245,185,66,0)');
	ctx.fillStyle = cone;
	ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + l[0] * len, cy + l[1] * len); ctx.lineTo(cx + r[0] * len, cy + r[1] * len); ctx.closePath(); ctx.fill();
	ctx.fillStyle = cssVar('--accent');
	ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();

	if (!reduceMotion) requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
document.addEventListener('visibilitychange', () => { if (!document.hidden) start = performance.now(); });
// with reduced motion the still frame is only drawn on demand
window.addEventListener('themechange', () => { if (reduceMotion) requestAnimationFrame(draw); });
window.addEventListener('resize', () => { if (reduceMotion) requestAnimationFrame(draw); });
