module.exports = {
  config: {
    name: "fbcmt",
    version: "0.0.8",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    shortDescription: { en: "Comment on a Facebook post" },
    description: { en: "Comment on a Facebook post using its URL or post ID" },
    category: "owner",
    guide: { en: "{pn} <post URL or ID> <comment text>" }
  },

  onStart: async function ({ api, message, args, event }) {
    let loadingMsg;
    const deleteLoading = async () => {
      const messageID = loadingMsg?.messageID;
      loadingMsg = null;
      if (messageID && typeof api.unsendMessage === "function") {
        try { await api.unsendMessage(messageID); } catch (_) {}
      }
    };

    try {
      const target = args[0];
      const text = args.slice(1).join(" ").trim();
      if (!target || !text) return message.reply("Usage: fbcmt <post URL or ID> <comment text>");
      if (typeof api.createCommentPost !== "function")
        return message.reply("❌ FCA not loaded.");

      loadingMsg = await message.reply("⏳ sending your comment...");
      const result = await api.createCommentPost(text, target);
      await deleteLoading();
      const commentID = result?.id ? `\n🆔 Comment ID: ${result.id}` : "";
      return message.reply(`✅ Comment posted successfully.${commentID}`);
    } catch (error) {
      console.error("fbcmt Error:", error);
      await deleteLoading();
      return message.reply(`❌ Error: ${error?.message || "Unknown error occurred"}`);
    }
  }
};
