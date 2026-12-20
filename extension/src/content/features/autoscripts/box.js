// Назначение: автоматический выбор ячеек КТЯ и перенос их в перевозку.
(async function () {
  const { SELECTOR, TEXT, autoscripts } = window.PrintNum.config;
  const { getLocal: get_local_storage } = window.PrintNum.storage;
  const { waitForElement: waitLoadElement } = window.PrintNum.dom;
  const { subscribe } = window.PrintNum.navigation;
  const { subscribe: subscribeStorage } = window.PrintNum.storageEvents;

  let isRunning = false;
  const autoscriptBox = autoscripts.find((item) => item.id == "box");

  async function runScript() {
    if (!location.href.includes(autoscriptBox.path)) return;

    if (isRunning) return;
    isRunning = true;

    try {
      const offAutoscripts = (await get_local_storage("offAutoscripts")) || [];
      if (offAutoscripts.includes(autoscriptBox.name)) return null;

      const titleReturns = await waitLoadElement(SELECTOR.returnTitle);
      if (!titleReturns) return null;

      const container = await waitLoadElement(SELECTOR.returns);
      if (!container || !container.textContent.startsWith("Проверьте раздел"))
        return null;
      const firstItem = await waitLoadElement(SELECTOR.returnItem);
      if (!firstItem) return null;
      container.querySelectorAll(SELECTOR.returnItem).forEach((item) => {
        if (!item?.textContent?.includes("КТЯ")) return;
        const checkbox = item.querySelector(SELECTOR.boxes);
        if (checkbox && !checkbox.checked) {
          checkbox.click();
        }
      });

      const btn = await waitLoadElement("button", TEXT.move);
      if (!btn) return;

      btn.click();
    } catch (err) {
      console.error(err);
    } finally {
      isRunning = false;
    }
  }
  subscribe(runScript);

  function handleStorageChange(changes) {
    if (changes.offAutoscripts) {
      runScript();
    }
  }
  subscribeStorage(handleStorageChange);
})();
