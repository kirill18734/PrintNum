// Назначение: кэшированная работа popup с chrome.storage.local и синхронизация изменений.
(function () {
  const cache = new Map();
  const listeners = new Set();

  // Синхронизируем кэш с изменениями, сделанными popup, content или другими частями расширения.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    Object.entries(changes).forEach(([key, { newValue }]) => {
      if (newValue === undefined) cache.delete(key);
      else cache.set(key, newValue);
    });

    listeners.forEach((listener) => listener(changes));
  });

  // Возвращает объект по запрошенным ключам; из хранилища читает только отсутствующие в кэше значения.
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

  // Сначала обновляет кэш, затем сохраняет значение; Promise позволяет дождаться записи.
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

  // Подписывает модуль на внешние изменения storage и возвращает функцию отписки.
  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.storage = { get, set, subscribe };
})();