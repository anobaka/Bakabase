import type { DataSyncLinkResult, DataSyncPeerCandidate } from "../api";
import type { CandidateStatus, SyncPeer } from "../viewModels";
import type { RemoteAccessMode } from "@/sdk/constants";

import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineLoading3Quarters } from "react-icons/ai";

import { dataSyncApi } from "../api";
import { useDataSyncActions } from "../hooks/useDataSyncActions";
import { candidateStatus, isPickable, newSyncPeer } from "../viewModels";

import { DataSyncErrorNotice } from "./common";
import DataSyncDialog from "./DataSyncDialog";
import InlineConfirmation from "./InlineConfirmation";
import SyncRuleDrawing from "./SyncRuleDrawing";

import { DataSyncLinkState } from "@/sdk/constants";
import { Button, Input, Checkbox } from "@/components/bakaui-next/base";

/*
 * "Sync with another device" (spec §11.2): choose the device, then the rule editor for it — the
 * same one the page and the map show. A device this window cannot read yet is asked for access,
 * which only this device's own window or a device paired with it may do (§7.1.5); anywhere else
 * such devices are shown but cannot be picked, and the way in by address is not offered.
 * Once a link is made the wizard closes, and the page shows the device and says what came
 * of it.
 */

/** What the page is told once a link is made. */
export interface AddLinkCreated {
  nodeId?: string;
  notice: string;
}

/**
 * A device the list offers, as the rule editor shows it: by its id, with what it may read and
 * this device may read already — and, where a request goes out, the address it was listed at. A
 * device found only nearby is known to the server by nothing else (the same rule as the map's).
 */
const peerOfCandidate = (candidate: DataSyncPeerCandidate): SyncPeer => ({
  ...newSyncPeer(
    candidate.nodeId,
    candidate.name,
    candidate.weMayRead ? undefined : (candidate.address ?? undefined),
  ),
  weMayRead: candidate.weMayRead,
  peerMayRead: candidate.theyMayRead,
});

