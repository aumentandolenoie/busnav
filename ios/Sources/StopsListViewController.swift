import UIKit

/// Drive screen · "Fermate": every stop of the trip, grouped by town (Padova,
/// Albignasego, Monselice, Este, …) in route order, with the distance still to drive.
/// Towns whose stops are all behind the bus are folded into one line.
/// Tapping a stop shows it on the map.
final class StopsListViewController: UITableViewController {
    struct Group { let town: String; let stops: [Int] }
    private let names: [String]
    private let offsets: [Double]
    private let groups: [Group]
    private let progress: Double
    private let nextIndex: Int
    private var opened = Set<Int>()
    var onSelect: ((Int) -> Void)?
    /// Bell of a stop: the voice reminds the driver to tell the passengers who asked.
    var isPinned: ((Int) -> Bool)?
    var onTogglePin: ((Int) -> Void)?

    private let summary: String
    init(names: [String], towns: [String]?, offsets: [Double], progress: Double, next: Int, summary: String? = nil) {
        self.names = names; self.offsets = offsets; self.progress = progress; self.nextIndex = next
        self.summary = summary ?? ""
        var groups: [Group] = []
        for index in names.indices {
            let town = towns.flatMap { $0.indices.contains(index) ? $0[index] : nil } ?? ""
            if let last = groups.last, last.town == town {
                groups[groups.count - 1] = Group(town: town, stops: last.stops + [index])
            } else {
                groups.append(Group(town: town, stops: [index]))
            }
        }
        self.groups = groups
        super.init(style: .insetGrouped)
    }
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    private func passed(_ section: Int) -> Bool { groups[section].stops.allSatisfy { $0 < nextIndex } && !opened.contains(section) }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = ScreenSpec.current.text("stops.title","Fermate")
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "stop")
        tableView.accessibilityIdentifier = "stopsList"
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: ScreenSpec.current.text("close","Chiudi"), style: .done, target: self, action: #selector(close))
        // Every comune of the route, frazioni in brackets: the whole text, on as many lines as needed.
        let towns = groups.map(\.town).filter { !$0.isEmpty }
        let unique = towns.enumerated().filter { towns.firstIndex(of: $0.element) == $0.offset }.map(\.element)
        let text = summary.isEmpty ? (unique.count > 1 ? unique.joined(separator: " → ") : "") : summary
        if !text.isEmpty {
            let label = UILabel()
            label.text = text; label.numberOfLines = 0; label.lineBreakMode = .byWordWrapping
            label.font = .systemFont(ofSize: 14, weight: .medium); label.textColor = .secondaryLabel
            label.textAlignment = .center; label.accessibilityIdentifier = "stopsSummary"
            let box = UIView(); box.addSubview(label)
            summaryLabel = label
            tableView.tableHeaderView = box
        }
        let foot = UILabel(); foot.text = ScreenSpec.current.text("stops.foot","Tocca la campanella per farti avvisare a quella fermata")
        foot.font = .systemFont(ofSize: 12); foot.textColor = .secondaryLabel; foot.textAlignment = .center
        foot.frame = CGRect(x: 0, y: 0, width: 300, height: 36)
        tableView.tableFooterView = foot
    }

    private var summaryLabel: UILabel?
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard let label = summaryLabel, let box = tableView.tableHeaderView else { return }
        let width = tableView.bounds.width, inner = max(100, width - 40)
        let text = ceil(label.sizeThatFits(CGSize(width: inner, height: .greatestFiniteMagnitude)).height)
        if abs(box.frame.height - (text + 16)) > 0.5 || abs(box.frame.width - width) > 0.5 {
            label.frame = CGRect(x: 20, y: 6, width: inner, height: text)
            box.frame = CGRect(x: 0, y: 0, width: width, height: text + 16)
            tableView.tableHeaderView = box
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard nextIndex < names.count, let section = groups.firstIndex(where: { $0.stops.contains(nextIndex) }),
              let row = groups[section].stops.firstIndex(of: nextIndex) else { return }
        tableView.scrollToRow(at: IndexPath(row: row, section: section), at: .middle, animated: false)
    }

    @objc private func close() { dismiss(animated: true) }

    override func numberOfSections(in tableView: UITableView) -> Int { groups.count }
    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        passed(section) ? 1 : groups[section].stops.count
    }
    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        let g = groups[section], n = g.stops.count
        let town = g.town.isEmpty ? "Fermate" : g.town
        return town + " · " + (n == 1 ? "1 fermata" : "\(n) fermate")
    }
    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "stop", for: indexPath)
        var content = UIListContentConfiguration.valueCell()
        // Rows are reused: reset the white grouped background every time. A plain nil
        // background left a reused row transparent, i.e. grey like the table behind it.
        var background = UIBackgroundConfiguration.listGroupedCell()
        cell.backgroundConfiguration = background; cell.accessoryView = nil
        if passed(indexPath.section) {
            let n = groups[indexPath.section].stops.count
            content.text = n == 1 ? "1 fermata passata" : "\(n) fermate passate"
            content.textProperties.color = .secondaryLabel
            content.secondaryText = "Mostra"
            content.secondaryTextProperties.color = .systemBlue
            cell.contentConfiguration = content
            return cell
        }
        let index = groups[indexPath.section].stops[indexPath.row]
        content.text = names[index]
        content.textProperties.font = .systemFont(ofSize: 16, weight: index == nextIndex ? .bold : .semibold)
        content.textProperties.numberOfLines = 2
        if index < nextIndex {
            content.textProperties.color = .tertiaryLabel
            content.secondaryText = "passata"
            content.secondaryTextProperties.color = .tertiaryLabel
        } else {
            let left = offsets.indices.contains(index) ? max(0, offsets[index] - progress) : 0
            content.secondaryText = (index == nextIndex ? "prossima · " : "") + DistanceText.display(left)
            content.secondaryTextProperties.color = .systemBlue
            content.secondaryTextProperties.font = .monospacedDigitSystemFont(ofSize: 15, weight: .semibold)
        }
        if index == nextIndex {
            background.backgroundColor = UIColor { traits in
                traits.userInterfaceStyle == .dark ? UIColor(red: 0.11, green: 0.18, blue: 0.3, alpha: 1) : UIColor(red: 0.87, green: 0.92, blue: 0.99, alpha: 1)
            }
            cell.backgroundConfiguration = background
        }
        if index >= nextIndex, onTogglePin != nil {
            let on = isPinned?(index) ?? false
            cell.accessoryView = WhereViewController.bell(on: on, stop: names[index]) { [weak self] in
                self?.onTogglePin?(index); self?.tableView.reloadRows(at: [indexPath], with: .none)
            }
            if on { background.backgroundColor = WhereViewController.dynamic(0xFFF7E0, 0x3A2C0C); cell.backgroundConfiguration = background }
        }
        cell.contentConfiguration = content
        cell.accessibilityIdentifier = "stop-\(index)"
        return cell
    }
    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        if passed(indexPath.section) {
            opened.insert(indexPath.section)
            tableView.reloadSections(IndexSet(integer: indexPath.section), with: .automatic)
            return
        }
        let index = groups[indexPath.section].stops[indexPath.row]
        dismiss(animated: true) { [onSelect] in onSelect?(index) }
    }
}
