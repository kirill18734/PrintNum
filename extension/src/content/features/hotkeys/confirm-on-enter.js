// Handles double-Enter actions on order pages.
(async () => {
  await window.PrintNum.featureSettingsReady;
  const { TEXT, hotkeys } = window.PrintNum.config;
  const { waitForElement } = window.PrintNum.dom;
  const { listen } = window.PrintNum.keyboard;
  const { getLocal } = window.PrintNum.storage;
  const confirm = hotkeys.find((item) => item.id === "confirm");
  const payAgain = hotkeys.find((item) => item.id === "pay-again");
  let lastEnter = 0, confirming = false;

  async function run(command, buttonText) {
    if (!command) return;
    const disabled = (await getLocal("offHotkeys")) || [];
    if (disabled.includes(command.name)) return;
    if (buttonText === TEXT.confirm && confirming) return;
    if (buttonText === TEXT.confirm) confirming = true;
    try {
      const button = await waitForElement("button", buttonText, "", document, 500);
      button?.click();
    } finally {
      if (buttonText === TEXT.confirm) confirming = false;
    }
  }

  listen(async (event) => {
    if (event.repeat) return;
    if (!location.pathname.startsWith((confirm || payAgain).path)) {
      lastEnter = 0;
      return;
    }
    const now = Date.now();
    if (now - lastEnter < 500) {
      lastEnter = 0;
      await Promise.all([run(confirm, TEXT.confirm), run(payAgain, TEXT.payAgain)]);
    } else lastEnter = now;
  }, "Enter");
})();
