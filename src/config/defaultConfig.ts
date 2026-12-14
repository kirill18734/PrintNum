// Тип и значения настроек приложения, используемые при первом запуске и хранении.
export interface AppSettings {
  printer: string;
  idNum: boolean;
  bold: boolean;
  showBarcode: boolean;
  bold_manual: boolean;
  endLine_manual: boolean;
  paper: string;
  font: string;
  opacity: number;
  opacity_manual: number;
  orientation: number;
  orientation_manual: number;
  font_manual: string;
  showCodeText: boolean;
  background: string;
  background_manual: string;
  expand: string;
  theme: "system" | "light" | "dark";
  themeStyle: string;
  excludedTexts: string[];
  deletedResources: string[];
}

export const defaultConfig: AppSettings = {
  printer: "",
  idNum: false,
  bold: false,
  showBarcode: true,
  bold_manual: false,
  endLine_manual: false,
  showCodeText: true,
  background: "Без фона",
  background_manual: "Без фона",
  font: "Arial",
  font_manual: "Arial",
  opacity: 50,
  opacity_manual: 50,
  orientation: 0,
  orientation_manual: 0,
  paper: "30*20",
  expand: "",
  theme: "system",
  themeStyle: "vercel",
  excludedTexts: [],
  deletedResources: [],
};

export interface PaperFormat {
  id: string;
  label: string;
  isCustom?: boolean;
}

export const listPapers: PaperFormat[] = [
  { id: "30*20", label: "30 × 20 мм" },
  { id: "40*30", label: "40 × 30 мм" },
  { id: "43*25", label: "43 × 25 мм" },
  { id: "50*70", label: "50 × 70 мм" },
  { id: "58*40", label: "58 × 40 мм" },
  { id: "60*40", label: "60 × 40 мм" },
  { id: "75*120", label: "75 × 120 мм" },
  { id: "100*150", label: "100 × 150 мм" },
  { id: "custom_size", label: "Свой размер...", isCustom: true },
];
