/**
 * Checks that every named import between the website's own modules exists, so a renamed or removed export is
 * caught before a browser fails on it. Page scripts need a DOM and cannot simply be imported in Node.
 *
 *   node docs/tests/imports.mjs
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative } from 'node:path';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..');

function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) return name === 'vendor' ? [] : files(full);
		return /\.(m?js)$/.test(name) ? [full] : [];
	});
}

// comments that start a line out of the way (doc blocks with examples, commented-out code); a "/*" or "//" inside a
// string must not hide the code after it
const strip = (code) => code.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');

const exportCache = new Map();
function exportsOf(file) {
	if (exportCache.has(file)) return exportCache.get(file);
	const code = strip(readFileSync(file, 'utf8'));
	const names = new Set();
	for (const m of code.matchAll(/export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
	for (const m of code.matchAll(/export\s+(?:const|let|var)\s+\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const n = part.split(':').pop().trim(); if (n) names.add(n); }
	for (const m of code.matchAll(/export\s*\{([^}]*)\}(\s*from\s*['"]([^'"]+)['"])?/g)) {
		for (const part of m[1].split(',')) {
			const n = part.trim().split(/\s+as\s+/).pop().trim();
			if (n) names.add(n);
		}
	}
	if (/export\s+default\b/.test(code)) names.add('default');
	for (const m of code.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) {
		const target = resolve(dirname(file), m[1]);
		for (const n of exportsOf(target)) names.add(n);
	}
	exportCache.set(file, names);
	return names;
}

let problems = 0;
let checked = 0;
for (const file of files(docs)) {
	const code = strip(readFileSync(file, 'utf8'));
	for (const m of code.matchAll(/import\s*(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
		const target = resolve(dirname(file), m[3]);
		let available;
		try {
			available = exportsOf(target);
		} catch {
			console.log(`✗ ${relative(docs, file)}: ${m[3]} does not exist`);
			problems++;
			continue;
		}
		const wanted = [];
		if (m[1]) wanted.push('default');
		if (m[2]) for (const part of m[2].split(',')) { const n = part.trim().split(/\s+as\s+/)[0].trim(); if (n) wanted.push(n); }
		for (const name of wanted) {
			checked++;
			if (!available.has(name)) {
				console.log(`✗ ${relative(docs, file)}: "${name}" is not exported by ${m[3]}`);
				problems++;
			}
		}
	}
}
console.log(problems ? `${problems} broken import(s)` : `${checked} imports OK`);
process.exit(problems ? 1 : 0);
