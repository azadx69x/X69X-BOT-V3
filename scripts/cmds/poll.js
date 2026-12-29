const NAME = "poll";
const replies = () => {
  global.GoatBot ||= {};
  return global.GoatBot.onReply ||= new Map();
};

async function ask(message, event, state, text) {
  replies().delete(state.messageID);
  const info = await message.reply(text);
  if (info?.messageID == null) return info;
  const next = {
    ...state,
    commandName: NAME,
    author: String(event.senderID),
    threadID: state.threadID,
    messageID: info.messageID
  };
  replies().set(info.messageID, next);
  return info;
}

module.exports = {
  config: {
    name: NAME,
    version: "1.0.0",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    category: "system",
    guide: "{pn}"
  },

  onStart: ({ message, event }) => ask(
    message,
    event,
    { step: "title", threadID: event.threadID },
    "📝 Poll title/notice?"
  ),

  onReply: async ({ api, message, event, Reply }) => {
    if (!Reply || Reply.commandName !== NAME) return;
    if (String(Reply.author) !== String(event.senderID)) return;
    const body = String(event.body || "").trim();
    if (!body) return;
    if (/^(cancel|stop)$/i.test(body)) {
      replies().delete(Reply.messageID);
      return;
    }

    if (Reply.step === "title") {
      Reply.title = body;
      Reply.step = "options";
      return ask(message, event, Reply, "📋 Options (comma separated):");
    }

    if (Reply.step === "options") {
      const names = body.split(/,|\s+-\s+|\n/).map(x => x.trim()).filter(Boolean);
      if (names.length < 2) return message.reply("❌ Need at least two options.");
      replies().delete(Reply.messageID);
      const options = Object.fromEntries(names.map(x => [x, false]));
      return api.createPoll(Reply.title, Reply.threadID, options);
    }
  }
};
