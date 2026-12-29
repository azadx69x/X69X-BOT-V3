// Made by @azadx69x
"use strict";

const antiSuspension = require("./antiSuspension");
const storage = require("./storage");
const protocolPatcher = require("./protocolPatcher");
const chalk = require("chalk");
const gradient = require("gradient-string");
const echaceb = gradient(["#0061ff", "#681297"]);
const ws = echaceb("fca-azadx69x");
const verboseLogging = process.env.FCA_VERBOSE_LOGS === "true";

class CustomError extends Error {
    constructor(obj) {
        if (typeof obj === "string") {
            super(obj);
            this.error = obj;
        } else if (obj && typeof obj === "object") {
            super(obj.error || obj.message || "FCA CustomError");
            Object.assign(this, obj);
        } else {
            super("FCA CustomError");
        }
        this.name = "CustomError";
    }
}

function generateJazoest(fbDtsg) {
    if (!fbDtsg || typeof fbDtsg !== "string") return "";
    let sum = 0;
    for (let i = 0; i < fbDtsg.length; i++) sum += fbDtsg.charCodeAt(i);
    return "2" + sum;
}

function isHeaderOptionsObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    if (value.userID || value.jar || value.globalOptions || value.loggedIn !== undefined) return false;
    const keys = Object.keys(value);
    if (keys.length === 0) return false;
    return keys.every((k) =>
        ["noRef", "referer", "Referer", "origin", "Origin", "headers", "customUserAgent", "Content-Type", "content-type", "X-FB-Friendly-Name", "X-MSGR-Region"].includes(k)
    );
}

function normalizeCtxAndHeader(ctx, customHeader) {
    if (!customHeader && isHeaderOptionsObject(ctx)) {
        return { ctx: null, customHeader: ctx };
    }
    const merged = customHeader && typeof customHeader === "object" ? { ...customHeader } : {};
    if (merged.headers && typeof merged.headers === "object") {
        const nested = merged.headers;
        delete merged.headers;
        Object.assign(merged, nested);
    }
    if (ctx && typeof ctx === "object" && ctx.headers && typeof ctx.headers === "object" && !ctx.userID && !ctx.jar) {
        Object.assign(merged, ctx.headers);
        return { ctx: null, customHeader: merged };
    }
    return { ctx: ctx || null, customHeader: merged };
}

const requestDelays = new Map();
const MIN_REQUEST_DELAY = antiSuspension.DEFAULT_LIMITS.minGapMs;
const MAX_REQUESTS_PER_MINUTE = antiSuspension.DEFAULT_LIMITS.maxPerMinute;
const DEFAULT_USER_KEY = "global";

const FB_DOMAINS = [
    "https://www.facebook.com",
    "https://m.facebook.com",
    "https://web.facebook.com",
    "https://business.facebook.com",
    "https://www.messenger.com"
];

const SHARED_COOKIE_DOMAINS = [
    ".facebook.com", ".messenger.com",
    "facebook.com", "messenger.com",
    "www.facebook.com", "www.messenger.com"
];

const CRITICAL_COOKIE_KEYS = [
    "c_user", "xs", "fr", "sb", "datr", "wd",
    "spin", "presence", "_js_datr", "_js_reg_fb_ref"
];

const logoutCooldowns = new Map();
const LOGOUT_COOLDOWN_MS = 60 * 1000;
const LOGOUT_GLOBAL_COOLDOWN_MS = 30 * 1000;
let lastGlobalLogout = 0;

function getRandomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function withTimeout(value, timeoutMs, label = "operation") {
    const limit = Math.max(1, Number(timeoutMs) || 1);
    const operation = typeof value === "function"
        ? Promise.resolve().then(value)
        : Promise.resolve(value);
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${limit}ms`)), limit);
    });
    return Promise.race([operation, timeout]).finally(() => clearTimeout(timer));
}

function safeJsonParse(value, fallback = null) {
    if (value == null) return fallback;
    if (typeof value === "object" && !Buffer.isBuffer(value)) return value;
    try {
        return JSON.parse(Buffer.isBuffer(value) ? value.toString("utf8") : String(value));
    }
    catch (_) {
        return fallback;
    }
}

function normalizeThreadID(threadID) {
    if (threadID == null) return null;
    const value = String(threadID).trim();
    return value || null;
}

function isTransientError(error) {
    const status = Number(error?.statusCode || error?.status || error?.response?.status);
    const code = String(error?.code || error?.error || "").toLowerCase();
    if ([408, 425, 429, 500, 502, 503, 504].includes(status)) return true;
    return /timeout|timed out|socket|network|econn|reset|temporar|offline|rate limit/.test(
        `${code} ${error?.message || ""}`.toLowerCase()
    );
}

function redactError(error) {
    if (!error) return null;
    return {
        name: error.name || "Error",
        message: String(error.message || error.error || error),
        code: error.code || error.errorCode || null,
        status: error.statusCode || error.status || error.response?.status || null,
        transient: isTransientError(error),
    };
}

function extractUploadMetadata(resData) {
    if (resData == null) return null;
    if (Buffer.isBuffer(resData)) return null;

    let data = resData;
    if (typeof data === "string") data = safeJsonParse(data, null);

    // parseAndCheckLogin can hand back an array (single-object bodies get
    // wrapped, and Facebook may split a body into several objects). Unwrap
    // recursively so both shapes reach the same metadata reader.
    if (Array.isArray(data)) {
        for (const entry of data) {
            const found = extractUploadMetadata(entry);
            if (found) return found;
        }
        return null;
    }
    if (data == null || typeof data !== "object") return null;

    let payload = data.payload;
    if (payload && typeof payload === "string") payload = safeJsonParse(payload, null);
    if (payload && typeof payload === "object" && payload.payload != null) {
        const nested = typeof payload.payload === "string" ? safeJsonParse(payload.payload, null) : payload.payload;
        if (nested && typeof nested === "object" && (nested.metadata || nested.error)) payload = nested;
    }

    if (payload && payload.error) return null;
    if (data.error) return null;
    if (!payload || typeof payload !== "object") return null;

    const metadata = payload.metadata;
    if (!metadata || typeof metadata !== "object") return null;

    // Facebook has returned both an array and an object keyed by upload name
    // (for example { upload_1024: { image_id: "..." } }). Do not treat the
    // keyed container itself as the attachment metadata.
    const candidates = Array.isArray(metadata)
        ? metadata
        : [metadata, ...Object.values(metadata)];
    for (const candidate of candidates) {
        if (!candidate || typeof candidate !== "object" || Object.keys(candidate).length === 0) continue;
        if (resolveAttachmentTarget(candidate) || candidate.filetype || candidate.fileType || candidate.filename) {
            return candidate;
        }
    }
    return null;
}

function resolveAttachmentTarget(file) {
    if (!file || typeof file !== "object") return null;

    const directFields = {
        imageid: "image_ids",
        photoid: "image_ids",
        gifid: "gif_ids",
        fileid: "file_ids",
        videoid: "video_ids",
        audioid: "audio_ids",
    };

    // 1. The normal shape: exactly one known *_id key, in any position.
    for (const name of Object.keys(file)) {
        const normalized = name.replace(/[^a-z0-9]/gi, "").toLowerCase();
        if (Object.prototype.hasOwnProperty.call(directFields, normalized) && file[name] != null) {
            return { field: directFields[normalized], id: String(file[name]) };
        }
    }

    // 2. Fallback: some responses only carry a generic id plus a mime type.
    const id = file.id ?? file.fbid ?? file.attachment_id ?? file.legacy_attachment_id;
    if (id == null) return null;
    const mime = String(file.filetype || file.type || file.attachment_type || "").toLowerCase();
    const byMime = [
        ["image/gif", "gif_ids"],
        ["image/", "image_ids"],
        ["video/", "video_ids"],
        ["audio/", "audio_ids"],
    ];
    for (const [prefix, field] of byMime) {
        if (mime.startsWith(prefix)) return { field, id: String(id) };
    }
    // Unknown mime but we do have an id: treat it as a generic file.
    return mime ? { field: "file_ids", id: String(id) } : null;
}

function getAttachmentContentType(attachment) {
    if (!attachment || typeof attachment !== "object") return "";
    const candidates = [
        attachment.headers,
        attachment.response && attachment.response.headers,
        attachment.data && attachment.data.headers
    ];
    for (const headers of candidates) {
        if (!headers || typeof headers !== "object") continue;
        const value = headers["content-type"] || headers["Content-Type"];
        if (value) return String(value).split(";", 1)[0].trim().toLowerCase();
    }
    return "";
}

/** The stream to upload, unwrapping an axios response if one was passed. */
function getAttachmentStream(attachment) {
    if (attachment && typeof attachment === "object" && isReadableStream(attachment.data)) {
        return attachment.data;
    }
    return attachment;
}

const ATTACHMENT_MIME_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/bmp": "bmp",
    "image/svg+xml": "svg",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
    "video/x-msvideo": "avi",
    "video/x-matroska": "mkv",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/webm": "webm",
    "audio/flac": "flac",
    "application/pdf": "pdf",
    "application/zip": "zip"
};

function prepareAttachment(attachment, index) {
    const stream = getAttachmentStream(attachment);
    if (!stream || typeof stream !== "object") return stream;

    const headers = (attachment && attachment.headers) || stream.headers || {};
    const contentType =
        getAttachmentContentType(attachment) ||
        headers["content-type"] ||
        headers["Content-Type"] ||
        "";
    const disposition = headers["content-disposition"] || headers["Content-Disposition"] || "";
    const dispositionMatch = /filename\*?=(?:UTF-8''|["']?)([^;"']+)/i.exec(disposition);
    const normalizedType = String(contentType).split(";", 1)[0].trim().toLowerCase();

    const currentPath = typeof stream.path === "string" ? stream.path.split(/[?#]/)[0] : "";
    const currentExt = currentPath && currentPath.includes(".")
        ? currentPath.split(".").pop().toLowerCase()
        : "";
    const extension = ATTACHMENT_MIME_EXTENSIONS[normalizedType] || currentExt;

    // An fs stream already carries a real, descriptive path — leave it alone.
    const hasUsablePath = currentPath && currentPath.includes(".") && currentExt && currentExt !== "noext" && currentExt !== "bin";
    if (!hasUsablePath) {
        const named = [dispositionMatch && dispositionMatch[1], stream.name && String(stream.name)].find(Boolean);
        const base = named && named.includes(".") ? named : "attachment_" + index;
        stream.path = extension && !base.toLowerCase().endsWith("." + extension)
            ? base.replace(/\.[a-z0-9]+$/i, "") + "." + extension
            : base;
    }

    if (!stream.path || !String(stream.path).includes(".")) {
        throw {
            error:
                "Cannot determine a filename for the attachment. Pass an fs.createReadStream " +
                "or a stream whose path/name ends in a media extension."
        };
    }

    return stream;
}


function getRuntimeSnapshot(ctx = {}) {
    return {
        userID: ctx.userID || null,
        loggedIn: ctx.loggedIn !== false,
        mqttConnected: Boolean(ctx.mqttClient?.connected),
        lastSeqId: ctx.lastSeqId || null,
        syncToken: Boolean(ctx.syncToken),
        cachedThreads: ctx._threadMetadata instanceof Map ? ctx._threadMetadata.size : 0,
        cachedGroups: ctx._groupThreadIDs instanceof Set ? ctx._groupThreadIDs.size : 0,
        typingThreads: ctx.typingCounters instanceof Map ? ctx.typingCounters.size : 0,
    };
}

async function throttleRequest(userID = DEFAULT_USER_KEY, ctx) {
    // Delegate to the shared anti-suspension limiter so the gap, the rolling
    // per-minute ceiling and the burst cooldown are all enforced in one place.
    const target = ctx || { userID };
    if (!target.userID) target.userID = userID;
    return antiSuspension.awaitSlot(target, {
        minGapMs: MIN_REQUEST_DELAY,
        maxPerMinute: MAX_REQUESTS_PER_MINUTE,
    });
}

function expireEveryCookie(jar) {
    if (!jar || typeof jar.getCookies !== "function") return;

    FB_DOMAINS.forEach((siteUrl) => {
        let cookies = [];
        try { cookies = jar.getCookies(siteUrl); } catch (_) { return; }

        cookies.forEach((c) => {
            try {
                const key = c.key;
                const path = c.path || "/";
                const cookieDomain = (c.domain || "").replace(/^\./, "");
                const hostPart = cookieDomain ? `Domain=.${cookieDomain}; ` : "";
                const expired =
                    `${key}=deleted; Path=${path}; ${hostPart}` +
                    `Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
                jar.setCookie(expired, "https://www.facebook.com");
                jar.setCookie(expired, "https://www.messenger.com");
                jar.setCookie(expired, siteUrl);
            } catch (_) {}
        });
    });

    SHARED_COOKIE_DOMAINS.forEach((dom) => {
        CRITICAL_COOKIE_KEYS.forEach((key) => {
            try {
                const expired =
                    `${key}=; Path=/; Domain=${dom}; ` +
                    `Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0`;
                jar.setCookie(expired, "https://www.facebook.com");
                jar.setCookie(expired, "https://www.messenger.com");
            } catch (_) {}
        });
    });
}

