/**
 * @author NTKhang
 * ! The source code is written by NTKhang, please don't change the author's name everywhere. Thank you for using
 * ! Official source code: https://github.com/azadx69x/X69X-BOT-V3
 * ! If you do not download the source code from the above address, you are using an unknown version and at risk of having your account hacked
 *
 * English:
 * ! Please do not change the below code, it is very important for the project.
 * It is my motivation to maintain and develop the project for free.
 * ! If you change it, you will be banned forever
 * Thank you for using
 *
 * Vietnamese:
 * ! Vui lòng không thay đổi mã bên dưới, nó rất quan trọng đối với dự án.
 * Nó là động lực để tôi duy trì và phát triển dự án miễn phí.
 * ! Nếu thay đổi nó, bạn sẽ bị cấm vĩnh viễn
 * Cảm ơn bạn đã sử dụng
 */

process.on('unhandledRejection', error => console.log(error));
process.on('uncaughtException', error => console.log(error));

const axios = require("axios");
const fs = require("fs-extra");
const { execSync } = require('child_process');
const log = require('./logger/log.js');
const path = require("path");

process.env.BLUEBIRD_W_FORGOTTEN_RETURN = 0;

function getConfigPath(baseName, ext = ".json", optional = false) {
	try {
		const devPath = path.join(__dirname, `${baseName}.dev${ext}`);
		const normalPath = path.join(__dirname, `${baseName}${ext}`);
		if (fs.existsSync(devPath)) {
			console.log(`🔁 Loaded ${baseName}.dev${ext}`);
			return devPath;
		} else if (fs.existsSync(normalPath)) {
			console.log(`✅ Loaded ${baseName}${ext}`);
			return normalPath;
		} else if (optional) {
			const emptyPath = path.join(__dirname, `${baseName}${ext}`);
			fs.ensureFileSync(emptyPath);
			console.log(`ℹ️ Created empty optional ${baseName}${ext}`);
			return emptyPath;
		} else {
			throw new Error(`⛔ Missing ${baseName}${ext} or ${baseName}.dev${ext}`);
		}
	} catch (err) {
		throw new Error(err.message);
	}
}

function validJSON(pathDir) {
	try {
		if (!fs.existsSync(pathDir))
			throw new Error(`File "${pathDir}" not found`);
		execSync(`npx jsonlint "${pathDir}"`, { stdio: 'pipe' });
		return true;
	}
	catch (err) {
		let msgError = err.message;
		msgError = msgError.split("\n").slice(1).join("\n");
		const indexPos = msgError.indexOf("    at");
		msgError = msgError.slice(0, indexPos != -1 ? indexPos - 1 : msgError.length);
		throw new Error(msgError);
	}
}

function readConfig(pathDir) {
	return JSON.parse(fs.readFileSync(pathDir, "utf8"));
}

const dirConfig = getConfigPath("config", ".json");
const dirConfigCommands = getConfigPath("configCommands", ".json");
const dirAccount = getConfigPath("account", ".txt", true);

for (const pathDir of [dirConfig, dirConfigCommands]) {
	try {
		validJSON(pathDir);
	}
	catch (err) {
		log.error("CONFIG", `Invalid JSON file "${pathDir.replace(__dirname, "")}":\n${err.message.split("\n").map(line => `  ${line}`).join("\n")}\nPlease fix it and restart bot`);
		process.exit(0);
	}
}

