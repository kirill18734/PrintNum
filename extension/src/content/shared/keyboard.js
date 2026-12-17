// Shares one keyboard listener between scanner input and registered key handlers.
(function () {
  const scannerListeners = [];
  const keyListeners = [];
  const SCANNER_MAX_INTERVAL = 100;
  const SCANNER_RESET_TIMEOUT = 500;
  let scanBuffer = "";
  let resetTimeout = null;
  let lastCharacterAt = 0;

  function resetScanBuffer() {
    scanBuffer = "";
    lastCharacterAt = 0;
    if (resetTimeout) clearTimeout(resetTimeout);
    resetTimeout = null;
  }

  function listen(listener, key = null) {
    if (key) keyListeners.push({ listener, key });
    else scannerListeners.push(listener);
  }

  window.addEventListener("keydown", (event) => {
    keyListeners.forEach(({ listener, key }) => {
      if (event.key === key) listener(event);
    });

    if (event.key.length === 1) {
      const now = Date.now();
      if (lastCharacterAt && now - lastCharacterAt > SCANNER_MAX_INTERVAL) {
        scanBuffer = "";
      }
      lastCharacterAt = now;
      scanBuffer += event.key;

      if (resetTimeout) clearTimeout(resetTimeout);
      resetTimeout = setTimeout(resetScanBuffer, SCANNER_RESET_TIMEOUT);
      return;
    }

    if (event.key === "Enter") {
      const isScannerInput =
        scanBuffer.length > 0 &&
        lastCharacterAt > 0 &&
        Date.now() - lastCharacterAt <= SCANNER_RESET_TIMEOUT;

      if (isScannerInput) {
        scannerListeners.forEach((listener) => listener(scanBuffer));
      }
      resetScanBuffer();
      return;
    }

    if (event.key !== "Shift" && event.key !== "Control" && event.key !== "Alt") {
      resetScanBuffer();
    }
  }, true);

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.keyboard = { listen };
})();
