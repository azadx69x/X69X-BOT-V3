const axios = require('axios');
function filterAddress(address) {
        return address.split(/[,;\s]/).map(id => id.trim()).filter(id => id);
}

module.exports = async function ({ api, threadModel, userModel, dashBoardModel, globalModel, threadsData, usersData, dashBoardData, globalData, error }) {
        const { config, botID } = global.GoatBot;
        const { log } = global.utils;
        const configNotiWhenListenMqttError = config.notiWhenListenMqttError || {};



        if (configNotiWhenListenMqttError.telegram?.enable == true && configNotiWhenListenMqttError.telegram.botToken && configNotiWhenListenMqttError.telegram.chatId) {
                const TELEBOT_TOKEN = configNotiWhenListenMqttError.telegram.botToken;
                let highlightCode = error;
                if (typeof error == "object" && !error.stack)
                        highlightCode = JSON.stringify(error, null, 2);
                else if (error.stack)
                        highlightCode = error.stack;

                const ADMIN_IDS_TELEGRAM = filterAddress(configNotiWhenListenMqttError.telegram.chatId);
                for (const ADMIN_ID_TELEGRAM of ADMIN_IDS_TELEGRAM) {
                        if (!ADMIN_ID_TELEGRAM)
                                continue;
                        const MAX_LENGTH_TELEGRAM_MESSAGE = 4096; 
                        const message = `Has error when listen message in Goat Bot id: ${botID}:\n`;
                        let messageError = `\`\`\`json\n${highlightCode}\n\`\`\``;

                        if (message.length + messageError.length > MAX_LENGTH_TELEGRAM_MESSAGE) {
                                const lastString = "\n\n... (Too long to show)```";
                                messageError = messageError.slice(0, MAX_LENGTH_TELEGRAM_MESSAGE - message.length - lastString.length) + lastString;
                        }

                        axios.post(`https://api.telegram.org/bot${TELEBOT_TOKEN}/sendMessage`, {
                                chat_id: ADMIN_ID_TELEGRAM,
                                text: message + messageError,
                                parse_mode: "Markdown"
                        }, { timeout: 15000 })
                                .then(data => {

                                })
                                .catch(err => log.err("handlerWhenListenHasError", "Can not send message to telegram", err.response?.data || err.message));
                }
        }


        if (configNotiWhenListenMqttError.discordHook?.enable == true && configNotiWhenListenMqttError.discordHook.webhookUrl) {
                let highlightCode = error;
                const content = `**Has error when listen message in Goat Bot id: ${botID}:**\n\`\`\`json\n{highlightCode}\n\`\`\``;
                const contentLength = content.replace("{highlightCode}", "").length;
                if (typeof error == "object" && !error.stack)
                        highlightCode = JSON.stringify(error, null, 2);
                else if (error.stack)
                        highlightCode = error.stack;

                const MAX_LENGTH_DISCORD_MESSAGE = 2000; 
                if (highlightCode.length + contentLength > MAX_LENGTH_DISCORD_MESSAGE) {
                        const lastString = "\n\n... (Too long to show)```";
                        highlightCode = highlightCode.slice(0, MAX_LENGTH_DISCORD_MESSAGE - contentLength - lastString.length) + lastString;
                }

                const jsonHook = {
                        content: content.replace("{highlightCode}", highlightCode),
                        embeds: null,
                        attachments: []
                };

                const webhookUrls = filterAddress(configNotiWhenListenMqttError.discordHook.webhookUrl);
                for (const WEBHOOK of webhookUrls) {
                        if (!WEBHOOK)
                                continue;
                        axios.post(WEBHOOK, jsonHook, { timeout: 15000 })
                                .then(data => {

                                })
                                .catch(err => log.err("handlerWhenListenHasError", "Can not send message to discord webhook", err.response?.data || err.message));
                }
        }



};
