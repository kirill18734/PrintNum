// Initializes feature settings only when their schema version changes.
window.PrintNum.featureSettingsReady = (async () => {
  const SETTINGS_VERSION = 2;
  const { banners, autoscripts, hotkeys, qrCodes } = window.PrintNum.config;
  const { getLocal, setLocal } = window.PrintNum.storage;

  try {
    const [currentVersion, isInitialized] = await Promise.all([
      getLocal("settingsVersion"),
      getLocal("isInitialized"),
    ]);

    if (isInitialized === true && currentVersion === SETTINGS_VERSION) return;

    const isFirstRun = isInitialized !== true;
    const settings = [
      { key: "banners", values: banners.map(({ name }) => name), autoOff: false },
      { key: "autoscripts", values: autoscripts.map(({ name }) => name), autoOff: true },
      { key: "hotkeys", values: hotkeys.map(({ name }) => name), autoOff: true },
      { key: "qrCodes", values: qrCodes.map(({ name }) => name), autoOff: true },
    ];

    const storedValues = await Promise.all(
      settings.map(async ({ key }) => ({
        values: await getLocal(key),
        off: await getLocal("off" + key[0].toUpperCase() + key.slice(1)),
      })),
    );

    for (let index = 0; index < settings.length; index += 1) {
      const { key, values, autoOff } = settings[index];
      const offKey = "off" + key[0].toUpperCase() + key.slice(1);
      const stored = storedValues[index];
      const current = Array.isArray(stored.values) ? stored.values : [];
      const currentOff = Array.isArray(stored.off) ? stored.off : [];

      const updatedValues = isFirstRun
        ? [...values]
        : [
            ...current.filter((name) => values.includes(name)),
            ...values.filter((name) => !current.includes(name)),
          ];

      const updatedOff = isFirstRun
        ? (autoOff ? [...values] : [])
        : [
            ...currentOff.filter((name) => updatedValues.includes(name)),
            ...values.filter(
              (name) => !current.includes(name) && autoOff,
            ),
          ];

      await setLocal(key, updatedValues);
      await setLocal(offKey, [...new Set(updatedOff)]);
    }

    await setLocal("settingsVersion", SETTINGS_VERSION);
    await setLocal("isInitialized", true);
  } catch (error) {
    console.error("Settings synchronization failed:", error);
    throw error;
  }
})();
