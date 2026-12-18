import UIKit
import MapKit

// Native Apple cartography, but the ONLY route overlay is the supplied Academy GPX.
final class DriveViewController: UIViewController, MKMapViewDelegate, UIGestureRecognizerDelegate {
    private let map = MKMapView()
    private let instruction = UILabel()
    private let turnDistance = UILabel()
    private let stopName = UILabel()
    private let stopDistance = UILabel()
    private let status = UILabel()
    private let roadStatus = UILabel()
    private let speedSign = UILabel()
    // Bottom-left, mirroring the speed sign: opens the on-board ticket calculator.
    private let ticketButton = UIButton(type: .system)
    private var ticketSheet: TicketSheetView?
    /// Sent by the web layer, otherwise the copy bundled in the app.
    private lazy var tickets: TicketData? = TicketData.resolve(sent: route.tickets, route: route.ticketRoute)
    private var ticketPortrait: [NSLayoutConstraint] = []
    private var ticketLandscape: [NSLayoutConstraint] = []
    private var portraitConstraints: [NSLayoutConstraint] = []
    private var landscapeConstraints: [NSLayoutConstraint] = []
    private var landscape: Bool?
    private var cameraViewport = CGRect.zero
    private var routeBounds = MKMapRect.null
    private let symbol = UIImageView()
    private var topPanel: UIView!
    private var bottomPanel: UIView!
    private let route: NativeRoute
    private let geometry: GPXTracker
    private var following = true
    private var lastHeading = 0.0
    private var fix: CLLocation?
    private var progress = 0.0
    private var reliable = false
    private var stopAnnotations: [MKPointAnnotation] = []
    /// Next stop (index in route.stops) and the stop shown from the "Fermate" list.
    private var nextStop = 0
    private let shownStop = MKPointAnnotation()
    var onEnd: (() -> Void)?
    var onVoiceToggle: ((Bool) -> Void)?
    var onRepeat: (() -> Void)?
    /// Lines with a detour: "⇄ Percorso normale" / "⇄ Deviazione" in the bottom bar.
    var alternativeTitle: String?
    var onSwitchRoute: (() -> Void)?
    /// "408 MIRANO · Corsia 5": route indicator and bay, small next to "PROSSIMA FERMATA".
    var routeInfo: String?
    private var voice = true
    private let simulated: Bool
    // Our own position marker (real GPS and simulation alike): a blue navigation
    // arrow like Apple Maps instead of the round user-location dot.
    private let puck = MKPointAnnotation()
    private weak var puckView: NavigationPuckView?
    /// Vertical position of the vehicle inside the free map area (0 = top, 1 = bottom).
    /// Lower than the centre so more of the road ahead is visible.
    static let positionAnchor: CGFloat = 0.75

