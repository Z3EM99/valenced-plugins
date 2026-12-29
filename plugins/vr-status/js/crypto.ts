/*
 * Part of VR Status, free software under the GNU General Public License,
 * version 3 or later. See the LICENSE file at the repository root.
 *
 * The two things PKCE needs and this client does not provide: a SHA-256 hash
 * and base64url. Hermes has no crypto module, so the hash is written here.
 * Checked against Node's crypto on 200 lengths and against the RFC 6234
 * vectors before it was built in.
 */

const K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
	0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
	0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
	0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
	0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
	0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
	0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
	0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
	0xc67178f2,
])

function rotr(value: number, bits: number): number {
	return (value >>> bits) | (value << (32 - bits))
}

export function sha256(bytes: Uint8Array): Uint8Array {
	const h = new Uint32Array([
		0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
		0x5be0cd19,
	])

	const length = bytes.length
	const padded = new Uint8Array(((length + 9 + 63) >> 6) << 6)
	padded.set(bytes)
	padded[length] = 0x80

	const view = new DataView(padded.buffer)
	const bits = length * 8
	view.setUint32(padded.length - 8, Math.floor(bits / 0x100000000))
	view.setUint32(padded.length - 4, bits >>> 0)

	const w = new Uint32Array(64)

	for (let offset = 0; offset < padded.length; offset += 64) {
		for (let t = 0; t < 16; t++) w[t] = view.getUint32(offset + t * 4)

		for (let t = 16; t < 64; t++) {
			const a = w[t - 15]
			const b = w[t - 2]
			const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)
			const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10)
			w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0
		}

		let a = h[0]
		let b = h[1]
		let c = h[2]
		let d = h[3]
		let e = h[4]
		let f = h[5]
		let g = h[6]
		let hh = h[7]

		for (let t = 0; t < 64; t++) {
			const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
			const ch = (e & f) ^ (~e & g)
			const t1 = (hh + s1 + ch + K[t] + w[t]) >>> 0
			const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
			const maj = (a & b) ^ (a & c) ^ (b & c)
			const t2 = (s0 + maj) >>> 0

			hh = g
			g = f
			f = e
			e = (d + t1) >>> 0
			d = c
			c = b
			b = a
			a = (t1 + t2) >>> 0
		}

		h[0] = (h[0] + a) >>> 0
		h[1] = (h[1] + b) >>> 0
		h[2] = (h[2] + c) >>> 0
		h[3] = (h[3] + d) >>> 0
		h[4] = (h[4] + e) >>> 0
		h[5] = (h[5] + f) >>> 0
		h[6] = (h[6] + g) >>> 0
		h[7] = (h[7] + hh) >>> 0
	}

	const out = new Uint8Array(32)
	const outView = new DataView(out.buffer)
	for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i])
	return out
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export function base64url(bytes: Uint8Array): string {
	let out = ''
	for (let i = 0; i < bytes.length; i += 3) {
		const b0 = bytes[i]
		const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
		const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
		out += ALPHABET[b0 >> 2]
		out += ALPHABET[((b0 & 3) << 4) | (b1 >> 4)]
		if (i + 1 < bytes.length) out += ALPHABET[((b1 & 15) << 2) | (b2 >> 6)]
		if (i + 2 < bytes.length) out += ALPHABET[b2 & 63]
	}
	return out
}

/** Random bytes. The client's own generator when it has one. */
export function randomBytes(count: number): Uint8Array {
	const out = new Uint8Array(count)
	const source = (globalThis as any).crypto
	try {
		if (source && typeof source.getRandomValues === 'function') {
			source.getRandomValues(out)
			return out
		}
	} catch {
		// Fall through to the generator below.
	}
	let seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0
	for (let i = 0; i < count; i++) {
		seed = (seed * 1664525 + 1013904223 + Math.floor(Math.random() * 0xffffffff)) >>> 0
		out[i] = (seed >>> 24) & 0xff
	}
	return out
}

/** ASCII to bytes. The verifier is base64url, so ASCII is all it ever holds. */
function ascii(text: string): Uint8Array {
	const out = new Uint8Array(text.length)
	for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff
	return out
}

/** The PKCE pair: the verifier that is kept, and the challenge that is sent. */
export function pkce(): { verifier: string; challenge: string } {
	const verifier = base64url(randomBytes(32))
	const challenge = base64url(sha256(ascii(verifier)))
	return { verifier, challenge }
}

/** A short random value for the state check. */
export function randomState(): string {
	return base64url(randomBytes(16))
}
