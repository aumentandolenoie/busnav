import CryptoKit
import Foundation

/// Updates of the shared part of the app (pages, code, style) without a new installation. Same
/// rules as CodeUpdate.java, tried on the same cases (tests/fixtures/code-update-cases.json).
///
/// `update.json` of this build's channel holds the list of files and its signature (ECDSA P-256):
/// only the key inside the installed app (update-key.txt) is accepted. Files that changed are
/// checked one by one (SHA-256) and used all together from the next loading of the page. A version
/// whose page does not say it has started is discarded and the one before comes back. Nothing is
/// downloaded or replaced during a trip. The guide (GPS, voice) is not part of it.
final class CodeUpdate {
    /// Messages between page and app known by this build (BRIDGE in scripts/app_files.py).
    static let bridge = 1
    static let source = "https://raw.githubusercontent.com/aumentandolenoie/busnav/aggiornamenti/"

    struct File: Codable { let sha256: String; let size: Int }
    struct Manifest: Codable { let app: String; let format: Int; let channel: String; let version: Int; let bridge: Int; let files: [String: File] }
    struct Bundled: Decodable { let channel: String; let version: Int; let files: [String: String] }
    struct State: Codable, Equatable {
        /// In use (0 = the files of the installed app), last one that started well, ready for the next loading.
        var current = 0, good = 0, next = 0
        /// Loadings of `current` without an answer; versions never to be used again.
        var starts = 0
        var bad: [Int] = []
    }
    private struct Envelope: Decodable { let manifest: String; let signature: String }
    enum Failure: Error { case refused(String) }

    private(set) var state = State()
    private(set) var bundled: Bundled?
    private var files: [String: URL] = [:]
    private let web: URL, folder: URL, key: P256.Signing.PublicKey?
    private let fetch: (URL) async throws -> Data
    private var checking = false
    /// Version being downloaded: its folder is not to be cleaned.
    private var preparing = 0

