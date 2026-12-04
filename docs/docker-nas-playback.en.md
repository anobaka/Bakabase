# Play NAS files from a Docker library on another computer

Bakabase can index a media folder on your NAS while your desktop player opens the original files over the network. This lets your video player find subtitles beside a movie and your comic reader open a CBZ archive. The example below uses Docker on the NAS and a Windows playback PC. The same setup works with Docker on a separate server.

The menus below use the 2.4.0 stable release of the desktop app and server. If you organize and play on one computer, you can also run the desktop app on its own. [Compare usage scenarios](usage-scenarios.en.md) · [Docker installation guide](docker-installation.en.md)

## One movie, three paths

Suppose the NAS shares its local `/volume1/Media` directory as `Media`, with `Coastline.mkv` and its subtitle file `Coastline.srt` in the `Movies` folder.

| Where | Path to the movie | What uses it |
| --- | --- | --- |
| NAS running Docker | `/volume1/Media/Movies/Coastline.mkv` | Docker mounts the NAS’s own media directory into the container. |
| Bakabase container | `/media/Movies/Coastline.mkv` | Bakabase scans this folder for the library. |
| Windows playback PC | `\\nas\Media\Movies\Coastline.mkv` | The desktop player opens the movie and can find the subtitle alongside it. |

Pairing lets the PC search the Docker library. The movie stays on the NAS.

## 1. Give Docker access to the NAS media folder

Choose the Compose `source` according to where Docker runs.

- **Docker on the NAS.** Use the existing local directory behind the share, such as `/volume1/Media`. Substitute the actual directory shown on your NAS.
- **Docker on a separate server.** Mount the share on that server over SMB or NFS, open a known movie through the mount, and use the resulting directory as `source`, for example `/mnt/nas/media` on Linux or `/Volumes/Media` on a Mac.

Keep the separate, writable `/data` mount from the installation guide. Add the following entry to `services.server.volumes`, using the host directory you identified for `source`. Both setups can use `/media` inside the container. The Windows share path `\\nas\Media` goes in the playback PC’s settings in step 2.

```yaml
- type: bind
  source: /volume1/Media
  target: /media
  read_only: true
  bind:
    create_host_path: false
```

If you followed the English installation guide, add the entry to `docker/compose.local.yaml` and run `./docker/image.sh up -d` from the repository root. If you maintain a standalone Compose file, run `docker compose up -d` from its directory.

On the Docker server, select `/media/Movies` for the movie library and scan it. A comic library on the same share could use `/media/Comics`. Read access is enough for scanning and playback. To have Bakabase move or rename files, give it a writable mount for those directories and grant the NAS account write access.

## 2. Pair the playback PC and map the shared folder

1. **Test the share on the PC.** Open `\\nas\Media\Movies\Coastline.mkv` in File Explorer and check that your player opens it. Replace `nas` with your NAS name or address. A mapped drive also works if the same Windows account can open the movie there.
2. **Get a pairing code from Docker.** Before opening a default installation to the LAN, open the Docker web interface and go to **Multi-device → Devices → Management → Who may manage this device**. Choose **Allow paired devices only**. Then bind the port to the host’s LAN address as described in the installation guide and recreate the container. For the first device, get the current pairing code from the startup logs (`./docker/image.sh logs server` with the repository scripts, or `docker compose logs server` with standalone Compose). If a device already manages this server, it can issue a new code from the Docker interface.
3. **Add the Docker server on the PC.** In the **all-in-one Bakabase desktop app**, go to **Multi-device → Devices → Management → Add a device to manage**. Enter the LAN address and published port of the Docker **host** (for example, `http://192.168.1.20:34567`), enter the code and select **Add with pairing code**. This grants the PC permission to manage the library.
4. **Map the container folder to the Windows share.** In **Management → Devices this device manages**, find the Docker server, expand **Path mappings on this device** and select **Add mapping**. Enter `/media` in **Library folder on the server** and `\\nas\Media` in **Corresponding folder on this device**, then select **Save mappings**. Bakabase appends the rest of the path, such as `Movies\Coastline.mkv`, to the share.

