"use strict";

// Made by @azadx69x

const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const utils = require("../utils");
const storage = require("../storage");

const STORE_FILE = "music_stickers.json";
const DEBUG_LOG_FILE = "music_debug_deltas.jsonl";
const MAX_CAPTURED_CARDS = 200;
const HTTP_TIMEOUT_MS = 15000;
const MAX_PREVIEW_BYTES = 10 * 1024 * 1024;
const MUSIC_STICKER_CONTENT_TYPE = 3046;
const REDACT_KEY_RE = /cookie|token|fb_dtsg|jazoest|authorization|password|secret|lsd|participant/i;

function sanitizeForLog(value, depth = 0) {
  if (depth > 8 || value == null) return value;
  if (typeof value === "string") return value.length > 4000 ? value.slice(0, 4000) + "...[truncated]" : value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitizeForLog(item, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (REDACT_KEY_RE.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = sanitizeForLog(v, depth + 1);
    }
  }
  return out;
}

function isDebugMusicEnabled(ctx) {
  return process.env.FCA_DEBUG_MUSIC === "1" || Boolean(ctx?.globalOptions?.debugMusic);
}

function logRawMusicDelta(rawDelta, formattedMsg, parsed, ctx) {
  if (!isDebugMusicEnabled(ctx)) return;
  const body = String(formattedMsg?.body || rawDelta?.body || "");
  const hasAttachments = Array.isArray(rawDelta?.attachments) && rawDelta.attachments.length > 0;
  const hasMusicHint = parsed?.isMusicSticker || /♫|music|3046|metadata_dataclass/i.test(body) || /music|3046|metadata_dataclass|extensible_attachment/i.test(JSON.stringify(sanitizeForLog(rawDelta?.attachments || [])));
  if (!hasMusicHint && !(process.env.FCA_DEBUG_MUSIC_ALL === "1" && hasAttachments)) return;
  try {
    const file = process.env.FCA_DEBUG_MUSIC_FILE || path.join(process.cwd(), DEBUG_LOG_FILE);
    const entry = {
      time: new Date().toISOString(),
      messageID: formattedMsg?.messageID || null,
      threadID: formattedMsg?.threadID || null,
      isMusicSticker: Boolean(parsed?.isMusicSticker),
      parsedMusic: parsed?.musicSticker || null,
      body: body.slice(0, 300),
      rawDelta: sanitizeForLog(rawDelta),
    };
    fs.appendFileSync(file, JSON.stringify(entry) + "\n", "utf8");
  } catch {}
}

function safeJson(value) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

function normalizeKey(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, " ").trim();
}

function loadStore() {
  const raw = storage.readJson(STORE_FILE, { version: 1, cards: {} });
  return raw && typeof raw === "object" && typeof raw.cards === "object"
    ? raw
    : { version: 1, cards: {} };
}

function saveStore(store) {
  return storage.writeJson(STORE_FILE, store);
}

function readWireScalar(value) {
  if (value && typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "asLong")) return value.asLong;
    if (Object.prototype.hasOwnProperty.call(value, "asString")) return value.asString;
  }
  return value;
}

function readWireString(value) {
  const scalar = readWireScalar(value);
  return scalar == null || scalar === "" ? null : String(scalar);
}

function readWireNumber(value) {
  const scalar = readWireScalar(value);
  if (scalar == null || scalar === "") return null;
  const number = Number(scalar);
  return Number.isFinite(number) ? number : null;
}

function findWireMusicFields(value, depth = 0, seen = new Set()) {
  if (typeof value === "string") {
    if (depth > 10 || value.length > 100000) return null;
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== "object" || depth > 10 || seen.has(value)) return null;
  seen.add(value);

  const fields = value.serializedFields?.asMap?.data;
  if (
    fields && typeof fields === "object" &&
    (fields.audio_asset_id != null || fields.media_content_id != null)
  ) return fields;

  for (const key of ["messageMetadata", "data", "e", "asMap", "serializedFields"]) {
    const found = findWireMusicFields(value[key], depth + 1, seen);
    if (found) return found;
  }
  return null;
}

