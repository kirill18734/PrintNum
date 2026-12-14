import { useRef, useState } from "react";
import { backendClient } from "@/shared/api/backendClient";
import { parseNonEmptyLines } from "@/lib/parse-non-empty-lines";
import { generateCodeImage } from "@/shared/utils/generateCodeImage";
import type { LabelContentType } from "@/types/label";

interface UseLabelPrintingOptions {
  contentType: LabelContentType;
  content: string;
  isSequenceMode: boolean;
  sequenceValues: string[];
  bold: boolean;
  underline: boolean;
  showCodeText: boolean;
  rotation: 0 | 90 | 180 | 270;
}

export function useLabelPrinting({
  contentType, content, isSequenceMode, sequenceValues,
  bold, underline, showCodeText, rotation,
}: UseLabelPrintingOptions) {
  const [isPrinting, setIsPrinting] = useState(false);
  const [currentPrintingItem, setCurrentPrintingItem] = useState("");
  const stopPrinting = useRef(false);

  const startPrinting = async () => {
    const values = isSequenceMode ? sequenceValues : parseNonEmptyLines(content);
    if (!values.length) return;
    setIsPrinting(true);
    setCurrentPrintingItem("");
    stopPrinting.current = false;

    try {
      for (const item of values) {
        if (stopPrinting.current) break;
        setCurrentPrintingItem(item);
        try {
          const itemCodeImage = contentType === "text"
            ? undefined
            : (await generateCodeImage(contentType, item)).image;
          if (stopPrinting.current) break;
          const response = await backendClient.printLabel({
            contentType, content: item, codeImage: itemCodeImage,
            bold, underline, showCodeText, rotation,
          });
          if (!response.status) {
            console.error(`Backend не подтвердил отправку значения "${item}". Очередь остановлена.`);
            break;
          }
        } catch (error) {
          console.error(`Не удалось подготовить или отправить значение "${item}". Очередь остановлена.`, error);
          break;
        }
      }
    } catch (error) {
      console.error("Ошибка при отправке на печать:", error);
    } finally {
      setIsPrinting(false);
      stopPrinting.current = false;
      setCurrentPrintingItem("");
    }
  };

  return {
    isPrinting,
    currentPrintingItem,
    startPrinting,
    stopSequencePrinting: () => { stopPrinting.current = true; },
  };
}
