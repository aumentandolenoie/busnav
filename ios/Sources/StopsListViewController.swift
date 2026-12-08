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

    init(names: [String], towns: [String]?, offsets: [Double], progress: Double, next: Int) {
        self.names = names; self.offsets = offsets; self.progress = progress; self.nextIndex = next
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
        title = "Fermate"
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "stop")
        tableView.accessibilityIdentifier = "stopsList"
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Chiudi", style: .done, target: self, action: #selector(close))
        let towns = groups.map(\.town).filter { !$0.isEmpty }
        let unique = towns.enumerated().filter { towns.firstIndex(of: $0.element) == $0.offset }.map(\.element)
        if unique.count > 1 {
            let label = UILabel()
            label.text = unique.count <= 3 ? unique.joined(separator: " → ")
                : [unique[0], unique[(unique.count - 1) / 2], unique[unique.count - 1]].joined(separator: " → ")
            label.font = .systemFont(ofSize: 13, weight: .medium); label.textColor = .secondaryLabel
            label.textAlignment = .center; label.frame = CGRect(x: 0, y: 0, width: 300, height: 28)
            tableView.tableHeaderView = label
        }
        let foot = UILabel(); foot.text = "Tocca una fermata per vederla sulla mappa"
        foot.font = .systemFont(ofSize: 12); foot.textColor = .secondaryLabel; foot.textAlignment = .center
        foot.frame = CGRect(x: 0, y: 0, width: 300, height: 36)
        tableView.tableFooterView = foot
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
