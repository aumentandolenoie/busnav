import Foundation
func check(_ condition: @autoclosure () -> Bool, _ message: String) {
    if !condition() { fatalError(message) }
}
check(GPXTracker(points: []) == nil, "Empty GPX accepted")
check(GPXTracker(points: [[45,11],[Double.nan,11]]) == nil, "NaN accepted")
check(GPXTracker(points: [[45,11],[45,11]]) == nil, "Zero length accepted")
var route = GPXTracker(points: [[45,11],[45,11.01],[45.01,11.01]])!
let start = route.update([45,11.001],speed:10,time:100,accuracy:5)!
check(start.along > 50, "First fix projection failed")
check(route.update([45,11.002],speed:10,time:99,accuracy:5) == nil, "Out of order fix accepted")
check(route.update([45,11.002],speed:10,time:101,accuracy:100) == nil, "Inaccurate fix accepted")
check(route.update([46,12],speed:10,time:102,accuracy:5) == nil, "Off-route accepted")
check(route.update([45.005,11.01],speed:10,time:103,accuracy:5) == nil, "Single GPS jump accepted")
check(route.update([45.0051,11.01],speed:10,time:104,accuracy:5) != nil, "Consistent recovery rejected")
let end = route.coordinate(at:1_000_000)
check(abs(end[0]-45.01)<0.00001,"End wraps to start")
var loop = GPXTracker(points:[[45,11],[45,11.01],[45.01,11.01],[45.01,11],[45,11],[45,10.99]])!
_ = loop.update([45,11.0001],speed:6,time:10,accuracy:5)
let crossing = loop.update([45,11],speed:6,time:11,accuracy:5)!
check(crossing.along < 100,"Crossing jumped to final lap")
print("GPXTracker: validation, stale fixes, off-route, recovery, crossing, endpoints passed")

let coverage = GuidanceCoverage(complete: false, percent: 75, ranges: [[0,100],[150,200]])
check(coverage.contains(progress:80,maneuver:90), "Valid maneuver suppressed")
check(!coverage.contains(progress:80,maneuver:175), "Maneuver across uncovered gap accepted")
check(!coverage.contains(progress:125), "Uncovered interval accepted")
check(coverage.contains(progress:175,maneuver:190), "Coverage did not resume after gap")
check(!GuidanceCoverage(complete:false,percent:0,ranges:[]).contains(progress:0), "Empty coverage accepted")
print("GuidanceCoverage: gaps suppress maneuvers without blocking valid later intervals")

// Spoken cues close together are chained in route order, never dropped or stuck.
var cues = VoiceCueQueue()
let stopKept = cues.enqueue(key: "stop:1", target: 300, now: 0, behindSpeech: true) { left in
    "Tra \(Int(left ?? 0)) metri, prossima fermata: Noale."
}
let turnKept = cues.enqueue(key: "turn:0", target: 120, now: 0.5, behindSpeech: true) { left in
    "Tra circa \(Int(left ?? 0)) metri, svolta a destra."
}
check(stopKept && turnKept, "Cue rejected")
cues.enqueue(key: "turn:0", target: 120, now: 1, behindSpeech: true) { _ in "Svolta a destra." }
check(cues.count == 2, "Same manoeuvre queued twice")
let firstCue = cues.next(along: 20, positionReliable: true, now: 2, lastSpeechEnd: 1)!
check(firstCue.key == "turn:0", "The manoeuvre that comes first must be read first")
check(firstCue.text == "Poi, svolta a destra.", "Chained cue wording: \(firstCue.text)")
check(cues.next(along: 30, positionReliable: false, now: 3, lastSpeechEnd: 2) == nil, "Positional cue read without reliable GPS")
let secondCue = cues.next(along: 100, positionReliable: true, now: 4, lastSpeechEnd: 0)!
check(secondCue.text == "Tra 200 metri, prossima fermata: Noale.", "Waiting cue must use the live distance: \(secondCue.text)")
check(cues.isEmpty, "Queue not drained")
cues.enqueue(key: "turn:5", target: 500, now: 0, behindSpeech: false) { _ in "Svolta a sinistra." }
check(cues.next(along: 510, positionReliable: true, now: 1, lastSpeechEnd: 0) == nil, "Passed manoeuvre read late")
cues.enqueue(key: "stop:9", target: 900, now: 0, behindSpeech: false) { _ in "Fermata in arrivo: Treviso." }
check(cues.next(along: 800, positionReliable: true, now: 40, lastSpeechEnd: 0) == nil, "Expired cue read late")
check(VoiceCueQueue.chained("SS 13 a destra.") == "Poi, SS 13 a destra.", "Acronym lowercased")
var full = VoiceCueQueue()
for index in 0..<4 { full.enqueue(key: "turn:\(index)", target: Double(index * 10), now: 0, behindSpeech: true) { _ in "Svolta." } }
full.discardStale(along: 100, positionReliable: true, now: 1)
let fresh = full.enqueue(key: "stop:9", target: 400, now: 1, behindSpeech: true) { _ in "Fermata." }
check(fresh && full.count == 1, "Passed cues must not block a new one")
print("VoiceCueQueue: ordering, chaining, live distances, stale and duplicate cues passed")

