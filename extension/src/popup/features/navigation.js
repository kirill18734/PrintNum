// Назначение: обработчики внешних ссылок popup.
(function () {
  const { openLink } = window.PrintNum.popup.utils;

  function init() {
    document.getElementById("btn-telegram")?.addEventListener("click", () => {
      openLink("https://t.me/printnum");
    });

    document.getElementById("btn-github")?.addEventListener("click", () => {
      openLink("https://github.com/kirill18734/PrintNum/tree/main/extension");
    });
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.navigation = { init };
})();