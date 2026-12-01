import Capacitor
import CoreLocation
import Foundation

/// iOS side of the same clocked-on share as the Android foreground service.
/// Always permission plus a background location mode. The system shows the location indicator
/// while this runs. A closed shift stops updates. Tokens stay in memory.
@objc(BackgroundLocationPlugin)
public class BackgroundLocationPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "BackgroundLocationPlugin"
    public let jsName = "BackgroundLocation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestWhileInUse", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestBackground", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateToken", returnType: CAPPluginReturnPromise)
    ]

    private let manager = CLLocationManager()
    private let notificationText = "CallUp is sharing your location while you're clocked on"
    private var uid = ""
    private var person = ""
    private var companyId = ""
    private var weekStart = ""
    private var entryId = ""
    private var idToken = ""
    private var refreshToken = ""
    private var apiKey = ""
    private var projectId = "heartwood-9f37f"
    private var lastSent = Date.distantPast
    private var pending: CAPPluginCall?
    private var pendingKind = ""

    override public func load() {
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.distanceFilter = kCLDistanceFilterNone
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        if #available(iOS 11.0, *) {
            manager.activityType = .other
        }
    }

    @objc func permissions(_ call: CAPPluginCall) {
        call.resolve(permissionMap())
    }

    @objc func requestWhileInUse(_ call: CAPPluginCall) {
        let status = manager.authorizationStatus
        if status == .authorizedWhenInUse || status == .authorizedAlways {
            call.resolve(["granted": true])
            return
        }
        pending = call
        pendingKind = "when"
        manager.requestWhenInUseAuthorization()
    }

    @objc func requestBackground(_ call: CAPPluginCall) {
        if manager.authorizationStatus == .authorizedAlways {
            call.resolve(["granted": true])
            return
        }
        if manager.authorizationStatus != .authorizedWhenInUse {
            call.reject("while-in-use-required")
            return
        }
        pending = call
        pendingKind = "always"
        manager.requestAlwaysAuthorization()
    }

    @objc func requestNotifications(_ call: CAPPluginCall) {
        call.resolve(["granted": true])
    }

    @objc func start(_ call: CAPPluginCall) {
        guard manager.authorizationStatus == .authorizedAlways else {
            call.reject("background-denied")
            return
        }
        uid = call.getString("uid") ?? ""
        person = call.getString("name") ?? "Staff"
        companyId = call.getString("companyId") ?? ""
        weekStart = call.getString("weekStart") ?? ""
        entryId = call.getString("entryId") ?? ""
        idToken = call.getString("idToken") ?? ""
        refreshToken = call.getString("refreshToken") ?? ""
        apiKey = call.getString("apiKey") ?? ""
        projectId = call.getString("projectId") ?? "heartwood-9f37f"
        if person.count > 80 { person = String(person.prefix(80)) }
        guard !uid.isEmpty, !companyId.isEmpty, !entryId.isEmpty, !weekStart.isEmpty, !idToken.isEmpty else {
            call.reject("missing-session")
            return
        }
        manager.startUpdatingLocation()
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        halt()
        call.resolve()
    }

    @objc func updateToken(_ call: CAPPluginCall) {
        if let token = call.getString("idToken"), !token.isEmpty { idToken = token }
        if let token = call.getString("refreshToken"), !token.isEmpty { refreshToken = token }
        call.resolve()
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard let call = pending else { return }
        pending = nil
        let granted = pendingKind == "always"
            ? manager.authorizationStatus == .authorizedAlways
            : (manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways)
        call.resolve(["granted": granted])
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last, !idToken.isEmpty else { return }
        let moved = location.distance(from: CLLocation(latitude: lastFix.lat, longitude: lastFix.lng))
        let elapsed = Date().timeIntervalSince(lastSent)
        if lastSent != Date.distantPast && elapsed < 60 && !(moved > 50 && elapsed >= 15) { return }
        let fix = location
        Task { await self.publish(fix) }
    }

    private var lastFix = (lat: 0.0, lng: 0.0)

    private func publish(_ location: CLLocation) async {
        let state = await shiftState()
        if state == "auth" {
            halt()
            notifyListeners("stopped", data: ["reason": "auth"])
            return
        }
        if state == "closed" {
            await clockOff()
            halt()
            notifyListeners("stopped", data: ["reason": "shift-closed"])
            return
        }
        if state != "open" { return }
        if await write(location) {
            lastSent = Date()
            lastFix = (location.coordinate.latitude, location.coordinate.longitude)
        }
    }

    private func shiftState() async -> String {
        let url = "https://firestore.googleapis.com/v1/projects/\(projectId)/databases/(default)/documents/timesheets/\(uid)_\(weekStart)"
        guard let result = await request(method: "GET", url: url, json: nil) else { return "skip" }
        if result.code == 401 {
            if await refresh() == false { return "auth" }
            guard let again = await request(method: "GET", url: url, json: nil) else { return "skip" }
            return parseShift(again)
        }
        return parseShift(result)
    }

    private func parseShift(_ result: HttpResult) -> String {
        if result.code == 404 { return "closed" }
        guard result.code >= 200, result.code < 300, let body = result.body, let data = body.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let fields = json["fields"] as? [String: Any],
              let entry = mapField(fields["entries"], entryId) else { return result.code == 0 ? "skip" : "closed" }
        let source = stringField(entry, "source")
        let status = stringField(entry, "status")
        if source != "clock" { return "closed" }
        if status == "open" || status == "break" { return "open" }
        return "closed"
    }

    private func write(_ location: CLLocation) async -> Bool {
        let lat = location.coordinate.latitude
        let lng = location.coordinate.longitude
        if lat < -90 || lat > 90 || lng < -180 || lng > 180 { return false }
        var accuracy = location.horizontalAccuracy
        if accuracy < 0 || accuracy > 100000 { accuracy = 0 }
        let path = companyId == "heartwood"
            ? "liveLocations/\(uid)"
            : "companies/\(companyId)/liveLocations/\(uid)"
        let name = "projects/\(projectId)/databases/(default)/documents/\(path)"
        let fields: [String: Any] = [
            "uid": ["stringValue": uid],
            "name": ["stringValue": person],
            "companyId": ["stringValue": companyId],
            "clockedOn": ["booleanValue": true],
            "sharing": ["stringValue": "gps"],
            "lat": ["doubleValue": lat],
            "lng": ["doubleValue": lng],
            "accuracy": ["doubleValue": accuracy],
            "weekStart": ["stringValue": weekStart],
            "entryId": ["stringValue": entryId]
        ]
        let write: [String: Any] = [
            "update": ["name": name, "fields": fields],
            "updateTransforms": [["fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME"]]
        ]
        return await commit(["writes": [write]])
    }

    private func clockOff() async {
        let path = companyId == "heartwood"
            ? "liveLocations/\(uid)"
            : "companies/\(companyId)/liveLocations/\(uid)"
        let name = "projects/\(projectId)/databases/(default)/documents/\(path)"
        let write: [String: Any] = [
            "update": ["name": name, "fields": ["clockedOn": ["booleanValue": false]]],
            "updateMask": ["fieldPaths": ["clockedOn", "clockedOffAt"]],
            "updateTransforms": [["fieldPath": "clockedOffAt", "setToServerValue": "REQUEST_TIME"]]
        ]
        _ = await commit(["writes": [write]])
    }

    private func commit(_ body: [String: Any]) async -> Bool {
        let url = "https://firestore.googleapis.com/v1/projects/\(projectId)/databases/(default)/documents:commit"
        guard let json = String(data: (try? JSONSerialization.data(withJSONObject: body)) ?? Data(), encoding: .utf8) else { return false }
        guard let result = await request(method: "POST", url: url, json: json) else { return false }
        if result.code == 401 && await refresh() {
            guard let again = await request(method: "POST", url: url, json: json) else { return false }
            return again.code >= 200 && again.code < 300
        }
        return result.code >= 200 && result.code < 300
    }

    private func refresh() async -> Bool {
        if refreshToken.isEmpty || apiKey.isEmpty { return false }
        guard let key = apiKey.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
              let token = refreshToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
              let url = URL(string: "https://securetoken.googleapis.com/v1/token?key=\(key)") else { return false }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        req.httpBody = "grant_type=refresh_token&refresh_token=\(token)".data(using: .utf8)
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            guard code >= 200, code < 300, let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let next = json["id_token"] as? String, !next.isEmpty else { return false }
            idToken = next
            if let rotated = json["refresh_token"] as? String, !rotated.isEmpty { refreshToken = rotated }
            return true
        } catch { return false }
    }

    private func request(method: String, url: String, json: String?) async -> HttpResult? {
        guard let target = URL(string: url) else { return nil }
        var req = URLRequest(url: target)
        req.httpMethod = method
        req.setValue("Bearer \(idToken)", forHTTPHeaderField: "Authorization")
        if let json {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = json.data(using: .utf8)
        }
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            return HttpResult(code: code, body: String(data: data, encoding: .utf8))
        } catch { return HttpResult(code: 0, body: nil) }
    }

    private func mapField(_ value: Any?, _ id: String) -> [String: Any]? {
        guard let box = value as? [String: Any], let map = box["mapValue"] as? [String: Any],
              let fields = map["fields"] as? [String: Any], let child = fields[id] as? [String: Any],
              let inner = child["mapValue"] as? [String: Any] else { return nil }
        return inner["fields"] as? [String: Any]
    }

    private func stringField(_ fields: [String: Any], _ key: String) -> String {
        guard let box = fields[key] as? [String: Any] else { return "" }
        return box["stringValue"] as? String ?? ""
    }

    private func permissionMap() -> [String: Bool] {
        let status = manager.authorizationStatus
        return [
            "fine": status == .authorizedWhenInUse || status == .authorizedAlways,
            "background": status == .authorizedAlways,
            "notifications": true
        ]
    }

    private func halt() {
        manager.stopUpdatingLocation()
        idToken = ""
        refreshToken = ""
    }

    private struct HttpResult {
        let code: Int
        let body: String?
    }
}
