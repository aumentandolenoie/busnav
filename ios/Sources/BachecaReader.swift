import UIKit
import WebKit

/// Reads the shift of the day from the company's Bacheca (bacheca.js). The driver signs in on
/// the real page, shown by `login`; name and password are never read nor stored here: what
/// stays on the phone is the page's own access (WebKit cookies), deleted by `logout` and with
/// the app. The page is opened only from its own domain and has no bridge to the app.
final class BachecaReader: NSObject, WKNavigationDelegate {
    static let domain = "fsbusitalia.com"
    /// {"page": text of the script} | {"error": true} | {"closed": true}
    var onResult: (([String: Any]) -> Void)?

    private weak var host: UIViewController?
    private var web: WKWebView?
    private var screen: UINavigationController?
    private var target: URL?
    private var script = ""
    private var timer: Timer?
    private var ticks = 0
    private var returns = 0
    private var quiet = 0
    private var busy = false

    init(host: UIViewController) { self.host = host }
    /// The sign-in window is open.
    var showing: Bool { screen != nil }

    static func allowed(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", let name = url.host?.lowercased() else { return false }
        return name == domain || name.hasSuffix("." + domain)
    }

    /// Reads without showing anything: the answer may be that a sign-in is needed.
    func check(url: URL, script: String) {
        guard screen == nil, let host, Self.allowed(url) else { return }
        open(url: url, script: script)
        guard let web else { return }
        web.isUserInteractionEnabled = false; web.accessibilityElementsHidden = true
        web.frame = host.view.bounds
        host.view.insertSubview(web, at: 0)   // behind the opaque map and page
        web.alpha = 0.02
    }

    /// The page itself, for the driver to sign in; closes by itself on the shift of the day.
    func login(url: URL, script: String) {
        guard let host, host.presentedViewController == nil, Self.allowed(url) else { onResult?(["closed": true]); return }
        open(url: url, script: script)
        guard let web else { return }
        let page = UIViewController(); page.title = "Bacheca aziendale"; page.view.backgroundColor = .systemBackground
        let note = UILabel(); note.numberOfLines = 0; note.font = .preferredFont(forTextStyle: .footnote); note.adjustsFontForContentSizeCategory = true
        note.textColor = .secondaryLabel
        note.text = "Accedi e attiva «Resta Connesso». LineaPilot non legge e non salva nome utente e password."
        for v in [note, web] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; page.view.addSubview(v) }
        let safe = page.view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            note.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            note.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            note.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            web.topAnchor.constraint(equalTo: note.bottomAnchor, constant: 8),
            web.leadingAnchor.constraint(equalTo: page.view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: page.view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: page.view.bottomAnchor)
        ])
        page.navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Chiudi", style: .done, target: self, action: #selector(closeLogin))
        let nav = UINavigationController(rootViewController: page)
        nav.modalPresentationStyle = .fullScreen
        screen = nav
        host.present(nav, animated: true)
    }

    /// Deletes everything the Bacheca left on this phone.
    func logout() {
        close()
        let store = WKWebsiteDataStore.default(), types = WKWebsiteDataStore.allWebsiteDataTypes()
        store.httpCookieStore.getAllCookies { cookies in
            for c in cookies where c.domain.lowercased().hasSuffix(Self.domain) { store.httpCookieStore.delete(c) }
        }
        store.fetchDataRecords(ofTypes: types) { records in
            store.removeData(ofTypes: types, for: records.filter { $0.displayName.lowercased().hasSuffix(Self.domain) }) {}
        }
    }

    /// A trip starts: the reading is dropped without an answer.
    func cancel() { if web != nil { close() } }

    private func open(url: URL, script: String) {
        close()
        self.script = script; target = url; ticks = 0; returns = 0; quiet = 0; busy = false
        let page = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        page.navigationDelegate = self
        web = page
        page.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25))
        timer = Timer.scheduledTimer(withTimeInterval: 0.7, repeats: true) { [weak self] _ in self?.look() }
    }

    private func close() {
        timer?.invalidate(); timer = nil
        web?.navigationDelegate = nil; web?.stopLoading(); web?.removeFromSuperview(); web = nil
        if let shown = screen { screen = nil; shown.presentingViewController?.dismiss(animated: true) }
    }

    @objc private func closeLogin() { finish(["closed": true]) }
    private func finish(_ result: [String: Any]) { close(); onResult?(result) }

    private func look() {
        guard let web, !busy else { return }
        ticks += 1
        // About 35 seconds for a silent check; the sign-in window waits for the driver.
        if screen == nil, ticks > 50 { finish(["error": true]); return }
        guard !web.isLoading, Self.allowed(web.url) else { return }
        busy = true
        web.evaluateJavaScript(script) { [weak self, weak web] value, _ in
            guard let self, let web, web === self.web else { return }
            self.busy = false
            guard let text = value as? String, text.utf8.count < 60_000, let raw = text.data(using: .utf8),
                  let data = try? JSONSerialization.jsonObject(with: raw) as? [String: Any] else { return }
            if data["ready"] as? Bool == true { self.finish(["page": text]); return }
            if data["login"] as? Bool == true { if self.screen == nil { self.finish(["page": text]) }; return }
            if data["stay"] as? Bool == true { return }
            if web.url?.path == self.target?.path {
                // The page of the day without a service (day off): said after a few seconds.
                self.quiet += 1
                if self.quiet > 9 { self.finish(["page": "{\"none\":true}"]) }
            } else if self.returns < 3, let target = self.target {
                // Signed in but left on another page (the home of the Bacheca): back to the shift.
                self.returns += 1; web.load(URLRequest(url: target))
            }
        }
    }

    // MARK: - WKNavigationDelegate
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let main = action.targetFrame?.isMainFrame ?? true
        decisionHandler(!main || Self.allowed(action.request.url) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { finish(["error": true]) }
    private func failed(_ error: Error) {
        // A navigation replaced by another one, or stopped by the policy above, is not a failure.
        let e = error as NSError
        if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" { return }
        finish(["error": true])
    }
}
