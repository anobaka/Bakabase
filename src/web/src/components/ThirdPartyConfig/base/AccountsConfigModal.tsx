"use client";

import type { CookieValidatorTarget } from "@/sdk/constants";

import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Modal, ModalContent, ModalHeader, ModalBody, ModalFooter, Divider } from "@heroui/react";
import { AiOutlinePlus, AiOutlineDelete } from "react-icons/ai";
import { CheckCircleOutlined, CloseCircleOutlined } from "@ant-design/icons";

import { Button, Input, Textarea, Chip } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";

export interface AccountField {
  key: string;
  label: string;
  placeholder?: string;
  type?: "text" | "password" | "textarea";
  cookieValidatorTarget?: CookieValidatorTarget;
  description?: React.ReactNode;
}

interface Account {
  name?: string;
  [key: string]: any;
}

interface AccountsConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  platform: string;
  accounts: Account[];
  fields: AccountField[];
  onSave: (accounts: Account[]) => Promise<void>;
  extraContent?: React.ReactNode;
}

export default function AccountsConfigModal({
  isOpen,
  onClose,
  platform,
  accounts: initialAccounts,
  fields,
  onSave,
  extraContent,
}: AccountsConfigModalProps) {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [saving, setSaving] = useState(false);
  const [validationStatus, setValidationStatus] = useState<
    Record<string, "loading" | "succeed" | "failed">
  >({});

  useEffect(() => {
    if (isOpen) {
      setAccounts(initialAccounts.length > 0 ? initialAccounts.map((a) => ({ ...a })) : []);
    }
  }, [isOpen, initialAccounts]);

  const addAccount = () => {
    const newAccount: Account = { name: "" };

    for (const field of fields) {
      newAccount[field.key] = "";
    }
    setAccounts([...accounts, newAccount]);
  };

  const removeAccount = (index: number) => {
    setAccounts(accounts.filter((_, i) => i !== index));
  };

  const updateAccount = (index: number, key: string, value: string) => {
    const updated = [...accounts];

    updated[index] = { ...updated[index], [key]: value };
    setAccounts(updated);
  };

  const handleValidateCookie = async (index: number, field: AccountField) => {
    const cookie = accounts[index]?.[field.key];

    if (!cookie || !field.cookieValidatorTarget) return;
    const key = `${index}-${field.key}`;

    setValidationStatus((prev) => ({ ...prev, [key]: "loading" }));
    try {
      const rsp = await BApi.tool.validateCookie({ target: field.cookieValidatorTarget, cookie });

      setValidationStatus((prev) => ({ ...prev, [key]: rsp.code ? "failed" : "succeed" }));
    } catch {
      setValidationStatus((prev) => ({ ...prev, [key]: "failed" }));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(accounts);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} scrollBehavior="inside" size="2xl" onClose={onClose}>
      <ModalContent
        className="bk-root bk-workspace bk-dialog"
        data-bk-density="standard"
        data-bk-host=""
        data-bk-theme="app"
      >
        <ModalHeader>{t("resourceSource.accounts.title", { platform })}</ModalHeader>
        <ModalBody>
          {extraContent && <div className="mb-4">{extraContent}</div>}
          {accounts.length > 0 && (
            <p className="text-xs text-default-400 mb-2">
              {t("resourceSource.accounts.defaultTip")}
            </p>
          )}

          {accounts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-default-400">
              <p>{t("resourceSource.accounts.empty")}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {accounts.map((account, index) => (
                <div key={index} className="bk-page-surface min-w-0 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      {index === 0 && (
                        <Chip tone="accent">{t("resourceSource.accounts.default")}</Chip>
                      )}
                      <span className="text-sm text-default-500">#{index + 1}</span>
                    </div>
                    <Button
                      iconOnly
                      aria-label={
                        t("common.action.delete") + " " + (account.name || String(index + 1))
                      }
                      intent="danger"
                      size="sm"
                      onPress={() => removeAccount(index)}
                    >
                      <AiOutlineDelete className="text-lg" />
                    </Button>
                  </div>

                  <Input
                    isRequired
                    label={t("resourceSource.accounts.name")}
                    placeholder={t("resourceSource.accounts.namePlaceholder")}
                    value={account.name || ""}
                    onValueChange={(v) => updateAccount(index, "name", v)}
                  />

                  {fields.map((field) => {
                    const vKey = `${index}-${field.key}`;
                    const vStatus = validationStatus[vKey];

                    return field.type === "textarea" ? (
                      <div key={field.key}>
                        <Textarea
                          label={field.label}
                          maxRows={3}
                          placeholder={field.placeholder}
                          value={account[field.key] || ""}
                          onValueChange={(v) => updateAccount(index, field.key, v)}
                        />
                        {field.cookieValidatorTarget != null && (
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            <Button
                              intent="primary"
                              isDisabled={!account[field.key]}
                              isLoading={vStatus === "loading"}
                              size="sm"
                              onPress={() => handleValidateCookie(index, field)}
                            >
                              {t("common.action.validate")}
                            </Button>
                            {vStatus === "succeed" && (
                              <CheckCircleOutlined className="text-base text-success" />
                            )}
                            {vStatus === "failed" && (
                              <CloseCircleOutlined className="text-base text-danger" />
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div key={field.key}>
                        <Input
                          label={field.label}
                          placeholder={field.placeholder}
                          type={field.type === "password" ? "password" : "text"}
                          value={account[field.key] || ""}
                          onValueChange={(v) => updateAccount(index, field.key, v)}
                        />
                        {field.description && (
                          <div className="mt-1 text-xs text-default-400">{field.description}</div>
                        )}
                      </div>
                    );
                  })}

                  {index < accounts.length - 1 && <Divider />}
                </div>
              ))}
            </div>
          )}
        </ModalBody>
        <ModalFooter className="flex-wrap">
          <Button size="sm" startContent={<AiOutlinePlus />} onPress={addAccount}>
            {t("resourceSource.accounts.add")}
          </Button>
          <div className="flex-1" />
          <Button size="sm" onPress={onClose}>
            {t("common.action.cancel")}
          </Button>
          <Button intent="primary" isLoading={saving} size="sm" onPress={handleSave}>
            {t("thirdPartyConfig.action.save")}
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