function parseWireMusic(rawDelta) {
  const fields = findWireMusicFields(rawDelta);
  if (!fields) return null;
  const audioAssetID = readWireString(fields.audio_asset_id);
  const mediaContentID = readWireString(fields.media_content_id);
  if (!audioAssetID && !mediaContentID) return null;
  const audioStartTimeMs = readWireNumber(fields.audio_start_time);
  const audioAssetStartTimeMs = readWireNumber(fields.audio_asset_start_time_in_ms);
  return {
    songID: audioAssetID || null,
    title: null,
    artist: null,
    startTime: audioStartTimeMs ?? audioAssetStartTimeMs,
    isExplicit: null,
    contentType: null,
    audioAssetID,
    mediaContentID,
    audioStartTimeMs,
    overlapDurationMs: readWireNumber(fields.overlap_duration_in_ms),
    audioAssetStartTimeMs,
    metadataType: readWireNumber(fields.type),
    attachmentFbid: null,
    metadataDataclass: null,
  };
}

function parseMusicSticker(rawDelta, formattedMsg = null) {
  const out = { isMusicSticker: false, musicSticker: null, attachmentFbid: null, metadataDataclass: null };
  const wireMusic = parseWireMusic(rawDelta);
  if (wireMusic) {
    out.isMusicSticker = true;
    out.musicSticker = wireMusic;
  }
  const candidates = [
    ...(Array.isArray(rawDelta?.attachments) ? rawDelta.attachments : []),
    ...(Array.isArray(formattedMsg?.attachments) ? formattedMsg.attachments : []),
  ];
  const deltaData = safeJson(rawDelta?.data);
  const bodyText = String(formattedMsg?.body || rawDelta?.body || "").trim();
  const captionMatch = bodyText.match(/^♫\s*(.+?)\s*-\s*(.+)$/);

  for (const att of candidates) {
    if (!att || typeof att !== "object") continue;
    const mercury = safeJson(att.mercuryJSON) || att.mercury || {};
    const ext = mercury.extensible_attachment || att.extensible_attachment || {};
    const storyAtt = ext.story_attachment || {};
    const target = storyAtt.target || {};
    const metaRaw =
      att.metadata_dataclass || att.metadataDataclass ||
      mercury.metadata_dataclass || mercury.metadataDataclass ||
      storyAtt.metadata_dataclass || storyAtt.metadataDataclass ||
      mercury.metadata?.metadata_dataclass ||
      deltaData?.metadata_dataclass || deltaData?.metadataDataclass ||
      null;
    const metaObj = safeJson(metaRaw);
    const contentType = Number(
      metaObj?.content_type ?? metaObj?.contentType ?? att.content_type ?? storyAtt?.style_infos?.[0]?.content_type ?? 0
    );
    const xma =
      metaObj?.music_sticker || metaObj?.musicSticker || metaObj?.media_share?.music_sticker ||
      target?.music_sticker || target?.musicSticker ||
      att.musicSticker || att.music_sticker || att.share?.musicSticker || null;
    const looksLikeMusicCard =
      att.isMusicSticker === true ||
      contentType === MUSIC_STICKER_CONTENT_TYPE ||
      Boolean(xma) ||
      Boolean(captionMatch && (att.fbid || att.attachmentFbid || mercury.fbid || ext.legacy_attachment_id));

    if (!looksLikeMusicCard) continue;

    const title =
      xma?.title || xma?.song_title || target?.title ||
      storyAtt?.title_with_entities?.text || storyAtt?.title ||
      att.title || (captionMatch ? captionMatch[2].trim() : null);
    const artist =
      xma?.artist || xma?.artist_name || target?.artist ||
      storyAtt?.subtitle || att.subtitle ||
      (captionMatch ? captionMatch[1].trim() : null);
    const songID = xma?.songID || xma?.song_id || xma?.audio_asset_id || target?.audio_asset_id || target?.song_id || null;
    const startTime = xma?.startTime ?? xma?.start_time_ms ?? xma?.start_time ?? null;
    const isExplicit =
      typeof xma?.isExplicit === "boolean" ? xma.isExplicit :
      typeof xma?.is_explicit === "boolean" ? xma.is_explicit : null;
    const attachmentFbid = att.fbid || att.attachmentFbid || mercury.fbid || ext.legacy_attachment_id || target?.id || null;
    const serialized = typeof metaRaw === "string" ? metaRaw : (metaObj ? JSON.stringify(metaObj) : null);

    out.isMusicSticker = true;
    out.attachmentFbid = attachmentFbid != null ? String(attachmentFbid) : null;
    out.metadataDataclass = serialized;
    out.musicSticker = {
      ...(wireMusic || {}),
      songID: songID != null ? String(songID) : wireMusic?.songID || null,
      title: title != null ? String(title) : wireMusic?.title || null,
      artist: artist != null ? String(artist) : wireMusic?.artist || null,
      startTime: startTime != null ? Number(startTime) : wireMusic?.startTime ?? null,
      isExplicit: isExplicit != null ? isExplicit : wireMusic?.isExplicit ?? null,
      contentType: contentType || wireMusic?.contentType || MUSIC_STICKER_CONTENT_TYPE,
      audioAssetID: xma?.audio_asset_id || xma?.audioAssetID || wireMusic?.audioAssetID || null,
      mediaContentID: xma?.media_content_id || xma?.mediaContentID || wireMusic?.mediaContentID || null,
      audioStartTimeMs: readWireNumber(xma?.audio_start_time) ?? wireMusic?.audioStartTimeMs ?? null,
      overlapDurationMs: readWireNumber(xma?.overlap_duration_in_ms) ?? wireMusic?.overlapDurationMs ?? null,
      audioAssetStartTimeMs: readWireNumber(xma?.audio_asset_start_time_in_ms) ?? wireMusic?.audioAssetStartTimeMs ?? null,
      metadataType: readWireNumber(xma?.type) ?? wireMusic?.metadataType ?? null,
      attachmentFbid: out.attachmentFbid,
      metadataDataclass: serialized,
    };
    return out;
  }
  return out;
}

