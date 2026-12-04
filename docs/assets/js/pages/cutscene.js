/**
 * Cutscene builder: events on a timeline (Cutscene.php / ActionFactory.php), a simulated game screen at the
 * playhead, and the JSON / PHP / command outputs.
 *
 * Events are kept as {id, time, type, data} where data holds the event fields as edited; Cutscene.toArray()
 * normalizes them exactly like the plugin's loader (and reports the same errors).
 */
import { CameraPath, Colors, Ease, Json, CameraMath, PathPlaybackPreview, isValidName, phpRound, vec } from '../cinematic.js';
import { Cutscene, EVENT_TYPES, EVENT_TRACKS, HUD_ELEMENTS, MODELS, PLACEHOLDERS, findModel, defaultEventData, eventResizer, setEventLength } from '../catalog.js';
import { cutsceneToPhp, cleanParams } from '../codegen.js';
import { cutsceneCamera, previewViewerFeet } from '../cutscenesim.js';
import { buildForm, createField } from '../fields.js';
import {
	initPage, el, $, $$, clock, fmt, store, library, debounce, toast, outputPanel, libraryDialog, modal, confirmDialog,
	makeShareUrl, readHashParam, decodeShare, encodeShare, shareDialog, pickFile, onFileDrop, downloadText, mcFormat,
} from '../ui.js';

initPage('cutscene');

const TRACK_COLORS = { camera: '#4fc3f7', screen: '#ba68c8', text: '#81c784', sound: '#ffb74d', world: '#f06292' };
const LANE_HEIGHT = 28;
const RULER_HEIGHT = 24;
const PLAYER_FOV = 70;
const SAMPLE_VALUES = { '{player}': 'Steve', '{name}': 'Steve', '{display_name}': 'Steve', '{world}': 'world', '{x}': '0', '{y}': '64', '{z}': '0', '{online}': '1' };

let cutscene = new Cutscene('welcome_tour');
let selectedId = null;
let time = 0;
let playing = false;

// ---------------------------------------------------------------------------------------------------------------
// Paths from the library (for durations and previews)

const pathCache = new Map();
function resolvePath(name) {
	if (typeof name !== 'string' || name === '') return null;
	const data = library.get('paths', name);
	if (!data) return null;
	const key = `${name}:${JSON.stringify(data).length}`;
	if (!pathCache.has(key)) {
		try { pathCache.set(key, CameraPath.fromArray(data)); } catch { pathCache.set(key, null); }
	}
	return pathCache.get(key);
}

function eventPath(event) {
	const ref = event.data.path;
	if (ref && typeof ref === 'object') {
		try { return CameraPath.fromArray(ref); } catch { return null; }
	}
	return resolvePath(ref);
}

const duration = () => cutscene.getDuration(resolvePath);
const eventDuration = (event) => Cutscene.eventDuration(event, resolvePath);

// ---------------------------------------------------------------------------------------------------------------
// State: raw snapshots, draft, undo

function rawState() {
	return {
		name: cutscene.name, description: cutscene.description, settings: { ...cutscene.settings }, duration: cutscene.duration,
		events: cutscene.getEvents().map((e) => ({ time: e.time, type: e.type, data: structuredClone(e.data) })),
	};
}

function loadRaw(raw) {
	const next = new Cutscene(typeof raw.name === 'string' ? raw.name : 'cutscene');
	next.description = typeof raw.description === 'string' ? raw.description : '';
	Object.assign(next.settings, raw.settings ?? {});
	next.duration = typeof raw.duration === 'number' ? raw.duration : null;
	for (const event of raw.events ?? []) {
		if (EVENT_TYPES[event.type]) next.add(Number(event.time) || 0, event.type, event.data ?? {});
	}
	cutscene = next;
}

/** Loads a cutscene file's data (Cutscene::fromArray()). */
function loadData(data, fallbackName) {
	const loaded = Cutscene.fromArray(data, fallbackName);
	// keep the normalized fields as the editable data
	cutscene = loaded;
	selectedId = null;
}

const undoStack = { past: [], future: [] };
let lastSnapshot = null;

function snapshot() { return JSON.stringify(rawState()); }
function resetHistory() {
	undoStack.past = [];
	undoStack.future = [];
	lastSnapshot = snapshot();
	updateUndoButtons();
}
function commit() {
	const current = snapshot();
	if (current === lastSnapshot) return;
	if (lastSnapshot !== null) undoStack.past.push(lastSnapshot);
	if (undoStack.past.length > 150) undoStack.past.shift();
	undoStack.future = [];
	lastSnapshot = current;
	store.set('cutscene.draft', JSON.parse(current));
	updateUndoButtons();
}
const commitSoon = debounce(commit, 350);

function restore(text) {
	const index = cutscene.getEvents().findIndex((e) => e.id === selectedId);
	loadRaw(JSON.parse(text));
	selectedId = index >= 0 ? cutscene.getEvents()[index]?.id ?? null : null;
	lastSnapshot = text;
	store.set('cutscene.draft', JSON.parse(text));
	renderAll();
	updateUndoButtons();
}
function undo() {
	commit();
	if (!undoStack.past.length) return;
	undoStack.future.push(lastSnapshot);
	restore(undoStack.past.pop());
}
function redo() {
	if (!undoStack.future.length) return;
	undoStack.past.push(lastSnapshot);
	restore(undoStack.future.pop());
}
function updateUndoButtons() {
	$('#btn-undo').disabled = undoStack.past.length === 0 && snapshot() === lastSnapshot;
	$('#btn-redo').disabled = undoStack.future.length === 0;
}

/** Something changed: refresh the views and record an undo step. */
function changed({ gantt = true, inspector = false, settings = false } = {}) {
	if (gantt) renderGantt();
	if (inspector) renderInspector();
	if (settings) renderSettings();
	renderProblems();
	renderStats();
	output.refresh();
	renderScreen();
	commitSoon();
	updateUndoButtons();
}

// ---------------------------------------------------------------------------------------------------------------
// Demo cutscene

function demo() {
	const c = new Cutscene('welcome_tour');
	c.description = 'Orbit around the spawn with a title and a fade';
	c.add(0, 'fade', { color: '#000000', fadeIn: 0, stay: 0.5, fadeOut: 1 });
	c.add(0, 'model', { model: 'orbit', params: { center: [0, 80, 0], radius: 14, height: 6, speed: 18, duration: 8 } });
	c.add(0.5, 'sound', { sound: 'random.levelup', volume: 1, pitch: 1 });
	c.add(1, 'title', { title: '§6Welcome', subtitle: '§7to the server, {player}', fadeIn: 0.5, stay: 2.5, fadeOut: 0.5 });
	c.add(5, 'message', { text: '§aEnjoy your stay, {player}!' });
	c.add(7, 'fade', { color: '#000000', fadeIn: 0.5, stay: 0.5, fadeOut: 0.5 });
	c.add(7.75, 'clear', {});
	return c;
}

// ---------------------------------------------------------------------------------------------------------------
// Palette

function renderPalette() {
	const palette = $('#palette');
	palette.innerHTML = '';
	for (const track of EVENT_TRACKS) {
		const types = Object.entries(EVENT_TYPES).filter(([, spec]) => spec.track === track.id);
		palette.append(el('h3', {}, track.label), el('div', { class: 'palette-grid' }, types.map(([type, spec]) => el('button', {
			class: 'btn btn-sm', type: 'button', title: `${spec.description} (added at the playhead)`,
			style: { borderLeft: `3px solid ${TRACK_COLORS[track.id]}` },
			onclick: () => addEvent(type),
		}, el('span', { class: 'icon', 'aria-hidden': 'true' }, spec.icon), track.id === 'camera' ? spec.label.replace(/^Camera (\w)/, (m, c) => c.toUpperCase()) : spec.label))));
	}
}

function addEvent(type, at = time) {
	const event = cutscene.add(round3(snapTime(at)), type, defaultEventData(type));
	if (type === 'path') {
		const first = library.list('paths')[0];
		if (first) event.data.path = first.name;
	}
	selectedId = event.id;
	changed({ inspector: true });
	revealEvent(event);
}

const round3 = (v) => Math.round(v * 1000) / 1000;
function snapTime(t, { free = false, coarse = false } = {}) {
	if (free || !$('#snap').checked) return Math.max(0, t);
	const step = coarse ? 0.5 : 0.05;
	return Math.max(0, Math.round(t / step) * step);
}

// ---------------------------------------------------------------------------------------------------------------
// Gantt timeline

const ganttScroll = $('#gantt-scroll');
const ganttContent = $('#gantt-content');
const ganttTracks = $('#gantt-tracks');
const ganttLabels = $('#gantt-labels');
let pps = Number(store.get('cutscene.zoom', 70)); // pixels per second
$('#zoom').value = String(pps);
const timeToX = (t) => 8 + t * pps;
const xToTime = (x) => (x - 8) / pps;

function eventError(event) {
	try {
		EVENT_TYPES[event.type].normalize(event.data);
		return null;
	} catch (e) {
		return e.message;
	}
}

