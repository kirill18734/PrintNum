// Назначение: обработка сообщений расширения и передача запросов локальному сервису.
const API_BASE = "http://127.0.0.1:5000";
const TARGET_DOMAIN = "turbo-pvz.ozon.ru";

function sendRequest(endpoint, dict) {
  const url = new URL(endpoint, API_BASE).toString();

  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(dict),
  }).then((response) => {
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    return { success: true };
  });
}
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        if (tab.url && tab.url.includes(TARGET_DOMAIN) && tab.id) {
          chrome.tabs.reload(tab.id);
        }
      });
    });
  }
});

const ROUTES = {
  sendNumberToFlask: "print-number",
  sendShelfToFlask: "ozon-shelf",
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const endpoint = ROUTES[message.action];
  if (!endpoint) return;

  sendRequest(endpoint, message.data)
    .then(sendResponse)
    .catch((error) => sendResponse({ success: false, error: error.message }));

  return true;
});
