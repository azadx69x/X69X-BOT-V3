const fs = require("fs-extra");
const path = require("path");
const axios = require("axios");

module.exports.config = {
  name: "mp3",
  version: "1.0.0",
  role: 0,
  author: "Azadx69x",
  category: "media",
  description: { en: "Convert video to MP3 🎧" },
  guide: { en: "{pn} <video_url>" }
};

module.exports.onStart = async ({ api, args, event }) => {
  const tid = event.threadID;
  const mid = event.messageID;
  const link = args.join(" ").trim() || event.messageReply?.attachments?.[0]?.url || event.attachments?.[0]?.url;

  if (!link || !/^https?:\/\//i.test(link)) {
    return api.sendMessage("🔗 ɢɪᴠᴇ ᴍᴇ ᴀ ʟɪɴᴋ ꜰɪʀꜱᴛ, ʙʀᴏ!", tid, mid);
  }
  api.sendMessage("⏳ ᴡᴏʀᴋɪɴɢ ᴏɴ ɪᴛ, ʜᴀɴɢ ᴛɪɢʜᴛ...", tid, mid);

  const cacheDir = path.join(__dirname, "cache");
  const outFile = path.join(cacheDir, `mp3_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.mp3`);
  const cleanup = () => { try { if (fs.existsSync(outFile)) fs.unlinkSync(outFile); } catch {} };

  try {
    const res = await axios.get(link, { responseType: "arraybuffer", timeout: 30000 });
    const ct = String(res.headers?.["content-type"] || "").toLowerCase();
    if (ct.includes("text/html") || !res.data?.byteLength) {
      throw new Error("Invalid media URL");
    }

    fs.ensureDirSync(cacheDir);
    fs.writeFileSync(outFile, Buffer.from(res.data));

    return api.sendMessage({
      body: "🎵 ʜᴇʀᴇ ʏᴏᴜ ɢᴏ, ᴇɴᴊᴏʏ!",
      attachment: fs.createReadStream(outFile)
    }, tid, cleanup, mid);
  } catch (err) {
    cleanup();
    console.log(err);
    return api.sendMessage("😵 ꜱᴏᴍᴇᴛʜɪɴɢ ᴡᴇɴᴛ ᴡʀᴏɴɢ, ᴛʀʏ ᴀɢᴀɪɴ!", tid, mid);
  }
};
