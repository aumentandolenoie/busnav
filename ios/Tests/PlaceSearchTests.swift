import XCTest
@testable import LineaPilot

/// Asks Apple Maps for real, as the app does. Needs the network: without an answer it is skipped.
final class PlaceSearchTests: XCTestCase {
    private let route = [45.25, 11.66, 45.52, 11.99], abano = [45.33, 11.75, 45.38, 11.82]
    private func ask(_ label: String, _ asks: [(String, [Double])]) throws -> [[String: Any]] {
        let done = expectation(description: label); var out: [String: Any] = [:]
        let search = PlaceSearch()
        search.search(["id": 1, "asks": asks.map { ["q": $0.0, "box": $0.1.map { NSNumber(value: $0) }] as [String: Any] }]) { out = $0; done.fulfill() }
        wait(for: [done], timeout: 30)
        guard let list = out["results"] as? [[String: Any]] else { throw XCTSkip("Apple Maps does not answer here") }
        for r in list { print("PLACE|\(label)|\(r["kind"] ?? "")|\(r["name"] ?? "")|\(r["street"] ?? "")|\(r["town"] ?? "")|\(r["lat"] ?? "")|\(r["lon"] ?? "")") }
        return list
    }

    func testHotelMissingFromOpenStreetMap() throws {
        for q in ["hotel milano", "milano", "hotel venezia", "farmacia", "pizzeria da gino"] {
            _ = try ask(q + " / riquadro", [(q, abano)])
            _ = try ask(q + " / paese", [(q + " Abano Terme", abano)])
            _ = try ask(q + " / paese lontano", [(q + " Teolo", route)])
        }
        let list = try ask("hotel milano / insieme", [("hotel milano", route), ("hotel milano Abano Terme", abano)])
        XCTAssertTrue(list.contains { ($0["town"] as? String ?? "").contains("Abano") })
    }
}
