// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Chinese (`zh`).
class AppLocalizationsZh extends AppLocalizations {
  AppLocalizationsZh([String locale = 'zh']) : super(locale);

  @override
  String get appTitle => 'Bakabase';

  @override
  String get moreActions => '更多';

  @override
  String get usageDataTitle => '匿名使用数据';

  @override
  String get usageDataDescription =>
      '分享功能使用情况、应用版本和设备类型，帮助改善 Bakabase。不包含服务器地址、搜索内容、资源标题、文件路径或配对凭证。只有此开关和当前服务器均允许时才会发送。关闭后也会丢弃尚未发送的使用数据。';

  @override
  String get connectTitle => '连接到 Bakabase';

  @override
  String get connecting => '连接中…';

  @override
  String get onThisNetwork => '本网络中';

  @override
  String get discoveryHint =>
      '搜索中… 请确认 Bakabase 正在运行且已开启远程访问，并且本设备与它在同一网络。iOS 首次使用时请允许「本地网络」权限。';

  @override
  String get remembered => '最近连接';

  @override
  String get rememberedEmpty => '连接过的服务器会记在这里。';

  @override
  String get byAddress => '手动输入地址';

  @override
  String get connect => '连接';

  @override
  String couldNotConnect(String url) {
    return '无法连接到 $url';
  }

  @override
  String get remoteAccessDisabledHint =>
      '远程访问未开启。请在主机上的 Bakabase 中开启（设置 → 远程访问）。';

  @override
  String protocolTooNew(String version) {
    return '服务端协议为 v$version，当前 App 版本过旧，请升级 App。';
  }

  @override
  String protocolTooOld(String version) {
    return '服务端协议为 v$version，需要更新主机上的 Bakabase。';
  }

  @override
  String get searchHint => '搜索资源';

  @override
  String get allLibraries => '全部';

  @override
  String get sortTooltip => '排序';

  @override
  String get sortAddDt => '最近添加';

  @override
  String get sortPlayedAt => '最近播放';

  @override
  String get sortFileModifyDt => '文件修改时间';

  @override
  String get sortFilename => '文件名';

  @override
  String get sortLikeCount => '最多喜欢';

  @override
  String get ascending => '升序 ↑';

  @override
  String get descending => '降序 ↓';

  @override
  String get playHistoryTooltip => '播放历史';

  @override
  String get switchServerTooltip => '切换服务器';

  @override
  String get openWebUiTooltip => '打开网页版界面';

  @override
  String get playHere => '在本机播放';

  @override
  String get builtInPlayer => '内置播放器';

  @override
  String get copyStreamLink => '复制流地址';

  @override
  String get streamLinkCopied => '流地址已复制，粘贴到任意播放器即可播放';

  @override
  String couldNotOpenPlayer(String name) {
    return '无法打开 $name，请确认已安装';
  }

  @override
  String get otherPlayer => '其他播放器…';

  @override
  String readPages(int count) {
    return '阅读（共 $count 页）';
  }

  @override
  String get playSection => '播放';

  @override
  String get otherFiles => '其他文件';

  @override
  String get noPlayableFiles => '此资源中没有找到可播放的文件。';

  @override
  String get playHistory => '播放历史';

  @override
  String removedResource(int id) {
    return '资源 #$id（已删除）';
  }

  @override
  String get pairTitle => '配对此设备';

  @override
  String get pairIntro =>
      '该服务端只服务它认识的设备。在服务端的 Bakabase 里读取配对码，或者请已配对设备旁的人批准这一台。';

  @override
  String get pairCodeLabel => '6 位配对码';

  @override
  String get pairSubmit => '配对';

  @override
  String get pairAskInstead => '改为请求批准';

  @override
  String get pairWaiting => '等待有人批准此设备…';

  @override
  String get pairCodeRejected => '配对码错误或已过期，请在服务端重新获取。';

  @override
  String get pairRequestRejected => '请求被拒绝，或等待超时。';

  @override
  String get pairTooManyAttempts => '服务端暂时不再接受来自此处的尝试，请几分钟后再试。';

  @override
  String get pairUnreachable => '服务端没有响应。';

  @override
  String get pairUnsupported => '该服务端版本过旧，不支持配对。';

  @override
  String get pairDeviceNameLabel => '设备名称';

  @override
  String get denialUnauthenticated => '此设备尚未与该服务端配对。';

  @override
  String get denialSignatureExpired => '此手机的时钟不准，服务端拒绝了请求。请校正日期与时间后重试。';

