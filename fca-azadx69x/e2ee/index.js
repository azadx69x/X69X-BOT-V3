// Made by @azadx69x
"use strict";

const ec = require("./crypto");
const { EncryptedKeyStore, DEFAULT_OPK_COUNT } = require("./keystore");
const x3dh = require("./x3dh");
const dr = require("./doubleRatchet");
const { NoiseXXHandshake } = require("./noise");

class E2EEEngine {
  constructor(userId = "default") {
    this.userId = String(userId || "default");
    this.store = new EncryptedKeyStore(this.userId);
  }

  init(opkCount = DEFAULT_OPK_COUNT) {
    this.store.load(opkCount);
    return this.getStatus();
  }

  getStatus() {
    const s = this.store.load();
    return {
      initialized: true,
      userId: this.userId,
      registrationId: s.registrationId,
      identityKey: s.identityDH.publicKey,
      signingKey: s.identitySign.publicKey,
      signedPreKeyId: s.signedPreKey?.id ?? null,
      previousSignedPreKeys: (s.previousSignedPreKeys || []).length,
      oneTimePreKeysAvailable: Object.keys(s.oneTimePreKeys || {}).length,
      activeSessions: Object.keys(s.sessions || {}).length,
      trustedPeers: Object.keys(s.trustedPeers || {}).length,
      ciphersuite: "X25519 + Ed25519 + HKDF-SHA256 + AES-256-GCM + Noise_XX",
      transportMode: "local_signal_noise_core",
      metaWireStatus: "experimental_offline_verified",
    };
  }

  getPublicBundle() {
    return x3dh.createPublicBundle(this.store.load());
  }

  verifyBundle(bundle) {
    return x3dh.verifyBundle(bundle);
  }

  rotateSignedPreKey() {
    return this.store.rotateSignedPreKey();
  }

  replenishOneTimePreKeys(targetCount = DEFAULT_OPK_COUNT) {
    return this.store.replenishOneTimePreKeys(targetCount);
  }

  trustPeer(peerId, peerIdentityKey, force = false) {
    const pid = String(peerId);
    const s = this.store.load();
    const existing = s.trustedPeers[pid];
    if (existing && existing.identityKey !== peerIdentityKey && !force) {
      throw new Error(`E2EE: identity key changed for peer ${pid}! Safety number mismatch.`);
    }
    s.trustedPeers[pid] = {
      identityKey: peerIdentityKey,
      safetyNumber: ec.computeSafetyNumber(s.identityDH.publicKey, peerIdentityKey),
      verified: !!force,
      pinnedAt: Date.now(),
    };
    this.store.save();
    return s.trustedPeers[pid];
  }

  getSafetyNumber(peerId, peerIdentityKey = null) {
    const s = this.store.load();
    const pid = String(peerId);
    const key = peerIdentityKey || s.trustedPeers[pid]?.identityKey;
    if (!key) {
      throw new Error(`E2EE: no known identity key for peer ${pid}`);
    }
    return ec.computeSafetyNumber(s.identityDH.publicKey, key);
  }

  establishSession(peerId, peerBundle, opts = {}) {
    const pid = String(peerId);
    const s = this.store.load();
    if (!x3dh.verifyBundle(peerBundle)) {
      throw new Error("E2EE: invalid peer bundle signature");
    }
    this.trustPeer(pid, peerBundle.identityKey, !!opts.forceTrust);
    const agreed = x3dh.initiate(s.identityDH, peerBundle);
    const ratchetState = dr.initAlice(
      agreed.sharedSecret,
      peerBundle.signedPreKey.publicKey,
      agreed.associatedData
    );
    ratchetState.pendingPreKeyHeader = agreed.preKeyHeader;
    ratchetState.peerIdentityKey = peerBundle.identityKey;
    s.sessions[pid] = ratchetState;
    this.store.save();
    return {
      peerId: pid,
      safetyNumber: ec.computeSafetyNumber(s.identityDH.publicKey, peerBundle.identityKey),
      preKeyHeader: agreed.preKeyHeader,
    };
  }

  acceptPreKeyMessage(peerId, envelope, extraAad = "") {
    const pid = String(peerId);
    if (!envelope || !envelope.preKeyHeader) {
      throw new Error("E2EE: envelope missing preKeyHeader");
    }
    const s = this.store.load();
    this.trustPeer(pid, envelope.preKeyHeader.senderIdentityKey, false);
    const agreed = x3dh.respond(this.store, envelope.preKeyHeader);
    const ratchetState = dr.initBob(
      agreed.sharedSecret,
      agreed.signedPreKeyPair,
      agreed.associatedData
    );
    ratchetState.peerIdentityKey = envelope.preKeyHeader.senderIdentityKey;
    const { state: nextState, plaintext } = dr.ratchetDecrypt(ratchetState, envelope, extraAad);
    s.sessions[pid] = nextState;
    this.store.save();
    return {
      plaintext: plaintext.toString("utf8"),
      raw: plaintext,
      peerId: pid,
      safetyNumber: ec.computeSafetyNumber(
        s.identityDH.publicKey,
        envelope.preKeyHeader.senderIdentityKey
      ),
    };
  }

  encrypt(peerId, plaintext, extraAad = "") {
    const pid = String(peerId);
    const s = this.store.load();
    const session = s.sessions[pid];
    if (!session) {
      throw new Error(`E2EE: no active session with peer ${pid}. Call establishSession() first.`);
    }
    const { state: nextState, envelope } = dr.ratchetEncrypt(session, plaintext, extraAad);
    if (session.pendingPreKeyHeader) {
      envelope.type = "prekey";
      envelope.preKeyHeader = session.pendingPreKeyHeader;
      delete nextState.pendingPreKeyHeader;
    }
    s.sessions[pid] = nextState;
    this.store.save();
    return envelope;
  }

  decrypt(peerId, envelope, extraAad = "") {
    const pid = String(peerId);
    if (envelope && envelope.type === "prekey" && envelope.preKeyHeader) {
      return this.acceptPreKeyMessage(pid, envelope, extraAad);
    }
    const s = this.store.load();
    const session = s.sessions[pid];
    if (!session) {
      throw new Error(`E2EE: no active session with peer ${pid}`);
    }
    const { state: nextState, plaintext } = dr.ratchetDecrypt(session, envelope, extraAad);
    s.sessions[pid] = nextState;
    this.store.save();
    return {
      plaintext: plaintext.toString("utf8"),
      raw: plaintext,
      peerId: pid,
    };
  }

  listSessions() {
    const s = this.store.load();
    return Object.entries(s.sessions || {}).map(([peerId, st]) => ({
      peerId,
      role: st.role,
      ns: st.ns,
      nr: st.nr,
      skippedKeys: Object.keys(st.mkskipped || {}).length,
      peerIdentityKey: st.peerIdentityKey || null,
      updatedAt: st.updatedAt || st.createdAt,
    }));
  }

  deleteSession(peerId) {
    const s = this.store.load();
    const pid = String(peerId);
    if (!(pid in s.sessions)) return false;
    delete s.sessions[pid];
    this.store.save();
    return true;
  }

  createNoiseHandshake(initiator = true, prologue = "") {
    const s = this.store.load();
    return new NoiseXXHandshake(initiator, s.identityDH, prologue);
  }

  reset() {
    return this.store.reset();
  }
}

function createE2EE(ctx) {
  return new E2EEEngine(ctx?.userID || "default");
}

module.exports = {
  E2EEEngine,
  createE2EE,
  crypto: ec,
  x3dh,
  doubleRatchet: dr,
  NoiseXXHandshake,
  EncryptedKeyStore,
};
