/**
 * Minimal Phar writer used by the plugin generator. PocketMine-MP 5 loads plugins from .phar files
 * (PharPluginLoader), so the generated plugin can be dropped straight into the plugins folder.
 *
 * Format (https://www.php.net/manual/en/phar.fileformat.php): stub ending in __HALT_COMPILER(); ?>\r\n,
 * manifest, uncompressed file contents, then a SHA-256 signature (PHP requires one by default, phar.require_hash).
 *
 *   const phar = new PharWriter();
 *   phar.add('plugin.yml', 'name: MyPlugin\n...');
 *   const bytes = phar.toBytes();
 */
import { crc32 } from './zip.js';

const K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x, n) => (x >>> n) | (x << (32 - n));

/** SHA-256 of a byte array (synchronous, so it also works outside secure contexts). */
export function sha256(bytes) {
	const length = bytes.length;
	const padded = new Uint8Array((((length + 9) + 63) >> 6) << 6);
	padded.set(bytes);
	padded[length] = 0x80;
	const view = new DataView(padded.buffer);
	view.setUint32(padded.length - 8, Math.floor(length / 0x20000000)); // high bits of length * 8
	view.setUint32(padded.length - 4, (length * 8) >>> 0);
	const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
	const W = new Uint32Array(64);
	for (let offset = 0; offset < padded.length; offset += 64) {
		for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
			const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
			W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
		}
		let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
		for (let i = 0; i < 64; i++) {
			const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
			const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
			h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
		}
		H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
	}
	const out = new Uint8Array(32);
	const outView = new DataView(out.buffer);
	H.forEach((word, i) => outView.setUint32(i * 4, word));
	return out;
}

const PHAR_API_VERSION = 0x1110;
const PHAR_HDR_SIGNATURE = 0x00010000;
const PHAR_SIG_SHA256 = 0x0003;
const PERMISSIONS_0644 = 0o644;

export class PharWriter {
	constructor({ stub = '<?php __HALT_COMPILER(); ?>\r\n', alias = '' } = {}) {
		this.stub = stub;
		this.alias = alias;
		/** @type {{path: string, name: Uint8Array, data: Uint8Array}[]} */
		this.entries = [];
		this.timestamp = Math.floor(Date.now() / 1000);
	}

	/** Adds a file. `content` is a string (UTF-8) or a Uint8Array. */
	add(path, content) {
		const encoder = new TextEncoder();
		const clean = path.replace(/^\/+/, '');
		this.entries.push({ path: clean, name: encoder.encode(clean), data: typeof content === 'string' ? encoder.encode(content) : content });
		return this;
	}

	list() {
		return this.entries.map((entry) => entry.path);
	}

	toBytes() {
		const encoder = new TextEncoder();
		const stub = encoder.encode(this.stub);
		const alias = encoder.encode(this.alias);

		// manifest after its own length field: count, api, flags, alias, metadata, entries
		let manifestLength = 4 + 2 + 4 + 4 + alias.length + 4;
		for (const entry of this.entries) manifestLength += 4 + entry.name.length + 24;
		const manifest = new Uint8Array(4 + manifestLength);
		const view = new DataView(manifest.buffer);
		let p = 0;
		const u32 = (value) => { view.setUint32(p, value >>> 0, true); p += 4; };
		const bytes = (data) => { manifest.set(data, p); p += data.length; };
		u32(manifestLength);
		u32(this.entries.length);
		manifest[p++] = (PHAR_API_VERSION >> 8) & 0xff; // big-endian, low nibble unused
		manifest[p++] = PHAR_API_VERSION & 0xf0;
		u32(PHAR_HDR_SIGNATURE);
		u32(alias.length);
		bytes(alias);
		u32(0); // no global metadata
		for (const entry of this.entries) {
			u32(entry.name.length);
			bytes(entry.name);
			u32(entry.data.length); // uncompressed size
			u32(this.timestamp);
			u32(entry.data.length); // stored size (no compression)
			u32(crc32(entry.data));
			u32(PERMISSIONS_0644);
			u32(0); // no file metadata
		}

		const bodyLength = stub.length + manifest.length + this.entries.reduce((sum, entry) => sum + entry.data.length, 0);
		const out = new Uint8Array(bodyLength + 32 + 8);
		let o = 0;
		out.set(stub, o); o += stub.length;
		out.set(manifest, o); o += manifest.length;
		for (const entry of this.entries) { out.set(entry.data, o); o += entry.data.length; }
		out.set(sha256(out.subarray(0, bodyLength)), o); o += 32;
		const tail = new DataView(out.buffer, o, 8);
		tail.setUint32(0, PHAR_SIG_SHA256, true);
		out.set(encoder.encode('GBMB'), o + 4);
		return out;
	}

	toBlob() {
		return new Blob([this.toBytes()], { type: 'application/octet-stream' });
	}
}
