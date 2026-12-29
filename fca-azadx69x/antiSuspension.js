// Made by @azadx69x
"use strict";

const storage = require("./storage");

const FINGERPRINT_FILE = "session_fingerprint.json";
const DEVICE_FILE = "session_device.json";
const RATE_FILE = "request_rate.json";
const crypto = require("crypto");

const VERIFIED_SEC_CH_UA = {
  158: (brand) => `"Chromium";v="158", "Not.A/Brand";v="24", "${brand}";v="158"`,
  159: (brand) => `"${brand}";v="159", "Not/A)Brand";v="8", "Chromium";v="159"`,
  160: (brand) => `"Chromium";v="160", "${brand}";v="160", "Not)A;Brand";v="99"`,
  161: (brand) => `"${brand}";v="161", "Chromium";v="161", "Not;A=Brand";v="24"`,
};

function getSecChUaForMajor(major, isEdge = false) {
  const num = Number.parseInt(major, 10) || 159;
  const brand = isEdge ? "Microsoft Edge" : "Google Chrome";
  if (VERIFIED_SEC_CH_UA[num]) return VERIFIED_SEC_CH_UA[num](brand);
  const greaseVersions = ["8", "99", "24"];
  const greaseBrands = ["Not/A)Brand", "Not)A;Brand", "Not;A=Brand", "Not.A/Brand", "Not:A-Brand"];
  const gVer = greaseVersions[num % greaseVersions.length];
  const gBrand = greaseBrands[num % greaseBrands.length];
  const list = [
    `"${gBrand}";v="${gVer}"`,
    `"Chromium";v="${num}"`,
    `"${brand}";v="${num}"`,
  ];
  const perms = [
    [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
  ];
  const order = perms[num % perms.length];
  return order.map((i) => list[i]).join(", ");
}

const FINGERPRINTS = [
  {
    id: "win-chrome-159",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    fullVersion: "159.0.8154.113",
    platform: '"Windows"',
    mobile: "?0",
    secChUa: VERIFIED_SEC_CH_UA[159]("Google Chrome"),
    locale: "en-US",
    timezone: "Asia/Dhaka",
  },
  {
    id: "mac-chrome-159",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    fullVersion: "159.0.8154.113",
    platform: '"macOS"',
    mobile: "?0",
    secChUa: VERIFIED_SEC_CH_UA[159]("Google Chrome"),
    locale: "en-US",
    timezone: "Asia/Dhaka",
  },
  {
    id: "linux-chrome-159",
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    fullVersion: "159.0.8154.112",
    platform: '"Linux"',
    mobile: "?0",
    secChUa: VERIFIED_SEC_CH_UA[159]("Google Chrome"),
    locale: "en-US",
    timezone: "Asia/Dhaka",
  },
];

function setHeaderCaseInsensitive(target, key, value) {
  const lower = key.toLowerCase();
  for (const existing of Object.keys(target)) {
    if (existing.toLowerCase() === lower && existing !== key) {
      delete target[existing];
    }
  }
  target[key] = value;
}

/** A stable, consistent header set built from one fingerprint. */
function buildHeaders(fp, url, customHeader = {}) {
  const safeCustom = customHeader && typeof customHeader === "object" ? { ...customHeader } : {};
  const noRef = Boolean(safeCustom.noRef);
  const explicitUA = typeof safeCustom.customUserAgent === "string" && safeCustom.customUserAgent.trim()
    ? safeCustom.customUserAgent.trim()
    : null;
  const refererOverride = safeCustom.referer || safeCustom.Referer;
  const originOverride = safeCustom.origin || safeCustom.Origin;

  // Strip internal control flags and case-duplicate override keys.
  delete safeCustom.noRef;
  delete safeCustom.customUserAgent;
  delete safeCustom.headers;
  delete safeCustom.referer;
  delete safeCustom.Referer;
  delete safeCustom.origin;
  delete safeCustom.Origin;

  const isApiRequest = /\/(?:api|ajax|messaging|graphql|chat|mercury)\b/i.test(String(url || ""));
  const ua = explicitUA || fp.userAgent;
  const isChrome = /Chrome\/(\d+)/i.exec(ua);
  const isEdge = /Edg\/(\d+)/i.exec(ua);
  const isFirefox = /Firefox\/\d+/i.test(ua);
  const isMobile = /Android|Mobile|iPhone|iPad/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !isMobile;

  const headers = {
    host: safeHostname(url),
    "User-Agent": ua,
    Accept: isApiRequest
      ? "*/*"
      : "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": `${fp.locale},en;q=0.9`,
    // `request` only auto-decompresses gzip/deflate. Never advertise br/zstd.
    "Accept-Encoding": "gzip, deflate",
    "Sec-Fetch-Dest": isApiRequest ? "empty" : "document",
    "Sec-Fetch-Mode": isApiRequest ? "cors" : "navigate",
    "Sec-Fetch-Site": noRef ? "none" : "same-origin",
  };

  if (!isApiRequest) {
    headers["Sec-Fetch-User"] = "?1";
    headers["Upgrade-Insecure-Requests"] = "1";
    headers["Cache-Control"] = "max-age=0";
  }

  // Emit Client Hints only for Chromium-based UAs (Chrome / Edge), never Firefox/Safari.
  if (isChrome && !isFirefox) {
    const major = isEdge ? isEdge[1] : isChrome[1];
    headers["sec-ch-ua"] =
      explicitUA && fp.userAgent !== explicitUA
        ? getSecChUaForMajor(major, Boolean(isEdge))
        : fp.secChUa;
    headers["sec-ch-ua-mobile"] = isMobile ? "?1" : "?0";
    headers["sec-ch-ua-platform"] = isMobile
      ? '"Android"'
      : isMac
        ? '"macOS"'
        : isLinux
          ? '"Linux"'
          : '"Windows"';
  }

  if (!noRef) {
    headers.referer = refererOverride || "https://www.facebook.com/";
    headers.origin = originOverride || "https://www.facebook.com";
  }

  for (const [k, v] of Object.entries(safeCustom)) {
    if (v === undefined) continue;
    setHeaderCaseInsensitive(headers, k, v);
  }
  // Ensure callers can never accidentally re-introduce Brotli/Zstd compression.
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === "accept-encoding" && /\b(?:br|zstd)\b/i.test(String(headers[key]))) {
      headers[key] = "gzip, deflate";
    }
  }
  return headers;
}

