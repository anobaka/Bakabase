# Bakabase 移动端（Flutter）v2 架构设计与实施计划

| 字段 | 值 |
|---|---|
| 状态 | Phase 1–4 全部实现并通过后端、Web、移动端与 Android APK 构建验证（分支 `feat/mobile-v2`） |
| 最后更新 | 2026-12-23 |
| 产品定位 | **一等公民对等节点（First-Class Peer）**：独立管理本机 + 管理其他 PC/NAS + 被其他 PC/NAS 配对管理 |
| 设计规范 | **BakaUI Next（`021-A · 原色掌机 / Arcade`）**，与 Web / Avalonia 桌面壳同源 |
| 迁移策略 | **Clean Slate（零迁移包袱）**：旧版 `0.1.0` 无存量活跃用户，不保留旧存储/旧协议兼容层 |
| 交互原型 | [`docs/mobile-app-prototype.html`](./mobile-app-prototype.html) |
| 相关文档 | [`docs/multi-device-management.md`](./multi-device-management.md) · [`docs/docker-nas-playback.md`](./docker-nas-playback.md) · [`docs/mobile-harmonyos-report.md`](./mobile-harmonyos-report.md) · [`src/web/storybook/design/Guidelines.mdx`](../src/web/storybook/design/Guidelines.mdx) |

---

## 1. 定位演进与核心原则

### 1.1 从「附属远程播放器」升级为「一等公民对等节点」

旧版（`0.1.0`）假设移动端不能独立存在、启动即卡在找服务器页面。v2 调整为 **Bakabase 多设备生态中的一等公民**：

1. **管自己（Local Node）**：脱离 PC/NAS、完全离线时也能独立建库、收录本机文件、打标签/评分/点赞/搜索/建片单，并使用同一套阅读器与播放器消费本地媒体。
2. **管其他 PC / NAS（Manager Role）**：配对一台或多台桌面端 / Docker / NAS，在一个统一资源列表中按「设备筛选 + 设备色标」浏览、筛选、播放与轻管理所有设备上的作品；并对远端 PC/NAS 进行下载投喂、获取任务解阻塞（如补解压密码）、通知查看与设备审批。
3. **被其他 PC / NAS 管理（Managed Peer Role）**：手机在局域网前台共享模式下开启轻量本地节点，接入 Bakabase 标准的配对协议与 **`MetadataSourceFeed` 元数据副本同步**。PC/NAS 同步完副本后，即使手机锁屏或离家离线，仍可在 PC/NAS 端搜索与浏览手机里的作品目录；手机回到局域网在线时，支持 PC 端流式查看封面/媒体与写回属性编辑。

### 1.2 工程与产品边界原则

- **概念与命名严格一致，实现各自独立**：C# 后端（.NET 9）与 Flutter 移动端（Dart + SQLite）技术栈不同，不强求共享源码或重构 1,800+ 处 `System.IO` 为 VFS；但在领域术语、数据语义、枚举编码、鉴权签名与多设备同步协议上保持 100% 同构。
- **能力分级（Capability Profile）而非全量复刻**：移动端本机引擎只实现手机场景核心且轻量的领域子集；重型桌面能力（刮削增强器、下载器/BT/网盘引擎、获取流水线、工作流、批量修改、去重对比、复杂正则 PathMark、AIGC、ffmpeg 实时转码）留在 PC/NAS，通过协议能力声明在 PC UI 侧优雅隐藏，不强行搬入手机本机。
- **远程消费尽量薄，核心计算留服务端**：当手机访问 PC/NAS 时，媒体文件分类、自然排序、外挂字幕匹配、消费进度持久化、缩略图裁剪、搜索过滤与随机选片统一由服务端完成；手机端废弃手写扩展名表和魔数常量，接入 `Bakabase.Cli` 离线生成的 Dart 契约与常量。
- **全量按 BakaUI Next 重构**：废弃默认 Material 3 绿种子主题与白屏启动页，建立同源的 Flutter `BakaTheme` 设计系统与 `021-A` 品牌视觉。
- **零升级迁移包袱**：旧版 `0.1.0` 无存量用户，可直接重做应用架构、本地数据库、路由栈与认证流程，无需为旧版本保留兼容代码。

---

## 2. 核心概念与命名对齐表

