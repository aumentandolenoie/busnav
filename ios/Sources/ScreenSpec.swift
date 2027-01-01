import UIKit

/// The drive screen as described by the shared part of the app (config.js, `screen`): texts,
/// colours, sizes, hidden parts and big buttons. Same rules as ScreenSpec.java. Whatever is
/// missing or not valid keeps the value written in the native screens, passed as fallback.
struct ScreenSpec {
    struct Button: Equatable { let id, text, label, icon: String; let main: Bool }
    static var current = ScreenSpec(nil)
    static let known = ["stops", "repeat", "tickets", "where"]

    private let texts: [String: String]
    private let colors: [String: [UIColor]]
    private let sizes: [String: Double]
    private let hidden: Set<String>
    /// nil = the buttons of the app.
    let buttons: [Button]?

    init(_ raw: [String: Any]?) {
        texts = (raw?["texts"] as? [String: Any] ?? [:]).compactMapValues { v in (v as? String).flatMap { $0.isEmpty || $0.count > 300 ? nil : $0 } }
        colors = (raw?["colors"] as? [String: Any] ?? [:]).compactMapValues { v in
            let pair = (v as? [String] ?? []).compactMap(Self.color); return pair.count == 2 ? pair : nil
        }
        sizes = (raw?["sizes"] as? [String: Any] ?? [:]).compactMapValues { v in (v as? NSNumber)?.doubleValue }.filter { $0.value >= 9 && $0.value <= 60 }
        hidden = Set(raw?["hidden"] as? [String] ?? [])
        let list = (raw?["buttons"] as? [[String: Any]] ?? []).compactMap { b -> Button? in
            guard let id = b["id"] as? String, !id.isEmpty, let text = b["text"] as? String, !text.isEmpty else { return nil }
            return Button(id: id, text: text, label: b["label"] as? String ?? text, icon: (b["icon"] as? [String: Any])?["ios"] as? String ?? "circle", main: b["main"] as? Bool ?? false)
        }
        buttons = (2...5).contains(list.count) && Set(list.map(\.id)).count == list.count ? list : nil
    }

    static func color(_ hex: String) -> UIColor? {
        guard hex.count == 7, hex.hasPrefix("#"), let v = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        return UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
    func text(_ key: String, _ fallback: String) -> String { texts[key] ?? fallback }
    func size(_ key: String, _ fallback: Double) -> CGFloat { CGFloat(sizes[key] ?? fallback) }
    func color(_ key: String, _ fallback: UIColor) -> UIColor {
        guard let pair = colors[key] else { return fallback }
        return UIColor { $0.userInterfaceStyle == .dark ? pair[1] : pair[0] }
    }
    func shows(_ part: String) -> Bool { !hidden.contains(part) }
}
