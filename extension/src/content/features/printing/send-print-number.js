// Отправка ячеек на локальный сервер.
// Network и DOM работают независимо, а списки синхронизируются по событиям,
// а не по уникальности текста ячейки.
(function () {
  const { PATH, SELECTOR } = window.PrintNum.config;
  const { subscribe: subscribeNetwork } = window.PrintNum.network;
  const { subscribe: subscribeNavigation } = window.PrintNum.navigation;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  let latestData = {};

  // Общий снимок последних 10 ячеек, известный Network и DOM.
  let knownTexts = [];
  let previousDomItems = [];
  let observerDom = null;
  let domInitialized = false;

  const RESPONSE_HANDLERS = {
    [PATH.resolveEntityApi]: handleResolveEntityResponse,
    [PATH.surplusReceive]: handleSurplusReceiveResponse,
    [PATH.receivingPutApi]: handleMovementResponse,
    [PATH.outboundArticleApi]: handleInboundResponse,
    [PATH.receiveByScanApi]: handleReceiveByScanResponse,
  };

  async function sendPrintData(printData) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: "sendNumberToFlask",
        data: printData,
      });

      if (!response?.success) {
        console.error(
          '[PrintNum] Не удалось отправить данные для печати "' +
            printData.text +
            '": ' +
            (response?.error || "Неизвестная ошибка"),
        );
      }
    } catch (error) {
      console.error(
        '[PrintNum] Ошибка отправки данных для печати "' +
          printData.text +
          '":',
        error,
      );
    }
  }

  // Network обновляет общий снимок и отправляет ячейку на печать.
  function registerNetworkEvent(printData) {
    const text = String(printData.text);

    knownTexts = [text, ...knownTexts].slice(0, 10);
    sendPrintData(printData);
  }

  // Сохранение последнего отсканированного товара.
  function saveLatestArticle(id, barcode) {
    if (id != null && id !== "" && barcode) {
      latestData = { id: String(id), barcode: String(barcode) };
    }
  }

  // Единая логика формирования штрихкода.
  function resolveBarcode(articleId, rawBarcode) {
    if (articleId == null || articleId === "") return undefined;

    const idStr = String(articleId);
    const barcodeStr = String(rawBarcode ?? "");

    return barcodeStr.length > 17 ? idStr : barcodeStr || idStr;
  }

  function handleResolveEntityResponse(data) {
    const { id, barcode } = data?.article ?? {};
    saveLatestArticle(id, barcode);
  }

  function handleSurplusReceiveResponse(data) {
    const { articleId, articleBarcode } = data ?? {};
    saveLatestArticle(articleId, articleBarcode);
  }

  // Раздел "Приемка": сетевое событие синхронизируется с DOM.
  function handleMovementResponse(data) {
    const positions = data?.articlePositions;
    if (!Array.isArray(positions)) return;

    for (const position of positions) {
      const { address, articleId } = position ?? {};
      if (!address) continue;

      const isSameArticle =
        articleId != null && String(articleId) === latestData.id;
      const rawBarcode = isSameArticle ? latestData.barcode : articleId;
      const barcode = resolveBarcode(articleId, rawBarcode);
      const printData = barcode
        ? { text: String(address), barcode }
        : { text: String(address) };

      registerNetworkEvent(printData);
    }
  }

  // Раздел "Выдача" — работает только через Network, как и раньше.
  function handleInboundResponse(data) {
    const address = data?.addressStoragePosition?.address;
    if (!address) return;

    const barcode = resolveBarcode(data.articleId, data.articleLabel);
    sendPrintData(
      barcode
        ? { text: String(address), barcode }
        : { text: String(address) },
    );
    confirmPlacement();
  }

  // ReceiveByScan также относится к приемке и синхронизируется с DOM.
  function handleReceiveByScanResponse(data) {
    const articles = data?.article?.articles;
    if (!Array.isArray(articles)) return;

    for (const item of articles) {
      const articleId = item?.articleId;
      const label = item?.article?.label;
      const address = item?.article?.position?.address;

      if (!address) continue;

      const barcode = resolveBarcode(articleId, label);
      const printData = barcode
        ? { text: String(address), barcode }
        : { text: String(address) };

      registerNetworkEvent(printData);
    }
  }

  function getDomItems() {
    return Array.from(document.querySelectorAll(SELECTOR.printNumber))
      .map((element) => ({
        element,
        text: element.textContent?.trim() || "",
      }))
      .filter((item) => item.text)
      .slice(0, 10);
  }

  function getTexts(items) {
    return items.map((item) => item.text).slice(0, 10);
  }

  function areListsEqual(first, second) {
    if (first.length !== second.length) return false;
    return first.every((text, index) => text === second[index]);
  }

  function initializeDomHistory(currentItems) {
    // При первом запуске фиксируем последние 10 элементов без печати.
    knownTexts = getTexts(currentItems);
    previousDomItems = currentItems;
    domInitialized = true;
  }

  // DOM использует ту же проверку полного списка, что и реализация из e3ad8a2.
  function handleDomMutations() {
    const currentItems = getDomItems();

    if (!domInitialized) {
      if (currentItems.length) initializeDomHistory(currentItems);
      return;
    }

    const currentTexts = getTexts(currentItems);
    previousDomItems = currentItems;

    if (!currentTexts.length || areListsEqual(currentTexts, knownTexts)) {
      return;
    }

    // Списки отличаются — Network не отразил это изменение в общем снимке.
    // Фиксируем новый снимок до отправки, чтобы не отправлять повторно
    // при следующих MutationObserver-вызовах.
    const newText = currentTexts[0];
    knownTexts = currentTexts;
    sendPrintData({ text: newText });
  }

  function resetDomMonitor() {
    if (observerDom) {
      observerDom.disconnect();
      observerDom = null;
    }

    knownTexts = [];
    previousDomItems = [];
    domInitialized = false;
  }

  function toggleDomMonitor() {
    resetDomMonitor();

    if (location.pathname !== PATH.recommendation || !document.body) {
      return;
    }

    observerDom = new MutationObserver(handleDomMutations);
    observerDom.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Первичная фиксация истории без печати.
    handleDomMutations();
  }

  function handleNetworkResponse({ method, url, data }) {
    if (method !== "POST") return;

    try {
      const { pathname } = new URL(url, location.origin);
      RESPONSE_HANDLERS[pathname]?.(data);
    } catch (error) {
      console.warn("[PrintNum] Ошибка обработки URL:", url, error);
    }
  }

  subscribeNetwork(handleNetworkResponse);
  subscribeNavigation(toggleDomMonitor);
  toggleDomMonitor();
})();
