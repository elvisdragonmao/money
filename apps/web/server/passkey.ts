import type { Page } from "playwright-core";
import type { BankCredentials } from "./vault.ts";

// Bitwarden exports PKCS#8 key material and UUID or b64-prefixed credential IDs.
// Load only the existing, user-provided credential; never create a new bank key.
export async function installEtherfiPasskey(page: Page, passkey: NonNullable<BankCredentials["passkey"]>) {
	const origin = new URL(page.url());
	if (origin.protocol !== "https:" || !(origin.hostname === "ether.fi" || origin.hostname.endsWith(".ether.fi")) || passkey.rpId !== "ether.fi") throw new Error("Passkey 網域不符");
	const session = await page.context().newCDPSession(page);
	try {
		await session.send("WebAuthn.enable");
		const { authenticatorId } = await session.send("WebAuthn.addVirtualAuthenticator", {
			options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
		});
		const id = passkey.credentialId.startsWith("b64.") ? Buffer.from(passkey.credentialId.slice(4), "base64url") : Buffer.from(passkey.credentialId.replaceAll("-", ""), "hex");
		await session.send("WebAuthn.addCredential", { authenticatorId, credential: {
			credentialId: id.toString("base64"), isResidentCredential: passkey.discoverable, rpId: passkey.rpId,
			privateKey: Buffer.from(passkey.keyValue, "base64url").toString("base64"),
			userHandle: Buffer.from(passkey.userHandle, "base64url").toString("base64"), signCount: passkey.counter
		} });
		return async () => {
			await session.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {});
			await session.detach().catch(() => {});
		};
	} catch {
		await session.detach().catch(() => {});
		throw new Error("無法載入 ether.fi Passkey");
	}
}
