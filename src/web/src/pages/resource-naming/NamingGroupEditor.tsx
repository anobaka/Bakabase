import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Checkbox, Input, Modal, Pagination, Select } from "@/components/bakaui";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";
import type { NamingPlan } from "./NamingReview";
import { namingMessage } from "./namingMessage";

type Row = NamingPlan["items"][number] & { targetName: string };
type RegroupResult = NonNullable<
  Awaited<ReturnType<typeof BApi.resourceNaming.regroupResourceNaming>>["data"]
>;
type Members = RegroupResult["members"];

interface Props {
  plan: NamingPlan;
  rows: ReadonlyArray<Row>;
  initialGroupId?: string;
  onClose: () => void;
  onRegrouped: (next: NamingPlan) => void;
}

const pageSize = 20;
const keep = "keep";
const create = "create";
const existing = "target:";

function toggle<T>(current: Set<T>, value: T, checked: boolean) {
  const next = new Set(current);
  if (checked) next.add(value);
  else next.delete(value);
  return next;
}

export default function NamingGroupEditor({
  plan,
  rows,
  initialGroupId,
  onClose,
  onRegrouped,
}: Props) {
  const { t } = useTranslation();
  const [popoverHost, setPopoverHost] = useState<HTMLDivElement | null>(null);
  const [groupIds, setGroupIds] = useState(
    () =>
      new Set(
        initialGroupId && rows.some((row) => row.id === initialGroupId && row.canRegroup)
          ? [initialGroupId]
          : [],
      ),
  );
  const [members, setMembers] = useState<Members>();
  const [assignments, setAssignments] = useState(new Map<string, string>());
  const [checked, setChecked] = useState(new Set<string>());
  const [target, setTarget] = useState(keep);
  const [newName, setNewName] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const eligible = rows.filter((row) => row.canRegroup);
  const sourceNames = new Map(eligible.map((row) => [row.id, row.targetName]));
  const candidateNames = new Set(
    [...Array.from(groupIds, (id) => sourceNames.get(id)), ...assignments.values()].filter(
      (name): name is string => !!name,
    ),
  );
  const search = filter.trim().toLocaleLowerCase();
  const groupsToShow = eligible.filter((row) =>
    [row.targetName, ...row.sources].some((s) => s.toLocaleLowerCase().includes(search)),
  );
  const filesToShow = members?.filter((m) => m.source.toLocaleLowerCase().includes(search)) ?? [];
  const totalPages = Math.ceil((members ? filesToShow.length : groupsToShow.length) / pageSize);
  const start = (page - 1) * pageSize;
  const visibleFiles = filesToShow.slice(start, start + pageSize);
  const visibleGroups = groupsToShow.slice(start, start + pageSize);
  const selectedHere = visibleFiles.filter((m) => checked.has(m.source)).length;
  const destination =
    target === create ? newName.trim() : target === keep ? "" : target.slice(existing.length);

  function resetFilter() {
    setFilter("");
    setPage(1);
  }

  async function previewGroups() {
    if (!groupIds.size || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await BApi.resourceNaming.regroupResourceNaming(
        {
          rootPath: plan.rootPath,
          planId: plan.planId,
          groupIds: Array.from(groupIds),
          assignments: members?.map((m) => ({
            source: m.source,
            targetName: assignments.get(m.source) || undefined,
          })),
        },
        { signal: controller.signal, sensitiveResponse: true, showErrorToast: false },
      );
      if (controller.signal.aborted) return;
      if (response.code || !response.data) {
        setError(response.message || t("resourceNaming.groupEditor.failed"));
      } else if (members) {
        if (response.data.preview) onRegrouped(response.data.preview);
        else setError(t("resourceNaming.groupEditor.failed"));
      } else {
        const next = response.data.members;
        setMembers(next);
        setAssignments(new Map(next.map((m) => [m.source, sourceNames.get(m.groupId) || ""])));
        resetFilter();
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(extractErrorMessage(cause));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function assignFiles() {
    if (!checked.size || (target === create && !destination)) return;
    setAssignments((current) => {
      const next = new Map(current);
      for (const file of checked) next.set(file, destination);
      return next;
    });
    if (target === create) {
      setTarget(existing + destination);
      setNewName("");
    }
    setChecked(new Set());
    setError("");
  }

  return (
    <Modal
      visible
      size="4xl"
      scrollBehavior="inside"
      title={t("resourceNaming.groupEditor.title")}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="light" onPress={onClose}>
            {t("common.action.cancel")}
          </Button>
          <Button
            color="primary"
            isLoading={busy}
            isDisabled={!groupIds.size || (!!members && (!members.length || !!checked.size))}
            onPress={previewGroups}
          >
            {t(members ? "resourceNaming.groupEditor.update" : "resourceNaming.groupEditor.load")}
          </Button>
        </div>
      }
    >
      <div ref={setPopoverHost} className="space-y-3">
        <p className="text-sm text-default-600">
          {t(
            members
              ? "resourceNaming.groupEditor.filesHint"
              : "resourceNaming.groupEditor.groupsHint",
          )}
        </p>
        <Input
          size="sm"
          label={t(
            members
              ? "resourceNaming.groupEditor.filterFiles"
              : "resourceNaming.groupEditor.filterGroups",
          )}
          value={filter}
          isDisabled={busy}
          onValueChange={(value) => {
            setFilter(value);
            setPage(1);
          }}
        />
        {members && (
          <div className="space-y-2 rounded-lg border border-default-200 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <Select
                className="min-w-52 flex-1"
                size="sm"
                label={t("resourceNaming.groupEditor.destination")}
                selectedKeys={[target]}
                popoverProps={{ portalContainer: popoverHost ?? undefined }}
                disallowEmptySelection
                isDisabled={busy}
                dataSource={[
                  { value: keep, label: t("resourceNaming.groupEditor.keep") },
                  { value: create, label: t("resourceNaming.groupEditor.create") },
                  ...Array.from(candidateNames, (name) => ({
                    value: existing + name,
                    label: name,
                  })),
                ]}
                onSelectionChange={(keys) => {
                  const id = Array.from(keys)[0];
                  if (typeof id === "string") setTarget(id);
                }}
              />
              {target === create && (
                <Input
                  className="min-w-52 flex-1"
                  size="sm"
                  label={t("resourceNaming.groupEditor.newName")}
                  value={newName}
                  onValueChange={setNewName}
                  isDisabled={busy}
                />
              )}
              <Button
                size="sm"
                variant="flat"
                color="primary"
                isDisabled={busy || !checked.size || (target === create && !destination)}
                onPress={assignFiles}
              >
                {t("resourceNaming.groupEditor.assign", { count: checked.size })}
              </Button>
            </div>
            {!!checked.size && (
              <p className="text-xs text-default-600">{t("resourceNaming.groupEditor.pending")}</p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {namingMessage(error, t)}
          </p>
        )}
        {members && visibleFiles.length > 0 && (
          <Checkbox
            size="sm"
            isDisabled={busy}
            isSelected={selectedHere === visibleFiles.length}
            isIndeterminate={selectedHere > 0 && selectedHere < visibleFiles.length}
            onValueChange={(selected) =>
              setChecked((current) => {
                const next = new Set(current);
                for (const item of visibleFiles) {
                  if (selected) next.add(item.source);
                  else next.delete(item.source);
                }
                return next;
              })
            }
          >
            {t("resourceNaming.groupEditor.selectPage")}
          </Checkbox>
        )}
        <ul className="divide-y divide-default-200 rounded-lg border border-default-200 px-3">
          {!members &&
            visibleGroups.map((row) => (
              <li key={row.id} className="py-2">
                <Checkbox
                  isSelected={groupIds.has(row.id)}
                  isDisabled={busy}
                  onValueChange={(selected) =>
                    setGroupIds((current) => toggle(current, row.id, selected))
                  }
                >
                  <span className="block break-all text-sm" dir="auto">
                    {row.targetName || row.sources[0]}
                  </span>
                  {row.targetName && (
                    <span className="block break-all text-xs text-default-500" dir="auto">
                      {row.sources[0]}
                    </span>
                  )}
                </Checkbox>
              </li>
            ))}
          {members &&
            visibleFiles.map((m) => {
              const name = assignments.get(m.source);
              return (
                <li key={m.source} className="py-2">
                  <Checkbox
                    isSelected={checked.has(m.source)}
                    isDisabled={busy}
                    aria-label={m.source}
                    onValueChange={(selected) =>
                      setChecked((current) => toggle(current, m.source, selected))
                    }
                  >
                    <span className="block break-all text-sm" dir="auto">
                      {m.source}
                    </span>
                    <span className="block break-all text-xs text-default-600" dir="auto">
                      {name
                        ? t("resourceNaming.groupEditor.fileDestination", {
                            path: name + "/" + m.relativePath,
                          })
                        : t("resourceNaming.groupEditor.keep")}
                    </span>
                  </Checkbox>
                </li>
              );
            })}
          {totalPages === 0 && (
            <li className="py-2 text-sm text-default-500">
              {t("resourceNaming.groupEditor.empty")}
            </li>
          )}
        </ul>
        {totalPages > 1 && (
          <Pagination page={page} total={totalPages} onChange={setPage} size="sm" showControls />
        )}
      </div>
    </Modal>
  );
}
