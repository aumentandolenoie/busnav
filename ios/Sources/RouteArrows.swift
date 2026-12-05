import Foundation

/// White direction arrows computed by route-arrows.js where the GPX runs twice over the same
/// road and then splits. Each arrow: [lat, lng, bearing°, metres along, metres of its fork, kind]
/// with kind 0 = preview, 1 = driving. Same selection rule as RouteArrows.visible in JS.
enum RouteArrows {
    static let after = 80.0
    static func parse(_ raw: Any?) -> [[Double]] {
        guard let rows = raw as? [[Any]] else { return [] }
        return rows.compactMap { row in
            let v = row.compactMap { ($0 as? NSNumber)?.doubleValue ?? ($0 as? Double) }
            return valid(v) ? v : nil
        }
    }
    static func valid(_ a: [Double]) -> Bool {
        a.count == 6 && a.allSatisfy(\.isFinite) && abs(a[0]) <= 90 && abs(a[1]) <= 180
    }
    /// Arrows to draw: the preview ones (along nil) or, while driving, those around the
    /// fork just ahead, only in front of the vehicle (the driven part stays faint and bare).
    static func visible(_ list: [[Double]], along: Double?) -> [[Double]] {
        let all = list.filter(valid)
        guard let along, along.isFinite else { return all.filter { $0[5] == 0 } }
        return all.filter { $0[5] == 1 && $0[3] > along + 8 && along > $0[4] - 250 && along < $0[4] + after }
    }
}
