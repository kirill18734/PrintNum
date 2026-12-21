// Назначение: проверка сервиса печати и обработка загрузки установщика.
(function () {
  const { utils } = window.PrintNum.popup;
  let downloadUrl = null;
  let downloadClicked = false;
  let downloadUrlError = false;

  function updateStatus(isActive) {
    const card = document.getElementById("statusCard");
    const title = document.getElementById("statusTitle");
    const desc = document.getElementById("statusDesc");
    if (!card || !title || !desc) return;

    if (isActive) {
      card.className = "status-card active";
      title.textContent = "Печать активна";
      desc.textContent = "Сервис печати работает";
    } else {
      card.className = "status-card inactive";
    }
  }

  async function checkPrintService() {
    try {
      const response = await fetch("http://127.0.0.1:5000");
      updateStatus(response.ok);
    } catch {
      updateStatus(false);
    }
  }

  function showDownloadUrlError() {
    const desc = document.getElementById("statusDesc");
    if (desc) desc.innerHTML = "<span style='color:red'>Ошибка загрузки ссылки</span>";
    downloadClicked = false;
  }

  // Получает актуальную ссылку; если пользователь уже нажал кнопку, открывает её сразу после ответа.
  async function loadDownloadUrl() {
    try {
      const response = await fetch("https://printnum.s3.cloud.ru/latest.json");
      if (!response.ok) throw new Error(`Не удалось получить ссылку: ${response.status}`);

      const data = await response.json();
      const url = data.platforms?.["windows-x86_64"]?.url;
      if (typeof url !== "string" || !url) {
        throw new Error("В ответе сервера отсутствует ссылка на загрузку");
      }

      downloadUrl = url;
      if (downloadClicked) utils.openLink(downloadUrl);
    } catch (error) {
      console.error("Не удалось получить ссылку", error);
      downloadUrlError = true;
      if (downloadClicked) showDownloadUrlError();
    }
  }

  function init() {
    checkPrintService();
    loadDownloadUrl();

    document.getElementById("downloadBtn")?.addEventListener("click", () => {
      if (downloadClicked) return;
      downloadClicked = true;

      const desc = document.getElementById("statusDesc");
      if (desc) desc.innerHTML = "<span style='color:gray'>скачивание началось...</span>";

      if (downloadUrl) utils.openLink(downloadUrl);
      else if (downloadUrlError) showDownloadUrlError();
      else if (desc) {
        desc.innerHTML = "<span style='color:orange'>Получение ссылки... Ожидайте.</span>";
      }
    });
  }

  window.PrintNum = window.PrintNum || {};
  window.PrintNum.popup = window.PrintNum.popup || {};
  window.PrintNum.popup.status = { init };
})();