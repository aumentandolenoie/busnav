import UIKit
import WebKit
import CoreLocation
import AVFoundation

final class NavigatorViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
    private var webView: WKWebView!
    let routePreview = RoutePreviewView()
    private var previewHeight: NSLayoutConstraint!
    private var previewVisible = false
    private let navigation = NativeNavigation()
    private var drive: DriveViewController?
    private lazy var bacheca: BachecaReader = {
        let reader = BachecaReader(host: self)
        reader.onResult = { [weak self] data in self?.deliver(event: "bacheca", data: data) }
        return reader
    }()
    private let places = PlaceSearch()
    private let updates = CodeUpdate(web: Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true), folder: CodeUpdate.standardFolder)
    private var lastLocation: CLLocation?
    private var gtfsDownload: URLSessionDataTask?
    private let gtfsURL = URL(string: "https://proxy.busone.app/biv/gtfs.zip")!

    override func viewDidLoad() {
        super.viewDidLoad()
        let configuration = WKWebViewConfiguration()
        updates.begin()
        configuration.setURLSchemeHandler(BundledSite(updates: updates), forURLScheme: "lineapilot")
        configuration.userContentController.add(self, name: "lineaPilot")
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.translatesAutoresizingMaskIntoConstraints = false
        // On iPhone portrait, LineaPilot is a long page: the map appears first,
        // followed by Academy/GTFS selectors. Disabling the WKWebView scroll
        // prevented users from reaching those controls in LiveContainer/SideStore.
        // Fullscreen navigation still locks page scrolling via body.navigating CSS.
        webView.scrollView.isScrollEnabled = true
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.04, green: 0.07, blue: 0.13, alpha: 1)
        view.backgroundColor = .systemBackground
        routePreview.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(routePreview)
        view.addSubview(webView)
        // The map of the route is the top of the "Linee" section (the page sends
        // previewLayout); in the other sections the page uses the whole screen.
        // The map lies over the top of the page (the page leaves the space free in "Linee",
        // ui.css): the page never changes size, so nothing jumps while the map appears.
        previewHeight = routePreview.heightAnchor.constraint(equalTo:view.safeAreaLayoutGuide.heightAnchor,multiplier:0.42)
        NSLayoutConstraint.activate([
            routePreview.topAnchor.constraint(equalTo:view.safeAreaLayoutGuide.topAnchor),
            routePreview.leadingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.leadingAnchor),
            routePreview.trailingAnchor.constraint(equalTo:view.safeAreaLayoutGuide.trailingAnchor),
            previewHeight,
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            // Down to the screen edge: the page pads its tab bar by the home indicator
            // (env(safe-area-inset-bottom)), so the bar reaches the bottom like an iOS tab bar.
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor)
        ])
        routePreview.isHidden = true
        routePreview.alpha = 0
        view.bringSubviewToFront(routePreview)
        view.backgroundColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red:0.04,green:0.06,blue:0.09,alpha:1) : UIColor(red:0.953,green:0.957,blue:0.965,alpha:1) }
        navigation.onLocation = { [weak self] fix in self?.deliverLocation(fix) }
        navigation.onArrived = { [weak self] in self?.deliverArrival() }
        navigation.onSplit = { [weak self] in self?.deliverSplit() }
        navigation.onStatus = { [weak self] message in self?.deliverStatus(message); self?.drive?.message(message) }
        navigation.onNextEvent = { [weak self] text in self?.drive?.nextEventText(text) }
        navigation.onProgress = { [weak self] along, deviation, stop, reliable in
            self?.drive?.update(along: along, deviation: deviation, stop: stop, reliable: reliable)
        }
        webView.navigationDelegate = self
        loadPage()
        if #available(iOS 17.0, *) {
            NotificationCenter.default.addObserver(self, selector: #selector(refreshVoiceCatalog), name: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(didBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    // MARK: - Page reloaded during a trip
    // iOS can close the web page to free memory: it was left blank and the shift did not go on.
    // The guide (GPS, voice, drive screen) goes on here; the page is loaded again, finds its
    // trip ("resume") and only then receives what happened meanwhile.
    private var pageReady = true
    private var resumeRun: [String: Any]?

    private func loadPage() {
        webView.load(URLRequest(url: URL(string: "lineapilot://app/index.html")!))
        watchStart()
    }

    // MARK: - Updates of the page without a new installation (CodeUpdate)
    private var startTimer: Timer?
    private var lastCodeCheck = Date.distantPast
    /// A new version that does not say it has started within 25 s on screen is taken away.
    private func watchStart() {
        startTimer?.invalidate(); startTimer = nil
        guard updates.waiting else { return }
        var seconds = 0
        startTimer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] timer in
            guard let self, self.updates.waiting else { timer.invalidate(); return }
            guard UIApplication.shared.applicationState == .active else { return }
            seconds += 1
            if seconds >= 25 { timer.invalidate(); self.updates.failed(); self.loadPage() }
        }
    }
    /// At the opening and at every return to the app, at most every 10 minutes, never during a trip.
    private func checkCode(force: Bool = false) {
        guard drive == nil, force || Date().timeIntervalSince(lastCodeCheck) > 600 else { return }
        lastCodeCheck = Date()
        Task { @MainActor [weak self] in
            guard let self else { return }
            let ready = await self.updates.check { [weak self] in self?.drive != nil }
            self.tellCode(checked: force || ready)
        }
    }
    /// The page knows which version is in use and decides when to take the one that is ready.
    private func tellCode(updated: Bool = false, checked: Bool = false) {
        deliver(event: "code", data: ["version": updates.state.current, "next": updates.state.next, "installed": updates.bundled?.version ?? 0,
                                      "enabled": updates.enabled, "updated": updated, "checked": checked])
    }
    private func changeCode(_ change: () -> Void) {
        guard drive == nil, !bacheca.showing else { return }
        bacheca.cancel(); change(); loadPage()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        NSLog("LineaPilot: web page closed by iOS, loading it again")
        pageReady = false
        loadPage()
    }

    private func pageLoaded() {
        guard drive != nil, let resumeRun else { pageResumed(); return }
        deliver(event: "resume", data: ["run": resumeRun])
    }

    private func pageResumed() {
        pageReady = true
        flushPending()
    }

    /// Terminus or change of trip that happened with the phone locked or the page closed.
    private func flushPending() {
        guard pageReady, UIApplication.shared.applicationState == .active else { return }
        if pendingSplit { pendingSplit = false; deliver(event: "split", data: [:]) }
        if pendingArrival { pendingArrival = false; deliver(event: "arrived", data: [:]) }
    }

    private func setPreviewVisible(_ visible: Bool) {
        guard visible != previewVisible else { return }
        previewVisible = visible
        if visible { routePreview.isHidden = false; routePreview.refit() }
        UIView.animate(withDuration:0.16, delay:0, options:[.beginFromCurrentState,.curveEaseOut], animations:{
            self.routePreview.alpha = visible ? 1 : 0
        }) { _ in
            if !self.previewVisible { self.routePreview.isHidden = true }
        }
    }

    @objc private func refreshVoiceCatalog() {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.deliver(event: "voices", data: ["voices": self.navigation.italianVoices()])
        }
    }

    @objc private func didBecomeActive() {
        refreshVoiceCatalog()
        checkCode()
        if let lastLocation { deliverLocation(lastLocation) }
        // Terminus reached while the phone was locked: the shift sheet opens now.
        flushPending()
        // Recheck published IPA updates after a return from the background.
        // The JS side throttles network requests to once per 10 minutes.
        webView.evaluateJavaScript("window.lineaPilotCheckUpdatesOnResume && window.lineaPilotCheckUpdatesOnResume()", completionHandler: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "lineaPilot", let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }
        switch type {
        case "previewLayout":
            setPreviewVisible(body["visible"] as? Bool ?? false)
        case "previewRoute":
            routePreview.show(body["route"] as? [String:Any])
            deliver(event:"previewReady",data:[:])
        case "start":
            guard let raw = body["route"] as? [String: Any],
                  let data = try? JSONSerialization.data(withJSONObject: raw),
                  let route = try? JSONDecoder().decode(NativeRoute.self, from: data),
                  GPXTracker(points: route.points) != nil,
                  route.offsets.count == route.stops.count else {
                // The page already believes it is driving: tell it that the guide did not start.
                deliver(event: "error", data: ["message": "Percorso nativo non valido"])
                return
            }
            navigation.configureVoice(identifier: body["voiceId"] as? String, rate: body["rate"] as? Double)
            let voice = body["voice"] as? Bool ?? true
            let turnVoice = body["turnVoice"] as? Bool ?? true
            webView.endEditing(true)
            let simulated = body["demo"] as? Bool ?? false
            // Shift simulation pace: 1x, 2x, 5x or 10x.
            let simulationSpeed = min(10, max(1, body["demoSpeed"] as? Double ?? 1))
            let simulationStart = max(0, body["demoStartM"] as? Double ?? 0)
            navigation.detectTerminus = body["shiftTerminus"] as? Bool ?? false
            navigation.splitAtM = body["shiftSplitM"] as? Double
            navigation.splitIsTerminus = body["shiftSplitPause"] as? Bool ?? false
            navigation.pins = StopPins(Set((body["pins"] as? [NSNumber] ?? []).map(\.intValue).filter { route.stops.indices.contains($0) }))
            pendingArrival = false; pendingSplit = false
            resumeRun = body["resume"] as? [String: Any]
            let screen = DriveViewController(route: route, voiceEnabled: voice, simulated:simulated)
            screen.onEnd = { [weak self] in
                self?.navigation.stop(); self?.drive = nil; self?.resumeRun = nil
                UIApplication.shared.isIdleTimerDisabled = false
                self?.webView.evaluateJavaScript("stopNavigation()", completionHandler: nil)
            }
            screen.onVoiceToggle = { [weak self] enabled in self?.navigation.voiceEnabled = enabled }
            screen.pins = navigation.pins
            navigation.onPins = { [weak screen] in screen?.showPins() }
            // "Dove va?": the web layer computes the answer, the drive screen draws it.
            screen.onWhere = { [weak self, weak screen] seq, act, query in
                guard let self, let screen else { return }
                self.deliver(event: "doveVa", data: ["seq": seq, "act": act, "q": query, "along": screen.alongNow, "stop": screen.stopNow,
                                                     "delay": screen.delayNow, "pins": Array(self.navigation.pins.on)])
            }
            screen.onAction = { [weak self, weak screen] id in
                guard let self, let screen else { return }
                self.deliver(event: "driveAction", data: ["id": id, "along": screen.alongNow, "stop": screen.stopNow, "delay": screen.delayNow])
            }
            screen.onRepeat = { [weak self] in self?.navigation.repeatInstruction() }
            // Detour ↔ normal GPX: the web layer picks the other GPX and starts it again.
            let alternative = body["alternative"] as? [String: Any]
            screen.alternativeTitle = alternative?["button"] as? String
            screen.routeInfo = body["routeInfo"] as? String
            screen.onSwitchRoute = { [weak self] in self?.requestRouteSwitch() }
            navigation.alternativePromptAt = alternative?["promptAt"] as? Double
            navigation.alternativeVoice = alternative?["voice"] as? String
            navigation.onAlternativePrompt = { [weak screen] in
                guard let screen, let alternative else { return }
                screen.askAlternative(title: alternative["title"] as? String ?? "Deviazione",
                                      question: alternative["question"] as? String ?? "",
                                      stay: alternative["stay"] as? String ?? "Resta",
                                      change: alternative["change"] as? String ?? "Cambia")
            }
            // Two detours on one trip: one question each; the answer says which one changes.
            let prompts = (alternative?["prompts"] as? [[String: Any]] ?? []).filter { ($0["promptAt"] as? Double) != nil }
            navigation.alternativePrompts = prompts.map { (at: $0["promptAt"] as? Double ?? 0, voice: $0["voice"] as? String,
                                                           before: $0["before"] as? Double ?? 700, after: $0["after"] as? Double ?? 60,
                                                           label: $0["label"] as? String) }
            navigation.onAlternativePromptAt = { [weak self, weak screen] i in
                guard let self, let screen, i < prompts.count else { return }
                let p = prompts[i]
                // "post": the message for the web layer (else the detour switch of "part")
                let act = { if let post = p["post"] as? [String: Any] { self.post(post) } else { self.requestRouteSwitch(part: p["part"]) } }
                if p["ask"] as? Bool == false { if p["post"] != nil { act() }; return }   // spoken only
                screen.askAlternative(title: p["title"] as? String ?? "Deviazione",
                                      question: p["question"] as? String ?? "",
                                      stay: p["stay"] as? String ?? "Resta",
                                      change: p["change"] as? String ?? "Cambia",
                                      onChange: act)
            }
            bacheca.cancel()
            drive = screen
            UIApplication.shared.isIdleTimerDisabled = true
            presentDrive(screen) { [weak self] in
                self?.navigation.start(route: route, voiceEnabled: voice, turnsEnabled: turnVoice, simulated:simulated, simulationSpeed: simulationSpeed, simulationStart: simulationStart)
            }
        case "doveVa":
            if let seq = (body["seq"] as? NSNumber)?.intValue, let view = body["view"] as? [String: Any] { drive?.whereAnswer(seq, view) }
        case "placeSearch":
            places.search(body) { [weak self] data in self?.deliver(event: "placeSearch", data: data) }
        case "bacheca":
            switch body["act"] as? String {
            case "logout": bacheca.logout()
            case let act?:
                // Never during a trip: the page would take the screen or the network from the guide.
                guard drive == nil, let text = body["url"] as? String, let url = URL(string: text), let script = body["script"] as? String else {
                    deliver(event: "bacheca", data: ["error": true]); return
                }
                if act == "login" { bacheca.login(url: url, script: script) } else if act == "check" { bacheca.check(url: url, script: script) }
            default: break
            }
        case "webReady":
            pageLoaded()
        case "screen":
            ScreenSpec.current = ScreenSpec(body["screen"] as? [String: Any])
        case "driveBanner":
            drive?.banner(body) { [weak self] message in self?.post(message) }
        case "code":
            switch body["act"] as? String {
            case "started": tellCode(updated: updates.started()); checkCode()
            case "check": checkCode(force: true)
            case "apply": if updates.state.next != 0 { changeCode { updates.begin() } }
            case "reset": changeCode { updates.reset() }
            default: break
            }
        case "webResumed":
            pageResumed()
        case "stop":
            resumeRun = nil
            navigation.stop()
            // with a sheet open (stops, "Dove va?") the drive screen closes too, not just the sheet
            if let shown = drive { (shown.presentingViewController ?? shown).dismiss(animated: true) }
            drive = nil
            UIApplication.shared.isIdleTimerDisabled = false
        case "keepAwake":
            // The shift sheet (terminus, next trip) keeps the screen on until the driver chooses.
            UIApplication.shared.isIdleTimerDisabled = (body["on"] as? Bool ?? false) || drive != nil
        case "settings":
            navigation.voiceEnabled = body["voice"] as? Bool ?? navigation.voiceEnabled
            navigation.turnsEnabled = body["turnVoice"] as? Bool ?? navigation.turnsEnabled
            navigation.configureVoice(identifier: body["voiceId"] as? String, rate: body["rate"] as? Double)
        case "downloadGTFS":
            guard let id = body["id"] as? String, id.hasPrefix("gtfs-"),
                  id.count < 96, id.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }) else { return }
            downloadGTFS(requestId: id, refresh: body["refresh"] as? Bool ?? false, from: (body["url"] as? String).flatMap(URL.init(string:)))
        case "listVoices":
            deliver(event: "voices", data: ["voices": navigation.italianVoices()])
        case "openUpdate":
            if let value = body["url"] as? String,
               let url = URL(string: value), url.scheme == "https",
               url.host == "github.com",
               url.path.hasPrefix("/aumentandolenoie/busnav/releases/download/") {
                UIApplication.shared.open(url)
            }
        case "checkUpdates":
            fetchReleases()
        case "testVoice":
            navigation.testVoice()
        default:
            break
        }
    }

    /// Presents the drive screen as soon as UIKit can: while the previous drive
    /// screen is still closing, the keyboard is going away or a menu is shown,
    /// `present` is refused and nothing would appear (seen when a shift starts
    /// right after typing its number, and when the next trip starts at once).
    private func presentDrive(_ screen: DriveViewController, attempt: Int = 0, then start: @escaping () -> Void) {
        guard drive === screen else { return } // stopped meanwhile
        if let shown = presentedViewController, shown !== screen {
            if !shown.isBeingDismissed && !shown.isBeingPresented && attempt == 0 { (shown.presentingViewController ?? shown).dismiss(animated: false) }
        }
        let busy = presentedViewController != nil || transitionCoordinator != nil
        if busy {
            guard attempt < 40 else {
                deliverStatus("Schermata di guida non disponibile: premi di nuovo Avvia")
                return
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                self?.presentDrive(screen, attempt: attempt + 1, then: start)
            }
            return
        }
        present(screen, animated: true, completion: start)
    }

    // A native download avoids CORS / blob XHR restrictions on custom schemes.
    // WebKit receives small, ordered chunks; it never needs to perform a ZIP request.
    private var cachedGTFSURL: URL? {
        guard let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
        return folder.appendingPathComponent("lineapilot-busitalia-gtfs.zip")
    }

    private func downloadGTFS(requestId: String, refresh: Bool, from address: URL?) {
        gtfsDownload?.cancel()
        // Native cache is essential when the WKWebView's IndexedDB storage is
        // unavailable (notably inside some app containers).
        if !refresh, let url = cachedGTFSURL,
           let cached = try? Data(contentsOf: url),
           cached.count >= 1000, cached.starts(with: [0x50, 0x4b]) {
            sendGTFSChunks(cached, requestId: requestId, offset: 0)
            return
        }
        var request = URLRequest(url: address?.scheme == "https" ? address! : gtfsURL)
        request.setValue("LineaPilot; https://github.com/aumentandolenoie/busnav", forHTTPHeaderField: "X-BusOne-Client")
        request.setValue("personal", forHTTPHeaderField: "X-BusOne-Use")
        request.timeoutInterval = 60
        request.cachePolicy = .reloadIgnoringLocalCacheData
        gtfsDownload = URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if let error {
                    self.deliverGTFS(requestId, "error", "Rete: \(error.localizedDescription)")
                    return
                }
                guard let response = response as? HTTPURLResponse else {
                    self.deliverGTFS(requestId, "error", "Risposta HTTP mancante")
                    return
                }
                guard (200..<300).contains(response.statusCode) else {
                    self.deliverGTFS(requestId, "error", "Server GTFS: HTTP \(response.statusCode)")
                    return
                }
                guard let data, data.count >= 1000, data.count <= 100 * 1024 * 1024 else {
                    self.deliverGTFS(requestId, "error", "File GTFS vuoto o superiore a 100 MB")
                    return
                }
                guard data.starts(with: [0x50, 0x4b]) else {
                    self.deliverGTFS(requestId, "error", "Il server ha risposto, ma non con uno ZIP")
                    return
                }
                if let destination = self.cachedGTFSURL {
                    do { try data.write(to: destination, options: .atomic) }
                    catch { NSLog("LineaPilot GTFS cache unavailable: %@", error.localizedDescription) }
                }
                self.sendGTFSChunks(data, requestId: requestId, offset: 0)
            }
        }
        gtfsDownload?.resume()
    }

    private func sendGTFSChunks(_ data: Data, requestId: String, offset: Int) {
        let chunkSize = 48 * 1024
        guard offset < data.count else {
            deliverGTFS(requestId, "done", "")
            return
        }
        let end = min(offset + chunkSize, data.count)
        let base64 = data.subdata(in: offset..<end).base64EncodedString()
        deliverGTFS(requestId, "chunk", base64) { [weak self] error in
            guard let self else { return }
            if let error {
                NSLog("LineaPilot GTFS JavaScript transfer failed: %@", error.localizedDescription)
                self.deliverGTFS(requestId, "error", "Trasferimento alla schermata iOS interrotto")
            } else {
                self.sendGTFSChunks(data, requestId: requestId, offset: end)
            }
        }
    }

    private func deliverGTFS(_ id: String, _ kind: String, _ value: String,
                             completion: ((Error?) -> Void)? = nil) {
        // id and kind are validated or hard-coded; value is base64 or an escaped
        // error string. JSON encoding avoids quoting/injection issues.
        let args = [id, kind, value]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: args),
              let json = String(data: jsonData, encoding: .utf8) else { return }
        webView.evaluateJavaScript("""
            if (window.lineaPilotGTFSReceive) {
              window.lineaPilotGTFSReceive.apply(window, \(json));
            }
            """) { _, error in completion?(error) }
    }

    private func fetchReleases() {
        guard let url = URL(string: "https://api.github.com/repos/aumentandolenoie/busnav/releases?per_page=40") else { return }
        var request = URLRequest(url: url)
        request.timeoutInterval = 20
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.deliver(event: "updateError", data: ["message": error.localizedDescription])
                    return
                }
                guard let response = response as? HTTPURLResponse, response.statusCode == 200,
                      let data, let json = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                    self.deliver(event: "updateError", data: ["message": "Risposta GitHub non valida"])
                    return
                }
                self.deliver(event: "releases", data: ["releases": json])
            }
        }.resume()
    }

    /// A plan event's message for the web layer, with the last position.
    private func post(_ message: [String: Any]) {
        guard let type = message["type"] as? String else { return }
        var data = message
        if let c = lastLocation?.coordinate { data["lat"] = c.latitude; data["lng"] = c.longitude }
        deliver(event: type, data: data)
    }

    private func requestRouteSwitch(part: Any? = nil) {
        var data: [String: Any] = [:]
        data["pins"] = Array(navigation.pins.on)
        if let part, !(part is NSNull) { data["part"] = part }
        if let c = lastLocation?.coordinate { data["lat"] = c.latitude; data["lng"] = c.longitude }
        deliver(event: "switchRoute", data: data)
    }

    private func deliverLocation(_ location: CLLocation) {
        lastLocation = location
        drive?.location(location)
        guard UIApplication.shared.applicationState == .active else { return }
        let payload: [String: Any] = [
            "lat": location.coordinate.latitude,
            "lng": location.coordinate.longitude,
            "accuracy": location.horizontalAccuracy,
            "speed": location.speed,
            "heading": location.course
        ]
        deliver(event: "location", data: payload)
    }

    private var pendingArrival = false
    private var pendingSplit = false
    /// Next trip of the same journey: the web layer moves the shift on (later if in background).
    private func deliverSplit() {
        guard pageReady, UIApplication.shared.applicationState == .active else { pendingSplit = true; return }
        deliver(event: "split", data: [:])
    }
    private func deliverArrival() {
        UIApplication.shared.isIdleTimerDisabled = true
        guard pageReady, UIApplication.shared.applicationState == .active else { pendingArrival = true; return }
        deliver(event: "arrived", data: [:])
    }

    private func deliverStatus(_ message: String) {
        guard UIApplication.shared.applicationState == .active else { return }
        deliver(event: "status", data: ["message": message])
    }

    private func deliver(event: String, data: [String: Any]) {
        guard let blob = try? JSONSerialization.data(withJSONObject: data),
              let json = String(data: blob, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.lineaPilotNativeReceive && window.lineaPilotNativeReceive('\(event)', \(json))") { _, error in
            if let error { NSLog("LineaPilot bridge: %@", error.localizedDescription) }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }
}

