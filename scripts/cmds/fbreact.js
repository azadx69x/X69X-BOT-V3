module.exports = {
  config: {
    name: "fbreact",
    version: "0.0.7",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    shortDescription: { en: "React to a Facebook post" },
    description: { en: "React to a Facebook post using its URL or post ID" },
    category: "owner",
    guide: { en: "{pn} <post URL or ID> [like|love|care|haha|wow|sad|angry|unlike]" }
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
      if (!target) return message.reply("Usage: fbreact <post URL or ID> [reaction]");
      if (typeof api.setPostReaction !== "function")
        return message.reply("❌ FCA not loaded.");

      const reaction = args[1] || "like";
      loadingMsg = await message.reply(`⏳ Sending ${String(reaction).toUpperCase()} reaction...`);
      await api.setPostReaction(target, reaction);
      await deleteLoading();
      return message.reply("✅ Post reaction sent successfully.");
    } catch (error) {
      console.error("fbreact Error:", error);
      await deleteLoading();
      return message.reply(`❌ Error: ${error?.message || "Unknown error occurred"}`);
    }
  }
};
