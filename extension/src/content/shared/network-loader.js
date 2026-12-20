// Назначение: подключение перехватчика сетевых ответов в контексте страницы.
(function () {
  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("src/content/shared/network-page.js");
  script.onload = script.onerror = () => script.remove();
  (document.head || document.documentElement).appendChild(script);
})();
