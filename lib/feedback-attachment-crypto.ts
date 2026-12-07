const encoder = new TextEncoder();
const ivLength = 12;

export async function encryptFeedbackAttachment(storageKey: string, bytes: Uint8Array) {
 const key = crypto.getRandomValues(new Uint8Array(32));
 const iv = crypto.getRandomValues(new Uint8Array(ivLength));
 const cipher = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
 const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(storageKey) }, cipher, Uint8Array.from(bytes));
 const ciphertext = new Uint8Array(iv.length + payload.byteLength);
 ciphertext.set(iv);
 ciphertext.set(new Uint8Array(payload), iv.length);
 return { key, ciphertext };
}

export async function decryptFeedbackAttachment(storageKey: string, key: Uint8Array<ArrayBuffer>, ciphertext: ArrayBuffer) {
 const cipher = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
 const iv = new Uint8Array(ciphertext, 0, ivLength);
 return crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(storageKey) }, cipher, ciphertext.slice(ivLength));
}