function clearAllCookies(jar) {
    if (!jar || typeof jar.getCookies !== "function") return Promise.resolve();

    const store = jar._jar && jar._jar.store;
    if (store && typeof store.removeAllCookies === "function") {
        return new Promise((resolve) => {
            try {
                store.removeAllCookies(() => {
                    expireEveryCookie(jar);
                    resolve();
                });
            } catch (_) {
                expireEveryCookie(jar);
                resolve();
            }
        });
    }
    expireEveryCookie(jar);
    return Promise.resolve();
}

async function waitForLogoutCooldown(userID) {
    const key = userID || DEFAULT_USER_KEY;
    const lastUser = logoutCooldowns.get(key) || 0;
    if (Date.now() - lastUser < LOGOUT_COOLDOWN_MS) {
        await sleep(LOGOUT_COOLDOWN_MS - (Date.now() - lastUser));
    }
    if (Date.now() - lastGlobalLogout < LOGOUT_GLOBAL_COOLDOWN_MS) {
        await sleep(LOGOUT_GLOBAL_COOLDOWN_MS - (Date.now() - lastGlobalLogout));
    }
    logoutCooldowns.set(key, Date.now());
    lastGlobalLogout = Date.now();
}

const modernUserAgents = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0"
];

function randomUserAgent() {
    return modernUserAgents[getRandomInt(0, modernUserAgents.length - 1)];
}

const baseHeaders = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-User": "?1",
    "Sec-Fetch-Dest": "document",
    "Cache-Control": "max-age=0"
};

function getHeaders(url, options, ctx, customHeader) {
    // Normalize callers that accidentally pass { noRef: true } in the ctx slot.
    const norm = normalizeCtxAndHeader(ctx, customHeader);
    const activeCtx = norm.ctx;
    const header = norm.customHeader;
    // One stable fingerprint per account, for every request in the session.
    // Randomising the UA/headers per request is what gets accounts locked.
    const fingerprint = antiSuspension.fingerprintFor(activeCtx);
    if (options && typeof options.userAgent === "string" && options.userAgent.trim() && !header.customUserAgent) {
        header.customUserAgent = options.userAgent.trim();
    }
    if (activeCtx && activeCtx.region) header["X-MSGR-Region"] = activeCtx.region;
    return antiSuspension.buildHeaders(fingerprint, url, header);
}

let request = require("request").defaults({
    jar: true,
    headers: getHeaders("https://www.facebook.com")
});

function getJar() {
    return request.jar();
}

const stream = require("stream");
const querystring = require("querystring");
const url = require("url");

function setProxy(proxy) {
    request = require("request").defaults({
        jar: true,
        headers: getHeaders("https://www.facebook.com"),
        ...(proxy && { proxy })
    });
}

function isReadableStream(obj) {
    return obj instanceof stream.Stream && typeof obj._read == "function" && getType(obj._readableState) == "Object";
}

function cleanGet(url) {
    return new Promise((resolve, reject) => {
        request.get(url, { timeout: 60000 }, (error, res) => error ? reject(error) : resolve(res));
    });
}

async function get(url, jar, qs, options, ctx, customHeader) {
    const norm = normalizeCtxAndHeader(ctx, customHeader);
    const activeCtx = norm.ctx;
    await throttleRequest(activeCtx?.userID || DEFAULT_USER_KEY, activeCtx);
    return new Promise((resolve, reject) => {
        let query = qs;
        if (getType(qs) == "Object") {
            query = { ...qs };
            for (let prop in query)
                if (getType(query[prop]) == 'Object') query[prop] = JSON.stringify(query[prop]);
        }
        request.get(url, {
            headers: getHeaders(url, options, activeCtx, norm.customHeader),
            timeout: 60000, qs: query, jar, gzip: true
        }, (error, res) => error ? reject(error) : resolve(res));
    });
}

async function post(url, jar, form, options, ctx, customHeader) {
    const norm = normalizeCtxAndHeader(ctx, customHeader);
    const activeCtx = norm.ctx;
    await throttleRequest(activeCtx?.userID || DEFAULT_USER_KEY, activeCtx);
    const extraHeaders = { ...norm.customHeader };
    if (form && form.lsd && !extraHeaders["x-fb-lsd"] && !extraHeaders["X-FB-LSD"] && /facebook\.com|messenger\.com/i.test(String(url || ""))) {
        extraHeaders["x-fb-lsd"] = String(form.lsd);
    }
    if (form && form.fb_api_req_friendly_name && !extraHeaders["x-fb-friendly-name"] && !extraHeaders["X-FB-Friendly-Name"]) {
        extraHeaders["x-fb-friendly-name"] = String(form.fb_api_req_friendly_name);
    }
    return new Promise((resolve, reject) => {
        request.post(url, {
            headers: getHeaders(url, options, activeCtx, extraHeaders),
            timeout: 60000, form, jar, gzip: true
        }, (error, res) => error ? reject(error) : resolve(res));
    });
}

async function postFormData(url, jar, form, qs, options, ctx, customHeader) {
    const norm = normalizeCtxAndHeader(ctx, customHeader);
    const activeCtx = norm.ctx;
    await throttleRequest(activeCtx?.userID || DEFAULT_USER_KEY, activeCtx);
    return new Promise((resolve, reject) => {
        let query = qs;
        if (getType(qs) == "Object") {
            query = { ...qs };
            for (let prop in query)
                if (getType(query[prop]) == 'Object') query[prop] = JSON.stringify(query[prop]);
        }
        const headers = getHeaders(url, options, activeCtx, norm.customHeader);
        // Let request/form-data generate multipart/form-data with its boundary.
        delete headers["content-type"];
        delete headers["Content-Type"];
        request.post(url, {
            headers,
            timeout: 60000, formData: form, qs: query, jar, gzip: true
        }, (error, res) => error ? reject(error) : resolve(res));
    });
}

function padZeros(val, len) {
    val = String(val); len = len || 2;
    while (val.length < len) val = "0" + val;
    return val;
}

function generateThreadingID(clientID) {
    return "<" + Date.now() + ":" + Math.floor(Math.random() * 4294967295) + "-" + clientID + "@mail.projektitan.com>";
}

function binaryToDecimal(data) {
    let ret = "";
    while (data !== "0") {
        let end = 0, fullName = "", i = 0;
        for (; i < data.length; i++) {
            end = 2 * end + parseInt(data[i], 10);
            if (end >= 10) { fullName += "1"; end -= 10; }
            else fullName += "0";
        }
        ret = end.toString() + ret;
        data = fullName.slice(fullName.indexOf("1"));
    }
    return ret;
}

function generateOfflineThreadingID() {
    const ret = Date.now();
    const value = Math.floor(Math.random() * 4294967295);
    const str = ("0000000000000000000000" + value.toString(2)).slice(-22);
    return binaryToDecimal(ret.toString(2) + str);
}

let h;
const i = {};
const j = {
    _: "%", A: "%2", B: "000", C: "%7d", D: "%7b%22", E: "%2c%22", F: "%22%3a",
    G: "%2c%22ut%22%3a1", H: "%2c%22bls%22%3a", I: "%2c%22n%22%3a%22%",
    J: "%22%3a%7b%22i%22%3a0%7d", K: "%2c%22pt%22%3a0%2c%22vis%22%3a",
    L: "%2c%22ch%22%3a%7b%22h%22%3a%22", M: "%7b%22v%22%3a2%2c%22time%22%3a1",
    N: ".channel%22%2c%22sub%22%3a%5b", O: "%2c%22sb%22%3a1%2c%22t%22%3a%5b",
    P: "%2c%22ud%22%3a100%2c%22lc%22%3a0", Q: "%5d%2c%22f%22%3anull%2c%22uct%22%3a",
    R: ".channel%22%2c%22sub%22%3a%5b1%5d", S: "%22%2c%22m%22%3a0%7d%2c%7b%22i%22%3a",
    T: "%2c%22blc%22%3a1%2c%22snd%22%3a1%2c%22ct%22%3a", U: "%2c%22blc%22%3a0%2c%22snd%22%3a1%2c%22ct%22%3a",
    V: "%2c%22blc%22%3a0%2c%22snd%22%3a0%2c%22ct%22%3a", W: "%2c%22s%22%3a0%2c%22blo%22%3a0%7d%2c%22bl%22%3a%7b%22ac%22%3a",
    X: "%2c%22ri%22%3a0%7d%2c%22state%22%3a%7b%22p%22%3a0%2c%22ut%22%3a1",
    Y: "%2c%22pt%22%3a0%2c%22vis%22%3a1%2c%22bls%22%3a0%2c%22blc%22%3a0%2c%22snd%22%3a1%2c%22ct%22%3a",
    Z: "%2c%22sb%22%3a1%2c%22t%22%3a%5b%5d%2c%22f%22%3anull%2c%22uct%22%3a0%2c%22s%22%3a0%2c%22blo%22%3a0%7d%2c%22bl%22%3a%7b%22ac%22%3a"
};

(function() {
    const l = [];
    for (const m in j) { i[j[m]] = m; l.push(j[m]); }
    l.reverse();
    h = new RegExp(l.join("|"), "g");
})();

function presenceEncode(str) {
    return encodeURIComponent(str)
        .replace(/([_A-Z])|%../g, (m, n) => n ? "%" + n.charCodeAt(0).toString(16) : m)
        .toLowerCase()
        .replace(h, (m) => i[m]);
}

function generatePresence(userID) {
    const now = Date.now();
    const ts = now + getRandomInt(-10000, 10000);
    const status = getRandomInt(0, 2);
    return "E" + presenceEncode(JSON.stringify({
        v: 3, time: Math.floor(ts / 1000), user: userID,
        state: { ut: status, t2: [], lm2: null, uct2: ts, tr: null, tw: getRandomInt(100, 2000), at: ts },
        ch: { ["p_" + userID]: 0 }
    }));
}

function generateAccessiblityCookie() {
    const time = Date.now();
    return encodeURIComponent(JSON.stringify({
        sr: 0, "sr-ts": time, jk: 0, "jk-ts": time,
        kb: 0, "kb-ts": time, hcm: 0, "hcm-ts": time
    }));
}

function getGUID() {
    let sectionLength = Date.now();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c) {
        const r = Math.floor((sectionLength + Math.random() * 16) % 16);
        sectionLength = Math.floor(sectionLength / 16);
        return (c == "x" ? r : (r & 7) | 8).toString(16);
    });
}

function getExtension(original_extension, fullFileName = "") {
    if (original_extension) return original_extension;
    const extension = fullFileName.split(".").pop();
    return extension === fullFileName ? "" : extension;
}

