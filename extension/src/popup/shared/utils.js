// Назначение: небольшие общие функции popup.
(function () {
  // Преобразует внутренний путь расширения в полный URL; внешние ссылки оставляет без изменений.
  function openLink(url) {
    if (!url) return;
    const target = url.startsWith("/") && !url.startsWith("//")
      ? chrome.runtime.getURL(url)
      : url;
    chrome.tabs.create({ url: target });
  }

  // Формирует имя storage-ключа, в котором хранится список отключённых элементов.
  function getOffStorageKey(key) {
    return "off" + key.charAt(0).toUpperCase() + key.slice(1);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.utils = { openLink, getOffStorageKey };
})();