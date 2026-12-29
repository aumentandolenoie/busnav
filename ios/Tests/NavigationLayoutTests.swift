import XCTest
import WebKit
import UIKit
import MapKit
@testable import LineaPilot

@MainActor final class NavigationLayoutTests: XCTestCase {
    func testNavigationControlsStayInsideSafeAreaAndDoNotOverlap() throws {
        let payload: [String: Any] = [
            "name":"Prova layout", "points":[[45.0,11.0],[45.0,11.01]],
            "offsets":[700], "stops":["PADOVA AUTOSTAZIONE – CAPOLINEA PROVVISORIO VIALE DELLA STAZIONE"],
            "coverage":["ranges":[[0,700]],"complete":false,"percent":90], "speedLimits":[[0,200,50]],
            "turns":[["at":300,"side":"destra","text":"Alla prossima rotonda prendi la terza uscita in direzione Aeroporto Marco Polo e prosegui lungo il percorso ufficiale", "verifiedRoad":true]],
            "tickets":["labels":["":"Classe non indicata nella polimetrica di questa linea","TU1":"TU1 = € 2,50 a bordo","C2":"Classe 2 = € 3,50 a bordo"],
                       "lines":[["code":"E001","title":"CAVARZERE-PADOVA","stops":[["PADOVA",45.0,11.0],["LEGNARO C.",45.0,11.01],["ADRIA"]],
                                 "fares":[["TU1"],["C2",""],["","",""]]]],"suggested":[0]]
        ]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        XCTAssertEqual(route.tickets?.lines.count,1)
        for size in [CGSize(width:320,height:568),CGSize(width:375,height:667),CGSize(width:390,height:844),CGSize(width:440,height:956),CGSize(width:568,height:320),CGSize(width:956,height:440)] {
            for category in [UIContentSizeCategory.large,.accessibilityExtraExtraExtraLarge] {
                let root = UIViewController()
                let window = UIWindow(frame:CGRect(origin:.zero,size:size))
                window.rootViewController = root; window.isHidden = false
                root.view.frame = CGRect(origin:.zero,size:size)
                let landscape = size.width > size.height
                root.additionalSafeAreaInsets = landscape
                    ? UIEdgeInsets(top:0,left:44,bottom:21,right:44)
                    : UIEdgeInsets(top:62,left:0,bottom:34,right:0)
                let drive = DriveViewController(route:route,voiceEnabled:true)
                root.addChild(drive); root.view.addSubview(drive.view)
                drive.view.frame = root.view.bounds
                drive.didMove(toParent:root)
                root.setOverrideTraitCollection(UITraitCollection(preferredContentSizeCategory:category),forChild:drive)
                drive.message("GPS in verifica: attendere una posizione accurata prima degli annunci vocali.")
                drive.location(CLLocation(coordinate:CLLocationCoordinate2D(latitude:45,longitude:11.0003),
                                          altitude:0,horizontalAccuracy:5,verticalAccuracy:5,timestamp:Date()))
                drive.update(along:25,deviation:0,stop:0,reliable:true)
                root.view.setNeedsLayout(); root.view.layoutIfNeeded(); drive.view.layoutIfNeeded()
                let safe = drive.view.safeAreaLayoutGuide.layoutFrame
                if !landscape { XCTAssertGreaterThanOrEqual(safe.minY,62) }
                let ids = ["endNavigation","toggleVoice","recenter","repeatCue","compass","ticketButton"]
                let buttons = descendants(drive.view).filter { ids.contains($0.accessibilityIdentifier ?? "") }
                XCTAssertEqual(buttons.count,6)
                let frames = buttons.map { $0.convert($0.bounds,to:drive.view) }
                for (i,frame) in frames.enumerated() {
                    XCTAssertGreaterThanOrEqual(frame.width,43.9,"\(ids[i]) width at \(size)")
                    XCTAssertGreaterThanOrEqual(frame.height,43.9)
                    XCTAssertTrue(safe.insetBy(dx:-0.5,dy:-0.5).contains(frame),"Unsafe control \(buttons[i].accessibilityIdentifier ?? ""): \(frame) safe \(safe) at \(size)")
                    XCTAssertFalse(buttons[i].hasAmbiguousLayout,"Ambiguous control \(buttons[i].accessibilityIdentifier ?? "") at \(size)")
                    for other in frames.dropFirst(i+1) { XCTAssertFalse(frame.intersects(other),"Controls overlap at \(size)") }
                }
                let panels = descendants(drive.view).filter { ["instructionPanel","stopPanel"].contains($0.accessibilityIdentifier ?? "") }
                XCTAssertEqual(panels.count,2)
                XCTAssertFalse(panels[0].frame.intersects(panels[1].frame))
                if landscape {
                    let detail = descendants(drive.view).filter { $0 is UIButton || ["instructionPanel","stopPanel"].contains($0.accessibilityIdentifier ?? "") }
                        .map { "\($0.accessibilityIdentifier ?? String(describing: type(of: $0))) \($0.convert($0.bounds, to: drive.view)) \(($0 as? UIButton)?.configuration?.title ?? "-")" }.joined(separator: " | ")
                    XCTAssertGreaterThan(safe.maxX - panels.map { $0.frame.maxX }.max()!, safe.width * (size.width < 600 ? 0.42 : 0.45), "panel column too wide at \(size) \(category.rawValue): \(detail)")
                }
                let sign = descendants(drive.view).first { $0.accessibilityIdentifier == "speedLimitSign" } as! UILabel
                XCTAssertFalse(sign.isHidden)
                XCTAssertEqual(sign.text,"50")
                let signFrame = sign.convert(sign.bounds,to:drive.view)
                XCTAssertTrue(safe.contains(signFrame))
                for frame in frames { XCTAssertFalse(signFrame.intersects(frame)) }
                for panel in panels { XCTAssertFalse(signFrame.intersects(panel.frame),"speed sign \(signFrame) on \(panel.accessibilityIdentifier ?? "") \(panel.frame) at \(size) \(category.rawValue)") }
                let image = UIGraphicsImageRenderer(size:size).image { _ in root.view.drawHierarchy(in:root.view.bounds,afterScreenUpdates:true) }
                let attachment = XCTAttachment(image:image); attachment.name = "Navigation-\(Int(size.width))-\(category.rawValue)"; attachment.lifetime = .keepAlways; add(attachment)
                // v2: "Biglietti" is one of the three big buttons of the stop panel; the speed
                // row (limit and current speed) sits on the map, bottom-left.
                let ticket = buttons.first { $0.accessibilityIdentifier == "ticketButton" } as! UIButton
                let ticketFrame = ticket.convert(ticket.bounds,to:drive.view)
                let stopPanel = panels.first { $0.accessibilityIdentifier == "stopPanel" }!
                XCTAssertTrue(stopPanel.frame.insetBy(dx:-0.5,dy:-0.5).contains(ticketFrame),"ticket button outside the stop panel at \(size)")
                let speedBox = descendants(drive.view).first { $0.accessibilityIdentifier == "speedBox" }!
                let speedFrame = speedBox.convert(speedBox.bounds,to:drive.view)
                XCTAssertTrue(safe.insetBy(dx:-0.5,dy:-0.5).contains(speedFrame),"speed row outside the safe area at \(size)")
                for panel in panels { XCTAssertFalse(speedFrame.intersects(panel.frame),"speed row on a panel at \(size)") }
                // MapKit's legal label: beside the speed row and on its row (when MapKit exposes it).
                for _ in 0..<4 { RunLoop.main.run(until: Date().addingTimeInterval(0.15)); drive.view.layoutIfNeeded() }
                let legal = descendants(drive.view).filter { v in
                    let name = String(describing: type(of: v))
                    return (name.contains("Attribution") || name.contains("Legal") || name.contains("AppleLogo")) && !v.isHidden && !v.bounds.isEmpty
                }.map { $0.convert($0.bounds, to: drive.view) }.min { $0.minX < $1.minX }
                if let legal, category == .large {
                    XCTAssertEqual(legal.midY, speedFrame.midY, accuracy: 3, "legal label not on the speed row at \(size): \(legal) vs \(speedFrame)")
                    XCTAssertGreaterThanOrEqual(legal.minX, speedFrame.maxX, "legal label under the speed row at \(size)")
                    XCTAssertLessThan(legal.minX - speedFrame.maxX, 24, "legal label far from the speed row at \(size)")
                }
                ticket.sendActions(for:.touchUpInside)
                drive.view.layoutIfNeeded()
                let sheet = descendants(drive.view).first { $0.accessibilityIdentifier == "ticketSheet" } as! TicketSheetView
                XCTAssertTrue(safe.insetBy(dx:-0.5,dy:-0.5).contains(sheet.frame),"ticket sheet outside the safe area at \(size): \(sheet.frame)")
                XCTAssertFalse(sheet.frame.intersects(panels.first { $0.accessibilityIdentifier == "instructionPanel" }!.frame),"sheet covers the instruction at \(size)")
                XCTAssertEqual(sheet.boardingTitle,"1 · PADOVA")
                XCTAssertEqual(sheet.resultText,"Scegli la discesa")
                sheet.choose(to:1); XCTAssertEqual(sheet.resultText,"Classe 2 = € 3,50 a bordo")
                sheet.choose(to:2); XCTAssertEqual(sheet.resultText,"Classe non indicata nella polimetrica di questa linea")
                let sheetImage = UIGraphicsImageRenderer(size:size).image { _ in root.view.drawHierarchy(in:root.view.bounds,afterScreenUpdates:true) }
                let sheetAttachment = XCTAttachment(image:sheetImage); sheetAttachment.name = "Ticket-\(Int(size.width))-\(category.rawValue)"; sheetAttachment.lifetime = .keepAlways; add(sheetAttachment)
                drive.update(along:40,deviation:0,stop:0,reliable:true)   // navigation keeps updating underneath
                XCTAssertNotNil(sheet.superview)
                ticket.sendActions(for:.touchUpInside)
                XCTAssertNil(sheet.superview,"second tap closes the sheet")
                drive.update(along:250,deviation:0,stop:0,reliable:true)
                XCTAssertTrue(sign.isHidden)
                drive.update(along:25,deviation:50,stop:0,reliable:true)
                XCTAssertTrue(sign.isHidden)
                drive.update(along:25,deviation:0,stop:0,reliable:false)
                XCTAssertTrue(sign.isHidden)
                window.isHidden = true
                drive.willMove(toParent:nil); drive.view.removeFromSuperview(); drive.removeFromParent()
            }
        }
    }
    /// "Dove va?" and the bells: the card is drawn, the bell toggles, the notice stays clear of the panels.
    func testWhereCardAndStopBells() throws {
        let payload: [String: Any] = ["points":[[45.0,11.0],[45.0,11.02]], "offsets":[0,700,1400], "stops":["Capolinea","Sacro Cuore","Ospedale"],
                                      "stopCoordinates":[[45.0,11.0],[45.0,11.009],[45.0,11.018]], "turns":[]]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        let window = UIWindow(frame:CGRect(x:0,y:0,width:390,height:844)); let drive = DriveViewController(route:route,voiceEnabled:true)
        window.rootViewController = drive; window.isHidden = false; drive.view.layoutIfNeeded()
        drive.pins.toggle(1)
        drive.update(along:100,deviation:0,stop:1,reliable:true)
        XCTAssertEqual(drive.pins.update(along:100,next:1,offsets:route.offsets,names:route.stops),"La prossima è Sacro Cuore. Avvisa i passeggeri.")
        drive.showPins(); drive.view.layoutIfNeeded()
        let banner = try XCTUnwrap(descendants(drive.view).first { $0.accessibilityIdentifier == "pinBanner" })
        for id in ["instructionPanel","stopPanel"] { XCTAssertFalse(banner.frame.intersects(descendants(drive.view).first { $0.accessibilityIdentifier == id }!.frame),id) }
        let shot = XCTAttachment(image:UIGraphicsImageRenderer(size:window.bounds.size).image { _ in window.drawHierarchy(in:window.bounds,afterScreenUpdates:true) }); shot.name = "Passeggeri-avviso"; shot.lifetime = .keepAlways; add(shot)
        (descendants(banner).first { $0.accessibilityIdentifier == "pinDone" } as! UIButton).sendActions(for:.touchUpInside)
        XCTAssertTrue(drive.pins.on.isEmpty); XCTAssertNil(banner.superview)

        let card = WhereViewController(); var asked: [String] = [], on = Set<Int>()
        card.onAsk = { _, act, _ in asked.append(act) }; card.isPinned = { on.contains($0) }; card.onTogglePin = { if on.remove($0) == nil { on.insert($0) } }
        window.rootViewController = card; card.view.layoutIfNeeded()
        XCTAssertEqual(asked,["search"])
        card.show(1,["title":"Via Armistizio","sub":"Padova","foot":"Orari programmati.","blocks":[["k":"yes","t":"Sì, ci passi","s":"La percorri quasi tutta"],["k":"sec","t":"Fermate sulla via"],
            ["k":"stop","t":"Armistizio 263","s":"fra 26 fermate","time":"18:09","i":1],["k":"step","badge":"M","t":"Prende la M per Turri","s":"Dalla fermata di fronte, dall’altra parte della strada","time":"17:49"],
            ["k":"row","icon":"map","t":"Scegli sulla mappa","s":"","a":"map"],["k":"ok","t":"9 minuti per il cambio","s":"Se la perde, la M successiva passa alle 19:14."]],
            "buttons":[["t":"Avvisami alla fermata","a":"pin:1","main":true],["t":"Mappa","a":"show:45.0,11.009"]]])
        card.view.layoutIfNeeded()
        let bell = try XCTUnwrap(descendants(card.view).first { $0.accessibilityLabel == "Avvisami a Armistizio 263" } as? UIButton)
        bell.sendActions(for:.touchUpInside); card.view.layoutIfNeeded()
        XCTAssertEqual(on,[1]); XCTAssertNotNil(descendants(card.view).first { $0.accessibilityLabel == "Togli l’avviso a Armistizio 263" })
        for v in descendants(card.view) where v is UIButton && !v.isHidden { let f = v.convert(v.bounds,to:card.view); XCTAssertTrue(f.isEmpty || card.view.bounds.contains(f) || v.superview is UITextField || !(v.superview is UIStackView),"\(v.accessibilityLabel ?? "") \(f)") }
        let image = XCTAttachment(image:UIGraphicsImageRenderer(size:window.bounds.size).image { _ in window.drawHierarchy(in:window.bounds,afterScreenUpdates:true) }); image.name = "Dove-va-risposta"; image.lifetime = .keepAlways; add(image)
        window.isHidden = true
    }
    func testSpeedLimitRequiresAnUnambiguousGpsRange() throws {
        let payload: [String: Any] = [
            "points":[[45.0,11.0],[45.0,11.01]], "offsets":[], "stops":[], "turns":[],
            "speedLimits":[[0,100,90],[100,150,50],[150,200,50],[210,280,50],[225,230,90]]
        ]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        XCTAssertEqual(route.speedLimit(at:80,accuracy:5,deviation:0),90)
        XCTAssertNil(route.speedLimit(at:96,accuracy:5,deviation:0))
        XCTAssertEqual(route.speedLimit(at:150,accuracy:5,deviation:0),50)
        XCTAssertNil(route.speedLimit(at:205,accuracy:5,deviation:0))
        XCTAssertNil(route.speedLimit(at:235,accuracy:5,deviation:0))
        XCTAssertNil(route.speedLimit(at:80,accuracy:16,deviation:0))
        XCTAssertNil(route.speedLimit(at:80,accuracy:5,deviation:9))
        // A sign already on screen stays while the bus is in the same stretch (looser GPS).
        XCTAssertEqual(route.speedLimit(at:80,accuracy:20,deviation:0,keeping:90),90)
        XCTAssertEqual(route.speedLimit(at:96,accuracy:5,deviation:0,keeping:90),90)
        XCTAssertEqual(route.speedLimit(at:80,accuracy:5,deviation:15,keeping:90),90)
        XCTAssertNil(route.speedLimit(at:205,accuracy:5,deviation:0,keeping:50))
        XCTAssertNil(route.speedLimit(at:80,accuracy:31,deviation:0,keeping:90))
        XCTAssertNil(route.speedLimit(at:80,accuracy:5,deviation:21,keeping:90))
        XCTAssertNil(route.speedLimit(at:80,accuracy:20,deviation:0,keeping:50))
    }