function _formatAttachment(attachment1, attachment2) {
    const fullFileName = attachment1.filename;
    const fileSize = Number(attachment1.fileSize || 0);
    const durationVideo = attachment1.genericMetadata ? Number(attachment1.genericMetadata.videoLength) : undefined;
    const durationAudio = attachment1.genericMetadata ? Number(attachment1.genericMetadata.duration) : undefined;
    const mimeType = attachment1.mimeType;

    attachment2 = attachment2 || { id: "", image_data: {} };
    attachment1 = attachment1.mercury || attachment1;
    let blob = attachment1.blob_attachment || attachment1.sticker_attachment;
    let type = blob && blob.__typename ? blob.__typename : attachment1.attach_type;

    if (!type && attachment1.sticker_attachment) {
        type = "StickerAttachment"; blob = attachment1.sticker_attachment;
    } else if (!type && attachment1.extensible_attachment) {
        if (attachment1.extensible_attachment.story_attachment &&
            attachment1.extensible_attachment.story_attachment.target &&
            attachment1.extensible_attachment.story_attachment.target.__typename === "MessageLocation") {
            type = "MessageLocation";
        } else type = "ExtensibleAttachment";
        blob = attachment1.extensible_attachment;
    }

    switch (type) {
        case "sticker":
            return { type: "sticker", ID: attachment1.metadata.stickerID.toString(), url: attachment1.url,
                packID: attachment1.metadata.packID.toString(), spriteUrl: attachment1.metadata.spriteURI,
                spriteUrl2x: attachment1.metadata.spriteURI2x, width: attachment1.metadata.width,
                height: attachment1.metadata.height, caption: attachment2.caption, description: attachment2.description,
                frameCount: attachment1.metadata.frameCount, frameRate: attachment1.metadata.frameRate,
                framesPerRow: attachment1.metadata.framesPerRow, framesPerCol: attachment1.metadata.framesPerCol,
                stickerID: attachment1.metadata.stickerID.toString(),
                spriteURI: attachment1.metadata.spriteURI, spriteURI2x: attachment1.metadata.spriteURI2x };
        case "file":
            return { type: "file", ID: attachment2.id.toString(), fullFileName, filename: attachment1.name,
                fileSize, original_extension: getExtension(attachment1.original_extension, fullFileName),
                mimeType, url: attachment1.url, isMalicious: attachment2.is_malicious,
                contentType: attachment2.mime_type, name: attachment1.name };
        case "photo":
            return { type: "photo", ID: attachment1.metadata.fbid.toString(), filename: attachment1.fileName,
                fullFileName, fileSize, original_extension: getExtension(attachment1.original_extension, fullFileName),
                mimeType, thumbnailUrl: attachment1.thumbnail_url, previewUrl: attachment1.preview_url,
                previewWidth: attachment1.preview_width, previewHeight: attachment1.preview_height,
                largePreviewUrl: attachment1.large_preview_url, largePreviewWidth: attachment1.large_preview_width,
                largePreviewHeight: attachment1.large_preview_height, url: attachment1.metadata.url,
                width: attachment1.metadata.dimensions.split(",")[0],
                height: attachment1.metadata.dimensions.split(",")[1], name: fullFileName };
        case "animated_image":
            return { type: "animated_image", ID: attachment2.id.toString(), filename: attachment2.filename,
                fullFileName, original_extension: getExtension(attachment2.original_extension, fullFileName),
                mimeType, previewUrl: attachment1.preview_url, previewWidth: attachment1.preview_width,
                previewHeight: attachment1.preview_height, url: attachment2.image_data.url,
                width: attachment2.image_data.width, height: attachment2.image_data.height,
                name: attachment1.name, facebookUrl: attachment1.url, thumbnailUrl: attachment1.thumbnail_url,
                rawGifImage: attachment2.image_data.raw_gif_image, rawWebpImage: attachment2.image_data.raw_webp_image,
                animatedGifUrl: attachment2.image_data.animated_gif_url,
                animatedGifPreviewUrl: attachment2.image_data.animated_gif_preview_url,
                animatedWebpUrl: attachment2.image_data.animated_webp_url,
                animatedWebpPreviewUrl: attachment2.image_data.animated_webp_preview_url };
        case "share":
            return { type: "share", ID: attachment1.share.share_id.toString(), url: attachment2.href,
                title: attachment1.share.title, description: attachment1.share.description,
                source: attachment1.share.source, image: attachment1.share.media.image,
                width: attachment1.share.media.image_size.width, height: attachment1.share.media.image_size.height,
                playable: attachment1.share.media.playable, duration: attachment1.share.media.duration,
                subattachments: attachment1.share.subattachments, properties: {},
                animatedImageSize: attachment1.share.media.animated_image_size,
                facebookUrl: attachment1.share.uri, target: attachment1.share.target,
                styleList: attachment1.share.style_list };
        case "video":
            return { type: "video", ID: attachment1.metadata.fbid.toString(), filename: attachment1.name,
                fullFileName, original_extension: getExtension(attachment1.original_extension, fullFileName),
                mimeType, duration: durationVideo, previewUrl: attachment1.preview_url,
                previewWidth: attachment1.preview_width, previewHeight: attachment1.preview_height,
                url: attachment1.url, width: attachment1.metadata.dimensions.width,
                height: attachment1.metadata.dimensions.height, videoType: "unknown",
                thumbnailUrl: attachment1.thumbnail_url };
        case "error":
            return { type: "error", attachment1, attachment2 };
        case "MessageImage":
            return { type: "photo", ID: blob.legacy_attachment_id, filename: blob.filename, fullFileName, fileSize,
                original_extension: getExtension(blob.original_extension, fullFileName), mimeType,
                thumbnailUrl: blob.thumbnail.uri, previewUrl: blob.preview.uri,
                previewWidth: blob.preview.width, previewHeight: blob.preview.height,
                largePreviewUrl: blob.large_preview.uri, largePreviewWidth: blob.large_preview.width,
                largePreviewHeight: blob.large_preview.height, url: blob.large_preview.uri,
                width: blob.original_dimensions.x, height: blob.original_dimensions.y, name: blob.filename };
        case "MessageAnimatedImage":
            return { type: "animated_image", ID: blob.legacy_attachment_id, filename: blob.filename, fullFileName,
                original_extension: getExtension(blob.original_extension, fullFileName), mimeType,
                previewUrl: blob.preview_image.uri, previewWidth: blob.preview_image.width,
                previewHeight: blob.preview_image.height, url: blob.animated_image.uri,
                width: blob.animated_image.width, height: blob.animated_image.height,
                thumbnailUrl: blob.preview_image.uri, name: blob.filename,
                facebookUrl: blob.animated_image.uri, rawGifImage: blob.animated_image.uri,
                animatedGifUrl: blob.animated_image.uri, animatedGifPreviewUrl: blob.preview_image.uri,
                animatedWebpUrl: blob.animated_image.uri, animatedWebpPreviewUrl: blob.preview_image.uri };
        case "MessageVideo":
            return { type: "video", ID: blob.legacy_attachment_id, filename: blob.filename, fullFileName,
                original_extension: getExtension(blob.original_extension, fullFileName), fileSize,
                duration: durationVideo, mimeType, previewUrl: blob.large_image.uri,
                previewWidth: blob.large_image.width, previewHeight: blob.large_image.height,
                url: blob.playable_url, width: blob.original_dimensions.x,
                height: blob.original_dimensions.y, videoType: blob.video_type.toLowerCase(),
                thumbnailUrl: blob.large_image.uri };
        case "MessageAudio":
            return { type: "audio", ID: blob.url_shimhash, filename: blob.filename, fullFileName, fileSize,
                duration: durationAudio, original_extension: getExtension(blob.original_extension, fullFileName),
                mimeType, audioType: blob.audio_type, url: blob.playable_url, isVoiceMail: blob.is_voicemail };
        case "StickerAttachment":
        case "Sticker":
            return { type: "sticker", ID: blob.id, url: blob.url,
                packID: blob.pack ? blob.pack.id : null, spriteUrl: blob.sprite_image,
                spriteUrl2x: blob.sprite_image_2x, width: blob.width, height: blob.height,
                caption: blob.label, description: blob.label, frameCount: blob.frame_count,
                frameRate: blob.frame_rate, framesPerRow: blob.frames_per_row,
                framesPerCol: blob.frames_per_column, stickerID: blob.id,
                spriteURI: blob.sprite_image, spriteURI2x: blob.sprite_image_2x };
        case "MessageLocation": {
            const urlAttach = blob.story_attachment.url;
            const mediaAttach = blob.story_attachment.media;
            let u = urlAttach;
            let where1 = "";
            try {
                u = new URL(urlAttach).searchParams.get("u") || urlAttach;
                where1 = new URL(u).searchParams.get("where1") || "";
            } catch (_) {}
            const address = where1.split(", ");
            let latitude, longitude;
            try { latitude = Number.parseFloat(address[0]); longitude = Number.parseFloat(address[1]); } catch (_) {}
            let imageUrl, width, height;
            if (mediaAttach && mediaAttach.image) {
                imageUrl = mediaAttach.image.uri;
                width = mediaAttach.image.width;
                height = mediaAttach.image.height;
            }
            return { type: "location", ID: blob.legacy_attachment_id, latitude, longitude,
                image: imageUrl, width, height, url: u || urlAttach, address: where1,
                facebookUrl: blob.story_attachment.url, target: blob.story_attachment.target,
                styleList: blob.story_attachment.style_list };
        }
        case "ExtensibleAttachment":
            return { type: "share", ID: blob.legacy_attachment_id, url: blob.story_attachment.url,
                title: blob.story_attachment.title_with_entities.text,
                description: blob.story_attachment.description && blob.story_attachment.description.text,
                source: blob.story_attachment.source ? blob.story_attachment.source.text : null,
                image: blob.story_attachment.media && blob.story_attachment.media.image && blob.story_attachment.media.image.uri,
                width: blob.story_attachment.media && blob.story_attachment.media.image && blob.story_attachment.media.image.width,
                height: blob.story_attachment.media && blob.story_attachment.media.image && blob.story_attachment.media.image.height,
                playable: blob.story_attachment.media && blob.story_attachment.media.is_playable,
                duration: blob.story_attachment.media && blob.story_attachment.media.playable_duration_in_ms,
                playableUrl: blob.story_attachment.media == null ? null : blob.story_attachment.media.playable_url,
                subattachments: blob.story_attachment.subattachments,
                properties: blob.story_attachment.properties.reduce((obj, cur) => (obj[cur.key] = cur.value.text, obj), {}),
                facebookUrl: blob.story_attachment.url, target: blob.story_attachment.target,
                styleList: blob.story_attachment.style_list };
        case "MessageFile":
            return { type: "file", ID: blob.message_file_fbid, fullFileName, filename: blob.filename, fileSize,
                mimeType: blob.mimetype, original_extension: blob.original_extension || fullFileName.split(".").pop(),
                url: blob.url, isMalicious: blob.is_malicious, contentType: blob.content_type, name: blob.filename };
        default:
            throw new Error("unrecognized attach_file of type " + type + "`" +
                JSON.stringify(attachment1, null, 4) + " attachment2: " +
                JSON.stringify(attachment2, null, 4) + "`");
    }
}

function formatAttachment(attachments, attachmentIds, attachmentMap, shareMap) {
    attachmentMap = shareMap || attachmentMap;
    return attachments ? attachments.map((val, i) => {
        if (!attachmentMap || !attachmentIds || !attachmentMap[attachmentIds[i]])
            return _formatAttachment(val);
        return _formatAttachment(val, attachmentMap[attachmentIds[i]]);
    }) : [];
}

function getMentionsFromDeltaMessage(delta) {
    const body = delta.body || "";
    const mentions = {};
    let mdata = [];
    if (delta.data && delta.data.prng) {
        try { mdata = JSON.parse(delta.data.prng); } catch (e) { mdata = []; }
    }
    if (mdata.length > 0) {
        for (let i = 0; i < mdata.length; i++) {
            mentions[String(mdata[i].i)] = body.substring(
                parseInt(mdata[i].o, 10) || 0,
                (parseInt(mdata[i].o, 10) || 0) + (parseInt(mdata[i].l, 10) || 0)
            );
        }
        return mentions;
    }
    const md = delta.messageMetadata;
    if (md && md.data && md.data.data && md.data.data.Gb && md.data.data.Gb.asMap && md.data.data.Gb.asMap.data) {
        const gbData = md.data.data.Gb.asMap.data;
        for (const key in gbData) {
            if (!Object.prototype.hasOwnProperty.call(gbData, key)) continue;
            const entry = gbData[key];
            if (entry && entry.asMap && entry.asMap.data) {
                const d = entry.asMap.data;
                const uid = d.id && d.id.asLong ? String(d.id.asLong) : null;
                const offset = parseInt(d.offset && d.offset.asLong ? d.offset.asLong : 0, 10);
                const len = parseInt(d.length && d.length.asLong ? d.length.asLong : 0, 10);
                if (uid != null) mentions[uid] = body.substring(offset, offset + len);
            }
        }
    }
    return mentions;
}

