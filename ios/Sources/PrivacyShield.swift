import UIKit

final class PrivacyShield: NSObject, UIApplicationDelegate {
    private let shieldTag = 810726
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(hideContent(_:)), name: UIScene.willDeactivateNotification, object: nil)
        nc.addObserver(self, selector: #selector(showContent(_:)), name: UIScene.didActivateNotification, object: nil)
        return true
    }
    @objc private func hideContent(_ note: Notification) {
        for window in (note.object as? UIWindowScene)?.windows ?? [] where window.viewWithTag(shieldTag) == nil {
            let cover = UIView(frame: window.bounds)
            cover.tag = shieldTag; cover.backgroundColor = .systemBackground
            cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            window.addSubview(cover)
        }
    }
    @objc private func showContent(_ note: Notification) {
        for window in (note.object as? UIWindowScene)?.windows ?? [] { window.viewWithTag(shieldTag)?.removeFromSuperview() }
    }
}
