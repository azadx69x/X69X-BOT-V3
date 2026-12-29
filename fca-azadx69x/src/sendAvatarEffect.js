"use strict";

// Made by @azadx69x

const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");
const utils = require("../utils");

const APP_ID = "2220391788200892";
const VERSION_ID = "24804310205905615";
const UPLOAD_ENDPOINT = "https://upload.facebook.com/ajax/mercury/upload.php";
const ASSETS_DIR = path.join(__dirname, "..", "assets", "avatar-effects");

const EFFECTS = {
  love: { name: "avatar_love", file: "love.gif", id: 1000, tag: "AVATAR_LOVE" },
  anger: { name: "avatar_anger", file: "anger.gif", id: 1001, tag: "AVATAR_ANGRY" },
  laugh: { name: "avatar_laugh", file: "laugh.gif", id: 1002, tag: "AVATAR_LAUGH" },
  cry: { name: "avatar_cry", file: "cry.gif", id: 1003, tag: "AVATAR_CRY" },
};

const NAME_MAP = {
  love: "love",
  avatar_love: "love",
  anger: "anger",
  angry: "anger",
  avatar_anger: "anger",
  avatar_angry: "anger",
  laugh: "laugh",
  haha: "laugh",
  avatar_laugh: "laugh",
  cry: "cry",
  sad: "cry",
  avatar_cry: "cry",
};

function findEffect(input) {
  if (input == null) return null;

  if (typeof input === "number") {
    return Object.values(EFFECTS).find((item) => item.id === input) || null;
  }

  const key = String(input).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/^\d+$/.test(key)) {
    const num = Number(key);
    return Object.values(EFFECTS).find((item) => item.id === num) || null;
  }

  const slug = NAME_MAP[key];
  return slug ? EFFECTS[slug] : null;
}

function nextOtid() {
  if (utils.generateOfflineThreadingID) {
    return String(utils.generateOfflineThreadingID());
  }
  const now = BigInt(Date.now()) << 22n;
  const rand = BigInt(Math.floor(Math.random() * 4194304));
  return String(now | rand);
}

function nextEpoch() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

async function readGifFromUrl(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`Could not download GIF (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(t);
  }
}

async function getGifStream(effect, opts) {
  const custom = opts.gif;
  if (custom != null) {
    if (Buffer.isBuffer(custom)) {
      const s = Readable.from(custom);
      s.path = opts.filename || effect.file;
      return s;
    }
    if (typeof custom === "string") {
      if (/^https?:\/\//i.test(custom)) {
        const buf = await readGifFromUrl(custom);
        const s = Readable.from(buf);
        s.path = opts.filename || effect.file;
        return s;
      }
      return fs.createReadStream(custom);
    }
    return custom;
  }

  if (opts.gifUrl) {
    const buf = await readGifFromUrl(String(opts.gifUrl));
    const s = Readable.from(buf);
    s.path = opts.filename || effect.file;
    return s;
  }

  const fullPath = path.join(ASSETS_DIR, effect.file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing avatar GIF: ${fullPath}`);
  }
  return fs.createReadStream(fullPath);
}

function pickAttachmentId(meta) {
  if (!meta || typeof meta !== "object") return null;

  const keys = ["gif_id", "image_id", "video_id", "audio_id", "file_id", "fbid", "attachment_id"];
  for (const k of keys) {
    if (meta[k]) return String(meta[k]);
  }

  const fallbackKey = Object.keys(meta).find((k) => /_id$/i.test(k) && meta[k]);
  if (fallbackKey) return String(meta[fallbackKey]);

  return utils.resolveAttachmentFbid ? utils.resolveAttachmentFbid(meta) || null : null;
}