function saveCapturedCard(card) {
  if (!card?.attachmentFbid || !card?.metadataDataclass) {
    return { saved: false, reason: "missing_native_capture_fields" };
  }
  const store = loadStore();
  const key =
    (card.songID && `id:${card.songID}`) ||
    (card.artist || card.title ? `q:${normalizeKey(`${card.artist || ""} ${card.title || ""}`)}` : `fbid:${card.attachmentFbid}`);

  store.cards[key] = {
    key,
    songID: card.songID ? String(card.songID) : null,
    title: card.title ? String(card.title) : null,
    artist: card.artist ? String(card.artist) : null,
    startTime: card.startTime != null ? Number(card.startTime) : null,
    isExplicit: typeof card.isExplicit === "boolean" ? card.isExplicit : null,
    attachmentFbid: String(card.attachmentFbid),
    metadataDataclass: typeof card.metadataDataclass === "string" ? card.metadataDataclass : JSON.stringify(card.metadataDataclass),
    capturedAt: new Date().toISOString(),
  };

  const keys = Object.keys(store.cards);
  if (keys.length > MAX_CAPTURED_CARDS) {
    keys
      .sort((a, b) => String(store.cards[a].capturedAt || "").localeCompare(String(store.cards[b].capturedAt || "")))
      .slice(0, keys.length - MAX_CAPTURED_CARDS)
      .forEach((k) => delete store.cards[k]);
  }
  saveStore(store);
  return { saved: true, key, card: store.cards[key] };
}

function findCapturedCard(queryOrSong) {
  const store = loadStore();
  const all = Object.values(store.cards);
  if (!all.length) return null;
  if (queryOrSong && typeof queryOrSong === "object") {
    if (queryOrSong.songID && store.cards[`id:${queryOrSong.songID}`]) return store.cards[`id:${queryOrSong.songID}`];
    const q = normalizeKey(`${queryOrSong.artist || ""} ${queryOrSong.title || ""}`);
    if (q) {
      const exact = all.find((c) => normalizeKey(`${c.artist || ""} ${c.title || ""}`) === q);
      if (exact) return exact;
    }
    if (queryOrSong.title) {
      const t = normalizeKey(queryOrSong.title);
      return all.find((c) => normalizeKey(c.title).includes(t)) || null;
    }
    return null;
  }
  const raw = String(queryOrSong || "").trim();
  if (!raw) return null;
  if (store.cards[`id:${raw}`]) return store.cards[`id:${raw}`];
  if (store.cards[`fbid:${raw}`]) return store.cards[`fbid:${raw}`];
  const n = normalizeKey(raw);
  return (
    all.find((c) => normalizeKey(`${c.artist || ""} ${c.title || ""}`) === n) ||
    all.find((c) => normalizeKey(`${c.artist || ""} ${c.title || ""}`).includes(n)) ||
    null
  );
}

