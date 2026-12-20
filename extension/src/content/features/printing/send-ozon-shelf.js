// Назначение: обработка ответов Ozon и отправка данных ячеек на печать.
// отправка ячеек на локальный сервер
(function () {
  const { PATH } = window.PrintNum.config;
  const { subscribe } = window.PrintNum.network;

  const RESPONSE_HANDLERS = {
    [PATH.moveArticleApi]: printTransferLabels, // раздел "Перемещение товаров"
    [PATH.transferByBarcodeApi]: printTransferByBarcodeLabels, // повторное размещение по штрихкоду
    [PATH.microFFStockApi]: printShelfStockLabels, // Раздел "Остатки на Ozon Полке"
  };

  async function sendPrintData(printData) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: "sendShelfToFlask",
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

  // Единая логика формирования штрихкода
  function resolveBarcode(rawBarcode, id) {
    const barcodeStr = rawBarcode != null ? String(rawBarcode) : "";
    const idStr = id != null ? String(id) : "";

    if (!barcodeStr && !idStr) return undefined;
    if (barcodeStr.length > 17) return idStr || barcodeStr;

    return barcodeStr || idStr;
  }

  function sendTransferLabel(address, barcode, id) {
    if (address == null || address === "") return;

    const resolvedBarcode = resolveBarcode(barcode, id);
    const printData = resolvedBarcode
      ? { text: String(address), barcode: resolvedBarcode }
      : { text: String(address) };

    sendPrintData(printData);
  }

  // раздел "Перемещение товаров": TransferPackingArticle
  function printTransferLabels(data) {
    const { success: { cell } = {}, barcode, id } = data ?? {};
    sendTransferLabel(cell, barcode, id);
  }

  // Размещение по штрихкоду: TransferByBarcodeArticle
  // Поддерживаются оба формата ответа Ozon: error.cell (старый) и transferSuccess.cell (новый).
  function printTransferByBarcodeLabels(data) {
    const { transferSuccess, error, barcode, id } = data ?? {};
    const cell = transferSuccess?.cell ?? error?.cell;
    sendTransferLabel(cell, barcode, id);
  }

  // Раздел "Остатки на Ozon Полке"
  function printShelfStockLabels(data) {
    const positions = data?.positions;
    if (!Array.isArray(positions)) return;

    for (const position of positions) {
      const address = position?.shelf?.address;
      const id = position?.entity?.id;
      sendTransferLabel(address, undefined, id);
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
