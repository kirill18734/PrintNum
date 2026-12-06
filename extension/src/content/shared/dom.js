// Finds DOM elements by selector and text, optionally waiting for their appearance.
(function () {
  const { TEXT, SELECTOR } = window.PrintNum.config;

  function searchText(
    selector,
    container,
    textValue,
    name,
    isInclude,
    isLoop,
    filter = null,
  ) {
    const elements = Array.from(container.querySelectorAll(selector));
    return (
      elements.find((element) => {
        const text = element.textContent?.trim() || "";
        const matchesText = !textValue
          ? true
          : Array.isArray(textValue)
            ? textValue.includes(text)
            : isInclude
              ? text.includes(textValue)
              : text === textValue;

        return matchesText && (!filter || filter(element));
      }) || null
    );
  }

  async function waitForElement(
    selector = "",
    textValue = "",
    name = "",
    container = document,
    timeout = 5000,
    isInclude = false,
    isLoop = false,
    filter = null,
  ) {
    return new Promise((resolve) => {
      const element = textValue || filter
        ? searchText(selector, container, textValue, name, isInclude, isLoop, filter)
        : container.querySelector(selector);
      if (element) return resolve(element);

      const observerFind = new MutationObserver(() => {
        const el = textValue || filter
          ? searchText(selector, container, textValue, name, isInclude, isLoop, filter)
          : container.querySelector(selector);
        if (el) {
          clearTimeout(timer);
          observerFind.disconnect();
          resolve(el);
        }
      });

      observerFind.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [
          "class",
          "style",
          "hidden",
          "disabled",
          "aria-disabled",
          "aria-hidden",
        ],
      });

      const timer = setTimeout(() => {
        observerFind.disconnect();
        resolve(null);
      }, timeout);
    });
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.dom = { searchText, waitForElement };
})();
