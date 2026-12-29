const os = require("os");
const { execSync } = require("child_process");

module.exports = {
  config: {
    name: "uptime",
    aliases: ["up"],
    version: "0.0.9",
    author: "Azadx69x",
    countDown: 5,
    role: 0,
    shortDescription: "Advanced full system report",
    longDescription: "Everything: uptime, cpu, ram, disk, network, process, env",
    category: "system",
    guide: "{pn}"
  },

  onStart: async function ({ api, event, message }) {
    const { threadID } = event;
    const start = Date.now();

    const formatTime = (sec) => {
      const d = Math.floor(sec / 86400);
      const h = Math.floor((sec % 86400) / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = Math.floor(sec % 60);
      return `${d}d ${h}h ${m}m ${s}s`;
    };

    const bUptime = process.uptime();
    const sUptime = os.uptime();
    const latency = Date.now() - start;

    const cpus = os.cpus();
    const cpuModel = cpus[0].model.trim();
    const cpuCores = cpus.length;
    const cpuSpeed = cpus[0].speed;
    const load = os.loadavg().map(v => v.toFixed(2));

    const toGB = (b) => (b / 1024 / 1024 / 1024).toFixed(2);
    const toMB = (b) => (b / 1024 / 1024).toFixed(0);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memPercent = ((usedMem / totalMem) * 100).toFixed(1);
    const botMem = toMB(process.memoryUsage().rss);

    const platform = os.platform();
    const arch = os.arch();
    const release = os.release();
    const hostname = os.hostname();
    const user = os.userInfo().username;

    const nets = os.networkInterfaces();
    let ip = "127.0.0.1";

    for (const name of Object.keys(nets)) {
      for (const net of nets[name]) {
        if (net.family === "IPv4" && !net.internal) {
          ip = net.address;
          break;
        }
      }
      if (ip !== "127.0.0.1") break;
    }

    let disk = { total: "N/A", used: "N/A", free: "N/A", percent: "N/A" };

    try {
      const out = execSync("df -h / | tail -1", { encoding: "utf8" });
      const p = out.trim().split(/\s+/);

      if (p.length >= 6) {
        disk.total = p[1];
        disk.used = p[2];
        disk.free = p[3];
        disk.percent = p[4];
      }
    } catch (e) {
      disk.total = "Unavailable";
    }

    const msg = `
⏱️ ᴜᴘᴛɪᴍᴇ
 • ꜱᴇʀᴠᴇʀ: ${formatTime(sUptime)}
 • ʙᴏᴛ: ${formatTime(bUptime)}
 • ʀᴇꜱᴘᴏɴꜱᴇ: ${latency}ms

🖥 ꜱʏꜱᴛᴇᴍ
 • ᴘʟᴀᴛꜰᴏʀᴍ: ${platform} ${arch}
 • ʀᴇʟᴇᴀꜱᴇ: ${release}
 • ʜᴏꜱᴛ: ${hostname}
 • ᴜꜱᴇʀ: ${user}
 • ɪᴘ: ${ip}

⚙️ ᴄᴘᴜ
 • ᴍᴏᴅᴇʟ: ${cpuModel}
 • ᴄᴏʀᴇꜱ: ${cpuCores} @ ${cpuSpeed} MHz
 • ʟᴏᴀᴅ: ${load[0]} | ${load[1]} | ${load[2]}

🧠 ᴍᴇᴍᴏʀʏ
 • ᴛᴏᴛᴀʟ: ${toGB(totalMem)} GB | ᴜꜱᴇᴅ: ${toGB(usedMem)} GB ${memPercent}% | ꜰʀᴇᴇ: ${toGB(freeMem)} GB
 • ʙᴏᴛ ᴘʀᴏᴄᴇꜱꜱ: ${botMem} MB

💿 ꜱᴛᴏʀᴀɢᴇ
 • ᴛᴏᴛᴀʟ: ${disk.total} | ᴜꜱᴇᴅ: ${disk.used} ${disk.percent} | ꜰʀᴇᴇ: ${disk.free}

⚡ ʀᴜɴᴛɪᴍᴇ
 • ɴᴏᴅᴇ.ᴊꜱ: ${process.version}
 • ᴘɪᴅ: ${process.pid}
 • ᴘᴀᴛʜ: ${process.cwd()}
`;

    if (typeof api.sendAvatarEffect === "function") {
      return api.sendAvatarEffect({ body: msg, effect: "anger" }, threadID);
    } else {
      return api.sendMessage({ body: msg }, threadID);
    }
  }
};
