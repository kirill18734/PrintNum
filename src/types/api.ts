import type { StatusCardProps } from "@/types/printJob";

/** Единый снимок состояния, возвращаемый GET /printer-data. */
export interface PrinterDataResponse {
  listPrinters: string[];
  printerOnline: boolean;
  printQueue: StatusCardProps[];
  backgrounds: string[];
  fonts: string[];
}

export interface FontItem {
  id: string;
  name: string;
  label: string;
  family: string;
  weight: number;
  fontStyle: "normal" | "italic";
  format: "truetype" | "opentype";
  base64: string;
}

export interface PrintLabelRequest {
  contentType: import("@/types/label").LabelContentType;
  content: string;
  codeImage?: string;
  bold?: boolean;
  underline?: boolean;
  showCodeText?: boolean;
  rotation?: 0 | 90 | 180 | 270;
}

export interface PrintLabelResponse {
  status: boolean;
}
