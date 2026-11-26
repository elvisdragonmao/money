import { createHmac } from "node:crypto";
import { setTimeout } from "node:timers/promises";

function configuration(uri: string) {
	try {
		const url = new URL(uri);
		if (url.protocol !== "otpauth:" || url.hostname !== "totp" || url.username || url.password || !url.pathname.slice(1)) throw new Error();
		for (const field of ["secret", "algorithm", "digits", "period"]) if (url.searchParams.getAll(field).length > 1) throw new Error();
		const base32 = (url.searchParams.get("secret") ?? "").replace(/=+$/, "").toUpperCase();
		if (!/^[A-Z2-7]{16,1024}$/.test(base32)) throw new Error();
		const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
		let value = 0, bits = 0;
		const bytes: number[] = [];
		for (const character of base32) {
			value = (value << 5) | alphabet.indexOf(character); bits += 5;
			if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); value &= (1 << bits) - 1; }
		}
		if (value !== 0) throw new Error();
		const algorithm = (url.searchParams.get("algorithm") ?? "SHA1").toLowerCase();
		const digits = Number(url.searchParams.get("digits") ?? "6");
		const period = Number(url.searchParams.get("period") ?? "30");
		if (!["sha1", "sha256", "sha512"].includes(algorithm) || ![6, 8].includes(digits) || !Number.isInteger(period) || period < 15 || period > 120) throw new Error();
		return { key: Buffer.from(bytes), algorithm, digits, period };
	} catch { throw new Error("OTPauth 格式無效"); }
}
export function validOtpauth(uri: string) {
	try { const config = configuration(uri); config.key.fill(0); return true; } catch { return false; }
}
export function generateTotp(uri: string, now = Date.now()) {
	if (!Number.isSafeInteger(now) || now < 0) throw new Error("OTP 時間無效");
	const { key, algorithm, digits, period } = configuration(uri);
	const counter = Math.floor(now / (period * 1000));
	try {
		const message = Buffer.alloc(8); message.writeBigUInt64BE(BigInt(counter));
		const digest = createHmac(algorithm, key).update(message).digest();
		const offset = digest[digest.length - 1] & 15;
		const value = digest.readUInt32BE(offset) & 0x7fffffff;
		return { code: String(value % (10 ** digits)).padStart(digits, "0"), validUntil: (counter + 1) * period * 1000 };
	} finally { key.fill(0); }
}
export async function freshTotp(uri: string, signal?: AbortSignal) {
	let result = generateTotp(uri);
	const remaining = result.validUntil - Date.now();
	if (remaining < 5000) { await setTimeout(remaining + 100, undefined, { signal }); result = generateTotp(uri); }
	return result.code;
}