  @override
  String get denialDeviceRevoked => '此设备已被该服务端解除配对，请重新配对。';

  @override
  String get denialRunsOnUserMachine => '该操作发生在存放文件的机器上，无法从这里执行。';

  @override
  String get denialPasswordRequired => '该服务端已开启访问密码保护。';

  @override
  String get denialHostOnly => '请先配对此设备以使用该操作。';

  @override
  String get cancel => '取消';

  @override
  String get save => '保存';

  @override
  String get retry => '重试';

  @override
  String get devicesTooltip => '设备';

  @override
  String get devicesTitle => '设备';

  @override
  String get devicesWaiting => '等待放行';

  @override
  String get devicesPaired => '已有访问权限的设备';

  @override
  String get devicesNone => '还没有设备与该服务端配对。';

  @override
  String get devicesUnknownAddress => '地址未知';

  @override
  String get devicesApprove => '批准';

  @override
  String get devicesReject => '拒绝';

  @override
  String get devicesThisDevice => '本设备';

  @override
  String get devicesNeverSeen => '还没有连接过';

  @override
  String get devicesSeenJustNow => '刚刚在线';

  @override
  String devicesSeenMinutesAgo(int minutes) {
    return '$minutes 分钟前在线';
  }

  @override
  String devicesSeenHoursAgo(int hours) {
    return '$hours 小时前在线';
  }

  @override
  String devicesSeenDaysAgo(int days) {
    return '$days 天前在线';
  }

  @override
  String get deviceRenameTitle => '重命名';

  @override
  String get deviceRevoke => '移除访问权限';

  @override
  String deviceRevokeTitle(String name) {
    return '移除 $name？';
  }

  @override
  String get deviceRevokeBody => '该设备需要重新配对才能再访问此服务端。';

  @override
  String get deviceRevokeSelfBody =>
      '这就是你正在使用的设备。移除它的访问权限会断开与该服务端的连接，需要重新配对才能回来。';

  @override
  String get pairVoluntaryIntro =>
      '该服务端已经在为这台设备服务。配对会给它一个名字，让你管理谁还有访问权限；以后服务端若改为只服务已知设备，也不会断。';

  @override
  String get pairCancel => '暂不配对';

  @override
  String get notPairedTitle => '此设备尚未配对';

  @override
  String get notPairedBody => '配对后可以管理设备；服务端以后若不再服务未知设备，访问也不会中断。';

  @override
  String get notPairedAction => '配对';

  @override
  String get forgetServer => '忘记';

  @override
  String forgetServerTitle(String name) {
    return '忘记 $name？';
  }

  @override
  String get forgetServerBody =>
      '会把该服务器从列表中移除。如果本设备与它配对过，密钥也会一并删除，再次配对需要新的配对码或批准。';

  @override
  String get forgetServerConfirm => '忘记';

  @override
  String get tabOverview => '概览';

  @override
  String get tabResources => '资源';

  @override
  String get tabCollections => '片单';

  @override
  String get tabDevices => '设备';

  @override
  String get onboardingHeadline => '口袋里的 Bakabase';

  @override
  String get onboardingSubtitle => '直连电脑或 NAS 上的媒体库，随时随地流畅看番、看漫画、打分与收藏，无需转码。';

  @override
  String get onboardingConnectCta => '连接电脑 / NAS';

  @override
  String get onboardingExploreLater => '先逛逛再说';

  @override
  String get notConnectedTitle => '尚未连接服务器';

  @override
  String get notConnectedSubtitle => '扫描 Bakabase 配对二维码，或选择局域网中的服务器即可开始浏览。';

  @override
  String get scanQrCode => '扫码配对';

  @override
  String get pasteQrLink => '粘贴配对链接';

  @override
  String get qrInvalidPayload => '不是有效的 Bakabase 配对二维码。';

  @override
  String get passwordUnlockTitle => '解锁服务器';

  @override
  String passwordUnlockSubtitle(String name) {
    return '请输入 $name 设置的访问密码，或直接配对此设备以跳过密码验证。';
  }

  @override
  String get passwordFieldLabel => '访问密码';

  @override
  String get passwordUnlockSubmit => '解锁';

  @override
  String get passwordIncorrect => '密码错误，请重试。';

  @override
  String get passwordTooManyAttempts => '尝试次数过多，请稍后再试。';

  @override
  String get pairInsteadAction => '改为配对此设备';

  @override
  String get continueSectionTitle => '继续观看 / 阅读';

  @override
  String get savedSearchesTitle => '已保存搜索';