const config = readConfig(dirConfig);
config.facebookAccount = config.facebookAccount || {};
if (process.env.FACEBOOK_EMAIL) config.facebookAccount.email = process.env.FACEBOOK_EMAIL;
if (process.env.FACEBOOK_PASSWORD) config.facebookAccount.password = process.env.FACEBOOK_PASSWORD;
if (process.env.FACEBOOK_2FA_SECRET) config.facebookAccount["2FASecret"] = process.env.FACEBOOK_2FA_SECRET;
if (process.env.FACEBOOK_I_USER) config.facebookAccount.i_user = process.env.FACEBOOK_I_USER;
if (process.env.FACEBOOK_PROXY) config.facebookAccount.proxy = process.env.FACEBOOK_PROXY;
if (process.env.FACEBOOK_PROXIES) config.facebookAccount.proxies = process.env.FACEBOOK_PROXIES;
const roleEnvironmentVariables = {
		BOT_ADMIN_IDS: "adminBot",
		BOT_DEVELOPER_IDS: "developer",
		BOT_VIP_IDS: "vipuser",
		BOT_PREMIUM_IDS: "premium",
		BOT_CREATOR_IDS: "creator"
};
for (const [environmentVariable, configKey] of Object.entries(roleEnvironmentVariables)) {
	if (process.env[environmentVariable]) {
		config[configKey] = process.env[environmentVariable]
			.split(/[,\s]+/)
			.map(id => id.trim())
			.filter(Boolean);
	}
}
const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URL || process.env.MONGO_URI;
if (mongoUri) {
	config.database = config.database || {};
	config.database.uriMongodb = mongoUri;
}
const gmailEnvironmentVariables = {
	GMAIL_ACCOUNT_EMAIL: "email",
	GMAIL_CLIENT_ID: "clientId",
	GMAIL_CLIENT_SECRET: "clientSecret",
	GMAIL_REFRESH_TOKEN: "refreshToken",
	GMAIL_API_KEY: "apiKey"
};
config.credentials = config.credentials || {};
config.credentials.gmailAccount = config.credentials.gmailAccount || {};
for (const [environmentVariable, configKey] of Object.entries(gmailEnvironmentVariables)) {
	if (process.env[environmentVariable])
		config.credentials.gmailAccount[configKey] = process.env[environmentVariable];
}
if (config.whiteListMode?.whiteListIds && Array.isArray(config.whiteListMode.whiteListIds))
	config.whiteListMode.whiteListIds = config.whiteListMode.whiteListIds.map(id => id.toString());
const configCommands = require(dirConfigCommands);
if (process.env.WEATHER_API_KEY) {
	configCommands.envGlobal = configCommands.envGlobal || {};
	configCommands.envGlobal.weatherApiKey = process.env.WEATHER_API_KEY;
}

global.GoatBot = {
	startTime: Date.now() - process.uptime() * 1000,
	commands: new Map(),
	eventCommands: new Map(),
	commandFilesPath: [],
	eventCommandsFilesPath: [],
	aliases: new Map(),
	onFirstChat: [],
	onChat: [],
	onEvent: [],
	onReply: new Map(),
	onReaction: new Map(),
	onAnyEvent: [],
	config,
	configCommands,
	envCommands: {},
	envEvents: {},
	envGlobal: {},
	reLoginBot: function () { },
	Listening: null,
	oldListening: [],
	callbackListenTime: {},
	storage5Message: [],
	fcaApi: null,
	botID: null
};

global.db = {
	allThreadData: [],
	allUserData: [],
	allDashBoardData: [],
	allGlobalData: [],
	threadModel: null,
	userModel: null,
	dashboardModel: null,
	globalModel: null,
	threadsData: null,
	usersData: null,
	dashBoardData: null,
	globalData: null,
	receivedTheFirstMessage: {}
};

global.client = {
	dirConfig,
	dirConfigCommands,
	dirAccount,
	countDown: {},
	cache: {},
	database: {
		creatingThreadData: [],
		creatingUserData: [],
		creatingDashBoardData: [],
		creatingGlobalData: []
	},
	commandBanned: configCommands.commandBanned
};

const utils = require("./utils.js");
global.utils = utils;
const { colors } = utils;

// Initialize next-gen core systems suite (swarm, risk governor, WAL outbox,
// zero-trust plugin sandbox, cross-platform kernel, replay harness).
try {
	const core = require("./core");
	global.coreSuite = core.createSystemSuite(global.GoatBot?.config?.core || {});
	global.coreSuite.outbox.init();
	global.coreSuite.media.startCleanupTimer();
} catch (err) {
	console.warn("[CORE] Failed to initialize coreSuite:", err?.message || err);
}

