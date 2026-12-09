// Отправка ячеек на локальный сервер.
// Network и DOM работают независимо, а списки синхронизируются по событиям,
// а не по уникальности текста ячейки.
(function () {
  const { PATH, SELECTOR } = window.PrintNum.config;
  const { subscribe: subscribeNetwork } = window.PrintNum.network;
  const { subscribe: subscribeNavigation } = window.PrintNum.navigation;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  let latestData = {};

  // Истории обнаружений двух независимых обработчиков.
  // Повторяющиеся значения намеренно сохраняются как отдельные события.
  let networkList = [];
  let domList = [];
  let pendingNetworkEvents = [];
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

  // Network регистрирует каждое обнаружение до отправки на печать.
  function registerNetworkEvent(printData) {
    const event = {
      text: String(printData.text),
      printData,
      source: "network",
    };

    networkList.push(event);
    pendingNetworkEvents.push(event);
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

  function initializeDomHistory(currentItems) {
    const initialEvents = currentItems.map((item) => ({
      text: item.text,
      source: "initial",
    }));

    // Сохраняем сетевые события, которые могли прийти до появления списка в DOM.
    const earlyNetworkEvents = networkList.slice();
    const earlyPendingEvents = pendingNetworkEvents.slice();

    // На старте оба обработчика получают одинаковую историю последних 10 ячеек.
    networkList = initialEvents.map((event) => ({ ...event })).concat(earlyNetworkEvents);
    domList = initialEvents.map((event) => ({ ...event }));
    pendingNetworkEvents = earlyPendingEvents;

    // Если ранние сетевые события уже отражены в первом DOM-снимке,
    // синхронизируем их без повторной печати.
    for (const item of currentItems) {
      const pendingIndex = pendingNetworkEvents.findIndex(
        (event) => event.text === item.text,
      );
      if (pendingIndex !== -1) {
        const [networkEvent] = pendingNetworkEvents.splice(pendingIndex, 1);
        domList.push(networkEvent);
      }
    }

    previousDomItems = currentItems;
    domInitialized = true;
  }

  // Определяет новые элементы по идентичности DOM-узлов. Это позволяет
  // распознавать повторные одинаковые тексты как отдельные появления.
  // Текстовое перекрытие используется как запасной вариант при перерисовке списка.
  function getNewDomItems(previousItems, currentItems) {
    if (!previousItems.length) return currentItems;

    const previousFirst = previousItems[0];
    const sameNodeIndex = currentItems.findIndex(
      (item) => item.element === previousFirst.element,
    );

    if (sameNodeIndex > 0) {
      return currentItems.slice(0, sameNodeIndex);
    }

    if (sameNodeIndex === 0) {
      if (currentItems[0].text !== previousFirst.text) {
        return [currentItems[0]];
      }
      return [];
    }

    let bestOffset = -1;
    let bestLength = 0;

    for (let offset = 0; offset < currentItems.length; offset++) {
      let length = 0;
      while (
        length < previousItems.length &&
        offset + length < currentItems.length &&
        previousItems[length].text === currentItems[offset + length].text
      ) {
        length++;
      }

      if (length > bestLength) {
        bestLength = length;
        bestOffset = offset;
      }
    }

    if (bestLength > 0) {
      return currentItems.slice(0, bestOffset);
    }

    const previousTexts = previousItems.map((item) => item.text);
    const currentTexts = currentItems.map((item) => item.text);
    if (
      previousTexts.length === currentTexts.length &&
      previousTexts.every((text, index) => text === currentTexts[index])
    ) {
      return [];
    }

    return currentItems.length ? [currentItems[0]] : [];
  }

  function handleDomEvent(item) {
    // Network всегда первым регистрирует одно и то же событие.
    // Сопоставляем по очереди ожидающих сетевых событий, не удаляя историю.
    const networkIndex = pendingNetworkEvents.findIndex(
      (event) => event.text === item.text,
    );

    if (networkIndex !== -1) {
      const [networkEvent] = pendingNetworkEvents.splice(networkIndex, 1);
      domList.push(networkEvent);
      return;
    }

    // Сетевого события для этого появления пока нет: DOM регистрирует
    // отдельное событие в обоих списках и самостоятельно отправляет его.
    const domEvent = {
      text: item.text,
      printData: { text: item.text },
      source: "dom",
    };

    domList.push(domEvent);
    networkList.push(domEvent);
    sendPrintData(domEvent.printData);
  }

  function handleDomMutations() {
    const currentItems = getDomItems();

    if (!domInitialized) {
      if (currentItems.length) initializeDomHistory(currentItems);
      return;
    }

    const newItems = getNewDomItems(previousDomItems, currentItems);
    previousDomItems = currentItems;

    // DOM-список отображает события в порядке их появления.
    // Текущий список на странице отсортирован от новых к старым,
    // поэтому несколько новых элементов обрабатываются в обратном порядке.
    for (const item of newItems.slice().reverse()) {
      handleDomEvent(item);
    }
  }

  function resetDomMonitor() {
    if (observerDom) {
      observerDom.disconnect();
      observerDom = null;
    }

    networkList = [];
    domList = [];
    pendingNetworkEvents = [];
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