  @override
  String get librariesTitle => '媒体库';

  @override
  String get seeAll => '全部';

  @override
  String get notificationsTitle => '通知中心';

  @override
  String get notificationsEmpty => '暂无未读通知。';

  @override
  String get markAllRead => '全部已读';

  @override
  String get statsResources => '资源总数';

  @override
  String get statsCollections => '合集';

  @override
  String get statsAddedWeek => '本周新增';

  @override
  String get filterTitle => '筛选';

  @override
  String get filterReset => '重置';

  @override
  String get filterApply => '应用';

  @override
  String get filterLikedOnly => '仅看已喜欢';

  @override
  String get filterUnplayedOnly => '仅看未播放';

  @override
  String get filterMinRating => '最低评分';

  @override
  String get filterAnyRating => '不限';

  @override
  String get filterTags => '属性与标签';

  @override
  String get randomPickTooltip => '随机抽一个';

  @override
  String get randomPickTitle => '随机推荐';

  @override
  String get randomPickEmpty => '没有找到可播放的资源。';

  @override
  String get randomPickOpen => '查看详情';

  @override
  String get randomPickPlay => '立即播放';

  @override
  String get randomPickAnother => '换一个';

  @override
  String get emptyResourcesTitle => '没有找到匹配的资源';

  @override
  String get emptyResourcesSubtitle => '试试清空搜索关键词或筛选条件。';

  @override
  String get clearFilters => '清空筛选';

  @override
  String get densityCompact => '紧凑';

  @override
  String get densityStandard => '标准';

  @override
  String get densityComfortable => '舒适';

  @override
  String get coverPickerTitle => '选择封面';

  @override
  String get coverUpdated => '封面已更新';

  @override
  String get pinAction => '置顶';

  @override
  String get unpinAction => '取消置顶';

  @override
  String get markUnplayedAction => '标为未播';

  @override
  String get ratingClear => '清除';

  @override
  String get translateAction => '智能翻译';

  @override
  String get translatingLabel => '翻译中…';

  @override
  String get showOriginal => '查看原文';

  @override
  String get showTranslation => '查看译文';

  @override
  String get introductionTitle => '简介';

  @override
  String get readMore => '展开全部';

  @override
  String get showLess => '收起';

  @override
  String get propertiesTitle => '属性';

  @override
  String editPropertyTitle(String name) {
    return '编辑 $name';
  }

  @override
  String get hierarchyParent => '父级资源';

  @override
  String hierarchyChildren(int count) {
    return '共 $count 个子资源';
  }

  @override
  String get sourceLinksTitle => '来源链接';

  @override
  String get chaptersTitle => '阅读';

  @override
  String get videosTitle => '视频';

  @override
  String get audiosTitle => '音频';

  @override
  String subtitlesBadge(int count) {
    return '$count 字幕';
  }

  @override
  String get rememberDefaultPlayer => '设为默认播放器';

  @override
  String resumeFromLabel(String position) {
    return '续播 $position';
  }

  @override
  String get readerModeLtr => '从左到右';

  @override
  String get readerModeRtl => '从右到左';

  @override
  String get readerModeWebtoon => '竖向长图';

  @override
  String get playerSpeed => '倍速';

  @override
  String get playerSubtitles => '字幕';

  @override
  String get playerSubtitlesOff => '关闭';

  @override
  String get playerAudioTrack => '音轨';

  @override
  String get playerErrorTitle => '播放失败';

  @override
  String get playerTryExternal => '改用外部播放器';

  @override
  String get segmentPlaylists => '播放列表';

  @override
  String get segmentCollections => '合集';

  @override
  String get segmentHistory => '历史';

  @override
  String get playlistsEmpty => '还没有播放列表。';

  @override
  String get createPlaylist => '新建播放列表';

  @override
  String get playlistNameLabel => '播放列表名称';

  @override
  String playlistItemsCount(int count) {
    return '$count 项';
  }

  @override
  String get collectionsEmpty => '还没有合集。';

  @override
  String get collectionFilterAll => '全部';

  @override
  String get collectionFilterOwned => '已拥有';

  @override
  String get collectionFilterMissing => '缺失';

  @override
  String collectionOwnedRatio(int owned, int total) {
    return '已收 $owned/$total';
  }

  @override
  String get historyEmpty => '还没有播放记录。';

  @override
  String get settingsSectionConnection => '已连接服务器';

  @override
  String get settingsSectionPreferences => '偏好设置';

  @override
  String get settingsTheme => '外观主题';

