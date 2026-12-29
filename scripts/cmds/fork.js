const axios = require("axios");

module.exports = {
  config: {
    name: "fork",
    version: "0.0.8",
    author: "Azadx69x",
    countDown: 3,
    role: 0,
    category: "system",
    shortDescription: "𝐆𝐢𝐭𝐇𝐮𝐛 𝐅𝐨𝐫𝐤",
    longDescription: "𝐅𝐞𝐭𝐜𝐡 𝐟𝐨𝐫𝐤",
    guide: {
      en: "{pn}"
    }
  },

  onStart: async function ({ api, event, message }) {
    const reply = (text) =>
      typeof api?.sendAvatarEffect === "function" && event?.threadID
        ? Promise.resolve()
            .then(() => api.sendAvatarEffect({ body: text, effect: "cry" }, event.threadID, event.messageID))
            .catch(() => message.reply(text))
        : message.reply(text);

    try {
      const url = "https://github.com/azadx69x/X69X-BOT-V3";
      const { data: html } = await axios.get(url, { headers: { "User-Agent": "Mozilla/5.0" } });

      const forks = html.match(/"forksCount":(\d+)/)?.[1] ?? "0";
      const stars = html.match(/"stargazerCount":(\d+)/)?.[1] ?? "0";
      const watchers = html.match(/"watcherCount":(\d+)/)?.[1] ?? "0";

      const text = `
𝐗69𝐗 𝐁𝐎𝐓 𝐕3
𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐨𝐫𝐤

📦 𝐍𝐚𝐦𝐞: X69X-BOT-V3
👑 𝐎𝐰𝐧𝐞𝐫: azadx69x
🍴 𝐅𝐨𝐫𝐤𝐬: ${forks}
⭐ 𝐒𝐭𝐚𝐫𝐬: ${stars}
👀 𝐖𝐚𝐭𝐜𝐡𝐞𝐫𝐬: ${watchers}

🔗 𝐅𝐨𝐫𝐤 𝐋𝐢𝐧𝐤:
${url}
`;

      return reply(text);
    } catch (err) {
      console.error("FORK CMD ERROR:", err.message || err);
      return reply("❌ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐟𝐞𝐭𝐜𝐡 𝐟𝐨𝐫𝐤.");
    }
  }
};
