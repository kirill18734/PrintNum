// Назначение: управление аккордеонами и переключателями функций в окне расширения.
// Shared HTTP helpers for requests to the local service.
(function () {
  window.PrintNum = window.PrintNum || {};

  window.PrintNum.accordionManager = {
    states: new Map(),

    init() {
      // Обработка кнопки просмотра PDF (с защитой от открытия аккордеона)
      document.getElementById("print-pdf")?.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        window.PrintNum.utils.openLink("/assets/qrCodes.pdf");
      });

      document.querySelectorAll(".sub-accordion").forEach((accordion) => {
        const storageKey = accordion.id;
        if (!storageKey) return;

        const state = {
          accordion,
          storageKey,
          offStorageKey: window.PrintNum.utils.getOffStorageKey(storageKey),
          items: [],
          offItems: [],
          loaded: false,
          loading: false,
          saveQueue: Promise.resolve(),
          pendingSnapshots: new Set(),
          externalChangesDuringLoad: new Set(),
          buttons: new Map(),
          globalButton: accordion.querySelector(".global-toggle-btn"),
          buttonsContainer: accordion.querySelector(".buttons-list"),
        };

        this.states.set(storageKey, state);

        accordion.addEventListener("toggle", () => {
          if (accordion.open) this.loadAccordion(state);
        });
        state.globalButton?.addEventListener("click", () => {
          this.toggleAll(state);
        });

        // Поддерживаем интерфейс сразу, если аккордеон открыт изначально.
        if (accordion.open) this.loadAccordion(state);
      });

      // Одно общее отслеживание внешних изменений для всех аккордеонов.
      if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName !== "local") return;

          this.states.forEach((state) => {
            const itemsChange = changes[state.storageKey];
            const offChange = changes[state.offStorageKey];

            if (itemsChange) {
              if (state.loading) {
                state.externalChangesDuringLoad.add(state.storageKey);
              }
              const nextItems = this.normalizeList(itemsChange.newValue);
              if (!this.sameList(state.items, nextItems)) {
                state.items = nextItems;
                if (state.loaded) this.renderItems(state);
              }
            }

            if (offChange) {
              if (state.loading) {
                state.externalChangesDuringLoad.add(state.offStorageKey);
              }
              const nextOffItems = this.normalizeList(offChange.newValue);
              const snapshot = JSON.stringify(nextOffItems);

              // Собственное сохранение уже отражено в локальном кэше.
              if (state.pendingSnapshots.has(snapshot)) return;

              if (!this.sameList(state.offItems, nextOffItems)) {
                state.offItems = nextOffItems;
                if (state.loaded) this.updateAccordionUI(state);
              }
            }
          });
        });
      }
    },

    normalizeList(value) {
      return Array.isArray(value) ? [...value] : [];
    },

    sameList(first, second) {
      return JSON.stringify(first) === JSON.stringify(second);
    },

    loadAccordion(state) {
      if (state.loading || state.loaded) return;
      if (typeof chrome === "undefined" || !chrome.storage?.local) return;

      state.loading = true;
      chrome.storage.local.get(
        [state.storageKey, state.offStorageKey],
        (result) => {
          state.loading = false;
          if (!state.externalChangesDuringLoad.has(state.storageKey)) {
            state.items = this.normalizeList(result[state.storageKey]);
          }
          if (!state.externalChangesDuringLoad.has(state.offStorageKey)) {
            state.offItems = this.normalizeList(result[state.offStorageKey]);
          }
          state.externalChangesDuringLoad.clear();
          state.loaded = true;
          this.renderItems(state);
        },
      );
    },

    renderItems(state) {
      if (!state.buttonsContainer) return;

      state.buttons.clear();
      state.buttonsContainer.replaceChildren();

      const uniqueItems = [...new Set(state.items)];
      uniqueItems.forEach((itemText) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = itemText;
        button.addEventListener("click", () => {
          this.toggleItem(state, itemText);
        });
        state.buttons.set(itemText, button);
        state.buttonsContainer.appendChild(button);
      });

      this.updateAccordionUI(state);
    },

    toggleItem(state, itemText) {
      const isOff = state.offItems.includes(itemText);
      state.offItems = isOff
        ? state.offItems.filter((item) => item !== itemText)
        : [...state.offItems, itemText];

      // Мгновенно обновляем только затронутую кнопку и общие элементы.
      this.updateAccordionUI(state);
      this.saveOffItems(state);
    },

    toggleAll(state) {
      const uniqueItems = [...new Set(state.items)];
      if (!uniqueItems.length) return;

      const itemsForStatusCount =
        state.storageKey === "returns" ? state.items : uniqueItems;
      const disabledCount = itemsForStatusCount.filter((item) =>
        state.offItems.includes(item),
      ).length;
      const shouldEnableAll =
        disabledCount >= itemsForStatusCount.length / 2;

      if (shouldEnableAll) {
        state.offItems = state.offItems.filter(
          (item) => !uniqueItems.includes(item),
        );
      } else {
        const nextOffItems = new Set(state.offItems);
        uniqueItems.forEach((item) => nextOffItems.add(item));
        state.offItems = [...nextOffItems];
      }

      this.updateAccordionUI(state);
      this.saveOffItems(state);
    },

    updateAccordionUI(state) {
      state.buttons.forEach((button, itemText) => {
        const isOff = state.offItems.includes(itemText);
        button.className = isOff
          ? "status-toggle inactive"
          : "status-toggle active";
      });

      const uniqueItems = [...new Set(state.items)];
      const itemsForStatusCount =
        state.storageKey === "returns" ? state.items : uniqueItems;
      const disabledCount = itemsForStatusCount.filter((item) =>
        state.offItems.includes(item),
      ).length;
      const shouldEnableAll =
        itemsForStatusCount.length > 0 &&
        disabledCount >= itemsForStatusCount.length / 2;

      if (state.globalButton) {
        state.globalButton.className = "global-toggle-btn";
        if (shouldEnableAll) {
          state.globalButton.classList.add("enable-mode");
          state.globalButton.textContent = "⚡ Включить все";
        } else {
          state.globalButton.classList.add("disable-mode");
          state.globalButton.textContent = "🛑 Отключить все";
        }
        state.globalButton.disabled = uniqueItems.length === 0;
      }

      if (state.storageKey === "returns") {
        this.updateReturnsCounters(state, disabledCount);
      }
    },

    updateReturnsCounters(state, disabledCount) {
      const container = state.globalButton?.parentNode;
      if (!container) return;

      let totalBadge = container.querySelector(".returns-count-badge");
      let statusBadge = container.querySelector(".returns-status-count");

      if (!totalBadge) {
        totalBadge = document.createElement("span");
        totalBadge.className = "returns-count-badge";
        container.insertBefore(totalBadge, state.globalButton);
      }
      if (!statusBadge) {
        statusBadge = document.createElement("span");
        statusBadge.className = "returns-status-count";
        container.insertBefore(statusBadge, state.globalButton);
      }

      totalBadge.textContent = `Всего в списке: ${state.items.length}`;
      statusBadge.textContent =
        `Включено: ${state.items.length - disabledCount} · Выключено: ${disabledCount}`;
    },

    saveOffItems(state) {
      if (typeof chrome === "undefined" || !chrome.storage?.local) return;

      const snapshot = [...state.offItems];
      const snapshotKey = JSON.stringify(snapshot);
      state.pendingSnapshots.add(snapshotKey);

      // Последовательно сохраняем снимки, чтобы старый запрос не перезаписал новый.
      state.saveQueue = state.saveQueue
        .catch(() => {})
        .then(
          () =>
            new Promise((resolve) => {
              chrome.storage.local.set(
                { [state.offStorageKey]: snapshot },
                () => {
                  state.pendingSnapshots.delete(snapshotKey);
                  if (chrome.runtime?.lastError) {
                    console.error(
                      "Не удалось сохранить настройки аккордеона:",
                      chrome.runtime.lastError.message,
                    );
                  }
                  resolve();
                },
              );
            }),
        );
    },
  };

  // Главная точка входа. Запускается при полной сборке DOM дерева
  document.addEventListener("DOMContentLoaded", () => {
    window.PrintNum.statusManager.init();
    window.PrintNum.accordionManager.init();

    // Обработчик для кнопки Telegram
    document.getElementById("btn-telegram")?.addEventListener("click", () => {
      window.PrintNum.utils.openLink("https://t.me/printnum");
    });

    // Обработчик для кнопки GitHub (Документация)
    document.getElementById("btn-github")?.addEventListener("click", () => {
      window.PrintNum.utils.openLink(
        "https://github.com/kirill18734/PrintNum/tree/main/extension",
      );
    });
  });
})();
