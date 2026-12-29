// Made by @azadx69x
"use strict";

const utils = require("../utils");

function toSafeId(val) {
  const num = Number(val);
  return Number.isSafeInteger(num) ? num : String(val);
}

function normalizeOptions(options) {
  if (!options) return { optionMap: {}, optionTexts: [] };
  if (Array.isArray(options)) {
    const texts = options
      .map((item) => String(item ?? "").trim())
      .filter(Boolean);
    const map = {};
    for (const t of texts) map[t] = false;
    return { optionMap: map, optionTexts: texts };
  }
  if (typeof options === "object") {
    const texts = [];
    const map = {};
    for (const key of Object.keys(options)) {
      const clean = String(key).trim();
      if (!clean) continue;
      texts.push(clean);
      map[clean] = Boolean(options[key]);
    }
    return { optionMap: map, optionTexts: texts };
  }
  return { optionMap: {}, optionTexts: [] };
}

module.exports = function (defaultFuncs, api, ctx) {
  return function createPoll(title, threadID, options, callback, opts) {
    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    if (typeof options === "function") {
      opts = callback;
      callback = options;
      options = null;
    } else if (typeof callback === "object" && callback !== null) {
      opts = callback;
      callback = null;
    }

    const userCallback = typeof callback === "function" ? callback : null;
    const config = opts && typeof opts === "object" ? opts : {};

    let settled = false;
    const done = (err, data) => {
      if (settled) return;
      settled = true;
      if (userCallback) {
        userCallback(err, data);
        // Prevent UnhandledPromiseRejection when caller uses callback style only.
        if (err) resolveFunc(undefined);
        else resolveFunc(data);
        return;
      }
      if (err) rejectFunc(err);
      else resolveFunc(data);
    };

    (async () => {
      const questionText = String(title ?? "").trim();
      if (!questionText) {
        return done(new Error("createPoll: title is required."));
      }
      if (!threadID) {
        return done(new Error("createPoll: threadID is required."));
      }

      const { optionMap, optionTexts } = normalizeOptions(options);

      if (utils.antiSuspension?.guardSend) {
        try {
          await utils.antiSuspension.guardSend(ctx, "createPoll");
        } catch (guardErr) {
          return done(guardErr);
        }
      }

      // Primary path: LightSpeed MQTT CreatePollTask (label 163, queue "poll_creation").
      // Verified against mautrix/meta socket.CreatePollTask schema (int64 thread_key).
      if (!config.forceHttp && ctx?.mqttClient && typeof ctx.mqttClient.publish === "function") {
        try {
          ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
          ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;

          const taskPayload = {
            question_text: questionText,
            thread_key: toSafeId(threadID),
            options: optionTexts,
            sync_group: Number(config.syncGroup ?? 1),
          };

          const epochId =
            typeof utils.generateOfflineThreadingID === "function"
              ? Number(utils.generateOfflineThreadingID())
              : Date.now() * 1000 + Math.floor(Math.random() * 1000);

          const versionId = utils.protocolPatcher?.resolveLsVersionId
            ? utils.protocolPatcher.resolveLsVersionId("createPoll", "34195258046739157")
            : "34195258046739157";

          const reqId = ctx.wsReqNumber;
          const content = {
            app_id: "2220391788200892",
            payload: JSON.stringify({
              data_trace_id: null,
              epoch_id: Number.isSafeInteger(epochId) ? epochId : Date.now() * 1000 + Math.floor(Math.random() * 1000),
              tasks: [
                {
                  failure_count: null,
                  label: "163",
                  payload: JSON.stringify(taskPayload),
                  queue_name: "poll_creation",
                  task_id: ctx.wsTaskNumber,
                },
              ],
              version_id: versionId,
            }),
            request_id: reqId,
            type: 3,
          };

          if (!ctx.reqCallbacks || typeof ctx.reqCallbacks !== "object") {
            ctx.reqCallbacks = {};
          }

          let lsRespWaiter;
          let lsRespTimer;
          const lsRespPromise = new Promise((res, rej) => {
            const timeoutMs = Number(config.ackTimeoutMs ?? 12000);
            lsRespTimer = setTimeout(() => {
              delete ctx.reqCallbacks[reqId];
              res({ ack: "puback_timeout", response: null });
            }, timeoutMs);
            lsRespWaiter = (err, payload) => {
              clearTimeout(lsRespTimer);
              if (ctx.reqCallbacks[reqId] === lsRespWaiter) delete ctx.reqCallbacks[reqId];
              if (err) {
                err.fromLsResp = true;
                return rej(err);
              }
              res({ ack: "ls_resp", response: payload });
            };
            ctx.reqCallbacks[reqId] = lsRespWaiter;
          });
          // Prevent unhandled rejection if /ls_resp rejects before publish callback settles
          lsRespPromise.catch(() => {});

          try {
            await new Promise((res, rej) => {
              ctx.mqttClient.publish(
                "/ls_req",
                JSON.stringify(content),
                { qos: 1, retain: false },
                (err) => (err ? rej(err) : res())
              );
            });
          } catch (pubErr) {
            clearTimeout(lsRespTimer);
            if (ctx.reqCallbacks[reqId] === lsRespWaiter) delete ctx.reqCallbacks[reqId];
            throw pubErr;
          }

          const ackInfo = await lsRespPromise;

          return done(null, {
            ok: true,
            transport: "mqtt",
            label: "163",
            ack: ackInfo.ack,
            question: questionText,
            threadID: String(threadID),
            options: optionTexts,
            ...(ackInfo.response ? { response: ackInfo.response } : {}),
          });
        } catch (mqttErr) {
          if (mqttErr && mqttErr.fromLsResp) {
            return done(mqttErr);
          }
          utils.warn?.(`createPoll: MQTT failed (${mqttErr.message || mqttErr}), falling back to HTTP`);
        }
      }

      // Legacy web fallback (note: Facebook returns status:"failure" on threads where
      // the old /messaging/group_polling/create_poll/ endpoint is deprecated or disabled).
      const form = {
        target_id: threadID,
        question_text: questionText,
      };

      let ind = 0;
      for (const opt of optionTexts) {
        form["option_text_array[" + ind + "]"] = opt;
        form["option_is_selected_array[" + ind + "]"] = optionMap[opt] ? "1" : "0";
        ind++;
      }

      try {
        const res = await defaultFuncs
          .post(
            "https://www.facebook.com/messaging/group_polling/create_poll/?dpr=1",
            ctx.jar,
            form
          )
          .then(utils.parseAndCheckLogin(ctx, defaultFuncs));

        if (!res || !res.payload || res.payload.status !== "success") {
          throw res || new Error("createPoll: empty HTTP response");
        }

        return done(null, {
          ok: true,
          transport: "http",
          question: questionText,
          threadID: String(threadID),
          options: optionTexts,
        });
      } catch (err) {
        utils.error("createPoll", err);
        return done(err);
      }
    })();

    return returnPromise;
  };
};
