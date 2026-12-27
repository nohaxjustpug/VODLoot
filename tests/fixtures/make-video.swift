// Build an original video fixture with a solid color picture and the test's spoken audio.
import AVFoundation
import CoreVideo
import Foundation

enum FixtureError: Error { case writer, missingTrack, pixelBuffer }
let audio = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let destination = URL(fileURLWithPath: CommandLine.arguments[2])
let picture = destination.deletingLastPathComponent().appendingPathComponent("picture.mov")
let duration = audio.duration
let writer = try AVAssetWriter(outputURL: picture, fileType: .mov)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 160, AVVideoHeightKey: 96
])
let frames = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: nil)
writer.add(input)
guard writer.startWriting() else { throw writer.error ?? FixtureError.writer }
writer.startSession(atSourceTime: .zero)
var buffer: CVPixelBuffer?
guard CVPixelBufferCreate(nil,160,96,kCVPixelFormatType_32BGRA,nil,&buffer) == kCVReturnSuccess,
      let pixels = buffer else { throw FixtureError.pixelBuffer }
CVPixelBufferLockBaseAddress(pixels, [])
memset(CVPixelBufferGetBaseAddress(pixels), 32, CVPixelBufferGetDataSize(pixels))
CVPixelBufferUnlockBaseAddress(pixels, [])
guard frames.append(pixels, withPresentationTime: .zero) else { throw writer.error ?? FixtureError.writer }
writer.endSession(atSourceTime: duration)
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
guard writer.status == .completed else { throw writer.error ?? FixtureError.writer }
let composition = AVMutableComposition()
for (asset,type) in [(AVURLAsset(url: picture), AVMediaType.video),(audio, AVMediaType.audio)] {
    guard let track = asset.tracks(withMediaType: type).first,
          let dest = composition.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw FixtureError.missingTrack }
    try dest.insertTimeRange(CMTimeRange(start: .zero, duration: duration), of: track, at: .zero)
}
guard let exporter = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality) else {
    throw FixtureError.writer
}
exporter.outputFileType = .mp4
exporter.outputURL = destination
exporter.exportAsynchronously { done.signal() }
done.wait()
guard exporter.status == .completed else { throw exporter.error ?? FixtureError.writer }
