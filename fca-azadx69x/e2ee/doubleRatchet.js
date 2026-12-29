// Made by @azadx69x
"use strict";

const ec = require("./crypto");

const RK_INFO = Buffer.from("X69X_E2EE_DR_RK_V1", "utf8");
const CK_MSG_BYTE = Buffer.from([0x01]);
const CK_NEXT_BYTE = Buffer.from([0x02]);
const MAX_SKIP = 1000;
const MAX_SKIPPED_STORE = 2000;

function kdfRK(rootKeyB64, dhOutBuf) {
  const derived = ec.hkdfSha256(dhOutBuf, Buffer.from(rootKeyB64, "base64"), RK_INFO, 64);
  return {
    rootKey: derived.subarray(0, 32).toString("base64"),
    chainKey: derived.subarray(32, 64).toString("base64"),
  };
}

function kdfCK(chainKeyB64) {
  const mk = ec.hmacSha256(Buffer.from(chainKeyB64, "base64"), CK_MSG_BYTE);
  const nextCk = ec.hmacSha256(Buffer.from(chainKeyB64, "base64"), CK_NEXT_BYTE);
  return {
    messageKey: mk.toString("base64"),
    chainKey: nextCk.toString("base64"),
  };
}

function headerAad(associatedDataB64, header, extraAad = "") {
  const parts = [
    Buffer.from(associatedDataB64 || "", "base64"),
    Buffer.from(ec.canonicalJson(header), "utf8"),
  ];
  if (extraAad) {
    parts.push(Buffer.isBuffer(extraAad) ? extraAad : Buffer.from(String(extraAad), "utf8"));
  }
  return Buffer.concat(parts);
}

function initAlice(sharedSecretB64, bobDhPubB64, associatedDataB64) {
  const dhs = ec.generateX25519KeyPair();
  const dhOut = ec.dh(dhs.privateKey, bobDhPubB64);
  const { rootKey, chainKey } = kdfRK(sharedSecretB64, dhOut);
  return {
    role: "initiator",
    ad: associatedDataB64,
    dhs,
    dhr: bobDhPubB64,
    rk: rootKey,
    cks: chainKey,
    ckr: null,
    ns: 0,
    nr: 0,
    pn: 0,
    mkskipped: {},
    skippedOrder: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function initBob(sharedSecretB64, bobDhKeyPair, associatedDataB64) {
  return {
    role: "responder",
    ad: associatedDataB64,
    dhs: { publicKey: bobDhKeyPair.publicKey, privateKey: bobDhKeyPair.privateKey },
    dhr: null,
    rk: sharedSecretB64,
    cks: null,
    ckr: null,
    ns: 0,
    nr: 0,
    pn: 0,
    mkskipped: {},
    skippedOrder: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function skippedKeyId(dhPub, n) {
  return `${dhPub}:${n}`;
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function storeSkippedKey(state, dhPub, n, mk) {
  const id = skippedKeyId(dhPub, n);
  if (!(id in state.mkskipped)) {
    state.skippedOrder.push(id);
    while (state.skippedOrder.length > MAX_SKIPPED_STORE) {
      const oldest = state.skippedOrder.shift();
      delete state.mkskipped[oldest];
    }
  }
  state.mkskipped[id] = mk;
}

function skipMessageKeys(state, until) {
  if (!state.ckr) return;
  if (state.nr + MAX_SKIP < until) {
    throw new Error(`DoubleRatchet: skipped message gap exceeds MAX_SKIP (${MAX_SKIP})`);
  }
  while (state.nr < until) {
    const { messageKey, chainKey } = kdfCK(state.ckr);
    storeSkippedKey(state, state.dhr, state.nr, messageKey);
    state.ckr = chainKey;
    state.nr += 1;
  }
}

function dhRatchet(state, newRemoteDhPub) {
  state.pn = state.ns;
  state.ns = 0;
  state.nr = 0;
  state.dhr = newRemoteDhPub;

  const dhRecv = ec.dh(state.dhs.privateKey, state.dhr);
  const recvStep = kdfRK(state.rk, dhRecv);
  state.rk = recvStep.rootKey;
  state.ckr = recvStep.chainKey;

  state.dhs = ec.generateX25519KeyPair();
  const dhSend = ec.dh(state.dhs.privateKey, state.dhr);
  const sendStep = kdfRK(state.rk, dhSend);
  state.rk = sendStep.rootKey;
  state.cks = sendStep.chainKey;
}

function ratchetEncrypt(state, plaintext, extraAad = "") {
  if (!state.cks) {
    throw new Error("DoubleRatchet: sending chain not initialized");
  }
  const next = cloneState(state);
  const { messageKey, chainKey } = kdfCK(next.cks);
  next.cks = chainKey;
  const header = {
    dh: next.dhs.publicKey,
    pn: next.pn,
    n: next.ns,
  };
  next.ns += 1;
  next.updatedAt = Date.now();
  const sealed = ec.aeadEncrypt(messageKey, plaintext, headerAad(next.ad, header, extraAad));
  return {
    state: next,
    envelope: {
      v: 1,
      type: "msg",
      header,
      ...sealed,
    },
  };
}

function ratchetDecrypt(state, envelope, extraAad = "") {
  if (!envelope || !envelope.header || !envelope.iv || !envelope.tag || !envelope.ct) {
    throw new Error("DoubleRatchet: malformed encrypted envelope");
  }
  const next = cloneState(state);
  const { header } = envelope;
  const aad = headerAad(next.ad, header, extraAad);

  // 1. Check out-of-order skipped message key cache.
  const skipId = skippedKeyId(header.dh, header.n);
  if (skipId in next.mkskipped) {
    const mk = next.mkskipped[skipId];
    const plaintext = ec.aeadDecrypt(mk, envelope.ct, envelope.iv, envelope.tag, aad);
    delete next.mkskipped[skipId];
    next.skippedOrder = next.skippedOrder.filter((k) => k !== skipId);
    next.updatedAt = Date.now();
    return { state: next, plaintext };
  }

  // 2. Reject replayed message numbers from current receiving chain.
  if (header.dh === next.dhr && header.n < next.nr) {
    throw new Error(`DoubleRatchet: replay detected for message #${header.n}`);
  }

  // 3. Perform DH ratchet step when peer advertises a new ephemeral ratchet key.
  if (header.dh !== next.dhr) {
    skipMessageKeys(next, header.pn);
    dhRatchet(next, header.dh);
  }

  // 4. Advance receiving chain, storing any skipped keys up to header.n.
  skipMessageKeys(next, header.n);
  const { messageKey, chainKey } = kdfCK(next.ckr);
  next.ckr = chainKey;
  next.nr += 1;
  next.updatedAt = Date.now();

  const plaintext = ec.aeadDecrypt(messageKey, envelope.ct, envelope.iv, envelope.tag, aad);
  return { state: next, plaintext };
}

module.exports = {
  initAlice,
  initBob,
  ratchetEncrypt,
  ratchetDecrypt,
  MAX_SKIP,
  MAX_SKIPPED_STORE,
};
