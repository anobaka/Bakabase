import { Button } from '@heroui/button';
import { Tooltip } from '@heroui/tooltip';
import type { IconType } from 'react-icons';
import { MdOutlineAutorenew } from 'react-icons/md';
import { getOverlayRoot } from '../overlay';
import type { CoverActionTone } from './CoverActionOverlay';

// Keep tooltips in the same themed portal even when the marker sits in a
// clipped table row. Informational badges have no fake button action.
export function MarkerButton({ label, tone, icon: Icon, busy, onPress }: {
  label: string;
  tone: CoverActionTone | 'seen';
  icon: IconType;
  busy?: boolean;
  onPress?: () => void;
}) {
  return (
    <Tooltip content={label} placement="top" delay={250} closeDelay={0} classNames={{ content: 'bm-tooltip' }}
      portalContainer={getOverlayRoot()}>
      {onPress ? (
        <Button isIconOnly className="bm-action" type="button" aria-label={label} data-tone={tone}
          isDisabled={busy} aria-busy={busy} onPress={onPress}>
          {busy ? <MdOutlineAutorenew className="bm-spin" /> : <Icon aria-hidden />}
        </Button>
      ) : (
        <span className="bm-badge" role="img" tabIndex={0} aria-label={label} data-tone={tone}>
          <Icon aria-hidden />
        </span>
      )}
    </Tooltip>
  );
}
