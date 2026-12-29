import Foundation

/// Bells on the stops ("avvisami a questa fermata"): same rule as StopPins.java and passeggeri.js.
/// First notice when the stop is the next one, within 1 km; second one at the stop.
final class StopPins {
    static let first = 1000.0, here = 55.0
    private(set) var on: Set<Int>
    private var stages: [Int: Int] = [:]
    /// Stop of the yellow notice on screen.
    private(set) var alert: Int?
    private(set) var left = 0.0

    init(_ on: Set<Int> = []) { self.on = on }

    @discardableResult
    func toggle(_ i: Int) -> Bool {
        if on.remove(i) == nil { on.insert(i) } else if alert == i { alert = nil }
        stages[i] = nil
        return on.contains(i)
    }

    /// Sentence to say at this position, or nil. A stop that has been passed loses its bell.
    func update(along: Double, next: Int, offsets: [Double], names: [String]) -> String? {
        on = on.filter { $0 >= next && $0 < names.count }
        if let a = alert, !on.contains(a) { alert = nil }
        guard on.contains(next) else { return nil }
        left = max(0, offsets[next] - along)
        let stage = stages[next] ?? 0, now = left <= Self.here ? 2 : left <= Self.first ? 1 : 0
        if max(stage, now) > 0 { alert = next }
        guard now > stage else { return nil }
        stages[next] = now
        return now == 2 ? "Sei a \(names[next]). Avvisa i passeggeri." : "La prossima è \(names[next]). Avvisa i passeggeri."
    }

    func notice(_ names: [String]) -> String {
        guard let alert, names.indices.contains(alert) else { return "" }
        return left <= Self.here ? "Sei a \(names[alert])" : "Prossima: \(names[alert]) · " + DistanceText.display(left).replacingOccurrences(of: " ", with: "\u{a0}")
    }
}
