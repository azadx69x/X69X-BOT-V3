// Made by @azadx69x
"use strict";

const utils = require("../utils");

const DOC_PRIMARY = "5009315269112105";
const BATCH_PRIMARY = "MessengerParticipantsFetcher";
const DOC_V2 = "24418640587740518";
const FRIENDLY_V2 = "CometHovercardQueryRendererQuery";
const CALLER_V2 = "RelayModern";
const CACHE_TTL_MS = 15 * 60 * 1000;

function toJSONMaybe(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(/^for\s*\(\s*;\s*;\s*\)\s*;/, "");
    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
  return raw;
}

function usernameFromUrl(profileUrl) {
  if (!profileUrl) return null;
  try {
    const parsed = new URL(profileUrl);
    if (/^www\.facebook\.com$/i.test(parsed.hostname)) {
      const slug = parsed.pathname.replace(/^\//, "").replace(/\/$/, "");
      if (slug && !/^profile\.php$/i.test(slug) && !slug.includes("/")) {
        return slug;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

function normalizePrimaryActor(actor) {
  if (!actor || !actor.id) return null;
  const name = actor.name || null;
  return {
    id: actor.id,
    name,
    firstName: actor.short_name || (name ? name.split(" ")[0] : null),
    lastName: name ? name.split(" ").slice(1).join(" ") || null : null,
    vanity: actor.username || null,
    thumbSrc: actor.big_image_src?.uri || null,
    profilePicUrl: actor.big_image_src?.uri || null,
    profileUrl: actor.url || null,
    gender: actor.gender || null,
    type: actor.__typename || null,
    isFriend: Boolean(actor.is_viewer_friend),
    isBirthday: false,
    isMessengerUser: Boolean(actor.is_messenger_user),
    isMessageBlockedByViewer: Boolean(actor.is_message_blocked_by_viewer),
    workInfo: actor.work_info || null,
    messengerStatus: actor.messenger_status || null,
  };
}

function normalizeV2User(user) {
  if (!user || !user.id) return null;
  const vanity = usernameFromUrl(user.profile_url || user.url) || user.username_for_profile || null;
  const name = user.name || null;
  let gender = null;
  let friendshipStatus = null;
  let shortName = user.short_name || null;

  const primaryActions = Array.isArray(user.primaryActions) ? user.primaryActions : [];
  const friendAction = primaryActions.find((a) => a?.profile_action_type === "FRIEND");
  const profileOwner = friendAction?.client_handler?.profile_action?.profile_owner;
  if (profileOwner) {
    friendshipStatus = profileOwner.friendship_status || null;
    gender = profileOwner.gender || gender;
    shortName = profileOwner.short_name || shortName;
  }

  return {
    id: user.id,
    name,
    firstName: shortName || (name ? name.split(" ")[0] : null),
    lastName: name ? name.split(" ").slice(1).join(" ") || null : null,
    vanity,
    thumbSrc: user.profile_picture?.uri || null,
    profilePicUrl: user.profile_picture?.uri || null,
    profileUrl: user.profile_url || user.url || null,
    gender,
    type: "User",
    isFriend: friendshipStatus === "ARE_FRIENDS",
    isBirthday: false,
    isMessengerUser: null,
    isMessageBlockedByViewer: false,
    workInfo: null,
    messengerStatus: null,
  };
}

module.exports = (defaultFuncs, api, ctx) => {
  const cache = ctx.cache instanceof Map ? ctx.cache : (ctx.cache = new Map());
  const validator = ctx.validator || {
    isValidUserID: (v) => /^\d+$/.test(String(v)),
    validateIDArray: (arr, check) => Array.isArray(arr) && arr.every(check),
  };

  function pictureUrl(uid) {
    const token = ctx?.access_token || process.env.FACEBOOK_GRAPH_ACCESS_TOKEN;
    const suffix = token && token !== "NONE" ? `&access_token=${encodeURIComponent(token)}` : "";
    return `https://graph.facebook.com/${uid}/picture?width=720&height=720${suffix}`;
  }

  function fallbackUser(uid) {
    return {
      id: String(uid),
      name: "Facebook User",
      firstName: "Facebook",
      lastName: null,
      vanity: String(uid),
      profilePicUrl: pictureUrl(uid),
      thumbSrc: pictureUrl(uid),
      profileUrl: `https://www.facebook.com/${uid}`,
      gender: "no specific gender",
      type: "user",
      isFriend: false,
      isBirthday: false,
      isMessengerUser: null,
      isMessageBlockedByViewer: false,
      workInfo: null,
      messengerStatus: null,
    };
  }

  function getCached(uid) {
    const key = `user_${uid}`;
    const entry = cache.get(key);
    if (!entry) return null;
    if (entry._cachedAt && Date.now() - entry._cachedAt < CACHE_TTL_MS) {
      return entry;
    }
    return null;
  }

  function setCached(uid, data) {
    if (!data || data.name === "Facebook User") return;
    cache.set(`user_${uid}`, { ...data, _cachedAt: Date.now() });
  }

  async function fetchPrimaryBatch(ids) {
    if (!ids.length) return {};
    try {
      const form = {
        queries: JSON.stringify({
          o0: { doc_id: utils.protocolPatcher.resolveDocId("MessengerParticipantsQuery", DOC_PRIMARY), query_params: { ids } },
        }),
        batch_name: BATCH_PRIMARY,
      };
      const resData = await defaultFuncs
        .post("https://www.facebook.com/api/graphqlbatch/", ctx.jar, form)
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      if (!Array.isArray(resData) || !resData.length) return {};
      const first = resData[0];
      if (!first?.o0 || first.o0.errors?.length) return {};
      const actors = first.o0.data?.messaging_actors;
      if (!Array.isArray(actors)) return {};
      const result = {};
      for (const actor of actors) {
        const norm = normalizePrimaryActor(actor);
        if (norm?.id) {
          norm.profilePicUrl = norm.profilePicUrl || pictureUrl(norm.id);
          result[String(norm.id)] = norm;
        }
      }
      return result;
    } catch (err) {
      utils.error("getUserInfo (primary batch):", err.message || err);
      return {};
    }
  }

  async function fetchHovercardV2(uid) {
    try {
      const variables = {
        actionBarRenderLocation: "WWW_COMET_HOVERCARD",
        context: "DEFAULT",
        entityID: String(uid),
        scale: 1,
        __relay_internal__pv__WorkCometIsEmployeeGKProviderrelayprovider: false,
      };
      const form = {
        av: String(ctx?.userID || ""),
        fb_api_caller_class: CALLER_V2,
        fb_api_req_friendly_name: FRIENDLY_V2,
        server_timestamps: true,
        doc_id: utils.protocolPatcher.resolveDocId(FRIENDLY_V2, DOC_V2),
        variables: JSON.stringify(variables),
      };
      const raw = await defaultFuncs
        .post("https://www.facebook.com/api/graphql/", ctx.jar, form)
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      const parsed = toJSONMaybe(raw);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const userNode = first?.data?.node?.comet_hovercard_renderer?.user || null;
      const norm = normalizeV2User(userNode);
      if (!norm?.id) return {};
      norm.profilePicUrl = norm.profilePicUrl || pictureUrl(norm.id);
      return { [String(norm.id)]: norm };
    } catch (err) {
      utils.warn(`getUserInfo (hovercard ${uid}): ${err.message || err}`);
      return {};
    }
  }

  async function fetchLegacyUserInfo(ids) {
    if (!ids.length) return {};
    try {
      const form = {};
      ids.forEach((id, i) => {
        form[`ids[${i}]`] = id;
      });
      const resData = await defaultFuncs
        .post("https://www.facebook.com/chat/user_info/", ctx.jar, form)
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      const profiles = resData?.payload?.profiles;
      if (!profiles || typeof profiles !== "object") return {};
      const result = {};
      for (const uid of Object.keys(profiles)) {
        const p = profiles[uid];
        const parts = p.name ? String(p.name).split(" ") : [];
        result[uid] = {
          id: uid,
          name: p.name || "Facebook User",
          firstName: p.firstName || parts[0] || "Facebook",
          lastName: parts.length > 1 ? parts[parts.length - 1] : null,
          vanity: p.vanity || uid,
          profilePicUrl: pictureUrl(uid),
          thumbSrc: pictureUrl(uid),
          profileUrl: p.uri || `https://www.facebook.com/${uid}`,
          gender: p.gender === 1 ? "male" : p.gender === 2 ? "female" : "no specific gender",
          type: p.type || "user",
          isFriend: Boolean(p.is_friend),
          isBirthday: Boolean(p.is_birthday),
          searchTokens: p.searchTokens,
          alternateName: p.alternateName,
          isMessengerUser: null,
          isMessageBlockedByViewer: false,
          workInfo: null,
          messengerStatus: null,
        };
      }
      return result;
    } catch (err) {
      utils.warn("getUserInfo (legacy):", err.message || err);
      return {};
    }
  }

  function pickBestImage(node, best = { url: null, area: -1 }) {
    if (!node || typeof node !== "object") return best;
    if (typeof node.uri === "string" && /^https?:\/\//i.test(node.uri) && node.uri.includes("fbcdn.net") && !node.uri.includes("static.xx.fbcdn.net")) {
      const area = (Number(node.width) || 0) * (Number(node.height) || 0);
      if (area > best.area) best = { url: node.uri, area };
    }
    for (const k of ["viewer_image", "image", "photo_image", "preferred_thumbnail", "photo", "high_res_image"]) {
      if (node[k]) best = pickBestImage(node[k], best);
    }
    return best;
  }

  async function fetchHdMedia(uid) {
    let profilePicUrl = null;
    let coverPhotoUrl = null;

    if (typeof api.getAvatarUser === "function") {
      try {
        const av = await api.getAvatarUser(uid, [2048, 2048]);
        profilePicUrl = av?.[String(uid)] || null;
      } catch {}
    }

    try {
      const page = await utils.get(`https://www.facebook.com/profile.php?id=${uid}`, ctx.jar, {}, ctx.globalOptions, ctx, {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
      });
      const html = page?.body?.toString() || "";
      let cover = { url: null, area: -1 };
      let avatar = { url: null, area: -1 };
      const walk = (v) => {
        if (!v || typeof v !== "object") return;
        if (Array.isArray(v)) return v.forEach(walk);
        if (v.cover_photo) cover = pickBestImage(v.cover_photo, cover);
        if (v.cover_photo_photo) cover = pickBestImage(v.cover_photo_photo, cover);
        if (!profilePicUrl && (v.profilePicLarge || v.profile_picture_for_sticky_bar)) {
          avatar = pickBestImage(v.profilePicLarge || v.profile_picture_for_sticky_bar, avatar);
        }
        for (const x of Object.values(v)) walk(x);
      };
      for (const m of html.matchAll(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/gi)) {
        try { walk(JSON.parse(m[1])); } catch {}
      }
      coverPhotoUrl = cover.url;
      if (!profilePicUrl && avatar.url) profilePicUrl = avatar.url;
    } catch {}

    if (!coverPhotoUrl && ctx?.access_token && ctx.access_token !== "NONE") {
      try {
        const res = await utils.get(`https://graph.facebook.com/${uid}?fields=cover&access_token=${encodeURIComponent(ctx.access_token)}`, ctx.jar, {}, ctx.globalOptions, ctx);
        coverPhotoUrl = toJSONMaybe(res?.body)?.cover?.source || null;
      } catch {}
    }

    return { profilePicUrl, coverPhotoUrl };
  }

  return function getUserInfo(id, useCache, callback) {
    let resolveFunc = () => {};
    let rejectFunc = () => {};
    const returnPromise = new Promise((resolve, reject) => {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    let includeCover = false;
    if (useCache && typeof useCache === "object") {
      includeCover = Boolean(useCache.cover);
      useCache = useCache.useCache !== undefined ? useCache.useCache : true;
    } else if (typeof useCache === "function") {
      callback = useCache;
      useCache = true;
    }
    if (useCache === undefined) useCache = true;
    if (!callback) {
      callback = (err, data) => (err ? rejectFunc(err) : resolveFunc(data));
    }

    const isArray = Array.isArray(id);
    const ids = (isArray ? id : [id]).map(String);

    if (!validator.validateIDArray(ids, validator.isValidUserID.bind(validator))) {
      callback(new Error("Invalid user ID(s)"));
      return returnPromise;
    }

    (async () => {
      try {
        const result = {};
        const missing = [];

        for (const uid of ids) {
          const hit = useCache ? getCached(uid) : null;
          if (hit) result[uid] = hit;
          else missing.push(uid);
        }

        if (missing.length > 0) {
          const primary = await fetchPrimaryBatch(missing);
          const stillMissing = [];
          for (const uid of missing) {
            if (primary[uid]) {
              result[uid] = primary[uid];
              setCached(uid, primary[uid]);
            } else {
              stillMissing.push(uid);
            }
          }

          if (stillMissing.length > 0) {
            const legacy = await fetchLegacyUserInfo(stillMissing);
            const hoverMissing = [];
            for (const uid of stillMissing) {
              if (legacy[uid]) {
                result[uid] = legacy[uid];
                setCached(uid, legacy[uid]);
              } else {
                hoverMissing.push(uid);
              }
            }

            // Cap concurrent hovercard lookups to avoid request bursts.
            for (const uid of hoverMissing.slice(0, 5)) {
              const v2 = await fetchHovercardV2(uid);
              if (v2[uid]) {
                result[uid] = v2[uid];
                setCached(uid, v2[uid]);
              }
            }
          }
        }

        for (const uid of ids) {
          if (!result[uid]) result[uid] = fallbackUser(uid);
        }

        if (includeCover) {
          await Promise.all(ids.map(async (uid) => {
            const media = await fetchHdMedia(uid);
            result[uid] = {
              ...result[uid],
              profilePicUrl: media.profilePicUrl || result[uid].profilePicUrl,
              coverPhotoUrl: media.coverPhotoUrl || result[uid].coverPhotoUrl || null,
            };
          }));
        }

        callback(null, result);
      } catch (err) {
        utils.error("getUserInfo:", err.message || err);
        const fallback = {};
        for (const uid of ids) fallback[uid] = fallbackUser(uid);
        callback(null, fallback);
      }
    })();

    return returnPromise;
  };
};
