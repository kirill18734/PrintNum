// Initializes and synchronizes extension feature settings in local storage.
window.PrintNum.featureSettingsReady = (async function () {
  const { banners, autoscripts, hotkeys, qrCodes } = window.PrintNum.config;
  const { getLocal, setLocal } = window.PrintNum.storage;

  try {
    const names = {
      banners: banners.map((item) => item.name),
      autoscripts: autoscripts.map((item) => item.name),
      hotkeys: hotkeys.map((item) => item.name),
      qrCodes: qrCodes.map((item) => item.name),
    };
    const initialized = await getLocal("isInitialized");
    if (!initialized) {
      await setLocal("isInitialized", true);
      for (const [key, values] of Object.entries(names)) {
        await setLocal(key, values);
        await setLocal("off" + key[0].toUpperCase() + key.slice(1),
          key === "banners" ? [] : values);
      }
      return;
    }

    const keys = ["banners","offBanners","autoscripts","offAutoscripts",
      "hotkeys","offHotkeys","qrCodes","offQrCodes"];
    const stored = {};
    for (const key of keys) stored[key] = await getLocal(key);

    const sync = (current, target) => {
      const result = Array.isArray(current)
        ? current.filter((value) => target.includes(value)) : [];
      for (const value of target) if (!result.includes(value)) result.push(value);
      return result;
    };
    const syncOff = (current, target, previous, disableNew = true) => {
      const result = Array.isArray(current)
        ? current.filter((value) => target.includes(value)) : [];
      if (disableNew) {
        const old = Array.isArray(previous) ? previous : [];
        for (const value of target)
          if (!old.includes(value) && !result.includes(value)) result.push(value);
      }
      return result;
    };
    const changed = (a,b) => !Array.isArray(a) || a.length !== b.length ||
      b.some((v) => !a.includes(v));

    const next = {};
    for (const key of Object.keys(names)) next[key] = sync(stored[key], names[key]);
    next.offBanners = syncOff(stored.offBanners,names.banners,stored.banners,false);
    next.offAutoscripts = syncOff(stored.offAutoscripts,names.autoscripts,stored.autoscripts);
    next.offQrCodes = syncOff(stored.offQrCodes,names.qrCodes,stored.qrCodes);

    const confirmName = "Подтверждение выдачи (2x Enter)";
    const payAgainName = "Повторить оплату (2x Enter)";
    if (!Array.isArray(stored.hotkeys)) {
      next.offHotkeys = [];
      if ((stored.offAutoscripts || []).includes(confirmName))
        next.offHotkeys.push(confirmName);
      next.offHotkeys.push(payAgainName);
    } else {
      next.offHotkeys = syncOff(stored.offHotkeys,names.hotkeys,stored.hotkeys);
    }

    for (const [key,value] of Object.entries(next))
      if (changed(stored[key],value)) await setLocal(key,value);
  } catch (error) {
    console.error(error);
  }
})();