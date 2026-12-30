### 中文
- 漫画/图集阅读器进阶升级：沉浸式全屏与顶底栏联动、左/中/右三区点击翻页、双击 1x↔2.5x 缩放（放大时锁定翻页防误触）、双页拼页模式（宽屏自动开启并遵循 RTL 顺序），以及 Android 物理音量键翻页
- 新增真正离线媒体缓存与断网进度回传：可在远端资源详情页将漫画、视频、音频及外挂字幕缓存至本机离线阅读播放，重连服务端后自动同步离线进度；设置页新增离线媒体管理入口
- 接入服务端偏好推荐引擎：资料库新增「偏好推荐分」排序与匹配徽标，详情页新增「相似推荐」横向列表，新增支持滑动喜欢/无感/稍后看/撤销与推荐理由展示的「偏好刷库」页
- 资源列表支持长按多选与底部批量操作（批量改属性、批量加片单、批量标已播、批量删除并可选同步删源文件）；资源详情页菜单新增「重新刮削」与「删除资源」
- Android 局域网共享新增前台保活服务（`dataSync` 前台服务 + 唤醒锁 + Wi-Fi 锁 + 通知栏一键停止），息屏或切后台时电脑仍可稳定管理手机本机资料库
- 资料库新增「全部节点」跨节点联合搜索，可同时检索当前远端 PC/NAS 与手机本机节点并标明来源节点

### English
- Comic & gallery reader upgrades: immersive fullscreen synced with chrome, 3-zone tap navigation, double-tap 1x↔2.5x zoom with swipe lock while zoomed, double-page spread mode (manual toggle + auto on wide screens with RTL ordering), and Android hardware volume-key paging
- True offline media caching & automatic progress resync: download remote comics, videos, audio, and sidecar subtitles for airplane-mode viewing, with queued offline progress synced automatically on reconnect and a dedicated Offline Media manager in Settings
- Preference recommendation engine integration: "Preference match" sort & score badges in Resources, "Similar works" strip on Resource Detail, and a swipeable Preference Triage deck (Like / Pass / Watch Later / Undo) with server diagnosis reasons
- Long-press multi-select bulk actions in Resources (bulk edit properties, add to playlist, mark played, and delete with optional file deletion), plus Re-enhance and Delete actions in Resource Detail's overflow menu
- Android background keep-alive foreground service (`dataSync` + partial wake lock + Wi-Fi lock + persistent Stop notification action) for reliable LAN peer sharing when backgrounded
- Cross-node federated search ("All nodes" toggle in Resources) querying connected remote PC/NAS and local mobile libraries in parallel with per-node failure isolation and source badges
