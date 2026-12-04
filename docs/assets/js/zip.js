/**
 * Minimal ZIP writer (no compression, "stored" entries) used by the plugin generator.
 * Produces a standard PKZIP archive that PocketMine-MP, unzip, Windows and macOS can open.
 *
 *   const zip = new ZipWriter();
 *   zip.add('MyPlugin/plugin.yml', 'name: MyPlugin\n...');
 *   const blob = zip.toBlob();
 */

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

/** CRC-32 (IEEE 802.3) of a byte array. */
export function crc32(bytes) {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS date/time fields used by ZIP headers. */
function dosDateTime(date) {
	const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
	const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
	return { time, day };
}

export class ZipWriter {
	constructor() {
		/** @type {{name: Uint8Array, data: Uint8Array, crc: number, offset: number}[]} */
		this.entries = [];
		this.date = new Date();
	}

	/** Adds a file. `content` is a string (UTF-8) or a Uint8Array. Directories are created implicitly. */
	add(path, content) {
		const encoder = new TextEncoder();
		const data = typeof content === 'string' ? encoder.encode(content) : content;
		this.entries.push({ path, name: encoder.encode(path.replace(/^\/+/, '')), data, crc: crc32(data), offset: 0 });
		return this;
	}

	/** Paths of the added files, in order. */
	list() {
		return this.entries.map((entry) => entry.path);
	}

	/** Builds the archive bytes. */
	toBytes() {
		const { time, day } = dosDateTime(this.date);
		const chunks = [];
		let offset = 0;
		const push = (bytes) => { chunks.push(bytes); offset += bytes.length; };

		for (const entry of this.entries) {
			entry.offset = offset;
			const header = new DataView(new ArrayBuffer(30));
			header.setUint32(0, 0x04034b50, true); // local file header signature
			header.setUint16(4, 20, true); // version needed (2.0)
			header.setUint16(6, 0x0800, true); // flags: UTF-8 file names
			header.setUint16(8, 0, true); // method: stored
			header.setUint16(10, time, true);
			header.setUint16(12, day, true);
			header.setUint32(14, entry.crc, true);
			header.setUint32(18, entry.data.length, true); // compressed size
			header.setUint32(22, entry.data.length, true); // uncompressed size
			header.setUint16(26, entry.name.length, true);
			header.setUint16(28, 0, true); // extra field length
			push(new Uint8Array(header.buffer));
			push(entry.name);
			push(entry.data);
		}

		const centralStart = offset;
		for (const entry of this.entries) {
			const header = new DataView(new ArrayBuffer(46));
			header.setUint32(0, 0x02014b50, true); // central directory signature
			header.setUint16(4, 0x0314, true); // made by: UNIX, spec 2.0
			header.setUint16(6, 20, true);
			header.setUint16(8, 0x0800, true);
			header.setUint16(10, 0, true);
			header.setUint16(12, time, true);
			header.setUint16(14, day, true);
			header.setUint32(16, entry.crc, true);
			header.setUint32(20, entry.data.length, true);
			header.setUint32(24, entry.data.length, true);
			header.setUint16(28, entry.name.length, true);
			header.setUint16(30, 0, true); // extra
			header.setUint16(32, 0, true); // comment
			header.setUint16(34, 0, true); // disk number
			header.setUint16(36, 0, true); // internal attributes
			header.setUint32(38, (0o100644 << 16) >>> 0, true); // external attributes: regular file rw-r--r--
			header.setUint32(42, entry.offset, true);
			push(new Uint8Array(header.buffer));
			push(entry.name);
		}
		const centralSize = offset - centralStart;

		const end = new DataView(new ArrayBuffer(22));
		end.setUint32(0, 0x06054b50, true); // end of central directory signature
		end.setUint16(8, this.entries.length, true);
		end.setUint16(10, this.entries.length, true);
		end.setUint32(12, centralSize, true);
		end.setUint32(16, centralStart, true);
		push(new Uint8Array(end.buffer));

		const out = new Uint8Array(offset);
		let position = 0;
		for (const chunk of chunks) {
			out.set(chunk, position);
			position += chunk.length;
		}
		return out;
	}

	toBlob() {
		return new Blob([this.toBytes()], { type: 'application/zip' });
	}
}