function formatDeltaMessage(m) {
    const md = m.delta.messageMetadata;
    return {
        type: "message", senderID: formatID(md.actorFbId.toString()),
        body: m.delta.body || "",
        threadID: formatID((md.threadKey.threadFbId || md.threadKey.otherUserFbId).toString()),
        messageID: md.messageId,
        attachments: (m.delta.attachments || []).map(v => _formatAttachment(v)),
        mentions: getMentionsFromDeltaMessage(m.delta),
        timestamp: md.timestamp,
        isGroup: !!md.threadKey.threadFbId,
        participantIDs: m.delta.participants
    };
}

function formatID(id) {
    if (id != undefined && id != null) return id.replace(/(fb)?id[:.]/, "");
    return id;
}

function formatMessage(m) {
    const originalMessage = m.message ? m.message : m;
    const obj = {
        type: "message", senderName: originalMessage.sender_name,
        senderID: formatID(originalMessage.sender_fbid.toString()),
        participantNames: originalMessage.group_thread_info ?
            originalMessage.group_thread_info.participant_names : [originalMessage.sender_name.split(" ")[0]],
        participantIDs: originalMessage.group_thread_info ?
            originalMessage.group_thread_info.participant_ids.map(v => formatID(v.toString())) :
            [formatID(originalMessage.sender_fbid)],
        body: originalMessage.body || "",
        threadID: formatID((originalMessage.thread_fbid || originalMessage.other_user_fbid).toString()),
        threadName: originalMessage.group_thread_info ?
            originalMessage.group_thread_info.name : originalMessage.sender_name,
        location: originalMessage.coordinates ? originalMessage.coordinates : null,
        messageID: originalMessage.mid ? originalMessage.mid.toString() : originalMessage.message_id,
        attachments: formatAttachment(originalMessage.attachments, originalMessage.attachmentIds,
            originalMessage.attachment_map, originalMessage.share_map),
        timestamp: originalMessage.timestamp,
        timestampAbsolute: originalMessage.timestamp_absolute,
        timestampRelative: originalMessage.timestamp_relative,
        timestampDatetime: originalMessage.timestamp_datetime,
        tags: originalMessage.tags,
        reactions: originalMessage.reactions ? originalMessage.reactions : [],
        isUnread: originalMessage.is_unread
    };
    if (m.type === "pages_messaging") obj.pageID = m.realtime_viewer_fbid.toString();
    obj.isGroup = obj.participantIDs.length > 2;
    return obj;
}

function formatEvent(m) {
    const originalMessage = m.message ? m.message : m;
    let logMessageType = originalMessage.log_message_type;
    let logMessageData;
    if (logMessageType === "log:generic-admin-text") {
        logMessageData = originalMessage.log_message_data.untypedData;
        logMessageType = getAdminTextMessageType(originalMessage.log_message_data.message_type);
    } else logMessageData = originalMessage.log_message_data;
    return Object.assign(formatMessage(originalMessage), {
        type: "event", logMessageType, logMessageData,
        logMessageBody: originalMessage.log_message_body
    });
}

function formatHistoryMessage(m) {
    if (m.action_type === "ma-type:log-message") return formatEvent(m);
    return formatMessage(m);
}

function getAdminTextMessageType(type) {
    switch (type) {
        case 'unpin_messages_v2': return 'log:unpin-message';
        case 'pin_messages_v2': return 'log:pin-message';
        case "change_thread_theme": return "log:thread-color";
        case "change_thread_icon":
        case 'change_thread_quick_reaction': return "log:thread-icon";
        case "change_thread_nickname": return "log:user-nickname";
        case "change_thread_admins": return "log:thread-admins";
        case "group_poll": return "log:thread-poll";
        case "change_thread_approval_mode": return "log:thread-approval-mode";
        case "messenger_call_log":
        case "participant_joined_group_call": return "log:thread-call";
        default: return type;
    }
}

function formatDeltaEvent(m) {
    let logMessageType, logMessageData;
    switch (m.class) {
        case "AdminTextMessage":
            logMessageData = m.untypedData;
            logMessageType = getAdminTextMessageType(m.type); break;
        case "ThreadName":
            logMessageType = "log:thread-name"; logMessageData = { name: m.name }; break;
        case "ParticipantsAddedToGroupThread":
            logMessageType = "log:subscribe"; logMessageData = { addedParticipants: m.addedParticipants }; break;
        case "ParticipantLeftGroupThread":
            logMessageType = "log:unsubscribe"; logMessageData = { leftParticipantFbId: m.leftParticipantFbId }; break;
        case "ApprovalQueue":
            logMessageType = "log:approval-queue";
            logMessageData = { approvalQueue: { action: m.action, recipientFbId: m.recipientFbId, requestSource: m.requestSource, ...m.messageMetadata } };
    }
    return {
        type: "event",
        threadID: formatID((m.messageMetadata.threadKey.threadFbId || m.messageMetadata.threadKey.otherUserFbId).toString()),
        messageID: m.messageMetadata.messageId.toString(),
        logMessageType, logMessageData, logMessageBody: m.messageMetadata.adminText,
        timestamp: m.messageMetadata.timestamp, author: m.messageMetadata.actorFbId,
        participantIDs: m.participants
    };
}

function formatTyp(event) {
    return {
        isTyping: !!event.st, from: event.from.toString(),
        threadID: formatID((event.to || event.thread_fbid || event.from).toString()),
        fromMobile: event.hasOwnProperty("from_mobile") ? event.from_mobile : true,
        userID: (event.realtime_viewer_fbid || event.from).toString(), type: "typ"
    };
}

function formatDeltaReadReceipt(delta) {
    return { reader: (delta.threadKey.otherUserFbId || delta.actorFbId).toString(),
        time: delta.actionTimestampMs,
        threadID: formatID((delta.threadKey.otherUserFbId || delta.threadKey.threadFbId).toString()),
        type: "read_receipt" };
}

function formatReadReceipt(event) {
    return { reader: event.reader.toString(), time: event.time,
        threadID: formatID((event.thread_fbid || event.reader).toString()), type: "read_receipt" };
}

function formatRead(event) {
    return { threadID: formatID(((event.chat_ids && event.chat_ids[0]) || (event.thread_fbids && event.thread_fbids[0])).toString()),
        time: event.timestamp, type: "read" };
}

function getFrom(str, startToken, endToken) {
    const start = str.indexOf(startToken) + startToken.length;
    if (start < startToken.length) return "";
    const lastHalf = str.substring(start);
    const end = lastHalf.indexOf(endToken);
    if (end === -1) throw Error("Could not find endTime `" + endToken + "` in the given string.");
    return lastHalf.substring(0, end);
}

function makeParsable(html) {
    const withoutForLoop = html.replace(/for\s*\(\s*;\s*;\s*\)\s*;\s*/, "");
    const trimmed = withoutForLoop.trim();
    // Facebook sometimes prefixes the payload with junk (e.g. "while(1);").
    const cleaned = trimmed
        .replace(/^while\s*\(\s*1\s*\)\s*;?/, "")
        .replace(/^for\s*\(\s*;\s*;\s*\)\s*;?/, "")
        .trim();
    if (!cleaned.includes("}{") && !/\}\r?\n *\{/.test(cleaned)) {
        return cleaned;
    }
    const maybeMultipleObjects = cleaned.split(/\}\r?\n *\{/);
    if (maybeMultipleObjects.length === 1) {
        return maybeMultipleObjects[0];
    }
    return "[" + maybeMultipleObjects.join("},{") + "]";
}

function decodeHtmlEntities(value) {
    return String(value)
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&#x27;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

function extractEmbeddedJson(html) {
    const result = [];
    const scriptPattern = /<script\b[^>]*(?:type=["']application\/(?:json|ld\+json)["']|data-sjs=["'])[^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    while ((match = scriptPattern.exec(html))) {
        const content = decodeHtmlEntities(match[1]).trim().replace(/^for\s*\(\s*;\s*;\s*\)\s*;\s*/, "");
        if (!content) continue;
        try {
            const parsed = JSON.parse(content);
            if (Array.isArray(parsed)) result.push(...parsed);
            else result.push(parsed);
        }
        catch (_) {}
    }
    return result;
}

async function json(url, jar, qs, options, ctx) {
    const response = await get(url, jar, qs, options, ctx);
    const body = response?.body ?? response;
    if (typeof body !== "string") return body;
    try {
        const parsed = JSON.parse(makeParsable(body));
        return Array.isArray(parsed) ? parsed : [parsed];
    }
    catch (error) {
        const embedded = extractEmbeddedJson(body);
        if (embedded.length) return embedded;

        const match = String(url).match(/^https?:\/\/(?:www\.)?facebook\.com\/(\d+)\/?$/i);
        if (match) {
            return [{
                id: match[1],
                __typename: "User",
                profile_tabs: [],
                name: null,
                url: String(url)
            }];
        }
        throw error;
    }
}

function arrToForm(form) {
    return arrayToObject(form, v => v.name, v => v.val);
}

function arrayToObject(arr, getKey, getValue) {
    return arr.reduce((acc, val) => (acc[getKey(val)] = getValue(val), acc), {});
}

function getSignatureID() {
    return Math.floor(Math.random() * 2147483648).toString(16);
}

function generateTimestampRelative() {
    const d = new Date();
    return d.getHours() + ":" + padZeros(d.getMinutes());
}

function makeDefaults(html, userID, ctx) {
    let reqCounter = 1;
    let revision = "";
    try {
        revision = getFrom(String(html || ""), 'revision":', ",");
    } catch (_) {
        revision = "";
    }
    function mergeWithDefaults(obj) {
        const fb_dtsg = ctx?.fb_dtsg || "";
        const jazoest = ctx?.jazoest || (fb_dtsg ? generateJazoest(fb_dtsg) : "");
        const lsd = ctx?.lsd || "";
        const newObj = {
            av: userID, __user: userID, __req: (reqCounter++).toString(36),
            __rev: revision, __a: 1,
            ...(fb_dtsg ? { fb_dtsg } : {}),
            ...(jazoest ? { jazoest } : {}),
            ...(lsd ? { lsd } : {})
        };
        if (obj && typeof obj === "object") {
            for (const prop in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, prop) && !newObj[prop] && obj[prop] !== undefined) {
                    newObj[prop] = obj[prop];
                }
            }
        }
        return protocolPatcher.patchForm(newObj, ctx);
    }
    function resolveCallArgs(ctxx, customHeader) {
        if (!customHeader && isHeaderOptionsObject(ctxx)) {
            return { targetCtx: ctx, header: ctxx };
        }
        if (ctxx && typeof ctxx === "object" && !ctxx.userID && !ctxx.jar) {
            // Someone passed globalOptions or {} as ctxx; keep active ctx so
            // the pinned account fingerprint is never lost.
            return { targetCtx: ctx, header: customHeader || {} };
        }
        return { targetCtx: ctxx || ctx, header: customHeader || {} };
    }
    return {
        get: (url, jar, qs, ctxx, customHeader = {}) => {
            const { targetCtx, header } = resolveCallArgs(ctxx, customHeader);
            return get(url, jar, mergeWithDefaults(qs), ctx.globalOptions, targetCtx, header);
        },
        post: (url, jar, form, ctxx, customHeader = {}) => {
            const { targetCtx, header } = resolveCallArgs(ctxx, customHeader);
            return post(url, jar, mergeWithDefaults(form), ctx.globalOptions, targetCtx, header);
        },
        postFormData: (url, jar, form, qs, ctxx, customHeader = {}) => {
            const { targetCtx, header } = resolveCallArgs(ctxx, customHeader);
            return postFormData(url, jar, mergeWithDefaults(form), mergeWithDefaults(qs), ctx.globalOptions, targetCtx, header);
        }
    };
}

