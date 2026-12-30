### 中文
- 视频播放器新增全屏沉浸、横竖屏切换、防息屏常亮、锁屏防误触，以及亮度/音量/进度手势、双击 ±10s 与长按 2x 倍速快进
- 新增后台音频播放（Android 前台媒体服务 + 锁屏/通知栏/蓝牙线控；iOS 后台音频模式）
- 新增 Android 11–15 本地存储权限引导，修复手机本机目录扫描权限问题
- 资源详情页支持直接加入/移出片单（并可弹窗新建片单）及管理本机合集
- 支持从 Android 系统分享面板一键将链接推送至已连接服务端的远程获取队列
- 支持为同一服务端配置局域网 + 公网/VPN 备用地址，局域网优先并在外出时自动切换
- Android 支持应用内流式下载新版本 APK（带进度条与取消）并直接拉起系统安装器，同时支持更新前预览双语更新日志与按设备架构自动匹配安装包

### English
- Video player: immersive fullscreen, orientation toggle, wakelock, touch-lock overlay, brightness/volume/seek gestures, double-tap ±10s, and long-press 2x speed boost
- Background audio playback with Android Foreground Service, MediaSession lock-screen/notification/headset controls, and iOS background audio support
- Android 11–15 local storage permission declarations and one-tap grant banner for reliable on-device PathMark folder scanning
- Quick playlist membership management (add, remove, or create new) on Resource Detail across remote and local nodes, plus local collection toggles
- Android system Share Sheet integration to send URLs directly to your connected server's remote acquisition queue
- Multi-endpoint (LAN + public/VPN) failover per remembered server with LAN-first fast probing and bidirectional address preservation
- In-app Android APK streaming download with progress bar and direct PackageInstaller launch, alongside bilingual release-note previews and automatic device ABI matching
