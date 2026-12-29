"use strict";
// Made by @Azadx69x

const utils = require("../utils");

module.exports = function (defaultFuncs, api, ctx) {
  return function setPostReaction(postID, type, callback) {
    if (typeof type === "function") {
      callback = type;
      type = "like";
    }

    const promise = (async () => {
      const userID = ctx.i_userID || ctx.userID;
      if (!userID) throw new Error("Facebook session user ID is missing");

      const context = utils.getFacebookPostContext(postID, userID);
      const reaction = utils.normalizeFacebookReactionID(type);
      const isGroup = Boolean(context.groupID);
      const postNumber = context.postID || context.id;
      // Reactions use the numeric feedback target for ordinary posts.  A
      // Page/permalink URL also contains an owner ID, but that owner is not
      // part of the reaction feedback ID.  Only group posts use the
      // groupID_postID compound form; pfbid targets remain opaque.
      const feedbackTarget = isGroup && /^\d+$/.test(postNumber)
        ? `${context.groupID}_${postNumber}`
        : context.id;
      const attribution = isGroup
        ? `CometGroupDiscussionRoot.react,comet.group,via_cold_start,${Date.now()},${Math.floor(Math.random() * 900000) + 100000},${context.groupID},,,`
        : `CometSinglePostDialogRoot.react,comet.post.single_dialog,via_cold_start,${Date.now()},${Math.floor(Math.random() * 900000) + 100000},,,`;

      const input = {
        attribution_id_v2: attribution,
        feedback_id: utils.encodeFacebookFeedbackID(feedbackTarget),
        feedback_reaction_id: reaction,
        feedback_source: "OBJECT",
        feedback_referrer: isGroup
          ? `/groups/${context.groupID}/posts/${postNumber}`
          : "/profile.php",
        is_tracking_encrypted: false,
        tracking: [],
        session_id: utils.getGUID(),
        actor_id: userID,
        client_mutation_id: String(Date.now()),
      };

      const response = await defaultFuncs
        .post("https://www.facebook.com/api/graphql/", ctx.jar, {
          av: userID,
          __user: ctx.userID || userID,
          __a: 1,
          __comet_req: "15",
          fb_api_caller_class: "RelayModern",
          fb_api_req_friendly_name: "CometUFIFeedbackReactMutation",
          variables: JSON.stringify({
            input,
            scale: 1,
            canUseNicknameOnComet: false,
            useDefaultActor: false,
            __relay_internal__pv__CometUFIReactionsEnableShortNamerelayprovider: false,
          }),
          server_timestamps: true,
          doc_id: utils.protocolPatcher.resolveDocId(
            "CometUFIFeedbackReactMutation",
            "29394295053516066"
          ),
        })
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      return utils.formatFacebookReactionData(response);
    })().catch((error) => {
      throw utils.facebookToError(error);
    });

    return utils.withFacebookCallback(promise, callback);
  };
};