| Bakabase 统一概念 | 服务端 / PC 端 | 移动端（Flutter / Dart 节点） | 跨设备对齐说明 |
|---|---|---|---|
| **节点身份** | `ServerId`, `DeviceName`, `LibraryEpoch`, `ServerKind.Desktop(1) \| Headless(2)` | 同名字段；新增 `ServerKind.Mobile(3)`，复用 `RemoteDevicePlatform.Android(4) \| IOS(5)` | 广播、配对、设备地图与设备色标全链路通用 |
| **媒体库（MediaLibrary）** | `MediaLibraryV2`（id/name/color/order/resourceCount） | 同名模型，存储于本机 SQLite | 统一列表中按 `(ServerId, LibraryEpoch, MediaLibraryId)` 区分 |
| **资源（Resource）** | 本地文件/文件夹/占位资源，含封面、评分、点赞、置顶、已播、父子层级 | 同名模型，每条资源由 `(ServerId, LibraryEpoch, ResourceId)` 唯一标识 | 严格遵循多设备规则：同名/同路径资源绝不自动合并 |
| **路径标记（PathMark）** | 目录级声明式规则（Resource / Property / MediaLibrary，含层级与正则） | 同名概念的触屏轻量版：选定本机目录 → 按文件/子目录收录、绑定媒体库、按目录层级提取属性 | 命名和语义一致；不搬入复杂正则工作台；支持 PC 只读查看 |
| **属性系统（Property）** | `PropertyPool`（`Internal` / `Reserved` / `Custom`）+ `PropertyValueScope` + `StandardValue` | 保留三池与作用域（`Manual` 等），本机支持常用 `StandardValue` 子集（文本/单选/多选/标签/评分/数字/日期/开关） | 语义兼容后可直连 `DataSync`，一键把 PC 自定义属性定义同步到手机 |
| **已保存搜索（SavedSearch）** | 彩色搜索标签页（名称、十六进制色值、排序、筛选条件 DSL） | 同名模型；手机既可直用 PC 端已建好的彩色标签，也可为本机建标签 | 免去手机上反复拼复杂多级筛选的痛点 |
| **片单与历史** | `Playlist`、`Collection`（含收集进度/缺失/忽略）、`PlayHistory` | 同名模型，并补充跨设备统一的 **消费进度（ConsumptionProgress）** | 统一承载“继续观看 / 继续阅读” |
| **设备配对与签名** | `RemoteRequestSignature`（HMAC-SHA256）、`SignedMediaUrl`（`?bkbt=`）、6 位码/审批流 | 双向复用：既作为客户端签名调用 PC/NAS，也在共享模式作为服务端校验 PC/NAS 请求 | 新增二维码一键配对，媒体缓存强制传入稳定 `cacheKey` |
| **元数据副本（MetadataReplica）** | `MetadataSourceFeed`（`/management/library/metadata/head` & `/page`）+ `MetadataReplicaStore` | 本机 SQLite 维护递增 `Revision` 变更日志并实现同一 Feed 接口 | PC/NAS 拉取后可离线搜索手机媒体库 |

---

## 3. 信息架构与用户交互设计（BakaUI Next · `021-A`）

### 3.1 启动与多设备全局视角

- **无阻断启动**：打开 App 立即进入主界面，不再被“找不到服务器”挡在门外。
  - **首次启动引导（Onboarding）**：以 `021-A` 像素标与 `Lil' Baka` 掌机呈现两项并行入口——「管理本机文件」与「连接电脑 / NAS」，用户可任选其一或直接跳过进入工作区。
- **全局来源设备切换器**：顶部常驻来源设备胶囊（「全部设备」/「本机」/ 各已配对 PC 或 NAS），带设备专属色标与在线/同步状态；所有远端资源卡片在封面角落以同色小圆点标识来源设备。

### 3.2 底部 4-Tab 主导航

全部主 Tab 使用 `021-A` 像素导航图标（`src/web/src/assets/brand/pixel/*.svg`，`FilterQuality.none` 禁止模糊插值），页内工具栏统一使用 Lucide 线性图标：