function parseAndCheckLogin(ctx, http, retryCount) {
    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const _try = (tryData) => new Promise((resolve, reject) => {
        try { resolve(tryData()); } catch (error) { reject(error); }
    });

    if (retryCount == undefined) retryCount = 0;
    const MAX_RETRIES = 3;

    return function(data) {
        function any() {
            if (!data) {
                throw new Error("parseAndCheckLogin received empty response.");
            }
            if (data.statusCode >= 500 && data.statusCode < 600) {
                if (retryCount >= MAX_RETRIES) {
                    const err = new Error("Request retry failed. Check the `res` and `statusCode` property on this error.");
                    err.statusCode = data.statusCode; err.res = data.body;
                    err.error = "Request retry failed. Check the `res` and `statusCode` property on this error.";
                    throw err;
                }
                retryCount++;
                const baseDelay = Math.min(1000 * Math.pow(2, retryCount), 10000);
                const retryTime = baseDelay + getRandomInt(0, 1000);
                console.warn("parseAndCheckLogin", "Got status code " + data.statusCode + " - " + retryCount + ". attempt to retry in " + retryTime + " milliseconds...");
                const reqUri = data.request?.uri;
                if (!reqUri) {
                    throw new Error("Cannot retry request: missing request URI.");
                }
                const retryUrl = reqUri.protocol + "//" + reqUri.hostname + reqUri.pathname + (reqUri.search || "");
                const ct = String(data.request?.headers?.["content-type"] || "").split(";")[0].toLowerCase();
                if (ct === "multipart/form-data") {
                    return delay(retryTime).then(() => http.postFormData(retryUrl, ctx.jar, data.request.formData)).then(parseAndCheckLogin(ctx, http, retryCount));
                }
                if (String(data.request?.method || "POST").toUpperCase() === "GET") {
                    return delay(retryTime).then(() => http.get(retryUrl, ctx.jar)).then(parseAndCheckLogin(ctx, http, retryCount));
                }
                return delay(retryTime).then(() => http.post(retryUrl, ctx.jar, data.request.formData || data.request.form)).then(parseAndCheckLogin(ctx, http, retryCount));
            }
            if (data.statusCode === 404) return;
            if (data.statusCode === 401 || data.statusCode === 403) {
                const err = new Error("Session expired or invalid");
                err.statusCode = data.statusCode; err.error = "Not logged in."; err.res = data;
                throw err;
            }
            if (data.statusCode !== 200)
                throw new Error("parseAndCheckLogin got status code: " + data.statusCode + ". Bailing out of trying to parse response.");

            let res = null;
            try { res = JSON.parse(makeParsable(data.body)); }
            catch (e) {
                const err = new Error("JSON.parse error. Check the `detail` property on this error.");
                err.error = "JSON.parse error. Check the `detail` property on this error.";
                err.detail = e; err.res = data.body; throw err;
            }

            if (res.redirect && data.request.method === "GET") {
                if (/\/login(?:\.php|\/|\?|$)/i.test(res.redirect)) {
                    const err = new Error("Redirected to Facebook login page.");
                    err.error = "Not logged in.";
                    err.res = data;
                    throw err;
                }
                return http.get(res.redirect, ctx.jar).then(parseAndCheckLogin(ctx, http, retryCount));
            }

            // Persist any Set-Cookie headers carried on API responses safely.
            if (data.headers && Array.isArray(data.headers["set-cookie"]) && data.headers["set-cookie"].length > 0) {
                saveCookies(ctx.jar)(data);
            }

            if (res.jsmods && Array.isArray(res.jsmods.require)) {
                for (const mod of res.jsmods.require) {
                    if (!Array.isArray(mod)) continue;
                    if (mod[0] === "Cookie" && Array.isArray(mod[3]) && mod[3][0]) {
                        const cookieName = String(mod[3][0]).replace(/^_js_/, "");
                        const cookieVal = mod[3][1];
                        if (cookieVal && cookieVal !== "deleted") {
                            const entry = [cookieName, cookieVal, mod[3][2], mod[3][3] || "/"];
                            try { ctx.jar.setCookie(formatCookie(entry, "facebook"), "https://www.facebook.com"); } catch (_) {}
                            try { ctx.jar.setCookie(formatCookie(entry, "messenger"), "https://www.messenger.com"); } catch (_) {}
                        }
                    } else if (mod[0] === "DTSG" && mod[1] === "setToken" && mod[3]?.[0]) {
                        const newToken = String(mod[3][0]);
                        ctx.fb_dtsg = newToken;
                        ctx.jazoest = generateJazoest(newToken);
                        ctx.ttstamp = ctx.jazoest;
                        try {
                            if (ctx.userID) {
                                const all = storage.readJson("fb_dtsg_data.json", {});
                                all[ctx.userID] = {
                                    fb_dtsg: ctx.fb_dtsg,
                                    jazoest: ctx.jazoest,
                                    ...(ctx.lsd ? { lsd: ctx.lsd } : {}),
                                    updatedAt: new Date().toISOString(),
                                };
                                storage.writeJson("fb_dtsg_data.json", all);
                            }
                        } catch (_) {}
                    } else if (mod[0] === "LSD" && mod[1] === "setToken" && mod[3]?.[0]) {
                        ctx.lsd = String(mod[3][0]);
                    }
                }
            }

            if (res.error === 1357001 || res.error === 1357053) {
                const err = new Error("Facebook blocked or invalidated the session (" + res.error + ")");
                err.error = "Not logged in.";
                err.errorCode = res.error;
                err.res = data;
                throw err;
            }
            if (res.error === 1357004) {
                // Attempt ONE self-heal cycle + single retry when enabled.
                if (
                    retryCount === 0 &&
                    ctx?.globalOptions?.autoHealProtocol !== false &&
                    http &&
                    typeof http.post === "function" &&
                    data.request?.uri &&
                    String(data.request?.method || "POST").toUpperCase() === "POST"
                ) {
                    const reqUri = data.request.uri;
                    const retryUrl = reqUri.protocol + "//" + reqUri.hostname + reqUri.pathname + (reqUri.search || "");
                    const origForm = data.request.formData || data.request.form;
                    return protocolPatcher
                        .heal(ctx, { get, saveCookies }, { kind: "stale_token_or_rev", reason: "error_1357004" })
                        .then((healRes) => {
                            if (healRes && healRes.ok && !healRes.skipped) {
                                const patchedForm = protocolPatcher.patchForm(
                                    origForm && typeof origForm === "object" ? origForm : {},
                                    ctx
                                );
                                return http
                                    .post(retryUrl, ctx.jar, patchedForm)
                                    .then(parseAndCheckLogin(ctx, http, MAX_RETRIES));
                            }
                            const err = new Error("Facebook reported stale token/session (1357004). Refresh fb_dtsg.");
                            err.error = 1357004;
                            err.errorCode = 1357004;
                            err.staleToken = true;
                            err.res = data;
                            throw err;
                        });
                }
                const err = new Error("Facebook reported stale token/session (1357004). Refresh fb_dtsg.");
                err.error = 1357004;
                err.errorCode = 1357004;
                err.staleToken = true;
                err.res = data;
                throw err;
            }
            // Self-heal GraphQL protocol drift (PersistedQueryNotFound, invalid doc_id,
            // forceWebClientRefresh, missing __relay_internal__pv__* variable).
            const drift = protocolPatcher.classifyDriftError(res);
            if (
                drift &&
                retryCount === 0 &&
                ctx?.globalOptions?.autoHealProtocol !== false &&
                http &&
                typeof http.post === "function" &&
                data.request?.uri &&
                String(data.request?.method || "POST").toUpperCase() === "POST"
            ) {
                const reqUri = data.request.uri;
                const retryUrl = reqUri.protocol + "//" + reqUri.hostname + reqUri.pathname + (reqUri.search || "");
                const origForm = data.request.formData || data.request.form;
                return protocolPatcher
                    .heal(ctx, { get, saveCookies }, drift)
                    .then((healRes) => {
                        if (healRes && healRes.ok && !healRes.skipped) {
                            const patchedForm = protocolPatcher.patchForm(
                                origForm && typeof origForm === "object" ? origForm : {},
                                ctx
                            );
                            return http
                                .post(retryUrl, ctx.jar, patchedForm)
                                .then(parseAndCheckLogin(ctx, http, MAX_RETRIES));
                        }
                        return res;
                    });
            }
            if (Array.isArray(res.errors) && res.errors.length > 0 && !res.data) {
                const authErr = res.errors.find((e) => {
                    const c = Number(e?.code);
                    return c === 1357001 || c === 1357053 || c === 1357004;
                });
                if (authErr) {
                    const c = Number(authErr.code);
                    const err = new Error(authErr.message || `Facebook GraphQL auth error (${c})`);
                    err.error = c === 1357004 ? 1357004 : "Not logged in.";
                    err.errorCode = c;
                    if (c === 1357004) err.staleToken = true;
                    err.res = data;
                    throw err;
                }
            }
            return res;
        }
        return _try(any);
    };
}

function isDeletionCookie(cookieStr) {
    if (!cookieStr || typeof cookieStr !== "string") return true;
    const firstPart = cookieStr.split(";")[0] || "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx === -1) return true;
    const value = firstPart.slice(eqIdx + 1).trim();
    if (!value || value.toLowerCase() === "deleted") return true;
    if (/max-age\s*=\s*0(?:\D|$)/i.test(cookieStr)) return true;
    const expMatch = cookieStr.match(/expires\s*=\s*([^;]+)/i);
    if (expMatch) {
        const ts = Date.parse(expMatch[1]);
        if (!Number.isNaN(ts) && ts <= Date.now()) return true;
    }
    return false;
}

function extendCookieExpiry(cookieStr) {
    if (isDeletionCookie(cookieStr)) return cookieStr;
    // Preserve server-sent future Expires / Max-Age; only add a 30-day fallback
    // for bare session cookies so tough-cookie persists them in getAppState().
    const expMatch = cookieStr.match(/expires\s*=\s*([^;]+)/i);
    if (expMatch) {
        const ts = Date.parse(expMatch[1]);
        if (!Number.isNaN(ts) && ts > Date.now()) return cookieStr;
    }
    const maxAgeMatch = cookieStr.match(/max-age\s*=\s*(\d+)/i);
    if (maxAgeMatch && Number(maxAgeMatch[1]) > 0) return cookieStr;
    const thirtyDays = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toUTCString();
    return cookieStr + "; expires=" + thirtyDays;
}

function saveCookies(jar) {
    return function(res) {
        if (!res || !res.headers || !Array.isArray(res.headers["set-cookie"])) return res;
        const cookies = res.headers["set-cookie"];
        cookies.forEach(function(c) {
            if (!c || typeof c !== "string") return;
            // Never resurrect deleted cookies or extend their expiry.
            const extended = isDeletionCookie(c) ? c : extendCookieExpiry(c);
            const hasFbDomain = /domain=\.?[^;]*facebook\.com/i.test(extended);
            const hasMsgrDomain = /domain=\.?[^;]*messenger\.com/i.test(extended);
            try {
                if (hasFbDomain || (!hasFbDomain && !hasMsgrDomain)) {
                    jar.setCookie(extended, "https://www.facebook.com");
                }
            } catch (_) {}
            try {
                if (hasMsgrDomain) {
                    jar.setCookie(extended, "https://www.messenger.com");
                } else if (hasFbDomain && !isDeletionCookie(c)) {
                    const c2 = extended.replace(/domain=\.?[^;]*facebook\.com/i, "domain=.messenger.com");
                    jar.setCookie(c2, "https://www.messenger.com");
                }
            } catch (_) {}
        });
        return res;
    };
}

