// отправка ячеек на локальный сервер
(async function () {
  const { PATH } = window.PrintNum.config;
  const { subscribe } = window.PrintNum.network;
  const { runScript: confirmPlacement } = window.PrintNum.confirmPlacement;

  const MATCH_TIMEOUT_MS = 2000;
  const pendingArticles = new Map();
  const pendingPositions = new Map();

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

  function addPending(map, id, value) {
    const key = String(id);
    const entries = map.get(key) || [];
    const entry = { value, timer: null };

    entry.timer = setTimeout(() => {
      const current = map.get(key);
      if (!current) return;

      const index = current.indexOf(entry);
      if (index !== -1) current.splice(index, 1);
      if (current.length === 0) map.delete(key);
    }, MATCH_TIMEOUT_MS);

    entries.push(entry);
    map.set(key, entries);
  }

  function takePending(map, id) {
    const key = String(id);
    const entries = map.get(key);
    if (!entries?.length) return null;

    const entry = entries.shift();
    clearTimeout(entry.timer);
    if (entries.length === 0) map.delete(key);
    return entry.value;
  }

  function matchArticle(article) {
    const id = article?.id;
    if (id === undefined || id === null || id === "") return;

    const position = takePending(pendingPositions, id);
    if (position) {
      printMatchedPair(article, position);
      return;
    }

    addPending(pendingArticles, id, article);
  }

  function matchPosition(position) {
    const id = position?.articleId;
    if (id === undefined || id === null || id === "") return;

    const article = takePending(pendingArticles, id);
    if (article) {
      printMatchedPair(article, position);
      return;
    }

    if (position.address) {
      addPending(pendingPositions, id, position);
    }
  }

  function printMatchedPair(article, position) {
    if (!position?.address) return;

    const printData = { text: position.address };
    const barcode = article?.barcode;

    if (barcode !== undefined && barcode !== null && barcode !== "") {
      printData.barcode = barcode;
    }

    sendPrintData(printData);
  }

  // Раздел "Приемка": идентификатор и ШК из GetResolveEntity.
  function handleResolveEntityResponse(data) {
    const article = data?.article;
    if (!article || typeof article !== "object") return;

    matchArticle(article);
  }

  // Раздел "Приемка": адреса из Movement/put/v2.
  function handleMovementResponse(data) {
    const positions = data?.articlePositions;
    if (!Array.isArray(positions)) return;

    positions.forEach(matchPosition);
  }

  // Раздел "Выдача"
  function handleInboundResponse(data) {
    const address = data?.addressStoragePosition?.address;
    const articleId = data?.articleId;

    if (!address) return;

    const printData = { text: address };
    if (articleId !== undefined && articleId !== null && articleId !== "") {
      printData.barcode = articleId;
    }

    sendPrintData(printData);
    confirmPlacement();
  }

  function handleNetworkResponse({ method, url, data }) {
    try {
      const { pathname } = new URL(url, location.origin);
      if (!RESPONSE_HANDLERS[pathname]) return;

      // Resolver may be requested with GET or POST; existing handlers remain POST-only.
      if (pathname !== PATH.resolveEntityApi && method !== "POST") return;

      RESPONSE_HANDLERS[pathname](data);
    } catch {}
  }

  subscribe(handleNetworkResponse);
})();
