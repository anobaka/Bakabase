[中文](/README.md) | [English](/README-en.md)

# Bakabase

Bakabase helps you manage your local media — anime, comics, audio dramas, doujinshi, movies, image collections — organized by properties you define, with automatic metadata fetching and a comprehensive toolkit for resource and file operations.

![Bakabase](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/hero.png)

## Table of Contents

- [Installation and Updates](#installation-and-updates)
- [Features in Development](#features-in-development)
  - [Acquire Resources](#acquire-resources)
  - [Download Center](#download-center)
  - [Resource Folder Naming](#resource-folder-naming)
  - [Post Parser and Collection Memo](#post-parser-and-collection-memo)
  - [Workspaces, Devices and Everyday Tools](#workspaces-devices-and-everyday-tools)
- [Features](#features)
  - [Data Cards](#data-cards)
  - [Customizable Resource Detail Layout](#customizable-resource-detail-layout)
  - [Steam, DLsite, ExHentai Integration](#steam-dlsite-exhentai-integration)
  - [Tampermonkey Scripts](#tampermonkey-scripts)
  - [AI Features](#ai-features)
  - [Resource Health Score](#resource-health-score)
  - [Other Improvements](#other-improvements)
  - [Resource Management](#resource-management)
  - [Metadata Enhancement](#metadata-enhancement)
  - [Media Library Configuration](#media-library-configuration)
  - [Built-in Player](#built-in-player)
  - [Tools](#tools)
  - [Data Management](#data-management)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Star History](#star-history)

## Installation and Updates

- [Stable downloads](https://github.com/anobaka/Bakabase/releases/latest): recommended for everyday use.
- [Beta downloads](https://github.com/anobaka/Bakabase/releases): choose a `2.4.0-beta` release to try the [features in development](#features-in-development) below. Beta features and data structures may change; keep a complete data backup before upgrading.

### Desktop App

The desktop app includes its own server and window, and can also manage other paired servers. Open the release page and use its download links or **Assets** section to choose your platform:

| Platform | Recommended installer | Alternative |
| --- | --- | --- |
| Windows x64 | `Bakabase-<version>-win-x64-Setup.exe` | `…-Portable.zip`: no installation; update by replacing program files manually |
| macOS Apple Silicon (M series) | `Bakabase-<version>-osx-arm64-Setup.pkg` | — |
| macOS Intel | `Bakabase-<version>-osx-x64-Setup.pkg` | — |
| Linux / NAS | Use the Docker server below | — |

Run the installer and follow its instructions. `.nupkg` update packages and GitHub **Source code** archives are not installers. On its first launch, the 2.4 beta opens Setup: choose a data directory and initialize empty data or import from another stopped Bakabase installation. External media files are not copied with application data; see [Setup and data import](docs/setup.md). Existing users keep their data directory when upgrading.

**Updating an installed desktop app:**

1. Open **System → Configuration → About and updates → Current version** and click **Check for updates**.
2. Enable **Receive beta updates** to get 2.4 betas. Disabling it checks only stable releases; it does not downgrade your existing data to an older version.
3. Follow the page's prompts to download an available update. If downloading has already started automatically, wait until it is ready, then select **Restart to update**. Updating replaces program files while retaining your data directory, workspaces, device pairings and path mappings.

**Use a LAN update source.** In the local desktop window, open **System → Configuration → About and updates** and select **Change source** in the **Desktop update source** row. Enter the root URL of a trusted feed, such as `http://192.168.1.10:8080/releases/`. This directory contains platform folders such as `win-x64/`. Save and follow the update steps above. Enable beta updates if the server publishes only beta builds. All workspaces in the installation share this setting. If you cannot check for or download updates after the change, select **Restore official source**. Use HTTPS, or HTTP on a trusted LAN.

If your installed 2.4 client predates this setting, exit the app, run the newer Windows installer from the LAN once, and select your update source after startup. Alternatively, set `BAKABASE_UPDATE_URL` to the feed root before launching the older client and check for updates. The environment variable takes precedence. Remove it and restart the app to edit the source in the UI.

Portable and source builds do not support installer updates. Exit normally, replace the program manually, and keep the original data directory. If an installed app fails to update, you can also download a newer installer for the same platform from the release page.

**Upgrading from before 2.3:** Version 2.3 introduced a new installer that the old updater cannot reach. Download an installer and install the new app once. First back up your complete old data and exit the old app. In the 2.4 beta, choose **Import existing data** during initial Setup, or use **System → Configuration → Workspaces → Current workspace data directory → Import existing data**. For the older 2.3 stable release, follow its release-specific migration instructions. Keep data outside the program installation directory, and never let two instances write to the same data directory.

### Docker Server

The Docker edition includes a server and web interface for NAS devices or always-on hosts. The instructions below apply to the 2.4 beta, which provides Linux AMD64 and ARM64 images; Apple Silicon can run ARM64 directly. Choose an explicit published version from [Docker Hub](https://hub.docker.com/r/anobaka/bakabase/tags); **there is no `latest` tag**. Check the release notes for older tags' capabilities and architectures.

To use the repository's Compose helpers, install Docker Compose, Git, Bash and Python 3 (Windows users can run them in WSL):

```sh
git clone https://github.com/anobaka/Bakabase.git
cd Bakabase
cp docker/.env.example docker/.env
```

**Configure storage and mounts before starting.** A container cannot automatically access every folder on your computer or NAS:

| Purpose | Host location (`source`) | Path inside Bakabase (`target`) |
| --- | --- | --- |
| Application data: databases, settings, covers and device connections; required | `BAKABASE_DATA_DIR` in `.env` | `/data` |
| Media files; optional | `/absolute/path/to/media` | `/media` |
| Downloads; optional | `/absolute/path/to/downloads` | `/downloads` |

Media, download and import directories need separate mounts; mounting `/data` alone does not make them accessible. Mount NAS shares on the host first and confirm they work.

Edit `docker/.env`, replacing the version and path below. Create your chosen data directory first, and select a version tag already published on Docker Hub:

```dotenv
BAKABASE_IMAGE=anobaka/bakabase:<version>
BAKABASE_DATA_DIR=/absolute/path/to/bakabase-data
```

Create `docker/compose.local.yaml` to mount the folders you want to use, for example:

```yaml
services:
  server:
    volumes:
      - type: bind
        source: /absolute/path/to/media
        target: /media
        bind:
          create_host_path: false
      - type: bind
        source: /absolute/path/to/downloads
        target: /downloads
        bind:
          create_host_path: false
```

`source` is an **existing absolute host path**; `target` is the container path you select inside Bakabase. This example uses `/media` for libraries and `/downloads` for downloads. Replace the placeholder paths and remove unwanted mounts; see the [mount examples](docker/compose.local.example.yaml) for more options. To import old data, separately mount a copy from a stopped installation read-only at `/import`; do not share a writable `/data` between instances.

Start the server:

```sh
./docker/image.sh pull
./docker/image.sh up -d --no-build
./docker/image.sh logs -f server
```

On the first launch, open the full link after `Server setup:` in the logs, preserving its token, and complete Setup. Then visit `http://localhost:34567`. Access is local-only by default; see the [Docker installation guide](docs/docker-installation.md) for LAN access, pairing and import instructions. After adding or changing a mount, run `./docker/image.sh up -d --no-build --force-recreate` to recreate the container; `restart` alone does not apply mount changes.

**Updating:** The web interface's update check does not replace a Docker image. Stop the service normally, then back up the complete host application data directory to a separate location. Do not copy live SQLite files while the service is running:

```sh
./docker/image.sh stop server
```

After backing up, preserve the other `.env` settings, all mounts and the data directory. Change only `BAKABASE_IMAGE` to the target version, then run:

```sh
./docker/image.sh pull
./docker/image.sh up -d --no-build --force-recreate
```

Check the displayed version, libraries and directory access afterward. Do not use `down -v` to clean up the old service: it deletes data in named volumes.

**Testing source changes:** In the same checkout, set `BAKABASE_IMAGE` in `.env` to `bakabase:local`, run `git submodule update --init --recursive`, then `./docker/source.sh` to build and start inside Docker. To return to an official image, change `BAKABASE_IMAGE` back to a published tag and run the image-update commands above. Both modes share project `bakabase`, service `server` and the same local configuration, so they can replace and upgrade each other without starting a second stack. Keep data versions compatible; reverting only the image does not downgrade a database. Restore a complete backup for the matching version when rolling back.

## Features in Development

You can try these features in **2.4.0-beta** ahead of the next stable release. The screenshots show the Chinese interface with fictional works, file paths and task data.

### Acquire Resources

Collections show which works are missing files, and subscriptions can check for new releases. In **Acquire Resources**, choose a download source and review the steps for downloading, extracting and delivering the files. If a connection drops, an archive needs a password or a link expires, the task shows where it stopped. Supply what it needs and continue. If you already have the files, give them to the same task for processing or delivery. [Acquisition plans and recovery #1690](https://github.com/anobaka/Bakabase/issues/1690)

Filter tasks by download source, stage or reason for waiting. To resume several tasks, select them and click **Continue** to review the available actions for each one. Click the speed indicator at the top to see each task’s download, file read and file write speeds over the last five minutes. [Task filters and throughput #1691](https://github.com/anobaka/Bakabase/issues/1691)

<details>
<summary>View acquisition tasks, recovery options and speed charts</summary>

![The acquisition list shows a download in progress, a task waiting for an archive password and a completed delivery](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-tasks-cn.png)

![Batch recovery with reanalysis selected for a science fiction audio drama and resume selected for a soundtrack](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-plan-cn.png)

![Two task charts showing five minutes of download speed and file read and write speeds](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-throughput-cn.png)

</details>

### Download Center

Open **Downloads** and select **Create task** to add a direct HTTP(S) link, magnet link, torrent file or site download. The list shows progress, speed and estimated time remaining. Click the total download speed to see each task’s activity over the last five minutes. [Unified download center #1661](https://github.com/anobaka/Bakabase/issues/1661) · [Download speed history #1687](https://github.com/anobaka/Bakabase/issues/1687)

| Source | Download options |
| --- | --- |
| Baidu Netdisk, Google Drive, GoFile | Create a task from a share link. Baidu also supports paths in your signed-in account. |
| PikPak | Save a public share to an authorized account and download the original files. Use rclone to download files or folders already in the account. |
| Pixeldrain | Download public files, lists or folders. Use rclone to download Filesystem directories from an authorized account. |
| OneDrive / SharePoint | Download public SharePoint folder shares. Use rclone to download folders from an authorized OneDrive account or SharePoint document library. |
| MEGA | Download public files or folders with a link that includes the full decryption key. This requires Bakabase’s managed Linux runtime. |
| TeraBox | The beta can authorize an account and list the files in a share. The download option is marked **Unavailable**. |

If a PikPak account runs low on space, the task waits for enough room to save the share. Once Bakabase has downloaded and verified the original files, it can clean up the copies that task created, according to your account permissions and cleanup settings. [Initial cloud providers #1666](https://github.com/anobaka/Bakabase/issues/1666) · [Additional download sources #1692](https://github.com/anobaka/Bakabase/issues/1692) · [PikPak storage and cleanup #1693](https://github.com/anobaka/Bakabase/issues/1693)

<details>
<summary>View the download list and task creation dialog</summary>

![Cloud and BitTorrent downloads in progress alongside a verified download and a queued HTTP task](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-center.webp)

![The task creation dialog offers direct links, torrents and cloud providers, with TeraBox marked unavailable](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-sources.webp)

</details>

### Resource Folder Naming

Open **Resource folder naming** in the sidebar, choose a folder on the server and select **Scan and preview**. The current tool organizes anime series by season and gives each anime film its own folder. Compare source files with the proposed folder names and adjust which videos, subtitles and extras belong together. For releases numbered continuously across seasons, you can check the season boundaries against an official episode guide when one is available. Apply the groups you have reviewed. The files inside keep their original names. [Folder naming guide (Chinese)](docs/local-file-organization/resource-folder-naming.md) · [Resource folder naming #1689](https://github.com/anobaka/Bakabase/issues/1689)

<details>
<summary>View the season grouping and folder naming preview</summary>

![Two seasons with proposed folder names. Season one is expanded to show its videos and subtitles. Only season two is selected for changes.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png)

</details>

### Post Parser and Collection Memo

**Post Parser** saves the post and its replies, then uses AI to extract download links, access codes, archive passwords and processing steps. Mirrors of the same release appear together, while previews and extras can be selected separately. After reviewing the original post, you can create an acquisition task or process files you have already downloaded. [Content grouping #1540](https://github.com/anobaka/Bakabase/issues/1540)

**Collection Memo** helps you track series and periodicals. Mark a time range or a single date and time, and attach a source link and notes. Green shows what you have collected. Gray shows where you have yet to record anything. When you fill a gap, merge the adjoining ranges or drag a boundary to correct its date. Memos and acquisition tasks from authorized devices appear in their respective lists with a color indicating the source device. [Timeline editing #1506](https://github.com/anobaka/Bakabase/issues/1506) · [Cross-device access and editing #1694](https://github.com/anobaka/Bakabase/issues/1694)

<details>
<summary>View a parsed post and collection timelines</summary>

![A parsed island illustration book with two download mirrors, their archive passwords and a separate low-resolution preview](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/post-parser.png)

![Green ranges mark collected issues of a monthly island illustration series, with a gap for the missing September issue](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png)

</details>

### Workspaces, Devices and Everyday Tools

- **Headless server and Docker**: Manage libraries in a browser, with ARM64 and AMD64 images; source builds and published images share deployment configuration and application data.
- **Setup and workspaces**: Choose where data is stored, import another installation with path checks and prefix mapping, and name or switch between isolated desktop workspaces.
- **Unified multi-device management**: Search, filter and manage authorized devices' resources in the existing list, with device-color indicators; synchronized metadata enables searches on the managing device.
- **Data sync and conflict review**: Synchronize custom properties, options and extension groups; inspect progress and history by device and data type, and resolve conflicts in batches.
- **Reusable resource rules and cross-device processing**: Reuse filters, configure player and playable-file rules independently, and select a device with file access to perform enhancement or playable-file processing.
- **Browser and local playback**: Use web or local players according to client capabilities; path mappings and local rules support remote resources, with improvements to mixed collections, batch playback and web-player controls.
- **Everyday usability**: Customize navigation, monitor resource usage, and improve file processing, background tasks, downloads, browsing history and userscript task feedback.

**Multi-device preview: keep your media anywhere, and manage it together.**

For example, keep movies and TV shows on a NAS, anime and manga on a small server, and games or music on your everyday computers. Pair each computer with the servers to search and manage authorized devices' resources in the familiar resource list, without moving media files or repeatedly opening each server's page.

![Example multi-device setup: management and definitions sync between a gaming PC, MacBook, cinema NAS and anime server](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v24/multi-device-map-en.jpg)

*Device names and content are illustrative. The map shows the gaming PC's direct connections; the MacBook can pair with both servers separately. Each management direction requires its own authorization. Amber arrows point from a manager to the controlled device; purple arrows indicate two-way definitions sync.*

Path mappings do not copy media files or create network mounts. Cross-device playback and processing still depend on file accessibility and the player or execution device's capabilities.

## Features

### Data Cards

Abstract cross-resource entities like actors, authors, brands, IPs, and characters into cards. Each card has its own properties (name, nationality, notable works…), and is automatically associated with resources through the property values you specify.

- **Auto-association**: Pick a set of "match properties" on a card type. Any resource whose values on those properties match a card's values gets associated automatically. Two modes are supported: match-any and match-all.
- **Auto-create / update**: When external data arrives (via enhancers, sync, etc.), the system looks up existing cards by the "identity properties" you defined — matches are updated, unmatched ones can be newly created.
- **Bulk-generate from existing resources**: Scan property values already used by resources and one-click create the corresponding set of cards.
- **Visible in resource detail**: The resource detail panel lists all cards associated with that resource.
- **Search resources from a card**: Click the search button on a card to open a new search tab on the resource page, pre-filtered by the card's match properties.

<details open>
<summary>Screenshots</summary>

![Data Card 0](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/data-card-0.png)
![Data Card 1](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/data-card-1.png)
![Data Card 2](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/data-card-2.png)
![Data Card 3](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/data-card-3.png)

</details>

### Customizable Resource Detail Layout

Rearrange the resource detail panel to your taste — choose which sections appear, where they sit, and how big they are.

- **11 built-in sections**: Cover, Rating, Actions, Basic Info, Hierarchy, Introduction, Played At, Properties, Related Data Cards, Media Libraries, and Profiles — each can be shown or hidden individually.
- **Grid-based drag layout**: Drag to reorder on a 4 / 6 / 8 / 12-column grid; resize column- and row-span by dragging section edges; configurable gap.
- **Modal sizing**: Adjust the detail modal's width and height between 50% and 95% of the viewport, with a live preview alongside the layout editor.
- **Hide without losing config**: Hidden sections keep their original position and size, ready to be restored exactly where they were; hover an empty cell to quickly re-add a previously hidden section.
- **Dynamic-height hints**: Sections whose height is content-driven are visually flagged in the designer; the runtime stacks them column-by-column as a waterfall so nothing overlaps.
- **One-click reset**: Revert to the default layout anytime; settings apply globally to every resource detail modal.

<details open>
<summary>Screenshots</summary>

![Layout Designer 1](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/resource-detail-layout-1.png)
![Layout Designer 2](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/resource-detail-layout-2.png)

</details>

### Steam, DLsite, ExHentai Integration

Browse and manage content from these platforms directly inside Bakabase.

<details open>
<summary>Screenshots</summary>

| Steam | DLsite | ExHentai |
|:---:|:---:|:---:|
| ![Steam](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/platform-steam.png) | ![DLsite](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/platform-dlsite.png) | ![ExHentai](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/platform-exhentai.png) |

</details>

### Tampermonkey Scripts

A new userscript that lets you create download tasks and grab download URLs in one click from external sites. Some sites also support automatic cookie import after logging in.

<details open>
<summary>Screenshots</summary>

| ExHentai | DLsite |
|:---:|:---:|
| ![ExHentai](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/tampermonkey-exhentai.png) | ![DLsite](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/tampermonkey-dlsite.png) |

</details>

### AI Features

- **AI Enhancer**: Let AI analyze resources and extract or fill in properties automatically.
- **AI Translation**: Translate property values to your target language after enhancement.
- **AI File Analysis**: Multiple modes including structure analysis and similarity grouping.
- **AI Agent**: Chat with the agent to run simple tasks.

<details open>
<summary>Screenshots</summary>

![AI Config](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/ai-config.png)
![AI File Analysis](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/ai-fs-analysis.jpg)
![AI Agent](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/ai-agent.png)

</details>

### Resource Health Score

Score your resources by configurable rules so you can spot at a glance which ones are missing covers, missing subtitles, have abnormal file sizes, or have lost their root directory.

- **Scoring profiles**: Each profile pairs a *membership filter* (which resources participate) with a set of *scoring rules* (a delta is applied to the base score when a rule matches). When multiple profiles match the same resource, the final health score is the lowest score among the highest-priority matching profiles.
- **File predicates**: Built-in conditions for file-type count / size, file-name regex count, file size out of range, has cover image, root path exists, etc.
- **Property predicates**: Reuse the existing resource filter — match on any property value.
- **Resource card badge**: ≥70 green, 40–70 yellow, &lt;40 red; can be hidden via display settings.
- **Diagnosis modal**: Click the badge to see exactly which rules fired and how much each contributed.
- **Background scoring**: Runs as a BTask with cancel / retry / progress; profile edits clear the relevant cache and trigger a re-score automatically.

<details open>
<summary>Screenshots</summary>

| Rules Configuration | Resource List & Score Diagnosis |
|:---:|:---:|
| ![Rules Configuration](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/health-score-rules.png) | ![Score Diagnosis](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/health-score-diagnosis.png) |

</details>

### Other Improvements

- **Unified Enhancer Property Config**: Manage all enhancer-to-property mappings in one place; see at a glance where each property's data comes from.
- **Quick Property Setting via Context Menu**: Set or batch-set property values from the right-click menu, with configurable presets.
- **UI Customization**: Adjust resource cover size and other display details.
- **Cross-platform**: macOS is now supported; Linux is still in development.

<details open>
<summary>Screenshots</summary>

![Enhancer Property Config](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/enhancer-property-config.png)

| Configure Presets | Context Menu |
|:---:|:---:|
| ![Config](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/quick-set-config.png) | ![Context Menu](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/quick-set-context-menu.png) |

![UI Customization](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/v23/ui-customization.png)

</details>

### Resource Management

A flexible property system covering anime, comics, audio dramas, doujinshi, movies, image collections, and more. Search and filter resources by their properties.

<details open>
<summary>Screenshots</summary>

![Resource List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-list-v22.png)
![Resource List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-list.jpg)
![Resource Filter](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-filter.jpg)
![Resource Detail](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-detail.jpg)
![Multi-value Properties](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-multiple-scope-property-values.jpg)

</details>

### Metadata Enhancement

Fetch covers, tags, and other metadata from sources like ExHentai, Bangumi, DLsite, and TMDB.

<details open>
<summary>Screenshots</summary>

![Enhancer List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/4-enhancer-list.jpg)
![Enhancer Detail](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/4-enhancer-detail.jpg)
![Enhancement Records](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/4-enhancer-record.jpg)

</details>

### Media Library Configuration

A template-based media library system. Customize file-locating rules, property extraction rules, and display names per template.

<details open>
<summary>Screenshots</summary>

![Media Library List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/2-media-library-list.jpg)
![Player Settings](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/2-media-library-player.jpg)
![Template Detail](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-detail-1.jpg)
![Template Detail](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-detail-2.jpg)
![Template List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-list.jpg)
![Property Locator](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-property-locator.jpg)
![Display Name](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-resource-display-name.jpg)
![Resource Locator](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/3-media-library-template-resource-locator.jpg)

</details>

### Built-in Player

Preview and play images, videos, and other media directly.

<details>
<summary>Screenshots (NSFW)</summary>

![Built-in Player](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/1-resource-media-player.png)

</details>

### Tools

Downloaders (Bilibili, ExHentai, Pixiv, etc.), file mover, file renamer, and other utilities.

<details open>
<summary>Screenshots</summary>

![Bilibili Downloader](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-downloader-bilibili.jpg)
![ExHentai Downloader](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-downloader-exhentai.jpg)
![Pixiv Downloader](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-downloader-pixiv.jpg)
![Downloader](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-downloader.jpg)
![File Mover](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-file-mover.jpg)
![File Renamer](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/6-tool-file-name-modifier.jpg)

</details>

### Data Management

Aliases, cache, custom properties, property conversion, extensions, sync options, and more.

<details open>
<summary>Screenshots</summary>

![Alias Management](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-alias.jpg)
![Cache Management](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-cache.jpg)
![Property Conversion](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-custom-property-conversion.jpg)
![Custom Properties](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-custom-property-detail.jpg)
![Property List](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-custom-property.jpg)
![Extensions](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-extensions-group.jpg)
![Sync Options](https://github.com/anobaka/Bakabase.Docs/blob/main/imgs/5-data-synchronization-options.jpg)

</details>

## Documentation

Visit the [project homepage](https://bakabase.anobaka.com/) for more.

## Contributing

Contributions are welcome — see the [development docs](https://bakabase.anobaka.com/#/dev/dev).

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=anobaka/Bakabase&type=Date)](https://www.star-history.com/#anobaka/Bakabase&Date)
