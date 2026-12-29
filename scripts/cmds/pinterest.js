const axios = require("axios");
const path = require("path");
const fs = require("fs");

module.exports = {
  config: {
    name: "pinterest",
    aliases: ["pin"],
    version: "1.0.2",
    author: "Azadx69x",
    role: 0,
    countDown: 5,
    description: { en: "Search or get images from Pinterest." },
    category: "image",
    guide: { en: "Use like: {pn} <text> - [count]" },
  },
  onStart: async function ({ api, event, args }) {
    const tempFiles = [];
    const attachments = [];
    try {
      const input = args.join(" ").trim();
      if (!input) return api.sendMessage("❌ Use like: pinterest <text> - [count]", event.threadID, event.messageID);

      let query = input;
      let count = 10;
      const match = input.match(/^(.*?)\s*-\s*(\d+)\s*$/);
      if (match && match[1].trim()) {
        query = match[1].trim();
        count = parseInt(match[2], 10) || 10;
      }
      if (count < 1) count = 1;
      if (count > 50) count = 50;

      const res = await axios.get(`https://azadx69x.is-a.dev/api/pinterest?query=${encodeURIComponent(query)}`);
      const images = (res.data?.data?.images || []).map((i) => i.image).filter(Boolean).slice(0, count);
      if (!images.length) return api.sendMessage(`❌ No images found for "${query}".`, event.threadID, event.messageID);

      const cache = path.join(__dirname, "cache");
      if (!fs.existsSync(cache)) fs.mkdirSync(cache, { recursive: true });

      const stamp = Date.now();
      for (let i = 0; i < images.length; i++) {
        try {
          const img = await axios.get(images[i], { responseType: "arraybuffer" });
          const file = path.join(cache, `pin_${stamp}_${i}.jpg`);
          fs.writeFileSync(file, img.data);
          tempFiles.push(file);
          attachments.push(fs.createReadStream(file));
        } catch (e) {
          console.error("[pinterest] img download failed:", e.message);
        }
      }

      if (!attachments.length) return api.sendMessage(`❌ Failed to fetch any images for "${query}".`, event.threadID, event.messageID);
      await api.sendMessage({ attachment: attachments }, event.threadID, event.messageID);
    } catch (e) {
      console.error("[pinterest]", e.message);
      api.sendMessage("❌ Something went wrong. Try again later.", event.threadID, event.messageID);
    } finally {
      for (const s of attachments) {
        try {
          if (s && typeof s.on === "function") s.on("error", () => {});
          if (s && typeof s.destroy === "function" && !s.destroyed) s.destroy();
        } catch {}
      }
      for (const f of tempFiles) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
      }
    }
  },
};