const NUM_TO_MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NUM_TO_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatDate(date) {
    let d = date.getUTCDate(); d = d >= 10 ? d : "0" + d;
    let h = date.getUTCHours(); h = h >= 10 ? h : "0" + h;
    let m = date.getUTCMinutes(); m = m >= 10 ? m : "0" + m;
    let s = date.getUTCSeconds(); s = s >= 10 ? s : "0" + s;
    return NUM_TO_DAY[date.getUTCDay()] + ", " + d + " " + NUM_TO_MONTH[date.getUTCMonth()] + " " +
        date.getUTCFullYear() + " " + h + ":" + m + ":" + s + " GMT";
}

function formatCookie(arr, url) {
    const name = arr[0];
    const value = arr[1];
    const path = arr[3] || "/";
    const raw = String(url || "facebook").toLowerCase();
    const domain = raw.includes("messenger") ? ".messenger.com" : ".facebook.com";
    const isDeleted = !value || String(value).toLowerCase() === "deleted";
    const expires = isDeleted
        ? "Thu, 01 Jan 1970 00:00:00 GMT"
        : new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toUTCString();
    return `${name}=${value}; Path=${path}; Domain=${domain}; Expires=${expires}; Secure`;
}

function formatThread(data) {
    return {
        threadID: formatID(data.thread_fbid.toString()),
        participants: data.participants.map(formatID),
        participantIDs: data.participants.map(formatID),
        name: data.name, nicknames: data.custom_nickname, snippet: data.snippet,
        snippetAttachments: data.snippet_attachments,
        snippetSender: formatID((data.snippet_sender || "").toString()),
        unreadCount: data.unread_count, messageCount: data.message_count,
        imageSrc: data.image_src, timestamp: data.timestamp,
        serverTimestamp: data.server_timestamp, muteUntil: data.mute_until,
        isCanonicalUser: data.is_canonical_user, isCanonical: data.is_canonical,
        isSubscribed: data.is_subscribed, folder: data.folder,
        isArchived: data.is_archived, recipientsLoadable: data.recipients_loadable,
        hasEmailParticipant: data.has_email_participant, readOnly: data.read_only,
        canReply: data.can_reply, cannotReplyReason: data.cannot_reply_reason,
        lastMessageTimestamp: data.last_message_timestamp,
        lastReadTimestamp: data.last_read_timestamp,
        lastMessageType: data.last_message_type,
        emoji: data.custom_like_icon, color: data.custom_color,
        adminIDs: data.admin_ids, threadType: data.thread_type
    };
}

function getType(obj) {
    return Object.prototype.toString.call(obj).slice(8, -1);
}

function formatProxyPresence(presence, userID) {
    if (presence.lat === undefined || presence.p === undefined) return null;
    return { type: "presence", timestamp: presence.lat * 1000, userID, statuses: presence.p };
}

function formatPresence(presence, userID) {
    return { type: "presence", timestamp: presence.la * 1000, userID, statuses: presence.a };
}

function decodeClientPayload(payload) {
    return JSON.parse(String.fromCharCode.apply(null, payload));
}

function getAppState(jar) {
    const fb = (() => { try { return jar.getCookies("https://www.facebook.com"); } catch { return []; } })();
    const msgr = (() => { try { return jar.getCookies("https://www.messenger.com"); } catch { return []; } })();
    const byKey = new Map();
    const all = [...msgr, ...fb]; // Prefer facebook.com entries when keys collide.
    for (const c of all) {
        if (!c || !c.key) continue;
        const val = c.value == null ? "" : String(c.value);
        if (!val || val.toLowerCase() === "deleted") continue;
        byKey.set(c.key, c);
    }
    return Array.from(byKey.values());
}

function getCookieHeader(jar, targetUrl = "https://www.messenger.com") {
    if (!jar || typeof jar.getCookies !== "function") return "";
    const primary = (() => { try { return jar.getCookies(targetUrl); } catch { return []; } })();
    const fallback = targetUrl.includes("facebook.com")
        ? []
        : (() => { try { return jar.getCookies("https://www.facebook.com"); } catch { return []; } })();
    const byKey = new Map();
    for (const c of [...fallback, ...primary]) {
        if (!c) continue;
        const pair = typeof c.cookieString === "function"
            ? c.cookieString()
            : `${c.key}=${c.value}`;
        const eq = pair.indexOf("=");
        if (eq === -1) continue;
        const key = pair.slice(0, eq).trim();
        const val = pair.slice(eq + 1).trim();
        if (!key || !val || val.toLowerCase() === "deleted") continue;
        byKey.set(key, `${key}=${val}`);
    }
    return Array.from(byKey.values()).join("; ");
}

function getAccessFromBusiness(jar, Options) {
    return function(res) {
        const html = res ? res.body : null;
        return get('https://business.facebook.com/content_management', jar, null, Options, null, { noRef: true })
            .then((res) => {
                const match = /"accessToken":"([^.]+)","clientID":/.exec(String(res?.body || ""));
                return [html, match ? match[1] : null];
            })
            .catch(() => [html, null]);
    };
}

async function logout(jar, ctx, callback) {
    try {
        const key = (ctx && ctx.userID) || DEFAULT_USER_KEY;
        await waitForLogoutCooldown(key);
        await sleep(getRandomInt(700, 2500));
        await clearAllCookies(jar);

        if (ctx) {
            ctx.fb_dtsg = null;
            ctx.ttstamp = null;
            ctx.jazoest = null;
            ctx.userID = null;
            ctx.loggedIn = false;
            ctx.messengerLoggedIn = false;
            ctx.messengerUserID = null;
            if ("globalOptions" in ctx) ctx.globalOptions = null;
            if ("http" in ctx) ctx.http = null;
        }

        const result = {
            success: true,
            message: "Logged out successfully from Facebook + Messenger (local session cleared)",
            domainsCleared: ["facebook.com", "m.facebook.com", "web.facebook.com", "business.facebook.com", "messenger.com"]
        };
        if (callback) callback(null, result);
        return result;
    } catch (err) {
        const error = { error: "Logout failed", detail: err.message };
        if (callback) callback(error, null);
        throw new Error("Logout failed: " + err.message);
    }
}

async function clearSession(jar, ctx) {
    await clearAllCookies(jar);
    if (ctx) {
        ctx.fb_dtsg = null; ctx.ttstamp = null; ctx.jazoest = null;
        ctx.userID = null; ctx.loggedIn = false;
        ctx.messengerLoggedIn = false; ctx.messengerUserID = null;
    }
    return { success: true, message: "Session cleared for both Facebook and Messenger" };
}

const KEEPALIVE_INTERVAL_MIN = 120000;
const KEEPALIVE_INTERVAL_MAX = 300000;
let keepAliveRunning = false;

async function keepAlive() {
    // Disabled: legacy update_presence.php polling triggered automated-behavior
    // checkpoints. LightSpeed MQTT keepalive handles session liveness cleanly.
    keepAliveRunning = false;
}

function stopKeepAlive() { keepAliveRunning = false; }

let loginFunction = null;
function setLoginFunction(fn) { loginFunction = fn; }

const sessionRecoveryState = new Map();

async function withSessionRecovery(apiCall, ...args) {
    const signal = antiSuspension.classifySessionSignal;
    const ctx = (apiCall && apiCall.ctx) || null;
    const key = (ctx && ctx.userID) || "global";

    const attempt = async () => apiCall(...args);

    try {
        return await attempt();
    } catch (err) {
        const info = signal ? signal(err) : { kind: "unknown", action: "ignore" };

        if (info.kind === "blocked" || info.kind === "checkpoint") {
            // Do NOT retry — stop cleanly and surface the reason.
            throw err;
        }

        const isExpired =
            info.kind === "expired" ||
            err.statusCode === 401 ||
            err.statusCode === 403 ||
            err.error === "Not logged in.";

        if (!isExpired) throw err;

        const state = sessionRecoveryState.get(key) || { count: 0, lastAt: 0 };
        const now = Date.now();
        // At most one recovery per 5 minutes, so we never hammer the endpoint.
        if (now - state.lastAt < 5 * 60 * 1000 || state.count >= 3) throw err;

        sessionRecoveryState.set(key, { count: state.count + 1, lastAt: now });

        if (!loginFunction) throw err;

        console.warn("Session expired – re-logging in...");
        await loginFunction();
        throw new Error("Re-login triggered, but you need to update your global ctx and jar and retry.");
    }
}

function resetSessionRecovery(userID) {
    if (userID == null) sessionRecoveryState.clear();
    else sessionRecoveryState.delete(String(userID));
}

class SessionManager {
    constructor(loginFn, options = {}) {
        if (typeof loginFn !== "function") throw new TypeError("SessionManager: loginFn must be a function");
        this.loginFn = loginFn;
        this.options = options;
        this.ctx = null;
        this.jar = null;
        this.api = null;
        this.userID = null;
        this._loggingIn = null;
        this._keepAliveTask = null;
        this._listeners = new Set();
        this._destroyed = false;
        this._recovering = false;
        this._startedAt = Date.now();
    }

    async ensureSession() {
        if (this._destroyed) throw new Error("SessionManager destroyed");

        if (this.ctx && this.ctx.userID && this.ctx.loggedIn !== false) {
            return { ctx: this.ctx, jar: this.jar, api: this.api };
        }
        if (this._loggingIn) return this._loggingIn;

        this._loggingIn = (async () => {
            try {
                const result = await this.loginFn(this.options);
                this.ctx = result.ctx || result;
                this.jar = result.jar || this.ctx.jar;
                this.api = result.api || result;

                this.ctx.loggedIn = true;
                this.ctx.messengerLoggedIn = true;
                this.userID = this.ctx.userID;

                return { ctx: this.ctx, jar: this.jar, api: this.api };
            } finally {
                this._loggingIn = null;
            }
        })();

        return this._loggingIn;
    }

    async recover() {
        if (this._recovering) {
            while (this._recovering) await sleep(200);
            return { ctx: this.ctx, jar: this.jar, api: this.api };
        }
        this._recovering = true;
        try {
            try {
                if (this.ctx) {
                    this.ctx.fb_dtsg = null;
                    this.ctx.ttstamp = null;
                    this.ctx.jazoest = null;
                    this.ctx.userID = null;
                    this.ctx.loggedIn = false;
                    this.ctx.messengerLoggedIn = false;
                }
            } catch (_) {}
            await sleep(getRandomInt(2000, 5000));
            return await this.ensureSession();
        } finally {
            this._recovering = false;
        }
    }

    async call(fn, ...args) {
        await this.ensureSession();
        try {
            return await fn.call(this.api, this.ctx, this.jar, ...args);
        } catch (err) {
            const expired = err && (
                err.statusCode === 401 ||
                err.statusCode === 403 ||
                err.error === "Not logged in." ||
                /session expired/i.test(err.message || "")
            );
            if (!expired) throw err;

            console.warn("[SessionManager] Session expired — recovering...");
            await this.recover();
            return await fn.call(this.api, this.ctx, this.jar, ...args);
        }
    }

    startKeepAlive() {
        // Disabled: legacy update_presence.php polling triggered checkpoints.
        return;
    }

    onMessage(handler) {
        this._listeners.add(handler);
        return () => this._listeners.delete(handler);
    }

    async dispatch(event) {
        for (const h of Array.from(this._listeners)) {
            try {
                await h(event, {
                    reply: (text, opts = {}) =>
                        this.call(function (ctx, jar, text, opts) {
                            return this.sendMessage(text, event.threadID, null, opts);
                        }, text, opts),
                    send: (threadID, text, opts = {}) =>
                        this.call(function (ctx, jar, threadID, text, opts) {
                            return this.sendMessage(text, threadID, null, opts);
                        }, threadID, text, opts)
                });
            } catch (e) {
                console.error("[SessionManager] listener error:", e.message);
            }
        }
    }

    async stop() {
        this._destroyed = true;
        this._listeners.clear();
        stopKeepAlive();
        if (this.ctx && this.jar) {
            try { await clearSession(this.jar, this.ctx); } catch (_) {}
        }
    }

    get status() {
        return {
            userID: this.userID,
            loggedIn: !!(this.ctx && this.ctx.loggedIn),
            uptime: Date.now() - this._startedAt,
            listeners: this._listeners.size,
            keepAlive: !!this._keepAliveTask
        };
    }
}

