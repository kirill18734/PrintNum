// Назначение: единая логика всех аккордеонов popup.
(function () {
  const { storage, utils } = window.PrintNum.popup;
  const states = new Map();
  const loading = new Set();
  const loadChanges = new Map();
  const saveQueues = new Map();

  function normalize(value) {
    return Array.isArray(value) ? [...value] : [];
  }

  function sameList(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  function getAccordion(id) {
    return document.getElementById(id);
  }

  function updateCounters(state, id, disabledCount) {
    if (id !== "returns") return;

    const globalButton = getAccordion(id)?.querySelector(".global-toggle-btn");
    if (!globalButton) return;

    const container = globalButton.parentNode;
    let total = container.querySelector(".returns-count-badge");
    let status = container.querySelector(".returns-status-count");

    if (!total) {
      total = document.createElement("span");
      total.className = "returns-count-badge";
      container.insertBefore(total, globalButton);
    }
    if (!status) {
      status = document.createElement("span");
      status.className = "returns-status-count";
      container.insertBefore(status, globalButton);
    }

    total.textContent = `Всего в списке: ${state.items.length}`;
    status.textContent =
      `Включено: ${state.items.length - disabledCount} · Выключено: ${disabledCount}`;
  }

  function updateUI(state, id, changedItem) {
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

    const countItems = id === "returns" ? state.items : [...new Set(state.items)];
    const disabledCount = countItems.filter((item) => state.offItems.includes(item)).length;
    const shouldEnableAll =
      countItems.length > 0 && disabledCount >= countItems.length / 2;
    const globalButton = getAccordion(id)?.querySelector(".global-toggle-btn");

    if (globalButton) {
      globalButton.classList.toggle("enable-mode", shouldEnableAll);
      globalButton.classList.toggle("disable-mode", !shouldEnableAll);
      globalButton.textContent = shouldEnableAll
        ? "⚡ Включить все"
        : "🛑 Отключить все";
      globalButton.disabled = state.items.length === 0;
    }

    updateCounters(state, id, disabledCount);
  }

  function render(state, id) {
    const container = getAccordion(id)?.querySelector(".buttons-list");
    if (!container) return;

    state.buttons.clear();
    container.replaceChildren();

    [...new Set(state.items)].forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "status-toggle";
      button.textContent = item;
      button.addEventListener("click", () => toggleItem(state, id, item));
      state.buttons.set(item, button);
      container.appendChild(button);
    });

    updateUI(state, id);
  }

  function save(state, id) {
    const snapshot = [...state.offItems];
    const offKey = utils.getOffStorageKey(id);
    const queue = (saveQueues.get(id) || Promise.resolve())
      .catch(() => {})
      .then(() => storage.set(offKey, snapshot))
      .catch((error) => console.error("Не удалось сохранить настройки:", error));

    saveQueues.set(id, queue);
  }

  function toggleItem(state, id, item) {
    state.offItems = state.offItems.includes(item)
      ? state.offItems.filter((value) => value !== item)
      : [...state.offItems, item];

    updateUI(state, id, item);
    save(state, id);
  }

  function toggleAll(state, id) {
    const items = [...new Set(state.items)];
    if (!items.length) return;

    const countItems = id === "returns" ? state.items : items;
    const disabledCount = countItems.filter((item) => state.offItems.includes(item)).length;

    if (disabledCount >= countItems.length / 2) {
      state.offItems = state.offItems.filter((item) => !items.includes(item));
    } else {
      state.offItems = [...new Set([...state.offItems, ...items])];
    }

    updateUI(state, id);
    save(state, id);
  }

  async function load(state, id) {
    if (loading.has(id) || state.loaded) return;

    loading.add(id);
    loadChanges.set(id, new Set());
    const offKey = utils.getOffStorageKey(id);

    try {
      const values = await storage.get([id, offKey]);
      const changed = loadChanges.get(id);

      if (!changed.has(id)) state.items = normalize(values[id]);
      if (!changed.has(offKey)) state.offItems = normalize(values[offKey]);

      state.loaded = true;
      render(state, id);
    } catch (error) {
      console.error(`Не удалось загрузить аккордеон ${id}:`, error);
    } finally {
      loading.delete(id);
      loadChanges.delete(id);
    }
  }

  function init() {
    document.querySelectorAll(".sub-accordion").forEach((accordion) => {
      const id = accordion.id;
      if (!id) return;

      const state = {
        items: [],
        offItems: [],
        loaded: false,
        buttons: new Map(),
      };

      states.set(id, state);
      accordion.addEventListener("toggle", () => {
        if (accordion.open) load(state, id);
      });
      accordion.querySelector(".global-toggle-btn")?.addEventListener("click", () => {
        toggleAll(state, id);
      });
    });

    storage.subscribe((changes) => {
      states.forEach((state, id) => {
        const offKey = utils.getOffStorageKey(id);
        const itemsChange = changes[id];
        const offChange = changes[offKey];

        if (itemsChange) {
          loadChanges.get(id)?.add(id);
          const nextItems = normalize(itemsChange.newValue);
          if (!sameList(state.items, nextItems)) {
            state.items = nextItems;
            if (state.loaded) render(state, id);
          }
        }

        if (offChange) {
          loadChanges.get(id)?.add(offKey);
          const nextOff = normalize(offChange.newValue);
          if (!sameList(state.offItems, nextOff)) {
            state.offItems = nextOff;
            if (state.loaded) updateUI(state, id);
          }
        }
      });
    });

    states.forEach((state, id) => {
      if (getAccordion(id)?.open) load(state, id);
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