    init(route: NativeRoute, voiceEnabled: Bool, simulated: Bool = false) {
        self.simulated = simulated
        self.route = route
        self.voice = voiceEnabled
        self.geometry = GPXTracker(points: route.points)!
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        map.frame = view.bounds; map.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        map.delegate = self
        map.showsUserLocation = false
        map.insetsLayoutMarginsFromSafeArea = false   // margins below are already in view coordinates
        map.showsCompass = false
        map.showsTraffic = true
        map.pointOfInterestFilter = .excludingAll
        map.preferredConfiguration = MKStandardMapConfiguration(elevationStyle: .realistic, emphasisStyle: .muted)
        view.addSubview(map)
        var coordinates = route.points.map { CLLocationCoordinate2D(latitude: $0[0],longitude: $0[1]) }
        routeBounds = MKPolyline(coordinates: &coordinates,count: coordinates.count).boundingMapRect
        drawRoute(split: 0)
        for (i,name) in route.stops.enumerated() {
            let p = route.stopCoordinates?.indices.contains(i) == true ? route.stopCoordinates![i] : geometry.coordinate(at: route.offsets[i])
            guard p.count == 2, p.allSatisfy(\.isFinite) else { continue }
            let pin = MKPointAnnotation(); pin.coordinate = CLLocationCoordinate2D(latitude:p[0],longitude:p[1]); pin.title = name
            stopAnnotations.append(pin)
        }
        map.addAnnotations(stopAnnotations)
        symbol.image = UIImage(systemName:"arrow.up"); symbol.tintColor = .white
        symbol.contentMode = .scaleAspectFit
        symbol.widthAnchor.constraint(equalToConstant:36).isActive = true
        instruction.font = UIFontMetrics(forTextStyle:.title2).scaledFont(for:.systemFont(ofSize:25,weight:.semibold),maximumPointSize:34); instruction.adjustsFontForContentSizeCategory = true; instruction.numberOfLines = 3; instruction.textColor = .white
        // long instructions and big text sizes: smaller letters rather than "Alla pros…"
        instruction.adjustsFontSizeToFitWidth = true; instruction.minimumScaleFactor = 0.6; instruction.lineBreakMode = .byTruncatingTail
        instruction.text = route.turns.contains(where: { $0.verifiedRoad == true }) ? "Segui il percorso ufficiale" : "Manovre stradali non disponibili"
        turnDistance.font = UIFontMetrics(forTextStyle:.largeTitle).scaledFont(for:.systemFont(ofSize:36,weight:.bold),maximumPointSize:46); turnDistance.adjustsFontForContentSizeCategory = true; turnDistance.textColor = .white
        turnDistance.adjustsFontSizeToFitWidth = true; turnDistance.minimumScaleFactor = 0.5
        turnDistance.text = "Attesa GPS"
        let repeatButton = UIButton(type:.system); repeatButton.setImage(UIImage(systemName:"arrow.counterclockwise.circle.fill"),for:.normal); repeatButton.tintColor = .white
        repeatButton.accessibilityLabel = "Ripeti indicazione"; repeatButton.accessibilityIdentifier = "repeatCue"; touchTarget(repeatButton); repeatButton.addTarget(self,action:#selector(repeatCue),for:.touchUpInside)
        let text = UIStackView(arrangedSubviews:[turnDistance,instruction]); text.axis = .vertical; text.spacing = 5
        text.setContentCompressionResistancePriority(.defaultLow,for:.horizontal)
        let top = UIStackView(arrangedSubviews:[symbol,text]); top.spacing = 12; top.alignment = .center
        topPanel = panel(top,dark:true,trailing:repeatButton)
        topPanel.accessibilityIdentifier = "instructionPanel"
        view.addSubview(topPanel)
        let label = UILabel(); label.text = "PROSSIMA FERMATA"; label.font = .systemFont(ofSize:12,weight:.bold); label.textColor = .secondaryLabel
        stopName.text = route.stops.first ?? "Solo percorso GPX"; stopName.font = UIFontMetrics(forTextStyle:.title2).scaledFont(for:.systemFont(ofSize:24,weight:.bold),maximumPointSize:34); stopName.adjustsFontForContentSizeCategory = true; stopName.numberOfLines = 2
        stopName.adjustsFontSizeToFitWidth = true; stopName.minimumScaleFactor = 0.6; stopName.lineBreakMode = .byTruncatingTail
        stopDistance.font = .monospacedDigitSystemFont(ofSize:19,weight:.semibold); stopDistance.textColor = .systemBlue
        status.font = UIFontMetrics(forTextStyle:.footnote).scaledFont(for:.systemFont(ofSize:13,weight:.medium),maximumPointSize:22); status.adjustsFontForContentSizeCategory = true; status.textColor = .secondaryLabel; status.numberOfLines = 2
        status.text = "GPX ufficiale · GPS in primo piano"
        let end = UIButton(type:.system); end.setTitle("Termina",for:.normal); end.tintColor = .systemRed; end.accessibilityIdentifier = "endNavigation"; touchTarget(end,width:78); end.addTarget(self,action:#selector(finish),for:.touchUpInside)
        let sound = UIButton(type:.system); sound.setImage(UIImage(systemName:voice ? "speaker.wave.2.fill" : "speaker.slash.fill"),for:.normal); sound.accessibilityLabel = "Attiva o disattiva annunci"; sound.accessibilityIdentifier = "toggleVoice"; touchTarget(sound); sound.addTarget(self,action:#selector(toggleVoice(_:)),for:.touchUpInside)
        let center = UIButton(type:.system); center.setImage(UIImage(systemName:"location.fill"),for:.normal); center.accessibilityLabel = "Centra GPS"; center.accessibilityIdentifier = "recenter"; touchTarget(center); center.addTarget(self,action:#selector(recenter),for:.touchUpInside)
        let compass = MKCompassButton(mapView:map); compass.compassVisibility = .visible
        compass.accessibilityLabel = "Orienta a nord"; compass.accessibilityIdentifier = "compass"; touchTarget(compass)
        var footer: [UIView] = [end]
        if let alternativeTitle {
            var config = UIButton.Configuration.plain()
            config.title = "⇄ " + alternativeTitle
            // Plain blue text, like the distance to the terminus.
            config.baseForegroundColor = .systemBlue
            config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = .systemFont(ofSize:17,weight:.semibold); return a }
            let swap = UIButton(configuration: config)
            swap.accessibilityIdentifier = "switchRoute"; swap.accessibilityLabel = "Passa a: " + alternativeTitle
            // Width from the title (one line): a fixed 44 pt squeezed it into a column of letters.
            config.titleLineBreakMode = .byTruncatingTail
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 10, bottom: 0, trailing: 10)
            swap.configuration = config
            swap.titleLabel?.numberOfLines = 1
            swap.translatesAutoresizingMaskIntoConstraints = false
            NSLayoutConstraint.activate([
                swap.heightAnchor.constraint(equalToConstant: 44),
                swap.widthAnchor.constraint(greaterThanOrEqualToConstant: 44)
            ])
            swap.setContentHuggingPriority(.required, for: .horizontal)
            swap.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)
            swap.addTarget(self, action: #selector(switchRoute), for: .touchUpInside)
            footer.append(swap)
        }
        // "Fermate": all the stops of the trip, grouped by town; a tap shows the stop on the map.
        // In the bottom bar; on lines with a detour switch (no room left on a 320 pt
        // iPhone) it is an icon beside "PROSSIMA FERMATA".
        var listButton: UIButton?
        if route.stops.count > 1 {
            var config = UIButton.Configuration.plain()
            config.image = UIImage(systemName:"list.bullet")
            config.imagePadding = 5
            config.baseForegroundColor = .systemBlue
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 8)
            if alternativeTitle == nil {
                config.title = "Fermate"
                config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = .systemFont(ofSize:17,weight:.semibold); return a }
            }
            let list = UIButton(configuration: config)
            list.accessibilityIdentifier = "stopsButton"; list.accessibilityLabel = "Elenco fermate"
            list.translatesAutoresizingMaskIntoConstraints = false
            list.heightAnchor.constraint(equalToConstant: 44).isActive = true
            list.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            list.setContentHuggingPriority(.required, for: .horizontal)
            list.setContentCompressionResistancePriority(.required, for: .horizontal)
            list.addTarget(self, action: #selector(showStops), for: .touchUpInside)
            listButton = list
            if alternativeTitle == nil { footer.append(list) }
        }
        let buttons = UIStackView(arrangedSubviews:footer + [UIView(),sound,center]); buttons.spacing = 4; buttons.alignment = .center
        end.setContentCompressionResistancePriority(.required,for:.horizontal)
        let attribution = UILabel(); attribution.text = "GPX Academy · manovre © OpenStreetMap contributors"; attribution.font = .systemFont(ofSize:10); attribution.textColor = .secondaryLabel; attribution.numberOfLines = 2
        roadStatus.font = UIFont.preferredFont(forTextStyle: .footnote)
        roadStatus.adjustsFontForContentSizeCategory = true
        roadStatus.numberOfLines = 2
        roadStatus.textColor = .label
        roadStatus.isHidden = true
        let info = UILabel(); info.text = routeInfo; info.isHidden = (routeInfo ?? "").isEmpty
        info.font = .systemFont(ofSize:13,weight:.bold); info.textColor = .systemBlue; info.textAlignment = .right
        info.lineBreakMode = .byTruncatingTail; info.accessibilityIdentifier = "routeInfo"
        info.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        label.setContentCompressionResistancePriority(.required, for: .horizontal)
        let header = UIStackView(arrangedSubviews:[label,info]); header.spacing = 8; header.alignment = .firstBaseline
        if alternativeTitle != nil, let listButton { header.alignment = .center; header.addArrangedSubview(listButton) }
        let bottom = UIStackView(arrangedSubviews:[header,stopName,stopDistance,roadStatus,status,attribution]); bottom.axis = .vertical; bottom.spacing = 8
        bottomPanel = panel(bottom,dark:false,footer:buttons); bottomPanel.accessibilityIdentifier = "stopPanel"; view.addSubview(bottomPanel); view.addSubview(compass)
        let safe = view.safeAreaLayoutGuide
        speedSign.translatesAutoresizingMaskIntoConstraints = false
        speedSign.accessibilityIdentifier = "speedLimitSign"
        speedSign.isAccessibilityElement = true
        speedSign.textAlignment = .center
        speedSign.font = .monospacedDigitSystemFont(ofSize:19,weight:.bold)
        speedSign.textColor = .black
        speedSign.backgroundColor = .white
        speedSign.layer.cornerRadius = 23
        speedSign.layer.borderWidth = 4
        speedSign.layer.borderColor = UIColor(red:0.83,green:0.10,blue:0.13,alpha:1).cgColor
        speedSign.clipsToBounds = true
        speedSign.isHidden = true
        view.addSubview(speedSign)
        ticketButton.translatesAutoresizingMaskIntoConstraints = false
        ticketButton.setImage(TicketSheetView.calculatorImage(color: .black), for: .normal)
        ticketButton.tintColor = UIColor(red: 0.04, green: 0.43, blue: 0.31, alpha: 1)
        ticketButton.backgroundColor = .systemBackground.withAlphaComponent(0.94)
        ticketButton.layer.cornerRadius = 23
        ticketButton.layer.shadowColor = UIColor.black.cgColor; ticketButton.layer.shadowOpacity = 0.2
        ticketButton.layer.shadowRadius = 5; ticketButton.layer.shadowOffset = CGSize(width: 0, height: 2)
        ticketButton.accessibilityLabel = "Calcola biglietto a bordo"
        ticketButton.accessibilityIdentifier = "ticketButton"
        ticketButton.addTarget(self, action: #selector(toggleTicketSheet), for: .touchUpInside)
        ticketButton.isHidden = tickets == nil
        view.addSubview(ticketButton)

        NSLayoutConstraint.activate([
            topPanel.topAnchor.constraint(equalTo:safe.topAnchor,constant:8),
            topPanel.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:12),
            topPanel.heightAnchor.constraint(greaterThanOrEqualToConstant:72),
            bottomPanel.bottomAnchor.constraint(equalTo:safe.bottomAnchor,constant:-8),
            bottomPanel.leadingAnchor.constraint(equalTo:topPanel.leadingAnchor),
            bottomPanel.widthAnchor.constraint(equalTo:topPanel.widthAnchor),
            compass.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-12),
            speedSign.trailingAnchor.constraint(equalTo:compass.leadingAnchor,constant:-8),
            speedSign.centerYAnchor.constraint(equalTo:compass.centerYAnchor),
            speedSign.widthAnchor.constraint(equalToConstant:46),
            speedSign.heightAnchor.constraint(equalTo:speedSign.widthAnchor),
            ticketButton.widthAnchor.constraint(equalTo:speedSign.widthAnchor),
            ticketButton.heightAnchor.constraint(equalTo:speedSign.heightAnchor),
            ticketButton.centerYAnchor.constraint(equalTo:compass.centerYAnchor)
        ])
        ticketPortrait = [ticketButton.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:12)]
        ticketLandscape = [ticketButton.leadingAnchor.constraint(equalTo:topPanel.trailingAnchor,constant:12)]
        portraitConstraints = [
            topPanel.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-12),
            topPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.42),
            bottomPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.48),
            bottomPanel.topAnchor.constraint(greaterThanOrEqualTo:topPanel.bottomAnchor,constant:60),
            compass.bottomAnchor.constraint(equalTo:bottomPanel.topAnchor,constant:-9)
        ]
        let columnWidth = topPanel.widthAnchor.constraint(equalTo:safe.widthAnchor,multiplier:0.38)
        columnWidth.priority = UILayoutPriority(999)
        landscapeConstraints = [
            columnWidth,
            topPanel.widthAnchor.constraint(greaterThanOrEqualToConstant:210),
            topPanel.widthAnchor.constraint(lessThanOrEqualToConstant:280),
            topPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.42),
            bottomPanel.topAnchor.constraint(greaterThanOrEqualTo:topPanel.bottomAnchor,constant:8),
            compass.bottomAnchor.constraint(equalTo:safe.bottomAnchor,constant:-12)
        ]
        // MapKit installs its own recognizers on internal subviews. Observe gestures
        // independently and simultaneously, without stealing map scrolling/zooming.
        for recognizer in [UIPanGestureRecognizer(target:self,action:#selector(mapGesture(_:))),
                           UIPinchGestureRecognizer(target:self,action:#selector(mapGesture(_:))),
                           UIRotationGestureRecognizer(target:self,action:#selector(mapGesture(_:)))] {
            recognizer.delegate = self; recognizer.cancelsTouchesInView = false
            map.addGestureRecognizer(recognizer)
        }
    }

    private func touchTarget(_ button: UIView,width:CGFloat = 44) {
        button.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(equalToConstant:width),
            button.heightAnchor.constraint(equalToConstant:44)
        ])
    }

    // Text scrolls if space is limited. The footer and repeat button stay visible.
    private func panel(_ content: UIView,dark: Bool,trailing: UIButton? = nil,footer: UIView? = nil) -> UIView {
        let panel = UIVisualEffectView(effect:UIBlurEffect(style:dark ? .systemChromeMaterialDark : .systemMaterial))
        panel.translatesAutoresizingMaskIntoConstraints = false; panel.layer.cornerRadius = 24; panel.clipsToBounds = true
        if dark { panel.contentView.backgroundColor = UIColor(red:0.03,green:0.19,blue:0.12,alpha:0.8) }
        let scroll = UIScrollView(); scroll.translatesAutoresizingMaskIntoConstraints = false
        scroll.contentInsetAdjustmentBehavior = .never; scroll.showsVerticalScrollIndicator = true
        panel.contentView.addSubview(scroll)
        content.translatesAutoresizingMaskIntoConstraints = false; scroll.addSubview(content)
        let naturalHeight = scroll.heightAnchor.constraint(equalTo:content.heightAnchor); naturalHeight.priority = .defaultHigh
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo:panel.contentView.topAnchor,constant:12),
            scroll.leadingAnchor.constraint(equalTo:panel.contentView.leadingAnchor,constant:12),
            content.topAnchor.constraint(equalTo:scroll.contentLayoutGuide.topAnchor),
            content.bottomAnchor.constraint(equalTo:scroll.contentLayoutGuide.bottomAnchor),
            content.leadingAnchor.constraint(equalTo:scroll.contentLayoutGuide.leadingAnchor),
            content.trailingAnchor.constraint(equalTo:scroll.contentLayoutGuide.trailingAnchor),
            content.widthAnchor.constraint(equalTo:scroll.frameLayoutGuide.widthAnchor), naturalHeight
        ])
        if let trailing {
            panel.contentView.addSubview(trailing)
            NSLayoutConstraint.activate([
                trailing.trailingAnchor.constraint(equalTo:panel.contentView.trailingAnchor,constant:-12),
                trailing.centerYAnchor.constraint(equalTo:panel.contentView.centerYAnchor),
                scroll.trailingAnchor.constraint(equalTo:trailing.leadingAnchor,constant:-8)
            ])
        } else { scroll.trailingAnchor.constraint(equalTo:panel.contentView.trailingAnchor,constant:-12).isActive = true }
        if let footer {
            footer.translatesAutoresizingMaskIntoConstraints = false; panel.contentView.addSubview(footer)
            NSLayoutConstraint.activate([
                footer.topAnchor.constraint(equalTo:scroll.bottomAnchor,constant:10),
                footer.bottomAnchor.constraint(equalTo:panel.contentView.bottomAnchor,constant:-12),
                footer.leadingAnchor.constraint(equalTo:panel.contentView.leadingAnchor,constant:12),
                footer.trailingAnchor.constraint(equalTo:panel.contentView.trailingAnchor,constant:-12)
            ])
        } else { scroll.bottomAnchor.constraint(equalTo:panel.contentView.bottomAnchor,constant:-12).isActive = true }
        return panel
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        let isLandscape = view.bounds.width > view.bounds.height
        guard landscape != isLandscape else { return }
        closeTicketSheet()   // its constraints belong to the previous orientation
        NSLayoutConstraint.deactivate(portraitConstraints + landscapeConstraints + ticketPortrait + ticketLandscape)
        NSLayoutConstraint.activate(isLandscape ? landscapeConstraints + ticketLandscape : portraitConstraints + ticketPortrait)
        landscape = isLandscape
    }

    // MapKit draws its legal label ("Legale" / Apple Mappe) at the bottom-left of the
    // map's layout margins. Keep it beside the ticket button and vertically centred on
    // it; the camera itself uses `cameraViewport`, so these margins only move ornaments.
    private var cameraMargins = UIEdgeInsets.zero
    private var legalLift: CGFloat = 0
    private func applyOrnamentMargins() {
        var ornaments = cameraMargins
        if !ticketButton.isHidden {
            ornaments.left = max(ornaments.left, ticketButton.frame.maxX + 6)
            ornaments.bottom = max(0, ornaments.bottom + legalLift)
        }
        if map.layoutMargins != ornaments { map.layoutMargins = ornaments }
    }
    /// The legal label is MapKit's own view: measure where it ended up and correct.
    private func alignLegalLabel() {
        guard !ticketButton.isHidden, !ticketButton.frame.isEmpty else { return }
        map.layoutIfNeeded()
        func all(_ v: UIView) -> [UIView] { v.subviews.flatMap { [$0] + all($0) } }
        let candidates = all(map).filter { v in
            let name = String(describing: type(of: v))
            return (name.contains("Attribution") || name.contains("Legal")) && !v.isHidden && v.alpha > 0.01 && !v.bounds.isEmpty
        }.map { ($0, $0.convert($0.bounds, to: view)) }
        // The lowest-left one is the label beside the button.
        guard let label = candidates.min(by: { $0.1.maxY == $1.1.maxY ? $0.1.minX < $1.1.minX : $0.1.maxY > $1.1.maxY })?.1,
              label.height < 60 else { return }
        let delta = label.midY - ticketButton.frame.midY   // > 0: label below the button
        guard abs(delta) > 0.5 else { return }
        legalLift = min(60, max(-60, legalLift + delta))
        applyOrnamentMargins()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        defer { DispatchQueue.main.async { [weak self] in self?.alignLegalLabel() } }
        let safe = view.safeAreaLayoutGuide.layoutFrame
        let left = landscape == true ? topPanel.frame.maxX + 8 : safe.minX + 8
        let top = landscape == true ? safe.minY + 8 : topPanel.frame.maxY + 8
        let bottom = landscape == true ? safe.maxY - 8 : bottomPanel.frame.minY - 8
        let viewport = CGRect(x:left,y:top,width:safe.maxX-8-left,height:bottom-top)
        guard viewport.width > 0, viewport.height > 0, cameraViewport != viewport else { return }
        let initialLayout = cameraViewport.isEmpty
        cameraViewport = viewport
        let margins = UIEdgeInsets(top:viewport.minY,left:viewport.minX,
                                   bottom:map.bounds.maxY-viewport.maxY,right:map.bounds.maxX-viewport.maxX)
        cameraMargins = margins
        applyOrnamentMargins()
        if initialLayout && fix == nil {
            map.setVisibleMapRect(routeBounds,edgePadding:margins,animated:false)
        }
        updateCamera()
    }
    /// Route split at the vehicle: driven part (faint) and part to drive (on top), so a
    /// line passing twice on the same road shows where to go next.
    private var drivenLine: MKPolyline?
    private var aheadLine: MKPolyline?
    private var arrowsOverlay: RouteArrowsOverlay?
    private var splitAlong = -1.0
    private func drawRoute(split along: Double) {
        let distances = geometry.distances
        guard let total = distances.last, route.points.count > 1 else { return }
        let at = min(max(0, along), total)
        let index = max(1, distances.firstIndex(where: { $0 >= at }) ?? distances.count - 1)
        let cutPoint = geometry.coordinate(at: at)
        let cut = CLLocationCoordinate2D(latitude: cutPoint[0], longitude: cutPoint[1])
        let coordinate = { (p: [Double]) in CLLocationCoordinate2D(latitude: p[0], longitude: p[1]) }
        var driven = route.points[0..<index].map(coordinate) + [cut]
        var ahead = [cut] + route.points[index...].map(coordinate)
        let newDriven: MKPolyline? = at > 0 ? DrivenPolyline(coordinates: &driven, count: driven.count) : nil
        let newAhead = MKPolyline(coordinates: &ahead, count: ahead.count)
        if let newDriven { map.addOverlay(newDriven, level: .aboveRoads) }
        map.addOverlay(newAhead, level: .aboveRoads)
        // Arrows of the fork just ahead only, above the line and never on the driven part.
        let newArrows = RouteArrowsOverlay(RouteArrows.visible(route.arrows ?? [], along: at))
        if let newArrows { map.addOverlay(newArrows, level: .aboveRoads) }
        if let drivenLine { map.removeOverlay(drivenLine) }
        if let aheadLine { map.removeOverlay(aheadLine) }
        if let arrowsOverlay { map.removeOverlay(arrowsOverlay) }
        drivenLine = newDriven; aheadLine = newAhead; arrowsOverlay = newArrows; splitAlong = at
    }

    func location(_ location: CLLocation) {
        fix = location
        puck.coordinate = location.coordinate
        if !map.annotations.contains(where: { $0 === puck }) { map.addAnnotation(puck) }
        refreshHeading()
        updateCamera()
        orientPuck()
    }
    func message(_ message: String) { status.text = message }
    func update(along:Double,deviation:Double,stop:Int,reliable:Bool) {
        if reliable, abs(along - splitAlong) >= 15 { drawRoute(split: along) }
        if reliable { cameraAlong = along }
        let shown = speedSign.isHidden ? nil : speedSign.text.flatMap { Int($0) }
        let limit = reliable ? fix.flatMap {
            route.speedLimit(at: along, accuracy: $0.horizontalAccuracy, deviation: deviation, keeping: shown)
        } : nil
        speedSign.text = limit.map { String($0) }
        speedSign.accessibilityLabel = limit.map { "Limite di velocità \($0) chilometri orari" }
        speedSign.isHidden = limit == nil
        var roadDetails: [String] = []
        if reliable, deviation < 45 {
            if let index = route.nextCamera(at: along, within: 350), let camera = route.roadCameras?[index] {
                roadDetails.append("\(camera.title) · \(distance(camera.at - along))")
            }
        }
        roadStatus.text = roadDetails.joined(separator: "\n")
        roadStatus.isHidden = roadDetails.isEmpty
        progress = along; self.reliable = reliable
        refreshHeading()
        defer { orientPuck() }
        if !reliable {
            instruction.text = deviation > 85 ? "Fuori dal percorso ufficiale" : "Verifica posizione GPS"
            turnDistance.text = "Annunci sospesi"; symbol.image = UIImage(systemName:"exclamationmark.triangle")
            updateCamera()
            return
        }
        if let next = route.nextTurn(at: along) {
            turnDistance.text = distance(max(0,next.at-along))
            instruction.text = next.text
            symbol.image = UIImage(systemName: next.kind == "roundabout" ? "arrow.triangle.2.circlepath" : next.side == "sinistra" ? "arrow.turn.up.left" : "arrow.turn.up.right") ?? UIImage(systemName:"arrow.up")
        } else {
            instruction.text = route.supportsGuidance(at: along) ? "Segui il GPX ufficiale" : "Manovre non disponibili qui: segui il GPX ufficiale"
            turnDistance.text = route.supportsGuidance(at: along) ? distance(geometry.distances.last!-along) : "Tratto non coperto"
            symbol.image = UIImage(systemName:"arrow.up")
        }
        nextStop = stop
        if stop < route.stops.count {
            stopName.text = route.stops[stop]; stopDistance.text = distance(max(0,route.offsets[stop]-along))+" · fermata \(stop+1) di \(route.stops.count)"
        } else {
            stopName.text = route.stops.isEmpty ? "Solo percorso GPX" : "Capolinea raggiunto"
            stopDistance.text = distance(max(0,geometry.distances.last!-along))+" al termine"
        }
        updateCamera()
    }
    private func distance(_ m:Double) -> String { DistanceText.display(m) }
    /// Direction of travel: route bearing while matched, otherwise the GPS course.
    private func refreshHeading() {
        guard let fix else { return }
        if reliable {
            let a = geometry.coordinate(at:progress), b = geometry.coordinate(at:progress+40)
            if GPXTracker.metres(a,b) > 10 {
                let r = Double.pi/180, d = (b[1]-a[1])*r
                lastHeading = atan2(sin(d)*cos(b[0]*r),cos(a[0]*r)*sin(b[0]*r)-sin(a[0]*r)*cos(b[0]*r)*cos(d))/r
            }
        } else if fix.course >= 0 && fix.speed > 3 { lastHeading = fix.course }
    }
    private func orientPuck() {
        puckView?.orient(heading: lastHeading, mapHeading: map.camera.heading, pitch: map.camera.pitch)
    }
    private var cameraPitch: CGFloat = 55
    private var cameraAlong = -1.0
    /// 55° on the open road, flat (0°) from 60 m before a maneuver until it is done
    /// (70 m after a roundabout entry, 35 m after a turn), with a ramp from 220 m.
    static func maneuverPitch(turns: [NativeRoute.Turn], along: Double) -> CGFloat {
        guard along >= 0 else { return 55 }
        var pitch: CGFloat = 55
        for turn in turns {
            let after = turn.kind == "roundabout" ? 70.0 : 35.0
            let ahead = turn.at - along
            if ahead > 220 { continue }
            if ahead < -after { continue }
            let p: CGFloat = ahead <= 60 ? 0 : CGFloat((ahead - 60) / 160) * 55
            pitch = min(pitch, p)
        }
        return pitch
    }

    private func updateCamera() {
        guard following, let fix else { return }
        // Use actual GPS position; route bearing is only appropriate while matched.
        let heading = lastHeading
        // Near a turn or a roundabout the map goes flat (55° → 0°, seen from above, 2D):
        // buildings cannot hide the road and the roundabout shows all its exits. The camera
        // rises (650 → about 1000 m) to keep the road ahead in view. It never rotates
        // differently from the direction of travel, so exits keep their places.
        let wantedPitch = Self.maneuverPitch(turns: route.turns, along: cameraAlong)
        cameraPitch += max(-9, min(5, wantedPitch - cameraPitch))
        let camera = MKMapCamera(lookingAtCenter:fix.coordinate,fromDistance:650 + Double(55 - cameraPitch) * 6.5,pitch:cameraPitch,heading:heading)
        map.setCamera(camera,animated:false)
        guard !cameraViewport.isEmpty else { return }
        let anchor = CGPoint(x:cameraViewport.midX,y:cameraViewport.minY + cameraViewport.height * Self.positionAnchor)
        // Use the projected ground point so the offset also works with pitch and heading.
        let actual = map.convert(fix.coordinate,toPointTo:map)
        let underAnchor = map.convert(anchor,toCoordinateFrom:map)
        guard CLLocationCoordinate2DIsValid(underAnchor),
              hypot(actual.x-anchor.x,actual.y-anchor.y) > 1 else { return }
        let target = MKMapPoint(fix.coordinate), ground = MKMapPoint(underAnchor)
        let center = MKMapPoint(camera.centerCoordinate)
        camera.centerCoordinate = MKMapPoint(x:center.x+target.x-ground.x,y:center.y+target.y-ground.y).coordinate
        map.setCamera(camera,animated:false)
    }
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }
    @objc private func mapGesture(_ gesture: UIGestureRecognizer) {
        if gesture.state == .began || gesture.state == .changed { following = false }
    }
    @objc private func recenter() { map.removeAnnotation(shownStop); following = true; updateCamera() }
    @objc private func showStops() {
        guard presentedViewController == nil else { return }
        let list = StopsListViewController(names: route.stops, towns: route.stopTowns, offsets: route.offsets,
                                           progress: progress, next: nextStop, summary: route.stopsSummary)
        list.onSelect = { [weak self] index in self?.focusStop(index) }
        let nav = UINavigationController(rootViewController: list)
        if let sheet = nav.sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.prefersGrabberVisible = true
            sheet.prefersScrollingExpandsWhenScrolledToEdge = false
        }
        present(nav, animated: true)
    }
    /// The stop from the list on the map; the location button goes back to following the bus.
    private func focusStop(_ index: Int) {
        guard let coords = route.stopCoordinates, coords.indices.contains(index), coords[index].count == 2 else { return }
        let coordinate = CLLocationCoordinate2D(latitude: coords[index][0], longitude: coords[index][1])
        guard CLLocationCoordinate2DIsValid(coordinate) else { return }
        following = false
        shownStop.coordinate = coordinate
        shownStop.title = route.stops.indices.contains(index) ? route.stops[index] : "Fermata"
        if !map.annotations.contains(where: { $0 === shownStop }) { map.addAnnotation(shownStop) }
        map.setCamera(MKMapCamera(lookingAtCenter: coordinate, fromDistance: 700, pitch: 0, heading: map.camera.heading), animated: true)
        map.selectAnnotation(shownStop, animated: true)
        status.text = "Fermata sulla mappa · tocca la freccia per tornare alla tua posizione"
    }
    @objc private func repeatCue() { onRepeat?() }
    @objc private func switchRoute() { onSwitchRoute?() }

    /// Near the point where detour and normal GPX part: which one to follow.
    /// No answer within a minute: the current GPX stays.
    /// Detour question: a compact banner under the instruction panel, not a dialog in the middle
    /// of the map. With no answer it goes away by itself after 20 s and nothing changes.
    private var questionBanner: UIView?
    private var questionChange: (() -> Void)?
    static let questionSeconds: TimeInterval = 20
    func askAlternative(title: String, question: String, stay: String, change: String, onChange: (() -> Void)? = nil) {
        guard viewIfLoaded?.window != nil, topPanel != nil else { return }
        closeQuestion()
        questionChange = onChange ?? { [weak self] in self?.onSwitchRoute?() }
        let box = UIView(); box.translatesAutoresizingMaskIntoConstraints = false
        box.backgroundColor = .systemBackground; box.layer.cornerRadius = 18; box.clipsToBounds = true
        box.layer.borderWidth = 2; box.layer.borderColor = UIColor.systemOrange.cgColor
        box.accessibilityIdentifier = "detourQuestion"; box.accessibilityViewIsModal = false
        let head = UILabel(); head.text = title; head.font = .systemFont(ofSize:15,weight:.heavy); head.textColor = UIColor(red:0.64,green:0.31,blue:0,alpha:1)
        let text = UILabel(); text.text = question; text.numberOfLines = 2; text.font = .systemFont(ofSize:16,weight:.semibold)
        text.adjustsFontSizeToFitWidth = true; text.minimumScaleFactor = 0.7
        func button(_ title: String, filled: Bool, action: Selector) -> UIButton {
            let b = UIButton(type:.system); b.setTitle(title,for:.normal); b.titleLabel?.font = .systemFont(ofSize:16,weight:.bold)
            b.titleLabel?.adjustsFontSizeToFitWidth = true; b.titleLabel?.minimumScaleFactor = 0.7
            b.layer.cornerRadius = 12; b.backgroundColor = filled ? UIColor(red:0.76,green:0.25,blue:0.05,alpha:1) : .secondarySystemBackground
            b.setTitleColor(filled ? .white : .label,for:.normal); b.addTarget(self,action:action,for:.touchUpInside)
            b.heightAnchor.constraint(equalToConstant:48).isActive = true
            return b
        }
        let buttons = UIStackView(arrangedSubviews:[button(stay,filled:false,action:#selector(questionStay)),button(change,filled:true,action:#selector(questionChangeTapped))])
        buttons.spacing = 8; buttons.distribution = .fillEqually
        let bar = UIProgressView(progressViewStyle:.bar); bar.progressTintColor = .systemOrange; bar.progress = 1
        let stack = UIStackView(arrangedSubviews:[head,text,buttons,bar]); stack.axis = .vertical; stack.spacing = 8
        stack.translatesAutoresizingMaskIntoConstraints = false; box.addSubview(stack); view.addSubview(box)
        NSLayoutConstraint.activate([
            stack.topAnchor.constraint(equalTo:box.topAnchor,constant:12), stack.bottomAnchor.constraint(equalTo:box.bottomAnchor,constant:-8),
            stack.leadingAnchor.constraint(equalTo:box.leadingAnchor,constant:12), stack.trailingAnchor.constraint(equalTo:box.trailingAnchor,constant:-12),
            box.topAnchor.constraint(equalTo:topPanel.bottomAnchor,constant:8),
            box.leadingAnchor.constraint(equalTo:topPanel.leadingAnchor), box.trailingAnchor.constraint(equalTo:topPanel.trailingAnchor)
        ])
        questionBanner = box
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
        view.layoutIfNeeded()
        UIView.animate(withDuration:Self.questionSeconds, delay:0, options:[.curveLinear]) { bar.setProgress(0,animated:true) }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.questionSeconds) { [weak self, weak box] in
            if let box, self?.questionBanner === box { self?.closeQuestion() }
        }
    }
    @objc private func questionStay() { closeQuestion() }
    @objc private func questionChangeTapped() { let run = questionChange; closeQuestion(); run?() }
    private func closeQuestion() { questionBanner?.removeFromSuperview(); questionBanner = nil; questionChange = nil }
    @objc private func toggleVoice(_ sender:UIButton) { voice.toggle(); sender.setImage(UIImage(systemName:voice ? "speaker.wave.2.fill" : "speaker.slash.fill"),for:.normal); onVoiceToggle?(voice) }
    @objc private func finish() { onEnd?(); dismiss(animated:true) }
    @objc private func toggleTicketSheet() {
        if ticketSheet != nil { closeTicketSheet(); return }
        guard let data = tickets else { return }
        let sheet = TicketSheetView(data: data)
        sheet.onClose = { [weak self] in self?.closeTicketSheet() }
        sheet.onLineChange = { [weak self, weak sheet] in
            guard let fix = self?.fix else { return }
            sheet?.suggestBoarding(latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude)
        }
        if let fix { sheet.suggestBoarding(latitude: fix.coordinate.latitude, longitude: fix.coordinate.longitude) }
        view.addSubview(sheet)
        let safe = view.safeAreaLayoutGuide
        let aboveTools = sheet.bottomAnchor.constraint(equalTo: ticketButton.bottomAnchor)
        aboveTools.priority = UILayoutPriority(730)   // gives way (down over the stop panel) on short screens
        let width = sheet.widthAnchor.constraint(equalToConstant: 420); width.priority = .defaultLow
        var constraints = [aboveTools, width,
            sheet.bottomAnchor.constraint(lessThanOrEqualTo: safe.bottomAnchor, constant: -8),
            sheet.trailingAnchor.constraint(lessThanOrEqualTo: safe.trailingAnchor, constant: -12),
            sheet.leadingAnchor.constraint(equalTo: landscape == true ? topPanel.trailingAnchor : safe.leadingAnchor, constant: 12)]
        if landscape == true {
            constraints.append(sheet.topAnchor.constraint(greaterThanOrEqualTo: safe.topAnchor, constant: 8))
        } else {
            constraints.append(sheet.topAnchor.constraint(greaterThanOrEqualTo: topPanel.bottomAnchor, constant: 8))
            constraints.append(sheet.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12))
        }
        NSLayoutConstraint.activate(constraints)
        ticketSheet = sheet
        ticketButton.layer.borderWidth = 3
        ticketButton.layer.borderColor = ticketButton.tintColor.cgColor
        UIAccessibility.post(notification: .layoutChanged, argument: sheet)
    }
    private func closeTicketSheet() {
        ticketSheet?.removeFromSuperview(); ticketSheet = nil
        ticketButton.layer.borderWidth = 0
    }
    func mapView(_ mapView:MKMapView,rendererFor overlay:MKOverlay) -> MKOverlayRenderer {
        if overlay is RouteArrowsOverlay { return RouteArrowsRenderer(overlay:overlay) }
        let renderer = MKPolylineRenderer(overlay:overlay); renderer.lineCap = .round; renderer.lineJoin = .round
        // Part already driven: faint, under the part still to drive.
        if overlay is DrivenPolyline { renderer.strokeColor = UIColor.systemBlue.withAlphaComponent(0.22); renderer.lineWidth = 7 }
        else { renderer.strokeColor = .systemBlue; renderer.lineWidth = 8 }
        return renderer
    }
    func mapView(_ mapView:MKMapView,viewFor annotation:MKAnnotation) -> MKAnnotationView? {
        guard !(annotation is MKUserLocation) else { return nil }
        if annotation === puck {
            let view = (mapView.dequeueReusableAnnotationView(withIdentifier: NavigationPuckView.identifier) as? NavigationPuckView)
                ?? NavigationPuckView(annotation: annotation, reuseIdentifier: NavigationPuckView.identifier)
            view.annotation = annotation
            view.accessibilityLabel = simulated ? "Posizione simulata" : "Posizione attuale"
            puckView = view
            orientPuck()
            return view
        }
        if annotation === shownStop {
            let pin = MKMarkerAnnotationView(annotation:annotation,reuseIdentifier:"shownStop"); pin.markerTintColor = .systemOrange
            pin.glyphImage = UIImage(systemName:"bus.fill"); pin.canShowCallout = true; pin.displayPriority = .required; return pin
        }
        let pin = MKMarkerAnnotationView(annotation:annotation,reuseIdentifier:"stop"); pin.markerTintColor = .systemBlue; pin.glyphImage = UIImage(systemName:"bus.fill"); pin.canShowCallout = true; pin.displayPriority = .defaultLow; return pin
    }
    // Keep the arrow pointing along the road while the driver rotates or tilts the map.
    func mapViewDidChangeVisibleRegion(_ mapView: MKMapView) { orientPuck() }
}