function listCapturedCards() {
  return Object.values(loadStore().cards).sort((a, b) =>
    String(b.capturedAt || "").localeCompare(String(a.capturedAt || ""))
  );
}

function annotateAndCapture(rawDelta, formattedMsg, ctx = null) {
  if (!formattedMsg || typeof formattedMsg !== "object") return formattedMsg;
  const parsed = parseMusicSticker(rawDelta, formattedMsg);
  logRawMusicDelta(rawDelta, formattedMsg, parsed, ctx);
  if (!parsed.isMusicSticker) return formattedMsg;
  formattedMsg.isMusicSticker = true;
  formattedMsg.musicSticker = parsed.musicSticker;
  if (parsed.attachmentFbid && parsed.metadataDataclass) {
    try { saveCapturedCard(parsed.musicSticker); } catch {}
  }
  return formattedMsg;
}

function httpsGetBuffer(url, maxBytes = MAX_PREVIEW_BYTES, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(String(url)); } catch { return reject(new Error(`Invalid URL: ${url}`)); }
    if (parsed.protocol !== "https:") return reject(new Error("Only HTTPS URLs are allowed"));
    const req = https.get(parsed, { timeout: HTTP_TIMEOUT_MS, headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
      const code = Number(res.statusCode || 0);
      if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        return resolve(httpsGetBuffer(new URL(res.headers.location, parsed).toString(), maxBytes, redirectsLeft - 1));
      }
      if (code < 200 || code >= 300) {
        res.resume();
        return reject(new Error(`Music request failed with HTTP ${code}`));
      }
      const chunks = [];
      let total = 0;
      res.on("data", (chunk) => {
        total += chunk.length;
        if (total > maxBytes) return req.destroy(new Error(`Download exceeded ${maxBytes} bytes`));
        chunks.push(chunk);
      });
      res.on("end", () => resolve({ buffer: Buffer.concat(chunks), contentType: String(res.headers["content-type"] || "audio/mp4") }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Music request timed out")));
    req.on("error", reject);
  });
}

function scoreTrack(term, t) {
  const qNorm = normalizeKey(term);
  const qTokens = qNorm.split(" ").filter((tok) => tok.length >= 2);
  const artistNorm = normalizeKey(t.artist);
  const titleNorm = normalizeKey(t.title);
  let score = 0;
  if (`${artistNorm} ${titleNorm}`.trim() === qNorm || `${titleNorm} ${artistNorm}`.trim() === qNorm) score += 120;
  if (artistNorm.length >= 3 && qNorm.includes(artistNorm)) score += 45;
  if (titleNorm.length >= 3 && qNorm.includes(titleNorm)) score += 40;
  for (const tok of qTokens) {
    if (artistNorm.split(" ").includes(tok)) score += 12;
    else if (artistNorm.includes(tok)) score += 5;
    if (titleNorm.split(" ").includes(tok)) score += 10;
    else if (titleNorm.includes(tok)) score += 4;
  }
  if (t.previewUrl) score += 2;
  if (t.artworkUrl) score += 1;
  return score;
}

async function searchItunes(term, limit, country) {
  const url = `https://itunes.apple.com/search?media=music&entity=song&country=${country}&limit=${limit}&term=${encodeURIComponent(term)}`;
  const { buffer } = await httpsGetBuffer(url, 2 * 1024 * 1024);
  const parsed = safeJson(buffer.toString("utf8"));
  const items = Array.isArray(parsed?.results) ? parsed.results : [];
  return items.map((t) => ({
    id: String(t.trackId || ""),
    songID: String(t.trackId || ""),
    title: String(t.trackName || ""),
    artist: String(t.artistName || ""),
    album: String(t.collectionName || ""),
    durationMs: Number(t.trackTimeMillis || 0),
    durationText: formatDuration(t.trackTimeMillis),
    explicit: t.trackExplicitness === "explicit",
    artworkUrl: t.artworkUrl100 ? String(t.artworkUrl100).replace(/100x100bb\./, "600x600bb.") : null,
    previewUrl: t.previewUrl ? String(t.previewUrl) : null,
    trackUrl: t.trackViewUrl ? String(t.trackViewUrl) : null,
    source: "itunes",
  }));
}

