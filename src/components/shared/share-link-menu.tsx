"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  Copy,
  Globe,
  Mail,
  MessageCircle,
  Share2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/client";
import {
  buildShareTargets,
  normalizeShareUrl,
  shareMessage,
  type ShareTargetId,
} from "@/lib/share/share-links";

type Props = {
  /** URL absolue ou chemin relatif (résolu sur l'origine courante). */
  url: string;
  title?: string;
  text?: string;
  label?: string;
  size?: "default" | "sm";
  variant?: "default" | "outline" | "secondary";
  disabled?: boolean;
  className?: string;
  /** Ouvre le menu vers le haut (utile en bas de carte). */
  align?: "left" | "right";
};

const ICONS: Record<ShareTargetId, typeof Mail> = {
  whatsapp: MessageCircle,
  facebook: Globe,
  linkedin: Globe,
  x: Globe,
  email: Mail,
};

export function ShareLinkMenu({
  url,
  title,
  text,
  label,
  size = "default",
  variant = "outline",
  disabled,
  className,
  align = "left",
}: Props) {
  const { t } = useI18n();
  const resolvedLabel = label ?? t("share.label");
  const [open, setOpen] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const safeUrl =
    typeof window !== "undefined" ? normalizeShareUrl(url, window.location.origin) : null;
  const targets = safeUrl ? buildShareTargets(safeUrl, { text, subject: title }) : [];

  async function nativeShare() {
    if (!safeUrl) return;
    try {
      await navigator.share({ title: title || "KlirBuild", text: text || undefined, url: safeUrl });
      setOpen(false);
    } catch {
      // Annulé par l'utilisateur : on garde le menu ouvert.
    }
  }

  async function copy() {
    if (!safeUrl) return;
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      setStatus(t("share.linkCopiedStatus"));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatus(shareMessage(safeUrl));
    }
  }

  return (
    <div ref={rootRef} className={`relative inline-flex ${className ?? ""}`}>
      <Button
        type="button"
        size={size}
        variant={variant}
        disabled={disabled || !safeUrl}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        {resolvedLabel}
      </Button>
      {open && safeUrl ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t("share.menuLabel")}
          className={`absolute z-30 mt-1 min-w-[13rem] rounded-md border border-border bg-background p-1 shadow-lg ${
            align === "right" ? "right-0" : "left-0"
          } top-full`}
        >
          {canNativeShare ? (
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-muted"
              onClick={() => void nativeShare()}
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              {t("share.native")}
            </button>
          ) : null}
          {targets.map((target) => {
            const Icon = ICONS[target.id];
            return (
              <a
                key={target.id}
                role="menuitem"
                href={target.href}
                {...(target.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="flex w-full items-center gap-2 rounded px-3 py-2 text-sm hover:bg-muted"
                onClick={() => setOpen(false)}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {target.label}
              </a>
            );
          })}
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-muted"
            onClick={() => void copy()}
          >
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copied ? t("share.linkCopied") : t("share.copyLink")}
          </button>
          <p className="sr-only" role="status" aria-live="polite">
            {status}
          </p>
        </div>
      ) : null}
    </div>
  );
}
