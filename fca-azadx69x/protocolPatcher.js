// Made by @azadx69x
"use strict";

const storage = require("./storage");

const MANIFEST_FILE = "protocol_manifest.json";
const MANIFEST_VERSION = 1;
const DEFAULT_SCAN_COOLDOWN_MS = 30 * 60 * 1000;
const FORCE_HEAL_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_BUNDLE_BYTES = 6 * 1024 * 1024;
const MAX_DEFAULT_BUNDLES = 8;
const BUNDLE_TIMEOUT_MS = 15000;

const DEFAULT_DOC_IDS = {
  FBScrapingWarningMutation: "6339492849481770",
  ProfileCometProfilePictureUploadMutation: "5066134240065849",
  ProfileCometProfilePictureSetMutation: "2848441488556444",
  ProfileCometSetBioMutation: "2725043627607610",
  ProfileCometCoverPhotoUpdateMutation: "8247793861913071",
  useFXIMUpdateNameMutation: "5763510853763960",
  useFXIMUpdateUsernameMutation: "5737739449613305",
  useCometUFICreateCommentMutation: "41427720646818810",
  CometSinglePostDialogContentQuery: "29827380070223548",
  MessengerGroupCreateMutation: "577041672419534",
  ComposerLinkAttachmentPreviewQuery: "6549975235094234",
  ComposerStoryCreateMutation: "6255089511280268",
  CometUserFollowMutation: "25472099855769847",
  CometUserUnfollowMutation: "25472099855769847",
  ProfilePictureQuery: "5341536295888250",
  CometNotificationsRootQuery: "6663491207045267",
  StickersFlyoutTagSelectorQuery: "4642836929159953",
  ChatTypingMutation: "2822256701439905",
  CometUFIFeedbackReactMutation: "29394295053516066",
  IsShieldedSetMutation: "1477043292367183",
  useStoriesSendReplyMutation: "4826141330837571",
  MessengerThreadThemeMutation: "1727493033983591",
  MessengerMessageQuery: "1768656253222505",
  MessengerThreadHistoryQuery: "1498317363570230",
  MessengerThreadInfoQuery: "3449967031715030",
  MessengerThreadListQuery: "3336396659757871",
  MessengerMessageReactionMutation: "1491398900900362",
  MessengerParticipantsQuery: "5009315269112105",
  CometHovercardQueryRendererQuery: "24418640587740518",
};

// These IDs were used by older FCA releases and by captured client payloads.
// Do not let an old auto-heal manifest keep sending a rejected mutation after
// the current defaults have been installed.
const LEGACY_POST_DOC_IDS = Object.freeze({
  useCometUFICreateCommentMutation: new Set(["6993516810709754", "40553203964293977"]),
  CometUFIFeedbackReactMutation: new Set(["4769042373179384", "27646120298312844", "34430477113234631"]),
  CometSinglePostDialogContentQuery: new Set(["30046621494924424"]),
});

const DEFAULT_LS_VERSIONS = {
  sendMessageMqtt: "6120284488008082",
  editMessage: "6903494529735864",
  pinMessage: "25095469420099952",
  setMessageReactionMqtt: "7158486590867448",
  shareContact: "7214102258676893",
  shareLink: "7191105584331330",
  changeBlockedStatusMqtt: "25393437286970779",
  createPoll: "34195258046739157",
  sendLocation: "24804310205905615",
  sendAvatarEffect: "24804310205905615",
};

const DEFAULT_DOC_ID_TO_NAME = Object.create(null);
// Note: 2848441488556444 is reused by legacy FCA callers for unrelated ops
// (ProfileCometProfilePictureSetMutation and message fetch), so only patch it
// when an explicit fb_api_req_friendly_name is present.
const AMBIGUOUS_DOC_IDS = new Set(["2848441488556444", "25472099855769847"]);
for (const [name, id] of Object.entries(DEFAULT_DOC_IDS)) {
  if (!AMBIGUOUS_DOC_IDS.has(id) && !DEFAULT_DOC_ID_TO_NAME[id]) {
    DEFAULT_DOC_ID_TO_NAME[id] = name;
  }
}