  @override
  String get themeDark => '深色';

  @override
  String get themeLight => '浅色';

  @override
  String get themeSystem => '自动';

  @override
  String get settingsGridDensity => '卡片密度';

  @override
  String get settingsLanguage => '界面语言';

  @override
  String get languageSystem => '自动';

  @override
  String get settingsDefaultPlayer => '默认播放器';

  @override
  String get settingsLocalNodeTitle => '本机资料库';

  @override
  String get settingsLocalNodeBadge => '离线可用';

  @override
  String get settingsLocalNodeDesc => '直接管理手机内的本地文件，并可与电脑或 NAS 双向配对同步。';

  @override
  String get disconnectAction => '断开连接';

  @override
  String get pairedBadge => '已配对';

  @override
  String get unpairedBadge => '局域网访客';

  @override
  String get unrestrictedBadge => '无限制模式';

  @override
  String get nodeThisDevice => '本机';

  @override
  String get nodeSwitchSheetTitle => '切换资料库节点';

  @override
  String get nodeLocalOfflineReady => '本机存储 · 离线可用';

  @override
  String get nodeActiveBadge => '当前';

  @override
  String get onboardingManageLocalCta => '管理本机文件';

  @override
  String get localNodeManagerTitle => '本机资料库管理';

  @override
  String get localIdentitySection => '本机节点身份';

  @override
  String localJournalStatus(int revision, int catalog) {
    return '变更 #$revision · 目录 #$catalog';
  }

  @override
  String get localImportFilesAction => '导入文件';

  @override
  String get localAddFolderAction => '添加路径标记';

  @override
  String get localCreateLibrary => '新建媒体库';

  @override
  String get localLibraryNameLabel => '媒体库名称';

  @override
  String get localPathMarksSection => '路径标记';

  @override
  String get localPathMarksEmpty => '添加本机文件夹后，将自动收录里面的视频、图集、漫画与音频，离线可用。';

  @override
  String get localPathInputLabel => '目录路径';

  @override
  String get localPathMarkLayer => '收录方式';

  @override
  String get localLayerChildren => '按子项收录';

  @override
  String get localLayerFiles => '按媒体文件收录';

  @override
  String get localLayerSelf => '整目录作为 1 项';

  @override
  String get localLayerChildrenDesc => '每个子文件或子文件夹各自作为 1 个资源';

  @override
  String get localLayerFilesDesc => '递归扫描目录内所有视频、图集、漫画与音频文件';

  @override
  String get localLayerSelfDesc => '将所选文件夹整体收录为单个资源（适合单部图集或合集）';

  @override
  String get localPickFolderTooltip => '选择文件夹';

  @override
  String get localScanNow => '扫描';

  @override
  String localScanDone(int added, int updated) {
    return '新增 $added 项，更新 $updated 项';
  }

  @override
  String get localCustomPropertiesSection => '自定义属性';

  @override
  String get localCreateProperty => '新建属性';

  @override
  String get localPropertyNameLabel => '属性名称';

  @override
  String get localPropertyTypeLabel => '属性类型';

  @override
  String get localPropertyOptionsHint => '选项（用逗号分隔，例如：科幻, 收藏）';

  @override
  String get localPropTypeTags => '标签';

  @override
  String get localPropTypeSingleChoice => '单选';

  @override
  String get localPropTypeMultiChoice => '多选';

  @override
  String get localPropTypeText => '文本';

  @override
  String get localSaveSearchTooltip => '保存为搜索标签';

  @override
  String get localSavedSearchNameLabel => '标签名称';

  @override
  String get localCreateCollection => '新建合集';

  @override
  String get localCollectionNameLabel => '合集名称';

  @override
  String get localEmptyTitle => '本机资料库还是空的';

  @override
  String get localEmptySubtitle => '导入手机里的视频、图集或漫画，或添加路径标记自动扫描，无需网络即可独立管理。';

  @override
  String get localManageAction => '管理本机';

  @override
  String get localPhase3Hint => '可按需开启局域网共享，让电脑或 NAS 配对管理本机资料库。';

  @override
  String get peerSharingTitle => '局域网共享与配对';

  @override
  String get peerSharingToggleTitle => '允许电脑 / NAS 管理本机';

  @override
  String get peerSharingToggleSubtitle =>
      '开启前台局域网共享后，同一网络内的电脑或 NAS 可自动发现、配对并同步浏览本机资料库。';

  @override
  String get peerSharingLiveBadge => '共享中';

  @override
  String get peerSharingStoppedBadge => '已关闭';

