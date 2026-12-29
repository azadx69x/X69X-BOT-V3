// Made by @azadx69x
"use strict";

const utils = require("../utils");

function parseCoord(val, min, max, label) {
  if (val === null || val === undefined || val === "") {
    throw new Error(`sendLocation: ${label} is required.`);
  }
  const num = Number(val);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new Error(`sendLocation: ${label} must be a valid number between ${min} and ${max}.`);
  }
  return num;
}

function generateOtid() {
  if (typeof utils.generateOfflineThreadingID === "function") {
    return String(utils.generateOfflineThreadingID());
  }
  return String((BigInt(Date.now()) << 22n) | BigInt(Math.floor(Math.random() * 4194304)));
}

/**
 * Normalize arguments for both call styles:
 *   1. sendLocation(lat, lng, threadID, options?, callback?)
 *   2. sendLocation({ latitude, longitude, current?, live?, text?, body?, replyToMessage?, forceHttp? }, threadID, callback?)
 */
function normalizeArgs(arg1, arg2, arg3, arg4, arg5) {
  if (arg1 && typeof arg1 === "object" && !Array.isArray(arg1)) {
    const threadID = arg2;
    let opts = {};
    let callback = null;
    if (typeof arg3 === "function") {
      callback = arg3;
      if (arg4 && typeof arg4 === "object") opts = { ...arg4 };
    } else if (arg3 && typeof arg3 === "object") {
      opts = { ...arg3 };
      if (typeof arg4 === "function") callback = arg4;
    }
    return {
      latitude: arg1.latitude ?? arg1.lat,
      longitude: arg1.longitude ?? arg1.lng ?? arg1.lon ?? arg1.long,
      threadID,
      opts: {
        ...opts,
        current: arg1.current ?? arg1.isCurrent ?? opts.current,
        live: arg1.live ?? arg1.isLive ?? opts.live,
        text: arg1.text ?? arg1.body ?? opts.text ?? opts.body,
        replyToMessage: arg1.replyToMessage ?? opts.replyToMessage,
        forceHttp: arg1.forceHttp ?? opts.forceHttp,
        isGroup: arg1.isGroup ?? opts.isGroup,
      },
      callback,
    };
  }

  let opts = {};
  let callback = null;
  if (typeof arg4 === "function") {
    callback = arg4;
    if (arg5 && typeof arg5 === "object") opts = { ...arg5 };
  } else if (arg4 && typeof arg4 === "object") {
    opts = { ...arg4 };
    if (typeof arg5 === "function") callback = arg5;
  }

  return {
    latitude: arg1,
    longitude: arg2,
    threadID: arg3,
    opts,
    callback,
  };
}

