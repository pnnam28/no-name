package expo.modules.subjectcutout

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class SubjectCutoutModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SubjectCutout")

    Function("isAvailable") {
      true
    }

    AsyncFunction("extractSubjectCutout") { imageUri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(
          mapOf(
            "uri" to imageUri,
            "cutout_applied" to false,
            "reason" to "missing_context"
          )
        )
        return@AsyncFunction
      }

      val bitmap = decodeOrientedBitmap(context, imageUri)
      if (bitmap == null) {
        promise.resolve(
          mapOf(
            "uri" to imageUri,
            "cutout_applied" to false,
            "reason" to "invalid_input_image"
          )
        )
        return@AsyncFunction
      }

      val options = SubjectSegmenterOptions.Builder()
        .enableForegroundBitmap()
        .build()
      val segmenter = SubjectSegmentation.getClient(options)
      val inputImage = InputImage.fromBitmap(bitmap, 0)

      segmenter.process(inputImage)
        .addOnSuccessListener { result ->
          try {
            val foreground = result.foregroundBitmap
            if (foreground == null) {
              promise.resolve(
                mapOf(
                  "uri" to imageUri,
                  "cutout_applied" to false,
                  "reason" to "no_subject_detected"
                )
              )
              return@addOnSuccessListener
            }

            val cropped = cropToVisibleBounds(foreground)
            if (cropped == null) {
              promise.resolve(
                mapOf(
                  "uri" to imageUri,
                  "cutout_applied" to false,
                  "reason" to "no_subject_detected"
                )
              )
              return@addOnSuccessListener
            }

            val outputFile = File(context.cacheDir, "cutout-${UUID.randomUUID()}.png")
            FileOutputStream(outputFile).use { stream ->
              cropped.compress(Bitmap.CompressFormat.PNG, 100, stream)
            }
            if (cropped !== foreground) {
              cropped.recycle()
            }

            promise.resolve(
              mapOf(
                "uri" to Uri.fromFile(outputFile).toString(),
                "cutout_applied" to true
              )
            )
          } catch (_: Throwable) {
            promise.resolve(
              mapOf(
                "uri" to imageUri,
                "cutout_applied" to false,
                "reason" to "encode_failed"
              )
            )
          } finally {
            segmenter.close()
            if (!bitmap.isRecycled) {
              bitmap.recycle()
            }
          }
        }
        .addOnFailureListener {
          segmenter.close()
          if (!bitmap.isRecycled) {
            bitmap.recycle()
          }
          promise.resolve(
            mapOf(
              "uri" to imageUri,
              "cutout_applied" to false,
              "reason" to "mlkit_error"
            )
          )
        }
    }
  }

  private fun decodeOrientedBitmap(context: Context, imageUri: String): Bitmap? {
    return try {
      val parsed = Uri.parse(imageUri)
      val rawBitmap = if (parsed.scheme == "content") {
        context.contentResolver.openInputStream(parsed)?.use { BitmapFactory.decodeStream(it) }
      } else {
        val path = parsed.path ?: imageUri
        BitmapFactory.decodeFile(path)
      } ?: return null

      val rotationDegrees = if (parsed.scheme == "content") {
        0f
      } else {
        val path = parsed.path ?: imageUri
        readExifRotation(path)
      }

      if (rotationDegrees == 0f) {
        rawBitmap
      } else {
        val matrix = Matrix().apply { postRotate(rotationDegrees) }
        val rotated = Bitmap.createBitmap(rawBitmap, 0, 0, rawBitmap.width, rawBitmap.height, matrix, true)
        if (rotated !== rawBitmap) {
          rawBitmap.recycle()
        }
        rotated
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun readExifRotation(path: String): Float {
    return try {
      val exif = ExifInterface(path)
      when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
        else -> 0f
      }
    } catch (_: Throwable) {
      0f
    }
  }

  private fun cropToVisibleBounds(bitmap: Bitmap): Bitmap? {
    val width = bitmap.width
    val height = bitmap.height
    if (width <= 0 || height <= 0) return null

    val rowPixels = IntArray(width)
    var minX = width
    var minY = height
    var maxX = -1
    var maxY = -1

    for (y in 0 until height) {
      bitmap.getPixels(rowPixels, 0, width, 0, y, width, 1)
      for (x in 0 until width) {
        if (Color.alpha(rowPixels[x]) > 16) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    if (maxX < minX || maxY < minY) return null
    val cropW = (maxX - minX + 1).coerceAtLeast(1)
    val cropH = (maxY - minY + 1).coerceAtLeast(1)
    return Bitmap.createBitmap(bitmap, minX, minY, cropW, cropH)
  }
}
