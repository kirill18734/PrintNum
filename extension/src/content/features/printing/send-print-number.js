// Назначение: обработка ответов Ozon и отправка номеров ячеек на печать.
(function () {
  const { PATH } = window.PrintNum.config;
  const { subscribe } = window.PrintNum.network;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  let latestData = {};

  const RESPONSE_HANDLERS = {
    [PATH.resolveEntityApi]: handleResolveEntityResponse,
    [PATH.surplusReceive]: handleSurplusReceiveResponse,
    [PATH.receivingPutApi]: handleMovementResponse,
    [PATH.outboundArticleApi]: handleInboundResponse,
    [PATH.receiveByScanApi]: handleReceiveByScanResponse,
    [PATH.receiveByScanV2Api]: handleReceiveByScanResponse,
  };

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
})();