module.exports = function (defaultFuncs, api, ctx) {
  function sendLocation(arg1, arg2, arg3, arg4, arg5) {
    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    const { latitude, longitude, threadID, opts, callback } = normalizeArgs(
      arg1,
      arg2,
      arg3,
      arg4,
      arg5
    );
    const userCallback = typeof callback === "function" ? callback : null;

    let settled = false;
    const done = (err, data) => {
      if (settled) return;
      settled = true;
      if (userCallback) {
        userCallback(err, data);
        // Prevent UnhandledPromiseRejection when caller uses callback style only.
        resolveFunc(err ? undefined : data);
        return;
      }
      if (err) rejectFunc(err);
      else resolveFunc(data);
    };

    (async () => {
      let lat;
      let lng;
      try {
        lat = parseCoord(latitude, -90, 90, "latitude");
        lng = parseCoord(longitude, -180, 180, "longitude");
      } catch (coordErr) {
        return done(coordErr);
      }

      if (!threadID) {
        return done(new Error("sendLocation: threadID is required."));
      }

      const isLive = Boolean(opts.live);
      const isCurrent = opts.current !== undefined ? Boolean(opts.current) : true;
      const body = opts.text != null ? String(opts.text) : "";
      const replyToMessage = opts.replyToMessage ? String(opts.replyToMessage) : null;

      if (utils.antiSuspension?.guardSend) {
        try {
          await utils.antiSuspension.guardSend(ctx, "sendLocation");
        } catch (guardErr) {
          return done(guardErr);
        }
      }

      const otid = generateOtid();

      // Primary path: LightSpeed MQTT SendMessageTask (label 46) with location_data.
      // Note: is_live_location is a community-captured flag (Meta's moving live-location
      // session timer is mobile-app-only and not exposed in mautrix/meta).
      if (!opts.forceHttp && ctx?.mqttClient && typeof ctx.mqttClient.publish === "function") {
        try {
          ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
          ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;

          const taskPayload = {
            thread_id: String(threadID),
            otid,
            source: 2097153,
            send_type: 1,
            sync_group: 1,
            mark_thread_read: 1,
            text: body === "" ? null : body,
            initiating_source: 0,
            skip_url_preview_gen: 1,
            text_has_links: /(https?:\/\/|www\.)/i.test(body) ? 1 : 0,
            multitab_env: 0,
            location_data: {
              coordinates: {
                latitude: lat,
                longitude: lng,
              },
              is_current_location: isCurrent,
              is_live_location: isLive,
            },
          };

          if (replyToMessage) {
            taskPayload.reply_metadata = {
              reply_source_id: replyToMessage,
              reply_source_type: 1,
              reply_type: 0,
            };
          }

          const versionId = utils.protocolPatcher?.resolveLsVersionId
            ? utils.protocolPatcher.resolveLsVersionId("sendLocation", "24804310205905615")
            : "24804310205905615";

          const content = {
            app_id: "2220391788200892",
            payload: JSON.stringify({
              data_trace_id: null,
              epoch_id: (BigInt(Date.now()) << 22n).toString(),
              tasks: [
                {
                  failure_count: null,
                  label: "46",
                  payload: JSON.stringify(taskPayload),
                  queue_name: String(threadID),
                  task_id: ctx.wsTaskNumber,
                },
              ],
              version_id: versionId,
            }),
            request_id: ctx.wsReqNumber,
            type: 3,
          };

          await new Promise((res, rej) => {
            ctx.mqttClient.publish(
              "/ls_req",
              JSON.stringify(content),
              { qos: 1, retain: false },
              (err) => (err ? rej(err) : res())
            );
          });

          return done(null, {
            ok: true,
            transport: "mqtt",
            label: "46",
            threadID: String(threadID),
            messageID: otid,
            location: {
              latitude: lat,
              longitude: lng,
              current: isCurrent,
              live: isLive,
            },
          });
        } catch (mqttErr) {
          utils.warn?.(`sendLocation: MQTT failed (${mqttErr.message || mqttErr}), falling back to HTTP`);
        }
      }

      // Fallback path: legacy HTTP messaging/send/ with location_attachment.
      // Note: legacy HTTP supports static/current location pins only (no live flag).
      const form = {
        client: "mercury",
        action_type: "ma-type:user-generated-message",
        author: "fbid:" + ctx.userID,
        timestamp: Date.now(),
        timestamp_absolute: "Today",
        timestamp_relative:
          typeof utils.generateTimestampRelative === "function"
            ? utils.generateTimestampRelative()
            : "0:00",
        timestamp_time_passed: "0",
        is_unread: false,
        is_cleared: false,
        is_forward: false,
        is_filtered_content: false,
        is_filtered_content_bh: false,
        is_filtered_content_account: false,
        is_filtered_content_quasar: false,
        is_filtered_content_invalid_app: false,
        is_spoof_warning: false,
        source: "source:chat:web",
        "source_tags[0]": "source:chat",
        body,
        html_body: false,
        ui_push_phase: "V3",
        status: "0",
        offline_threading_id: otid,
        message_id: otid,
        threading_id:
          typeof utils.generateThreadingID === "function"
            ? utils.generateThreadingID(ctx.clientID)
            : `<${otid}@mail.facebook.com>`,
        "ephemeral_ttl_mode:": "0",
        manual_retry_cnt: "0",
        signatureID:
          typeof utils.getSignatureID === "function" ? utils.getSignatureID() : "",
        has_attachment: false,
        "location_attachment[coordinates][latitude]": lat,
        "location_attachment[coordinates][longitude]": lng,
        "location_attachment[is_current_location]": isCurrent,
      };

      const isSingleUser =
        typeof opts.isGroup === "boolean" ? !opts.isGroup : String(threadID).length === 15;
      if (isSingleUser) {
        form["specific_to_list[0]"] = "fbid:" + threadID;
        form["specific_to_list[1]"] = "fbid:" + ctx.userID;
        form["other_user_fbid"] = threadID;
      } else {
        form["thread_fbid"] = threadID;
      }

      if (replyToMessage) {
        form["replied_to_message_id"] = replyToMessage;
      }

      try {
        const res = await defaultFuncs
          .post("https://www.facebook.com/messaging/send/", ctx.jar, form)
          .then(utils.parseAndCheckLogin(ctx, defaultFuncs));

        if (!res) throw new Error("sendLocation: empty HTTP response");
        if (res.error) throw res;

        const action =
          res.payload && Array.isArray(res.payload.actions) && res.payload.actions[0];

        return done(null, {
          ok: true,
          transport: "http",
          threadID: String((action && action.thread_fbid) || threadID),
          messageID: String((action && action.message_id) || otid),
          liveFallback: isLive,
          location: {
            latitude: lat,
            longitude: lng,
            current: isCurrent,
            live: false,
          },
        });
      } catch (err) {
        utils.error("sendLocation", err);
        return done(err);
      }
    })();

    return returnPromise;
  }

  function sendLiveLocation(arg1, arg2, arg3, arg4, arg5) {
    if (arg1 && typeof arg1 === "object" && !Array.isArray(arg1)) {
      return sendLocation({ ...arg1, live: true, current: arg1.current ?? true }, arg2, arg3, arg4);
    }

    if (typeof arg4 === "function") {
      const mergedOpts =
        arg5 && typeof arg5 === "object"
          ? { ...arg5, live: true, current: arg5.current ?? true }
          : { live: true, current: true };
      return sendLocation(arg1, arg2, arg3, mergedOpts, arg4);
    }

    const mergedOpts =
      arg4 && typeof arg4 === "object"
        ? { ...arg4, live: true, current: arg4.current ?? true }
        : { live: true, current: true };
    return sendLocation(arg1, arg2, arg3, mergedOpts, arg5);
  }

  return { sendLocation, sendLiveLocation };
};
