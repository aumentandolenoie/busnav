import Foundation
import MapKit

/// "Dove va?": places by name from Apple Maps, for what the list of the app does not have.
/// One question, one answer, used at once and never stored.
final class PlaceSearch {
    private var running: [MKLocalSearch] = []

    func search(_ body: [String: Any], done: @escaping ([String: Any]) -> Void) {
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        // Apple gives one place when a name is known in the city of the map: "hotel milano" is the
        // one of Padova. So the page also asks for the towns further along the route.
        let asks = (body["asks"] as? [[String: Any]] ?? []).prefix(5)
        running.forEach { $0.cancel() }; running = []
        guard !asks.isEmpty else { done(["id": id, "error": true]); return }
        var lists = [[[String: Any]]](repeating: [], count: asks.count), answered = 0, left = asks.count
        for (n, one) in asks.enumerated() {
            ask(one) { list in   // always on the main queue
                if let list { lists[n] = list; answered += 1 }
                left -= 1
                if left == 0 { done(answered == 0 ? ["id": id, "error": true] : ["id": id, "source": "apple", "results": Array(lists.joined())]) }
            }
        }
    }

    private func ask(_ one: [String: Any], done: @escaping ([[String: Any]]?) -> Void) {
        guard let text = one["q"] as? String, !text.isEmpty, let box = one["box"] as? [NSNumber], box.count == 4 else { done(nil); return }
        let b = box.map { $0.doubleValue }   // south, west, north, east
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = String(text.prefix(120))
        request.resultTypes = [.pointOfInterest, .address]
        request.region = MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: (b[0] + b[2]) / 2, longitude: (b[1] + b[3]) / 2),
                                            span: MKCoordinateSpan(latitudeDelta: max(0.02, b[2] - b[0]), longitudeDelta: max(0.02, b[3] - b[1])))
        let search = MKLocalSearch(request: request); running.append(search)
        search.start { response, error in
            // Nothing found comes as an error too: it is an empty answer, not a failure.
            if let error = error as? MKError, error.code == .placemarkNotFound { done([]); return }
            guard let response else { done(nil); return }
            done(response.mapItems.prefix(20).map { item -> [String: Any] in
                let p = item.placemark
                return ["name": item.name ?? "", "street": [p.thoroughfare, p.subThoroughfare].compactMap { $0 }.joined(separator: " "),
                        "town": p.locality ?? "", "kind": Self.kind(item.pointOfInterestCategory), "lat": p.coordinate.latitude, "lon": p.coordinate.longitude]
            })
        }
    }

    /// Apple calls the hotel only "Milano": what it is must be said.
    private static func kind(_ c: MKPointOfInterestCategory?) -> String {
        switch c {
        case .hotel?: return "Hotel"
        case .restaurant?: return "Ristorante"
        case .cafe?: return "Bar"
        case .hospital?: return "Ospedale"
        case .pharmacy?: return "Farmacia"
        case .school?, .university?: return "Scuola"
        case .museum?: return "Museo"
        case .store?: return "Negozio"
        default: return ""
        }
    }
}
