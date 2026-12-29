"use strict";

const utils = require("../utils");
// Made by @azadx69x

module.exports = function (defaultFuncs, api, ctx) {
  return function markAsRead(seen_timestamp, callback) {
    if (
      utils.getType(seen_timestamp) == "Function" ||
      utils.getType(seen_timestamp) == "AsyncFunction"
    ) {
      callback = seen_timestamp;
      seen_timestamp = Date.now();
    }

    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    if (!callback) {
      callback = function (err, friendList) {
        if (err) {
          return rejectFunc(err);
        }
        resolveFunc(friendList);
      };
    }

    const form = {
      seen_timestamp: seen_timestamp,
    };

    defaultFuncs
      .post(
        "https://www.facebook.com/ajax/mercury/mark_seen.php",
        ctx.jar,
        form,
      )
      .then(utils.saveCookies(ctx.jar))
      .then(utils.parseAndCheckLogin(ctx, defaultFuncs))
      .then(function (resData) {
        if (resData.error) {
          throw resData;
        }

        return callback();
      })
      .catch(function (err) {
        utils.error("markAsSeen", err);
        // Only mark logged out on a confirmed fatal auth error code (1357001 / 1357053),
        // not a transient "Not logged in." response from a secondary endpoint.
        const code = err ? Number(err.errorCode || err.error) : 0;
        if (code === 1357001 || code === 1357053) {
          ctx.loggedIn = false;
        }
        return callback(err);
      });

    return returnPromise;
  };
};
