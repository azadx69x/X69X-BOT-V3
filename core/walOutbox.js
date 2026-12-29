"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const STATE = Object.freeze({
  PENDING: "PENDING",
  IN_FLIGHT: "IN_FLIGHT",
  RETRY_WAIT: "RETRY_WAIT",
  SENT: "SENT",
  DEAD_LETTER: "DEAD_LETTER",
});

function defaultStateDir() {
  return process.cwd();
}

class WALOutbox {
  constructor(opts = {}) {
    this.stateDir = opts.stateDir ? path.resolve(opts.stateDir) : defaultStateDir();
    this.filePath = path.join(this.stateDir, opts.fileName || "wal_outbox.jsonl");
    this.maxAttempts = Math.max(1, Number(opts.maxAttempts) || 4);
    this.baseBackoffMs = Math.max(50, Number(opts.baseBackoffMs) || 1500);
    this.breakerThreshold = Math.max(1, Number(opts.breakerThreshold) || 3);
    this.breakerCooldownMs = Math.max(100, Number(opts.breakerCooldownMs) || 60000);

    this.entries = new Map(); // id -> entry
    this.idempotencyIndex = new Map(); // idempotencyKey -> id
    this.breakers = new Map(); // threadId -> { failures, openUntil }
    this.initialized = false;
  }

  _appendRecord(rec) {
    fs.mkdirSync(this.stateDir, { recursive: true });
    fs.appendFileSync(this.filePath, JSON.stringify(rec) + "\n", { encoding: "utf8", mode: 0o600 });
  }

  init() {
    this.entries.clear();
    this.idempotencyIndex.clear();
    fs.mkdirSync(this.stateDir, { recursive: true });
    let recoveredInFlight = 0;

    if (fs.existsSync(this.filePath)) {
      const lines = fs.readFileSync(this.filePath, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let rec = null;
        try {
          rec = JSON.parse(trimmed);
        } catch {
          continue; // Tolerate a torn trailing line after hard power loss.
        }
        if (!rec || !rec.id) continue;
        this.entries.set(rec.id, rec);
        if (rec.idempotencyKey) {
          this.idempotencyIndex.set(rec.idempotencyKey, rec.id);
        }
      }

      // Recover entries left IN_FLIGHT during an abrupt crash.
      const now = Date.now();
      for (const entry of this.entries.values()) {
        if (entry.state === STATE.IN_FLIGHT) {
          entry.state = STATE.RETRY_WAIT;
          entry.nextAttemptAt = now;
          entry.lastError = "recovered_after_crash";
          entry.updatedAt = now;
          this._appendRecord(entry);
          recoveredInFlight++;
        }
      }
    }

    this.initialized = true;
    return { total: this.entries.size, recoveredInFlight };
  }

  _ensureInit() {
    if (!this.initialized) this.init();
  }