async function uploadGif(defaultFuncs, ctx, stream) {
  let media = stream;
  if (utils.prepareAttachment) {
    try {
      media = utils.prepareAttachment(media, 0);
    } catch (_) {}
  }

  // avoid unhandled stream error crashes if upload aborts early
  if (media && typeof media.on === "function") {
    media.on("error", () => {});
  }

  let raw;
  try {
    raw = await defaultFuncs.postFormData(
      UPLOAD_ENDPOINT,
      ctx.jar,
      { upload_1024: media, voice_clip: "true" },
      {}
    );
  } catch (err) {
    if (media && typeof media.destroy === "function") {
      try { media.destroy(); } catch (_) {}
    }
    throw err;
  }

  const data = await Promise.resolve(utils.parseAndCheckLogin(ctx, defaultFuncs)(raw));
  const meta = utils.extractUploadMetadata
    ? utils.extractUploadMetadata(data)
    : data?.payload?.metadata?.[0] || null;

  const fbid = pickAttachmentId(meta);
  if (!fbid) {
    const msg = data?.errorDescription || data?.errorSummary || data?.error || "Upload failed: no attachment ID returned";
    throw typeof msg === "string" ? new Error(msg) : msg;
  }

  return String(fbid);
}

function normalizeArgs(a1, a2, a3, a4, a5) {
  if (a1 && typeof a1 === "object") {
    const opts = { ...a1 };
    let replyID = a1.replyToMessageID || a1.replyID || null;
    let cb = null;

    if (typeof a3 === "function") {
      cb = a3;
      if (typeof a4 === "string") replyID = a4;
    } else if (typeof a3 === "string") {
      replyID = a3;
      if (typeof a4 === "function") cb = a4;
    } else if (a3 && typeof a3 === "object") {
      Object.assign(opts, a3);
      if (a3.replyToMessageID || a3.replyID) replyID = a3.replyToMessageID || a3.replyID;
      if (typeof a4 === "function") cb = a4;
    }

    return {
      text: a1.body ?? a1.text ?? "",
      threadID: a2,
      effectInput: a1.effect ?? a1.effectId ?? a1.avatarEffect,
      replyID,
      opts,
      cb,
    };
  }

  let replyID = null;
  let opts = {};
  let cb = null;

  if (typeof a4 === "function") {
    cb = a4;
  } else if (typeof a4 === "string") {
    replyID = a4;
    if (typeof a5 === "function") cb = a5;
  } else if (a4 && typeof a4 === "object") {
    opts = { ...a4 };
    replyID = a4.replyToMessageID || a4.replyID || null;
    if (typeof a5 === "function") cb = a5;
  }

  return {
    text: a1 ?? "",
    threadID: a2,
    effectInput: a3,
    replyID,
    opts,
    cb,
  };
}

function waitForLsAck(ctx, reqId, timeoutMs) {
  if (!ctx.reqCallbacks || typeof ctx.reqCallbacks !== "object") {
    ctx.reqCallbacks = {};
  }

  let timer;
  let waiter;

  const promise = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      if (ctx.reqCallbacks[reqId] === waiter) delete ctx.reqCallbacks[reqId];
      resolve({ ack: "puback_timeout", response: null });
    }, timeoutMs);

    waiter = (err, payload) => {
      clearTimeout(timer);
      if (ctx.reqCallbacks[reqId] === waiter) delete ctx.reqCallbacks[reqId];
      if (err) return reject(err);
      resolve({ ack: "ls_resp", response: payload });
    };

    ctx.reqCallbacks[reqId] = waiter;
  });

  // prevent unhandled rejection if /ls_resp returns before publish callback fires
  promise.catch(() => {});

  return {
    promise,
    cancel() {
      clearTimeout(timer);
      if (ctx.reqCallbacks[reqId] === waiter) delete ctx.reqCallbacks[reqId];
    },
  };
}