Save a mapping on each playback computer. On a Mac, enter that Mac’s own NAS mount point as **Corresponding folder on this device**. The operating system handles the SMB login and read permissions.

## 3. Open the mapped file in the desktop player

1. On the playback PC, open **Resource Profile → New profile** in the desktop app and choose the **Docker server** as the **Resource source**. If you already have a profile for that source, edit it. Under **Playback and opening → Players**, assign the apps installed on this PC by extension, for example VLC for `.mkv` and a comic reader for `.cbz` and `.zip`. If double-clicking each file already opens the right app, select **Use system default application**.
2. Open the play-button menu on a resource card and choose **Playback settings**. Under **Playback & previews → Playback order on this device**, move **Remote file · Custom player with a mapped path** above **Remote file · Custom player with a network URL** and **Built-in player**. The order saves automatically. **Local file · Custom player** applies to the PC’s own library. Files in the Docker library use the remote-file entries.
3. Play a movie from the Docker library. Check the file information in the player for `\\nas\Media\Movies\Coastline.mkv`. The player can now load `Coastline.srt` according to its subtitle settings. Try a comic too and check that your reader opens the original archive on the share.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The media folder is missing in Docker or looks empty after a restart | Check for a known movie under the Compose `source` on the Docker host, then under `/media` in the container (for example, `./docker/image.sh exec server ls /media/Movies`). On a separate server, a disconnected share can leave an empty mount point. Reconnect the share, recreate the container and check for the movie before rescanning. |
| The web interface works on the Docker host, but the PC cannot connect | A port published as `127.0.0.1:34567:34567` accepts connections from the host only. After enabling pairing, bind the port to the host’s LAN address as described in the installation guide, recreate the container and check that the firewall allows LAN access to the port. |
| A search finds the resource, but playback reports a missing file | Take the container path for that resource, replace its prefix with the saved mapping and open the resulting full path in File Explorer on the PC. If that fails, check the share login, folder names and drive letter. If it opens, verify that the mapping is saved on this PC for the correct Docker server. |
| The desktop player opens the movie without its external subtitles | Check the file information in the player. If it shows an HTTP URL, check that the mapped file is readable and move the mapped-path option above the network URL. If it shows the share path, open the movie directly from File Explorer and check the subtitle filename, format and the player’s subtitle-loading settings. |
| A comic appears in the library, but its archive is missing from the playable files | On the **Docker server**, open **Resource Profile**, find the profile matching the comics and add the relevant extensions (such as `.cbz` and `.zip`) under **Playable Files**. Once the server finds the archive, the **Players** rule on the **playback PC** determines which reader opens it. |
| Playback always opens in the browser or launches the wrong comic reader | Check that you are using the all-in-one desktop app. A matching profile’s **Opening method** takes precedence over the device playback order. Choose **Follow existing playback preference** to use that order. Check the extensions assigned to the player for the Docker source and try opening the shared archive directly in the reader. |
| I mounted a player executable in Docker. How do I launch it on the playback PC? | A program mounted in Docker is visible inside the container. Install the player or reader on the playback PC and select it in that PC’s desktop app, then open the resource using its mapped path. |
| What should I keep when updating or recreating the container? | Before an update, stop the server and back up the entire application data directory mounted at `/data`. Reuse that directory and the same container media targets (such as `/media`) so that existing library paths and desktop mappings still resolve. |

### Can I use a browser or phone?

Opening the Docker web interface directly plays audio and video in the web player by default. For an individual file, select **Choose how to open** and pick a supported app, or use **More options → Copy the link** and open the network stream in a player such as VLC. A URL for one movie generally gives the player no way to discover a separate subtitle file beside it. For the mobile app, see the installation options under **Multi-device → Downloads & deployment → Mobile app**.

For web playback, the Docker server can serve the original video, remux it into another container or transcode it live, depending on the format and codecs. If a paired device reports that a video needs transcoding permission, check **Configuration → Remote access → Allow live transcoding for other devices** on the server. When you open a mapped file, the desktop player reads and decodes the video on the playback PC.
