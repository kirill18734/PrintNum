// Назначение: единая точка запуска модулей popup.
document.addEventListener("DOMContentLoaded", () => {
  const popup = window.PrintNum.popup;
  popup.accordions.init();
  popup.status.init();
  popup.navigation.init();
});