function renderGantt() {
	const events = cutscene.getEvents();
	const total = duration();
	const lastEnd = Math.max(total, ...events.map((e) => e.time + eventDuration(e)), 0);
	const span = Math.max(lastEnd + 4, (ganttScroll.clientWidth - 16) / pps);
	ganttContent.style.width = `${timeToX(span) + 24}px`;

	// ruler
	const ruler = $('#gantt-ruler');
	ruler.innerHTML = '';
	const step = pps >= 140 ? 0.25 : pps >= 70 ? 0.5 : 1;
	const labelEvery = pps >= 140 ? 1 : pps >= 70 ? 1 : pps >= 35 ? 2 : 5;
	for (let i = 0; i * step <= span + 1e-9; i++) {
		const t = i * step;
		const major = Math.abs(t / labelEvery - Math.round(t / labelEvery)) < 1e-9;
		ruler.append(el('div', { class: `mark${major ? ' major' : ''}`, style: { left: `${timeToX(t)}px` } }, major ? el('span', {}, `${phpRound(t, 2)}s`) : null));
	}

	// tracks with lanes for overlapping events
	ganttTracks.innerHTML = '';
	ganttLabels.innerHTML = '';
	const labelInner = el('div', { style: { position: 'relative' } });
	ganttLabels.append(el('div', { style: { height: `${RULER_HEIGHT}px`, borderBottom: '1px solid var(--border)' } }), labelInner);
	for (const track of EVENT_TRACKS) {
		const trackEvents = events.filter((e) => EVENT_TYPES[e.type].track === track.id);
		const laneEnds = [];
		const placed = trackEvents.map((event) => {
			const width = Math.max(eventDuration(event) * pps, 26);
			const start = timeToX(event.time);
			let lane = laneEnds.findIndex((end) => end <= start + 0.5);
			if (lane < 0) { lane = laneEnds.length; laneEnds.push(0); }
			laneEnds[lane] = start + width + 2;
			return { event, lane, width, start };
		});
		const height = Math.max(1, laneEnds.length) * LANE_HEIGHT + 6;
		const row = el('div', { class: 'gantt-track', role: 'listitem', 'aria-label': `${track.label} track`, style: { height: `${height}px` }, 'data-track': track.id });
		for (const { event, lane, width, start } of placed) row.append(eventBlock(event, start, width, lane));
		row.addEventListener('pointerdown', (e) => {
			if (e.target !== row) return;
			setTime(xToTime(e.offsetX));
			if (selectedId === null) return;
			// deselect without rebuilding the rows, so a double-click on the same spot still reaches this row
			$$('.gantt-event.selected').forEach((b) => { b.classList.remove('selected'); b.setAttribute('aria-pressed', 'false'); });
			selectEvent(null, { keepGantt: true });
		});
		row.addEventListener('dblclick', (e) => {
			if (e.target !== row) return;
			const type = Object.keys(EVENT_TYPES).find((t) => EVENT_TYPES[t].track === track.id);
			addEvent(type, xToTime(e.offsetX));
		});
		ganttTracks.append(row);
		labelInner.append(el('div', { class: 'label-row', style: { height: `${height}px` } }, track.label));
	}
	positionEnd(total);
	positionPlayhead();
	syncLabels();
}

function eventBlock(event, left, width, lane) {
	const spec = EVENT_TYPES[event.type];
	const error = eventError(event);
	const length = eventDuration(event);
	const resizer = eventResizer(event, resolvePath);
	let summary;
	try { summary = spec.summary(event.data); } catch { summary = ''; }
	// the right edge changes the length (the field it comes from depends on the type, see eventResizer())
	const handle = resizer ? el('span', { class: 'gantt-resize', 'aria-hidden': 'true', title: `Drag to change the ${resizer.label.toLowerCase()} (Alt+← / Alt+→)` }) : null;
	const block = el('button', {
		class: `gantt-event${event.id === selectedId ? ' selected' : ''}${error ? ' invalid' : ''}${resizer ? ' resizable' : ''}`, type: 'button',
		style: { left: `${left}px`, width: `${width}px`, top: `${3 + lane * LANE_HEIGHT}px`, '--ev': TRACK_COLORS[spec.track] },
		title: `${spec.label} at ${fmt(event.time)} s${length > 0 ? `, ${fmt(length)} s long` : ''}${summary ? `: ${summary}` : ''}${error ? `\n⚠ ${error}` : ''}`,
		'aria-label': `${spec.label} at ${fmt(event.time)} seconds${length > 0 ? `, lasts ${fmt(length)} seconds` : ''}${summary ? `, ${summary}` : ''}${error ? ', has an error' : ''}`,
		'aria-keyshortcuts': resizer ? 'Alt+ArrowLeft Alt+ArrowRight' : null,
		'aria-pressed': event.id === selectedId ? 'true' : 'false',
		'data-id': String(event.id),
	}, el('span', { class: 'icon', 'aria-hidden': 'true' }, spec.icon), el('span', { class: 'txt' }, summary || spec.label), handle);
	block.addEventListener('pointerdown', (e) => startDrag(e, event, block));
	handle?.addEventListener('pointerdown', (e) => startResize(e, event, block));
	block.addEventListener('keydown', (e) => {
		if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.altKey && !e.ctrlKey && !e.metaKey) {
			e.preventDefault();
			resizeByKey(event, e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
		} else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
			e.preventDefault();
			const delta = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 0.05);
			event.time = round3(Math.max(0, event.time + delta));
			selectedId = event.id;
			changed({ inspector: true });
			$(`.gantt-event[data-id="${event.id}"]`)?.focus();
		} else if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault();
			deleteEvent(event.id);
		} else if (e.key === 'Enter') {
			selectEvent(event.id);
		}
	});
	return block;
}

let drag = null;
function startDrag(e, event, block) {
	if (e.button !== 0) return;
	selectEvent(event.id, { keepGantt: true });
	$$('.gantt-event.selected').forEach((b) => { b.classList.remove('selected'); b.setAttribute('aria-pressed', 'false'); });
	block.classList.add('selected');
	block.setAttribute('aria-pressed', 'true');
	drag = { event, block, startX: e.clientX, startTime: event.time, moved: false };
	block.setPointerCapture(e.pointerId);
	block.addEventListener('pointermove', onDragMove);
	block.addEventListener('pointerup', onDragEnd, { once: true });
	block.addEventListener('pointercancel', onDragEnd, { once: true });
}
function onDragMove(e) {
	if (!drag) return;
	const dx = e.clientX - drag.startX;
	if (!drag.moved && Math.abs(dx) < 3) return;
	drag.moved = true;
	drag.block.classList.add('dragging');
	const t = round3(snapTime(drag.startTime + dx / pps, { free: e.altKey, coarse: e.shiftKey }));
	drag.event.time = t;
	drag.block.style.left = `${timeToX(t)}px`;
	const timeInput = $('#inspector .event-time input');
	if (timeInput) timeInput.value = String(t);
	renderScreen();
}
function onDragEnd() {
	if (!drag) return;
	const { block, moved, event } = drag;
	block.removeEventListener('pointermove', onDragMove);
	block.classList.remove('dragging');
	drag = null;
	if (moved) {
		changed({ inspector: true });
		$(`.gantt-event[data-id="${event.id}"]`)?.focus();
	}
}

// resizing: dragging the right edge of an event (or Alt+← / Alt+→) changes the field its length comes from
let resize = null;
const resizeTip = el('div', { class: 'gantt-resize-tip', 'aria-hidden': 'true', hidden: true });
ganttContent.append(resizeTip);
let resizeTipTimer = 0;
const contentX = (e) => e.clientX - ganttContent.getBoundingClientRect().left;

function startResize(e, event, block) {
	if (e.button !== 0) return;
	e.stopPropagation(); // not a move
	const resizer = eventResizer(event, resolvePath);
	if (!resizer) return;
	// one undo step per drag: earlier edits get their own step now, and no pending commit splits the drag
	commitSoon.cancel();
	commit();
	selectEvent(event.id, { keepGantt: true });
	$$('.gantt-event.selected').forEach((b) => { b.classList.remove('selected'); b.setAttribute('aria-pressed', 'false'); });
	block.classList.add('selected');
	block.setAttribute('aria-pressed', 'true');
	resize = { event, block, resizer, startX: contentX(e), lastX: e.clientX, startLength: eventDuration(event), moved: false };
	block.setPointerCapture(e.pointerId);
	block.addEventListener('pointermove', onResizeMove);
	block.addEventListener('pointerup', onResizeEnd, { once: true });
	block.addEventListener('pointercancel', onResizeEnd, { once: true });
}
function onResizeMove(e) {
	if (!resize) return;
	const { event, block, resizer } = resize;
	if (!resize.moved && Math.abs(contentX(e) - resize.startX) < 3) return;
	resize.moved = true;
	block.classList.add('resizing');
	// pushing against a side of the timeline scrolls it (only towards where the pointer goes)
	const view = ganttScroll.getBoundingClientRect();
	const direction = Math.sign(e.clientX - resize.lastX);
	resize.lastX = e.clientX;
	const push = direction > 0 ? Math.max(0, e.clientX - (view.right - 24)) : direction < 0 ? Math.min(0, e.clientX - (view.left + 24)) : 0;
	if (push) ganttScroll.scrollLeft += Math.max(-12, Math.min(12, push / 2));
	// the end snaps like a moved event (Shift: 0.5 s steps, Alt: free)
	const end = round3(snapTime(event.time + resize.startLength + (contentX(e) - resize.startX) / pps, { free: e.altKey, coarse: e.shiftKey }));
	const length = setEventLength(event, end - event.time, resolvePath);
	const width = Math.max(length * pps, 26);
	block.style.width = `${width}px`;
	if (timeToX(event.time) + width + 40 > ganttContent.offsetWidth) ganttContent.style.width = `${timeToX(event.time) + width + 120}px`;
	try { block.querySelector('.txt').textContent = EVENT_TYPES[event.type].summary(event.data) || EVENT_TYPES[event.type].label; } catch { /* invalid data */ }
	const input = $(`#inspector [id^="f-${resizer.key}-"]`);
	if (input) input.value = String((resizer.inParams ? event.data.params : event.data)[resizer.key]);
	updateEventMeta();
	positionEnd(duration());
	renderStats();
	renderScreen();
	showResizeTip(block, event, resizer);
}
function onResizeEnd() {
	if (!resize) return;
	const { block, moved, event } = resize;
	block.removeEventListener('pointermove', onResizeMove);
	block.classList.remove('resizing');
	resize = null;
	resizeTip.hidden = true;
	if (moved) {
		changed({ inspector: true });
		commitSoon.cancel();
		commit();
		$(`.gantt-event[data-id="${event.id}"]`)?.focus();
	}
}

