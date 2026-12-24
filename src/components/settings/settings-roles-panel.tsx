"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { translateRole } from "@/lib/i18n/translate";
import {
  ALL_ROLES,
  ROLE_DEFINITIONS,
  permissionsForRoleDisplay,
  roleDescriptionFr,
  roleLabelFr,
} from "@/lib/workforce/roles";
import type { Role } from "@/types";
import { cn } from "@/lib/utils";

const CATEGORIES = [
  { id: "direction", key: "settingsRoles.cat.direction" },
  { id: "chantier", key: "settingsRoles.cat.chantier" },
  { id: "bureau", key: "settingsRoles.cat.bureau" },
  { id: "support", key: "settingsRoles.cat.support" },
] as const;

export function SettingsRolesPanel() {
  const { locale, t } = useI18n();
  const [expanded, setExpanded] = useState<Role | null>("FIELD_WORKER");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("settingsRoles.intro")}</p>
      {CATEGORIES.map((cat) => {
        const roles = ALL_ROLES.filter((r) => ROLE_DEFINITIONS[r].category === cat.id);
        if (roles.length === 0) return null;
        return (
          <div key={cat.id}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t(cat.key)}
            </h3>
            <div className="space-y-2">
              {roles.map((role) => {
                const open = expanded === role;
                const perms = permissionsForRoleDisplay(role);
                return (
                  <div key={role} className="rounded-lg border border-border">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 p-3 text-left"
                      onClick={() => setExpanded(open ? null : role)}
                    >
                      <div>
                        <p className="font-medium">{translateRole(locale, role, roleLabelFr(role))}</p>
                        <p className="text-xs text-muted-foreground">{role}</p>
                      </div>
                      <span className="text-xs text-brand-600">{open ? "−" : "+"}</span>
                    </button>
                    {open ? (
                      <div className="border-t border-border px-3 pb-3 pt-2 text-sm">
                        <p className="text-muted-foreground">{roleDescriptionFr(role)}</p>
                        <p className="mt-2 text-xs font-medium text-foreground">
                          {t("settingsRoles.access")}
                        </p>
                        <ul className="mt-1 flex flex-wrap gap-1">
                          {perms.map((p) => (
                            <li
                              key={p}
                              className={cn(
                                "rounded-md px-2 py-0.5 text-[10px]",
                                p.includes("timeclock") || p.includes("chat")
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {p}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
