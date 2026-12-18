import { useState } from "react";
import { LuShieldCheck } from "react-icons/lu";
import { useTranslation } from "react-i18next";

import SettingsSection from "./SettingsSection";

import { Input, Modal } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next/base";
import { accessErrorKey, changeAccess, useAccess } from "@/features/access/session";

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
        inlineTips
        icon={<LuShieldCheck aria-hidden />}
        items={[
          {
            id: "instance-access-password",
            label: t("access.password"),
            tip: t("access.settingTip"),
            keywords: ["access", "password", "security", "密码", "安全", "锁定"],
            render: () => (
              <div className="bk-access-actions flex flex-wrap items-center gap-2">
                <span className="bk-access-state text-sm text-default-500">
                  {t(enabled ? "access.enabled" : "access.disabled")}
                </span>
                {session.canManagePassword && (
                  <>
                    <Button
                      onPress={() => {
                        reset();
                        setAction(enabled ? "change" : "set");
                      }}
                    >
                      {t(enabled ? "access.change" : "access.set")}
                    </Button>
                    {enabled && (
                      <Button
                        intent="ghost"
                        size="sm"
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
                    isDisabled={busy}
                    size="sm"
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
                  <span className="text-sm text-danger" role="alert">
                    {t(failure)}
                  </span>
                )}
              </div>
            ),
          },
        ]}
        query={query}
        title={t("access.title")}
      />
      {action && (
        <Modal
          defaultVisible
          className="bk-root bk-settings-dialog"
          data-bk-density="standard"
          data-bk-theme="app"
          footer={false}
          title={t(`access.${action}`)}
          onClose={reset}
        >
          <form
            className="grid gap-3 pb-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {action !== "set" && (
              <Input
                isRequired
                autoComplete="current-password"
                label={t("access.currentPassword")}
                maxLength={1024}
                type="password"
                value={current}
                onValueChange={setCurrent}
              />
            )}
            {action !== "disable" && (
              <>
                <Input
                  isRequired
                  autoComplete="new-password"
                  label={t("access.newPassword")}
                  maxLength={1024}
                  type="password"
                  value={replacement}
                  onValueChange={setReplacement}
                />
                <Input
                  isRequired
                  autoComplete="new-password"
                  label={t("access.confirmPassword")}
                  maxLength={1024}
                  type="password"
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
              intent={action === "disable" ? "danger" : "primary"}
              isDisabled={
                busy ||
                (action !== "set" && !current) ||
                (action !== "disable" && (!replacement.trim() || !confirmation))
              }
              isLoading={busy}
              type="submit"
            >
              {t(action === "disable" ? "access.disable" : "common.action.save")}
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
