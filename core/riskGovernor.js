"use strict";

const RISK_WEIGHTS = Object.freeze({
  checkpoint: 95,
  error_1357001: 85,
  error_368: 55,
  rate_limit: 30,
  error_1357004: 20,
  mqtt_disconnect: 8,
  send_failure: 6,
  new_thread_dm: 5,
});

const MODE = Object.freeze({
  NORMAL: "NORMAL",
  CAUTIOUS: "CAUTIOUS",
  SLOW_MODE: "SLOW_MODE",
  READ_ONLY: "READ_ONLY",
});

const ACTION_POLICY = Object.freeze({
  NORMAL: { allowSend: true, allowProactive: true, allowBulk: true, delayMultiplier: 1.0 },
  CAUTIOUS: { allowSend: true, allowProactive: false, allowBulk: false, delayMultiplier: 2.0 },
  SLOW_MODE: { allowSend: true, allowProactive: false, allowBulk: false, delayMultiplier: 4.0 },
  READ_ONLY: { allowSend: false, allowProactive: false, allowBulk: false, delayMultiplier: 8.0 },
});

function randomBetween(min, max) {
  return min + Math.random() * Math.max(0, max - min);
}

class RiskGovernor {
  constructor(opts = {}) {
    this.halfLifeMs = Number(opts.halfLifeMs) || 30 * 60 * 1000;
    this.quietHoursStart = Number.isFinite(opts.quietHoursStart) ? opts.quietHoursStart : 2;
    this.quietHoursEnd = Number.isFinite(opts.quietHoursEnd) ? opts.quietHoursEnd : 7;
    this.maxEventsPerMinute = Number(opts.maxEventsPerMinute) || 20;
    this.rawScore = 0;
    this.lastUpdatedAt = Date.now();
    this.events = []; // { ts, type, weight }
    this.sendTimestamps = [];
    this.knownThreads = new Set();
    this.recentBurstCount = 0;
    this.lastSendAt = 0;
  }

  _decay(now = Date.now()) {
    const elapsed = Math.max(0, now - this.lastUpdatedAt);
    if (elapsed > 0 && this.rawScore > 0) {
      const factor = Math.pow(0.5, elapsed / this.halfLifeMs);
      this.rawScore *= factor;
      if (this.rawScore < 0.25) this.rawScore = 0;
    }
    this.lastUpdatedAt = now;
    const cutoff = now - 60 * 1000;
    while (this.sendTimestamps.length > 0 && this.sendTimestamps[0] < cutoff) {
      this.sendTimestamps.shift();
    }
    const evCutoff = now - 6 * 60 * 60 * 1000;
    while (this.events.length > 0 && this.events[0].ts < evCutoff) {
      this.events.shift();
    }
  }

  recordSignal(type, customWeight = null, now = Date.now()) {
    this._decay(now);
    const weight =
      customWeight != null ? Math.max(0, Number(customWeight)) : RISK_WEIGHTS[type] ?? 5;
    this.rawScore = Math.min(100, this.rawScore + weight);
    this.events.push({ ts: now, type: String(type), weight });
    return this.getStatus(now);
  }

  recordSend(threadId = null, now = Date.now()) {
    this._decay(now);
    this.sendTimestamps.push(now);
    if (now - this.lastSendAt < 8000) {
      this.recentBurstCount = Math.min(15, this.recentBurstCount + 1);
    } else {
      this.recentBurstCount = Math.max(0, this.recentBurstCount - 1);
    }
    this.lastSendAt = now;

    if (this.sendTimestamps.length > this.maxEventsPerMinute) {
      this.recordSignal("rate_limit", 12, now);
    }
    if (threadId != null) {
      const tid = String(threadId);
      if (!this.knownThreads.has(tid)) {
        if (this.knownThreads.size > 0) {
          this.rawScore = Math.min(100, this.rawScore + RISK_WEIGHTS.new_thread_dm * 0.4);
        }
        this.knownThreads.add(tid);
      }
    }
    return this.getStatus(now);
  }

  getScore(now = Date.now()) {
    this._decay(now);
    return Math.round(Math.min(100, Math.max(0, this.rawScore)) * 10) / 10;
  }

