// Made by @azadx69x
"use strict";

const antiSuspension = require("./antiSuspension");
const utils = require("./utils");
const checkpoint = require("./checkpoint");
const session = require("./session");
const storage = require("./storage");
const protocolPatcher = require("./protocolPatcher");
const e2ee = require("./e2ee");
const musicSticker = require("./src/musicSticker");
const fs = require("fs");
const cron = require("node-cron");

let globalOptions = {};
let ctx = null;
let _defaultFuncs = null;
let api = null;
let region;
let activeLoginPromise = null;

const errorRetrieving =
  "Error retrieving userID. This can be caused by a lot of things, including getting blocked by Facebook for logging in from an unknown location. Try logging in with a browser to verify.";

let request = require("request").defaults({ jar: true });

function getRandomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function randomDelay(min = 1000, max = 5000) {
  await sleep(getRandomInt(min, max));
}

class RequestThrottler {
  constructor() {
    this.lastRequestTime = 0;
    this.minDelay = 1500;
    this.maxDelay = 2500;
  }

  async throttle() {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;
    const requiredDelay = getRandomInt(this.minDelay, this.maxDelay);

    if (timeSinceLastRequest < requiredDelay) {
      await sleep(requiredDelay - timeSinceLastRequest);
    }

    this.lastRequestTime = Date.now();
  }
}

const requestThrottler = new RequestThrottler();
const throttle = () => requestThrottler.throttle();

let cronTasks = [];
let warmLoop = null;
let startupTimer = null;

function stopCronTasks() {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  for (const task of cronTasks) {
    try {
      task.stop();
    } catch (_) {
      /* ignore */
    }
  }
  cronTasks = [];
}

function stopWarmLoop() {
  if (warmLoop) {
    try {
      warmLoop.stop();
    } catch (_) {
      /* ignore */
    }
    warmLoop = null;
  }
}

async function setOptions(globalOptions_from, options = {}) {
  Object.keys(options).map((key) => {
    switch (key) {
      case "online":
        globalOptions_from.online = Boolean(options.online);
        break;
      case "selfListen":
        globalOptions_from.selfListen = Boolean(options.selfListen);
        break;
      case "selfListenEvent":
        globalOptions_from.selfListenEvent = options.selfListenEvent;
        break;
      case "listenEvents":
        globalOptions_from.listenEvents = Boolean(options.listenEvents);
        break;
      case "pageID":
        globalOptions_from.pageID = options.pageID.toString();
        break;
      case "updatePresence":
        globalOptions_from.updatePresence = Boolean(options.updatePresence);
        break;
      case "forceLogin":
        globalOptions_from.forceLogin = Boolean(options.forceLogin);
        break;
      case "userAgent":
        globalOptions_from.userAgent = options.userAgent;
        break;
      case "autoMarkDelivery":
        globalOptions_from.autoMarkDelivery = Boolean(options.autoMarkDelivery);
        break;
      case "autoMarkRead":
        globalOptions_from.autoMarkRead = Boolean(options.autoMarkRead);
        break;
      case "listenTyping":
        globalOptions_from.listenTyping = Boolean(options.listenTyping);
        break;
      case "proxy":
        if (typeof options.proxy != "string") {
          delete globalOptions_from.proxy;
          utils.setProxy();
        } else {
          globalOptions_from.proxy = options.proxy;
          utils.setProxy(globalOptions_from.proxy);
        }
        break;
      case "autoReconnect":
        globalOptions_from.autoReconnect = Boolean(options.autoReconnect);
        break;
      case "emitReady":
        globalOptions_from.emitReady = Boolean(options.emitReady);
        break;
      case "randomUserAgent":
        globalOptions_from.randomUserAgent = Boolean(options.randomUserAgent);
        if (globalOptions_from.randomUserAgent) {
          globalOptions_from.userAgent = utils.randomUserAgent();
          utils.warn("Random user agent enabled. This is an EXPERIMENTAL feature.");
        }
        break;
      case "bypassRegion":
        globalOptions_from.bypassRegion = options.bypassRegion;
        break;
      default:
        break;
    }
  });
  globalOptions = globalOptions_from;
}