/** Alt+← / Alt+→: the selected event 0.05 s shorter / longer (Shift: 0.5 s). */
function resizeByKey(event, direction, coarse) {
	const resizer = eventResizer(event, resolvePath);
	if (!resizer) {
		toast(`The length of this ${EVENT_TYPES[event.type].label.toLowerCase()} cannot be changed: ${fixedLengthReason(event)}.`, 'info', 4000);
		return;
	}
	const before = eventDuration(event);
	const length = setEventLength(event, round3(before + direction * (coarse ? 0.5 : 0.05)), resolvePath);
	selectedId = event.id;
	if (Math.abs(length - before) > 1e-9) changed({ inspector: true });
	const block = $(`.gantt-event[data-id="${event.id}"]`);
	if (!block) return;
	block.focus();
	showResizeTip(block, event, resizer);
	clearTimeout(resizeTipTimer);
	resizeTipTimer = setTimeout(() => { if (!resize) resizeTip.hidden = true; }, 1500);
}

function fixedLengthReason(event) {
	const d = event.data;
	if (event.type === 'camera') return 'a cut has no transition (choose a transition ease first)';
	if (event.type === 'path') return d.path !== null && typeof d.path === 'object' ? 'the embedded path is invalid or has no length' : 'the path is not in this browser\'s library, so its length is unknown here';
	if (event.type === 'model') {
		const model = findModel(d.model);
		if (!model) return 'the model type is unknown';
		if (d.params?.duration != null) return 'path playback ignores its "duration" parameter';
		return eventPath({ data: { path: d.params?.path ?? d.params?.name } }) ? 'the path loops (it runs until stopped)' : 'the path is not in this browser\'s library, so its length is unknown here';
	}
	return 'it is instant';
}

/** The live label next to the edge: the new length and the field value that gives it. */
function showResizeTip(block, event, resizer) {
	const length = eventDuration(event);
	const value = Number((resizer.inParams ? event.data.params : event.data)[resizer.key]);
	const shown = resizer.unit === 's' ? `${fmt(value, 3)} s` : resizer.unit === '×' ? `${fmt(value, 4)}×` : `${fmt(value, 4)} ${resizer.unit}`;
	const limit = length <= resizer.min + 1e-6 ? ' (shortest)' : length >= resizer.max - 1e-6 ? ' (longest)' : '';
	resizeTip.textContent = `${fmt(length, 3)} s${limit} · ${resizer.label.toLowerCase()} ${shown}`;
	resizeTip.hidden = false;
	const row = block.parentElement;
	const edge = block.offsetLeft + block.offsetWidth;
	const width = resizeTip.offsetWidth;
	const height = resizeTip.offsetHeight;
	resizeTip.style.left = `${Math.max(ganttScroll.scrollLeft + 4, Math.min(edge - width / 2, ganttScroll.scrollLeft + ganttScroll.clientWidth - width - 4))}px`;
	const above = row.offsetTop + block.offsetTop - height - 4;
	resizeTip.style.top = `${above >= ganttScroll.scrollTop ? above : row.offsetTop + block.offsetTop + block.offsetHeight + 4}px`;
}

function positionPlayhead() {
	$('#gantt-playhead').style.left = `${timeToX(time)}px`;
}
function positionEnd(total) {
	$('#gantt-end').style.left = `${timeToX(total)}px`;
	$('#gantt-end-shade').style.left = `${timeToX(total)}px`;
	$('#gantt-end').title = `End of the cutscene (${fmt(total)} s${cutscene.duration === null ? ', after the last event' : ', set in the settings'})`;
}
function syncLabels() {
	const inner = ganttLabels.lastElementChild;
	if (inner) inner.style.transform = `translateY(${-ganttScroll.scrollTop}px)`;
}
ganttScroll.addEventListener('scroll', syncLabels);

function revealEvent(event) {
	const x = timeToX(event.time);
	if (x < ganttScroll.scrollLeft + 20 || x > ganttScroll.scrollLeft + ganttScroll.clientWidth - 60) {
		ganttScroll.scrollLeft = Math.max(0, x - ganttScroll.clientWidth / 3);
	}
}

// ruler: click / drag to scrub
const ruler = $('#gantt-ruler');
ruler.addEventListener('pointerdown', (e) => {
	const scrub = (ev) => {
		const rect = ganttContent.getBoundingClientRect();
		setTime(xToTime(ev.clientX - rect.left));
	};
	setPlaying(false);
	scrub(e);
	ruler.setPointerCapture(e.pointerId);
	ruler.addEventListener('pointermove', scrub);
	ruler.addEventListener('pointerup', () => ruler.removeEventListener('pointermove', scrub), { once: true });
});

$('#zoom').addEventListener('input', (e) => {
	const center = xToTime(ganttScroll.scrollLeft + ganttScroll.clientWidth / 2);
	pps = Number(e.target.value);
	store.set('cutscene.zoom', pps);
	renderGantt();
	ganttScroll.scrollLeft = Math.max(0, timeToX(center) - ganttScroll.clientWidth / 2);
});
// not while resizing: the dragged block must stay (the timeline is rebuilt when the drag ends)
new ResizeObserver(() => { if (!resize) renderGantt(); }).observe(ganttScroll);

// ---------------------------------------------------------------------------------------------------------------
// Selection + inspector

function selected() {
	return cutscene.events.find((e) => e.id === selectedId) ?? null;
}

function selectEvent(id, { keepGantt = false } = {}) {
	selectedId = id;
	if (!keepGantt) renderGantt();
	renderInspector();
}

function deleteEvent(id) {
	const index = cutscene.events.findIndex((e) => e.id === id);
	if (index < 0) return;
	cutscene.events.splice(index, 1);
	if (selectedId === id) selectedId = null;
	changed({ inspector: true });
}

function duplicateEvent(id) {
	const event = cutscene.events.find((e) => e.id === id);
	if (!event) return;
	const copy = cutscene.add(round3(event.time + Math.max(0.5, eventDuration(event))), event.type, structuredClone(event.data));
	selectedId = copy.id;
	changed({ inspector: true });
	revealEvent(copy);
}

/** Field spec adjustments for the inspector. */
function inspectorSpec(type, field) {
	const spec = { ...field };
	if (type === 'camera' && field.key === 'rotation') spec.objectRotation = true;
	if (field.optional && spec.type === 'bool') spec.default = null;
	return spec;
}

