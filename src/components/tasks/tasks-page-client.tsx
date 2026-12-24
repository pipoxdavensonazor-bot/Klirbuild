"use client";

import { useTranslations } from "@/lib/i18n/client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/badge";
import { apiUrl, parseApiResponse } from "@/lib/api-client";
import type { TaskDto } from "@/lib/tasks/task-service";
import { formatDate } from "@/lib/utils";

const empty = (): Partial<TaskDto> => ({
  title: "",
  projectName: "",
  status: "todo",
  priority: "medium",
  assigneeName: "",
  dueDate: "",
});

export function TasksPageClient() {
  const [tasks, setTasks] = useState<TaskDto[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(empty());
  const t = useTranslations();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(apiUrl("/api/tasks"), { credentials: "include" });
    const data = await res.json();
    setTasks(data.tasks ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (!form.title?.trim()) {
      setError(t("tasks.titleRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(apiUrl("/api/tasks"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...form, id: editingId ?? undefined }),
      });
      const data = await parseApiResponse(res);
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : t("docForm.saveFailed"));
        return;
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.networkError"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm(t("tasks.deleteConfirm"))) return;
    await fetch(apiUrl("/api/tasks"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ action: "delete", id }),
    });
    await load();
  }

  return (
    <div>
      <PageHeader
        title={t("tasks.title")}
        description={t("tasks.description")}
        actions={
          <Button
            onClick={() => {
              setEditingId(null);
              setForm(empty());
              setFormOpen(true);
              setError("");
            }}
          >
            <Plus className="h-4 w-4" />
            {t("tasks.newBtn")}
          </Button>
        }
      />

      {error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {formOpen ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="text-base">
              {editingId ? t("tasks.editTitle") : t("tasks.newBtn")}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm sm:col-span-2">
              <span className="text-muted-foreground">{t("tasks.field.title")}</span>
              <Input
                value={form.title ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{t("tasks.field.project")}</span>
              <Input
                value={form.projectName ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, projectName: e.target.value }))}
              />
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{t("tasks.field.assignee")}</span>
              <Input
                value={form.assigneeName ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, assigneeName: e.target.value }))}
              />
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{t("tasks.field.status")}</span>
              <select
                className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
                value={form.status ?? "todo"}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="todo">{t("tasks.status.todo")}</option>
                <option value="in_progress">{t("tasks.status.in_progress")}</option>
                <option value="done">{t("tasks.status.done")}</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{t("tasks.field.priority")}</span>
              <select
                className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm"
                value={form.priority ?? "medium"}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
              >
                <option value="low">{t("tasks.priority.low")}</option>
                <option value="medium">{t("tasks.priority.medium")}</option>
                <option value="high">{t("tasks.priority.high")}</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{t("tasks.field.due")}</span>
              <Input
                type="date"
                value={form.dueDate ?? ""}
                onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
              />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <Button disabled={busy} onClick={() => void save()}>
                Enregistrer
              </Button>
              <Button variant="outline" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-muted-foreground dark:bg-slate-900/50">
            <tr>
              <th className="px-4 py-3">{t("tasks.col.task")}</th>
              <th className="px-4 py-3">{t("tasks.col.project")}</th>
              <th className="px-4 py-3">{t("tasks.col.status")}</th>
              <th className="px-4 py-3">{t("tasks.col.priority")}</th>
              <th className="px-4 py-3">{t("tasks.col.assignee")}</th>
              <th className="px-4 py-3">{t("tasks.col.due")}</th>
              <th className="px-4 py-3 text-right">{t("tasks.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.id} className="border-t border-border">
                <td className="px-4 py-3 font-medium">{task.title}</td>
                <td className="px-4 py-3">{task.projectName}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={task.status} />
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={task.priority} />
                </td>
                <td className="px-4 py-3">{task.assigneeName ?? "—"}</td>
                <td className="px-4 py-3">
                  {task.dueDate ? formatDate(task.dueDate) : "—"}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingId(task.id);
                        setForm(task);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={() => void remove(task.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