const meta = prop => new RegExp(`<meta property="${prop}" content="([^"]*)"`);

// Facebook post helpers shared by the post reaction and comment API modules.
// Keep these in the existing utils module; src modules are API entry points,
// not a separate helper folder or path-based plugin.
const FACEBOOK_REACTION_MAP = Object.freeze({
    unlike: 0,
    like: 1,
    heart: 2,
    wow: 3,
    haha: 4,
    sad: 7,
    angry: 8,
    love: 16,
});

// CometUFIFeedbackReactMutation uses opaque reaction IDs, not the legacy
// numeric feedback_reaction values above. Keep both maps: older callers may
// still use normalizeFacebookReaction, while new mutations use the IDs below.
const FACEBOOK_REACTION_ID_MAP = Object.freeze({
    unlike: "0",
    none: "0",
    undo: "0",
    unreact: "0",
    like: "1635855486666999",
    love: "1678524932434102",
    heart: "1678524932434102",
    care: "613557422527858",
    support: "613557422527858",
    haha: "115940658764963",
    wow: "478547315650144",
    sad: "908563459236466",
    sorry: "908563459236466",
    angry: "444813342392137",
    anger: "444813342392137",
});

const FACEBOOK_LEGACY_REACTION_ID_MAP = Object.freeze({
    "0": FACEBOOK_REACTION_ID_MAP.unlike,
    "1": FACEBOOK_REACTION_ID_MAP.like,
    "2": FACEBOOK_REACTION_ID_MAP.love,
    "3": FACEBOOK_REACTION_ID_MAP.wow,
    "4": FACEBOOK_REACTION_ID_MAP.haha,
    "7": FACEBOOK_REACTION_ID_MAP.sad,
    "8": FACEBOOK_REACTION_ID_MAP.angry,
    "16": FACEBOOK_REACTION_ID_MAP.love,
});

const FACEBOOK_REACTION_ALIASES = Object.freeze({
    "👍": "like",
    "👍🏻": "like",
    "❤️": "love",
    "❤": "love",
    "💖": "love",
    "🤗": "care",
    "🤗🏻": "care",
    "😆": "haha",
    "😂": "haha",
    "😮": "wow",
    "😢": "sad",
    "😡": "angry",
});

function validFacebookPostID(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
}

