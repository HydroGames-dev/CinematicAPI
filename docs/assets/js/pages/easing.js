/**
 * Easing curves: a card per Ease case (plotted with Ease.apply, the port of Ease::apply()), plus a comparison
 * chart with animated tracks.
 */
import { initPage, el, $, copyText, codeBlock, cssVar, store } from '../ui.js';
import { EASES, Ease } from '../cinematic.js';

initPage('easing');

const COLORS = ['#f5b942', '#5ec8f2', '#4ad991', '#f06292', '#ba68c8'];
const selection = store.get('easing.selection', ['linear', 'in_out_sine', 'out_back']).filter((e) => EASES.includes(e)).slice(0, 5);

/** Range of a curve (back/elastic/spring overshoot 0..1). */
function range(ease) {
	let min = 0;
	let max = 1;
	for (let i = 0; i <= 200; i++) {
		const v = Ease.apply(ease, i / 200);
		min = Math.min(min, v);
		max = Math.max(max, v);
	}
	return [min, max];
}

/** Draws curves in a canvas: x = time, y = progress. Returns the mapping used. */
function plot(canvas, eases, { colors = [cssVar('--accent')], lineWidth = 2, grid = true, padding = 0.12 } = {}) {
	const dpr = Math.min(window.devicePixelRatio || 1, 2);
	const width = canvas.clientWidth || canvas.width;
	const height = canvas.clientHeight || canvas.height;
	canvas.width = Math.round(width * dpr);
	canvas.height = Math.round(height * dpr);
	const ctx = canvas.getContext('2d');
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.clearRect(0, 0, width, height);

	let min = 0;
	let max = 1;
	for (const ease of eases) {
		const [a, b] = range(ease);
		min = Math.min(min, a);
		max = Math.max(max, b);
	}
	const span = max - min;
	const padX = width * 0.06;
	const padY = height * padding;
	const x = (t) => padX + t * (width - padX * 2);
	const y = (v) => height - padY - ((v - min) / span) * (height - padY * 2);

	if (grid) {
		ctx.strokeStyle = cssVar('--border');
		ctx.lineWidth = 1;
		ctx.setLineDash([4, 4]);
		for (const v of [0, 1]) {
			ctx.beginPath(); ctx.moveTo(x(0), y(v)); ctx.lineTo(x(1), y(v)); ctx.stroke();
		}
		ctx.setLineDash([]);
		ctx.strokeStyle = cssVar('--border-strong');
		ctx.beginPath(); ctx.moveTo(x(0), y(min)); ctx.lineTo(x(0), y(max)); ctx.stroke();
	}
	eases.forEach((ease, index) => {
		ctx.strokeStyle = colors[index % colors.length];
		ctx.lineWidth = lineWidth;
		ctx.beginPath();
		for (let i = 0; i <= 160; i++) {
			const t = i / 160;
			const px = x(t);
			const py = y(Ease.apply(ease, t));
			if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
		}
		ctx.stroke();
	});
	return { ctx, x, y, width, height };
}

// ---------------------------------------------------------------------------------------------------------------
// Grid of all eases

const grid = $('#ease-grid');
const cards = new Map();

EASES.forEach((ease, ordinal) => {
	const canvas = el('canvas', { width: 220, height: 130, role: 'img', 'aria-label': `${Ease.displayName(ease)} curve` });
	const compare = el('input', { type: 'checkbox', 'aria-label': `Compare ${Ease.displayName(ease)}` });
	compare.checked = selection.includes(ease);
	compare.addEventListener('change', () => toggle(ease, compare.checked));
	const badges = [];
	if (Ease.overshoots(ease)) badges.push(el('span', { class: 'badge warn', title: 'Goes beyond the start or end on purpose' }, 'overshoots'));
	if (ease === 'inverse_lerp') badges.push(el('span', { class: 'badge', title: 'Evaluated like linear by the server' }, 'like linear'));
	const card = el('article', { class: 'card ease-card', dataset: { ease } },
		el('div', { class: 'ease-card-head' },
			el('h3', {}, Ease.displayName(ease), ...badges),
			el('label', { class: 'check small' }, compare, el('span', {}, 'compare'))),
		canvas,
		el('div', { class: 'row gap-sm ease-card-foot' },
			el('code', { title: 'JSON / command name' }, ease),
			el('span', { class: 'spacer' }),
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Copy the JSON / command name', onclick: () => copyText(ease, `Copied "${ease}"`) }, 'Name'),
			el('button', { class: 'btn btn-sm', type: 'button', title: 'Copy the PHP enum case', onclick: () => copyText(`Ease::${Ease.caseName(ease)}`, `Copied Ease::${Ease.caseName(ease)}`) }, 'PHP')),
		el('div', { class: 'muted small' }, `#${ordinal} · Ease::${Ease.caseName(ease)}`));
	cards.set(ease, { card, canvas, compare });
	grid.append(card);
});

