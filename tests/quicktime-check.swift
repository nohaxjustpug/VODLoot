// Local macOS check for short fixtures with audible speech or test tones.
// swift tests/quicktime-check.swift FILE [WIDTHxHEIGHT [SECONDS [VIDEO [AUDIO]]]]
// Example: swift tests/quicktime-check.swift examples/clock-workshop.mp4 160x96 19.615 avc1 aac
// After running tests/video-exports.mjs, verify its short Mac-compatible clips:
// VODLOOT_CHECK_UHD=1 VODLOOT_CHECK_HEVC=1 swift tests/quicktime-check.swift --fixtures
// Set each switch only if that optional profile was actually produced in this run.
// AVFoundation decoding is independent of Chromium. It does not drive QuickTime Player's UI.
import AVFoundation
import Foundation

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

func codec(_ track: AVAssetTrack) async throws -> String {
    guard let format = try await track.load(.formatDescriptions).first else {
        throw Failure("Missing format description")
    }
    let tag = CMFormatDescriptionGetMediaSubType(format).bigEndian
    return withUnsafeBytes(of: tag) {
        String(decoding: $0, as: UTF8.self).trimmingCharacters(in: .whitespaces)
    }
}

// Decode each track separately to completion. Metadata alone can describe an
// apparently playable file even when only its AAC track can be opened.
func decode(_ asset: AVAsset, _ track: AVAssetTrack, duration: Double, video: Bool) async throws -> (String, Int) {
    let trackRange = try await track.load(.timeRange)
    let settings: [String: Any] = video ? [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ] : [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false,
        AVLinearPCMIsBigEndianKey: false,
        AVLinearPCMIsNonInterleaved: false
    ]
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    guard reader.canAdd(output) else { throw Failure("Cannot attach track decoder") }
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? Failure("Cannot start decoding") }
    var size = ""
    var count = 0
    var audible = false
    var start = Double.infinity
    var end = 0.0
    while let buffer = output.copyNextSampleBuffer() {
        guard buffer.isValid, buffer.dataReadiness == .ready else {
            throw Failure("Undecodable sample")
        }
        let pts = buffer.presentationTimeStamp.seconds
        let span = buffer.duration.seconds
        guard pts.isFinite else { throw Failure("Missing presentation time") }
        start = min(start, pts)
        end = max(end, pts + (span.isFinite ? span : 0))
        count += buffer.numSamples
        if video {
            guard let frame = buffer.imageBuffer else { throw Failure("Missing decoded picture") }
            let current = "\(CVPixelBufferGetWidth(frame))x\(CVPixelBufferGetHeight(frame))"
            guard size.isEmpty || size == current else { throw Failure("Picture size changed") }
            size = current
        } else if !audible {
            guard let pcm = buffer.dataBuffer else { throw Failure("Missing decoded audio") }
            let bytes = CMBlockBufferGetDataLength(pcm)
            guard bytes > 0, bytes % 2 == 0 else { throw Failure("Invalid PCM data") }
            var values = [Int16](repeating: 0, count: bytes / 2)
            let status = values.withUnsafeMutableBytes { raw in
                CMBlockBufferCopyDataBytes(pcm, atOffset: 0, dataLength: bytes, destination: raw.baseAddress!)
            }
            guard status == noErr else { throw Failure("Could not read decoded PCM") }
            audible = values.contains { $0.magnitude > 32 }
        }
    }
    guard reader.status == .completed else { throw reader.error ?? Failure("Incomplete decode") }
    let label = video ? "video" : "audio"
    // A single still held for the entire example has no following frame
    // timestamp. The decoded image may omit its duration, so check the edit.
    if video && count == 1 && end == start { end = trackRange.end.seconds }
    guard count > 0, abs(start) < 0.25, abs(end - duration) < 0.25 else {
        throw Failure("\(label) timing check failed for \(count) samples, \(start) to \(end)s")
    }
    if !video && !audible { throw Failure("Expected a fixture with audible sound") }
    return (size, count)
}