function parseFacebookPost(input) {
    if (typeof input === "number" && Number.isFinite(input)) input = String(input);
    if (typeof input !== "string" || !input.trim()) {
        throw new Error("Please provide a Facebook post URL or post ID.");
    }

    const value = input.trim()
        .replace(/^[\s<([{"'`\[{]+/, "")
        .replace(/[\s)>\],"'`\]}]+$/, "")
        .replace(/[),.!?;:]+\s*$/, "");

    if (/^\d+$/.test(value) || /^pfbid[a-z0-9_-]+$/i.test(value)) return value;

    let parsed;
    try {
        parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    } catch (_) {
        throw new Error("Invalid Facebook post URL.");
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Only HTTP(S) Facebook post URLs are supported.");
    }

    const hostname = parsed.hostname.toLowerCase();
    if (hostname === "fb.watch" || hostname === "fb.com" || hostname.endsWith(".fb.com")) {
        throw new Error("Short links cannot be resolved here. Use the full facebook.com post URL.");
    }
    if (hostname !== "facebook.com" && !hostname.endsWith(".facebook.com")) {
        throw new Error("The URL must belong to facebook.com.");
    }

    // A permalink's id can be the page/account ID, not the post ID.
    for (const key of ["story_fbid", "fbid", "post_id"]) {
        const candidate = parsed.searchParams.get(key);
        if (candidate && validFacebookPostID(candidate.trim())) return candidate.trim();
    }

    const pathMatch = parsed.pathname.match(/\/(?:posts|permalink)\/([A-Za-z0-9_-]+)(?:\/|$)/i);
    if (pathMatch && validFacebookPostID(pathMatch[1])) return pathMatch[1];

    throw new Error("Could not find the post ID. Use a full Facebook posts/permalink/photo/story URL.");
}

function normalizeFacebookPostID(postID) {
    const value = String(postID == null ? "" : postID).trim();
    if (value.startsWith("feedback:")) {
        const id = value.slice("feedback:".length);
        if (validFacebookPostID(id)) return id;
    }
    if (/^ZmVlZGJhY2s6[A-Za-z0-9+/=]+$/.test(value)) {
        const decoded = Buffer.from(value, "base64").toString("utf8");
        if (decoded.startsWith("feedback:")) {
            const id = decoded.slice("feedback:".length);
            if (validFacebookPostID(id)) return id;
        }
    }
    // Preserve support for opaque raw IDs while also accepting Facebook URLs.
    if (validFacebookPostID(value)) return value;
    return parseFacebookPost(value);
}

function normalizeFacebookReaction(type) {
    if (type == null || type === "") return FACEBOOK_REACTION_MAP.like;
    const value = String(type).trim().toLowerCase();
    if (/^\d+$/.test(value)) {
        const numeric = Number(value);
        if (Object.values(FACEBOOK_REACTION_MAP).includes(numeric)) return numeric;
    }
    const key = FACEBOOK_REACTION_ALIASES[value] || value;
    if (Object.prototype.hasOwnProperty.call(FACEBOOK_REACTION_MAP, key)) {
        return FACEBOOK_REACTION_MAP[key];
    }
    throw new Error(`Invalid reaction type: ${String(type)}`);
}

function normalizeFacebookReactionID(type) {
    if (type == null || type === "") return FACEBOOK_REACTION_ID_MAP.like;
    const raw = String(type).trim();
    const value = raw.toLowerCase();

    // Accept current opaque IDs as well as the legacy numeric values accepted
    // by the old setPostReaction implementation.
    if (/^\d+$/.test(raw)) {
        if (Object.values(FACEBOOK_REACTION_ID_MAP).includes(raw)) return raw;
        if (Object.prototype.hasOwnProperty.call(FACEBOOK_LEGACY_REACTION_ID_MAP, raw)) {
            return FACEBOOK_LEGACY_REACTION_ID_MAP[raw];
        }
    }

    const key = FACEBOOK_REACTION_ALIASES[raw] || FACEBOOK_REACTION_ALIASES[value] || value;
    if (Object.prototype.hasOwnProperty.call(FACEBOOK_REACTION_ID_MAP, key)) {
        return FACEBOOK_REACTION_ID_MAP[key];
    }
    throw new Error(
        `Invalid reaction type: ${String(type)}. Use unlike, like, love, care, haha, wow, sad, or angry.`
    );
}

function encodeFacebookFeedbackID(value) {
    const raw = String(value == null ? "" : value).trim();
    if (!raw) throw new Error("Facebook post ID is missing.");
    if (/^ZmVlZGJhY2s6/.test(raw)) {
        const decoded = Buffer.from(raw, "base64").toString("utf8");
        if (decoded.startsWith("feedback:")) return raw;
    }
    const target = raw.startsWith("feedback:") ? raw : `feedback:${raw}`;
    return Buffer.from(target).toString("base64");
}

// Resolve the owner as well as the post ID. The comment mutation needs the
// owner for numeric posts (storyID=S:_I<owner>:VK:<postID>), and a group URL
// contains information that normalizeFacebookPostID intentionally removes.
function getFacebookPostContext(postID, fallbackOwnerID) {
    const raw = String(postID == null ? "" : postID).trim();
    const id = normalizeFacebookPostID(postID);
    let ownerID = fallbackOwnerID == null ? "" : String(fallbackOwnerID).trim();
    let ownerExplicit = false;
    let groupID = "";
    let postIDValue = id;
    let pfbid = /^pfbid/i.test(id);

    const compound = id.match(/^(\d+)_(\d+)$/);
    if (compound) {
        ownerID = compound[1];
        ownerExplicit = true;
        postIDValue = compound[2];
    } else if (/^\d+$/.test(id)) {
        postIDValue = id;
    } else if (pfbid) {
        postIDValue = id;
    }

    // Re-read the original URL to retain group/page ownership. This is only
    // metadata; normalizeFacebookPostID remains the single ID validator.
    try {
        const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
        const hostname = parsed.hostname.toLowerCase();
        if (hostname === "facebook.com" || hostname.endsWith(".facebook.com")) {
            const groupMatch = parsed.pathname.match(
                /\/groups\/(\d+)\/(?:permalink|posts)\/([A-Za-z0-9_-]+)(?:\/|$)/i
            );
            const pageMatch = parsed.pathname.match(
                /^\/(\d+)\/(?:posts|permalink)\/([A-Za-z0-9_-]+)(?:\/|$)/i
            );
            const match = groupMatch || pageMatch;
            if (match) {
                if (groupMatch) groupID = groupMatch[1];
                ownerID = match[1];
                ownerExplicit = true;
                postIDValue = match[2];
                pfbid = /^pfbid/i.test(postIDValue);
            }

            const storyFBID = parsed.searchParams.get("story_fbid") || "";
            const storyCompound = storyFBID.match(/^(\d+)_(\d+)$/);
            if (storyCompound) {
                ownerID = storyCompound[1];
                ownerExplicit = true;
                postIDValue = storyCompound[2];
            }
            const queryOwner = parsed.searchParams.get("id") || "";
            if (/^\d+$/.test(queryOwner) && !groupID) {
                ownerID = queryOwner;
                ownerExplicit = true;
            }
        }
    } catch (_) {
        // normalizeFacebookPostID has already produced the useful validation
        // error for malformed URLs; metadata extraction is best-effort.
    }

    return { id, postID: postIDValue, ownerID, ownerExplicit, groupID, pfbid };
}

const FACEBOOK_SINGLE_POST_PROVIDERS = Object.freeze({
    __relay_internal__pv__GHLShouldChangeAdIdFieldNamerelayprovider: true,
    __relay_internal__pv__GHLShouldChangeSponsoredDataFieldNamerelayprovider: true,
    __relay_internal__pv__CometFeedStory_enable_reactor_facepilerelayprovider: false,
    __relay_internal__pv__CometFeedStory_enable_post_permalink_white_space_clickrelayprovider: false,
    __relay_internal__pv__CometUFICommentActionLinksRewriteEnabledrelayprovider: true,
    __relay_internal__pv__IsWorkUserrelayprovider: false,
    __relay_internal__pv__CometUFICommentAvatarStickerAnimatedImagerelayprovider: false,
    __relay_internal__pv__CometUFICommentActionLinkStableIDsrelayprovider: false,
    __relay_internal__pv__ShowWorkplaceAgentAttributionrelayprovider: false,
    __relay_internal__pv__TestPilotShouldIncludeDemoAdUseCaserelayprovider: false,
    __relay_internal__pv__FBReels_deprecate_short_form_video_context_gkrelayprovider: true,
    __relay_internal__pv__CometUFI_dedicated_comment_routable_dialog_gkrelayprovider: true,
    __relay_internal__pv__FBReels_enable_view_dubbed_audio_type_gkrelayprovider: true,
    __relay_internal__pv__CometFeedShareMedia_shouldPrefetchShareImagerelayprovider: true,
    __relay_internal__pv__CometImmersivePhotoCanUserDisable3DMotionrelayprovider: false,
    __relay_internal__pv__WorkCometIsEmployeeGKProviderrelayprovider: false,
    __relay_internal__pv__IsMergQAPollsrelayprovider: false,
    __relay_internal__pv__FBReelsMediaFooter_comet_enable_reels_ads_gkrelayprovider: true,
    __relay_internal__pv__CometUFIReactionsEnableShortNamerelayprovider: false,
    __relay_internal__pv__CometUFICommentAutoTranslationTyperelayprovider: "ORIGINAL",
    __relay_internal__pv__GeminiUFISaveToKnowledgeHubGKrelayprovider: false,
    __relay_internal__pv__CometUFIShareActionMigrationrelayprovider: true,
    __relay_internal__pv__CometUFISingleLineUFIrelayprovider: true,
    __relay_internal__pv__relay_provider_comet_ufi_ssr_seo_deferrelayprovider: true,
    __relay_internal__pv__FBReelsIFUTileContent_reelsIFUPlayOnHoverrelayprovider: true,
    __relay_internal__pv__GroupsCometGYSJFeedItemHeightrelayprovider: 206,
    __relay_internal__pv__StoriesShouldEnablePhotosensitiveContentWarningrelayprovider: true,
    __relay_internal__pv__ShouldEnableBakedInTextStoriesrelayprovider: false,
    __relay_internal__pv__StoriesShouldIncludeFbNotesrelayprovider: true,
    __relay_internal__pv__ProfileCometSeoIsViewerLoggedOutrelayprovider: false,
    __relay_internal__pv__CometSinglePostDialogContent_isFloatingCTAEnabledrelayprovider: false,
});

const facebookPostFeedbackCache = new Map();

function isPfbidFeedbackID(encoded) {
    try {
        return Buffer.from(String(encoded), "base64").toString("utf8").startsWith("feedback:pfbid");
    } catch (_) {
        return false;
    }
}

function findFacebookPostFeedbackID(response) {
    let text = "";
    try { text = typeof response === "string" ? response : JSON.stringify(response); } catch (_) { return null; }
    if (!text) return null;
    text = decodeHtmlEntities(text);

    // The story's own feedback is the first feedback object in this query;
    // comment feedback objects follow it. Require pfbid so we never silently
    // send the numeric ID that Facebook rejects with field_exception.
    const nested = /"feedback"\s*:\s*\{\s*"id"\s*:\s*"([A-Za-z0-9+/=]+)"/g;
    let match;
    while ((match = nested.exec(text))) {
        if (isPfbidFeedbackID(match[1])) return match[1];
    }
    const flat = /"feedback_id"\s*:\s*"([A-Za-z0-9+/=]+)"/g;
    while ((match = flat.exec(text))) {
        if (isPfbidFeedbackID(match[1])) return match[1];
    }
    // Permalink HTML can contain a JSON string embedded in a script tag.
    const escapedNested = /\\"feedback\\"\s*:\s*\{\s*\\"id\\"\s*:\s*\\"([A-Za-z0-9+/=]+)\\"/g;
    while ((match = escapedNested.exec(text))) {
        if (isPfbidFeedbackID(match[1])) return match[1];
    }
    const escapedFlat = /\\"feedback_id\\"\s*:\s*\\"([A-Za-z0-9+/=]+)\\"/g;
    while ((match = escapedFlat.exec(text))) {
        if (isPfbidFeedbackID(match[1])) return match[1];
    }
    return null;
}

async function findFacebookPostFeedbackIDFromPage(postID, defaultFuncs, ctx) {
    if (typeof defaultFuncs?.get !== "function") return null;
    try {
        const url = `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(postID)}`;
        const page = await defaultFuncs.get(url, ctx.jar);
        return findFacebookPostFeedbackID(page?.body || page?.data?.body || "");
    } catch (_) {
        return null;
    }
}

async function resolveFacebookPostFeedbackID(postID, defaultFuncs, ctx) {
    const userID = ctx?.i_userID || ctx?.userID;
    const sessionUserID = ctx?.userID || userID;
    const context = getFacebookPostContext(postID, userID);
    if (context.pfbid) return encodeFacebookFeedbackID(context.id);
    if (!userID) throw new Error("Facebook session user ID is missing");

    const cacheKey = `${userID}:${context.ownerID}:${context.postID}`;
    const cached = facebookPostFeedbackCache.get(cacheKey);
    if (cached) return cached;

    // A bare numeric ID does not identify its owner. Facebook's permalink can
    // resolve it without guessing the owner; owner-based GraphQL is the next
    // fallback for callers that supplied an owner or a group URL.
    if (!context.ownerExplicit) {
        const fromPage = await findFacebookPostFeedbackIDFromPage(context.postID, defaultFuncs, ctx);
        if (fromPage) {
            if (facebookPostFeedbackCache.size >= 100) {
                facebookPostFeedbackCache.delete(facebookPostFeedbackCache.keys().next().value);
            }
            facebookPostFeedbackCache.set(cacheKey, fromPage);
            return fromPage;
        }
    }

    if (!/^\d+$/.test(context.postID) || !/^\d+$/.test(context.ownerID)) {
        throw new Error(
            "Could not resolve this post's pfbid feedback ID. Use a pfbid post URL or <ownerID>_<postID>."
        );
    }

    const variables = {
        feedbackSource: 2,
        feedLocation: "POST_PERMALINK_DIALOG",
        focusCommentID: null,
        privacySelectorRenderLocation: "COMET_STREAM",
        renderLocation: "permalink",
        scale: 1,
        shouldChangeNodeFieldName: true,
        storyID: Buffer.from(`S:_I${context.ownerID}:VK:${context.postID}`).toString("base64"),
        useDefaultActor: false,
        ...FACEBOOK_SINGLE_POST_PROVIDERS,
    };
    const response = await defaultFuncs
        .post("https://www.facebook.com/api/graphql/", ctx.jar, {
            av: sessionUserID,
            __user: sessionUserID,
            __a: 1,
            __comet_req: "15",
            fb_api_caller_class: "RelayModern",
            fb_api_req_friendly_name: "CometSinglePostDialogContentQuery",
            variables: JSON.stringify(variables),
            server_timestamps: true,
            doc_id: protocolPatcher.resolveDocId(
                "CometSinglePostDialogContentQuery",
                "29827380070223548"
            ),
        })
        .then(parseAndCheckLogin(ctx, defaultFuncs));

    const feedbackID = findFacebookPostFeedbackID(response);
    if (!feedbackID) {
        const facebookError = response?.errors?.[0] || response?.error;
        if (facebookError) throw facebookToError(facebookError);
        throw new Error(
            "Facebook did not return a pfbid feedback ID for this post. Use the post's pfbid URL."
        );
    }
    if (facebookPostFeedbackCache.size >= 100) {
        facebookPostFeedbackCache.delete(facebookPostFeedbackCache.keys().next().value);
    }
    facebookPostFeedbackCache.set(cacheKey, feedbackID);
    return feedbackID;
}

function facebookToError(error, fallback = "Facebook request failed") {
    if (error instanceof Error) return error;
    if (typeof error === "string" && error) return new Error(error);
    if (Array.isArray(error) && error.length) return facebookToError(error[0], fallback);
    if (error && Array.isArray(error.errors) && error.errors.length) {
        return facebookToError(error.errors[0], fallback);
    }
    if (error && error.error) return facebookToError(error.error, fallback);
    if (error && typeof error.message === "string" && error.message) {
        return new Error(error.message);
    }
    return new Error(fallback);
}

function facebookGraphQLData(response) {
    const payloads = Array.isArray(response) ? response : [response];
    const payload = payloads.find((item) => item && item.data) || payloads[0];
    if (!payload || typeof payload !== "object") {
        throw new Error("Facebook returned an empty GraphQL response");
    }
    if (Array.isArray(payload.errors) && payload.errors.length) {
        throw facebookToError(payload.errors[0], "Facebook GraphQL request failed");
    }
    if (payload.error) throw facebookToError(payload.error, "Facebook GraphQL request failed");

    // Comet responses can be split into several JSON objects. Preserve the
    // existing selected-payload error behavior, but merge all data chunks so
    // a later comment_create/feedback_react chunk is not lost.
    const merged = {};
    let hasData = false;
    for (const item of payloads) {
        if (item?.data && typeof item.data === "object" && !Array.isArray(item.data)) {
            Object.assign(merged, item.data);
            hasData = true;
        }
    }
    return hasData ? merged : payload.data || payload;
}

function formatFacebookReactionData(response) {
    const data = facebookGraphQLData(response);
    const reaction = data.feedback_react;
    const feedback = reaction?.feedback ||
        (Array.isArray(reaction) ? reaction[0]?.feedback : null) ||
        data.feedback;
    const succeeded = reaction?.success === true ||
        (Array.isArray(reaction) && reaction[0]?.success === true);
    if ((!feedback || typeof feedback !== "object") && !succeeded) {
        throw new Error("Facebook returned an invalid reaction response");
    }
    return {
        success: succeeded || Boolean(feedback),
        viewer_feedback_reaction_info: feedback?.viewer_feedback_reaction_info ?? null,
        supported_reactions: feedback?.supported_reactions || [],
        top_reactions: feedback?.top_reactions?.edges || feedback?.top_reactions || [],
        reaction_count: feedback?.reaction_count ?? null,
    };
}

function formatFacebookCommentData(response) {
    const data = facebookGraphQLData(response);
    const created = Array.isArray(data.comment_create)
        ? data.comment_create[0]
        : data.comment_create;
    const node = created?.feedback_comment_edge?.node || created?.comment || created?.feedback_comment?.node;
    const feedback = created?.feedback || node?.feedback;
    const commentID = node?.id || node?.legacy_fbid;
    if (!commentID) throw new Error("Facebook did not return a comment ID");
    return {
        id: String(commentID),
        url: node?.feedback?.url || feedback?.url || null,
        count: feedback?.total_comment_count ??
            feedback?.comment_rendering_instance?.comments?.total_count ??
            created?.total_comment_count ?? null,
    };
}

function withFacebookCallback(promise, callback) {
    if (typeof callback === "function") {
        promise
            .then(
                (data) => callback(null, data),
                (error) => callback(error)
            )
            .catch(() => {});
        // Callback-only callers may ignore the returned promise.
        promise.catch(() => {});
    }
    return promise;
}

module.exports = {
    log(...args) {
        if (verboseLogging) console.log(ws, chalk.green.bold("[LOG]"), ...args);
    },
    error(...args) { console.error(ws, chalk.red.bold("[ERROR]"), ...args); },
    warn(...args) { console.warn(ws, chalk.yellow.bold("[WARNING]"), ...args); },
    isReadableStream, cleanGet, get, json, post, postFormData,
    generateThreadingID, generateOfflineThreadingID, getGUID, getFrom,
    makeParsable, arrToForm, getSignatureID, getJar, generateTimestampRelative,
    makeDefaults, parseAndCheckLogin, saveCookies, getType, _formatAttachment,
    formatHistoryMessage, formatID, formatMessage, formatDeltaEvent, formatDeltaMessage,
    formatProxyPresence, formatPresence, formatTyp, formatDeltaReadReceipt,
    formatCookie, formatThread, formatReadReceipt, formatRead,
    generatePresence, generateAccessiblityCookie, formatDate, decodeClientPayload,
    getAppState, getCookieHeader, getAdminTextMessageType, setProxy, getAccessFromBusiness,
    presenceEncode, CustomError, generateJazoest,
    headers: baseHeaders,
    defaultUserAgent: antiSuspension.FINGERPRINTS[0].userAgent,
    windowsUserAgent: antiSuspension.FINGERPRINTS[0].userAgent,
    randomUserAgent, meta, getMentionsFromDeltaMessage,
    logout, clearSession, throttleRequest, sleep, getRandomInt,
    keepAlive, stopKeepAlive, setLoginFunction, withSessionRecovery, resetSessionRecovery,
    clearAllCookies, expireEveryCookie, waitForLogoutCooldown,
    withTimeout, safeJsonParse, normalizeThreadID, isTransientError,
    redactError, getRuntimeSnapshot, extractUploadMetadata, resolveAttachmentTarget,
    getAttachmentContentType, getAttachmentStream, prepareAttachment, antiSuspension,
    protocolPatcher,
    getHeaders,
    FB_DOMAINS, LOGOUT_COOLDOWN_MS, LOGOUT_GLOBAL_COOLDOWN_MS,
    SessionManager,
    FACEBOOK_REACTION_MAP,
    FACEBOOK_REACTION_ID_MAP,
    parseFacebookPost,
    normalizeFacebookPostID,
    normalizeFacebookReaction,
    normalizeFacebookReactionID,
    encodeFacebookFeedbackID,
    getFacebookPostContext,
    resolveFacebookPostFeedbackID,
    findFacebookPostFeedbackID,
    facebookGraphQLData,
    formatFacebookReactionData,
    formatFacebookCommentData,
    withFacebookCallback,
    facebookToError
};
