// отправка ячеек на локальный сервер
(async function () {
  const { PATH } = window.PrintNum.config;
  const { subscribe } = window.PrintNum.network;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  const pending = new Map();

  const RESPONSE_HANDLERS = {
    [PATH.resolveEntityApi]: handleResolveEntityResponse,
    [PATH.receivingPutApi]: handleMovementResponse, // раздел "Приемка"
    [PATH.outboundArticleApi]: handleInboundResponse, // раздел "Выдача"
  };

  async function sendPrintData(printData) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: "sendNumberToFlask",
        data: printData,
      });

      if (!response || !response.success) {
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

  function getBarcodeValue({ barcode, articleid } = {}) {
    if (barcode === undefined || barcode === null || barcode === "") return null;

    return String(barcode).length > 15 ? articleid : barcode;
  }

  function savePending(id, type, value) {
    if (id === undefined || id === null || id === "") return;

    const key = String(id);
    const pair = pending.get(key) || {};
    pair[type] = value;

    if (pair.article && pair.position) {
      pending.delete(key);

      const printData = { text: pair.position.address };
      const barcode = getBarcodeValue(pair.article);

      if (barcode !== undefined && barcode !== null && barcode !== "") {
        printData.barcode = barcode;
      }

      sendPrintData(printData);
    } else {
      pending.set(key, pair);
    }
  }

  // Раздел "Приемка": идентификатор и ШК из GetResolveEntity.
  function handleResolveEntityResponse(data) {
    const article = data?.article;
    if (article && typeof article === "object") {
      savePending(article.id, "article", article);
    }
  }

  // Раздел "Приемка": адреса из Movement/put/v2.
  function handleMovementResponse(data) {
    const positions = data?.articlePositions;
    if (!Array.isArray(positions)) return;

    positions.forEach((position) => {
      if (position?.address) {
        savePending(position.articleId, "position", position);
      }
    });
  }

  // Раздел "Выдача"
  function handleInboundResponse(data) {
    const address = data?.addressStoragePosition?.address;
    if (!address) return;

    const printData = { text: address };
    const barcode = getBarcodeValue(data);

    if (barcode !== undefined && barcode !== null && barcode !== "") {
      printData.barcode = barcode;
    }

    sendPrintData(printData);
    confirmPlacement();
  }

  function handleNetworkResponse({ method, url, data }) {
    if (method !== "POST") return;

    try {
      const { pathname } = new URL(url, location.origin);

      RESPONSE_HANDLERS[pathname]?.(data);
    } catch {}
  }

  subscribe(handleNetworkResponse);
})();
