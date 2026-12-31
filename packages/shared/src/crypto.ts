export interface PublicEcJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
}

export interface EncryptedBlobPayload {
  version: 1;
  alg: 'ECDH-P256-HKDF-AES256GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface EncryptedKeyBackup {
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable in this environment');
  }
  return c.subtle;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  let binary: string;
  if (typeof atob === 'function') {
    binary = atob(b64);
  } else {
    binary = Buffer.from(b64, 'base64').toString('binary');
  }
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function canonicalPublicJwkString(jwk: PublicEcJwk): string {
  return JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
}

export async function generateDeviceIdentityKeyPair(
  extractable = false,
): Promise<CryptoKeyPair> {
  return getSubtle().generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    extractable,
    ['deriveKey', 'deriveBits'],
  );
}

export async function exportPublicKeyJwk(publicKey: CryptoKey): Promise<PublicEcJwk> {
  const raw = await getSubtle().exportKey('jwk', publicKey);
  if (raw.kty !== 'EC' || raw.crv !== 'P-256' || !raw.x || !raw.y) {
    throw new Error('Expected ECDH P-256 public key');
  }
  return { kty: 'EC', crv: 'P-256', x: raw.x, y: raw.y };
}

export async function importPublicKeyJwk(jwk: PublicEcJwk): Promise<CryptoKey> {
  return getSubtle().importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
}

export async function computePublicKeyFingerprint(jwk: PublicEcJwk): Promise<string> {
  const encoded = new TextEncoder().encode(canonicalPublicJwkString(jwk));
  const digest = new Uint8Array(await getSubtle().digest('SHA-256', encoded));
  return Array.from(digest)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeSafetyNumber(
  jwkA: PublicEcJwk,
  jwkB: PublicEcJwk,
): Promise<string> {
  const [first, second] = [canonicalPublicJwkString(jwkA), canonicalPublicJwkString(jwkB)].sort();
  const data = new TextEncoder().encode(`relay-safety-v1|${first}|${second}`);
  const hash = new Uint8Array(await getSubtle().digest('SHA-256', data));
  const groups: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const o = (i * 2) % hash.length;
    const val = ((hash[o]! << 8) | hash[(o + 1) % hash.length]!) % 100_000;
    groups.push(String(val).padStart(5, '0'));
  }
  return groups.join(' ');
}

async function deriveAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyJwk: PublicEcJwk,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const peerKey = await importPublicKeyJwk(peerPublicKeyJwk);
  const sharedBits = await subtle.deriveBits({ name: 'ECDH', public: peerKey }, myPrivateKey, 256);
  const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: new TextEncoder().encode('relay-e2ee-msg-v1'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptE2eeMessage(params: {
  myPrivateKey: CryptoKey;
  peerPublicKeyJwk: PublicEcJwk;
  plaintext: string;
  aad: string;
}): Promise<EncryptedBlobPayload> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(32)));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const aesKey = await deriveAesKey(params.myPrivateKey, params.peerPublicKeyJwk, salt);
  const ct = await getSubtle().encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(params.aad),
    },
    aesKey,
    new TextEncoder().encode(params.plaintext),
  );
  return {
    version: 1,
    alg: 'ECDH-P256-HKDF-AES256GCM',
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(ct)),
  };
}

export async function decryptE2eeMessage(params: {
  myPrivateKey: CryptoKey;
  peerPublicKeyJwk: PublicEcJwk;
  payload: EncryptedBlobPayload;
  aad: string;
}): Promise<string> {
  const salt = fromBase64(params.payload.saltB64);
  const iv = fromBase64(params.payload.ivB64);
  const ct = fromBase64(params.payload.ciphertextB64);
  const aesKey = await deriveAesKey(params.myPrivateKey, params.peerPublicKeyJwk, salt);
  const pt = await getSubtle().decrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: new TextEncoder().encode(params.aad),
    },
    aesKey,
    ct,
  );
  return new TextDecoder().decode(pt);
}

export async function encryptE2eeBytes(bytes: Uint8Array<ArrayBuffer>): Promise<{
  encryptedBytes: Uint8Array<ArrayBuffer>;
  keyB64: string;
  ivB64: string;
}> {
  const subtle = getSubtle();
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const rawKey = new Uint8Array(await subtle.exportKey('raw', key));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return {
    encryptedBytes: ct,
    keyB64: toBase64(rawKey),
    ivB64: toBase64(iv),
  };
}

export async function decryptE2eeBytes(
  encryptedBytes: Uint8Array<ArrayBuffer>,
  keyB64: string,
  ivB64: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getSubtle();
  const key = await subtle.importKey('raw', fromBase64(keyB64), { name: 'AES-GCM' }, false, ['decrypt']);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(ivB64) }, key, encryptedBytes);
  return new Uint8Array(pt);
}

export async function exportEncryptedKeyBackup(
  privateJwk: JsonWebKey,
  passphrase: string,
): Promise<EncryptedKeyBackup> {
  const subtle = getSubtle();
  const iterations = 600_000;
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const wrappingKey = await subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrappingKey,
    new TextEncoder().encode(JSON.stringify(privateJwk)),
  );
  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(ct)),
  };
}

export async function importEncryptedKeyBackup(
  backup: EncryptedKeyBackup,
  passphrase: string,
): Promise<JsonWebKey> {
  if (!backup || typeof backup !== 'object') {
    throw new Error('Invalid encrypted backup payload');
  }
  if (
    typeof backup.saltB64 !== 'string' ||
    !backup.saltB64 ||
    typeof backup.ivB64 !== 'string' ||
    !backup.ivB64 ||
    typeof backup.ciphertextB64 !== 'string' ||
    !backup.ciphertextB64
  ) {
    throw new Error('Encrypted backup is missing required fields');
  }
  const iterations = Number(backup.iterations);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) {
    throw new Error('Encrypted backup has an unsafe PBKDF2 iteration count');
  }
  const subtle = getSubtle();
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const wrappingKey = await subtle.deriveKey(
    { name: 'PBKDF2', salt: fromBase64(backup.saltB64), iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const pt = await subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(backup.ivB64) },
    wrappingKey,
    fromBase64(backup.ciphertextB64),
  );
  return JSON.parse(new TextDecoder().decode(pt)) as JsonWebKey;
}

export async function exportEncryptedJsonBackup(
  data: unknown,
  passphrase: string,
): Promise<EncryptedKeyBackup> {
  return exportEncryptedKeyBackup(data as JsonWebKey, passphrase);
}

export async function importEncryptedJsonBackup<T = unknown>(
  backup: EncryptedKeyBackup,
  passphrase: string,
): Promise<T> {
  return (await importEncryptedKeyBackup(backup, passphrase)) as unknown as T;
}