// Distances on screen and in the voice: same table as web and Android.
if let data = FileManager.default.contents(atPath: "tests/fixtures/distance-text.json"),
   let table = try? JSONSerialization.jsonObject(with: data) as? [[Any]] {
    for row in table {
        let metres = (row[0] as! NSNumber).doubleValue
        check(DistanceText.display(metres) == row[1] as! String, "display \(metres): \(DistanceText.display(metres))")
        check(DistanceText.spoken(metres) == row[2] as! String, "voice \(metres): \(DistanceText.spoken(metres))")
    }
    print("DistanceText: \(table.count) shared cases passed")
} else {
    check(false, "tests/fixtures/distance-text.json missing")
}

// Motore di guida unico: the same GPS samples give the same metres along the GPX as the web
// (gpx-tracker.js) and Android (GPXTracker.java): tests/fixtures/tracker-cases.json.
if let data = FileManager.default.contents(atPath: "tests/fixtures/tracker-cases.json"),
   let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
   let cases = root["cases"] as? [[String: Any]] {
    var samples = 0, differences = 0
    for c in cases {
        let points = (c["points"] as! [[NSNumber]]).map { $0.map(\.doubleValue) }
        var tracker = GPXTracker(points: points)!
        let expected = c["along"] as! [Any]
        for (i, raw) in (c["samples"] as! [[String: Any]]).enumerated() {
            let p = (raw["p"] as! [NSNumber]).map(\.doubleValue)
            let hit = tracker.update(p, speed: (raw["speed"] as! NSNumber).doubleValue, time: (raw["time"] as! NSNumber).doubleValue,
                                     accuracy: (raw["accuracy"] as! NSNumber).doubleValue)
            samples += 1
            if let want = expected[i] as? NSNumber {
                if hit == nil || abs(hit!.along - want.doubleValue) > 0.02 { differences += 1; if differences < 5 { print("tracker \(c["name"]!) #\(i): \(String(describing: hit?.along)) vs \(want)") } }
            } else if hit != nil { differences += 1; if differences < 5 { print("tracker \(c["name"]!) #\(i): accepted, expected refused") } }
        }
    }
    check(differences == 0, "tracker: \(differences) differences from the web on \(samples) samples")
    print("GPXTracker: \(cases.count) shared cases, \(samples) samples identical to web and Android")
} else {
    check(false, "tests/fixtures/tracker-cases.json missing")
}