const ALLOWED_CDN_HOST_RE = /(?:^|\.)(?:fbcdn\.net|facebook\.com|messenger\.com)$/i;
const PRIORITY_BUNDLE_RE = /messenger|lightspeed|relay|graphql|comet|chat|inbox|thread|mqtt|maiba|lsplatform/i;

let cachedManifest = null;
let inFlightHeal = null;

function emptyManifest() {
  return {
    version: MANIFEST_VERSION,
    revision: "",
    tokens: {},
    lsVersionId: "",
    lsVersionMap: {},
    docIds: {},
    relayProviders: {},
    bundleUrls: [],
    stats: {
      scans: 0,
      htmlExtracts: 0,
      patchedDocIds: 0,
      healedRequests: 0,
      lastScanAt: null,
      lastHealAt: null,
      lastError: null,
      lastDriftReason: null,
    },
  };
}

function loadManifest() {
  if (cachedManifest) return cachedManifest;
  const raw = storage.readJson(MANIFEST_FILE, null);
  if (raw && typeof raw === "object" && raw.version === MANIFEST_VERSION) {
    cachedManifest = {
      ...emptyManifest(),
      ...raw,
      tokens: raw.tokens && typeof raw.tokens === "object" ? { ...raw.tokens } : {},
      lsVersionMap: raw.lsVersionMap && typeof raw.lsVersionMap === "object" ? { ...raw.lsVersionMap } : {},
      docIds: raw.docIds && typeof raw.docIds === "object" ? { ...raw.docIds } : {},
      relayProviders: raw.relayProviders && typeof raw.relayProviders === "object" ? { ...raw.relayProviders } : {},
      bundleUrls: Array.isArray(raw.bundleUrls) ? raw.bundleUrls.slice(0, 40) : [],
      stats: { ...emptyManifest().stats, ...(raw.stats || {}) },
    };
    let migrated = false;
    for (const [name, legacyIDs] of Object.entries(LEGACY_POST_DOC_IDS)) {
      const entry = cachedManifest.docIds[name];
      if (entry?.id && legacyIDs.has(String(entry.id)) && DEFAULT_DOC_IDS[name]) {
        cachedManifest.docIds[name] = { ...entry, id: DEFAULT_DOC_IDS[name] };
        migrated = true;
      }
    }
    if (migrated) saveManifest(cachedManifest);
  } else {
    cachedManifest = emptyManifest();
  }
  return cachedManifest;
}

function saveManifest(manifest) {
  cachedManifest = manifest;
  try {
    // Strip transient tokens that should not persist stale across restarts if empty.
    storage.writeJson(MANIFEST_FILE, manifest);
  } catch (_) {
    /* non-fatal */
  }
}

function isAllowedBundleUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (!ALLOWED_CDN_HOST_RE.test(parsed.hostname)) return false;
    return /\.js(?:$|\?)/i.test(parsed.pathname + parsed.search) || parsed.pathname.includes("/rsrc.php/");
  } catch (_) {
    return false;
  }
}