function renderInspector() {
	const box = $('#inspector');
	box.innerHTML = '';
	const event = selected();
	if (!event) {
		$('#inspector-heading').textContent = 'Event';
		$('#inspector-sub').textContent = '';
		box.append(el('p', { class: 'muted' }, 'Select an event on the timeline, or add one with the buttons on the left (it is placed at the playhead).'),
			el('p', { class: 'muted small' }, 'Drag events to move them in time (Shift = 0.5 s steps, Alt = no snapping), or their right edge to change their length. Double-click an empty spot of a track to add an event there.'));
		return;
	}
	const spec = EVENT_TYPES[event.type];
	$('#inspector-heading').textContent = spec.label;
	$('#inspector-sub').textContent = `${EVENT_TRACKS.find((t) => t.id === spec.track)?.label} track`;
	box.append(el('p', { class: 'muted small' }, spec.description));

	const timeField = createField({ key: 'time', type: 'float', label: 'Time (s)', min: 0, step: 0.05, help: 'When the event starts, in seconds from the start of the cutscene' }, event.time, (v) => {
		event.time = round3(Math.max(0, v ?? 0));
		changed();
	});
	timeField.element.classList.add('event-time');
	box.append(timeField.element);

	const form = el('div', { class: 'form-grid single' });
	box.append(form);
	const onChange = () => { updateEventMeta(); changed(); };
	if (event.type === 'model') modelForm(form, event, onChange);
	else if (event.type === 'path') pathForm(form, event, onChange);
	else buildForm(form, spec.fields.map((f) => inspectorSpec(event.type, f)), event.data, onChange);

	box.append(el('div', { class: 'event-meta', id: 'event-meta' }));
	box.append(el('div', { class: 'row gap-sm inspector-actions' },
		el('button', { class: 'btn btn-sm', type: 'button', onclick: () => setTime(event.time) }, 'Playhead here'),
		el('button', { class: 'btn btn-sm', type: 'button', onclick: () => duplicateEvent(event.id), title: 'Ctrl+D' }, 'Duplicate'),
		el('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => deleteEvent(event.id), title: 'Delete' }, 'Delete')));
	updateEventMeta();
}

function updateEventMeta() {
	const event = selected();
	const meta = $('#event-meta');
	if (!event || !meta) return;
	meta.innerHTML = '';
	const d = eventDuration(event);
	const runs = ['model', 'path'].includes(event.type);
	meta.append(el('div', {}, d > 0 ? `Lasts ${fmt(d)} s (until ${fmt(event.time + d)} s).`
		: runs ? 'Counts as 0 s for the cutscene length: it runs until the next camera event or the end of the cutscene.' : 'Instant (counts as 0 s for the cutscene length).'));
	const resizer = eventResizer(event, resolvePath);
	if (resizer) meta.append(el('div', { class: 'small' }, `Drag the right end of the event on the timeline (or press Alt+← / Alt+→) to change its ${resizer.label.toLowerCase()}.`));
	const error = eventError(event);
	if (error) meta.append(el('div', { class: 'callout error event-error', role: 'alert' }, `⚠ ${error}`));
	if (event.type === 'text' || ['title', 'message', 'actionbar', 'tip', 'popup'].includes(event.type)) {
		meta.append(el('div', { class: 'small' }, 'Placeholders: ', PLACEHOLDERS.map(([p]) => el('code', { style: { marginRight: '0.3em' } }, p)), ' · colours with §: ', el('code', {}, '§6gold §lbold §r')));
	}
}

function modelForm(form, event, onChange) {
	event.data.params ??= {};
	const select = el('select', { id: 'event-model' }, MODELS.map((m) => el('option', { value: m.type }, `${m.type} — ${m.description}`)));
	const model = findModel(event.data.model);
	if (!model) select.prepend(el('option', { value: event.data.model ?? '' }, `${event.data.model} (unknown)`));
	select.value = model?.type ?? event.data.model ?? '';
	select.addEventListener('change', () => {
		event.data.model = select.value;
		const keep = event.data.params.duration;
		event.data.params = keep != null ? { duration: keep } : {};
		renderInspector();
		onChange();
	});
	form.append(el('div', { class: 'field' }, el('label', { for: 'event-model' }, 'Model'), select));
	if (!model) return;
	const box = el('fieldset', { class: 'params-box form-grid single' }, el('legend', {}, 'Parameters'));
	const specs = [...model.params, ...model.commonParams].map((p) => ({ ...p, label: p.key, optional: p.optional ?? (p.default === null && !p.required) }));
	buildForm(box, specs, event.data.params, (values, key) => {
		const field = specs.find((f) => f.key === key);
		if (field && typeof field.default === 'boolean' && values[key] === field.default) delete values[key];
		onChange();
	});
	form.append(box);
	const notes = [];
	if (model.type !== 'path') notes.push('Without "duration", the cutscene counts the model\'s own length (dolly and crane 5 s, spiral 10 s, revolutions), or 0 s when it follows a player or runs until stopped: then the next camera event or the end of the cutscene stops it.');
	notes.push('In a cutscene the camera stays on the last shot when the model ends (clear_on_finish is ignored): add a "Clear camera" event to give the view back early.');
	form.append(el('ul', { class: 'model-notes muted' }, notes.map((n) => el('li', {}, n))));
	form.append(el('div', {}, el('button', {
		class: 'btn btn-sm', type: 'button', onclick: async () => {
			const url = `models.html#model=${encodeURIComponent(await encodeShare({ type: model.type, params: cleanParams(event.data.params) }))}`;
			window.open(url, '_blank', 'noopener');
		},
	}, 'Preview in the Model Builder ↗')));
}

function pathForm(form, event, onChange) {
	const embedded = event.data.path !== null && typeof event.data.path === 'object';
	const kind = el('select', { id: 'event-path-kind' },
		el('option', { value: 'name' }, 'A saved path (by name)'),
		el('option', { value: 'embedded' }, 'Embedded in the cutscene file'));
	kind.value = embedded ? 'embedded' : 'name';
	kind.addEventListener('change', () => {
		if (kind.value === 'embedded') {
			const path = resolvePath(event.data.path);
			if (path) {
				event.data.path = path.toArray();
				renderInspector();
				onChange();
			} else {
				kind.value = 'name';
				pickLibraryPath(event, onChange);
			}
		} else {
			event.data.path = event.data.path?.name ?? '';
			renderInspector();
			onChange();
		}
	});
	form.append(el('div', { class: 'field' }, el('label', { for: 'event-path-kind' }, 'Path'), kind));

	if (embedded) {
		const path = eventPath(event);
		form.append(el('div', { class: 'callout' }, path
			? `Embedded path "${path.name}": ${path.keyframes.length} keyframes, ${fmt(path.getDuration())} s, ${path.interpolation}${path.loop ? ', loops' : ''}.`
			: 'The embedded path is invalid.'));
		form.append(el('div', { class: 'row gap-sm' },
			el('button', { class: 'btn btn-sm', type: 'button', onclick: () => pickLibraryPath(event, onChange) }, 'Replace from library…'),
			path ? el('button', {
				class: 'btn btn-sm', type: 'button', onclick: async () => {
					const url = `editor.html#path=${encodeURIComponent(await encodeShare({ path: path.toArray(), refs: [] }))}`;
					window.open(url, '_blank', 'noopener');
				},
			}, 'Open a copy in the Path Editor ↗') : null));
	} else {
		const nameField = createField({ key: 'path', type: 'path', label: 'Path name', help: 'The file plugin_data/CinematicAPI/paths/<name>.json on the server' }, event.data.path ?? '', (v) => {
			event.data.path = v ?? '';
			info();
			onChange();
		});
		const status = el('div', { class: 'small' });
		const info = () => {
			const name = event.data.path;
			const path = resolvePath(name);
			status.className = `small ${path ? 'muted' : 'warn-text'}`;
			status.textContent = !name ? 'Enter the name of a path.'
				: path ? `In your library: ${path.keyframes.length} keyframes, ${fmt(path.getDuration())} s.`
					: `"${name}" is not in this browser's library, so its length counts as 0 s here. The server needs the path file.`;
		};
		info();
		form.append(nameField.element, status);
	}
	buildForm(form, EVENT_TYPES.path.fields.filter((f) => f.key !== 'path'), event.data, onChange);
}

function pickLibraryPath(event, onChange) {
	if (!library.list('paths').length) {
		toast('Your library has no paths yet. Save one in the Path Editor first.', 'error', 4000);
		return;
	}
	libraryDialog('paths', 'Embed a saved path', (data) => {
		try {
			event.data.path = CameraPath.fromArray(data).toArray();
		} catch (e) {
			toast(e.message, 'error');
			return;
		}
		renderInspector();
		onChange();
	});
}

// ---------------------------------------------------------------------------------------------------------------
// Settings + problems + stats

function renderSettings() {
	const box = $('#settings');
	box.innerHTML = '';
	const values = {
		name: cutscene.name, description: cutscene.description || null, duration: cutscene.duration,
		...cutscene.settings, skipHint: cutscene.settings.skipHint || null,
	};
	const specs = [
		{ key: 'name', type: 'string', label: 'Name', help: 'Also the file name: /cinematic cutscene play <name>. Letters, digits, _ - .' },
		{ key: 'description', type: 'string', label: 'Description', optional: true },
		{ key: 'duration', type: 'float', label: 'Length (s)', min: 0, optional: true, default: null, help: 'Empty = ends after the last event' },
		{ key: 'skippable', type: 'bool', default: true, label: 'Skippable (sneak or /cinematic skip)' },
		{ key: 'skipHint', type: 'string', label: 'Skip hint', optional: true, placeholder: '(no hint)', help: 'Sent to the action bar every 2 s while the cutscene is skippable. Empty = no hint.', showIf: (v) => v.skippable },
		{ key: 'hideHud', type: 'bool', default: true, label: 'Hide the HUD' },
		{ key: 'freeze', type: 'bool', default: true, label: 'Freeze the player' },
		{ key: 'invisible', type: 'bool', default: false, label: 'Make the player invisible' },
		{ key: 'restorePosition', type: 'bool', default: true, label: 'Teleport back at the end' },
	];
	buildForm(box, specs, values, () => {
		cutscene.name = values.name ?? '';
		cutscene.description = values.description ?? '';
		cutscene.duration = values.duration ?? null;
		for (const key of ['skippable', 'hideHud', 'freeze', 'invisible', 'restorePosition']) cutscene.settings[key] = !!values[key];
		cutscene.settings.skipHint = values.skipHint ?? null;
		const nameInput = box.querySelector('input');
		nameInput?.classList.toggle('invalid', !isValidName(cutscene.name));
		changed();
	});
	box.querySelector('input')?.classList.toggle('invalid', !isValidName(cutscene.name));
}

function problems() {
	const list = [];
	const events = cutscene.getEvents();
	if (!isValidName(cutscene.name)) list.push({ level: 'error', text: 'The name may only contain letters, digits, _ - . (1 to 64 characters).' });
	const lastEnd = Math.max(0, ...events.map((e) => e.time + eventDuration(e)));
	let hasCamera = false;
	for (const event of events) {
		const where = `${EVENT_TYPES[event.type].label} at ${fmt(event.time)} s`;
		const error = eventError(event);
		if (error) list.push({ level: 'error', text: `${where}: ${error}`, id: event.id });
		if (EVENT_TYPES[event.type].track === 'camera' && event.type !== 'clear') hasCamera = true;
		if (event.type === 'path' && typeof event.data.path === 'string' && event.data.path !== '' && !resolvePath(event.data.path)) {
			list.push({ level: 'warn', text: `${where}: "${event.data.path}" is not in your library, so its length is unknown here (counted as 0 s).`, id: event.id });
		}
		if (event.type === 'path' && !error && (event.data.path == null || event.data.path === '')) {
			list.push({ level: 'warn', text: `${where}: no path name, so the event does nothing.`, id: event.id });
		}
		if (event.type === 'model') {
			const model = findModel(event.data.model);
			if (!model) list.push({ level: 'error', text: `${where}: unknown model type "${event.data.model}" (the event fails when it runs).`, id: event.id });
			else if (model.type === 'path') {
				const name = event.data.params?.path ?? event.data.params?.name;
				if (!name) list.push({ level: 'warn', text: `${where}: no "path" parameter, so the model fails when it starts.`, id: event.id });
				else if (!resolvePath(name)) list.push({ level: 'warn', text: `${where}: path "${name}" is not in your library.`, id: event.id });
			} else if (!error && eventDuration(event) === 0 && event.time >= duration() - 0.05) {
				list.push({ level: 'warn', text: `${where}: the cutscene counts this model as 0 s and ends right when it starts. Set its "duration" (or the cutscene length).`, id: event.id });
			}
		}
		if (cutscene.duration !== null && event.time > cutscene.duration) list.push({ level: 'warn', text: `${where} starts after the end (${fmt(cutscene.duration)} s) and never runs.`, id: event.id });
	}
	if (cutscene.duration !== null && cutscene.duration < lastEnd) list.push({ level: 'info', text: `The length (${fmt(cutscene.duration)} s) cuts events that last until ${fmt(lastEnd)} s.` });
	if (!hasCamera && events.length) list.push({ level: 'info', text: 'No camera, model or path event: the player keeps their own view.' });
	if (!events.length) list.push({ level: 'info', text: 'The cutscene is empty: add events from the list above.' });
	return list;
}

function renderProblems() {
	const items = problems();
	const errors = items.filter((p) => p.level === 'error').length;
	const warnings = items.filter((p) => p.level === 'warn').length;
	const badge = $('#problem-count');
	badge.textContent = String(errors + warnings);
	badge.className = `badge${errors ? ' danger' : warnings ? ' warn' : ''}`;
	const box = $('#problems');
	box.innerHTML = '';
	if (!items.length) {
		box.append(el('p', { class: 'muted small' }, 'No problems found.'));
		return;
	}
	box.append(el('ul', { class: 'problems' }, items.map((p) => el('li', { class: p.level === 'error' ? 'danger-text' : p.level === 'warn' ? 'warn-text' : 'muted' },
		p.level === 'error' ? '⛔ ' : p.level === 'warn' ? '⚠ ' : 'ℹ ', p.text,
		p.id != null ? el('span', {}, ' ', el('button', { class: 'linkish', type: 'button', onclick: () => { selectEvent(p.id); const ev = selected(); if (ev) { setTime(ev.time); revealEvent(ev); } } }, 'show')) : null))));
	if (errors) $('#problems-box').open = true;
}

function renderStats() {
	const count = cutscene.events.length;
	$('#cs-stats').textContent = `${cutscene.name || '(no name)'} · ${count} event${count === 1 ? '' : 's'} · ${fmt(duration())} s`;
}

// ---------------------------------------------------------------------------------------------------------------
// Simulated screen

const placeholders = (text) => String(text ?? '').replace(/\{(player|name|display_name|world|x|y|z|online)\}/g, (m) => SAMPLE_VALUES[m] ?? m);
const ramp = (d, fadeIn, stay, fadeOut) => {
	if (d < 0) return 0;
	if (d < fadeIn) return fadeIn > 0 ? d / fadeIn : 1;
	if (d < fadeIn + stay) return 1;
	if (d < fadeIn + stay + fadeOut) return fadeOut > 0 ? 1 - (d - fadeIn - stay) / fadeOut : 0;
	return 0;
};
const num = (value, fallback) => {
	const n = Number(value);
	return value == null || value === '' || !Number.isFinite(n) ? fallback : n;
};

function screenState(t) {
	const total = duration();
	const now = Math.min(t, total);
	const events = cutscene.getEvents().filter((e) => e.time <= now);
	const state = {
		ended: t >= total && total > 0,
		camera: null, fade: null, shake: { rotational: 0, positional: 0 }, fov: PLAYER_FOV, fovChanged: false,
		hud: new Set(), title: null, actionbar: null, tip: null, popup: null, chat: [], log: [],
	};
	const allHud = HUD_ELEMENTS;
	const hidden = new Set(cutscene.settings.hideHud ? allHud : []);
	let fovFrom = PLAYER_FOV;
	let fovTransition = null;
	const fovAt = (x) => {
		if (!fovTransition) return fovFrom;
		const d = x - fovTransition.time;
		if (fovTransition.duration <= 0 || d >= fovTransition.duration) return fovTransition.to;
		return fovTransition.from + (fovTransition.to - fovTransition.from) * Ease.apply(fovTransition.ease, Math.max(0, d / fovTransition.duration));
	};
	const shakes = [];
	const actionbars = [];
	const hint = cutscene.settings.skippable ? cutscene.settings.skipHint : null;
	if (hint) {
		// CutscenePlayer: the hint at the start, then every 2 s; an action bar event holds it back for 3 s
		const held = events.filter((e) => e.type === 'actionbar').map((e) => e.time);
		let timer = 0;
		let next = 0;
		actionbars.push({ time: 0, text: hint, hint: true });
		for (let tick = 1; tick * 0.05 <= now + 1e-9; tick++) {
			const elapsed = tick * 0.05;
			for (; next < held.length && held[next] <= elapsed + 1e-9; next++) timer = Math.min(timer, 2 - 3);
			timer += 0.05;
			if (timer >= 2 - 1e-9) {
				timer = 0;
				actionbars.push({ time: elapsed, text: hint, hint: true });
			}
		}
	}
	for (const event of events) {
		const d = event.data;
		const age = now - event.time;
		switch (event.type) {
			case 'camera': case 'model': case 'path': case 'clear':
				state.camera = event;
				break;
			case 'fade':
				state.fade = event;
				break;
			case 'shake':
				shakes.push(event);
				break;
			case 'stop_shake':
				shakes.length = 0;
				break;
			case 'fov': {
				const from = fovAt(event.time);
				let ease = 'linear';
				try { ease = Ease.fromString(d.ease ?? 'linear'); } catch { /* invalid: linear */ }
				fovTransition = { time: event.time, from, to: d.reset ? PLAYER_FOV : num(d.fov, PLAYER_FOV), duration: num(d.duration, 0), ease };
				state.fovChanged = true;
				break;
			}
			case 'hud': {
				const names = (Array.isArray(d.elements) ? d.elements : []).map((n) => String(n).trim().replace(/[ -]/g, '_').toLowerCase());
				for (const name of names.length ? names : allHud) {
					if (d.visible === false) hidden.add(name); else hidden.delete(name);
				}
				break;
			}
			case 'title': state.title = event; break;
			case 'actionbar': actionbars.push({ time: event.time, text: d.text }); break;
			case 'tip': state.tip = event; break;
			case 'popup': state.popup = event; break;
			case 'message': if (age < 10) state.chat.push(event); break;
			case 'sound':
				if (age < 2.5) state.log.push({ age, text: d.stop ? `⏹ stop ${d.sound || 'all sounds'}` : `♪ ${d.sound} (volume ${num(d.volume, 1)}, pitch ${num(d.pitch, 1)})` });
				break;
			case 'command':
				if (age < 2.5) state.log.push({ age, text: `> /${String(d.command ?? '').replace(/^\//, '')} (as ${String(d.as ?? 'console').toLowerCase()})` });
				break;
			case 'teleport': {
				if (age < 2.5) {
					let where = '?';
					try { const p = Json.toVector3(d.position); where = `${fmt(p.x)} ${fmt(p.y)} ${fmt(p.z)}`; } catch { /* invalid */ }
					state.log.push({ age, text: `⤳ player teleported to ${where}${d.world ? ` (${d.world})` : ''}` });
				}
				break;
			}
			default: break;
		}
	}
	for (const shake of shakes) {
		const length = num(shake.data.duration, 1);
		if (now - shake.time < length) {
			const type = String(shake.data.shakeType ?? 'rotational').toLowerCase() === 'positional' ? 'positional' : 'rotational';
			state.shake[type] += num(shake.data.intensity, 0.5);
		}
	}
	state.fov = fovAt(now);
	state.hud = hidden;
	// latest first; at the same time the event comes after the hint
	state.actionbar = actionbars.filter((a) => a.time <= now).sort((a, b) => a.time - b.time || (a.hint ? -1 : 0) - (b.hint ? -1 : 0)).pop() ?? null;
	return state;
}

function cameraDescription(event, t) {
	if (!event) return { title: '🎥 Player view', sub: 'No camera event yet: the player sees through their own eyes.' };
	const age = t - event.time;
	const d = event.data;
	switch (event.type) {
		case 'clear': return { title: '👁 Player view', sub: 'Camera cleared: the view is back at the player\'s eyes.' };
		case 'camera': {
			const parts = [d.preset ?? 'minecraft:free'];
			try { if (d.position != null) { const p = Json.toVector3(d.position); parts.push(`at ${fmt(p.x)} ${fmt(p.y)} ${fmt(p.z)}`); } } catch { /* invalid */ }
			try { if (d.lookAt != null) { const p = Json.toVector3(d.lookAt); parts.push(`looking at ${fmt(p.x)} ${fmt(p.y)} ${fmt(p.z)}`); } } catch { /* invalid */ }
			if (d.rotation && d.lookAt == null) parts.push(`yaw ${fmt(num(d.rotation.yaw ?? d.rotation[0], 0))} pitch ${fmt(num(d.rotation.pitch ?? d.rotation[1], 0))}`);
			const easeTime = num(d.easeTime, 1);
			const progress = d.ease ? Math.min(1, easeTime > 0 ? age / easeTime : 1) : null;
			return { title: `🎥 Camera shot${d.ease ? ` · ${d.ease} ${fmt(easeTime)} s` : ' · cut'}`, sub: parts.join(' · '), progress };
		}
		case 'model': {
			const p = d.params ?? {};
			const counted = eventDuration(event);
			const length = counted > 0 ? counted : null;
			const keys = Object.entries(p).filter(([k]) => k !== 'duration').slice(0, 4).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : v}`);
			const done = length !== null && age >= length;
			return {
				title: `🌀 Model · ${d.model}`,
				sub: done ? 'Finished: the last shot stays until the next camera event.' : keys.join(' · ') || 'default parameters',
				progress: length !== null && length > 0 ? Math.min(1, age / length) : null,
			};
		}
		case 'path': {
			const path = eventPath(event);
			const speed = Math.max(0.01, num(d.speed, 1));
			const name = typeof d.path === 'object' && d.path ? `${d.path.name ?? 'embedded'} (embedded)` : d.path || '(no name)';
			if (!path) return { title: `〰 Path · ${name}`, sub: `${d.mode ?? 'smooth'} · ${speed}×` };
			const length = path.getDuration() / speed;
			const done = age >= length;
			let where = '';
			try {
				const sample = new PathPlaybackPreview(path, d.mode ?? 'smooth', { speed }).poseAt(age);
				where = `camera at ${fmt(sample.position.x, 1)} ${fmt(sample.position.y, 1)} ${fmt(sample.position.z, 1)}, yaw ${fmt(CameraMath.wrapDegrees(sample.rotation.yaw), 0)} pitch ${fmt(sample.rotation.pitch, 0)}`;
			} catch { /* empty path */ }
			return { title: `〰 Path · ${name} · ${d.mode ?? 'smooth'}${speed !== 1 ? ` · ${speed}×` : ''}`, sub: done && !path.loop ? 'Finished: the last frame stays until the next camera event.' : where, progress: length > 0 ? Math.min(1, (age % (path.loop ? length : Infinity)) / length) : null };
		}
		default: return { title: '', sub: '' };
	}
}

function renderScreen() {
	const t = time;
	const s = screenState(t);
	const world = $('#screen-world');
	const now = Math.min(t, duration());
	let pose = null;
	if (view3d) {
		const cam = cameraTrack();
		if (s.ended) {
			// the view is given back; with "teleport back" the player is where they started
			const me = cam.entityAt('@self', cutscene.settings.restorePosition ? -1 : now);
			pose = { position: me.eyes, rotation: { yaw: me.yaw, pitch: me.pitch }, fov: null, note: null };
		} else {
			pose = cam.poseAt(now);
		}
		view3d.render(cam, pose, s.ended ? PLAYER_FOV : pose.fov ?? s.fov, s.ended && cutscene.settings.restorePosition ? -1 : now);
	}
	// without the 3D view, the drawn backdrop zooms for the FOV
	const zoom = Math.tan((PLAYER_FOV / 2) * (Math.PI / 180)) / Math.tan((Math.max(1, Math.min(170, s.fov)) / 2) * (Math.PI / 180));
	let transform = view3d ? '' : `scale(${Math.max(0.4, Math.min(6, zoom))})`;
	const amount = s.ended ? { rotational: 0, positional: 0 } : s.shake;
	if (amount.rotational > 0) transform += ` rotate(${(Math.sin(t * 31) * 0.6 + Math.sin(t * 17.3) * 0.4) * amount.rotational * 2.2}deg)`;
	if (amount.positional > 0) transform += ` translate(${(Math.sin(t * 29) * 0.5 + Math.sin(t * 13.7) * 0.5) * amount.positional * 1.6}%, ${Math.cos(t * 23.1) * amount.positional * 1.2}%)`;
	world.style.transform = transform || 'none';

	// HUD (restored when the cutscene ends)
	for (const element of $$('[data-hud]', $('#screen-hud'))) element.hidden = !s.ended && s.hud.has(element.dataset.hud);

	// camera
	const camera = $('#screen-camera');
	const description = cameraDescription(s.camera, now);
	camera.innerHTML = '';
	camera.append(...[
		el('div', {}, description.title),
		description.sub ? el('div', { class: 'sub' }, description.sub) : null,
		pose?.note ? el('div', { class: 'sub note' }, pose.note) : null,
		description.progress != null ? el('div', { class: 'bar' }, el('span', { style: { width: `${Math.round(description.progress * 100)}%` } })) : null,
	].filter(Boolean));
	camera.hidden = s.ended;
	const fov = $('#screen-fov');
	const shownFov = pose?.fov ?? s.fov;
	fov.hidden = s.ended || (!s.fovChanged && pose?.fov == null);
	fov.textContent = `FOV ${fmt(shownFov, 1)}°`;

	// fade
	const fade = $('#screen-fade');
	if (s.fade && !s.ended) {
		const d = s.fade.data;
		let rgb = [0, 0, 0];
		try { rgb = Colors.parse(d.color ?? '#000000'); } catch { /* invalid colour */ }
		fade.style.background = Colors.toHex(rgb);
		const opacity = ramp(now - s.fade.time, num(d.fadeIn, 0.5), num(d.stay, 0.5), num(d.fadeOut, 0.5));
		fade.style.opacity = String(opacity);
		// say why the screen is a flat colour
		const light = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 140;
		fade.replaceChildren(opacity > 0.8 ? el('span', { class: 'screen-fade-note', style: { color: light ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)' } }, `Screen faded to ${Colors.toHex(rgb)}`) : '');
	} else {
		fade.style.opacity = '0';
		fade.replaceChildren();
	}

	// texts
	const titleBox = $('#screen-title');
	if (s.title && !s.ended) {
		const d = s.title.data;
		titleBox.style.opacity = String(ramp(now - s.title.time, num(d.fadeIn, 0.5), num(d.stay, 2), num(d.fadeOut, 0.5)));
		titleBox.querySelector('.title').innerHTML = mcFormat(placeholders(d.title ?? d.text ?? ''));
		titleBox.querySelector('.subtitle').innerHTML = mcFormat(placeholders(d.subtitle ?? ''));
	} else {
		titleBox.style.opacity = '0';
	}
	const shortText = (box, entry, text) => {
		const age = entry ? now - entry.time : Infinity;
		const visible = !s.ended && entry && age < 3 && text;
		box.style.opacity = visible ? String(age > 2.5 ? (3 - age) / 0.5 : 1) : '0';
		// placeholders are not replaced in the skip hint
		box.innerHTML = visible ? mcFormat(entry.hint ? text : placeholders(text)) : '';
	};
	shortText($('#screen-actionbar'), s.actionbar, s.actionbar?.text);
	shortText($('#screen-tip'), s.tip, s.tip?.data.text);
	shortText($('#screen-popup'), s.popup, s.popup?.data.text);
	const chat = $('#screen-chat');
	chat.innerHTML = '';
	for (const message of s.chat.slice(-6)) {
		const age = now - message.time;
		chat.append(el('div', { class: 'mc-text', style: { opacity: String(age > 9 ? 10 - age : 1) }, html: mcFormat(placeholders(message.data.text)) }));
	}
	const log = $('#screen-log');
	log.innerHTML = '';
	if (!s.ended) for (const entry of s.log.slice(-5)) log.append(el('div', { style: { opacity: String(entry.age > 2 ? (2.5 - entry.age) / 0.5 : 1) } }, entry.text));

	// end
	const end = $('#screen-end');
	end.hidden = !s.ended;
	if (s.ended) {
		const restored = ['camera reset', 'HUD shown'];
		if (cutscene.settings.freeze) restored.push('player unfrozen');
		if (cutscene.settings.invisible) restored.push('visibility restored');
		if (cutscene.settings.restorePosition) restored.push('teleported back to the start');
		end.innerHTML = '';
		end.append(el('div', {}, `Cutscene finished at ${fmt(duration())} s`), el('div', { class: 'small' }, `${restored.join(' · ')}.`));
	}

	$('#time-label').textContent = `${clock(t)} / ${clock(duration())}`;
	positionPlayhead();
}

// ---------------------------------------------------------------------------------------------------------------
// 3D view of the camera at the playhead: a flat preview world (the drawn backdrop stays when WebGL is not available)

/** The world layer is 12% larger than the screen, so shakes never show its edges: the 3D camera widens to match. */
const WORLD_INSET = 1.12;
const preview = { feet: store.get('cutscene.viewer', null) };
let view3d = null;
let track = { key: null, value: null };

/** Feet of the watching player in the preview world: chosen in "Preview world", else worked out from the events. */
function viewerFeet() {
	const v = preview.feet;
	return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? vec(v[0], v[1], v[2]) : previewViewerFeet(cutscene.getEvents());
}

/** Camera track of the cutscene (cutscenesim.js), rebuilt when the camera events change. */
function cameraTrack() {
	const events = cutscene.getEvents();
	const feet = viewerFeet();
	const total = duration();
	const relevant = events.filter((e) => ['camera', 'model', 'path', 'clear', 'teleport'].includes(e.type)).map((e) => [e.time, e.type, e.data]);
	const key = JSON.stringify([relevant, feet, total]);
	if (track.key !== key) {
		track = {
			key,
			value: cutsceneCamera(events, { viewer: { feet, yaw: 0, pitch: 0 }, duration: total, resolvePath, getPathData: (name) => library.get('paths', name), presets: [store.get('presets.builder', null)].filter((p) => p && typeof p === 'object') }),
		};
	}
	return track.value;
}
// paths saved in another tab change what the preview can show
window.addEventListener('storage', () => { pathCache.clear(); track = { key: null, value: null }; renderScreen(); });

function createScreenView(three) {
	const { THREE, textSprite, playerFigure, placePlayerFigure, setPlayerFigureLabel, applyCameraPose } = three;
	const host = $('#screen-world');
	const canvas = document.createElement('canvas');
	let renderer;
	try {
		const context = canvas.getContext('webgl2', { antialias: true });
		if (!context) return null;
		renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
	} catch {
		return null;
	}
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	canvas.className = 'screen-3d';
	canvas.setAttribute('aria-hidden', 'true');
	host.prepend(canvas);
	host.classList.add('has-3d');

	const scene = new THREE.Scene();
	const sky = new THREE.Color(0x9cc3f0);
	scene.background = sky;
	scene.fog = new THREE.Fog(sky, 70, 220);
	scene.add(new THREE.HemisphereLight(0xffffff, 0x4a6a3a, 2.2));
	const sun = new THREE.DirectionalLight(0xffffff, 1.6);
	sun.position.set(0.4, 1, 0.25);
	scene.add(sun);
	const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1000);

	// flat grass with block edges, kept under the camera so it never ends
	const tile = document.createElement('canvas');
	tile.width = 32;
	tile.height = 32;
	const paint = tile.getContext('2d');
	paint.fillStyle = '#6aa84f';
	paint.fillRect(0, 0, 32, 32);
	paint.fillStyle = '#5b9543';
	paint.fillRect(0, 0, 32, 2);
	paint.fillRect(0, 0, 2, 32);
	const texture = new THREE.CanvasTexture(tile);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.wrapS = THREE.RepeatWrapping;
	texture.wrapT = THREE.RepeatWrapping;
	texture.repeat.set(800, 800);
	texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
	const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ map: texture }));
	ground.rotation.x = -Math.PI / 2;
	scene.add(ground);

	// compass letters on the horizon
	const compass = [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]].map(([letter, x, z]) => {
		const sprite = textSprite(letter, { size: 2.4, bold: true, background: 'rgba(10,14,22,0.35)' });
		sprite.userData.direction = { x, z };
		scene.add(sprite);
		return sprite;
	});

	const viewer = playerFigure(0x31a3c4, 'you (@self)');
	scene.add(viewer);
	const others = new Map();
	const markers = new THREE.Group();
	scene.add(markers);
	let markersKey = null;

	function updateMarkers(cam) {
		if (markersKey === track.key) return;
		markersKey = track.key;
		for (const child of [...markers.children]) {
			markers.remove(child);
			child.geometry?.dispose();
		}
		const material = new THREE.MeshLambertMaterial({ color: 0xf2c94c });
		const pole = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });
		const ground0 = cam.entityAt('@self', 0).feet.y;
		const eyes = [cam.entityAt('@self', 0).eyes, ...cam.others.map((ref) => cam.entityAt(ref, 0).eyes)];
		for (const target of cam.targets) {
			// a point inside a player's head is that player
			if (eyes.some((e) => Math.hypot(e.x - target.x, e.y - target.y, e.z - target.z) < 1.2)) continue;
			const block = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material);
			block.position.set(target.x, target.y, target.z);
			const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(target.x, ground0, target.z), new THREE.Vector3(target.x, target.y, target.z)]), pole);
			markers.add(block, line);
		}
	}

	let size = { width: 1, height: 1 };
	new ResizeObserver(() => {
		size = { width: Math.max(1, host.clientWidth), height: Math.max(1, host.clientHeight) };
		renderer.setSize(size.width, size.height, false);
		renderScreen();
	}).observe(host);

	return {
		/** Renders the camera pose `pose` with a vertical FOV `fov`; entities as at time `t`. */
		render(cam, pose, fov, t) {
			updateMarkers(cam);
			const me = cam.entityAt('@self', t);
			placePlayerFigure(viewer, me, pose.position);
			viewer.visible = !cutscene.settings.invisible;
			for (const ref of cam.others) {
				if (!others.has(ref)) {
					const figure = playerFigure(0xd9822b, ref);
					setPlayerFigureLabel(figure, ref.startsWith('@entity:') ? `entity #${ref.slice(8)}` : ref);
					scene.add(figure);
					others.set(ref, figure);
				}
				placePlayerFigure(others.get(ref), cam.entityAt(ref, t), pose.position);
			}
			for (const [ref, figure] of others) figure.visible = cam.others.includes(ref);
			// name tags only up close, where the small screen can show them
			for (const figure of [viewer, ...others.values()]) {
				const p = figure.position;
				figure.userData.tag.visible = Math.hypot(p.x - pose.position.x, p.y + 2 - pose.position.y, p.z - pose.position.z) < 9;
			}

			ground.position.set(Math.round(pose.position.x), me.feet.y, Math.round(pose.position.z));
			for (const sprite of compass) {
				const d = sprite.userData.direction;
				sprite.position.set(pose.position.x + d.x * 60, pose.position.y, pose.position.z + d.z * 60);
			}
			const inner = Math.tan((Math.max(1, Math.min(170, fov)) * Math.PI) / 360);
			camera.aspect = size.width / size.height;
			applyCameraPose(camera, pose.position, pose.rotation, (Math.atan(WORLD_INSET * inner) * 360) / Math.PI);
			camera.updateProjectionMatrix();
			renderer.render(scene, camera);
		},
	};
}

