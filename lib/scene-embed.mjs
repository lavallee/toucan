// Zero-dependency round-trip scene embedding for exported PNG and SVG files.
// PNG: standard `tEXt` chunk (`toucanScene\0<json>`) with IEEE 802.3 CRC32 before IEND.
// SVG: `<metadata data-toucan-scene="1">...</metadata>` inside the root `<svg>` element.

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const SCENE_KEYWORD = 'toucanScene'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
	let c = n
	for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
	CRC_TABLE[n] = c >>> 0
}

/** Compute IEEE 802.3 CRC32 over a byte buffer. */
export function crc32(bytes) {
	let c = 0xffffffff
	for (let i = 0; i < bytes.length; i++) {
		c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
	}
	return (c ^ 0xffffffff) >>> 0
}

function toBytes(input) {
	if (input instanceof Uint8Array) return input
	if (input instanceof ArrayBuffer) return new Uint8Array(input)
	throw new TypeError('Expected a Uint8Array or ArrayBuffer')
}

function concatBytes(parts) {
	let total = 0
	for (const part of parts) total += part.length
	const out = new Uint8Array(total)
	let offset = 0
	for (const part of parts) {
		out.set(part, offset)
		offset += part.length
	}
	return out
}

function isPng(bytes) {
	if (bytes.length < 8) return false
	for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) return false
	return true
}

function readUint32BE(bytes, offset) {
	return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
}

function writeUint32BE(bytes, offset, value) {
	bytes[offset] = (value >>> 24) & 0xff
	bytes[offset + 1] = (value >>> 16) & 0xff
	bytes[offset + 2] = (value >>> 8) & 0xff
	bytes[offset + 3] = value & 0xff
}

function makeTextChunk(keyword, payload) {
	const kw = encoder.encode(keyword)
	const body = encoder.encode(payload)
	const dataLen = kw.length + 1 + body.length
	const chunk = new Uint8Array(12 + dataLen)
	writeUint32BE(chunk, 0, dataLen)
	chunk[4] = 0x74 // 't'
	chunk[5] = 0x45 // 'E'
	chunk[6] = 0x58 // 'X'
	chunk[7] = 0x74 // 't'
	chunk.set(kw, 8)
	chunk[8 + kw.length] = 0
	chunk.set(body, 9 + kw.length)
	const crc = crc32(chunk.subarray(4, 8 + dataLen))
	writeUint32BE(chunk, 8 + dataLen, crc)
	return chunk
}

function textChunkKeyword(data) {
	const nul = data.indexOf(0)
	if (nul < 1) return null
	return decoder.decode(data.subarray(0, nul))
}

/**
 * Embed a Toucan scene/graph JSON object into a PNG buffer as a `tEXt` chunk (`toucanScene`).
 * Replaces any existing `toucanScene` chunk so repeated calls are idempotent.
 */
export function embedSceneInPng(pngInput, scene) {
	if (scene === undefined) throw new TypeError('scene must be JSON-serializable')
	const bytes = toBytes(pngInput)
	if (!isPng(bytes)) throw new Error('Not a valid PNG buffer')
	const payload = JSON.stringify(scene)
	const textChunk = makeTextChunk(SCENE_KEYWORD, payload)

	const parts = [bytes.subarray(0, 8)]
	let offset = 8
	let sawIend = false

	while (offset + 12 <= bytes.length) {
		const length = readUint32BE(bytes, offset)
		const total = 12 + length
		if (offset + total > bytes.length) throw new Error('Truncated PNG chunk')
		const type = decoder.decode(bytes.subarray(offset + 4, offset + 8))
		const data = bytes.subarray(offset + 8, offset + 8 + length)

		if (type === 'tEXt' && textChunkKeyword(data) === SCENE_KEYWORD) {
			offset += total
			continue
		}
		if (type === 'IEND') {
			parts.push(textChunk)
			parts.push(bytes.subarray(offset, offset + total))
			sawIend = true
			offset += total
			break
		}
		parts.push(bytes.subarray(offset, offset + total))
		offset += total
	}

	if (!sawIend) throw new Error('PNG is missing IEND chunk')
	return concatBytes(parts)
}

/**
 * Extract an embedded `toucanScene` JSON object from a PNG buffer, or return `null` if absent.
 */
export function extractSceneFromPng(pngInput) {
	const bytes = toBytes(pngInput)
	if (!isPng(bytes)) return null

	let offset = 8
	while (offset + 12 <= bytes.length) {
		const length = readUint32BE(bytes, offset)
		const total = 12 + length
		if (offset + total > bytes.length) return null
		const type = decoder.decode(bytes.subarray(offset + 4, offset + 8))
		const data = bytes.subarray(offset + 8, offset + 8 + length)

		if (type === 'tEXt') {
			const nul = data.indexOf(0)
			if (nul > 0 && decoder.decode(data.subarray(0, nul)) === SCENE_KEYWORD) {
				const expected = readUint32BE(bytes, offset + 8 + length)
				const actual = crc32(bytes.subarray(offset + 4, offset + 8 + length))
				if (expected !== actual) throw new Error('Corrupt toucanScene PNG chunk (CRC mismatch)')
				const json = decoder.decode(data.subarray(nul + 1))
				return JSON.parse(json)
			}
		}
		if (type === 'IEND') break
		offset += total
	}
	return null
}

function escapeXml(str) {
	return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function unescapeXml(str) {
	return str
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&')
}

const SVG_METADATA_RE = /<metadata\b[^>]*\bdata-toucan-scene\b[^>]*>([\s\S]*?)<\/metadata>/i
const SVG_METADATA_STRIP_RE = /\s*<metadata\b[^>]*\bdata-toucan-scene\b[^>]*>[\s\S]*?<\/metadata>/gi

/**
 * Embed a Toucan scene/graph JSON object into an SVG string inside `<metadata data-toucan-scene="1">`.
 * Replaces any existing `data-toucan-scene` metadata element so repeated calls are idempotent.
 */
export function embedSceneInSvg(svgString, scene) {
	if (typeof svgString !== 'string') throw new TypeError('Expected an SVG string')
	if (scene === undefined) throw new TypeError('scene must be JSON-serializable')
	const cleaned = svgString.replace(SVG_METADATA_STRIP_RE, '')
	const closeIdx = cleaned.search(/<\/svg\s*>/i)
	if (closeIdx === -1) throw new Error('Not a valid SVG document (missing </svg>)')
	const payload = escapeXml(JSON.stringify(scene))
	const tag = `<metadata data-toucan-scene="1">${payload}</metadata>`
	return `${cleaned.slice(0, closeIdx)}${tag}${cleaned.slice(closeIdx)}`
}

/**
 * Extract an embedded `toucanScene` JSON object from an SVG string, or return `null` if absent.
 */
export function extractSceneFromSvg(svgString) {
	if (typeof svgString !== 'string') return null
	const match = svgString.match(SVG_METADATA_RE)
	if (!match) return null
	return JSON.parse(unescapeXml(match[1]))
}
