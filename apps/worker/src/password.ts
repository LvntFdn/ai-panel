import { randomBytes } from "node:crypto";

// Karıştırılan karakterler (0/O, 1/l/I) yok. 55 karakterlik alfabe, 20 karakter ≈ 115 bit.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Eşit dağılımlı rastgele parola (modulo sapması olmadan). */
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
