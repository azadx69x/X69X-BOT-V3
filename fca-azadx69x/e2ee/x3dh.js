// Made by @azadx69x
"use strict";

const ec = require("./crypto");

const X3DH_INFO = Buffer.from("X69X_E2EE_X3DH_V1", "utf8");
const X3DH_SALT = Buffer.alloc(32, 0);
const X3DH_F = Buffer.alloc(32, 0xff); // Domain separation prefix per X3DH spec.

function createPublicBundle(storeState) {
  const opkKeys = Object.keys(storeState.oneTimePreKeys || {});
  const firstOpk = opkKeys.length > 0 ? storeState.oneTimePreKeys[opkKeys[0]] : null;
  return {
    v: 1,
    registrationId: storeState.registrationId,
    identityKey: storeState.identityDH.publicKey,
    signingKey: storeState.identitySign.publicKey,
    signedPreKey: {
      id: storeState.signedPreKey.id,
      publicKey: storeState.signedPreKey.keyPair.publicKey,
      signature: storeState.signedPreKey.signature,
    },
    oneTimePreKey: firstOpk
      ? { id: firstOpk.id, publicKey: firstOpk.keyPair.publicKey }
      : null,
  };
}

function verifyBundle(bundle) {
  if (!bundle || typeof bundle !== "object") return false;
  if (!bundle.identityKey || !bundle.signingKey || !bundle.signedPreKey) return false;
  if (!bundle.signedPreKey.publicKey || !bundle.signedPreKey.signature) return false;
  return ec.verify(
    bundle.signingKey,
    Buffer.from(bundle.signedPreKey.publicKey, "base64"),
    bundle.signedPreKey.signature
  );
}

function buildAssociatedData(initiatorIdentityPub, responderIdentityPub) {
  return Buffer.concat([
    Buffer.from(initiatorIdentityPub, "base64"),
    Buffer.from(responderIdentityPub, "base64"),
  ]);
}

function initiate(localIdentityDH, peerBundle) {
  if (!verifyBundle(peerBundle)) {
    throw new Error("X3DH: peer signed prekey signature verification failed");
  }
  const ephemeral = ec.generateX25519KeyPair();

  const dh1 = ec.dh(localIdentityDH.privateKey, peerBundle.signedPreKey.publicKey);
  const dh2 = ec.dh(ephemeral.privateKey, peerBundle.identityKey);
  const dh3 = ec.dh(ephemeral.privateKey, peerBundle.signedPreKey.publicKey);
  const parts = [X3DH_F, dh1, dh2, dh3];

  let usedOneTimePreKeyId = null;
  if (peerBundle.oneTimePreKey && peerBundle.oneTimePreKey.publicKey) {
    parts.push(ec.dh(ephemeral.privateKey, peerBundle.oneTimePreKey.publicKey));
    usedOneTimePreKeyId = peerBundle.oneTimePreKey.id;
  }

  const sharedSecret = ec.hkdfSha256(Buffer.concat(parts), X3DH_SALT, X3DH_INFO, 32);
  const associatedData = buildAssociatedData(localIdentityDH.publicKey, peerBundle.identityKey);

  return {
    sharedSecret: sharedSecret.toString("base64"),
    associatedData: associatedData.toString("base64"),
    preKeyHeader: {
      v: 1,
      senderIdentityKey: localIdentityDH.publicKey,
      ephemeralKey: ephemeral.publicKey,
      signedPreKeyId: peerBundle.signedPreKey.id,
      oneTimePreKeyId: usedOneTimePreKeyId,
    },
  };
}

function respond(keyStore, preKeyHeader) {
  if (!preKeyHeader || !preKeyHeader.senderIdentityKey || !preKeyHeader.ephemeralKey) {
    throw new Error("X3DH: incomplete prekey message header");
  }
  const state = keyStore.load();
  const spk = keyStore.findSignedPreKey(preKeyHeader.signedPreKeyId);
  if (!spk) {
    throw new Error(`X3DH: unknown signedPreKeyId ${preKeyHeader.signedPreKeyId}`);
  }

  const dh1 = ec.dh(spk.keyPair.privateKey, preKeyHeader.senderIdentityKey);
  const dh2 = ec.dh(state.identityDH.privateKey, preKeyHeader.ephemeralKey);
  const dh3 = ec.dh(spk.keyPair.privateKey, preKeyHeader.ephemeralKey);
  const parts = [X3DH_F, dh1, dh2, dh3];

  if (preKeyHeader.oneTimePreKeyId != null) {
    const opk = keyStore.consumeOneTimePreKey(preKeyHeader.oneTimePreKeyId);
    if (!opk) {
      throw new Error(`X3DH: oneTimePreKeyId ${preKeyHeader.oneTimePreKeyId} missing or already consumed`);
    }
    parts.push(ec.dh(opk.keyPair.privateKey, preKeyHeader.ephemeralKey));
  }

  const sharedSecret = ec.hkdfSha256(Buffer.concat(parts), X3DH_SALT, X3DH_INFO, 32);
  const associatedData = buildAssociatedData(
    preKeyHeader.senderIdentityKey,
    state.identityDH.publicKey
  );

  return {
    sharedSecret: sharedSecret.toString("base64"),
    associatedData: associatedData.toString("base64"),
    signedPreKeyPair: spk.keyPair,
  };
}

module.exports = {
  createPublicBundle,
  verifyBundle,
  initiate,
  respond,
  buildAssociatedData,
};
