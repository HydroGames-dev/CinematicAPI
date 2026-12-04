/**
 * three.js helpers shared by the 3D tools (path editor, model preview, replay viewer).
 *
 * Minecraft and three.js use the same right-handed, Y-up axes, so world coordinates map 1:1:
 * one block = one unit, +X = east, +Z = south, -Z = north.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CameraMath } from './cinematic.js';
import { cssVar } from './ui.js';

export { THREE };

/** Objects on this layer are editor helpers: visible in the editor view, hidden from the in-game camera preview. */
export const LAYER_HELPERS = 1;

/** Puts an object (and its children) on the helper layer only. */
export function helperLayer(object) {
	object.traverse((o) => { o.layers.set(LAYER_HELPERS); });
	return object;
}

function themeColor(name, fallback) {
	const value = cssVar(name);
	try { return new THREE.Color(value || fallback); } catch { return new THREE.Color(fallback); }
}

/**
 * Creates a renderer + scene + orbit camera in `container`, rendering on demand.
 * Options: {onFrame(dt), pip: {element} } — the picture-in-picture camera renders into the rectangle of `pip.element`.
 */
export function createViewport(container, options = {}) {
	const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!options.preserveDrawingBuffer });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	renderer.domElement.className = 'viewport-canvas';
	renderer.domElement.setAttribute('tabindex', '0');
	renderer.domElement.setAttribute('aria-label', options.label ?? '3D view. Drag to orbit, right-drag to pan, scroll to zoom.');
	container.prepend(renderer.domElement);

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 6000);
	camera.layers.enable(LAYER_HELPERS);
	camera.position.set(30, 30, 30);

	const controls = new OrbitControls(camera, renderer.domElement);
	controls.enableDamping = true;
	controls.dampingFactor = 0.12;
	controls.screenSpacePanning = true;

	scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
	const sun = new THREE.DirectionalLight(0xffffff, 1.6);
	sun.position.set(0.4, 1, 0.25);
	scene.add(sun);

	/** Camera used for the in-game preview (only sees layer 0). */
	const pipCamera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 6000);
	let pipEnabled = false;
	let fullCamera = null; // when set, the main view renders through this camera

	const applyTheme = () => {
		scene.background = themeColor('--viewport-bg', '#0d1017');
		viewport.invalidate();
	};

	let needsRender = true;
	let last = performance.now();
	let running = true;

	const viewport = {
		renderer, scene, camera, controls, pipCamera,
		invalidate() { needsRender = true; },
		setPip(enabled) { pipEnabled = enabled; needsRender = true; },
		/** Render the main view through another camera (e.g. "look through the path camera"). */
		setViewCamera(cam) { fullCamera = cam; needsRender = true; },
		dispose() { running = false; renderer.dispose(); },
		size: { width: 1, height: 1 },
	};

	function resize() {
		const width = Math.max(1, container.clientWidth);
		const height = Math.max(1, container.clientHeight);
		viewport.size = { width, height };
		renderer.setSize(width, height, false);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		needsRender = true;
	}
	new ResizeObserver(resize).observe(container);
	resize();

	function render() {
		const { width, height } = viewport.size;
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, width, height);
		if (fullCamera) {
			fullCamera.aspect = width / height;
			fullCamera.updateProjectionMatrix();
			renderer.render(scene, fullCamera);
		} else {
			renderer.render(scene, camera);
		}
		if (pipEnabled && options.pip?.element && !fullCamera) {
			const canvasRect = renderer.domElement.getBoundingClientRect();
			const rect = options.pip.element.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				const x = rect.left - canvasRect.left;
				const y = canvasRect.bottom - rect.bottom;
				pipCamera.aspect = rect.width / rect.height;
				pipCamera.updateProjectionMatrix();
				renderer.setScissorTest(true);
				renderer.setScissor(x, y, rect.width, rect.height);
				renderer.setViewport(x, y, rect.width, rect.height);
				renderer.render(scene, pipCamera);
				renderer.setScissorTest(false);
			}
		}
	}

	function frame(now) {
		if (!running) return;
		requestAnimationFrame(frame);
		const dt = Math.min(0.1, (now - last) / 1000);
		last = now;
		options.onFrame?.(dt);
		if (controls.update()) needsRender = true;
		if (needsRender) {
			needsRender = false;
			render();
		}
	}
	controls.addEventListener('change', () => { needsRender = true; });
	window.addEventListener('themechange', applyTheme);
	applyTheme();
	requestAnimationFrame(frame);
	return viewport;
}

