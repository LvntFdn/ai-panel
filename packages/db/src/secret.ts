import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * IMAP parolaları için AES-256-GCM. Biçim: base64(iv[12] | tag[16] | ciphertext).
 * Anahtar MAILBOX_ENCRYPTION_KEY (32 bayt, base64) — sadece ortam değişkeninde durur.
 */

function key(keyB64 = process.env.MAILBOX_ENCRYPTION_KEY): Buffer {
  if (!keyB64) throw new Error("MAILBOX_ENCRYPTION_KEY tanımlı değil");
  const k = Buffer.from(keyB64, "base64");
  if (k.length !== 32) throw new Error("MAILBOX_ENCRYPTION_KEY 32 bayt (base64) olmalı");
  return k;
}

export function encryptSecret(plain: string, keyB64?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

export function decryptSecret(enc: string, keyB64?: string): string {
  const buf = Buffer.from(enc, "base64");
  if (buf.length < 29) throw new Error("Şifreli değer bozuk");
  const decipher = createDecipheriv("aes-256-gcm", key(keyB64), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}
