import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button, Input, Modal } from "@/components/bakaui";
import { accessErrorKey, changeAccess, useAccess } from "@/features/access/session";
import SettingsSection from "./SettingsSection";

export default function AccessProtection({ query }: { query?: string }) {
  const { t } = useTranslation();
  const session = useAccess((s) => s.session);
  const [action, setAction] = useState<"set" | "change" | "disable">();
  const [current, setCurrent] = useState("");
  const [replacement, setReplacement] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const enabled = session?.state === "unlocked";

  function reset() {
    setAction(undefined);
    setCurrent("");
    setReplacement("");
    setConfirmation("");
    setFailure("");
  }

  async function save() {
    if (busy) return;
    if (action !== "disable" && confirmation !== replacement) {
      setFailure("access.error.mismatch");
      return;
    }
    setBusy(true);
    setFailure("");
    try {
      await changeAccess("password", action === "disable" ? "DELETE" : "PUT", {
        currentPassword: current || undefined,
        password: action === "disable" ? undefined : replacement,
      });
      reset();
    } catch (error) {
      setFailure(accessErrorKey(error));
    } finally {
      setBusy(false);
    }
  }
  if (!session || (!session.canManagePassword && !session.canLock)) return null;
  return (
    <>
      <SettingsSection
        query={query}
        title={t("access.title")}
        items={[
          {
            id: "instance-access-password",
            label: t("access.password"),
            tip: t("access.settingTip"),
            keywords: ["access", "password", "security", "密码", "安全", "锁定"],
            render: () => (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-default-500">
                  {t(enabled ? "access.enabled" : "access.disabled")}
                </span>
                {session.canManagePassword && (
                  <>
                    <Button
                      size="sm"
                      variant="flat"
                      onPress={() => {
                        reset();
                        setAction(enabled ? "change" : "set");
                      }}
                    >
                      {t(enabled ? "access.change" : "access.set")}
                    </Button>
                    {enabled && (
                      <Button
                        size="sm"
                        variant="light"
                        onPress={() => {
                          reset();
                          setAction("disable");
                        }}
                      >
                        {t("access.disable")}
                      </Button>
                    )}
                  </>
                )}
                {session.canLock && (
                  <Button
                    size="sm"
                    variant="flat"
                    isDisabled={busy}
                    onPress={async () => {
                      setBusy(true);
                      setFailure("");
                      try {
                        await changeAccess("session", "DELETE");
                      } catch (error) {
                        setFailure(accessErrorKey(error));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t("access.lock")}
                  </Button>
                )}
                {!action && failure && (
                  <span role="alert" className="text-sm text-danger">
                    {t(failure)}
                  </span>
                )}
              </div>
            ),
          },
        ]}
      />
      {action && (
        <Modal defaultVisible title={t(`access.${action}`)} footer={false} onClose={reset}>
          <form
            className="grid gap-3 pb-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {action !== "set" && (
              <Input
                autoFocus
                isRequired
                label={t("access.currentPassword")}
                autoComplete="current-password"
                type="password"
                maxLength={1024}
                value={current}
                onValueChange={setCurrent}
              />
            )}
            {action !== "disable" && (
              <>
                <Input
                  autoFocus={action === "set"}
                  isRequired
                  label={t("access.newPassword")}
                  autoComplete="new-password"
                  type="password"
                  maxLength={1024}
                  value={replacement}
                  onValueChange={setReplacement}
                />
                <Input
                  isRequired
                  label={t("access.confirmPassword")}
                  autoComplete="new-password"
                  type="password"
                  maxLength={1024}
                  value={confirmation}
                  onValueChange={setConfirmation}
                />
              </>
            )}
            {failure && (
              <p className="text-sm text-danger" role="alert">
                {t(failure)}
              </p>
            )}
            <Button
              color={action === "disable" ? "danger" : "primary"}
              isLoading={busy}
              type="submit"
              isDisabled={
                busy ||
                (action !== "set" && !current) ||
                (action !== "disable" && (!replacement.trim() || !confirmation))
              }
            >
              {t(action === "disable" ? "access.disable" : "common.action.save")}
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
