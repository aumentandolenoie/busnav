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
}
