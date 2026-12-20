// Назначение: автоматический выбор причины отсутствия упаковки Ozon.
(async function () {
  const { autoscripts } = window.PrintNum.config;
  const { getLocal: get_local_storage } = window.PrintNum.storage;
  const { waitForElement: waitLoadElement } = window.PrintNum.dom;
  const { subscribe } = window.PrintNum.navigation;

  let isRunning = false;
  let observerPackage = null;
  const autoscriptPackage = autoscripts.find((item) => item.id == "package");

  async function runScript() {
    if (isRunning) return;
    isRunning = true;

    let clicked = false;

    try {
      const offAutoscripts = (await get_local_storage("offAutoscripts")) || [];
      if (offAutoscripts.includes(autoscriptPackage.name)) return;

      const label = await waitLoadElement(
        "label",
        autoscriptPackage.name,
        "",
        document,
        5000,
        true,
      );

      if (!label) return;

      const radio = await waitLoadElement(
        '[type="radio"]',
        "",
        "",
        label,
        3000,
      );

      if (radio && !radio.checked) {
        radio.click();
        clicked = true;
        return;
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (clicked) {
        setTimeout(() => {
          isRunning = false;
        }, 300);
      } else {
        isRunning = false;
      }
    }
  }

  function resetState() {
    if (observerPackage) {
      observerPackage.disconnect();
      observerPackage = null;
    }
  }

  function toggleState() {
    resetState();

    if (!location.pathname.includes(autoscriptPackage.path)) {
      return;
    }

    observerPackage = new MutationObserver(() => runScript());
    observerPackage.observe(document.body, {
      childList: true,
      subtree: true,
    });
    runScript();
  }

  subscribe(toggleState);
})();