function extractDocIdsFromText(text) {
  const found = {};
  if (!text || typeof text !== "string") return found;

  const patterns = [
    // RelayModern Parameters module: __d("QueryName$Parameters",...,id:"123456789012345"
    /__d\("([A-Za-z][A-Za-z0-9_]{3,80})\$Parameters"[\s\S]{0,600}?\bid\s*:\s*"(\d{12,22})"/g,
    // Relay params object: params:{id:"123456789012345",metadata:{...},name:"QueryName"
    /params\s*:\s*\{[\s\S]{0,400}?\bid\s*:\s*"(\d{12,22})"[\s\S]{0,400}?\bname\s*:\s*"([A-Za-z][A-Za-z0-9_]{3,80})"/g,
    // Reverse order: name:"QueryName" ... id:"123456789012345"
    /"name"\s*:\s*"([A-Za-z][A-Za-z0-9_]{3,80}(?:Query|Mutation|Subscription))"\s*,\s*"(?:operationKind|metadata)"[^}]{0,250}?"id"\s*:\s*"(\d{12,22})"/g,
    // Explicit queryID / doc_id paired with friendly name
    /"doc_id"\s*:\s*"(\d{12,22})"\s*,\s*"fb_api_req_friendly_name"\s*:\s*"([A-Za-z][A-Za-z0-9_]{3,80})"/g,
    /"fb_api_req_friendly_name"\s*:\s*"([A-Za-z][A-Za-z0-9_]{3,80})"\s*,\s*"doc_id"\s*:\s*"(\d{12,22})"/g,
    // queryID pattern: queryID:"123456789012345",name:"QueryName"
    /queryID\s*:\s*"(\d{12,22})"[\s\S]{0,200}?name\s*:\s*"([A-Za-z][A-Za-z0-9_]{3,80})"/g,
  ];

  // Track which capture group is (name, id) vs (id, name).
  const idFirst = new Set([1, 3, 5]);
  patterns.forEach((re, idx) => {
    re.lastIndex = 0;
    let m;
    let guard = 0;
    while ((m = re.exec(text)) !== null && guard < 2000) {
      guard++;
      const name = idFirst.has(idx) ? m[2] : m[1];
      const id = idFirst.has(idx) ? m[1] : m[2];
      if (name && id && /^\d{12,22}$/.test(id)) {
        found[name] = id;
      }
    }
  });

  return found;
}

function extractRelayProvidersFromText(text) {
  const providers = {};
  if (!text || typeof text !== "string") return providers;
  const re = /"(__relay_internal__pv__[A-Za-z0-9_]+)"\s*:\s*(true|false|\{\s*"r"\s*:\s*(?:true|false)\s*\})/g;
  let m;
  let guard = 0;
  while ((m = re.exec(text)) !== null && guard < 500) {
    guard++;
    const key = m[1];
    const valRaw = m[2];
    providers[key] = /true/.test(valRaw);
  }
  return providers;
}

function extractLsVersionFromText(text) {
  if (!text || typeof text !== "string") return "";
  const patterns = [
    /LSPlatformGraphQLLightspeedRequestQuery[\s\S]{0,400}?version_id["']?\s*[:=]\s*["']?(\d{12,22})/,
    /"LS_VERSION_ID"\s*:\s*"(\d{12,22})"/,
    /\bLSVersion["']?\s*[,:]\s*\[\]\s*,\s*\{\s*["']?version(?:_id)?["']?\s*:\s*["']?(\d{12,22})/,
    /"lightspeed_version_id"\s*:\s*"(\d{12,22})"/,
    /"version_id"\s*:\s*"(\d{12,22})"[^}]{0,120}?(?:lightspeed|LS|sendMessage|task)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) return m[1];
  }
  return "";
}

function extractBundleUrlsFromHtml(html) {
  if (!html || typeof html !== "string") return [];
  const seen = new Set();
  const re = /https:\\?\/\\?\/[^"'\s<>]+\.js(?:\?[^"'\s<>]*)?/g;
  let m;
  while ((m = re.exec(html)) !== null && seen.size < 80) {
    const cleaned = m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&");
    if (isAllowedBundleUrl(cleaned)) {
      seen.add(cleaned);
    }
  }
  const all = Array.from(seen);
  // Prioritize likely Messenger/Relay/LightSpeed bundles first.
  const priority = all.filter((u) => PRIORITY_BUNDLE_RE.test(u));
  const rest = all.filter((u) => !PRIORITY_BUNDLE_RE.test(u));
  return [...priority, ...rest].slice(0, 40);
}

function extractFromHtml(html, ctx = null) {
  if (!html || typeof html !== "string") return { updated: false };
  const manifest = loadManifest();
  let updated = false;

  const revMatch =
    html.match(/"client_revision"\s*:\s*(\d{6,12})/) ||
    html.match(/"server_revision"\s*:\s*(\d{6,12})/) ||
    html.match(/"__rev"\s*:\s*(\d{6,12})/) ||
    html.match(/"revision"\s*:\s*(\d{6,12})/);
  if (revMatch && revMatch[1] && revMatch[1] !== manifest.revision) {
    manifest.revision = revMatch[1];
    updated = true;
  }

  const tokenPatterns = {
    hs: /"haste_session"\s*:\s*"([^"]{4,80})"/,
    hsi: /"hsi"\s*:\s*"(\d{10,25})"/,
    spin_r: /"__spin_r"\s*:\s*(\d{6,12})/,
    spin_b: /"__spin_b"\s*:\s*"([^"]{2,30})"/,
    spin_t: /"__spin_t"\s*:\s*(\d{9,12})/,
    lsd: /\["LSD",\[\],\{"token":"([^"]+)"\}/,
    fb_dtsg: /\["DTSGInit(?:ial)?Data",\[\],\{"token":"([^"]+)"/,
  };

  for (const [key, re] of Object.entries(tokenPatterns)) {
    const m = html.match(re);
    if (m && m[1] && manifest.tokens[key] !== m[1]) {
      // Do NOT persist user-bound fb_dtsg globally in shared manifest; apply to ctx only.
      if (key === "fb_dtsg") {
        if (ctx) {
          ctx.fb_dtsg = m[1];
          let sum = 0;
          for (let i = 0; i < m[1].length; i++) sum += m[1].charCodeAt(i);
          ctx.jazoest = "2" + sum;
          ctx.ttstamp = ctx.jazoest;
        }
      } else {
        manifest.tokens[key] = m[1];
        if (key === "lsd" && ctx) ctx.lsd = m[1];
        updated = true;
      }
    }
  }

  if (ctx && manifest.revision) ctx.__rev = manifest.revision;
  if (ctx && manifest.tokens.hs) ctx.__hs = manifest.tokens.hs;
  if (ctx && manifest.tokens.hsi) ctx.__hsi = manifest.tokens.hsi;
  if (ctx && manifest.tokens.spin_r) ctx.__spin_r = manifest.tokens.spin_r;
  if (ctx && manifest.tokens.spin_b) ctx.__spin_b = manifest.tokens.spin_b;
  if (ctx && manifest.tokens.spin_t) ctx.__spin_t = manifest.tokens.spin_t;

  const docIds = extractDocIdsFromText(html);
  const nowIso = new Date().toISOString();
  let newDocs = 0;
  for (const [name, id] of Object.entries(docIds)) {
    const prev = manifest.docIds[name];
    if (!prev || prev.id !== id) {
      manifest.docIds[name] = { id, source: "html", discoveredAt: nowIso };
      newDocs++;
      updated = true;
    }
  }

  const providers = extractRelayProvidersFromText(html);
  for (const [k, v] of Object.entries(providers)) {
    if (manifest.relayProviders[k] !== v) {
      manifest.relayProviders[k] = v;
      updated = true;
    }
  }

  const lsVer = extractLsVersionFromText(html);
  if (lsVer && manifest.lsVersionId !== lsVer) {
    manifest.lsVersionId = lsVer;
    if (ctx) ctx.lsVersionId = lsVer;
    updated = true;
  }

  const bundles = extractBundleUrlsFromHtml(html);
  if (bundles.length > 0) {
    manifest.bundleUrls = bundles;
    updated = true;
  }

  manifest.stats.htmlExtracts = (manifest.stats.htmlExtracts || 0) + 1;
  manifest.stats.patchedDocIds = Object.keys(manifest.docIds).length;
  if (updated) saveManifest(manifest);

  return {
    updated,
    revision: manifest.revision,
    lsVersionId: manifest.lsVersionId,
    newDocIds: newDocs,
    bundleCount: bundles.length,
  };
}

