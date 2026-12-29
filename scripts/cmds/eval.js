const { removeHomeDir, log } = global.utils;

module.exports = {
	config: {
		name: "eval",
		version: "1.7",
		author: "NtKhang",
		countDown: 5,
		role: 6,
		description: {
			vi: "Test code nhanh",
			en: "Test code quickly"
		},
		category: "owner",
		guide: {
			vi: "{pn} <đoạn code cần test>",
			en: "{pn} <code to test>"
		}
	},

	langs: {
		vi: {
			error: "❌ Đã có lỗi xảy ra:"
		},
		en: {
			error: "❌ An error occurred:"
		}
	},

	onStart: async function ({ api, args, message, event, threadsData, usersData, dashBoardData, globalData, threadModel, userModel, dashBoardModel, globalModel, role, commandName, getLang }) {
		
		const apis = api;
		
		function output(msg) {
			if (typeof msg == "number" || typeof msg == "boolean" || typeof msg == "function")
				msg = msg.toString();
			else if (msg instanceof Map) {
				let text = `Map(${msg.size}) `;
				text += JSON.stringify(mapToObj(msg), null, 2);
				msg = text;
			}
			else if (typeof msg == "object")
				msg = JSON.stringify(msg, null, 2);
			else if (typeof msg == "undefined")
				msg = "undefined";

			message.reply(msg);
		}
		
		function out(msg) {
			output(msg);
		}
		
		function mapToObj(map) {
			const obj = {};
			map.forEach(function (v, k) {
				obj[k] = v;
			});
			return obj;
		}
		
		function getAvailableApis() {
			return Object.keys(api).filter(key => typeof api[key] === 'function');
		}
		
		function getApiInfo(apiName) {
			if (typeof api[apiName] === 'function') {
				return `✅ ${apiName} is a function`;
			}
			return `❌ ${apiName} not found or not a function`;
		}
		
		const cmd = `
		(async () => {
			try {
				${args.join(" ")}
			}
			catch(err) {
				log.err("eval command", err);
				const errText =
					"${getLang("error")}\\n" +
					(err.stack ?
						removeHomeDir(err.stack) :
						removeHomeDir(JSON.stringify(err, null, 2) || "")
					);
				if (typeof global.utils?.sendWithRandomEffect === "function") {
					await global.utils.sendWithRandomEffect(api, errText, event.threadID, event.messageID, event.isGroup);
				} else {
					message.send(errText);
				}
			}
		})()`;
		eval(cmd);
	}
};
