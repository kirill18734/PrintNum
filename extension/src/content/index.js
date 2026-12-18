// Initializes feature settings only when their schema version changes.
window.PrintNum.featureSettingsReady = (async () => {
  const SETTINGS_VERSION = 1;
  const { banners, autoscripts, hotkeys, qrCodes } = window.PrintNum.config;
  const { getLocal, setLocal } = window.PrintNum.storage;

  try {
    const currentVersion = await getLocal("settingsVersion");
    if (currentVersion === SETTINGS_VERSION) return;

    const settings = {
      banners: banners.map((item) => item.name),
      autoscripts: autoscripts.map((item) => item.name),
      hotkeys: hotkeys.map((item) => item.name),
      qrCodes: qrCodes.map((item) => item.name),
    };

    for (const [key, values] of Object.entries(settings)) {
      const offKey = "off" + key[0].toUpperCase() + key.slice(1);
      let current = await getLocal(key);
      let currentOff = await getLocal(offKey);

      // Migrate the old confirmation hotkey from autoscripts to hotkeys.
      if (key === "hotkeys" && !Array.isArray(current)) {
        const confirmName = "Подтверждение выдачи (2x Enter)";
        current = values.includes(confirmName) ? [confirmName] : [];
        currentOff = (await getLocal("offAutoscripts")) || [];
        currentOff = currentOff.includes(confirmName) ? [confirmName] : [];
      }

      current = Array.isArray(current) ? current : [];
      currentOff = Array.isArray(currentOff) ? currentOff : [];

      const updatedOff = [
        ...currentOff.filter((name) => values.includes(name)),
        ...values.filter((name) => !current.includes(name)),
      ];

      await setLocal(key, values);
      await setLocal(offKey, [...new Set(updatedOff)]);
    }

    await setLocal("settingsVersion", SETTINGS_VERSION);
  } catch (error) {
    console.error("Settings synchronization failed:", error);
    throw error;
  }
})();