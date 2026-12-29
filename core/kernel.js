"use strict";

const crypto = require("crypto");
const { EventEmitter } = require("events");

function normalizeEvent(platform, raw = {}) {
  const ts = raw.timestamp != null ? Number(raw.timestamp) : Date.now();
  const eventId =
    raw.eventId ||
    raw.messageID ||
    `${platform}_${ts}_${crypto.randomBytes(3).toString("hex")}`;
  return {
    platform: String(platform),
    eventId: String(eventId),
    type: String(raw.type || "message"),
    threadId: String(raw.threadId ?? raw.threadID ?? ""),
    senderId: String(raw.senderId ?? raw.senderID ?? ""),
    senderName: raw.senderName ? String(raw.senderName) : "",
    body: raw.body != null ? String(raw.body) : "",
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    replyTo: raw.replyTo || raw.messageReply?.messageID || null,
    isGroup: Boolean(raw.isGroup),
    timestamp: ts,
    raw,
  };
}

class BotKernel extends EventEmitter {
  constructor() {
    super();
    this.adapters = new Map(); // platform -> adapter
    this.middlewares = [];
    this.handlers = [];
    this.bridges = []; // [{ id, rooms: [{ platform, threadId }] }]
    this.identityLinks = new Map(); // `${platform}:${externalId}` -> canonicalId
    this.seenBridgeEvents = new Set();
  }

  registerAdapter(name, adapter) {
    if (!name || !adapter || typeof adapter.sendMessage !== "function") {
      throw new TypeError("registerAdapter: name and adapter.sendMessage() are required");
    }
    const platform = String(name);
    this.adapters.set(platform, adapter);
    this.emit("adapterRegistered", { platform });
    return this;
  }

  use(middleware) {
    if (typeof middleware !== "function") throw new TypeError("use: middleware must be a function");
    this.middlewares.push(middleware);
    return this;
  }

  onMessage(handler) {
    if (typeof handler !== "function") throw new TypeError("onMessage: handler must be a function");
    this.handlers.push(handler);
    return this;
  }

  linkIdentity(canonicalId, platform, externalId) {
    const key = `${platform}:${externalId}`;
    this.identityLinks.set(key, String(canonicalId));
    return String(canonicalId);
  }

  resolveIdentity(platform, externalId) {
    const key = `${platform}:${externalId}`;
    return this.identityLinks.get(key) || key;
  }

  addBridge(rooms, bridgeId = null) {
    if (!Array.isArray(rooms) || rooms.length < 2) {
      throw new TypeError("addBridge: rooms must contain at least 2 { platform, threadId } targets");
    }
    const id = bridgeId || `bridge_${this.bridges.length + 1}`;
    const normalized = rooms.map((r) => ({
      platform: String(r.platform),
      threadId: String(r.threadId),
    }));
    this.bridges.push({ id, rooms: normalized });
    return id;
  }

  _rememberBridgeEvent(key) {
    this.seenBridgeEvents.add(key);
    if (this.seenBridgeEvents.size > 5000) {
      const oldest = this.seenBridgeEvents.values().next().value;
      this.seenBridgeEvents.delete(oldest);
    }
  }

  async _relayBridges(event) {
    if (event.raw && event.raw._bridgedFrom) return 0;
    const echoKey = `${event.platform}:${event.eventId}`;
    if (this.seenBridgeEvents.has(echoKey)) return 0;
    let relayed = 0;

    for (const bridge of this.bridges) {
      const match = bridge.rooms.some(
        (r) => r.platform === event.platform && r.threadId === event.threadId
      );
      if (!match) continue;
      this._rememberBridgeEvent(echoKey);

      for (const target of bridge.rooms) {
        if (target.platform === event.platform && target.threadId === event.threadId) continue;
        const adapter = this.adapters.get(target.platform);
        if (!adapter) continue;
        const label = event.senderName || event.senderId;
        const text = `[${event.platform}] ${label}: ${event.body}`;
        const out = await adapter.sendMessage(target.threadId, {
          body: text,
          _bridgedFrom: bridge.id,
        });
        if (out?.messageID || out?.eventId) {
          this._rememberBridgeEvent(`${target.platform}:${out.messageID || out.eventId}`);
        }
        relayed++;
      }
    }
    return relayed;
  }

  createContext(event) {
    const adapter = this.adapters.get(event.platform);
    const canonicalUserId = this.resolveIdentity(event.platform, event.senderId);
    return {
      platform: event.platform,
      event,
      user: {
        id: event.senderId,
        name: event.senderName,
        canonicalId: canonicalUserId,
      },
      thread: {
        id: event.threadId,
        isGroup: event.isGroup,
      },
      reply: async (content, opts = {}) => {
        if (!adapter) throw new Error(`No adapter registered for platform "${event.platform}"`);
        const msg = typeof content === "string" ? { body: content, ...opts } : { ...content, ...opts };
        return adapter.sendMessage(event.threadId, msg, event.eventId);
      },
      react: async (emoji) => {
        if (!adapter || typeof adapter.setReaction !== "function") return null;
        return adapter.setReaction(event.threadId, event.eventId, emoji);
      },
      sendTyping: async (active = true) => {
        if (!adapter || typeof adapter.sendTyping !== "function") return null;
        return adapter.sendTyping(event.threadId, active);
      },
      state: {},
    };
  }

  async ingest(platform, rawEvent) {
    const event = normalizeEvent(platform, rawEvent);
    const ctx = this.createContext(event);

    let idx = 0;
    const runNext = async () => {
      if (idx < this.middlewares.length) {
        const mw = this.middlewares[idx++];
        await mw(ctx, runNext);
        return;
      }
      for (const h of this.handlers) {
        await h(ctx);
      }
    };

    await runNext();
    const bridged = await this._relayBridges(event);
    this.emit("eventProcessed", { platform: event.platform, eventId: event.eventId, bridged });
    return { ctx, bridged };
  }

  getStatus() {
    return {
      adapters: Array.from(this.adapters.keys()),
      middlewares: this.middlewares.length,
      handlers: this.handlers.length,
      bridges: this.bridges.length,
      linkedIdentities: this.identityLinks.size,
    };
  }
}

function createMessengerAdapter(api) {
  return {
    sendMessage(threadId, payload, replyToId = null) {
      return new Promise((resolve, reject) => {
        const body = typeof payload === "string" ? payload : payload?.body || "";
        api.sendMessage(body, threadId, (err, info) => {
          if (err) reject(err);
          else resolve(info || {});
        }, replyToId || undefined);
      });
    },
    setReaction(threadId, messageId, emoji) {
      if (typeof api.setMessageReaction !== "function") return Promise.resolve(null);
      return new Promise((resolve, reject) => {
        api.setMessageReaction(emoji, messageId, (err, info) => {
          if (err) reject(err);
          else resolve(info || {});
        }, true);
      });
    },
    sendTyping(threadId, active = true) {
      if (typeof api.sendTypingIndicator !== "function") return Promise.resolve(null);
      return new Promise((resolve) => {
        api.sendTypingIndicator(threadId, () => resolve(true), Boolean(active));
      });
    },
  };
}

module.exports = {
  BotKernel,
  normalizeEvent,
  createMessengerAdapter,
};
