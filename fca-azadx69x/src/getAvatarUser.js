// Made by @azadx69x
"use strict";

const utils = require("../utils");

function toHighQualityUrl(url, size = [2048, 2048]) {
  if (!url || typeof url !== "string") return null;
  const [width, height] = size;

  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes("facebook.com") || parsed.hostname.includes("fbcdn.net")) {
      parsed.searchParams.set("width", String(width || 2048));
      parsed.searchParams.set("height", String(height || 2048));
      parsed.pathname = parsed.pathname.replace(/\/p\d+x\d+(?=\/|$)/i, `/p${width || 2048}x${height || 2048}`);
    }
    return parsed.toString();
  } catch {
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}width=${width || 2048}&height=${height || 2048}`;
  }
}

// Resolve avatar CDN URLs using the authenticated Messenger session, pinned
// fingerprint, and defaultFuncs wrapper so requests never bypass session safety.
module.exports = function (defaultFuncs, api, ctx) {
  return function getAvatarUser(userIDs, size = [2048, 2048], callback) {
    const ids = (Array.isArray(userIDs) ? userIDs : [userIDs]).filter((id) => id != null);
    let resolveFunc;
    let rejectFunc;
    const promise = typeof callback === "function"
      ? null
      : new Promise((resolve, reject) => {
        resolveFunc = resolve;
        rejectFunc = reject;
      });

    const resolver = (err, result) => {
      if (typeof callback === "function") callback(err, result);
      if (!promise) return;
      if (err) rejectFunc(err);
      else resolveFunc(result);
    };

    (async () => {
      try {
        const result = {};
        const reqWidth = Number(Array.isArray(size) ? size[0] : size) || 500;
        const reqHeight = Number(Array.isArray(size) ? size[1] : size) || 500;

        for (const id of ids) {
          try {
            const form = {
              fb_api_caller_class: "RelayModern",
              fb_api_req_friendly_name: "ProfilePictureQuery",
              doc_id: "5341536295888250",
              variables: JSON.stringify({
                height: reqHeight,
                scale: 2,
                userID: String(id),
                width: reqWidth,
              }),
              server_timestamps: true,
            };
            const resData = await defaultFuncs
              .post("https://www.facebook.com/api/graphql/", ctx.jar, form)
              .then(utils.saveCookies(ctx.jar))
              .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
            const directURL = resData?.data?.profile?.profile_picture?.uri;
            if (directURL) result[String(id)] = directURL;
          } catch (_) {
            // Fall through to getUserInfo below for any missing IDs.
          }
        }

        const missingIDs = ids.filter((id) => !result[String(id)]);
        if (missingIDs.length && typeof api.getUserInfo === "function") {
          const info = await api.getUserInfo(missingIDs.length === 1 ? missingIDs[0] : missingIDs);
          for (const id of missingIDs) {
            const profile = info?.[String(id)];
            const url = toHighQualityUrl(profile?.profilePicUrl || profile?.thumbSrc, size);
            if (url) result[String(id)] = url;
          }
        }
        resolver(null, result);
      } catch (err) {
        resolver(err);
      }
    })();

    return promise;
  };
};
