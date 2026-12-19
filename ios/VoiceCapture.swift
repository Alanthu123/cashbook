import AVFoundation
import UIKit

@MainActor
final class VoiceCapture: NSObject {
    var onLevel: ((Double) -> Void)?
    var onInterruption: (() -> Void)?
    private let session = AVAudioSession.sharedInstance()
    private var recorder: AVAudioRecorder?
    private var timer: Timer?
    private var generation = 0

    override init() {
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted),
                                               name: AVAudioSession.interruptionNotification, object: session)
    }

    @objc private func interrupted(_ notification: Notification) {
        if recorder != nil { onInterruption?() }
    }

    func start() async throws -> Bool {
        _ = cancel()
        let token = generation
        let granted = await withCheckedContinuation { continuation in
            let reply: (Bool) -> Void = { continuation.resume(returning: $0) }
            if #available(iOS 17.0, *) {
                AVAudioApplication.requestRecordPermission(completionHandler: reply)
            } else {
                session.requestRecordPermission(reply)
            }
        }
        guard granted else { throw BookError("请在系统设置中允许使用麦克风，或改用文字输入") }
        guard token == generation, UIApplication.shared.applicationState == .active else {
            throw BookError("请返回应用重新录音")
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".wav")
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            try session.setActive(true)
            let audio = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000.0, AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsFloatKey: false
            ])
            recorder = audio
            audio.isMeteringEnabled = true
            guard audio.record(forDuration: 63) else { throw BookError("录音未能启动") }
            startLevelMeter()
            return true
        } catch {
            _ = cancel()
            try? FileManager.default.removeItem(at: url)
            try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            throw BookError("无法录音，请检查麦克风权限")
        }
    }

    private func startLevelMeter() {
        let meter = Timer(timeInterval: 0.09, target: self, selector: #selector(tick), userInfo: nil, repeats: true)
        RunLoop.main.add(meter, forMode: .common)
        timer = meter
    }

    @objc private func tick() {
        guard let recorder, recorder.isRecording else {
            onInterruption?()
            return
        }
        recorder.updateMeters()
        onLevel?(min(1, pow(10, Double(recorder.averagePower(forChannel: 0)) / 32) * 3))
    }

    func finish() throws -> (Data, Int) {
        guard let recorder else { throw BookError("请重新录音") }
        let duration = Int((recorder.currentTime * 1000).rounded(.up))
        recorder.stop()
        defer { _ = cancel() }
        guard duration >= 200, let data = try? Data(contentsOf: recorder.url), data.count > 44 else {
            throw BookError("录音太短，请重新说一遍")
        }
        return (data, duration)
    }

    func cancel() -> Bool {
        generation += 1
        timer?.invalidate()
        timer = nil
        guard let recorder else { return false }
        recorder.stop()
        try? FileManager.default.removeItem(at: recorder.url)
        self.recorder = nil
        try? session.setActive(false, options: [.notifyOthersOnDeactivation])
        return true
    }
}
