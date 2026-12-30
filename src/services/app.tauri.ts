// Адаптер системных возможностей приложения для Tauri и браузерного режима.

import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-shell";
import { Command } from "@tauri-apps/plugin-shell";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";

import type { Update } from "@tauri-apps/plugin-updater";
import type { Child } from "@tauri-apps/plugin-shell";

export const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

// ─── ИНТЕРФЕЙС СИСТЕМНОГО СЕРВИСА ───

interface IAppService {
  getAppVersion(): Promise<string>;
  openExternalUrl(url: string): Promise<void>;
  checkForUpdates(): Promise<boolean>;
  installAndRelaunch(): Promise<void>;
  initCloseHandler(): Promise<void>;
  closeWindow(): Promise<void>;
  initStartHandler(): Promise<void>;
  minWindow(): Promise<void>;
  visibleWindow(): Promise<void>;
}

// ─── РЕАЛИЗАЦИЯ ДЛЯ БРАУЗЕРА (MOCK) ───

const webAppService: IAppService = {
  getAppVersion: async () => "2.0.0",

  openExternalUrl: async (url) => {
    window.open(url, "_blank");
  },

  checkForUpdates: async () => true,

  installAndRelaunch: async () => {},

  visibleWindow: async () => {},
  minWindow: async () => {},
  closeWindow: async () => {},
  initCloseHandler: async () => {},
  initStartHandler: async () => {},
};

// ─── РЕАЛИЗАЦИЯ ДЛЯ TAURI V2 ───

let realUpdateObject: Update | null = null;
let backendChild: Child | null = null;

const shutdownBackend = async () => {
  // Основной способ завершения backend через HTTP.
  try {
    await fetch("http://127.0.0.1:5000/shutdown", {
      method: "POST",
      headers: {
        "X-PrintNum-Shutdown": "local-client",
      },
    });
  } catch {}

  // Fallback: завершаем дочерний процесс.
  try {
    if (backendChild) {
      await backendChild.kill();
      backendChild = null;
    }
  } catch (error) {
    console.error("Не удалось завершить backend:", error);
  }
};

const isBackendReachable = async (): Promise<boolean> => {
  try {
    await fetch("http://127.0.0.1:5000/", {
      method: "GET",
    });

    return true;
  } catch {
    return false;
  }
};

const tauriAppService: IAppService = {
  // ─── ВЕРСИЯ ПРИЛОЖЕНИЯ ───

  getAppVersion: async () => {
    const message = await invoke("get_version");

    return message ? `${message}` : "";
  },

  // ─── ОТКРЫТИЕ ВНЕШНЕЙ ССЫЛКИ ───

  openExternalUrl: async (url) => {
    await open(url);
  },

  // ─── ПРОВЕРКА ОБНОВЛЕНИЙ ───

  checkForUpdates: async () => {
    if (realUpdateObject) return true;

    try {
      const update = await check();

      if (!update) return false;

      realUpdateObject = update;

      return true;
    } catch (error) {
      console.error("Update check failed:", error);

      return false;
    }
  },

  // ─── УСТАНОВКА ОБНОВЛЕНИЯ ───

  installAndRelaunch: async () => {
    if (!realUpdateObject) {
      throw new Error("No update object found. Run checkForUpdates first.");
    }

    const update = realUpdateObject;

    // Сначала полностью скачиваем обновление.
    await update.download();

    // Останавливаем backend после скачивания.
    await shutdownBackend();

    // Устанавливаем обновление.
    await update.install();

    realUpdateObject = null;

    // Перезапускаем приложение.
    await relaunch();
  },

  // ─── УПРАВЛЕНИЕ ОКНОМ ───

  visibleWindow: async () => {
    await getCurrentWindow().show();
  },

  minWindow: async () => {
    await getCurrentWindow().minimize();
  },

  closeWindow: async () => {
    await getCurrentWindow().close();
  },

  // ─── ОБРАБОТЧИК ЗАКРЫТИЯ ───

  initCloseHandler: async () => {
    await getCurrentWindow().onCloseRequested(async () => {
      await shutdownBackend();
    });
  },

  // ─── ЗАПУСК BACKEND ───

  initStartHandler: async () => {
    // Если backend уже работает, повторно не запускаем.
    if (await isBackendReachable()) return;

    try {
      backendChild = await Command.sidecar("../backend/output/backend").spawn();

      console.log("Backend sidecar запущен:", backendChild);
    } catch (error) {
      console.error("Не удалось запустить backend sidecar:", error);
      return;
    }

    // Ожидаем готовности HTTP-сервера.
    const maxAttempts = 40;

    const delay = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));

    for (let i = 0; i < maxAttempts; i++) {
      if (await isBackendReachable()) return;

      await delay(250);
    }

    console.warn("Backend запущен, но не отвечает на 127.0.0.1:5000");
  },
};

// ─── ЭКСПОРТ СЕРВИСА ───

export const appService: IAppService = isTauri
  ? tauriAppService
  : webAppService;