import('../scene.js').then((three) => {
	view3d = createScreenView(three);
	renderScreen();
}).catch(() => { /* no 3D: the drawn backdrop stays */ });

function renderPreviewSettings() {
	const box = $('#preview-settings');
	box.innerHTML = '';
	const field = createField({
		key: 'viewer', type: 'vector', label: 'Player stands at', optional: true,
		help: 'Preview only, not saved in the cutscene: feet of the player who watches. Empty = where a teleport at 0 s puts them, else below the first point the camera looks at.',
	}, preview.feet, (v) => {
		preview.feet = v;
		store.set('cutscene.viewer', v);
		renderScreen();
	});
	box.append(field.element, el('p', { class: 'muted small' },
		'The game screen shows the camera in a flat world: you in blue, other players the models follow in orange, gold blocks where the camera looks. Player presets (third person, follow orbit, boom...) are placed the way the client places them and paths play in their playback mode; what the Bedrock documentation leaves open (such as the third-person distance) is noted on the screen when used. Blocks do not push the camera closer in this flat world.'));
}

// ---------------------------------------------------------------------------------------------------------------
// Playback

function setTime(t) {
	time = Math.max(0, t);
	renderScreen();
}

function setPlaying(on) {
	playing = on;
	const button = $('#btn-play');
	button.textContent = on ? '⏸ Pause' : '▶ Play';
	button.setAttribute('aria-label', on ? 'Pause (Space)' : 'Play (Space)');
	if (on) {
		if (time >= duration()) time = 0;
		last = performance.now();
		requestAnimationFrame(tick);
	}
}