function drawCards() {
	for (const [ease, { canvas }] of cards) {
		if (!canvas.closest('[hidden]')) plot(canvas, [ease], { lineWidth: 2.2, padding: 0.14 });
	}
}

const noMatch = el('p', { class: 'muted', hidden: true });
grid.after(noMatch);

$('#ease-filter').addEventListener('input', (e) => {
	// the same spellings as Ease::fromString(): InOutSine, ease-in-out-sine, "in out sine"...
	const query = e.target.value.trim().replace(/([a-z])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase().replace(/^ease_?/, '');
	let shown = 0;
	for (const [ease, { card }] of cards) {
		card.hidden = query !== '' && !ease.includes(query);
		if (!card.hidden) shown++;
	}
	noMatch.textContent = `No curve matches "${e.target.value.trim()}".`;
	noMatch.hidden = shown > 0;
	drawCards();
});

// ---------------------------------------------------------------------------------------------------------------
// Comparison chart + animated tracks

const compareCanvas = $('#compare-canvas');
const legend = $('#compare-legend');
const tracks = $('#compare-tracks');
let animation = null;

function toggle(ease, on) {
	const index = selection.indexOf(ease);
	if (on && index < 0) {
		if (selection.length >= 5) {
			cards.get(selection[0]).compare.checked = false;
			selection.shift();
		}
		selection.push(ease);
	} else if (!on && index >= 0) {
		selection.splice(index, 1);
	}
	store.set('easing.selection', selection);
	renderCompare();
}

function renderCompare(progress = null) {
	const map = plot(compareCanvas, selection, { colors: COLORS, lineWidth: 3 });
	if (progress !== null) {
		const { ctx, x, y } = map;
		ctx.strokeStyle = cssVar('--muted');
		ctx.lineWidth = 1;
		ctx.beginPath(); ctx.moveTo(x(progress), y(0)); ctx.lineTo(x(progress), y(1)); ctx.stroke();
		selection.forEach((ease, i) => {
			ctx.fillStyle = COLORS[i];
			ctx.beginPath(); ctx.arc(x(progress), y(Ease.apply(ease, progress)), 6, 0, Math.PI * 2); ctx.fill();
		});
	}
	legend.innerHTML = '';
	tracks.innerHTML = '';
	if (selection.length === 0) legend.append(el('li', { class: 'muted small' }, 'Nothing selected: tick "compare" on a curve below.'));
	selection.forEach((ease, i) => {
		legend.append(el('li', {}, el('span', { class: 'swatch', style: { background: COLORS[i] } }), el('span', {}, Ease.displayName(ease)), el('code', { class: 'small' }, ease)));
		const v = progress === null ? 0 : Ease.apply(ease, progress);
		tracks.append(el('div', { class: 'track' }, el('span', { class: 'track-dot', style: { left: `calc(${Math.max(-10, Math.min(110, v * 100))}% - 9px)`, background: COLORS[i] } })));
	});
}

$('#ease-play').addEventListener('click', () => {
	if (animation) cancelAnimationFrame(animation);
	const duration = Number($('#ease-duration').value) * 1000;
	const start = performance.now();
	const step = (now) => {
		const t = Math.min(1, (now - start) / duration);
		renderCompare(t);
		animation = t < 1 ? requestAnimationFrame(step) : null;
	};
	animation = requestAnimationFrame(step);
});

$('#ease-clear').addEventListener('click', () => {
	for (const ease of [...selection]) cards.get(ease).compare.checked = false;
	selection.length = 0;
	store.set('easing.selection', selection);
	renderCompare();
});

// ---------------------------------------------------------------------------------------------------------------
// Usage snippets

$('#usage-php').append(codeBlock(`use cinematic\\camera\\Ease;

$camera->moveTo($position, duration: 2.0, ease: Ease::IN_OUT_SINE);
$camera->fov(30.0, 1.5, Ease::OUT_QUAD);
$path->point($pos, 90.0, 10.0, 3.0, Ease::OUT_BACK);`, 'php'));
$('#usage-json').append(codeBlock(`{
    "position": {"x": 10, "y": 70, "z": 0},
    "duration": 3,
    "ease": "out_back"
}`, 'json'));
$('#usage-cmd').append(codeBlock(`/cinematic editor ease in_out_sine
/cinematic model dolly to=0,80,0 ease=out_cubic`, 'command'));

function drawAll() {
	drawCards();
	renderCompare();
}
window.addEventListener('themechange', drawAll);
window.addEventListener('resize', () => renderCompare());
drawAll();
