package expo.modules.motionactivity

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.ActivityTransition
import com.google.android.gms.location.ActivityTransitionRequest
import com.google.android.gms.location.ActivityTransitionResult
import com.google.android.gms.location.DetectedActivity
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val TRANSITION_ACTION = "expo.modules.motionactivity.TRANSITION_EVENT"

class MotionActivityModule : Module() {
  private var latest_snapshot: Map<String, Any>? = null
  private var transition_receiver: BroadcastReceiver? = null
  private var transition_pending_intent: PendingIntent? = null
  private var fused_client: FusedLocationProviderClient? = null
  private var low_power_callback: LocationCallback? = null
  private var is_motion_monitoring = false
  private var is_slc_monitoring = false

  override fun definition() = ModuleDefinition {
    Name("MotionActivity")

    Events("onMotionActivityChange", "onSignificantLocationChange")

    Function("isAvailable") {
      mapOf(
        "motion" to true,
        "slc" to true
      )
    }

    Function("getPermissionStatus") {
      currentPermissionMap()
    }

    AsyncFunction("requestPermissionsAsync") { promise: Promise ->
      // Android ACTIVITY_RECOGNITION runtime prompt is handled via Expo/PermissionsAndroid.
      promise.resolve(currentPermissionMap())
    }

    Function("startMotionMonitoring") {
      val context = appContext.reactContext ?: return@Function false
      if (!hasActivityPermission(context)) return@Function false
      if (is_motion_monitoring) return@Function true
      registerTransitionReceiver(context)
      startActivityTransitions(context)
      is_motion_monitoring = true
      true
    }

    Function("stopMotionMonitoring") {
      val context = appContext.reactContext
      is_motion_monitoring = false
      if (context != null) {
        stopActivityTransitions(context)
        unregisterTransitionReceiver(context)
      }
    }

    Function("startSignificantLocationChanges") {
      val context = appContext.reactContext ?: return@Function false
      if (!hasLocationPermission(context)) return@Function false
      if (is_slc_monitoring) return@Function true
      startLowPowerLocation(context)
      is_slc_monitoring = true
      true
    }

    Function("stopSignificantLocationChanges") {
      stopLowPowerLocation()
      is_slc_monitoring = false
    }

    Function("getLatestMotionSnapshot") {
      latest_snapshot
    }

    OnDestroy {
      val context = appContext.reactContext
      if (context != null) {
        stopActivityTransitions(context)
        unregisterTransitionReceiver(context)
      }
      stopLowPowerLocation()
      is_motion_monitoring = false
      is_slc_monitoring = false
    }
  }

  private fun hasActivityPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
    return ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.ACTIVITY_RECOGNITION
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun hasLocationPermission(context: Context): Boolean {
    val fine = ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.ACCESS_FINE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(
      context,
      Manifest.permission.ACCESS_COARSE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED
    return fine || coarse
  }

  private fun currentPermissionMap(): Map<String, Any> {
    val context = appContext.reactContext ?: return mapOf("granted" to false, "status" to "unavailable")
    val granted = hasActivityPermission(context)
    return mapOf(
      "granted" to granted,
      "status" to if (granted) "granted" else "denied"
    )
  }

  private fun registerTransitionReceiver(context: Context) {
    if (transition_receiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) {
        if (!ActivityTransitionResult.hasResult(intent)) return
        val result = ActivityTransitionResult.extractResult(intent) ?: return
        val event = result.transitionEvents.lastOrNull() ?: return
        val state = if (event.transitionType == ActivityTransition.ACTIVITY_TRANSITION_ENTER) {
          mapDetectedActivity(event.activityType)
        } else {
          "unknown"
        }
        val payload = mapOf(
          "state" to state,
          "confidence" to "high",
          "timestamp_ms" to System.currentTimeMillis().toDouble()
        )
        latest_snapshot = payload
        sendEvent("onMotionActivityChange", payload)
      }
    }
    val filter = IntentFilter(TRANSITION_ACTION)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      context.registerReceiver(receiver, filter)
    }
    transition_receiver = receiver
  }

  private fun unregisterTransitionReceiver(context: Context) {
    val receiver = transition_receiver ?: return
    try {
      context.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
    }
    transition_receiver = null
  }

  @SuppressLint("MissingPermission")
  private fun startActivityTransitions(context: Context) {
    val activities = listOf(
      DetectedActivity.STILL,
      DetectedActivity.WALKING,
      DetectedActivity.RUNNING,
      DetectedActivity.ON_BICYCLE,
      DetectedActivity.IN_VEHICLE
    )
    val transitions = activities.map { activity_type ->
      ActivityTransition.Builder()
        .setActivityType(activity_type)
        .setActivityTransition(ActivityTransition.ACTIVITY_TRANSITION_ENTER)
        .build()
    }
    val request = ActivityTransitionRequest(transitions)
    val intent = Intent(TRANSITION_ACTION).setPackage(context.packageName)
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    val pending = PendingIntent.getBroadcast(context, 4201, intent, flags)
    transition_pending_intent = pending
    ActivityRecognition.getClient(context).requestActivityTransitionUpdates(request, pending)
  }

  @SuppressLint("MissingPermission")
  private fun stopActivityTransitions(context: Context) {
    val pending = transition_pending_intent ?: return
    ActivityRecognition.getClient(context).removeActivityTransitionUpdates(pending)
    transition_pending_intent = null
  }

  @SuppressLint("MissingPermission")
  private fun startLowPowerLocation(context: Context) {
    val client = fused_client ?: LocationServices.getFusedLocationProviderClient(context)
    fused_client = client
    val request = LocationRequest.Builder(Priority.PRIORITY_LOW_POWER, 60_000L)
      .setMinUpdateDistanceMeters(300f)
      .setMinUpdateIntervalMillis(30_000L)
      .build()
    val callback = object : LocationCallback() {
      override fun onLocationResult(result: LocationResult) {
        val loc = result.lastLocation ?: return
        sendEvent(
          "onSignificantLocationChange",
          mapOf(
            "latitude" to loc.latitude,
            "longitude" to loc.longitude,
            "accuracy" to if (loc.hasAccuracy()) loc.accuracy.toDouble() else 0.0,
            "timestamp_ms" to loc.time.toDouble()
          )
        )
      }
    }
    low_power_callback = callback
    client.requestLocationUpdates(request, callback, Looper.getMainLooper())
  }

  private fun stopLowPowerLocation() {
    val callback = low_power_callback ?: return
    fused_client?.removeLocationUpdates(callback)
    low_power_callback = null
  }

  private fun mapDetectedActivity(type: Int): String = when (type) {
    DetectedActivity.IN_VEHICLE -> "automotive"
    DetectedActivity.ON_BICYCLE -> "cycling"
    DetectedActivity.RUNNING -> "running"
    DetectedActivity.WALKING -> "walking"
    DetectedActivity.STILL -> "stationary"
    else -> "unknown"
  }
}
