import AsyncStorage from '@react-native-async-storage/async-storage';
import nacl from 'tweetnacl';

const KEYPAIR_STORAGE_KEY = 'onchatt_e2ee_keypair_v1';
const E2EE_PREFIX = 'e2ee:v1:';

let SecureStore = null;
try {
  SecureStore = require('expo-secure-store');
} catch {
  SecureStore = null;
}

let ExpoCrypto = null;
try {
  ExpoCrypto = require('expo-crypto');
} catch {
  ExpoCrypto = null;
}

// Ensure CSPRNG is initialized in React Native / Hermes
nacl.setPRNG((x, n) => {
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(x.subarray(0, n));
    return;
  }
  if (ExpoCrypto?.getRandomBytes) {
    const bytes = ExpoCrypto.getRandomBytes(n);
    x.set(bytes);
    return;
  }
  for (let i = 0; i < n; i += 1) {
    x[i] = Math.floor(Math.random() * 256);
  }
});

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return globalThis.btoa(binary);
}

function fromBase64(b64) {
  const binary = globalThis.atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeUtf8(str) {
  const encoded = unescape(encodeURIComponent(str));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i);
  }
  return bytes;
}

function decodeUtf8(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return decodeURIComponent(escape(binary));
}

export async function getOrCreateKeyPair() {
  try {
    const raw = SecureStore?.getItemAsync
      ? await SecureStore.getItemAsync(KEYPAIR_STORAGE_KEY)
      : await AsyncStorage.getItem(KEYPAIR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.publicKey && parsed?.secretKey) {
        return parsed;
      }
    }
  } catch {
    // Regenerate on corrupt storage
  }
  const kp = nacl.box.keyPair();
  const serialized = {
    publicKey: toBase64(kp.publicKey),
    secretKey: toBase64(kp.secretKey),
  };
  const payload = JSON.stringify(serialized);
  if (SecureStore?.setItemAsync) {
    await SecureStore.setItemAsync(KEYPAIR_STORAGE_KEY, payload).catch(() => {});
  } else {
    await AsyncStorage.setItem(KEYPAIR_STORAGE_KEY, payload).catch(() => {});
  }
  return serialized;
}

export function isEncryptedPayload(text) {
  return typeof text === 'string' && text.startsWith(E2EE_PREFIX);
}

export function encryptMessageText(plaintext, theirPublicKeyB64, mySecretKeyB64) {
  if (!plaintext || !theirPublicKeyB64 || !mySecretKeyB64) {
    return plaintext;
  }
  try {
    const nonce = nacl.randomBytes(nacl.box.nonceLength);
    const msgBytes = encodeUtf8(plaintext);
    const theirPub = fromBase64(theirPublicKeyB64);
    const mySec = fromBase64(mySecretKeyB64);
    const boxed = nacl.box(msgBytes, nonce, theirPub, mySec);
    return `${E2EE_PREFIX}${toBase64(nonce)}:${toBase64(boxed)}`;
  } catch {
    return plaintext;
  }
}

export function decryptMessageText(payload, theirPublicKeyB64, mySecretKeyB64) {
  if (!isEncryptedPayload(payload)) {
    return payload;
  }
  if (!theirPublicKeyB64 || !mySecretKeyB64) {
    return 'Message unavailable';
  }
  try {
    const rest = payload.slice(E2EE_PREFIX.length);
    const [nonceB64, boxB64] = rest.split(':');
    if (!nonceB64 || !boxB64) return 'Message unavailable';
    const opened = nacl.box.open(
      fromBase64(boxB64),
      fromBase64(nonceB64),
      fromBase64(theirPublicKeyB64),
      fromBase64(mySecretKeyB64)
    );
    if (!opened) return 'Message unavailable';
    return decodeUtf8(opened);
  } catch {
    return 'Message unavailable';
  }
}
