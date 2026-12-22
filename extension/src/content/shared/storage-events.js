// Назначение: единая подписка на изменения локального хранилища расширения.
(function () {
  const storageListeners = [];

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local") {
      storageListeners.forEach((listener) => listener(changes));
    }
  });

  function subscribe(listener) {
    storageListeners.push(listener);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.storageEvents = { subscribe };
})();