func verify(_ path: String, size expectedSize: String? = nil, seconds: Double? = nil,
            video expectedVideo: String? = nil, audio expectedAudio: String? = nil) async throws {
    let file = URL(fileURLWithPath: path)
    let asset = AVURLAsset(url: file, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    guard try await asset.load(.isPlayable) else { throw Failure("Apple reports this file is unplayable") }
    guard let picture = try await asset.loadTracks(withMediaType: .video).first,
          let sound = try await asset.loadTracks(withMediaType: .audio).first else {
        throw Failure("Expected both a picture and a sound track")
    }
    let video = try await codec(picture)
    let audio = try await codec(sound)
    let duration = try await asset.load(.duration).seconds
    guard duration.isFinite, duration > 0 else { throw Failure("Invalid duration") }
    print("Apple media tracks \(video) + \(audio), \(duration)s")
    guard try await picture.load(.isDecodable) else { throw Failure("Video \(video) is unsupported") }
    guard try await sound.load(.isDecodable) else { throw Failure("Audio \(audio) is unsupported") }
    let (size, frames) = try await decode(asset, picture, duration: duration, video: true)
    let (_, samples) = try await decode(asset, sound, duration: duration, video: false)
    if let expectedSize, expectedSize != size { throw Failure("Unexpected frame size \(size)") }
    if let seconds, abs(duration - seconds) >= 0.25 {
        throw Failure("Unexpected duration \(duration)s")
    }
    if let expectedVideo, expectedVideo != video { throw Failure("Unexpected video codec \(video)") }
    if let expectedAudio, expectedAudio != audio { throw Failure("Unexpected audio codec \(audio)") }
    print("PASS Apple decoded \(frames) frames at \(size), \(samples) audio samples with signal")
}

func fixtures() async throws {
    let environment = ProcessInfo.processInfo.environment
    var checks = [
        ("mp4.mp4", "160x96", 1.5, "avc1"),
        ("mov.mov", "160x96", 2.8, "avc1"),
        ("portrait.mov", "1080x1920", 1.5, "avc1"),
        ("small.mp4", "720x1280", 2.8, "avc1"),
    ]
    if environment["VODLOOT_CHECK_HEVC"] == "1" {
        checks.append(("mp4-hevc.mp4", "1080x1920", 1.5, "hvc1"))
        checks.append(("mov-hevc.mov", "1080x1920", 2.8, "hvc1"))
    }
    if environment["VODLOOT_CHECK_UHD"] == "1" {
        checks.append(("large.mov", "2160x3840", 1.5, "avc1"))
    }
    for (name, size, seconds, encoding) in checks {
        print("Checking \(name)")
        try await verify(".tools/exports025/\(name)", size: size, seconds: seconds, video: encoding, audio: "aac")
    }
}

let args = CommandLine.arguments
do {
    if args.count == 2 && args[1] == "--fixtures" {
        try await fixtures()
    } else {
        guard (2...6).contains(args.count) else {
            throw Failure("Usage: swift tests/quicktime-check.swift FILE [WIDTHxHEIGHT [SECONDS [VIDEO [AUDIO]]]] or --fixtures")
        }
        let seconds = args.count > 3 ? Double(args[3]) : nil
        if args.count > 3 {
            guard let seconds, seconds.isFinite, seconds > 0 else { throw Failure("Invalid expected duration") }
        }
        try await verify(args[1], size: args.count > 2 ? args[2] : nil, seconds: seconds,
                         video: args.count > 4 ? args[4] : nil, audio: args.count > 5 ? args[5] : nil)
    }
} catch {
    let detail = (error as? Failure)?.description ?? "AVFoundation error \((error as NSError).code)"
    FileHandle.standardError.write(Data("FAIL \(detail)\n".utf8))
    exit(1)
}