function buildWebSocketHeaders(ctx, wsUrl, cookieHeader) {
  const fp = fingerprintFor(ctx);
  const explicitUA = ctx?.globalOptions?.userAgent;
  const ua = explicitUA || ctx?._sessionUserAgent || fp.userAgent;
  const isChrome = /Chrome\/(\d+)/i.exec(ua);
  const isEdge = /Edg\/(\d+)/i.exec(ua);
  const isFirefox = /Firefox\/\d+/i.test(ua);
  const isMobile = /Android|Mobile|iPhone|iPad/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !isMobile;

  const headers = {
    Cookie: cookieHeader || "",
    Origin: "https://www.messenger.com",
    "User-Agent": ua,
    Accept: "*/*",
    "Accept-Language": `${fp.locale},en;q=0.9`,
    "Accept-Encoding": "gzip, deflate",
    Referer: "https://www.messenger.com/",
    Host: safeHostname(wsUrl),
    "Sec-WebSocket-Extensions": "permessage-deflate; client_max_window_bits",
    "Sec-WebSocket-Version": "13",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "websocket",
    "Sec-Fetch-Site": "same-origin",
    Pragma: "no-cache",
    "Cache-Control": "no-cache",
  };

  if (isChrome && !isFirefox) {
    const major = isEdge ? isEdge[1] : isChrome[1];
    headers["sec-ch-ua"] =
      explicitUA && fp.userAgent !== explicitUA
        ? getSecChUaForMajor(major, Boolean(isEdge))
        : fp.secChUa;
    headers["sec-ch-ua-mobile"] = isMobile ? "?1" : "?0";
    headers["sec-ch-ua-platform"] = isMobile
      ? '"Android"'
      : isMac
        ? '"macOS"'
        : isLinux
          ? '"Linux"'
          : '"Windows"';
  }

  return headers;
}