let last = 0;
function tick(now) {
	if (!playing) return;
	const dt = Math.min(0.1, (now - last) / 1000);
	last = now;
	time += dt * Number($('#speed').value);
	const total = duration();
	if (time >= total + 0.75) {
		if ($('#repeat').checked) time = 0;
		else { time = total; renderScreen(); setPlaying(false); return; }
	}
	renderScreen();
	// keep the playhead visible
	const x = timeToX(time);
	if (x > ganttScroll.scrollLeft + ganttScroll.clientWidth - 30) ganttScroll.scrollLeft = x - 60;
	requestAnimationFrame(tick);
}

$('#btn-play').addEventListener('click', () => setPlaying(!playing));
$('#btn-start').addEventListener('click', () => { setTime(0); ganttScroll.scrollLeft = 0; });

// ---------------------------------------------------------------------------------------------------------------
// Output

const output = outputPanel($('#output'), [
	{
		id: 'json', label: 'JSON', lang: 'json', get: () => cutscene.toJson(), filename: () => `${cutscene.name || 'cutscene'}.json`,
		note: () => el('span', {}, 'Save as ', el('code', {}, `plugin_data/CinematicAPI/cutscenes/${cutscene.name || '<name>'}.json`),
			' (the file name is the cutscene name), then run ', el('code', {}, '/cinematic cutscene reload'), '.'),
	},
	{ id: 'php', label: 'PHP', lang: 'php', get: () => cutsceneToPhp(cutscene), note: () => 'The same cutscene built in code (Cutscene::create()).' },
	{
		id: 'commands', label: 'Commands', lang: 'command',
		get: () => {
			const name = cutscene.name || '<name>';
			return [`/cinematic cutscene reload`, `/cinematic cutscene play ${name}`, `/cinematic cutscene play ${name} @a`, `/cinematic cutscene play ${name} Steve`, `/cinematic cutscene info ${name}`, `/cinematic cutscene stop @a`, `/cinematic skip`].join('\n');
		},
		note: () => 'Players need cinematic.command.cutscene (operators by default); /cinematic skip needs cinematic.command.skip (everyone).',
	},
], { title: 'Cutscene output' });

