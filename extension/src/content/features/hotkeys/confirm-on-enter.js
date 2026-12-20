// Назначение: обработка двойного нажатия Enter для подтверждения выдачи.
(async () => {
  await window.PrintNum.featureSettingsReady;
  const { TEXT, hotkeys } = window.PrintNum.config;
  const { waitForElement } = window.PrintNum.dom;
  const { listen } = window.PrintNum.keyboard;
  const { getLocal } = window.PrintNum.storage;
  const command = hotkeys.find((item) => item.id === "confirm");
  let lastEnter = 0;
  let confirming = false;

  async function run() {
    if (!command || confirming) return;
    const disabled = (await getLocal("offHotkeys")) || [];
    if (disabled.includes(command.name)) return;

    confirming = true;
    try {
      const button = await waitForElement("button", TEXT.confirm, "", document, 500);
      button?.click();
    } finally {
      confirming = false;
    }
  }

  listen((event) => {
    if (event.repeat) return;
    if (!command || !location.pathname.startsWith(command.path)) {
      lastEnter = 0;
      return;
    }
    const now = Date.now();
    if (now - lastEnter < 500) {
      lastEnter = 0;
      run();
    } else lastEnter = now;
  }, "Enter");
})();
