"use strict";

const { Worker } = require("worker_threads");

const RISK_PATTERNS = [
  { id: "secret_file", re: /\b(?:account\.txt|appstate\.json|fbstate\.json|config\.json|e2ee_master\.key)\b/i },
  { id: "appstate_api", re: /\bgetAppState\s*\(/ },
  { id: "child_process", re: /\bchild_process\b|\bexecSync\b|\bspawnSync\b/ },
  { id: "env_access", re: /\bprocess\.env\b/ },
  { id: "fs_access", re: /\brequire\s*\(\s*['"](?:node:)?fs(?:\/promises)?['"]\s*\)/ },
  { id: "dynamic_eval", re: /\b(?:eval|Function)\s*\(/ },
  { id: "proto_escape", re: /\.constructor\.constructor\b/ },
];

const WORKER_BOOTSTRAP = `
"use strict";
const vm = require("vm");
const { parentPort, workerData } = require("worker_threads");

let rpcSeq = 0;
const pending = new Map();

function callHost(cap, args) {
  return new Promise((resolve, reject) => {
    const id = ++rpcSeq;
    pending.set(id, { resolve, reject });
    parentPort.postMessage({ type: "rpc", id, cap, args });
  });
}

parentPort.on("message", (msg) => {
  if (msg && msg.type === "rpc_result") {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.value);
    else p.reject(new Error(msg.error || "capability_denied"));
  }
});

(async () => {
  try {
    const bridge = Object.create(null);
    for (const cap of workerData.capabilities) {
      bridge[cap] = (...args) => callHost(cap, args);
    }
    Object.freeze(bridge);

    // Build strict null-prototype sandbox without Node globals or codegen escapes.
    const sandbox = Object.create(null);
    sandbox.console = Object.freeze({
      log: (...a) => bridge.log ? bridge.log("info", ...a) : undefined,
      warn: (...a) => bridge.log ? bridge.log("warn", ...a) : undefined,
      error: (...a) => bridge.log ? bridge.log("error", ...a) : undefined,
    });
    sandbox.event = JSON.parse(JSON.stringify(workerData.event || {}));
    sandbox.api = bridge;
    sandbox.JSON = JSON;
    sandbox.Math = Math;
    sandbox.Date = Date;
    sandbox.Array = Array;
    sandbox.Object = Object;
    sandbox.String = String;
    sandbox.Number = Number;
    sandbox.Boolean = Boolean;
    sandbox.RegExp = RegExp;
    sandbox.Promise = Promise;
    sandbox.setTimeout = undefined;
    sandbox.setInterval = undefined;

    const context = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    });
    const wrapped = '"use strict"; (async (event, api, console) => {\\n' + workerData.code + '\\n})(event, api, console)';
    const script = new vm.Script(wrapped, { filename: workerData.pluginId + ".sandbox.js" });
    const result = await script.runInContext(context, { timeout: workerData.vmTimeoutMs });
    parentPort.postMessage({ type: "done", ok: true, result });
  } catch (err) {
    parentPort.postMessage({
      type: "done",
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
})();
`;

function scanSource(code) {
  const src = String(code || "");
  const findings = [];
  for (const rule of RISK_PATTERNS) {
    if (rule.re.test(src)) {
      findings.push(rule.id);
    }
  }
  return {
    safe: findings.length === 0,
    findings,
  };
}

class PluginSandbox {
  constructor(opts = {}) {
    this.defaultTimeoutMs = Number(opts.defaultTimeoutMs) || 3000;
    this.maxOldGenerationSizeMb = Number(opts.maxOldGenerationSizeMb) || 64;
    this.maxCrashes = Number(opts.maxCrashes) || 3;
    this.blockFlaggedSource = opts.blockFlaggedSource !== false;
    this.stats = new Map(); // pluginId -> { runs, crashes, timeouts, quarantined, lastError }
  }

  _recordStat(pluginId) {
    const id = String(pluginId);
    if (!this.stats.has(id)) {
      this.stats.set(id, { runs: 0, crashes: 0, timeouts: 0, quarantined: false, lastError: null });
    }
    return this.stats.get(id);
  }

  isQuarantined(pluginId) {
    return !!this.stats.get(String(pluginId))?.quarantined;
  }

  unquarantine(pluginId) {
    const st = this.stats.get(String(pluginId));
    if (!st) return false;
    st.quarantined = false;
    st.crashes = 0;
    st.timeouts = 0;
    st.lastError = null;
    return true;
  }

  scanSource(code) {
    return scanSource(code);
  }

  async run(pluginId, code, { event = {}, capabilities = {}, timeoutMs = null } = {}) {
    const id = String(pluginId || "anonymous");
    const st = this._recordStat(id);

    if (st.quarantined) {
      throw new Error(`Plugin "${id}" is quarantined after repeated failures (${st.lastError})`);
    }

    if (this.blockFlaggedSource) {
      const scan = scanSource(code);
      if (!scan.safe) {
        st.crashes += 1;
        st.lastError = `policy_violation:${scan.findings.join(",")}`;
        if (st.crashes >= this.maxCrashes) st.quarantined = true;
        throw new Error(`Plugin "${id}" blocked by security policy: ${scan.findings.join(", ")}`);
      }
    }

    const capNames = Object.keys(capabilities).filter((k) => typeof capabilities[k] === "function");
    const execTimeout = Math.max(100, Number(timeoutMs) || this.defaultTimeoutMs);
    st.runs += 1;

    return new Promise((resolve, reject) => {
      let settled = false;
      const worker = new Worker(WORKER_BOOTSTRAP, {
        eval: true,
        workerData: {
          pluginId: id,
          code: String(code || ""),
          event,
          capabilities: capNames,
          vmTimeoutMs: Math.min(execTimeout, 5000),
        },
        resourceLimits: {
          maxOldGenerationSizeMb: this.maxOldGenerationSizeMb,
          maxYoungGenerationSizeMb: 16,
          stackSizeMb: 4,
        },
      });

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        st.timeouts += 1;
        st.crashes += 1;
        st.lastError = `timeout_${execTimeout}ms`;
        if (st.crashes >= this.maxCrashes) st.quarantined = true;
        worker.terminate().catch(() => {});
        reject(new Error(`Plugin "${id}" timed out after ${execTimeout}ms`));
      }, execTimeout);
      if (timer.unref) timer.unref();

      const finish = (err, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        worker.terminate().catch(() => {});
        if (err) {
          st.crashes += 1;
          st.lastError = err.message || String(err);
          if (st.crashes >= this.maxCrashes) st.quarantined = true;
          reject(err);
        } else {
          resolve(val);
        }
      };

      worker.on("message", async (msg) => {
        if (!msg) return;
        if (msg.type === "rpc") {
          const fn = capabilities[msg.cap];
          if (typeof fn !== "function") {
            worker.postMessage({ type: "rpc_result", id: msg.id, ok: false, error: `capability_denied:${msg.cap}` });
            return;
          }
          try {
            const value = await fn(...(Array.isArray(msg.args) ? msg.args : []));
            if (!settled) {
              worker.postMessage({ type: "rpc_result", id: msg.id, ok: true, value });
            }
          } catch (e) {
            if (!settled) {
              worker.postMessage({ type: "rpc_result", id: msg.id, ok: false, error: e?.message || String(e) });
            }
          }
          return;
        }
        if (msg.type === "done") {
          if (msg.ok) finish(null, msg.result);
          else finish(new Error(msg.error || "plugin_error"));
        }
      });

      worker.on("error", (err) => finish(err));
      worker.on("exit", (code) => {
        if (!settled && code !== 0) {
          finish(new Error(`Plugin "${id}" exited with code ${code}`));
        }
      });
    });
  }

  getStatus() {
    const plugins = {};
    for (const [id, st] of this.stats.entries()) {
      plugins[id] = { ...st };
    }
    return {
      totalPluginsTracked: this.stats.size,
      quarantinedCount: Object.values(plugins).filter((p) => p.quarantined).length,
      plugins,
    };
  }
}

module.exports = {
  PluginSandbox,
  scanSource,
};
