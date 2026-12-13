import { NextResponse } from "next/server";
import { prepareReceiptUpload, receiptHrefFromKey } from "@/lib/construction/job-costing";
import { requireExpensesAccess } from "@/lib/expenses/expense-http";
import { runInvoiceScan } from "@/lib/expenses/scan-service";
import { putUpload, uploadsEnabled } from "@/lib/storage/blobs";

export const runtime = "nodejs";

const MAX_RAW_TEXT = 20_000;

/**
 * Scanne une facture / un reçu (JPEG, PNG, WebP, PDF ≤ 10 Mo) et/ou du texte collé.
 * Never 500s on extraction: falls back to the local parser or a manual-assist response.
 */
export async function POST(request: Request) {
  const ctx = await requireExpensesAccess("manage");
  if (ctx instanceof NextResponse) return ctx;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Formulaire invalide." }, { status: 400 });
  const file = form.get("file");
  const rawTextValue = form.get("rawText");
  const rawText = typeof rawTextValue === "string" ? rawTextValue.slice(0, MAX_RAW_TEXT) : "";

  if (!(file instanceof File) && !rawText.trim()) {
    return NextResponse.json({ error: "Ajoutez une photo / un PDF de facture ou collez son texte." }, { status: 400 });
  }

  let bytes: Uint8Array | null = null;
  let mimeType: string | null = null;
  let receipt: { storageKey: string; name: string; mimeType: string; sizeBytes: number; href: string | null } | null = null;
  const warnings: string[] = [];

  if (file instanceof File) {
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "Taille max 10 Mo." }, { status: 400 });
    }
    const buffer = await file.arrayBuffer();
    bytes = new Uint8Array(buffer);
    const prepared = prepareReceiptUpload({
      companyId: ctx.companyId,
      filename: file.name,
      byteLength: buffer.byteLength,
      bytes,
    });
    if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: 400 });
    if (prepared.value.contentType === "image/gif") {
      return NextResponse.json({ error: "Format accepté : JPEG, PNG, WebP ou PDF." }, { status: 400 });
    }
    mimeType = prepared.value.contentType;
    if (uploadsEnabled()) {
      try {
        await putUpload(prepared.value.key, buffer, prepared.value.contentType);
        receipt = {
          storageKey: prepared.value.key,
          name: prepared.value.name,
          mimeType: prepared.value.contentType,
          sizeBytes: prepared.value.sizeBytes,
          href: receiptHrefFromKey(prepared.value.key, ctx.companyId),
        };
      } catch {
        warnings.push("Le fichier n'a pas pu être archivé ; la dépense peut quand même être enregistrée.");
      }
    } else {
      warnings.push("Stockage fichiers indisponible : la facture ne sera pas archivée.");
    }
  }

  const scan = await runInvoiceScan({ bytes, mimeType, rawText });
  return NextResponse.json({ ...scan, receipt, warnings: [...warnings, ...scan.warnings] });
}
