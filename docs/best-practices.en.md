[中文](best-practices.md) · [English](best-practices.en.md) · [Back to Bakabase](../README-en.md)

# Bakabase best practices for managing your collection

Imagine a show with two seasons and two episodes per season. Want to rate the whole show once? Give it **one card**. Want to mark season one as finished and season two as in progress? Use **two cards**. Want to save a favorite episode to a playlist? Give each episode its own card for a total of **four**. All three approaches work with the same files.

Bakabase calls each entry in the list a **resource**. Decide what you want to find, rate or play on its own. That tells you what to import as one resource.

| What do you want to do? | Start here |
| --- | --- |
| See what Bakabase will import before you build a library | [Try two movies](#start-with-two-movies) |
| Keep loose movies, folders with extras and multiple cuts of a film | [Choose one card per file, movie or cut](#movies-and-alternate-cuts) |
| Pick a sci-fi movie with Chinese subtitles that fits into two hours | [Combine folder names, online metadata and your own notes](#what-to-watch-tonight) |
| Tell dozens of `S01` folders apart or follow a show week by week | [Choose a series, season or episode](#tv-shows-by-series-season-or-episode) |
| Browse anime by broadcast season or split a release with continuous episode numbers | [Track air dates, story seasons and sequels](#anime-by-air-date-and-story-season) |
| Read comics stored as loose pages or archives and find an artist’s other books | [Import volumes and find artists across libraries](#comics-and-art-books) |
| Listen to an album without the sample track or make a playlist of favorite songs | [Choose albums or individual tracks](#music-and-audio) |
| Pick a launcher from a folder full of utilities or keep an older game edition | [Choose one card per game or edition](#local-games-and-editions) |
| Choose what to play next across Steam and local games | [Sync Steam, filter by developer and launch on your gaming PC](#steam-library) |
| Keep an EPUB and a PDF of one volume or a text file per chapter | [Organize books, volumes or files and track your reading](#novels-and-ebooks) |
| Find five seconds of rainy night footage and the sound of waves | [Catalog clips, photos, sound effects, music and project folders](#footage-audio-and-project-files) |
| Track a missing volume, a gap in a monthly series or a game you bought but haven’t installed | [Record an item now and link its files later](#keeping-track-of-missing-items) |
| Audit a large library spread across drives | [Find missing covers and subtitles](#checking-for-missing-covers-and-subtitles) · [Review possible duplicates](#reviewing-possible-duplicates) |
| Reuse categories on a new drive or play a NAS file on another computer | [Set up multiple drives and network storage](#multiple-drives-and-network-storage) |
| Keep a personal review or check a batch rename before changing files | [Choose a preferred source](#keeping-your-own-synopsis) · [Preview a rename](#cleaning-up-a-download-folder) |

These examples use Bakabase 2.4.0. Newer controls are marked **2.5 beta**. A working Docker library inspired several of the techniques here, including combining folders across drives, reading properties from paths, choosing playable files by type and deducting health points for missing covers. The titles and paths are fictional.

Each diagram illustrates a setup and its expected result. Some examples also include expandable screenshots of the Chinese interface.

## Start with two movies

![Import two movie folders or three individual videos. Movies/Blue Whale Weather Station/ holds Feature.mkv, Feature.zh.srt and Extras.mp4. Movies/Paper Moon Post Office/ holds Feature.mkv.](best-practices/movies.en.svg)

1. Open **Media Library → Overview**. You can create a Movies library here or leave that for later. Select **Add local resources** and choose `Movies/` as the starting folder. In Docker, choose a folder the container can see, such as `/media/Movies`.
2. Expand the tree and select the **`Blue Whale Weather Station/` folder**. **Import preview** should show just *Blue Whale Weather Station* and *Paper Moon Post Office*. Try selecting `Feature.mkv` instead. The preview now shows **three videos**, including `Extras.mp4` at the same depth.
3. Select the folder again. Choose Movies if you’ve created that library, or select **Leave unfiled**. Click **Save and sync**. Open *Blue Whale Weather Station* under **Resource** and check that you can find the feature and the extras. When you add a third movie folder at the same level, sync these marks again.

A **resource mark** determines what gets a card. A **media library** gives you a way to find it. Once you’ve created libraries under **Media Library → Overview**, open a film’s details to add it to both Animated Movies and 4K Favorites. It can also appear in a Films of the Year collection, all from one copy on disk.

<details>
<summary>View the movie detail screenshot (2.5 beta, Chinese interface)</summary>

![Blue Whale Weather Station in the Chinese interface. Runtime, genre and subtitle languages appear on the left, with two libraries and two collections on the right.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-hero-cn.png)

*The 2.5 beta detail view in Chinese. You can add a cover and properties after import. Start with two or three fields you’ll actually use to filter your library.*

</details>

### Settings used throughout this guide

- **Media Library → Library Setup** lets you add marks to a folder. The starting folder is level 0 and its direct children are level 1. Import works with a resource mark first. Property marks fill in values and library marks assign categories. Both apply only to existing resources.
- **Data Management → Custom Property** lets you create fields such as Runtime or Show title. In **Media Library → Resource Profile**, create a profile, limit it to the relevant library and select **Preview matching resources**. Then link properties, set a display name or configure playback. An empty filter matches every resource.
- **Already tried another import rule?** Edit it under **Media Library → Library Paths**. Adding a rule leaves the old one active. Review records that will stop matching and keep any ratings and notes you need. You can remove old records while keeping their files on disk.

## Movies and alternate cuts

| What’s on disk | What you want | What to import |
| --- | --- | --- |
| `Movies/Coastline.mkv` and `Movies/Echo.mp4` alongside subtitle files | One card per film | Start at `Movies/` and select a video. Quick import matches recognized videos at that level. Subtitles get no separate cards. |
| `Movies/Coastline/` contains the feature, extras and a poster | Find *Coastline* once and play the feature directly | Import level 1 folders. Limit playable files as described below. |
| `Coastline/Feature-Theatrical.mkv` and `Coastline/Feature-DirectorsCut.mkv` | Share one synopsis and rating, then pick a cut each time | Import the `Coastline/` folder. In **Resource page settings → Playback & previews → When multiple files can be played**, select **Let me choose**. |
| You rate the two cuts and record their picture quality separately | Two cards you can still find together | Import only the two feature files or their individual edition folders. Set a **Single choice** property called Edition on each resource and add both to a *Coastline* collection. |

![One Coastline card lets you pick the theatrical or director’s cut at playback. Two cards let you rate each cut separately.](best-practices/cuts.en.svg)

**Skip extras when you press Play.** In the profile for these movie folders, open **Resource Profile → Playback and opening → Playable Files** and enter `.mkv .mp4`. If each main file starts with `Feature`, set the file name pattern to `^Feature`. Save and select **Run rule**. In the built-in player, select **Configured file matches** to check the result. Switch back to **All files in resource** to see the extras. The rule searches subfolders, but the regex sees only the file name including its extension. It can’t exclude a file by its parent folder’s name.

**Mix loose files and movie folders under one root.** Suppose `Movies/` also contains `Loose/` with individual videos. First add a resource mark on `Loose/` for videos one level down and enable **Set as Resource Boundary**. Then import level 1 folders under `Movies/`. Check that each loose video gets its own card and that `Loose/` itself gets none. Link both sets of resources to the Movies library.

**What if `^Feature` skips a loose file called `Coastline.mkv`?** Give Movies a low-priority profile with just `.mkv .mp4` as playable files. Add movies that use the `Feature` naming convention to a second library called Movies with extras. Give its profile a higher priority number and specify both extensions and `^Feature`. The highest-priority playable file setting wins. The extension lists don’t combine. Leave the player unset in the second profile to use the player from Movies.

## What to watch tonight

You have two hours for a sci-fi film with Chinese subtitles. Each part of that search can come from a different source.

1. **Use your existing categories.** For `Movies/Sci-Fi/Blue Whale Weather Station/`, import level 2 folders under `Movies/`. Create a multiple-choice Genre property and add a property mark for resources at the same level. Set **Value base path** to **Mark location** and use level `+1` to get `Sci-Fi`. If your movies all sit in one folder, enter genre manually or get it from an enhancer.
2. **Fill in running times.** Create a numeric property called Runtime (minutes). You can enter values by hand. To fetch them in bulk, enter your API key under **System → Third Party Config → TMDB**. Open **Metadata enhancement** in the movie profile and map TMDB’s **Runtime** to your new field. You can also map **Title**, **Release Date** and **Cover**. Use **Validate Configuration** to run the enhancer on one real film. TMDB movie search uses the first result, so check the title, year and minutes before you save and select **Run rule**.
3. **Record subtitles you’ve checked.** Create a **Multiple choice** property called Subtitle languages. In each film’s details, select the languages that actually work. On the resource page choose **Match all** and combine `Genre contains Sci-Fi`, `Runtime (minutes) at most 120` and `Subtitle languages contains Simplified Chinese`.

![The 118-minute sci-fi film Blue Whale Weather Station has Simplified Chinese subtitles and fits the two-hour limit. The 145-minute cut is too long.](best-practices/tonight.en.svg)

The 118-minute *Blue Whale Weather Station* with Simplified Chinese subtitles qualifies. The 145-minute extended edition falls outside the time limit. To distinguish cuts, import each one separately and record its actual runtime. A website may list a single runtime for the film.

## TV shows by series, season or episode

![Import Shows/Fog Harbor/ as one show, two seasons or four episodes. S01/ holds S01E01.mkv, S01E01.ass and S01E02.mkv. S02/ holds S02E01.mkv and S02E02.mkv.](best-practices/seasons.en.svg)

Start at `Shows/` and try each sample in quick import. **Save only the rule that suits you.**

| How you watch | Select | Preview | How to use the result |
| --- | --- | --- | --- |
| Review the entire show once | `Fog Harbor/` | 1 folder | Rate the show and choose an episode inside the resource. |
| Wait until a season is complete | `S01/` | 2 folders | Create a **Single choice** property called Watch status. Mark season one Finished and season two To watch. |
| Follow weekly or replay a favorite episode | `S01E01.mkv` | 4 videos | Rate a single episode or add it to a playlist. Next week’s episode gets a card of its own after you sync. |

**Tell all those S01 folders apart.** For a resource per season, add two property marks to `Shows/` that match level 2 resources. Use **Each resource** as the base for both. Read level `-1` into Show title and level `0` into Season. Insert both properties in the profile’s **Display name** field to form `{Show title} · {Season}`. The cards read *Fog Harbor · S01* and *Fog Harbor · S02*. The folders on disk stay `S01` and `S02`.

In the **2.5 beta**, choose **Fill from an example** when adding the Show title property mark. Select the imported `S01/` folder and choose **Parent folder**. Check that the example values include `Fog Harbor`, then save and sync.

**Only some shows have season folders.** For `Old shows/Title/01.mkv` and `New shows/Title/S01/01.mkv`, put separate rules on `Old shows/` and `New shows/`. To get a card per episode, match videos at levels 2 and 3 respectively and link both to the same Shows library.

<details>
<summary>View episode cards and filters (2.5 beta, Chinese interface)</summary>

![Each episode has its own card. The panel on the left filters by library, watch status and theme.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/resource-tabs-color-filter-cn.png)

</details>

## Anime by air date and story season

![In this 25-episode release, the episode guide places episode 13 at the start of season two as S02E01.](best-practices/anime.en.svg)

- **Revisit a broadcast season.** For `Anime/2025-04/Fog Harbor S02/`, import level 2 folders. Use a property mark to read level `+1` from `Anime/` into Broadcast season. Filter for `2025-04` to find shows that aired that April. Record the story season separately so you can also find season two.
- **Handle a release numbered from 01 to 25.** To keep the release intact, import its folder as one resource. To split it into seasons on disk, open **Tools → Resource folder naming**, choose **Anime** and select **Scan and preview**. Some shows have an official episode guide. Check whether episode 13 overall is season two’s first episode. Review where the subtitles, specials and movies will go before selecting groups to apply. Applying moves the files and keeps their original names within each group. The tool currently recognizes anime. [Season detection and manual adjustments in Chinese](local-file-organization/resource-folder-naming.md)
- **Look for sequels and side stories.** Create a series collection under **Data Management → Collections**. Open **Subscriptions → Add subscription**, choose **Bangumi** and **Series**, and enter a subject URL or ID. Under **Relations to follow**, choose **续集** (sequel) and **外传** (side story). Explicitly select the destination **Collection**. Leave **Get missing resources automatically** off, save and select **Check now**. The first check builds the list. Keep the service running and the subscription enabled for future checks. The subscription finds related works. You still need to check for missing episodes separately and provide a usable source to obtain files.

<details>
<summary>View the season and subtitle review screen (Chinese interface)</summary>

![The first season expands to show its videos and subtitles. The second is selected. Each group shows its proposed folder name.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png)

</details>

## Comics and art books

![Searching for Lin Zhou finds three works. Comics/Lin Zhou/Tides/ holds 01/ with 001.jpg and 002.jpg, plus 02.cbz. Art books/Lin Zhou/Coastal Sketches/ holds 001.jpg.](best-practices/comics.en.svg)

**Read one volume at a time.** Under `Comics/` import folders at level 3 and use a second rule for `.cbz` files at the same level. You’ll see two resources, volumes 01 and 02. Open volume 01 to flip through its pages. To give the whole series a single rating, import the `Tides/` folder at level 2 instead. For archives, add `.cbz` to playable files and choose a comic reader in the desktop app.

**Find an artist across libraries.** Keep the comics by volume and import level 2 folders under `Art books/` for one resource per book. Create a **Single-line text** property named Artist and reuse it in both libraries. Read level `+1` from each starting folder to get `Lin Zhou`. For the comics, also read level `-1` from each volume into Series to get `Tides`. Filtering for `Artist = Lin Zhou` should now return both volumes and the art book.

- For a folder named `[Lin Zhou] Coastal Sketches/`, base the Artist property on **Each resource**, choose **Extract with regex** and enter `^\[([^\]]+)\]`. The first capture group gives you `Lin Zhou`.
- To browse an artist directory, open **Data Management → Data Cards → New Card Type**. Select Artist under both **Identity Properties** and **Match Properties**. The first identifies each card and the second finds the artist’s works. Enter `{Artist}` in **Display Name Template**. Choose **Create Initial Data → Only from resource values** and check the estimated count first. Use the search button on Lin Zhou’s card to confirm you get all three resources.
- To keep collecting this artist’s work, save `Artist = Lin Zhou` under a collection’s **Filter criteria**. Matching resources across the catalog join automatically. You can still add exceptions manually, such as a book published under a pen name.

## Music and audio

`Music/Lin Zhou/Tides Soundtrack/` contains `01 Overture.flac`, `02 Night Voyage.flac`, `Sample.flac` and `Cover.jpg`.

![The Tides Soundtrack rule plays 01 Overture and 02 Night Voyage, skipping the sample and cover.](best-practices/audio.en.svg)

- **Play the album.** Import the level 2 album folder and read Artist from its parent. Set playable files in the music profile to `.flac` with the file name pattern `^[0-9]{2}\s`. Run the rule. **Configured file matches** should contain just the two numbered tracks.
- **Build a playlist track by track.** To rate *Night Voyage* separately, import files at level 3. Read level `-1` from each resource into Album and `-2` into Artist. Add individual songs to your playlist. Matching every `.flac` also imports the sample. To keep it off the resource list, restrict names in the resource mark. Playback rules only control which files open.
- **Find audio dramas by voice actor.** For `Audio/Studio/Title/`, import level 2 folders. Read Studio from the parent folder and add the cast to a multiple-choice Voice actors property. Filter by one performer to find their work across studios. An ensemble production still gets just one card.

<details>
<summary>View a playlist with entries from several libraries (2.5 beta, Chinese interface)</summary>

![The playlist contains movies, music and audio drama. Use the panel on the right to filter by library and add entries.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-manager-picker-cn.png)

</details>

## Local games and editions

![Games/Fog Harbor/ gets one card. Only Start.exe launches. Config.exe, Uninstall.exe and Soundtrack/01 Overture.flac stay out of the list.](best-practices/games.en.svg)

**Launch the game from its cover.** In the Windows desktop app, import level 1 folders under `Games/`. Expect just one card for *Fog Harbor*. Check which program you normally use to start the game before setting up playback.

1. In **Media Library → Resource Profile**, limit the profile to games with the same launcher name. Under **Playback and opening → Playable Files**, enter `.exe` and set **File Name Pattern** to `^Start\.exe$`. Save and select **Run rule**. Only `Start.exe` should match. The setup utility, uninstaller and soundtrack stay out of the list.
2. In **Playback settings**, put **Local file · Custom player** first. Check that no player handles `.exe` or all file types so the system opens the program you verified. The rule searches subfolders too. If several files share the name, use **Let me choose** and check the path.

**Keep the original and the remaster.** With `Games/Fog Harbor/Original/` and `Games/Fog Harbor/Remastered/`, import level 2 folders for separate ratings. Read level `-1` from **Each resource** into Game title and level `0` into Edition. Use `{Game title} · {Edition}` as the display name. If you only want to track whether you’ve finished the game once, import the level 1 folder and choose an edition at launch.

**Share a backlog with Steam.** Create a single-choice Play status property with Want to play, Playing and Finished. Set both the local copy of *Fog Harbor* and a synced Steam game to Want to play. Under **Data Management → Collections**, create *Weekend backlog*, save `Play status = Want to play` as its filter and leave automatic acquisition off. Both games should appear. Use just the filter if you want games to leave when their status changes. Manually added members stay in the collection.

## Steam library

**What’s in your account, what’s installed here and what do you want to play?** A game can already be in your Steam library and on your [weekend backlog](#local-games-and-editions) before you install it. The synced list can also include free games you’ve played, so use your purchase history to verify purchases.

![Sync lists games in your Steam account. The server detects installed games, and Steam on the current device handles launch requests.](best-practices/steam.en.svg)

### Sync and pick a game

1. To check installations on your gaming PC, use the desktop app on that PC and switch to its own server. Open **Other Platforms → Steam → Configure → Accounts → Add Account**. Enter a label, your API key and your personal numeric 64-bit Steam ID, then save. The form includes a **Get Steam API Key** link. The Steam ID identifies your account. An App ID identifies a game.
2. On the Steam page, select **Sync now** and confirm. When it finishes, search by game name or App ID. Check **Account**, **Playtime**, **Last played** and **Installed**. **Refresh** only reloads the current list. Leave **Re-fetch metadata** unchecked for routine syncs. It clears cached metadata and covers for this source.
3. Let the background resource sync finish, then filter the **Resource** page by `Source contains Steam`. You can set Play status even for uninstalled games. To find another game by a favorite studio, open Steam’s **Configure → Metadata Sync** and map **Developers** to a multiple-choice property of the same name. Once store details arrive, combine `Developers contains your studio` with `Play status = Want to play`. **Re-apply Mappings** updates all linked resources from that source with cached details.

### Launching, installing and keeping up with new games

| What you want | Where to go | What to check |
| --- | --- | --- |
| Play now | Select **Launch in Steam** on the Steam page or **Open in Steam on this device** in a resource’s playback menu. | The request goes to Steam on the device you’re using. Install the client, sign in to the right account and allow Steam links to open. |
| Attach an installation to a synced game | On the server that owns the resource, open **Get resource files** on a game with no local files. Choose Steam and **Obtain or link platform files**, then **Acquire with workflow**. | Bakabase links an existing installation in place. If installation is needed, confirm the Steam dialog on the computer running the server. Use Steam to move the game to another drive later. |
| Follow the whole library | Set an interval in minutes under **Auto Sync** in Steam settings. Create a separate *Steam library* collection. Under **Subscriptions → Add subscription**, choose Steam and **Library**, select the destination collection, leave automatic acquisition off, save and select **Check now**. | The subscription reads the list already synced to Bakabase. If a new game is missing, sync Steam first, then check the subscription. Collection progress counts local files, so games you own but haven’t installed may appear as missing. |

**Why can I play on my PC while Docker shows the game as uninstalled?** The **Installed** column reflects what the Bakabase server can detect in its own environment. Opening Docker’s web interface on your gaming PC doesn’t expose its Steam folders to the container. A headless server can link an existing installation folder it can access. It can’t open an installation dialog on another computer.

## Novels and ebooks

Suppose `Books/Lin Zhou/Tides/` contains `01.epub`, `01.pdf` and `02.epub`. Decide whether you want to review the whole novel, each volume or each edition.

![Tides gets one card as a whole book, two for the EPUB volumes, or three if you also import the PDF of volume 01.](best-practices/books.en.svg)

| How you read | Import rule under `Books/` | What you get |
| --- | --- | --- |
| Track progress for the whole book | Import the `Tides/` folder at level 2. | One card. Create a single-choice Reading status and a numeric Last chapter read property. Update them manually as you read. |
| Read each volume as an EPUB | Select `01.epub` in quick import. | Two cards, one for each EPUB at that level. The PDF stays on disk without creating another card for volume 01. |
| Compare the ebook against a scan | Add a second file rule for PDFs at level 3. | Three cards, each with its own proofreading notes. If both formats already sit inside `Tides/01/`, import volume folders instead to share notes between formats. |

When importing individual files, read level `+1` from `Books/` into Author and level `-1` from each file into Book title. Set playable files to `.epub .pdf` in your books profile. Under **Players** in the desktop app, choose a reader for each extension. For a NAS library, check that the reader can open [the mapped file](docker-nas-playback.en.md).

**One TXT file per chapter.** If `Serials/Tides/` contains `001.txt`, `002.txt` and `Notes.txt`, import the `Tides/` folder. Set playable files to `.txt` and the file name pattern to `^[0-9]{3}\.txt$`. Run the rule and check **Configured file matches** in the built-in player. Only the two chapters should appear. For garbled Chinese text, try GB18030 under **Encoding**. Text previews read at most 512 KiB. Open longer books in your reader.

For notes on individual chapters, import files under `Tides/` instead. Set a resource mark to match the numbered chapter files one level down. Check that the preview shows two entries, then fill in Chapter notes for each. Playable file settings alone won’t split a resource into chapters.

**A novel shares its title with an anime and a game.** In the books profile, set the Bangumi enhancer’s **Priority subject type** to **Book**. Choose **Game** in the games profile. Use **Validate Configuration** on one book and check the cover, title and volume. If the preferred category has no match, the search expands to all categories and may return an adaptation first.

## Footage, audio and project files

You’re editing *Harbor Short* and need at least five usable seconds of a rainy night shot, plus the sound of waves. Import files individually for material you select shot by shot. Import a folder when you need to keep a project together for delivery.

| Material and path | What to import | How to find it again |
| --- | --- | --- |
| Footage at `Clips/Harbor Short/Camera A/Rainy night_001.mov` | Match `.mov` and `.mp4` at level 3 under `Clips/` for one card per clip. | Read level `+1` from the root into Project and level `-1` from each file into Camera. Extract Scene from each file name with `^([^_]+)_` to get `Rainy night`. |
| Photo at `Photos/Coast/IMG_01.jpg` with matching RAW and XMP files | Import the `Coast/` folder for one entry per shoot. For individual ratings, import just the JPEGs at level 2. | Filter for top-rated shots and locate originals by the shared file name. Rating a JPEG doesn’t write stars into RAW or XMP files. |
| Sound effect at `Effects/Ambience/Waves.wav` | Import audio files at level 2 under `Effects/`. Read Effect category from the parent folder. | Filter for Ambience, search for Waves and audition different intensities in a playlist. |
| Music at `Scores/Soundtrack/Night Voyage.flac` | Import tracks. Fill in a numeric BPM property and a multiple-choice Mood property by hand. | Combine `BPM at least 90`, `BPM at most 110` and `Mood contains Upbeat`. For whole albums, see [Music and audio](#music-and-audio). |
| A project at `Packs/Harbor Intro/` with `Preview.mp4`, source files and notes | Import level 1 folders. Set playable files to `.mp4` and the pattern to `^Preview\.mp4$`. | Play the preview before opening the project folder. Keep the source link and usage notes on the same card. |

### Find five seconds for the cut

1. Review clips and fill in Usable seconds and a multiple-choice Subject property. If only six seconds of a 30-second clip are steady, enter 6. Create a single-choice Selection status. To mark a batch as Shortlisted, select the clips, right-click and choose **Bulk edit properties**.
2. In resource filters, switch to **Advanced**. Set the root group to **Match all**. Add `Project = Harbor Short`, `Scene = Rainy night`, `Selection status = Shortlisted` and `Usable seconds at least 5`.
3. Add a **Match any** subgroup with two conditions, `Subject contains Pier` and `Subject contains Lighthouse`. A six-second lighthouse shot and an eight-second pier shot both qualify. A three-second pier shot drops out. Selecting both values in a single **Contains** condition would require both subjects in the same shot.

![The rough cut needs five usable seconds of rainy night footage. The six-second lighthouse and eight-second pier qualify. The three-second pier falls short.](best-practices/footage.en.svg)

Add the chosen clips, waves and music to a *Harbor Short rough cut* collection. You can use the same waves in the next project while the file stays in the effects library. For precise in and out points, add an Edit notes field such as `00:12–00:18` and trim the clip in your editor.

## Keeping track of missing items

| What to track | What to do | What to look for |
| --- | --- | --- |
| Which of the three *Tides* volumes you’re missing | Create a collection in **Data Management → Collections**. Add your two volumes from the resource page. In the collection’s **Resources** tab, click **Add a resource you do not have** and enter *Tides Vol. 03*. | You have 2 of 3 volumes. The missing list shows volume 03. Ignored specials don’t count toward the total. Progress reflects local holdings, so supply the expected titles yourself. |
| A game you bought but haven’t installed | Open **Media Library → Library Setup → Record a resource**. Enter one name or supported store URL per line. Mark it Purchased using a custom Purchase status property. | You can search for the game and fill in its properties before you have local files. Recording a name alone starts no download. |
| A monthly magazine you collected through August and resumed in October | Add a target in **Tools → Collection Memo**. Enter the two periods you’ve collected, June through August and October through November. | September appears as a gray gap. Once you’ve confirmed you have that issue, click the gap and confirm to join the periods. The timeline uses your entries. It won’t scan your folders for missing issues. |

![Linking the volume 03 folder to the missing Tides entry brings the collection from two of three volumes to three of three.](best-practices/collection.en.svg)

**When volume 03 arrives**, open the missing resource on the server that owns it. Choose **Get resource files → Link an existing resource folder** and select the volume 03 folder the server can read. Return to the collection and check for 3 of 3. If another resource already uses that folder, continuing merges it into the current record and removes the other record. Verify that both refer to the same edition first. If an acquisition task is running, check its progress before proceeding.

**Keep using your own downloader.** In **Tools → Acquire Resources → Download settings**, set separate pending processing and library folders. In **Tools → Workflows**, create a workflow from the **Import after an external download** template and select it when acquiring the resource. Once the task is waiting for files, deliver the completed download to the server’s pending processing folder. Use **Assign to this task** if the match is unclear. This workflow moves the files, preserves subfolders and links the resource without extracting archives by default. Hand over a copy if your downloader needs the original.

<details>
<summary>View the September gap in Collection Memo (Chinese interface)</summary>

![Collection Memo in Chinese. Green bands show the months collected for the Windvane Island Atlas, with a gap in September.](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png)

*The Chinese interface shows a gap between the two periods for Windvane Island Atlas.*

</details>

## Checking for missing covers and subtitles

Open **Data Management → Health score → Add profile**. Under **Resources**, limit the profile to anime folders imported by season. Set **Base score** to 100 and add two independent rules.

| Rule name | File condition | Delta |
| --- | --- | --- |
| Missing cover | Select **Has cover image** and check **Negated** | -10 |
| No external subtitles found | For **File name pattern count**, set Op to `=`, Count to `0` and Regex to the pattern below | -20 |

Enter `\.(ass|ssa|srt)$` in **Regex** for the subtitle rule. The cover check looks for an assigned cover file that exists on disk. It also recognizes common names such as `cover.jpg` and `poster.png`.

Save and select **Score now**. Click a health score to see which rules applied. With this profile alone, a folder with a cover but no matching subtitles scores 80. A folder missing both scores 70. Your personal rating for the story stays separate.

![A folder starts at 100 points, scores 80 without external subtitles and scores 70 if the cover is also missing.](best-practices/health.en.svg)

**How can a season score 100 with a missing subtitle file?** The check searches the entire resource folder. In the *Fog Harbor* example, `S01E01.ass` alone makes season one pass the subtitle check. This rule can’t verify embedded subtitles, language or one-to-one episode matches. A single-file resource also can’t see subtitle files beside it. If scores drop across a whole drive, check the mount and read permissions first.

## Reviewing possible duplicates

Two drives each hold a copy of *Coastline*. One might be a remake. Open **Tools → Duplicate Check → Create Plan**. Start with a small set of movies that have a title and release year.

1. Add two **Strict Equal** rules. Compare a Title property without edition suffixes in one rule and Release year in the other. Give each rule a **Weight** of `1` and set the plan’s **Weight Threshold** to `80`.
2. Enable **Is Veto Rule** on both. Set **Veto Threshold** to `1` and choose **Fail** for both **One Null Behavior** and **Both Null Behavior**. This keeps incomplete entries out of the comparison.
3. Run the plan and review **Match details**. A remake with a different release year drops out. Two cuts with the same title and year remain candidates. Check their running times, audio tracks and subtitles before deciding what to keep.

![Two cuts of Coastline from the same year stay on the review list. A remake from a different year drops out.](best-practices/duplicates.en.svg)

If title spellings vary, turn off the veto for Title and switch that rule to **Text Similarity**. Keep the year requirement. An entry marked **Indirect match only** may be similar only to a third film in the group.

## Multiple drives and network storage

**Use one library across two drives.** Import level 1 movie folders under `/media/A/Movies/` and level 1 video files under `/media/B/Movies/`. Link both to Movies. Put a fixed-value property mark on each root that sets Storage location to Drive A or Drive B. Pick movies by genre day to day and filter by location when replacing a drive. Check one film from each drive. Both should appear in Movies, and only the first should remain when you filter for Drive A.

**Reuse marks in the 2.5 beta.** If another drive has the same layout, choose **Copy marks from another folder** on the destination. Review the source, relative folders and mark settings. Skip drive-specific values such as Storage location. The copy uses the same rules, recalculates levels from the destination and takes effect after sync. **Save selection as a set** keeps that selection in the current browser and workspace only.

![Folders on drive A and loose videos on drive B share one library. The playback computer maps Docker’s /media to \\\\nas\Media to read the originals.](best-practices/drives.en.svg)

**Run the library on a server and play in the living room.** Docker indexes `/media/Movies/Coastline.mkv`. First open `\\nas\Media\Movies\Coastline.mkv` directly on the playback computer and check that your player can read the adjacent subtitles. Pair the all-in-one desktop app with the server for management, then map `/media` to `\\nas\Media`. Put **Remote file · Custom player with a mapped path** first in **Playback settings**. Confirm that your player receives the network share path. Management pairing grants administrative access. You still need to sign in to the share separately. [Pairing, player setup and mount troubleshooting](docker-nas-playback.en.md)

**A drive disconnects and many cards suddenly say “Files missing.”** Restore the mount and check that the server can read a known file before syncing again. This warning means a resource had a path and sync could no longer find its files. An item you recorded before obtaining any files has a separate status.

## Keeping your own synopsis

A film can have both your write-up and a synopsis from TMDB. In the **2.5 beta**, open **Source priority** in the film’s details. Select **Resource · One property** and **Introduction**. Move **Manual** above TMDB and enable **Continue if Manual is empty**.

![This film shows your synopsis first and falls back to TMDB when it’s blank. Other films keep their settings.](best-practices/synopsis.en.svg)

Compare **Values by source** with **Displayed** and check that you see your own summary. Click **Save for this resource’s property**. Only this film’s synopsis changes. Its cover and other films keep their existing rules. Changing the order chooses among saved values. If the site’s metadata is missing, run the enhancer first.

## Cleaning up a download folder

Every week you receive a pair of files like `[Group] Fog Harbor S02E03.mkv` and `[Group] Fog Harbor S02E03.ass`. You want to remove the prefix and keep the names paired so the player still finds the subtitles.

![Removing the group prefix from both files keeps Fog Harbor S02E03.mkv paired with Fog Harbor S02E03.ass.](best-practices/rename.en.svg)

1. Open **Tools → Workflows → New from template → File cleaning**. Choose a server folder containing only copies of this pair. Set **Depth** to `1`, **Emit** to **Files only** and **Extension filter** to `mkv,ass`.
2. In **Modify file name**, add an operation. Select **File Name Without Extension → Replace** and enable **Use Regex**. Enter `^\[Group\]\s*` in **Target Text**. Leave **Text** blank and **Replace Entire** unchecked. This removes the leading `[Group]` and any spaces that follow it. Save and select **Run now**.
3. In **Run history**, check that the rename plan shows `Fog Harbor S02E03.mkv` and `Fog Harbor S02E03.ass`. If you see just one row, check the extension filter. Apply the rename once both rows look right.

This template changes files on disk only when you confirm and apply the rename. Before using another workflow, check whether it extracts or moves files immediately. [How the workflow presets run, in Chinese](workflow-presets.md)
