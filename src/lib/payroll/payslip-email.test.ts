import { beforeEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.fn();
const logEmail = vi.fn();

vi.mock("@/lib/email/email-service", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
  logEmail: (...args: unknown[]) => logEmail(...args),
}));

import { sendPayslipPdfEmail } from "@/lib/payroll/payslip-email";

const input = {
  companyId: "co_1",
  to: "sam@example.com",
  companyName: "Construction <Érable>",
  employeeName: "Sam <script>",
  employeeEmail: "sam@example.com",
  jobTitle: "Ouvrier",
  periodStart: "2026-03-01",
  periodEnd: "2026-03-15",
  regularHours: 40,
  overtimeHours: 0,
  grossPay: 1000,
  netPay: 800,
  currency: "CAD",
  paidAt: "2026-03-16",
  lines: [{ code: "REG", label: "Régulier", amount: 1000, type: "earning" as const }],
};

describe("sendPayslipPdfEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logEmail.mockResolvedValue({ id: "log_1" });
    sendEmail.mockResolvedValue({
      delivered: true,
      providerId: "email_1",
      emailContext: { logicalFrom: "paie@klirline.ca" },
    });
  });

  it("joint un PDF et échappe le HTML du message", async () => {
    const result = await sendPayslipPdfEmail(input);
    expect(result).toEqual({ ok: true, simulated: false, providerId: "email_1" });
    const payload = sendEmail.mock.calls[0]?.[0] as {
      attachments: { filename: string; content: string; contentType: string }[];
      html: string;
      to: string;
    };
    expect(payload.to).toBe("sam@example.com");
    expect(payload.attachments).toHaveLength(1);
    expect(payload.attachments[0]?.contentType).toBe("application/pdf");
    expect(payload.attachments[0]?.filename).toBe("fiche-paie-sam-script-2026-03-15.pdf");
    expect(payload.attachments[0]?.content.startsWith("JVBERi")).toBe(true);
    expect(payload.html).toContain("&lt;script&gt;");
    expect(payload.html).not.toContain("<script>");
    expect(payload.html).toContain("Construction &lt;Érable&gt;");
  });

  it("n'appelle pas Resend sans adresse employé", async () => {
    const result = await sendPayslipPdfEmail({ ...input, to: " " });
    expect(result).toEqual({ ok: false, error: "Adresse courriel de l'employé manquante." });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
