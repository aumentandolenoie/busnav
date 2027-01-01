import XCTest
@testable import LineaPilot

/// Asks Apple Maps for real, as the app does. Needs the network: without an answer it is skipped.
final class PlaceSearchTests: XCTestCase {
    private func ask(_ q: String) throws -> [[String: Any]] {
        let done = expectation(description: q); var out: [String: Any] = [:]
        let search = PlaceSearch()
        search.search(["id": 1, "q": q, "box": [45.25, 11.66, 45.52, 11.99].map { NSNumber(value: $0) }]) { out = $0; done.fulfill() }
        wait(for: [done], timeout: 30)
        guard let list = out["results"] as? [[String: Any]] else { throw XCTSkip("Apple Maps does not answer here") }
        for r in list { print("PLACE|\(q)|\(r["name"] ?? "")|\(r["street"] ?? "")|\(r["town"] ?? "")|\(r["lat"] ?? "")|\(r["lon"] ?? "")") }
        return list
    }

    func testHotelMissingFromOpenStreetMap() throws {
        for q in ["hotel milano", "hotel milano abano", "hotel bristol buja", "ariston molino", "policlinico abano", "via armistizio 120"] { _ = try ask(q) }
        XCTAssertTrue(try ask("hotel terme milano abano").contains { ($0["town"] as? String ?? "").contains("Abano") })
    }
}
