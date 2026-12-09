// Sends shelf labels to the local PrintNum server.
(function () {
  const { PATH, SELECTOR } = window.PrintNum.config;
  const { subscribe: subscribeNetwork } = window.PrintNum.network;
  const { subscribe: subscribeNavigation } = window.PrintNum.navigation;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  let latestData = {};
  let observerPrint = null;
  let firstRun = false;
  let previousTexts = [];
  let lastSentOrderTag = "";

  // Shared between Network and DOM so the same shelf is printed only once.
  // The current URL scopes entries to one page/operation.
  const processedPrints = new Map();

  const RESPONSE_HANDLERS = {
    [PATH.resolveEntityApi]: handleResolveEntityResponse,
    [PATH.surplusReceive]: handleSurplusReceiveResponse,
    [PATH.receivingPutApi]: handleMovementResponse,
    [PATH.outboundArticleApi]: handleInboundResponse,
    [PATH.receiveByScanApi]: handleReceiveByScanResponse,
  };

  function normalizeText(text) {
    return String(text ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  }

  async function sendPrintData(printData) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: "sendNumberToFlask",
        data: printData,
      });

      if (!response?.success) {
        console.error(
          `[PrintNum] Не удалось отправить данные для печати "${printData.text}": ${response?.error || "Неизвестная ошибка"}`,
        );
        return false;
      }

      return true;
    } catch (error) {
      console.error(
        `[PrintNum] Ошибка отправки данных для печати "${printData.text}":`,
        error,
      );
      return false;
    }
  }

  // Reserves the label synchronously before starting the async send.
  // Returns false when another source has already handled the same label.
  function dispatchPrintData(printData, source) {
    const text = String(printData?.text ?? "").trim();
    if (!text) return false;

    const scope = location.href;
    const key = `${scope}::${normalizeText(text)}`;
    if (processedPrints.has(key)) {
      return false;
    }

    const record = { scope, source, status: "pending" };
    processedPrints.set(key, record);

    sendPrintData({ ...printData, text }).then((success) => {
      // Do not let an older request modify a newer operation's record.
      if (processedPrints.get(key) !== record) return;

      if (success) {
        record.status = "sent";
      } else {
        processedPrints.delete(key);
      }
    });

    return true;
  }

  // Stores the latest scanned article to enrich the following shelf address.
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

  // Receiving: shelf addresses from Movement/put/v2.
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

      dispatchPrintData(
        barcode ? { text: address, barcode } : { text: address },
        "network",
      );
    }
  }

  // Outbound: keep placement confirmation tied to the first accepted source.
  function handleInboundResponse(data) {
    const address = data?.addressStoragePosition?.address;
    if (!address) return;

    const barcode = resolveBarcode(data.articleId, data.articleLabel);
    const accepted = dispatchPrintData(
      barcode ? { text: address, barcode } : { text: address },
      "network",
    );

    if (accepted) confirmPlacement();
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
      dispatchPrintData(
        barcode ? { text: address, barcode } : { text: address },
        "network",
      );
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

  // DOM fallback: receiving page.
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

  function runReceivingDomMonitor() {
    const currentTexts = getTexts();
    if (!currentTexts.length) return;

    // Preserve the original DOM monitor's initial-state behavior.
    if (!firstRun) {
      previousTexts = currentTexts;
      firstRun = true;
      return;
    }

    if (areListsEqual(currentTexts, previousTexts)) return;

    const newText = currentTexts[0];
    previousTexts = currentTexts;
    dispatchPrintData({ text: newText }, "dom");
  }

  // DOM fallback: outbound/order page.
  function runOrderDomMonitor() {
    const tagElement = document.querySelector(SELECTOR.shelfTagOrder);
    if (!tagElement) return;

    const currentText = tagElement.textContent?.trim() || "";
    if (!currentText || currentText === lastSentOrderTag) return;

    lastSentOrderTag = currentText;
    if (dispatchPrintData({ text: currentText }, "dom")) {
      confirmPlacement();
    }
  }

  function handleDomMutations() {
    if (location.pathname === PATH.recommendation) {
      runReceivingDomMonitor();
    } else if (location.pathname.startsWith(PATH.order)) {
      runOrderDomMonitor();
    }
  }

  function resetDomMonitor() {
    if (observerPrint) {
      observerPrint.disconnect();
      observerPrint = null;
    }

    firstRun = false;
    previousTexts = [];
    lastSentOrderTag = "";
  }

  function toggleDomMonitor() {
    resetDomMonitor();

    // Retain entries already recorded for the new URL (Network can fire
    // before the navigation observer callback); discard previous-page entries.
    const currentUrl = location.href;
    for (const [key, record] of processedPrints) {
      if (record.scope !== currentUrl) processedPrints.delete(key);
    }

    const isRecommendation = location.pathname === PATH.recommendation;
    const isOrder = location.pathname.startsWith(PATH.order);
    if (!isRecommendation && !isOrder) return;

    observerPrint = new MutationObserver(handleDomMutations);
    observerPrint.observe(document.body, {
      childList: true,
      subtree: true,
    });

    handleDomMutations();
  }

  // Both monitors stay active. Network remains the primary source; DOM is
  // a fallback if Ozon changes or stops exposing the expected API response.
  subscribeNetwork(handleNetworkResponse);
  subscribeNavigation(toggleDomMonitor);
})();