// ---------------------------------------------------------------------------------------------------------------
// File actions

function replaceCutscene(next, message) {
	cutscene = next;
	selectedId = null;
	time = 0;
	renderAll();
	commit();
	if (message) toast(message, 'success');
}

$('#btn-new').addEventListener('click', async () => {
	if (cutscene.events.length && !(await confirmDialog('Start a new cutscene?', 'The current cutscene is replaced (you can undo it). Save it to the library first if you want to keep it.', 'New cutscene'))) return;
	replaceCutscene(new Cutscene('my_cutscene'));
});

async function importFile(file) {
	if (!file) return;
	const base = file.name.replace(/\.json$/i, '');
	try {
		const text = await file.text();
		const data = JSON.parse(text);
		if (data && data.format === 'cinematic:path') {
			toast('This is a camera path: open it in the Path Editor, or add a path event and embed it from your library.', 'error', 6000);
			return;
		}
		const next = Cutscene.fromArray(Json.array(data, 'cutscene'), base);
		// the plugin names cutscenes loaded from its data folder after the file
		if (isValidName(base) && base !== next.name) next.name = base;
		replaceCutscene(next, `Imported "${next.name}" (${next.events.length} events)`);
	} catch (e) {
		toast(`Could not import ${file.name}: ${e.message}`, 'error', 7000);
	}
}
$('#btn-import').addEventListener('click', async () => importFile(await pickFile('.json,application/json')));
onFileDrop(document.body, importFile);

