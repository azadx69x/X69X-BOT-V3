// Made by @azadx69x
"use strict";

const ec = require("./crypto");

const PROTOCOL_NAME = Buffer.from("Noise_XX_25519_AESGCM_SHA256\x00\x00\x00\x00", "utf8"); // 32 bytes

function nonceIv(counter) {
  const iv = Buffer.alloc(12, 0);
  iv.writeBigUInt64BE(BigInt(counter), 4);
  return iv;
}

class CipherState {
  constructor(keyBuf = null) {
    this.key = keyBuf ? Buffer.from(keyBuf) : null;
    this.n = 0n;
  }

  hasKey() {
    return this.key !== null;
  }

  encryptWithAd(adBuf, plaintextBuf) {
    if (!this.hasKey()) return Buffer.from(plaintextBuf);
    const crypto = require("crypto");
    const iv = nonceIv(this.n);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.key, iv);
    if (adBuf && adBuf.length) cipher.setAAD(adBuf);
    const ct = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
    const tag = cipher.getAuthTag();
    this.n += 1n;
    return Buffer.concat([ct, tag]);
  }

  decryptWithAd(adBuf, dataBuf) {
    if (!this.hasKey()) return Buffer.from(dataBuf);
    if (dataBuf.length < 16) throw new Error("Noise CipherState: ciphertext too short");
    const crypto = require("crypto");
    const iv = nonceIv(this.n);
    const ct = dataBuf.subarray(0, dataBuf.length - 16);
    const tag = dataBuf.subarray(dataBuf.length - 16);
    const decipher = crypto.createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    if (adBuf && adBuf.length) decipher.setAAD(adBuf);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    this.n += 1n;
    return pt;
  }

  rekey() {
    if (!this.hasKey()) throw new Error("Noise CipherState: cannot rekey empty cipher");
    const zeros = Buffer.alloc(32, 0);
    const saved = this.n;
    this.n = 0xffffffffffffffffn;
    const out = this.encryptWithAd(Buffer.alloc(0), zeros);
    this.key = out.subarray(0, 32);
    this.n = saved;
  }
}

class NoiseXXHandshake {
  constructor(initiator, staticKeyPair = null, prologue = "") {
    this.initiator = !!initiator;
    this.s = staticKeyPair || ec.generateX25519KeyPair();
    this.e = null;
    this.re = null;
    this.rs = null;
    this.h = Buffer.from(PROTOCOL_NAME);
    this.ck = Buffer.from(PROTOCOL_NAME);
    this.cipher = new CipherState(null);
    this.step = 0;
    this.complete = false;
    this.sendCipher = null;
    this.recvCipher = null;
    this.mixHash(prologue ? Buffer.from(String(prologue), "utf8") : Buffer.alloc(0));
  }

  mixHash(data) {
    this.h = ec.sha256(Buffer.concat([this.h, data]));
  }

  mixKey(ikmBuf) {
    const derived = ec.hkdfSha256(ikmBuf, this.ck, Buffer.alloc(0), 64);
    this.ck = derived.subarray(0, 32);
    this.cipher = new CipherState(derived.subarray(32, 64));
  }

  encryptAndHash(ptBuf) {
    const ct = this.cipher.encryptWithAd(this.h, ptBuf);
    this.mixHash(ct);
    return ct;
  }

  decryptAndHash(ctBuf) {
    const pt = this.cipher.decryptWithAd(this.h, ctBuf);
    this.mixHash(ctBuf);
    return pt;
  }

  split() {
    const derived = ec.hkdfSha256(Buffer.alloc(0), this.ck, Buffer.alloc(0), 64);
    const c1 = new CipherState(derived.subarray(0, 32));
    const c2 = new CipherState(derived.subarray(32, 64));
    this.sendCipher = this.initiator ? c1 : c2;
    this.recvCipher = this.initiator ? c2 : c1;
    this.complete = true;
    return { sendCipher: this.sendCipher, recvCipher: this.recvCipher, handshakeHash: this.h.toString("base64") };
  }

