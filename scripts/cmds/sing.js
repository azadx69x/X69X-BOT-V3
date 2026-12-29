const axios = require("axios");

module.exports = {
  config: {
    name: "sing",
    aliases: ["song", "music"],
    version: "0.0.9",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    description: "sing from YouTube",
    category: "social",
    guide: "{pn} <song name>"
  },
  onStart: async function ({ api, args, event }) {
    const q = args.join(" ").trim();
    if (!q) return api.sendMessage("Provide a song name", event.threadID, event.messageID);
    api.setMessageReaction("🔍", event.messageID, () => {}, true);
    try {
      const res = await axios.get(`https://azadx69x.is-a.dev/api/sing?query=${encodeURIComponent(q)}`, { timeout: 30000 });
      const data = res.data?.data || res.data;
      const song = data?.response?.songs?.[0] || data?.songs?.[0];
      if (!song?.download_url) throw new Error(data?.error || data?.message || "No audio");
      api.setMessageReaction("⬇️", event.messageID, () => {}, true);
      const audio = await axios.get(song.download_url, { responseType: "stream", timeout: 60000 });
      audio.data.path = /\.mp3(\?|$)/i.test(song.download_url) ? "song.mp3" : "song.m4a";
      await new Promise((resolve, reject) => {
        api.sendMessage({
          body: `${song.name || q}\n${song.artists || "Unknown artist"}`,
          attachment: audio.data
        }, event.threadID, (err, info) => err ? reject(err) : resolve(info), event.messageID);
      });
      api.setMessageReaction("✅", event.messageID, () => {}, true);
    } catch (e) {
      api.setMessageReaction("❌", event.messageID, () => {}, true);
      const msg = e?.response?.data?.data?.error || e?.response?.data?.error || e?.message || "Unknown error";
      await api.sendMessage(`Error: ${msg}`, event.threadID, event.messageID);
    }
  }
};