function validData() {
	try {
		return cutscene.toArray();
	} catch (e) {
		toast(`Fix this first: ${e.message}`, 'error', 6000);
		return null;
	}
}

function saveToLibrary() {
	if (!isValidName(cutscene.name)) {
		toast('Give the cutscene a valid name first (letters, digits, _ - .)', 'error');
		return false;
	}
	const data = validData();
	if (!data) return false;
	library.save('cutscenes', cutscene.name, data);
	return true;
}

$('#btn-save').addEventListener('click', () => {
	if (saveToLibrary()) toast(`Saved "${cutscene.name}" to this browser's library`, 'success');
});
$('#btn-library').addEventListener('click', () => {
	libraryDialog('cutscenes', 'Saved cutscenes', (data, name) => {
		try {
			replaceCutscene(Cutscene.fromArray(data, name), `Opened "${name}"`);
		} catch (e) {
			toast(e.message, 'error');
		}
	});
});
$('#btn-export').addEventListener('click', () => {
	const data = validData();
	if (data) downloadText(`${cutscene.name || 'cutscene'}.json`, JSON.stringify(data, null, 4));
});
$('#btn-share').addEventListener('click', async () => {
	const data = validData();
	if (!data) return;
	shareDialog(await makeShareUrl('cutscene', data), 'Anyone with this link opens a copy of this cutscene in the builder. Nothing is uploaded: the cutscene is stored inside the link. Paths referenced by name are not included (embed them to share them).');
});
$('#btn-plugin').addEventListener('click', () => {
	if (!saveToLibrary()) return;
	location.href = `plugin.html?cutscene=${encodeURIComponent(cutscene.name)}`;
});
$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);
$('#btn-help').addEventListener('click', showHelp);

function showHelp() {
	const rows = [
		['Space', 'Play / pause'], ['Home', 'Back to the start'], ['← / →', 'Move the selected event by 0.05 s (Shift: 0.5 s)'],
		['Delete', 'Delete the selected event'], ['Ctrl+D', 'Duplicate the selected event'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
		['Drag', 'Move an event (Shift: 0.5 s steps, Alt: no snapping)'], ['Drag the right edge', 'Change the length of an event (Shift: 0.5 s steps, Alt: no snapping)'],
		['Alt+← / Alt+→', 'Make the selected event 0.05 s shorter / longer (Shift: 0.5 s)'], ['Double-click a track', 'Add an event there'], ['?', 'This help'],
	];
	modal('Cutscene Builder help', el('div', { class: 'stack' },
		el('p', {}, 'Events start at their time and run side by side. The cutscene ends after its last event (or at the length set in the settings); then the camera, HUD and player are restored.'),
		el('p', {}, 'The screen above the timeline simulates what the viewer sees at the playhead: the camera in a flat preview world (choose where the player stands under "Preview world"), fades, titles, chat, shakes, FOV and HUD. Paths are only known when they are in this browser\'s library (save them in the Path Editor).'),
		el('p', {}, 'An event\'s length comes from its fields, so dragging its right edge changes the field it comes from: the stay of fades and titles, the transition of camera shots (with an ease) and FOV changes, the duration of shakes and models (or the revolutions of an orbit that stops after some turns), and the speed of paths (when the path is in your library). Instant events (sounds, commands, chat, HUD...) have no edge to drag.'),
		el('table', { class: 'table' }, el('tbody', {}, rows.map(([k, v]) => el('tr', {}, el('td', {}, el('kbd', {}, k)), el('td', {}, v)))))));
}

window.addEventListener('keydown', (e) => {
	const target = e.target;
	const typing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
	const mod = e.ctrlKey || e.metaKey;
	if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
	if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
	if (typing || document.querySelector('dialog[open]')) return;
	if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); if (selectedId !== null) duplicateEvent(selectedId); return; }
	// Alt+← / Alt+→ when the selected event's block does not have the focus (the block handles its own keys)
	if (e.altKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selected() && !target.classList?.contains('gantt-event')) {
		e.preventDefault();
		resizeByKey(selected(), e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
		return;
	}
	if (mod || e.altKey) return;
	if (e.key === ' ' && !(target instanceof HTMLButtonElement)) { e.preventDefault(); setPlaying(!playing); }
	else if (e.key === 'Home') { setTime(0); ganttScroll.scrollLeft = 0; }
	else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId !== null && !target.classList?.contains('gantt-event')) deleteEvent(selectedId);
	else if (e.key === '?') showHelp();
});

// ---------------------------------------------------------------------------------------------------------------
// Start

function renderAll() {
	renderSettings();
	renderGantt();
	renderInspector();
	renderProblems();
	renderStats();
	output.refresh();
	renderScreen();
}

async function boot() {
	renderPalette();
	renderPreviewSettings();
	const shared = readHashParam('cutscene');
	const params = new URLSearchParams(location.search);
	let loaded = false;
	if (shared) {
		try {
			loadData(await decodeShare(shared), 'shared');
			history.replaceState(null, '', location.pathname);
			toast('Loaded the shared cutscene', 'success');
			loaded = true;
		} catch (e) {
			toast(`This share link is broken: ${e.message}`, 'error');
		}
	}
	if (!loaded && params.get('open')) {
		const data = library.get('cutscenes', params.get('open'));
		if (data) {
			try { loadData(data, params.get('open')); loaded = true; } catch (e) { toast(e.message, 'error'); }
		}
	}
	if (!loaded) {
		const draft = store.get('cutscene.draft');
		if (draft && Array.isArray(draft.events)) loadRaw(draft);
		else cutscene = demo();
	}
	renderAll();
	resetHistory();
	store.set('cutscene.draft', rawState());
}
boot();