function extractFromBundle(jsText, sourceUrl = "bundle") {
  if (!jsText || typeof jsText !== "string") {
    return { docIds: {}, relayProviders: {}, lsVersionId: "" };
  }
  const truncated = jsText.length > MAX_BUNDLE_BYTES ? jsText.slice(0, MAX_BUNDLE_BYTES) : jsText;
  return {
    docIds: extractDocIdsFromText(truncated),
    relayProviders: extractRelayProvidersFromText(truncated),
    lsVersionId: extractLsVersionFromText(truncated),
    source: sourceUrl,
  };
}

function mergeBundleFindings(findings, ctx = null) {
  const manifest = loadManifest();
  const nowIso = new Date().toISOString();
  let newDocIds = 0;
  let newProviders = 0;
  let updated = false;

  for (const [name, id] of Object.entries(findings.docIds || {})) {
    const prev = manifest.docIds[name];
    if (!prev || prev.id !== id) {
      manifest.docIds[name] = {
        id,
        source: "bundle",
        discoveredAt: nowIso,
      };
      newDocIds++;
      updated = true;
    }
  }

  for (const [key, val] of Object.entries(findings.relayProviders || {})) {
    if (manifest.relayProviders[key] !== val) {
      manifest.relayProviders[key] = val;
      newProviders++;
      updated = true;
    }
  }

  if (findings.lsVersionId && manifest.lsVersionId !== findings.lsVersionId) {
    manifest.lsVersionId = findings.lsVersionId;
    if (ctx) ctx.lsVersionId = findings.lsVersionId;
    updated = true;
  }

  manifest.stats.patchedDocIds = Object.keys(manifest.docIds).length;
  if (updated) saveManifest(manifest);
  return { updated, newDocIds, newProviders, lsVersionId: findings.lsVersionId || "" };
}

