const { spawn } = require("child_process");
const http = require("http");
const log = require("./logger/log.js");

let restartCount = 0;
let lastRestartTime = Date.now();
const BASE_DELAY = 15000;
const MAX_DELAY = 300000;
const MAX_CRASH_RESTARTS = 10;
const FATAL_SESSION_EXIT_CODE = 42;
let standbyServer = null;

function startStandbyHealthServer(reason) {
  const port = Number(process.env.PORT) || 0;
  if (!port || standbyServer) return;
  const payload = JSON.stringify({
    status: "paused_checkpoint",
    message: reason || "Bot paused to protect the Facebook account. Clear the checkpoint manually and update appState, then redeploy.",
    uptime: process.uptime()
  });
  standbyServer = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(payload);
  });
  standbyServer.on("error", (err) => {
    log.warn("INDEX", `Standby server could not bind port ${port}: ${err.message}`);
  });
  standbyServer.listen(port, "0.0.0.0", () => {
    log.warn("INDEX", `Standby health server listening on 0.0.0.0:${port} (bot paused, zero Facebook requests).`);
  });
}

function getRestartDelay() {
  const delay = Math.min(BASE_DELAY * Math.pow(1.5, restartCount), MAX_DELAY);
  return Math.round(delay);
}

function startProject() {
  const now = Date.now();
  if (now - lastRestartTime > 15 * 60 * 1000) {
    restartCount = 0;
  }
  lastRestartTime = now;

  const child = spawn("node", ["X69X.js"], {
    cwd: __dirname,
    stdio: "inherit",
    shell: false,
    env: process.env
  });

  child.on("close", (code) => {
    if (code === FATAL_SESSION_EXIT_CODE) {
      log.err("INDEX", "Bot paused due to checkpoint/suspension/fatal logout (code 42). Fix the Facebook session manually before restarting.");
      startStandbyHealthServer("Bot paused due to Facebook checkpoint/suspension/invalid session (code 42). Zero Facebook requests are being sent.");
      return;
    }
    if (code === 2) {
      restartCount = 0;
      log.info("INDEX", "Restarting bot (requested via restart command)");
      setTimeout(startProject, 5000);
    } else if (code !== 0) {
      restartCount++;
      if (restartCount > MAX_CRASH_RESTARTS) {
        log.err("INDEX", `Bot crashed ${restartCount} times in a row. Stopping auto-restart to protect the Facebook account.`);
        return;
      }
      const delay = getRestartDelay();
      log.info("INDEX", `Bot crashed (code ${code}). Restarting in ${delay}ms... (attempt ${restartCount}/${MAX_CRASH_RESTARTS})`);
      setTimeout(startProject, delay);
    } else {
      log.info("INDEX", "Bot shut down normally");
    }
  });

  child.on("error", (err) => {
    log.err("INDEX", "Failed to start X69X.js:", err.message);
    restartCount++;
    if (restartCount > MAX_CRASH_RESTARTS) {
      log.err("INDEX", "Too many launch failures. Stopping auto-restart.");
      return;
    }
    const delay = getRestartDelay();
    setTimeout(startProject, delay);
  });
}

startProject();
