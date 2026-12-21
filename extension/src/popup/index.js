// Назначение: единая точка запуска модулей popup.
document.addEventListener("DOMContentLoaded", () => {
  const features = window.PrintNum.popup.features;
  features.accordions.init();
  features.status.init();
  features.navigation.init();
});