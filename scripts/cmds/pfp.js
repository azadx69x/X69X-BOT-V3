module.exports = {
  config: {
    name: "pfp",
    aliases: ["pp"],
    version: "0.1.0",
    author: "Azadx69x",
    countDown: 3,
    role: 0,
    shortDescription: "Show HD profile picture and cover photo.",
    longDescription: "Get full HD profile picture and cover photo of yourself or any user",
    category: "image",
    guide: { en: "{pn} [@tag | reply | uid]" }
  },

  onStart: async function ({ api, event, message, args }) {
    try {
      const targetID =
        (event.type === "message_reply" && event.messageReply?.senderID) ||
        (event.mentions && Object.keys(event.mentions)[0]) ||
        (args[0] && !isNaN(args[0]) && args[0]) ||
        event.senderID;

      const info = (await api.getUserInfo(targetID, { cover: true }))?.[String(targetID)] || {};
      const [pfp, cover] = await Promise.all([
        info.profilePicUrl ? global.utils.getStreamFromURL(info.profilePicUrl).catch(() => null) : null,
        info.coverPhotoUrl ? global.utils.getStreamFromURL(info.coverPhotoUrl).catch(() => null) : null
      ]);

      const attachment = [pfp, cover].filter(Boolean);
      if (!attachment.length) return message.reply("❌ Could not fetch profile or cover photo.");

      return message.reply({ attachment });
    } catch (error) {
      console.error("pfp command error:", error);
      return message.reply("❌ Could not fetch profile photos.");
    }
  }
};
