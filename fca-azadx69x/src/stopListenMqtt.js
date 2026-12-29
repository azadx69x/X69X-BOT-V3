// Made by @azadx69x
"use strict";

const utils = require("../utils");

/*
@Azadx69x
*/

module.exports = function (defaultFuncs, api, ctx) {
  return function stopListenMqtt(sendBrowserClose = false) {
    if (!ctx.mqttClient) {
      throw new Error("Not connected to MQTT");
    }
    utils.log("stopListenMqtt", "Stopping...");
    try {
      ctx.mqttClient.unsubscribe("/webrtc");
      ctx.mqttClient.unsubscribe("/rtc_multi");
      ctx.mqttClient.unsubscribe("/onevc");
    } catch (_) {}
    if (sendBrowserClose) {
      try {
        ctx.mqttClient.publish("/browser_close", "{}");
      } catch (_) {}
    }
    ctx.mqttClient.end(false, () => {
      utils.log("stopListenMqtt", "Stopped");
      ctx.mqttClient = null;
    });
  };
};
