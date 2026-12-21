// Назначение: единая работа popup с chrome.storage.local и синхронизация кэша.
(function () {
  const cache = new Map();
  const listeners = new Set();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    Object.entries(changes).forEach(([key, change]) => {
      if (change.newValue === undefined) cache.delete(key);
      else cache.set(key, change.newValue);
    });

    listeners.forEach((listener) => listener(changes));
  });

  function get(keys) {
    const requested = Array.isArray(keys) ? keys : [keys];
    const missing = requested.filter((key) => !cache.has(key));

    if (!missing.length) {
      return Promise.resolve(
        Object.fromEntries(requested.map((key) => [key, cache.get(key)])),
      );
    }

    return new Promise((resolve, reject) => {
      chrome.storage.local.get(missing, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        Object.entries(result).forEach(([key, value]) => cache.set(key, value));
        resolve(
          Object.fromEntries(
            requested.map((key) => [key, cache.has(key) ? cache.get(key) : undefined]),
          ),
        );
      });
    });
  }

  function set(key, value) {
    cache.set(key, value);
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [key]: value }, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      });
    });
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.storage = { get, set, subscribe };
})();