global.temp = {
	createThreadData: [],
	createUserData: [],
	createThreadDataError: [],
	filesOfGoogleDrive: {
		arraybuffer: {},
		stream: {},
		fileNames: {}
	},
	contentScripts: {
		cmds: {},
		events: {}
	}
};

const watchAndReloadConfig = (dir, type, prop, logName) => {
	let lastModified = fs.statSync(dir).mtimeMs;
	let isFirstModified = true;
	fs.watch(dir, (eventType) => {
		if (eventType === type) {
			const oldConfig = global.GoatBot[prop];
			setTimeout(() => {
				try {
					if (isFirstModified) {
						isFirstModified = false;
						return;
					}
					if (lastModified === fs.statSync(dir).mtimeMs) return;
					global.GoatBot[prop] = prop === "config"
						? readConfig(dir)
						: JSON.parse(fs.readFileSync(dir, 'utf-8'));
					log.success(logName, `Reloaded ${dir.replace(process.cwd(), "")}`);
				}
				catch (err) {
					log.warn(logName, `Can't reload ${dir.replace(process.cwd(), "")}`);
					global.GoatBot[prop] = oldConfig;
				}
				finally {
					lastModified = fs.statSync(dir).mtimeMs;
				}
			}, 200);
		}
	});
};

watchAndReloadConfig(dirConfigCommands, 'change', 'configCommands', 'CONFIG COMMANDS');
watchAndReloadConfig(dirConfig, 'change', 'config', 'CONFIG');

global.GoatBot.envGlobal = global.GoatBot.configCommands.envGlobal;
global.GoatBot.envCommands = global.GoatBot.configCommands.envCommands;
global.GoatBot.envEvents = global.GoatBot.configCommands.envEvents;

const getText = global.utils.getText;

if (config.autoRestart) {
	const time = config.autoRestart.time;
	if (!isNaN(time) && time > 0) {
		utils.log.info("AUTO RESTART", getText("Goat", "autoRestart1", utils.convertTime(time, true)));
		setTimeout(() => {
			utils.log.info("AUTO RESTART", "Restarting...");
			process.exit(2);
		}, time);
	}
	else if (typeof time == "string" && time.match(/^((((\d+,)+\d+|(\d+(\/|-|#)\d+)|\d+L?|\*(\/\d+)?|L(-\d+)?|\?|[A-Z]{3}(-[A-Z]{3})?) ?){5,7})$/gmi)) {
		utils.log.info("AUTO RESTART", getText("Goat", "autoRestart2", time));
		const cron = require("node-cron");
		cron.schedule(time, () => {
			utils.log.info("AUTO RESTART", "Restarting...");
			process.exit(2);
		});
	}
}

(async () => {
	try {
		const { data: { version } } = await axios.get("https://raw.githubusercontent.com/azadx69x/X69X-BOT-V3/main/package.json");
		const currentVersion = require("./package.json").version;
		if (compareVersion(version, currentVersion) === 1)
			utils.log.master("NEW VERSION", getText(
				"Goat",
				"newVersionDetected",
				colors.gray(currentVersion),
				colors.hex("#eb6a07", version),
				colors.hex("#eb6a07", "node update")
			));
	} catch (err) {
		log.warn("VERSION CHECK", `Skipped — could not reach GitHub: ${err.message}`);
	}
	require(`./bot/login/login.js`);
})();

function compareVersion(version1, version2) {
	const v1 = version1.split(".");
	const v2 = version2.split(".");
	for (let i = 0; i < 3; i++) {
		if (parseInt(v1[i]) > parseInt(v2[i])) return 1;
		if (parseInt(v1[i]) < parseInt(v2[i])) return -1;
	}
	return 0;
}
