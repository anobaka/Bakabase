import type { ExplorerBadge, ExplorerEntry, ExplorerRowPresentation } from "../entryPresentation";
import { useTranslation } from "react-i18next";
import PendingBadgeCorner from "@/components/PendingBadgeCorner";
import { Button } from "@/components/bakaui";

interface Props extends Pick<ExplorerRowPresentation, "onInspectEntry"> {
  entry: ExplorerEntry;
  badges: readonly ExplorerBadge[];
}

const badgeName = (badge: ExplorerBadge) => {
  if (badge.pending) return badge.title ?? badge.label;
  return badge.syncStatus ? `${badge.label} · ${badge.syncStatus.label}` : badge.label;
};

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

export default function EntryBadges({ entry, badges, onInspectEntry }: Props) {
  const { t } = useTranslation();
  if (!badges.length) return null;
  const overflow = badges.length - 2;
  return (
    <div role="presentation" className="explorer-entry-badges" data-explorer-badges=""
      onPointerDown={stop} onPointerUp={stop} onMouseDown={stop} onMouseUp={stop}
      onClick={stop} onDoubleClick={stop} onContextMenu={stop} onDragEnd={stop}
      onDragStart={event => {
        // A decorative or overflow badge has no drag payload of its own.
        event.preventDefault();
        event.stopPropagation();
      }}>
      {badges.slice(0, 2).map(badge => {
        const corner = badge.pending ? "planned" : badge.syncStatus?.state;
        const content = (
          <>
            <span>{badge.label}</span>
            {corner && <PendingBadgeCorner state={corner} />}
          </>
        );
        const props = {
          className: "explorer-entry-badge",
          "aria-label": corner ? badgeName(badge) : undefined,
          "data-corner": corner,
          "data-pending": badge.pending || undefined,
          "data-tone": badge.tone ?? "default",
          title: badge.title ?? badge.label,
          draggable: !!badge.onDragStart,
          onDragStart: badge.onDragStart && ((event: React.DragEvent<HTMLElement>) => {
            event.stopPropagation();
            badge.onDragStart?.(event);
          }),
          onDragEnd: badge.onDragEnd,
        };
        return badge.onPress ? (
          <Button key={badge.id} {...props} variant="light" size="sm" onPress={badge.onPress}>
            {content}
          </Button>
        ) : (
          <span key={badge.id} {...props} role={corner ? "img" : undefined}>
            {content}
          </span>
        );
      })}
      {overflow > 0 && (onInspectEntry ? (
        <Button className="explorer-badge-overflow" size="sm" variant="light"
          aria-label={t("fileExplorer.inspector.moreBadges", { count: overflow, name: entry.name })}
          onPress={() => onInspectEntry(entry)}>
          +{overflow}
        </Button>
      ) : <span className="explorer-badge-overflow" title={badges.slice(2).map(badgeName).join(", ")}>+{overflow}</span>)}
    </div>
  );
}
