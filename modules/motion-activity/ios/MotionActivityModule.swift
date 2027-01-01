import CoreLocation
import CoreMotion
import ExpoModulesCore
import Foundation

public final class MotionActivityModule: Module {
  private let activity_manager = CMMotionActivityManager()
  private let activity_queue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "com.nonamev1.vivu.motion-activity"
    queue.maxConcurrentOperationCount = 1
    return queue
  }()
  private var slc_delegate: SignificantLocationDelegate?
  private var location_manager: CLLocationManager?
  private var latest_snapshot: [String: Any]?
  private var is_motion_monitoring = false
  private var is_slc_monitoring = false

  public func definition() -> ModuleDefinition {
    Name("MotionActivity")

    Events("onMotionActivityChange", "onSignificantLocationChange")

    Function("isAvailable") { () -> [String: Bool] in
      return [
        "motion": CMMotionActivityManager.isActivityAvailable(),
        "slc": CLLocationManager.significantLocationChangeMonitoringAvailable()
      ]
    }

    Function("getPermissionStatus") { () -> [String: Any] in
      return self.currentPermissionDictionary()
    }

    AsyncFunction("requestPermissionsAsync") { (promise: Promise) in
      guard CMMotionActivityManager.isActivityAvailable() else {
        promise.resolve(["granted": false, "status": "unavailable"])
        return
      }
      let current = CMMotionActivityManager.authorizationStatus()
      if current == .authorized {
        promise.resolve(["granted": true, "status": "granted"])
        return
      }
      if current == .denied || current == .restricted {
        promise.resolve(["granted": false, "status": "denied"])
        return
      }
      // Querying a tiny recent window triggers the system Motion & Fitness prompt.
      let now = Date()
      let start = now.addingTimeInterval(-60)
      self.activity_manager.queryActivityStarting(from: start, to: now, to: self.activity_queue) { _, _ in
        promise.resolve(self.currentPermissionDictionary())
      }
    }

    Function("startMotionMonitoring") { () -> Bool in
      guard CMMotionActivityManager.isActivityAvailable() else { return false }
      if self.is_motion_monitoring { return true }
      self.is_motion_monitoring = true
      self.activity_manager.startActivityUpdates(to: self.activity_queue) { [weak self] activity in
        guard let self, let activity else { return }
        let payload = self.mapActivity(activity)
        self.latest_snapshot = payload
        self.sendEvent("onMotionActivityChange", payload)
      }
      return true
    }

    Function("stopMotionMonitoring") {
      self.is_motion_monitoring = false
      self.activity_manager.stopActivityUpdates()
    }

    Function("startSignificantLocationChanges") { () -> Bool in
      guard CLLocationManager.significantLocationChangeMonitoringAvailable() else { return false }
      if self.is_slc_monitoring { return true }
      DispatchQueue.main.async {
        let manager = self.location_manager ?? CLLocationManager()
        let delegate = SignificantLocationDelegate { [weak self] location in
          guard let self else { return }
          self.sendEvent("onSignificantLocationChange", [
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "accuracy": location.horizontalAccuracy >= 0 ? location.horizontalAccuracy : NSNull(),
            "timestamp_ms": location.timestamp.timeIntervalSince1970 * 1000.0
          ])
        }
        manager.delegate = delegate
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        self.location_manager = manager
        self.slc_delegate = delegate
        manager.startMonitoringSignificantLocationChanges()
        self.is_slc_monitoring = true
      }
      return true
    }

    Function("stopSignificantLocationChanges") {
      self.is_slc_monitoring = false
      DispatchQueue.main.async {
        self.location_manager?.stopMonitoringSignificantLocationChanges()
      }
    }

    Function("getLatestMotionSnapshot") { () -> [String: Any]? in
      return self.latest_snapshot
    }

    OnDestroy {
      self.is_motion_monitoring = false
      self.is_slc_monitoring = false
      self.activity_manager.stopActivityUpdates()
      DispatchQueue.main.async {
        self.location_manager?.stopMonitoringSignificantLocationChanges()
      }
    }
  }

  private func currentPermissionDictionary() -> [String: Any] {
    guard CMMotionActivityManager.isActivityAvailable() else {
      return ["granted": false, "status": "unavailable"]
    }
    switch CMMotionActivityManager.authorizationStatus() {
    case .authorized:
      return ["granted": true, "status": "granted"]
    case .denied, .restricted:
      return ["granted": false, "status": "denied"]
    case .notDetermined:
      return ["granted": false, "status": "undetermined"]
    @unknown default:
      return ["granted": false, "status": "undetermined"]
    }
  }

  private func mapActivity(_ activity: CMMotionActivity) -> [String: Any] {
    let state: String
    if activity.automotive {
      state = "automotive"
    } else if activity.cycling {
      state = "cycling"
    } else if activity.running {
      state = "running"
    } else if activity.walking {
      state = "walking"
    } else if activity.stationary {
      state = "stationary"
    } else {
      state = "unknown"
    }

    let confidence: String
    switch activity.confidence {
    case .high:
      confidence = "high"
    case .medium:
      confidence = "medium"
    default:
      confidence = "low"
    }

    return [
      "state": state,
      "confidence": confidence,
      "timestamp_ms": Date().timeIntervalSince1970 * 1000.0
    ]
  }
}

private final class SignificantLocationDelegate: NSObject, CLLocationManagerDelegate {
  private let on_location: (CLLocation) -> Void

  init(on_location: @escaping (CLLocation) -> Void) {
    self.on_location = on_location
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard let latest = locations.last else { return }
    on_location(latest)
  }
}
