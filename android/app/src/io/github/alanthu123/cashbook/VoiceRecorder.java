package io.github.alanthu123.cashbook;

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.function.DoubleConsumer;

final class VoiceRecorder {
    private static final int SAMPLE_RATE = 16000;
    private static final int LIMIT = SAMPLE_RATE * 2 * 60;
    private AudioRecord microphone;
    private Thread reader;
    private ByteArrayOutputStream samples;
    private volatile boolean recording;

    synchronized void start(DoubleConsumer levels) {
        if (microphone != null) throw new IllegalStateException("正在录音");
        int required = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (required < 1) throw new IllegalStateException("手机暂时无法录音，可以用文字输入");
        AudioRecord input = new AudioRecord(MediaRecorder.AudioSource.MIC, SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, Math.max(required, 4096) * 2);
        try {
            if (input.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException();
            input.startRecording();
            if (input.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException();
        } catch (RuntimeException error) {
            input.release();
            throw new IllegalStateException("无法启动录音，请检查麦克风权限");
        }
        samples = new ByteArrayOutputStream();
        microphone = input;
        recording = true;
        ByteArrayOutputStream destination = samples;
        reader = new Thread(() -> read(input, destination, levels), "cashbook-audio");
        reader.start();
    }

    private void read(AudioRecord input, ByteArrayOutputStream destination, DoubleConsumer levels) {
        byte[] buffer = new byte[4096];
        try {
            while (recording && destination.size() < LIMIT) {
                int count = input.read(buffer, 0, Math.min(buffer.length, LIMIT - destination.size()));
                if (count <= 0) break;
                destination.write(buffer, 0, count);
                if (recording) levels.accept(level(buffer, count));
            }
        } catch (RuntimeException ignored) {
            // A disconnected microphone ends the recording.
        }
    }

    static double level(byte[] pcm, int count) {
        long sum = 0;
        int samples = count / 2;
        if (samples == 0) return 0;
        for (int i = 0; i + 1 < count; i += 2) {
            int sample = (short) ((pcm[i] & 255) | (pcm[i + 1] << 8));
            sum += (long) sample * sample;
        }
        double rms = Math.sqrt((double) sum / samples) / 32768;
        double db = 20 * Math.log10(Math.max(0.00001, rms));
        return Math.min(1, Math.max(0, (db + 48) / 38));
    }

    synchronized byte[] finish() throws InterruptedException {
        byte[] data = stop();
        if (data.length < SAMPLE_RATE / 2) throw new IllegalArgumentException("录音太短，请重新说一遍");
        ByteBuffer wav = ByteBuffer.allocate(44 + data.length).order(ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(data.length + 36);
        wav.put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16).putShort((short) 1).putShort((short) 1);
        wav.putInt(SAMPLE_RATE).putInt(SAMPLE_RATE * 2).putShort((short) 2).putShort((short) 16);
        wav.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(data.length).put(data);
        return wav.array();
    }

    synchronized void cancel() {
        try {
            stop();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    private byte[] stop() throws InterruptedException {
        if (microphone == null) return new byte[0];
        recording = false;
        try {
            microphone.stop();
            reader.join(1500);
            if (reader.isAlive()) return new byte[0];
            return samples.toByteArray();
        } finally {
            microphone.release();
            microphone = null;
            reader = null;
            samples = null;
        }
    }
}