export default function AddLinkWizard({
  canManage,
  sharingEnabled,
  remoteAccessMode,
  selfName,
  onClose,
}: {
  canManage: boolean;
  sharingEnabled: boolean;
  remoteAccessMode: RemoteAccessMode;
  selfName: string;
  /** Closes the wizard; with what was made, so the page can show the device and say so. */
  onClose: (created?: AddLinkCreated) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const actions = useDataSyncActions(() => undefined);
  const [candidates, setCandidates] = useState<DataSyncPeerCandidate[]>();
  const [discovering, setDiscovering] = useState(true);
  const [loadError, setLoadError] = useState<Error>();
  const [chosen, setChosen] = useState<DataSyncPeerCandidate>();
  const [byAddress, setByAddress] = useState(false);
  const [address, setAddress] = useState("");
  // The device the rule editor is shown for: the second step.
  const [peer, setPeer] = useState<SyncPeer>();

  // The devices already known at once, then — a few seconds later — those found nearby.
  useEffect(() => {
    let alive = true;

    dataSyncApi
      .peers(false)
      .then((known) => alive && setCandidates((current) => current ?? known))
      .catch(() => undefined);
    dataSyncApi
      .peers(true)
      .then((found) => alive && setCandidates(found))
      .catch(
        (cause) => alive && setLoadError(cause instanceof Error ? cause : new Error(String(cause))),
      )
      .finally(() => alive && setDiscovering(false));

    return () => {
      alive = false;
    };
  }, []);

  const addressReady = address.trim().length > 0;

  const created = ({ link, requestId }: DataSyncLinkResult) => {
    const name = link?.peerName ?? peer?.name ?? "";

    onClose({
      nodeId: link?.peerNodeId ?? (peer?.nodeId || undefined),
      notice: t(
        link?.state === DataSyncLinkState.AwaitingAccess || (!link && requestId)
          ? "dataSync.wizard.requested"
          : link?.state === DataSyncLinkState.AwaitingReview
            ? "dataSync.wizard.ready"
            : "dataSync.wizard.linked",
        { name },
      ),
    });
  };

  const statusText = (status: CandidateStatus, item: DataSyncPeerCandidate) =>
    t(`dataSync.wizard.candidate.${status}`, { name: item.name });

  const choose = (
    <div className="space-y-3" data-testid="data-sync-wizard-choose">
      <p className="text-sm">{t("dataSync.wizard.chooseIntro")}</p>
      <DataSyncErrorNotice error={loadError} />
      {discovering && (
        <p className="flex items-center gap-2 text-xs text-default-500" role="status">
          <AiOutlineLoading3Quarters aria-hidden className="animate-spin" />
          {t("dataSync.wizard.discovering")}
        </p>
      )}
      {candidates && candidates.length === 0 && !discovering && (
        <p className="text-sm text-default-500">{t("dataSync.wizard.noneFound")}</p>
      )}
      {/* A plain list of buttons, the one chosen pressed: each is its own Tab stop. */}
      <ul aria-label={t("dataSync.wizard.devices")} className="space-y-1.5">
        {(candidates ?? []).map((item) => {
          const status = candidateStatus(item, canManage);
          const pickable = isPickable(status);
          const selected = chosen?.nodeId === item.nodeId;

          return (
            <li key={item.nodeId}>
              <Button
                aria-disabled={pickable ? undefined : "true"}
                aria-pressed={selected}
                className="bk-sync-candidate"
                data-candidate={item.nodeId}
                data-status={status}
                size="sm"
                type="button"
                onPress={() => {
                  if (!pickable) return;
                  setByAddress(false);
                  setChosen(item);
                }}
              >
                <span className="bk-sync-name">{item.name}</span>
                <span className="bk-sync-caption">
                  {[item.address, statusText(status, item)].filter(Boolean).join(" · ")}
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      {canManage && (
        <div className="bk-sync-address space-y-2 p-3">
          <Checkbox
            data-testid="data-sync-wizard-by-address"
            isSelected={byAddress}
            onValueChange={(value) => {
              setByAddress(value);
              setChosen(undefined);
            }}
          >
            {t("dataSync.wizard.byAddress")}
          </Checkbox>
          {byAddress && (
            <Input
              id={`${id}-address`}
              label={t("dataSync.wizard.address")}
              placeholder="192.168.1.10:34567"
              value={address}
              onValueChange={setAddress}
            />
          )}
        </div>
      )}
      <p className="text-xs text-default-500">{t("dataSync.wizard.notListed")}</p>
      {!canManage && <p className="text-xs text-default-500">{t("dataSync.manageElsewhere")}</p>}
    </div>
  );

  const footer = peer ? (
    <Button
      intent="secondary"
      isDisabled={actions.busy}
      size="sm"
      type="button"
      onPress={() => {
        actions.reset();
        actions.cancelConfirmation();
        setPeer(undefined);
      }}
    >
      {t("dataSync.wizard.back")}
    </Button>
  ) : (
    <>
      <Button intent="ghost" size="sm" type="button" onPress={() => onClose()}>
        {t("dataSync.cancel")}
      </Button>
      <Button
        data-testid="data-sync-wizard-next"
        intent="primary"
        isDisabled={byAddress ? !addressReady : !chosen}
        size="sm"
        type="button"
        onPress={() =>
          setPeer(
            byAddress ? newSyncPeer("", address.trim(), address.trim()) : peerOfCandidate(chosen!),
          )
        }
      >
        {t("dataSync.wizard.next")}
      </Button>
    </>
  );

  return (
    <DataSyncDialog
      busy={actions.busy}
      footer={footer}
      testId="data-sync-wizard"
      title={t("dataSync.wizard.open")}
      onClose={() => onClose()}
    >
      {peer ? (
        <div className="space-y-3" data-testid="data-sync-wizard-rule">
          <SyncRuleDrawing
            actions={actions}
            canManage={canManage}
            peer={peer}
            remoteAccessMode={remoteAccessMode}
            selfName={selfName}
            sharingEnabled={sharingEnabled}
            onCreated={created}
          />
          <DataSyncErrorNotice
            error={actions.error}
            onDismiss={() => actions.setError(undefined)}
          />
          {actions.confirmation && (
            <InlineConfirmation
              busy={actions.busy}
              confirmation={actions.confirmation}
              error={actions.confirmationError}
              onCancel={actions.cancelConfirmation}
              onConfirm={actions.confirmCurrent}
            />
          )}
        </div>
      ) : (
        choose
      )}
    </DataSyncDialog>
  );
}
