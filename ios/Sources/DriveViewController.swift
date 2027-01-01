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
    // "Biglietti", one of the three big buttons of the stop panel: on-board ticket calculator.
    private var ticketButton = UIButton(type: .system)
    // v2 drive screen: next thing to do, stop time, current speed, night colours.
    private let nextEvent = UILabel()
    private let nextEventBox = UIView()
    private let stopTime = UILabel()
    // On time green, late red, early orange: readable on the light and on the night panel.
    private static let lateColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.973, green: 0.443, blue: 0.443, alpha: 1) : UIColor(red: 0.784, green: 0.118, blue: 0.118, alpha: 1) }
    private static let earlyColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.984, green: 0.671, blue: 0.235, alpha: 1) : UIColor(red: 0.749, green: 0.314, blue: 0, alpha: 1) }
    private let speedNow = UILabel()
    private var speedUnit: UILabel?
    private let speedBox = UIView()
    private var switchPortrait: [NSLayoutConstraint] = []
    private var switchLandscape: [NSLayoutConstraint] = []
    private var night: Bool?
    private var bigButtons: [(button: UIButton, title: String, height: NSLayoutConstraint)] = []
    private var endButton: UIButton?
    private var endCompactWidth: NSLayoutConstraint?
    private var speedRowLeading = NSLayoutConstraint()
    /// Speed alone: same margin on both sides, so the number sits in the middle of the circle.
    private func updateSpeedBox() {
        speedBox.isHidden = speedSign.isHidden && speedNow.isHidden
        speedRowLeading.constant = speedSign.isHidden ? 14 : 4
    }
    private var attributionLabel: UILabel?
    private var footerStack: UIStackView?
    private weak var actionsStack: UIStackView?
    /// Landscape: the panel column is narrow, so the footer is one row of icons (44 pt).
    private func applyCompact(_ compact: Bool) {
        for item in bigButtons {
            var c = item.button.configuration
            c?.title = compact ? nil : item.title
            c?.imagePlacement = compact ? .leading : .top
            item.button.configuration = c
            item.button.accessibilityLabel = item.button.accessibilityLabel ?? item.title
            item.height.constant = compact ? 44 : 60
        }
        if var c = endButton?.configuration {
            c.title = compact ? nil : spec.text("drive.end","Termina corsa"); c.imagePadding = compact ? 0 : 6
            c.contentInsets = compact ? .zero : NSDirectionalEdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 12)
            endButton?.configuration = c
        }
        endCompactWidth?.isActive = compact
        attributionLabel?.isHidden = compact
        footerStack?.axis = compact ? .horizontal : .vertical
        footerStack?.spacing = compact ? 4 : 8
        actionsStack?.spacing = compact ? 3 : 8   // four icons and "Termina" in the narrow column
        // The new titles change the buttons' natural width: apply them now, not at the next
        // layout (otherwise "Termina corsa" stays a narrow icon after landscape → portrait).
        for b in bigButtons.map(\.button) + [endButton].compactMap({ $0 }) { b.updateConfiguration(); b.invalidateIntrinsicContentSize() }
        footerStack?.setNeedsLayout()
        DispatchQueue.main.async { [weak self] in self?.view.setNeedsLayout(); self?.view.layoutIfNeeded() }
    }
    /// Deviation from the timetable measured at the last stop passed (real GPS only).
    private var stopDelay: Int?
    private var lastStop = -1
    private var departureMeasured = false
    static let orange = UIColor(red:1,green:0.55,blue:0,alpha:1)
    static let orangeText = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red:1,green:0.70,blue:0.36,alpha:1) : UIColor(red:0.64,green:0.31,blue:0,alpha:1) }
    static let slate = UIColor { $0.userInterfaceStyle == .dark ? .black : UIColor(red:0.06,green:0.09,blue:0.16,alpha:1) }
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
    /// Texts, colours, sizes and buttons decided by the shared part of the app.
    private let spec = ScreenSpec.current
    /// A big button this build does not know: the page answers (LineaDrive in avvio.js).
    var onAction: ((String) -> Void)?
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
    /// Passengers: bells on the stops and "Dove va?" (sequence, action, text → web layer).
    var pins = StopPins()
    var onWhere: ((Int, String, String) -> Void)?
    var alongNow: Double { progress }
    var stopNow: Int { nextStop }
    var delayNow: Int { stopDelay ?? 0 }
    private weak var whereSheet: WhereViewController?
    private var picking: (sheet: WhereViewController, bar: UIView, tap: UITapGestureRecognizer)?
    private let pinChip = UILabel()
    private let pinChipBox = UIView()
    private var pinBanner: UIView?
    private let pinNotice = UILabel()
    private var pinBannerTop: NSLayoutConstraint?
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
        symbol.widthAnchor.constraint(equalToConstant:44).isActive = true
        instruction.font = UIFontMetrics(forTextStyle:.title2).scaledFont(for:.systemFont(ofSize:spec.size("instruction",21),weight:.semibold),maximumPointSize:spec.size("instruction",21)*10/7); instruction.adjustsFontForContentSizeCategory = true; instruction.numberOfLines = 3; instruction.textColor = .white
        // long instructions and big text sizes: smaller letters rather than "Alla pros…"
        instruction.adjustsFontSizeToFitWidth = true; instruction.minimumScaleFactor = 0.6; instruction.lineBreakMode = .byTruncatingTail
        instruction.text = route.turns.contains(where: { $0.verifiedRoad == true }) ? spec.text("drive.follow","Segui il percorso ufficiale") : spec.text("drive.noTurns","Manovre stradali non disponibili")
        turnDistance.font = UIFontMetrics(forTextStyle:.largeTitle).scaledFont(for:.systemFont(ofSize:spec.size("distance",40),weight:.heavy),maximumPointSize:spec.size("distance",40)*1.25); turnDistance.adjustsFontForContentSizeCategory = true; turnDistance.textColor = .white
        turnDistance.adjustsFontSizeToFitWidth = true; turnDistance.minimumScaleFactor = 0.5
        turnDistance.text = spec.text("drive.wait","Attesa GPS")
        let text = UIStackView(arrangedSubviews:[turnDistance,instruction]); text.axis = .vertical; text.spacing = 3
        text.setContentCompressionResistancePriority(.defaultLow,for:.horizontal)
        let row = UIStackView(arrangedSubviews:[symbol,text]); row.spacing = 14; row.alignment = .center
        // "Prossima cosa da fare": orange line under the instruction (hidden when nothing is near).
        nextEvent.font = UIFontMetrics(forTextStyle:.callout).scaledFont(for:.systemFont(ofSize:spec.size("event",16),weight:.bold),maximumPointSize:spec.size("event",16)*1.5); nextEvent.adjustsFontForContentSizeCategory = true
        nextEvent.textColor = UIColor(red:0.10,green:0.07,blue:0.02,alpha:1); nextEvent.numberOfLines = 2
        nextEvent.adjustsFontSizeToFitWidth = true; nextEvent.minimumScaleFactor = 0.7
        nextEventBox.backgroundColor = spec.color("event",Self.orange); nextEventBox.layer.cornerRadius = 12; nextEventBox.isHidden = true
        nextEventBox.accessibilityIdentifier = "nextEvent"
        nextEvent.translatesAutoresizingMaskIntoConstraints = false; nextEventBox.addSubview(nextEvent)
        NSLayoutConstraint.activate([
            nextEvent.topAnchor.constraint(equalTo:nextEventBox.topAnchor,constant:8), nextEvent.bottomAnchor.constraint(equalTo:nextEventBox.bottomAnchor,constant:-8),
            nextEvent.leadingAnchor.constraint(equalTo:nextEventBox.leadingAnchor,constant:12), nextEvent.trailingAnchor.constraint(equalTo:nextEventBox.trailingAnchor,constant:-12)
        ])
        let top = UIStackView(arrangedSubviews:[row,nextEventBox]); top.axis = .vertical; top.spacing = 10
        topPanel = panel(top,dark:true)
        topPanel.accessibilityIdentifier = "instructionPanel"
        view.addSubview(topPanel)
        let label = UILabel(); label.text = spec.text("drive.nextStop","PROSSIMA FERMATA"); label.font = .systemFont(ofSize:12,weight:.bold); label.textColor = .secondaryLabel
        stopName.text = route.stops.first ?? spec.text("drive.onlyGpx","Solo percorso GPX"); stopName.font = UIFontMetrics(forTextStyle:.title2).scaledFont(for:.systemFont(ofSize:spec.size("stopName",24),weight:.heavy),maximumPointSize:spec.size("stopName",24)*17/12); stopName.adjustsFontForContentSizeCategory = true; stopName.numberOfLines = 2
        stopName.adjustsFontSizeToFitWidth = true; stopName.minimumScaleFactor = 0.6; stopName.lineBreakMode = .byTruncatingTail
        stopDistance.font = UIFontMetrics(forTextStyle:.title3).scaledFont(for:.monospacedDigitSystemFont(ofSize:spec.size("stopDistance",20),weight:.heavy),maximumPointSize:spec.size("stopDistance",20)*1.4); stopDistance.adjustsFontForContentSizeCategory = true
        stopDistance.textColor = .label; stopDistance.textAlignment = .right
        stopDistance.adjustsFontSizeToFitWidth = true; stopDistance.minimumScaleFactor = 0.6
        stopTime.font = UIFontMetrics(forTextStyle:.footnote).scaledFont(for:.systemFont(ofSize:spec.size("stopTime",14),weight:.semibold),maximumPointSize:spec.size("stopTime",14)*11/7); stopTime.adjustsFontForContentSizeCategory = true
        stopTime.textAlignment = .right; stopTime.isHidden = true; stopTime.numberOfLines = 2
        stopTime.adjustsFontSizeToFitWidth = true; stopTime.minimumScaleFactor = 0.7
        let side = UIStackView(arrangedSubviews:[stopDistance,stopTime]); side.axis = .vertical; side.alignment = .trailing; side.spacing = 1
        side.setContentCompressionResistancePriority(.required, for: .horizontal)
        side.widthAnchor.constraint(lessThanOrEqualToConstant: 170).isActive = true
        stopName.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let stopRow = UIStackView(arrangedSubviews:[stopName,side]); stopRow.spacing = 10; stopRow.alignment = .bottom
        status.font = UIFontMetrics(forTextStyle:.footnote).scaledFont(for:.systemFont(ofSize:spec.size("status",13),weight:.medium),maximumPointSize:spec.size("status",13)*22/13); status.isHidden = !spec.shows("status"); status.adjustsFontForContentSizeCategory = true; status.textColor = .secondaryLabel; status.numberOfLines = 2
        status.text = spec.text("drive.ready","GPX ufficiale · GPS in primo piano")
        // Three big buttons: Fermate, Ripeti, Biglietti.
        func big(_ title: String, _ image: String, _ id: String, filled: Bool, _ action: Selector) -> UIButton {
            var config = filled ? UIButton.Configuration.filled() : UIButton.Configuration.tinted()
            config.title = title; config.image = UIImage(systemName: image)
            config.imagePlacement = .top; config.imagePadding = 4
            config.baseBackgroundColor = filled ? spec.color("main",.systemBlue) : .tertiarySystemFill
            config.baseForegroundColor = filled ? .white : .label
            config.background.cornerRadius = 16
            config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = UIFontMetrics(forTextStyle:.subheadline).scaledFont(for:.systemFont(ofSize:13.5,weight:.bold),maximumPointSize:16); return a }
            config.titleLineBreakMode = .byTruncatingTail
            config.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 2, bottom: 6, trailing: 2)
            let b = UIButton(configuration: config)
            b.accessibilityIdentifier = id; b.translatesAutoresizingMaskIntoConstraints = false
            let h = b.heightAnchor.constraint(equalToConstant: 60); h.isActive = true
            b.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            bigButtons.append((b, title, h))
            b.addTarget(self, action: action, for: .touchUpInside)
            return b
        }
        let list = big("Fermate","list.bullet","stopsButton",filled:false,#selector(showStops)); list.accessibilityLabel = "Elenco fermate"
        list.isEnabled = route.stops.count > 1
        let repeatButton = big("Ripeti","arrow.counterclockwise","repeatCue",filled:true,#selector(repeatCue)); repeatButton.accessibilityLabel = "Ripeti indicazione"
        let ticket = big("Biglietti","ticket","ticketButton",filled:false,#selector(toggleTicketSheet)); ticket.accessibilityLabel = "Calcola biglietto a bordo"
        ticket.isEnabled = tickets != nil; ticketButton = ticket
        let whereTo = big("Dove va?","mappin.and.ellipse","whereButton",filled:false,#selector(openWhere)); whereTo.accessibilityLabel = "Dove va il passeggero?"
        // Which buttons, in which order and with which words: decided by the shared part (ScreenSpec).
        let own = ["stops": list, "repeat": repeatButton, "tickets": ticket, "where": whereTo]
        var row4 = [list, repeatButton, ticket, whereTo]
        if let wanted = spec.buttons {
            bigButtons.removeAll { item in own.values.contains(item.button) }
            row4 = wanted.map { b in
                let action: Selector = b.id == "stops" ? #selector(showStops) : b.id == "repeat" ? #selector(repeatCue) : b.id == "tickets" ? #selector(toggleTicketSheet) : b.id == "where" ? #selector(openWhere) : #selector(otherAction(_:))
                let made = big(b.text, UIImage(systemName: b.icon) == nil ? "circle" : b.icon, own[b.id]?.accessibilityIdentifier ?? "action." + b.id, filled: b.main, action)
                made.accessibilityLabel = b.label; made.isEnabled = own[b.id]?.isEnabled ?? true
                if b.id == "tickets" { ticketButton = made }
                return made
            }
        }
        let actions = UIStackView(arrangedSubviews:row4); actions.distribution = .fillEqually; actions.spacing = 8; actionsStack = actions
        // Footer: voice on/off, attribution, "Termina corsa" (red, away from the big buttons).
        // Voice on/off: on the map beside "centre on GPS" (the stop panel keeps the big buttons).
        let sound = UIButton(type:.system); sound.setImage(UIImage(systemName:voice ? "speaker.wave.2.fill" : "speaker.slash.fill"),for:.normal); sound.accessibilityLabel = "Attiva o disattiva annunci"; sound.accessibilityIdentifier = "toggleVoice"; touchTarget(sound,width:48); sound.addTarget(self,action:#selector(toggleVoice(_:)),for:.touchUpInside)
        sound.heightAnchor.constraint(equalToConstant:48).isActive = true
        sound.backgroundColor = .systemBackground; sound.layer.cornerRadius = 24
        sound.layer.shadowColor = UIColor.black.cgColor; sound.layer.shadowOpacity = 0.18; sound.layer.shadowRadius = 6; sound.layer.shadowOffset = CGSize(width:0,height:2)
        var endConfig = UIButton.Configuration.bordered()
        endConfig.title = spec.text("drive.end","Termina corsa"); endConfig.image = UIImage(systemName:"xmark"); endConfig.imagePadding = 6
        endConfig.baseForegroundColor = .systemRed; endConfig.baseBackgroundColor = UIColor.systemRed.withAlphaComponent(0.10)
        endConfig.background.cornerRadius = 14
        endConfig.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = .systemFont(ofSize:15,weight:.bold); return a }
        endConfig.titleLineBreakMode = .byTruncatingTail
        endConfig.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 12)
        let end = UIButton(configuration: endConfig); end.accessibilityIdentifier = "endNavigation"; end.accessibilityLabel = "Termina corsa"
        end.translatesAutoresizingMaskIntoConstraints = false
        end.heightAnchor.constraint(equalToConstant: 48).isActive = true
        end.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
        end.setContentCompressionResistancePriority(.required, for: .horizontal)
        end.setContentHuggingPriority(.required, for: .horizontal)
        endButton = end
        endCompactWidth = end.widthAnchor.constraint(equalToConstant: 44)
        end.addTarget(self,action:#selector(finish),for:.touchUpInside)
        let attribution = UILabel(); attribution.text = "GPX Academy · manovre © OpenStreetMap contributors"; attribution.font = .systemFont(ofSize:10); attribution.textColor = .secondaryLabel; attribution.numberOfLines = 2
        attribution.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        attribution.setContentHuggingPriority(UILayoutPriority(1), for: .horizontal)
        attributionLabel = attribution
        let buttons = UIStackView(arrangedSubviews:[attribution,end]); buttons.spacing = 8; buttons.alignment = .center
        buttons.setContentHuggingPriority(.required, for: .horizontal)
        // Footer, always visible: the three big buttons, then attribution and "Termina corsa".
        // In landscape (narrow column) one row of icons.
        let footer = UIStackView(arrangedSubviews:[actions,buttons]); footer.axis = .vertical; footer.spacing = 8
        footerStack = footer
        roadStatus.font = UIFont.preferredFont(forTextStyle: .footnote)
        roadStatus.adjustsFontForContentSizeCategory = true
        roadStatus.numberOfLines = 2
        roadStatus.textColor = .label
        roadStatus.isHidden = true
        let info = UILabel(); info.text = routeInfo; info.isHidden = (routeInfo ?? "").isEmpty || !spec.shows("routeInfo")
        info.font = .systemFont(ofSize:13,weight:.bold); info.textColor = .systemBlue; info.textAlignment = .right
        info.lineBreakMode = .byTruncatingTail; info.accessibilityIdentifier = "routeInfo"
        info.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        label.setContentCompressionResistancePriority(.required, for: .horizontal)
        let header = UIStackView(arrangedSubviews:[label,info]); header.spacing = 8; header.alignment = .firstBaseline
        let bottom = UIStackView(arrangedSubviews:[header,stopRow,roadStatus,status,makePinChip()]); bottom.axis = .vertical; bottom.spacing = 8
        bottomPanel = panel(bottom,dark:false,footer:footer); bottomPanel.accessibilityIdentifier = "stopPanel"; view.addSubview(bottomPanel)
        // On the map, right: centre on GPS and compass; left: speed limit and current speed.
        let center = UIButton(type:.system); center.setImage(UIImage(systemName:"location.fill"),for:.normal); center.accessibilityLabel = "Centra GPS"; center.accessibilityIdentifier = "recenter"; touchTarget(center,width:48); center.addTarget(self,action:#selector(recenter),for:.touchUpInside)
        center.heightAnchor.constraint(equalToConstant:48).isActive = true
        center.backgroundColor = .systemBackground; center.layer.cornerRadius = 24
        center.layer.shadowColor = UIColor.black.cgColor; center.layer.shadowOpacity = 0.18; center.layer.shadowRadius = 6; center.layer.shadowOffset = CGSize(width:0,height:2)
        let compass = MKCompassButton(mapView:map); compass.compassVisibility = .visible
        compass.accessibilityLabel = "Orienta a nord"; compass.accessibilityIdentifier = "compass"; touchTarget(compass)
        view.addSubview(sound); view.addSubview(center); view.addSubview(compass)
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
        speedNow.font = .monospacedDigitSystemFont(ofSize:22,weight:.heavy); speedNow.textColor = .label
        speedNow.isHidden = true; speedNow.accessibilityIdentifier = "currentSpeed"
        let unit = UILabel(); unit.text = "km/h"; unit.font = .systemFont(ofSize:11,weight:.semibold); unit.textColor = .secondaryLabel
        speedUnit = unit; unit.isHidden = true
        let speedText = UIStackView(arrangedSubviews:[speedNow,unit]); speedText.axis = .vertical; speedText.spacing = -2; speedText.alignment = .center
        let speedRow = UIStackView(arrangedSubviews:[speedSign,speedText]); speedRow.spacing = 8; speedRow.alignment = .center
        speedRow.translatesAutoresizingMaskIntoConstraints = false
        speedRowLeading = speedRow.leadingAnchor.constraint(equalTo:speedBox.leadingAnchor,constant:4)
        speedBox.backgroundColor = .systemBackground; speedBox.layer.cornerRadius = 27
        speedBox.layer.shadowColor = UIColor.black.cgColor; speedBox.layer.shadowOpacity = 0.18; speedBox.layer.shadowRadius = 6; speedBox.layer.shadowOffset = CGSize(width:0,height:2)
        speedBox.translatesAutoresizingMaskIntoConstraints = false; speedBox.accessibilityIdentifier = "speedBox"
        speedBox.addSubview(speedRow); speedBox.isHidden = true
        view.addSubview(speedBox)
        // Detour / normal route: a pill on the map under the instruction.
        if let alternativeTitle {
            var config = UIButton.Configuration.filled()
            config.title = alternativeTitle; config.image = UIImage(systemName:"arrow.left.arrow.right"); config.imagePadding = 8
            config.baseBackgroundColor = .systemBackground; config.baseForegroundColor = Self.orangeText
            config.background.cornerRadius = 24; config.background.strokeColor = Self.orange; config.background.strokeWidth = 2
            config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = .systemFont(ofSize:15,weight:.bold); return a }
            config.titleLineBreakMode = .byTruncatingTail
            config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 16)
            let swap = UIButton(configuration: config)
            swap.accessibilityIdentifier = "switchRoute"; swap.accessibilityLabel = "Passa a: " + alternativeTitle
            swap.translatesAutoresizingMaskIntoConstraints = false
            swap.heightAnchor.constraint(equalToConstant: 48).isActive = true
            swap.layer.shadowColor = UIColor.black.cgColor; swap.layer.shadowOpacity = 0.18; swap.layer.shadowRadius = 6; swap.layer.shadowOffset = CGSize(width:0,height:2)
            swap.addTarget(self, action: #selector(switchRoute), for: .touchUpInside)
            view.addSubview(swap)
            NSLayoutConstraint.activate([swap.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-12),
                                         swap.widthAnchor.constraint(lessThanOrEqualTo:safe.widthAnchor,multiplier:0.6)])
            switchPortrait = [swap.topAnchor.constraint(equalTo:topPanel.bottomAnchor,constant:10)]
            switchLandscape = [swap.topAnchor.constraint(equalTo:safe.topAnchor,constant:8)]
        }

        NSLayoutConstraint.activate([
            topPanel.topAnchor.constraint(equalTo:safe.topAnchor,constant:8),
            topPanel.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:12),
            topPanel.heightAnchor.constraint(greaterThanOrEqualToConstant:72),
            bottomPanel.bottomAnchor.constraint(equalTo:safe.bottomAnchor,constant:-8),
            bottomPanel.leadingAnchor.constraint(equalTo:topPanel.leadingAnchor),
            bottomPanel.widthAnchor.constraint(equalTo:topPanel.widthAnchor),
            compass.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-12),

            speedSign.widthAnchor.constraint(equalToConstant:46),
            speedSign.heightAnchor.constraint(equalTo:speedSign.widthAnchor),
            speedRow.topAnchor.constraint(equalTo:speedBox.topAnchor,constant:4),
            speedRow.bottomAnchor.constraint(equalTo:speedBox.bottomAnchor,constant:-4),
            speedRowLeading,
            speedRow.trailingAnchor.constraint(equalTo:speedBox.trailingAnchor,constant:-14),
            // a circle when it only shows the speed, a pill beside the speed sign
            speedBox.heightAnchor.constraint(greaterThanOrEqualToConstant:54),
            speedBox.widthAnchor.constraint(greaterThanOrEqualTo:speedBox.heightAnchor),
            speedBox.centerYAnchor.constraint(equalTo:compass.centerYAnchor)
        ])
        // Portrait: voice, GPS and compass in a row above the stop panel; landscape (short
        // screen, narrow map): one above the other on the right edge.
        ticketPortrait = [speedBox.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:12),
                          center.trailingAnchor.constraint(equalTo:compass.leadingAnchor,constant:-10),
                          center.centerYAnchor.constraint(equalTo:compass.centerYAnchor),
                          sound.trailingAnchor.constraint(equalTo:center.leadingAnchor,constant:-10),
                          sound.centerYAnchor.constraint(equalTo:compass.centerYAnchor)] + switchPortrait
        ticketLandscape = [speedBox.leadingAnchor.constraint(equalTo:topPanel.trailingAnchor,constant:12),
                           center.centerXAnchor.constraint(equalTo:compass.centerXAnchor),
                           center.bottomAnchor.constraint(equalTo:compass.topAnchor,constant:-8),
                           sound.centerXAnchor.constraint(equalTo:compass.centerXAnchor),
                           sound.bottomAnchor.constraint(equalTo:center.topAnchor,constant:-8)] + switchLandscape
        portraitConstraints = [
            topPanel.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-12),
            topPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.42),
            bottomPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.52),
            bottomPanel.topAnchor.constraint(greaterThanOrEqualTo:topPanel.bottomAnchor,constant:60),
            compass.bottomAnchor.constraint(equalTo:bottomPanel.topAnchor,constant:-9)
        ]
        let columnWidth = topPanel.widthAnchor.constraint(equalTo:safe.widthAnchor,multiplier:0.38)
        columnWidth.priority = UILayoutPriority(999)
        landscapeConstraints = [
            columnWidth,
            topPanel.widthAnchor.constraint(greaterThanOrEqualToConstant:236),   // four 44 pt icons and "Termina" need a little more
            topPanel.widthAnchor.constraint(lessThanOrEqualToConstant:280),
            topPanel.heightAnchor.constraint(lessThanOrEqualTo:safe.heightAnchor,multiplier:0.42),
            bottomPanel.topAnchor.constraint(greaterThanOrEqualTo:topPanel.bottomAnchor,constant:8),
            compass.bottomAnchor.constraint(equalTo:safe.bottomAnchor,constant:-12)
        ]
        applyNightColors()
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
        if dark { panel.contentView.backgroundColor = spec.color("top",Self.slate) }
        else { panel.contentView.backgroundColor = .systemBackground }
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
        applyCompact(isLandscape)
        landscape = isLandscape
    }

    // MapKit draws its legal label ("Legale" / Apple Mappe) at the bottom-left of the
    // map's layout margins. Keep it beside the speed row (limit and speed) and centred on
    // it; the camera itself uses `cameraViewport`, so these margins only move ornaments.
    private var cameraMargins = UIEdgeInsets.zero
    private var legalLift: CGFloat = 0
    private func applyOrnamentMargins() {
        var ornaments = cameraMargins
        if !speedBox.frame.isEmpty {
            if !speedBox.isHidden { ornaments.left = max(ornaments.left, speedBox.frame.maxX + 6) }
            ornaments.bottom = max(0, ornaments.bottom + legalLift)
        }
        if map.layoutMargins != ornaments { map.layoutMargins = ornaments }
    }
    /// The legal label is MapKit's own view: measure where it ended up and correct.
    private func alignLegalLabel() {
        guard !speedBox.frame.isEmpty else { return }
        map.layoutIfNeeded()
        func all(_ v: UIView) -> [UIView] { v.subviews.flatMap { [$0] + all($0) } }
        let candidates = all(map).filter { v in
            let name = String(describing: type(of: v))
            return (name.contains("Attribution") || name.contains("Legal")) && !v.isHidden && v.alpha > 0.01 && !v.bounds.isEmpty
        }.map { ($0, $0.convert($0.bounds, to: view)) }
        // The lowest-left one is the label beside the button.
        guard let label = candidates.min(by: { $0.1.maxY == $1.1.maxY ? $0.1.minX < $1.1.minX : $0.1.maxY > $1.1.maxY })?.1,
              label.height < 60 else { return }
        let delta = label.midY - speedBox.frame.midY   // > 0: label below the speed row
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
        let kmh = location.speed >= 0 ? Int((location.speed * 3.6).rounded()) : nil
        speedNow.text = kmh.map(String.init); speedNow.isHidden = kmh == nil || !spec.shows("speed"); speedUnit?.isHidden = speedNow.isHidden
        speedNow.accessibilityLabel = kmh.map { "Velocità \($0) chilometri orari" }
        updateSpeedBox()
        applyNightColors()
        puck.coordinate = location.coordinate
        if !map.annotations.contains(where: { $0 === puck }) { map.addAnnotation(puck) }
        refreshHeading()
        updateCamera()
        orientPuck()
    }
    func message(_ message: String) { status.text = message }
    /// "Tra 1,2 km: Fine deviazione" (NativeNavigation, same list as the web app), nil = nothing near.
    func nextEventText(_ text: String?) {
        nextEvent.text = text
        let hide = (text ?? "").isEmpty || !spec.shows("event")
        if nextEventBox.isHidden != hide { nextEventBox.isHidden = hide; view.setNeedsLayout() }
    }
    /// Day: light; from sunset to sunrise at the place driven: dark (map and panels).
    private func applyNightColors() {
        let p = fix.map { [$0.coordinate.latitude, $0.coordinate.longitude] } ?? route.points.first ?? [45.4064, 11.8768]
        let isNight = SunClock.isNight(latitude: p[0], longitude: p[1])
        guard isNight != night else { return }
        night = isNight
        overrideUserInterfaceStyle = isNight ? .dark : .light
    }
    func update(along:Double,deviation:Double,stop:Int,reliable:Bool) {
        if reliable, abs(along - splitAlong) >= 15 { drawRoute(split: along) }
        if reliable { cameraAlong = along }
        let shown = speedSign.isHidden ? nil : speedSign.text.flatMap { Int($0) }
        let limit = reliable ? fix.flatMap {
            route.speedLimit(at: along, accuracy: $0.horizontalAccuracy, deviation: deviation, keeping: shown)
        } : nil
        speedSign.text = limit.map { String($0) }
        speedSign.accessibilityLabel = limit.map { "Limite di velocità \($0) chilometri orari" }
        speedSign.isHidden = limit == nil || !spec.shows("limit")
        updateSpeedBox()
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
            instruction.text = deviation > 85 ? spec.text("drive.offRoute","Fuori dal percorso ufficiale") : spec.text("drive.checkGps","Verifica posizione GPS")
            turnDistance.text = spec.text("drive.suspended","Annunci sospesi"); symbol.image = UIImage(systemName:"exclamationmark.triangle")
            updateCamera()
            return
        }
        if let next = route.nextTurn(at: along) {
            turnDistance.text = distance(max(0,next.at-along))
            instruction.text = next.text
            symbol.image = UIImage(systemName: next.kind == "roundabout" ? "arrow.triangle.2.circlepath" : next.side == "sinistra" ? "arrow.turn.up.left" : "arrow.turn.up.right") ?? UIImage(systemName:"arrow.up")
        } else {
            instruction.text = route.supportsGuidance(at: along) ? spec.text("drive.followGpx","Segui il GPX ufficiale") : spec.text("drive.noGuidance","Manovre non disponibili qui: segui il GPX ufficiale")
            turnDistance.text = route.supportsGuidance(at: along) ? distance(geometry.distances.last!-along) : spec.text("drive.uncovered","Tratto non coperto")
            symbol.image = UIImage(systemName:"arrow.up")
        }
        nextStop = stop
        // Deviation from the timetable: measured when a stop is passed, real GPS only.
        if stop > lastStop, lastStop >= 0, !simulated, let times = route.stopTimes, times.indices.contains(stop - 1), let sched = times[stop - 1] {
            stopDelay = StopClock.difference(StopClock.secondsOfDay(), sched)
        }
        // Departure from the first stop (capolinea): the first measure of the deviation.
        if !departureMeasured, !simulated, stopDelay == nil, let first = route.offsets.first, first <= 50, along > first + 35,
           let times = route.stopTimes, let sched = times.first ?? nil {
            stopDelay = StopClock.difference(StopClock.secondsOfDay(), sched)
        }
        if along > (route.offsets.first ?? 0) + 35 { departureMeasured = true }
        if simulated { stopDelay = nil }
        lastStop = stop
        if stop < route.stops.count {
            stopName.text = route.stops[stop]; stopDistance.text = distance(max(0,route.offsets[stop]-along))
            if let times = route.stopTimes, times.indices.contains(stop), let sched = times[stop] {
                let t = StopClock.text(scheduled: sched, delay: stopDelay)
                stopTime.text = t.text; stopTime.isHidden = !spec.shows("stopTime")
                stopTime.textColor = t.state == "late" ? spec.color("late",Self.lateColor) : t.state == "early" ? spec.color("early",Self.earlyColor) : t.state == "ok" ? spec.color("onTime",.systemGreen) : .secondaryLabel
            } else { stopTime.isHidden = true }
        } else {
            stopName.text = route.stops.isEmpty ? spec.text("drive.onlyGpx","Solo percorso GPX") : spec.text("drive.terminus","Capolinea raggiunto")
            stopDistance.text = distance(max(0,geometry.distances.last!-along))+" "+spec.text("drive.toEnd","al termine")
            stopTime.isHidden = true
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
        list.isPinned = { [weak self] i in self?.pins.on.contains(i) ?? false }
        list.onTogglePin = { [weak self] i in self?.pins.toggle(i); self?.showPins() }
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
        status.text = spec.text("drive.stopOnMap","Fermata sulla mappa · tocca la freccia per tornare alla tua posizione")
    }
    // MARK: - Passengers: bells on the stops and "Dove va?"
    private func makePinChip() -> UIView {
        let icon = UIImageView(image: UIImage(systemName: "bell.fill")); icon.tintColor = WhereViewController.amberInk; icon.contentMode = .scaleAspectFit
        icon.widthAnchor.constraint(equalToConstant: 19).isActive = true
        pinChip.font = .systemFont(ofSize: 14.5, weight: .bold); pinChip.textColor = WhereViewController.dynamic(0x6B3A05, 0xFFD479); pinChip.numberOfLines = 2
        let row = UIStackView(arrangedSubviews: [icon, pinChip]); row.spacing = 8; row.translatesAutoresizingMaskIntoConstraints = false
        pinChipBox.backgroundColor = WhereViewController.dynamic(0xFFF3CD, 0x3A2C0C); pinChipBox.layer.cornerRadius = 12; pinChipBox.isHidden = true
        pinChipBox.accessibilityIdentifier = "pinChip"; pinChipBox.addSubview(row)
        NSLayoutConstraint.activate([row.topAnchor.constraint(equalTo: pinChipBox.topAnchor, constant: 8), row.bottomAnchor.constraint(equalTo: pinChipBox.bottomAnchor, constant: -8),
                                     row.leadingAnchor.constraint(equalTo: pinChipBox.leadingAnchor, constant: 12), row.trailingAnchor.constraint(equalTo: pinChipBox.trailingAnchor, constant: -12)])
        return pinChipBox
    }
    /// Yellow notice near the stop; before that, a line in the stop panel.
    func showPins() {
        guard isViewLoaded else { return }
        let first = pins.on.filter { $0 >= nextStop && $0 < route.stops.count }.min()
        let chip = first != nil && first != pins.alert
        if chip, let first { pinChip.text = "Avviso a \(route.stops[first]) · fra " + distance(max(0, route.offsets[first] - progress)) }
        if pinChipBox.isHidden == chip { pinChipBox.isHidden = !chip; view.setNeedsLayout() }
        guard pins.alert != nil else { pinBanner?.removeFromSuperview(); pinBanner = nil; return }
        if pinBanner == nil {
            let dark = UIColor(red: 0.137, green: 0.082, blue: 0, alpha: 1)
            let box = UIView(); box.backgroundColor = UIColor(red: 1, green: 0.78, blue: 0.18, alpha: 1); box.layer.cornerRadius = 22
            box.layer.shadowColor = UIColor.black.cgColor; box.layer.shadowOpacity = 0.25; box.layer.shadowRadius = 10; box.layer.shadowOffset = CGSize(width: 0, height: 4)
            box.accessibilityIdentifier = "pinBanner"; box.translatesAutoresizingMaskIntoConstraints = false
            let icon = UIImageView(image: UIImage(systemName: "bell.fill")); icon.tintColor = dark; icon.contentMode = .scaleAspectFit
            icon.widthAnchor.constraint(equalToConstant: 30).isActive = true; icon.heightAnchor.constraint(equalToConstant: 34).isActive = true
            let head = UILabel(); head.text = spec.text("pins.title","Avvisa i passeggeri"); head.font = .systemFont(ofSize: 19, weight: .heavy); head.textColor = dark
            head.adjustsFontSizeToFitWidth = true; head.minimumScaleFactor = 0.7
            pinNotice.font = .systemFont(ofSize: 15, weight: .semibold); pinNotice.textColor = dark; pinNotice.numberOfLines = 2
            let texts = UIStackView(arrangedSubviews: [head, pinNotice]); texts.axis = .vertical; texts.spacing = 2
            var c = UIButton.Configuration.filled(); c.title = spec.text("pins.done","Fatto"); c.baseBackgroundColor = dark; c.baseForegroundColor = .white; c.background.cornerRadius = 14
            c.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var a = $0; a.font = .systemFont(ofSize: 16, weight: .bold); return a }
            let done = UIButton(configuration: c, primaryAction: UIAction { [weak self] _ in
                guard let self, let i = self.pins.alert else { return }
                self.pins.toggle(i); self.showPins()
            })
            done.accessibilityIdentifier = "pinDone"; done.heightAnchor.constraint(equalToConstant: 52).isActive = true
            done.setContentCompressionResistancePriority(.required, for: .horizontal); done.setContentHuggingPriority(.required, for: .horizontal)
            let row = UIStackView(arrangedSubviews: [icon, texts, done]); row.spacing = 12; row.alignment = .center; row.translatesAutoresizingMaskIntoConstraints = false
            box.addSubview(row); view.addSubview(box)
            NSLayoutConstraint.activate([row.topAnchor.constraint(equalTo: box.topAnchor, constant: 10), row.bottomAnchor.constraint(equalTo: box.bottomAnchor, constant: -10),
                                         row.leadingAnchor.constraint(equalTo: box.leadingAnchor, constant: 14), row.trailingAnchor.constraint(equalTo: box.trailingAnchor, constant: -12),
                                         box.leadingAnchor.constraint(equalTo: topPanel.leadingAnchor), box.trailingAnchor.constraint(equalTo: topPanel.trailingAnchor)])
            pinBanner = box; placePinBanner()
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
        }
        pinNotice.text = pins.notice(route.stops)
    }
    /// Under the instruction, or under the detour question when both are on screen.
    private func placePinBanner() {
        pinBannerTop?.isActive = false; pinBannerTop = nil
        guard let box = pinBanner, let above = questionBanner ?? topPanel else { return }
        pinBannerTop = box.topAnchor.constraint(equalTo: above.bottomAnchor, constant: 8); pinBannerTop?.isActive = true
    }
    @objc private func openWhere() {
        guard presentedViewController == nil, picking == nil else { return }
        closeTicketSheet()
        let sheet = WhereViewController()
        sheet.onAsk = { [weak self] seq, act, text in self?.onWhere?(seq, act, text) }
        sheet.isPinned = { [weak self] i in self?.pins.on.contains(i) ?? false }
        sheet.onTogglePin = { [weak self] i in
            guard let self, self.route.stops.indices.contains(i) else { return }
            self.pins.toggle(i); self.showPins()
        }
        sheet.onShowOnMap = { [weak self] lat, lng in self?.focusCoordinate(CLLocationCoordinate2D(latitude: lat, longitude: lng)) }
        sheet.onPickOnMap = { [weak self, weak sheet] in if let sheet { self?.startPicking(sheet) } }
        presentWhere(sheet)
    }
    private func presentWhere(_ sheet: WhereViewController) {
        if let p = sheet.sheetPresentationController {
            p.detents = [.custom(identifier: .init("where")) { $0.maximumDetentValue * 0.72 }, .large()]
            p.prefersGrabberVisible = true; p.prefersScrollingExpandsWhenScrolledToEdge = false
        }
        sheet.overrideUserInterfaceStyle = overrideUserInterfaceStyle
        whereSheet = sheet; present(sheet, animated: true)
    }
    func whereAnswer(_ seq: Int, _ view: [String: Any]) { (whereSheet ?? picking?.sheet)?.show(seq, view) }
    private func focusCoordinate(_ c: CLLocationCoordinate2D) {
        guard CLLocationCoordinate2DIsValid(c) else { return }
        let index = (route.stopCoordinates ?? []).firstIndex { $0.count == 2 && abs($0[0] - c.latitude) < 1e-6 && abs($0[1] - c.longitude) < 1e-6 }
        if let index { focusStop(index) }
    }
    /// "Scegli sulla mappa": panels away, the next tap on the map is the destination.
    private func startPicking(_ sheet: WhereViewController) {
        following = false; topPanel.isHidden = true; bottomPanel.isHidden = true; pinBanner?.isHidden = true
        let bar = UIView(); bar.backgroundColor = .systemBlue; bar.layer.cornerRadius = 18; bar.translatesAutoresizingMaskIntoConstraints = false; bar.accessibilityIdentifier = "pickBar"
        let text = UILabel(); text.text = spec.text("pick.title","Tocca il punto sulla mappa"); text.textColor = .white; text.font = .systemFont(ofSize: 17, weight: .bold); text.adjustsFontSizeToFitWidth = true
        var c = UIButton.Configuration.filled(); c.title = spec.text("pick.cancel","Annulla"); c.baseBackgroundColor = .white; c.baseForegroundColor = .systemBlue
        let cancel = UIButton(configuration: c, primaryAction: UIAction { [weak self] _ in self?.endPicking(nil) }); cancel.heightAnchor.constraint(equalToConstant: 44).isActive = true
        cancel.setContentCompressionResistancePriority(.required, for: .horizontal); cancel.setContentHuggingPriority(.required, for: .horizontal)
        let row = UIStackView(arrangedSubviews: [text, cancel]); row.spacing = 12; row.alignment = .center; row.translatesAutoresizingMaskIntoConstraints = false
        bar.addSubview(row); view.addSubview(bar); let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([bar.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8), bar.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12), bar.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
                                     row.topAnchor.constraint(equalTo: bar.topAnchor, constant: 8), row.bottomAnchor.constraint(equalTo: bar.bottomAnchor, constant: -8),
                                     row.leadingAnchor.constraint(equalTo: bar.leadingAnchor, constant: 16), row.trailingAnchor.constraint(equalTo: bar.trailingAnchor, constant: -10)])
        let tap = UITapGestureRecognizer(target: self, action: #selector(mapPicked(_:))); tap.delegate = self; map.addGestureRecognizer(tap)
        picking = (sheet, bar, tap)
    }
    @objc private func mapPicked(_ tap: UITapGestureRecognizer) { endPicking(map.convert(tap.location(in: map), toCoordinateFrom: map)) }
    private func endPicking(_ point: CLLocationCoordinate2D?) {
        guard let p = picking else { return }
        picking = nil; p.bar.removeFromSuperview(); map.removeGestureRecognizer(p.tap)
        topPanel.isHidden = false; bottomPanel.isHidden = false; pinBanner?.isHidden = false
        following = true; updateCamera(); presentWhere(p.sheet)
        if let point, CLLocationCoordinate2DIsValid(point) { p.sheet.picked(latitude: point.latitude, longitude: point.longitude) }
    }
    @objc private func repeatCue() { onRepeat?() }
    @objc private func otherAction(_ sender: UIButton) { onAction?(String((sender.accessibilityIdentifier ?? "").dropFirst("action.".count))) }
    /// A question or a notice of the shared part, drawn like the detour question ("change" empty: notice only).
    func banner(_ body: [String: Any], post: @escaping ([String: Any]) -> Void) {
        guard let title = body["title"] as? String, !title.isEmpty else { closeQuestion(); return }
        let message = body["post"] as? [String: Any]
        askAlternative(title: title, question: body["question"] as? String ?? "", stay: body["stay"] as? String ?? spec.text("close", "Chiudi"),
                       change: body["change"] as? String ?? "", onChange: { if let message { post(message) } })
    }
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
        let buttons = UIStackView(arrangedSubviews:[button(stay,filled:false,action:#selector(questionStay))] + (change.isEmpty ? [] : [button(change,filled:true,action:#selector(questionChangeTapped))]))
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
        questionBanner = box; placePinBanner()
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
        view.layoutIfNeeded()
        UIView.animate(withDuration:Self.questionSeconds, delay:0, options:[.curveLinear]) { bar.setProgress(0,animated:true) }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.questionSeconds) { [weak self, weak box] in
            if let box, self?.questionBanner === box { self?.closeQuestion() }
        }
    }
    @objc private func questionStay() { closeQuestion() }
    @objc private func questionChangeTapped() { let run = questionChange; closeQuestion(); run?() }
    private func closeQuestion() { questionBanner?.removeFromSuperview(); questionBanner = nil; questionChange = nil; placePinBanner() }
    @objc private func toggleVoice(_ sender:UIButton) { voice.toggle(); sender.setImage(UIImage(systemName:voice ? "speaker.wave.2.fill" : "speaker.slash.fill"),for:.normal); onVoiceToggle?(voice) }
    /// "Termina corsa" asks first: a tap by mistake must not end the navigation.
    @objc private func finish() {
        let alert = UIAlertController(title: spec.text("end.title","Terminare la corsa?"), message: spec.text("end.text","La navigazione si chiude e torni alle linee."), preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: spec.text("end.no","Continua la guida"), style: .cancel))
        alert.addAction(UIAlertAction(title: spec.text("drive.end","Termina corsa"), style: .destructive) { [weak self] _ in self?.endNow() })
        present(alert, animated: true)
    }
    private func endNow() { onEnd?(); (presentingViewController ?? self).dismiss(animated:true) }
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
        let aboveTools = sheet.bottomAnchor.constraint(equalTo: speedBox.bottomAnchor)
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
        ticketButton.layer.cornerRadius = 16
        ticketButton.layer.borderWidth = 3
        ticketButton.layer.borderColor = UIColor.systemBlue.cgColor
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
