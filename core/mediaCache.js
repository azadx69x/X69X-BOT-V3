"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const http = require("http");
const https = require("https");
const net = require("net");
const { Readable } = require("stream");

const DEFAULT_MAX_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB
const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const DEFAULT_BLOB_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEFAULT_UPLOAD_META_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DEFAULT_TEMP_MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_CLEANUP_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

const TRANSIENT_RE =
  /etimedout|econnreset|econnrefused|enotfound|eai_again|epipe|socket hang up|network|timeout|timed out|\b429\b|\b500\b|\b502\b|\b503\b|\b504\b/i;

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVer === 6) {
    if (host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
      return true;
    }
  }
  return false;
}

function isSafeMediaUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (isPrivateOrLocalHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function isHardStopUploadError(err) {
  const code = Number(err?.error || err?.errorCode || 0);
  if (code === 1357001 || code === 1357053 || code === 368 || code === 1357007) return true;
  if (err?.checkpoint || err?.loggedOut) return true;
  const text = String(err?.message || err?.error || err || "");
  return /checkpoint|suspended|disabled|not logged in/i.test(text);
}

function isRetryableUploadError(err) {
  if (isHardStopUploadError(err)) return false;
  const code = String(err?.code || "").toUpperCase();
  if (["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EPIPE"].includes(code)) {
    return true;
  }
  const status = Number(err?.statusCode || err?.response?.status || 0);
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  const text = String(err?.message || err?.error || err || "");
  return TRANSIENT_RE.test(text);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function bufferFromReadable(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    stream.on("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        if (typeof stream.destroy === "function") stream.destroy();
        done(new Error(`Media exceeds maxFileBytes (${maxBytes})`));
        return;
      }
      chunks.push(buf);
    });
    stream.on("end", () => done(null, Buffer.concat(chunks)));
    stream.on("error", (err) => done(err));
  });
}

function safeExtFromType(contentType, fallback = "bin") {
  const ct = String(contentType || "").toLowerCase().split(";")[0].trim();
  const map = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/x-mp4": "m4a",
    "audio/mp4a-latm": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "application/pdf": "pdf",
  };
  return map[ct] || fallback;
}

class MediaCacheManager {
  constructor(opts = {}) {
    this.baseDir = opts.cacheDir
      ? path.resolve(opts.cacheDir)
      : path.join(process.cwd(), "media_cache");
    this.blobDir = path.join(this.baseDir, "blobs");
    this.indexPath = path.join(this.baseDir, "index.json");
    this.extraTempDirs = Array.isArray(opts.tempDirs) ? opts.tempDirs : [];

    this.maxTotalBytes = Math.max(1024 * 1024, Number(opts.maxTotalBytes) || DEFAULT_MAX_TOTAL_BYTES);
    this.maxFileBytes = Math.max(64 * 1024, Number(opts.maxFileBytes) || DEFAULT_MAX_FILE_BYTES);
    this.blobTtlMs = Math.max(1000, Number(opts.blobTtlMs) || DEFAULT_BLOB_TTL_MS);
    this.uploadMetaTtlMs = Math.max(1000, Number(opts.uploadMetaTtlMs) || DEFAULT_UPLOAD_META_TTL_MS);
    this.tempMaxAgeMs = Math.max(1000, Number(opts.tempMaxAgeMs) || DEFAULT_TEMP_MAX_AGE_MS);
    this.maxUploadRetries = Math.max(0, Number(opts.maxUploadRetries ?? 3));
    this.retryBaseMs = Math.max(10, Number(opts.retryBaseMs) || 600);
    this.downloadTimeoutMs = Math.max(1000, Number(opts.downloadTimeoutMs) || 20000);

    this.inFlightDownloads = new Map();
    this.cleanupTimer = null;
    this.stats = {
      blobHits: 0,
      blobMisses: 0,
      uploadMetaHits: 0,
      uploadMetaMisses: 0,
      retries: 0,
      evictions: 0,
      sweptTemps: 0,
    };
    this.index = null;
  }