// ---------------------------------------------------------------------------------------------------------------
// Ground grid, compass labels

/**
 * Block grid (1 block lines, 16-block chunk lines) of `size` blocks centred on (cx, cz) at height y,
 * with N/S/E/W labels. Returns a Group (layer 0, so the in-game preview also shows it for orientation).
 */
export function createGround({ cx = 0, cz = 0, y = 64, size = 96 } = {}) {
	const group = new THREE.Group();
	group.name = 'ground';
	const half = Math.ceil(size / 2);
	const x0 = Math.floor(cx) - half;
	const x1 = Math.floor(cx) + half;
	const z0 = Math.floor(cz) - half;
	const z1 = Math.floor(cz) + half;
	const minor = [];
	const major = [];
	for (let x = x0; x <= x1; x++) (x % 16 === 0 ? major : minor).push(x, y, z0, x, y, z1);
	for (let z = z0; z <= z1; z++) (z % 16 === 0 ? major : minor).push(x0, y, z, x1, y, z);
	const minorColor = themeColor('--grid-minor', '#2a3140');
	const majorColor = themeColor('--grid-major', '#3d4a63');
	const lines = (data, color, opacity) => {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
		return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
	};
	group.add(lines(minor, minorColor, 0.55));
	group.add(lines(major, majorColor, 0.95));

	// ground plane with a chunk (16x16) checkerboard: from a camera close to the ground (the in-game preview)
	// the thin grid lines fade out, the checkerboard still shows the ground, the distance and the direction
	const groundColor = themeColor('--ground', '#121722');
	const checker = document.createElement('canvas');
	checker.width = 2;
	checker.height = 2;
	const checkerContext = checker.getContext('2d');
	checkerContext.fillStyle = `#${groundColor.getHexString()}`;
	checkerContext.fillRect(0, 0, 2, 2);
	checkerContext.fillStyle = `#${groundColor.clone().lerp(majorColor, 0.35).getHexString()}`;
	checkerContext.fillRect(0, 0, 1, 1);
	checkerContext.fillRect(1, 1, 1, 1);
	const texture = new THREE.CanvasTexture(checker);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.magFilter = THREE.NearestFilter;
	texture.wrapS = THREE.RepeatWrapping;
	texture.wrapT = THREE.RepeatWrapping;
	// one texel per chunk, aligned to world chunk borders (u runs east from x0, v runs north from z1)
	texture.repeat.set((x1 - x0) / 32, (z1 - z0) / 32);
	texture.offset.set(x0 / 32, -z1 / 32);
	const plane = new THREE.Mesh(
		new THREE.PlaneGeometry(x1 - x0, z1 - z0),
		new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
	);
	plane.rotation.x = -Math.PI / 2;
	plane.position.set((x0 + x1) / 2, y - 0.01, (z0 + z1) / 2);
	plane.userData.dispose = () => { texture.dispose(); plane.material.dispose(); };
	group.add(plane);

	// axis lines through the centre: X red (east), Z blue (south)
	const axes = new THREE.BufferGeometry();
	const mx = Math.floor(cx);
	const mz = Math.floor(cz);
	axes.setAttribute('position', new THREE.Float32BufferAttribute([x0, y + 0.01, mz, x1, y + 0.01, mz, mx, y + 0.01, z0, mx, y + 0.01, z1], 3));
	axes.setAttribute('color', new THREE.Float32BufferAttribute([0.85, 0.3, 0.3, 0.85, 0.3, 0.3, 0.3, 0.5, 0.95, 0.3, 0.5, 0.95], 3));
	group.add(new THREE.LineSegments(axes, new THREE.LineBasicMaterial({ vertexColors: true })));

	const label = (text, x, z, color) => {
		const sprite = textSprite(text, { color, size: Math.max(2.5, size / 26), background: null, bold: true });
		sprite.position.set(x, y + 0.5, z);
		group.add(sprite);
	};
	const pad = 3;
	label('N', mx, z0 - pad, '#ff6b6b');
	label('S', mx, z1 + pad, '#9fb3d1');
	label('E', x1 + pad, mz, '#9fb3d1');
	label('W', x0 - pad, mz, '#9fb3d1');
	group.userData.bounds = { x0, x1, z0, z1, y };
	return group;
}

