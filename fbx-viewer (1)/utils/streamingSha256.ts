/**
 * SHA-256 over bytes that arrive in pieces, so a download can be checked as it streams without
 * holding the whole file in one buffer. (WebCrypto can only digest a complete buffer.)
 */

const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class StreamingSha256 {
    private readonly state = new Uint32Array([
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    private readonly block = new Uint8Array(64);
    private readonly words = new Uint32Array(64);
    private filled = 0;
    private length = 0;
    private finished = false;

    update(bytes: Uint8Array): this {
        if (this.finished) throw new Error('This SHA-256 has already been finished');
        let offset = 0;
        this.length += bytes.length;
        if (this.filled > 0) {
            const take = Math.min(64 - this.filled, bytes.length);
            this.block.set(bytes.subarray(0, take), this.filled);
            this.filled += take;
            offset = take;
            if (this.filled < 64) return this;
            this.compress(this.block, 0);
            this.filled = 0;
        }
        while (offset + 64 <= bytes.length) {
            this.compress(bytes, offset);
            offset += 64;
        }
        if (offset < bytes.length) {
            this.block.set(bytes.subarray(offset), 0);
            this.filled = bytes.length - offset;
        }
        return this;
    }

    /** The digest as lowercase hex; nothing may be added after. */
    hex(): string {
        if (!this.finished) {
            const bits = this.length * 8;
            const padding = new Uint8Array(((this.filled < 56 ? 56 : 120) - this.filled) + 8);
            padding[0] = 0x80;
            const view = new DataView(padding.buffer);
            // The bit length as a 64-bit big-endian number; past 2^32 bits it needs the high word.
            view.setUint32(padding.length - 8, Math.floor(bits / 0x100000000));
            view.setUint32(padding.length - 4, bits >>> 0);
            this.length -= padding.length;
            this.update(padding);
            this.finished = true;
        }
        return Array.from(this.state, (word) => word.toString(16).padStart(8, '0')).join('');
    }

    private compress(bytes: Uint8Array, offset: number): void {
        const w = this.words;
        for (let index = 0; index < 16; index += 1) {
            const at = offset + index * 4;
            w[index] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
        }
        for (let index = 16; index < 64; index += 1) {
            const a = w[index - 15];
            const b = w[index - 2];
            const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
            const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
            w[index] = (w[index - 16] + s0 + w[index - 7] + s1) | 0;
        }
        const h = this.state;
        let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
        for (let index = 0; index < 64; index += 1) {
            const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const choose = (e & f) ^ (~e & g);
            const t1 = (k + s1 + choose + K[index] + w[index]) | 0;
            const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const majority = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (s0 + majority) | 0;
            k = g; g = f; f = e; e = (d + t1) | 0;
            d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
        h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
    }
}