function resolveDocId(friendlyName, fallbackId) {
  const manifest = loadManifest();
  const entry = friendlyName && manifest.docIds[friendlyName];
  if (entry && entry.id) return String(entry.id);
  if (fallbackId != null && fallbackId !== "") return String(fallbackId);
  if (friendlyName && DEFAULT_DOC_IDS[friendlyName]) return String(DEFAULT_DOC_IDS[friendlyName]);
  return "";
}

function resolveLsVersionId(keyOrFallback, fallbackId) {
  const manifest = loadManifest();
  if (keyOrFallback && manifest.lsVersionMap[keyOrFallback]) {
    return String(manifest.lsVersionMap[keyOrFallback]);
  }
  if (manifest.lsVersionId) return String(manifest.lsVersionId);
  if (fallbackId != null && fallbackId !== "") return String(fallbackId);
  if (keyOrFallback && DEFAULT_LS_VERSIONS[keyOrFallback]) {
    return String(DEFAULT_LS_VERSIONS[keyOrFallback]);
  }
  return keyOrFallback ? String(keyOrFallback) : "";
}

function patchForm(form, ctx = null) {
  if (!form || typeof form !== "object") return form;
  const manifest = loadManifest();
  const patched = { ...form };

  // 1. Auto-patch doc_id using explicit friendly name or reverse lookup.
  const friendlyName =
    patched.fb_api_req_friendly_name ||
    (patched.doc_id != null ? DEFAULT_DOC_ID_TO_NAME[String(patched.doc_id)] : null);

  if (friendlyName && manifest.docIds[friendlyName]?.id) {
    patched.doc_id = String(manifest.docIds[friendlyName].id);
  }

  // 1b. Auto-patch graphqlbatch `queries` JSON payloads (e.g. { o0: { doc_id: "..." } }).
  if (patched.queries && (Object.keys(manifest.docIds).length > 0 || Object.keys(manifest.relayProviders).length > 0)) {
    const isQueriesStr = typeof patched.queries === "string";
    let queriesObj = null;
    if (isQueriesStr) {
      try { queriesObj = JSON.parse(patched.queries); } catch (_) { queriesObj = null; }
    } else if (typeof patched.queries === "object") {
      queriesObj = { ...patched.queries };
    }
    if (queriesObj && typeof queriesObj === "object" && !Array.isArray(queriesObj)) {
      let qChanged = false;
      for (const slot of Object.keys(queriesObj)) {
        const entry = queriesObj[slot];
        if (!entry || typeof entry !== "object") continue;
        let nextEntry = entry;
        if (entry.doc_id != null) {
          const slotFriendly =
            entry.fb_api_req_friendly_name ||
            DEFAULT_DOC_ID_TO_NAME[String(entry.doc_id)];
          if (slotFriendly && manifest.docIds[slotFriendly]?.id) {
            const nextId = String(manifest.docIds[slotFriendly].id);
            if (String(entry.doc_id) !== nextId) {
              nextEntry = { ...nextEntry, doc_id: nextId };
              qChanged = true;
            }
          }
        }
        if (entry.query_params && typeof entry.query_params === "object" && Object.keys(manifest.relayProviders).length > 0) {
          let nextParams = null;
          for (const pk of Object.keys(entry.query_params)) {
            if (
              pk.startsWith("__relay_internal__pv__") &&
              pk in manifest.relayProviders &&
              (entry.query_params[pk] === undefined || entry.query_params[pk] === null)
            ) {
              if (!nextParams) nextParams = { ...entry.query_params };
              nextParams[pk] = manifest.relayProviders[pk];
            }
          }
          if (nextParams) {
            nextEntry = { ...nextEntry, query_params: nextParams };
            qChanged = true;
          }
        }
        queriesObj[slot] = nextEntry;
      }
      if (qChanged) {
        patched.queries = isQueriesStr ? JSON.stringify(queriesObj) : queriesObj;
      }
    }
  }

  // 2. Patch revision/session metadata when fresher values exist.
  const activeRev = ctx?.__rev || manifest.revision;
  if (activeRev && patched.__rev !== undefined && !patched.__rev) {
    patched.__rev = activeRev;
  } else if (activeRev && patched.__rev !== undefined && /^\d+$/.test(String(activeRev))) {
    if (!patched.__rev || Number(activeRev) > Number(patched.__rev || 0)) {
      patched.__rev = activeRev;
    }
  }
  if ((ctx?.__hs || manifest.tokens.hs) && !patched.__hs) {
    patched.__hs = ctx?.__hs || manifest.tokens.hs;
  }
  if ((ctx?.__hsi || manifest.tokens.hsi) && !patched.__hsi) {
    patched.__hsi = ctx?.__hsi || manifest.tokens.hsi;
  }
  if ((ctx?.__spin_r || manifest.tokens.spin_r) && !patched.__spin_r) {
    patched.__spin_r = ctx?.__spin_r || manifest.tokens.spin_r;
  }
  if ((ctx?.__spin_b || manifest.tokens.spin_b) && !patched.__spin_b) {
    patched.__spin_b = ctx?.__spin_b || manifest.tokens.spin_b;
  }
  if ((ctx?.__spin_t || manifest.tokens.spin_t) && !patched.__spin_t) {
    patched.__spin_t = ctx?.__spin_t || manifest.tokens.spin_t;
  }
  if (!patched.lsd && (ctx?.lsd || manifest.tokens.lsd)) {
    patched.lsd = ctx?.lsd || manifest.tokens.lsd;
  }

  // 3. Patch __relay_internal__pv__* defaults inside GraphQL variables when known.
  if (patched.variables && Object.keys(manifest.relayProviders).length > 0) {
    let isJsonStr = typeof patched.variables === "string";
    let vars = null;
    if (isJsonStr) {
      try { vars = JSON.parse(patched.variables); } catch (_) { vars = null; }
    } else if (typeof patched.variables === "object") {
      vars = { ...patched.variables };
    }
    if (vars && typeof vars === "object" && !Array.isArray(vars)) {
      let changed = false;
      for (const k of Object.keys(vars)) {
        if (k.startsWith("__relay_internal__pv__") && k in manifest.relayProviders && vars[k] !== manifest.relayProviders[k]) {
          // Only fill in missing/null flags automatically so explicit overrides stay intact.
          if (vars[k] === undefined || vars[k] === null) {
            vars[k] = manifest.relayProviders[k];
            changed = true;
          }
        }
      }
      if (changed) {
        patched.variables = isJsonStr ? JSON.stringify(vars) : vars;
      }
    }
  }

  return patched;
}

