"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SECRET_KEYS = new Set([
  "cookie",
  "cookies",
  "fb_dtsg",
  "jazoest",
  "lsd",
  "xs",
  "c_user",
  "datr",
  "sb",
  "fr",
  "password",
  "token",
  "access_token",
  "authorization",
]);

function pseudonymize(val, salt) {
  return "anon_" + crypto.createHmac("sha256", salt).update(String(val)).digest("hex").slice(0, 12);
}

function redactObject(input, salt, pseudonymizeIds = true) {
  if (input === null || input === undefined) return input;
  if (typeof input !== "object") return input;
  if (Array.isArray(input)) {
    return input.map((item) => redactObject(item, salt, pseudonymizeIds));
  }
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    const lower = k.toLowerCase();
    if (SECRET_KEYS.has(lower)) {
      out[k] = "[REDACTED]";
    } else if (
      pseudonymizeIds &&
      (lower === "senderid" || lower === "userid" || lower === "threadid" || lower === "participantid") &&
      v != null
    ) {
      out[k] = pseudonymize(v, salt);
    } else {
      out[k] = redactObject(v, salt, pseudonymizeIds);
    }
  }
  return out;
}

function makeFaultError(fault) {
  const kind = typeof fault === "string" ? fault : fault?.kind;
  const err = new Error(`Injected fault: ${kind}`);
  switch (kind) {
    case "1357004":
      err.error = 1357004;
      err.staleToken = true;
      break;
    case "368":
      err.error = 368;
      err.rateLimited = true;
      break;
    case "1357001":
      err.error = 1357001;
      err.loggedOut = true;
      break;
    case "checkpoint":
      err.checkpoint = true;
      break;
    case "mqtt_disconnect":
      err.code = "ECONNRESET";
      break;
    case "timeout":
      err.code = "ETIMEDOUT";
      break;
    case "malformed_json":
      err.code = "MALFORMED_JSON";
      break;
    default:
      err.code = String(kind || "FAULT");
  }
  return err;
}

class ReplayHarness {
  constructor(opts = {}) {
    this.salt = String(opts.salt || crypto.randomBytes(16).toString("hex"));
    this.pseudonymizeIds = opts.pseudonymizeIds !== false;
    this.recorded = [];
    this.faultRules = []; // { id, kind, match, onAttempt, fired }
  }

  record(event) {
    const entry = {
      seq: this.recorded.length + 1,
      ts: Date.now(),
      event: redactObject(event, this.salt, this.pseudonymizeIds),
    };
    this.recorded.push(entry);
    return entry;
  }

  saveTrace(filePath) {
    const abs = path.resolve(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const lines = this.recorded.map((r) => JSON.stringify(r)).join("\n") + (this.recorded.length ? "\n" : "");
    fs.writeFileSync(abs, lines, { encoding: "utf8", mode: 0o600 });
    return { path: abs, count: this.recorded.length };
  }

  loadTrace(filePath) {
    const abs = path.resolve(filePath);
    const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
    this.recorded = [];
    for (const line of lines) {
      const t = line.trim();
      if (!t) continue;
      this.recorded.push(JSON.parse(t));
    }
    return { count: this.recorded.length };
  }

  injectFault({ kind, onSeq = null, when = null, once = false }) {
    const rule = {
      id: `fault_${this.faultRules.length + 1}`,
      kind: String(kind),
      onSeq: Array.isArray(onSeq) ? new Set(onSeq) : null,
      when: typeof when === "function" ? when : null,
      once: Boolean(once),
      fired: 0,
    };
    this.faultRules.push(rule);
    return rule.id;
  }

  clearFaults() {
    this.faultRules = [];
  }

  _matchFault(event, seq) {
    for (const rule of this.faultRules) {
      if (rule.once && rule.fired > 0) continue;
      const seqMatch = rule.onSeq ? rule.onSeq.has(seq) : true;
      const predMatch = rule.when ? rule.when(event, seq) : true;
      if (seqMatch && predMatch) {
        rule.fired += 1;
        return rule;
      }
    }
    return null;
  }

  async replay(handler, opts = {}) {
    if (typeof handler !== "function") throw new TypeError("ReplayHarness.replay: handler must be a function");
    const trace = Array.isArray(opts.trace) ? opts.trace : this.recorded;
    const onFault = typeof opts.onFault === "function" ? opts.onFault : null;
    const latencies = [];
    const faults = [];
    const errors = [];
    let processed = 0;
    let recovered = 0;

    for (const entry of trace) {
      const t0 = Date.now();
      const faultRule = this._matchFault(entry.event, entry.seq);
      try {
        if (faultRule) {
          const faultErr = makeFaultError(faultRule.kind);
          faults.push({ seq: entry.seq, kind: faultRule.kind });
          if (onFault) {
            const handled = await onFault(faultErr, entry.event, entry.seq);
            if (handled === true) {
              recovered++;
              continue;
            }
          }
          throw faultErr;
        }
        await handler(entry.event, entry.seq);
        processed++;
      } catch (err) {
        errors.push({
          seq: entry.seq,
          error: err?.message || String(err),
          code: err?.error || err?.code || null,
        });
      } finally {
        latencies.push(Date.now() - t0);
      }
    }

    latencies.sort((a, b) => a - b);
    const p95 = latencies.length
      ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
      : 0;

    return {
      total: trace.length,
      processed,
      faultsInjected: faults.length,
      recovered,
      errors,
      faults,
      p95Ms: p95,
    };
  }
}

module.exports = {
  ReplayHarness,
  redactObject,
  makeFaultError,
};
