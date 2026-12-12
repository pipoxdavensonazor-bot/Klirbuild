import type { Role } from "@/types";
import { canAny, type AppPermission } from "@/lib/workforce/types";

const READ: AppPermission[] = [
  "payroll:read",
  "payroll:manage",
  "accounting:read",
  "accounting:manage",
];

const MANAGE: AppPermission[] = ["payroll:manage", "accounting:manage"];

/** Company-wide slips. payroll:read alone stays limited to the signed-in employee. */
const READ_ALL: AppPermission[] = [
  "payroll:manage",
  "accounting:read",
  "accounting:manage",
];

export function canReadPayslips(role: Role) {
  return canAny(role, READ);
}

export function canManagePayslips(role: Role) {
  return canAny(role, MANAGE);
}

export function canReadAllPayslips(role: Role) {
  return canAny(role, READ_ALL);
}