  getMode(now = Date.now()) {
    const score = this.getScore(now);
    if (score >= 80) return MODE.READ_ONLY;
    if (score >= 60) return MODE.SLOW_MODE;
    if (score >= 35) return MODE.CAUTIOUS;
    return MODE.NORMAL;
  }

  canPerform(actionKind = "send", now = Date.now()) {
    const mode = this.getMode(now);
    const policy = ACTION_POLICY[mode];
    if (actionKind === "bulk" || actionKind === "broadcast") {
      return { allowed: policy.allowBulk, mode, score: this.getScore(now), policy };
    }
    if (actionKind === "proactive" || actionKind === "dm_new") {
      return { allowed: policy.allowProactive, mode, score: this.getScore(now), policy };
    }
    return { allowed: policy.allowSend, mode, score: this.getScore(now), policy };
  }

  isQuietHour(date = new Date()) {
    const h = date.getHours();
    if (this.quietHoursStart <= this.quietHoursEnd) {
      return h >= this.quietHoursStart && h < this.quietHoursEnd;
    }
    return h >= this.quietHoursStart || h < this.quietHoursEnd;
  }

  computeDelay(text = "", opts = {}) {
    const now = opts.now ? new Date(opts.now) : new Date();
    const mode = this.getMode(now.getTime());
    const policy = ACTION_POLICY[mode];
    const len = String(text || "").length;

    const readMs = Math.round(randomBetween(320, 950) * policy.delayMultiplier);
    // ~180–260 chars/min natural typing curve, capped so replies feel snappy.
    const baseTyping = Math.min(4500, Math.max(400, len * randomBetween(28, 48)));
    const burstFatigue = 1 + Math.min(0.8, this.recentBurstCount * 0.08);
    const quietMult = this.isQuietHour(now) && opts.respectQuietHours !== false ? 1.65 : 1.0;
    const jitter = randomBetween(0.85, 1.25);
    const typingMs = Math.round(baseTyping * policy.delayMultiplier * burstFatigue * quietMult * jitter);

    return {
      mode,
      readMs,
      typingMs,
      totalMs: readMs + typingMs,
      quietHour: this.isQuietHour(now),
      delayMultiplier: policy.delayMultiplier,
    };
  }

  getTransportProfile(browserMajor = 159) {
    const major = Number(browserMajor) || 159;
    return {
      browser: `chrome_${major}`,
      nativeNodeCanSpoofJA4: false,
      sidecarRecommended: "uTLS / curl-impersonate proxy",
      alpn: ["h2", "http/1.1"],
      tlsVersions: ["TLSv1.3", "TLSv1.2"],
      cipherSuites: [
        "TLS_AES_128_GCM_SHA256",
        "TLS_AES_256_GCM_SHA384",
        "TLS_CHACHA20_POLY1305_SHA256",
        "TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256",
        "TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256",
        "TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384",
        "TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384",
      ],
      http2Settings: {
        HEADER_TABLE_SIZE: 65536,
        ENABLE_PUSH: 0,
        INITIAL_WINDOW_SIZE: 6291456,
        MAX_HEADER_LIST_SIZE: 262144,
      },
      pseudoHeaderOrder: [":method", ":authority", ":scheme", ":path"],
    };
  }

  reset() {
    this.rawScore = 0;
    this.events = [];
    this.sendTimestamps = [];
    this.recentBurstCount = 0;
    this.lastUpdatedAt = Date.now();
  }

  getStatus(now = Date.now()) {
    const score = this.getScore(now);
    const mode = this.getMode(now);
    return {
      score,
      mode,
      policy: ACTION_POLICY[mode],
      sendsLastMinute: this.sendTimestamps.length,
      recentEvents: this.events.slice(-10),
      burstLevel: this.recentBurstCount,
      knownThreads: this.knownThreads.size,
      quietHour: this.isQuietHour(new Date(now)),
    };
  }
}

module.exports = {
  RiskGovernor,
  RISK_WEIGHTS,
  MODE,
  ACTION_POLICY,
};