| Tab | 像素图标 | 核心职责 | 关键交互 |
|---|---|---|---|
| **1. 首页（Overview）** | `media` / `021A` | 消费与状态总览 | 统一设备切换、通知铃铛、**继续观看/继续阅读**横滑卡片、**快捷彩色 Saved Search 胶囊**、媒体库入口卡片、最近入库 |
| **2. 资源（Resources）** | `resource` | 核心浏览、检索与筛选 | 顶部彩色 Saved Search 标签栏、设备快捷筛选、关键词搜索、**筛选 BottomSheet**（属性/标签含计数、评分、已赞、已播）、排序、**随机来一个**、3 档密度 `BakaResourceCard` 网格（支持封面快捷点赞） |
| **3. 片单（Playlists & Collections）** | `collection` | 专题追看与回溯 | `SegmentedControl` 切换「**播放列表** / **集合** / **播放历史**」；支持一键连播、集合收集进度（全部/已收集/缺失）、历史续播 |
| **4. 设备与更多（Devices）** | `devices` | 节点管理、互管与遥控 | ① **本机节点**：允许 PC/NAS 管理本机开关（局域网共享中横幅 + 配对码/二维码）、本机媒体库与路径标记、自定义属性与 `DataSync` 同步；② **管理的设备**：扫码/发现/密码解锁连接、设备审批与吊销、**远程投喂链接与下载/获取队列（含补解压密码）**；③ **偏好设置**：主题/密度/语言/默认播放器/打开远端完整 Web UI |

### 3.3 核心沉浸子页面

- **资源详情页（Resource Detail）**：
  - 多图封面轮播 + 来源设备/媒体库/集合徽章 + 置顶（Pin）/换封面/归档到 NAS/打开 Web UI 菜单。
  - 荧光绿像素切角**主操作 CTA**（按类型与进度智能显示「继续阅读 · 第 X/Y 页」或「继续播放 · MM:SS」）。
  - 互动条：5 星半星评分（可清除）、点赞（含计数）、已播/未播切换、加入片单/集合、**一键 AI 翻译简介**（远端支持时）。
  - 可折叠简介 + 属性/标签区块（点标签直达筛选；点「编辑属性」弹出触屏轻编辑 Sheet）+ 父子层级（系列/分卷）+ 统一分类的媒体文件清单（支持文件夹内 `.zip`/`.cbz` 分卷、外挂字幕标记、外置播放器 BottomSheet 及「记住默认播放器」）+ 外部平台链接（Bangumi/DLsite/Steam）。
- **漫画 / 图集阅读器（Reader）**：
  - 全黑沉浸画布，单击显隐顶底栏；支持 **左向右翻页 / 右向左（日漫）/ 竖滑（条漫）** 三模式实时切换；底部页码滑块跳页、相邻页预加载（含稳定 `cacheKey`）、自动持久化阅读页码。
- **音视频播放器（Player）**：
  - **视频**：`media_kit`（libmpv）原画硬解、Range seek、续播、倍速、上/下一集、**外挂字幕与内嵌音轨选择 Sheet**、清晰错误提示与一键切外置播放器（Infuse / VLC / MX / mpv）。
  - **音频**：独立封面唱片视图、进度与曲目切换、后台播控，不再黑屏。

---

## 4. BakaUI Next（`021-A · 原色掌机`）Flutter 设计系统规范

直接映射 [`src/web/src/components/bakaui-next/tokens.css`](../src/web/src/components/bakaui-next/tokens.css)、[`base.css`](../src/web/src/components/bakaui-next/base.css)、[`media.css`](../src/web/src/components/bakaui-next/media/media.css) 与 [`Guidelines.mdx`](../src/web/storybook/design/Guidelines.mdx)，在 Flutter 建立 `lib/design/`：

### 4.1 语义 Token 映射（`ThemeExtension<BakaTokens>`）