/// Blue navigation arrow with a white outline, lying on the road like the Apple Maps puck.
final class NavigationPuckView: MKAnnotationView {
    static let identifier = "navigationPuck"
    private static let size: CGFloat = 54
    private let arrow = UIImageView(image: NavigationPuckView.arrowImage)

    static let arrowImage: UIImage = {
        let side = NavigationPuckView.size
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { context in
            let path = UIBezierPath()
            path.move(to: CGPoint(x: side * 0.5, y: side * 0.10))
            path.addLine(to: CGPoint(x: side * 0.84, y: side * 0.86))
            path.addLine(to: CGPoint(x: side * 0.5, y: side * 0.69))
            path.addLine(to: CGPoint(x: side * 0.16, y: side * 0.86))
            path.close()
            path.lineJoinStyle = .round
            path.lineWidth = 7
            context.cgContext.setShadow(offset: CGSize(width: 0, height: 1.5), blur: 5,
                                        color: UIColor.black.withAlphaComponent(0.35).cgColor)
            UIColor.white.setStroke(); path.stroke()
            context.cgContext.setShadow(offset: .zero, blur: 0, color: nil)
            UIColor(red: 0.0, green: 0.48, blue: 1.0, alpha: 1).setFill(); path.fill()
        }
    }()

    override init(annotation: MKAnnotation?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        frame = CGRect(x: 0, y: 0, width: Self.size, height: Self.size)
        arrow.frame = bounds
        addSubview(arrow)
        canShowCallout = false
        isAccessibilityElement = true
        accessibilityIdentifier = "navigationArrow"
        displayPriority = .required
        zPriority = .max
        collisionMode = .circle
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    /// Rotates the arrow towards the direction of travel and lays it on the tilted map.
    func orient(heading: CLLocationDirection, mapHeading: CLLocationDirection, pitch: CGFloat) {
        let angle = CGFloat((heading - mapHeading) * .pi / 180)
        var perspective = CATransform3DIdentity
        perspective.m34 = -1 / 500
        let tilt = CATransform3DMakeRotation(min(max(pitch, 0), 60) * .pi / 180 * 0.8, 1, 0, 0)
        arrow.layer.transform = CATransform3DConcat(CATransform3DConcat(CATransform3DMakeRotation(angle, 0, 0, 1), tilt), perspective)
    }
}

/// The part of the route already driven (drawn faint).
final class DrivenPolyline: MKPolyline {}
