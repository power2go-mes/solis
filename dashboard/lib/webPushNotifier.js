// Optional notifier used by the background daemon. The collector must remain
// usable when web-push credentials/subscriptions are not configured.
async function sendWebPushNotification() {
  return { sent: false, reason: "web push is not configured" };
}

module.exports = { sendWebPushNotification };
