import { NextResponse } from "next/server";
import { prepareReceiptUpload } from "@/lib/construction/job-costing";
import {
  attachExpenseReceipt,
  clearExpenseReceipt,
  findExpenseForCompany,
} from "@/lib/construction/job-costing-service";
import {
  jsonResult,
  requireConstructionCompany,
} from "@/lib/construction/job-costing-http";
import { putUpload, uploadsEnabled } from "@/lib/storage/blobs";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const existing = await findExpenseForCompany(ctx.companyId, id);
  if ("error" in existing) return jsonResult(existing);

  if (!uploadsEnabled()) {
    return NextResponse.json(
      { error: "Stockage fichiers indisponible (Workers KV non configuré)." },
      { status: 503 }
    );
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Fichier requis." }, { status: 400 });
  }

  const buffer = await file.arrayBuffer();
  const prepared = prepareReceiptUpload({
    companyId: ctx.companyId,
    filename: file.name,
    byteLength: buffer.byteLength,
    bytes: new Uint8Array(buffer),
  });
  if (!prepared.ok) {
    return NextResponse.json({ error: prepared.error }, { status: 400 });
  }

  await putUpload(prepared.value.key, buffer, prepared.value.contentType);
  return jsonResult(
    await attachExpenseReceipt(ctx.companyId, id, {
      name: prepared.value.name,
      mimeType: prepared.value.contentType,
      sizeBytes: prepared.value.sizeBytes,
      storageKey: prepared.value.key,
    })
  );
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const ctx = await requireConstructionCompany();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  return jsonResult(await clearExpenseReceipt(ctx.companyId, id));
}