| 语义角色 | Dark（`night` 主力） | Light | Flutter 用途约束 |
|---|---|---|---|
| `bg` / `surface` / `raised` | `#0F0D1B` / `#161425` / `#211E33` | `#F3F3FA` / `#FFFFFF` / `#EFEDFA` | Scaffold 底 → 卡片/底栏/Sheet → 按钮/输入框/Chip；层级靠 `1px` `line` 描边而非重阴影 |
| `ink` / `text` / `muted` / `line` | `#F8F7FF` / `#CFCCE0` / `#ABA6C2` / `#38354F` | `#1B1932` / `#423E5A` / `#6A6480` / `#D9D6EB` | 严格区分主标题、正文、次要元信息与分隔线 |
| `action` / `actionInk` / `actionBevel` | `#BAF600` / `#141707` / `#84AC11` | 同左（仅限主填充 CTA） | **每页/每任务最多突出 1 个主动作**；用 `CustomClipper` 绘制 20 点 `--bk-pixel-cut` 像素切角 + 底部 `3px` 内斜边 |
| `accent` / `selected` | `#BAF600` / `#2B351C` | `#631DB2` / `#EDE3FF` | 交互文字、激活 Tab、选中态开关与进度条填充（浅色下绝不用荧光绿做文字） |
| `violet` / `tint` | `#BC9BFF` / `#2E2647` | `#6B25BE` / `#EFE5FF` | 选中筛选项、Eyebrow 徽标、对话框标题前 `13px` 紫色像素十字装饰 |
| `success` / `warning` / `danger` | `#58E4BD` / `#FFCF66` / `#FF8FA6` | `#006347` / `#905600` / `#B11844` | 状态反馈、星标 `#FFD45F`、红心 `#FF83A1`、危险操作填充 `#BB183D`（白字） |
| 几何 / 动效 / 数字 | 圆角 `5` / `8` / `12dp`；过渡 `140ms` | 尊重 `MediaQuery.disableAnimations`（归 `0ms`） | 所有计数/评分/时长/页码强制 `FontFeature.tabularFigures()`；加载态采用 8 步像素节奏 |

### 4.2 触屏密度与品牌资产纪律

- **交互热区**：所有按钮/列表项/底栏按 BakaUI `comfortable` 档保证 `44–48dp` 触控高度；资源网格额外提供「紧凑（3 列）/ 标准（2 列）/ 宽松（1 列图文）」三档偏好。
- **图标纪律**：品牌与主导航/一级页头使用 `021-A` 像素 SVG（`24dp`，无模糊抗锯齿）；操作图标统一 `lucide_icons`；纯图标按钮必须带语义 `Semantics` 标签。
- **启动屏**：Android `launch_background.xml` 与 iOS `LaunchScreen.storyboard` 统一替换为 `#0F0D1B` 底色 + 居中 `021-A` 像素 `B` 标。
- **状态完备性**：严格区分「暂无数据」「筛选无结果」「加载失败 / 设备离线」三态，提供清空条件、重试或切换设备入口；空状态可轻量展示 `Lil' Baka` 像素掌机。

---

## 5. 服务端前置收口与双向互管协议扩展

| 编号 | 事项 | 落点 | 解决的问题 | 所属阶段 |
|---|---|---|---|---|
| **S1** | **统一资源媒体清单 API** | `Bakabase.Service`（`ResourceController` / `ManagedLibraryBrowserFiles`） | 服务端统一完成媒体类型分类、自然排序、嵌套压缩包章节展开、外挂字幕匹配与流式端点推荐，彻底删除移动端手写 `media_types.dart` 与文件合并逻辑 | Phase 1 |
| **S2** | **消费进度持久化 API** | `Bakabase.Abstractions` + `BakabaseDbContext` + `PlayHistoryController` | 新增 `ResourceConsumptionProgress`（`itemKey`, `positionSeconds`, `durationSeconds`, `pageIndex`, `totalPages`, `readingMode`, `updatedAt`），Web 与 Mobile 共用“继续观看/阅读” | Phase 1 |
| **S3** | **握手增强、密码锁兼容与扫码配对** | `RemoteAccessController` + Web「设备管理/其他设备」 | `server-info` 新增 `requirePairing`、`passwordProtected`、`kind`、`capabilities`；服务端生成短效一次性扫码配对 payload（含可达地址 + `serverId` + code）；移动端适配 `401 X-Bakabase-Access: PasswordRequired` | Phase 1 |
| **S4** | **Dart SDK & 常量自动生成** | `Bakabase.Cli` + `src/web/tools/gen-sdk.js` | 从离线 `swagger.json` 与后端枚举/常量同步生成 Dart DTO、API 封装与枚举值（消除 `_gridAdditionalItems = 52064` 类静默漂移） | Phase 1 |
| **S5** | **压缩包单页读取缓存优化** | `CompressedFileService` + `ToolController` | `.zip`/`.cbz` 走随机索引直读，`.7z`/`.rar` 对活跃阅读归档做短期按需解压缓存，缩略图前置 304/ETag 检查 | Phase 1 |
| **S6** | **`ServerKind.Mobile` 与能力协商** | `ServerSelfDescription` + `ManagedLibraryInfo` + Web 多设备 UI | 服务端与 Web 识别 `ServerKind.Mobile(3)` 及 `ManagedLibraryCapabilities`（标明是否支持 Enhancer/BulkMod/Workflow/Subscription/PathMarkConfig/Transcode），PC 管理手机时优雅隐藏不支持的重能力 | Phase 3 |
| **S7** | **面向移动端的 DataSync 定义拉取** | `Bakabase.Modules.DataSync` | 允许已配对的手机节点按现有 `datasync.read` 协议从 PC/NAS 拉取自定义属性及选项定义 | Phase 3 |