  writeMessage(payload = "") {
    const pt = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8");
    // Msg 1 (Initiator): -> e
    if (this.initiator && this.step === 0) {
      this.e = ec.generateX25519KeyPair();
      const ePub = Buffer.from(this.e.publicKey, "base64");
      this.mixHash(ePub);
      const out = Buffer.concat([ePub, this.encryptAndHash(pt)]);
      this.step = 1;
      return out.toString("base64");
    }
    // Msg 2 (Responder): <- e, ee, s, es
    if (!this.initiator && this.step === 1) {
      this.e = ec.generateX25519KeyPair();
      const ePub = Buffer.from(this.e.publicKey, "base64");
      this.mixHash(ePub);
      this.mixKey(ec.dh(this.e.privateKey, this.re));
      const encS = this.encryptAndHash(Buffer.from(this.s.publicKey, "base64"));
      this.mixKey(ec.dh(this.s.privateKey, this.re));
      const encP = this.encryptAndHash(pt);
      this.step = 2;
      return Buffer.concat([ePub, encS, encP]).toString("base64");
    }
    // Msg 3 (Initiator): -> s, se
    if (this.initiator && this.step === 2) {
      const encS = this.encryptAndHash(Buffer.from(this.s.publicKey, "base64"));
      this.mixKey(ec.dh(this.s.privateKey, this.re));
      const encP = this.encryptAndHash(pt);
      this.step = 3;
      this.split();
      return Buffer.concat([encS, encP]).toString("base64");
    }
    throw new Error(`NoiseXXHandshake: invalid writeMessage state (initiator=${this.initiator}, step=${this.step})`);
  }

  readMessage(msgB64) {
    const buf = Buffer.from(String(msgB64 || ""), "base64");
    // Msg 1 (Responder): -> e
    if (!this.initiator && this.step === 0) {
      if (buf.length < 32) throw new Error("NoiseXXHandshake: msg1 too short");
      const reRaw = buf.subarray(0, 32);
      this.re = reRaw.toString("base64");
      this.mixHash(reRaw);
      const payload = this.decryptAndHash(buf.subarray(32));
      this.step = 1;
      return { payload };
    }
    // Msg 2 (Initiator): <- e, ee, s, es
    if (this.initiator && this.step === 1) {
      if (buf.length < 32 + 48 + 16) throw new Error("NoiseXXHandshake: msg2 too short");
      const reRaw = buf.subarray(0, 32);
      this.re = reRaw.toString("base64");
      this.mixHash(reRaw);
      this.mixKey(ec.dh(this.e.privateKey, this.re));
      const rsRaw = this.decryptAndHash(buf.subarray(32, 32 + 48));
      this.rs = rsRaw.toString("base64");
      this.mixKey(ec.dh(this.e.privateKey, this.rs));
      const payload = this.decryptAndHash(buf.subarray(32 + 48));
      this.step = 2;
      return { payload, remoteStaticKey: this.rs };
    }
    // Msg 3 (Responder): -> s, se
    if (!this.initiator && this.step === 2) {
      if (buf.length < 48 + 16) throw new Error("NoiseXXHandshake: msg3 too short");
      const rsRaw = this.decryptAndHash(buf.subarray(0, 48));
      this.rs = rsRaw.toString("base64");
      this.mixKey(ec.dh(this.e.privateKey, this.rs));
      const payload = this.decryptAndHash(buf.subarray(48));
      this.step = 3;
      this.split();
      return { payload, remoteStaticKey: this.rs };
    }
    throw new Error(`NoiseXXHandshake: invalid readMessage state (initiator=${this.initiator}, step=${this.step})`);
  }

  encryptTransport(plaintext, ad = "") {
    if (!this.complete) throw new Error("NoiseXXHandshake: handshake not complete");
    const ptBuf = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(String(plaintext), "utf8");
    const adBuf = ad ? Buffer.from(String(ad), "utf8") : Buffer.alloc(0);
    return this.sendCipher.encryptWithAd(adBuf, ptBuf).toString("base64");
  }

  decryptTransport(ciphertextB64, ad = "") {
    if (!this.complete) throw new Error("NoiseXXHandshake: handshake not complete");
    const ctBuf = Buffer.from(String(ciphertextB64 || ""), "base64");
    const adBuf = ad ? Buffer.from(String(ad), "utf8") : Buffer.alloc(0);
    return this.recvCipher.decryptWithAd(adBuf, ctBuf);
  }
}

module.exports = {
  NoiseXXHandshake,
  CipherState,
};
