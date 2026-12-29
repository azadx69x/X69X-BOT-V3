const mongoose = require("mongoose");

module.exports = {
  config: {
    name: "mongodbcheck",
    version: "1.1",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    category: "system",
    guide: { en: "{pn} <url>" },
    aliases: ["mdbck"]
  },

  onStart: async ({ api, event, args }) => {
    const url = args[0];
    if (!url) return api.sendMessage("⛔ Mongodbcheck <mongodb_url>", event.threadID);
    let conn;
    try {
      conn = await mongoose.createConnection(url, { serverSelectionTimeoutMS: 10000 }).asPromise();
      await conn.db.admin().serverInfo();
      await conn.close();
      return api.sendMessage("✅ MongoDB Successfully Working", event.threadID);
    } catch {
      try { if (conn) await conn.close(); } catch {}
      return api.sendMessage("❌ MongoDB Not Working", event.threadID);
    }
  }
};
