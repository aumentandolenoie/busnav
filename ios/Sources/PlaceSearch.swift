import Foundation
import MapKit

/// "Dove va?": places by name from Apple Maps, for what the list of the app does not have.
/// One question, one answer, used at once and never stored.
final class PlaceSearch {
    private var running: MKLocalSearch?

    func search(_ body: [String: Any], done: @escaping ([String: Any]) -> Void) {
        let id = (body["id"] as? NSNumber)?.intValue ?? 0
        guard let text = body["q"] as? String, !text.isEmpty, let box = body["box"] as? [NSNumber], box.count == 4 else { done(["id": id, "error": true]); return }
        let b = box.map { $0.doubleValue }   // south, west, north, east
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = String(text.prefix(120))
        request.resultTypes = [.pointOfInterest, .address]
        request.region = MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: (b[0] + b[2]) / 2, longitude: (b[1] + b[3]) / 2),
                                            span: MKCoordinateSpan(latitudeDelta: max(0.02, b[2] - b[0]), longitudeDelta: max(0.02, b[3] - b[1])))
        running?.cancel()
        let search = MKLocalSearch(request: request); running = search
        search.start { [weak self] response, error in
            if self?.running === search { self?.running = nil }
            // Nothing found comes as an error too: it is an empty answer, not a failure.
            if let error = error as? MKError, error.code == .placemarkNotFound { done(["id": id, "source": "apple", "results": [[String: Any]]()]); return }
            guard let response else { done(["id": id, "error": true]); return }
            let list = response.mapItems.prefix(20).map { item -> [String: Any] in
                let p = item.placemark
                return ["name": item.name ?? "", "street": [p.thoroughfare, p.subThoroughfare].compactMap { $0 }.joined(separator: " "),
                        "town": p.locality ?? "", "lat": p.coordinate.latitude, "lon": p.coordinate.longitude]
            }
            done(["id": id, "source": "apple", "results": Array(list)])
        }
    }
}