    init(web: URL, folder: URL, fetch: @escaping (URL) async throws -> Data = CodeUpdate.download) {
        self.web = web; self.folder = folder; self.fetch = fetch
        bundled = (try? Data(contentsOf: web.appendingPathComponent("code-bundle.json"))).flatMap { try? JSONDecoder().decode(Bundled.self, from: $0) }
        let text = (try? String(contentsOf: web.appendingPathComponent("update-key.txt"), encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        key = Data(base64Encoded: text).flatMap { $0.isEmpty ? nil : try? P256.Signing.PublicKey(derRepresentation: $0) }
        if let data = try? Data(contentsOf: folder.appendingPathComponent("state.json")), let saved = try? JSONDecoder().decode(State.self, from: data) { state = saved }
    }

    static var standardFolder: URL {
        (FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory)
            .appendingPathComponent("codice", isDirectory: true)
    }

    /// Without the key of this project, or its list of files, the app uses only its own files.
    var enabled: Bool { key != nil && bundled != nil }
    /// A version not confirmed yet: the page must say that it has started.
    var waiting: Bool { state.current != 0 && state.current != state.good }

    // MARK: - Which version to use

    /// Before every loading of the page that may change version (opening of the app, `codeApply`).
    func begin() {
        files = [:]
        guard enabled, let bundled else { state.current = 0; return }
        if state.next > bundled.version, !state.bad.contains(state.next) { state.current = state.next; state.starts = 0 }
        state.next = 0
        if state.current != 0, state.current != state.good, state.starts >= 2 { discard(state.current) }
        // The chosen one, else the last that worked, else the installed app.
        for version in [state.current, state.good, 0] {
            guard version != 0 else { state.current = 0; state.good = 0; state.starts = 0; break }
            guard version > bundled.version, !state.bad.contains(version), let found = open(version) else { continue }
            if version != state.current { state.starts = 0 }
            files = found; state.current = version
            if version != state.good { state.starts += 1 }
            break
        }
        save(); clean()
    }

    /// The page of the version in use works. True the first time it is said.
    @discardableResult func started() -> Bool {
        guard waiting else { return false }
        state.good = state.current; state.starts = 0
        save(); clean(); return true
    }

    /// The page did not start: never again that version, back to the one before.
    func failed() {
        guard state.current != 0 else { return }
        discard(state.current); begin()
    }

    /// "Torna alla versione installata": until something newer is published.
    func reset() {
        for v in [state.current, state.good, state.next] where v != 0 { discard(v) }
        state.current = 0; state.good = 0; state.next = 0; begin()
    }

    /// The updated copy of a file of the page, nil = the one of the installed app.
    func file(_ path: String) -> URL? { files[path] }

    private func discard(_ version: Int) {
        if !state.bad.contains(version) { state.bad = Array((state.bad + [version]).suffix(40)) }
        if state.good == version { state.good = 0 }
    }
    private func place(_ version: Int) -> URL { folder.appendingPathComponent(String(version), isDirectory: true) }
    private func save() {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(state) { try? data.write(to: folder.appendingPathComponent("state.json"), options: .atomic) }
    }
    /// Only the versions in use, good and ready stay on the phone.
    private func clean() {
        let keep = Set([state.current, state.good, state.next, preparing].map(String.init) + ["state.json"])
        for name in (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? [] where !keep.contains(name) {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }
    /// The files of a version kept on the phone, nil when anything is missing or changed.
    private func open(_ version: Int) -> [String: URL]? {
        let dir = place(version)
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("update.json")), let manifest = try? read(data), manifest.version == version else { return nil }
        var found: [String: URL] = [:]
        for (path, file) in manifest.files where bundled?.files[path] != file.sha256 {
            let url = dir.appendingPathComponent(file.sha256)
            guard let content = try? Data(contentsOf: url), Self.sha256(content) == file.sha256 else { return nil }
            found[path] = url
        }
        return found
    }

    // MARK: - New versions

    static func sha256(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }
    static func safe(_ path: String) -> Bool {
        path.count < 120 && !["build.js", "code-bundle.json", "update-key.txt", "sw.js"].contains(path) &&
            path.range(of: "^[a-z0-9][a-zA-Z0-9_-]*(/[a-zA-Z0-9][a-zA-Z0-9_-]*)*(\\.[a-z0-9-]+)+$", options: .regularExpression) != nil
    }

    /// The list inside update.json, when its signature is the one of this project and it is for this app.
    func read(_ data: Data) throws -> Manifest {
        guard let key, let bundled else { throw Failure.refused("chiave assente") }
        let envelope = try JSONDecoder().decode(Envelope.self, from: data)
        guard let content = Data(base64Encoded: envelope.manifest), let der = Data(base64Encoded: envelope.signature),
              let signature = try? P256.Signing.ECDSASignature(derRepresentation: der),
              key.isValidSignature(signature, for: content) else { throw Failure.refused("firma non valida") }
        let m = try JSONDecoder().decode(Manifest.self, from: content)
        guard m.app == "lineapilot", m.format == 1, m.channel == bundled.channel else { throw Failure.refused("di un’altra app") }
        guard m.files.count <= 200, m.files.allSatisfy({ Self.safe($0.key) && $0.value.size >= 0 && $0.value.size <= 8_000_000 &&
            $0.value.sha256.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil }) else { throw Failure.refused("elenco non valido") }
        return m
    }

    /// Worth downloading: newer than everything seen, not discarded, made for this installed app.
    func wanted(_ m: Manifest) -> Bool {
        m.version > max(bundled?.version ?? .max, state.current, state.next) && m.bridge <= Self.bridge && !state.bad.contains(m.version)
    }

    /// Looks for a newer version and prepares it; true when it is ready for the next loading.
    @MainActor func check(busy: @escaping @MainActor () -> Bool) async -> Bool {
        guard enabled, let channel = bundled?.channel, !checking, !busy() else { return false }
        checking = true; defer { checking = false; preparing = 0 }
        do {
            let base = Self.source + channel + "/"
            let envelope = try await fetch(URL(string: base + "update.json?t=\(Int(Date().timeIntervalSince1970))")!)
            let m = try read(envelope)
            guard wanted(m) else { return false }
            let dir = place(m.version), manager = FileManager.default
            preparing = m.version
            try? manager.removeItem(at: dir)
            try manager.createDirectory(at: dir, withIntermediateDirectories: true)
            for (path, file) in m.files where bundled?.files[path] != file.sha256 {
                // A trip starts: the rest at the next check.
                guard !busy() else { try? manager.removeItem(at: dir); return false }
                let target = dir.appendingPathComponent(file.sha256)
                if manager.fileExists(atPath: target.path) { continue }
                let kept = files[path].flatMap { try? Data(contentsOf: $0) }.flatMap { Self.sha256($0) == file.sha256 ? $0 : nil }
                let content: Data
                if let kept { content = kept } else { content = try await fetch(URL(string: base + "files/" + file.sha256)!) }
                guard content.count == file.size, Self.sha256(content) == file.sha256 else { throw Failure.refused("file diverso: " + path) }
                try content.write(to: target, options: .atomic)
            }
            try envelope.write(to: dir.appendingPathComponent("update.json"), options: .atomic)
            guard wanted(m) else { return false }
            state.next = m.version; save(); clean()
            return true
        } catch {
            NSLog("LineaPilot code update: %@", String(describing: error))
            return false
        }
    }

    static func download(_ url: URL) async throws -> Data {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.setValue("LineaPilot", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200, data.count <= 9_000_000 else { throw Failure.refused("risposta non valida") }
        return data
    }
}
