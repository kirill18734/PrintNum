// Назначение: автоматическое подтверждение размещения товара.
(async function () {
  const { autoscripts, TEXT } = window.PrintNum.config;
  const { getLocal: get_local_storage } = window.PrintNum.storage;
  const { waitForElement: waitLoadElement } = window.PrintNum.dom;

  let isRunning = false;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function runScript() {
    if (isRunning) return;
    isRunning = true;

    try {

      const command = autoscripts?.find(
        (item) => item.id == "confirm-placement",
      );
      if (!command) return;

      const offAutoscripts = (await get_local_storage("offAutoscripts")) || [];
      if (offAutoscripts.includes(command.name)) return;

      const btn = await waitLoadElement("button", TEXT.confirmPlacement);
      if (btn) {
        btn.click();
        await sleep(200);
      }
    } catch (err) {
      console.error(err);
    } finally {
      isRunning = false;
    }
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.confirmPlacement = { runScript };
})();