// On-board ticket calculator: same polimetriche and cases as tickets.js and Android.
if let raw = FileManager.default.contents(atPath: "fares/polimetriche-padova.json"),
   let casesData = FileManager.default.contents(atPath: "tests/fixtures/ticket-cases.json"),
   let cases = try? JSONSerialization.jsonObject(with: casesData) as? [String: Any],
   let tickets = try? JSONDecoder().decode(TicketData.self, from: raw) {
    check(tickets.lines.count == 62 && tickets.suggested.isEmpty, "62 polimetrica lines")
    func line(_ code: String) -> Int { tickets.lines.firstIndex { $0.code == code } ?? -1 }
    func stop(_ l: Int, _ name: String) -> Int { tickets.lines[l].stops.firstIndex { $0.name == name } ?? -1 }
    let fares = cases["fares"] as? [[String: Any]] ?? []
    for c in fares {
        let l = line(c["line"] as! String), a = stop(l, c["from"] as! String), b = stop(l, c["to"] as! String)
        check(l >= 0 && a >= 0 && b >= 0, "ticket case \(c)")
        check(tickets.fareText(line: l, from: a, to: b) == c["text"] as? String, "fare \(c): \(tickets.fareText(line: l, from: a, to: b) ?? "nil")")
        check(tickets.fareNote(line: l, from: a, to: b) == c["note"] as? String, "note \(c)")
    }
    check(fares.count == 11, "ticket fixture complete")
    for c in cases["nearest"] as? [[String: Any]] ?? [] {
        let l = line(c["line"] as! String)
        let near = tickets.nearestStop(line: l, latitude: (c["lat"] as! NSNumber).doubleValue, longitude: (c["lng"] as! NSNumber).doubleValue)
        check(near.map { tickets.lines[l].stops[$0].name } == c["stop"] as? String, "nearest \(c)")
    }
    for c in cases["suggested"] as? [[String: Any]] ?? [] {
        let r = c["route"] as! [String: Any]
        let got = TicketData.suggestedLines(tickets.lines, category: r["category"] as? String ?? "", line: r["line"] as? String ?? "",
                                            name: r["name"] as? String ?? "", aliases: c["aliases"] as? [String] ?? []).map { tickets.lines[$0].code }
        check(got == c["lines"] as? [String], "suggested \(r): \(got)")
    }
    let resolved = TicketData.resolve(sent: tickets, route: TicketData.RouteInfo(category: "Extraurbano", line: "1", name: "239 | Padova - Cavarzere", aliases: nil))
    check(resolved.map { $0.suggested.map { tickets.lines[$0].code } } == ["E001"], "line suggested natively when the web layer did not")
    check(tickets.fareText(line: 0, from: -1, to: 2) == nil && tickets.fareText(line: 0, from: 0, to: 999) == nil, "ticket bounds")
    let withSuggestion = try! JSONDecoder().decode(TicketData.self, from: Data(#"{"labels":{"":"x"},"lines":[{"code":"A","title":"t","stops":[["P",45.4,11.8],["Q"]],"fares":[[""],["",""]]}],"suggested":[0,7]}"#.utf8))
    check(withSuggestion.suggested == [0] && withSuggestion.lines[0].stops[1].latitude == nil, "suggested lines and stops without position")
    let broken = try! JSONDecoder().decode(TicketData.self, from: Data(#"{"labels":5}"#.utf8))
    check(broken.isEmpty, "bad ticket data only disables the calculator")
    print("TicketData: \(fares.count) shared fares, nearest boarding and bad data passed")
} else {
    check(false, "ticket data or fixture missing")
}

let arrowRows: [[Double]] = [[45,11,90,320,300,0],[45,11.001,90,400,300,1],[45,11.002,90,1400,1300,1],[Double.nan,11,0,1,1,1]]
check(RouteArrows.visible(arrowRows, along: nil).count == 1, "preview arrows")
check(RouteArrows.visible(arrowRows, along: 200).map { $0[3] } == [400], "arrows of the next fork")
check(RouteArrows.visible(arrowRows, along: 395).isEmpty, "arrows behind the vehicle")
check(RouteArrows.visible(arrowRows, along: 700).isEmpty, "no fork ahead")
let mixedArrows: [[Any]] = [[45, 11, 90, 1, 1, 0], ["x"]]
check(RouteArrows.parse(mixedArrows).count == 1, "bad arrow rows ignored")
print("RouteArrows: preview, next fork only, never behind the vehicle passed")

// Night colours and stop times: same results as the web app (tests/plan-browser.py).
func utcDate(_ y: Int, _ m: Int, _ d: Int, _ h: Int, _ mi: Int = 0) -> Date {
    var c = DateComponents(); c.year = y; c.month = m; c.day = d; c.hour = h; c.minute = mi
    var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
    return cal.date(from: c)!
}
check(!SunClock.isNight(latitude: 45.41, longitude: 11.88, date: utcDate(2026, 12, 18, 11)), "Noon in December is not night")
check(SunClock.isNight(latitude: 45.41, longitude: 11.88, date: utcDate(2026, 12, 18, 19)), "20:00 in December is night")
check(!SunClock.isNight(latitude: 45.41, longitude: 11.88, date: utcDate(2026, 6, 21, 6)), "08:00 in June is not night")
check(SunClock.isNight(latitude: 45.41, longitude: 11.88, date: utcDate(2026, 6, 21, 20, 30)), "22:30 in June is night")
check(StopClock.text(scheduled: 7*3600+48*60, delay: nil).text == "prevista 07:48", "stop time without deviation")
check(StopClock.text(scheduled: 7*3600+48*60, delay: 20).text == "in orario · 07:48", "stop time on time")
check(StopClock.text(scheduled: 7*3600+48*60, delay: 130).text == "2 min in ritardo · 07:48", "stop time late")
check(StopClock.text(scheduled: 7*3600+48*60, delay: -70).text == "1 min in anticipo · 07:48", "stop time early")
check(StopClock.clock(25*3600+5*60) == "01:05", "GTFS time after midnight")
check(StopClock.difference(60, 86340) == 120, "difference across midnight")

// Bells on the stops: same cases as StopPinsTest.java.
let pinAt = [0.0, 500, 2500, 2900], pinNames = ["A", "B", "C", "D"]
let bells = StopPins(); check(bells.toggle(2), "bell on")
check(bells.update(along: 450, next: 1, offsets: pinAt, names: pinNames) == nil && bells.alert == nil, "not the next stop yet")
check(bells.update(along: 600, next: 2, offsets: pinAt, names: pinNames) == nil && bells.alert == nil, "more than 1 km away")
check(bells.update(along: 1510, next: 2, offsets: pinAt, names: pinNames) == "La prossima è C. Avvisa i passeggeri." && bells.alert == 2, "first notice")
check(bells.update(along: 1700, next: 2, offsets: pinAt, names: pinNames) == nil, "first notice only once")
check(bells.notice(pinNames) == "Prossima: C · 800\u{a0}m", "notice text")
check(bells.update(along: 2450, next: 2, offsets: pinAt, names: pinNames) == "Sei a C. Avvisa i passeggeri.", "second notice")
check(bells.update(along: 2540, next: 3, offsets: pinAt, names: pinNames) == nil && bells.alert == nil && bells.on.isEmpty, "passed stop")
let doneBell = StopPins([3]); check(doneBell.update(along: 2600, next: 3, offsets: pinAt, names: pinNames) != nil, "restored bell")
check(!doneBell.toggle(3) && doneBell.update(along: 2880, next: 3, offsets: pinAt, names: pinNames) == nil, "Fatto cancels the second")
print("StopPins: two notices, passed stops and Fatto passed")