  _ensureDirs() {
    fs.mkdirSync(this.blobDir, { recursive: true });
  }

  _loadIndex() {
    if (this.index) return this.index;
    this._ensureDirs();
    try {
      if (fs.existsSync(this.indexPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.indexPath, "utf8"));
        if (parsed && typeof parsed === "object") {
          this.index = {
            version: 1,
            blobs: parsed.blobs && typeof parsed.blobs === "object" ? parsed.blobs : {},
            urls: parsed.urls && typeof parsed.urls === "object" ? parsed.urls : {},
            uploads: parsed.uploads && typeof parsed.uploads === "object" ? parsed.uploads : {},
          };
          return this.index;
        }
      }
    } catch {
      /* rebuild cleanly if corrupt */
    }
    this.index = { version: 1, blobs: {}, urls: {}, uploads: {} };
    return this.index;
  }

  _saveIndex() {
    if (!this.index) return;
    this._ensureDirs();
    const tmp = `${this.indexPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.index, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmp, this.indexPath);
  }

  _uploadKey(accountId, hash) {
    return `${String(accountId || "default")}:${String(hash)}`;
  }

  getUploadMetadata(accountId, hash, now = Date.now()) {
    const idx = this._loadIndex();
    const key = this._uploadKey(accountId, hash);
    const entry = idx.uploads[key];
    if (!entry || (entry.expiresAt && entry.expiresAt <= now)) {
      if (entry) {
        delete idx.uploads[key];
        this._saveIndex();
      }
      this.stats.uploadMetaMisses++;
      return null;
    }
    entry.hits = (entry.hits || 0) + 1;
    entry.lastUsedAt = now;
    this.stats.uploadMetaHits++;
    return entry.metadata;
  }

  setUploadMetadata(accountId, hash, metadata, ttlMs = null) {
    if (!hash || !metadata || typeof metadata !== "object") return false;
    const idx = this._loadIndex();
    const now = Date.now();
    const key = this._uploadKey(accountId, hash);
    idx.uploads[key] = {
      metadata,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: now + (ttlMs != null ? Number(ttlMs) : this.uploadMetaTtlMs),
      hits: 0,
    };
    this._saveIndex();
    return true;
  }

  putBuffer(buf, opts = {}) {
    if (!Buffer.isBuffer(buf)) throw new TypeError("putBuffer: expected Buffer");
    if (buf.length > this.maxFileBytes) {
      throw new Error(`Media exceeds maxFileBytes (${this.maxFileBytes})`);
    }
    this._ensureDirs();
    const idx = this._loadIndex();
    const now = Date.now();
    const hash = sha256Buffer(buf);
    const existing = idx.blobs[hash];

    if (existing && fs.existsSync(existing.path)) {
      existing.lastUsedAt = now;
      existing.hits = (existing.hits || 0) + 1;
      if (opts.url) idx.urls[opts.url] = { hash, savedAt: now };
      this._saveIndex();
      return { hash, path: existing.path, deduplicated: true, size: buf.length, contentType: existing.contentType };
    }

    const ext = safeExtFromType(opts.contentType, "bin");
    const blobPath = path.join(this.blobDir, `${hash}.${ext}`);
    const tmp = `${blobPath}.${process.pid}.${now}.tmp`;
    fs.writeFileSync(tmp, buf, { mode: 0o600 });
    fs.renameSync(tmp, blobPath);

    const filename = opts.filename || `${hash.slice(0, 12)}.${ext}`;
    idx.blobs[hash] = {
      hash,
      path: blobPath,
      size: buf.length,
      contentType: opts.contentType || "application/octet-stream",
      filename,
      createdAt: now,
      lastUsedAt: now,
      hits: 0,
    };
    if (opts.url) idx.urls[opts.url] = { hash, savedAt: now };
    this.evictIfNeeded(now);
    this._saveIndex();
    return { hash, path: blobPath, deduplicated: false, size: buf.length, contentType: idx.blobs[hash].contentType };
  }

  getByHash(hash, now = Date.now()) {
    const idx = this._loadIndex();
    const entry = idx.blobs[hash];
    if (!entry || !fs.existsSync(entry.path) || now - entry.createdAt > this.blobTtlMs) {
      if (entry) this._deleteBlob(hash);
      this.stats.blobMisses++;
      return null;
    }
    entry.lastUsedAt = now;
    entry.hits = (entry.hits || 0) + 1;
    this.stats.blobHits++;
    return { ...entry };
  }

  getByUrl(url, now = Date.now()) {
    const idx = this._loadIndex();
    const ref = idx.urls[String(url)];
    if (!ref || now - ref.savedAt > this.blobTtlMs) {
      if (ref) delete idx.urls[String(url)];
      this.stats.blobMisses++;
      return null;
    }
    return this.getByHash(ref.hash, now);
  }

  createReadStream(hash) {
    const entry = this.getByHash(hash);
    if (!entry) return null;
    const stream = fs.createReadStream(entry.path);
    stream.contentType = entry.contentType;
    return stream;
  }

  _deleteBlob(hash) {
    const idx = this._loadIndex();
    const entry = idx.blobs[hash];
    if (entry?.path) {
      try { if (fs.existsSync(entry.path)) fs.unlinkSync(entry.path); } catch {}
    }
    delete idx.blobs[hash];
    for (const [u, r] of Object.entries(idx.urls)) {
      if (r.hash === hash) delete idx.urls[u];
    }
  }

  evictIfNeeded(now = Date.now()) {
    const idx = this._loadIndex();
    let evicted = 0;

    // 1. Remove expired blobs & upload metadata.
    for (const [h, b] of Object.entries(idx.blobs)) {
      if (!fs.existsSync(b.path) || now - b.createdAt > this.blobTtlMs) {
        this._deleteBlob(h);
        evicted++;
      }
    }
    for (const [k, u] of Object.entries(idx.uploads)) {
      if (u.expiresAt && u.expiresAt <= now) delete idx.uploads[k];
    }

    // 2. Enforce total byte budget using LRU order.
    const entries = Object.values(idx.blobs);
    let totalBytes = entries.reduce((sum, e) => sum + (e.size || 0), 0);
    if (totalBytes > this.maxTotalBytes) {
      entries.sort((a, b) => (a.lastUsedAt || 0) - (b.lastUsedAt || 0));
      for (const e of entries) {
        if (totalBytes <= this.maxTotalBytes) break;
        totalBytes -= e.size || 0;
        this._deleteBlob(e.hash);
        evicted++;
      }
    }

    if (evicted > 0) {
      this.stats.evictions += evicted;
      this._saveIndex();
    }
    return { evicted, totalBytes };
  }

  sweepTempFiles(now = Date.now()) {
    const dirs = [this.baseDir, this.blobDir, ...this.extraTempDirs];
    let removed = 0;
    for (const dir of dirs) {
      if (!dir || !fs.existsSync(dir)) continue;
      let files = [];
      try { files = fs.readdirSync(dir); } catch { continue; }
      for (const name of files) {
        if (!/\.(tmp|part)$/i.test(name)) continue;
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          if (st.isFile() && now - st.mtimeMs >= this.tempMaxAgeMs) {
            fs.unlinkSync(full);
            removed++;
          }
        } catch {}
      }
    }
    if (removed > 0) this.stats.sweptTemps += removed;
    return { removed };
  }

  _downloadRaw(rawUrl, redirectsLeft = 3) {
    return new Promise((resolve, reject) => {
      if (!isSafeMediaUrl(rawUrl)) {
        return reject(new Error(`Blocked unsafe media URL: ${rawUrl}`));
      }
      const parsed = new URL(rawUrl);
      const client = parsed.protocol === "https:" ? https : http;
      const req = client.get(parsed, { timeout: this.downloadTimeoutMs }, (res) => {
        const status = Number(res.statusCode || 0);
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          return resolve(this._downloadRaw(nextUrl, redirectsLeft - 1));
        }
        if (status < 200 || status >= 300) {
          res.resume();
          const err = new Error(`Media download failed with HTTP ${status}`);
          err.statusCode = status;
          return reject(err);
        }
        const contentLen = Number(res.headers["content-length"] || 0);
        if (contentLen > this.maxFileBytes) {
          res.destroy();
          return reject(new Error(`Media exceeds maxFileBytes (${this.maxFileBytes})`));
        }
        bufferFromReadable(res, this.maxFileBytes)
          .then((buffer) =>
            resolve({
              buffer,
              contentType: String(res.headers["content-type"] || "application/octet-stream"),
            })
          )
          .catch(reject);
      });
      req.on("timeout", () => {
        req.destroy(new Error(`Media download timed out after ${this.downloadTimeoutMs}ms`));
      });
      req.on("error", reject);
    });
  }

  async fetchAndCache(url, opts = {}) {
    const key = String(url || "");
    if (!opts.force) {
      const hit = this.getByUrl(key);
      if (hit) return { ...hit, cached: true };
    }
    if (this.inFlightDownloads.has(key)) {
      return this.inFlightDownloads.get(key);
    }
    const p = this._downloadRaw(key)
      .then(({ buffer, contentType }) => {
        const stored = this.putBuffer(buffer, {
          url: key,
          contentType: opts.contentType || contentType,
          filename: opts.filename,
        });
        return { ...stored, cached: false };
      })
      .finally(() => {
        this.inFlightDownloads.delete(key);
      });
    this.inFlightDownloads.set(key, p);
    return p;
  }

  async uploadWithRetry(uploadFn, opts = {}) {
    const maxRetries = opts.maxRetries != null ? Math.max(0, Number(opts.maxRetries)) : this.maxUploadRetries;
    const baseMs = opts.retryBaseMs != null ? Math.max(10, Number(opts.retryBaseMs)) : this.retryBaseMs;
    let attempt = 0;
    while (true) {
      try {
        return await uploadFn(attempt);
      } catch (err) {
        if (attempt >= maxRetries || !isRetryableUploadError(err)) {
          throw err;
        }
        attempt++;
        this.stats.retries++;
        const jitter = Math.floor(Math.random() * Math.max(10, Math.round(baseMs * 0.25)));
        const delay = Math.min(15000, baseMs * Math.pow(2, attempt - 1)) + jitter;
        await sleep(delay);
      }
    }
  }

  bufferToStream(buf, filename = "file.bin", contentType = "application/octet-stream") {
    const stream = Readable.from([buf]);
    stream.path = filename;
    stream.contentType = contentType;
    return stream;
  }

  startCleanupTimer(intervalMs = DEFAULT_CLEANUP_INTERVAL_MS) {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      try {
        this.evictIfNeeded();
        this.sweepTempFiles();
      } catch {}
    }, Math.max(10000, Number(intervalMs) || DEFAULT_CLEANUP_INTERVAL_MS));
    if (this.cleanupTimer.unref) this.cleanupTimer.unref();
  }

  stopCleanupTimer() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  clear() {
    this.stopCleanupTimer();
    const idx = this._loadIndex();
    for (const h of Object.keys(idx.blobs)) {
      this._deleteBlob(h);
    }
    this.index = { version: 1, blobs: {}, urls: {}, uploads: {} };
    this._saveIndex();
    return { cleared: true };
  }

  getStatus() {
    const idx = this._loadIndex();
    const blobs = Object.values(idx.blobs);
    const totalBytes = blobs.reduce((s, b) => s + (b.size || 0), 0);
    return {
      baseDir: this.baseDir,
      blobCount: blobs.length,
      urlEntries: Object.keys(idx.urls).length,
      uploadMetaEntries: Object.keys(idx.uploads).length,
      totalBytes,
      maxTotalBytes: this.maxTotalBytes,
      maxFileBytes: this.maxFileBytes,
      stats: { ...this.stats },
    };
  }
}

module.exports = {
  MediaCacheManager,
  isSafeMediaUrl,
  isPrivateOrLocalHost,
  isRetryableUploadError,
  isHardStopUploadError,
  sha256Buffer,
  bufferFromReadable,
};