  @override
  String get peerSharingAddressesTitle => '局域网访问地址';

  @override
  String get peerSharingPairingCodeTitle => '一次性配对码';

  @override
  String get peerSharingRefreshCode => '刷新配对码';

  @override
  String get peerSharingCopyLink => '复制配对链接';

  @override
  String get peerSharingCopied => '已复制到剪贴板';

  @override
  String get peerSharingPendingTitle => '待审批管理请求';

  @override
  String get peerSharingManagersTitle => '已配对的管理设备';

  @override
  String get peerSharingNoManagers =>
      '尚无已配对的电脑或 NAS。开启共享后，在桌面端或网页端输入 6 位配对码即可接入管理。';

  @override
  String get peerSyncPropsTitle => '从服务端拉取自定义属性';

  @override
  String get peerSyncPropsSubtitle => '将当前已连接电脑或 NAS 的自定义属性与标签选项同步到本机。';

  @override
  String get peerSyncPropsAction => '立即拉取';

  @override
  String peerSyncPropsDone(int added, int updated) {
    return '同步完成：新增 $added 个，更新 $updated 个';
  }

  @override
  String get peerSharingStartAction => '开启共享';

  @override
  String get peerSharingStopAction => '停止共享';

  @override
  String get collabDownloadsTitle => '远程下载与获取队列';

  @override
  String get collabDownloadsSubtitle => '查看电脑或 NAS 任务进度、远程投喂链接，或补填解压密码恢复任务。';

  @override
  String get collabFeedUrlTitle => '投喂链接给服务端';

  @override
  String get collabFeedUrlHint => '粘贴网页链接或磁力链接…';

  @override
  String get collabFeedUrlSubmit => '推送';

  @override
  String get collabFeedUrlSuccess => '已推送至服务端获取队列';

  @override
  String get collabTabAcquisitions => '获取任务';

  @override
  String get collabTabDownloads => '下载中心';

  @override
  String get collabNeedsInputBadge => '等待处理';

  @override
  String get collabSubmitPasswordAction => '补填密码';

  @override
  String get collabPasswordLabel => '解压密码或补充信息';

  @override
  String get collabResumedToast => '已通知服务端继续任务';

  @override
  String get collabNoTasks => '服务端暂无相关任务';

  @override
  String get collabArchiveToServer => '归档到电脑/NAS';

  @override
  String get collabArchivePickLibrary => '选择目标媒体库';

  @override
  String get collabArchiveDefaultInbox => '默认移动端收件箱';

  @override
  String get collabArchiveUploading => '正在上传归档…';

  @override
  String collabArchiveSuccess(int id) {
    return '已归档到服务端（资源 #$id）';
  }

  @override
  String get collabOfflineCacheTitle => '离线远程目录缓存';

  @override
  String collabOfflineCacheSubtitle(int count, String server) {
    return '已缓存来自 $server 的 $count 条目录，断网也能搜索翻看。';
  }

  @override
  String get collabOfflineCacheEmpty => '将已连接服务端的目录快照存到手机，外出断网也能浏览搜索。';

  @override
  String get collabOfflineCacheSyncAction => '立即缓存';

  @override
  String get collabOfflineCacheBrowseAction => '离线浏览';

  @override
  String collabOfflineCacheSynced(int count) {
    return '已缓存 $count 条资源目录供离线浏览';
  }

  @override
  String collabOfflineBanner(String server) {
    return '离线目录缓存 · $server';
  }

  @override
  String get likeAction => '喜欢';

  @override
  String get stopAction => '停止';

  @override
  String get platformOther => '其他设备';

  @override
  String get defaultMobileDeviceName => '我的手机';

  @override
  String get appUpdateTitle => '检查应用更新';

  @override
  String appUpdateCurrentVersion(String version) {
    return '当前版本 v$version';
  }

  @override
  String appUpdateAvailableTitle(String version) {
    return '发现新版本 v$version';
  }

  @override
  String get appUpdateAvailableSubtitle => '通过公网直接下载新版安装包，保留本地数据覆盖升级。';

  @override
  String get appUpdateUpToDate => '当前已是最新版本';

  @override
  String get appUpdateChecking => '正在检查更新…';

  @override
  String get appUpdateCheckFailed => '检查更新失败，请确认网络连接后重试。';

  @override
  String get appUpdateDownloadCdn => '高速下载';

  @override
  String get appUpdateDownloadMirror => '备用下载';

  @override
  String get appUpdateCheckNow => '检查更新';

