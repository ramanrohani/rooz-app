import { timingSafeEqual } from 'node:crypto';

const encoder = new TextEncoder();
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeTotpSeed(seed: string) {
 if (!/^[A-Z2-7]{32}$/.test(seed)) throw new RangeError('Expected a 32-character Base32 key');
 const result = new Uint8Array(20);
 let bits = 0, value = 0, index = 0;
 for (const character of seed) {
  value = (value << 5) | alphabet.indexOf(character);
  bits += 5;
  if (bits >= 8) {
   bits -= 8;
   result[index++] = (value >>> bits) & 255;
  }
 }
 return result;
}

export async function totp(secret: Uint8Array<ArrayBuffer>, step: number, digits = 6) {
 const key = await crypto.subtle.importKey('raw', secret, {name:'HMAC', hash:'SHA-1'}, false, ['sign']);
 const counter = new DataView(new ArrayBuffer(8));
 counter.setBigUint64(0, BigInt(step));
 const signature = new DataView(await crypto.subtle.sign('HMAC', key, counter));
 const offset = signature.getUint8(signature.byteLength - 1) & 15;
 return ((signature.getUint32(offset) & 0x7fffffff) % 10 ** digits).toString().padStart(digits, '0');
}

async function encryptionKey(hex: string) {
 if (!/^[a-f0-9]{64}$/.test(hex)) throw Error('ADMIN_KEY_INVALID');
 return crypto.subtle.importKey('raw', Uint8Array.from(Buffer.from(hex,'hex')), 'AES-GCM', false, ['encrypt','decrypt']);
}

export async function sealTotp(secret: Uint8Array<ArrayBuffer>, hex: string, id: string) {
 const iv = crypto.getRandomValues(new Uint8Array(12));
 const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(id)}, await encryptionKey(hex), secret);
 return Buffer.concat([iv, new Uint8Array(encrypted)]).toString('base64url');
}

export async function matchTotp(envelope: string, hex: string, id: string, otp: string, now: number) {
 const bytes = Uint8Array.from(Buffer.from(envelope,'base64url'));
 const secret = new Uint8Array(await crypto.subtle.decrypt(
  {name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encoder.encode(id)}, await encryptionKey(hex), bytes.subarray(12),
 ));
 const step = Math.floor(now / 30000);
 const candidates = [step,step-1,step+1];
 const values = await Promise.all(candidates.map(candidate=>totp(secret,candidate)));
 return candidates.find((_,index)=>timingSafeEqual(encoder.encode(values[index]),encoder.encode(otp))) ?? -1;
}
