// Назначение: работа с локальным хранилищем popup и кэширование значений.
(function () {
  // Локальный кэш уже загруженных данных.
  const storageCache = {};
  const listeners = new Set();

  // Синхронизация кэша и уведомление подписчиков об изменениях.
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    for (const [key, { newValue }] of Object.entries(changes)) {
      if (newValue === undefined) {
        delete storageCache[key];
      } else {
        storageCache[key] = newValue;
      }
    }

    listeners.forEach((listener) => listener(changes));
  });

  async function getLocal(key) {
    // Если значение уже есть в кэше, возвращаем его без обращения к API.
    if (Object.prototype.hasOwnProperty.call(storageCache, key)) {
      return storageCache[key];
    }

    // Загружаем отсутствующее в кэше значение.
    const result = await chrome.storage.local.get(key);

    if (Object.prototype.hasOwnProperty.call(result, key)) {
      storageCache[key] = result[key];
      return result[key];
    }

    return undefined;
  }

  async function setLocal(key, value) {
    // Обновляем кэш до записи, чтобы следующие чтения сразу видели новое значение.
    storageCache[key] = value;
    await chrome.storage.local.set({ [key]: value });
  }

  // Совместимый с popup API: чтение одного или нескольких ключей.
  async function get(keys) {
    const requested = Array.isArray(keys) ? keys : [keys];
    const values = await Promise.all(requested.map(async (key) => [key, await getLocal(key)]));
    return Object.fromEntries(values);
  }

  function set(key, value) {
    return setLocal(key, value);
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.storage = { get, set, subscribe };
})();
