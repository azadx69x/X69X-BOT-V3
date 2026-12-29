// Made by @azadx69x
"use strict";
const log = require("npmlog");
const utils = require("../utils");
const storage = require("../storage");

class CustomError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code || "REFRESH_ERROR";
    this.name = "CustomError";
  }
}

module.exports = function (defaultFuncs, api, ctx) {
  function extractDtsg(html) {
    const text = typeof html === "string" ? html : "";
    const patterns = [
      /"DTSGInitialData",\[\],\{"token":"([^"]+)"/,
      /\["DTSGInitialData",\[\],\{"token":"([^"]+)"/,
      /\["DTSGInitData",\[\],\{"token":"([^"]+)"/,
      /"dtsg":\{"token":"([^"]+)"/,
      /name="fb_dtsg" value="([^"]+)"/,
      /"fb_dtsg":"([^"]+)"/,
      /DTSGInitialData\.token\s*=\s*"([^"]+)"/,
    ];
    for (const p of patterns) {
      const m = text.match(p);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  function extractLsd(html) {
    const text = typeof html === "string" ? html : "";
    const patterns = [
      /\["LSD",\[\],\{"token":"([^"]+)"\}/,
      /"lsd"\s*:\s*"([^"]+)"/,
      /name=["']lsd["'][^>]*value=["']([^"']+)/i,
    ];
    for (const p of patterns) {
      const m = text.match(p);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  function generateJazoest(fbDtsg) {
    return utils.generateJazoest(fbDtsg);
  }

  function persistDtsg(fb_dtsg, jazoest, lsd) {
    try {
      if (!ctx?.userID || !fb_dtsg) return;
      const all = storage.readJson("fb_dtsg_data.json", {});
      all[ctx.userID] = {
        fb_dtsg,
        jazoest,
        ...(lsd ? { lsd } : all[ctx.userID]?.lsd ? { lsd: all[ctx.userID].lsd } : {}),
        updatedAt: new Date().toISOString(),
      };
      storage.writeJson("fb_dtsg_data.json", all);
    } catch (_) {
      /* non-fatal */
    }
  }

  async function fetchFreshDtsg() {
    const urls = [
      { link: "https://www.facebook.com/home.php", src: "homepage" },
      { link: "https://www.facebook.com/settings", src: "settings" },
      { link: "https://www.facebook.com/messages/t", src: "messenger" },
    ];

    // Always use utils.get with the account's pinned fingerprint and gzip/deflate
    // (never advertise br/zstd or switch to a mobile FB_IAB User-Agent mid-session).
    for (const item of urls) {
      if (ctx._checkpointBlocked || ctx.loggedIn === false) {
        throw new CustomError("Account is paused due to checkpoint/restriction", "CHECKPOINT");
      }
      try {
        if (utils.antiSuspension?.awaitSlot) {
          await utils.antiSuspension.awaitSlot(ctx);
        }
        const res = await utils
          .get(item.link, ctx.jar, null, ctx.globalOptions, ctx, { noRef: false })
          .then(utils.saveCookies(ctx.jar));
        const finalUrl = res?.request?.uri?.href || res?.request?.href || "";
        const bodyText = typeof res?.body === "string" ? res.body : "";
        if (/\/login(?:\.php|\/|\?|$)/i.test(finalUrl)) {
          throw new CustomError("Session redirected to login page while refreshing fb_dtsg", "SESSION_EXPIRED");
        }
        if (
          /\/checkpoint(?:\/|\?|$)/i.test(finalUrl) ||
          /you can'?t create multiple sessions|we added a restriction to your account/i.test(bodyText)
        ) {
          ctx._checkpointBlocked = true;
          throw new CustomError("Account hit checkpoint or session restriction while refreshing fb_dtsg", "CHECKPOINT");
        }
        const dtsg = extractDtsg(bodyText || res);
        const lsd = extractLsd(bodyText || res);
        if (dtsg) {
          log.verbose("refreshFb_dtsg", `Found fb_dtsg from ${item.src}`);
          return { fb_dtsg: dtsg, lsd, source: item.src };
        }
      } catch (err) {
        if (err && (err.code === "SESSION_EXPIRED" || err.code === "CHECKPOINT")) {
          throw err;
        }
        log.verbose("refreshFb_dtsg", `Failed to fetch from ${item.src}: ${err.message}`);
      }
    }
    throw new Error("Could not extract fb_dtsg from any page. Session might be expired.");
  }

  return function refreshFb_dtsg(obj, callback) {
    if (typeof obj === "function") {
      callback = obj;
      obj = {};
    }
    if (!obj) obj = {};

    if (typeof obj !== "object" || Array.isArray(obj)) {
      const err = new CustomError(
        "The first parameter must be an object or a callback function",
        "INVALID_PARAM"
      );
      if (callback) callback(err);
      throw err;
    }

    let resolveFunc, rejectFunc;
    const returnPromise = new Promise((resolve, reject) => {
      resolveFunc = resolve;
      rejectFunc = reject;
    });
    if (!callback) callback = (err, data) => (err ? rejectFunc(err) : resolveFunc(data));

    let called = false;
    const safeCallback = (err, data) => {
      if (called) return;
      called = true;
      callback(err, data);
    };

    (async () => {
      try {
        // Only accept a manually provided fb_dtsg when it isn't stale (> 12h old).
        const isStaleManual =
          obj.updatedAt && Date.now() - new Date(obj.updatedAt).getTime() >= 43200000;
        if (obj.fb_dtsg && obj.manual === true && !isStaleManual) {
          log.info("refreshFb_dtsg", "Using manually provided fb_dtsg");
          ctx.fb_dtsg = obj.fb_dtsg;
          ctx.jazoest = obj.jazoest || generateJazoest(ctx.fb_dtsg);
          ctx.ttstamp = ctx.jazoest;
          persistDtsg(ctx.fb_dtsg, ctx.jazoest);
          return safeCallback(null, {
            success: true,
            refreshed: ["fb_dtsg", "jazoest"],
            fb_dtsg_preview: ctx.fb_dtsg.substring(0, 10) + "...",
            source: "manual",
            timestamp: new Date().toISOString(),
          });
        }

        log.info("refreshFb_dtsg", "Auto-fetching fresh fb_dtsg...");
        const freshData = await fetchFreshDtsg();
        if (!freshData.fb_dtsg) {
          throw new CustomError("Failed to extract fb_dtsg from Facebook pages", "EXTRACTION_FAILED");
        }

        const oldDtsg = ctx.fb_dtsg;
        const newDtsg = freshData.fb_dtsg;
        ctx.fb_dtsg = newDtsg;
        ctx.jazoest = generateJazoest(newDtsg);
        ctx.ttstamp = ctx.jazoest;
        if (freshData.lsd) {
          ctx.lsd = freshData.lsd;
        }

        if (ctx.globalOptions) {
          ctx.globalOptions.fb_dtsg = newDtsg;
          ctx.globalOptions.jazoest = ctx.jazoest;
        }

        persistDtsg(newDtsg, ctx.jazoest, ctx.lsd);

        const changed = oldDtsg !== newDtsg;
        log.info(
          "refreshFb_dtsg",
          `Token refreshed successfully (changed: ${changed}, source: ${freshData.source})`
        );

        safeCallback(null, {
          success: true,
          refreshed: ["fb_dtsg", "jazoest"],
          changed,
          source: freshData.source,
          timestamp: new Date().toISOString(),
          fb_dtsg_preview: newDtsg.substring(0, 10) + "...",
        });
      } catch (err) {
        log.error("refreshFb_dtsg", "Refresh failed:", err.message);
        safeCallback(
          new CustomError(`Failed to refresh fb_dtsg: ${err.message}`, err.code || "REFRESH_FAILED")
        );
      }
    })();

    return returnPromise;
  };
};