function classifyDriftError(res) {
  if (!res || typeof res !== "object") return null;

  const errorCode = Number(res.error || res.errorCode || 0);
  // Hard stops — never scan or retry these!
  if (errorCode === 1357001 || errorCode === 1357053 || errorCode === 368 || errorCode === 1357007) {
    return null;
  }

  if (errorCode === 1357004) {
    return { kind: "stale_token_or_rev", reason: "error_1357004" };
  }

  if (Array.isArray(res.errors) && res.errors.length > 0) {
    const joined = res.errors
      .map((e) => `${e?.code || ""} ${e?.summary || ""} ${e?.message || ""} ${e?.description || ""}`)
      .join(" ");

    if (/checkpoint|not logged in|1357001|1357053|368|temporarily blocked/i.test(joined)) {
      return null;
    }
    if (/PersistedQueryNotFound|unknown query|invalid doc_id|doc_id.*invalid|1675004|1675012/i.test(joined)) {
      return { kind: "stale_doc_id", reason: "persisted_query_not_found" };
    }
    if (/forceWebClientRefresh|outdated client|refresh your browser|closing and re-?opening/i.test(joined)) {
      return { kind: "client_version_drift", reason: "force_web_client_refresh" };
    }
    if (/missing required variable|variable "\$__relay_internal__pv__|expected value of non-null/i.test(joined)) {
      return { kind: "relay_variable_drift", reason: "missing_relay_variable" };
    }
  }

  const desc = String(res.errorDescription || res.errorSummary || "");
  if (/forceWebClientRefresh|PersistedQueryNotFound|closing and re-?opening/i.test(desc)) {
    return { kind: "client_version_drift", reason: "error_description_drift" };
  }

  return null;
}

