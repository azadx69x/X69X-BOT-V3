/* fca-azadx69x - MQTT ListenMqttPro */
"use strict";
// made by @Azadx69x

var utils = require("../utils");
var log = require("npmlog");
var mqtt = require("mqtt");
var websocket = require("websocket-stream");
var _httpsProxyAgentPkg = require("https-proxy-agent");
var HttpsProxyAgent = _httpsProxyAgentPkg.HttpsProxyAgent || _httpsProxyAgentPkg;
const EventEmitter = require("events");
const fs = require("fs");
const path = require("path");

const checkpoint = require("../checkpoint");
const session = require("../session");

var identity = function () {};
var getSeqID = function () {};
const MQTT_KEEPALIVE_SECONDS = 60;

var topics = [
  "/legacy_web",
  "/webrtc",
  "/rtc_multi",
  "/onevc",
  "/br_sr",
  "/sr_res",
  "/t_ms",
  "/thread_typing",
  "/orca_typing_notifications",
  "/notify_disconnect",
  "/orca_presence",
  "/inbox",
  "/mercury",
  "/messaging_events",
  "/orca_message_notifications",
  "/pp",
  "/webrtc_response",
  "/ls_resp",
];

/* Helpers */

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getRandomUserAgent(ctx) {
  return utils.antiSuspension.fingerprintFor(ctx).userAgent;
}

const MAX_RECONNECT_ATTEMPTS = 8;
const RATE_LIMIT_RETRY_DELAY = 10 * 60 * 1000;
const SUSPENSION_STATES = new Map();
const SESSION_LOGS = new Map();

function clearReconnectTimer(ctx) {
  if (!ctx?._proReconnectTimer) return;
  clearTimeout(ctx._proReconnectTimer);
  ctx._proReconnectTimer = null;
}

function resetReconnectState(ctx) {
  clearReconnectTimer(ctx);
  if (ctx) ctx._proReconnectAttempts = 0;
}

function reconnectDelay(attempt) {
  const base = Math.min(20000 * Math.pow(2, attempt), 600000);
  return base + getRandomInt(2000, 10000);
}

function isActive(ctx, epoch) {
  if (!ctx || ctx.loggedIn === false || ctx._fatal || ctx._checkpointBlocked) return false;
  if (typeof epoch === "number" && (ctx._listenerEpoch || 0) !== epoch) return false;
  return true;
}

