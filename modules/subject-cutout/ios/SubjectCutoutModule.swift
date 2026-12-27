import CoreImage
import ExpoModulesCore
import UIKit
import Vision

public class SubjectCutoutModule: Module {
  private let ciContext = CIContext(options: nil)

  public func definition() -> ModuleDefinition {
    Name("SubjectCutout")

    Function("isAvailable") { () -> Bool in
      if #available(iOS 17.0, *) {
        return true
      }
      return false
    }

    AsyncFunction("extractSubjectCutout") { (imageUri: String) -> [String: Any] in
      if #available(iOS 17.0, *) {
        return self.runVisionCutout(imageUri: imageUri)
      }
      return [
        "uri": imageUri,
        "cutout_applied": false,
        "reason": "ios_version_unsupported"
      ]
    }
  }

  @available(iOS 17.0, *)
  private func runVisionCutout(imageUri: String) -> [String: Any] {
    guard let inputUrl = resolveFileURL(from: imageUri),
          let inputImage = CIImage(contentsOf: inputUrl, options: [.applyOrientationProperty: true]) else {
      return [
        "uri": imageUri,
        "cutout_applied": false,
        "reason": "invalid_input_image"
      ]
    }

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(ciImage: inputImage, options: [:])

    do {
      try handler.perform([request])
      guard let observation = request.results?.first,
            !observation.allInstances.isEmpty else {
        return [
          "uri": imageUri,
          "cutout_applied": false,
          "reason": "no_subject_detected"
        ]
      }

      let pixelBuffer = try observation.generateMaskedImage(
        ofInstances: observation.allInstances,
        from: handler,
        croppedToInstancesExtent: true
      )
      let maskedCIImage = CIImage(cvPixelBuffer: pixelBuffer)
      guard let cgImage = ciContext.createCGImage(maskedCIImage, from: maskedCIImage.extent),
            let pngData = UIImage(cgImage: cgImage).pngData() else {
        return [
          "uri": imageUri,
          "cutout_applied": false,
          "reason": "encode_failed"
        ]
      }

      let outputUrl = FileManager.default.temporaryDirectory
        .appendingPathComponent("cutout-\(UUID().uuidString).png")
      try pngData.write(to: outputUrl, options: .atomic)

      return [
        "uri": outputUrl.absoluteString,
        "cutout_applied": true
      ]
    } catch {
      return [
        "uri": imageUri,
        "cutout_applied": false,
        "reason": "vision_error"
      ]
    }
  }

  private func resolveFileURL(from rawUri: String) -> URL? {
    if rawUri.hasPrefix("file://") {
      return URL(string: rawUri)
    }
    return URL(fileURLWithPath: rawUri)
  }
}
