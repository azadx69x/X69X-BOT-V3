"use strict";

const { SwarmCoordinator, STATUS: SWARM_STATUS } = require("./swarm");
const { RiskGovernor, RISK_WEIGHTS, MODE: RISK_MODE, ACTION_POLICY } = require("./riskGovernor");
const { WALOutbox, STATE: WAL_STATE } = require("./walOutbox");
const { PluginSandbox, scanSource } = require("./sandbox");
const { BotKernel, normalizeEvent, createMessengerAdapter } = require("./kernel");
const { ReplayHarness, redactObject, makeFaultError } = require("./replayHarness");
const {
  MediaCacheManager,
  isSafeMediaUrl,
  isRetryableUploadError,
  isHardStopUploadError,
  sha256Buffer,
} = require("./mediaCache");

function createSystemSuite(opts = {}) {
  return {
    swarm: new SwarmCoordinator(opts.swarm),
    risk: new RiskGovernor(opts.risk),
    outbox: new WALOutbox(opts.outbox),
    sandbox: new PluginSandbox(opts.sandbox),
    kernel: new BotKernel(),
    replay: new ReplayHarness(opts.replay),
    media: new MediaCacheManager(opts.media),
  };
}

module.exports = {
  createSystemSuite,
  SwarmCoordinator,
  SWARM_STATUS,
  RiskGovernor,
  RISK_WEIGHTS,
  RISK_MODE,
  ACTION_POLICY,
  WALOutbox,
  WAL_STATE,
  PluginSandbox,
  scanSource,
  BotKernel,
  normalizeEvent,
  createMessengerAdapter,
  ReplayHarness,
  redactObject,
  makeFaultError,
  MediaCacheManager,
  isSafeMediaUrl,
  isRetryableUploadError,
  isHardStopUploadError,
  sha256Buffer,
};