    func testCamerasWithoutMappedDirectionAreAnnouncedAsPossible() throws {
        let payload: [String: Any] = [
            "points":[[45.0,11.0],[45.0,11.01]], "offsets":[], "stops":[], "turns":[],
            "roadCameras":[["at":100,"kind":"speed"],["at":200,"kind":"redLight","certain":false],["at":300,"kind":"speed","certain":false]]
        ]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        XCTAssertEqual(route.roadCameras?.map(\.title), ["Autovelox fisso","Possibile controllo semaforico","Possibile autovelox fisso"])
    }

    func testPageReachesTheBottomEdgeForTheTabBar() throws {
        let window = UIWindow(frame:CGRect(x:0,y:0,width:390,height:844))
        let navigator = NavigatorViewController()
        window.rootViewController = navigator; window.isHidden = false
        navigator.view.setNeedsLayout(); navigator.view.layoutIfNeeded()
        let web = try XCTUnwrap(descendants(navigator.view).first { $0 is WKWebView })
        XCTAssertEqual(web.convert(web.bounds,to:navigator.view).maxY,navigator.view.bounds.maxY,accuracy:0.5)
    }
    func testStopsListGroupsByTownAndFoldsPassedTowns() throws {
        let list = StopsListViewController(names:["Padova Autostazione","Padova Bassanello","Este Motta","Montagnana"],
                                           towns:["Padova","Padova","Este","Montagnana"],
                                           offsets:[0,900,15000,30000], progress:1200, next:2)
        list.loadViewIfNeeded()
        XCTAssertEqual(list.numberOfSections(in:list.tableView),3)
        XCTAssertEqual(list.tableView(list.tableView,numberOfRowsInSection:0),1)   // Padova behind the bus: one line
        XCTAssertEqual(list.tableView(list.tableView,numberOfRowsInSection:1),1)
        XCTAssertEqual(list.tableView(list.tableView,titleForHeaderInSection:0),"Padova · 2 fermate")
        XCTAssertEqual(list.tableView(list.tableView,titleForHeaderInSection:2),"Montagnana · 1 fermata")
        // The whole route summary, wrapped, never cut with dots.
        let long = "Padova → Selvazzano Dentro (Brentelle di Sotto, Tencarola) → Abano Terme → Montegrotto Terme (Montegrotto Terme, Turri)"
        let summary = StopsListViewController(names:["A","B"],towns:["Padova","Turri · Montegrotto Terme"],offsets:[0,100],progress:0,next:0,summary:long)
        summary.loadViewIfNeeded(); summary.view.frame = CGRect(x:0,y:0,width:375,height:700); summary.view.layoutIfNeeded()
        let label = descendants(summary.tableView.tableHeaderView!).compactMap { $0 as? UILabel }.first!
        XCTAssertEqual(label.text,long); XCTAssertEqual(label.numberOfLines,0)
        XCTAssertGreaterThanOrEqual(label.bounds.height,label.sizeThatFits(CGSize(width:label.bounds.width,height:.greatestFiniteMagnitude)).height-1,"tall enough for every line")
        XCTAssertGreaterThan(label.bounds.height,40,"more than one line on a 375 pt screen")
        // Only the next stop is tinted; every other row keeps the normal grouped background.
        let next = list.tableView(list.tableView,cellForRowAt:IndexPath(row:0,section:1))
        let other = list.tableView(list.tableView,cellForRowAt:IndexPath(row:0,section:2))
        XCTAssertNotNil(next.backgroundConfiguration?.backgroundColor)
        let white = UIBackgroundConfiguration.listGroupedCell().backgroundColor
        XCTAssertNotNil(white)
        XCTAssertEqual(other.backgroundConfiguration?.backgroundColor,white,"normal white row, not transparent")
        XCTAssertNotEqual(next.backgroundConfiguration?.backgroundColor,white)
    }
    func testStopsButtonFitsBesideTheDetourSwitch() throws {
        let payload: [String: Any] = [
            "name":"Prova fermate", "points":[[45.0,11.0],[45.0,11.01]], "offsets":[0,300,700],
            "stops":["Padova Autostazione","Padova Bassanello","Albignasego"], "stopTowns":["Padova","Padova","Albignasego"],
            "stopCoordinates":[[45.0,11.0],[45.0,11.004],[45.0,11.009]], "turns":[]
        ]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        XCTAssertEqual(route.stopTowns?.count,3)
        for size in [CGSize(width:320,height:568),CGSize(width:390,height:844)] {
            let window = UIWindow(frame:CGRect(origin:.zero,size:size))
            let drive = DriveViewController(route:route,voiceEnabled:true)
            drive.alternativeTitle = "Percorso normale"
            window.rootViewController = drive; window.isHidden = false
            drive.view.frame = window.bounds
            drive.view.setNeedsLayout(); drive.view.layoutIfNeeded()
            let ids = ["endNavigation","switchRoute","stopsButton","whereButton","toggleVoice","recenter"]
            let buttons = ids.compactMap { id in descendants(drive.view).first { $0.accessibilityIdentifier == id } }
            XCTAssertEqual(buttons.count,ids.count)
            let frames = buttons.map { $0.convert($0.bounds,to:drive.view) }
            for (i,frame) in frames.enumerated() {
                XCTAssertGreaterThanOrEqual(frame.width,43.9,"\(ids[i]) width at \(size)")
                for other in frames.dropFirst(i+1) { XCTAssertFalse(frame.intersects(other),"\(ids[i]) overlaps at \(size)") }
            }
        }
    }
    func testPreparationUsesMapKitAndPreservesGpx() {
        let preview = RoutePreviewView(frame:CGRect(x:0,y:0,width:375,height:280))
        let points = [[45.0,11.0],[45.0,11.01],[45.01,11.01]]
        preview.show(["points":points,"stops":["Fermata"],"stopCoordinates":[[45.0,11.005]]])
        preview.layoutIfNeeded()
        XCTAssertTrue(preview.map is MKMapView)
        let line = preview.map.overlays.first as! MKPolyline
        XCTAssertEqual(line.pointCount,points.count)
        var actual = Array(repeating:CLLocationCoordinate2D(),count:points.count)
        line.getCoordinates(&actual,range:NSRange(location:0,length:points.count))
        for i in points.indices { XCTAssertEqual(actual[i].latitude,points[i][0],accuracy:0.000001); XCTAssertEqual(actual[i].longitude,points[i][1],accuracy:0.000001) }
        let fit = descendants(preview).first { $0.accessibilityIdentifier == "previewCenterGPS" }!
        XCTAssertGreaterThanOrEqual(fit.bounds.width,44); XCTAssertGreaterThanOrEqual(fit.bounds.height,44)
    }
    func testDirectionArrowsOnlyWhereNeeded() throws {
        // [lat, lng, bearing, along, fork, kind]: kind 0 preview, 1 driving.
        let arrows: [[Double]] = [[45.0,11.004,90,320,300,0],[45.0,11.005,90,400,300,1],[45.0,11.006,90,1400,1300,1]]
        let preview = RoutePreviewView(frame:CGRect(x:0,y:0,width:375,height:280))
        preview.show(["points":[[45.0,11.0],[45.0,11.02]],"arrows":arrows])
        let shown = preview.map.overlays.compactMap { $0 as? RouteArrowsOverlay }
        XCTAssertEqual(shown.count,1); XCTAssertEqual(shown.first?.arrows.count,1)
        XCTAssertTrue(preview.map.overlays.first is MKPolyline,"the GPX line stays first, the arrows above it")
        XCTAssertEqual(RouteArrows.visible(arrows,along:200).count,1)
        XCTAssertEqual(RouteArrows.visible(arrows,along:420).count,0,"never behind the vehicle")
        XCTAssertEqual(RouteArrows.visible(arrows,along:1200).map { $0[3] },[1400])
        let payload: [String: Any] = ["name":"Frecce","points":[[45.0,11.0],[45.0,11.02]],"offsets":[],"stops":[],"turns":[],"arrows":arrows]
        let route = try JSONDecoder().decode(NativeRoute.self,from:JSONSerialization.data(withJSONObject:payload))
        let drive = DriveViewController(route:route,voiceEnabled:false)
        drive.loadViewIfNeeded()
        let map = descendants(drive.view).compactMap { $0 as? MKMapView }.first!
        XCTAssertTrue(map.overlays.allSatisfy { !($0 is RouteArrowsOverlay) },"fork still far at the start")
        drive.update(along:100,deviation:2,stop:0,reliable:true)
        XCTAssertEqual(map.overlays.compactMap { ($0 as? RouteArrowsOverlay)?.arrows.count },[1])
        drive.update(along:700,deviation:2,stop:0,reliable:true)
        XCTAssertTrue(map.overlays.allSatisfy { !($0 is RouteArrowsOverlay) },"no fork ahead: no arrows")
        drive.update(along:1200,deviation:2,stop:0,reliable:true)
        XCTAssertEqual(map.overlays.compactMap { ($0 as? RouteArrowsOverlay)?.arrows.count },[1])
        let renderer = RouteArrowsRenderer(overlay:shown[0])
        UIGraphicsImageRenderer(size:CGSize(width:64,height:64)).image { renderer.draw(shown[0].boundingMapRect,zoomScale:0.05,in:$0.cgContext) }
    }
    func testDraggingSuspendsCameraUntilPositionButtonIsPressed() throws {
        let data = "{\"name\":\"Test\",\"points\":[[45,11],[45,11.01]],\"offsets\":[],\"stops\":[],\"turns\":[]}".data(using:.utf8)!
        let route = try JSONDecoder().decode(NativeRoute.self,from:data)
        let drive = DriveViewController(route:route,voiceEnabled:false)
        drive.loadViewIfNeeded(); drive.view.frame = CGRect(x:0,y:0,width:390,height:844); drive.view.layoutIfNeeded()
        let map = descendants(drive.view).compactMap { $0 as? MKMapView }.first!
        let first = CLLocation(latitude:45,longitude:11)
        drive.location(first)
        let pan = BeganPan()
        drive.perform(NSSelectorFromString("mapGesture:"),with:pan)
        let before = map.camera.centerCoordinate
        drive.location(CLLocation(latitude:45.01,longitude:11.02))
        drive.update(along:100,deviation:0,stop:0,reliable:true)
        XCTAssertEqual(map.camera.centerCoordinate.latitude,before.latitude,accuracy:0.000001)
        XCTAssertEqual(map.camera.centerCoordinate.longitude,before.longitude,accuracy:0.000001)
        let center = descendants(drive.view).first { $0.accessibilityIdentifier == "recenter" } as! UIButton
        center.sendActions(for:.touchUpInside)
        let point = map.convert(CLLocationCoordinate2D(latitude:45.01,longitude:11.02),toPointTo:map)
        let top = descendants(drive.view).first { $0.accessibilityIdentifier == "instructionPanel" }!.frame.maxY + 8
        let bottom = descendants(drive.view).first { $0.accessibilityIdentifier == "stopPanel" }!.frame.minY - 8
        XCTAssertEqual(point.x,map.bounds.midX,accuracy:12)
        XCTAssertEqual(point.y,top + (bottom - top) * DriveViewController.positionAnchor,accuracy:24)
        XCTAssertTrue(map.gestureRecognizers!.contains { $0 is UIPanGestureRecognizer && $0.delegate === drive })
    }
    private final class BeganPan: UIPanGestureRecognizer { override var state: UIGestureRecognizer.State { get { .began } set {} } }
    func testVoiceChainsTheNextEventInRouteOrder() throws {
        func route(stopAt: Double, secondAt: Double = 360, ranges: [[Double]] = [[0,700]]) throws -> NativeRoute {
            let payload: [String: Any] = [
                "points": [[45.0,11.0],[45.0,11.01]], "offsets": [stopAt], "stops": ["Padova Autostazione"],
                "coverage": ["ranges": ranges, "complete": false, "percent": 90],
                "turns": [
                    ["at": 300, "side": "rotatoria", "text": "Alla rotonda, prendi la seconda uscita.", "verifiedRoad": true],
                    ["at": secondAt, "side": "sinistra", "text": "Svolta a sinistra.", "verifiedRoad": true]
                ]
            ]
            return try JSONDecoder().decode(NativeRoute.self, from: JSONSerialization.data(withJSONObject: payload))
        }
        let stopFirst = try route(stopAt: 340)
        let stop = stopFirst.continuation(after: 0, from: 100, stopIndex: 0)
        XCTAssertEqual(stop?.isStop, true)
        XCTAssertEqual(stopFirst.voiceMessage(stopFirst.turns[0].text!, distance: 200, continuation: stop),
            "Tra circa 200 metri, alla rotonda, prendi la seconda uscita, poi prossima fermata: Padova Autostazione.")
        let turnFirst = try route(stopAt: 420)
        let turn = turnFirst.continuation(after: 0, from: 100, stopIndex: 0)
        XCTAssertEqual(turn?.isStop, false)
        XCTAssertEqual(turnFirst.voiceMessage("Svolta a destra.", distance: nil, continuation: turn),
            "Svolta a destra, poi svolta a sinistra.")
        XCTAssertNil(try route(stopAt: 280).continuation(after: 0, from: 100, stopIndex: 0))
        XCTAssertNil(try route(stopAt: 420, secondAt: 405).continuation(after: 0, from: 100, stopIndex: 0))
        XCTAssertNil(try route(stopAt: 420, ranges: [[0,320],[330,700]]).continuation(after: 0, from: 100, stopIndex: 0))
    }

    private func descendants(_ view: UIView) -> [UIView] {
        view.subviews.flatMap { [$0] + descendants($0) }
    }
}


