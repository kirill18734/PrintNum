// Назначение: единая логика всех аккордеонов popup.
(function () {
  const { storage, utils } = window.PrintNum.popup;
  const states = new Map();

  function normalize(value) {
    return Array.isArray(value) ? [...value] : [];
  }

  function sameList(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  function updateCounters(state, disabledCount) {
    if (state.id !== "returns" || !state.globalButton) return;

    const container = state.globalButton.parentNode;
    let total = container.querySelector(".returns-count-badge");
    let status = container.querySelector(".returns-status-count");

    if (!total) {
      total = document.createElement("span");
      total.className = "returns-count-badge";
      container.insertBefore(total, state.globalButton);
    }
    if (!status) {
      status = document.createElement("span");
      status.className = "returns-status-count";
      container.insertBefore(status, state.globalButton);
    }

    total.textContent = `Всего в списке: ${state.items.length}`;
    status.textContent =
      `Включено: ${state.items.length - disabledCount} · Выключено: ${disabledCount}`;
  }

  function updateUI(state, changedItem) {
    if (changedItem !== undefined) {
      const button = state.buttons.get(changedItem);
      if (button) {
        const isOff = state.offItems.includes(changedItem);
        button.classList.toggle("inactive", isOff);
        button.classList.toggle("active", !isOff);
      }
    } else {
      state.buttons.forEach((button, item) => {
        const isOff = state.offItems.includes(item);
        button.classList.toggle("inactive", isOff);
        button.classList.toggle("active", !isOff);
      });
    }

    const countItems = state.id === "returns" ? state.items : [...new Set(state.items)];
    const disabledCount = countItems.filter((item) => state.offItems.includes(item)).length;
    const shouldEnableAll =
      countItems.length > 0 && disabledCount >= countItems.length / 2;

    if (state.globalButton) {
      state.globalButton.classList.toggle("enable-mode", shouldEnableAll);
      state.globalButton.classList.toggle("disable-mode", !shouldEnableAll);
      state.globalButton.textContent = shouldEnableAll
        ? "⚡ Включить все"
        : "🛑 Отключить все";
      state.globalButton.disabled = state.items.length === 0;
    }

    updateCounters(state, disabledCount);
  }

  function render(state) {
    state.buttons.clear();
    state.container.replaceChildren();

    [...new Set(state.items)].forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "status-toggle";
      button.textContent = item;
      button.addEventListener("click", () => toggleItem(state, item));
      state.buttons.set(item, button);
      state.container.appendChild(button);
    });

    updateUI(state);
  }

  function save(state) {
    const snapshot = [...state.offItems];
    state.saveQueue = state.saveQueue
      .catch(() => {})
      .then(() => storage.set(state.offKey, snapshot))
      .catch((error) => console.error("Не удалось сохранить настройки:", error));
  }

  function toggleItem(state, item) {
    state.offItems = state.offItems.includes(item)
      ? state.offItems.filter((value) => value !== item)
      : [...state.offItems, item];

    updateUI(state, item);
    save(state);
  }

  function toggleAll(state) {
    const items = [...new Set(state.items)];
    if (!items.length) return;

    const countItems = state.id === "returns" ? state.items : items;
    const disabledCount = countItems.filter((item) => state.offItems.includes(item)).length;

    if (disabledCount >= countItems.length / 2) {
      state.offItems = state.offItems.filter((item) => !items.includes(item));
    } else {
      state.offItems = [...new Set([...state.offItems, ...items])];
    }

    updateUI(state);
    save(state);
  }

  async function load(state) {
    if (state.loading || state.loaded) return;
    state.loading = true;
    state.changedDuringLoad.clear();

    try {
      const values = await storage.get([state.id, state.offKey]);
      if (!state.changedDuringLoad.has(state.id)) {
        state.items = normalize(values[state.id]);
      }
      if (!state.changedDuringLoad.has(state.offKey)) {
        state.offItems = normalize(values[state.offKey]);
      }
      state.loaded = true;
      render(state);
    } catch (error) {
      console.error(`Не удалось загрузить аккордеон ${state.id}:`, error);
    } finally {
      state.loading = false;
      state.changedDuringLoad.clear();
    }
  }

  function init() {
    document.querySelectorAll(".sub-accordion").forEach((accordion) => {
      if (!accordion.id) return;

      const state = {
        id: accordion.id,
        offKey: utils.getOffStorageKey(accordion.id),
        items: [],
        offItems: [],
        loaded: false,
        loading: false,
        changedDuringLoad: new Set(),
        saveQueue: Promise.resolve(),
        buttons: new Map(),
        container: accordion.querySelector(".buttons-list"),
        globalButton: accordion.querySelector(".global-toggle-btn"),
      };

      states.set(state.id, state);
      accordion.addEventListener("toggle", () => {
        if (accordion.open) load(state);
      });
      state.globalButton?.addEventListener("click", () => toggleAll(state));
      if (accordion.open) load(state);
    });

    storage.subscribe((changes) => {
      states.forEach((state) => {
        const itemsChange = changes[state.id];
        const offChange = changes[state.offKey];

        if (itemsChange) {
          if (state.loading) state.changedDuringLoad.add(state.id);
          const nextItems = normalize(itemsChange.newValue);
          if (!sameList(state.items, nextItems)) {
            state.items = nextItems;
            if (state.loaded) render(state);
          }
        }

        if (offChange) {
          if (state.loading) state.changedDuringLoad.add(state.offKey);
          const nextOff = normalize(offChange.newValue);
          if (!sameList(state.offItems, nextOff)) {
            state.offItems = nextOff;
            if (state.loaded) updateUI(state);
          }
        }
      });
    });

    document.getElementById("print-pdf")?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      utils.openLink("/assets/qrCodes.pdf");
    });
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.accordions = { init };
})();
