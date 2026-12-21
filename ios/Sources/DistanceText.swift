import Foundation

/// One rounding rule for every distance on screen and in the voice, identical on
/// web (app.js), iOS and Android: from 100 m in steps of 50 m, from 50 to 100 m
/// in steps of 10 m, below 50 m in steps of 5 m; from 1 km in tenths of a km.
enum DistanceText {
    static func rounded(_ metres: Double) -> Int {
        let m = metres.isFinite ? max(0, metres) : 0
        let step: Double = m >= 100 ? 50 : m >= 50 ? 10 : 5
        return Int((m / step).rounded() * step)
    }

    private static func kilometres(_ metres: Double) -> String {
        let tenths = Int((max(0, metres) / 100).rounded())
        return tenths % 10 == 0 ? "\(tenths / 10)" : "\(tenths / 10),\(tenths % 10)"
    }

    /// "150 m", "85 m", "35 m", "1,2 km".
    static func display(_ metres: Double) -> String {
        let value = rounded(metres)
        return value < 1000 ? "\(value) m" : kilometres(metres) + " km"
    }

    /// "150 metri", "1,2 chilometri", "1 chilometro".
    static func spoken(_ metres: Double) -> String {
        let value = rounded(metres)
        guard value >= 1000 else { return "\(value) metri" }
        let km = kilometres(metres)
        return km + (km == "1" ? " chilometro" : " chilometri")
    }
}

/// Night colours from sunset to sunrise at the place being driven (same rule as web and
/// Android): NOAA approximation of the solar elevation, night below -0.833°.
enum SunClock {
    static func isNight(latitude: Double, longitude: Double, date: Date = Date()) -> Bool {
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(identifier: "UTC")!
        let c = utc.dateComponents([.year, .hour, .minute, .second], from: date)
        let day = Double(utc.ordinality(of: .day, in: .year, for: date) ?? 1)
        let hour = Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60 + Double(c.second ?? 0) / 3600
        let g = 2 * Double.pi / 365 * (day - 1 + (hour - 12) / 24)
        let eq = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g) - 0.014615 * cos(2 * g) - 0.040849 * sin(2 * g))
        let decl = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2 * g) + 0.000907 * sin(2 * g) - 0.002697 * cos(3 * g) + 0.00148 * sin(3 * g)
        let solarMinutes = hour * 60 + eq + 4 * longitude
        let ha = (solarMinutes / 4 - 180) * Double.pi / 180, la = latitude * Double.pi / 180
        let elevation = asin(sin(la) * sin(decl) + cos(la) * cos(decl) * cos(ha)) * 180 / Double.pi
        return elevation < -0.833
    }
}

/// Time of the next stop from the GTFS trip, and the deviation measured when the bus passed
/// the previous stop (real GPS only): same texts as the web app.
enum StopClock {
    static func clock(_ seconds: Int) -> String {
        let d = ((seconds % 86400) + 86400) % 86400
        return String(format: "%02d:%02d", d / 3600, d % 3600 / 60)
    }
    static func secondsOfDay(_ date: Date = Date()) -> Int {
        let c = Calendar.current.dateComponents([.hour, .minute, .second], from: date)
        return (c.hour ?? 0) * 3600 + (c.minute ?? 0) * 60 + (c.second ?? 0)
    }
    /// Difference between two times of day in (-12 h, 12 h]: GTFS times can pass 24:00.
    static func difference(_ a: Int, _ b: Int) -> Int {
        var d = (a - b) % 86400
        if d > 43200 { d -= 86400 }
        if d <= -43200 { d += 86400 }
        return d
    }
    /// "prevista 07:48" (not measured yet), "in orario · 07:48", "2 min in ritardo · 07:48", "1 min in anticipo · 07:48".
    static func text(scheduled: Int, delay: Int?) -> (text: String, state: String) {
        let time = clock(scheduled)
        guard let delay, abs(delay) <= 3600 else { return ("prevista " + time, "") }
        let minutes = Int((Double(delay) / 60).rounded())
        if minutes == 0 { return ("in orario · " + time, "ok") }
        return minutes > 0 ? ("\(minutes) min in ritardo · " + time, "late") : ("\(-minutes) min in anticipo · " + time, "early")
    }
}
