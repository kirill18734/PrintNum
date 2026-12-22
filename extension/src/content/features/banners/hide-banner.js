// Назначение: управление видимостью баннеров на страницах Ozon.
(async function () {
  const { banners } = window.PrintNum.config;
  const { getLocal: get_local_storage } = window.PrintNum.storage;
  const { waitForElement: waitLoadElement } = window.PrintNum.dom;
  const { subscribe } = window.PrintNum.navigation;
  const { subscribe: subscribeStorage } = window.PrintNum.storageEvents;
  const runningTasks = new Set();

  async function runScript(bannerConfig, offBannersList) {
    const { name, selector } = bannerConfig;
    if (runningTasks.has(selector)) return;
    runningTasks.add(selector);

    try {
      const bannerElement = await waitLoadElement(selector);
      if (!bannerElement) return;
      const shouldHide = !offBannersList.includes(name);
      if (shouldHide && bannerElement.style.display !== "none") {
        bannerElement.style.display = "none";
      } else if (!shouldHide && bannerElement.style.display === "none") {
        bannerElement.style.display = "";
      }
    } catch (err) {
      console.error(err);
    } finally {
      runningTasks.delete(selector);
    }
  }

  async function toggleState() {
    const currentPath = location.pathname;
    const activeConfigs = banners.filter((item) =>
      currentPath.startsWith(item.path),
    );
    if (!activeConfigs.length) return;
    const offBanners = (await get_local_storage("offBanners")) || [];
    activeConfigs.forEach((config) => {
      runScript(config, offBanners);
    });
  }
  subscribe(toggleState);

  function handleStorageChange(changes) {
    if (changes.offBanners) {
      toggleState();
    }
  }
  subscribeStorage(handleStorageChange);
})();
