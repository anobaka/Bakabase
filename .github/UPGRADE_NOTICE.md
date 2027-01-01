### 升级前请留意：12 个站点改为独立插件

从 2.5.0-beta.198 开始，Bilibili、Pixiv、Bangumi、VNDB 等 12 个站点的功能不再随应用提供，改为需要单独安装的插件。完整名单见 [#1867](https://github.com/anobaka/Bakabase/issues/1867)。

- **会停用的功能。** 这些站点的下载、增强、订阅、作品库同步和油猴脚本，在安装对应插件前都无法使用。Steam、TMDB 和网盘下载不受影响。
- **已有数据。** 下载任务、账号设置和属性值都会保留，安装对应插件并重启后可以继续使用。
- **如何获取插件。** 目前还没有现成的插件包可供下载，需要[用同版本的源码构建](https://github.com/anobaka/Bakabase/blob/main/plugins/README.md#build-and-test)，再到「扩展插件」中安装。如果你依赖这些站点，建议暂时留在当前版本。已经升级的，可以用升级前的备份退回旧版本。

### Before you update: 12 sites are now separate plugins

Starting with 2.5.0-beta.198, features for 12 sites, including Bilibili, Pixiv, Bangumi and VNDB, no longer come with the app. Each site is now a plugin that you install separately. See [#1867](https://github.com/anobaka/Bakabase/issues/1867) for the full list (in Chinese).

- **What stops working.** Downloads, enhancers, subscriptions, library sync and userscript features for these sites are unavailable until you install their plugins. Steam, TMDB and cloud drive downloads are not affected.
- **Your data.** Download tasks, account settings and property values are kept. You can use them again after installing the matching plugin and restarting.
- **How to get the plugins.** Ready-made packages are not available yet. [Build them from the source of the same version](https://github.com/anobaka/Bakabase/blob/main/plugins/README.md#build-and-test), then install them from **Plugins**. If you rely on these sites, stay on your current version for now. If you have already updated, you can go back to the earlier version with your pre-upgrade backup.

### 升级与数据备份

升级前，在配置页记下实际使用的应用数据目录，退出 Bakabase 或停止容器，把整个目录备份到另一处。媒体原件若存放在目录外，需要单独备份。若需回到旧版本，请使用该版本的程序和升级前的备份。

- **桌面安装版。** 在 2.3.x 的「系统 → 配置 → 系统信息」查看「最新版本」并更新。在 2.4 的「系统 → 配置 → 关于与更新」中下载更新，然后点「重启更新」。若要从 2.4 测试版转回正式通道，在同一页关闭「接收测试版更新」并检查更新。更新源提供比已安装版本更新的正式版后，即可安装。
- **Windows 免安装版或 2.3 以前的桌面版。** 免安装版请退出程序，将新版 Portable ZIP 解压到新的程序目录。从 2.3 以前升级，请下载对应平台的安装包。2.4 识别到已有数据时会沿用原目录；如出现首次设置并且需要保留原库，选择「从已有数据导入」，以已退出的旧实例的数据副本为来源。[初始化与数据导入](https://github.com/anobaka/Bakabase/blob/main/docs/setup.md)
- **Docker。** 若旧容器的数据尚未持久化，先停容器，将实际使用的应用数据复制到宿主机持久目录，并将其挂载为 `/data`。已有持久化部署请沿用原数据目录或数据卷。保留媒体的容器内路径，将 Compose 镜像改为目标版本的明确标签，再执行 `docker compose pull` 和 `docker compose up -d`。[Docker 更新指南](https://github.com/anobaka/Bakabase/blob/main/docs/docker-installation.md#更新)

### Upgrading and backing up

Before updating, locate the active application data directory in Configuration. Exit Bakabase or stop the container, then back up the entire directory to another location. Back up any media stored outside it separately. To roll back, use the earlier application version with its matching pre-upgrade backup.

- **Installed desktop app.** In 2.3.x, open **System → Configuration → System information → Latest version** to update. In 2.4, open **System → Configuration → About and updates**, download the update and select **Restart to update**. To return from a 2.4 beta to the stable channel, turn off **Receive beta updates** there and check again. You can update when your feed offers a stable version newer than the installed build.
- **Windows portable or a desktop version before 2.3.** For a portable update, exit the app and extract the new Portable ZIP into a fresh application folder. For a pre-2.3 installation, download the installer for your platform. Version 2.4 reuses an existing data directory when it detects it. If the setup wizard opens and you want to keep your library, select **Import existing data** and choose a copy taken after the old instance was stopped. [Setup and data import (Chinese)](https://github.com/anobaka/Bakabase/blob/main/docs/setup.md)
- **Docker.** If the old container stores application data in its writable layer, stop it, copy its active data directory to persistent host storage and mount it at `/data`. For an existing persistent deployment, reuse its data directory or volume. Keep the container paths for your media, pin the new image tag in Compose, then run `docker compose pull` and `docker compose up -d`. [Docker update guide](https://github.com/anobaka/Bakabase/blob/main/docs/docker-installation.en.md#update-or-roll-back)
