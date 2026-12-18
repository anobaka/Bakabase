"use client";

import "@/pages/toolPages.css";
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { DeleteOutlined, FolderOpenOutlined, PlusCircleOutlined } from "@ant-design/icons";
import { MdWarning, MdFolder } from "react-icons/md";
import moment from "moment";
import dayjs from "dayjs";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button, Tooltip, Modal, Icon, Card, CardBody, TimeInput, Chip } from "@/components/bakaui";
import { toast } from "@/components/bakaui";
import { Button as ToolButton, Checkbox, Switch } from "@/components/bakaui-next/base";
import { FileSystemSelectorButton, FileSystemSelectorModal } from "@/components/FileSystemSelector";
import BApi from "@/sdk/BApi";
import { useFileMovingProgressesStore } from "@/stores/fileMovingProgresses";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useFileSystemOptionsStore } from "@/stores/options";

interface IValue {
  targets: {
    path: string;
    sources: string[];
    overwrite: boolean;
  }[];
  enabled: boolean;
  delay?: string;
}

class Value implements IValue {
  delay?: string;
  enabled: boolean = false;
  targets: {
    path: string;
    sources: string[];
    overwrite: boolean;
  }[] = [];
}
const FileMoverPage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const fsOptionsStore = useFileSystemOptionsStore();

  const value = fsOptionsStore.data.fileMover ?? new Value();
  const enabled = value.enabled ?? false;
  const targets = value.targets ?? [];

  const progresses = useFileMovingProgressesStore((state) => state.progresses);

  useEffect(() => {}, []);

  const save = (patches = {}, cb?: () => any) => {
    const options = {
      ...(value || {}),
      ...(patches || {}),
    };

    fsOptionsStore
      .patch({
        // @ts-ignore
        fileMover: options,
      })
      .then(() => {
        toast.success(t<string>("common.state.saved"));
        cb && cb();
      });
  };

  const addTarget = (targetPath: string) => {
    if (!targets.some((t) => t.path == targetPath)) {
      targets.push({
        path: targetPath,
        sources: [],
        overwrite: false,
      });
      save({ targets });
    }
  };

  const updateTarget = (targetPath: string, newTargetPath: string) => {
    const targetIndex = targets.findIndex((a) => a.path == targetPath);
    const target = targets[targetIndex]!;

    target.path = newTargetPath;
    targets.splice(targetIndex, 1, target);
    save({ targets });
  };

  const addSource = (targetPath: string, sourcePath: string) => {
    const target = targets.find((a) => a.path == targetPath)!;

    if (!target.sources) {
      target.sources = [];
    }
    if (target.sources.indexOf(sourcePath) == -1) {
      target.sources.push(sourcePath);
      save({ targets });
    }
  };

  const updateSource = (targetPath: string, sourcePath: string, newSourcePath: string) => {
    const target = targets.find((a) => a.path == targetPath);

    if (!target || !target.sources) return;

    const idx = target.sources.indexOf(sourcePath);

    if (idx > -1 && target.sources.indexOf(newSourcePath) == -1) {
      target.sources[idx] = newSourcePath;
      save({ targets });
    }
  };

  const renderCommonOperations = (path: string) => {
    return (
      <>
        <ToolButton
          iconOnly
          aria-label={t<string>("filePath.openFolder")}
          intent="ghost"
          size={"sm"}
          onPress={() => {
            BApi.tool.openFileOrDirectory({
              path,
            });
          }}
        >
          <FolderOpenOutlined className={"text-base"} />
        </ToolButton>
      </>
    );
  };

  const setOverwrite = (targetPath: string, overwrite: boolean) => {
    const targetIndex = targets.findIndex((a) => a.path == targetPath);
    const target = targets[targetIndex]!;

    target.overwrite = overwrite;
    targets.splice(targetIndex, 1, target);
    save({
      targets,
    });
  };

  const renderSourceItem = (targetPath: string, sourcePath: string) => {
    const progress = progresses[sourcePath];

    return (
      <div key={sourcePath} className="flex min-w-0 flex-1 flex-wrap items-center justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <FileSystemSelectorButton
            wrapPath
            className="bk-naming-folder min-w-0 max-w-full"
            fileSystemSelectorProps={{
              targetType: "folder",
              onSelected: (e) => {
                updateSource(targetPath, sourcePath, e.path);
              },
              defaultSelectedPath: sourcePath,
            }}
          />
          {progress && (
            <div className="flex items-center gap-1">
              {progress.error && (
                <Button
                  isIconOnly
                  aria-label={t<string>("common.label.error")}
                  color="danger"
                  size="sm"
                  variant="light"
                  onPress={() => {
                    createPortal(Modal, {
                      defaultVisible: true,
                      title: t<string>("common.label.error"),
                      size: "lg",
                      children: <pre>{progress.error}</pre>,
                      footer: { actions: ["ok"] },
                    });
                  }}
                >
                  <MdWarning className="text-base" />
                </Button>
              )}
              {progress.moving && <Icon type="loading" />}
              {progress.percentage > 0 && progress.percentage < 100 && (
                <Chip color="primary" size="sm" variant="flat">
                  {progress.percentage}%
                </Chip>
              )}
              {progress.percentage === 100 && (
                <MdFolder style={{ color: "var(--theme-color-success)" }} />
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {renderCommonOperations(sourcePath)}
          <Button
            isIconOnly
            aria-label={t<string>("common.action.delete")}
            color="danger"
            size="sm"
            variant="light"
            onPress={() => {
              const target = targets.find((t) => t.path === targetPath);

              if (target) {
                target.sources = target.sources?.filter((a) => a !== sourcePath);
              }
              save({ targets });
            }}
          >
            <DeleteOutlined className="text-base" />
          </Button>
        </div>
      </div>
    );
  };

  const renderTargetCard = (target: { path: string; sources?: string[]; overwrite: boolean }) => {
    return (
      <Card key={target.path} className="bk-page-surface shadow-none">
        <CardBody className="flex flex-col gap-1.5 p-2 px-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-1">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-primary">
                {t<string>("fileMover.label.targetPath")}
              </span>
              <ToolButton
                className="bk-target-path"
                intent="ghost"
                size="sm"
                startContent={<MdFolder className="shrink-0 text-base" />}
                onPress={() => {
                  createPortal(FileSystemSelectorModal, {
                    targetType: "folder",
                    onSelected: (e: any) => {
                      updateTarget(target.path, e.path);
                    },
                    defaultSelectedPath: target.path,
                  });
                }}
              >
                {target.path}
              </ToolButton>
              <Tooltip content={t<string>("fileMover.tip.overwrite")}>
                <Checkbox
                  isSelected={target.overwrite}
                  onValueChange={(v) => setOverwrite(target.path, v)}
                >
                  {t<string>("fileMover.label.overwrite")}
                </Checkbox>
              </Tooltip>
            </div>
            <div className="flex items-center gap-0.5">
              {renderCommonOperations(target.path)}
              <Button
                isIconOnly
                aria-label={t<string>("common.action.delete")}
                color="danger"
                size="sm"
                variant="light"
                onPress={() => {
                  save({ targets: targets.filter((a) => a.path !== target.path) });
                }}
              >
                <DeleteOutlined className="text-base" />
              </Button>
            </div>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center text-xs text-default-500">
                {t<string>("fileMover.label.sourcesDescription")}
                {(target.sources ?? []).length > 0 && (
                  <Chip className="ml-2" size="sm" variant="flat">
                    {(target.sources ?? []).length}
                  </Chip>
                )}
              </span>
              <ToolButton
                size="sm"
                startContent={<PlusCircleOutlined className="text-base" />}
                onPress={() => {
                  createPortal(FileSystemSelectorModal, {
                    targetType: "folder",
                    onSelected: (e: any) => {
                      addSource(target.path, e.path);
                    },
                  });
                }}
              >
                {t<string>("fileMover.action.addSource")}
              </ToolButton>
            </div>

            {(target.sources ?? []).length > 0 ? (
              <div className="flex flex-col gap-1">
                {(target.sources ?? []).map((sourcePath) => (
                  <div
                    key={sourcePath}
                    className="flex items-center gap-1.5 p-1 px-1.5 bg-default-50 rounded-md"
                  >
                    {renderSourceItem(target.path, sourcePath)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-2.5 text-center text-xs text-default-400 bg-default-50 rounded-md">
                {t<string>("fileMover.empty.noSources")}
              </div>
            )}
          </div>
        </CardBody>
      </Card>
    );
  };

  const renderNormalEditMode = () => {
    return (
      <div className="flex flex-col gap-2">
        {(targets ?? []).map((target) => renderTargetCard(target))}

        <Card className="border border-dashed border-default-200 bg-content1 shadow-none transition-colors hover:border-primary">
          <CardBody className="flex items-center justify-center p-3">
            <ToolButton
              intent="primary"
              startContent={<PlusCircleOutlined className="text-lg" />}
              onPress={() => {
                createPortal(FileSystemSelectorModal, {
                  targetType: "folder",
                  onSelected: (e: any) => {
                    addTarget(e.path);
                  },
                });
              }}
            >
              {t<string>("fileMover.action.addTarget")}
            </ToolButton>
          </CardBody>
        </Card>
      </div>
    );
  };

  return (
    <div className="file-mover bk-page bk-tool-page">
      <PageHeader className="mb-3" icon="tools" title={t<string>("menu.fileMover")} />
      <div className="bk-page-surface bk-page-toolbar mb-3 p-3">
        <div className="flex items-center">
          <Switch
            isSelected={enabled}
            onValueChange={(c) => {
              save({ enabled: c });
            }}
          >
            <span
              className={`text-sm font-medium transition-colors ${enabled ? "text-success" : "text-default-500"}`}
            >
              {t<string>(enabled ? "fileMover.status.enabled" : "fileMover.status.disabled")}
            </span>
          </Switch>
        </div>

        <div className="hidden h-5 w-px bg-default-200 sm:block" />

        <div className="flex items-center">
          <Tooltip content={t<string>("fileMover.tip.delay")}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-sm text-default-600 whitespace-nowrap">
                {t<string>("fileMover.label.delay")}
              </span>
              <TimeInput
                hideTimeZone
                granularity="second"
                size="sm"
                value={
                  value?.delay
                    ? dayjs.duration(moment.duration(value.delay).asMilliseconds())
                    : undefined
                }
                onChange={(c) => {
                  save({
                    delay:
                      c?.format && typeof c.format === "function"
                        ? c.format("HH:mm:ss")
                        : (c ?? "00:05:00"),
                  });
                }}
              />
            </div>
          </Tooltip>
        </div>
      </div>
      {renderNormalEditMode()}
    </div>
  );
};

FileMoverPage.displayName = "FileMoverPage";

export default FileMoverPage;
