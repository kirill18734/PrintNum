// Inject the page-world interceptor through a script element.
// This avoids the manifest "world": "MAIN" key, which Chrome 109 does not support.
(function () {
  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("src/content/shared/network-page.js");
  script.onload = script.onerror = () => script.remove();
  (document.head || document.documentElement).appendChild(script);
})();
