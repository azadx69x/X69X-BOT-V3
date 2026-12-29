"use strict";

const crypto = require("crypto");
const { EventEmitter } = require("events");

const STATUS = Object.freeze({
  HEALTHY: "healthy",
  DEGRADED: "degraded",
  FLAGGED: "flagged",
  OFFLINE: "offline",
});

function rendezvousScore(threadId, workerId) {
  return crypto
    .createHash("sha256")
    .update(`${threadId}::${workerId}`)
    .digest()
    .readBigUInt64BE(0);
}

class SwarmCoordinator extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.workers = new Map();
    this.threadAssignments = new Map(); // threadId -> workerId
    this.eventClaims = new Map(); // eventKey -> expiresAt
    this.recoveryCooldownMs = Number(opts.recoveryCooldownMs) || 15 * 60 * 1000;
    this.maxEventsCache = Number(opts.maxEventsCache) || 10000;
  }

  registerWorker({ workerId, userId = null, maxLoad = 100, priority = 1, meta = {} }) {
    if (!workerId) throw new TypeError("registerWorker: workerId is required");
    const id = String(workerId);
    const worker = {
      workerId: id,
      userId: userId ? String(userId) : id,
      status: STATUS.HEALTHY,
      maxLoad: Math.max(1, Number(maxLoad) || 100),
      priority: Number(priority) || 1,
      load: 0,
      assignedThreads: new Set(),
      lastHeartbeat: Date.now(),
      flaggedAt: null,
      flaggedReason: null,
      failures: 0,
      meta: { ...meta },
    };
    this.workers.set(id, worker);
    this.emit("workerRegistered", { workerId: id, status: worker.status });
    return this._publicWorker(worker);
  }

  removeWorker(workerId) {
    const id = String(workerId);
    const w = this.workers.get(id);
    if (!w) return false;
    const orphaned = Array.from(w.assignedThreads);
    this.workers.delete(id);
    for (const tid of orphaned) this.threadAssignments.delete(tid);
    const migrations = this._reassignThreads(orphaned, id, "worker_removed");
    this.emit("workerRemoved", { workerId: id, migrations });
    return true;
  }

  heartbeat(workerId, extraLoad = null) {
    const w = this.workers.get(String(workerId));
    if (!w) return false;
    w.lastHeartbeat = Date.now();
    if (extraLoad != null && Number.isFinite(Number(extraLoad))) {
      w.load = Math.max(0, Number(extraLoad));
    }
    return true;
  }

  _eligibleWorkers(includeDegraded = true) {
    const list = [];
    for (const w of this.workers.values()) {
      const okStatus =
        w.status === STATUS.HEALTHY || (includeDegraded && w.status === STATUS.DEGRADED);
      if (okStatus && w.assignedThreads.size < w.maxLoad) {
        list.push(w);
      }
    }
    return list;
  }

  _pickBestWorker(threadId, excludeId = null) {
    let candidates = this._eligibleWorkers(false).filter((w) => w.workerId !== excludeId);
    if (candidates.length === 0) {
      candidates = this._eligibleWorkers(true).filter((w) => w.workerId !== excludeId);
    }
    if (candidates.length === 0) return null;

    // Prefer healthy over degraded, then rendezvous hash weighted by available capacity.
    candidates.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === STATUS.HEALTHY ? -1 : 1;
      }
      const sa = rendezvousScore(String(threadId), a.workerId);
      const sb = rendezvousScore(String(threadId), b.workerId);
      if (sa !== sb) return sb > sa ? 1 : -1;
      return a.assignedThreads.size - b.assignedThreads.size;
    });
    return candidates[0];
  }

  assignThread(threadId) {
    const tid = String(threadId);
    const currentId = this.threadAssignments.get(tid);
    if (currentId) {
      const current = this.workers.get(currentId);
      if (
        current &&
        (current.status === STATUS.HEALTHY || current.status === STATUS.DEGRADED)
      ) {
        return currentId;
      }
    }

    const picked = this._pickBestWorker(tid);
    if (!picked) return null;
    if (currentId && this.workers.has(currentId)) {
      this.workers.get(currentId).assignedThreads.delete(tid);
    }
    this.threadAssignments.set(tid, picked.workerId);
    picked.assignedThreads.add(tid);
    picked.load = picked.assignedThreads.size;
    this.emit("threadAssigned", { threadId: tid, workerId: picked.workerId });
    return picked.workerId;
  }

  _reassignThreads(threadIds, fromWorkerId, reason) {
    const migrations = [];
    for (const tid of threadIds) {
      const next = this._pickBestWorker(tid, fromWorkerId);
      if (next) {
        this.threadAssignments.set(tid, next.workerId);
        next.assignedThreads.add(tid);
        next.load = next.assignedThreads.size;
        migrations.push({ threadId: tid, from: fromWorkerId, to: next.workerId, reason });
      } else {
        this.threadAssignments.delete(tid);
        migrations.push({ threadId: tid, from: fromWorkerId, to: null, reason: "no_healthy_worker" });
      }
    }
    return migrations;
  }

  markFlagged(workerId, reason = "flagged") {
    const w = this.workers.get(String(workerId));
    if (!w) return { ok: false, migrations: [] };
    w.status = STATUS.FLAGGED;
    w.flaggedAt = Date.now();
    w.flaggedReason = String(reason);
    w.failures += 1;
    const orphaned = Array.from(w.assignedThreads);
    w.assignedThreads.clear();
    w.load = 0;
    const migrations = this._reassignThreads(orphaned, w.workerId, reason);
    this.emit("failover", { workerId: w.workerId, reason, status: w.status, migrations });
    return { ok: true, migrations };
  }

  markOffline(workerId, reason = "offline") {
    const w = this.workers.get(String(workerId));
    if (!w) return { ok: false, migrations: [] };
    w.status = STATUS.OFFLINE;
    const orphaned = Array.from(w.assignedThreads);
    w.assignedThreads.clear();
    w.load = 0;
    const migrations = this._reassignThreads(orphaned, w.workerId, reason);
    this.emit("failover", { workerId: w.workerId, reason, status: w.status, migrations });
    return { ok: true, migrations };
  }

  markDegraded(workerId, reason = "degraded") {
    const w = this.workers.get(String(workerId));
    if (!w) return false;
    w.status = STATUS.DEGRADED;
    w.flaggedReason = String(reason);
    this.emit("workerDegraded", { workerId: w.workerId, reason });
    return true;
  }

  recoverWorker(workerId, force = false) {
    const w = this.workers.get(String(workerId));
    if (!w) return { ok: false, reason: "not_found" };
    if (w.status === STATUS.FLAGGED && !force && w.flaggedAt) {
      const elapsed = Date.now() - w.flaggedAt;
      if (elapsed < this.recoveryCooldownMs) {
        return { ok: false, reason: "cooldown_active", remainingMs: this.recoveryCooldownMs - elapsed };
      }
    }
    w.status = STATUS.HEALTHY;
    w.flaggedAt = null;
    w.flaggedReason = null;
    w.lastHeartbeat = Date.now();
    this.emit("workerRecovered", { workerId: w.workerId });
    return { ok: true };
  }

  claimEvent(eventKey, ttlMs = 60000) {
    const now = Date.now();
    if (this.eventClaims.size > this.maxEventsCache) {
      for (const [k, exp] of this.eventClaims.entries()) {
        if (exp <= now) this.eventClaims.delete(k);
      }
      if (this.eventClaims.size > this.maxEventsCache) {
        const oldest = this.eventClaims.keys().next().value;
        this.eventClaims.delete(oldest);
      }
    }
    const key = String(eventKey);
    const existing = this.eventClaims.get(key);
    if (existing && existing > now) return false;
    this.eventClaims.set(key, now + Math.max(1000, Number(ttlMs) || 60000));
    return true;
  }

  rebalance() {
    const healthy = Array.from(this.workers.values()).filter((w) => w.status === STATUS.HEALTHY);
    if (healthy.length === 0) return { moved: 0 };
    let moved = 0;
    const allThreads = Array.from(this.threadAssignments.keys());
    for (const tid of allThreads) {
      const curId = this.threadAssignments.get(tid);
      const cur = this.workers.get(curId);
      const target = this._pickBestWorker(tid);
      if (!target || target.workerId === curId) continue;
      if (cur && cur.status === STATUS.HEALTHY && cur.assignedThreads.size <= target.assignedThreads.size + 1) {
        continue;
      }
      if (cur) {
        cur.assignedThreads.delete(tid);
        cur.load = cur.assignedThreads.size;
      }
      this.threadAssignments.set(tid, target.workerId);
      target.assignedThreads.add(tid);
      target.load = target.assignedThreads.size;
      moved++;
    }
    return { moved };
  }

  _publicWorker(w) {
    return {
      workerId: w.workerId,
      userId: w.userId,
      status: w.status,
      load: w.assignedThreads.size,
      maxLoad: w.maxLoad,
      priority: w.priority,
      lastHeartbeat: w.lastHeartbeat,
      failures: w.failures,
      flaggedReason: w.flaggedReason,
    };
  }

  getStatus() {
    const workers = Array.from(this.workers.values()).map((w) => this._publicWorker(w));
    return {
      totalWorkers: workers.length,
      healthyWorkers: workers.filter((w) => w.status === STATUS.HEALTHY).length,
      assignedThreads: this.threadAssignments.size,
      activeEventClaims: this.eventClaims.size,
      workers,
    };
  }
}

module.exports = {
  SwarmCoordinator,
  STATUS,
};
