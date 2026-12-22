// Назначение: состояние, события и синхронизация данных аккордеонов popup.
(function () {
  const { storage, utils, accordionView } = window.PrintNum.popup;
  const states = new Map();

  // Нормализуем данные из storage: списки всегда представлены массивами.
  function normalize(value) {
    return Array.isArray(value) ? [...value] : [];
  }

  // Сравнение списков позволяет не перерисовывать интерфейс без реального изменения данных.
  function sameList(first, second) {
    return JSON.stringify(first) === JSON.stringify(second);
  }

  // Сериализует записи одного состояния, чтобы быстрые переключения не перезаписывали друг друга.
  function save(state) {
    const snapshot = [...state.offItems];
    state.saveQueue = state.saveQueue
      .catch(() => {})
      .then(() => storage.set(state.offKey, snapshot))
      .catch((error) => console.error("Не удалось сохранить настройки:", error));
  }

  // Переключает один элемент, обновляет представление и ставит сохранение в очередь.
  function toggleItem(state, item) {
    state.offItems = state.offItems.includes(item)
      ? state.offItems.filter((value) => value !== item)
      : [...state.offItems, item];

    accordionView.updateUI(state, item);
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

    accordionView.updateUI(state);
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
      accordionView.render(state, (item) => toggleItem(state, item));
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
            if (state.loaded) {
              accordionView.render(state, (item) => toggleItem(state, item));
            }
          }
        }

        if (offChange) {
          if (state.loading) state.offChangedDuringLoad = true;
          const nextOff = normalize(offChange.newValue);
          if (!sameList(state.offItems, nextOff)) {
            state.offItems = nextOff;
            if (state.loaded) accordionView.updateUI(state);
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
