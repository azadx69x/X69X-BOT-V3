// Made by @azadx69x
"use strict";

const utils = require('../utils');

function formatEventReminders(reminder) {
  return {
    reminderID: reminder.id,
    eventCreatorID: reminder.lightweight_event_creator.id,
    time: reminder.time,
    eventType: reminder.lightweight_event_type.toLowerCase(),
    locationName: reminder.location_name,
    locationCoordinates: reminder.location_coordinates,
    locationPage: reminder.location_page,
    eventStatus: reminder.lightweight_event_status.toLowerCase(),
    note: reminder.note,
    repeatMode: reminder.repeat_mode.toLowerCase(),
    eventTitle: reminder.event_title,
    triggerMessage: reminder.trigger_message,
    secondsToNotifyBefore: reminder.seconds_to_notify_before,
    allowsRsvp: reminder.allows_rsvp,
    relatedEvent: reminder.related_event,
    members: reminder.event_reminder_members.edges.map(function (member) {
      return {
        memberID: member.node.id,
        state: member.guest_list_state.toLowerCase(),
      };
    }),
  };
}

function formatThreadGraphQLResponse(messageThread) {
  if (!messageThread || !messageThread.thread_key) return null;

  const threadID = messageThread.thread_key.thread_fbid
    ? messageThread.thread_key.thread_fbid
    : messageThread.thread_key.other_user_id;

  const lastM = messageThread.last_message;
  const snippetID =
    lastM?.nodes?.[0]?.message_sender?.messaging_actor?.id || null;
  const snippetText = lastM?.nodes?.[0]?.snippet || null;
  const lastR = messageThread.last_read_receipt;
  const lastReadTimestamp = lastR?.nodes?.[0]?.timestamp_precise || null;

  // Guard: all_participants or edges can be absent on restricted/deleted threads
  const edges = (messageThread.all_participants && Array.isArray(messageThread.all_participants.edges))
    ? messageThread.all_participants.edges
    : [];

  return {
    threadID: threadID,
    threadName: messageThread.name,
    participantIDs: edges.map(
      (d) => d.node.messaging_actor.id,
    ),
    userInfo: edges.map((d) => {
      const p = d.node.messaging_actor;
      return {
        id: p.id,
        name: p.name,
        firstName: p.short_name,
        vanity: p.username,
        url: p.url,
        thumbSrc: p.big_image_src?.uri || p.big_image_src?.url
          || p.profile_picture?.uri || p.profile_picture?.url
          || p.profile_picture_url || null,
        profileUrl: p.url || null,
        gender: p.gender,
        type: p.__typename,
        isFriend: p.is_viewer_friend,
        isBirthday: !!p.is_birthday,
        isEmployee: p.is_employee,
        isMessengerUser: p.is_messenger_user,
        isVerified: p.is_verified,
        isMessageBlockedByViewer: p.is_message_blocked_by_viewer,
        isViewerCoworker: p.is_viewer_coworker,
        acceptsMessengerUserFeedback: p.accepts_messenger_user_feedback,
        isMessengerPlatformBot: p.is_messenger_platform_bot,
      };
    }),
    unreadCount: messageThread.unread_count,
    messageCount: messageThread.messages_count,
    timestamp: messageThread.updated_time_precise,
    muteUntil: messageThread.mute_until,
    isGroup: messageThread.thread_type == "GROUP",
    isSubscribed: messageThread.is_viewer_subscribed,
    isArchived: messageThread.has_viewer_archived,
    folder: messageThread.folder,
    cannotReplyReason: messageThread.cannot_reply_reason,
    eventReminders: messageThread.event_reminders
      ? messageThread.event_reminders.nodes.map(formatEventReminders)
      : null,
    emoji: messageThread.customization_info
      ? messageThread.customization_info.emoji
      : null,
    color: (function() {
      const raw = messageThread.customization_info &&
        messageThread.customization_info.outgoing_bubble_color;
      if (!raw) return null;
      const s = String(raw);
      if (/^[0-9a-fA-F]{8}$/.test(s)) return s.slice(2);
      if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.slice(1);
      if (/^#[0-9a-fA-F]{8}$/.test(s)) return s.slice(3);
      return s;
    })(),
    threadTheme: messageThread.thread_theme,
    theme_id: messageThread.thread_theme ? (messageThread.thread_theme.id || null) : null,
    nicknames:
      messageThread.customization_info &&
      messageThread.customization_info.participant_customizations
        ? messageThread.customization_info.participant_customizations.reduce(
            (res, val) => {
              if (val.nickname) res[val.participant_id] = val.nickname;
              return res;
            },
            {},
          )
        : {},
    adminIDs: (messageThread.thread_admins || []).map(a => a.id),
    approvalMode: Boolean(messageThread.approval_mode),
    approvalQueue: (messageThread.group_approval_queue?.nodes || []).map((a) => ({
      inviterID: a.inviter.id,
      requesterID: a.requester.id,
      timestamp: a.request_timestamp,
      request_source: a.request_source,
    })),
    reactionsMuteMode: messageThread.reactions_mute_mode?.toLowerCase() || 'all_reactions',
    mentionsMuteMode: messageThread.mentions_mute_mode?.toLowerCase() || 'all_mentions',
    isPinProtected: messageThread.is_pin_protected,
    relatedPageThread: messageThread.related_page_thread,
    name: messageThread.name,
    snippet: snippetText,
    snippetSender: snippetID,
    snippetAttachments: [],
    serverTimestamp: messageThread.updated_time_precise,
    imageSrc: messageThread.image ? messageThread.image.uri : null,
    isCanonicalUser: messageThread.is_canonical_neo_user,
    isCanonical: messageThread.thread_type != "GROUP",
    recipientsLoadable: true,
    hasEmailParticipant: false,
    readOnly: false,
    canReply: messageThread.cannot_reply_reason == null,
    lastMessageTimestamp: messageThread.last_message
      ? messageThread.last_message.timestamp_precise
      : null,
    lastMessageType: "message",
    lastReadTimestamp: lastReadTimestamp,
    threadType: messageThread.thread_type == "GROUP" ? 2 : 1,
    inviteLink: {
      enable: messageThread.joinable_mode?.mode == 1,
      link: messageThread.joinable_mode?.link || null,
    },
  };
}

module.exports = function (defaultFuncs, api, ctx) {
  ctx._groupThreadIDs = ctx._groupThreadIDs || new Set();

  return async function getThreadList(limit, timestamp = null, tags = ["INBOX"]) {
    if (utils.getType(limit) !== "Number" || !Number.isInteger(limit) || limit <= 0) {
      throw new Error("getThreadList: limit must be a positive integer.");
    }
    if (utils.getType(timestamp) !== "Null" && (utils.getType(timestamp) !== "Number" || !Number.isInteger(timestamp))) {
      throw new Error("getThreadList: timestamp must be an integer or null.");
    }
    if (utils.getType(tags) === "String") {
      tags = [tags];
    }
    if (utils.getType(tags) !== "Array") {
      throw new Error("getThreadList: tags must be an array.");
    }

    const form = {
      av: ctx.i_userID || ctx.userID,
      queries: JSON.stringify({
        o0: {
          doc_id: "3336396659757871",
          query_params: {
            limit: limit + (timestamp ? 1 : 0),
            before: timestamp,
            tags: tags,
            includeDeliveryReceipts: true,
            includeSeqID: false,
          },
        },
      }),
      batch_name: "MessengerGraphQLThreadlistFetcher",
    };

    try {
      const resData = await defaultFuncs
        .post("https://www.facebook.com/api/graphqlbatch/", ctx.jar, form)
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));

      if (!resData || !Array.isArray(resData) || resData.length === 0) {
        throw new Error("getThreadList: Invalid response from server");
      }

      const lastResult = resData[resData.length - 1];
      if (lastResult && lastResult.error_results && lastResult.error_results > 0) {
        throw new Error(JSON.stringify(resData[0]?.o0?.errors || "Unknown error"));
      }

      if (lastResult && lastResult.successful_results === 0) {
        throw new Error("getThreadList: there was no successful_results");
      }

      if (!resData[0] || !resData[0].o0 || !resData[0].o0.data) {
        throw new Error("getThreadList: Invalid data structure in response");
      }

      const viewer = resData[0].o0.data && resData[0].o0.data.viewer;
      if (!viewer || !viewer.message_threads) {
        throw new Error("getThreadList: Facebook returned no message_threads data (session may be invalid)");
      }
      let nodes = viewer.message_threads.nodes;
      if (timestamp) {
        nodes.shift();
      }

      const threads = nodes.map(formatThreadGraphQLResponse);
      if (!(ctx._threadMetadata instanceof Map)) ctx._threadMetadata = new Map();
      for (const thread of threads) {
        if (thread?.threadID != null) {
          const threadID = String(thread.threadID);
          const isGroup = Boolean(thread.isGroup);
          ctx._threadMetadata.set(threadID, {
            threadID,
            isGroup,
            threadName: thread.threadName || null,
            updatedAt: Date.now(),
          });
          if (isGroup) {
            ctx._groupThreadIDs.add(threadID);
          } else {
            ctx._groupThreadIDs.delete(threadID);
          }
        }
      }
      return threads;
    } catch (err) {
      utils.error("getThreadList", err);
      throw err;
    }
  };
};
