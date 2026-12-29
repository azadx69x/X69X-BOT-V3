// Made by @azadx69x
"use strict";

module.exports = function(defaultFuncs, api, ctx) {
  return function getCurrentUserID() {
    return ctx.userID;
  };
};
