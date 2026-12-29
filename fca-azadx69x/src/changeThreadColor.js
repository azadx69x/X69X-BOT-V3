// Made by @azadx69x
"use strict";

const utils = require("../utils");

function toSafeId(val) {
  const num = Number(val);
  return Number.isSafeInteger(num) ? num : String(val);
}

function resolveThemeId(color, threadColors) {
  if (color === null || color === undefined) return color;
  const raw = String(color).trim();
  if (!raw || /^\d+$/.test(raw)) return raw;
  if (threadColors && typeof threadColors === "object") {
    const key = raw.toLowerCase().replace(/\s+/g, "");
    const match = Object.entries(threadColors).find(
      ([k]) => k.toLowerCase().replace(/\s+/g, "") === key
    );
    if (match) return String(match[1]);
  }
  return raw.toLowerCase();
}

function formatGraphErrors(errors, fallback) {
  if (Array.isArray(errors) && errors.length) {
    const e = errors[0];
    return e?.message || e?.description || e?.summary || JSON.stringify(e);
  }
  return errors?.message || errors?.error || (typeof fallback === "string" ? fallback : JSON.stringify(fallback || "Failed to change thread theme"));
}

module.exports = function (defaultFuncs, api, ctx) {
  return function changeThreadColor(color, threadID, callback, options) {
    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    if (callback && typeof callback === "object") {
      options = callback;
      callback = null;
    }
    const opts = options && typeof options === "object" ? options : {};
    const userCb = typeof callback === "function" ? callback : null;

    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      if (userCb) {
        userCb(err);
        return resolveFunc(undefined);
      }
      if (err) rejectFunc(err);
      else resolveFunc();
    };

    const validatedColor = resolveThemeId(color, api.threadColors);

    (async () => {
      // Primary path: LightSpeed MQTT (4-task sequence for AI themes, label "43" for standard themes).
      if (ctx?.mqttClient && typeof ctx.mqttClient.publish === "function" && /^\d+$/.test(String(validatedColor || ""))) {
        try {
          const epochBase = typeof utils.generateOfflineThreadingID === "function"
            ? Number(utils.generateOfflineThreadingID())
            : Date.now() * 1000 + Math.floor(Math.random() * 1000);
          const epochId = Number.isSafeInteger(epochBase) ? epochBase : Date.now() * 1000 + Math.floor(Math.random() * 1000);
          const versionId = utils.protocolPatcher?.resolveLsVersionId
            ? utils.protocolPatcher.resolveLsVersionId("changeThreadColor", "24227364673632991")
            : "24227364673632991";

          const threadKey = toSafeId(threadID);
          const themeFbid = toSafeId(validatedColor);
          const taskSpecs = opts.ai
            ? [
                { label: "1013", queue: JSON.stringify(["ai_generated_theme", String(threadID)]), extra: {} },
                { label: "1037", queue: JSON.stringify(["msgr_custom_thread_theme", String(threadID)]), extra: {} },
                { label: "1028", queue: JSON.stringify(["thread_theme_writer", String(threadID)]), extra: {} },
                { label: "43", queue: "thread_theme", extra: { source: null, payload: null } },
              ]
            : [
                { label: "43", queue: "thread_theme", extra: { source: null, payload: null } },
              ];

          if (!ctx.reqCallbacks || typeof ctx.reqCallbacks !== "object") {
            ctx.reqCallbacks = {};
          }

          let lastReqId = null;
          const packets = taskSpecs.map(({ label, queue, extra }) => {
            ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
            ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;
            lastReqId = ctx.wsReqNumber;
            return {
              app_id: "2220391788200892",
              payload: JSON.stringify({
                epoch_id: epochId,
                tasks: [
                  {
                    failure_count: null,
                    label,
                    payload: JSON.stringify({
                      thread_key: threadKey,
                      theme_fbid: themeFbid,
                      sync_group: 1,
                      ...extra,
                    }),
                    queue_name: queue,
                    task_id: ctx.wsTaskNumber,
                  },
                ],
                version_id: versionId,
              }),
              request_id: lastReqId,
              type: 3,
            };
          });

          let timer;
          const ackPromise = new Promise((res, rej) => {
            timer = setTimeout(() => {
              delete ctx.reqCallbacks[lastReqId];
              res();
            }, 10000);
            ctx.reqCallbacks[lastReqId] = (err) => {
              clearTimeout(timer);
              delete ctx.reqCallbacks[lastReqId];
              if (err) {
                err.fromLsResp = true;
                return rej(err);
              }
              res();
            };
          });
          ackPromise.catch(() => {});

          try {
            for (const pkt of packets) {
              await new Promise((res, rej) => {
                ctx.mqttClient.publish("/ls_req", JSON.stringify(pkt), { qos: 1, retain: false }, (err) =>
                  err ? rej(err) : res()
                );
              });
            }
          } catch (pubErr) {
            clearTimeout(timer);
            delete ctx.reqCallbacks[lastReqId];
            throw pubErr;
          }

          await ackPromise;
          return done();
        } catch (mqttErr) {
          if (mqttErr?.fromLsResp || opts.ai) {
            utils.error("changeThreadColor (mqtt)", mqttErr);
            return done(mqttErr);
          }
          utils.warn("changeThreadColor (mqtt fallback to http):", mqttErr?.message || mqttErr);
        }
      }

      if (opts.ai) {
        return done(new Error("Not connected to MQTT to apply AI theme"));
      }

      // Fallback path for standard themes: GraphQL batch mutation.
      try {
        const form = {
          dpr: 1,
          queries: JSON.stringify({
            o0: {
              doc_id: "1727493033983591",
              query_params: {
                data: {
                  actor_id: ctx.userID,
                  client_mutation_id: "0",
                  source: "SETTINGS",
                  theme_id: validatedColor,
                  thread_id: threadID,
                },
              },
            },
          }),
        };

        const resData = await defaultFuncs
          .post("https://www.facebook.com/api/graphqlbatch/", ctx.jar, form)
          .then(utils.parseAndCheckLogin(ctx, defaultFuncs));

        const last = Array.isArray(resData) ? resData[resData.length - 1] : null;
        const errors = Array.isArray(resData) ? resData[0]?.o0?.errors : null;
        if (last?.error_results > 0 || (Array.isArray(errors) && errors.length > 0)) {
          throw new utils.CustomError(formatGraphErrors(errors, resData));
        }

        return done();
      } catch (err) {
        utils.error("changeThreadColor", err);
        return done(err);
      }
    })();

    return returnPromise;
  };
};
