// Назначение: единая логика всех аккордеонов popup.
(function () {
  const { storage, utils } = window.PrintNum.popup;
  const states = new Map();

  // Нормализуем данные из storage: списки всегда представлены массивами.
  function normalize(value) {
    return Array.isArray(value) ? [...value] : [];
  }

  // Сравнение списков позволяет не перерисовывать интерфейс без реального изменения данных.
  function sameList(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  // Для аккордеона возвратов показываем общее количество элементов и их активное/неактивное состояние.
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

  // Обновляет только нужную кнопку либо весь список, а также состояние общей кнопки.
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

  // Создаёт кнопки для уникальных элементов и связывает их с переключением состояния.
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

  // Сериализует записи одного состояния, чтобы быстрые переключения не перезаписывали друг друга.
  function save(state) {
    const snapshot = [...state.offItems];
    state.saveQueue = state.saveQueue
      .catch(() => {})
      .then(() => storage.set(state.offKey, snapshot))
      .catch((error) => console.error("Не удалось сохранить настройки:", error));
  }

  // Переключает один элемент, сразу обновляет интерфейс и ставит сохранение в очередь.
  function toggleItem(state, item) {
    state.offItems = state.offItems.includes(item)
      ? state.offItems.filter((value) => value !== item)
      : [...state.offItems, item];

    updateUI(state, item);
    save(state);
  }

  // Включает или отключает весь список; порог в половину элементов определяет направление действия.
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

  // Загружает данные при первом открытии; изменения, пришедшие во время запроса, имеют приоритет.
  async function load(state) {
    if (state.loading || state.loaded) return;
    state.loading = true;

    try {
      const values = await storage.get([state.id, state.offKey]);
      if (!state.itemsChangedDuringLoad) state.items = normalize(values[state.id]);
      if (!state.offChangedDuringLoad) state.offItems = normalize(values[state.offKey]);
      state.loaded = true;
      render(state);
    } catch (error) {
      console.error(`Не удалось загрузить аккордеон ${state.id}:`, error);
    } finally {
      state.loading = false;
      state.itemsChangedDuringLoad = false;
      state.offChangedDuringLoad = false;
    }
  }

  // Находит аккордеоны, подключает обработчики и синхронизирует их со всеми изменениями storage.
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
        itemsChangedDuringLoad: false,
        offChangedDuringLoad: false,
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
          if (state.loading) state.itemsChangedDuringLoad = true;
          const nextItems = normalize(itemsChange.newValue);
          if (!sameList(state.items, nextItems)) {
            state.items = nextItems;
            if (state.loaded) render(state);
          }
        }

        if (offChange) {
          if (state.loading) state.offChangedDuringLoad = true;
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