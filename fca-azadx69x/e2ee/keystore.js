// Made by @azadx69x
"use strict";

const fs = require("fs");
const crypto = require("crypto");
const storage = require("../storage");
const ec = require("./crypto");

const KEY_FILE = "e2ee_master.key";
const STORE_VERSION = 1;
const DEFAULT_OPK_COUNT = 20;
const MAX_PREV_SIGNED_PREKEYS = 3;

function sanitizeId(userId) {
  const clean = String(userId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return clean.slice(0, 64) || "default";
}

function storeFileName(userId) {
  return `e2ee_state_${sanitizeId(userId)}.enc.json`;
}

function resolveMasterKey(passphrase = null) {
  const customPass = String(passphrase || "").trim();
  if (customPass) {
    const salt = ec.sha256(Buffer.from("X69X_FCA_E2EE_KEY_SALT_V1", "utf8"));
    return crypto.scryptSync(customPass, salt, 32);
  }
  storage.ensureStateDir();
  const keyPath = storage.statePath(KEY_FILE);
  if (fs.existsSync(keyPath)) {
    const hex = fs.readFileSync(keyPath, "utf8").trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, "hex");
    }
  }
  const fresh = crypto.randomBytes(32);
  const tmp = `${keyPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, fresh.toString("hex"), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, keyPath);
  return fresh;
}

function createSignedPreKey(identitySignPriv, id) {
  const kp = ec.generateX25519KeyPair();
  const sig = ec.sign(identitySignPriv, Buffer.from(kp.publicKey, "base64"));
  return {
    id: id != null ? id : ec.randomId(),
    keyPair: kp,
    signature: sig,
    createdAt: Date.now(),
  };
}

function generateOneTimePreKeys(count, startId = 1) {
  const out = {};
  for (let i = 0; i < count; i++) {
    const id = startId + i;
    out[String(id)] = {
      id,
      keyPair: ec.generateX25519KeyPair(),
      createdAt: Date.now(),
    };
  }
  return out;
}

function createFreshState(userId, opkCount = DEFAULT_OPK_COUNT) {
  const identityDH = ec.generateX25519KeyPair();
  const identitySign = ec.generateEd25519KeyPair();
  const signedPreKey = createSignedPreKey(identitySign.privateKey, 1);
  return {
    version: STORE_VERSION,
    userId: String(userId || "default"),
    registrationId: ec.randomId(),
    createdAt: Date.now(),
    identityDH,
    identitySign,
    signedPreKey,
    previousSignedPreKeys: [],
    nextSignedPreKeyId: 2,
    oneTimePreKeys: generateOneTimePreKeys(opkCount, 1),
    nextOpkId: opkCount + 1,
    sessions: {},
    trustedPeers: {},
  };
}

class EncryptedKeyStore {
  constructor(userId = "default") {
    this.userId = String(userId || "default");
    this.fileName = storeFileName(this.userId);
    this.state = null;
  }

  exists() {
    return fs.existsSync(storage.statePath(this.fileName));
  }

  load(opkCount = DEFAULT_OPK_COUNT) {
    if (this.state) return this.state;
    const masterKey = resolveMasterKey();
    const filePath = storage.statePath(this.fileName);

    if (fs.existsSync(filePath)) {
      const envelope = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!envelope || envelope.v !== STORE_VERSION || !envelope.iv || !envelope.tag || !envelope.ct) {
        throw new Error(`Invalid E2EE keystore envelope in ${this.fileName}`);
      }
      const aad = Buffer.from(`X69X_E2EE_STORE_V${STORE_VERSION}:${this.userId}`, "utf8");
      const plain = ec.aeadDecrypt(masterKey, envelope.ct, envelope.iv, envelope.tag, aad);
      this.state = JSON.parse(plain.toString("utf8"));
      return this.state;
    }

    this.state = createFreshState(this.userId, opkCount);
    this.save();
    return this.state;
  }

  save() {
    if (!this.state) return;
    const masterKey = resolveMasterKey();
    const aad = Buffer.from(`X69X_E2EE_STORE_V${STORE_VERSION}:${this.userId}`, "utf8");
    const sealed = ec.aeadEncrypt(masterKey, JSON.stringify(this.state), aad);
    storage.writeJson(this.fileName, {
      v: STORE_VERSION,
      updatedAt: Date.now(),
      ...sealed,
    });
  }

  rotateSignedPreKey() {
    const s = this.load();
    if (s.signedPreKey) {
      s.previousSignedPreKeys.unshift(s.signedPreKey);
      if (s.previousSignedPreKeys.length > MAX_PREV_SIGNED_PREKEYS) {
        s.previousSignedPreKeys.length = MAX_PREV_SIGNED_PREKEYS;
      }
    }
    const nextId = s.nextSignedPreKeyId || 1;
    s.signedPreKey = createSignedPreKey(s.identitySign.privateKey, nextId);
    s.nextSignedPreKeyId = nextId + 1;
    this.save();
    return {
      id: s.signedPreKey.id,
      publicKey: s.signedPreKey.keyPair.publicKey,
      signature: s.signedPreKey.signature,
      createdAt: s.signedPreKey.createdAt,
    };
  }

  replenishOneTimePreKeys(targetCount = DEFAULT_OPK_COUNT) {
    const s = this.load();
    const current = Object.keys(s.oneTimePreKeys).length;
    if (current >= targetCount) return { added: 0, total: current };
    const need = Math.min(Math.max(0, targetCount - current), 100);
    const startId = s.nextOpkId || 1;
    const fresh = generateOneTimePreKeys(need, startId);
    Object.assign(s.oneTimePreKeys, fresh);
    s.nextOpkId = startId + need;
    this.save();
    return { added: need, total: Object.keys(s.oneTimePreKeys).length };
  }

  findSignedPreKey(id) {
    const s = this.load();
    if (s.signedPreKey && s.signedPreKey.id === id) return s.signedPreKey;
    return s.previousSignedPreKeys.find((k) => k.id === id) || null;
  }

  consumeOneTimePreKey(id) {
    const s = this.load();
    const k = String(id);
    const found = s.oneTimePreKeys[k] || null;
    if (found) {
      delete s.oneTimePreKeys[k];
      this.save();
    }
    return found;
  }

  reset() {
    this.state = null;
    return storage.remove(this.fileName);
  }
}

module.exports = {
  EncryptedKeyStore,
  DEFAULT_OPK_COUNT,
  sanitizeId,
  storeFileName,
};