  @override
  String get appUpdateWhatsNew => '更新内容';

  @override
  String get appUpdateViewReleaseNotes => '查看发布页';

  @override
  String get playerFullscreen => '全屏';

  @override
  String get playerExitFullscreen => '退出全屏';

  @override
  String get playerRotateScreen => '旋转屏幕';

  @override
  String get playerLockControls => '锁定屏幕';

  @override
  String get playerUnlockControls => '点击解锁';

  @override
  String get playerLockedHint => '已锁定防误触';

  @override
  String get playerBrightness => '亮度';

  @override
  String get playerVolume => '音量';

  @override
  String playerBoostSpeed(String rate) {
    return '倍速快进 ${rate}x';
  }

  @override
  String get playerBackgroundAudioBadge => '支持后台播放与锁屏控制';

  @override
  String get localStoragePermissionTitle => '需要本地文件访问权限';

  @override
  String get localStoragePermissionBody =>
      '扫描手机目录（含漫画压缩包、视频与字幕）需要开启「所有文件访问」权限。';

  @override
  String get localStoragePermissionAction => '立即授权';

  @override
  String get localStoragePermissionGranted => '已开启本地文件访问权限';

  @override
  String get localScanPermissionHint =>
      '未发现新文件。若目录在 Android 11+ 系统受限路径下，请先开启「所有文件访问」权限。';

  @override
  String get addToPlaylistAction => '加入片单';

  @override
  String get managePlaylistsTitle => '片单与合集';

  @override
  String get managePlaylistsEmpty => '还没有片单，点下方按钮新建一个吧。';

  @override
  String get createAndAddPlaylistAction => '新建片单并加入';

  @override
  String addedToPlaylistToast(String name) {
    return '已加入「$name」';
  }

  @override
  String removedFromPlaylistToast(String name) {
    return '已从「$name」移出';
  }

  @override
  String get manageCollectionsSection => '本地合集';

  @override
  String addedToCollectionToast(String name) {
    return '已加入合集「$name」';
  }

  @override
  String removedFromCollectionToast(String name) {
    return '已从合集「$name」移出';
  }

  @override
  String get shareReceiveTitle => '推送到远程获取';

  @override
  String get shareReceiveSubtitle => '已识别到系统分享的链接，可直接提交到已连接的 Bakabase 服务端下载整理。';

  @override
  String get shareReceiveUrlLabel => '分享链接';

  @override
  String shareReceiveTargetServer(String server) {
    return '目标服务端：$server';
  }

  @override
  String get shareReceiveSubmit => '立即推送';

  @override
  String get shareReceiveDisconnected => '尚未连接到服务端。请先连接电脑/NAS，连接成功后将自动弹出此任务。';

  @override
  String get shareReceiveConnectAction => '去连接服务端';

  @override
  String get shareReceiveNoUrl => '分享文本中未自动识别出链接，你可以手动编辑后再提交。';

  @override
  String get serverEndpointsTitle => '多地址自动切换';

  @override
  String get serverEndpointsHint =>
      '为同一台服务端配置局域网与公网/VPN 地址。优先直连局域网，外出自动切换备用地址。';

  @override
  String get serverEndpointsPrimary => '当前主地址';

  @override
  String serverEndpointsBackupCount(int count) {
    return '含 $count 个备用地址';
  }

  @override
  String get serverEndpointsAddLabel => '添加备用地址（如 https://home.example.com）';

  @override
  String get serverEndpointsAddAction => '添加';

  @override
  String get serverEndpointsEmpty => '暂未配置备用地址';

  @override
  String get serverEndpointsManageAction => '多地址';

  @override
  String get serverEndpointsSaved => '已更新服务端访问地址';

  @override
  String appUpdateDownloading(int percent) {
    return '正在下载安装包… $percent%';
  }

  @override
  String get appUpdateDownloadFailed => '安装包下载失败，请重试或切换备用线路。';

  @override
  String get appUpdateInstallNow => '立即安装';

  @override
  String get appUpdateNeedInstallPermission =>
      '请在系统设置中允许 Bakabase 安装更新包，返回后点击「立即安装」。';

  @override
  String get appUpdateOpenInstallSettings => '开启安装权限';

  @override
  String get appUpdateOpenInBrowser => '浏览器下载';

  @override
  String get readerDoublePage => '双页';

  @override
  String get readerSinglePage => '单页';

  @override
  String get readerVolumeKeys => '音量键翻页';

  @override
  String get readerTapZonesHint => '左右点击翻页 · 中间显隐菜单 · 双击缩放';

