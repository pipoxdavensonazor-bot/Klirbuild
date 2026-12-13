import { parseInvoiceText, type InvoiceExtraction } from "@/lib/expenses/invoice-parser";
import { extractPdfText } from "@/lib/expenses/pdf-text";
import { extractWithVision, mergeExtractions, visionProviders } from "@/lib/expenses/vision-extract";

export type ScanMode = "ai_vision" | "text_parser" | "manual_assist";

export type ScanResult = {
  mode: ScanMode;
  provider: string | null;
  extraction: InvoiceExtraction | null;
  message: string;
  warnings: string[];
};

const CONFIDENT = 0.75;

/** Tier 1 IA vision (si clé) → Tier 2 lecteur local gratuit → saisie assistée. Never throws. */
export async function runInvoiceScan(input: {
  bytes: Uint8Array | null;
  mimeType: string | null;
  rawText: string;
  env?: Record<string, string | undefined>;
}): Promise<ScanResult> {
  const env = input.env ?? process.env;
  const warnings: string[] = [];
  let text = input.rawText.trim();
  if (input.bytes && input.mimeType === "application/pdf") {
    try {
      const pdfText = await extractPdfText(input.bytes);
      if (pdfText.trim()) text = text ? text + "\n" + pdfText : pdfText;
    } catch {
      warnings.push("Lecture du texte PDF impossible.");
    }
  }

  let local: InvoiceExtraction | null = null;
  if (text.length >= 8) {
    try {
      local = parseInvoiceText(text);
      if (!local.fieldsFound.length) local = null;
    } catch {
      local = null;
    }
  }

  if (input.bytes && input.mimeType && visionProviders(env).length && (!local || local.confidence < CONFIDENT)) {
    try {
      const ai = await extractWithVision(input.bytes, input.mimeType, env);
      if (ai) {
        return {
          mode: "ai_vision",
          provider: ai.provider,
          extraction: mergeExtractions(ai.extraction, local),
          message: "Facture lue par l'IA — vérifiez les champs puis enregistrez.",
          warnings,
        };
      }
      warnings.push("Lecture IA indisponible pour le moment — lecteur local utilisé.");
    } catch {
      warnings.push("Lecture IA indisponible pour le moment — lecteur local utilisé.");
    }
  }

  if (local) {
    return {
      mode: "text_parser",
      provider: null,
      extraction: local,
      message: "Informations extraites du texte de la facture — vérifiez puis enregistrez.",
      warnings,
    };
  }

  return {
    mode: "manual_assist",
    provider: null,
    extraction: null,
    message:
      "Facture enregistrée en aperçu. Le texte n'a pas pu être lu automatiquement (photo sans clé IA ou PDF numérisé) : " +
      "complétez les champs, collez le texte de la facture, ou activez une clé IA vision (OPENAI_API_KEY / GEMINI_API_KEY).",
    warnings,
  };
}
