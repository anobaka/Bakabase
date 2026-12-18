import type { ReactNode } from "react";
import type { ExplorerInspectorContext, ExplorerPresentation } from "../entryPresentation";
import { entryDropHandlers } from "../entryPresentation";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuFolder, LuPanelRight } from "react-icons/lu";
import { Button as ActionButton } from "@/components/bakaui-next";
import { Button, Modal } from "@/components/bakaui";

interface Props extends ExplorerInspectorContext, Pick<ExplorerPresentation, "renderInspector" | "inspectorLabel" | "getEntryDropProps" | "inspectorModalProps"> {
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInspectDirectory: () => void;
}

export default function ExplorerWorkspace({
  children, directory, selectedEntries, renderInspector, inspectorLabel, inspectorModalProps, getEntryDropProps, open, onOpenChange, onInspectDirectory,
}: Props) {
  const { t } = useTranslation();
  const workspace = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const hasInspector = !!renderInspector;
  useLayoutEffect(() => {
    const element = workspace.current;
    if (!hasInspector || !element) return;
    const resize = () => setNarrow(element.clientWidth > 0 && element.clientWidth < 740);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasInspector]);

  if (!renderInspector) return <>{children}</>;
  const label = inspectorLabel ?? t("fileExplorer.inspector.title");
  const title = selectedEntries.length === 1 ? selectedEntries[0].name :
    selectedEntries.length ? t("fileExplorer.inspector.selection", { count: selectedEntries.length }) : directory?.name;
  const content = (!narrow || open) && (
    <>
      {(!narrow || (directory && selectedEntries.length > 0)) && <div className="explorer-inspector-heading">
        {!narrow && <span><LuPanelRight aria-hidden />{label}</span>}
        {directory && selectedEntries.length > 0 && (
          <Button size="sm" variant="light" isIconOnly={!narrow} aria-label={t("fileExplorer.inspector.currentDirectory")}
            {...entryDropHandlers(getEntryDropProps?.(directory))}
            title={t("fileExplorer.inspector.currentDirectory")} onPress={onInspectDirectory}>
            <LuFolder aria-hidden />{narrow && t("fileExplorer.inspector.currentDirectory")}
          </Button>
        )}
      </div>}
      {renderInspector({ directory, selectedEntries })}
    </>
  );
  return (
    <div ref={workspace} className="explorer-workspace" data-narrow={narrow}>
      <div className="explorer-workspace-browser">{children}</div>
      {narrow ? <>
        <div role="presentation" className="explorer-inspector-strip" onClick={event => event.stopPropagation()}>
          <span>{title}</span>
          <ActionButton intent="ghost" size="sm" aria-haspopup="dialog" onPress={() => onOpenChange(true)}>
            <LuPanelRight aria-hidden />{label}
          </ActionButton>
        </div>
        {open && <Modal {...inspectorModalProps} size="lg" visible placement="bottom" footer={false} title={label} onClose={() => onOpenChange(false)}>
          <div className="explorer-inspector-mobile">{content}</div>
        </Modal>}
      </> : (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The inspector is a click boundary for the explorer's window-level deselection listener.
        <aside className="explorer-inspector" aria-label={label} onClick={event => event.stopPropagation()}>{content}</aside>
      )}
    </div>
  );
}
