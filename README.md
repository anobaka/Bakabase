[中文](README.md) | [English](README-en.md)

# Bakabase

Bakabase 把散落在硬盘上的电影、剧集、动画、漫画、小说、音声和图集整理成可搜索的媒体库。你可以按片长和字幕语言挑电影，从作者找到小说和漫画，也可以把 Steam 和本地游戏放进同一份待玩清单，或从拍摄素材里找一段雨夜空镜。

[下载正式版](https://github.com/anobaka/Bakabase/releases/latest) · [功能](#功能) · [最佳实践](#最佳实践) · [使用方案](#使用方案) · [安装与更新](#安装与更新) · [开发中新功能](#开发中新功能) · [2.4 新功能](#24-新功能)

![Bakabase 媒体库界面](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/hero.png)

## 功能

- **建媒体库。** 选一个目录，点选一个文件或文件夹作为示例，预览哪些作品会被收录。用路径标记从目录名提取作者、类型或季度。[用两部电影试收录](docs/best-practices.md#先试两部电影)
- **找作品。** 按作者、标签或评分筛选。打开一张作者数据卡片，就能找到库里匹配的作品。也可以拖动封面、简介和属性，调整资源详情页的布局。[资源浏览与筛选](https://github.com/anobaka/Bakabase.Docs/blob/main/cn/features/resource.md)
- **补全并检查资料。** 从 Bangumi、TMDB、DLsite 等来源获取封面和标签。健康度规则能标出没找到外挂字幕或封面的目录，点开评分可查看原因。AI 可以提取或翻译属性，也能按相似度给文件分组。[增强器指南](https://github.com/anobaka/Bakabase.Docs/blob/main/cn/features/enhancer.md)
- **播放和整理。** 在内置播放器里翻图、看视频。选中多部作品可以一起改标签，文件工具支持按规则批量改名或移动。[文件工具](https://github.com/anobaka/Bakabase.Docs/blob/main/cn/features/tools.md)
- **连接平台。** [同步 Steam 游戏库](docs/best-practices.md#steam-游戏库)，查看游戏时间和安装状态，通过 Steam 启动游戏。也可以浏览 DLsite 和 ExHentai，或用 Bilibili、Pixiv 等站点的下载器。在支持的网页上，Tampermonkey 脚本可以提取下载链接或直接创建任务。

<details>
<summary>查看演员数据卡片和资源详情布局</summary>

![演员数据卡片列表，每张卡片都有查找关联作品的按钮](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/data-card-0.png)

![布局编辑器可调整封面、简介、评分和属性的位置](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v23/resource-detail-layout-1.png)

</details>

<details>
<summary>查看内置播放器截图（NSFW，含成人内容）</summary>

![内置播放器预览媒体](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/1-resource-media-player.png)

</details>

## 最佳实践

同一部剧，你可以只留一张卡写总评，按季记录看到哪里，也可以把最喜欢的几集单独放进播放列表。先选想要的效果，再决定收录哪一层文件或目录。

[![《雾港》的两季四集，按整剧、按季、按集分别收成 1、2、4 张卡。](docs/best-practices/seasons.zh.svg)](docs/best-practices.md#剧集按整剧按季还是按集)

| 你的收藏 | 可以做成什么样 |
| --- | --- |
| 电影散放、带花絮或有多个剪辑版 | [只播放正片，或播放时选版本](docs/best-practices.md#电影和不同剪辑版) · [挑一部两小时内看得完的科幻片](docs/best-practices.md#今晚看什么) |
| 剧集、连载动画和整季合辑 | [比较按剧、季、集收录的结果](docs/best-practices.md#剧集按整剧按季还是按集) · [核对分季，跟踪续集和外传](docs/best-practices.md#动画的季度分季和续作) |
| 漫画、画集、音乐和音声 | [从作者找到不同库里的作品](docs/best-practices.md#漫画和图集) · [整张专辑收录，跳过试听曲](docs/best-practices.md#音乐和音声) |
| 本地游戏、多个版本和 Steam 游戏库 | [选对启动程序，分开记录版本](docs/best-practices.md#本地游戏和多个版本) · [同步 Steam，按开发商和游玩状态选游戏](docs/best-practices.md#steam-游戏库) |
| 小说、电子书和连载月刊 | [整本、分卷或按章节管理](docs/best-practices.md#小说和电子书) · [先登记缺口，拿到文件后再关联](docs/best-practices.md#还没拿到文件的收藏) |
| 录像、照片、音效、配乐和工程素材包 | [按项目、画面和可用时长找镜头，跨项目复用素材](docs/best-practices.md#影音素材和工程文件) |
| 多块硬盘或 NAS 上的旧收藏 | [多个目录归到同一个库](docs/best-practices.md#多块硬盘和网络存储) · [排查缺封面和外挂字幕](docs/best-practices.md#找缺封面和缺字幕的目录) · [复核疑似副本](docs/best-practices.md#同名作品和疑似副本) |

[查看全部最佳实践和目录示例](docs/best-practices.md)

## 使用方案

| 你想怎么用 | 从这里开始 |
| --- | --- |
| 在自己的电脑上整理、播放，同一台电脑能打开媒体文件 | [直接启动桌面一体版](docs/usage-scenarios.md#直接启动桌面一体版)。文件可以放在本机硬盘，也可以放在这台电脑已连接的 NAS 共享里。 |
| 关掉日常使用的电脑后，仍能从其他设备访问媒体库 | [在 NAS 上运行 Docker](docs/usage-scenarios.md#在-nas-上运行-docker)。NAS 直接把本地媒体目录挂进容器。 |
| 用已有的常开服务器运行 Bakabase，文件继续放在 NAS | [在独立服务器上运行 Docker](docs/usage-scenarios.md#在独立服务器上运行-docker)。先把 NAS 共享挂到服务器，再把挂载点挂进容器。 |

两种 Docker 方案都支持通过网页浏览。如果想在观看电脑上用自己的播放器加载外挂字幕，或用阅读器打开压缩漫画，见 [Docker 媒体库的本机播放指南](docs/docker-nas-playback.md)。

## 安装与更新

| 平台 | 安装方式 |
| --- | --- |
| Windows x64 | 在[发布页](https://github.com/anobaka/Bakabase/releases/latest)的 **Assets** 中选 `.exe` 安装包。免安装 ZIP 需手动更新。 |
| macOS | Apple 芯片（M 系列）选 `osx-arm64` 安装包，Intel 芯片选 `osx-x64`。[下载桌面版](https://github.com/anobaka/Bakabase/releases/latest) |
| Linux / NAS | 用 Docker 运行，在浏览器里管理媒体库。选择[已发布的镜像标签](https://hub.docker.com/r/anobaka/bakabase/tags)，分别挂载应用数据和媒体目录。[2.4 Docker 安装指南](docs/docker-installation.md) |

**首次建库**　2.4 桌面端的设置向导可创建空白库，也可从已退出的旧实例导入数据。全新 Docker 部署请打开容器日志里 `Server setup:` 后的完整链接。[初始化与数据导入](docs/setup.md)

**更新到 2.4.0 正式版**　先退出桌面程序或停止容器，备份完整应用数据目录。

- **2.3 桌面安装版**　重新打开「系统 → 配置 → 系统信息」，在「最新版本」一栏更新。
- **2.4 桌面安装版**　打开「系统 → 配置 → 关于与更新」。要从测试通道切回正式通道，关闭「接收测试版更新」。点击「检查更新」，下载完成后点「重启更新」。
- **Docker**　沿用已有数据和媒体挂载，将镜像更新到 `anobaka/bakabase:2.4.0`。[Docker 更新步骤](docs/docker-installation.md#更新)

<details>
<summary>从 2.3 之前的版本升级，或使用局域网更新源</summary>

从 2.3 之前的版本升级，请先退出旧程序、备份完整应用数据，再安装 2.4.0。程序会沿用检测到的已有数据目录。如果出现首次设置且要保留原库，选择「从已有数据导入」并指定备份副本。

使用自建更新源时，在 2.4 桌面端的「关于与更新 → 桌面更新源」填写受信任的源根地址，也就是包含 `win-x64/` 等平台目录的那一层。旧客户端可在启动前设置 `BAKABASE_UPDATE_URL`。要恢复官方源，先移除该变量并重启，再选择「恢复官方更新源」。源只发布测试版时，需开启「接收测试版更新」。

</details>

## 开发中新功能

以下功能已在 `2.5.0-beta` 测试通道持续更新（桌面端可在「关于与更新」开启「接收测试版更新」体验，Docker 可拉取最新测试版镜像）。下方截图使用全年龄向虚构作品，点击可查看原图。

### 资源详情内置布局与响应式适配

资源详情页内置 **3 套宽屏预设布局**，可在详情弹窗右上角一键切换，也可以在布局编辑器中继续拖拽微调：

- **宽屏沉浸头图（默认）**：顶部 3:9 头图直达封面、评分、点赞、上次播放与主播放按钮，下方 9:3 并行展示多列自定义属性与媒体库/集合/资源扩展归属。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-hero-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-hero-cn.png" width="740" alt="宽屏沉浸头图预设：《蓝鲸气象站》剧场版顶部展示 3:9 封面、评分、点赞、播放操作与简介，下方并行排布 3 列自定义属性和右侧归属信息"></a>
</p>

- **影库双栏工作台**（左）与 **宽屏三栏工作台**（右）：前者将封面、播放与归属收束在左栏，右栏专注标题、时间与 3 列属性；后者将操作、主内容与归属拆为 3:6:3 三栏，充分利用超宽屏空间。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-split-workspace-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-split-workspace-cn.png" width="400" alt="影库双栏工作台预设：左栏放置封面、播放操作、评分点赞及归属标签，右栏展示标题、时间、简介与 3 列属性"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-three-column-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-three-column-cn.png" width="400" alt="宽屏三栏工作台预设：左侧封面与操作、中间标题简介与属性、右侧播放记录和媒体库归属"></a>
</p>

- **宽/窄屏响应式与按区块自动跟随**：视口宽度小于 `880px`（分屏、平板或手机）时，详情弹窗自动切换为 4 列窄屏布局并收束封面高度与属性列数。窄屏默认自动跟随宽屏布局变化；在布局编辑器切换至「窄屏 (<880px)」后，可按区块单独设为「独立定制」或一键恢复「跟随宽屏」，无需维护两套完整布局。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-compact-editor-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-compact-editor-cn.png" width="580" alt="布局编辑器窄屏模式：居中展示 4 列窄屏画布预览，右侧可逐区块切换「跟随宽屏」与「独立定制」"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-mobile-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/8006ab0a66d19598ab5add9cba95e54791d13dca/imgs/v25/resource-detail-mobile-cn.png" width="168" alt="移动端窄屏自适应效果：封面限高展示，点赞与列表状态 2+2 并排，操作按钮与单列属性清爽排布"></a>
</p>

### 资源列表标签页、筛选交互与分页体验

- **彩色标签页与拖拽整理**：顶部始终保留固定高度的紧凑标签栏，支持拖拽排序、行内重命名、中键关闭、批量关闭与可搜索的「所有标签页」切换器；右键可一键切换预置颜色或打开调色盘自定义标签配色，复制标签时自动保留颜色。
- **筛选条件悬浮逻辑切换**：去掉冗余的分组逻辑顶栏，改为对角双圆交/并图标按钮悬浮在相邻条件之间，点击即可切换「全部满足 / 任一满足」，悬停时同组连接符联动高亮。
- **页码直达与顶部上滑加载上一页**：分页栏支持输入页码快速跳转；处于非首页顶部继续向上滚动时可无缝加载前一页并保持当前视觉位置。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/resource-tabs-color-filter-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/resource-tabs-color-filter-cn.png" width="740" alt="资源页顶部展示 6 个不同配色的标签页与展开的预置色/调色盘选择器，左侧筛选条件卡片之间悬浮对角双圆逻辑切换按钮，右上方分页栏带页码跳转输入框"></a>
</p>

### 全新播放列表与双栏管理界面

工具栏快捷面板（左）支持行内快速新建、空值与重名即时校验、首图缩略图预览、一键浏览器播放以及行内二次确认删除；点击「管理」可打开双栏管理弹窗（右），支持播放列表与条目的拖拽排序、图片轮播间隔预设、独立草稿态保存/放弃，以及右侧滑出式「搜索并批量添加资源」抽屉。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-popover-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-popover-cn.png" width="400" alt="顶部工具栏展开的新版播放列表快捷面板，展示 3 个带封面缩略图、条目数和轮播间隔的播放列表，以及新建和管理入口"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-manager-picker-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/22c7964135b672ad71305da7f3d0eaccfa81de76/imgs/v25/playlist-manager-picker-cn.png" width="400" alt="双栏播放列表管理弹窗：左侧可拖拽排序切换全部列表，中间编辑条目顺序与元信息，右侧滑出资源搜索抽屉按媒体库筛选并批量加入"></a>
</p>

### 其他 2.5 测试版进展

- **封面快捷互动与列表出现追踪**：可在资源列表封面上直接评分、点赞并追踪是否已在列表中出现；配合全局规范化实体缓存，点赞等局部操作不再触发整张资源卡片重载。
- **双语 MCP Server**：通过 Model Context Protocol 暴露 Bakabase API，方便 AI 客户端直接检索与调用媒体库能力。
- **实例访问密码保护**：支持为自托管或局域网中的 Bakabase 实例设置可选访问密码。
- **第三方源访问受限自动暂停与恢复**：下载来源遇到访问限制时自动暂停任务，并在条件恢复后继续。

<details>
<summary>查看 2.5 开发中的 GitHub 记录</summary>

- [分页指定跳转与顶部上滑加载上一页 #1736](https://github.com/anobaka/Bakabase/issues/1736) · [新版资源标签栏与拖拽排序 #1737](https://github.com/anobaka/Bakabase/issues/1737) · [筛选悬浮逻辑图标与播放列表重设计 #1738](https://github.com/anobaka/Bakabase/issues/1738) · [资源标签页自定义配色与调色盘 #1739](https://github.com/anobaka/Bakabase/issues/1739)
- [内置宽屏预设与扩展名本地化 #1733](https://github.com/anobaka/Bakabase/issues/1733) · [宽/窄屏响应式按区块跟随 #1734](https://github.com/anobaka/Bakabase/issues/1734) · [规范化资源缓存与局部渲染隔离 #1732](https://github.com/anobaka/Bakabase/issues/1732)
- [封面评分、点赞与列表出现状态 #1729](https://github.com/anobaka/Bakabase/issues/1729) · [封面点赞细节与动效优化 #1731](https://github.com/anobaka/Bakabase/issues/1731)
- [双语 MCP Server #1724](https://github.com/anobaka/Bakabase/issues/1724) · [实例访问密码保护 #1725](https://github.com/anobaka/Bakabase/issues/1725) · [受限源下载自动暂停与恢复 #1727](https://github.com/anobaka/Bakabase/issues/1727)

</details>

## 2.4 新功能

2.4.0 将获取任务、下载和文件整理串成一条流程，也支持在同一窗口管理多台设备的媒体库。下方截图使用虚构作品和任务，点击可查看原图。[2.4.0 发行说明](https://github.com/anobaka/Bakabase/releases/tag/v2.4.0)

[获取资源](#获取资源) · [下载中心](#下载中心) · [文件夹命名](#资源文件夹命名) · [帖子解析与备忘录](#帖子解析与收集备忘录) · [多设备管理](#工作区多设备与日常操作)

### 获取资源

集合会列出缺文件的作品，订阅可以发现新作。选好来源后，Bakabase 会下载、解压并把文件送到目标目录。按等待原因筛选任务，给缺密码的压缩包补上密码就能继续。已有的文件也可以直接交给任务处理。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-tasks-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-tasks-cn.png" width="740" alt="获取资源列表中，一项正在下载，一项等待补充解压密码，一项已完成交付"></a>
</p>

选中多个任务可分别决定怎样继续。点击速度读数，可对照各任务近五分钟的下载速度和文件读写速度。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-plan-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-plan-cn.png" width="400" alt="批量继续处理时，为《萤火港信号》广播剧选择重新分析，为《纸月邮局》配乐选择继续当前步骤"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-throughput-cn.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/acquisition-throughput-cn.png" width="400" alt="近五分钟的任务曲线，分别显示下载速度和本地文件读写速度"></a>
</p>

### 下载中心

把直链、磁链、种子或网盘分享加入同一个队列，查看进度、速度和剩余时间。支持百度网盘、Google Drive、GoFile、PikPak、Pixeldrain 以及公开的 SharePoint 文件夹分享等来源。TeraBox 目前仅支持授权和列出文件。

PikPak 公开分享会先转存到授权账号。空间不足时任务会等待，原文件下载并校验后可按设置清理本次副本。OneDrive 支持通过 rclone 下载账号目录。MEGA 公开链接须含完整密钥，并在受管 Linux 环境运行。[网盘配置指南（英文）](docs/cloud-downloads.md#use)

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-center.webp"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-center.webp" width="400" alt="下载列表同时显示正在传输的网盘与 BT 任务、已校验的文件和排队中的直链"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-sources.webp"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/download-sources.webp" width="400" alt="创建下载任务时可切换直链、种子和网盘来源，TeraBox 显示暂不可用"></a>
</p>

### 资源文件夹命名

扫描动画目录，先预览每一季或每部电影的目标文件夹。把字幕和特典归到对应的正片，只勾选要整理的分组再应用。组内文件保留原名。[分季与命名指南](docs/local-file-organization/resource-folder-naming.md)

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/resource-folder-naming.png" width="740" alt="两季动画的原文件与目标文件夹名对照，第一季展开了视频和字幕，本次只勾选第二季"></a>
</p>

### 帖子解析与收集备忘录

**帖子解析**从正文和回复里提取下载链接、提取码和解压密码。核对同一作品的镜像、选好正片或附加内容，就能创建获取任务。

**收集备忘录**把连载记录画成时间条。例如下图的《风标岛图志》缺了九月刊，补齐后可以合并前后的收集区间。

<p>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/post-parser.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/post-parser.png" width="400" alt="《风标岛图志》插画集的两个下载来源分别列有解压密码，低清试阅单独成组"></a>
  <a href="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png"><img src="https://raw.githubusercontent.com/anobaka/Bakabase.Docs/20e045b1f81c8873dee0e844f61da48cf70dce6a/imgs/v24/collection-memo.png" width="400" alt="《风标岛图志》月刊的时间条用绿色标出已收集的月份，九月缺刊处留有空档"></a>
</p>

### 工作区、多设备与日常操作

电影放在 NAS、漫画放在另一台电脑时，配对授权后就能在同一个列表里搜索。获取任务和收集备忘录也支持跨设备查看。媒体文件留在原处，可通过映射到本机的路径播放。桌面端还可以切换独立工作区，或在设备间同步自定义属性、选项和扩展名组，并检查同步冲突。

![书房电脑可管理影音 NAS 和动漫小主机，琥珀色箭头表示授权管理方向，紫色箭头表示定义同步](https://raw.githubusercontent.com/anobaka/Bakabase.Docs/main/imgs/v24/multi-device-map-cn.jpg)

<details>
<summary>查看上述功能的 GitHub 开发记录</summary>

- [获取计划与恢复 #1690](https://github.com/anobaka/Bakabase/issues/1690) · [任务筛选与速度 #1691](https://github.com/anobaka/Bakabase/issues/1691)
- [下载队列 #1661](https://github.com/anobaka/Bakabase/issues/1661) · [速度曲线 #1687](https://github.com/anobaka/Bakabase/issues/1687) · [首批网盘 #1666](https://github.com/anobaka/Bakabase/issues/1666)
- [更多下载来源 #1692](https://github.com/anobaka/Bakabase/issues/1692) · [PikPak 转存与清理 #1693](https://github.com/anobaka/Bakabase/issues/1693)
- [文件夹命名 #1689](https://github.com/anobaka/Bakabase/issues/1689) · [帖子分组 #1540](https://github.com/anobaka/Bakabase/issues/1540) · [收集时间条 #1506](https://github.com/anobaka/Bakabase/issues/1506) · [跨设备查看与编辑 #1694](https://github.com/anobaka/Bakabase/issues/1694)

</details>

## 文档与贡献

[中文使用手册](https://github.com/anobaka/Bakabase.Docs/tree/main/cn) · [反馈问题或建议](https://github.com/anobaka/Bakabase/issues) · [参与开发](https://github.com/anobaka/Bakabase.Docs/blob/main/cn/development.md) · [Star 历史](https://www.star-history.com/#anobaka/Bakabase&Date)
