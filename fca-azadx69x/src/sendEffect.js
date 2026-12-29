"use strict";

// Made by @azadx69x

const utils = require("../utils");

const LS_VERSION_ID = "24804310205905615";
const LS_SOURCE = 2097153;

const EFFECTS = Object.freeze({
  love: { name: "love", id: 1, style: "LOVE" },
  gift_wrap: { name: "gift_wrap", id: 2, style: "GIFT_WRAP" },
  celebration: { name: "celebration", id: 3, style: "CELEBRATION" },
  fire: { name: "fire", id: 4, style: "FIRE" },
});

const BY_ID = Object.freeze(Object.values(EFFECTS).reduce((acc, e) => ((acc[e.id] = e), acc), {}));

function resolveEffect(input) {
  if (input == null) return null;
  if (typeof input === "number") return BY_ID[input] || null;
  const key = String(input).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/^\d+$/.test(key)) return BY_ID[Number(key)] || null;
  return EFFECTS[key] || null;
}

function makeOtid() {
  if (utils.generateOfflineThreadingID) return String(utils.generateOfflineThreadingID());
  return String((BigInt(Date.now()) << 22n) | BigInt(Math.floor(Math.random() * 4194304)));
}

module.exports = function (defaultFuncs, api, ctx) {
  function sendEffect(arg1, arg2, arg3, arg4) {
    let effectInput = arg1;
    let body = arg2;
    let threadID = arg3;
    let replyID = null;
    let callback = typeof arg4 === "function" ? arg4 : null;

    if (arg1 && typeof arg1 === "object") {
      effectInput = arg1.effect ?? arg1.effectId;
      body = arg1.body ?? "";
      threadID = arg2;
      replyID = arg1.replyToMessageID || null;
      if (typeof arg3 === "function") {
        callback = arg3;
        if (typeof arg4 === "string") replyID = arg4;
      } else if (typeof arg3 === "string") {
        replyID = arg3;
        callback = typeof arg4 === "function" ? arg4 : null;
      }
    } else if (typeof arg4 === "string") {
      replyID = arg4;
    } else if (arg4 && typeof arg4 === "object") {
      replyID = arg4.replyToMessageID || null;
    }

    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    const done = callback || ((err, data) => (err ? reject(err) : resolve(data)));

    Promise.resolve().then(async () => {
      if (!ctx?.mqttClient) throw new Error("sendEffect: active MQTT connection required");
      const info = resolveEffect(effectInput);
      if (!info) throw new Error(`sendEffect: unknown effect "${effectInput}". Use: ${Object.keys(EFFECTS).join(", ")}`);
      const text = String(body ?? "").trim();
      if (!text) throw new Error("sendEffect: text is required");
      if (!threadID) throw new Error("sendEffect: threadID is required");

      if (utils.antiSuspension?.guardSend) {
        await utils.antiSuspension.guardSend(ctx, "sendEffect");
      }

      const otid = makeOtid();
      const payload = {
        thread_id: String(threadID),
        otid,
        source: LS_SOURCE,
        send_type: 1,
        sync_group: 1,
        text,
        initiating_source: 0,
        skip_url_preview_gen: 1,
        text_has_links: /(https?:\/\/|www\.)/i.test(text) ? 1 : 0,
        multitab_env: 0,
        text_effect_id: info.id,
        power_up_style: info.id,
        metadata_dataclass: JSON.stringify({
          media_accessibility_metadata: { alt_text: null },
          power_up: { power_up_style: info.style },
        }),
      };
      if (replyID) {
        payload.reply_metadata = {
          reply_source_id: String(replyID),
          reply_source_type: 1,
          reply_type: 0,
        };
      }

      ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
      ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;
      const versionId = utils.protocolPatcher?.resolveLsVersionId
        ? utils.protocolPatcher.resolveLsVersionId("sendMessageMqtt", LS_VERSION_ID)
        : LS_VERSION_ID;
      const envelope = {
        app_id: "2220391788200892",
        payload: JSON.stringify({
          tasks: [{
            label: "46",
            payload: JSON.stringify(payload),
            queue_name: String(threadID),
            task_id: ctx.wsTaskNumber,
            failure_count: null,
          }],
          epoch_id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
          version_id: versionId,
          data_trace_id: null,
        }),
        request_id: ctx.wsReqNumber,
        type: 3,
      };

      await new Promise((res, rej) => {
        ctx.mqttClient.publish("/ls_req", JSON.stringify(envelope), { qos: 1, retain: false }, (err) => (err ? rej(err) : res()));
      });
      return { effect: info.name, effectId: info.id, threadID: String(threadID), otid };
    }).then((d) => done(null, d)).catch((e) => done(e));

    return promise;
  }

  sendEffect.list = () => Object.values(EFFECTS).map((e) => ({ ...e }));
  return sendEffect;
};