// ---------------------------------------------------------------------------------------------------------------
// Sprites, markers

/** Billboard text label (canvas texture). `size` = world height of the text. */
export function textSprite(text, { color = '#ffffff', background = 'rgba(10,14,22,0.75)', size = 0.6, bold = false, padding = 10 } = {}) {
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	const font = `${bold ? '700 ' : '600 '}48px system-ui, -apple-system, "Segoe UI", sans-serif`;
	ctx.font = font;
	const width = Math.ceil(ctx.measureText(text).width) + padding * 2;
	canvas.width = width;
	canvas.height = 64;
	ctx.font = font;
	if (background) {
		ctx.fillStyle = background;
		const r = 14;
		ctx.beginPath();
		ctx.roundRect(0, 0, width, 64, r);
		ctx.fill();
	}
	ctx.fillStyle = color;
	ctx.textBaseline = 'middle';
	ctx.fillText(text, padding, 34);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	texture.minFilter = THREE.LinearFilter;
	const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
	sprite.renderOrder = 10;
	sprite.scale.set((size * width) / 64, size, 1);
	sprite.userData.dispose = () => { texture.dispose(); sprite.material.dispose(); };
	return sprite;
}

/**
 * Wireframe camera frustum pointing along local +Z (use orient() to aim it). `fov` vertical degrees, 16:9.
 */
export function cameraFrustum(color = 0xffffff, length = 1.6, fov = 70) {
	const h = Math.tan((fov * Math.PI) / 360) * length;
	const w = h * (16 / 9);
	const corners = [[-w, h], [w, h], [w, -h], [-w, -h]].map(([x, y]) => [x, y, length]);
	const data = [];
	for (const c of corners) data.push(0, 0, 0, ...c);
	for (let i = 0; i < 4; i++) data.push(...corners[i], ...corners[(i + 1) % 4]);
	// "up" notch
	data.push(-w * 0.35, h, length, 0, h * 1.45, length, 0, h * 1.45, length, w * 0.35, h, length);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
	const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }));
	return lines;
}

/** Aims an Object3D (whose forward axis is +Z) along a Minecraft yaw/pitch. */
export function orient(object, yaw, pitch) {
	const d = CameraMath.direction(yaw, Math.max(-89.95, Math.min(89.95, pitch)));
	object.lookAt(object.position.x + d.x, object.position.y + d.y, object.position.z + d.z);
}

/** Places a PerspectiveCamera at a Minecraft pose. */
export function applyCameraPose(cam, position, rotation, fov = null) {
	cam.position.set(position.x, position.y, position.z);
	const d = CameraMath.direction(rotation.yaw, Math.max(-89.95, Math.min(89.95, rotation.pitch)));
	cam.up.set(0, 1, 0);
	cam.lookAt(position.x + d.x, position.y + d.y, position.z + d.z);
	if (fov !== null && fov !== undefined && cam.fov !== fov) {
		cam.fov = fov;
		cam.updateProjectionMatrix();
	}
}

/** Polyline through points ({x,y,z}); call update(points) to change it. */
export function polyline(points, material) {
	const geometry = new THREE.BufferGeometry();
	const line = new THREE.Line(geometry, material);
	line.userData.update = (pts) => {
		const data = new Float32Array(Math.max(pts.length, 1) * 3);
		pts.forEach((p, i) => { data[i * 3] = p.x; data[i * 3 + 1] = p.y; data[i * 3 + 2] = p.z; });
		geometry.setAttribute('position', new THREE.BufferAttribute(data, 3));
		geometry.setDrawRange(0, pts.length);
		geometry.computeBoundingSphere();
		if (material.isLineDashedMaterial) line.computeLineDistances();
	};
	line.userData.update(points);
	line.frustumCulled = false;
	return line;
}

/** Simple box from block corner `min` with `size` {x,y,z}. */
export function blockBox(min, size, color, opacity = 0.35) {
	const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
	const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, transparent: opacity < 1, opacity, roughness: 0.9 }));
	mesh.position.set(min.x + size.x / 2, min.y + size.y / 2, min.z + size.z / 2);
	const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity + 0.45) }));
	mesh.add(edges);
	return mesh;
}

