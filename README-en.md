[中文](README.md) | [English](README-en.md)

# Bakabase

Bakabase turns folders of movies, TV shows, anime, comics, novels, audio and artwork into a searchable media library. Pick a film by runtime and subtitle language, find books by a favorite author, keep Steam and local games on one backlog, or find a rainy night shot for your next edit.

[Download the stable release](https://github.com/anobaka/Bakabase/releases/latest) · [Features](#features) · [Best practices](#best-practices) · [Usage scenarios](#usage-scenarios) · [Installation and updates](#installation-and-updates) · [In Development](#in-development) · [New in 2.4](#new-in-24)

![The Bakabase media library](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/hero.png)

## Features

- **Build a library.** Pick a file or folder as an example and preview what Bakabase will import. Path marks can read the artist, genre or season from folder names. [Try it with two movies](docs/best-practices.en.md#start-with-two-movies)
- **Find a work.** Filter by author, tag or rating. Open an author’s data card to find matching works across your library. Drag the cover, synopsis and properties into place to customize the detail view. [Browsing and filtering](https://github.com/anobaka/Bakabase.Docs/blob/main/en/features/resource.md)
- **Fill gaps in your catalog.** Fetch covers and tags from Bangumi, TMDB or DLsite. Health rules can flag folders where no subtitle files or covers were found. Click a score to see why. AI can extract or translate properties and group similar files. [Enhancers](https://github.com/anobaka/Bakabase.Docs/blob/refs/heads/main/en/features/enhancer.md)
- **Play and organize.** Browse images or play videos in the built-in player. Select several works to change their tags together, or batch rename and move files. [File tools](https://github.com/anobaka/Bakabase.Docs/blob/main/en/features/tools.md)
- **Connect platforms.** [Sync your Steam library](docs/best-practices.en.md#steam-library), check playtime and installation status, and launch games through Steam. You can also browse DLsite and ExHentai or download from Bilibili and Pixiv. On supported sites, the Tampermonkey script can capture download links or create tasks directly.

<details>
<summary>View actor data cards and the resource detail layout editor</summary>

![Actor data cards, each with a button to find related works](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/data-card-0.png)

![The layout editor lets you arrange the cover, synopsis, rating and properties](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/resource-detail-layout-1.png)

</details>

<details>
<summary>View the built-in player (NSFW, contains adult content)</summary>

![Previewing media in the built-in player](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/1-resource-media-player.png)

</details>

## Best practices

You can give a show one rating, track each season separately or put favorite episodes on a playlist. Start with what you want to see in the library, then choose which files or folders to import.

[![The same two seasons of Fog Harbor yield one series card, two season cards or four episode cards.](docs/best-practices/seasons.en.svg)](docs/best-practices.en.md#tv-shows-by-series-season-or-episode)

| Your collection | What you can do |
| --- | --- |
| Standalone movies, extras and alternate cuts | [Skip extras or pick a cut at playback](docs/best-practices.en.md#movies-and-alternate-cuts) · [Find a sci-fi movie you can finish in two hours](docs/best-practices.en.md#what-to-watch-tonight) |
| TV shows, weekly anime and box sets | [Compare a show, a season and an episode as library entries](docs/best-practices.en.md#tv-shows-by-series-season-or-episode) · [Check season boundaries and follow sequels](docs/best-practices.en.md#anime-by-air-date-and-story-season) |
| Comics, art books, music and audio | [Find an artist across libraries](docs/best-practices.en.md#comics-and-art-books) · [Play an album without the samples](docs/best-practices.en.md#music-and-audio) |
| Local games, multiple editions and Steam titles | [Choose the right launcher and track editions](docs/best-practices.en.md#local-games-and-editions) · [Sync Steam and pick a game by developer and play status](docs/best-practices.en.md#steam-library) |
| Novels, ebooks and monthly magazines | [Organize books, volumes or chapters](docs/best-practices.en.md#novels-and-ebooks) · [Track missing issues and link files later](docs/best-practices.en.md#keeping-track-of-missing-items) |
| Footage, photos, sound effects, music and project files | [Find shots by project, subject and usable duration, then reuse them across edits](docs/best-practices.en.md#footage-audio-and-project-files) |
| Archives on several drives or a NAS | [Combine folders in one library](docs/best-practices.en.md#multiple-drives-and-network-storage) · [Flag missing covers and subtitle files](docs/best-practices.en.md#checking-for-missing-covers-and-subtitles) · [Review possible duplicates](docs/best-practices.en.md#reviewing-possible-duplicates) |

[See all best practices and folder examples](docs/best-practices.en.md)

## Usage scenarios

| What do you want to do? | Where to start |
| --- | --- |
| Organize and play on the computer that can access your files | [Start the all-in-one desktop app](docs/usage-scenarios.en.md#organize-and-play-on-one-computer). Choose a folder on a local drive or a NAS share the computer can open. |
| Keep the library available when your everyday PC is off | [Run Docker on the NAS](docs/usage-scenarios.en.md#run-the-library-directly-on-the-nas). Mount the NAS’s local media directory into the container. |
| Use a separate always-on server to index files stored on the NAS | [Run Docker on a separate server](docs/usage-scenarios.en.md#run-docker-on-a-separate-server). Mount the NAS share on the server, then pass that mount point into the container. |

Both Docker setups support browsing on the web. To open sidecar subtitles in your own player or comic archives in a reader on the viewing PC, see the [Docker and NAS playback guide](docs/docker-nas-playback.en.md).

## Installation and Updates

| Platform | How to install |
| --- | --- |
| Windows x64 | Choose the `.exe` installer under **Assets** on the [release page](https://github.com/anobaka/Bakabase/releases/latest). The portable ZIP requires manual updates. |
| macOS | Choose the `osx-arm64` package for Apple silicon or `osx-x64` for Intel. [Download the desktop app](https://github.com/anobaka/Bakabase/releases/latest) |
| Linux / NAS | Run the server in Docker and open it in a browser. Choose a [published image tag](https://hub.docker.com/r/anobaka/bakabase/tags) and mount the application data and media separately. [2.4 Docker installation guide](docs/docker-installation.en.md) |

**Set up a new library.** The 2.4 desktop setup wizard lets you start an empty library or import data from a stopped installation. For a fresh Docker deployment, open the full `Server setup:` link in the container logs. [Setup and data import (Chinese)](docs/setup.md)

**Update to 2.4.0 stable.** Quit the desktop app or stop the container and back up the entire application data directory first.

- **Installed 2.3 desktop app.** Reopen the app and update under **System → Configuration → System information → Latest version**.
- **Installed 2.4 desktop app.** Open **System → Configuration → About and updates**. To switch from beta to stable, turn off **Receive beta updates**. Select **Check for updates**, then **Restart to update** when the download finishes.
- **Docker.** Update the image to `anobaka/bakabase:2.4.0` and reuse the existing data and media mounts. [Docker update steps](docs/docker-installation.en.md#update-or-roll-back)

<details>
<summary>Upgrading from before 2.3 or using a LAN update source</summary>

If you’re upgrading from a version older than 2.3, quit the app and back up all application data. Install 2.4.0. The app reuses an existing data directory when it detects one. If the setup wizard appears and you want to keep your library, select **Import existing data** and choose the backup copy.

For a LAN feed, open **About and updates → Desktop update source** on the 2.4 desktop app. Enter the trusted feed root containing the platform directories such as `win-x64/`. Older clients can set `BAKABASE_UPDATE_URL` before launch. To switch back, remove that variable, restart and select **Restore official source**. Enable beta updates if the feed only publishes betas.

</details>

## In Development

The following features are currently available in the `2.5.0-beta` channel (on desktop, turn on **Receive beta updates** under **About and updates**; on Docker, pull the latest beta tag). The screenshots use fictional all-ages works in the Chinese interface. Select any preview to view it at full size.

### Built-in Resource Detail Layouts & Responsive Views

The resource detail view now includes **3 built-in widescreen presets** that you can switch directly from the modal toolbar and fine-tune in the layout editor:

- **Widescreen Hero (default)**: A 3:9 hero header keeps the cover, rating, likes, last-played timestamp and primary Play button immediately reachable, over a 9:3 properties and metadata workspace.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-hero-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-hero-cn.png" width="740" alt="Widescreen Hero preset showing a fictional animated film with a 3:9 header for cover, rating, likes, playback actions and synopsis above 3-column custom properties and a metadata rail"></a>
</p>

- **Media Split Workspace** (left) and **Widescreen 3-Column** (right): Split Workspace groups the cover, playback actions, engagement and library/collection chips in the left rail while dedicating the right pane to title, timestamps, synopsis and 3-column properties; 3-Column spreads actions, properties and organization across a 3:6:3 layout for ultrawide displays.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-split-workspace-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-split-workspace-cn.png" width="400" alt="Media Split Workspace preset with cover, playback controls, rating, likes and metadata on the left and title, synopsis and 3-column properties on the right"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-three-column-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-three-column-cn.png" width="400" alt="Widescreen 3-Column preset with cover and actions on the left, synopsis and custom properties in the center, and timestamps and organization metadata on the right"></a>
</p>

- **Responsive Wide / Compact Breakpoints with Per-Section Auto-Follow**: Below `880px` (split-screen windows, tablets or phones), the detail modal automatically adapts to a 4-column compact layout with responsive modal sizing, capped cover height and 1–2 column properties. By default every compact section follows your wide layout; in the layout editor’s **Compact (<880px)** tab, you can detach individual sections as **Custom** or restore **Follow wide** at any time without maintaining two full layouts.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-compact-editor-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-compact-editor-cn.png" width="580" alt="Layout editor compact breakpoint tab showing a centered 4-column narrow canvas preview and per-section Follow wide / Custom controls on the right"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-mobile-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-mobile-cn.png" width="168" alt="Mobile responsive detail modal showing a height-capped cover, paired like and seen-in-list chips, single-row action controls and single-column properties"></a>
</p>

### Resource Tabs, Filter Combinators & Pagination Navigation

- **Color-coded draggable tabs**: A constant-height tab strip stays anchored at the top with drag-and-drop reordering, inline renaming, middle-click close, bulk close actions and a searchable **All tabs** switcher. Right-click any tab to apply a preset color or open the color palette for a custom hex shade; duplicating a tab preserves its color.
- **Floating between-condition logic toggle**: Replaces the redundant group header text with a diagonal-offset Venn icon button floating centered between adjacent filter conditions. Hovering highlights sibling connectors in the same group, and clicking toggles between Match all (AND) and Match any (OR).
- **Quick page jump & scroll-up previous-page loading**: Jump straight to any page number from the pagination bar, or scroll upward at the top of a later page to prepend the previous page while preserving your viewport position.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/resource-tabs-color-filter-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/resource-tabs-color-filter-cn.png" width="740" alt="Resource page showing six color-coded tabs with the preset and palette color picker open, diagonal Venn logic toggles floating between filter cards on the left, and pagination with a quick page jumper at top right"></a>
</p>

### Redesigned Playlists & Master-Detail Manager

The redesigned toolbar popover (left) adds inline creation with empty/duplicate validation, cover thumbnails, one-click browser playback and inline delete confirmation. Selecting **Manage** opens a Master-Detail dialog (right) with drag-and-drop ordering for both playlists and items, slideshow interval presets, isolated draft save/discard state and a slide-over resource search drawer for batch-adding items.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-popover-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-popover-cn.png" width="400" alt="Redesigned playlist toolbar popover listing three playlists with cover thumbnails, item counts, slideshow intervals, and New / Manage buttons"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-manager-picker-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-manager-picker-cn.png" width="400" alt="Master-Detail playlist manager dialog with sortable playlists on the left, ordered items in the center, and a slide-over resource search drawer filtered by media library on the right"></a>
</p>

### Other 2.5 Beta Highlights

- **Cover ratings, likes and list-appearance tracking**: Rate and like works directly from cover cards and track which items have already appeared in a list, backed by a normalized resource entity store so interactions update in place without reloading cards.
- **Bilingual MCP Server**: Exposes Bakabase APIs through the Model Context Protocol for AI clients.
- **Optional instance access password**: Protect self-hosted or LAN Bakabase instances with a password gate.
- **Automatic pause & resume for restricted download sources**: Pauses active downloads when an upstream source restricts access and resumes once access is restored.

<details>
<summary>GitHub issues for 2.5 in-development features</summary>

- [Pagination quick jump & scroll-up prepend #1736](https://github.com/anobaka/Bakabase/issues/1736) · [Redesigned resource tab bar & drag reorder #1737](https://github.com/anobaka/Bakabase/issues/1737) · [Floating filter combinator & playlist redesign #1738](https://github.com/anobaka/Bakabase/issues/1738) · [Customizable resource tab colors & palette #1739](https://github.com/anobaka/Bakabase/issues/1739)
- [Widescreen detail presets & profile localization #1733](https://github.com/anobaka/Bakabase/issues/1733) · [Responsive compact layout & per-section follow #1734](https://github.com/anobaka/Bakabase/issues/1734) · [Normalized resource entity store #1732](https://github.com/anobaka/Bakabase/issues/1732)
- [Cover ratings, likes & list visibility #1729](https://github.com/anobaka/Bakabase/issues/1729) · [Cover like refinements & feedback #1731](https://github.com/anobaka/Bakabase/issues/1731)
- [Bilingual MCP server #1724](https://github.com/anobaka/Bakabase/issues/1724) · [Instance access password #1725](https://github.com/anobaka/Bakabase/issues/1725) · [Pause & resume on source restrictions #1727](https://github.com/anobaka/Bakabase/issues/1727)

</details>

## New in 2.4

Bakabase 2.4.0 can download and organize files as part of an acquisition task and manage libraries on several devices in one window. The screenshots use fictional examples in the Chinese interface. Select any preview to view it at full size. [2.4.0 release notes](https://github.com/anobaka/Bakabase/releases/tag/v2.4.0)

[Acquire resources](#acquire-resources) · [Downloads](#download-center) · [Folder naming](#resource-folder-naming) · [Post parser and memo](#post-parser-and-collection-memo) · [Device management](#workspaces-devices-and-everyday-tools)

### Acquire Resources

Collections show which works are missing files. Subscriptions can find new releases. Choose a source and Bakabase downloads, extracts and delivers the files to your chosen folder. Filter stalled tasks by cause. If an archive needs a password, supply it and continue from that step. You can also give the task files you already have.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-tasks-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-tasks-cn.png" width="740" alt="The acquisition list shows a download in progress, a task waiting for an archive password and a completed delivery"></a>
</p>

Select several tasks to choose how each one resumes. Open the speed indicator to compare each task’s download speed with its file read and write speeds over the last five minutes.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-plan-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-plan-cn.png" width="400" alt="Batch recovery with reanalysis selected for a science fiction audio drama and resume selected for a soundtrack"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-throughput-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-throughput-cn.png" width="400" alt="Two task charts showing five minutes of download speed and file read and write speeds"></a>
</p>

### Download Center

Queue direct links, magnets, torrents and cloud shares together to track progress, speed and time remaining. Sources include Baidu Netdisk, Google Drive, GoFile, PikPak, Pixeldrain and public SharePoint folder shares. TeraBox currently supports authorization and file listing only.

PikPak saves a public share to your authorized account, waits if space runs low and can clean up its copies once it verifies the downloaded originals. For OneDrive, use rclone to download account folders. Public MEGA links require the full decryption key and Bakabase’s managed Linux runtime. [Cloud sources and account setup](docs/cloud-downloads.md#use)

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-center.webp"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-center.webp" width="400" alt="Cloud and BitTorrent downloads in progress alongside a verified download and a queued HTTP task"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-sources.webp"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-sources.webp" width="400" alt="The task creation dialog offers direct links, torrents and cloud providers, with TeraBox marked unavailable"></a>
</p>

### Resource Folder Naming

Scan an anime folder to preview a folder for each season or film. Group subtitles and extras with the right videos, then apply just the groups you selected. Files keep their original names. [Folder naming guide (Chinese)](docs/local-file-organization/resource-folder-naming.md)

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png" width="740" alt="Two seasons with proposed folder names. Season one is expanded to show its videos and subtitles. Only season two is selected for changes."></a>
</p>

### Post Parser and Collection Memo

**Post Parser** extracts links, access codes and archive passwords from a post and its replies. Review the mirrors, choose the release or extras you want and create an acquisition task.

**Collection Memo** shows gaps in a series on a timeline. The fictional island journal below is missing its September issue. Once you find it, you can join the collected ranges on either side.

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/post-parser.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/post-parser.png" width="400" alt="A parsed island illustration book with two download mirrors, their archive passwords and a separate low-resolution preview"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png" width="400" alt="Green ranges mark collected issues of a monthly island illustration series, with a gap for the missing September issue"></a>
</p>

### Workspaces, Devices and Everyday Tools

Keep films on a NAS and comics on another computer, then pair and authorize those devices to search both libraries in one list. You can also see acquisition tasks and collection memos across devices. Media stays in place. Map a path your player can access to play a remote file. Switch between independent desktop workspaces, or sync custom properties, options and extension groups across devices and review conflicts.

![A desktop manages a cinema NAS and an anime server. Amber arrows show the direction of authorized management and purple arrows show definitions syncing.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v24/multi-device-map-en.jpg)

<details>
<summary>GitHub issues for these features</summary>

- [Acquisition and recovery #1690](https://github.com/anobaka/Bakabase/issues/1690) · [Filters and throughput #1691](https://github.com/anobaka/Bakabase/issues/1691)
- [Download queue #1661](https://github.com/anobaka/Bakabase/issues/1661) · [Speed history #1687](https://github.com/anobaka/Bakabase/issues/1687) · [Cloud providers #1666](https://github.com/anobaka/Bakabase/issues/1666)
- [Additional sources #1692](https://github.com/anobaka/Bakabase/issues/1692) · [PikPak storage and cleanup #1693](https://github.com/anobaka/Bakabase/issues/1693)
- [Folder naming #1689](https://github.com/anobaka/Bakabase/issues/1689) · [Post grouping #1540](https://github.com/anobaka/Bakabase/issues/1540) · [Collection timeline #1506](https://github.com/anobaka/Bakabase/issues/1506) · [Cross-device access and editing #1694](https://github.com/anobaka/Bakabase/issues/1694)

</details>

## Documentation and Contributing

[User guide](https://github.com/anobaka/Bakabase.Docs/tree/main/en) · [Report a problem or suggest a feature](https://github.com/anobaka/Bakabase/issues) · [Development guide](https://github.com/anobaka/Bakabase.Docs/blob/main/en/development.md) · [Star history](https://www.star-history.com/#anobaka/Bakabase&Date)