async function updateDTSG(res, appstate, userId, targetCtx) {
  try {
    const appstateCUser =
      (Array.isArray(appstate) && appstate.find((i) => i.key == "i_user")) ||
      (Array.isArray(appstate) && appstate.find((i) => i.key == "c_user"));
    const UID = userId || targetCtx?.userID || (appstateCUser ? appstateCUser.value : null);

    if (!res || !res.body) {
      utils.warn("updateDTSG: Invalid response, skipping token update");
      return res;
    }

    if (!UID) {
      utils.warn("updateDTSG: Could not find user ID, skipping token update");
      return res;
    }

    const { fb_dtsg, jazoest, lsd } = checkpoint.extractTokens(res.body, utils);
    const resolvedJazoest = jazoest || (fb_dtsg ? utils.generateJazoest(fb_dtsg) : null);

    if (lsd && targetCtx) {
      targetCtx.lsd = lsd;
    }

    if (fb_dtsg && resolvedJazoest) {
      if (targetCtx) {
        targetCtx.fb_dtsg = fb_dtsg;
        targetCtx.jazoest = resolvedJazoest;
        targetCtx.ttstamp = resolvedJazoest;
      }

      const existingData = storage.readJson("fb_dtsg_data.json", {});

      existingData[UID] = {
        fb_dtsg,
        jazoest: resolvedJazoest,
        ...(lsd ? { lsd } : existingData[UID]?.lsd ? { lsd: existingData[UID].lsd } : {}),
        updatedAt: new Date().toISOString(),
      };

      try {
        storage.writeJson("fb_dtsg_data.json", existingData);
        utils.log(`fb_dtsg updated successfully for user ${UID}`);
      } catch (writeError) {
        utils.error(`updateDTSG: Error writing to file: ${writeError.message}`);
      }
    } else {
      utils.warn("updateDTSG: Could not extract fb_dtsg or jazoest from response");
    }

    return res;
  } catch (error) {
    utils.error(`Error updating DTSG: ${error.message}`);
    return res;
  }
}

let didBypassCheckpoint = false;

async function guardCheckpoint(res, appState, userID, jar) {
  const activeJar = jar || ctx?.jar;
  const result = await checkpoint.handle(res, {
    jar: activeJar,
    appState,
    userID,
    globalOptions,
    utils,
    throttle,
    ctx,
    autoBypass: Boolean(globalOptions.autoDismissCheckpoint),
  });

  if (!result.checkpoint) return res;

  if (result.bypassed) {
    didBypassCheckpoint = true;
    return result.response;
  }

  // Locked / suspended accounts: stop everything, never retry.
  if (result.type === "account_suspended" || result.type === "account_locked") {
    stopCronTasks();
    stopWarmLoop();
    const report = await session.handleSuspension(result, {
      jar: activeJar,
      ctx,
      globalOptions,
      onSuspended: globalOptions.onSuspended,
    });
    ctx = null;
    throw { ...result, ...report, fatal: true };
  }

  // Non-fatal checkpoint: keep the local cookies/session intact.
  // The caller can retry later without forcing a fresh login.
  throw result;
}

async function simulateHumanActivity(jar, targetCtx) {
  try {
    const pages = [
      "https://www.facebook.com/",
      "https://www.facebook.com/notifications",
      "https://www.facebook.com/messages",
    ];

    const randomPage = pages[getRandomInt(0, pages.length - 1)];
    await randomDelay(5000, 15000);
    await throttle();
    await utils
      .get(randomPage, jar, null, globalOptions, targetCtx || ctx, { noRef: true })
      .then(utils.saveCookies(jar));
    utils.log(`Simulated human activity: visited ${randomPage}`);
  } catch {
    /* silent */
  }
}