---

## 6. 手机本机引擎与平台存储设计（Phase 2–3）

### 6.1 本地数据层（Dart + SQLite / Drift）

- 维护独立的本机数据库：
  - `node_identity`（本机 `server_id`、`device_name`、`library_epoch`）
  - `media_libraries`、`resources`、`resource_library_mappings`、`resource_covers`
  - `custom_properties`、`property_values`（保留 `pool`、`scope`）
  - `path_marks`（本机目录收录规则与上次同步游标）
  - `saved_searches`、`playlists`、`playlist_items`、`collections`、`collection_members`
  - `play_history`、`consumption_progress`
  - **`metadata_journal`**（递增 `revision` 变更日志表，直接驱动 Phase 3 的 `MetadataSourceFeed` 增量导出）
- 资源读取通过统一抽象层 `MediaContentSource` 屏蔽差异：本机普通文件、本机 `.zip`/`.cbz` 条目（纯 Dart 随机索引读取）、远端已签名 HTTP 流均由同一套阅读器与播放器消费。

### 6.2 Android / iOS 本机文件边界

| 维度 | Android | iOS |
|---|---|---|
| **收录目录** | 授权外部存储目录 / SAF 持久化树权限 + 轻量 PathMark 扫描 | App 沙盒文档目录（「文件」App / Share Sheet 导入）+ Security-Scoped Bookmark 授权目录 + 可选相册相簿 |
| **本机压缩包** | 纯 Dart 随机读取 `.zip`/`.cbz`（无需外置 7z）；`.rar`/`.7z` 提示放 PC/NAS 托管 | 同左 |
| **前台局域网共享** | `dart:io HttpServer` + `bonsoir` mDNS + UDP 探测应答；支持可选常亮同步 | `dart:io HttpServer` + `bonsoir` Bonjour（不申请受限 multicast entitlement）；仅前台有效，切后台自动优雅暂停共享 |

### 6.3 手机被 PC/NAS 管理的最小服务端点面（Phase 3，约 20 个端点）

- **身份与配对**：`GET /remote-access/server-info`、`POST /remote-access/pair/code|request|claim`、`GET /remote-access/devices`、`GET/PUT /management/device-name`、`GET /management/library/info`（含 `capabilities`）。
- **元数据副本同步**：`GET /management/library/metadata/head`、`POST /management/library/metadata/page`。
- **封面与媒体流**：`GET /management/library/resources/{id}/cover`、`GET /management/library/resources/{id}/browser-files`、`GET /management/library/resources/{id}/media`（Range 支持）、`GET /tool/thumbnail`、`GET /file/raw`。
- **核心读写操作**：`media-library-v2` CRUD、`custom-property` 读写、`PUT /resource/{id}/property-value`、`POST/DELETE /resource/{id}/likes`、`PUT /resource/{id}/pin`、`POST/DELETE /resource/{id}/played-at`、`PUT /resource/{id}/cover/from-file`、`PUT /resource/media-libraries`、`POST /resource/search`、`GET /resource/keys`。

---

## 7. 分阶段实施计划与验收标准

> **评审门禁**：先完成 [`docs/mobile-app-prototype.html`](./mobile-app-prototype.html) 全量交互 Demo 并经用户评审确认，再按以下阶段逐一实施。