  @override
  String get offlineMediaAction => '离线缓存';

  @override
  String get offlineMediaCachedBadge => '已离线缓存';

  @override
  String offlineMediaDownloading(int done, int total) {
    return '缓存中 $done/$total';
  }

  @override
  String get offlineMediaTitle => '已下载离线媒体';

  @override
  String offlineMediaSubtitle(int count, String size) {
    return '已离线保存 $count 部作品（$size），无网可直接阅读或播放。';
  }

  @override
  String get offlineMediaEmpty => '在远端作品详情页点击「离线缓存」，即可把漫画、视频或音频存到手机离线观看。';

  @override
  String get offlineMediaManageAction => '离线媒体';

  @override
  String get offlineMediaOpenAction => '离线打开';

  @override
  String get offlineMediaRemoveAction => '删除缓存';

  @override
  String get offlineMediaRemovedToast => '已清理该作品的离线缓存';

  @override
  String get offlineMediaCompletedToast => '已离线缓存，无网可直接打开';

  @override
  String offlineMediaPendingSync(int count) {
    return '$count 条离线进度待同步';
  }

  @override
  String offlineMediaSyncedToast(int count) {
    return '已同步 $count 条离线观看/阅读进度';
  }

  @override
  String get sortPreferenceScore => '偏好推荐分';

  @override
  String get preferenceTriageTitle => '偏好刷库';

  @override
  String get preferenceTriageSubtitle => '结合服务端偏好引擎推荐，快速分拣喜欢与无感作品。';

  @override
  String get preferenceTriageStartAction => '开始刷库';

  @override
  String get preferenceLikeAction => '喜欢';

  @override
  String get preferenceDislikeAction => '无感';

  @override
  String get preferenceWatchLaterAction => '稍后看';

  @override
  String get preferenceUndoAction => '撤销';

  @override
  String get preferenceSimilarTitle => '相似推荐';

  @override
  String preferenceMatchScore(int score) {
    return '偏好匹配 $score%';
  }

  @override
  String get preferenceTriageEmpty => '当前没有更多待分拣的推荐作品了。';

  @override
  String get preferenceFeedbackSaved => '已记录偏好反馈';

  @override
  String get preferenceFeedbackUndone => '已撤销上一次反馈';

  @override
  String selectionCountTitle(int count) {
    return '已选 $count 项';
  }

  @override
  String get selectionSelectAll => '全选';

  @override
  String get bulkTagAction => '属性';

  @override
  String get bulkPlaylistAction => '片单';

  @override
  String get bulkMarkPlayedAction => '已播';

  @override
  String get bulkDeleteAction => '删除';

  @override
  String bulkUpdatedToast(int count) {
    return '已批量处理 $count 项资源';
  }

  @override
  String get deleteResourceTitle => '删除资源';

  @override
  String deleteResourcesTitle(int count) {
    return '删除 $count 项资源';
  }

  @override
  String get deleteResourceConfirmBody => '将从资料库移除所选资源记录。';

  @override
  String get deleteAlsoFilesOption => '同时删除磁盘上的源文件';

  @override
  String get deletedResourceToast => '已删除资源';

  @override
  String get reEnhanceAction => '重新刮削';

  @override
  String get reEnhanceQueuedToast => '已提交重新刮削任务，服务端将自动刷新元数据';

  @override
  String get peerSharingBackgroundBadge => '后台保活中';

  @override
  String get peerSharingBackgroundHint =>
      'Android 前台服务与 Wi-Fi 锁已开启，息屏或切后台时电脑仍可稳定连接。';

  @override
  String get federatedAllNodes => '全部节点';

  @override
  String get federatedLocalBadge => '本机';

  @override
  String get federatedToggleTooltip => '跨节点联合搜索';

  @override
  String get playerSleepTimer => '定时关闭';

  @override
  String get playerSleepOff => '关闭定时';

  @override
  String playerSleepMinutes(int minutes) {
    return '$minutes 分钟后';
  }

  @override
  String get playerSleepEndOfTrack => '播完本集后';

  @override
  String playerSleepActiveBadge(String remaining) {
    return '$remaining 后暂停';
  }

  @override
  String get playerSleepStoppedToast => '定时关闭已生效，已暂停播放';

  @override
  String get playerRepeatOff => '顺序播放';

  @override
  String get playerRepeatAll => '列表循环';

  @override
  String get playerRepeatOne => '单集循环';

  @override
  String get playerRepeatShuffle => '随机播放';

  @override
  String get playerQueueTitle => '播放队列';

