// Made by @azadx69x
"use strict";

const utils = require("../utils");

module.exports = function (defaultFuncs, api, ctx) {
  return function metaTheme(prompt, options, callback) {
    let resolveFunc = () => {};
    let rejectFunc = () => {};
    const returnPromise = new Promise((resolve, reject) => {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    if (typeof options === "function") {
      callback = options;
      options = {};
    }
    options = options || {};

    const done = (err, data) => {
      if (typeof callback === "function") {
        callback(err, data);
        return resolveFunc(undefined);
      }
      if (err) rejectFunc(err);
      else resolveFunc(data);
    };

    const text = String(prompt || "").trim();
    if (!text) return done(new Error("Prompt is required"));

    const input = {
      client_mutation_id: String(Math.floor(Math.random() * 10)),
      actor_id: ctx.userID,
      bypass_cache: true,
      caller: "MESSENGER",
      num_themes: Math.min(Number(options.numThemes) || 1, 5),
      prompt: text,
    };
    if (options.imageUrl) input.image_url = options.imageUrl;

    const form = {
      av: ctx.userID,
      fb_api_caller_class: "RelayModern",
      fb_api_req_friendly_name: "useGenerateAIThemeMutation",
      doc_id: utils.protocolPatcher?.resolveDocId
        ? utils.protocolPatcher.resolveDocId("useGenerateAIThemeMutation", "23873748445608673")
        : "23873748445608673",
      variables: JSON.stringify({ input }),
      server_timestamps: true,
    };

    defaultFuncs
      .post("https://www.facebook.com/api/graphql/", ctx.jar, form)
      .then(utils.parseAndCheckLogin(ctx, defaultFuncs))
      .then((resData) => {
        if (Array.isArray(resData?.errors) && resData.errors.length) {
          const e = resData.errors[0];
          throw new Error(e?.message || e?.description || JSON.stringify(e));
        }

        const themeData = resData?.data?.xfb_generate_ai_themes_from_prompt;
        if (!themeData?.success || !Array.isArray(themeData.themes) || !themeData.themes.length) {
          throw new Error("No AI theme generated for this prompt");
        }

        const themes = themeData.themes.map((t, i) => ({
          themeId: t.id,
          name: t.accessibility_label || text,
          description: t.description || null,
          index: i + 1,
          backgroundImage: t.background_asset?.image?.uri || null,
          iconImage: t.icon_asset?.image?.uri || null,
        }));

        return done(null, { success: true, count: themes.length, themes, ...themes[0] });
      })
      .catch((err) => {
        utils.error("metaTheme", err);
        return done(err);
      });

    return returnPromise;
  };
};