async function searchDeezer(term, limit) {
  const url = `https://api.deezer.com/search?limit=${limit}&q=${encodeURIComponent(term)}`;
  const { buffer } = await httpsGetBuffer(url, 2 * 1024 * 1024);
  const parsed = safeJson(buffer.toString("utf8"));
  const items = Array.isArray(parsed?.data) ? parsed.data : [];
  return items.map((t) => ({
    id: `dz_${t.id || ""}`,
    songID: String(t.id || ""),
    title: String(t.title || ""),
    artist: String(t.artist?.name || ""),
    album: String(t.album?.title || ""),
    durationMs: Number(t.duration || 0) * 1000,
    durationText: formatDuration(Number(t.duration || 0) * 1000),
    explicit: Boolean(t.explicit_lyrics),
    artworkUrl: t.album?.cover_big || t.album?.cover_medium || t.album?.cover || null,
    previewUrl: t.preview ? String(t.preview) : null,
    trackUrl: t.link ? String(t.link) : null,
    source: "deezer",
  }));
}

async function searchMusicCatalog(query, opts = {}) {
  const term = String(query || "").trim();
  if (!term) throw new TypeError("musicSticker.search: query is required");
  const limit = Math.min(25, Math.max(1, Number(opts.limit) || 10));
  const country = /^[a-zA-Z]{2}$/.test(String(opts.country || "")) ? String(opts.country).toUpperCase() : "US";

  let results = [];
  try { results = await searchItunes(term, limit, country); } catch {}
  results.sort((a, b) => scoreTrack(term, b) - scoreTrack(term, a));

  if ((results.length ? scoreTrack(term, results[0]) : 0) < 85 && opts.deezerFallback !== false) {
    try {
      const dz = await searchDeezer(term, limit);
      const seen = new Set(results.map((r) => normalizeKey(`${r.artist} ${r.title}`)));
      for (const item of dz) {
        const k = normalizeKey(`${item.artist} ${item.title}`);
        if (!seen.has(k)) { seen.add(k); results.push(item); }
      }
      results.sort((a, b) => scoreTrack(term, b) - scoreTrack(term, a));
    } catch {}
  }
  return results.slice(0, limit);
}

async function fetchAudioStream(audioUrl, filename = "music_preview.m4a") {
  const mediaCache = global.coreSuite?.media;
  const isMp3 = /\.mp3(?:\?|$)/i.test(String(audioUrl));
  const contentTypeHint = isMp3 ? "audio/mpeg" : "audio/mp4";
  if (mediaCache && typeof mediaCache.fetchAndCache === "function") {
    const cached = await mediaCache.fetchAndCache(audioUrl, { filename, contentType: contentTypeHint });
    const s = mediaCache.createReadStream(cached.hash);
    if (s) {
      s.contentType = cached.contentType || contentTypeHint;
      return { stream: s, cached: Boolean(cached.cached), cleanup: () => {} };
    }
  }
  const { buffer, contentType } = await httpsGetBuffer(audioUrl, MAX_PREVIEW_BYTES);
  const ext = /mpeg|mp3/i.test(contentType) || isMp3 ? ".mp3" : ".m4a";
  const safeBase = path.basename(String(filename)).replace(/[^a-z0-9._-]/gi, "_");
  const finalBase = /\.(?:m4a|mp3|ogg|aac)$/i.test(safeBase) ? safeBase : `${safeBase}${ext}`;
  const tmpFile = path.join(os.tmpdir(), `x69x_music_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${finalBase}`);
  fs.writeFileSync(tmpFile, buffer);
  const s = fs.createReadStream(tmpFile);
  s.contentType = /audio/i.test(contentType) ? contentType : contentTypeHint;
  return {
    stream: s,
    cached: false,
    cleanup: () => { try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {} },
  };
}

