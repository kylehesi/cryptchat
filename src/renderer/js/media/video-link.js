// What the screen share and the camera have in common: choosing and tuning the encoder of a video
// slot, stepping down to a lighter codec when the CPU cannot keep up, and live statistics.
// Never touches the DOM.
//
// Every codec is negotiated up front, and the encoder is picked with
// RTCRtpEncodingParameters.codec, so a switch never needs a renegotiation. A tight network is
// WebRTC's own job: it lowers the resolution (or the frame rate, see `degradation`) in small
// steps and climbs back when there is room again.

import { log } from '../core/logger.js';

const pending = new WeakMap(); // sender → its last change (see tune)
const CPU_STRIKES_TO_FALL_BACK = 3; // 3 samples (every 2 s) of "cpu" limitation

export class VideoEncoder {
  /** 'auto' or a codec name as used in "video/<name>". */
  codecChoice = 'auto';

  #session = null;
  #settings = null;
  #last = null;
  #cpuStrikes = 0;
  #cpuBanned = new Set(); // codecs that were too slow on this PC in this session
  #loggedCodec = null;

  /**
   * @param {{ slot: string, label: string, codecOrder: string[] }} options
   *   slot: PeerSession slot; label: start of the log lines; codecOrder: AUTO, best first
   */
  constructor({ slot, label, codecOrder }) {
    this.slot = slot;
    this.label = label;
    this.codecOrder = codecOrder;
  }