async function scanBundles(ctx, utils, options = {}) {
  const manifest = loadManifest();
  const force = Boolean(options.force);
  const maxBundles = Math.min(Math.max(Number(options.maxBundles) || MAX_DEFAULT_BUNDLES, 1), 20);
  const cooldown = force ? FORCE_HEAL_COOLDOWN_MS : DEFAULT_SCAN_COOLDOWN_MS;
  const lastScanMs = manifest.stats.lastScanAt ? Date.parse(manifest.stats.lastScanAt) : 0;

  if (!options.bypassCooldown && lastScanMs && Date.now() - lastScanMs < cooldown) {
    return {
      ok: true,
      skipped: true,
      reason: "cooldown",
      retryInSec: Math.ceil((cooldown - (Date.now() - lastScanMs)) / 1000),
      revision: manifest.revision,
      lsVersionId: manifest.lsVersionId,
      patchedDocIds: Object.keys(manifest.docIds).length,
    };
  }

  if (!ctx || !ctx.jar || ctx.loggedIn === false || ctx._checkpointBlocked) {
    return { ok: false, skipped: true, reason: ctx?._checkpointBlocked ? "checkpoint_blocked" : "no_active_session" };
  }

  const pages = options.pages || [
    "https://www.messenger.com/",
    "https://www.facebook.com/messages/t/",
  ];

  let htmlResult = { updated: false, newDocIds: 0, bundleCount: 0 };
  let totalNewDocs = 0;
  let totalNewProviders = 0;
  let bundlesScanned = 0;
  let discoveredLsVersion = "";

  manifest.stats.lastScanAt = new Date().toISOString();
  manifest.stats.scans = (manifest.stats.scans || 0) + 1;
  manifest.stats.lastError = null;
  saveManifest(manifest);

  try {
    // 1. Fetch live entry page HTML using pinned fingerprint & gzip/deflate.
    for (const pageUrl of pages) {
      try {
        const res = await utils
          .get(pageUrl, ctx.jar, null, ctx.globalOptions || {}, ctx, { noRef: false })
          .then(utils.saveCookies(ctx.jar));
        const finalUrl = res?.request?.uri?.href || res?.request?.href || "";
        if (/\/login(?:\.php|\/|\?|$)|\/checkpoint(?:\/|\?|$)/i.test(finalUrl)) {
          const errMsg = `Scan aborted: redirected to ${/checkpoint/i.test(finalUrl) ? "checkpoint" : "login"}`;
          manifest.stats.lastError = errMsg;
          saveManifest(manifest);
          return { ok: false, aborted: true, reason: errMsg };
        }
        const body = typeof res?.body === "string" ? res.body : "";
        if (body) {
          htmlResult = extractFromHtml(body, ctx);
          totalNewDocs += htmlResult.newDocIds || 0;
          if (htmlResult.lsVersionId) discoveredLsVersion = htmlResult.lsVersionId;
          break;
        }
      } catch (pageErr) {
        manifest.stats.lastError = pageErr.message;
      }
    }

    // 2. Fetch priority CDN JS bundles (strictly Meta CDN hosts only).
    const candidateBundles = loadManifest().bundleUrls.filter(isAllowedBundleUrl).slice(0, maxBundles);
    for (const bundleUrl of candidateBundles) {
      try {
        const res = await utils.get(bundleUrl, null, null, ctx.globalOptions || {}, ctx, {
          noRef: true,
        });
        const body = typeof res?.body === "string" ? res.body : "";
        if (!body || body.length < 200) continue;
        bundlesScanned++;
        const findings = extractFromBundle(body, bundleUrl);
        const merged = mergeBundleFindings(findings, ctx);
        totalNewDocs += merged.newDocIds;
        totalNewProviders += merged.newProviders;
        if (merged.lsVersionId) discoveredLsVersion = merged.lsVersionId;
      } catch (_) {
        /* ignore single CDN bundle error */
      }
    }

    const finalManifest = loadManifest();
    return {
      ok: true,
      revision: finalManifest.revision,
      lsVersionId: discoveredLsVersion || finalManifest.lsVersionId,
      bundlesScanned,
      newDocIds: totalNewDocs,
      newProviders: totalNewProviders,
      patchedDocIds: Object.keys(finalManifest.docIds).length,
      relayProviderCount: Object.keys(finalManifest.relayProviders).length,
    };
  } catch (err) {
    manifest.stats.lastError = err.message;
    saveManifest(manifest);
    return { ok: false, error: err.message };
  }
}