function safeHostname(url) {
  try {
    return new URL(url).hostname;
  } catch (_) {
    return "www.facebook.com";
  }
}

function pickFingerprint(userID) {
  if (!userID) {
    return FINGERPRINTS[Math.floor(Math.random() * FINGERPRINTS.length)];
  }

  // Reuse the fingerprint we already stored for this account, so the same
  // cookie set always presents the same browser.
  let all = {};
  try {
    all = storage.readJson(FINGERPRINT_FILE, {});
    const stored = all[userID];
    if (stored && stored.id) {
      const known = FINGERPRINTS.find((fp) => fp.id === stored.id);
      if (known) return known;
    }
  } catch (_) {
    all = {};
  }

  // Prefer a fingerprint no other account in this state file is already using,
  // so two accounts on one host never present the same browser fingerprint.
  const used = new Set(
    Object.values(all).map((entry) => entry && entry.id).filter(Boolean)
  );
  const free = FINGERPRINTS.filter((fp) => !used.has(fp.id));
  const pool = free.length ? free : FINGERPRINTS;
  const chosen = pool[Math.floor(Math.random() * pool.length)];

  try {
    all[userID] = { id: chosen.id, assignedAt: new Date().toISOString() };
    storage.writeJson(FINGERPRINT_FILE, all);
  } catch (_) {
    /* non-fatal: fingerprint still applies for this process */
  }
  return chosen;
}

function fingerprintFor(ctx) {
  if (!ctx) {
    if (!module.exports._fallbackFingerprint) {
      module.exports._fallbackFingerprint = pickFingerprint(null);
    }
    return module.exports._fallbackFingerprint;
  }
  if (!ctx._fingerprint) {
    ctx._fingerprint = pickFingerprint(ctx.userID);
  }
  return ctx._fingerprint;
}

/*
 * Persistent per-account device identity (clientID, mqttSessionID, region)
 * Prevents restarts/reconnects from looking like brand new browser sessions.
 */

function stableHexId(seed, length = 8) {
  return crypto.createHash("sha256").update(String(seed)).digest("hex").slice(0, length);
}

function stableMqttSessionId(seed) {
  // Deterministic positive 50-bit safe integer derived once per account.
  const hex = crypto.createHash("sha256").update(`mqtt:${seed}`).digest("hex").slice(0, 12);
  const parsed = Number.parseInt(hex, 16);
  return Math.max(1, parsed % 9007199254740991);
}

