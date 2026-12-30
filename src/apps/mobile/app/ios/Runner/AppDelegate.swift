import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private var savedBrightness: CGFloat?

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let messenger = engineBridge.pluginRegistry
      .registrar(forPlugin: "BakabasePlatformPlugin")?
      .messenger() {
      registerPlatformChannel(messenger: messenger)
    }
  }

  private func registerPlatformChannel(messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(
      name: "com.bakabase.mobile/platform",
      binaryMessenger: messenger
    )
    channel.setMethodCallHandler { [weak self] call, result in
      switch call.method {
      case "setWakelock":
        let enabled = (call.arguments as? [String: Any])?["enabled"] as? Bool ?? false
        DispatchQueue.main.async {
          UIApplication.shared.isIdleTimerDisabled = enabled
          result(nil)
        }
      case "getBrightness":
        DispatchQueue.main.async {
          result(Double(UIScreen.main.brightness))
        }
      case "setBrightness":
        let value = (call.arguments as? [String: Any])?["value"] as? Double ?? 0.5
        DispatchQueue.main.async {
          if self?.savedBrightness == nil {
            self?.savedBrightness = UIScreen.main.brightness
          }
          UIScreen.main.brightness = CGFloat(min(max(value, 0.01), 1.0))
          result(nil)
        }
      case "resetBrightness":
        DispatchQueue.main.async {
          if let original = self?.savedBrightness {
            UIScreen.main.brightness = original
            self?.savedBrightness = nil
          }
          result(nil)
        }
      case "checkStoragePermission", "requestStoragePermission":
        result("notRequired")
      case "canInstallPackages":
        result(false)
      case "getInitialSharedText":
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }
}