### Phase 1：BakaUI Next 视觉重构 + 服务端前置收口 + 远程消费闭环
- **服务端**：落地 S1（统一媒体清单）、S2（消费进度）、S3（握手能力/密码锁状态/扫码配对）、S4（Dart SDK/常量生成）、S5（压缩包读取缓存优化）。
- **移动端**：
  - 建立 `lib/design/`（BakaUI Next `021-A` 全套语义 Token、像素切角主按钮、`BakaResourceCard`、像素导航图标、暗亮启动页与主题切换）。
  - 重构 4 Tab 壳体、首次引导、统一设备切换器、扫码配对 & 实例密码解锁、修复签名 URL `cacheKey` 与路由栈问题、补齐 Android Release 正式签名配置。
  - 交付完整消费体验：首页继续看/读、资源页彩色 Saved Search 标签 + 属性筛选 BottomSheet + 随机推荐、完整资源详情页（属性/标签/简介/点赞/评分/置顶/层级/AI 翻译）、升级版漫画阅读器（3 种阅读模式+滑块+进度）与音视频播放器（续播/字幕音轨/音频页/外置播放器记忆）、片单与历史页。
- **验收判据**：Android & iOS 真机连桌面版与加锁 Docker 实例，扫码配对后可完整流畅完成「找片 → 看详情 → 读漫画/播视频 → 跨端续播 → 点赞评分改标签」。

### Phase 2：手机一等公民——本机资料库引擎（管自己）
- **移动端**：落地 `LocalLibraryEngine`（Drift/SQLite + FTS + `metadata_journal`）、本机媒体库与轻量 PathMark、Android/iOS 目录与导入收录、纯 Dart `.zip`/`.cbz` 阅读、本机自定义属性与片单管理。
- **统一视图**：本机资源与已配对 PC/NAS 资源在同一首页、同一资源网格与同一片单体系下按设备筛选无缝共存，无网离线时本机功能 100% 可用。
- **验收判据**：开启飞行模式安装启动 App，独立建库、收录手机文件夹与 `.cbz` 漫画、建自定义属性与标签、建彩色搜索标签与播放列表，全程无需任何外部服务器。

### Phase 3：双向互管——手机作为被 PC/NAS 管理的对等节点
- **服务端 & Web**：落地 S6（`ServerKind.Mobile` + `ManagedLibraryCapabilities` + Web 多设备页按能力隐藏重操作）与 S7（`DataSync` 向手机同步自定义属性定义）。
- **移动端**：落地内嵌轻 HTTP Server + 前台局域网共享模式 + 约 20 个被管理标准端点 + `MetadataSourceFeed` 增量导出 + 从 PC 一键同步属性定义。
- **验收判据**：PC 桌面版/Docker 扫码配对手机 → 拉取手机元数据副本 → 手机锁屏离线后 PC 仍可搜索浏览手机资源 → 手机回到前台后 PC 可流式看手机封面/播放视频并将标签/评分编辑写回手机。

### Phase 4：跨设备进阶协同
- **移动端**：接入系统 Share Sheet 链接投喂与「远程下载中心 / 获取任务队列（含等待解压密码的一键补密恢复）」、手机本地资源一键归档上传至 PC/NAS 媒体库、以及可选的移动端本地远端元数据副本缓存（离家离线亦可浏览 PC/NAS 全库目录）。
- **验收判据**：在手机浏览器分享磁链/网盘链接直接创建家里 NAS 下载任务；在手机上补齐解压密码解除获取任务阻塞；选中手机图集一键归档到 PC 媒体库。

---

## 8. 构建、分发与平台策略（沿用既有 CI 基础）

- **CI 与发布**：继续沿用 `_mobile_build.yml`、`_mobile_distribute.yml`、`mobile-release.yml` 与 `deploy.yml` 自动联动；Android 输出 split-per-abi 正式签名 Release APK（Phase 1 移除 debug 签名 TODO），iOS 输出 unsigned IPA 并自动刷新 SideStore `source.json` 与 OSS `manifest.json`。
- **版本策略**：v2 重构完成后移动端版本升至 `2.0.0`，协议兼容继续依赖握手 `protocolVersion` 与能力位协商。
- **鸿蒙（HarmonyOS）**：维持 [`mobile-harmonyos-report.md`](./mobile-harmonyos-report.md) 结论（Later），新架构继续隔离发现、存储与播放接口层以保留未来扩展口。
