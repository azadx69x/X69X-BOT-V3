// Made by @azadx69x
"use strict";

var utils = require("../utils");

module.exports = function (defaultFuncs, api, ctx) {
	return async function shareLink(text, url, threadID, callback) {
		var resolveFunc = function () {};
		var rejectFunc = function () {};
		var returnPromise = new Promise(function (resolve, reject) {
			resolveFunc = resolve;
			rejectFunc = reject;
		});
		if (!callback) {
			callback = function (err, data) {
				if (err) return rejectFunc(err);
				resolveFunc(data);
			};
		}

		if (!ctx.mqttClient) {
			callback(new Error("shareLink requires an active MQTT connection."));
			return returnPromise;
		}
		if (!threadID) {
			callback(new TypeError("shareLink: threadID is required."));
			return returnPromise;
		}
		const targetUrl = String(url || "").trim();
		if (!targetUrl) {
			callback(new TypeError("shareLink: url is required."));
			return returnPromise;
		}

		ctx.wsReqNumber = (ctx.wsReqNumber || 0) + 1;
		ctx.wsTaskNumber = (ctx.wsTaskNumber || 0) + 1;
		ctx.req_ID = ctx.wsReqNumber;
		ctx.callback_Task = ctx.callback_Task || {};
		ctx.reqCallbacks = ctx.reqCallbacks || {};

		const reqId = ctx.wsReqNumber;
		const tid = String(threadID);
		const otid = String(utils.generateOfflineThreadingID());
		const epochId = Number(otid);

		ctx.callback_Task[reqId] = {
			callback,
			type: "shareLink"
		};

		const envelope = {
			app_id: "2220391788200892",
			payload: JSON.stringify({
				tasks: [{
					label: 46,
					payload: JSON.stringify({
						otid: otid,
						source: 524289,
						sync_group: 1,
						send_type: 6,
						mark_thread_read: 0,
						url: targetUrl,
						text: text != null ? String(text) : "",
						thread_id: tid,
						initiating_source: 0
					}),
					queue_name: tid,
					task_id: ctx.wsTaskNumber,
					failure_count: null
				}],
				epoch_id: Number.isFinite(epochId) ? epochId : Date.now(),
				version_id: utils.protocolPatcher.resolveLsVersionId("shareLink", "7191105584331330")
			}),
			request_id: reqId,
			type: 3
		};

		ctx.mqttClient.publish(
			"/ls_req",
			JSON.stringify(envelope),
			{ qos: 1, retain: false },
			function (err) {
				if (ctx.callback_Task[reqId]) delete ctx.callback_Task[reqId];
				if (err) return callback(err);
				callback(null, {
					ok: true,
					type: "shareLink",
					requestID: reqId,
					otid: otid,
					threadID: tid,
					url: targetUrl
				});
			}
		);

		return returnPromise;
	};
};
