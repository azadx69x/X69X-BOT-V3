async function generateAndApply(api, message, threadID, prompt) {
  const clean = String(prompt || "").trim();
  if (!clean) return message.reply("❌ Please provide a theme prompt.");

  try {
    const aiTheme = await api.metaTheme(clean, { numThemes: 1 });
    await api.changeThreadColor(aiTheme.themeId, threadID, { ai: true });

    const attachment = aiTheme.backgroundImage && global.utils?.getStreamFromURL
      ? await global.utils.getStreamFromURL(aiTheme.backgroundImage).catch(() => null)
      : null;

    return message.reply({
      body: `✅ AI Theme Applied!\n🎨 Prompt: ${clean}${aiTheme.name ? `\n✨ Theme: ${aiTheme.name}` : ""}`,
      ...(attachment ? { attachment } : {})
    });
  } catch (err) {
    return message.reply(`❌ Failed to create AI theme: ${err?.message || err?.error || "Unknown error"}`);
  }
}

module.exports = {
  config: {
    name: "theme",
    aliases: ["aitheme", "themes"],
    version: "2.0.0",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    shortDescription: "Generate and apply a custom AI group theme",
    longDescription: "Enter any prompt to generate a custom Meta AI theme and apply it to the group chat",
    category: "group",
    guide: { en: "{pn} [prompt] — or run {pn} and reply with your prompt" }
  },

  onStart: async function ({ api, event, args, message }) {
    const prompt = args.join(" ").trim();
    if (prompt) return generateAndApply(api, message, event.threadID, prompt);

    const sent = await message.reply("🎨 Send your theme prompt!");
    if (sent?.messageID && global.GoatBot?.onReply) {
      global.GoatBot.onReply.set(sent.messageID, { commandName: "theme", author: event.senderID, messageID: sent.messageID });
    }
  },

  onReply: async function ({ api, event, message, Reply }) {
    if (event.senderID !== Reply.author) return;
    await generateAndApply(api, message, event.threadID, event.body);
    global.GoatBot?.onReply?.delete(Reply.messageID);
    if (Reply.messageID && typeof api.unsendMessage === "function") {
      api.unsendMessage(Reply.messageID);
    }
  }
};
