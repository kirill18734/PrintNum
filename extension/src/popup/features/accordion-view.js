// Назначение: отображение состояния аккордеонов popup без управления данными и storage.
(function () {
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

  // Строит список кнопок; обработчик передаётся модулем состояния, чтобы view не зависел от него.
  function render(state, onToggleItem) {
    state.buttons.clear();
    if (!state.container) {
      console.error(`Не найден контейнер списка аккордеона ${state.id}`);
      return;
    }
    state.container.replaceChildren();

    [...new Set(state.items)].forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "status-toggle";
      button.textContent = item;
      button.addEventListener("click", () => onToggleItem(item));
      state.buttons.set(item, button);
      state.container.appendChild(button);
    });

    updateUI(state);
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.accordionView = { render, updateUI };
})();
