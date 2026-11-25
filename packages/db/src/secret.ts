import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Karıştırılan karakterler (0/O, 1/l/I) yok. 55 karakterlik alfabe, 20 karakter ≈ 115 bit.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Eşit dağılımlı rastgele parola (modulo sapması olmadan). Kullanıcı oluşturma/sıfırlama için. */
export function generatePassword(length = 20): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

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