function getDeviceProfile(userID, observedRegion = null) {
  const key = userID ? String(userID) : null;
  const cleanObserved =
    observedRegion && /^[a-z0-9_-]{2,12}$/i.test(String(observedRegion))
      ? String(observedRegion).toUpperCase()
      : null;

  if (!key) {
    return {
      clientID: stableHexId("default-device", 8),
      mqttSessionID: stableMqttSessionId("default-device"),
      region: cleanObserved || "SIN",
    };
  }

  let all = {};
  try {
    all = storage.readJson(DEVICE_FILE, {});
  } catch (_) {
    all = {};
  }

  const existing = all[key];
  let changed = false;

  const clientID =
    existing && typeof existing.clientID === "string" && /^[a-f0-9]{6,32}$/i.test(existing.clientID)
      ? existing.clientID
      : stableHexId(`client:${key}`, 8);
  if (!existing || existing.clientID !== clientID) changed = true;

  const mqttSessionID =
    existing && Number.isSafeInteger(existing.mqttSessionID) && existing.mqttSessionID > 0
      ? existing.mqttSessionID
      : stableMqttSessionId(key);
  if (!existing || existing.mqttSessionID !== mqttSessionID) changed = true;

  // Prefer the pinned region; only update when we have no valid pinned region yet
  // (never randomly jump across global data centers between restarts).
  const pinnedRegion =
    existing && typeof existing.region === "string" && /^[a-z0-9_-]{2,12}$/i.test(existing.region)
      ? existing.region.toUpperCase()
      : null;
  const region = pinnedRegion || cleanObserved || "SIN";
  if (!existing || existing.region !== region) changed = true;

  if (changed) {
    try {
      all[key] = {
        clientID,
        mqttSessionID,
        region,
        assignedAt: existing?.assignedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      storage.writeJson(DEVICE_FILE, all);
    } catch (_) {
      /* non-fatal: keep stable profile in memory */
    }
  }

  return { clientID, mqttSessionID, region };
}

/*
 * Rate limiting & account risk pause
 */

const DEFAULT_LIMITS = {
  // Minimum spacing between two requests/sends of the same account, in ms.
  minGapMs: 2500,
  // Absolute ceiling of requests/sends inside any rolling 60s window.
  maxPerMinute: 16,
  // Extra pause applied after a burst.
  burstCooldownMs: 10000,
};

const accountPauses = new Map();

function isSessionPaused(ctx) {
  if (!ctx) return { paused: false, until: 0, reason: null };
  if (ctx._checkpointBlocked) {
    return { paused: true, until: Infinity, reason: "checkpoint_blocked" };
  }
  const key = ctx.userID ? String(ctx.userID) : "global";
  const entry = accountPauses.get(key);
  if (entry && Date.now() < entry.until) {
    return { paused: true, until: entry.until, reason: entry.reason };
  }
  if (entry) accountPauses.delete(key);
  return { paused: false, until: 0, reason: null };
}

function recordRiskSignal(ctx, signal) {
  const info = typeof signal === "string" ? { kind: signal } : signal || {};
  const key = (ctx && ctx.userID) ? String(ctx.userID) : "global";
  const now = Date.now();
  const kind = info.kind || "unknown";

  if (kind === "checkpoint" || kind === "multiple_sessions" || kind === "blocked") {
    if (ctx) {
      ctx._checkpointBlocked = true;
      ctx._fatal = kind === "multiple_sessions" ? "multiple_sessions_restriction" : (ctx._fatal || kind);
    }
    accountPauses.set(key, { until: now + 24 * 60 * 60 * 1000, reason: kind });
    return { paused: true, ms: 24 * 60 * 60 * 1000, reason: kind };
  }
  if (kind === "rate_limited") {
    const ms = Math.max(Number(info.cooldownMs) || 0, 15 * 60 * 1000);
    accountPauses.set(key, { until: now + ms, reason: kind });
    return { paused: true, ms, reason: kind };
  }
  return { paused: false, ms: 0, reason: kind };
}

async function guardSend(ctx, kind = "send", limits = {}) {
  const pause = isSessionPaused(ctx);
  if (pause.paused || (ctx && ctx.loggedIn === false)) {
    const err = new Error(
      `Blocked ${kind}: account is paused (${pause.reason || "logged_out"}) to prevent escalation. Clear restriction/checkpoint manually first.`
    );
    err.code = "FCA_CHECKPOINT_PAUSED";
    err.fatal = true;
    throw err;
  }
  await awaitSlot(ctx, limits);
}

const requestWindows = new Map();

/** Deterministic-but-human jitter: jagged, never a fixed rhythm. */
function humanJitter(baseMs) {
  const spread = baseMs * 0.6;
  return Math.round(baseMs + Math.random() * spread);
}

function rollingCount(key, now) {
  const window = requestWindows.get(key) || [];
  const fresh = window.filter((ts) => now - ts < 60000);
  requestWindows.set(key, fresh);
  return fresh;
}

async function awaitSlot(ctx, limits = {}) {
  const opts = { ...DEFAULT_LIMITS, ...limits };
  const key = (ctx && ctx.userID) || "global";
  const now = Date.now();
  const window = rollingCount(key, now);

  if (window.length >= opts.maxPerMinute) {
    const oldest = window[0];
    const wait = Math.max(1000, 60000 - (now - oldest) + humanJitter(500));
    await sleep(wait);
    return awaitSlot(ctx, limits);
  }

  const last = ctx && ctx._lastRequestAt ? ctx._lastRequestAt : 0;
  const gap = now - last;
  const required = opts.minGapMs + humanJitter(300);
  if (gap < required) await sleep(required - gap);

  const stamp = Date.now();
  const fresh = rollingCount(key, stamp);
  fresh.push(stamp);
  if (ctx) ctx._lastRequestAt = stamp;
  requestWindows.set(key, fresh);

  // Occasional longer pause, the way a human reads a thread before replying.
  if (fresh.length % 25 === 0) await sleep(humanJitter(opts.burstCooldownMs));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRateSnapshot(ctx) {
  const key = (ctx && ctx.userID) || "global";
  const window = rollingCount(key, Date.now());
  return {
    requestsLastMinute: window.length,
    lastRequestAt: (ctx && ctx._lastRequestAt) || null,
    minGapMs: DEFAULT_LIMITS.minGapMs,
    maxPerMinute: DEFAULT_LIMITS.maxPerMinute,
  };
}

/*
 * Quiet keep-warm
 */

async function warmSession(ctx, jar, utils, globalOptions) {
  if (!ctx || !jar || ctx.loggedIn === false) return { ok: false, skipped: true };
  try {
    await awaitSlot(ctx);
    const res = await utils
      .get("https://www.facebook.com/", jar, null, globalOptions, ctx, { noRef: false })
      .then(utils.saveCookies(jar));
    const url = res?.request?.uri?.href || res?.request?.href || "";
    const body = typeof res?.body === "string" ? res.body : "";
    const hitLogin = /\/login(?:\.php|\/|\?|$)/i.test(url);
    const hitMultipleSessions = /can't create multiple sessions|multiple sessions|we added a restriction to your account/i.test(body);
    const locked = hitMultipleSessions || /\/checkpoint(?:\/|\?|$)/i.test(url) ||
      (/\/checkpoint\/block/i.test(body) && /automated behavior|account locked|account suspended/i.test(body));

    if (!hitLogin && !locked && body) {
      const tokenMatch =
        body.match(/\["DTSGInit(?:ial)?Data",\[\],\{"token":"([^"]+)"/) ||
        body.match(/"dtsg":\{"token":"([^"]+)"/);
      const lsdMatch =
        body.match(/\["LSD",\[\],\{"token":"([^"]+)"/) ||
        body.match(/"lsd"\s*:\s*"([^"]+)"/);
      if (lsdMatch && lsdMatch[1]) {
        ctx.lsd = lsdMatch[1];
      }
      if (tokenMatch && tokenMatch[1]) {
        ctx.fb_dtsg = tokenMatch[1];
        ctx.jazoest = typeof utils.generateJazoest === "function"
          ? utils.generateJazoest(ctx.fb_dtsg)
          : (() => {
              let sum = 0;
              for (let i = 0; i < ctx.fb_dtsg.length; i++) sum += ctx.fb_dtsg.charCodeAt(i);
              return "2" + sum;
            })();
        ctx.ttstamp = ctx.jazoest;
        try {
          const all = storage.readJson("fb_dtsg_data.json", {});
          if (ctx.userID) {
            all[ctx.userID] = {
              fb_dtsg: ctx.fb_dtsg,
              jazoest: ctx.jazoest,
              ...(ctx.lsd ? { lsd: ctx.lsd } : {}),
              updatedAt: new Date().toISOString(),
            };
            storage.writeJson("fb_dtsg_data.json", all);
          }
        } catch (_) {}
      }
    }

    return {
      ok: !locked && !hitLogin,
      hitLogin,
      hitMultipleSessions,
      res,
      statusCode: res?.statusCode || null,
      warm: !locked && !hitLogin,
    };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

function startWarmLoop(ctx, jar, utils, globalOptions, options = {}) {
  // Single consolidated keep-alive + token refresh loop (6-8h interval).
  // Replaces overlapping scheduleKeepAlive + scheduleTokenRefresh + warmLoop timers.
  const minMinutes = Number(options.minMinutes) || 360;
  const maxMinutes = Number(options.maxMinutes) || 480;
  const onTick = typeof options.onTick === "function" ? options.onTick : null;
  let stopped = false;
  let handle = null;

  const nextDelay = () =>
    humanJitter(((minMinutes + Math.random() * (maxMinutes - minMinutes)) * 60000)) | 0;

  const tick = async () => {
    if (stopped || !ctx || ctx.loggedIn === false || ctx._checkpointBlocked) return;
    const pause = isSessionPaused(ctx);
    if (pause.paused) {
      if (pause.reason === "checkpoint_blocked" || pause.reason === "multiple_sessions" || pause.reason === "blocked") {
        stopped = true;
        return;
      }
      handle = setTimeout(tick, Math.max(60000, pause.until - Date.now()));
      if (typeof handle.unref === "function") handle.unref();
      return;
    }

    const result = await warmSession(ctx, jar, utils, globalOptions);
    if (result.warm && onTick) {
      try {
        await onTick(result);
      } catch (_) {}
    }
    if (utils && typeof utils.log === "function") {
      if (result.warm) utils.log("antiSuspension", `Session warmed & tokens checked for ${ctx.userID}`);
      else if (result.hitLogin) {
        utils.warn("antiSuspension", `Warm-up detected login redirect for ${ctx.userID} — stopping loop`);
        stopped = true;
        return;
      } else if (!result.skipped) {
        const reason = result.hitMultipleSessions ? "multiple sessions restriction" : (result.error || "checkpoint detected");
        utils.warn("antiSuspension", `Warm-up stopped: ${reason}`);
        recordRiskSignal(ctx, result.hitMultipleSessions ? "multiple_sessions" : "checkpoint");
        stopped = true;
        if (typeof ctx._stopLifecycle === "function") {
          try { ctx._stopLifecycle(); } catch (_) {}
        }
        return;
      }
    }
    if (!stopped) {
      handle = setTimeout(tick, nextDelay());
      if (typeof handle.unref === "function") handle.unref();
    }
  };

  handle = setTimeout(tick, nextDelay());
  if (typeof handle.unref === "function") handle.unref();

  return {
    stop() {
      stopped = true;
      if (handle) clearTimeout(handle);
      handle = null;
    },
    get running() {
      return !stopped;
    },
  };
}

/*
 * Logout prevention
 */

function classifySessionSignal(error) {
  const text = `${error?.error || ""} ${error?.errorDescription || ""} ${error?.message || ""}`.toLowerCase();
  const code = Number(error?.errorCode || error?.error || error?.code);
  const status = Number(error?.statusCode || error?.status || error?.response?.status) || 0;

  if (/can't create multiple sessions|multiple sessions|we added a restriction/.test(text)) {
    return { kind: "multiple_sessions", action: "stop", fatal: true };
  }
  if (code === 1357001 || code === 1357053 || /blocked the login|not logged in/.test(text)) {
    return { kind: "blocked", action: "stop", fatal: true };
  }
  if (code === 1357004 || /closing and re-?opening your browser/.test(text)) {
    return { kind: "stale_token", action: "refresh", fatal: false };
  }
  if (code === 368 || code === 1675004 || /temporarily blocked|spam|action blocked|rate limit exceeded/.test(text)) {
    return { kind: "rate_limited", action: "pause", fatal: false };
  }
  if (/checkpoint|unvetted|identity|automated behavior/.test(text)) {
    return { kind: "checkpoint", action: "pause", fatal: true };
  }
  if (code === 190 || status === 401 || status === 403) {
    return { kind: "expired", action: "refresh", fatal: false };
  }
  if (/session (expired|invalid)|please (log|re-?login)/.test(text)) {
    return { kind: "expired", action: "refresh", fatal: false };
  }
  return { kind: "unknown", action: "ignore", fatal: false };
}

module.exports = {
  FINGERPRINTS,
  DEFAULT_LIMITS,
  getSecChUaForMajor,
  buildHeaders,
  buildWebSocketHeaders,
  fingerprintFor,
  pickFingerprint,
  getDeviceProfile,
  isSessionPaused,
  recordRiskSignal,
  awaitSlot,
  guardSend,
  humanJitter,
  getRateSnapshot,
  warmSession,
  startWarmLoop,
  classifySessionSignal,
  sleep,
};
