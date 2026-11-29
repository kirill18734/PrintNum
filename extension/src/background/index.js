// Register the page-world network interceptor using the Scripting API.
// This API supports MAIN world registration in Chrome 102+, including Chrome 109.
const NETWORK_SCRIPT_ID = "printnum-network-interceptor";
const TARGET_DOMAIN = "turbo-pvz.ozon.ru";

async function registerNetworkInterceptor() {
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [NETWORK_SCRIPT_ID],
  });

  if (existing.length) {
    await chrome.scripting.unregisterContentScripts({
      ids: [NETWORK_SCRIPT_ID],
    });
  }

  await chrome.scripting.registerContentScripts([
    {
      id: NETWORK_SCRIPT_ID,
      matches: ["https://turbo-pvz.ozon.ru/*"],
      js: ["src/content/shared/network-page.js"],
      runAt: "document_start",
      world: "MAIN",
    },
  ]);
}

// Ensure registration when the service worker starts or extension is installed/updated.
registerNetworkInterceptor().catch((error) => {
  console.error("[PrintNum] Не удалось зарегистрировать сетевой перехватчик", error);
});

chrome.runtime.onStartup.addListener(() => {
  registerNetworkInterceptor().catch((error) => {
    console.error("[PrintNum] Не удалось зарегистрировать сетевой перехватчик", error);
  });
});

chrome.runtime.onInstalled.addListener(() => {
  registerNetworkInterceptor().catch((error) => {
    console.error("[PrintNum] Не удалось зарегистрировать сетевой перехватчик", error);
  });
});

// Forwards print requests from content scripts to the local Flask service.
const API_BASE = "http://127.0.0.1:5000";
// Укажите часть URL или домен страниц, которые нужно перезапустить при установке
const TARGET_DOMAIN = "turbo-pvz.ozon.ru";

function sendRequest(endpoint, dict) {
  // Безопасно соединяет хост и эндпоинт, убирая лишние слэши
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

// Перезапуск целевых страниц при первой установке расширения
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach((tab) => {
        // Проверяем наличие URL и совпадение с целевым доменом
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
