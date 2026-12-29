const fs = require("fs");
const path = require("path");
const { log } = global.utils;

module.exports = async function ({ api, threadModel, userModel, dashBoardModel, globalModel, threadsData, usersData, dashBoardData, globalData, getText }) {
	// Clear any previous custom refresh interval on relogin so timers never stack.
	if (global.customRefreshInterval) {
		clearInterval(global.customRefreshInterval);
		global.customRefreshInterval = null;
	}

	// Backup refresh every 48h — skips if fca-azadx69x already refreshed within 12h.
	const timer = setInterval(async () => {
		try {
			const ctx = typeof api?.getContext === "function" ? api.getContext() : null;
			if (!ctx || ctx.loggedIn === false) return;

			const dtsgFile = path.join(process.cwd(), "fb_dtsg_data.json");
			if (fs.existsSync(dtsgFile) && ctx.userID) {
				try {
					const data = JSON.parse(fs.readFileSync(dtsgFile, "utf8"));
					const updatedAt = data?.[ctx.userID]?.updatedAt;
					if (updatedAt && Date.now() - new Date(updatedAt).getTime() < 12 * 60 * 60 * 1000) {
						return;
					}
				} catch (_) {}
			}

			await api.refreshFb_dtsg();
			if (typeof log.success === "function") {
				log.success("refreshFb_dtsg", getText("custom", "refreshedFb_dtsg"));
			}
		} catch (err) {
			if (typeof log.error === "function") {
				log.error("refreshFb_dtsg", getText("custom", "refreshedFb_dtsgError"), err);
			}
		}
	}, 1000 * 60 * 60 * 48); // 48h

	if (typeof timer.unref === "function") timer.unref();
	global.customRefreshInterval = timer;
};