  get #sender() {
    return this.#session?.slots[this.slot]?.sender ?? null;
  }

  attach(session) {
    this.#session = session;
    this.#cpuBanned.clear();
    this.reset();
  }

  detach() {
    this.#session = null;
    this.reset();
  }

  /** A new source, or none: earlier samples and strikes say nothing about it. */
  reset() {
    this.#settings = null;
    this.#last = null;
    this.#cpuStrikes = 0;
    this.#loggedCodec = null;
  }

  /** Applies to the running encoder at once. */
  async setCodecChoice(choice) {
    this.codecChoice = choice;
    this.#cpuStrikes = 0;
    await this.configure(this.#settings); // nothing to do while nothing is sent
  }

  /**
   * @param {{ maxBitrate: number, fps: number, degradation: RTCDegradationPreference,
   *           priority: RTCPriorityType, scaleDownBy?: number }} settings
   */
  async configure(settings) {
    const sender = this.#sender;
    if (!sender || !settings) return;
    this.#settings = settings;
    const codec = this.#pickCodec();
    const encoding = {
      active: true,
      maxBitrate: settings.maxBitrate,
      maxFramerate: settings.fps,
      priority: settings.priority, // share of a tight link, relative to the other video
      scaleResolutionDownBy: settings.scaleDownBy ?? 1,
    };
    if (codec) encoding.codec = { mimeType: codec.mimeType, clockRate: codec.clockRate, sdpFmtpLine: codec.sdpFmtpLine };
    await tune(sender, encoding, settings.degradation);
  }

  /**
   * One sample of what is being sent, or null if nothing is. In AUTO mode this also replaces an
   * encoder that has not kept up for ~6 s.
   * @returns {Promise<{ codec, impl, width, height, fps, kbps, limit } | null>}
   */
  async sample() {
    const session = this.#session;
    const stats = await this.#sender?.getStats();
    const out = findRtp(stats, 'outbound-rtp');
    if (!out || session !== this.#session) return null;

    const codec = codecName(stats, out);
    const kbps = rate(this.#last, out, 'bytesSent');
    this.#last = out;
    const impl = out.powerEfficientEncoder === true ? 'hardware' : 'software';
    const limit = out.qualityLimitationReason ?? 'none';

    if (codec !== '?' && this.#loggedCodec !== codec) {
      this.#loggedCodec = codec;
      log.info(`${this.label} encoder: ${codec} (${impl}${out.encoderImplementation ? `, ${out.encoderImplementation}` : ''})`);
    }
    await this.#cpuFallback(`video/${codec}`, limit);
    return { codec, impl, width: out.frameWidth ?? 0, height: out.frameHeight ?? 0, fps: Math.round(out.framesPerSecond ?? 0), kbps, limit };
  }

  /** Bits per second the encoder is allowed to use right now (null if nothing is sent). */
  async targetBitrate() {
    const stats = await this.#sender?.getStats();
    return findRtp(stats, 'outbound-rtp')?.targetBitrate ?? null;
  }

  /** Negotiated video codecs on the sender, without rtx/red/fec helpers. */
  #negotiatedCodecs() {
    const codecs = this.#sender?.getParameters().codecs ?? [];
    return codecs.filter((codec) => !/\/(rtx|red|ulpfec|flexfec)$/i.test(codec.mimeType));
  }

  #pickCodec() {
    const negotiated = this.#negotiatedCodecs();
    const find = (mime) => negotiated.find((codec) => codec.mimeType.toLowerCase() === mime.toLowerCase());

    if (this.codecChoice !== 'auto') {
      const wanted = find(`video/${this.codecChoice}`);
      if (wanted) return wanted;
      log.warn(`${this.codecChoice} is not available on this link (peer does not support it). Using AUTO.`);
    }
    for (const mime of this.codecOrder) {
      const codec = find(mime);
      if (codec && !this.#cpuBanned.has(mime)) return codec;
    }
    return negotiated[0] ?? null;
  }

  async #cpuFallback(mime, limit) {
    if (this.codecChoice !== 'auto' || limit !== 'cpu') {
      this.#cpuStrikes = 0;
      return;
    }
    this.#cpuStrikes += 1;
    if (this.#cpuStrikes < CPU_STRIKES_TO_FALL_BACK) return;
    this.#cpuStrikes = 0;

    const current = this.codecOrder.findIndex((entry) => entry.toLowerCase() === mime.toLowerCase());
    const negotiated = new Set(this.#negotiatedCodecs().map((codec) => codec.mimeType.toLowerCase()));
    const next = this.codecOrder.slice(current + 1).find((entry) => negotiated.has(entry.toLowerCase()));
    if (current === -1 || !next) return; // already on the lightest codec

    this.#cpuBanned.add(this.codecOrder[current]);
    log.warn(`${this.label} encoder overloaded (CPU): switching ${mime.replace('video/', '')} → ${next.replace('video/', '')}.`);
    await this.configure(this.#settings);
  }
}

/** Statistics of an incoming video slot. */
export class VideoReceiverStats {
  #last = null;

  reset() {
    this.#last = null;
  }

  /** @returns {Promise<{ codec, width, height, fps, kbps, lossPct } | null>} */
  async sample(receiver) {
    const stats = await receiver.getStats();
    const inbound = findRtp(stats, 'inbound-rtp');
    if (!inbound) return null;

    const previous = this.#last;
    this.#last = inbound;
    const lost = previous ? inbound.packetsLost - previous.packetsLost : 0;
    const received = previous ? inbound.packetsReceived - previous.packetsReceived : 0;
    return {
      codec: codecName(stats, inbound),
      width: inbound.frameWidth ?? 0,
      height: inbound.frameHeight ?? 0,
      fps: Math.round(inbound.framesPerSecond ?? 0),
      kbps: rate(previous, inbound, 'bytesReceived'),
      lossPct: lost + received > 0 ? Math.max(0, (lost / (lost + received)) * 100) : 0,
    };
  }
}

/**
 * Switches a sender without a track off. An idle sender still has its bitrate reserved: measured,
 * the unused system-audio slot kept ~200 kbps away from the video on a slow link.
 */
export function park(sender) {
  return tune(sender, { active: false });
}

/** Changes to one sender run one after another: overlapping setParameters() calls would be refused. */
export function tune(sender, encoding, degradationPreference) {
  const next = (pending.get(sender) ?? Promise.resolve()).then(() => apply(sender, encoding, degradationPreference));
  pending.set(sender, next);
  return next;
}

async function apply(sender, encoding, degradationPreference) {
  const params = sender.getParameters();
  if (!params.encodings?.length) params.encodings = [{}];
  Object.assign(params.encodings[0], encoding);
  if (degradationPreference) params.degradationPreference = degradationPreference;
  try {
    await sender.setParameters(params);
  } catch (error) {
    log.warn(`Could not apply encoder settings: ${error.message}`);
  }
}

function findRtp(stats, type) {
  let found = null;
  stats?.forEach((report) => {
    if (report.type === type && report.kind === 'video') found = report;
  });
  return found;
}

function codecName(stats, report) {
  return stats.get(report.codecId)?.mimeType?.replace('video/', '') ?? '?';
}

/** kbps between two RTC stats reports (null on the first sample). */
function rate(previous, current, field) {
  if (!previous) return null;
  const seconds = (current.timestamp - previous.timestamp) / 1000;
  return seconds > 0 ? Math.max(0, Math.round(((current[field] - previous[field]) * 8) / 1000 / seconds)) : null;
}