async function heal(ctx, utils, meta = {}) {
  if (inFlightHeal) return inFlightHeal;

  inFlightHeal = (async () => {
    try {
      const result = await scanBundles(ctx, utils, {
        force: true,
        maxBundles: meta.kind === "stale_token_or_rev" ? 2 : MAX_DEFAULT_BUNDLES,
        bypassCooldown: Boolean(meta.bypassCooldown),
      });
      const manifest = loadManifest();
      if (result.ok && !result.skipped) {
        manifest.stats.healedRequests = (manifest.stats.healedRequests || 0) + 1;
        manifest.stats.lastHealAt = new Date().toISOString();
        manifest.stats.lastDriftReason = meta.reason || meta.kind || "manual";
        saveManifest(manifest);
      }
      return result;
    } finally {
      inFlightHeal = null;
    }
  })();

  return inFlightHeal;
}

function getStatus() {
  const manifest = loadManifest();
  return {
    version: manifest.version,
    manifestFile: MANIFEST_FILE,
    revision: manifest.revision || null,
    lsVersionId: manifest.lsVersionId || null,
    hasLsd: Boolean(manifest.tokens.lsd),
    trackedDocIds: Object.keys(manifest.docIds).length,
    defaultDocIds: Object.keys(DEFAULT_DOC_IDS).length,
    relayProviders: Object.keys(manifest.relayProviders).length,
    cachedBundles: manifest.bundleUrls.length,
    stats: { ...manifest.stats },
  };
}

function reset() {
  cachedManifest = emptyManifest();
  try {
    storage.remove(MANIFEST_FILE);
  } catch (_) {}
  return getStatus();
}

module.exports = {
  MANIFEST_FILE,
  DEFAULT_DOC_IDS,
  DEFAULT_LS_VERSIONS,
  isAllowedBundleUrl,
  extractDocIdsFromText,
  extractRelayProvidersFromText,
  extractLsVersionFromText,
  extractBundleUrlsFromHtml,
  extractFromHtml,
  extractFromBundle,
  mergeBundleFindings,
  resolveDocId,
  resolveLsVersionId,
  patchForm,
  classifyDriftError,
  scanBundles,
  heal,
  getStatus,
  reset,
};