function buildAPI(html, jar) {
  let fb_dtsg;
  let lsd;
  let userID;
  const tokenMatch = html.match(/DTSGInitialData.*?token":"(.*?)"/);
  if (tokenMatch) fb_dtsg = tokenMatch[1];
  const lsdMatch = html.match(/\["LSD",\[\],\{"token":"([^"]+)"\}/) || html.match(/"lsd"\s*:\s*"([^"]+)"/);
  if (lsdMatch) lsd = lsdMatch[1];

  let cookie = jar.getCookies("https://www.facebook.com");
  let primary_profile = cookie.filter((val) => val.cookieString().split("=")[0] === "c_user");
  let secondary_profile = cookie.filter((val) => val.cookieString().split("=")[0] === "i_user");

  if (primary_profile.length === 0 && secondary_profile.length === 0) {
    throw { error: errorRetrieving };
  }

  // Checkpoint pages are handled by the checkpoint module, not swallowed here.
  const inlineCheckpoint = checkpoint.detect({ body: html, request: { uri: { href: "" } } }, [], null);
  if (inlineCheckpoint) {
    checkpoint.report(inlineCheckpoint, utils);
    throw { ...inlineCheckpoint, blocked: true, error: inlineCheckpoint.label };
  }

  if (secondary_profile[0] && secondary_profile[0].cookieString().includes("i_user")) {
    userID = secondary_profile[0].cookieString().split("=")[1].toString();
  } else {
    userID = primary_profile[0].cookieString().split("=")[1].toString();
  }

  utils.log("Logged in!");

  const CHECK_MQTT = {
    oldFBMQTTMatch: html.match(/irisSeqID:"(.+?)",appID:219994525426954,endpoint:"(.+?)"/),
    newFBMQTTMatch: html.match(
      /{"app_id":"219994525426954","endpoint":"(.+?)","iris_seq_id":"(.+?)"}/
    ),
    legacyFBMQTTMatch: html.match(
      /\["MqttWebConfig",\[\],{"fbid":"(.*?)","appID":219994525426954,"endpoint":"(.*?)","pollingEndpoint":"(.*?)"/
    ),
  };

  let Slot = Object.keys(CHECK_MQTT);
  let mqttEndpoint, irisSeqID;
  let observedRegion = null;

  region = undefined;

  Object.keys(CHECK_MQTT).map((MQTT) => {
    if (globalOptions.bypassRegion) return;
    if (CHECK_MQTT[MQTT] && !observedRegion) {
      switch (Slot.indexOf(MQTT)) {
        case 0: {
          irisSeqID = CHECK_MQTT[MQTT][1];
          mqttEndpoint = CHECK_MQTT[MQTT][2].replace(/\\\//g, "/");
          observedRegion = new URL(mqttEndpoint).searchParams.get("region");
          break;
        }
        case 1: {
          irisSeqID = CHECK_MQTT[MQTT][2];
          mqttEndpoint = CHECK_MQTT[MQTT][1].replace(/\\\//g, "/");
          observedRegion = new URL(mqttEndpoint).searchParams.get("region");
          break;
        }
        case 2: {
          mqttEndpoint = CHECK_MQTT[MQTT][2].replace(/\\\//g, "/");
          observedRegion = new URL(mqttEndpoint).searchParams.get("region");
          break;
        }
      }
      return;
    }
  });

  // Pin clientID, mqttSessionID, and region per account so restarts/reconnects
  // do NOT look like brand new devices or jump across random data centers.
  const deviceProfile = antiSuspension.getDeviceProfile(userID, observedRegion);
  const clientID = deviceProfile.clientID;
  const mqttSessionID = deviceProfile.mqttSessionID;

  if (globalOptions.bypassRegion) region = globalOptions.bypassRegion.toUpperCase();
  else region = deviceProfile.region;

  if (globalOptions.bypassRegion || !mqttEndpoint)
    mqttEndpoint = "wss://edge-chat.facebook.com/chat?region=" + region;

  // Cleanly stop any prior session's listeners and lifecycle timers before creating a new ctx.
  if (ctx && ctx._activeStopFns instanceof Set) {
    for (const stopFn of Array.from(ctx._activeStopFns)) {
      try { stopFn(); } catch (_) {}
    }
    ctx._activeStopFns.clear();
  }
  stopCronTasks();

  ctx = {
    userID,
    jar,
    clientID,
    mqttSessionID,
    globalOptions,
    loggedIn: true,
    access_token: "NONE",
    clientMutationId: 0,
    mqttClient: undefined,
    lastSeqId: irisSeqID,
    syncToken: undefined,
    mqttEndpoint,
    wsReqNumber: 0,
    wsTaskNumber: 0,
    reqCallbacks: {},
    region,
    firstListen: true,
    fb_dtsg,
    lsd: lsd || "",
    jazoest: fb_dtsg ? utils.generateJazoest(fb_dtsg) : "",
    ttstamp: fb_dtsg ? utils.generateJazoest(fb_dtsg) : "",
    _notificationIntervals: new Set(),
    _conversationStates: new Map(),
    _activeStopFns: new Set(),
    _listenerEpoch: 0,
    _conversationLocks: new Map(),
    _threadMetadata: new Map(),
    _runtimeHealth: {
      startedAt: Date.now(),
      lastSuccessAt: null,
      lastErrorAt: null,
      consecutiveErrors: 0,
      operations: {},
    },
  };

  // Pin a single browser fingerprint for the lifetime of this account session.
  ctx._fingerprint = utils.antiSuspension.fingerprintFor(ctx);
  ctx._sessionUserAgent =
    (typeof globalOptions.userAgent === "string" && globalOptions.userAgent.trim()) ||
    ctx._fingerprint.userAgent;

  // Passively harvest revision, tokens, doc_ids, LS version_id, relay providers,
  // and CDN bundle URLs from the login HTML we already fetched (zero extra requests).
  try {
    const harvested = protocolPatcher.extractFromHtml(html, ctx);
    if (harvested.updated) {
      utils.log(
        `protocolPatcher: harvested rev=${harvested.revision || "?"}, newDocIds=${harvested.newDocIds}, bundles=${harvested.bundleCount}`
      );
    }
  } catch (_) {}

  ctx._stopLifecycle = () => {
    stopCronTasks();
    stopWarmLoop();
    if (ctx?.editCleanupInterval) {
      clearInterval(ctx.editCleanupInterval);
      ctx.editCleanupInterval = null;
    }
    if (ctx?._notificationIntervals instanceof Set) {
      for (const h of ctx._notificationIntervals) clearInterval(h);
      ctx._notificationIntervals.clear();
    }
  };

  let lastSaveTime = 0;
  let lastSavedCookieHash = "";
  const saveAppState = async () => {
    try {
      const now = Date.now();
      if (now - lastSaveTime < 60000) return;

      if (api && typeof api.getAppState === "function") {
        const currentAppState = api.getAppState();
        if (currentAppState && currentAppState.length > 0) {
          const hash = currentAppState
            .map((c) => `${c.key}=${c.value}`)
            .sort()
            .join(";");
          if (hash === lastSavedCookieHash) return;
          storage.writeJson(`appstate_backup_${userID}.json`, currentAppState);
          lastSavedCookieHash = hash;
          lastSaveTime = now;
          utils.log(`AppState auto-saved for user ${userID}`);
        }
      }
    } catch (e) {
      utils.warn(`AppState save error: ${e.message}`);
    }
  };

  // Single consolidated 6-8h keep-alive + checkpoint watchdog + token refresh +
  // diff-based appState backup (replaces 3 overlapping timers that hammered facebook.com).
  stopWarmLoop();
  const activeCtx = ctx;
  startupTimer = setTimeout(() => {
    startupTimer = null;
    if (!ctx || ctx !== activeCtx || ctx.loggedIn === false) return;
    warmLoop = antiSuspension.startWarmLoop(ctx, jar, utils, globalOptions, {
      minMinutes: 360,
      maxMinutes: 480,
      onTick: async (result) => {
        if (!result?.res || !ctx || ctx !== activeCtx || ctx.loggedIn === false) return;
        const status = await checkpoint.handle(result.res, {
          jar,
          appState: [],
          userID,
          globalOptions,
          utils,
          throttle,
          ctx,
          autoBypass: Boolean(globalOptions.autoDismissCheckpoint),
        });
        if (status.blocked) {
          ctx._checkpointBlocked = true;
          if (typeof ctx._stopLifecycle === "function") ctx._stopLifecycle();
          utils.error(`Keep-alive: account ${userID} is blocked (${status.type}). All loops stopped.`);
          return;
        }
        await updateDTSG(result.res, [], userID, ctx);
        await saveAppState();
      },
    });
  }, 15000);
  if (typeof startupTimer.unref === "function") startupTimer.unref();

  let defaultFuncs = utils.makeDefaults(html, userID, ctx);
  return [ctx, defaultFuncs];
}

async function loginHelper(appState, email, password, apiCustomized = {}, callback) {
  let mainPromise = null;
  const jar = request.jar();

  // FIX: Guarantee the callback can only fire once. A user callback that
  // throws would otherwise invoke the callback twice.
  let callbackCalled = false;
  const done = (err, result) => {
    if (callbackCalled) {
      utils.warn("loginHelper: callback already invoked, ignoring duplicate call");
      return;
    }
    callbackCalled = true;
    callback(err, result);
  };

  utils.log("Logging in...");

  await randomDelay(1000, 3000);

  if (appState) {
    if (utils.getType(appState) === "Array" && appState.some((c) => c.name)) {
      appState = appState.map((c) => {
        c.key = c.name;
        delete c.name;
        return c;
      });
    } else if (utils.getType(appState) === "String") {
      const arrayAppState = [];
      appState.split(";").forEach((c) => {
        const [key, value] = c.split("=");
        arrayAppState.push({
          key: (key || "").trim(),
          value: (value || "").trim(),
          domain: ".facebook.com",
          path: "/",
          expires: new Date().getTime() + 1000 * 60 * 60 * 24 * 365,
        });
      });
      appState = arrayAppState;
    }

    const oneYearFromNow = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toUTCString();
    appState.forEach((c) => {
      if (!c || !c.key) return;
      const val = c.value == null ? "" : String(c.value);
      if (!val || val.toLowerCase() === "deleted") return;

      let rawDomain = String(c.domain || ".facebook.com").trim();
      if (!rawDomain.includes("facebook.com") && !rawDomain.includes("messenger.com")) {
        rawDomain = ".facebook.com";
      }
      const domain = rawDomain.startsWith(".") ? rawDomain : `.${rawDomain}`;
      const cookiePath = c.path || "/";

      let expiry = null;
      if (c.expires) {
        const parsed = typeof c.expires === "number" ? c.expires : Date.parse(c.expires);
        if (!Number.isNaN(parsed)) {
          if (parsed <= Date.now()) return; // Skip already-expired cookies instead of faking a 1-year expiry
          expiry = new Date(parsed).toUTCString();
        }
      } else if (c.expirationDate) {
        const expMs = Number(c.expirationDate) * 1000;
        if (Number.isFinite(expMs)) {
          if (expMs <= Date.now()) return; // Skip already-expired cookies
          expiry = new Date(expMs).toUTCString();
        }
      }

      const flags = [
        `${c.key}=${val}`,
        ...(expiry ? [`expires=${expiry}`] : []),
        `domain=${domain}`,
        `path=${cookiePath}`,
        "Secure",
        ...(c.httpOnly ? ["HttpOnly"] : []),
      ].join("; ");

      const targetHost = domain.includes("messenger.com")
        ? "https://www.messenger.com"
        : "https://www.facebook.com";
      try {
        jar.setCookie(flags, targetHost);
      } catch (cookieErr) {
        utils.warn(`loginHelper: skipped cookie ${c.key}: ${cookieErr.message}`);
      }

      // Mirror core Facebook session cookies onto .messenger.com with the exact
      // same expiry & flags so MQTT/WebSocket shares the single live session.
      if (
        domain.includes("facebook.com") &&
        ["c_user", "xs", "datr", "fr", "sb", "i_user", "wd", "presence"].includes(c.key)
      ) {
        const msgrFlags = flags.replace(/domain=\.?[^;]*facebook\.com/i, "domain=.messenger.com");
        try {
          jar.setCookie(msgrFlags, "https://www.messenger.com");
        } catch (_) {}
      }
    });

    const cUserEntry = appState.find((c) => c && (c.key === "i_user" || c.key === "c_user"));
    const loginCtx = cUserEntry?.value ? { userID: String(cUserEntry.value), jar, globalOptions } : null;

    mainPromise = utils
      .get("https://www.facebook.com/", jar, null, globalOptions, loginCtx, { noRef: true })
      .then(utils.saveCookies(jar));
  } else if (email && password) {
    // FIX: Throw inside an async fn rejects the returned Promise, which the
    // caller never handled -> callback was never called and login hung forever.
    return done({ error: "Credentials method is not implemented to fca yet." });
  } else {
    return done({ error: "Please provide either appState or credentials." });
  }

  api = {
    setOptions: setOptions.bind(null, globalOptions),
    getAppState() {
      const appState = utils.getAppState(jar);
      return Array.isArray(appState) ? appState : [];
    },
    // Real logout: server-side logout + cookie/file cleanup. Callback or promise.
    logout(cb) {
      const done = (err, result) => {
        if (err) utils.error("logout:", err.error || err.message || err);
        if (!err) {
          api.__loggedOut = true;
          didBypassCheckpoint = false;
        }
        if (typeof cb === "function") cb(err, result);
      };
      // Stop all active MQTT listeners (both listenMqtt and listenMqttPro),
      // plus all cron timers and the warm loop to prevent orphan sessions.
      if (ctx && ctx._activeStopFns instanceof Set) {
        for (const stopFn of Array.from(ctx._activeStopFns)) {
          try { stopFn(); } catch (_) {}
        }
        ctx._activeStopFns.clear();
      }
      stopCronTasks();
      stopWarmLoop();
      return session
        .logout(jar, ctx, globalOptions)
        .then((r) => {
          ctx = null;
          done(null, r);
          return r;
        })
        .catch((e) => {
          ctx = null;
          done(e);
          return { success: false, error: e.error || e.message };
        });
    },
    // Unified stopListening: stops EVERY registered MQTT listener (standard + Pro)
    // so failover or restart can never leave two concurrent sessions running.
    stopListening(cb) {
      const doneCb = typeof cb === "function" ? cb : () => {};
      if (!ctx) {
        doneCb(null, { success: true });
        return Promise.resolve({ success: true });
      }
      ctx._listenerEpoch = (ctx._listenerEpoch || 0) + 1;
      const fns = ctx._activeStopFns instanceof Set ? Array.from(ctx._activeStopFns) : [];
      if (ctx._activeStopFns instanceof Set) ctx._activeStopFns.clear();
      if (fns.length === 0) {
        doneCb(null, { success: true });
        return Promise.resolve({ success: true });
      }
      return Promise.all(
        fns.map(
          (fn) =>
            new Promise((resolve) => {
              try {
                const res = fn(() => resolve());
                if (res && typeof res.then === "function") {
                  res.then(() => resolve(), () => resolve());
                } else {
                  setTimeout(resolve, 3500);
                }
              } catch (_) {
                resolve();
              }
            })
        )
      ).then(() => {
        doneCb(null, { success: true });
        return { success: true };
      });
    },
    clearSession(opts) {
      return session.clearSession(jar, ctx, opts);
    },
    // Suspension status for this account, if any.
    isSuspended() {
      const state = checkpoint.readState(ctx?.userID);
      if (!state) return false;
      return state.type === "account_suspended" || state.type === "account_locked" ? state : false;
    },
    getContext() {
      return ctx;
    },
    throttle,
    // Checkpoint helpers exposed to consumers.
    checkpoint: {
      status: (uid) => checkpoint.readState(uid),
      clear: (uid) => checkpoint.clearState(uid),
      check: async () => {
        await throttle();
        const res = await utils
          .get("https://www.facebook.com/", jar, null, globalOptions, ctx, {
            noRef: true,
          })
          .then(utils.saveCookies(jar));
        return (
          checkpoint.detect(res, appState, ctx?.userID) || { checkpoint: false, ok: true }
        );
      },
    },
    // Self-healing Meta protocol auto-patcher API.
    protocol: {
      getStatus: () => protocolPatcher.getStatus(),
      getDocId: (name, fallback) => protocolPatcher.resolveDocId(name, fallback),
      getLsVersionId: (keyOrFallback, fallback) => protocolPatcher.resolveLsVersionId(keyOrFallback, fallback),
      scan: (opts = {}) => protocolPatcher.scanBundles(ctx, utils, opts),
      heal: (reason = "manual") => protocolPatcher.heal(ctx, utils, { kind: "manual", reason, bypassCooldown: true }),
      reset: () => protocolPatcher.reset(),
    },
    // Native E2EE cryptographic engine (Signal X3DH + Double Ratchet + Noise XX).
    e2ee: e2ee.createE2EE(ctx),
  };

  mainPromise = mainPromise
    .then((res) => guardCheckpoint(res, appState, null, jar))
    .then(async (res) => {
      await updateDTSG(res, appState, null, ctx);
      return res;
    })
    .then(async (initialRes) => {
      // Reuse the initial facebook.com/ response if it already contains the session
      // bootstrap payload; only fetch /home.php when tokens are missing. This cuts
      // login HTTP requests in half and looks far more like a normal browser load.
      const initialBody = typeof initialRes?.body === "string" ? initialRes.body : "";
      const hasBootstrapData =
        /DTSGInit(?:ial)?Data/.test(initialBody) &&
        /CurrentUserInitialData/.test(initialBody);
      let checked = initialRes;
      if (!hasBootstrapData) {
        await throttle();
        const cUserEntry = Array.isArray(appState)
          ? appState.find((c) => c && (c.key === "i_user" || c.key === "c_user"))
          : null;
        const tempCtx = cUserEntry?.value ? { userID: String(cUserEntry.value), jar, globalOptions } : null;
        const resp = await utils
          .get(`https://www.facebook.com/home.php`, jar, null, globalOptions, tempCtx)
          .then(utils.saveCookies(jar));
        checked = await guardCheckpoint(resp, appState, null, jar);
      }
      const html = checked?.body;
      const stuff = await buildAPI(html, jar);
      ctx = stuff[0];
      _defaultFuncs = stuff[1];
      await updateDTSG(checked, appState, ctx.userID, ctx);

      const PROTECTED_API_METHODS = new Set([
        "setOptions",
        "getAppState",
        "logout",
        "stopListening",
        "clearSession",
        "isSuspended",
        "getContext",
        "throttle",
        "checkpoint",
        "protocol",
        "e2ee",
        "addFunctions",
      ]);

      api.addFunctions = (directory) => {
        const folder = directory.endsWith("/") ? directory : directory + "/";
        fs.readdirSync(folder)
          .filter((v) => v.endsWith(".js"))
          .map((v) => {
            const moduleName = v.replace(".js", "");
            if (PROTECTED_API_METHODS.has(moduleName)) return;
            const loaded = require(folder + v)(_defaultFuncs, api, ctx);
            api[moduleName] = loaded;
            if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
              Object.assign(api, loaded);
            }
          });
      };

      const validator = ctx.validator || {};
      ctx.validator = {
        ...validator,
        isValidUserID: typeof validator.isValidUserID === "function"
          ? validator.isValidUserID
          : (value) => /^\d+$/.test(String(value)),
        validateIDArray: typeof validator.validateIDArray === "function"
          ? validator.validateIDArray
          : (values, check) => Array.isArray(values) && values.every(check),
      };
      if (!ctx.cache || typeof ctx.cache.set !== "function")
        ctx.cache = new Map();

      api.addFunctions(__dirname + "/src");

      // Pro listener alias
      if (api.listenMqttPro) {
        api.listenPro = api.listenMqttPro;
      }

      const trackedMethods = ['sendMessage', 'sendMessageMqtt', 'getThreadInfo', 'getUserInfo', 'getThreadList'];
      
      trackedMethods.forEach(methodName => {
        const original = api[methodName];
        if (typeof original === 'function') {
          api[methodName] = async function(...args) {
            const callbackIndex = args.findIndex(arg => typeof arg === 'function');
            let callbackRecorded = false;

            if (callbackIndex !== -1) {
              const callback = args[callbackIndex];
              args[callbackIndex] = function (...callbackArgs) {
                callbackRecorded = true;
                const error = callbackArgs[0];
                if (typeof ctx._recordRuntimeOperation === 'function')
                  ctx._recordRuntimeOperation(methodName, !error, error?.message || error);
                return callback.apply(this, callbackArgs);
              };
            }

            try {
              const result = await original.apply(this, args);
              if (!callbackRecorded && typeof ctx._recordRuntimeOperation === 'function')
                ctx._recordRuntimeOperation(methodName, true);
              return result;
            } catch (err) {
              if (!callbackRecorded && typeof ctx._recordRuntimeOperation === 'function')
                ctx._recordRuntimeOperation(methodName, false, err?.message);
              throw err;
            }
          };
        }
      });

      api.listen = api.listenMqtt;
      api.ws3 = { ...apiCustomized };

      // Parse account name/uid straight from the login HTML to avoid an extra
      // profile.php GET on every startup. Fall back to getBotInitialData only if missing.
      try {
        const inlineProfile = typeof html === "string"
          ? html.match(/"CurrentUserInitialData",\[\],\{(.*?)\},(.*?)\]/)
          : null;
        let parsedInline = null;
        if (inlineProfile && inlineProfile[1]) {
          try {
            const accountJson = JSON.parse(`{${inlineProfile[1]}}`);
            if (accountJson.USER_ID || accountJson.NAME) {
              parsedInline = {
                ...accountJson,
                name: accountJson.NAME,
                uid: accountJson.USER_ID,
              };
              delete parsedInline.NAME;
              delete parsedInline.USER_ID;
            }
          } catch (_) {}
        }
        if (parsedInline && parsedInline.name) {
          utils.log("Hello,", parsedInline.name);
          utils.log("My User ID:", parsedInline.uid || ctx.userID);
          ctx.userName = parsedInline.name;
        } else if (api.getBotInitialData) {
          await throttle();
          const bi = await api.getBotInitialData();
          if (!bi.error) {
            utils.log("Hello,", bi.name);
            utils.log("My User ID:", bi.uid);
            ctx.userName = bi.name;
          } else {
            utils.warn(bi.error);
            utils.warn(
              `WARNING: Failed to fetch account info. Proceeding to log in for user ${ctx.userID}`
            );
          }
        }
      } catch (e) {
        utils.warn(`Could not fetch bot initial data: ${e.message}`);
      }

      utils.log("Connected to server region:", region || "UNKNOWN");
      return checked;
    });

  if (globalOptions.pageID) {
    mainPromise = mainPromise
      .then(async function () {
        await throttle();
        return utils
          .get(
            "https://www.facebook.com/" +
              ctx.globalOptions.pageID +
              "/messages/?section=messages&subsection=inbox",
            ctx.jar,
            null,
            globalOptions,
            ctx
          )
          .then(utils.saveCookies(ctx.jar));
      })
      .then(async function (resData) {
        await throttle();
        let url = utils
          .getFrom(resData.body, 'window.location.replace("https:\\/\\/www.facebook.com\\', '");')
          .split("\\")
          .join("");
        url = url.substring(0, url.length - 1);
        return utils
          .get("https://www.facebook.com" + url, ctx.jar, null, globalOptions, ctx)
          .then(utils.saveCookies(ctx.jar));
      });
  }

  mainPromise
    .then(async (res) => {
      // Final gate: catches suspensions/locks that only appear late in the flow.
      await guardCheckpoint(res, appState, ctx?.userID, jar);
      checkpoint.clearState(ctx?.userID);
      utils.log("Successfully logged in.");
      return done(null, api);
    })
    .catch((e) => {
      if (e && e.checkpoint) {
        utils.error("Login blocked by checkpoint:", `${e.label} (${e.type})`);
      } else {
        utils.error("Login error:", e.error || e.message || e);
      }
      done(e);
    });
}

async function login(loginData, options, callback) {
  if (utils.getType(options) === "Function" || utils.getType(options) === "AsyncFunction") {
    callback = options;
    options = {};
  }

  const globalOptions = {
    selfListen: false,
    selfListenEvent: false,
    listenEvents: true,
    listenTyping: false,
    updatePresence: false,
    forceLogin: false,
    autoMarkDelivery: false,
    autoMarkRead: false,
    autoReconnect: true,
    online: false,
    emitReady: false,
    autoDismissCheckpoint: false,
    // Leave null so antiSuspension pins ONE consistent browser fingerprint per account
    // across HTTP, refreshFb_dtsg, and MQTT WebSocket.
    userAgent: null,
    randomUserAgent: false,
    // Disabled by default: downloading up to 8 large JS bundles on errors/drift
    // creates heavy automated traffic on the live session cookie.
    autoHealProtocol: false,
  };

  if (options) Object.assign(globalOptions, options);

  let reloginAttempts = 0;
  const MAX_RELOGIN = 3;

  // FIX: single-shot callback shared by loginHelper *and* the safety .catch()
  // below, so a rejected loginHelper can never double-invoke it.
  let settled = false;
  const finish = (err, result) => {
    if (settled) return;
    settled = true;
    callback(err, result);
  };

  const loginws3 = () => {
    loginHelper(
      loginData?.appState,
      loginData?.email,
      loginData?.password,
      {
        async relogin() {
          const delay = Math.min(30000 * 2 ** reloginAttempts, 300000);
          utils.warn(`Waiting ${delay / 1000}s before relogin...`);
          await sleep(delay);
          loginws3();
        },
      },
      (loginError, loginApi) => {
        if (loginError) {
          // Fatal = locked/suspended account: stop immediately, no retries.
          if (loginError.fatal) {
            utils.error("login", loginError.error || loginError.label);
            return finish(loginError);
          }

          // Only retry when a checkpoint was actually dismissed; never loop on a
          // lock, suspension, 2FA or device-approval checkpoint.
          const retryable =
            didBypassCheckpoint && !(loginError.checkpoint && !loginError.bypassable);

          if (retryable && reloginAttempts < MAX_RELOGIN) {
            reloginAttempts += 1;
            didBypassCheckpoint = false;
            utils.warn(`Checkpoint dismissed, relogging in (${reloginAttempts}/${MAX_RELOGIN})...`);
            setTimeout(loginws3, getRandomInt(10000, 30000));
            return;
          }

          utils.error("login", loginError);
          return finish(loginError);
        }
        reloginAttempts = 0;
        didBypassCheckpoint = false;
        finish(null, loginApi);
      }
    )
      // FIX (root cause): loginHelper is async. Any throw that happens BEFORE
      // its internal mainPromise chain is built (e.g. "Please provide either
      // appState or credentials.") rejects this Promise instead of calling the
      // callback. Without this .catch() the rejection is unhandled and the
      // login silently hangs forever.
      .catch((err) => {
        utils.error("login (unhandled rejection):", err?.error || err?.message || err);
        finish(err);
      });
  };

  // Guard against overlapping concurrent login() calls in the same process.
  // Creating two sessions back-to-back is what triggers "You can't create multiple sessions".
  const runWithLock = () => {
    let runResolve;
    const myPromise = new Promise((resolve) => {
      runResolve = resolve;
    });
    activeLoginPromise = myPromise;
    const release = () => {
      if (activeLoginPromise === myPromise) activeLoginPromise = null;
      if (runResolve) {
        const r = runResolve;
        runResolve = null;
        r();
      }
    };

    const prevCallback = callback;
    callback = (err, res) => {
      release();
      prevCallback(err, res);
    };

    setOptions(globalOptions, options)
      .then(() => loginws3())
      .catch((err) => {
        utils.error("Error setting options:", err.message);
        finish(err);
      });
  };

  if (activeLoginPromise) {
    utils.warn("login", "Another login is already in progress — waiting for it to finish before starting a new session.");
    activeLoginPromise.finally(() => {
      if (!settled) runWithLock();
    });
    return;
  }
  runWithLock();
}

module.exports = { login, checkpoint, session, storage, protocolPatcher, e2ee, musicSticker };
