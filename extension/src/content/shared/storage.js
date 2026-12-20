// Назначение: работа с локальным хранилищем расширения и кэширование значений.
(function () {
  const storageCache = {};
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local") {
      for (let [key, { newValue }] of Object.entries(changes)) {
        if (newValue === undefined) {
          delete storageCache[key];
        } else {
          storageCache[key] = newValue;
        }
      }
    }
  });

  async function getLocal(key) {
    if (Object.prototype.hasOwnProperty.call(storageCache, key)) {
      return storageCache[key];
    }
    const result = await chrome.storage.local.get(key);

    if (Object.prototype.hasOwnProperty.call(result, key)) {
      storageCache[key] = result[key];
      return result[key];
    }

    return false;
  }

  async function setLocal(name, value) {
    storageCache[name] = value;
    await chrome.storage.local.set({ [name]: value });
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.storage = { getLocal, setLocal };
})();