function buildNativeMusicLsForm({ threadID, text = "", attachmentFbid, metadataDataclass, replyToMessageID = null, ctx }) {
  const otid = utils.generateOfflineThreadingID
    ? String(utils.generateOfflineThreadingID())
    : String((BigInt(Date.now()) << 22n) | BigInt(Math.floor(Math.random() * 4194304)));
  const taskPayload = {
    thread_id: String(threadID),
    otid,
    source: 0,
    send_type: 3,
    sync_group: 1,
    text: String(text ?? ""),
    attachment_fbids: [String(attachmentFbid)],
    metadata_dataclass: typeof metadataDataclass === "string" ? metadataDataclass : JSON.stringify(metadataDataclass),
    initiating_source: 1,
    skip_url_preview_gen: 0,
  };
  if (replyToMessageID) {
    taskPayload.reply_metadata = { reply_source_id: String(replyToMessageID), reply_source_type: 1, reply_type: 0 };
  }
  ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
  ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;
  const versionId = utils.protocolPatcher?.resolveLsVersionId
    ? utils.protocolPatcher.resolveLsVersionId("sendMessageMqtt", "24804310205905615")
    : "24804310205905615";
  return {
    request_id: ctx.wsReqNumber,
    otid,
    envelope: {
      app_id: "2220391788200892",
      payload: JSON.stringify({
        tasks: [{
          label: "46",
          payload: JSON.stringify(taskPayload),
          queue_name: String(threadID),
          task_id: ctx.wsTaskNumber,
          failure_count: null,
        }],
        epoch_id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
        version_id: versionId,
        data_trace_id: null,
      }),
      request_id: ctx.wsReqNumber,
      type: 3,
    },
  };
}

function sendAttachmentMessage(api, msgObj, threadID, replyToMessageID) {
  return new Promise((resolve, reject) => {
    api.sendMessage(msgObj, threadID, (err, info) => (err ? reject(err) : resolve(info || {})), replyToMessageID || undefined);
  });
}