  enqueue({ idempotencyKey, threadId, payload, maxAttempts = null }) {
    this._ensureInit();
    if (threadId == null) throw new TypeError("WALOutbox.enqueue: threadId is required");
    const key =
      idempotencyKey ||
      crypto
        .createHash("sha256")
        .update(`${threadId}:${JSON.stringify(payload)}`)
        .digest("hex")
        .slice(0, 24);

    if (this.idempotencyIndex.has(key)) {
      const existing = this.entries.get(this.idempotencyIndex.get(key));
      return { duplicate: true, entry: existing };
    }

    const now = Date.now();
    const entry = {
      id: `wal_${now}_${crypto.randomBytes(4).toString("hex")}`,
      idempotencyKey: String(key),
      threadId: String(threadId),
      payload,
      state: STATE.PENDING,
      attempts: 0,
      maxAttempts: maxAttempts != null ? Math.max(1, Number(maxAttempts)) : this.maxAttempts,
      nextAttemptAt: now,
      lastError: null,
      resultId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.entries.set(entry.id, entry);
    this.idempotencyIndex.set(entry.idempotencyKey, entry.id);
    this._appendRecord(entry);
    return { duplicate: false, entry };
  }

  _isBreakerOpen(threadId, now = Date.now()) {
    const b = this.breakers.get(String(threadId));
    return !!(b && b.openUntil && b.openUntil > now);
  }

  _recordThreadFailure(threadId, now = Date.now()) {
    const tid = String(threadId);
    const b = this.breakers.get(tid) || { failures: 0, openUntil: 0 };
    b.failures += 1;
    if (b.failures >= this.breakerThreshold) {
      b.openUntil = now + this.breakerCooldownMs;
    }
    this.breakers.set(tid, b);
  }

  _recordThreadSuccess(threadId) {
    this.breakers.delete(String(threadId));
  }

  getDueEntries(now = Date.now(), limit = 20) {
    this._ensureInit();
    const due = [];
    for (const entry of this.entries.values()) {
      if (entry.state !== STATE.PENDING && entry.state !== STATE.RETRY_WAIT) continue;
      if ((entry.nextAttemptAt || 0) > now) continue;
      if (this._isBreakerOpen(entry.threadId, now)) continue;
      due.push(entry);
      if (due.length >= limit) break;
    }
    return due;
  }

  async flush(sender, opts = {}) {
    this._ensureInit();
    if (typeof sender !== "function") throw new TypeError("WALOutbox.flush: sender must be a function");
    const now = opts.now || Date.now();
    const due = this.getDueEntries(now, opts.limit || 20);
    const summary = { processed: 0, sent: 0, retried: 0, deadLettered: 0 };

    for (const entry of due) {
      summary.processed++;
      entry.state = STATE.IN_FLIGHT;
      entry.attempts += 1;
      entry.updatedAt = Date.now();
      this._appendRecord(entry);

      try {
        const res = await sender(entry);
        entry.state = STATE.SENT;
        entry.resultId = res?.messageID || res?.id || null;
        entry.lastError = null;
        entry.updatedAt = Date.now();
        this._recordThreadSuccess(entry.threadId);
        this._appendRecord(entry);
        summary.sent++;
      } catch (err) {
        const msg = err?.message || String(err);
        entry.lastError = msg;
        entry.updatedAt = Date.now();
        this._recordThreadFailure(entry.threadId, entry.updatedAt);

        if (entry.attempts >= entry.maxAttempts) {
          entry.state = STATE.DEAD_LETTER;
          summary.deadLettered++;
        } else {
          const delay = this.baseBackoffMs * Math.pow(2, entry.attempts - 1);
          entry.state = STATE.RETRY_WAIT;
          entry.nextAttemptAt = entry.updatedAt + delay;
          summary.retried++;
        }
        this._appendRecord(entry);
      }
    }
    return summary;
  }

  getDeadLetters() {
    this._ensureInit();
    return Array.from(this.entries.values()).filter((e) => e.state === STATE.DEAD_LETTER);
  }

  replayDeadLetter(id) {
    this._ensureInit();
    const entry = this.entries.get(id);
    if (!entry || entry.state !== STATE.DEAD_LETTER) return false;
    entry.state = STATE.PENDING;
    entry.attempts = 0;
    entry.nextAttemptAt = Date.now();
    entry.lastError = null;
    entry.updatedAt = Date.now();
    this.breakers.delete(entry.threadId);
    this._appendRecord(entry);
    return true;
  }

  compact() {
    this._ensureInit();
    fs.mkdirSync(this.stateDir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const lines = [];
    for (const entry of this.entries.values()) {
      lines.push(JSON.stringify(entry));
    }
    fs.writeFileSync(tmp, lines.length ? lines.join("\n") + "\n" : "", {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmp, this.filePath);
    return { retained: lines.length };
  }

  getStatus() {
    this._ensureInit();
    const counts = { PENDING: 0, IN_FLIGHT: 0, RETRY_WAIT: 0, SENT: 0, DEAD_LETTER: 0 };
    for (const e of this.entries.values()) {
      counts[e.state] = (counts[e.state] || 0) + 1;
    }
    const openBreakers = [];
    const now = Date.now();
    for (const [tid, b] of this.breakers.entries()) {
      if (b.openUntil > now) openBreakers.push({ threadId: tid, openUntil: b.openUntil, failures: b.failures });
    }
    return {
      total: this.entries.size,
      counts,
      openBreakers,
      filePath: this.filePath,
    };
  }
}

module.exports = {
  WALOutbox,
  STATE,
};
