const { getPrefix } = global.utils;
const { commands, aliases } = global.GoatBot;

module.exports = {
  config: {
    name: "help",
    version: "0.1.0",
    author: "Azadx69x",
    role: 0,
    countDown: 5,
    description: { en: "Show command list or command details" },
    category: "Info",
    guide: { en: "{pn} [command_name]" }
  },

  onStart: async function ({ message, args, event }) {
    const prefix = getPrefix(event.threadID);
    const input = args[0] ? args[0].toLowerCase() : null;

    let cmd = null;
    if (input) {
      if (commands.has(input)) {
        cmd = commands.get(input);
      } else if (aliases.has(input)) {
        cmd = commands.get(aliases.get(input));
      } else {
        return message.reply(
          `❌ ᴄᴏᴍᴍᴀɴᴅ "${input}" ɴᴏᴛ ꜰᴏᴜɴᴅ.\n` +
          `ᴛʏᴘᴇ "${prefix}help" ᴛᴏ ꜱᴇᴇ ᴀʟʟ ᴄᴏᴍᴍᴀɴᴅꜱ.`
        );
      }
    }

    if (cmd) {
      const c = cmd.config;
      const desc = typeof c.description === "string" ? c.description : (c.description && c.description.en) || "No description";
      const usage = (typeof c.guide?.en === "string" ? c.guide.en : c.name).replace(/\{pn\}/g, prefix + c.name);

      let aliasesText = "None";
      if (c.aliases && c.aliases.length) {
        aliasesText = c.aliases.map(a => prefix + a).join(" ● ");
      }

      const fields = [
        ["ɴᴀᴍᴇ", c.name],
        ["ᴄᴀᴛᴇɢᴏʀʏ", c.category || "Uncategorized"],
        ["ᴠᴇʀꜱɪᴏɴ", c.version || "1.0"],
        ["ᴄᴏᴏʟᴅᴏᴡɴ", (c.countDown || 1) + "s"],
        ["ʀᴏʟᴇ", c.role ?? 0],
        ["ᴀᴜᴛʜᴏʀ", c.author || "Unknown"],
        ["ᴀʟɪᴀꜱᴇꜱ", aliasesText]
      ];

      let msg = "╭━━━〔 🖥️ ʜᴇʟᴘ ɪɴꜰᴏ 〕━━━╮\n";
      for (const [label, value] of fields) {
        msg += `┃ ❍ ${label} ● ${value}\n`;
      }
      msg += "┣━━━━━━━━━━━━━━━━━━━┫\n";
      msg += `┃ ❍ ᴅᴇꜱᴄʀɪᴘᴛɪᴏɴ ● ${String(desc).replace(/\n/g, " ● ")}\n`;
      msg += `┃ ❍ ᴜꜱᴀɢᴇ ● ${String(usage).replace(/\n/g, " ● ")}\n`;
      msg += "╰━━━━━━━━━━━━━━━━━━━╯";

      return message.reply(msg);
    }

    const names = [];
    for (const [, c] of commands) names.push(c.config.name);

    let msg = "╭━━━〔 🤖 ʙᴏᴛ ᴄᴏᴍᴍᴀɴᴅꜱ 〕━━━╮\n";
    for (let i = 0; i < names.length; i += 3) {
      let line = "┃ ❍ " + names[i];
      if (names[i + 1]) line += "  ❍ " + names[i + 1];
      if (names[i + 2]) line += "  ❍ " + names[i + 2];
      msg += line + "\n";
    }
    msg += "╰━━━━━━━━━━━━━━━━━━━━━╯";

    await message.reply(msg);
  }
};
