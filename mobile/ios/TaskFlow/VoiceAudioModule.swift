import Foundation
import AVFoundation
import React

@objc(VoiceAudioModule)
class VoiceAudioModule: RCTEventEmitter, AVAudioRecorderDelegate {
  private var audioRecorder: AVAudioRecorder?
  private var avPlayer: AVPlayer?
  private var playerStatusObserver: NSKeyValueObservation?
  private var playbackEndObserver: NSObjectProtocol?
  private var recordTimer: Timer?
  private var playTimer: Timer?
  private var activeFileURL: URL?
  private var isPlayerPrepared = false
  private var playerDurationMs: Double = 0
  private var hasListeners = false

  override init() {
    super.init()
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleAudioInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: nil
    )
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    cleanupPlayerInternal()
  }

  @objc override static func requiresMainQueueSetup() -> Bool {
    return true
  }

  override func supportedEvents() -> [String]! {
    return [
      "VoiceRecorderProgress",
      "VoiceRecorderInterrupted",
      "VoicePlaybackProgress",
      "VoicePlaybackCompleted",
      "VoicePlaybackError"
    ]
  }

  override func startObserving() {
    hasListeners = true
  }

  override func stopObserving() {
    hasListeners = false
  }

  @objc func handleAudioInterruption(_ notification: Notification) {
    guard let info = notification.userInfo,
          let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: typeValue) else { return }

    if type == .began, let recorder = audioRecorder, recorder.isRecording {
      recorder.pause()
      if hasListeners {
        sendEvent(withName: "VoiceRecorderInterrupted", body: [
          "reason": "iOS audio session interrupted",
          "durationMs": Int(recorder.currentTime * 1000.0),
          "isPaused": true,
          "filePath": activeFileURL?.path ?? ""
        ])
      }
    }
  }

  private func voiceDirURL() throws -> URL {
    let base = try FileManager.default.url(
      for: .applicationSupportDirectory,
      in: .userDomainMask,
      appropriateFor: nil,
      create: true
    )
    let dir = base.appendingPathComponent("voice_notes", isDirectory: true)
    if !FileManager.default.fileExists(atPath: dir.path) {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
    return dir
  }

  private func cleanupPlayerInternal() {
    playTimer?.invalidate()
    playTimer = nil
    playerStatusObserver?.invalidate()
    playerStatusObserver = nil
    if let obs = playbackEndObserver {
      NotificationCenter.default.removeObserver(obs)
      playbackEndObserver = nil
    }
    avPlayer?.pause()
    avPlayer = nil
    isPlayerPrepared = false
    playerDurationMs = 0
  }

  private func emitPlaybackProgress() {
    guard hasListeners, let p = avPlayer else { return }
    let posSec = CMTimeGetSeconds(p.currentTime())
    let posMs = posSec.isFinite && posSec >= 0 ? posSec * 1000.0 : 0.0
    sendEvent(withName: "VoicePlaybackProgress", body: [
      "positionMs": posMs,
      "durationMs": playerDurationMs,
      "isPlaying": p.timeControlStatus == .playing
    ])
  }

  @objc func startRecording(
    _ localId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let session = AVAudioSession.sharedInstance()
    session.requestRecordPermission { [weak self] granted in
      DispatchQueue.main.async {
        guard let self = self else { return }
        if !granted {
          reject("MIC_PERMISSION_DENIED", "Microphone permission is required.", nil)
          return
        }
        do {
          try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
          try session.setActive(true)
          let dir = try self.voiceDirURL()
          let outUrl = dir.appendingPathComponent("\(localId).m4a")
          if FileManager.default.fileExists(atPath: outUrl.path) {
            try FileManager.default.removeItem(at: outUrl)
          }
          let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 44100,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
          ]
          let rec = try AVAudioRecorder(url: outUrl, settings: settings)
          rec.delegate = self
          rec.isMeteringEnabled = true
          rec.record()
          self.audioRecorder = rec
          self.activeFileURL = outUrl

          self.recordTimer?.invalidate()
          self.recordTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            guard let self = self, let r = self.audioRecorder else { return }
            r.updateMeters()
            let power = r.averagePower(forChannel: 0)
            let normalized = max(0.0, min(1.0, (Double(power) + 60.0) / 60.0))
            if self.hasListeners {
              self.sendEvent(withName: "VoiceRecorderProgress", body: [
                "durationMs": Int(r.currentTime * 1000.0),
                "amplitude": r.isRecording ? normalized : 0.0,
                "isPaused": !r.isRecording
              ])
            }
          }
          resolve(["filePath": outUrl.path, "mimeType": "audio/mp4"])
        } catch {
          reject("RECORD_START_FAILED", error.localizedDescription, error)
        }
      }
    }
  }

  @objc func pauseRecording(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard let rec = self.audioRecorder else {
        reject("NOT_RECORDING", "No active recording", nil)
        return
      }
      rec.pause()
      resolve(Int(rec.currentTime * 1000.0))
    }
  }

  @objc func resumeRecording(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard let rec = self.audioRecorder else {
        reject("NOT_RECORDING", "No active recording", nil)
        return
      }
      rec.record()
      resolve(Int(rec.currentTime * 1000.0))
    }
  }

  @objc func stopRecording(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      self.recordTimer?.invalidate()
      self.recordTimer = nil
      guard let rec = self.audioRecorder, let outUrl = self.activeFileURL else {
        reject("NOT_RECORDING", "No active recording", nil)
        return
      }
      let durMs = Int(rec.currentTime * 1000.0)
      rec.stop()
      self.audioRecorder = nil
      self.activeFileURL = nil

      do {
        let attrs = try FileManager.default.attributesOfItem(atPath: outUrl.path)
        let sizeBytes = (attrs[.size] as? NSNumber)?.intValue ?? 0
        resolve([
          "filePath": outUrl.path,
          "fileSizeBytes": sizeBytes,
          "durationMs": durMs,
          "mimeType": "audio/mp4"
        ])
      } catch {
        reject("RECORD_STOP_FAILED", error.localizedDescription, error)
      }
    }
  }

  @objc func preparePlayer(
    _ sourceUrl: String,
    authToken: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      self.cleanupPlayerInternal()
      do {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try session.setActive(true)
      } catch {
        reject("PLAYER_SESSION_FAILED", error.localizedDescription, error)
        return
      }

      let item: AVPlayerItem
      if sourceUrl.hasPrefix("http://") || sourceUrl.hasPrefix("https://") {
        guard let url = URL(string: sourceUrl) else {
          reject("INVALID_URL", "Invalid audio playback URL", nil)
          return
        }
        var headers: [String: String] = ["ngrok-skip-browser-warning": "true"]
        if let token = authToken, !token.isEmpty {
          headers["Authorization"] = "Bearer \(token)"
        }
        let asset = AVURLAsset(url: url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
        item = AVPlayerItem(asset: asset)
      } else {
        let cleanPath = sourceUrl.replacingOccurrences(of: "file://", with: "")
        let fileURL = URL(fileURLWithPath: cleanPath)
        item = AVPlayerItem(url: fileURL)
      }

      let player = AVPlayer(playerItem: item)
      self.avPlayer = player
      var settled = false

      self.playerStatusObserver = item.observe(\.status, options: [.new]) { [weak self] observedItem, _ in
        DispatchQueue.main.async {
          guard let self = self else { return }
          if observedItem.status == .readyToPlay {
            self.isPlayerPrepared = true
            let sec = CMTimeGetSeconds(observedItem.duration)
            self.playerDurationMs = sec.isFinite && sec > 0 ? sec * 1000.0 : 0.0
            if !settled {
              settled = true
              resolve(["durationMs": self.playerDurationMs])
            }
          } else if observedItem.status == .failed {
            let message = observedItem.error?.localizedDescription ?? "Audio playback error"
            if !settled {
              settled = true
              reject("PLAYER_PREPARE_ERROR", message, observedItem.error)
            } else if self.hasListeners {
              self.sendEvent(withName: "VoicePlaybackError", body: ["message": message])
            }
          }
        }
      }

      self.playbackEndObserver = NotificationCenter.default.addObserver(
        forName: .AVPlayerItemDidPlayToEndTime,
        object: item,
        queue: .main
      ) { [weak self] _ in
        guard let self = self else { return }
        self.playTimer?.invalidate()
        self.playTimer = nil
        if self.hasListeners {
          self.sendEvent(withName: "VoicePlaybackCompleted", body: [
            "positionMs": self.playerDurationMs,
            "durationMs": self.playerDurationMs,
            "isPlaying": false
          ])
        }
      }
    }
  }

  @objc func playPlayer(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard let p = self.avPlayer, self.isPlayerPrepared else {
        reject("PLAYER_NOT_READY", "Audio player is not prepared", nil)
        return
      }
      p.play()
      self.playTimer?.invalidate()
      self.playTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
        self?.emitPlaybackProgress()
      }
      resolve(true)
    }
  }

  @objc func pausePlayer(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      self.avPlayer?.pause()
      self.playTimer?.invalidate()
      self.playTimer = nil
      self.emitPlaybackProgress()
      resolve(true)
    }
  }

  @objc func seekPlayer(
    _ positionMs: Double,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      guard let p = self.avPlayer, self.isPlayerPrepared else {
        reject("PLAYER_NOT_READY", "Audio player is not prepared", nil)
        return
      }
      let clamped = max(0.0, min(positionMs, self.playerDurationMs > 0 ? self.playerDurationMs : positionMs))
      let time = CMTime(seconds: clamped / 1000.0, preferredTimescale: 1000)
      p.seek(to: time, toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
        self?.emitPlaybackProgress()
        resolve(clamped)
      }
    }
  }

  @objc func stopPlayer(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    DispatchQueue.main.async {
      self.cleanupPlayerInternal()
      resolve(true)
    }
  }

  @objc func uploadLocalFile(
    _ uploadUrl: String,
    filePath: String,
    mimeType: String,
    authToken: String,
    uploadToken: String?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanPath = filePath.replacingOccurrences(of: "file://", with: "")
    let fileURL = URL(fileURLWithPath: cleanPath)
    guard FileManager.default.fileExists(atPath: cleanPath),
          let url = URL(string: uploadUrl) else {
      reject("FILE_NOT_FOUND", "Local recording file or upload URL invalid", nil)
      return
    }

    var req = URLRequest(url: url)
    req.httpMethod = "PUT"
    req.setValue(mimeType, forHTTPHeaderField: "Content-Type")
    req.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
    req.setValue("true", forHTTPHeaderField: "ngrok-skip-browser-warning")
    if let token = uploadToken, !token.isEmpty {
      req.setValue(token, forHTTPHeaderField: "x-voice-upload-token")
    }

    let task = URLSession.shared.uploadTask(with: req, fromFile: fileURL) { data, response, error in
      if let error = error {
        reject("UPLOAD_FAILED", error.localizedDescription, error)
        return
      }
      let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
      let bodyText = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
      resolve([
        "statusCode": statusCode,
        "body": bodyText
      ])
    }
    task.resume()
  }

  @objc func statLocalFile(
    _ filePath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanPath = filePath.replacingOccurrences(of: "file://", with: "")
    guard FileManager.default.fileExists(atPath: cleanPath) else {
      resolve(nil)
      return
    }
    do {
      let attrs = try FileManager.default.attributesOfItem(atPath: cleanPath)
      let sizeBytes = (attrs[.size] as? NSNumber)?.doubleValue ?? 0.0
      resolve(["exists": true, "fileSizeBytes": sizeBytes])
    } catch {
      reject("STAT_FAILED", error.localizedDescription, error)
    }
  }

  @objc func deleteLocalFile(
    _ filePath: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let cleanPath = filePath.replacingOccurrences(of: "file://", with: "")
    do {
      if FileManager.default.fileExists(atPath: cleanPath) {
        try FileManager.default.removeItem(atPath: cleanPath)
      }
      resolve(true)
    } catch {
      reject("DELETE_LOCAL_FAILED", error.localizedDescription, error)
    }
  }

  @objc func readRecoveryIndex(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let idx = try voiceDirURL().appendingPathComponent("voice_notes_index.json")
      if !FileManager.default.fileExists(atPath: idx.path) {
        resolve("[]")
        return
      }
      resolve(try String(contentsOf: idx, encoding: .utf8))
    } catch {
      reject("READ_INDEX_FAILED", error.localizedDescription, error)
    }
  }

  @objc func writeRecoveryIndex(
    _ jsonString: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    do {
      let idx = try voiceDirURL().appendingPathComponent("voice_notes_index.json")
      try jsonString.write(to: idx, atomically: true, encoding: .utf8)
      resolve(true)
    } catch {
      reject("WRITE_INDEX_FAILED", error.localizedDescription, error)
    }
  }
}
