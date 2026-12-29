// Made by @azadx69x
"use strict";

const session = require("../session");
const utils = require("../utils");

module.exports = function (defaultFuncs, api, ctx) {
  return function logout(callback) {
    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    const finish = (err, result) => {
      if (typeof callback === "function") {
        callback(err, result);
      }
      if (err) rejectFunc(err);
      else resolveFunc(result);
    };

    if (ctx && typeof ctx._stopLifecycle === "function") {
      try {
        ctx._stopLifecycle();
      } catch (_) {}
    }

    session
      .logout(ctx?.jar, ctx, ctx?.globalOptions || {})
      .then((res) => {
        if (api) api.__loggedOut = true;
        utils.log("logout", "Logged out successfully.");
        finish(null, res);
      })
      .catch((err) => {
        utils.error("logout", err);
        finish(err);
      });

    return returnPromise;
  };
};
