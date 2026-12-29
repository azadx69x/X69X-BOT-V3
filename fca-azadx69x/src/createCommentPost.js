// Made by @azadx69x
"use strict";

const utils = require("../utils.js");

module.exports = function (defaultFuncs, api, ctx) {
  async function uploadAttachments(attachments) {
    const uploads = [];
    for (const item of attachments) {
      if (!utils.isReadableStream(item)) {
        throw new Error(`Attachment should be a readable stream, not ${utils.getType(item)}`);
      }
      const response = await defaultFuncs
        .postFormData("https://www.facebook.com/ajax/ufi/upload/", ctx.jar, {
          profile_id: ctx.i_userID || ctx.userID,
          source: 19,
          target_id: ctx.i_userID || ctx.userID,
          file: item,
        })
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      if (!response || response.error || response.errors || !response.payload?.fbid) {
        throw utils.facebookToError(response || new Error("Attachment upload failed"));
      }
      uploads.push({ media: { id: response.payload.fbid } });
    }
    return uploads;
  }

  function normalizeMessage(msg) {
    if (typeof msg === "string") {
      return { body: msg, attachments: [], mentions: [], sticker: null, url: null };
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      throw new Error("Message must be a string or object");
    }
    const body = msg.body == null
      ? ""
      : typeof msg.body === "object"
        ? JSON.stringify(msg.body)
        : String(msg.body);
    const rawAttachments = msg.attachments ?? msg.attachment ?? [];
    const rawMentions = msg.mentions ?? [];
    return {
      body,
      attachments: Array.isArray(rawAttachments) ? rawAttachments : [rawAttachments],
      mentions: Array.isArray(rawMentions) ? rawMentions : [rawMentions],
      sticker: msg.sticker == null || msg.sticker === "" ? null : msg.sticker,
      url: typeof msg.url === "string" && msg.url ? msg.url : null,
    };
  }

  function addMentions(message, form) {
    for (const item of message.mentions) {
      if (!item || typeof item.tag !== "string" || !item.id) {
        throw new Error("Each mention must contain a tag and id");
      }
      const offset = message.body.indexOf(item.tag, item.fromIndex || 0);
      if (offset < 0) throw new Error(`Mention tag not found in message: ${item.tag}`);
      form.input.message.ranges.push({
        entity: { id: item.id },
        length: item.tag.length,
        offset,
      });
    }
  }

  return function createCommentPost(msg, postID, callback, replyCommentID) {
    // Support (msg, postID, callback, replyID) and
    // (msg, postID, replyID, callback), plus promise-only calls.
    if (typeof callback === "string") {
      const replyID = callback;
      if (typeof replyCommentID === "function") {
        callback = replyCommentID;
        replyCommentID = replyID;
      } else {
        replyCommentID = replyID;
        callback = null;
      }
    } else if (typeof replyCommentID === "function") {
      callback = replyCommentID;
      replyCommentID = null;
    }

    const promise = (async () => {
      const userID = ctx.i_userID || ctx.userID;
      if (!userID) throw new Error("Facebook session user ID is missing");
      const sessionUserID = ctx.userID || userID;

      const context = utils.getFacebookPostContext(postID, userID);
      const message = normalizeMessage(msg);
      // Current Facebook comment mutations require the post's pfbid feedback
      // ID. Numeric feedback:<postID> IDs now produce field_exception.
      const feedbackID = await utils.resolveFacebookPostFeedbackID(postID, defaultFuncs, ctx);
      const uploaded = await uploadAttachments(message.attachments);
      if (message.url) {
        uploaded.push({ link: { external: { url: message.url } } });
      }
      if (message.sticker) {
        uploaded.push({ media: { id: message.sticker } });
      }

      const groupID = context.groupID;
      const postNumber = context.postID || context.id;
      const postUrl = groupID
        ? `https://www.facebook.com/groups/${groupID}/permalink/${postNumber}/`
        : `https://www.facebook.com/${postNumber}`;
      const attribution = groupID
        ? `CometGroupDiscussionRoot.react,comet.group,unexpected,${Date.now()},${Math.floor(Math.random() * 900000) + 100000},${groupID},,,`
        : `CometSinglePostDialogRoot.react,comet.post.single_dialog,unexpected,${Date.now()},${Math.floor(Math.random() * 900000) + 100000},,,`;
      const replyParent = replyCommentID
        ? /^\d+$/.test(replyCommentID) && /^\d+$/.test(postNumber)
          ? Buffer.from(`comment:${postNumber}_${replyCommentID}`).toString("base64")
          : String(replyCommentID)
        : null;

      const form = {
        feedLocation: groupID ? "GROUP" : "POST_PERMALINK_DIALOG",
        feedbackSource: groupID ? 0 : 2,
        groupID: groupID || null,
        input: {
          client_mutation_id: String(Date.now()),
          actor_id: userID,
          attachments: uploaded.length ? uploaded : null,
          feedback_id: feedbackID,
          formatting_style: null,
          is_inline_vote_enabled_for_qna: false,
          is_self_disclosed_as_ai_generated: false,
          message: { ranges: [], text: message.body },
          reply_comment_parent_fbid: replyParent,
          reply_target_clicked: Boolean(replyCommentID),
          attribution_id_v2: attribution,
          vod_video_timestamp: null,
          is_tracking_encrypted: false,
          tracking: [],
          feedback_source: groupID ? "OBJECT" : "PROFILE",
          idempotence_token: `client:${utils.getGUID()}`,
          session_id: utils.getGUID(),
          downstream_share_session_id: utils.getGUID(),
          downstream_share_session_origin_uri: postUrl,
          downstream_share_session_start_time: String(Date.now()),
        },
        inviteShortLinkKey: null,
        renderLocation: null,
        scale: 1,
        useDefaultActor: false,
        focusCommentID: null,
        translationType: "ORIGINAL",
        canUseNicknameOnComet: false,
        __relay_internal__pv__groups_comet_use_glvrelayprovider: false,
        __relay_internal__pv__CometUFICommentActionLinksRewriteEnabledrelayprovider: false,
        __relay_internal__pv__IsWorkUserrelayprovider: false,
        __relay_internal__pv__CometUFICommentAvatarStickerAnimatedImagerelayprovider: false,
        __relay_internal__pv__CometUFICommentActionLinkStableIDsrelayprovider: false,
        __relay_internal__pv__ShowWorkplaceAgentAttributionrelayprovider: false,
        __relay_internal__pv__CometUFICommentAutoTranslationTyperelayprovider: "ORIGINAL",
      };
      addMentions(message, form);

      const response = await defaultFuncs
        .post("https://www.facebook.com/api/graphql/", ctx.jar, {
          av: userID,
          __user: sessionUserID,
          __a: 1,
          __comet_req: "15",
          fb_api_caller_class: "RelayModern",
          fb_api_req_friendly_name: "useCometUFICreateCommentMutation",
          variables: JSON.stringify(form),
          server_timestamps: true,
          doc_id: utils.protocolPatcher.resolveDocId(
            "useCometUFICreateCommentMutation",
            "41427720646818810"
          ),
        })
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));
      return utils.formatFacebookCommentData(response);
    })().catch((error) => {
      throw utils.facebookToError(error);
    });

    return utils.withFacebookCallback(promise, callback);
  };
};
