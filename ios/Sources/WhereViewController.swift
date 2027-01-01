import UIKit

/// "Dove va?": draws the view computed by the web layer (dovesiva.js, passeggeri.js), the same
/// for iOS, Android and web. A sheet over the drive screen: GPS and voice go on.
final class WhereViewController: UIViewController, UITextFieldDelegate {
    /// Request to the web layer (sequence, action, text); the answer comes back in show(_:_:).
    var onAsk: ((Int, String, String) -> Void)?
    var isPinned: ((Int) -> Bool)?
    var onTogglePin: ((Int) -> Void)?
    var onShowOnMap: ((Double, Double) -> Void)?
    var onPickOnMap: (() -> Void)?

    private let heading = UILabel(), sub = UILabel(), foot = UILabel()
    private let field = UITextField()
    private let back = UIButton(type: .system)
    private let body = UIStackView(), buttons = UIStackView(), scroll = UIScrollView()
    private var model: [String: Any]?
    private var seq = 0
    private var searchWork: DispatchWorkItem?
    private var lateWork: DispatchWorkItem?

    static func dynamic(_ light: UInt32, _ dark: UInt32) -> UIColor {
        func c(_ v: UInt32) -> UIColor { UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
        return UIColor { $0.userInterfaceStyle == .dark ? c(dark) : c(light) }
    }
    static let amberFill = dynamic(0xFFE3A3, 0x5A4210), amberInk = dynamic(0xB45309, 0xFFD479)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        heading.font = .systemFont(ofSize: 20, weight: .heavy); heading.numberOfLines = 2; heading.text = ScreenSpec.current.text("where.title","Dove va il passeggero?")
        heading.accessibilityIdentifier = "whereTitle"
        sub.font = .systemFont(ofSize: 14); sub.textColor = .secondaryLabel; sub.numberOfLines = 2
        back.setImage(UIImage(systemName: "chevron.left"), for: .normal); back.accessibilityLabel = ScreenSpec.current.text("where.back","Torna alla ricerca")
        back.addTarget(self, action: #selector(goBack), for: .touchUpInside)
        let close = UIButton(type: .system); close.setTitle(ScreenSpec.current.text("close","Chiudi"), for: .normal); close.accessibilityIdentifier = "whereClose"
        close.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold); close.setContentCompressionResistancePriority(.required, for: .horizontal)
        close.addTarget(self, action: #selector(finish), for: .touchUpInside)
        for b in [back, close] {
            b.heightAnchor.constraint(equalToConstant: 44).isActive = true
            b.widthAnchor.constraint(greaterThanOrEqualToConstant: 44).isActive = true
            b.setContentHuggingPriority(.required, for: .horizontal)   // the title takes the free width
        }
        let names = UIStackView(arrangedSubviews: [heading, sub]); names.axis = .vertical; names.spacing = 2
        let head = UIStackView(arrangedSubviews: [back, names, close]); head.spacing = 8; head.alignment = .top
        field.placeholder = ScreenSpec.current.text("where.search","Hotel, via, fermata…"); field.font = .systemFont(ofSize: 18, weight: .semibold)
        field.returnKeyType = .search; field.autocorrectionType = .no; field.autocapitalizationType = .none; field.spellCheckingType = .no
        field.clearButtonMode = .whileEditing; field.delegate = self; field.accessibilityIdentifier = "whereInput"
        field.backgroundColor = .secondarySystemBackground; field.layer.cornerRadius = 14; field.layer.borderWidth = 2; field.layer.borderColor = UIColor.systemBlue.cgColor
        field.leftView = UIView(frame: CGRect(x: 0, y: 0, width: 14, height: 10)); field.leftViewMode = .always
        field.heightAnchor.constraint(equalToConstant: 52).isActive = true
        field.addTarget(self, action: #selector(typed), for: .editingChanged)
        body.axis = .vertical; body.translatesAutoresizingMaskIntoConstraints = false
        scroll.addSubview(body); scroll.keyboardDismissMode = .onDrag; scroll.alwaysBounceVertical = true
        buttons.spacing = 8
        foot.font = .systemFont(ofSize: 12.5); foot.textColor = .secondaryLabel; foot.numberOfLines = 3
        let all = UIStackView(arrangedSubviews: [head, field, scroll, buttons, foot]); all.axis = .vertical; all.spacing = 10
        all.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(all)
        let safe = view.safeAreaLayoutGuide
        let bottom = all.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -8); bottom.priority = .defaultHigh
        NSLayoutConstraint.activate([
            all.topAnchor.constraint(equalTo: safe.topAnchor, constant: 18), bottom,
            all.bottomAnchor.constraint(lessThanOrEqualTo: view.keyboardLayoutGuide.topAnchor, constant: -8),
            all.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 18), all.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -18),
            body.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor), body.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor),
            body.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor), body.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
            body.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor)
        ])
        back.isHidden = true; sub.isHidden = true
        if model == nil { ask("search") } else { render() }
    }

    override func viewWillAppear(_ animated: Bool) { super.viewWillAppear(animated); if model == nil { field.becomeFirstResponder() } }

    @objc private func finish() { dismiss(animated: true) }
    @objc private func goBack() { ask("back"); field.becomeFirstResponder() }
    @objc private func typed() {
        searchWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.ask("search") }
        searchWork = work; DispatchQueue.main.asyncAfter(deadline: .now() + 0.22, execute: work)
    }
    func textFieldShouldReturn(_ textField: UITextField) -> Bool { searchWork?.cancel(); ask("search"); textField.resignFirstResponder(); return true }

    /// A point tapped on the map while this sheet was closed.
    func picked(latitude: Double, longitude: Double) { ask("point:\(latitude),\(longitude)") }

    private func ask(_ act: String) {
        if act.hasPrefix("q:") { field.text = String(act.dropFirst(2)) }
        seq += 1; let mine = seq
        lateWork?.cancel()
        let late = DispatchWorkItem { [weak self] in
            self?.show(mine, ["search": true, "title": ScreenSpec.current.text("where.title","Dove va il passeggero?"),
                              "blocks": [["k": "warn", "t": ScreenSpec.current.text("where.error","La ricerca non risponde"), "s": ScreenSpec.current.text("where.retry","Riprova tra qualche secondo")]]])
        }
        lateWork = late; DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: late)
        onAsk?(mine, act, field.text ?? "")
    }

    func show(_ answered: Int, _ view: [String: Any]) {
        guard answered == seq else { return }
        lateWork?.cancel(); model = view
        guard isViewLoaded else { return }
        // "more": results added below the ones already shown, the list stays where it is.
        if view["more"] as? Bool != true { scroll.setContentOffset(.zero, animated: false) }
        render()
    }

    private func render() {
        guard let model else { return }
        let searching = model["search"] as? Bool ?? false
        heading.text = model["title"] as? String
        let s = model["sub"] as? String ?? ""; sub.text = s; sub.isHidden = s.isEmpty
        back.isHidden = searching; field.isHidden = !searching
        if !searching { field.resignFirstResponder() }
        for v in body.arrangedSubviews + buttons.arrangedSubviews { v.removeFromSuperview() }
        for b in model["blocks"] as? [[String: Any]] ?? [] { body.addArrangedSubview(block(b)) }
        for b in model["buttons"] as? [[String: Any]] ?? [] { buttons.addArrangedSubview(button(b)) }
        buttons.isHidden = buttons.arrangedSubviews.isEmpty
        let f = model["foot"] as? String ?? ""; foot.text = f; foot.isHidden = f.isEmpty
    }

    private func act(_ a: String) {
        if a == "map" { let pick = onPickOnMap; dismiss(animated: true) { pick?() } }
        else if a.hasPrefix("pin:"), let i = Int(a.dropFirst(4)) { onTogglePin?(i); render() }
        else if a.hasPrefix("show:") {
            let p = a.dropFirst(5).split(separator: ",").compactMap { Double($0) }
            guard p.count == 2 else { return }
            let show = onShowOnMap; dismiss(animated: true) { show?(p[0], p[1]) }
        } else { ask(a) }
    }

    private func label(_ text: String, _ size: CGFloat, _ weight: UIFont.Weight, _ color: UIColor = .label) -> UILabel {
        let l = UILabel(); l.text = text; l.numberOfLines = 0; l.textColor = color
        l.font = UIFontMetrics.default.scaledFont(for: .systemFont(ofSize: size, weight: weight), maximumPointSize: size * 1.35)
        return l
    }
    private static let symbols = ["pin": "mappin.and.ellipse", "road": "road.lanes", "stop": "bus", "map": "map", "net": "magnifyingglass", "clock": "clock", "walk": "figure.walk"]
    private func symbol(_ name: String, _ size: CGFloat) -> UIImageView {
        let v = UIImageView(image: UIImage(systemName: Self.symbols[name] ?? "mappin") ?? UIImage(systemName: "mappin")); v.contentMode = .scaleAspectFit; v.tintColor = .systemBlue
        v.widthAnchor.constraint(equalToConstant: size).isActive = true; v.heightAnchor.constraint(equalToConstant: size).isActive = true
        return v
    }

    private func block(_ b: [String: Any]) -> UIView {
        let kind = b["k"] as? String ?? "", t = b["t"] as? String ?? "", s = b["s"] as? String ?? ""
        if kind == "sec" {
            let l = label(t, 13, .bold, .secondaryLabel)
            let box = UIStackView(arrangedSubviews: [l]); box.isLayoutMarginsRelativeArrangement = true; box.layoutMargins = UIEdgeInsets(top: 10, left: 0, bottom: 2, right: 0)
            return box
        }
        let note = !["row", "step", "stop"].contains(kind)
        var ink = UIColor.label, small = UIColor.secondaryLabel, fill: UIColor?
        if note {
            switch kind {
            case "yes", "ok": fill = Self.dynamic(0xE7F6EC, 0x12351F); ink = Self.dynamic(0x14602F, 0xA7E8BF)
            case "no": fill = Self.dynamic(0xFDEAEA, 0x421A1C); ink = Self.dynamic(0x9B1C1C, 0xFCB3B3)
            default: fill = Self.dynamic(0xFFF3CD, 0x3A2C0C); ink = Self.dynamic(0x6B3A05, 0xFFD479)
            }
            small = ink
        }
        let title = label(t, note ? (kind == "yes" || kind == "no" ? 20 : 16) : 17.5, .bold, ink)
        let texts = UIStackView(arrangedSubviews: s.isEmpty ? [title] : [title, label(s, 14, .regular, small)]); texts.axis = .vertical; texts.spacing = 2
        let line = UIStackView(arrangedSubviews: [texts]); line.spacing = 12; line.alignment = kind == "step" ? .top : .center
        line.isLayoutMarginsRelativeArrangement = true
        line.layoutMargins = note ? UIEdgeInsets(top: 10, left: 12, bottom: 10, right: 12) : UIEdgeInsets(top: 9, left: 0, bottom: 9, right: 0)
        if kind == "row" { line.insertArrangedSubview(symbol(b["icon"] as? String ?? "pin", 24), at: 0) }
        if kind == "step" {
            let badge = b["badge"] as? String ?? "", n: UIView
            if badge.isEmpty {
                let icon = symbol(b["icon"] as? String ?? "pin", 24), holder = UIView(); icon.translatesAutoresizingMaskIntoConstraints = false; holder.addSubview(icon)
                NSLayoutConstraint.activate([icon.centerXAnchor.constraint(equalTo: holder.centerXAnchor), icon.centerYAnchor.constraint(equalTo: holder.centerYAnchor)])
                n = holder
            } else {
                let l = UILabel(); l.text = badge; l.textAlignment = .center; l.font = .systemFont(ofSize: badge.count > 2 ? 14 : 20, weight: .heavy); l.textColor = .systemBlue; n = l
            }
            n.backgroundColor = UIColor.systemBlue.withAlphaComponent(0.13); n.layer.cornerRadius = 12; n.clipsToBounds = true
            n.widthAnchor.constraint(equalToConstant: badge.count > 2 ? 52 : 44).isActive = true; n.heightAnchor.constraint(equalToConstant: 44).isActive = true
            line.insertArrangedSubview(n, at: 0)
        }
        if let time = b["time"] as? String, !time.isEmpty {
            let l = label(time, 18, .heavy, ink); l.numberOfLines = 1; l.setContentCompressionResistancePriority(.required, for: .horizontal); l.setContentHuggingPriority(.required, for: .horizontal)
            line.addArrangedSubview(l)
        }
        if kind == "stop", let i = (b["i"] as? NSNumber)?.intValue {
            let bell = Self.bell(on: isPinned?(i) ?? false, stop: t) { [weak self] in self?.onTogglePin?(i); self?.render() }
            line.addArrangedSubview(bell)
        }
        if note {
            line.backgroundColor = fill; line.layer.cornerRadius = 12
            let box = UIStackView(arrangedSubviews: [line]); box.isLayoutMarginsRelativeArrangement = true; box.layoutMargins = UIEdgeInsets(top: 5, left: 0, bottom: 5, right: 0)
            return box
        }
        let rule = UIView(); rule.backgroundColor = .separator; rule.heightAnchor.constraint(equalToConstant: 0.5).isActive = true
        let box = UIStackView(arrangedSubviews: [line, rule]); box.axis = .vertical
        guard kind == "row" else { return box }
        let tap = WhereRow(content: box) { [weak self] in self?.act(b["a"] as? String ?? "") }
        tap.accessibilityLabel = s.isEmpty ? t : t + ", " + s
        return tap
    }

    private func button(_ b: [String: Any]) -> UIButton {
        let a = b["a"] as? String ?? "", main = b["main"] as? Bool ?? false
        let pin = a.hasPrefix("pin:") ? Int(a.dropFirst(4)) : nil, on = pin.map { isPinned?($0) ?? false } ?? false
        var c = UIButton.Configuration.filled()
        c.title = on ? ScreenSpec.current.text("where.pinned","Avviso acceso") : b["t"] as? String
        if pin != nil { c.image = UIImage(systemName: on ? "bell.fill" : "bell"); c.imagePadding = 8 }
        c.baseBackgroundColor = on ? Self.amberFill : main ? .systemBlue : .secondarySystemFill
        c.baseForegroundColor = on ? Self.amberInk : main ? .white : .label
        c.background.cornerRadius = 15
        c.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { var t = $0; t.font = .systemFont(ofSize: 16, weight: .bold); return t }
        let v = UIButton(configuration: c, primaryAction: UIAction { [weak self] _ in self?.act(a) })
        v.heightAnchor.constraint(equalToConstant: 54).isActive = true
        v.setContentHuggingPriority(main ? .defaultLow : .required, for: .horizontal)
        return v
    }

    /// Bell of a stop, also used by the "Fermate" list.
    static func bell(on: Bool, stop: String, action: @escaping () -> Void) -> UIButton {
        var c = UIButton.Configuration.plain()
        c.image = UIImage(systemName: on ? "bell.fill" : "bell"); c.baseForegroundColor = on ? amberInk : .secondaryLabel
        c.background.backgroundColor = on ? amberFill : .clear; c.background.cornerRadius = 12
        let v = UIButton(configuration: c, primaryAction: UIAction { _ in action() })
        v.frame = CGRect(x: 0, y: 0, width: 48, height: 44)
        v.widthAnchor.constraint(equalToConstant: 48).isActive = true; v.heightAnchor.constraint(equalToConstant: 44).isActive = true
        v.accessibilityLabel = (on ? "Togli l’avviso a " : "Avvisami a ") + stop
        return v
    }
}

/// A whole row that can be tapped.
private final class WhereRow: UIControl {
    private let run: () -> Void
    init(content: UIView, run: @escaping () -> Void) {
        self.run = run
        super.init(frame: .zero)
        content.isUserInteractionEnabled = false; content.translatesAutoresizingMaskIntoConstraints = false; addSubview(content)
        NSLayoutConstraint.activate([content.topAnchor.constraint(equalTo: topAnchor), content.bottomAnchor.constraint(equalTo: bottomAnchor),
                                     content.leadingAnchor.constraint(equalTo: leadingAnchor), content.trailingAnchor.constraint(equalTo: trailingAnchor),
                                     heightAnchor.constraint(greaterThanOrEqualToConstant: 52)])
        addTarget(self, action: #selector(tapped), for: .touchUpInside)
        isAccessibilityElement = true; accessibilityTraits = .button
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
    override var isHighlighted: Bool { didSet { alpha = isHighlighted ? 0.5 : 1 } }
    @objc private func tapped() { run() }
}