function scheduleReconnect(ctx, cbRef, epoch) {
  if (!isActive(ctx, epoch) || ctx._proReconnectTimer) return;

  const attempts = ctx._proReconnectAttempts || 0;
  if (attempts >= MAX_RECONNECT_ATTEMPTS) {
    log.error("listenMqttPro", "giving up after " + attempts + " reconnect attempts");
    ctx.loggedIn = false;
    ctx._fatal = "reconnect_exhausted";
    cbRef.fn({
      type: "stop_listen",
      error: "listenMqttPro reconnect limit reached",
      fatal: true,
      source: "listenMqttPro",
    });
    cbRef.silence();
    return;
  }

  const wait = reconnectDelay(attempts);
  ctx._proReconnectAttempts = attempts + 1;
  logSessionEvent(ctx.userID, `Reconnecting in ${Math.round(wait / 1000)}s (attempt ${ctx._proReconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
  log.info("listenMqttPro", `reconnecting in ${Math.round(wait / 1000)}s (attempt ${ctx._proReconnectAttempts})`);

  ctx._proReconnectTimer = setTimeout(() => {
    ctx._proReconnectTimer = null;
    if (isActive(ctx, epoch)) getSeqID(epoch);
  }, wait);
}

function isRateLimitError(error) {
  let text;
  try {
    text = JSON.stringify(error || "").toLowerCase();
  } catch {
    text = String(error || "").toLowerCase();
  }
  return text.includes("1675004") || text.includes("rate limit exceeded");
}

function makeCallbackRef(fn) {
  return { fn: fn || identity, silence() { this.fn = identity; } };
}

function logSessionEvent(userID, event) {
  if (!SESSION_LOGS.has(userID)) {
    SESSION_LOGS.set(userID, []);
  }
  const logs = SESSION_LOGS.get(userID);
  logs.push({
    timestamp: Date.now(),
    event: event,
    time: new Date().toISOString(),
  });
  
  if (logs.length > 100) logs.shift(); 
  log.info("listenMqttPro", `[${userID}] ${event}`);
}

async function handleFatalState(ctx, err, cbRef) {
  let info = null;
  try {
    const res = err && (err.res || err.response || err);
    info = checkpoint.detect(res, utils.getAppState(ctx.jar), ctx.userID);
  } catch (e) {
    info = null;
  }

  const errText = `${err?.error || ""} ${err?.message || ""} ${err?.errorDescription || ""}`.toLowerCase();
  const isMultipleSessions = /can't create multiple sessions|multiple sessions|we added a restriction/.test(errText);
  const isAutoBehavior = /automated behavior|account suspended|account locked/.test(errText);
  if (!info && (isMultipleSessions || isAutoBehavior)) {
    info = {
      checkpoint: true,
      type: isMultipleSessions ? "multiple_sessions_restriction" : "automated_behavior",
      label: isMultipleSessions
        ? "Account restricted — You can't create multiple sessions"
        : "Automated behavior warning",
      severity: "blocked",
      bypassable: false,
    };
  }

  const notLoggedIn =
    err && (err.error === "Not logged in" || err.error === "Not logged in." || err.error === 1357001 || err.error === 1357053);

  if (!info && !notLoggedIn) return false;

  if (info) {
    checkpoint.report(info, utils);
    logSessionEvent(ctx.userID, `CHECKPOINT DETECTED: ${info.type} - ${info.label}`);
    
    SUSPENSION_STATES.set(ctx.userID, {
      type: info.type,
      timestamp: Date.now(),
      label: info.label,
      severity: info.severity,
      message: info.message,
      checkpointUrl: info.checkpointUrl,
    });
  }

  const fatal =
    !info ||
    info.severity === "blocked" ||
    info.type === "automated_behavior" ||
    info.type === "multiple_sessions_restriction" ||
    info.type === "account_suspended" ||
    info.type === "account_locked";

  if (!fatal) return false;

  ctx._fatal = info ? info.type : "not_logged_in";
  ctx._checkpointBlocked = true;
  ctx.loggedIn = false;
  if (typeof ctx._stopLifecycle === "function") {
    try { ctx._stopLifecycle(); } catch (_) {}
  }
  resetReconnectState(ctx);

  logSessionEvent(ctx.userID, `FATAL STATE: ${ctx._fatal}`);

  await new Promise((resolve) => teardownMqtt(ctx, resolve));

  if (info && (info.type === "account_suspended" || info.type === "account_locked")) {
    try {
      await session.handleSuspension(info, {
        jar: ctx.jar,
        ctx,
        globalOptions: ctx.globalOptions,
        onSuspended: ctx.onSuspended,
      });
      logSessionEvent(ctx.userID, "Suspension handler completed");
    } catch (e) {
      log.error("listenMqttPro", "suspension handler failed: " + e.message);
      logSessionEvent(ctx.userID, `Suspension handler error: ${e.message}`);
    }
  } else {
    // Do NOT wipe local cookies/session on non-suspension fatal states.
    logSessionEvent(ctx.userID, "Listener stopped due to fatal state; session preserved");
  }

  cbRef.fn(
    Object.assign(
      {
        type: "stop_listen",
        error: info ? info.label : "Not logged in",
        fatal: true,
        suspended: !!info,
        suspensionType: info ? info.type : null,
        sessionLogs: SESSION_LOGS.get(ctx.userID) || [],
      },
      info || {}
    )
  );
  cbRef.silence();
  return true;
}

function teardownMqtt(ctx, done, isLogout = false) {
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    done();
  };

  clearReconnectTimer(ctx);
  if (ctx && ctx._proTmsTimeout) {
    clearTimeout(ctx._proTmsTimeout);
    ctx._proTmsTimeout = null;
  }

  const client = ctx && ctx.mqttClient;
  if (!client) return finish();

  client._fcaTornDown = true;
  ctx.mqttClient = null;
  if (global.mqttClient === client) global.mqttClient = null;

  try {
    client.removeAllListeners("message");
    client.removeAllListeners("error");
    client.removeAllListeners("connect");
    client.removeAllListeners("close");
    client.removeAllListeners("reconnect");
    client.removeAllListeners("offline");
    client.removeAllListeners("end");

    // Only publish unsubscribe / /browser_close during an explicit logout.
    if (isLogout) {
      try {
        topics.forEach((topic) => client.unsubscribe(topic, () => {}));
      } catch (e) {}
      try {
        client.publish("/browser_close", "{}", { qos: 0 });
      } catch (e) {}
    }

    const forceKillTimer = setTimeout(() => {
      try {
        client.end(true);
      } catch (e) {}
      finish();
    }, 3000);
    if (typeof forceKillTimer.unref === "function") forceKillTimer.unref();

    client.end(true, () => {
      clearTimeout(forceKillTimer);
      finish();
    });
  } catch (e) {
    finish();
  }
}

/* Pro listener */

function listenMqttPro(defaultFuncs, api, ctx, cbRef, epoch) {
  const myEpoch = typeof epoch === "number" ? epoch : (ctx?._listenerEpoch || 0);
  if (!isActive(ctx, myEpoch)) {
    log.info("listenMqttPro", "not starting — session is closed or superseded");
    return;
  }

  // Never allow two live MQTT sockets at the same time on one ctx.
  if (ctx.mqttClient) {
    teardownMqtt(ctx, () => {});
  }

  logSessionEvent(ctx.userID, "MQTT connection starting");

  var chatOn = ctx.globalOptions.online;
  var foreground = false;

  if (!ctx._sessionUserAgent) {
    const fp = utils.antiSuspension.fingerprintFor(ctx);
    ctx._sessionUserAgent = ctx.globalOptions.userAgent || fp.userAgent;
  }

  // Reuse pinned per-account mqttSessionID & clientID across reconnects.
  const deviceProfile =
    typeof utils.antiSuspension?.getDeviceProfile === "function"
      ? utils.antiSuspension.getDeviceProfile(ctx.userID, ctx.region)
      : null;
  var sessionID =
    ctx.mqttSessionID ||
    (deviceProfile && deviceProfile.mqttSessionID) ||
    Math.floor(Math.random() * 9007199254740991) + 1;
  ctx.mqttSessionID = sessionID;
  var GUID = utils.getGUID();
  var clientID = ctx.clientID || (deviceProfile && deviceProfile.clientID) || GUID;
  ctx.clientID = clientID;

  const username = {
    u: ctx.userID,
    s: sessionID,
    chat_on: chatOn,
    fg: foreground,
    d: clientID,
    ct: "websocket",
    aid: ctx.mqttAppID || "219994525426954",
    aids: null,
    mqtt_sid: "",
    cp: 3,
    ecp: 10,
    st: [],
    pm: [],
    dc: "",
    no_auto_fg: true,
    gas: null,
    pack: [],
    p: null,
    php_override: "",
    fb_dtsg: ctx.fb_dtsg || null,
    a: ctx.globalOptions.userAgent || ctx._sessionUserAgent || utils.antiSuspension.fingerprintFor(ctx).userAgent,
  };

  // Send a clean RFC 6265 Cookie header (name=value only, no Domain/Path/Expires attributes).
  var cookies = utils.getCookieHeader(ctx.jar, "https://www.messenger.com");

  const region = ctx.region ? `region=${ctx.region.toLowerCase()}&` : "";
  const host = `wss://edge-chat.messenger.com/chat?${region}sid=${sessionID}&cid=${clientID}`;

  const options = {
    clientId: "mqttwsclient",
    protocolId: "MQIsdp",
    protocolVersion: 3,
    username: JSON.stringify(username),
    clean: true,
    wsOptions: {
      headers: utils.antiSuspension.buildWebSocketHeaders(ctx, host, cookies),
      origin: "https://www.messenger.com",
      protocolVersion: 13,
      binaryType: "arraybuffer",
    },
    keepalive: MQTT_KEEPALIVE_SECONDS,
    reschedulePings: true,
    reconnectPeriod: 0,
    connectTimeout: 60000,
  };

  if (typeof ctx.globalOptions.proxy != "undefined")
    options.wsOptions.agent = new HttpsProxyAgent(ctx.globalOptions.proxy);

  let client;
  try {
    client = new mqtt.Client((_) => websocket(host, options.wsOptions), options);
    ctx.mqttClient = client;
    global.mqttClient = client;
    logSessionEvent(ctx.userID, "MQTT client created successfully");
  } catch (e) {
    log.error("listenMqttPro", "failed to create MQTT client: " + (e.message || e));
    logSessionEvent(ctx.userID, `MQTT client creation failed: ${e.message}`);
    cbRef.fn({
      type: "connection_error",
      error: "listenMqttPro client creation failed",
      message: e?.message || "Unable to create MQTT client",
      source: "listenMqttPro",
      transient: true,
    });
    scheduleReconnect(ctx, cbRef, myEpoch);
    return;
  }

  const reportConnectionFailure = (message, err) => {
    cbRef.fn({
      type: "connection_error",
      error: message,
      message: err?.message || message,
      source: "listenMqttPro",
      transient: true,
    });
  };

  client.on("error", function (err) {
    if (client._fcaTornDown || !isActive(ctx, myEpoch)) return;
    log.error("listenMqttPro", "MQTT error: " + (err.message || err));
    logSessionEvent(ctx.userID, `MQTT error: ${err.message}`);
    reportConnectionFailure("listenMqttPro MQTT error", err);
    teardownMqtt(ctx, () => scheduleReconnect(ctx, cbRef, myEpoch));
  });

  client.on("connect", function () {
    if (client._fcaTornDown || !isActive(ctx, myEpoch)) {
      teardownMqtt(ctx, () => {});
      return;
    }

    resetReconnectState(ctx);
    logSessionEvent(ctx.userID, "MQTT connected successfully");

    topics.forEach((topicsub) => {
      try {
        client.subscribe(topicsub);
      } catch (e) {}
    });

    var topic;
    var queue = {
      sync_api_version: 10,
      max_deltas_able_to_process: 1000,
      delta_batch_size: 500,
      encoding: "JSON",
      entity_fbid: ctx.userID,
    };

    if (ctx.syncToken) {
      topic = "/messenger_sync_get_diffs";
      queue.last_seq_id = ctx.lastSeqId;
      queue.sync_token = ctx.syncToken;
    } else {
      topic = "/messenger_sync_create_queue";
      queue.initial_titan_sequence_id = ctx.lastSeqId;
      queue.device_params = null;
    }

    try {
      ctx.mqttClient.publish(topic, JSON.stringify(queue), { qos: 1, retain: false });
      logSessionEvent(ctx.userID, `Published to topic: ${topic}`);
    } catch (e) {
      log.error("listenMqttPro", "publish error: " + (e.message || e));
      logSessionEvent(ctx.userID, `Publish error: ${e.message}`);
    }

    if (ctx._proTmsTimeout) clearTimeout(ctx._proTmsTimeout);
    var rTimeout = setTimeout(function () {
      if (client._fcaTornDown || !isActive(ctx, myEpoch)) return;
      logSessionEvent(ctx.userID, "Connection timeout - reconnecting");
      reportConnectionFailure("listenMqttPro connection timeout");
      teardownMqtt(ctx, () => scheduleReconnect(ctx, cbRef, myEpoch));
    }, 60000);
    ctx._proTmsTimeout = rTimeout;

    ctx.tmsWait = function () {
      if (ctx._proTmsTimeout) {
        clearTimeout(ctx._proTmsTimeout);
        ctx._proTmsTimeout = null;
      }
      if (ctx.globalOptions.emitReady) {
        cbRef.fn(null, { type: "ready", error: null });
        logSessionEvent(ctx.userID, "Ready event emitted");
      }
      delete ctx.tmsWait;
    };
  });

  ctx.mqttClient.on("message", function (topic, message) {
    if (client._fcaTornDown || !isActive(ctx, myEpoch)) return;

    var jsonMessage;
    try {
      jsonMessage = JSON.parse(message);
    } catch (ex) {
      return log.error("listenMqttPro", "parse error: " + (ex.message || ex));
    }

    if (topic === "/t_ms") {
      if (typeof ctx.tmsWait == "function") ctx.tmsWait();

      if (jsonMessage.firstDeltaSeqId && jsonMessage.syncToken) {
        ctx.lastSeqId = jsonMessage.firstDeltaSeqId;
        ctx.syncToken = jsonMessage.syncToken;
      }
      if (jsonMessage.lastIssuedSeqId) ctx.lastSeqId = parseInt(jsonMessage.lastIssuedSeqId);

      for (var i in jsonMessage.deltas) {
        try {
          parseDelta(defaultFuncs, api, ctx, cbRef, { delta: jsonMessage.deltas[i] });
        } catch (deltaErr) {
          log.error("listenMqttPro", "parseDelta error: " + (deltaErr.message || deltaErr));
        }
      }
    } else if (topic === "/thread_typing" || topic === "/orca_typing_notifications") {
      if (jsonMessage.sender_fbid == null) return;
      cbRef.fn(null, {
        type: "typ",
        isTyping: !!jsonMessage.state,
        from: jsonMessage.sender_fbid.toString(),
        threadID: utils.formatID((jsonMessage.thread || jsonMessage.sender_fbid).toString()),
      });
    } else if (topic === "/orca_presence") {
      if (!ctx.globalOptions.updatePresence && Array.isArray(jsonMessage.list)) {
        for (var j in jsonMessage.list) {
          var data = jsonMessage.list[j];
          if (!data || data["u"] == null) continue;
          cbRef.fn(null, {
            type: "presence",
            userID: data["u"].toString(),
            timestamp: data["l"] * 1000,
            statuses: data["p"],
          });
        }
      }
    } else if (topic === "/ls_resp") {
      const reqId = jsonMessage.request_id;
      if (reqId === undefined || reqId === null) return;
      let respPayload = jsonMessage.payload;
      if (typeof respPayload === "string") {
        try { respPayload = JSON.parse(respPayload); } catch (_) {}
      }
      const errMsg = respPayload && (respPayload.error || respPayload.errorMessage || null);
      const errObj = errMsg ? { error: errMsg, requestID: reqId, payload: respPayload } : null;

      if (ctx.reqCallbacks && typeof ctx.reqCallbacks[reqId] === "function") {
        const fn = ctx.reqCallbacks[reqId];
        delete ctx.reqCallbacks[reqId];
        try { fn(errObj, respPayload); } catch (_) {}
      }
      if (ctx.callback_Task && ctx.callback_Task[reqId]) {
        const entry = ctx.callback_Task[reqId];
        delete ctx.callback_Task[reqId];
        const fn = typeof entry === "function" ? entry : entry.callback;
        if (typeof fn === "function") {
          try { fn(errObj, respPayload); } catch (_) {}
        }
      }
      if (ctx.tasks instanceof Map && ctx.tasks.has(reqId)) {
        const entry = ctx.tasks.get(reqId);
        ctx.tasks.delete(reqId);
        const fn = typeof entry === "function" ? entry : entry?.callback;
        if (typeof fn === "function") {
          try { fn(errObj, respPayload); } catch (_) {}
        }
      }
    }
  });

  client.on("close", function () {
    if (client._fcaTornDown || !isActive(ctx, myEpoch)) return;
    log.warn("listenMqttPro", "MQTT connection closed; scheduling reconnect");
    logSessionEvent(ctx.userID, "MQTT connection closed");
    reportConnectionFailure("listenMqttPro connection closed");
    // A clean WebSocket close does not always emit MQTT's error event.
    // Reuse the guarded reconnect path instead of stopping silently or double-reconnecting.
    teardownMqtt(ctx, () => scheduleReconnect(ctx, cbRef, myEpoch));
  });
}

/* Delta parsing */

function parseDelta(defaultFuncs, api, ctx, cbRef, v) {
  const globalCallback = (...args) => cbRef.fn(...args);

  if (v.delta.class == "NewMessage") {
    if (ctx.globalOptions.pageID && ctx.globalOptions.pageID != v.queue) return;

    (function resolveAttachmentUrl(i) {
      if (i == (v.delta.attachments || []).length) {
        let fmtMsg;
        try {
          fmtMsg = utils.formatDeltaMessage(v);
        } catch (err) {
          return globalCallback({
            error: "Problem parsing message object.",
            detail: err,
            res: v,
            type: "parse_error",
          });
        }
        if (fmtMsg && ctx.globalOptions.autoMarkDelivery)
          markDelivery(ctx, api, fmtMsg.threadID, fmtMsg.messageID);

        return !ctx.globalOptions.selfListen &&
          (fmtMsg.senderID === ctx.i_userID || fmtMsg.senderID === ctx.userID)
          ? undefined
          : globalCallback(null, fmtMsg);
      }
      if (v.delta.attachments[i].mercury.attach_type == "photo") {
        api.resolvePhotoUrl(v.delta.attachments[i].fbid, (err, url) => {
          if (!err) v.delta.attachments[i].mercury.metadata.url = url;
          return resolveAttachmentUrl(i + 1);
        });
      } else return resolveAttachmentUrl(i + 1);
    })(0);
  }

  if (v.delta.class == "ClientPayload") {
    var clientPayload = utils.decodeClientPayload(v.delta.payload);
    if (clientPayload && clientPayload.deltas) {
      for (var i in clientPayload.deltas) {
        var delta = clientPayload.deltas[i];
        if (delta.deltaMessageReaction && !!ctx.globalOptions.listenEvents) {
          globalCallback(null, {
            type: "message_reaction",
            threadID: (
              delta.deltaMessageReaction.threadKey.threadFbId ||
              delta.deltaMessageReaction.threadKey.otherUserFbId
            ).toString(),
            messageID: delta.deltaMessageReaction.messageId,
            reaction: delta.deltaMessageReaction.reaction,
            senderID: delta.deltaMessageReaction.senderId.toString(),
            userID: delta.deltaMessageReaction.userId.toString(),
          });
        } else if (delta.deltaRecallMessageData && !!ctx.globalOptions.listenEvents) {
          globalCallback(null, {
            type: "message_unsend",
            threadID: (
              delta.deltaRecallMessageData.threadKey.threadFbId ||
              delta.deltaRecallMessageData.threadKey.otherUserFbId
            ).toString(),
            messageID: delta.deltaRecallMessageData.messageID,
            senderID: delta.deltaRecallMessageData.senderID.toString(),
            deletionTimestamp: delta.deltaRecallMessageData.deletionTimestamp,
            timestamp: delta.deltaRecallMessageData.timestamp,
          });
        } else if (delta.deltaMessageReply) {
          var mdata =
            delta.deltaMessageReply.message === undefined
              ? []
              : delta.deltaMessageReply.message.data === undefined
                ? []
                : delta.deltaMessageReply.message.data.prng === undefined
                  ? []
                  : JSON.parse(delta.deltaMessageReply.message.data.prng);
          var m_id = mdata.map((u) => u.i);
          var m_offset = mdata.map((u) => u.o);
          var m_length = mdata.map((u) => u.l);

          var mentions = {};
          for (var k = 0; k < m_id.length; k++)
            mentions[m_id[k]] = (delta.deltaMessageReply.message.body || "").substring(
              m_offset[k],
              m_offset[k] + m_length[k]
            );

          var callbackToReturn = {
            type: "message_reply",
            threadID: (
              delta.deltaMessageReply.message.messageMetadata.threadKey.threadFbId ||
              delta.deltaMessageReply.message.messageMetadata.threadKey.otherUserFbId
            ).toString(),
            messageID: delta.deltaMessageReply.message.messageMetadata.messageId,
            senderID: delta.deltaMessageReply.message.messageMetadata.actorFbId.toString(),
            attachments: (delta.deltaMessageReply.message.attachments || [])
              .map(function (att) {
                var mercury = JSON.parse(att.mercuryJSON);
                Object.assign(att, mercury);
                return att;
              })
              .map((att) => {
                var x;
                try {
                  x = utils._formatAttachment(att);
                } catch (ex) {
                  x = att;
                  x.error = ex;
                  x.type = "unknown";
                }
                return x;
              }),
            args: (delta.deltaMessageReply.message.body || "").trim().split(/\s+/),
            body: delta.deltaMessageReply.message.body || "",
            isGroup: !!delta.deltaMessageReply.message.messageMetadata.threadKey.threadFbId,
            mentions: mentions,
            timestamp: delta.deltaMessageReply.message.messageMetadata.timestamp,
            participantIDs: (
              delta.deltaMessageReply.message.messageMetadata.cid.canonicalParticipantFbids ||
              delta.deltaMessageReply.message.participants ||
              []
            ).map((e) => e.toString()),
          };

          if (ctx.globalOptions.autoMarkDelivery)
            markDelivery(ctx, api, callbackToReturn.threadID, callbackToReturn.messageID);

          return !ctx.globalOptions.selfListen && callbackToReturn.senderID === ctx.userID
            ? undefined
            : globalCallback(null, callbackToReturn);
        }
      }
      return;
    }
  }

  if (v.delta.class !== "NewMessage" && !ctx.globalOptions.listenEvents) return;
  switch (v.delta.class) {
    case "JoinableMode": {
      let fmtMsg;
      try {
        fmtMsg = utils.formatDeltaEvent(v.delta);
      } catch (err) {
        return globalCallback({
          error: "Problem parsing event object.",
          detail: err,
          res: v.delta,
          type: "parse_error",
        });
      }
      return globalCallback(null, fmtMsg);
    }
    case "AdminTextMessage":
      switch (v.delta.type) {
        case "confirm_friend_request":
        case "shared_album_delete":
        case "shared_album_addition":
        case "pin_messages_v2":
        case "unpin_messages_v2":
        case "change_thread_theme":
        case "change_thread_nickname":
        case "change_thread_icon":
        case "change_thread_quick_reaction":
        case "change_thread_admins":
        case "group_poll":
        case "joinable_group_link_mode_change":
        case "magic_words":
        case "change_thread_approval_mode":
        case "messenger_call_log":
        case "participant_joined_group_call": {
          let fmtMsg;
          try {
            fmtMsg = utils.formatDeltaEvent(v.delta);
          } catch (err) {
            return globalCallback({
              error: "Problem parsing event object.",
              detail: err,
              res: v.delta,
              type: "parse_error",
            });
          }
          return globalCallback(null, fmtMsg);
        }
        default:
          return;
      }
  }
}

function markDelivery(ctx, api, threadID, messageID) {
  if (!threadID || !messageID) return;
  api.markAsDelivered(threadID, messageID, (err) => {
    if (err) return log.error("markAsDelivered", err);
    if (ctx.globalOptions.autoMarkRead)
      api.markAsRead(threadID, (e) => {
        if (e) log.error("markAsRead", e);
      });
  });
}

/* Stop / logout */

function stopListening(ctx, cbRef, callback, isLogout = false) {
  callback = callback || (() => {});
  if (isLogout) ctx.loggedIn = false;
  resetReconnectState(ctx);
  if (cbRef && typeof cbRef.silence === "function") cbRef.silence();

  logSessionEvent(ctx.userID, "Listener stopped");

  teardownMqtt(ctx, () => {
    ctx.lastSeqId = null;
    ctx.syncToken = undefined;
    ctx.t_mqttCalled = false;
    ctx.tmsWait = null;
    ctx.firstListen = true;
    log.info("stopListening", "listener stopped");
    callback(null, { success: true, logs: SESSION_LOGS.get(ctx.userID) || [] });
  }, isLogout);
}

function logout(defaultFuncs, ctx, cbRef, callback) {
  const done = (result) => {
    if (typeof callback === "function") callback(null, result);
    return result;
  };

  return new Promise((resolve) => {
    if (ctx._loggedOut) {
      logSessionEvent(ctx.userID, "Already logged out");
      return resolve(done({ success: true, message: "Already logged out" }));
    }
    ctx._loggedOut = true;
    if (typeof ctx._stopLifecycle === "function") ctx._stopLifecycle();
    logSessionEvent(ctx.userID, "Logout initiated");

    stopListening(ctx, cbRef, async function () {
      try {
        logSessionEvent(ctx.userID, "Server logout starting");
        const res = await session.logout(ctx.jar, ctx, ctx.globalOptions);
        logSessionEvent(ctx.userID, "Server logout completed");
        resolve(
          done({
            success: true,
            message: "Logged out successfully",
            userID: res && res.userID,
            timestamp: Date.now(),
            logs: SESSION_LOGS.get(ctx.userID) || [],
          })
        );
      } catch (err) {
        log.warn("logout", "server logout failed: " + (err.message || err.error || err));
        logSessionEvent(ctx.userID, `Server logout failed: ${err.message}`);
        session.clearSession(ctx.jar, ctx, { wipeCookies: true, wipeFiles: true });
        resolve(
          done({
            success: true,
            warning: "Local logout done, server logout failed",
            timestamp: Date.now(),
            logs: SESSION_LOGS.get(ctx.userID) || [],
          })
        );
      }
    }, true);
  });
}

/* Module exports */

module.exports = function (defaultFuncs, api, ctx) {
  const cbRef = makeCallbackRef(identity);
  let form = {};

  if (!ctx._activeStopFns) ctx._activeStopFns = new Set();
  const myStopFn = (cb) => stopListening(ctx, cbRef, cb);

  // Never overwrite index.js's unified stopListening/logout (otherwise
  // listenMqttPro clobbers listenMqtt's stopper and orphans the first socket!).
  if (typeof api.logout !== "function") {
    api.logout = function (callback) {
      return logout(defaultFuncs, ctx, cbRef, callback);
    };
  }
  if (typeof api.stopListening !== "function") {
    api.stopListening = function (callback) {
      return stopListening(ctx, cbRef, callback);
    };
  }
  api.isSuspended = function () {
    const state = SUSPENSION_STATES.get(ctx.userID);
    if (state) {
      return { suspended: true, ...state };
    }
    return ctx._fatal === "account_suspended" ||
      ctx._fatal === "account_locked" ||
      ctx._fatal === "multiple_sessions_restriction" ||
      ctx._checkpointBlocked
      ? { suspended: true, type: ctx._fatal || "checkpoint_blocked" }
      : { suspended: false };
  };
  api.getSuspensionHistory = function () {
    return Array.from(SUSPENSION_STATES.entries()).map(([uid, state]) => ({
      userID: uid,
      ...state,
    }));
  };
  api.getSessionLogs = function (userID) {
    return SESSION_LOGS.get(userID) || [];
  };
  api.clearSuspensionHistory = function () {
    SUSPENSION_STATES.clear();
  };
  api.clearSessionLogs = function (userID) {
    if (userID) SESSION_LOGS.delete(userID);
    else SESSION_LOGS.clear();
  };

  getSeqID = function getSeqID(epoch) {
    const myEpoch = typeof epoch === "number" ? epoch : (ctx?._listenerEpoch || 0);
    if (!isActive(ctx, myEpoch)) {
      log.info("getSeqID", "skipping — session is closed or superseded");
      return;
    }

    ctx.t_mqttCalled = false;
    defaultFuncs
      .post("https://www.facebook.com/api/graphqlbatch/", ctx.jar, form)
      .then(utils.parseAndCheckLogin(ctx, defaultFuncs))
      .then((resData) => {
        if (!isActive(ctx, myEpoch)) return;

        if (utils.getType(resData) != "Array") throw { error: "Not logged in", res: resData };
        if (resData[resData.length - 1].error_results > 0) throw resData[0].o0.errors;
        if (resData[resData.length - 1].successful_results === 0)
          throw { error: "getSeqId: there was no successful_results", res: resData };
        if (!resData[0].o0.data.viewer.message_threads.sync_sequence_id)
          throw { error: "getSeqId: no sync_sequence_id found.", res: resData };

        ctx.lastSeqId = resData[0].o0.data.viewer.message_threads.sync_sequence_id;
        ctx._rateLimitWarned = false;
        logSessionEvent(ctx.userID, `SeqID obtained: ${ctx.lastSeqId}`);
        listenMqttPro(defaultFuncs, api, ctx, cbRef, myEpoch);
      })
      .catch(async (err) => {
        if (!isActive(ctx, myEpoch)) {
          log.info("getSeqID", "ignoring error — session is closed or superseded");
          return;
        }

        const fatal = await handleFatalState(ctx, err, cbRef);
        if (fatal) return;

        if (isRateLimitError(err)) {
          if (!ctx._rateLimitWarned)
            log.warn("getSeqID", "Facebook rate limit reached; retrying in 10 minutes without restarting the bot");
          ctx._rateLimitWarned = true;
          clearReconnectTimer(ctx);
          ctx._proReconnectTimer = setTimeout(() => {
            ctx._proReconnectTimer = null;
            if (isActive(ctx, myEpoch)) getSeqID(myEpoch);
          }, RATE_LIMIT_RETRY_DELAY);
          return;
        }

        log.error("getSeqId", err);
        logSessionEvent(ctx.userID, `SeqID error: ${err.message}`);
        cbRef.fn(err);

        scheduleReconnect(ctx, cbRef, myEpoch);
      });
  };

  return function (callback) {
    class MessageEmitter extends EventEmitter {
      stopListening(cb) {
        return stopListening(ctx, cbRef, cb);
      }
      stopListeningAsync() {
        return new Promise((resolve, reject) => {
          this.stopListening((err, res) => (err ? reject(err) : resolve(res)));
        });
      }
      logout(cb) {
        return api.logout(cb);
      }
      logoutAsync() {
        return api.logout();
      }
    }

    const msgEmitter = new MessageEmitter();
    cbRef.fn =
      callback ||
      function (error, message) {
        if (error) return msgEmitter.emit("error", error);
        msgEmitter.emit("message", message);
      };

    if (!ctx.firstListen) ctx.lastSeqId = null;
    ctx.syncToken = undefined;
    ctx.t_mqttCalled = false;
    ctx._loggedOut = false;

    // Do not hammer a suspended/locked/restricted/checkpointed account on restart.
    if (ctx._checkpointBlocked || (ctx._fatal && ctx._fatal !== "reconnect_exhausted")) {
      log.warn(
        "listenMqttPro",
        `refusing to restart — previous fatal state: ${ctx._fatal || "checkpoint_blocked"}. Clear restriction manually and re-login.`
      );
      return msgEmitter;
    }

    // Stop any previously active listener registered on ctx before starting a new one.
    if (ctx._activeStopFns instanceof Set && ctx._activeStopFns.size > 0) {
      for (const prevStop of Array.from(ctx._activeStopFns)) {
        try { prevStop(); } catch (_) {}
      }
      ctx._activeStopFns.clear();
    }
    ctx._listenerEpoch = (ctx._listenerEpoch || 0) + 1;
    const myEpoch = ctx._listenerEpoch;
    ctx._activeStopFns.add(myStopFn);

    ctx._fatal = undefined;
    ctx.loggedIn = true;
    resetReconnectState(ctx);

    logSessionEvent(ctx.userID, "Listener initialization started");

    form = {
      av: ctx.globalOptions.pageID,
      queries: JSON.stringify({
        o0: {
          doc_id: utils.protocolPatcher.resolveDocId("MessengerThreadListQuery", "3336396659757871"),
          query_params: {
            limit: 1,
            before: null,
            tags: ["INBOX"],
            includeDeliveryReceipts: false,
            includeSeqID: true,
          },
        },
      }),
    };

    if (!ctx.firstListen || !ctx.lastSeqId) getSeqID(myEpoch);
    else listenMqttPro(defaultFuncs, api, ctx, cbRef, myEpoch);

    ctx.firstListen = false;

    return msgEmitter;
  };
};
