'use strict';

var utils = require('../utils');
// Made by @azadx69x
var EventEmitter = require('node:events');

function format(res, globalCallback) {
  var edges = res && res.notifications_page && Array.isArray(res.notifications_page.edges)
    ? res.notifications_page.edges
    : [];
  var checkMinutes = (date_1, date_2) => {
    let ms_1 = date_1.getTime();
    let ms_2 = date_2.getTime();
    return Math.ceil((ms_2 - ms_1) / (60 * 1000));
  };

  for (let index of edges) {
    if (!index || !index.node || index.node.row_type !== 'NOTIFICATION') continue;
    var notif = index.node.notif;
    if (!notif || !notif.creation_time || !notif.creation_time.timestamp) continue;

    var timestamp = notif.creation_time.timestamp;
    if (checkMinutes(new Date(timestamp * 1000), new Date()) <= 1) {
      globalCallback(null, {
        id: notif.id,
        noti_id: notif.notif_id,
        body: notif.body && notif.body.text ? notif.body.text : '',
        url: notif.url || '',
        timestamp: timestamp * 1000
      });
    }
  }
}

module.exports = function (defaultFuncs, api, ctx) {
  let globalCallback, interval;

  function clearOwnedInterval() {
    if (interval) {
      clearInterval(interval);
      if (ctx && ctx._notificationIntervals instanceof Set) {
        ctx._notificationIntervals.delete(interval);
      }
      interval = void 0;
    }
  }

  function MessageRepeat() {
    clearOwnedInterval();
    interval = setInterval(function () {
      if (ctx && ctx.loggedIn === false) {
        clearOwnedInterval();
        return;
      }
      return defaultFuncs
        .post('https://www.facebook.com/api/graphql/', ctx.jar, {
          fb_api_caller_class: 'RelayModern',
          fb_api_req_friendly_name: 'CometNotificationsRootQuery',
          doc_id: 6663491207045267,
          variables: JSON.stringify({
            count: 5,
            environment: 'MAIN_SURFACE',
            filter_tokens: ['Cg8CZnQPA2FsbAE='],
            scale: 1
          }),
          server_timestamps: !0
        })
        .then(utils.saveCookies(ctx.jar))
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs))
        .then(function (res) {
          if (res.error || res.errors)
            throw res;

          return format(res.data && res.data.viewer, globalCallback);
        })
        .catch(function (err) {
          utils.error('listenNotification', err);
          clearOwnedInterval();
          return globalCallback(err);
        });
    }, 60 * 1000);

    if (typeof interval.unref === 'function') interval.unref();
    if (ctx && ctx._notificationIntervals instanceof Set) {
      ctx._notificationIntervals.add(interval);
    }
  }

  return function notification(callback) {
    class MessageEmitter extends EventEmitter {
      stop() {
        globalCallback = () => {};
        clearOwnedInterval();
        Message.emit('stop', new Date());
      }
    }

    var Message = new MessageEmitter();

    if (typeof callback == 'function')
      globalCallback = callback;
    else
      globalCallback = (error, message) => error ? Message.emit('error', error) : Message.emit('message', message);

    MessageRepeat();
    return Message;
  };
};
