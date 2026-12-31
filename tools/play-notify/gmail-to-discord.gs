/* Google Apps Script: store-wide Google Play Console emails -> Discord #chung.
 *
 * Play does not expose policy issues or review results through any API, but it emails them. This script runs in the
 * Gmail account that receives those emails, looks for new ones every 10 minutes and posts subject + start of the text
 * to the channel's webhook. Free, no billing.
 *
 * Setup (see README): paste this into a new project at script.google.com, add the script property DISCORD_WEBHOOK
 * (the #chung webhook URL - never put it in this file), then run installTrigger once and allow Gmail access.
 */
const SENDERS = ["no-reply-googleplay-developer@google.com", "googleplay-noreply@google.com",
  "chromewebstore-noreply@google.com", // Chrome Web Store (review results, policy)
  "msftpc@microsoft.com"]; // last one: Microsoft Partner Center (Store certification, policy)
const LABEL = "da-gui-discord";   // Gmail label that marks mails already posted
const WIN_SENDERS = ["msftpc@microsoft.com"]; // mails from these go to the Windows channel when DISCORD_WEBHOOK_WIN is set
const MAX_PER_RUN = 10;

function sendPlayMailsToDiscord() {
  const props = PropertiesService.getScriptProperties();
  const hook = props.getProperty("DISCORD_WEBHOOK");
  if (!hook) throw new Error("Set the script property DISCORD_WEBHOOK first");
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const query = "(" + SENDERS.map(s => "from:" + s).join(" OR ") + ") newer_than:3d -label:" + LABEL;
  const first = !props.getProperty("init"); // first run only marks what is already there
  const threads = GmailApp.search(query, 0, 30).reverse(); // oldest first
  let sent = 0;
  for (const thread of threads) {
    if (!first) {
      if (sent >= MAX_PER_RUN) break; // the rest goes out on the next run
      const msg = thread.getMessages().pop();
      const win = WIN_SENDERS.some(a => msg.getFrom().indexOf(a) >= 0);
      const target = (win && props.getProperty("DISCORD_WEBHOOK_WIN")) || hook;
      const res = UrlFetchApp.fetch(target, {
        method: "post", contentType: "application/json", muteHttpExceptions: true,
        payload: JSON.stringify({ content: format(msg), allowed_mentions: { parse: [] } }),
      });
      if (res.getResponseCode() >= 300) continue; // try again next run
      sent++;
    }
    thread.addLabel(label);
  }
  if (first) props.setProperty("init", "1");
}

function format(msg) {
  const subject = msg.getSubject();
  const bad = /not compliant|policy|violation|rejected|suspend|removed|terminat|action required|vi phạm|chính sách|bị từ chối/i.test(subject);
  const good = /approved|congratulations|granted|published|đã được duyệt/i.test(subject);
  const icon = bad ? "🚨" : good ? "✅" : "📣";
  let body = msg.getPlainBody().replace(/https?:\/\/\S+/g, "").replace(/\r/g, "").replace(/\n{2,}/g, "\n").trim();
  if (body.length > 700) body = body.slice(0, 699) + "…";
  const quoted = body.split("\n").map(l => "> " + l).join("\n");
  const store = WIN_SENDERS.some(a => msg.getFrom().indexOf(a) >= 0) ? "Microsoft Store"
    : msg.getFrom().indexOf("chromewebstore") >= 0 ? "Chrome Web Store" : "Play Console";
  return `${icon} **${store}**: ${subject}\n${quoted}`;
}

/** Run once: checks every 10 minutes. */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sendPlayMailsToDiscord").timeBased().everyMinutes(10).create();
}
