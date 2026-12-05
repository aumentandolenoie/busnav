import MapKit

/// Direction arrows drawn in map space, so they turn and tilt with the map like the GPX line.
final class RouteArrowsOverlay: NSObject, MKOverlay {
    struct Arrow { let point: MKMapPoint; let bearing: Double }
    let arrows: [Arrow]
    let boundingMapRect: MKMapRect
    var coordinate: CLLocationCoordinate2D { MKMapPoint(x: boundingMapRect.midX, y: boundingMapRect.midY).coordinate }

    init?(_ list: [[Double]]) {
        let arrows = list.filter(RouteArrows.valid).map {
            Arrow(point: MKMapPoint(CLLocationCoordinate2D(latitude: $0[0], longitude: $0[1])), bearing: $0[2] * .pi / 180)
        }
        guard !arrows.isEmpty else { return nil }
        self.arrows = arrows
        var rect = MKMapRect.null
        for a in arrows { rect = rect.union(MKMapRect(origin: a.point, size: MKMapSize(width: 0, height: 0))) }
        // Room for the chevron at any zoom (it is drawn with a constant size on screen).
        boundingMapRect = rect.insetBy(dx: -20000, dy: -20000)
    }
}

/// White chevrons like Apple Maps, with a thin dark edge to stand out on the blue line.
final class RouteArrowsRenderer: MKOverlayRenderer {
    static let size: CGFloat = 7       // half length, screen points
    override func draw(_ mapRect: MKMapRect, zoomScale: MKZoomScale, in context: CGContext) {
        guard let overlay = overlay as? RouteArrowsOverlay else { return }
        let s = Self.size / zoomScale
        let area = mapRect.insetBy(dx: -Double(s) * 2, dy: -Double(s) * 2)
        let path = CGMutablePath()
        for arrow in overlay.arrows where area.contains(arrow.point) {
            let c = point(for: arrow.point)
            // Map points grow eastwards (x) and southwards (y): bearing 0 points up.
            let d = CGPoint(x: sin(arrow.bearing), y: -cos(arrow.bearing)), n = CGPoint(x: -d.y, y: d.x)
            path.move(to: CGPoint(x: c.x - d.x * s * 0.45 + n.x * s * 0.6, y: c.y - d.y * s * 0.45 + n.y * s * 0.6))
            path.addLine(to: CGPoint(x: c.x + d.x * s * 0.45, y: c.y + d.y * s * 0.45))
            path.addLine(to: CGPoint(x: c.x - d.x * s * 0.45 - n.x * s * 0.6, y: c.y - d.y * s * 0.45 - n.y * s * 0.6))
        }
        guard !path.isEmpty else { return }
        context.setLineCap(.round); context.setLineJoin(.round)
        context.addPath(path); context.setStrokeColor(UIColor(red: 0, green: 0.16, blue: 0.43, alpha: 0.35).cgColor)
        context.setLineWidth(4.6 / zoomScale); context.strokePath()
        context.addPath(path); context.setStrokeColor(UIColor.white.cgColor)
        context.setLineWidth(2.8 / zoomScale); context.strokePath()
    }
}
