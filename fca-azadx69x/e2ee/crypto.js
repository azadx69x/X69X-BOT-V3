// Made by @azadx69x
"use strict";

const crypto = require("crypto");

// DER prefixes for raw 32-byte X25519 and Ed25519 keys (RFC 8410).
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function toBuf(input, encoding = "base64") {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input);
  if (typeof input === "string") return Buffer.from(input, encoding);
  throw new TypeError("Expected Buffer, Uint8Array, or string");
}

function generateX25519KeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  const pubDer = publicKey.export({ type: "spki", format: "der" });
  const privDer = privateKey.export({ type: "pkcs8", format: "der" });
  return {
    publicKey: pubDer.subarray(pubDer.length - 32).toString("base64"),
    privateKey: privDer.subarray(privDer.length - 32).toString("base64"),
  };
}

function importX25519Public(pubB64) {
  const raw = toBuf(pubB64, "base64");
  if (raw.length !== 32) {
    throw new Error(`Invalid X25519 public key length: ${raw.length}`);
  }
  return crypto.createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

function importX25519Private(privB64) {
  const raw = toBuf(privB64, "base64");
  if (raw.length !== 32) {
    throw new Error(`Invalid X25519 private key length: ${raw.length}`);
  }
  return crypto.createPrivateKey({
    key: Buffer.concat([X25519_PKCS8_PREFIX, raw]),
    format: "der",
    type: "pkcs8",
  });
}

function dh(privateKeyB64, publicKeyB64) {
  const privObj = importX25519Private(privateKeyB64);
  const pubObj = importX25519Public(publicKeyB64);
  const secret = crypto.diffieHellman({ privateKey: privObj, publicKey: pubObj });
  // Reject all-zero low-order Curve25519 outputs.
  if (secret.every((b) => b === 0)) {
    throw new Error("X25519 DH produced invalid all-zero shared secret");
  }
  return secret;
}

function generateEd25519KeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const pubDer = publicKey.export({ type: "spki", format: "der" });
  const privDer = privateKey.export({ type: "pkcs8", format: "der" });
  return {
    publicKey: pubDer.subarray(pubDer.length - 32).toString("base64"),
    privateKey: privDer.subarray(privDer.length - 32).toString("base64"),
  };
}

function sign(privateKeyB64, message) {
  const raw = toBuf(privateKeyB64, "base64");
  if (raw.length !== 32) {
    throw new Error(`Invalid Ed25519 private key length: ${raw.length}`);
  }
  const privObj = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, raw]),
    format: "der",
    type: "pkcs8",
  });
  return crypto.sign(null, toBuf(message, "utf8"), privObj).toString("base64");
}

function verify(publicKeyB64, message, signatureB64) {
  try {
    const raw = toBuf(publicKeyB64, "base64");
    if (raw.length !== 32) return false;
    const pubObj = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: "der",
      type: "spki",
    });
    return crypto.verify(null, toBuf(message, "utf8"), pubObj, toBuf(signatureB64, "base64"));
  } catch {
    return false;
  }
}

function sha256(data) {
  return crypto.createHash("sha256").update(toBuf(data, "utf8")).digest();
}

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", toBuf(key, "base64")).update(toBuf(data, "utf8")).digest();
}

function hkdfSha256(ikm, salt, info, length = 32) {
  const ikmBuf = toBuf(ikm, "base64");
  const saltBuf = salt && salt.length ? toBuf(salt, "utf8") : Buffer.alloc(32, 0);
  const infoBuf = info ? toBuf(info, "utf8") : Buffer.alloc(0);
  return Buffer.from(crypto.hkdfSync("sha256", ikmBuf, saltBuf, infoBuf, length));
}

function aeadEncrypt(key, plaintext, aad = Buffer.alloc(0)) {
  const keyBuf = toBuf(key, "base64");
  if (keyBuf.length !== 32) throw new Error(`AES-256-GCM key must be 32 bytes, got ${keyBuf.length}`);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
  if (aad && aad.length) cipher.setAAD(toBuf(aad, "utf8"));
  const ptBuf = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(String(plaintext), "utf8");
  const ct = Buffer.concat([cipher.update(ptBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ct: ct.toString("base64"),
  };
}

function aeadDecrypt(key, ciphertextB64, ivB64, tagB64, aad = Buffer.alloc(0)) {
  const keyBuf = toBuf(key, "base64");
  if (keyBuf.length !== 32) throw new Error(`AES-256-GCM key must be 32 bytes, got ${keyBuf.length}`);
  const iv = toBuf(ivB64, "base64");
  const tag = toBuf(tagB64, "base64");
  const ct = toBuf(ciphertextB64, "base64");
  if (iv.length !== 12) throw new Error("Invalid AES-256-GCM IV length");
  if (tag.length !== 16) throw new Error("Invalid AES-256-GCM auth tag length");
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
  decipher.setAuthTag(tag);
  if (aad && aad.length) decipher.setAAD(toBuf(aad, "utf8"));
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

function constantTimeEqual(a, b) {
  const ba = toBuf(a, "base64");
  const bb = toBuf(b, "base64");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function randomId() {
  return crypto.randomInt(1, 0x7fffffff);
}

function randomBytes(len = 32) {
  return crypto.randomBytes(len);
}

function fingerprintHalf(pubB64, iterations = 512) {
  let buf = toBuf(pubB64, "base64");
  const pubRaw = Buffer.from(buf);
  for (let i = 0; i < iterations; i++) {
    buf = sha256(Buffer.concat([buf, pubRaw]));
  }
  // Convert 30 bytes into six 5-digit blocks (30 digits per peer => 60 digits total).
  const digits = [];
  for (let i = 0; i < 6; i++) {
    const off = i * 5;
    const chunk =
      BigInt(buf[off]) * 0x100000000n +
      BigInt(buf[off + 1]) * 0x1000000n +
      BigInt(buf[off + 2]) * 0x10000n +
      BigInt(buf[off + 3]) * 0x100n +
      BigInt(buf[off + 4]);
    digits.push((chunk % 100000n).toString().padStart(5, "0"));
  }
  return digits.join(" ");
}

function computeSafetyNumber(identityPubA, identityPubB) {
  const a = String(identityPubA || "");
  const b = String(identityPubB || "");
  const pair = [a, b].sort();
  return `${fingerprintHalf(pair[0])} ${fingerprintHalf(pair[1])}`;
}

function canonicalJson(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return "[" + obj.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

module.exports = {
  generateX25519KeyPair,
  generateEd25519KeyPair,
  dh,
  sign,
  verify,
  sha256,
  hmacSha256,
  hkdfSha256,
  aeadEncrypt,
  aeadDecrypt,
  constantTimeEqual,
  randomId,
  randomBytes,
  computeSafetyNumber,
  canonicalJson,
  toBuf,
};
