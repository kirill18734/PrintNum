// отправка ячеек на локальный сервер
(function () {
  const { PATH, SELECTOR } = window.PrintNum.config;
  const { subscribe } = window.PrintNum.network;
  const { subscribe: subscribeNavigation } = window.PrintNum.navigation;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  let latestData = {};
  let networkTexts = [];
  let firstDomRun = false;
  let observerPrint = null;
  let lastProcessedOrderTag = "";
  let wasOrderPage = false;

  const RESPONSE_HANDLERS = {
    [PATH.resolveEntityApi]: handleResolveEntityResponse,
    [PATH.surplusReceive]: handleSurplusReceiveResponse,
    [PATH.receivingPutApi]: handleMovementResponse,
    [PATH.outboundArticleApi]: handleInboundResponse,
    [PATH.receiveByScanApi]: handleReceiveByScanResponse,
  };

  async function sendPrintData(printData, { recordNetwork = true } = {}) {
    if (
      recordNetwork &&
      printData?.text != null &&
      String(printData.text).trim()
    ) {
      networkTexts.unshift(String(printData.text).trim());
      networkTexts = networkTexts.slice(0, 10);
    }

    try {
      const response = await chrome.runtime.sendMessage({
        action: "sendNumberToFlask",
        data: printData,
      });

      if (!response?.success) {
        console.error(
          `[PrintNum] Не удалось отправить данные для печати "${printData.text}": ${response?.error || "Неизвестная ошибка"}`,
        );
      }
    } catch (error) {
      console.error(
        `[PrintNum] Ошибка отправки данных для печати "${printData.text}":`,
        error,
      );
    }
  }

  function saveLatestArticle(id, barcode) {
    if (id != null && id !== "" && barcode) {
      latestData = { id: String(id), barcode: String(barcode) };
    }
  }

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

      sendPrintData(barcode ? { text: address, barcode } : { text: address });
    }
  }

  function handleInboundResponse(data) {
    const address = data?.addressStoragePosition?.address;
    if (!address) return;

    const barcode = resolveBarcode(data.articleId, data.articleLabel);

    if (location.pathname.startsWith(PATH.order)) {
      const orderTag = String(address).trim();

      if (orderTag && orderTag !== lastProcessedOrderTag) {
        lastProcessedOrderTag = orderTag;
        sendPrintData(
          barcode
            ? { text: orderTag, barcode }
            : { text: orderTag },
        );
      }

      confirmPlacement();
      return;
    }

    sendPrintData(barcode ? { text: address, barcode } : { text: address });
    confirmPlacement();
  }

  function handleReceiveByScanResponse(data) {
    const articles = data?.article?.articles;
    if (!Array.isArray(articles)) return;

    for (const item of articles) {
      const articleId = item?.articleId;
      const label = item?.article?.label;
      const address = item?.article?.position?.address;

      if (!address) continue;

      const barcode = resolveBarcode(articleId, label);
      sendPrintData(barcode ? { text: address, barcode } : { text: address });
    }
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

  subscribe(handleNetworkResponse);

  // DOM-мониторинг рекомендаций: прежний алгоритм и история из 10 значений.
  function getTexts() {
    const tags = document.querySelectorAll(SELECTOR.printNumber);

    return Array.from(tags)
      .map((tag) => tag.textContent?.trim() || "")
      .filter(Boolean)
      .slice(0, 10);
  }

  function areListsEqual(first, second) {
    if (first.length !== second.length) return false;
    return first.every((text, index) => text === second[index]);
  }

  function runDomMonitor() {
    const currentTexts = getTexts();
    if (!currentTexts.length) return;

    if (!firstDomRun) {
      networkTexts = currentTexts.slice();
      firstDomRun = true;
      return;
    }

    if (areListsEqual(currentTexts, networkTexts)) return;

    networkTexts = currentTexts.slice();
    void sendPrintData({ text: currentTexts[0] }, { recordNetwork: false });
  }

  // DOM fallback для выдачи заказов: сравнение только с последним значением.
  function runOrderScript() {
    const tagElement = document.querySelector(SELECTOR.shelfTagOrder);
    if (!tagElement) return;

    const currentText = tagElement.textContent?.trim() || "";
    if (!currentText || currentText === lastProcessedOrderTag) return;

    lastProcessedOrderTag = currentText;
    void sendPrintData({ text: currentText }, { recordNetwork: false });
    confirmPlacement();
  }

  function resetDomMonitor() {
    if (observerPrint) {
      observerPrint.disconnect();
      observerPrint = null;
    }

    firstDomRun = false;
    networkTexts = [];
  }

  function toggleMonitors() {
    resetDomMonitor();

    const isOrderPage = location.pathname.startsWith(PATH.order);
    if (isOrderPage && !wasOrderPage) {
      lastProcessedOrderTag = "";
    }
    wasOrderPage = isOrderPage;

    const isRecommendationPage =
      location.pathname === PATH.recommendation;
    if (!isOrderPage && !isRecommendationPage) return;

    observerPrint = new MutationObserver(() => {
      if (isOrderPage) {
        runOrderScript();
      } else {
        runDomMonitor();
      }
    });
    observerPrint.observe(document.body, {
      childList: true,
      subtree: true,
    });

    if (isOrderPage) {
      runOrderScript();
    } else {
      runDomMonitor();
    }
  }

  subscribeNavigation(toggleMonitors);
  toggleMonitors();
})();
