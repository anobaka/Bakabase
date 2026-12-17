"use client";

import type { BakabaseServiceModelsViewResourceProfileViewModel } from "@/sdk/Api";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProfileOutlined, RightOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";

import { Chip, Spinner, Tooltip } from "@/components/bakaui";
import { useResourceApi, useResourceOwner } from "@/features/management/resourceContext";
import { formatResourceProfileName } from "@/utils/resourceProfileDisplayName";

interface Props {
  resourceId: number;
  onClose?: () => void;
  /** Compact card mode for the detail modal's block layout. */
  compact?: boolean;
}

const ResourceProfiles = ({ resourceId, onClose, compact = false }: Props) => {
  const BApi = useResourceApi();
  const owner = useResourceOwner();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<BakabaseServiceModelsViewResourceProfileViewModel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadProfiles = async () => {
      setLoading(true);
      try {
        // @ts-ignore - API will be available after SDK regeneration
        const response = await BApi.resourceProfile.getMatchingProfilesForResource(resourceId);

        setProfiles(response.data || []);
      } catch (error) {
        console.error("Failed to load matching profiles:", error);
        setProfiles([]);
      } finally {
        setLoading(false);
      }
    };

    loadProfiles();
  }, [resourceId]);

  const handleNavigateToProfile = (profileId: number) => {
    onClose?.();
    if (owner && !owner.isLocal) {
      navigate(
        `/resource-profile?sourceDeviceId=${encodeURIComponent(`node:${owner.serverId}:${owner.libraryEpoch}`)}`,
      );

      return;
    }
    navigate(`/resource-profile?highlight=${profileId}`);
  };

  if (loading) {
    return compact ? (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <ProfileOutlined />
          <span>{t("resource.label.resourceProfiles")}</span>
        </div>
        <Spinner size="sm" />
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 text-sm text-default-500 shrink-0">
          <ProfileOutlined />
          <span>{t("resource.label.resourceProfiles")}</span>
        </div>
        <Spinner size="sm" />
      </div>
    );
  }

  // In compact mode with no profiles, don't render anything
  if (compact && profiles.length === 0) {
    return null;
  }

  const chips = (
    <div className="flex flex-wrap items-center gap-1.5 flex-1">
      {profiles.length === 0 ? (
        <span className="text-xs text-default-400">{t("common.label.none")}</span>
      ) : (
        profiles.map((profile) => {
          const displayName = formatResourceProfileName(profile.name, t);

          return (
            <Tooltip
              key={profile.id}
              content={t(
                owner && !owner.isLocal
                  ? "management.profileOnThisDevice"
                  : "resource.tip.clickToViewEditProfile",
                { device: owner?.name },
              )}
            >
              <Chip
                className="bk-association-chip bk-association-profile cursor-pointer"
                classNames={{ content: "bk-association-content" }}
                color="primary"
                endContent={<RightOutlined className="text-[10px]" />}
                size="sm"
                variant="flat"
                onClick={() => handleNavigateToProfile(profile.id!)}
              >
                {displayName}
              </Chip>
            </Tooltip>
          );
        })
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="bk-detail-association flex flex-col gap-2 rounded-xl border border-default-200/60 bg-default-50/50 p-3">
        <div className="bk-association-label flex items-center gap-1.5 text-xs font-medium text-default-500">
          <ProfileOutlined />
          <span>{t("resource.label.resourceProfiles")}</span>
        </div>
        {chips}
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2">
      <div className="flex items-center gap-1 text-sm text-default-500 shrink-0 pt-0.5">
        <ProfileOutlined />
        <span>{t("resource.label.resourceProfiles")}</span>
      </div>
      {chips}
    </div>
  );
};

ResourceProfiles.displayName = "ResourceProfiles";

export default ResourceProfiles;