/** Normalised device coordinates of a pointer event on a canvas. */
export function pointerNdc(event, canvas) {
	const rect = canvas.getBoundingClientRect();
	return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
}

/** Where a pointer ray hits the horizontal plane at height y (or null). */
export function intersectPlaneY(event, canvas, camera, y) {
	const raycaster = new THREE.Raycaster();
	raycaster.setFromCamera(pointerNdc(event, canvas), camera);
	const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
	const hit = new THREE.Vector3();
	return raycaster.ray.intersectPlane(plane, hit) ? hit : null;
}

/** Frames a bounding box with the orbit camera. */
export function frameBox(viewport, min, max) {
	const center = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
	const radius = Math.max(6, Math.hypot(max.x - min.x, max.y - min.y, max.z - min.z) / 2);
	// fit the bounding sphere in the narrower of the vertical and horizontal field of view
	const vertical = (viewport.camera.fov * Math.PI) / 180;
	const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * viewport.camera.aspect);
	const distance = (radius / Math.sin(Math.min(vertical, horizontal) / 2)) * 1.05;
	const direction = new THREE.Vector3(0.6, 0.55, 0.75).normalize();
	viewport.controls.target.copy(center);
	viewport.camera.position.copy(center).addScaledVector(direction, distance);
	viewport.camera.far = Math.max(2000, distance * 8);
	viewport.camera.updateProjectionMatrix();
	viewport.controls.update();
	viewport.invalidate();
}

/** Stable colour for an index (actors, markers...). */
export function paletteColor(index) {
	const colors = ['#4fc3f7', '#ffb74d', '#81c784', '#f06292', '#ba68c8', '#fff176', '#4db6ac', '#ff8a65', '#9575cd', '#aed581'];
	return colors[((index % colors.length) + colors.length) % colors.length];
}

// ---------------------------------------------------------------------------------------------------------------
// Player figure (model builder, cutscene builder)

/**
 * Blocky player figure standing at its local origin (feet), facing +Z (yaw 0), with a head that pitches and a name
 * tag. Place it with placePlayerFigure(). `eyeHeight` is where the eyes are (1.62 for players).
 */
export function playerFigure(shirt, label, eyeHeight = 1.62) {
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
	head.position.set(0, eyeHeight - 0.15, 0);
	const skull = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), material(0xc99a74));
	skull.position.set(0, 0.15, 0);
	const hair = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.52), material(0x3b2a1e));
	hair.position.set(0, 0.36, -0.01);
	const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.02), material(0x1d2a5a));
	eyes.position.set(0, 0.16, 0.255);
	head.add(skull, hair, eyes);
	group.add(head);
	group.userData = { head, tag: null, eyeHeight };
	setPlayerFigureLabel(group, label);
	return group;
}

/** Replaces the name tag of a player figure. */
export function setPlayerFigureLabel(figure, label) {
	const old = figure.userData.tag;
	if (old) {
		figure.remove(old);
		old.userData.dispose?.();
	}
	const tag = textSprite(label, { size: 0.32 });
	tag.position.set(0, 2.35, 0);
	tag.layers.mask = old ? old.layers.mask : tag.layers.mask;
	figure.add(tag);
	figure.userData.tag = tag;
}

/**
 * Puts a player figure at a pose {feet, yaw, pitch}. When the camera at `cameraPosition` is inside the figure's
 * head (first person, POV), the figure is moved to the helper layer so the in-game view does not see it from inside.
 */
export function placePlayerFigure(figure, s, cameraPosition = null) {
	figure.position.set(s.feet.x, s.feet.y, s.feet.z);
	figure.rotation.y = (-s.yaw * Math.PI) / 180;
	figure.userData.head.rotation.x = (Math.max(-89, Math.min(89, s.pitch)) * Math.PI) / 180;
	const eyes = new THREE.Vector3(s.feet.x, s.feet.y + figure.userData.eyeHeight, s.feet.z);
	const inside = cameraPosition !== null && eyes.distanceTo(new THREE.Vector3(cameraPosition.x, cameraPosition.y, cameraPosition.z)) < 0.9;
	if (figure.userData.inside !== inside) {
		figure.userData.inside = inside;
		figure.traverse((o) => { o.layers.set(inside ? LAYER_HELPERS : 0); });
	}
}