function createFactory(defaultFuncs, api, ctx) {
  async function executeSend(threadID, songOrQuery, opts = {}) {
    if (!threadID) throw new TypeError("musicSticker: threadID is required");
    if (!songOrQuery) throw new TypeError("musicSticker: song or query is required");
    const mode = String(opts.mode || "auto").toLowerCase();
    const replyToMessageID = opts.replyToMessageID || opts.replyTo || null;

    const explicitNative = opts.attachmentFbid && opts.metadataDataclass
      ? {
          attachmentFbid: String(opts.attachmentFbid),
          metadataDataclass: opts.metadataDataclass,
          songID: songOrQuery?.songID || null,
          title: songOrQuery?.title || null,
          artist: songOrQuery?.artist || null,
        }
      : null;
    const captured = explicitNative || (mode === "native" || mode === "auto" ? findCapturedCard(songOrQuery) : null);

    if (mode === "native" && !captured) {
      throw new Error("No captured native music sticker found. Provide attachmentFbid + metadataDataclass or use mode: 'audio' | 'link'.");
    }

    if (captured && (mode === "native" || mode === "auto")) {
      if (!ctx?.mqttClient) throw new Error("musicSticker (native mode) requires active MQTT.");
      if (utils.antiSuspension?.guardSend) {
        await utils.antiSuspension.guardSend(ctx, "musicSticker");
      }
      const caption = opts.body != null ? String(opts.body) : (captured.artist && captured.title ? `🎵 ${captured.artist} - ${captured.title}` : "");
      const built = buildNativeMusicLsForm({
        threadID, text: caption, attachmentFbid: captured.attachmentFbid,
        metadataDataclass: captured.metadataDataclass, replyToMessageID, ctx,
      });
      await new Promise((resolve, reject) => {
        ctx.mqttClient.publish("/ls_req", JSON.stringify(built.envelope), { qos: 1, retain: false }, (err) => (err ? reject(err) : resolve()));
      });
      return {
        ok: true, mode: "native", nativeCard: true,
        threadID: String(threadID), otid: built.otid, requestID: built.request_id,
        song: { songID: captured.songID || null, title: captured.title || null, artist: captured.artist || null, attachmentFbid: captured.attachmentFbid },
      };
    }

    let track = null;
    if (typeof songOrQuery === "object" && (songOrQuery.previewUrl || songOrQuery.trackUrl)) {
      track = songOrQuery;
    } else if (typeof songOrQuery === "string" && /^https:\/\/.+\.(?:m4a|mp3)(?:\?|$)/i.test(songOrQuery.trim())) {
      track = { songID: "", title: opts.title || "Audio Track", artist: opts.artist || "", durationText: "", previewUrl: songOrQuery.trim(), trackUrl: songOrQuery.trim(), source: "direct-url" };
    } else {
      const q = typeof songOrQuery === "object" ? `${songOrQuery.artist || ""} ${songOrQuery.title || ""}`.trim() : String(songOrQuery);
      const matches = await factory.searchCatalog(q, { limit: 6, country: opts.country || "US" });
      if (!matches.length) throw new Error(`No music results found for "${q}".`);
      track = matches[0];
    }

    const label = [track.artist, track.title].filter(Boolean).join(" - ") || "Music";
    const caption = opts.body != null ? String(opts.body) : `🎵 ${label}${track.durationText ? ` (${track.durationText})` : ""}`;

    if (mode === "link" || !track.previewUrl) {
      const linkUrl = track.trackUrl || track.previewUrl;
      if (!linkUrl) throw new Error("Selected track has no playable preview or shareable URL.");
      let sendRes = null;
      if (typeof api.shareLink === "function" && ctx?.mqttClient) {
        try {
          sendRes = await api.shareLink(caption, linkUrl, threadID);
        } catch {
          sendRes = await api.sendMessage(`${caption}\n${linkUrl}`, threadID, replyToMessageID || undefined);
        }
      } else {
        sendRes = await api.sendMessage(`${caption}\n${linkUrl}`, threadID, replyToMessageID || undefined);
      }
      return { ok: true, mode: "link", nativeCard: false, track, result: sendRes || null };
    }

    const ext = /\.mp3(?:\?|$)/i.test(track.previewUrl) ? ".mp3" : ".m4a";
    const safeFile = `${String(track.title || "music").replace(/[^a-z0-9_-]/gi, "_").slice(0, 32)}${ext}`;
    const { stream, cached, cleanup } = await factory.fetchAudio(track.previewUrl, safeFile);
    let sendRes;
    try {
      sendRes = await sendAttachmentMessage(api, { body: caption, attachment: stream }, threadID, replyToMessageID);
    } finally {
      setTimeout(cleanup, 2000).unref?.();
    }
    return { ok: true, mode: "audio", nativeCard: false, cachedAudio: cached, track, result: sendRes };
  }

  function wrapPromise(fn, callback) {
    let res = () => {};
    let rej = () => {};
    const p = new Promise((resolve, reject) => { res = resolve; rej = reject; });
    const cb = callback || ((err, data) => (err ? rej(err) : res(data)));
    Promise.resolve().then(fn).then((d) => cb(null, d)).catch((e) => cb(e));
    return p;
  }

  function musicSticker(threadID, songOrQuery, opts, callback) {
    if (typeof opts === "function") { callback = opts; opts = {}; }
    return wrapPromise(() => executeSend(threadID, songOrQuery, opts || {}), callback);
  }

  musicSticker.send = musicSticker;
  musicSticker.search = (query, opts, callback) => {
    if (typeof opts === "function") { callback = opts; opts = {}; }
    return wrapPromise(() => factory.searchCatalog(query, opts || {}), callback);
  };
  musicSticker.list = listCapturedCards;
  musicSticker.parse = parseMusicSticker;
  musicSticker.capture = saveCapturedCard;
  musicSticker.find = findCapturedCard;

  return musicSticker;
}

const factory = createFactory;
factory.STORE_FILE = STORE_FILE;
factory.DEBUG_LOG_FILE = DEBUG_LOG_FILE;
factory.MUSIC_STICKER_CONTENT_TYPE = MUSIC_STICKER_CONTENT_TYPE;
factory.sanitizeForLog = sanitizeForLog;
factory.parseMusicSticker = parseMusicSticker;
factory.saveCapturedCard = saveCapturedCard;
factory.findCapturedCard = findCapturedCard;
factory.listCapturedCards = listCapturedCards;
factory.annotateAndCapture = annotateAndCapture;
factory.searchCatalog = searchMusicCatalog;
factory.fetchAudio = fetchAudioStream;
factory.buildNativeMusicLsForm = buildNativeMusicLsForm;

module.exports = factory;
