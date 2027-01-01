import WebKit
import XCTest
@testable import LineaPilot

/// The same story as CodeUpdateTest.java: tests/fixtures/code-update-cases.json.
final class CodeUpdateTests: XCTestCase {
    private let temp = FileManager.default.temporaryDirectory.appendingPathComponent("codice-" + UUID().uuidString)
    override func tearDown() { try? FileManager.default.removeItem(at: temp) }

    @MainActor func testStory() async throws {
        let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../tests/fixtures/code-update-cases.json").standardized
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture)) as? [String: Any])
        let web = temp.appendingPathComponent("web"), folder = temp.appendingPathComponent("stato")
        try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: XCTUnwrap(cases["bundle"])).write(to: web.appendingPathComponent("code-bundle.json"))
        try XCTUnwrap(cases["key"] as? String).write(to: web.appendingPathComponent("update-key.txt"), atomically: true, encoding: .utf8)
        var served: [String: Any]?
        func open() -> CodeUpdate {
            CodeUpdate(web: web, folder: folder) { url in
                XCTAssertTrue(url.absoluteString.hasPrefix(CodeUpdate.source + "beta/"))
                guard let served else { throw URLError(.fileDoesNotExist) }
                let name = url.lastPathComponent
                let text = name == "update.json" ? served["update"] as? String : (served["files"] as? [String: String])?[name]
                guard let text else { throw URLError(.fileDoesNotExist) }
                return Data(text.utf8)
            }
        }
        var u = open()
        for (i, s) in try XCTUnwrap(cases["steps"] as? [[String: Any]]).enumerated() {
            let at = "passo \(i) \(s)"
            if let name = s["serve"] as? String { served = (cases["served"] as? [String: [String: Any]])?[name] }
            switch s["do"] as? String {
            case "begin": u.begin()
            case "started": XCTAssertTrue(u.started(), at); XCTAssertFalse(u.started(), at)
            case "failed": u.failed()
            case "reset": u.reset()
            case "reopen": u = open(); u.begin()
            case "check":
                let busy = s["busy"] as? Bool ?? false
                let ready = await u.check { busy }
                XCTAssertEqual(ready, s["ready"] as? Bool, at)
            case "damage":
                try Data("rovinato".utf8).write(to: XCTUnwrap(u.file("app.js"))); u = open(); u.begin()
            default: XCTFail(at)
            }
            let then = try XCTUnwrap(s["then"] as? [String: Any])
            XCTAssertEqual([u.state.current, u.state.good, u.state.next], [then["current"], then["good"], then["next"]].map { $0 as? Int ?? -1 }, at)
            if let files = then["files"] as? [String: Any] {
                for name in ["app.js", "style.css", "nuovo/pezzo.js"] {
                    let text = try u.file(name).map { try String(contentsOf: $0, encoding: .utf8) } ?? ""
                    XCTAssertEqual(text, files[name] as? String ?? "", at + " " + name)
                }
            }
        }
    }

    @MainActor func testWithoutKeyNothingIsDownloaded() async throws {
        try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
        try Data(#"{"channel":"beta","version":1,"files":{}}"#.utf8).write(to: temp.appendingPathComponent("code-bundle.json"))
        try Data("\n".utf8).write(to: temp.appendingPathComponent("update-key.txt"))
        let u = CodeUpdate(web: temp, folder: temp.appendingPathComponent("s")) { _ in XCTFail("nessuna richiesta"); return Data() }
        XCTAssertFalse(u.enabled); u.begin()
        let ready = await u.check { false }
        XCTAssertFalse(ready); XCTAssertNil(u.file("app.js"))
    }

    private func fixture(_ name: String) -> URL { URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../tests/fixtures/" + name).standardized }

    /// The page of the app is served with the updated files, the others stay those of the installed app.
    @MainActor func testUpdatedFilesAreServedToThePage() async throws {
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture("code-update-cases.json"))) as? [String: Any])
        try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: XCTUnwrap(cases["bundle"])).write(to: temp.appendingPathComponent("code-bundle.json"))
        try XCTUnwrap(cases["key"] as? String).write(to: temp.appendingPathComponent("update-key.txt"), atomically: true, encoding: .utf8)
        let v = try XCTUnwrap((cases["served"] as? [String: [String: Any]])?["v200"])
        let u = CodeUpdate(web: temp, folder: temp.appendingPathComponent("s")) { url in
            Data(((url.lastPathComponent == "update.json" ? v["update"] as? String : (v["files"] as? [String: String])?[url.lastPathComponent]) ?? "").utf8)
        }
        u.begin(); let ready = await u.check { false }; XCTAssertTrue(ready); u.begin()
        let configuration = WKWebViewConfiguration(); configuration.setURLSchemeHandler(BundledSite(updates: u), forURLScheme: "lineapilot")
        let web = WKWebView(frame: .zero, configuration: configuration)
        for (path, wanted) in [("app.js", "codice 200"), ("style.css", "font-family")] {
            web.load(URLRequest(url: try XCTUnwrap(URL(string: "lineapilot://app/" + path))))
            var text = ""
            for _ in 0..<50 where !text.contains(wanted) {
                try await Task.sleep(nanoseconds: 200_000_000)
                text = (try? await web.evaluateJavaScript("location.pathname.endsWith('\(path)')?document.documentElement.innerText:''")) as? String ?? ""
            }
            XCTAssertTrue(text.contains(wanted), path + ": " + text.prefix(80))
        }
    }

    /// The drive screen as described in config.js, then with a new button, other words and hidden parts.
    @MainActor func testDriveScreenIsTheOneDescribed() throws {
        defer { ScreenSpec.current = ScreenSpec(nil) }
        var raw = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: fixture("screen.json"))) as? [String: Any])
        let route = try JSONDecoder().decode(NativeRoute.self, from: Data(#"{"name":"Prova","points":[[45.40,11.87],[45.41,11.88],[45.42,11.89]],"stops":["Prima","Seconda"],"offsets":[0,1500],"turns":[]}"#.utf8))
        func open() -> DriveViewController {
            let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 844)), drive = DriveViewController(route: route, voiceEnabled: false)
            window.rootViewController = drive; window.makeKeyAndVisible(); window.layoutIfNeeded(); self.window = window
            return drive
        }
        func all(_ v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
        func titles(_ d: DriveViewController) -> [String] {
            all(d.view).compactMap { $0 as? UIButton }.filter { ["stopsButton", "repeatCue", "ticketButton", "whereButton"].contains($0.accessibilityIdentifier ?? "") || ($0.accessibilityIdentifier ?? "").hasPrefix("action.") }
                .sorted { $0.convert($0.bounds, to: d.view).minX < $1.convert($1.bounds, to: d.view).minX }.map { $0.configuration?.title ?? "" }
        }
        ScreenSpec.current = ScreenSpec(nil)
        let plain = titles(open())
        ScreenSpec.current = ScreenSpec(raw)
        XCTAssertEqual(titles(open()), plain); XCTAssertEqual(plain, ["Fermate", "Ripeti", "Biglietti", "Dove va?"])
        raw["buttons"] = [["id": "repeat", "text": "Ripeti", "main": true], ["id": "nuovo", "text": "Nuovo", "icon": ["ios": "star"]], ["id": "stops", "text": "Elenco"]]
        raw["hidden"] = ["status"]
        raw["texts"] = ["drive.end": "Fine", "drive.wait": ""]
        ScreenSpec.current = ScreenSpec(raw)
        let drive = open(); var tapped = ""; drive.onAction = { tapped = $0 }
        XCTAssertEqual(titles(drive), ["Ripeti", "Nuovo", "Elenco"])
        try XCTUnwrap(all(drive.view).compactMap { $0 as? UIButton }.first { $0.accessibilityIdentifier == "action.nuovo" }).sendActions(for: .touchUpInside)
        XCTAssertEqual(tapped, "nuovo")
        XCTAssertEqual(all(drive.view).compactMap { $0 as? UIButton }.first { $0.accessibilityIdentifier == "endNavigation" }?.configuration?.title, "Fine")
        XCTAssertTrue(all(drive.view).contains { ($0 as? UILabel)?.text == "Attesa GPS" })   // an empty text keeps the one of the app
        var posted = ""
        drive.banner(["title": "Avviso", "question": "Prova", "change": "Sì", "post": ["type": "x"]]) { posted = $0["type"] as? String ?? "" }
        let yes = try XCTUnwrap(all(drive.view).compactMap { $0 as? UIButton }.first { $0.title(for: .normal) == "Sì" }); yes.sendActions(for: .touchUpInside)
        XCTAssertEqual(posted, "x")
        raw["buttons"] = [["id": "stops", "text": "Solo uno"]]
        XCTAssertNil(ScreenSpec(raw).buttons)
    }
    private var window: UIWindow?
}
