"use client";

import { useTranslations } from "@/lib/i18n/client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Écran « Live terminé » : l'utilisateur reste dans KlirBuild. */
export function LiveEndedCard({
  title,
  href = "/",
  label = "Retourner sur KlirBuild",
  className,
}: {
  title?: string;
  href?: string;
  label?: string;
  className?: string;
}) {
  const t = useTranslations();
  return (
    <div
      className={
        className ??
        "rounded-xl border border-border bg-card p-6 text-center text-card-foreground"
      }
    >
      <p className="text-lg font-semibold">{t("live.endedTitle")}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {title ? t("live.endedWithTitle", { title }) : t("live.endedThanks")}
      </p>
      <Link href={href} className={cn(buttonVariants({ size: "lg" }), "mt-4")}>
        {label}
      </Link>
    </div>
  );
}
