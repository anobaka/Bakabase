import type { SubscriptionProviderFormProps } from "../types";
import type { PixivFollowLatestMode, PixivFollowLatestTarget } from "./types";

import React from "react";
import { useTranslation } from "react-i18next";

import { RadioGroup } from "@/components/bakaui-next/base";

const PixivFollowLatestForm: React.FC<SubscriptionProviderFormProps<PixivFollowLatestTarget>> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();

  // Two fixed options → RadioGroup scans faster than a Select for the user.
  return (
    <div className="space-y-1">
      <RadioGroup
        label={t<string>("subscription.provider.pixiv.followLatest.mode.label")}
        options={[
          { value: "all", label: t<string>("subscription.provider.pixiv.followLatest.mode.all") },
          { value: "r18", label: t<string>("subscription.provider.pixiv.followLatest.mode.r18") },
        ]}
        orientation="horizontal"
        value={value.mode}
        onValueChange={(v) => onChange({ ...value, mode: v as PixivFollowLatestMode })}
      />
      <p className="text-xs text-default-500">
        {t<string>("subscription.provider.pixiv.followLatest.mode.description")}
      </p>
    </div>
  );
};

export default PixivFollowLatestForm;
