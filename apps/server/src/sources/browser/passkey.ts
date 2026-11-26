import type { Page } from "playwright-core";
import type { BankCredentials } from "../../storage/vault.ts";

// Bitwarden exports PKCS#8 key material and UUID or b64-prefixed credential IDs.
// Load only the existing, user-provided credential; never create a new bank key.
export async function installEtherfiPasskey(page: Page, passkey: NonNullable<BankCredentials["passkey"]>) {
	if (passkey.rpId !== "ether.fi") throw new Error("Passkey 網域不符");
	return installSavedPasskey(page, passkey);
}

export async function installSavedPasskey(page: Page, passkey: NonNullable<BankCredentials["passkey"]>, onCounter?: (counter: number) => void) {
	const origin = new URL(page.url());
	if (!["ether.fi", "www.paypal.com"].includes(passkey.rpId) || (page.url() !== "about:blank" && (origin.protocol !== "https:" || !(origin.hostname === passkey.rpId || origin.hostname.endsWith("." + passkey.rpId))))) throw new Error("Passkey 網域不符");
	const session = await page.context().newCDPSession(page);
	let stage = "enable";
	try {
		await session.send("WebAuthn.enable");
		stage = "authenticator";
		const { authenticatorId } = await session.send("WebAuthn.addVirtualAuthenticator", {
			options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
		});
		const handle = Buffer.from(passkey.userHandle, "base64url");
		// Chrome limits resident user handles to 64 bytes. A known credential ID
		// can authenticate without a user handle; never truncate the exported value.
		const resident = passkey.discoverable && handle.length <= 64;
		const id = passkey.credentialId.startsWith("b64.") ? Buffer.from(passkey.credentialId.slice(4), "base64url") : Buffer.from(passkey.credentialId.replaceAll("-", ""), "hex");
		let counterError = false;
		session.on("WebAuthn.credentialAsserted", event => {
			if (event.credential.credentialId !== id.toString("base64")) return;
			try { onCounter?.(event.credential.signCount); } catch { counterError = true; }
		});
		stage = "credential";
		await session.send("WebAuthn.addCredential", { authenticatorId, credential: {
			credentialId: id.toString("base64"), isResidentCredential: resident, rpId: passkey.rpId,
			privateKey: Buffer.from(passkey.keyValue, "base64url").toString("base64"),
			...(resident ? { userHandle: handle.toString("base64") } : {}), signCount: passkey.counter
		} });
		return async () => {
			await session.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {});
			await session.detach().catch(() => {});
			if (counterError) throw new Error("Passkey 驗證計數未能加密保存");
		};
	} catch (error) {
		await session.detach().catch(() => {});
		const reason = error instanceof Error ? error.message.match(/Invalid parameters|Invalid [a-z ]+|not supported|Target closed|Session closed|private key|credential|authenticator|user handle/gi)?.join(" · ") : undefined;
		throw new Error(`無法載入已儲存的 Passkey（${stage}${reason ? " · " + reason : ""}）`);
	}
}
