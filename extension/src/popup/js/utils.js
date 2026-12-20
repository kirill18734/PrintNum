// Назначение: вспомогательные функции окна расширения для ссылок и ключей настроек.
(function () {
  window.PrintNum = window.PrintNum || {};

  window.PrintNum.utils = {
    openLink(url) {
      if (!url) return;
      if (typeof chrome !== "undefined" && chrome.tabs) {
        const fullUrl =
          url.startsWith("/") && !url.startsWith("//")
            ? chrome.runtime.getURL(url)
            : url;
        chrome.tabs.create({ url: fullUrl });
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    getOffStorageKey(key) {
      if (!key) return "";
      return "off" + key.charAt(0).toUpperCase() + key.slice(1);
    },
  };
})();
