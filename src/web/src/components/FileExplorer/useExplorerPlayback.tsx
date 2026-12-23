import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Button } from "@/components/bakaui-next";
import { Modal, Tooltip, toast } from "@/components/bakaui";
import MediaPlayer from "@/components/MediaPlayer";
import { getEntryMediaType } from "@/components/MediaPlayer/media";
import { MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY } from "@/components/Window/persistence";
import type { Entry } from "@/core/models/FileExplorer/Entry";
import type { BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry } from "@/sdk/Api";
import { IwFsType, MediaType } from "@/sdk/constants";
import BApi from "@/sdk/BApi";
import type { Capability } from "./models";

export default function useExplorerPlayback(capabilities?: Capability[], afterPlayedFirstFile?: (entry: Entry) => void) {
  const { t } = useTranslation();
  const { createPortal, createWindow } = useBakabaseContext();
  const play = useCallback((entry: Entry) => {
    // MediaPlayer now handles directories and compressed files internally
    // by auto-expanding them when there's a single entry of that type
    const mediaEntry: BakabaseInsideWorldBusinessComponentsFileExplorerIwFsEntry = {
      path: entry.path,
      name: entry.name,
      meaningfulName: entry.meaningfulName || entry.name,
      ext: entry.ext,
      type: entry.type,
      passwordsForDecompressing: entry.passwordsForDecompressing || [],
    };

    const startsWithImage = getEntryMediaType(mediaEntry) === MediaType.Image;
    const expandsLater =
      mediaEntry.type === IwFsType.Directory || mediaEntry.type === IwFsType.CompressedFileEntry;

    createWindow(
      MediaPlayer,
      {
        entries: [mediaEntry],
        defaultActiveIndex: 0,
        autoLightboxForImage: expandsLater,
      },
      {
        title: entry.meaningfulName || entry.name,
        persistenceKey: MEDIA_PLAYER_WINDOW_PERSISTENCE_KEY,
        persistent: true,
        presentation: startsWithImage ? "lightbox" : "window",
      },
    );
  }, [createWindow]);

  const playFirstFile = useCallback(async (entry: Entry) => {
    if (
      !(
        (entry.childrenCount !== 0 || !entry.isDirectoryOrDrive) &&
        capabilities?.includes("play-first-file")
      )
    ) {
      return;
    }

    const rsp = await BApi.file.getFirstFileByExtension({
      path: entry.path,
    });
    const files = rsp.data ?? [];

    if (files.length == 0) {
      toast.danger(t<string>("fileExplorer.error.noFilesUnderPath"));
    } else {
      if (files.length == 1) {
        await BApi.tool.openFile({ path: files[0] });
        afterPlayedFirstFile?.(entry);
      } else {
        const modal = createPortal(Modal, {
          size: "lg",
          defaultVisible: true,
          title: t("fileExplorer.modal.multipleFileTypesFound"),
          children: (
            <div className="flex flex-col gap-2">
              <div>{t<string>("fileExplorer.tip.pleaseSelectOneToOpen")}</div>
              <div className="flex flex-wrap gap-1">
                {files.map((x) => {
                  const segments = x.split(".");

                  return (
                    <Tooltip key={x} className="max-w-[600px]" content={x}>
                      <Button
                        onPress={async () => {
                          await BApi.tool.openFile({ path: x });
                          afterPlayedFirstFile?.(entry);
                          modal.destroy();
                        }}
                      >
                        {segments[segments.length - 1]}
                      </Button>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          ),
          footer: {
            actions: ["cancel"],
          },
        });
      }
    }
  }, [capabilities, t, createPortal, afterPlayedFirstFile]);

  return { play, playFirstFile };
}
