"use strict";

const utils = require("../utils");
// Made by @azadx69x

module.exports = (defaultFuncs, api, ctx) => {
  return async (callback) => {
    let resolveFunc = () => {};
    let rejectFunc = () => {};
    const returnPromise = new Promise((resolve, reject) => {
      resolveFunc = resolve;
      rejectFunc = reject;
    });
    if (!callback) {
      callback = (err, data) => {
        if (err) return rejectFunc(err);
        resolveFunc(data);
      };
    }
    utils.log("Fetching account info...");
    api.httpGet(
      `https://www.facebook.com/profile.php?id=${ctx.userID}`,
      null,
      { noRef: false },
      (err, data) => {
        if (err) return callback(err);
        try {
          const text = typeof data === "string" ? data : String(data || "");
          const profileMatch = text.match(/"CurrentUserInitialData",\[\],\{(.*?)\},(.*?)\]/);
          if (profileMatch && profileMatch[1]) {
            const accountJson = JSON.parse(`{${profileMatch[1]}}`);
            accountJson.name = accountJson.NAME;
            accountJson.uid = accountJson.USER_ID;
            delete accountJson.NAME;
            delete accountJson.USER_ID;
            return callback(null, { ...accountJson });
          }
          return callback(null, {
            error: "Could not parse CurrentUserInitialData from profile page.",
          });
        } catch (parseErr) {
          return callback(null, {
            error: `Failed to parse account info: ${parseErr.message}`,
          });
        }
      },
      true
    );
    return returnPromise;
  };
};