  @override
  String get playerPipTooltip => '画中画';

  @override
  String get playerPipUnsupported => '当前设备不支持画中画模式';

  @override
  String get privacySectionTitle => '隐私与安全';

  @override
  String get privacyLockTitle => '应用隐私锁';

  @override
  String get privacyLockSubtitle => '启动或从后台返回时需要输入 PIN 或系统生物识别解锁。';

  @override
  String get privacyLockSetPinTitle => '设置 4 位解锁 PIN';

  @override
  String get privacyLockConfirmPinTitle => '再次输入 PIN 确认';

  @override
  String get privacyLockEnterPinTitle => '输入 PIN 解锁 Bakabase';

  @override
  String get privacyLockPinMismatch => '两次输入的 PIN 不一致，请重试';

  @override
  String get privacyLockPinInvalid => 'PIN 不正确，请重试';

  @override
  String get privacyLockEnabledToast => '已开启应用隐私锁';

  @override
  String get privacyLockDisabledToast => '已关闭应用隐私锁';

  @override
  String get privacyLockChangePin => '修改 PIN';

  @override
  String get privacyLockBiometricTitle => '允许系统生物识别/锁屏密码解锁';

  @override
  String get privacyLockBiometricSubtitle => '解锁时优先调用指纹、面容或系统锁屏凭证。';

  @override
  String get privacyLockBiometricAction => '系统验证解锁';

  @override
  String get privacyLockCurtainTitle => '切后台隐私遮罩';

  @override
  String get privacyLockCurtainSubtitle => '切换任务或截屏时自动隐藏资料库画面与缩略图。';

  @override
  String get privacyLockSubtitleLocked => '已锁定以保护你的资料库隐私';

  @override
  String get savedSearchSaveAction => '保存视图';

  @override
  String get savedSearchSaveTitle => '保存为搜索视图';

  @override
  String get savedSearchNameLabel => '视图名称';

  @override
  String get savedSearchRenameTitle => '重命名视图';

  @override
  String get savedSearchColorTitle => '视图标签颜色';

  @override
  String get savedSearchDeleteAction => '删除视图';

  @override
  String get savedSearchSavedToast => '已保存搜索视图';

  @override
  String get savedSearchDeletedToast => '已删除搜索视图';

  @override
  String get playlistManageAction => '管理条目';

  @override
  String get playlistRenameAction => '重命名片单';

  @override
  String get playlistEmptyItems => '此片单暂无作品条目。';

  @override
  String get playlistItemRemovedToast => '已从片单移出';

  @override
  String get playlistPlayFromHere => '从此处播放';

  @override
  String get collectionCreateAction => '新建合集';

  @override
  String get collectionEditTitle => '编辑合集';

  @override
  String get collectionNameLabel => '合集名称';

  @override
  String get collectionDescLabel => '合集说明（可选）';

  @override
  String get collectionDeleteAction => '删除合集';

  @override
  String collectionDeleteConfirm(String name) {
    return '删除合集「$name」？不会删除其中的作品文件。';
  }

  @override
  String get collectionManageAction => '管理合集';

  @override
  String get collectionMemberRemovedToast => '已从合集移除';

  @override
  String get collectionMemberIgnored => '已忽略';

  @override
  String get collectionToggleIgnore => '切换忽略状态';

  @override
  String get serverSyncTitle => '资料库同步';

  @override
  String get serverSyncNowAction => '立即同步';

  @override
  String get serverSyncForceAction => '强制全量重扫';

  @override
  String get serverSyncStatusIdle => '目录规则均已同步';

  @override
  String serverSyncStatusBusy(int pending, int syncing, int failed) {
    return '待同步 $pending · 同步中 $syncing · 失败 $failed';
  }

  @override
  String get serverSyncTriggeredToast => '已触发远端资料库同步';

  @override
  String get serverStorageTitle => '服务端存储占用';

  @override
  String get serverStorageAction => '存储占用';

  @override
  String serverStorageTotal(String size, int files) {
    return '总占用 $size · $files 个文件';
  }

  @override
  String get serverStorageRefresh => '重新统计';

  @override
  String get bulkUploadAction => '归档';

  @override
  String get bulkUploadProgressTitle => '正在批量归档上传';

  @override
  String bulkUploadProgressBody(int done, int total) {
    return '已处理 $done / $total 项';
  }

  @override
  String bulkUploadDoneToast(int succeeded, int failed) {
    return '归档上传完成：成功 $succeeded 项，失败 $failed 项';
  }
}