module.exports = function (defaultFuncs, api, ctx) {
  function sendAvatarEffect(a1, a2, a3, a4, a5) {
    const { text, threadID, effectInput, replyID, opts, cb } = normalizeArgs(a1, a2, a3, a4, a5);

    let resolvePromise;
    let rejectPromise;
    const resultPromise = new Promise((res, rej) => {
      resolvePromise = res;
      rejectPromise = rej;
    });
    const finish = cb || ((err, data) => (err ? rejectPromise(err) : resolvePromise(data)));

    (async () => {
      if (!ctx?.mqttClient) {
        throw new Error("sendAvatarEffect requires an active MQTT connection");
      }

      const effect = findEffect(effectInput);
      if (!effect) {
        throw new Error(`Unknown avatar effect "${effectInput}". Available: ${Object.keys(EFFECTS).join(", ")}`);
      }

      if (!threadID) {
        throw new Error("threadID is required");
      }

      const mode = String(opts.mode || "gif").toLowerCase();
      if (mode !== "gif" && mode !== "metadata") {
        throw new Error(`Invalid mode "${mode}". Use "gif" or "metadata".`);
      }

      if (utils.antiSuspension?.guardSend) {
        await utils.antiSuspension.guardSend(ctx, "sendAvatarEffect");
      }

      const body = String(text ?? "");
      const hasLinks = /(https?:\/\/|www\.)/i.test(body) ? 1 : 0;
      const otid = nextOtid();
      const versionId = utils.protocolPatcher?.resolveLsVersionId
        ? utils.protocolPatcher.resolveLsVersionId("sendAvatarEffect", VERSION_ID)
        : VERSION_ID;

      let attachmentID = null;
      let taskBody;

      if (mode === "gif") {
        const gifStream = await getGifStream(effect, opts);
        attachmentID = await uploadGif(defaultFuncs, ctx, gifStream);

        taskBody = {
          thread_id: String(threadID),
          otid,
          source: 2097153,
          send_type: 3,
          sync_group: 1,
          mark_thread_read: 0,
          text: body || null,
          initiating_source: 0,
          skip_url_preview_gen: 0,
          text_has_links: hasLinks,
          multitab_env: 0,
          metadata_dataclass: JSON.stringify({
            media_accessibility_metadata: { alt_text: null },
          }),
          attachment_fbids: [attachmentID],
          power_up_style: effect.id,
        };
      } else {
        if (!body.trim()) {
          throw new Error("Message text is required when mode is \"metadata\"");
        }

        taskBody = {
          thread_id: String(threadID),
          otid,
          source: 65537,
          send_type: 1,
          sync_group: 1,
          mark_thread_read: 0,
          text: body,
          initiating_source: 1,
          skip_url_preview_gen: 1,
          text_has_links: hasLinks,
          multitab_env: 0,
          metadata_dataclass: JSON.stringify({
            media_accessibility_metadata: { alt_text: null },
            power_up: { power_up_style: effect.tag },
          }),
          power_up_style: effect.id,
        };
      }

      if (replyID) {
        taskBody.reply_metadata = {
          reply_source_id: String(replyID),
          reply_source_type: 1,
          reply_type: 0,
        };
      }

      ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
      ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;
      const reqId = ctx.wsReqNumber;

      const packet = {
        app_id: APP_ID,
        payload: JSON.stringify({
          tasks: [
            {
              label: "46",
              payload: JSON.stringify(taskBody),
              queue_name: String(threadID),
              task_id: ctx.wsTaskNumber,
              failure_count: null,
            },
          ],
          epoch_id: nextEpoch(),
          version_id: versionId,
          data_trace_id: null,
        }),
        request_id: reqId,
        type: 3,
      };

      const ackWait = waitForLsAck(ctx, reqId, Number(opts.ackTimeoutMs ?? 8000));

      try {
        await new Promise((resolve, reject) => {
          ctx.mqttClient.publish(
            "/ls_req",
            JSON.stringify(packet),
            { qos: 1, retain: false },
            (err) => (err ? reject(err) : resolve())
          );
        });
      } catch (err) {
        ackWait.cancel();
        throw err;
      }

      const { ack, response } = await ackWait.promise;

      const out = {
        ok: true,
        transport: "mqtt",
        label: "46",
        appId: APP_ID,
        versionId,
        mode,
        effect: effect.name,
        powerUpStyle: effect.id,
        style: effect.tag,
        threadID: String(threadID),
        replyToMessageID: replyID ? String(replyID) : null,
        otid,
        messageID: otid,
        attachmentID,
        ack,
      };

      if (response) out.response = response;
      return out;
    })()
      .then((data) => finish(null, data))
      .catch((err) => finish(err));

    return resultPromise;
  }

  sendAvatarEffect.list = () =>
    Object.entries(EFFECTS).map(([slug, item]) => ({
      slug,
      name: item.name,
      id: item.id,
      tag: item.tag,
      ready: fs.existsSync(path.join(ASSETS_DIR, item.file)),
    }));

  sendAvatarEffect.APP_ID = APP_ID;
  sendAvatarEffect.VERSION_ID = VERSION_ID;

  return sendAvatarEffect;
};
