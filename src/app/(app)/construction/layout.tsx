"use client";

import { ConstructionSubnav } from "@/modules/construction-os/components/subnav";
import { RequirePlan } from "@/components/auth/require-plan";
import { useI18n } from "@/lib/i18n/client";

export default function ConstructionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <RequirePlan feature="construction_os" title={t("cos.layout.gateTitle")}>
      <div>
        <ConstructionSubnav />
        {children}
      </div>
    </RequirePlan>
  );
}
